// Tests for the 역사 tab (frontend/v2/29-history-text.js, 57-history-actions.js, 57-revision-view.js):
//   node --test "frontend/tests/v2/*.test.js"

process.env.TZ = 'Asia/Seoul';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

function setup(more = {}) {
	const WV = Object.assign({ wiki: { isHome: (w) => w === 'kowiki' } }, more);
	new Function('WV', read('29-history-text.js'))(WV);
	new Function('WV', read('57-revision-view.js'))(WV);
	return WV;
}

/** Revisions 1, 2, 3 … at the given times, returned newest first */
const chain = (...times) => times.map((timestamp, i) => ({ revid: i + 1, parentid: i, timestamp })).reverse();
const lines = (index) => index.items().map((i) => '  '.repeat(i.level - 2) + i.text + (i.count === null ? '' : ' ' + i.count));

test('a day: weekday apart, in the time zone of the browser', () => {
	const { historyText: T } = setup();
	assert.deepEqual(T.day('2026-12-12T08:27:50Z'), { text: '2026년 12월 12일', weekday: '토', dow: 6 });
	assert.deepEqual(T.day('2026-12-12T15:00:00Z'), { text: '2026년 12월 13일', weekday: '일', dow: 0 });
	assert.equal(T.monthKey('2025-12-31T15:00:00Z'), '2026-01');
	assert.equal(T.endOfDay('2026-12-31'), '2026-12-31T14:59:59.000Z');
	['', '2026-1-1', 'x'].forEach((v) => assert.equal(T.endOfDay(v), null, v));
	assert.equal(T.offsetTime('20261212082750|42979293'), '2026-12-12T08:27:50Z');
	assert.equal(T.offsetTime('50'), null);
});

test('undo: one revision, or several without a gap, never the first one or a hidden one', () => {
	const { historyText: T } = setup();
	const [c, b, a] = chain('2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z', '2026-01-03T00:00:00Z');
	const d = { revid: 9, parentid: 3, timestamp: '2026-01-04T00:00:00Z' };
	const range = (...revs) => { const r = T.undoRange(revs); return r && [r.from, r.to, r.count]; };
	assert.deepEqual(range(c), [2, 3, 1]);
	assert.deepEqual(range(b, d, c), [1, 9, 3]);
	assert.equal(range(a), null);
	assert.equal(range(b, a), null);
	assert.equal(range(b, d), null);
	assert.equal(range(c, Object.assign({}, b, { texthidden: true })), null);
	assert.equal(range(), null);
	assert.match(T.rangeSummary(T.undoRange([b, c]), true), /^\[\[특수:차이\/1\/3\|2–3판\]\]의 편집 2개/);
});

test('compare: one with the current revision, two with each other', () => {
	const { historyText: T } = setup();
	const [c, b, a] = chain('2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z', '2026-01-03T00:00:00Z');
	assert.deepEqual(T.comparePair([a], 3), { from: 1, to: 3 });
	assert.deepEqual(T.comparePair([c], 3), { from: 2, to: 3 });
	assert.deepEqual(T.comparePair([c, a], 3), { from: 1, to: 3 });
	assert.equal(T.comparePair([a], 1), null);
	assert.equal(T.comparePair([a, b, c], 3), null);
});

test('tags: only manual ones can be put on, the software\'s own stay', () => {
	const { historyText: T } = setup();
	const tags = {
		wikivault: { manual: true, active: true }, old: { manual: true, active: false },
		'mw-undo': { software: true, active: true }, '손으로': { manual: false, active: false }
	};
	assert.deepEqual(T.tagChoices([{ tags: ['mw-undo', '손으로'] }, { tags: ['wikivault'] }], tags), { add: ['wikivault'], remove: ['손으로', 'wikivault'] });
	assert.deepEqual(T.tagChoices([{ tags: ['wikivault'] }], tags), { add: [], remove: ['wikivault'] });
	assert.deepEqual(T.tagChoices([{ tags: ['unknown'] }], tags), { add: ['wikivault'], remove: [] });
});

test('IP addresses: one request for all accounts, null where there is none any more', () => {
	const { historyText: T } = setup();
	const revs = [{ revid: 5, user: '~2026-1' }, { revid: 4, user: '~2026-2' }, { revid: 3, user: '~2026-1' }];
	assert.deepEqual(T.ipRequest(revs), {
		'~2026-1': { revIds: ['5', '3'], logIds: [], lastUsedIp: false }, '~2026-2': { revIds: ['4'], logIds: [], lastUsedIp: false }
	});
	const answer = { '~2026-1': { revIps: { 5: '192.0.2.1' } }, '~2026-2': { revIps: null } };
	assert.deepEqual([...T.ipAnswer(revs, answer)], [[5, '192.0.2.1'], [4, null], [3, null]]);
});

