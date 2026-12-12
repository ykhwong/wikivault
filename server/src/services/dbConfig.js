const fs = require('fs').promises;
const CONFIG = require('../config');

const DB = CONFIG.DB;

/**
 * Parse the [client] section of a my.cnf style file.
 * @param {string} text
 * @returns {Record<string, string>}
 */
function parseCnf(text) {
  const result = {};
  let section = '';
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const sectionMatch = line.match(/^\[(.+)\]$/);
    if (sectionMatch) {
      section = sectionMatch[1].trim().toLowerCase();
      continue;
    }
    if (section !== 'client') continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

/**
 * Build mariadb connection options from CONFIG.DB (and replica.my.cnf if enabled).
 * @param {number} [connectionLimit=2] Pool size (ToolsDB limits connections per tool account)
 * @returns {Promise<object>}
 */
async function buildConnectionOptions(connectionLimit = 2) {
  let host = DB.HOST;
  let port = DB.PORT;
  let user = DB.USER;
  let password = DB.PASSWORD;

  if (DB.USE_REPLICA_CNF) {
    const cnf = parseCnf(await fs.readFile(DB.REPLICA_CNF_PATH, 'utf8'));
    user = cnf.user;
    password = cnf.password;
    host = host || cnf.host || DB.TOOLSDB_HOST;
    if (!DB.HOST && cnf.port) port = parseInt(cnf.port, 10) || port;
    if (!user) throw new Error(`No user in [client] section of ${DB.REPLICA_CNF_PATH}`);
  } else if (!host || !user) {
    throw new Error('DB_HOST and DB_USER are required when DB_USE_REPLICA_CNF=false');
  }

  return {
    host,
    port,
    user,
    password,
    database: DB.NAME,
    charset: 'utf8mb4',
    connectionLimit,
    connectTimeout: 10000,
    acquireTimeout: 10000
  };
}

/**
 * @returns {boolean} Whether a database is configured at all (DB_NAME set)
 */
function isDbConfigured() {
  return Boolean(DB.NAME);
}

module.exports = {
  parseCnf,
  buildConnectionOptions,
  isDbConfigured
};
