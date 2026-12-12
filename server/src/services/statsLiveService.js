const db = require('./statsDb');

// Live view of translate_events: the newest rows, rows after a known id (polling),
// rows before a known id ("load older"), and the users active in a recent window.
//
// Rows are followed by id, not ts: events that waited in the spool while the DB was
// down are inserted later with their original (older) ts but a new, larger id, so a
// ts-based tail would skip them.

const LIMITS = Object.freeze([10, 50, 100]);
const MAX_CATCH_UP = 100; // rows returned per after_id poll
const ACTIVE_WINDOWS = Object.freeze([15, 60, 1440]); // minutes
const MAX_ACTIVE_USERS = 200;

class StatsLiveError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'StatsLiveError';
    this.statusCode = 400;
    this.code = code;
  }
}

const pad2 = (n) => String(n).padStart(2, '0');
const utcText = (ms) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ` +
    `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
};

/** Positive integer id from the query string, or null when absent */
function parseId(value, name) {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{1,18}$/.test(value)) {
    throw new StatsLiveError(`${name} must be a positive integer.`, 'invalid_' + name);
  }
  return value; // kept as a string: BIGINT ids may exceed Number.MAX_SAFE_INTEGER
}

const parseLimit = (value) => {
  const n = parseInt(value, 10);
  return LIMITS.includes(n) ? n : LIMITS[0];
};

const parseUser = (value) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 255) : null);

const parseWindow = (value) => {
  const n = parseInt(value, 10);
  return ACTIVE_WINDOWS.includes(n) ? n : ACTIVE_WINDOWS[0];
};

const EVENT_COLUMNS = "id, DATE_FORMAT(ts, '%Y-%m-%d %H:%i:%s') AS ts, username, title, status";

const toEvent = (r) => ({ id: String(r.id), ts: r.ts, username: r.username, title: r.title, status: r.status });

/**
 * Newest rows (no ids), rows after afterId (ascending, for polling), or rows
 * before beforeId (descending, for "load older"). Events are returned newest first.
 * @returns {Promise<{ events: object[], hasMore: boolean }>}
 */
async function getEvents({ afterId = null, beforeId = null, limit = LIMITS[0], user = null }) {
  if (afterId !== null && beforeId !== null) {
    throw new StatsLiveError('Use after_id or before_id, not both.', 'invalid_range');
  }
  const where = [];
  const params = [];
  if (afterId !== null) {
    where.push('id > ?');
    params.push(afterId);
  }
  if (beforeId !== null) {
    where.push('id < ?');
    params.push(beforeId);
  }
  if (user) {
    where.push('username = ?');
    params.push(user);
  }
  const ascending = afterId !== null;
  const take = ascending ? MAX_CATCH_UP : limit;
  // One extra row tells whether there is more
  const rows = await db.query(
    `SELECT ${EVENT_COLUMNS} FROM translate_events ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ` +
    `ORDER BY id ${ascending ? 'ASC' : 'DESC'} LIMIT ${take + 1}`,
    params
  );
  const hasMore = rows.length > take;
  const events = rows.slice(0, take).map(toEvent);
  if (ascending) events.reverse();
  return { events, hasMore };
}

/**
 * Users with a request in the last `minutes`, most recent first.
 * @param {number} minutes
 */
async function getActiveUsers(minutes, now = Date.now()) {
  const since = utcText(now - minutes * 60 * 1000);
  const rows = await db.query(
    "SELECT a.username, a.n, DATE_FORMAT(t.ts, '%Y-%m-%d %H:%i:%s') AS last_ts, t.title AS last_title " +
    'FROM (SELECT username, COUNT(*) AS n, MAX(id) AS last_id FROM translate_events WHERE ts >= ? GROUP BY username) a ' +
    `JOIN translate_events t ON t.id = a.last_id ORDER BY t.id DESC LIMIT ${MAX_ACTIVE_USERS}`,
    [since]
  );
  return {
    minutes,
    users: rows.map((r) => ({ username: r.username, requests: Number(r.n), lastTs: r.last_ts, lastTitle: r.last_title }))
  };
}

/**
 * One polling round: new events (or the newest ones on the first call) and the active users.
 * @param {Record<string, unknown>} q request query string
 */
async function getLive(q) {
  const afterId = parseId(q.after_id, 'after_id');
  const limit = parseLimit(q.limit);
  const user = parseUser(q.user);
  const [events, active] = await Promise.all([
    getEvents({ afterId, limit, user }),
    getActiveUsers(parseWindow(q.window))
  ]);
  return { ...events, active, serverTime: new Date().toISOString() };
}

/**
 * Older events for "load older".
 * @param {Record<string, unknown>} q request query string
 */
async function getOlderEvents(q) {
  const beforeId = parseId(q.before_id, 'before_id');
  if (beforeId === null) throw new StatsLiveError('before_id is required.', 'invalid_before_id');
  return getEvents({ beforeId, limit: parseLimit(q.limit), user: parseUser(q.user) });
}

module.exports = {
  LIMITS,
  ACTIVE_WINDOWS,
  StatsLiveError,
  getLive,
  getOlderEvents,
  getEvents,
  getActiveUsers
};
