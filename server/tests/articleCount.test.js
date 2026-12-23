// node --test tests/articleCount.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { ArticleCounter } = require('../src/services/articleCountService');

const ROWS = [{ is_redirect: 0, pages: 700n }, { is_redirect: 1, pages: 500n }];

test('total includes redirects; BigInt counts become JSON-safe numbers', async () => {
  const c = new ArticleCounter({ query: async () => ROWS, now: () => 1000 });
  const r = await c.get();
  assert.deepEqual(r, { total: 1200, nonRedirects: 700, countedAt: 1000 });
  assert.doesNotThrow(() => JSON.stringify(r));
});

test('cached for cacheMs, then counted again', async () => {
  let now = 0;
  let queries = 0;
  const c = new ArticleCounter({ query: async () => { queries++; return ROWS; }, cacheMs: 100, now: () => now });
  await c.get();
  now = 99;
  await c.get();
  assert.equal(queries, 1);
  now = 100;
  assert.equal((await c.get()).countedAt, 100);
  assert.equal(queries, 2);
});

test('simultaneous requests share one query', async () => {
  let queries = 0;
  const c = new ArticleCounter({ query: async () => { queries++; return ROWS; } });
  await Promise.all([c.get(), c.get(), c.get()]);
  assert.equal(queries, 1);
});

test('a failure is not cached', async () => {
  let fail = true;
  const c = new ArticleCounter({ query: async () => { if (fail) throw new Error('down'); return ROWS; } });
  await assert.rejects(c.get(), /down/);
  fail = false;
  assert.equal((await c.get()).total, 1200);
});

test('an empty answer is an error', async () => {
  const c = new ArticleCounter({ query: async () => [] });
  await assert.rejects(c.get(), /no articles/);
});
