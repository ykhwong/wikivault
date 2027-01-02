// Tests for the search box and the search tab (frontend/v2/29-search-text.js, 52-missing-user.js,
// 56-search.js, 75-searchbox.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const KOWIKI = {
	namespaces: {
		0: { id: 0, name: '', case: 'first-letter' },
		1: { id: 1, name: '토론', canonical: 'Talk' },
		2: { id: 2, name: '사용자', canonical: 'User' },
		118: { id: 118, name: '초안', canonical: '초안' }
	},
	namespacealiases: [{ id: 2, alias: '사' }, { id: 118, alias: 'Draft' }]
};

function setup(answer = () => ({})) {
	const calls = [];
	const opened = [];
	const WV = {
		CONST: { HOME_WIKI: 'kowiki', WIKIS: { kowiki: {}, enwiki: { searchMedia: false } } },
		h: (tag, props, ...children) => ({ tag, props, children }),
		icon: () => null,
		isSpecialTitle: () => false,
		uri: { internal: (name) => 'wv://' + name, wiki: (w, t) => 'wiki://' + w + '/' + t },
		tabs: { open: (uri) => { opened.push(uri); return null; } },
		wiki: {
			isHome: (w) => w === 'kowiki',
			api: () => ({ get: async (params) => { calls.push(params); return answer(params); } }),
			call: (p) => p,
			table: async () => WV.titlePath.tableFromSiteinfo(KOWIKI)
		}
	};
	const mw = { util: { isIPAddress: (name) => /^\d+(\.\d+){3}$/.test(name) } };
	['25-title-path.js', '29-search-text.js', '52-missing-user.js', '56-search.js', '75-searchbox.js'].forEach((file) =>
		new Function('WV', 'mw', 'console', fs.readFileSync(path.join(__dirname, '../../v2', file), 'utf8'))(WV, mw, { warn() {} }));
	WV.searchbox.close = () => {};
	return { WV, calls, opened, table: WV.titlePath.tableFromSiteinfo(KOWIKI) };
}

test('a namespace by any of its names becomes the wiki\'s own; the rest stays as typed', () => {
	const { WV, table } = setup();
	const local = (q) => WV.searchText.localQuery(q, table);
	assert.equal(local('사:홍길동'), '사용자:홍길동');
	assert.equal(local('User: fadsafds/연습장'), '사용자:fadsafds/연습장');
	assert.equal(local('draft:A:B'), '초안:A:B');
	assert.equal(local(':talk:지구'), '토론:지구');
	assert.equal(local('사용자:홍길동'), '사용자:홍길동');
	assert.equal(local('스타워즈: 새로운 희망'), '스타워즈: 새로운 희망');
	assert.equal(local('intitle:지구'), 'intitle:지구');
	assert.equal(local('지구'), '지구');
});

test('words of the search itself are no titles', () => {
	const { WV } = setup();
	['intitle:지구', '지구 -insource:"a"', 'hastemplate:x'].forEach((q) => assert.ok(WV.searchText.hasKeyword(q), q));
	['지구', '사용자:A', '스타워즈: 새로운 희망', '"인용"'].forEach((q) => assert.ok(!WV.searchText.hasKeyword(q), q));
});

test('sister projects: names from the message page, results in the search\'s order', () => {
	const { WV } = setup();
	const captions = WV.searchText.sisterCaptions('wikt:낱말\n이상한 줄\ns:');
	assert.equal(captions.wikt, '낱말');
	assert.equal(captions.s, '위키문헌 검색 결과');
	const list = WV.searchText.sisters({
		s: [{ title: '시', url: 'https://ko.wikisource.org/wiki/%EC%8B%9C', snippet: '<b>시</b>' }],
		wikt: [{ title: '시', url: 'https://ko.wiktionary.org/wiki/%EC%8B%9C' }],
		bad: [{ title: 'x', url: 'javascript:alert(1)' }],
		none: []
	}, captions, 'A&B');
	assert.deepEqual(list.map((s) => s.caption), ['위키문헌 검색 결과', '낱말']);
	assert.equal(list[0].searchUrl, 'https://ko.wikisource.org/wiki/Special:Search?search=A%26B&fulltext=1');
	assert.deepEqual(WV.searchText.sisters(undefined, captions, 'a'), []);
});

