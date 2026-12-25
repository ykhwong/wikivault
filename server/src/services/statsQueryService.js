const db = require('./statsDb');

// Aggregates over translate_events for the statistics dashboard.
//
// ts is stored in UTC. A time zone is one of TIMEZONES (fixed offsets: neither KST
// nor UTC has daylight saving). Date ranges are given as local dates and turned into
// UTC bounds in JS, so WHERE ts >= ? AND ts < ? keeps using INDEX(ts); grouping uses
// ts + offset. The offset is a whitelisted integer and is the only value written
// into SQL text; everything from the request goes in as a bound parameter.

const TIMEZONES = Object.freeze({ KST: 540, UTC: 0 });
const UNITS = Object.freeze(['day', 'week', 'month']);
const TOP_LIMIT = 20;
const ACTIVE_WINDOW_MINUTES = 15;
const MAX_BUCKETS = 1500;
const CACHE_TTL_MS = 30 * 1000;
const CACHE_MAX = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

class StatsQueryError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'StatsQueryError';
    this.statusCode = 400;
    this.code = code;
  }
}

//#region Dates (all done on UTC-based Date objects holding local wall-clock values)

const pad2 = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' -> ms of that local midnight, read as if it were UTC; null if invalid */
function parseLocalDate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ''));
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(ms);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return ms;
}

const formatDate = (ms) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
};

