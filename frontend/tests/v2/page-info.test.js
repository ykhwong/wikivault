// Tests for 문서 정보 (frontend/v2/29-page-info.js, 64-page-info.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');
const NOW = Date.parse('2026-12-27T12:00:00Z');

const INFO = {
	watchers: 35, pageviews: 1806, pageviews_offset: 30, revisions: 7961, editors: 365,
	creator: 'PuzzletChung', created_at: '2006-06-30T12:00:00Z', created_rev_id: 404221,
	modified_at: '2026-12-21T11:08:10Z', modified_rev_id: 100
};
const PROSE = { characters: 4350, words: 940, references: 26, unique_references: 25 };

function pure() {
	const WV = {};
	new Function('WV', read('29-page-info.js'))(WV);
	return WV.pageInfo;
}

const texts = (rows) => Object.fromEntries(rows.map((r) => [r.key, r.parts.map((p) => p.text).join(' · ')]));

test('addresses: spaces, slashes and question marks in titles', () => {
	const p = pure();
	assert.equal(p.apiUrl('articleinfo', 'en.wikipedia.org', 'AC/DC'), 'https://xtools.wmcloud.org/api/page/articleinfo/en.wikipedia.org/AC%2FDC?format=json');
	assert.equal(p.apiUrl('prose', 'en.wikipedia.org', 'Who is it?'), 'https://xtools.wmcloud.org/api/page/prose/en.wikipedia.org/Who_is_it%3F');
	assert.equal(p.fullUrl('en.wikipedia.org', 'C++'), 'https://xtools.wmcloud.org/pageinfo/en.wikipedia.org/C%2B%2B');
	const views = new URL(p.viewsUrl('ko.wikipedia.org', '제주 & 섬', 30));
	assert.equal(views.searchParams.get('pages'), '제주_&_섬');
	assert.equal(views.searchParams.get('range'), 'latest-30');
});

test('ago: from minutes to years', () => {
	const { ago } = pure();
	const before = (s) => ago(new Date(NOW - s * 1000).toISOString(), NOW);
	const DAY = 86400;
	assert.deepEqual([-5, 59, 60, 3600, DAY - 1, DAY, 29 * DAY, 30 * DAY, 31 * DAY, 364 * DAY, 365 * DAY, 366 * DAY, 800 * DAY].map(before),
		['방금', '방금', '1분 전', '1시간 전', '23시간 전', '1일 전', '29일 전', '1개월 전', '1개월 전', '11개월 전', '1년 전', '1년 전', '2년 전']);
	assert.equal(ago('?', NOW), '–');
});

test('rows: the lines of a page', () => {
	const rows = pure().rows(INFO, PROSE, null, NOW);
	assert.deepEqual(texts(rows), {
		created: '2006-06-30 · PuzzletChung', modified: '6일 전', edits: '7,961회 · 편집자 365명',
		views: '1,806', watchers: '35명', prose: '4,350자 · 940단어', references: '26개'
	});
	assert.deepEqual(rows[1].parts[0].link, { to: 'diff', id: 100 });
});

test('rows: the same lines whatever is missing', () => {
	const { rows } = pure();
	const keys = rows(INFO, PROSE, null, NOW).map((r) => r.key);
	assert.deepEqual(rows(null, null, null, NOW).map((r) => r.key), keys);
	assert.ok(rows(null, null, null, NOW).every((r) => r.parts[0].text === '–'));
	const t = texts(rows(Object.assign({}, INFO, { watchers: null, creator: null, pageviews: 0 }), null, null, NOW));
	assert.equal(t.watchers, '비공개 (적음)');
	assert.equal(t.created, '2006-06-30 · (숨겨진 사용자)');
	assert.equal(t.views, '0');
	assert.equal(t.prose, '–');
});

test('rows: the last edit is the tab\'s own when XTools does not know it yet', () => {
	const { rows, isBehind } = pure();
	const latest = { id: 101, timestamp: '2026-12-27T11:58:00Z' };
	assert.equal(isBehind(INFO, latest), true);
	assert.equal(isBehind(INFO, { id: 100 }), false);
	assert.equal(isBehind(INFO, null), false);
	const row = rows(INFO, PROSE, latest, NOW).find((r) => r.key === 'modified');
	assert.deepEqual(row.parts, [{ text: '2분 전', link: { to: 'diff', id: 101 } }]);
});

test('grade: only a real one', () => {
	const { grade } = pure();
	assert.equal(grade({ assessment: { value: 'C' } }), 'C');
	['???', 'Unknown', '', null].forEach((value) => assert.equal(grade({ assessment: { value } }), ''));
	assert.equal(grade(INFO), '');
});

// --- When XTools is asked ---

