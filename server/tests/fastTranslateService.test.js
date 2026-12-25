// node --test tests/fastTranslateService.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

// The real request is never made here, so axios need not be installed
const load = Module._load;
Module._load = (name, ...rest) => (name === 'axios' ? {} : load(name, ...rest));
const { translateStrings, translateWikitext } = require('../src/services/fastTranslateService');
Module._load = load;
const { extractRefs } = require('../src/utils/refMarkers');

const sleep = async () => {};
const failure = (status) => Object.assign(new Error('HTTP ' + status), { response: { status } });

test('long pages go in several requests, and come back in order', async () => {
  const strings = Array.from({ length: 250 }, (_, i) => 'x'.repeat(i) + i);
  const sizes = [];
  const result = await translateStrings(strings, 'en', {
    sleep, request: async (batch) => { sizes.push(batch.join('').length); return batch.map((s) => s + '!'); }
  });
  assert.deepEqual(result, strings.map((s) => s + '!'));
  assert.ok(sizes.length > 2 && Math.max(...sizes) <= 8000);
  assert.deepEqual(await translateStrings([], 'en', { request: async () => assert.fail() }), []);
});

test('tries again when Google is busy, not when it refuses', async () => {
  let calls = 0;
  assert.deepEqual(await translateStrings(['a'], 'en', {
    sleep, request: async () => { if (++calls < 3) throw failure(429); return ['b']; }
  }), ['b']);
  calls = 0;
  await assert.rejects(translateStrings(['a'], 'en', { sleep, request: async () => { calls++; throw failure(403); } }));
  assert.equal(calls, 1);
  await assert.rejects(translateStrings(['a', 'b'], 'en', { sleep, request: async () => ['only one'] }), /Unexpected answer/);
});

test('language codes: those of Google, guessed when it does not know one', async () => {
  const used = [];
  const request = async (batch, source) => { used.push(source); if (source === 'xx') throw failure(400); return batch; };
  for (const lang of ['simple', 'fr', 'xx']) await translateStrings(['a'], lang, { sleep, request });
  assert.deepEqual(used, ['en', 'fr', 'xx', 'auto']);
});

test('footnotes come back with Korean names', async () => {
  const refs = extractRefs('Foo.<ref name="a">{{Cite web|title=T|author-link=Paris}}</ref> Bar<ref name="a"/>');
  const text = await translateWikitext(
    { text: refs.text, refs, refTemplates: new Map([['cite web', '웹 인용']]), koLinks: ['Paris → 파리'] },
    'en', [], { sleep, request: async (batch) => batch.map((s) => ({ 'Foo.': '푸.', Bar: '바' }[s])) }
  );
  assert.equal(text, '푸.<ref name="a">{{웹 인용|title=T|author-link=파리}}</ref> 바<ref name="a"/>');
});