test('개요 of a short history: all months, and how many', () => {
	const WV = setup();
	const index = new WV.HistoryIndex();
	const revs = chain('2023-05-01T00:00:00Z', '2025-12-31T15:00:00Z', '2026-03-01T00:00:00Z', '2026-03-02T00:00:00Z');
	index.latestId = 4;
	index.add(revs.slice(0, 2));
	assert.deepEqual(lines(index), ['2026년', '  3월']); // how far back it goes is not known yet
	index.add(revs);
	index.first = { revid: 1, timestamp: revs[3].timestamp };
	assert.equal(index.complete, true);
	assert.deepEqual(lines(index), ['2026년 3', '  3월 2', '  1월 1', '2023년 1', '  5월 1']);
});

test('개요 of a long history: years to go to, numbers only where nothing is missing', () => {
	const WV = setup();
	const index = new WV.HistoryIndex();
	const all = chain('2020-02-01T00:00:00Z', '2022-06-01T00:00:00Z', '2022-07-01T00:00:00Z', '2024-05-01T00:00:00Z', '2024-06-01T00:00:00Z', '2024-08-01T00:00:00Z');
	index.latestId = 6;
	index.first = { revid: 1, timestamp: all[5].timestamp };
	index.add(all.slice(0, 2));
	assert.deepEqual(lines(index), ['2024년', '  8월 1', '  6월', '2023년', '2022년', '2021년', '2020년']);
	// Gone to the end of 2023: the newest one up to then is of 2022
	index.add(all.slice(3, 5), WV.historyText.span('2023')[1]);
	assert.equal(index.stretches.length, 2);
	assert.deepEqual(lines(index), ['2024년', '  8월 1', '  6월', '2022년', '  7월 1', '  6월', '2021년', '2020년']);
	// The one in between joins both
	index.add(all.slice(1, 4));
	assert.equal(index.stretches.length, 1);
	assert.deepEqual(lines(index).slice(0, 4), ['2024년 3', '  8월 1', '  6월 1', '  5월 1']);
});

test('differences and old revisions of other wikis have a view; kowiki\'s are framed', () => {
	const { RevisionView: V } = setup();
	assert.deepEqual(V.compareParams('1/2'), { fromrev: '1', torev: '2' });
	assert.deepEqual(V.compareParams('2'), { fromrev: '2', torelative: 'prev' });
	assert.deepEqual(V.compareParams('2/cur'), { fromrev: '2', torelative: 'cur' });
	assert.equal(V.compareParams('x/2'), null);
	assert.equal(V.accepts('enwiki', { real: 'Diff', sub: '1/2' }), true);
	assert.equal(V.accepts('enwiki', { real: 'PermanentLink', sub: '12' }), true);
	assert.equal(V.accepts('enwiki', { real: 'Diff', sub: '' }), false);
	assert.equal(V.accepts('enwiki', { real: 'Contributions', sub: '12' }), false);
	assert.equal(V.accepts('kowiki', { real: 'Diff', sub: '1/2' }), false);
});

// --- What is sent to the wiki ---

