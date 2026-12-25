// node --test tests/statsReports.test.js   (from server/; needs no npm install)
// The reports of the statistics page, with a stand-in for the database
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');

const asked = [];
let answer; // (sql, params) → rows
const load = Module._load;
Module._load = function (request, ...rest) {
  if (/statsDb$/.test(request)) return { query: async (sql, params) => { asked.push({ sql, params }); return answer(sql, params); } };
  return load.call(this, request, ...rest);
};
const { getDashboard, StatsQueryError } = require('../src/services/statsQueryService');
const { getCiteReport } = require('../src/services/statsCiteService');
test.after(() => { Module._load = load; });
test.beforeEach(() => { asked.length = 0; });

const NOTHING = { n: 0, users: 0, titles: 0, first_ts: null, last_ts: null, duration_ms: null };

test('출처 찾기: verdicts, statuses and savings of a period', async () => {
  answer = (sql, params) => {
    if (sql.includes('AS tokens_in')) {
      // Sums come as strings (DECIMAL), and as null without rows
      return params[0] === '2026-12-19 15:00:00' ? [{
        searches: '3', users: 2n, titles: 2n, ok: '1', part: '1', quick_only: '0', failed: '1', sentences: '20',
        matches: '8', partials: '4', conflicts: '2', saved: '3', adopted: '1', duration_ms: '12000.4', tokens_in: '3000', tokens_out: '300',
        first_ts: '2026-12-20 14:00:00', last_ts: '2026-12-21 15:20:00'
      }] : [{ ...NOTHING, searches: null, saved: null }];
    }
    if (sql.includes(' AS b,')) return [{ b: '2026-12-21', searches: '3', users: 2n, saved: null }];
    return [{ name: sql.includes('GROUP BY username') ? 'Ted' : '에펠탑', searches: '3', others: 2n, saved: '3', last_ts: 't' }];
  };
  const report = await getCiteReport({ from: '2026-12-20', to: '2026-12-22', user: ' Ted ' });
  assert.deepEqual(report.summary.verdicts, { match: 8, partial: 4, conflict: 2, none: 6 });
  assert.deepEqual(report.summary.statuses, { ok: 1, partial: 1, quick_only: 0, failed: 1 });
  assert.deepEqual([report.summary.searches, report.summary.savedRefs, report.summary.adopted, report.summary.durationMs], [3, 3, 1, 12000]);
  assert.deepEqual(report.previousRange, { from: '2026-12-17', to: '2026-12-19' });
  assert.deepEqual([report.previous.searches, report.previous.durationMs, report.previous.verdicts.none], [0, null, 0]);
  assert.deepEqual(report.timeseries, [
    { bucket: '2026-12-20', searches: 0, users: 0, savedRefs: 0 },
    { bucket: '2026-12-21', searches: 3, users: 2, savedRefs: 0 },
    { bucket: '2026-12-22', searches: 0, users: 0, savedRefs: 0 }
  ]);
  assert.deepEqual(report.topUsers, [{ username: 'Ted', titles: 2, searches: 3, savedRefs: 3, lastTs: 't' }]);
  assert.deepEqual(report.topTitles, [{ title: '에펠탑', users: 2, searches: 3, savedRefs: 3, lastTs: 't' }]);
  // Korean midnights in UTC; what the request says is never part of the SQL
  assert.ok(asked.every(({ sql, params }) => sql.includes('cite_events') && !sql.includes('Ted') && params[2] === 'Ted'));
  assert.deepEqual(asked[0].params.slice(0, 2), ['2026-12-19 15:00:00', '2026-12-22 15:00:00']);
  // Kept for a moment
  const count = asked.length;
  assert.equal(await getCiteReport({ from: '2026-12-20', to: '2026-12-22', user: 'Ted' }), report);
  assert.equal(asked.length, count);
});

test('출처 찾기: all time runs from the first event to the last, and may be empty', async () => {
  answer = (sql) => (sql.includes('AS tokens_in')
    ? [{ ...NOTHING, searches: 2, first_ts: '2026-12-10 01:00:00', last_ts: '2026-12-21 16:00:00' }]
    : sql.includes(' AS b,') ? [{ b: '2026-12-07', searches: 1, users: 1, saved: 0 }] : []);
  const weeks = await getCiteReport({ unit: 'week' });
  assert.deepEqual(weeks.timeseries.map((r) => [r.bucket, r.searches]), [['2026-12-07', 1], ['2026-12-14', 0], ['2026-12-21', 0]]);
  assert.equal(weeks.previous, null);
  answer = (sql) => (sql.includes('AS tokens_in') ? [NOTHING] : []);
  assert.deepEqual((await getCiteReport({ unit: 'month' })).timeseries, []);
  await assert.rejects(getCiteReport({ from: '2026-13-01' }), StatsQueryError);
});

test('the dashboard answers as before', async () => {
  answer = (sql) => {
    if (sql.includes('AS first_ts, DATE_FORMAT(MAX')) return [{ n: 5n, users: 2n, titles: 3n, first_ts: '2026-12-20 01:00:00', last_ts: '2026-12-20 02:00:00' }];
    if (sql.includes('AS new_users')) return [{ b: '2026-12-20', n: 5n, users: 2n, new_users: 1n }];
    if (sql.includes('AS wd')) return [{ wd: 6, h: 10, n: 5n }];
    if (sql.includes('GROUP BY username ORDER')) return [{ username: 'Ted', n: 5n, titles: 3n, last_ts: 't' }];
    if (sql.includes('GROUP BY title')) return [{ title: 'Paris', n: 5n, users: 2n, last_ts: 't' }];
    return [{ users: 1n }];
  };
  const { generatedAt, heatmap, ...data } = await getDashboard({ from: '2026-12-19', to: '2026-12-20', tz: 'UTC' });
  assert.equal(heatmap[6][10], 5);
  assert.ok(generatedAt);
  const summary = { requests: 5, users: 2, titles: 3, firstTs: '2026-12-20 01:00:00', lastTs: '2026-12-20 02:00:00' };
  assert.deepEqual(data, {
    params: { tz: 'UTC', unit: 'day', from: '2026-12-19', to: '2026-12-20', user: null, title: null },
    previousRange: { from: '2026-12-17', to: '2026-12-18' },
    summary,
    previous: summary,
    activeNow: { minutes: 15, users: 1 },
    timeseries: [
      { bucket: '2026-12-19', requests: 0, users: 0, newUsers: 0 },
      { bucket: '2026-12-20', requests: 5, users: 2, newUsers: 1 }
    ],
    topUsers: [{ username: 'Ted', requests: 5, titles: 3, lastTs: 't' }],
    topTitles: [{ title: 'Paris', requests: 5, users: 2, lastTs: 't' }]
  });
  assert.ok(asked.every(({ sql }) => sql.includes('translate_events')));
});
