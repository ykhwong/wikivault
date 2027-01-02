// Tests for frontend/v2/29-contribs-filter.js (the 기여 tab):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
['29-changes-filter.js', '29-contribs-filter.js'].forEach((name) =>
	new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8'))(WV));
const F = WV.contribsFilter;
const ids = [-2, -1, 0, 1, 2, 3, 4, 5];
const filter = (more) => Object.assign(F.defaults(), more);
const from = (query) => F.fromQuery(new URLSearchParams(query));
const local = (y, m, d, ...time) => new Date(y, m - 1, d, ...time).toISOString();

test('nothing asked for: every edit, the latest first', () => {
	const p = F.params(F.defaults(), ids);
	assert.equal(p.list, 'usercontribs');
	assert.equal(p.ucdir, 'older');
	[p.ucstart, p.ucend, p.ucnamespace, p.ucshow, p.uctag].forEach((v) => assert.equal(v, undefined));
	assert.equal(String(F.toQuery(F.defaults())), '');
	assert.deepEqual(from(''), F.defaults());
});

test('what the API can filter by goes in the request', () => {
	assert.equal(F.params(filter({ top: true, fresh: true, major: true, review: true }), ids).ucshow, 'top|new|!minor|oresreview');
	assert.equal(F.params(filter({ tag: 'mw-undo' }), ids).uctag, 'mw-undo');
	assert.equal(F.params(filter({ namespaces: [0], associated: true }), ids).ucnamespace, '0|1');
	assert.equal(F.params(filter({ namespaces: [0, 1], invert: true }), ids).ucnamespace, '2|3|4|5');
	assert.equal(F.params(filter({ namespaces: [0, 1, 2, 3, 4, 5], invert: true }), ids), null);
});

test('a period has both its days whole; from the first edit on it is asked for the other way round', () => {
	const period = { from: '2026-12-01', to: '2026-12-31' };
	const first = local(2026, 12, 1);
	const last = local(2026, 12, 31, 23, 59, 59);
	const older = F.params(filter(period), ids);
	assert.deepEqual([older.ucdir, older.ucstart, older.ucend], ['older', last, first]);
	const newer = F.params(filter(Object.assign({ oldest: true }, period)), ids);
	assert.deepEqual([newer.ucdir, newer.ucstart, newer.ucend], ['newer', first, last]);
	assert.equal(F.params(filter({ from: '2026-12-31', to: '2026-12-01' }), ids), null);
	assert.notEqual(F.params(filter({ from: '2026-12-31', to: '2026-12-31' }), ids), null);
});

test('dates: only whole ones since Wikipedia began', () => {
	assert.deepEqual(['2026-12-31', '0202-12-31', '2026-02-30', '2026-1-1', '', null].map(F.day), ['2026-12-31', '', '', '', '', '']);
});

test('what the API cannot filter by is sorted out here', () => {
	const without = filter({ tag: 'mw-undo', tagInvert: true });
	assert.equal(F.params(without, ids).uctag, undefined);
	assert.deepEqual([F.sifts(without), F.sifts(filter({ tag: 'mw-undo' })), F.sifts(filter({ tagInvert: true })), F.sifts(filter({ hidden: true }))],
		[true, false, false, true]);
	assert.deepEqual([{ tags: ['mw-undo', 'x'] }, { tags: ['x'] }, {}].map((c) => F.matches(c, without)), [false, true, true]);
	assert.deepEqual([{ commenthidden: true }, { userhidden: true }, { texthidden: true }, {}].map((c) => F.matches(c, filter({ hidden: true }))),
		[true, true, true, false]);
});

test('addresses of the wiki\'s page, in both their forms', () => {
	const f = from('namespace=0&wpfilters[]=nsInvert&wpfilters[]=associated&tagfilter=mw-undo&tagInvert=1&topOnly=1&hideMinor=1&start=2026-01-01&end=2026-12-31&limit=90');
	assert.deepEqual(f, filter({
		namespaces: [0], invert: true, associated: true, tag: 'mw-undo', tagInvert: true, top: true, major: true,
		from: '2026-01-01', to: '2026-12-31', limit: 100
	}));
	assert.equal(from('namespace=0&nsInvert=1').invert, true);
	['namespace[]=0&namespace[]=4', 'namespace=0|4', 'namespace=0%0A4'].forEach((q) => assert.deepEqual(from(q).namespaces, [0, 4]));
	assert.deepEqual(from('namespace=all&nsInvert=1&tagInvert=1&topOnly=0'), F.defaults()); // nothing to turn round
	assert.equal(from('dir=prev').oldest, true);
	assert.equal(from('dir=prev&offset=20260101000000').oldest, false); // the page before another one, not the first
});

test('the address of a filter gives the same filter', () => {
	[
		{}, { namespaces: [0, 4], invert: true, associated: true }, { tag: 'mw-undo', tagInvert: true }, { oldest: true, limit: 500 },
		{ top: true, fresh: true, major: true, review: true, hidden: true, from: '2025-01-31', to: '2026-02-01' }
	].forEach((more) => assert.deepEqual(from(F.toQuery(filter(more))), filter(more)));
	assert.equal(decodeURIComponent(F.toQuery(filter({ namespaces: [4] }))), 'namespace=4');
	assert.equal(decodeURIComponent(F.toQuery(filter({ namespaces: [0, 4] }))), 'namespace[]=0&namespace[]=4');
});

test('boxes: predictions only where the wiki has them, hidden revisions only for administrators', () => {
	const keys = (wiki, ...rights) => F.checksFor(wiki, (r) => rights.includes(r)).map((c) => c[0]).join();
	assert.equal(keys('kowiki'), 'top,fresh,major,review');
	assert.equal(keys('jawiki'), 'top,fresh,major');
	assert.equal(keys('jawiki', 'deletedhistory'), 'top,fresh,major,hidden');
});

test('the button of the namespaces says what is chosen', () => {
	const text = (more) => F.spacesText(filter(more), (id) => 'N' + id);
	assert.equal(text({}), '이름공간: 전체');
	assert.equal(text({ invert: true }), '이름공간: 전체');
	assert.equal(text({ namespaces: [0, 1] }), '이름공간: N0, N1');
	assert.equal(text({ namespaces: [0, 2, 4], associated: true, invert: true }), '이름공간 3개 + 토론 짝 제외');
});

test('users, temporary accounts, addresses and ranges', () => {
	const is = { isIP: (t) => /^[\d.]+$/.test(t) || /^[\da-f:]*:[\da-f:]*$/i.test(t), isTemp: (t) => t.startsWith('~2') };
	assert.deepEqual(['A/16', 'A', '~2027-1', '1.2.3.4', '1.2.3.4/16', '2001:db8::/32'].map((n) => F.kind(n, is)),
		['user', 'user', 'temp', 'ip', 'range', 'range']);
	assert.deepEqual(F.widerRanges('1.2.3.4'), ['1.2.3.4/16', '1.2.3.4/24']);
	assert.deepEqual(F.widerRanges('1.2.3.0/24'), ['1.2.3.0/16']);
	assert.deepEqual(F.widerRanges('1.2.0.0/16'), []);
	assert.deepEqual(F.widerRanges('2001:db8::1'), ['2001:db8::1/32', '2001:db8::1/48', '2001:db8::1/64']);
});

// --- Links about the user ---

const about = (more, rights = []) => Object.assign({
	name: 'A', kind: 'user', userPage: '사용자:A', exists: true, attached: true, blocked: false, loggedIn: false, changesGroups: false,
	can: (r) => ['abusefilter-log'].concat(rights).includes(r), has: () => true
}, more);
const labels = (...args) => F.links(about(...args)).map((l) => l.label);
const ADMIN = ['block', 'deletedhistory', 'nuke'];

test('links: somebody without rights gets those the wiki shows everybody', () => {
	assert.deepEqual(labels({}), ['토론', '차단 기록', '올린 파일', '기록', '전역 차단 기록', '통합 계정', '편집 필터 기록']);
	assert.deepEqual(labels({ kind: 'ip' }), ['토론', '차단 기록', '기록', '전역 차단 기록', '편집 필터 기록']);
	assert.deepEqual(labels({ kind: 'range' }), ['차단 기록', '전역 차단 기록', '편집 필터 기록']);
	assert.deepEqual(labels({ exists: false }, ADMIN), []);
});

test('links: an administrator gets all of them, in the order of the wiki', () => {
	assert.deepEqual(labels({ loggedIn: true, changesGroups: true }, ADMIN), ['토론', '차단', '차단 기록', '올린 파일', '기록', '삭제된 사용자 기여',
		'전역 기여', '사용자 권한 관리', '전역 차단 기록', '문서 대량 삭제', '통합 계정', '편집 필터 기록']);
	assert.ok(labels({ blocked: true }, ADMIN).includes('차단 관리'));
	// Temporary accounts have no groups, ranges no deleted edits to list
	assert.ok(!labels({ kind: 'temp', changesGroups: true }, ADMIN).includes('사용자 권한 관리'));
	assert.deepEqual(labels({ kind: 'range', loggedIn: true, changesGroups: true }, ADMIN),
		['차단', '차단 기록', '전역 기여', '전역 차단 기록', '편집 필터 기록']);
});

test('links: each by its own right', () => {
	assert.ok(labels({ loggedIn: true }).includes('전역 기여'));
	assert.ok(!labels({ loggedIn: true, attached: false }).includes('전역 기여'));
	assert.ok(!labels({ attached: false }).includes('통합 계정'));
	assert.ok(!labels({ can: () => false }).includes('편집 필터 기록'));
	assert.ok(!labels({ has: () => false }).includes('전역 차단 기록'));
});

test('links: a name with a question mark goes in the parameter of the page', () => {
	const link = (name, key) => F.links(about({ name }, ADMIN)).find((l) => l.key === key);
	assert.deepEqual([link('A', 'block').sub, link('A', 'block').query], ['A', undefined]);
	assert.deepEqual([link('A?', 'block').sub, link('A?', 'block').query], [undefined, { wpTarget: 'A?' }]);
	assert.deepEqual(link('A?', 'log').query, { user: 'A?' });
	assert.deepEqual(link('A', 'blocklog').query, { type: 'block', page: '사용자:A' });
});
