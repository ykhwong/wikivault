const CONFIG = require('../config');
const { serverLogger } = require('../config/logger');
const { apiUrlForHost, postWikiApi } = require('./wikiService');

// 출처 제안: Korean articles tagged as needing sources whose English article has sources to
// offer. The better known ones: one search gives the first 500 of about 6,400, by page
// views and incoming links. The list is made when somebody asks and it is an hour old; they
// get the old one meanwhile.

const CATEGORY = '출처가 필요한 글';
const SOURCE_API = apiUrlForHost('en.wikipedia.org');
const BATCH = CONFIG.REQUEST.MAX_BATCH_SIZE;
const PARALLEL = 3;
// An English article with one of these has a source that can be cited in Korean too
const CITATIONS = ['Cite web', 'Cite book', 'Cite news', 'Cite journal'].map((name) => 'Template:' + name).join('|');
const RETRY_MS = 60 * 1000;

/** Those of the English titles whose article is there but cites nothing that can be used */
async function withoutSources(titles) {
  const without = new Set();
  const look = async (batch) => {
    try {
      const { query } = await postWikiApi(SOURCE_API, {
        action: 'query', titles: batch.join('|'), redirects: 1, prop: 'templates', tltemplates: CITATIONS, tllimit: 'max'
      });
      const to = new Map([...(query.normalized || []), ...(query.redirects || [])].map((r) => [r.from, r.to]));
      const cited = new Set(query.pages.filter((p) => p.templates).map((p) => p.title));
      batch.forEach((title) => {
        const normal = to.get(title) || title;
        if (!cited.has(to.get(normal) || normal)) without.add(title);
      });
    } catch (err) {
      // These stay in the list: a search says so when there is nothing to find
      serverLogger.warn('Cite suggestions: sources could not be looked up', { message: err.message, code: err.code });
    }
  };
  const batches = [];
  for (let i = 0; i < titles.length; i += BATCH) batches.push(titles.slice(i, i + BATCH));
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (batches.length) await look(batches.shift());
  }));
  return without;
}

/** @returns {Promise<{ title: string, source: string }[]>} source: the English title */
async function fetchSuggestions() {
  const data = await postWikiApi(CONFIG.API.KO_WIKI_URL, {
    action: 'query',
    generator: 'search',
    // Lists have next to no sentences to look for
    gsrsearch: `incategory:"${CATEGORY}" -intitle:목록`,
    gsrnamespace: 0,
    gsrqiprofile: 'popular_inclinks_pv',
    gsrlimit: 500,
    prop: 'langlinks',
    lllang: 'en',
    lllimit: 500
  });
  if (!data.query?.pages) throw new Error(data.error?.info || 'No pages in the answer');
  const pages = data.query.pages
    .sort((a, b) => a.index - b.index)
    .filter((p) => p.langlinks?.length)
    .map((p) => ({ title: p.title, source: p.langlinks[0].title }));
  const without = await withoutSources(pages.map((p) => p.source));
  return pages.filter((p) => !without.has(p.source));
}

let cached = null; // { pages, at }
let fetching = null;
let failedAt = 0;

function refresh() {
  if (!fetching) {
    fetching = fetchSuggestions()
      .then((pages) => { cached = { pages, at: Date.now() }; })
      .catch((err) => {
        failedAt = Date.now();
        serverLogger.warn('Cite suggestions could not be read', { message: err.message, code: err.code });
      })
      .finally(() => { fetching = null; });
  }
  return fetching;
}

/** @returns {Promise<{ title: string, source: string }[]|null>} null when there is no list yet */
async function getCiteSuggestions() {
  const old = !cached || Date.now() - cached.at >= CONFIG.UPDATE_INTERVAL;
  if (old && Date.now() - failedAt >= RETRY_MS) {
    const done = refresh();
    if (!cached) await done;
  }
  return cached && cached.pages;
}

module.exports = { getCiteSuggestions };