test('the account of a user page', () => {
	const { WV } = setup();
	assert.equal(WV.searchText.userOf('사용자:A/b/c', 2), 'A');
	assert.equal(WV.searchText.userOf('사용자토론:A', 3), 'A');
	assert.equal(WV.searchText.userOf('A:B', 0), null);
});

test('no such account: not for registered ones, IP addresses and failed lookups', async () => {
	const { WV, calls } = setup(({ ususers }) => {
		if (ususers === 'broken') throw new Error('x');
		return { query: { users: [ususers === 'Known' ? { userid: 1, name: 'Known' } : { name: ususers, missing: true }] } };
	});
	assert.equal(await WV.missingUser.unregistered('kowiki', 'Fadsafds'), true);
	assert.equal(await WV.missingUser.unregistered('kowiki', 'Known'), false);
	assert.equal(await WV.missingUser.unregistered('kowiki', 'broken'), false);
	const before = calls.length;
	assert.equal(await WV.missingUser.unregistered('kowiki', '1.2.3.4'), false);
	assert.equal(calls.length, before);
});

test('Enter: the page, a user page in any case, a near match, else a search', async () => {
	const pages = {
		'지구': { ns: 0, title: '지구' },
		'사:fadsafds': { ns: 2, title: '사용자:Fadsafds', missing: true },
		'ALBERT einstein': { ns: 0, title: 'ALBERT einstein', missing: true },
		'Draft:없음': { ns: 118, title: '초안:없음', missing: true },
		'사:': { title: '사:', invalid: true, missing: true }
	};
	const { WV, opened } = setup((p) => {
		if (p.titles) return { query: { pages: [pages[p.titles]] } };
		if (p.gsrwhat === 'nearmatch' && p.gsrsearch === 'ALBERT einstein') return { query: { pages: [{ ns: 0, title: '알베르트 아인슈타인' }] } };
		return {};
	});
	WV.searchbox.wiki = 'kowiki';
	for (const q of Object.keys(pages)) await WV.searchbox.go(q);
	assert.deepEqual(opened, [
		'wiki://kowiki/지구',
		'wiki://kowiki/사용자:Fadsafds',
		'wiki://kowiki/알베르트 아인슈타인',
		'wv://search/kowiki/초안:없음',
		'wv://search/kowiki/사용자:'
	]);
});

/** A search tab without a page: what its info line says */
function info(WV, query) {
	const view = new WV.SearchView('', 'kowiki', query);
	const flat = (n) => (typeof n === 'string' ? n : (n.children || []).flat().map(flat).join(''));
	const parts = [];
	view.info = {
		replaceChildren: (...c) => parts.splice(0, parts.length, ...c),
		append: (...c) => parts.push(...c),
		get textContent() { return parts.map(flat).join(''); }
	};
	return view;
}

test('what the line over the results says', () => {
	const { WV } = setup();
	const say = (query, searchinfo, found) => {
		const view = info(WV, query);
		view.showInfo(searchinfo, found);
		return [view.info.textContent, view.asked];
	};
	assert.deepEqual(say('ㅁㄴㅇ', { totalhits: 0 }, false), ['검색어와 일치하는 결과가 없습니다.', 'ㅁㄴㅇ']);
	assert.deepEqual(say('대한민궁', { totalhits: 2, suggestion: '대한민국' }, true), ['약 2건 · 대한민국 문서를 찾고 있으신가요?', '대한민궁']);
	assert.deepEqual(say('Einstien', { totalhits: 622, rewrittenquery: 'einstein' }, true),
		['\'einstein\'의 결과를 보여주고 있습니다. \'Einstien\'의 결과가 없습니다. · 약 622건', 'einstein']);
	assert.deepEqual(say('a', { totalhits: 0, rewrittenquery: 'b' }, false), ['검색어와 일치하는 결과가 없습니다.', 'a']);
});

