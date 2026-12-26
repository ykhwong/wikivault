// node --test tests/suggestDescription.test.js   (from server/; needs no npm install)
// What the suggested pages are about, in Korean: Wikidata first, then one machine translation for all
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');

let api;       // (host, params) → answer
let translate; // (strings) → translations
const asked = [];
const sent = [];
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'dotenv') return { config() {} };
  if (/config\/logger$/.test(request)) return { serverLogger: { info() {}, warn() {}, error() {} } };
  if (/\.\/fastTranslateService$/.test(request)) {
    return { translateStrings: async (strings, source) => { sent.push([strings, source]); return translate(strings); } };
  }
  if (/\.\/wikiService$/.test(request)) {
    return {
      apiUrlForHost: (host) => `https://${host}/w/api.php`,
      postWikiApi: async (url, params) => {
        const host = new URL(url).host.split('.')[0];
        asked.push([host, params]);
        return api(host, params);
      }
    };
  }
  return load.call(this, request, ...rest);
};
test.after(() => { Module._load = load; });
const FILE = require.resolve('../src/services/suggestDescriptionService');
const fresh = () => {
  delete require.cache[FILE];
  asked.length = sent.length = 0;
  return require(FILE);
};
const lists = (...titles) => ({ bothJaZh: titles, eitherJaZh: [], multiLang: [] });

/** @param pages title → [English description, item], ko: item → Korean description */
const wikis = (pages, ko = {}) => (host, params) => {
  if (host === 'en') {
    return { query: { pages: params.titles.split('|').map((title) => {
      const [description, item] = pages[title] || [];
      return { title, ...(description && { description }), ...(item && { pageprops: { wikibase_item: item } }) };
    }) } };
  }
  return { entities: Object.fromEntries(params.ids.split('|').map((id) => [id, { descriptions: ko[id] ? { ko: { value: ko[id] } } : {} }])) };
};
const upper = (strings) => strings.map((s) => `번역(${s})`);

test('Wikidata\'s Korean description first; all others go to the translator in one request', async () => {
  const s = fresh();
  api = wikis({ Mine: ['Explosion in India', 'Q1'], Duck: ['Species of bird', 'Q2'], Drake: ['Species of bird', 'Q3'], Day: ['Music & dance', 'Q4'], Bare: [] },
    { Q1: '인도 광산 사고' });
  translate = (strings) => strings.map((x) => (x === 'Species of bird' ? ' 새의 한 <b>종</b>.' : '음악 &amp; 춤'));
  await s.describeSuggestedPages(lists('Mine', 'Duck', 'Drake', 'Day', 'Bare'));
  assert.deepEqual(sent, [[['Species of bird', 'Music &amp; dance'], 'en']]);
  assert.deepEqual(s.getDescriptions(), {
    Mine: { en: 'Explosion in India', ko: '인도 광산 사고' },
    Duck: { en: 'Species of bird', ko: '새의 한 종', machine: true },
    Drake: { en: 'Species of bird', ko: '새의 한 종', machine: true },
    Day: { en: 'Music & dance', ko: '음악 & 춤', machine: true }
  });
});

test('later only what is new is translated, and nothing when nothing is', async () => {
  const s = fresh();
  translate = upper;
  api = wikis({ A: ['a'], B: ['b'], C: ['c'] });
  await s.describeSuggestedPages(lists('A', 'B'));
  await s.describeSuggestedPages(lists('B', 'A'));
  assert.equal(sent.length, 1);
  await s.describeSuggestedPages(lists('B', 'C'));
  assert.deepEqual(sent[1][0], ['c']);
  assert.deepEqual(Object.keys(s.getDescriptions()), ['B', 'C']);
  api = wikis({ B: ['another b'] });
  await s.describeSuggestedPages(lists('B'));
  assert.equal(s.getDescriptions().B.ko, '번역(another b)');
});

test('without the translator the English ones are there, and it is tried again the next time', async () => {
  const s = fresh();
  api = wikis({ A: ['a'] });
  translate = () => { throw new Error('quota'); };
  await s.describeSuggestedPages(lists('A'));
  assert.deepEqual(s.getDescriptions(), { A: { en: 'a' } });
  translate = upper;
  await s.describeSuggestedPages(lists('A'));
  assert.deepEqual(s.getDescriptions(), { A: { en: 'a', ko: '번역(a)', machine: true } });
});

test('a wiki that does not answer: what was known stays; without Wikidata all is translated', async () => {
  const s = fresh();
  translate = upper;
  api = wikis({ A: ['a', 'Q1'] });
  await s.describeSuggestedPages(lists('A'));
  api = () => { throw new Error('timeout'); };
  await s.describeSuggestedPages(lists('A', 'B'));
  assert.deepEqual(s.getDescriptions(), { A: { en: 'a', ko: '번역(a)', machine: true } });
  api = (host, params) => {
    if (host === 'www') throw new Error('timeout');
    return wikis({ B: ['b', 'Q2'] })(host, params);
  };
  await s.describeSuggestedPages(lists('B'));
  assert.equal(s.getDescriptions().B.ko, '번역(b)');
});

test('50 titles and items per request; no list yet: nothing is asked', async () => {
  const s = fresh();
  translate = upper;
  await s.describeSuggestedPages(null);
  assert.equal(asked.length, 0);
  const titles = Array.from({ length: 120 }, (_, i) => 'T' + i);
  api = wikis(Object.fromEntries(titles.map((t, i) => [t, ['d' + i, 'Q' + i]])));
  await s.describeSuggestedPages(lists(...titles));
  assert.deepEqual(asked.map(([host, p]) => [host, (p.titles || p.ids).split('|').length]),
    [['en', 50], ['en', 50], ['en', 20], ['www', 50], ['www', 50], ['www', 20]]);
  assert.equal(sent.length, 1);
});
