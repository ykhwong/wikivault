const db = require('./statsDb');
const { TOP_LIMIT, createReport, buildWhere, bucketExpr, fullSeries, num } = require('./statsQueryService');

// Aggregates over cite_events (출처 찾기) for the statistics page. A row is a search
// (kind 'find') or a report of footnotes saved from one (kind 'save', same run_id); each
// counts in the period it happened in.

const FIND = "kind = 'find'";
const SUM_IF = (condition) => `SUM(CASE WHEN ${condition} THEN 1 ELSE 0 END)`;
const LAST_TS = "DATE_FORMAT(MAX(ts), '%Y-%m-%d %H:%i:%s') AS last_ts";

async function querySummary(where) {
  // A failed search has no verdicts, so its sentences are not counted
  const [row] = await db.query(
    `SELECT ${SUM_IF(FIND)} AS searches, COUNT(DISTINCT CASE WHEN ${FIND} THEN username END) AS users, ` +
    `COUNT(DISTINCT CASE WHEN ${FIND} THEN title END) AS titles, ` +
    `${SUM_IF("status = 'ok'")} AS ok, ${SUM_IF("status = 'partial'")} AS part, ` +
    `${SUM_IF("status = 'quick_only'")} AS quick_only, ${SUM_IF("status = 'failed'")} AS failed, ` +
    "SUM(CASE WHEN status <> 'failed' THEN sentence_count END) AS sentences, " +
    'SUM(match_count) AS matches, SUM(partial_count) AS partials, SUM(conflict_count) AS conflicts, ' +
    'SUM(saved_refs) AS saved, ' +
    `${SUM_IF(`${FIND} AND run_id IN (SELECT run_id FROM cite_events WHERE kind = 'save')`)} AS adopted, ` +
    "AVG(CASE WHEN status <> 'failed' THEN duration_ms END) AS duration_ms, " +
    'SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out, ' +
    `DATE_FORMAT(MIN(ts), '%Y-%m-%d %H:%i:%s') AS first_ts, ${LAST_TS} FROM cite_events ${where.sql}`,
    where.params
  );
  const sentences = num(row.sentences);
  const found = { match: num(row.matches), partial: num(row.partials), conflict: num(row.conflicts) };
  return {
    searches: num(row.searches),
    users: num(row.users),
    titles: num(row.titles),
    // Searches some footnote of which was saved, whenever that was
    adopted: num(row.adopted),
    savedRefs: num(row.saved),
    // null: nothing to take the average of
    durationMs: row.duration_ms === null ? null : Math.round(num(row.duration_ms)),
    statuses: { ok: num(row.ok), partial: num(row.part), quick_only: num(row.quick_only), failed: num(row.failed) },
    sentences,
    verdicts: { ...found, none: Math.max(0, sentences - found.match - found.partial - found.conflict) },
    tokens: { in: num(row.tokens_in), out: num(row.tokens_out) },
    firstTs: row.first_ts || null,
    lastTs: row.last_ts || null
  };
}

async function queryTimeseries(p, where) {
  const rows = await db.query(
    `SELECT ${bucketExpr('ts', p)} AS b, ${SUM_IF(FIND)} AS searches, ` +
    `COUNT(DISTINCT CASE WHEN ${FIND} THEN username END) AS users, SUM(saved_refs) AS saved ` +
    `FROM cite_events ${where.sql} GROUP BY b ORDER BY b`,
    where.params
  );
  return rows.map((r) => ({ bucket: r.b, searches: num(r.searches), users: num(r.users), savedRefs: num(r.saved) }));
}

/** The users or titles with the most searches. others: the column counted beside them */
async function queryTop(column, others, where) {
  const rows = await db.query(
    `SELECT ${column} AS name, ${SUM_IF(FIND)} AS searches, COUNT(DISTINCT ${others}) AS others, ` +
    `SUM(saved_refs) AS saved, ${LAST_TS} FROM cite_events ${where.sql} ` +
    `GROUP BY ${column} ORDER BY searches DESC, saved DESC, ${column} LIMIT ${TOP_LIMIT}`,
    where.params
  );
  return rows.map((r) => ({
    name: r.name, searches: num(r.searches), others: num(r.others), savedRefs: num(r.saved), lastTs: r.last_ts
  }));
}

/** Everything the 출처 찾기 tab shows */
const getCiteReport = createReport(async (p, range, previousRange) => {
  const where = buildWhere(p, range);
  const [summary, previous, series, users, titles] = await Promise.all([
    querySummary(where),
    previousRange ? querySummary(buildWhere(p, previousRange)) : null,
    queryTimeseries(p, where),
    queryTop('username', 'title', where),
    queryTop('title', 'username', where)
  ]);
  return {
    summary,
    previous,
    timeseries: fullSeries(p, range, summary, series, { searches: 0, users: 0, savedRefs: 0 }),
    topUsers: users.map(({ name, others, ...u }) => ({ username: name, titles: others, ...u })),
    topTitles: titles.map(({ name, others, ...t }) => ({ title: name, users: others, ...t }))
  };
});

module.exports = { getCiteReport };
