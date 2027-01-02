// Tests for frontend/v2/29-new-pages-text.js (the 새 문서 tab):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
['29-changes-filter.js', '29-contribs-filter.js', '29-new-pages-text.js'].forEach((name) =>
	new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8'))(WV));
const N = WV.newPagesText;
const filter = (more) => Object.assign(N.defaults(), more);
const from = (query, sub) => N.fromQuery(new URLSearchParams(query), sub);
const wiki = { ids: [-1, 0, 1, 2, 3, 10, 11], patrol: false };
const item = (more) => Object.assign({ rcid: 1, pageid: 1, title: 'A', user: 'U', newlen: 500, tags: [] }, more);

/** The state of one page as the API tells it */
const state = (...answers) => {
	const states = new Map();
	answers.forEach((a) => N.readStates([Object.assign({ pageid: 1 }, a)], states));
	return states.get(1);
};
const page = (more) => Object.assign({ title: 'A', ns: 0, length: 900, lastrevid: 5 }, more);

test('nothing asked for: articles without redirects', () => {
	assert.deepEqual(from(''), N.defaults());
	assert.equal(String(N.toQuery(N.defaults())), '');
	const p = N.params(N.defaults(), wiki);
	assert.deepEqual([p.rctype, p.rcdir, p.rcnamespace, p.rcshow], ['new', 'older', '0', '!redirect']);
	['rcstart', 'rcend', 'rcuser', 'rctag'].forEach((key) => assert.equal(p[key], undefined));
	assert.ok(!N.sifts(N.defaults()));
});

test('an address and the filter say the same', () => {
	['namespace=all', 'namespace=10&invert=1', 'namespace=0&associated=1', 'username=A&limit=100', 'tagfilter=mw-undo&tagInvert=1',
		'size-mode=max&size=1000', 'hideliu=1&hidebots=1&hideredirs=0&hidepatrolled=1', 'dir=prev', 'offset=20261225000000'].forEach((query) => {
		assert.deepEqual(N.fromQuery(N.toQuery(from(query))), from(query), query);
	});
	assert.deepEqual(N.fromQuery(N.toQuery(filter({ to: '2026-12-31' }))).to, '2026-12-31'); // whatever the time zone
	assert.equal(from('namespace=').namespace, '');
	assert.equal(from('namespace=all&invert=1').invert, false);
	assert.equal(from('size=-5').size, '');
});

test('the subpage has parameters, too', () => {
	assert.equal(from('', '100').limit, 100);
	const f = from('', 'namespace=10,username=A_B,hidebots,showredirs');
	assert.deepEqual([f.namespace, f.user, f.hidebots, f.hideredirs], ['10', 'A B', true, false]);
});

test('what goes in the request', () => {
	const p = (more, who = wiki) => N.params(filter(more), who);
	assert.equal(p({ namespace: '' }).rcnamespace, undefined);
	assert.equal(p({ associated: true }).rcnamespace, '0|1');
	assert.equal(p({ invert: true }).rcnamespace, '1|2|3|10|11');
	assert.equal(p({ hideliu: true, hidebots: true }).rcshow, 'anon|!bot|!redirect');
	assert.equal(p({ hideliu: true, user: 'A' }).rcshow, '!redirect'); // as on the wiki's page
	assert.equal(p({ hidepatrolled: true }).rcshow, '!redirect'); // (the wiki would refuse it)
	assert.equal(p({ hidepatrolled: true }, { ids: [0], patrol: true }).rcshow, '!redirect|!patrolled');
	assert.equal(p({ tag: 'x' }).rctag, 'x');
	assert.equal(p({ tag: 'x', tagInvert: true }).rctag, undefined);
	assert.equal(p({ oldest: true }).rcdir, 'newer');
	assert.ok(p({ to: '2026-12-31' }).rcstart);
});

test('the size is that of now, as on the wiki\'s page', () => {
	const small = filter({ size: '600', sizeMode: 'max' });
	assert.ok(N.needsState(small));
	assert.ok(!N.matches(item(), small, state(page())));
	assert.ok(N.matches(item(), filter({ size: '600' }), state(page())));
	assert.ok(N.matches(item(), small, undefined)); // not known: as it was made
	assert.ok(!N.matches(item({ tags: ['x'] }), filter({ tag: 'x', tagInvert: true })));
	assert.ok(!N.matches({ rcid: 1 }, N.defaults())); // hidden
});

test('what an article lacks', () => {
	const category = (title, hidden = false) => ({ title: '분류:' + title, hidden });
	const lacking = (answer, name = 'kowiki') => N.lacking(state(page(answer)), name);
	assert.deepEqual(lacking({}), ['category', 'links', 'item']);
	assert.deepEqual(lacking({ categories: [category('사람')], linkshere: [{}], pageprops: { wikibase_item: 'Q1' } }), []);
	assert.deepEqual(lacking({ categories: [category('모든 토막글 문서', true)], linkshere: [{}], pageprops: { wikibase_item: 'Q1' } }), ['category']);
	assert.deepEqual(lacking({ pageprops: { disambiguation: '', wikibase_item: 'Q1' }, categories: [category('동음이의')] }), []);
	const marked = { categories: [category('삭제 신청 문서'), category('출처가 필요한 모든 글', true)], linkshere: [{}], pageprops: { wikibase_item: 'Q1' } };
	assert.deepEqual(lacking(marked), ['category', 'sources', 'deletion']);
	assert.deepEqual(lacking(marked, 'enwiki'), []);
	assert.deepEqual(lacking({ ns: 10 }), []);
	assert.deepEqual(lacking({ redirect: true }), []);
	assert.deepEqual(N.lacking(undefined, 'kowiki'), []);
	// Links not counted yet, or cut off: not said to be none
	[undefined, null].forEach((links) => assert.ok(!N.lacking(Object.assign(state(page()), { links }), 'kowiki').includes('links')));
	assert.ok(N.matches(item(), filter({ lacks: ['item'] }), state(page()), 'kowiki'));
	assert.ok(!N.matches(item(), filter({ lacks: ['deletion'] }), state(page()), 'kowiki'));
	assert.deepEqual(N.lacksOf('enwiki').map((l) => l[0]), ['category', 'links', 'item']);
});

test('a state told in parts is put together', () => {
	const s = state(page({ linkshere: [{}, {}], categories: [{ title: '분류:A' }] }), { title: 'A', ns: 0, linkshere: [{}], pageprops: { wikibase_item: 'Q1' }, langlinkscount: 3 });
	assert.deepEqual([s.links, s.languages, s.item, s.length, s.categories.length], [3, 3, 'Q1', 900, 1]);
	assert.ok(state({ missing: true }).missing);
});

test('pages by who made them, and the line of what is set', () => {
	const made = (rcid, user) => ({ rcid, user });
	assert.deepEqual(N.byUser([made(4, 'A'), made(3, 'B'), made(2, 'A'), made(1, ''), made(0, '')]).map((l) => l.map((i) => i.rcid)), [[4, 2], [3], [1], [0]]);
	const names = { spaceName: (id) => 'ns' + id, tagName: (t) => t };
	assert.deepEqual(N.summary(N.defaults(), names), []);
	assert.deepEqual(N.summary(filter({ namespace: '10', lacks: ['links'], size: '1000', hideredirs: false }), names).map((s) => s.text),
		['이름공간: ns10', '손볼 곳: 가리키는 문서 없음', '크기: 1,000바이트 이상', '넘겨주기 보기']);
});

test('articles moved from a user page or a draft', () => {
	const moved = filter({ moved: true });
	const ask = (more, ids = [0, 2, 118]) => N.moveParams(filter(Object.assign({ moved: true }, more)), ids, 'S', 'E');
	assert.deepEqual(N.moveParams(N.defaults(), [0, 2, 118], 'S', 'E'), []); // off at first
	assert.deepEqual(ask().map((p) => [p.letype, p.lenamespace, p.ledir, p.lestart, p.leend]), [['move', 2, 'older', 'S', 'E'], ['move', 118, 'older', 'S', 'E']]);
	assert.deepEqual(ask({}, [0, 2]).map((p) => p.lenamespace), [2]);
	assert.deepEqual(ask({ namespace: '10' }), []);
	assert.deepEqual(ask({ invert: true }), []);
	assert.equal(ask({ oldest: true, user: 'A' })[0].ledir, 'newer');
	assert.equal(ask({ user: 'A' })[0].leuser, 'A');

	const entry = { logid: 7, logpage: 1, pageid: 99, revid: 5, title: '초안:A', user: 'U', timestamp: '2027-01-02T00:00:00Z', params: { target_ns: 0, target_title: 'A' } };
	const it = N.fromMove(entry);
	assert.deepEqual([it.pageid, it.title, it.type, N.idOf(it)], [1, '초안:A', 'new', 'move 7']); // (pageid: the redirect left behind)
	assert.equal(N.fromMove(Object.assign({}, entry, { params: { target_ns: 2 } })), null);
	assert.equal(N.fromMove(Object.assign({}, entry, { params: undefined })), null); // hidden

	assert.ok(N.matches(it, moved, state(page()), 'kowiki'));
	assert.ok(!N.matches(it, moved, state(page({ ns: 118 })), 'kowiki')); // moved back
	assert.ok(!N.matches(it, moved, state({ missing: true }), 'kowiki'));
	assert.ok(!N.matches(it, moved, state(page({ redirect: true })), 'kowiki'));
	assert.ok(N.matches(it, filter({ moved: true, hideredirs: false }), state(page({ redirect: true })), 'kowiki'));
	assert.ok(!N.matches(it, filter({ moved: true, hideliu: true }), state(page()), 'kowiki'));

	const made = item({ rcid: 3, timestamp: '2027-01-02T00:00:00Z' });
	assert.deepEqual([it, made, item({ rcid: 9, timestamp: '2027-01-03T00:00:00Z' })].sort(N.newestFirst).map(N.idOf), [9, 3, 'move 7']);
	assert.deepEqual(N.summary(moved, {}).map((s) => s.text), ['옮겨 온 문서 포함']);
	assert.equal(String(N.toQuery(moved)), '');
});
