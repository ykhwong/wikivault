// Tests for frontend/v2/59-translate-quota.js, and for what 59-translate.js says when the
// server refuses a translation because none is left.
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SOURCE = ['59-translate-quota.js', '59-translate.js']
	.map((f) => fs.readFileSync(path.join(__dirname, '../../v2', f), 'utf8')).join('\n;\n');

const OK = { state: 'ok', limit: 10, used: 3, remaining: 7 };
const answer = (status, body) => ({ ok: status === 200, status, json: async () => body });

/** fetch: (url, init) => answer; verified: is there a WikiVault login? */
function setup(fetch, verified = true) {
	const emitted = [];
	const WV = {
		CONST: { MAIN_URI: 'https://server.test', API: { TRANSLATE: '/api/translate', TRANSLATE_QUOTA: '/api/translate/quota', CITE_QUOTA: '/api/v2/cite/quota' }, WIKIS: {} },
		auth: { whenVerified: async () => verified, headers: (h) => ({ ...h, Authorization: 'Bearer t' }), handleUnauthorized() {} },
		events: { emit: (name, value) => { emitted.push([name, value]); } }
	};
	new Function('WV', 'mw', 'fetch', 'console', SOURCE)(WV, { config: { get: () => 'Tester' } }, fetch, { warn() {} });
	return { WV, quota: WV.translateQuota, emitted };
}

test('read with the login, kept and told', async () => {
	const calls = [];
	const { quota, emitted } = setup(async (url, init) => { calls.push([url, init.headers.Authorization]); return answer(200, OK); });
	assert.deepEqual(await quota.refresh(), OK);
	assert.deepEqual(calls, [['https://server.test/api/translate/quota', 'Bearer t']]);
	assert.deepEqual(emitted, [['quota', OK]]);
});

test('no login: the server is not asked, and there is nothing to show', async () => {
	const { quota, emitted } = setup(async () => { throw new Error('asked'); }, false);
	assert.equal(await quota.refresh(), null);
	assert.deepEqual(emitted, [['quota', null]]);
});

test('no answer: null, and the last number stays', async () => {
	const answers = [answer(200, OK), answer(503, {}), answer(200, { state: 'new' })];
	const { quota, emitted } = setup(async () => answers.shift());
	await quota.refresh();
	assert.equal(await quota.refresh(), null);
	assert.equal(await quota.refresh(), null);
	assert.deepEqual(quota.current, OK);
	assert.equal(emitted.length, 1);
});

test('an expired token hides the number', async () => {
	const { quota, emitted } = setup(async () => answer(401, {}));
	assert.equal(await quota.refresh(), null);
	assert.deepEqual(emitted, [['quota', null]]);
});

test('a late answer does not replace that of a later request', async () => {
	const waiting = [];
	const { quota } = setup(() => new Promise((resolve) => waiting.push(resolve)));
	const first = quota.refresh();
	const second = quota.refresh();
	await new Promise((resolve) => setImmediate(resolve));
	const later = { ...OK, used: 4, remaining: 6 };
	waiting[1](answer(200, later));
	await second;
	waiting[0](answer(200, OK));
	await first;
	assert.deepEqual(quota.current, later);
});

test('labels, and when there is no AI translation', () => {
	const { quota } = setup();
	const usedUp = { state: 'used_up', limit: 10, used: 10, remaining: 0 };
	const none = { state: 'not_allowed', limit: 0, used: 0, remaining: 0 };
	const unlimited = { state: 'ok', limit: null, used: 42, remaining: null };
	const blocked = { state: 'blocked', limit: null, used: 0, remaining: null };
	assert.deepEqual([OK, usedUp, none, unlimited, blocked].map((q) => [quota.label(q), quota.unavailable(q)]), [
		['AI 번역 7/10회 남음', false], ['AI 번역 0/10회 남음', true], ['AI 번역 사용 불가', true],
		['AI 번역 42회 (제한 없음)', false], ['AI 번역 사용 불가', true]
	]);
	assert.match(quota.reason('used_up', 10), /횟수\(10회\)를 모두 사용했습니다/);
	assert.equal(quota.reason('ok'), '');
	assert.equal(quota.reason(undefined), '');
	assert.equal(quota.left(OK), '7/10회 남음');
	assert.deepEqual(quota.details(unlimited), []);
	assert.deepEqual(quota.details(none), [quota.reason('not_allowed')]);
});

test('searches for sources are read and shown apart from translations', async () => {
	const left = { state: 'ok', limit: 50, used: 17, remaining: 33 };
	const { WV, quota, emitted } = setup(async (url) => answer(200, url.endsWith('/api/v2/cite/quota') ? left : OK));
	await Promise.all([quota.refresh(), WV.citeQuota.refresh()]);
	assert.deepEqual([quota.current, WV.citeQuota.current], [OK, left]);
	assert.deepEqual(Object.fromEntries(emitted), { quota: OK, 'cite-quota': left });
	assert.equal(quota.label(OK), 'AI 번역 7/10회 남음');
	assert.equal(WV.citeQuota.label(left), 'AI 출처 찾기 33/50회 남음');
	assert.match(quota.details(OK).join('\n'), /^오늘 AI 번역을 3회 사용했습니다/);
	assert.match(WV.citeQuota.details(left).join('\n'), /^오늘 AI 출처 찾기를 17회 사용했습니다[^]*따로 셉니다/);
	assert.doesNotMatch(WV.citeQuota.details({ state: 'used_up', limit: 50, used: 50, remaining: 0 }).join('\n'), /고속 번역|섹션/);
});

async function refused(status, body) {
	const { WV, emitted } = setup(async (url) => (url.endsWith('/quota') ? answer(200, OK) : answer(status, body)));
	const result = await WV.translate.stream({ beginStream() {} }, {}, '');
	await new Promise((resolve) => setImmediate(resolve));
	return { ...result, emitted };
}

test('a refused translation says why, and the number is read again', async () => {
	const usedUp = await refused(429, { error: 'Daily limit reached', code: 'used_up' });
	assert.equal(usedUp.state, 'failed');
	assert.match(usedUp.message, /오늘의 AI 번역 횟수를 모두 사용했습니다/);
	assert.doesNotMatch(usedUp.message, /Daily|진행 중인/);
	assert.equal(usedUp.emitted.length, 1);
	assert.match((await refused(403, { error: 'Access denied', code: 'blocked' })).message, /차단된 계정/);
	// Three translations at once: no code
	assert.match((await refused(429, { error: 'active' })).message, /진행 중인 번역이 끝난 뒤/);
});
