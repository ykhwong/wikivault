// Tests for frontend/v2/29-changes-filter.js (the 최근 바뀜 tab):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2/29-changes-filter.js'), 'utf8'))(WV);
const F = WV.changesFilter;
const wiki = { ids: [-2, -1, 0, 1, 2, 3, 4, 5], me: null };
const filter = (more) => Object.assign(F.defaults(), more);
const from = (query, sub) => F.fromQuery(new URLSearchParams(query), sub);
const edit = (rcid, more) => Object.assign({
	type: 'edit', rcid, title: 'A', pageid: 1, revid: rcid * 10, old_revid: rcid * 10 - 1, user: 'U', oldlen: 100, newlen: 110,
	timestamp: '2027-01-02T10:' + String(rcid).padStart(2, '0') + ':00Z'
}, more);

test('nothing asked for: as the wiki shows it, without bots, categories and Wikidata', () => {
	const p = F.params(F.defaults(), wiki);
	assert.equal(p.rctype, 'edit|new|log');
	assert.equal(p.rcshow, '!bot');
	[p.rcnamespace, p.rctag, p.rcuser, p.rcexcludeuser, p.rctoponly].forEach((v) => assert.equal(v, undefined));
	assert.equal(F.sifts(F.defaults()), false);
});

test('a group with nothing or everything chosen leaves nothing out', () => {
	['bot|human', ''].forEach((chosen) => assert.equal(F.params(filter({ automated: chosen ? chosen.split('|') : [] }), wiki).rcshow, undefined));
	assert.equal(F.params(filter({ changeType: [] }), wiki).rctype, 'edit|new|categorize|external|log');
});

test('what the API can filter by goes in the request', () => {
	assert.equal(F.params(filter({ automated: ['bot'], significance: ['major'], userExpLevel: ['unregistered'] }), wiki).rcshow, 'bot|!minor|anon');
	assert.equal(F.params(filter({ tag: 'mw-reverted' }), wiki).rctag, 'mw-reverted');
	const me = { ids: wiki.ids, me: 'Me' };
	assert.equal(F.params(filter({ authorship: ['mine'] }), me).rcuser, 'Me');
	assert.equal(F.params(filter({ authorship: ['others'] }), me).rcexcludeuser, 'Me');
	assert.equal(F.params(filter({ authorship: ['mine'] }), wiki).rcuser, undefined);
	// Log entries are never "not the latest revision": with them it is sorted out here
	assert.equal(F.params(filter({ lastRevision: ['latest'] }), wiki).rctoponly, undefined);
	assert.equal(F.params(filter({ lastRevision: ['latest'], changeType: ['edit', 'new'] }), wiki).rctoponly, 1);
});

test('namespaces: several, without them, with their talk pages', () => {
	const of = (more) => F.namespacesOf(filter(more), wiki.ids);
	assert.equal(of({}), null);
	assert.deepEqual(of({ namespaces: [0, 4] }), [0, 4]);
	assert.deepEqual(of({ namespaces: [0, 3], associated: true }), [0, 1, 2, 3]);
	assert.deepEqual(of({ namespaces: [0, 2], invert: true }), [1, 3, 4, 5]);
	assert.deepEqual(of({ namespaces: [0], invert: true, associated: true }), [2, 3, 4, 5]);
	assert.equal(F.params(filter({ namespaces: [0, 4] }), wiki).rcnamespace, '0|4');
	assert.equal(F.params(filter({ namespaces: [0, 1, 2, 3, 4, 5], invert: true }), wiki), null);
});

test('predictions: the wiki\'s own limits; only edits have scores', () => {
	const f = filter({ damaging: ['likelybad'] });
	const score = (damaging, goodfaith = 0.9) => edit(1, { oresscores: { damaging: { true: damaging }, goodfaith: { true: goodfaith } } });
	assert.equal(F.params(f, wiki).rctype, 'edit|new');
	assert.equal(F.params(filter({ damaging: ['likelybad'], changeType: ['log'] }), wiki), null);
	assert.deepEqual([0.693, 0.694, 1].map((s) => F.matches(score(s), f, 'kowiki')), [false, true, true]);
	assert.equal(F.matches(score(0.65), f, 'enwiki'), true);
	assert.equal(F.matches(edit(1, { oresscores: [] }), f, 'kowiki'), false); // a bot's
	assert.deepEqual(F.levels(score(0.2), 'damaging', 'kowiki'), ['likelygood', 'maybebad']);
	assert.deepEqual(F.levels(score(0.9), 'damaging', 'jawiki'), []);
	// Both groups must match
	const both = filter({ damaging: ['likelybad'], goodfaith: ['likelybad'] });
	assert.deepEqual([F.matches(score(0.8, 0.5), both, 'kowiki'), F.matches(score(0.8, 0.2), both, 'kowiki')], [false, true]);
});

test('groups a wiki can offer', () => {
	const keys = (...args) => F.groupsFor(...args).map((g) => g.key);
	assert.ok(!keys('jawiki', null).includes('damaging'));
	assert.ok(!keys('kowiki', null).includes('authorship'));
	assert.ok(keys('kowiki', 'Me').includes('authorship'));
	const options = (w) => F.groupsFor(w, null).find((g) => g.key === 'goodfaith').options.map((o) => o[0]);
	assert.ok(!options('kowiki').includes('verylikelybad'));
	assert.ok(options('enwiki').includes('verylikelybad'));
});

test('kinds of log entries: accounts created apart from the others', () => {
	const log = (logtype) => ({ type: 'log', logtype });
	const without = filter({ changeType: ['edit', 'log'] });
	assert.equal(F.sifts(without), true);
	assert.deepEqual([F.matches(log('newusers'), without, 'kowiki'), F.matches(log('move'), without, 'kowiki')], [false, true]);
	const only = filter({ changeType: ['newusers'] });
	assert.equal(F.params(only, wiki).rctype, 'log');
	assert.deepEqual([F.matches(log('newusers'), only, 'kowiki'), F.matches(log('move'), only, 'kowiki')], [true, false]);
});

