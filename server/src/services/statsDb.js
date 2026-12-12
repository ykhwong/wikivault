const { serverLogger } = require('../config/logger');
const { buildConnectionOptions, isDbConfigured } = require('./dbConfig');

// Read pool for the statistics pages and the stats_access tables. It is kept apart
// from the translate_events writer so a slow statistics query never delays recording.
const POOL_SIZE = 2;

/** @type {import('mariadb').Pool | null} */
let pool = null;
/** @type {Promise<import('mariadb').Pool> | null} */
let creating = null;

/** Error codes after which the pool is rebuilt on the next query */
const RESET_CODES = new Set([
  'ER_GET_CONNECTION_TIMEOUT',
  'ER_CONNECTION_TIMEOUT',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'ER_ACCESS_DENIED_ERROR'
]);

class DbUnavailableError extends Error {
  constructor(message = 'Database is not configured') {
    super(message);
    this.name = 'DbUnavailableError';
    this.statusCode = 503;
  }
}

async function getPool() {
  if (!isDbConfigured()) throw new DbUnavailableError();
  if (pool) return pool;
  if (!creating) {
    creating = (async () => {
      const mariadb = require('mariadb');
      pool = mariadb.createPool(await buildConnectionOptions(POOL_SIZE));
      return pool;
    })().finally(() => {
      creating = null;
    });
  }
  return creating;
}

function resetPool(err) {
  if (!pool) return;
  serverLogger.warn('statsDb: resetting pool after error', { message: err.message, code: err.code });
  pool.end().catch(() => {});
  pool = null;
}

/**
 * Run one query on the stats pool.
 * @param {string} sql
 * @param {unknown[]} [params]
 */
async function query(sql, params) {
  const p = await getPool();
  try {
    return await p.query(sql, params);
  } catch (err) {
    if (err.fatal || RESET_CODES.has(err.code)) resetPool(err);
    throw err;
  }
}

/**
 * Run fn(conn) inside a transaction on one connection.
 * @template T
 * @param {(conn: import('mariadb').PoolConnection) => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function transaction(fn) {
  const p = await getPool();
  let conn;
  try {
    conn = await p.getConnection();
  } catch (err) {
    if (err.fatal || RESET_CODES.has(err.code)) resetPool(err);
    throw err;
  }
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (err.fatal || RESET_CODES.has(err.code)) resetPool(err);
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = {
  query,
  transaction,
  DbUnavailableError
};
