// Tests for the page's tools in the 역사 tab (frontend/v2/57-history-page.js, 55-page-tools.js),
// the page read without its text (26-spaces.js), names in the list (29-history-text.js) and
// deleting a page from there (69-delete.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

function setup(title = '세종', wiki = 'kowiki') {
	const log = [];
	const tabs = [];
	const WV = {
		uri: { wiki: (w, t) => 'wiki://' + w + '/' + t },
		wiki: { isHome: (w) => w === 'kowiki' },
		spaces: { wiki: () => ({ purge: async (uri) => log.push(['purge', uri]) }) },
		notify: (text) => log.push(['notify', text]),
		publish: { open: (view) => log.push(['publish', view.name]) },
		tabs: {
			findByUri: (uri) => tabs.find((t) => t.uri === uri) || null,
			open: (uri) => {
				let tab = WV.tabs.findByUri(uri);
				if (!tab) {
					tab = { id: tabs.length + 1, uri, view: {
						name: 'page', mode: null,
						requestMode: (mode) => log.push(['mode', mode]),
						requestTranslate: () => log.push(['translate']),
						whenLoaded: (run) => run()
					} };
					tabs.push(tab);
					log.push(['open', uri]);
				}
				return tab;
			},
			close: async (id) => log.push(['close', id])
		}
	};
	const mw = { Title: class {
		constructor(t) { this.ns = { '초안': 118, '사용자토론': 3, '사용자': 2 }[t.split(':')[0]] || 0; }
		getNamespaceId() { return this.ns; }
	} };
	['29-history-text.js', '55-page-tools.js', '57-history-page.js', '69-delete.js'].forEach((f) => new Function('WV', 'mw', read(f))(WV, mw));
	const history = { wiki, title, goLatest: async () => log.push(['history']), edited: () => log.push(['edited']) };
	const page = new WV.HistoryPage(history);
	page.load = () => log.push(['load']);
	return { WV, page, log, tabs };
}

test('reading and editing go on in the page\'s own tab', () => {
	const t = setup();
	t.page.pressMode('source');
	assert.deepEqual(t.log, [['open', 'wiki://kowiki/세종'], ['mode', 'source']]);
	t.log.length = 0;
	t.tabs[0].view.mode = 'source'; // open already, with text being edited
	t.page.pressMode('source');
	assert.deepEqual(t.log, []);
	t.page.pressMode('read');
	assert.deepEqual(t.log, [['mode', 'read']]);
});

test('translating and publishing wait for the page\'s own tab', () => {
	const t = setup();
	t.page.translatePage();
	t.page.publishPage();
	assert.deepEqual(t.log.slice(1), [['translate'], ['publish', 'page']]);
});

test('purge: by the page\'s tab if there is one', async () => {
	const t = setup();
	await t.page.purge();
	assert.deepEqual(t.log.filter(([k]) => k === 'purge'), [['purge', 'wiki://kowiki/세종']]);
	t.log.length = 0;
	t.WV.tabs.open(t.page.uri).view = { doc: {}, purge: async () => t.log.push(['tab purge']) };
	t.log.length = 0;
	await t.page.purge();
	assert.deepEqual(t.log, [['tab purge']]);
});

test('the text is read only where 일반 문서로 게시 may need it', () => {
	assert.equal(setup('세종').page.needsText(), false);
	assert.equal(setup('초안:세종').page.needsText(), true);
	assert.equal(setup('사용자:A/WikiVault/B').page.needsText(), true);
	assert.equal(setup('사용자토론:A').page.needsText(), false);
	assert.equal(setup('초안:세종', 'enwiki').page.needsText(), false);
});

test('read() without the text asks for no content, and knows the rest', async () => {
	let asked;
	const WV = {
		uri: { wiki: (w, t) => 'wiki://' + w + '/' + t, parse: () => ({ scheme: 'wiki', wiki: 'kowiki', title: 'A' }) },
		wiki: { exists: () => true, api: () => ({ get: async (params) => {
			asked = params;
			return { query: { pages: [{ ns: 0, title: 'A', contentmodel: 'wikitext', revisions: [{ revid: 9, timestamp: 'T' }], actions: { edit: true } }] } };
		} }) }
	};
	new Function('WV', read('26-spaces.js'))(WV);
	const doc = await new WV.WikiSpace('kowiki').read('wiki://kowiki/A', { text: false });
	assert.equal(asked.prop, 'revisions|info');
	assert.equal(asked.rvprop, 'ids|timestamp');
	assert.equal(asked.rvslots, undefined);
	assert.deepEqual([doc.exists, doc.text, doc.contentModel, doc.revision.id, doc.actions.edit], [true, '', 'wikitext', 9, true]);
});

test('deleted from the 역사 tab: the page\'s tab goes, but not with unsaved text', async () => {
	const t = setup();
	t.page.space = { remove: async () => ({ title: '세종' }) };
	t.WV.tabs.list = t.tabs;
	const tab = t.WV.tabs.open(t.page.uri);
	tab.dirty = true;
	t.log.length = 0;
	await t.WV.deletion.deleteNow(t.page, { title: '세종' }, { reason: 'x' });
	assert.deepEqual(t.log.slice(1), [['history'], ['load']]);
	tab.dirty = false;
	t.log.length = 0;
	await t.WV.deletion.deleteNow(t.page, { title: '세종' }, { reason: 'x' });
	assert.deepEqual(t.log.slice(1), [['close', 1], ['history'], ['load']]);
});

test('names: IPv6 addresses cut in the middle, nothing else', () => {
	const { shortName } = setup().WV.historyText;
	assert.equal(shortName('2001:4430:410E:2E65:0:0:2DF:CB1E'), '2001:4430…CB1E');
	['192.0.2.1', '~2026-12345-67', 'Renamed user 48a4133f735ce1d67f2518b54f01660e', '1:2:3:4:5:6:7:8', 'a:b'].forEach((n) => assert.equal(shortName(n), n));
});

test('번역 보강: on articles with other languages, once those are known', () => {
	const shown = (doc, info) => {
		const { WV, page } = setup();
		WV.explorer = { langCache: new Map(info ? [['kowiki|세종', info]] : []) };
		page.supplementButton = {};
		page.doc = { title: '세종', exists: true, ns: 0, redirect: false, contentModel: 'wikitext', actions: { edit: true }, ...doc };
		page.updateSupplementButton();
		const { hidden, disabled } = page.supplementButton;
		return hidden ? 'hidden' : disabled ? 'disabled' : 'shown';
	};
	assert.equal(shown({}, { count: 3 }), 'shown');
	assert.equal(shown({ actions: {} }, { count: 3 }), 'disabled');
	[[{}, null], [{}, { count: 0 }], [{ ns: 14 }, { count: 3 }], [{ redirect: true }, { count: 3 }], [{ exists: false }, { count: 3 }]]
		.forEach(([doc, info]) => assert.equal(shown(doc, info), 'hidden'));
});
