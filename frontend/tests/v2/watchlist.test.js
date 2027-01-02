// Tests for the 주시문서에 대한 바뀜 목록 tab (frontend/v2/57-watchlist.js) and its filters
// (29-changes-filter.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

// What kowiki gives a new user
const KOWIKI = { watchlistdays: 3, wllimit: 250, extendwatchlist: 0, watchlisthidecategorization: 1, wlshowwikibase: 0, usenewrc: 0 };

function setup({ options = KOWIKI, answer = {}, wiki = 'kowiki', named = true } = {}) {
	const asked = [];
	const posted = [];
	const WV = {
		ChangesView: class {
			constructor(view) {
				this.wiki = view.wiki;
				this.namespaces = [{ id: 0, name: '(일반)' }, { id: 1, name: '토론' }, { id: 2, name: '사용자' }, { id: 3, name: '사용자토론' }];
				this.me = 'Me';
				this.entries = [];
				this.spare = [];
				this.waiting = [];
				this.filter = this.defaults();
			}
			sifts() { return false; }
			async sift(list) { return list; }
		},
		CONST: { STORAGE_KEYS: {}, WATCHLIST_TAB: {} },
		events: { on: () => () => {}, emit: () => {} },
		wiki: {
			isHome: (w) => w === 'kowiki',
			call: (p) => p,
			api: () => ({
				get: async (params) => { asked.push(params); return answer; },
				postWithToken: async (type, params) => { posted.push([type, params]); return {}; }
			})
		}
	};
	const mw = { user: { isNamed: () => named, options: { get: (name) => options[name] } } };
	new Function('WV', read('29-changes-filter.js'))(WV);
	new Function('WV', 'mw', read('57-watchlist.js'))(WV, mw);
	const list = new WV.WatchlistView({ wiki }, {});
	return { WV, list, asked, posted, F: WV.changesFilter };
}

test('the filters start as the preferences of the wiki say', () => {
	const { list, F } = setup();
	assert.deepEqual(list.filter.lastRevision, ['latest']);
	assert.equal(list.filter.days, 3);
	assert.equal(list.filter.limit, 250);
	assert.deepEqual(list.filter.automated, []);
	assert.ok(!list.filter.changeType.includes('categorize') && !list.filter.changeType.includes('external'));
	const own = setup({ options: Object.assign({}, KOWIKI, { extendwatchlist: 1, watchlisthidebots: 1, watchlisthideown: 1, usenewrc: 1 }) }).list.filter;
	assert.deepEqual([own.lastRevision, own.automated, own.authorship, own.grouped], [[], ['human'], ['others'], true]);
	assert.ok(F.groupsFor('kowiki', 'Me', true).some((g) => g.key === 'watchlistactivity'));
	assert.ok(!F.groupsFor('kowiki', 'Me').some((g) => g.key === 'watchlistactivity')); // (특수:최근바뀜)
});

test('of another wiki the preferences are not known', () => {
	const { list } = setup({ wiki: 'enwiki', options: { watchlistdays: 30 } });
	assert.equal(list.filter.days, 3);
	assert.deepEqual(list.filter.lastRevision, ['latest']);
});

test('the address of the wiki\'s page says everything, and is read back', () => {
	const { list, F } = setup();
	assert.equal(list.toQuery().extended, '0');
	list.filter.watchlistactivity = ['unseen'];
	list.filter.lastRevision = [];
	const query = list.toQuery();
	assert.equal(query.extended, '1');
	const back = F.fromQuery(new URLSearchParams(query), '', list.defaults());
	F.GROUPS.forEach((g) => assert.deepEqual([...back[g.key]].sort(), [...list.filter[g.key]].sort(), g.key));
	assert.deepEqual([back.days, back.limit], [3, 250]);
});

