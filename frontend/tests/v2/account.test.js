// Tests for the account button of the title bar (frontend/v2/74-account.js): what it says and
// what its menu has when logged out, with a temporary account, and with and without WikiVault.
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../v2/74-account.js'), 'utf8');

function h(tag, props, ...children) {
	return {
		tag, props: props || {}, hidden: !!(props && props.hidden), children, attributes: {},
		setAttribute(name, value) { this.attributes[name] = value; }
	};
}

/** user: name on the wiki or null; named: false for a temporary account; userinfo: what the wiki says later */
function setup({ user = 'Tester', named = !!user, session = false, login = async () => ({ username: user }), userinfo = null } = {}) {
	const log = [];
	const listeners = {};
	const focus = [];
	const WV = {
		CONST: { HOME_WIKI: 'kowiki' },
		h, icon: (name, cls) => h('span', { class: cls }),
		session,
		events: { on: (name, fn) => { listeners[name] = fn; } },
		auth: {
			hasSession: () => WV.session,
			whenVerified: async () => WV.session,
			login: () => { log.push('popup'); return login(WV); },
			logout: () => { WV.session = false; listeners.login(false); }
		},
		dialog: {
			alert: async (text) => { log.push('alert ' + text); },
			confirm: async (text) => { log.push('confirm ' + text); return true; }
		},
		notify: (text) => log.push('notify ' + text),
		openExternal: (url) => log.push('external ' + url),
		uri: { wiki: (wiki, title) => 'wiki://' + wiki + '/' + title },
		wikiUrl: (wiki, title) => 'https://' + wiki + '/' + title,
		redirects: { open: (uri) => log.push('open ' + uri) },
		special: {
			openAbout: (...args) => log.push('about ' + args.join(' ')),
			openPage: (...args) => log.push('page ' + args.join(' '))
		}
	};
	const mw = {
		config: { get: (k) => ({ wgUserName: user, wgFormattedNamespaces: { 2: '사용자', 3: '사용자토론' } })[k] },
		user: { isNamed: () => named },
		Api: class { async get() { return { query: { userinfo } }; } }
	};
	const window = {
		addEventListener: (name, fn) => focus.push(fn),
		removeEventListener: (name, fn) => focus.splice(focus.indexOf(fn), 1)
	};
	const location = { reload: () => log.push('reload') };
	new Function('WV', 'mw', 'window', 'location', SOURCE)(WV, mw, window, location);
	return { WV, account: WV.account, log, focus };
}

const labels = (entries) => entries.map((e) => (e === '-' ? '-' : e.label));
const PAGES = ['사용자 문서', '토론', '기여'];
const LISTS = ['-', '저장된 항목', '주시문서에 대한 바뀜 목록']; // not for temporary accounts

test('logged out of the wiki: a link to its login page in a new browser tab', () => {
	const { account } = setup({ user: null });
	const button = account.create();
	assert.equal(button.tag, 'a');
	assert.equal(button.props.href, 'https://kowiki/Special:UserLogin');
	assert.equal(button.props.target, '_blank');
});

test('without a WikiVault login: a dot, the login first, and the pages all the same', async () => {
	const { account } = setup();
	const button = account.create();
	assert.equal(account.dot.hidden, true); // not known yet
	await null; await null;
	assert.equal(account.dot.hidden, false);
	assert.match(button.attributes['aria-label'], /Tester · WikiVault에 로그인하지 않음/);
	assert.deepEqual(labels(account.entries()), ['WikiVault 로그인', '-', ...PAGES, ...LISTS]);
});

test('with a WikiVault login: no dot, and the logout; the button follows it', async () => {
	const { account, log } = setup({ session: true });
	account.create();
	await null; await null;
	assert.equal(account.dot.hidden, true);
	const entries = account.entries();
	assert.deepEqual(labels(entries), ['WikiVault 로그인됨', '-', ...PAGES, ...LISTS, '-', 'WikiVault 로그아웃']);
	assert.equal(entries[0].enabled, false);
	entries.at(-1).run();
	assert.equal(account.dot.hidden, false);
	assert.match(log[0], /위키백과 로그인은 그대로/);
});

test('a temporary account: the login of the wiki instead of WikiVault, no dot', async () => {
	const { account } = setup({ user: '~2026-1', named: false });
	account.create();
	await null; await null;
	assert.equal(account.dot.hidden, true);
	assert.deepEqual(labels(account.entries()), ['위키백과 로그인', '-', ...PAGES]);
});

test('the pages are those of kowiki, as tabs and as links', () => {
	const { account, log } = setup({ user: 'A?B' });
	const pages = account.pageEntries();
	assert.deepEqual(pages.map((p) => p.href),
		['https://kowiki/사용자:A?B', 'https://kowiki/사용자토론:A?B', 'https://kowiki/Special:Contributions/A?B']);
	pages.forEach((p) => p.run());
	assert.deepEqual(log, ['open wiki://kowiki/사용자:A?B', 'open wiki://kowiki/사용자토론:A?B', 'about kowiki Contributions A?B']);
});

test('the saved pages and the watchlist: tabs of kowiki', () => {
	const { account, log } = setup();
	const lists = account.listEntries().slice(1);
	assert.deepEqual(lists.map((p) => p.href), ['https://kowiki/Special:Saved', 'https://kowiki/Special:Watchlist']);
	lists.forEach((p) => p.run());
	assert.deepEqual(log, ['page kowiki Saved', 'page kowiki Watchlist']);
});

test('login: the popup at once, then what came of it', async () => {
	const good = setup({ login: async (WV) => { WV.session = true; return { username: 'Tester' }; } });
	const done = good.account.login();
	assert.deepEqual(good.log, ['popup']);
	await done;
	assert.match(good.log[1], /^notify Tester 님으로/);

	const failed = setup({ login: async () => { throw new Error('팝업이 차단되었습니다.'); } });
	await failed.account.login();
	assert.match(failed.log[1], /^alert .*팝업이 차단/);

	const other = setup({ login: async () => ({ username: 'Other' }) }); // no session is kept
	await other.account.login();
	assert.match(other.log[1], /^alert .*Other.*Tester/);
});

test('back from the login page of the wiki: offers to load the page again, once', async () => {
	const userinfo = { anon: true, name: '127.0.0.1' };
	const { account, log, focus } = setup({ user: null, userinfo });
	account.awaitWikiLogin();
	account.awaitWikiLogin();
	assert.equal(focus.length, 1);
	await focus[0]();
	assert.deepEqual(log, []); // still logged out
	delete userinfo.anon;
	userinfo.name = 'Tester';
	await focus[0]();
	assert.match(log[0], /^confirm Tester 님으로/);
	assert.equal(log[1], 'reload');
	assert.equal(focus.length, 0);
});

test('the ☰ of a phone has the same entries, in the form of the menu bar', () => {
	const { account } = setup({ session: true });
	const group = account.sheetItem({ sheetGroup: (label, items) => ({ label, items: items() }) });
	assert.equal(group.label, '계정: Tester');
	assert.deepEqual(labels(group.items), labels(account.entries()));
	assert.equal(group.items[0].run, undefined); // shown disabled
	assert.equal(group.items[0].checked(), true);

	const anon = setup({ user: null });
	const entry = anon.account.sheetItem(null);
	entry.run();
	assert.deepEqual(anon.log, ['external https://kowiki/Special:UserLogin']);
});