test('편집 and 역사 beside a result', async () => {
	const { WV } = setup();
	const log = [];
	WV.wikiUrl = (wiki, title, query) => wiki + '/' + title + '?' + new URLSearchParams(query);
	WV.tabs.openLink = async (uri, from, follow) => {
		log.push(['open', uri, from, follow]);
		return { tab: { view: { requestMode: (mode) => log.push(['mode', mode]) } } };
	};
	WV.special = { openAbout: (...args) => log.push(['about', ...args]) };
	const [edit, history] = new WV.SearchView('', 'enwiki', 'x').actions('Who?').children;
	assert.deepEqual([edit.props.href, history.props.href], ['enwiki/Who??action=edit', 'enwiki/Who??action=history']);
	let prevented = 0;
	const click = (link, keys) => link.props.onclick(Object.assign({ button: 0, currentTarget: 'el', preventDefault: () => { prevented++; } }, keys));
	click(edit, { ctrlKey: true }); // the browser's own
	click(history, { shiftKey: true });
	assert.deepEqual([log, prevented], [[], 0]);
	click(edit);
	await new Promise(setImmediate);
	click(history);
	assert.equal(prevented, 2);
	assert.deepEqual(log, [
		['open', 'wiki://enwiki/Who?', 'el', false],
		['mode', 'source'],
		['about', 'enwiki', 'History', 'Who?', 'el']
	]);
});

test('media: not where the wiki leaves them out', async () => {
	const { WV, calls } = setup(() => ({ query: { pages: [
		{ ns: 6, title: '파일:B', index: 2, thumbnail: { source: 'b' } },
		{ ns: 6, title: '파일:C', index: 3 },
		{ ns: 6, title: '파일:A', index: 1, thumbnail: { source: 'a' } }
	] } }));
	assert.equal(await new WV.SearchView('', 'enwiki', 'x').findMedia(), null);
	assert.equal(calls.length, 0);
	const found = await new WV.SearchView('', 'kowiki', 'x').findMedia();
	assert.deepEqual(found.files.map((f) => f.title), ['파일:A', '파일:B']);
});

test('another wiki: its own names; for users the one the wiki says (gender)', async () => {
	const { WV, calls } = setup((p) => ({ query: { pages: [{ ns: 2, title: p.titles.replace('Benutzer:a', 'Benutzerin:A') }] } }));
	WV.wiki.table = async () => WV.titlePath.tableFromSiteinfo({
		namespaces: { 0: { id: 0, name: '' }, 2: { id: 2, name: 'Benutzer', canonical: 'User' }, 4: { id: 4, name: 'Wikipedia' } },
		namespacealiases: [{ id: 2, alias: 'Benutzerin' }, { id: 4, alias: 'WP' }]
	});
	assert.equal(await WV.searchbox.localQuery('dewiki', 'WP:A'), 'Wikipedia:A');
	assert.equal(await WV.searchbox.localQuery('dewiki', '사:A'), '사:A');
	assert.equal(calls.length, 0);
	assert.equal(await WV.searchbox.localQuery('dewiki', 'User:a b'), 'Benutzerin:a b');
	assert.equal(calls.length, 1);
});

test('the button: stands out only where the page can be made', () => {
	const { WV } = setup();
	assert.match(WV.createPageButton('A', true).props.class, /wv2-button-primary/);
	assert.equal(WV.createPageButton('A', true).children[1].children[0], '새 문서 만들기: A');
	assert.doesNotMatch(WV.createPageButton('A', false).props.class, /wv2-button-primary/);
});
