const axios = require('axios');
const CONFIG = require('../config');
const { serverLogger } = require('../config/logger');
const db = require('./statsDb');

// Who may open the statistics page.
// - Users listed in STATS_ADMINS (.env) are always admins, whatever the DB says, so
//   access can never be locked out by an empty or broken table.
// - Everyone else needs a row in stats_access. Rows are keyed by the central user id
//   ("sub" of the OAuth identify token), so a renamed account keeps its access.

/** Higher number = more rights */
const ROLE_LEVEL = Object.freeze({ viewer: 1, admin: 2 });

const CREATE_ACCESS_SQL = `
CREATE TABLE IF NOT EXISTS stats_access (
  user_sub VARCHAR(32) PRIMARY KEY,
  username VARCHAR(255) NOT NULL,
  role VARCHAR(16) NOT NULL,
  granted_by VARCHAR(255) NOT NULL,
  granted_at DATETIME NOT NULL
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const CREATE_LOG_SQL = `
CREATE TABLE IF NOT EXISTS stats_access_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  ts DATETIME NOT NULL,
  actor VARCHAR(255) NOT NULL,
  action VARCHAR(16) NOT NULL,
  target_sub VARCHAR(32) NOT NULL,
  target VARCHAR(255) NOT NULL,
  role VARCHAR(16),
  INDEX (ts)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

