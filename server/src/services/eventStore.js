const fs = require('fs').promises;
const CONFIG = require('../config');
const { serverLogger } = require('../config/logger');
const { buildConnectionOptions } = require('./dbConfig');

// Tables that only ever get new rows (translate_events, cite_events). Recording never fails
// or delays a request: while the database is unreachable, events wait in a file.

const DB = CONFIG.DB;
const INSERT_BATCH_SIZE = 1000;

/**
 * Current time in UTC as 'YYYY-MM-DD HH:mm:ss' (same form as the old log).
 * @returns {string}
 */
function nowUTC() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * @returns {boolean} Whether DB recording is configured at all
 */
function isConfigured() {
  return Boolean(DB.NAME);
}

/**
 * @param {string} file
 * @returns {Promise<boolean>}
 */
async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * Count events in a spool file (0 if missing).
 * @param {string} file
 * @returns {Promise<number>}
 */
async function countLines(file) {
  try {
    const text = await fs.readFile(file, 'utf8');
    return text.split('\n').filter((l) => l.trim()).length;
  } catch {
    return 0;
  }
}

/**
 * @param {object} options
 * @param {string} options.table
 * @param {string} options.createSql CREATE TABLE IF NOT EXISTS …
 * @param {string[]} options.columns filled from the event's fields of the same names; ts and
 *   username are needed
 * @param {string} options.spoolFile where events wait
 * @param {number} [options.poolSize] connections (ToolsDB limits them per tool account)
 * @returns {{ init: () => Promise<void>, record: (event: object) => Promise<void> }}
 */
