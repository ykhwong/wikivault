// node --test tests/citeSuggest.test.js   (from server/; needs no npm install)
// 출처 제안: which articles are suggested, and when the list is read again
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');

let api; // (host, params) → answer
const asked = [];
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'dotenv') return { config() {} };
  if (/config\/logger$/.test(request)) return { serverLogger: { info() {}, warn() {}, error() {} } };
  if (/\.\/wikiService$/.test(request)) {
    return {
      apiUrlForHost: (host) => `https://${host}/w/api.php`,
      postWikiApi: async (url, params) => {
        const host = new URL(url).host.slice(0, 2);
        asked.push([host, params]);
        return api(host, params);
      }
    };
  }
  return load.call(this, request, ...rest);
};
const CONFIG = require('../src/config');
const FILE = require.resolve('../src/services/citeSuggestService');
const fresh = () => {
  delete require.cache[FILE];
  asked.length = 0;
  return require(FILE).getCiteSuggestions;
};
const realNow = Date.now;
test.after(() => { Module._load = load; });
test.afterEach(() => { Date.now = realNow; });
const later = (ms) => { const now = Date.now() + ms; Date.now = () => now; };

const page = (index, title, source) => ({ index, title, ...(source && { langlinks: [{ lang: 'en', title: source }] }) });
const cites = { templates: [{ title: 'Template:Cite web' }] };

test('articles with an English one that cites sources, best known first', async () => {
  api = (host) => (host === 'ko'
    ? { query: { pages: [page(3, '사과', 'Apple'), page(1, '에펠탑', 'eiffel Tower'), page(2, '없음'), page(4, '초코파이', 'Choco pie')] } }
    : {
      query: {
        normalized: [{ from: 'eiffel Tower', to: 'Eiffel Tower' }],
        redirects: [{ from: 'Eiffel Tower', to: 'The Eiffel Tower' }],
        pages: [{ title: 'The Eiffel Tower', ...cites }, { title: 'Apple', ...cites }, { title: 'Choco pie' }]
      }
    });
  const get = fresh();
  const [a, b] = await Promise.all([get(), get()]);
  assert.deepEqual(a, [{ title: '에펠탑', source: 'eiffel Tower' }, { title: '사과', source: 'Apple' }]);
  assert.equal(a, b);
  assert.deepEqual(asked.map(([host]) => host), ['ko', 'en']);
});

test('50 English titles per request; those that cannot be looked up stay', async () => {
  const pages = Array.from({ length: 120 }, (_, i) => page(i, 'ㄱ' + i, 'T' + i));
  api = (host, params) => {
    if (host === 'ko') return { query: { pages } };
    const titles = params.titles.split('|');
    if (titles[0] === 'T50') throw new Error('timeout');
    return { query: { pages: titles.map((title) => ({ title })) } };
  };
  const list = await fresh()();
  assert.deepEqual(asked.slice(1).map(([, p]) => p.titles.split('|').length), [50, 50, 20]);
  assert.deepEqual([list.length, list[0].source], [50, 'T50']);
});

test('an old list is given while a new one is read, and stays when that fails', async () => {
  let title = '하나';
  api = (host) => {
    if (!title) throw new Error('offline');
    return { query: { pages: host === 'ko' ? [page(1, title, 'One')] : [{ title: 'One', ...cites }] } };
  };
  const get = fresh();
  await get();
  title = '둘';
  later(CONFIG.UPDATE_INTERVAL);
  assert.equal((await get())[0].title, '하나');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await get())[0].title, '둘');
  title = null;
  later(CONFIG.UPDATE_INTERVAL);
  await get();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await get())[0].title, '둘');
});

test('without any list the answer is null, and the wiki is not asked again at once', async () => {
  api = () => ({ error: { info: 'ratelimited' } });
  const get = fresh();
  assert.equal(await get(), null);
  assert.equal(await get(), null);
  assert.equal(asked.length, 1);
  later(60 * 1000);
  api = (host) => ({ query: { pages: host === 'ko' ? [page(1, '하나', 'One')] : [{ title: 'One', ...cites }] } });
  assert.equal((await get()).length, 1);
});