/** OOUI widgets with the values the test gives them, a dialog that is accepted or not */
function actions({ values = {}, accept = true, answer = () => ({}), anon = false } = {}) {
	const posts = [];
	const alerts = [];
	const WV = setup({
		CONST: { WIKIS: { kowiki: { lang: 'ko', host: 'ko.wikipedia.org' } } },
		uri: { wiki: (w, t) => w + ':' + t },
		storage: { get: () => null, set() {} },
		spaces: { wiki: () => ({ reasonPresets: async () => [{ label: '특삭6: 스팸', reason: '[[백:특삭6|특삭6: 스팸]]' }] }) },
		dialog: {
			manager: { openWindow: () => ({ opened: Promise.resolve(), closed: Promise.resolve({ action: accept ? 'accept' : 'cancel' }) }) },
			messageDialog: {}, confirm: async () => accept, alert: async (text) => { alerts.push(text); if (alerts.length > 3) throw new Error('loop'); }
		},
		notify() {},
		wiki: {
			isHome: () => true, call: (p) => p, host: () => 'ko.wikipedia.org',
			api: () => ({
				get: async (q) => answer(q),
				getToken: async () => 'TOKEN', badToken() {},
				postWithToken: async (token, q) => { posts.push([token, JSON.parse(JSON.stringify(q))]); return answer(q); }
			})
		}
	});
	const $el = { addClass: () => $el, text: () => $el, append: () => $el, css: () => $el };
	const widget = (kind) => class {
		constructor(config = {}) { this.config = config; this.$element = $el; this.kind = kind; this.n = (widget.n[kind] = (widget.n[kind] || 0) + 1) - 1; }
		getValue() { const v = (values[kind] || [])[this.n]; return v === undefined ? this.config.value || '' : v; }
		isSelected() { return !!(values[kind] || [])[this.n]; }
		getMenu() { return { $element: $el }; }
		on() {} focus() {}
	};
	widget.n = {};
	const OO = { ui: { TextInputWidget: widget('text'), ComboBoxInputWidget: widget('combo'), DropdownInputWidget: widget('drop'), CheckboxInputWidget: widget('check'), FieldLayout: widget('field') } };
	const rest = [];
	const cookies = { 'thanks-thanked': escape('5,6') }; // as the wiki's own script writes it
	const mw = { cookie: { get: (k) => cookies[k] || null, set: (k, v) => { cookies[k] = v; } }, Rest: class { async post(url, body) { rest.push([url, body]); return answer({ rest: true }); } } };
	new Function('WV', 'OO', '$', 'mw', 'console', read('57-history-actions.js'))(WV, OO, () => $el, mw, { warn() {} });
	WV.revisionDiff.load = async () => ({ element: null });
	const seen = { edited: 0, refreshed: [], ips: null };
	const view = {
		wiki: 'kowiki', title: '세종', anon, latestId: 3,
		edited() { seen.edited++; }, redrawRevision(id) { seen.redrawn = id; }, refreshRevisions: async (ids) => { seen.refreshed = ids; }, showIps(m) { seen.ips = m; }
	};
	return { WV, view, posts, alerts, rest, seen, cookies };
}
const REVS = chain('2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z', '2026-01-03T00:00:00Z').map((r) => Object.assign(r, { user: 'A', tags: [] }));

test('undo sends both ends and the summary shown; nothing when it is cancelled', async () => {
	const answer = (q) => (q.meta ? { query: { allmessages: [{ content: 'A의 3판 편집을 되돌림' }] } } : { edit: { result: 'Success' } });
	const t = actions({ answer });
	await t.WV.historyActions.undo(t.view, [REVS[0]]);
	assert.deepEqual(t.posts, [['csrf', {
		formatversion: 2, assert: 'user', action: 'edit', title: '세종', undo: 3, undoafter: 2, summary: 'A의 3판 편집을 되돌림', nocreate: 1
	}]]);
	assert.equal(t.seen.edited, 1);

	const no = actions({ answer, accept: false });
	await no.WV.historyActions.undo(no.view, REVS.slice(0, 2));
	assert.deepEqual(no.posts, []);
	assert.equal(no.seen.edited, 0);

	const captcha = actions({ anon: true, answer: (q) => (q.meta ? {} : { edit: { result: 'Failure', captcha: {} } }) });
	await captcha.WV.historyActions.undo(captcha.view, [REVS[0]]);
	assert.equal(captcha.posts[0][1].assert, undefined);
	assert.match(captcha.alerts[0], /CAPTCHA/);
	assert.equal(captcha.seen.edited, 0);
});

test('rollback has its own token', async () => {
	const t = actions({ values: { text: ['훼손'] } });
	await t.WV.historyActions.rollback(t.view, REVS[0]);
	assert.deepEqual(t.posts, [['rollback', { formatversion: 2, assert: 'user', action: 'rollback', title: '세종', user: 'A', summary: '훼손' }]]);
});

test('who can be thanked: not oneself, IPs, hidden revisions and expired temporary accounts', () => {
	const { historyText: T } = setup();
	const now = Date.parse('2027-01-02T00:00:00Z');
	const can = (more, temp = false) => T.canThank(Object.assign({ user: 'A', timestamp: '2026-12-01T00:00:00Z' }, more), 'Me', temp, now);
	assert.equal(can({}), true);
	assert.equal(can({ timestamp: '2010-01-01T00:00:00Z' }), true);
	assert.equal(can({ user: 'Me' }), false);
	assert.equal(can({ user: '192.0.2.1', anon: true }), false);
	assert.equal(can({ user: undefined, userhidden: true }), false);
	assert.equal(can({ userhidden: true }), false);
	assert.equal(can({ texthidden: true }), false);
	assert.equal(can({ user: '~2026-1', temp: true }, true), true);
	assert.equal(can({ user: '~2026-1', temp: true, timestamp: '2026-09-01T00:00:00Z' }, true), false);
});

