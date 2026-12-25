// node --test tests/translateQuota.test.js   (from server/; needs no npm install)
// The daily limit: GET /api/translate/quota, and what counts as a call in POST /api/translate.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const TIERS = {
  settings: {
    default_max_calls_per_day: 0,
    tiers: [
      { name: 'admins', groups: ['sysop'], max_calls_per_day: -1 },
      { name: 'users', users: ['Ten', 'Banned'], max_calls_per_day: 2 }
    ]
  },
  blocklist: { users: ['Banned'] }
};

// The packages are not installed for tests. express: only collects the handlers; axios: the
// two wiki requests of the limit check, and nothing else (a translation fails after it was counted).
const routes = {};
const anything = () => new Proxy(function () {}, { get: (t, key) => (key === Symbol.toPrimitive ? () => '' : anything()), apply: () => anything(), construct: () => anything() });
const stubs = {
  express: { Router: () => ({ get: (p, fn) => { routes['GET ' + p] = fn; }, post: (p, fn) => { routes['POST ' + p] = fn; } }) },
  axios: {
    get: async (url, { params } = {}) => {
      if (String(url).includes('CheckPageJSON')) return { data: JSON.stringify(TIERS) };
      if (params?.list === 'users') {
        return { data: { query: { users: [{ userid: 1, groups: params.ususers === 'Admin' ? ['sysop'] : ['user'], rights: [] }] } } };
      }
      throw new Error('offline');
    },
    post: async () => { throw new Error('offline'); },
    create: () => stubs.axios
  },
  dotenv: { config() {} }
};
const load = Module._load;
Module._load = function (request, ...rest) {
  if (stubs[request]) return stubs[request];
  if (/^[./]/.test(request) || path.isAbsolute(request) || Module.isBuiltin(request)) {
    // No log files and no database
    if (/config\/logger$/.test(request)) return { serverLogger: { info() {}, warn() {}, error() {}, debug() {} } };
    if (/translateEventStore$/.test(request)) return { recordTranslateEvent() {} };
    return load.call(this, request, ...rest);
  }
  return anything();
};
const CONFIG = require('../src/config');
const usageFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wikivault-')), 'usage.json');
CONFIG.API.TRANSLATE_USAGE_FILE = usageFile;
// The route writes ./debug_translate.info
const startDir = process.cwd();
process.chdir(path.dirname(usageFile));
require('../src/routes/translate');
const tracker = require('../src/utils/requestTracker');
Module._load = load;
test.after(() => {
  process.chdir(startDir);
  fs.rmSync(path.dirname(usageFile), { recursive: true });
});

function call(route, req) {
  return new Promise((resolve) => {
    const res = { statusCode: 200, set() {}, setHeader() {}, status(code) { this.statusCode = code; return this; }, json(body) { resolve({ status: this.statusCode, body }); } };
    routes[route]({ body: {}, ...req }, res);
  });
}
const quota = async (username) => (await call('GET /translate/quota', { wikiUser: { username } })).body;
const translate = (username) => call('POST /translate', { body: { username, prompt: 'Text', title: 'T' } });

test('what is left, by tier', async () => {
  assert.deepEqual(await quota('Ten'), { status: 'ok', state: 'ok', limit: 2, used: 0, remaining: 2 });
  assert.deepEqual(await quota('Admin'), { status: 'ok', state: 'ok', limit: null, used: 0, remaining: null });
  assert.equal((await quota('Nobody')).state, 'not_allowed');
  assert.equal((await quota('Banned')).state, 'blocked');
});

test('without a token: 401, whatever the request says', async () => {
  assert.equal((await call('GET /translate/quota', { body: { username: 'Ten' } })).status, 401);
});

test('three translations at once: the fourth is refused, not counted, and ends none of the three', async () => {
  for (let i = 0; i < 3; i++) tracker.startRequest('Ten', '/api/translate');
  for (let i = 0; i < 2; i++) {
    const { status, body } = await translate('Ten');
    assert.equal(status, 429);
    assert.equal(body.code, undefined);
  }
  assert.equal((await quota('Ten')).used, 0);
  assert.equal(tracker.getActiveRequests().length, 3);
  for (let i = 0; i < 3; i++) tracker.endRequest('Ten');
});

test('counted until none is left; the refusal has its reason as a code', async () => {
  assert.equal((await translate('Ten')).status, 500); // nothing can be reached: counted all the same
  assert.equal((await quota('Ten')).remaining, 1);
  await translate('Ten');
  assert.deepEqual(await quota('Ten'), { status: 'ok', state: 'used_up', limit: 2, used: 2, remaining: 0 });
  const refused = await translate('Ten');
  assert.equal(refused.status, 429);
  assert.equal(refused.body.code, 'used_up');
  assert.equal((await quota('Ten')).used, 2);
  assert.equal((await translate('Banned')).body.code, 'blocked');
  assert.equal(tracker.getActiveRequests().length, 0);
});