function createEventStore({ table, createSql, columns, spoolFile, poolSize = 2 }) {
  const flushingFile = `${spoolFile}.flushing`;
  const insertSql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;

  /** @type {import('mariadb').Pool | null} */
  let pool = null;
  /** true once the table is known to exist on the current pool */
  let ready = false;
  /** true while the DB is failing, so the warning is logged once per outage */
  let failing = false;
  /** Approximate number of events waiting in the spool files */
  let spoolLines = 0;
  let spoolFullWarned = false;
  /** Serializes every spool file operation (append, rename, read, delete) */
  let spoolLock = Promise.resolve();
  let retryTimer = null;

  /**
   * Run fn after every earlier spool operation has finished.
   * @template T
   * @param {() => Promise<T>} fn
   * @returns {Promise<T>}
   */
  function withSpoolLock(fn) {
    const task = spoolLock.then(fn);
    spoolLock = task.catch(() => {});
    return task;
  }

  /**
   * Log the first failure of an outage; later failures stay quiet until it recovers.
   * @param {string} what
   * @param {Error} err
   */
  function reportFailure(what, err) {
    if (!failing) {
      failing = true;
      serverLogger.warn(`${table}: ${what} failed; events are spooled until the DB is reachable`, {
        message: err.message,
        code: err.code
      });
    }
  }

  function reportRecovery() {
    if (failing) {
      failing = false;
      serverLogger.info(`${table}: DB reachable again`);
    }
  }

  /**
   * Make sure the pool exists and the table is there. Never throws.
   * @returns {Promise<boolean>} true when inserts can be attempted
   */
  async function ensureReady() {
    if (!isConfigured()) return false;
    if (ready) return true;
    try {
      if (!pool) {
        const mariadb = require('mariadb');
        pool = mariadb.createPool(await buildConnectionOptions(poolSize));
      }
      await pool.query(createSql);
      ready = true;
      return true;
    } catch (err) {
      reportFailure('init', err);
      // Rebuild the pool next time, in case the config or credentials changed
      if (pool) {
        pool.end().catch(() => {});
        pool = null;
      }
      return false;
    }
  }

  /**
   * Insert events in one transaction, INSERT_BATCH_SIZE rows per statement.
   * @param {object[]} events
   */
  async function insertEvents(events) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (let i = 0; i < events.length; i += INSERT_BATCH_SIZE) {
        const rows = events
          .slice(i, i + INSERT_BATCH_SIZE)
          .map((e) => columns.map((c) => e[c] ?? null));
        await conn.batch(insertSql, rows);
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  }

  /**
   * Read a JSON Lines spool file. A truncated or broken line is skipped.
   * @param {string} file
   * @returns {Promise<object[]>}
   */
  async function readSpool(file) {
    const text = await fs.readFile(file, 'utf8');
    const events = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line);
        if (e && e.ts && e.username) events.push(e);
      } catch {
        serverLogger.warn(`${table}: skipped broken spool line`, { line: line.slice(0, 200) });
      }
    }
    return events;
  }

  /**
   * Append one event to the spool, unless the spool is full.
   * @param {object} event
   */
  async function appendToSpool(event) {
    await withSpoolLock(async () => {
      if (spoolLines >= DB.SPOOL_MAX_LINES) {
        if (!spoolFullWarned) {
          spoolFullWarned = true;
          serverLogger.warn(`${table}: spool is full; new events are dropped`, {
            maxLines: DB.SPOOL_MAX_LINES
          });
        }
        return;
      }
      await fs.appendFile(spoolFile, JSON.stringify(event) + '\n', 'utf8');
      spoolLines += 1;
    });
  }

  /**
   * Insert everything waiting in the spool. The spool is renamed to .flushing first,
   * so events that fail meanwhile go to a fresh spool file. .flushing is deleted only
   * after the transaction commits; on failure it stays for the next attempt.
   * @returns {Promise<void>}
   */
  async function flushSpool() {
    await withSpoolLock(async () => {
      if (!ready) return;
      // A .flushing file left by an earlier failed attempt goes first
      for (;;) {
        if (!(await exists(flushingFile))) {
          if (!(await exists(spoolFile))) break;
          await fs.rename(spoolFile, flushingFile);
        }
        const events = await readSpool(flushingFile);
        try {
          if (events.length) await insertEvents(events);
        } catch (err) {
          ready = false;
          reportFailure('spool flush', err);
          return;
        }
        await fs.unlink(flushingFile);
        serverLogger.info(`${table}: flushed spooled events`, { count: events.length });
      }
      spoolLines = 0;
      spoolFullWarned = false;
    });
  }

  /**
   * One retry round: connect if needed, then flush the spool.
   * @returns {Promise<void>}
   */
  async function retryRound() {
    if (await ensureReady()) {
      reportRecovery();
      await flushSpool();
    }
  }

  /**
   * Called once at server start. Never throws and never blocks startup on the DB.
   * @returns {Promise<void>}
   */
  async function init() {
    if (!isConfigured()) {
      serverLogger.warn(`${table}: DB_NAME is not set; its events are not recorded`);
      return;
    }
    spoolLines = (await countLines(spoolFile)) + (await countLines(flushingFile));
    try {
      await retryRound();
    } catch (err) {
      serverLogger.warn(`${table}: startup retry failed`, { message: err.message });
    }
    if (!retryTimer) {
      retryTimer = setInterval(() => {
        if (ready && spoolLines === 0) return;
        retryRound().catch((err) => {
          serverLogger.warn(`${table}: retry failed`, { message: err.message });
        });
      }, DB.RETRY_INTERVAL_MS);
      retryTimer.unref();
    }
    if (ready) serverLogger.info(`${table}: DB ready`);
  }

  /**
   * Record one event; ts is now. Never throws; callers do not need to await it.
   * @param {object} fields
   * @returns {Promise<void>}
   */
  async function record(fields) {
    if (!isConfigured()) return;
    const event = { ts: nowUTC(), ...fields };
    try {
      if (await ensureReady()) {
        try {
          await insertEvents([event]);
          reportRecovery();
          if (spoolLines > 0) await flushSpool();
          return;
        } catch (err) {
          ready = false;
          reportFailure('insert', err);
        }
      }
      await appendToSpool(event);
    } catch (err) {
      serverLogger.error(`${table}: could not record event`, { message: err.message });
    }
  }

  return { init, record };
}

module.exports = { createEventStore };
