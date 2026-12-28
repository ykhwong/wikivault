// Tests for WV.isSpecialTitle (frontend/v2/22-wiki-api.js) and the tabs of other
// wikis' special pages (56-special.js, 55-wiki-page.js, 52-wiki-html.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const source = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

const SITEINFO = {
	jawiki: { namespaces: { '-1': { id: -1, name: '特別', canonical: 'Special' } }, namespacealiases: [] },
	frwiki: { namespaces: { '-1': { id: -1, name: 'Spécial', canonical: 'Special' } }, namespacealiases: [] },
	viwiki: { namespaces: { '-1': { id: -1, name: 'Đặc biệt', canonical: 'Special' } }, namespacealiases: [] },
	zhwiki: {
		namespaces: { '-1': { id: -1, name: 'Special', canonical: 'Special' } },
		namespacealiases: [{ id: -1, alias: '特殊' }, { id: 4, alias: 'WP' }]
	}
};
const ALIASES = {
	jawiki: [{ realname: 'History', aliases: ['履歴', 'History'] }, { realname: 'Diff', aliases: ['差分', 'Diff'] }],
	frwiki: [{ realname: 'History', aliases: ['History'] }]
};

/** stored: the wikis whose siteinfo is in localStorage (from long ago) */
function setup({ stored = [], canStore = true } = {}) {
	const store = {};
	stored.forEach((wiki) => { store['wikivault2_siteinfo_' + wiki] = { time: 0, query: SITEINFO[wiki] }; });
	const WV = {
		CONST: {
			HOME_WIKI: 'kowiki',
			FRAME_PARAMS: {},
			WIKIS: Object.fromEntries(['kowiki', 'jawiki', 'frwiki', 'viwiki', 'zhwiki'].map((w) => [w, { host: w.slice(0, 2) + '.wikipedia.org' }]))
		},
		storage: { get: (key, fallback) => store[key] || fallback, set: (key, value) => { if (canStore) store[key] = value; } },
		uri: null,
		newTopic: { fromQuery: () => null },
		internal: () => ''
	};
	const mw = {
		ForeignApi: class {
			constructor(url) { this.wiki = /\/\/(\w+)\./.exec(url)[1] + 'wiki'; }
			get(params) {
				return Promise.resolve({
					query: params.siprop === 'specialpagealiases' ? { specialpagealiases: ALIASES[this.wiki] } : SITEINFO[this.wiki]
				});
			}
		}
	};
	const load = (name, end) => {
		const code = source(name);
		new Function('WV', 'mw', 'location', end ? code.slice(0, code.indexOf(end)) : code)(WV, mw, { href: 'https://ko.wikipedia.org/' });
	};
	load('20-uri.js');
	load('22-wiki-api.js');
	load('52-wiki-html.js', 'WV.PreviewView = class');
	load('56-special.js');
	const page = source('55-wiki-page.js');
	const at = page.indexOf('WV.wikiPageTabType = {');
	new Function('WV', page.slice(at, page.indexOf('\n};', at) + 3))(WV);
	return WV;
}

test('the English and Korean names on every wiki', () => {
	const WV = setup();
	['Special:Diff/1', 'special:x', '특수:역사/가', '특수기능:기여'].forEach((t) => {
		assert.equal(WV.isSpecialTitle(t), true, t);
		assert.equal(WV.isSpecialTitle(t, 'jawiki'), true, t);
	});
	['', '가', 'Special', '틀:특수:가', 'Specials:A', '特別:履歴/東京'].forEach((t) => assert.equal(WV.isSpecialTitle(t), false, t));
});

test("a wiki's own names and aliases, from an old cache too", () => {
	const WV = setup({ stored: ['jawiki', 'frwiki', 'viwiki', 'zhwiki'] });
	assert.equal(WV.isSpecialTitle('特別:履歴/東京', 'jawiki'), true);
	assert.equal(WV.isSpecialTitle('Spécial:History/Paris', 'frwiki'), true);
	assert.equal(WV.isSpecialTitle('Đặc_biệt:Lịch_sử/A', 'viwiki'), true);
	assert.equal(WV.isSpecialTitle('特殊:历史/A', 'zhwiki'), true);
	assert.equal(WV.isSpecialTitle('WP:A', 'zhwiki'), false);
	assert.equal(WV.isSpecialTitle('特別:履歴/東京', 'frwiki'), false, 'only on its own wiki');
	assert.equal(WV.isSpecialTitle('東京', 'jawiki'), false);
});

test('역사 of another wiki opens a special page tab, not a page tab', async () => {
	for (const canStore of [true, false]) {
		for (const [wiki, title, uri] of [
			['jawiki', '東京', 'wiki://jawiki/特別:履歴/東京'],
			['frwiki', 'Paris', 'wiki://frwiki/Spécial:History/Paris']
		]) {
			const WV = setup({ canStore });
			const opened = [];
			WV.tabs = { open: (u) => opened.push(u) };
			await WV.special.openAbout(wiki, 'History', title);
			assert.deepEqual(opened, [uri]);
			const parsed = WV.uri.parse(uri);
			assert.equal(WV.wikiPageTabType.test(parsed), false);
			assert.equal(WV.specialTabType.test(parsed), true);
			const parts = WV.special.split(wiki, parsed.title);
			assert.equal(parts.real, 'History');
			assert.equal(parts.sub, title);
		}
	}
});

test('links to special pages keep their query on other wikis', () => {
	const WV = setup({ stored: ['jawiki'] });
	const link = (title, query) => WV.wikiHtml.uriFromUrl('https://ja.wikipedia.org/w/index.php?title=' + encodeURIComponent(title) + query, 'jawiki');
	assert.equal(link('特別:ログ', '&type=move'), 'wiki://jawiki/特別:ログ?type=move');
	assert.equal(link('東京', '&action=raw'), null);
});
