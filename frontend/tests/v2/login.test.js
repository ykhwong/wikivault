// Tests for the event of the WikiVault login (frontend/v2/24-login.js, around the real
// shared/auth.js), and for who listens to it: the cloud space and the quotas.
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
const SOURCE = read('shared/auth.js') + '\n;\n' + read('v2/24-login.js');
const KEY = 'wikivault_auth_session';
const SERVER = 'https://server.test';

const saved = (token = 'old') => JSON.stringify({ token, exp: Date.now() + 1e9, username: 'Tester', userId: 7, wikiCsrf: 'csrf+\\' });

/**
 * stored: the session in localStorage; valid: what the wiki says about its CSRF token;
 * source: what runs (v1 has shared/auth.js without 24-login.js)
 */
function setup({ stored = null, valid = true, source = SOURCE } = {}) {
	const store = new Map(stored ? [[KEY, stored]] : []);
	const localStorage = {
		getItem: (k) => (store.has(k) ? store.get(k) : null),
		setItem: (k, v) => store.set(k, v),
		removeItem: (k) => store.delete(k)
	};
	const handlers = {};
	const popups = [];
	const window = {
		location: { origin: 'https://ko.wikipedia.org' },
		crypto: { getRandomValues: (bytes) => bytes.fill(1) },
		addEventListener: (name, fn) => { (handlers[name] = handlers[name] || []).push(fn); },
		removeEventListener: (name, fn) => { handlers[name] = (handlers[name] || []).filter((f) => f !== fn); },
		open: (url) => { const popup = { closed: false, url, focus() {} }; popups.push(popup); return popup; }
	};
	const mw = {
		config: { get: (k) => ({ wgUserName: 'Tester', wgUserId: 7 })[k] },
		loader: { using: () => Promise.resolve() },
		user: { tokens: { get: () => 'csrf+\\' } },
		notify() {},
		Api: class { get() { return Promise.resolve({ checktoken: { result: valid ? 'valid' : 'invalid' } }); } }
	};
	const events = [];
	const WV = { CONST: { MAIN_URI: SERVER }, events: { emit: (name, value) => events.push([name, value]) } };
	new Function('WV', 'mw', 'window', 'localStorage', source)(WV, mw, window, localStorage);
	const fire = (name, event) => (handlers[name] || []).slice().forEach((fn) => fn(event));
	/** The popup reports back */
	const answer = (data) => fire('message', {
		origin: SERVER,
		data: { type: 'wikivault-oauth', state: new URL(popups.at(-1).url).searchParams.get('state'), ...data }
	});
	return { WV, events, store, popups, fire, answer };
}

const NEW = { token: 'new', exp: Date.now() + 1e9, username: 'Tester' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test('finding out at the start is no change', async () => {
	for (const options of [{}, { stored: saved() }, { stored: saved(), valid: false }]) {
		const { WV, events } = setup(options);
		assert.equal(await WV.auth.whenVerified(), !!options.stored && options.valid !== false);
		await WV.auth.whenVerified();
		assert.deepEqual(events, []);
	}
});

test('login: the popup opens within the click, the event comes once it is done', async () => {
	const { WV, events, popups, answer } = setup();
	await WV.auth.whenVerified();
	const login = WV.auth.login();
	assert.equal(popups.length, 1); // nothing was awaited before
	assert.deepEqual(events, []);
	answer(NEW);
	assert.equal((await login).username, 'Tester');
	assert.deepEqual(events, [['login', true]]);
	assert.equal(WV.auth.hasSession(), true);
});

test('login: told even when nobody asked before', async () => {
	const { WV, events, answer } = setup();
	const login = WV.auth.login();
	answer(NEW);
	await login;
	assert.deepEqual(events, [['login', true]]);
});

test('a login that fails changes nothing and says why', async () => {
	const { WV, events, answer } = setup();
	await WV.auth.whenVerified();
	const login = WV.auth.login();
	answer({ error: '로그인이 취소되었습니다.' });
	await assert.rejects(login, /취소/);
	assert.deepEqual(events, []);
});

test('logout and a session refused by the server are told once', async () => {
	for (const name of ['logout', 'handleUnauthorized']) {
		const { WV, events, store } = setup({ stored: saved() });
		await WV.auth.whenVerified();
		WV.auth[name]();
		WV.auth[name]();
		assert.deepEqual(events, [['login', false]]);
		assert.equal(store.has(KEY), false);
	}
});

test('another tab: its logout and its login count here too', async () => {
	const { WV, events, store, fire } = setup({ stored: saved() });
	await WV.auth.whenVerified();

	store.delete(KEY);
	fire('storage', { key: KEY });
	assert.deepEqual(events, [['login', false]]);
	assert.equal(WV.auth.hasSession(), false); // not kept in memory

	store.set(KEY, saved('other tab'));
	fire('storage', { key: KEY });
	await settle();
	assert.deepEqual(events, [['login', false], ['login', true]]);

	fire('storage', { key: 'something else' });
	await settle();
	assert.equal(events.length, 2);
});

test('v1, which has no 24-login.js: a logout in another tab counts there too', async () => {
	const source = read('shared/auth.js') + '\n;\nWV.auth = createWikiVaultAuth(WV.CONST.MAIN_URI);';
	for (const key of [KEY, null]) {
		const { WV, store, popups, fire, answer } = setup({ stored: saved(), source });
		await WV.auth.whenVerified();
		assert.equal(WV.auth.hasSession(), true);

		fire('storage', { key: 'something else' });
		assert.equal(WV.auth.hasSession(), true);

		store.delete(KEY);
		fire('storage', { key });
		assert.equal(WV.auth.hasSession(), false);
		assert.deepEqual(WV.auth.headers(), {}); // no token goes out
		let ran = false;
		WV.auth.ensureLogin(() => { ran = true; });
		assert.equal(ran, false);
		assert.equal(popups.length, 1); // asks for the login instead
		answer({ error: '취소' }); // ends the wait for the popup
	}
});

test('v1: a login in another tab is used at once', async () => {
	const source = read('shared/auth.js') + '\n;\nWV.auth = createWikiVaultAuth(WV.CONST.MAIN_URI);';
	const { WV, store, fire } = setup({ stored: saved(), source });
	await WV.auth.whenVerified();
	store.set(KEY, saved('other tab'));
	fire('storage', { key: KEY });
	assert.equal(await WV.auth.whenVerified(), true);
	assert.deepEqual(WV.auth.headers(), { Authorization: 'Bearer other tab' });
});

test('the cloud space and the quotas follow the event', () => {
	const files = read('v2/27-file-spaces.js');
	assert.match(files, /events\.on\('login', \(\) => WV\.events\.emit\('space', 'cloud'\)\)/);

	const handlers = {};
	const WV = { CONST: { NOTIFICATION_REFRESH_MS: 1 }, events: { on: (name, fn) => { handlers[name] = fn; } } };
	new Function('WV', 'mw', 'window', 'setInterval', read('v2/70-statusbar.js'))(
		WV, { user: { isAnon: () => false } }, { addEventListener() {} }, () => 0);
	let refreshed = 0;
	const quota = { EVENT: 'quota', refresh: () => { refreshed++; } };
	Object.assign(WV.statusbar, { quotas: [quota, quota], startCursor() {}, refreshArticles() {}, refresh() {} });
	WV.statusbar.start();
	assert.equal(refreshed, 2);
	handlers.login(true);
	assert.equal(refreshed, 4);
});