const formatDateTime = (ms) => {
  const d = new Date(ms);
  return `${formatDate(ms)} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
};

/** Local midnight (wall-clock ms) -> UTC 'YYYY-MM-DD HH:mm:ss' */
const localMidnightToUtc = (localMs, offsetMinutes) => formatDateTime(localMs - offsetMinutes * 60 * 1000);

/** Today's local date (wall-clock ms at midnight) in the given zone */
const localToday = (offsetMinutes, now = Date.now()) => {
  const wall = now + offsetMinutes * 60 * 1000;
  return wall - (wall % DAY_MS);
};

/** Start of the bucket containing localMs */
function bucketStart(localMs, unit) {
  const d = new Date(localMs);
  if (unit === 'month') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  if (unit === 'week') {
    const weekday = (d.getUTCDay() + 6) % 7; // Monday = 0, as WEEKDAY() in SQL
    return localMs - weekday * DAY_MS;
  }
  return localMs;
}

function nextBucket(localMs, unit) {
  const d = new Date(localMs);
  if (unit === 'month') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return localMs + (unit === 'week' ? 7 : 1) * DAY_MS;
}

//#endregion

//#region Parameters

/**
 * Validate and normalize the query string.
 * from/to: local dates, inclusive; both empty = all time; only from = until today.
 * @param {Record<string, unknown>} q
 */
function parseParams(q) {
  // typeof checks: a repeated parameter arrives as an array
  const tz = typeof q.tz === 'string' && Object.prototype.hasOwnProperty.call(TIMEZONES, q.tz) ? q.tz : 'KST';
  const offset = TIMEZONES[tz];
  const unit = UNITS.includes(q.unit) ? q.unit : 'day';

  let from = null;
  let to = null;
  if (q.from) {
    from = typeof q.from === 'string' ? parseLocalDate(q.from) : null;
    if (from === null) throw new StatsQueryError('from must be YYYY-MM-DD.', 'invalid_from');
  }
  if (q.to) {
    to = typeof q.to === 'string' ? parseLocalDate(q.to) : null;
    if (to === null) throw new StatsQueryError('to must be YYYY-MM-DD.', 'invalid_to');
  }
  if (to !== null && from === null) throw new StatsQueryError('to needs from.', 'invalid_range');
  if (from !== null && to === null) to = localToday(offset);
  if (from !== null && to < from) throw new StatsQueryError('from must not be after to.', 'invalid_range');

  const user = typeof q.user === 'string' && q.user.trim() ? q.user.trim().slice(0, 255) : null;
  const title = typeof q.title === 'string' && q.title.trim() ? q.title.trim().slice(0, 512) : null;

  return { tz, offset, unit, from, to, user, title };
}

/** WHERE clause + params for a range and the filters. alias: table alias or '' */
function buildWhere(p, range, alias = '') {
  const col = (c) => (alias ? `${alias}.${c}` : c);
  const parts = [];
  const params = [];
  if (range) {
    parts.push(`${col('ts')} >= ?`, `${col('ts')} < ?`);
    params.push(localMidnightToUtc(range.from, p.offset), localMidnightToUtc(range.to + DAY_MS, p.offset));
  }
  if (p.user) {
    parts.push(`${col('username')} = ?`);
    params.push(p.user);
  }
  if (p.title) {
    parts.push(`${col('title')} = ?`);
    params.push(p.title);
  }
  return { sql: parts.length ? 'WHERE ' + parts.join(' AND ') : '', params };
}

/** SQL for the local time of a UTC DATETIME column */
const localExpr = (col, offset) => `(${col} + INTERVAL ${Number(offset)} MINUTE)`;

/** SQL for the bucket label ('YYYY-MM-DD') of a UTC DATETIME column */
function bucketExpr(col, p) {
  const local = localExpr(col, p.offset);
  if (p.unit === 'month') return `DATE_FORMAT(${local}, '%Y-%m-01')`;
  if (p.unit === 'week') return `DATE_FORMAT(DATE_SUB(DATE(${local}), INTERVAL WEEKDAY(${local}) DAY), '%Y-%m-%d')`;
  return `DATE_FORMAT(${local}, '%Y-%m-%d')`;
}

const num = (v) => (v === null || v === undefined ? 0 : Number(v));

//#endregion

//#region Queries

async function querySummary(where) {
  const [row] = await db.query(
    'SELECT COUNT(*) AS n, COUNT(DISTINCT username) AS users, COUNT(DISTINCT title) AS titles, ' +
    "DATE_FORMAT(MIN(ts), '%Y-%m-%d %H:%i:%s') AS first_ts, DATE_FORMAT(MAX(ts), '%Y-%m-%d %H:%i:%s') AS last_ts " +
    `FROM translate_events ${where.sql}`,
    where.params
  );
  return {
    requests: num(row.n),
    users: num(row.users),
    titles: num(row.titles),
    firstTs: row.first_ts || null,
    lastTs: row.last_ts || null
  };
}

async function queryTimeseries(p, range) {
  const where = buildWhere(p, range, 'e');
  // first_ts: each user's first request ever, to tell new users from returning ones
  const rows = await db.query(
    `SELECT ${bucketExpr('e.ts', p)} AS b, COUNT(*) AS n, COUNT(DISTINCT e.username) AS users, ` +
    `COUNT(DISTINCT CASE WHEN ${bucketExpr('f.first_ts', p)} = ${bucketExpr('e.ts', p)} THEN e.username END) AS new_users ` +
    'FROM translate_events e ' +
    'JOIN (SELECT username, MIN(ts) AS first_ts FROM translate_events GROUP BY username) f ON f.username = e.username ' +
    `${where.sql} GROUP BY b ORDER BY b`,
    where.params
  );
  return rows.map((r) => ({ bucket: r.b, requests: num(r.n), users: num(r.users), newUsers: num(r.new_users) }));
}

async function queryHeatmap(p, where) {
  const local = localExpr('ts', p.offset);
  const rows = await db.query(
    `SELECT WEEKDAY(${local}) AS wd, HOUR(${local}) AS h, COUNT(*) AS n FROM translate_events ${where.sql} GROUP BY wd, h`,
    where.params
  );
  // 7 x 24, Monday first
  const grid = Array.from({ length: 7 }, () => new Array(24).fill(0));
  rows.forEach((r) => {
    grid[num(r.wd)][num(r.h)] = num(r.n);
  });
  return grid;
}

async function queryTopUsers(where) {
  const rows = await db.query(
    "SELECT username, COUNT(*) AS n, COUNT(DISTINCT title) AS titles, DATE_FORMAT(MAX(ts), '%Y-%m-%d %H:%i:%s') AS last_ts " +
    `FROM translate_events ${where.sql} GROUP BY username ORDER BY n DESC, username LIMIT ${TOP_LIMIT}`,
    where.params
  );
  return rows.map((r) => ({ username: r.username, requests: num(r.n), titles: num(r.titles), lastTs: r.last_ts }));
}

async function queryTopTitles(where) {
  const rows = await db.query(
    "SELECT title, COUNT(*) AS n, COUNT(DISTINCT username) AS users, DATE_FORMAT(MAX(ts), '%Y-%m-%d %H:%i:%s') AS last_ts " +
    `FROM translate_events ${where.sql} GROUP BY title ORDER BY n DESC, title LIMIT ${TOP_LIMIT}`,
    where.params
  );
  return rows.map((r) => ({ title: r.title, requests: num(r.n), users: num(r.users), lastTs: r.last_ts }));
}

/** Users with a request in the last ACTIVE_WINDOW_MINUTES (ignores range and filters) */
async function queryActiveNow() {
  const since = formatDateTime(Date.now() - ACTIVE_WINDOW_MINUTES * 60 * 1000);
  const [row] = await db.query(
    'SELECT COUNT(DISTINCT username) AS users FROM translate_events WHERE ts >= ?',
    [since]
  );
  return { minutes: ACTIVE_WINDOW_MINUTES, users: num(row.users) };
}

//#endregion

/**
 * Every bucket from the first to the last, with zeros where there was no request.
 * @param {Array<{bucket: string}>} rows
 * @param {number} startLocal
 * @param {number} endLocal inclusive local date
 * @param {string} unit
 * @param {object} [zeros] the counts of a bucket without rows
 */
function fillBuckets(rows, startLocal, endLocal, unit, zeros = { requests: 0, users: 0, newUsers: 0 }) {
  const byBucket = new Map(rows.map((r) => [r.bucket, r]));
  const out = [];
  for (let b = bucketStart(startLocal, unit); b <= endLocal; b = nextBucket(b, unit)) {
    const key = formatDate(b);
    out.push(byBucket.get(key) || { bucket: key, ...zeros });
    if (out.length > MAX_BUCKETS) {
      throw new StatsQueryError('Too many points for this range; choose a larger unit.', 'too_many_buckets');
    }
  }
  return out;
}

/** UTC 'YYYY-MM-DD HH:mm:ss' -> local midnight (wall-clock ms) of that moment */
function utcTextToLocalDate(text, offset) {
  const ms = Date.parse(String(text).replace(' ', 'T') + 'Z') + offset * 60 * 1000;
  return ms - (ms % DAY_MS);
}

/** Every bucket of the range, or of all time from the first to the last event */
function fullSeries(p, range, summary, rows, zeros) {
  if (range) return fillBuckets(rows, range.from, range.to, p.unit, zeros);
  if (!summary.firstTs) return [];
  return fillBuckets(rows, utcTextToLocalDate(summary.firstTs, p.offset), utcTextToLocalDate(summary.lastTs, p.offset),
    p.unit, zeros);
}

/**
 * A report for one range and filter set, kept for CACHE_TTL_MS: what load() gives, with
 * the parameters it is for.
 * @param {(p: object, range: object|null, previousRange: object|null) => Promise<object>} load
 *   previousRange: the period of the same length right before the range (null for all time)
 * @returns {(query: Record<string, unknown>) => Promise<object>} takes the request query string
 */
function createReport(load) {
  const cache = new Map();
  return async (query) => {
    const p = parseParams(query);
    const key = JSON.stringify(p);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;

    const range = p.from !== null ? { from: p.from, to: p.to } : null;
    let previousRange = null;
    if (range) {
      const days = Math.round((range.to - range.from) / DAY_MS) + 1;
      previousRange = { from: range.from - days * DAY_MS, to: range.from - DAY_MS };
    }
    const report = await load(p, range, previousRange);
    const data = {
      params: {
        tz: p.tz,
        unit: p.unit,
        from: range ? formatDate(range.from) : null,
        to: range ? formatDate(range.to) : null,
        user: p.user,
        title: p.title
      },
      previousRange: previousRange ? { from: formatDate(previousRange.from), to: formatDate(previousRange.to) } : null,
      ...report,
      generatedAt: new Date().toISOString()
    };

    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), data });
    return data;
  };
}

/** Everything the dashboard shows */
const getDashboard = createReport(async (p, range, previousRange) => {
  const where = buildWhere(p, range);
  // The pool has 2 connections; the rest wait in its queue
  const [summary, previous, series, heatmap, topUsers, topTitles, activeNow] = await Promise.all([
    querySummary(where),
    previousRange ? querySummary(buildWhere(p, previousRange)) : null,
    queryTimeseries(p, range),
    queryHeatmap(p, where),
    queryTopUsers(where),
    queryTopTitles(where),
    queryActiveNow()
  ]);
  return { summary, previous, activeNow, timeseries: fullSeries(p, range, summary, series), heatmap, topUsers, topTitles };
});

module.exports = {
  TIMEZONES,
  UNITS,
  StatsQueryError,
  TOP_LIMIT,
  getDashboard,
  // for the other reports (statsCiteService.js)
  createReport,
  buildWhere,
  bucketExpr,
  fullSeries,
  num,
  // exported for tests
  parseParams,
  fillBuckets
};