/** The panel without a DOM: its drawing is replaced, its timers are the test's */
function panel(answer) {
	const timers = [];
	const asked = [];
	const WV = {
		loading: { TEXT: '…' },
		PREVIEW_URI: 'wv://preview',
		WikiPageView: class {},
		CONST: { STORAGE_KEYS: {} },
		storage: { set() {} },
		events: { on() {} },
		isSpecialTitle: (t) => /^특수:/.test(t),
		wiki: { exists: () => true, host: () => 'ko.wikipedia.org', siteinfo: async () => ({ namespaces: { 2: { name: '사용자' } } }) },
		special: { aliases: async () => ({}) },
		changesPanel: { seen: true, canBeSeen() { return this.seen; } },
		tabs: { tab: null, active() { return this.tab; } }
	};
	const fakeFetch = async (url) => {
		asked.push(decodeURIComponent(url).replace(/^.*\/page\/(\w+)\/[^/]+\//, '$1:').replace(/\?.*$/, ''));
		return answer(url);
	};
	const set = (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; };
	const clear = (t) => { const i = timers.indexOf(t); if (i !== -1) timers.splice(i, 1); };
	new Function('WV', 'console', read('20-uri.js') + read('29-page-info.js'))(WV, console);
	new Function('WV', 'fetch', 'setTimeout', 'clearTimeout', 'console', read('64-page-info.js'))(WV, fakeFetch, set, clear, { warn() {} });
	const p = WV.pageInfoPanel;
	p.element = {};
	p.out = {};
	p.collapsed = false;
	p.applyCollapsed = () => {};
	p.draw = () => {};
	return {
		WV, p, asked,
		wait: () => (timers.length ? timers[0].ms : null),
		open(title, revision) {
			const view = new WV.WikiPageView();
			view.doc = revision ? { title, exists: true, revision } : null;
			WV.tabs.tab = { uri: 'wiki://kowiki/' + title, view };
			p.sync();
		},
		async run() {
			timers.splice(0).forEach((t) => t.fn());
			await new Promise((resolve) => setImmediate(resolve));
			await new Promise((resolve) => setImmediate(resolve));
		}
	};
}

const good = async (url) => ({ ok: true, status: 200, json: async () => (url.includes('/prose/') ? PROSE : INFO) });

test('passing through tabs asks only for the one that stays, and once', async () => {
	const t = panel(good);
	t.open('가');
	t.open('나');
	await t.run();
	assert.deepEqual(t.asked, ['articleinfo:나', 'prose:나']);
	t.p.sync();
	assert.equal(t.wait(), null);
	t.open('가');
	await t.run();
	t.open('나');
	assert.equal(t.wait(), null);
	assert.equal(t.asked.length, 4);
	assert.equal(t.p.kept.get('kowiki/나').userPrefix, '사용자');
});

test('folded, hidden, special and missing pages ask nothing', () => {
	const t = panel(good);
	t.p.collapsed = true;
	t.open('가');
	assert.equal(t.wait(), null);
	t.p.collapsed = false;
	t.WV.changesPanel.seen = false;
	t.p.sync();
	assert.equal(t.wait(), null);
	t.WV.changesPanel.seen = true;
	t.p.sync();
	assert.equal(t.wait(), t.p.DWELL_MS);
	t.open('특수:최근바뀜');
	assert.equal(t.wait(), null);
	t.open('없음');
	t.WV.tabs.tab.view.doc = { title: '없음', exists: false };
	t.p.sync();
	assert.equal(t.wait(), null);
	t.WV.tabs.tab = { uri: 'local:///가.wiki', view: {} };
	t.p.sync();
	assert.equal(t.p.target(), null);
});

test('the icon beside the title follows the page, folded or not', () => {
	const t = panel(good);
	const url = (title) => 'https://xtools.wmcloud.org/pageinfo/ko.wikipedia.org/' + encodeURIComponent(title);
	t.open('가');
	assert.deepEqual(t.p.out, { hidden: false, href: url('가') });
	t.p.collapsed = true;
	t.open('나');
	assert.deepEqual(t.p.out, { hidden: false, href: url('나') });
	t.open('특수:최근바뀜');
	assert.equal(t.p.out.hidden, true);
	t.open('없음');
	assert.equal(t.p.out.hidden, false);
	t.WV.tabs.tab.view.doc = { title: '없음', exists: false };
	t.p.sync();
	assert.equal(t.p.out.hidden, true);
	t.WV.tabs.tab = null;
	t.p.sync();
	assert.equal(t.p.out.hidden, true);
});

test('a save asks again, once even if XTools stays behind', async () => {
	const t = panel(good);
	t.open('가', { id: 100 });
	await t.run();
	t.open('가', { id: 101 });
	assert.equal(t.wait(), t.p.SAVED_WAIT_MS);
	await t.run();
	assert.equal(t.asked.length, 4);
	t.p.sync();
	assert.equal(t.wait(), null);
});

test('one part failing leaves the other; no request again at once', async () => {
	const t = panel(async (url) => (url.includes('/prose/') ? { ok: false, status: 500 } : good(url)));
	t.open('가');
	await t.run();
	const entry = t.p.kept.get('kowiki/가');
	assert.equal(entry.infoState, 'ok');
	assert.equal(entry.proseState, 'error');
	t.p.sync();
	assert.equal(t.wait(), null);
	entry.time -= t.p.RETRY_MS + 1;
	t.p.sync();
	assert.equal(t.wait(), t.p.DWELL_MS);
});