test('the request: the latest revisions only, or all; what was not seen', async () => {
	const { list, asked } = setup({ answer: { curtimestamp: 'now', query: { watchlist: [
		{ type: 'edit', revid: 5, timestamp: 't', title: 'A', user: 'U' }, { type: 'log', logid: 7, timestamp: 't', title: 'A', user: 'U' }
	] } } });
	const answer = await list.ask({ limit: 250, end: 'E', next: {} });
	assert.equal(asked[0].list, 'watchlist');
	assert.equal(asked[0].wlallrev, undefined);
	assert.equal(asked[0].wlend, 'E');
	assert.equal(asked[0].wlshow, undefined);
	assert.equal(new Set(answer.list.map((c) => c.rcid)).size, 2); // told apart without a number of their own
	assert.deepEqual(list.sifted().lastRevision, []); // (the wiki did it)
	list.filter.lastRevision = [];
	list.filter.watchlistactivity = ['unseen'];
	await list.ask({ limit: 250, end: 'E', next: {} });
	assert.equal(asked[1].wlallrev, 1);
	assert.equal(asked[1].wlshow, 'unread');
	list.filter.watchlistactivity = ['seen'];
	await list.ask({ limit: 250, end: 'E', next: {} });
	assert.equal(asked[2].wlshow, '!unread');
});

test('tags are sorted out in the tab', async () => {
	const { list, asked } = setup();
	list.filter.tag = 'mw-undo';
	assert.equal(list.sifts(), true);
	assert.deepEqual(await list.sift([{ tags: ['mw-undo'] }, { tags: [] }, {}]), [{ tags: ['mw-undo'] }]);
	await list.ask({ limit: 50, next: {} });
	assert.ok(!Object.keys(asked[0]).some((k) => /tag$/.test(k)));
});

test('nothing is asked without an account', async () => {
	const { list, asked } = setup({ named: false });
	assert.equal(list.canGrow(), false);
	assert.equal(await list.ask({ limit: 50, next: {} }), null);
	assert.equal(asked.length, 0);
	assert.match(list.emptyText(), /로그인/);
});

test('seeing a page or a change tells the wiki, once', async () => {
	const { list, posted } = setup();
	const rev = (title, revid) => ({ title, revid, timestamp: '2027-01-0' + revid, notificationtimestamp: '2027-01-02' });
	const [a1, a2, a3, a4, b] = [rev('A', 1), rev('A', 2), rev('A', 3), rev('A', 4), rev('B', 3)];
	list.entries = [a4, a3, b, a2].map((r) => ({ rev: r }));
	list.spare = [a1];
	list.showSeen = () => {};
	list.layout = () => {};
	assert.deepEqual([a1, a2, a3].map((r) => list.isUnseen(r)), [false, true, true]);
	await list.saw(a3, 3);
	assert.deepEqual(posted[0], ['csrf', { action: 'setnotificationtimestamp', formatversion: 2, titles: 'A', newerthanrevid: 3 }]);
	assert.deepEqual([a2, a3, a4, b].map((r) => list.isUnseen(r)), [false, false, true, true]);
	await list.saw(a3, 3);
	assert.equal(posted.length, 1);
	await list.saw(a3);
	assert.equal(posted[1][1].newerthanrevid, undefined);
	assert.deepEqual([a4, b].map((r) => list.isUnseen(r)), [false, true]);
});

test('a page and its talk page are watched together', () => {
	const { list } = setup();
	assert.equal(list.pairKey('토론:가'), list.pairKey('가'));
	assert.equal(list.pairKey('사용자토론:가'), list.pairKey('사용자:가'));
	assert.notEqual(list.pairKey('사용자:가'), list.pairKey('가'));
	assert.equal(list.pairKey('미션: 임파서블'), '0:미션: 임파서블');
	const drawn = [];
	list.entries = ['가', '토론:가', '나'].map((title) => ({ rev: { title } }));
	list.drawTools = (e) => drawn.push(e.rev.title);
	list.watchedChanged('enwiki', '가', false);
	list.watchedChanged('kowiki', '토론:가', false);
	assert.deepEqual(drawn, ['가', '토론:가']);
});
