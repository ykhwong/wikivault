// Article counts of Korean Wikipedia for the v2 status bar (GET /api/v2/article-count),
// counted in the Wiki Replicas (kowiki_p.page), which only Wikimedia Cloud can reach.
//
// Both numbers are rows of namespace 0: every page, and every page that is not a
// redirect. Pages without links are counted too, so the second number may differ from
// Special:Statistics.
//
// Config and the driver are loaded on the first query, so the class can be tested
// without npm install.

// page_is_redirect IN (0, 1) lets the query use the index
// page_redirect_namespace_len (page_is_redirect, page_namespace, page_len)
const COUNT_SQL =
  'SELECT page_is_redirect AS is_redirect, COUNT(*) AS pages FROM page ' +
  'WHERE page_is_redirect IN (0, 1) AND page_namespace = 0 GROUP BY page_is_redirect';

/**
 * Runs the count on the replica. One connection per query, closed right after:
 * the replicas do not want idle connections, and queries are rare (see CACHE_MS).
 * @returns {Promise<{ is_redirect: number, pages: bigint|number }[]>}
 */
async function queryReplica() {
  const fs = require('fs').promises;
  const mariadb = require('mariadb');
  const CONFIG = require('../config');
  const { parseCnf } = require('./dbConfig');

  const { HOST, PORT, NAME, QUERY_TIMEOUT_S } = CONFIG.WIKI_REPLICA;
  // Always the Toolforge credentials, also when WikiVault's own data is in another database
  const cnf = parseCnf(await fs.readFile(CONFIG.DB.REPLICA_CNF_PATH, 'utf8'));
  const conn = await mariadb.createConnection({
    host: HOST,
    port: PORT,
    user: cnf.user,
    password: cnf.password,
    database: NAME,
    connectTimeout: 10000
  });
  try {
    return await conn.query(`SET STATEMENT max_statement_time = ${QUERY_TIMEOUT_S} FOR ${COUNT_SQL}`);
  } finally {
    await conn.end().catch(() => {});
  }
}

class ArticleCounter {
  /**
   * @param {{ query?: () => Promise<object[]>, cacheMs?: number, now?: () => number }} [options]
   */
  constructor({ query = queryReplica, cacheMs = 60 * 1000, now = Date.now } = {}) {
    this.query = query;
    this.cacheMs = cacheMs;
    this.now = now;
    this.cached = null;
    this.running = null;
  }

  /**
   * Counts, at most cacheMs old. Requests that arrive during a query share it.
   * @returns {Promise<{ total: number, nonRedirects: number, countedAt: number }>} countedAt: ms since the epoch
   */
  get() {
    if (this.cached && this.now() - this.cached.countedAt < this.cacheMs) return Promise.resolve(this.cached);
    if (!this.running) {
      this.running = this.count().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  async count() {
    const rows = await this.query();
    // COUNT(*) comes as a BigInt
    const pages = (redirect) => {
      const row = rows.find((r) => Number(r.is_redirect) === redirect);
      return row ? Number(row.pages) : 0;
    };
    const nonRedirects = pages(0);
    // No articles at all is a broken answer, not a count to show
    if (!nonRedirects) throw new Error('The replica returned no articles');
    this.cached = { total: nonRedirects + pages(1), nonRedirects, countedAt: this.now() };
    return this.cached;
  }
}

const counter = new ArticleCounter();

module.exports = {
  ArticleCounter,
  getArticleCounts: () => counter.get()
};