test('thanks: sent after asking, and remembered as the wiki does', async () => {
	const t = actions({ answer: () => ({ result: { success: 1, recipient: 'A' } }) });
	const A = t.WV.historyActions;
	assert.equal(A.hasThanked('kowiki', 5), true);
	assert.equal(A.hasThanked('kowiki', 3), false);
	await A.thank(t.view, REVS[0]);
	assert.deepEqual(t.posts, [['csrf', { formatversion: 2, assert: 'user', action: 'thank', rev: 3, source: 'history' }]]);
	assert.equal(A.hasThanked('kowiki', 3), true);
	assert.equal(unescape(t.cookies['thanks-thanked']), '5,6,3');
	assert.equal(t.seen.redrawn, 3);

	const no = actions({ accept: false });
	await no.WV.historyActions.thank(no.view, REVS[0]);
	assert.deepEqual(no.posts, []);
	assert.equal(no.WV.historyActions.hasThanked('kowiki', 3), false);
});

test('thanks the wiki refused are not remembered', async () => {
	const t = actions({ answer: () => { throw Object.assign(new Error('x'), { code: 'ratelimited' }); } });
	await t.WV.historyActions.thank(t.view, REVS[0]);
	assert.match(t.alerts[0], /너무 많이/);
	assert.equal(t.WV.historyActions.hasThanked('kowiki', 3), false);
	assert.equal(t.seen.redrawn, undefined);
});

test('visibility: only what was chosen, the reason as the wiki writes it', async () => {
	const t = actions({
		values: { drop: ['hide', '', 'show'], combo: ['특삭6: 스팸'] },
		answer: () => ({ revisiondelete: { status: 'Success', items: [{ status: 'Success', id: 1 }] } })
	});
	await t.WV.historyActions.setVisibility(t.view, REVS.slice(1));
	assert.deepEqual(t.posts, [['csrf', {
		formatversion: 2, assert: 'user', action: 'revisiondelete', type: 'revision', target: '세종', ids: '2|1', hide: 'content', show: 'user', reason: '[[백:특삭6|특삭6: 스팸]]'
	}]]);
	assert.deepEqual(t.alerts, []);
	assert.deepEqual(t.seen.refreshed, [2, 1]);
});

test('the text of the current revision is never asked to be hidden', async () => {
	const t = actions({ values: { drop: ['hide', '', ''] } });
	await assert.rejects(t.WV.historyActions.setVisibility(t.view, REVS), /loop/); // the dialog comes back each time
	assert.match(t.alerts[0], /최신 판/);
	assert.deepEqual(t.posts, []);
});

test('tags: the boxes ticked, for all chosen revisions', async () => {
	const t = actions({
		values: { check: [true] },
		answer: (q) => (q.list ? { query: { tags: [{ name: 'wikivault', displayname: 'WikiVault', source: ['manual'], active: true }] } } : { tag: [{ revid: 3, status: 'success' }, { revid: 2, status: 'error' }] })
	});
	t.WV.historyActions.plainText = (html) => html;
	await t.WV.historyActions.editTags(t.view, REVS.slice(0, 2));
	assert.deepEqual(t.posts, [['csrf', { formatversion: 2, assert: 'user', action: 'tag', revid: '3|2', reason: '', add: 'wikivault' }]]);
	assert.match(t.alerts[0], /판 1개의 태그는 바꾸지 못했습니다: 2/);
});

test('IP addresses are asked of the wiki\'s own REST service', async () => {
	const t = actions({ answer: () => ({ '~2026-1': { revIps: { 7: '192.0.2.1' } } }) });
	await t.WV.historyActions.revealIps(t.view, [{ revid: 7, user: '~2026-1' }]);
	assert.deepEqual(t.rest, [['/checkuser/v0/batch-temporaryaccount', { token: 'TOKEN', users: { '~2026-1': { revIds: ['7'], logIds: [], lastUsedIp: false } } }]]);
	assert.deepEqual([...t.seen.ips], [[7, '192.0.2.1']]);
});

test('tags of a row: what became of the edit first, what it was made with last', () => {
	const sort = (...tags) => setup().historyText.sortTags(tags);
	assert.deepEqual(sort('mobile edit', 'visualeditor', 'mw-reverted'), ['mw-reverted', 'mobile edit', 'visualeditor']);
	assert.deepEqual(sort('visualeditor', 'wikivault', 'mw-undo', 'mw-reverted'), ['mw-reverted', 'mw-undo', 'wikivault', 'visualeditor']);
	assert.deepEqual(sort('b', 'a'), ['b', 'a']);
	assert.deepEqual(sort(), []);
});