test('experience of users, counted as the wiki does', () => {
	const now = Date.parse('2027-01-02T00:00:00Z');
	const user = (editcount, days) => ({ editcount, registration: days === null ? null : new Date(now - days * 24 * 3600 * 1000).toISOString() });
	const level = (u) => ['newcomer', 'learner', 'experienced'].filter((l) => F.matchesUser(edit(1), filter({ userExpLevel: [l] }), u, now));
	assert.deepEqual(level(user(9, 400)), ['newcomer']);
	assert.deepEqual(level(user(900, 3)), ['newcomer']);
	assert.deepEqual(level(user(900, 20)), ['learner']);
	assert.deepEqual(level(user(499, 400)), ['learner']);
	assert.deepEqual(level(user(500, 31)), ['experienced']);
	assert.deepEqual(level(user(500, null)), ['experienced']);
	assert.deepEqual(level(undefined), []);
	const newcomers = filter({ userExpLevel: ['unregistered', 'newcomer'] });
	assert.equal(F.matchesUser(edit(1, { temp: true }), newcomers, undefined, now), true);
	assert.equal(F.matchesUser(edit(1, { temp: true }), filter({ userExpLevel: ['newcomer'] }), user(1, 1), now), false);
});

test('latest revision or not; log entries stay', () => {
	const latest = filter({ lastRevision: ['latest'] });
	const previous = filter({ lastRevision: ['previous'] });
	assert.deepEqual([F.matchesLatest(edit(1), latest, 10), F.matchesLatest(edit(1), latest, 20)], [true, false]);
	assert.deepEqual([F.matchesLatest(edit(1), previous, 10), F.matchesLatest(edit(1), previous, 20)], [false, true]);
	assert.equal(F.matchesLatest({ type: 'log' }, previous, undefined), true);
});

test('addresses of the wiki\'s page: read', () => {
	const f = from('namespace=0;4&invert=1&hidebots=0&hideminor=1&limit=120&days=2.9&damaging=likelybad;verylikelybad;x&tagfilter=mw-undo&enhanced=1');
	assert.deepEqual([f.namespaces, f.invert, f.associated], [[0, 4], true, false]);
	assert.deepEqual(f.automated, []);
	assert.deepEqual(f.significance, ['major']);
	assert.deepEqual([f.limit, f.days, f.tag, f.grouped], [100, 3, 'mw-undo', true]);
	assert.deepEqual(f.damaging, ['likelybad', 'verylikelybad']);
	assert.equal(from('', '500').limit, 500);
	assert.deepEqual(from('hideWikibase=0').changeType, ['edit', 'new', 'external', 'log', 'newusers']);
	assert.deepEqual(from('hidelog=1').changeType, ['edit', 'new']);
	assert.deepEqual(from('limit=x&days=-1&namespace=x'), F.defaults());
});

test('addresses of the wiki\'s page: written, and read again the same', () => {
	assert.deepEqual(F.toQuery(F.defaults()), { days: '7', limit: '50', enhanced: '0' });
	[
		{}, { automated: [] }, { automated: ['bot'] }, { changeType: [] }, { changeType: ['external'] }, { changeType: ['log'] },
		{ namespaces: [0, 10], invert: true }, { namespaces: [3], associated: true }, { tag: '비우기', days: 1 / 24, limit: 250, grouped: true },
		{ damaging: ['maybebad'], userExpLevel: ['newcomer', 'learner'], lastRevision: ['previous'], authorship: ['others'] }
	].forEach((more) => assert.deepEqual(from(F.toQuery(filter(more))), filter(more), JSON.stringify(more)));
});

test('by page: one row, one diff over all its changes; log entries by kind', () => {
	const rows = F.groups([
		edit(5, { newlen: 150, user: 'X' }), { type: 'log', rcid: 4, logtype: 'move', title: 'B', user: 'S' }, edit(3, { title: 'C' }),
		{ type: 'log', rcid: 2, logtype: 'move', title: 'D', user: 'S' }, edit(1, { type: 'new', old_revid: 0, oldlen: 0, newlen: 30, user: 'X' }),
		edit(0, { type: 'categorize' })
	]);
	assert.deepEqual(rows.map((r) => [r.key, r.changes.length]), [['edit:A', 2], ['log:move', 2], ['edit:C', 1], ['categorize:A', 1]]);
	assert.deepEqual([rows[0].from, rows[0].to, rows[0].delta, rows[0].users], [10, 50, 150, [['X', 2]]]);
	assert.deepEqual([rows[1].from, rows[1].to, rows[1].delta], [0, 0, null]);
});

test('what is set, in words', () => {
	const text = (more) => F.summary(filter(more), F.groupsFor('kowiki', null), (id) => 'N' + id).map((p) => p.text);
	assert.deepEqual(text({ automated: [], changeType: [], namespaces: [0, 4], invert: true }), ['이름공간 제외: N0, N4']);
	assert.deepEqual(text({ changeType: ['new'] }), ['자동으로 된 기여: 사람 (봇이 아님)', '차이 종류: 문서 생성']);
});

test('addresses from before userExpLevel: hideliu and hideanons', () => {
	assert.deepEqual(from('hideliu=1&hideanons=0').userExpLevel, ['unregistered']);
	assert.deepEqual(from('hideanons=1').userExpLevel, ['registered']);
	assert.deepEqual(from('hideliu=0').userExpLevel, []);
	assert.deepEqual(from('hideliu=1&userExpLevel=newcomer').userExpLevel, ['newcomer']);
});