class AccessError extends Error {
  /**
   * @param {string} message
   * @param {number} statusCode
   * @param {string} code
   */
  constructor(message, statusCode, code) {
    super(message);
    this.name = 'AccessError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * MediaWiki user name form: underscores as spaces, trimmed, first letter upper case.
 * @param {string} name
 * @returns {string}
 */
function normalizeUsername(name) {
  const s = String(name || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const first = Array.from(s)[0];
  return first.toUpperCase() + s.slice(first.length);
}

const configAdmins = new Set(CONFIG.STATS.ADMINS.map(normalizeUsername).filter(Boolean));

/**
 * @param {string} username
 * @returns {boolean}
 */
function isConfigAdmin(username) {
  return configAdmins.has(normalizeUsername(username));
}

function nowUTC() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

let tablesReady = false;
async function ensureTables() {
  if (tablesReady) return;
  await db.query(CREATE_ACCESS_SQL);
  await db.query(CREATE_LOG_SQL);
  tablesReady = true;
}

/** sub -> { row: {role, username} | null, at: number } */
const cache = new Map();

function invalidate(sub) {
  if (sub === undefined) cache.clear();
  else cache.delete(String(sub));
}

/**
 * Look up the stats_access row of a user, with a short cache.
 * @param {string} sub
 * @returns {Promise<{ role: string, username: string } | null>}
 */
async function findRow(sub) {
  const key = String(sub);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CONFIG.STATS.ACCESS_CACHE_MS) return hit.row;

  await ensureTables();
  const rows = await db.query('SELECT role, username FROM stats_access WHERE user_sub = ?', [key]);
  const row = rows.length && ROLE_LEVEL[rows[0].role] ? { role: rows[0].role, username: rows[0].username } : null;
  cache.set(key, { row, at: Date.now() });
  return row;
}

/**
 * Role of a verified user, or null when the user has no access.
 * Throws when the DB is needed but unreachable.
 * @param {{ username: string, sub: string }} user
 * @returns {Promise<'viewer'|'admin'|null>}
 */
async function getRole(user) {
  if (isConfigAdmin(user.username)) return 'admin';
  if (!user.sub) return null;
  const row = await findRow(user.sub);
  if (!row) return null;

  // Keep the display name current after an account rename
  if (row.username !== user.username) {
    row.username = user.username;
    db.query('UPDATE stats_access SET username = ? WHERE user_sub = ?', [user.username, String(user.sub)])
      .catch((err) => serverLogger.warn('stats_access: could not update username', { message: err.message }));
  }
  return /** @type {'viewer'|'admin'} */ (row.role);
}

/**
 * @param {string} role
 * @param {string} required
 * @returns {boolean}
 */
function roleSatisfies(role, required) {
  return Boolean(role) && (ROLE_LEVEL[role] || 0) >= (ROLE_LEVEL[required] || Infinity);
}

/**
 * Resolve a user name to its central user id through the wiki's API.
 * @param {string} username
 * @returns {Promise<{ sub: string, username: string }>}
 */
async function resolveCentralUser(username) {
  let res;
  try {
    res = await axios.get(CONFIG.API.KO_WIKI_URL, {
      params: {
        action: 'query',
        meta: 'globaluserinfo',
        guiuser: username,
        format: 'json',
        formatversion: 2
      },
      headers: { 'User-Agent': CONFIG.OAUTH.USER_AGENT },
      timeout: 10000
    });
  } catch (err) {
    serverLogger.warn('stats_access: globaluserinfo lookup failed', { message: err.message });
    throw new AccessError('Could not look up the user on the wiki.', 502, 'lookup_failed');
  }
  const info = res.data && res.data.query && res.data.query.globaluserinfo;
  if (!info || info.missing || !info.id) {
    throw new AccessError(`No global account named "${username}".`, 404, 'user_not_found');
  }
  return { sub: String(info.id), username: info.name || username };
}

/**
 * Every user with access: config admins first, then the table.
 * @returns {Promise<Array<{ username: string, sub: string|null, role: string, source: 'config'|'db', grantedBy: string|null, grantedAt: string|null }>>}
 */
async function listAccess() {
  await ensureTables();
  const rows = await db.query(
    'SELECT user_sub, username, role, granted_by, DATE_FORMAT(granted_at, "%Y-%m-%d %H:%i:%s") AS granted_at ' +
    'FROM stats_access ORDER BY role DESC, username'
  );
  const result = [...configAdmins].sort().map((username) => ({
    username, sub: null, role: 'admin', source: 'config', grantedBy: null, grantedAt: null
  }));
  for (const r of rows) {
    if (configAdmins.has(normalizeUsername(r.username))) continue;
    result.push({
      username: r.username,
      sub: r.user_sub,
      role: r.role,
      source: 'db',
      grantedBy: r.granted_by,
      grantedAt: r.granted_at
    });
  }
  return result;
}

/**
 * Give a user a role (or change it).
 * @param {{ username: string, sub: string }} actor
 * @param {string} username
 * @param {string} role
 */
async function grantAccess(actor, username, role) {
  if (!ROLE_LEVEL[role]) throw new AccessError('role must be "viewer" or "admin".', 400, 'invalid_role');
  const name = normalizeUsername(username);
  if (!name) throw new AccessError('username is required.', 400, 'invalid_username');
  if (isConfigAdmin(name)) {
    throw new AccessError('This user is an admin through STATS_ADMINS and cannot be changed here.', 409, 'config_admin');
  }

  const target = await resolveCentralUser(name);
  if (target.sub === String(actor.sub)) {
    throw new AccessError('You cannot change your own access.', 400, 'self_change');
  }

  await ensureTables();
  const ts = nowUTC();
  const action = await db.transaction(async (conn) => {
    const existing = await conn.query('SELECT role FROM stats_access WHERE user_sub = ? FOR UPDATE', [target.sub]);
    await conn.query(
      'INSERT INTO stats_access (user_sub, username, role, granted_by, granted_at) VALUES (?, ?, ?, ?, ?) ' +
      'ON DUPLICATE KEY UPDATE username = VALUES(username), role = VALUES(role), ' +
      'granted_by = VALUES(granted_by), granted_at = VALUES(granted_at)',
      [target.sub, target.username, role, actor.username, ts]
    );
    const act = existing.length ? 'change' : 'grant';
    await conn.query(
      'INSERT INTO stats_access_log (ts, actor, action, target_sub, target, role) VALUES (?, ?, ?, ?, ?, ?)',
      [ts, actor.username, act, target.sub, target.username, role]
    );
    return act;
  });
  invalidate(target.sub);
  serverLogger.info(`stats_access: ${actor.username} ${action} ${target.username} -> ${role}`);
  return { username: target.username, sub: target.sub, role, action };
}

/**
 * Remove a user's access.
 * @param {{ username: string, sub: string }} actor
 * @param {string} sub
 */
async function revokeAccess(actor, sub) {
  const key = String(sub || '');
  if (!/^\d+$/.test(key)) throw new AccessError('sub must be a central user id.', 400, 'invalid_sub');
  if (key === String(actor.sub)) {
    throw new AccessError('You cannot change your own access.', 400, 'self_change');
  }

  await ensureTables();
  const ts = nowUTC();
  const removed = await db.transaction(async (conn) => {
    const rows = await conn.query('SELECT username, role FROM stats_access WHERE user_sub = ? FOR UPDATE', [key]);
    if (!rows.length) return null;
    await conn.query('DELETE FROM stats_access WHERE user_sub = ?', [key]);
    await conn.query(
      'INSERT INTO stats_access_log (ts, actor, action, target_sub, target, role) VALUES (?, ?, ?, ?, ?, ?)',
      [ts, actor.username, 'revoke', key, rows[0].username, rows[0].role]
    );
    return rows[0];
  });
  if (!removed) throw new AccessError('This user has no access.', 404, 'not_found');
  invalidate(key);
  serverLogger.info(`stats_access: ${actor.username} revoke ${removed.username}`);
  return { username: removed.username, sub: key };
}

/**
 * Recent grant/change/revoke records, newest first.
 * @param {number} limit
 */
async function listAccessLog(limit = 50) {
  await ensureTables();
  const n = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 500);
  const rows = await db.query(
    'SELECT id, DATE_FORMAT(ts, "%Y-%m-%d %H:%i:%s") AS ts, actor, action, target_sub, target, role ' +
    'FROM stats_access_log ORDER BY id DESC LIMIT ?',
    [n]
  );
  return rows.map((r) => ({
    id: Number(r.id), ts: r.ts, actor: r.actor, action: r.action, sub: r.target_sub, username: r.target, role: r.role
  }));
}

module.exports = {
  ROLE_LEVEL,
  AccessError,
  normalizeUsername,
  isConfigAdmin,
  getRole,
  roleSatisfies,
  listAccess,
  grantAccess,
  revokeAccess,
  listAccessLog,
  invalidate
};
