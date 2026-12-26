// node --test tests/cite.test.js   (from server/; needs no npm install)
// /api/v2/cite: the two steps, what is refused, and what counts as a search
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const LIMITS = {
  settings: {
    default_max_calls_per_day: 0,
    tiers: [
      { name: 'a', users: ['Two', 'Banned'], max_calls_per_day: 50, max_cite_calls_per_day: 2 },
      { name: 'b', users: ['Same'], max_calls_per_day: 3 },
      { name: 'c', users: ['Ted'], max_calls_per_day: -1 }
    ]
  },
  blocklist: { users: ['Banned'] }
};
const PAGE = `Ada was born in 1815.<ref name="a">{{cite web|url=https://a.example|title=Life}}</ref> She wrote notes.{{sfn|Lee|2001|p=3}} She met Bab.{{sfn|Gone|1999}}
== Sources ==
{{cite book|last=Lee|year=2001|title=Notes}}`;

// Answers of the models by thinking level: 'minimal', 'second' (the other model), 'deep'
let answers;
let asked;
let page;
let holdDeep;
let tried;   // what the Korean Wikipedia shows for a footnote: (its text) → html, or null when offline
let parses;
const events = [];
const routes = {};
const axios = {
  create: () => axios,
  get: async (url, { params } = {}) => {
    if (String(url).includes('CheckPageJSON')) return { data: JSON.stringify(LIMITS) };
    if (params?.list === 'users') return { data: { query: { users: [{ userid: 1, groups: ['user'], rights: [] }] } } };
    return { data: { query: { pages: {} } } };
  },
  post: async (url, body, options) => {
    if (body instanceof URLSearchParams) {
      if (body.get('action') === 'parse') {
        parses++;
        if (!tried) throw new Error('offline');
        return { data: { parse: { text: body.get('text').replace(/(WVBEGIN\d+WV)([\s\S]*?)(?=WVEND)/g, (all, mark, inner) => mark + tried(inner)) } } };
      }
      if (url.startsWith('https://ko.')) return { data: { query: { pages: body.get('titles').split('|').map((title) => ({ title })) } } };
      if (page === 'offline') throw new Error('offline');
      return { data: { query: { pages: [page === null ? { title: 'A', missing: true } : { title: 'Ada', revisions: [{ revid: 7, slots: { main: { content: page } } }] }] } } };
    }
    assert.ok(options.headers['x-goog-api-key']);
    assert.ok(!url.includes('key='));
    const level = body.generationConfig.thinkingConfig?.thinkingLevel || (url.includes('lite') ? 'second' : 'deep');
    asked.push(level);
    if (level === 'deep' && holdDeep) await holdDeep;
    if (!answers[level]) throw new Error('failed');
    return { data: { candidates: [{ content: { parts: [{ text: JSON.stringify(answers[level]) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 1, thoughtsTokenCount: 2 } } };
  }
};
const stubs = {
  express: { Router: () => ({ get: (p, ...fns) => { routes['GET ' + p] = fns; }, post: (p, ...fns) => { routes['POST ' + p] = fns; } }) },
  axios,
  dotenv: { config() {} },
  bottleneck: class { schedule(fn) { return fn(); } counts() { return {}; } }
};
process.env.GEMINI_API_KEY = 'test';
const load = Module._load;
Module._load = function (request, ...rest) {
  if (stubs[request]) return stubs[request];
  if (/config\/logger$/.test(request)) return { serverLogger: { info() {}, warn() {}, error() {}, debug() {} } };
  if (/citeEventStore$/.test(request)) return { recordCiteEvent: (e) => events.push(e) };
  return load.call(this, request, ...rest);
};
const CONFIG = require('../src/config');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wikivault-'));
CONFIG.API.CITE_USAGE_FILE = path.join(dir, 'cite.json');
CONFIG.API.TRANSLATE_USAGE_FILE = path.join(dir, 'translate.json');
require('../src/routes/cite');
const tracker = require('../src/utils/requestTracker');
Module._load = load;
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test.beforeEach(() => {
  const same = (note = '') => [{ k: 1, e: [1], note, verdict: 'same' }, { k: 2, e: [2], note, verdict: 'same' }, { k: 3, e: [3], note, verdict: 'same' }];
  answers = { minimal: same(), second: same(), deep: same() };
  asked = [];
  page = PAGE;
  holdDeep = null;
  tried = (inner) => inner;
  parses = 0;
  events.length = 0;
});

const BODY = {
  title: '에이다',
  source: { host: 'en.wikipedia.org', title: 'Ada' },
  sentences: [{ id: 's1', text: '에이다는 1815년에 태어났다.', section: '' }, { id: 's2', text: '주석을 썼다.' }, { id: 's3', text: '배브를 만났다.' }]
};

async function call(route, { username = 'Ted', body, leaveAfter } = {}) {
  const out = { status: 200, chunks: [], events: [] };
  const res = {
    set() { return res; },
    status(n) { out.status = n; return res; },
    json(data) { out.json = data; },
    write(text) { out.chunks.push(text); res.destroyed = out.chunks.length === leaveAfter; },
    end() { res.writableEnded = true; }
  };
  const run = async (fns) => {
    if (!fns.length) return;
    let next = false;
    await fns[0]({ body, wikiUser: username ? { username } : undefined }, res, () => { next = true; });
    if (next) await run(fns.slice(1));
  };
  out.done = run(routes[route]);
  if (!body?.leaveOpen) await out.done;
  out.read = () => out.chunks.map((c) => /^event: (\w+)\ndata: (.*)\n\n$/.exec(c)).map((m) => [m[1], JSON.parse(m[2])]);
  return out;
}
const usage = () => { try { return Object.values(JSON.parse(fs.readFileSync(CONFIG.API.CITE_USAGE_FILE, 'utf8')))[0]; } catch { return {}; } };

test('source, quick, deep and end, with footnotes for the Korean Wikipedia', async () => {
  const before = usage().Ted || 0;
  const read = (await call('POST /find', { body: BODY })).read();
  assert.deepEqual(read.map(([name]) => name), ['source', 'quick', 'deep', 'end']);
  assert.equal(read[0][1].revid, 7);
  const quick = read[1][1];
  assert.deepEqual(quick.results.map((r) => [r.id, r.verdict, r.checked]), [['s1', 'match', false], ['s2', 'match', false], ['s3', 'match', false]]);
  assert.deepEqual(quick.results[0].evidence, [{ text: 'Ada was born in 1815.', section: '', place: 'sentence', footnotes: ['f1'] }]);
  assert.deepEqual(quick.footnotes.map((f) => [f.id, f.name, f.wikitext, f.problem]), [
    ['f1', 'a', '<ref>{{웹 인용|url=https://a.example|title=Life}}</ref>', null],
    ['f2', '', '<ref>{{서적 인용|last=Lee|year=2001|title=Notes|page=3}}</ref>', null],
    ['f3', '', null, 'short']
  ]);
  assert.equal(read[2][1].status, 'ok');
  assert.ok(read[2][1].results.every((r) => r.checked));
  assert.deepEqual(asked.sort(), ['deep', 'minimal', 'second']);
  assert.equal(usage().Ted, before + 1);
  const { duration_ms, run_id, ...event } = events[0];
  assert.deepEqual(event, { username: 'Ted', title: '에이다', kind: 'find', source_lang: 'en', status: 'ok', sentence_count: 3, match_count: 3, partial_count: 0, conflict_count: 0, tokens_in: 30, tokens_out: 9 });
  assert.equal(run_id, read[0][1].run_id);
});

test('the quick result does not wait for the deep one, which corrects it', async () => {
  let release;
  holdDeep = new Promise((resolve) => { release = resolve; });
  answers.deep = [{ k: 1, e: [1], note: '한국어 1815년, 영어 1816년', verdict: 'conflict' }, answers.deep[1], answers.deep[2]];
  const out = await call('POST /find', { body: { ...BODY, leaveOpen: true } });
  while (out.chunks.length < 2) await new Promise((r) => setTimeout(r, 5));
  assert.equal(out.read()[1][0], 'quick');
  assert.equal(events.length, 0);
  release();
  await out.done;
  assert.equal(out.read()[2][1].results[0].verdict, 'conflict');
  assert.equal(out.read()[2][1].results[0].note, '한국어 1815년, 영어 1816년');
});

test('when the deep check fails the quick result stays', async () => {
  answers.deep = null;
  const read = (await call('POST /find', { body: BODY })).read();
  assert.equal(read[2][1].status, 'failed');
  assert.deepEqual(read[2][1].results, read[1][1].results);
  assert.equal(events[0].status, 'quick_only');
});

test('when the quick check fails the deep one is still sent; when all fail it is an error', async () => {
  answers.minimal = answers.second = null;
  let read = (await call('POST /find', { body: BODY })).read();
  assert.deepEqual(read.map(([name]) => name), ['source', 'deep', 'end']);
  answers.deep = null;
  read = (await call('POST /find', { body: BODY })).read();
  assert.deepEqual(read.map(([name]) => name), ['source', 'error', 'end']);
  assert.equal(read[1][1].code, 'ai_failed');
  assert.equal(events[1].status, 'failed');
});

test('a search goes on and is recorded when the browser leaves', async () => {
  const out = await call('POST /find', { body: BODY, leaveAfter: 1 });
  assert.deepEqual(out.read().map(([name]) => name), ['source']);
  assert.equal(events[0].status, 'ok');
  assert.equal(tracker.getActiveRequests().length, 0);
});

test('what cannot be searched is refused, and not counted', async () => {
  const before = usage().Ted;
  const refused = async (body, status, code, username) => {
    const out = await call('POST /find', { body, username });
    assert.deepEqual([out.status, out.json.code], [status, code]);
  };
  await refused(BODY, 401, 'auth_required', null);
  await refused({ ...BODY, title: 'A|B' }, 400, 'bad_request');
  await refused({ ...BODY, sentences: [] }, 400, 'bad_request');
  await refused({ ...BODY, sentences: Array.from({ length: 31 }, (_, i) => ({ id: String(i), text: '가.' })) }, 400, 'bad_request');
  await refused({ ...BODY, sentences: [BODY.sentences[0], BODY.sentences[0]] }, 400, 'bad_request');
  await refused({ ...BODY, source: { host: 'evil.example', title: 'A' } }, 400, 'unsupported_source');
  await refused({ ...BODY, source: { host: 'fr.wikipedia.org', title: 'A' } }, 400, 'unsupported_source');
  await refused(undefined, 400, 'bad_request');
  page = null;
  await refused(BODY, 404, 'source_missing');
  page = 'No footnotes here.';
  await refused(BODY, 422, 'no_footnotes');
  page = 'offline';
  await refused(BODY, 502, 'source_unavailable');
  assert.deepEqual(asked, []);
  assert.equal(usage().Ted, before);
  assert.equal(events.length, 0);
  assert.equal(tracker.getActiveRequests().length, 0);
});

test('at most three requests of a user at once', async () => {
  for (let i = 0; i < 3; i++) tracker.startRequest('Ted', 'x');
  const out = await call('POST /find', { body: BODY });
  for (let i = 0; i < 3; i++) tracker.endRequest('Ted');
  assert.deepEqual([out.status, out.json.code], [429, 'too_many_requests']);
});

test('a limit of its own, else that of translations; counted apart from those', async () => {
  const quota = async (username) => (await call('GET /quota', { username })).json;
  assert.deepEqual(await quota('Two'), { status: 'ok', state: 'ok', limit: 2, used: 0, remaining: 2 });
  assert.equal((await quota('Same')).limit, 3);
  assert.equal((await quota('Banned')).state, 'blocked');
  assert.equal((await quota('Other')).state, 'not_allowed');
  await call('POST /find', { username: 'Two', body: BODY });
  await call('POST /find', { username: 'Two', body: BODY });
  const out = await call('POST /find', { username: 'Two', body: BODY });
  assert.deepEqual([out.status, out.json.code], [429, 'used_up']);
  assert.equal(fs.existsSync(CONFIG.API.TRANSLATE_USAGE_FILE), false);
});

test('saved footnotes are recorded for the user\'s own searches only', async () => {
  const [[, { run_id }]] = (await call('POST /find', { body: BODY })).read();
  events.length = 0;
  assert.equal((await call('POST /saved', { body: { run_id, saved: 2 }, username: 'Two' })).status, 404);
  assert.equal((await call('POST /saved', { body: { run_id, saved: -1 } })).status, 400);
  assert.equal((await call('POST /saved', { body: { run_id, saved: 5000 } })).status, 200);
  assert.deepEqual(events, [{ username: 'Ted', title: '에이다', kind: 'save', run_id, source_lang: 'en', saved_refs: 100 }]);
});

const JA_PAGE = `エイダは1815年に生まれた。<ref name="a">{{cite web|和書|url=https://a.example|title=人生|accessdate=2020年1月2日}}</ref>覚書を書いた。<ref>{{cite web|url=https://b.example|title=B|謎=1}}</ref>会った。{{sfn|山田|1999}}
== 参考文献 ==
* 本`;
const JA_BODY = { ...BODY, source: { host: 'ja.wikipedia.org', title: 'エイダ' } };
const problems = (data) => data.footnotes.map((f) => [f.id, f.wikitext, f.problem]);

test('a Japanese page: its footnotes are tried on the Korean Wikipedia, and those with an error held back', async () => {
  page = JA_PAGE;
  tried = (inner) => (inner.includes('謎') ? '<cite>B</cite> <span style="display:none" class="error citation-comment">?</span>' : '<cite>A</cite>');
  const read = (await call('POST /find', { body: JA_BODY })).read();
  assert.deepEqual(read.map(([name]) => name), ['source', 'quick', 'deep', 'end']);
  assert.equal(read[1][1].results[1].evidence[0].text, '覚書を書いた。');
  assert.deepEqual(problems(read[1][1]), [
    ['f1', '<ref>{{웹 인용|url=https://a.example|title=人生|accessdate=2020-01-02}}</ref>', null], ['f2', null, 'params'], ['f3', null, 'short']
  ]);
  assert.equal(parses, 1);
  assert.equal(events[0].source_lang, 'ja');
});

test('footnotes that could not be tried are held back, and tried again for the deep check', async () => {
  page = JA_PAGE;
  tried = null;
  let release;
  holdDeep = new Promise((resolve) => { release = resolve; });
  const out = await call('POST /find', { body: { ...JA_BODY, leaveOpen: true } });
  while (out.chunks.length < 2) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(problems(out.read()[1][1]).map((p) => p[2]), ['unchecked', 'unchecked', 'short']);
  tried = () => '<a href="/x" class="new" title="틀:없음 (없는 문서)">틀:없음</a>';
  release();
  await out.done;
  assert.deepEqual(problems(out.read()[2][1]).map((p) => p[2]), ['template', 'template', 'short']);
});

test('English footnotes are not held back by it', async () => {
  tried = null;
  const read = (await call('POST /find', { body: BODY })).read();
  assert.deepEqual(problems(read[2][1]).map((p) => p[2]), [null, null, 'short']);
  assert.equal(parses, 0);
});
