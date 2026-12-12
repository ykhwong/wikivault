const fs = require('fs').promises;
const CONFIG = require('../config');
const { serverLogger } = require('../config/logger');
const { parseCnf, buildConnectionOptions } = require('./dbConfig');

const DB = CONFIG.DB;
const SPOOL_FILE = DB.SPOOL_FILE;
const FLUSHING_FILE = `${SPOOL_FILE}.flushing`;
const INSERT_BATCH_SIZE = 1000;

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS translate_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  ts DATETIME NOT NULL,
  username VARCHAR(255) NOT NULL,
  title VARCHAR(512),
  status VARCHAR(32),
  INDEX (ts),
  INDEX (username, ts)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const INSERT_SQL = 'INSERT INTO translate_events (ts, username, title, status) VALUES (?, ?, ?, ?)';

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
 * Log the first failure of an outage; later failures stay quiet until it recovers.
 * @param {string} what
 * @param {Error} err
 */
function reportFailure(what, err) {
  if (!failing) {
    failing = true;
    serverLogger.warn(`translate_events: ${what} failed; events are spooled until the DB is reachable`, {
      message: err.message,
      code: err.code
    });
  }
}

function reportRecovery() {
  if (failing) {
    failing = false;
    serverLogger.info('translate_events: DB reachable again');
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
      pool = mariadb.createPool(await buildConnectionOptions());
    }
    await pool.query(CREATE_TABLE_SQL);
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
 * @param {{ ts: string, username: string, title: string|null, status: string }[]} events
 */
async function insertEvents(events) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (let i = 0; i < events.length; i += INSERT_BATCH_SIZE) {
      const rows = events
        .slice(i, i + INSERT_BATCH_SIZE)
        .map((e) => [e.ts, e.username, e.title, e.status]);
      await conn.batch(INSERT_SQL, rows);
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
      serverLogger.warn('translate_events: skipped broken spool line', { line: line.slice(0, 200) });
    }
  }
  return events;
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
 * Append one event to the spool, unless the spool is full.
 * @param {object} event
 */
async function appendToSpool(event) {
  await withSpoolLock(async () => {
    if (spoolLines >= DB.SPOOL_MAX_LINES) {
      if (!spoolFullWarned) {
        spoolFullWarned = true;
        serverLogger.warn('translate_events: spool is full; new events are dropped', {
          maxLines: DB.SPOOL_MAX_LINES
        });
      }
      return;
    }
    await fs.appendFile(SPOOL_FILE, JSON.stringify(event) + '\n', 'utf8');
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
      if (!(await exists(FLUSHING_FILE))) {
        if (!(await exists(SPOOL_FILE))) break;
        await fs.rename(SPOOL_FILE, FLUSHING_FILE);
      }
      const events = await readSpool(FLUSHING_FILE);
      try {
        if (events.length) await insertEvents(events);
      } catch (err) {
        ready = false;
        reportFailure('spool flush', err);
        return;
      }
      await fs.unlink(FLUSHING_FILE);
      serverLogger.info('translate_events: flushed spooled events', { count: events.length });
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
async function initTranslateEventStore() {
  if (!isConfigured()) {
    serverLogger.warn('translate_events: DB_NAME is not set; translate events are not recorded');
    return;
  }
  spoolLines = (await countLines(SPOOL_FILE)) + (await countLines(FLUSHING_FILE));
  try {
    await retryRound();
  } catch (err) {
    serverLogger.warn('translate_events: startup retry failed', { message: err.message });
  }
  if (!retryTimer) {
    retryTimer = setInterval(() => {
      if (ready && spoolLines === 0) return;
      retryRound().catch((err) => {
        serverLogger.warn('translate_events: retry failed', { message: err.message });
      });
    }, DB.RETRY_INTERVAL_MS);
    retryTimer.unref();
  }
  if (ready) serverLogger.info('translate_events: DB ready');
}

/**
 * Record one translate request. Never throws; callers do not need to await it.
 * @param {{ username: string, title?: string }} params
 * @returns {Promise<void>}
 */
async function recordTranslateEvent({ username, title }) {
  if (!isConfigured()) return;
  const event = {
    ts: nowUTC(),
    username: String(username),
    title: title == null ? null : String(title),
    status: 'requested'
  };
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
    serverLogger.error('translate_events: could not record event', { message: err.message });
  }
}

module.exports = {
  initTranslateEventStore,
  recordTranslateEvent,
  parseCnf
};
