// Tests for the 🌐 of a page tab after its page was linked (linked in
// frontend/v2/69-interwiki.js, linkInterwiki in 73-publish.js, langInfo in 65-explorer.js),
// and for 문서 새로 고침 (purge in 55-wiki-page.js and 26-spaces.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

/** langs: 'wiki|title' -> what that wiki answers now: { count, ko } */
function setup(langs = {}) {
	const notes = [];
	const purged = [];
	const asked = [];
	const state = { onPurge() {}, purge: null };
	const api = (wiki) => ({
		get: async (params) => {
			asked.push(wiki + '|' + params.titles);
			const known = langs[wiki + '|' + params.titles] || { count: 0 };
			return { query: { pages: [{
				title: params.titles, langlinkscount: known.count, pageprops: { wikibase_item: 'Q1' },
				langlinks: params.lllang === 'ko' && known.ko ? [{ lang: 'ko', title: known.ko }] : []
			}] } };
		},
		post: async (params) => {
			purged.push(wiki + '|' + params.titles);
			state.onPurge(wiki, params);
			return state.purge || { purge: [{ title: params.titles, purged: true, linkupdate: true }] };
		}
	});
	const mw = {
		user: { isNamed: () => true },
		ForeignApi: class { async postWithToken(type, params) { state.linked = params; } }
	};
	const WV = {
		CONST: {
			HOME_WIKI: 'kowiki', PRIORITY_LANGS: ['en', 'ja', 'zh'],
			WIKIS: { kowiki: { lang: 'ko', label: '한국어 위키백과' }, enwiki: { lang: 'en', label: '영어 위키백과' } }, STORAGE_KEYS: {}
		},
		ApiError: class extends Error { constructor(code, res) { super(res.error.info); this.code = code; } },
		uri: {
			wiki: (wiki, title) => 'wiki://' + wiki + '/' + title,
			parse: (uri) => { const [, wiki, title] = /^wiki:\/\/(\w+)\/(.+)$/.exec(uri); return { scheme: 'wiki', wiki, title }; }
		},
		wiki: { exists: () => true, isHome: (wiki) => wiki === 'kowiki', api, call: (promise) => promise },
		translate: { langOf: (wiki) => wiki.replace('wiki', '') },
		notify: (text) => notes.push(text),
		tabs: { list: [], findByUri: (uri) => WV.tabs.list.find((t) => t.uri === uri) || null },
		storage: { get: (key, fallback) => fallback, set() {} }
	};
	const quiet = { warn() {}, error() {}, log() {} };
	const files = ['26-spaces.js', '65-explorer.js', '69-interwiki.js', '73-publish.js', '55-page-tools.js', '55-wiki-page.js'];
	new Function('WV', 'mw', 'console', files.map(read).join('\n;\n'))(WV, mw, quiet);
	const spaces = {};
	WV.spaces = { wiki: (wiki) => spaces[wiki] || (spaces[wiki] = new WV.WikiSpace(wiki)) };
	WV.explorer.langParts = (info) => ['🌐 ' + info.count + (info.ko ? ' ko' : '')];
	WV.interwiki.CONFIRM_MS = [1, 1, 1];

	const openTab = (wiki, title, rest = {}) => {
		const view = Object.assign(Object.create(WV.WikiPageView.prototype), {
			uri: WV.uri.wiki(wiki, title), wiki, title, pageTitle: title, mode: 'source', space: WV.spaces.wiki(wiki),
			doc: { exists: true, title, actions: { edit: true } }, text: '글', baseText: '글', dirty: false,
			frame: null, section: null, editor: {}, saveButton: {}, reply: { modified: false },
			shortDesc: { isFocused: () => false, edit: null }, categories: { isFocused: () => false, edit: null },
			langsEl: { parts: [], replaceChildren(...parts) { this.parts = parts; }, contains: () => false },
			reloads: 0, reloadRead() { this.reloads++; }
		}, rest);
		WV.tabs.list.push({ uri: view.uri, view });
		return view;
	};
	return { WV, langs, notes, purged, asked, state, openTab };
}
const until = async (done) => {
	for (let i = 0; i < 200 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 2));
	assert.ok(done());
};

// --- 🌐 ---

test('publishing: the open tab counts the languages at once, both pages are purged until the wiki has the link', async () => {
	const s = setup({ 'enwiki|Wren Day': { count: 4 } });
	const view = s.openTab('kowiki', '굴뚝새의 날');
	await view.showLangs(view.doc);
	assert.deepEqual(view.langsEl.parts, ['🌐 0']);

	// The wiki knows it only after the second purge
	s.state.onPurge = (wiki) => {
		if (s.purged.filter((p) => p.startsWith('kowiki')).length === 2 && wiki === 'kowiki') s.langs['kowiki|굴뚝새의 날'] = { count: 6 };
	};
	await s.WV.publish.linkInterwiki('enwiki', 'Wren Day', '굴뚝새의 날');
	assert.equal(s.state.linked.linktitle, '굴뚝새의 날');
	assert.deepEqual(view.langsEl.parts, ['🌐 5']);
	await until(() => view.langsEl.parts[0] === '🌐 6');
	assert.deepEqual(s.purged, ['kowiki|굴뚝새의 날', 'enwiki|Wren Day', 'kowiki|굴뚝새의 날']);
	assert.equal(s.WV.explorer.langCache.get('kowiki|굴뚝새의 날').linkedAt, undefined);
});

test('closed and opened again: the wiki is asked anew, but a link it does not know yet stays', async () => {
	const s = setup({ 'enwiki|Wren Day': { count: 4 } });
	s.WV.interwiki.CONFIRM_MS = [];
	await s.WV.publish.linkInterwiki('enwiki', 'Wren Day', '굴뚝새의 날');
	const view = s.openTab('kowiki', '굴뚝새의 날');
	await view.showLangs(view.doc);
	assert.deepEqual(view.langsEl.parts, ['🌐 5']);

	// Linked on Wikidata itself: shown the next time the page is loaded
	const other = s.openTab('kowiki', '수달');
	await other.showLangs(other.doc);
	assert.deepEqual(other.langsEl.parts, ['🌐 0']);
	s.langs['kowiki|수달'] = { count: 90 };
	await other.showLangs(other.doc);
	assert.deepEqual(other.langsEl.parts, ['🌐 90']);
});

test('an answer that was on its way while the page was linked does not undo the link', async () => {
	const s = setup();
	s.WV.interwiki.CONFIRM_MS = [];
	const view = s.openTab('kowiki', '굴뚝새의 날');
	const loading = view.showLangs(view.doc);
	s.WV.interwiki.linked({ wiki: 'kowiki', title: '굴뚝새의 날' }, { wiki: 'enwiki', title: 'Wren Day' }, 5);
	await loading;
	assert.deepEqual(view.langsEl.parts, ['🌐 5']);
});

test('the original, if known, gets its ko mark; if not, it is purged but not asked', async () => {
	const s = setup({ 'enwiki|Wren Day': { count: 4 }, 'kowiki|굴뚝새의 날': { count: 5 } });
	const page = { wiki: 'kowiki', title: '굴뚝새의 날' };
	const target = { wiki: 'enwiki', title: 'Wren Day' };
	await s.WV.interwiki.linked(page, target, 5);
	assert.ok(s.purged.includes('enwiki|Wren Day'));
	assert.ok(!s.asked.includes('enwiki|Wren Day'));

	const view = s.openTab('enwiki', 'Wren Day');
	await view.showLangs(view.doc);
	assert.deepEqual(view.langsEl.parts, ['🌐 4']);
	s.WV.interwiki.CONFIRM_MS = [];
	await s.WV.interwiki.linked(page, target, 5);
	assert.deepEqual(view.langsEl.parts, ['🌐 5 ko']);
});

test('a list open under the 🌐 keeps its button', async () => {
	const s = setup();
	const view = s.openTab('kowiki', '수달');
	await view.showLangs(view.doc);
	s.WV.langLinks.popup = {};
	view.langsEl.contains = () => true;
	s.WV.interwiki.CONFIRM_MS = [];
	s.WV.interwiki.linked({ wiki: 'kowiki', title: '수달' }, { wiki: 'enwiki', title: 'Otter' }, 3);
	assert.deepEqual(view.langsEl.parts, ['🌐 0']);
});

// --- 문서 새로 고침 ---

test('saving without a change purges the page and loads it again', async () => {
	const s = setup();
	const heading = { heading: '역사', editor: {} };
	const frame = { loaded: true, modified: false, checkModified() {}, showSaveDialog() { throw new Error('dialog'); } };
	for (const rest of [{}, { section: heading }, { mode: 'visual', frame }]) {
		s.purged.length = s.notes.length = 0;
		const view = s.openTab('kowiki', '수달' + s.WV.tabs.list.length, rest);
		assert.equal(await view.save(), false);
		assert.deepEqual(s.purged, ['kowiki|' + view.title]);
		assert.equal(view.reloads, 1);
		assert.equal(view.fragment, rest.section ? '역사' : undefined);
		assert.match(s.notes.at(-1), /새 판을 만들지 않고 문서를 새로 고쳤습니다/);
		assert.equal(view.saveButton.disabled, false);
	}
});

test('changes in the visual editor still go to its save dialog', async () => {
	const s = setup();
	let dialogs = 0;
	const view = s.openTab('kowiki', '수달', { mode: 'visual' });
	view.frame = { loaded: true, checkModified() { view.dirty = true; }, showSaveDialog: () => { dialogs++; return true; } };
	await view.save();
	assert.equal(dialogs, 1);
	assert.deepEqual(s.purged, []);
});

test('a purge leaves a tab with unsaved changes alone', async () => {
	const s = setup();
	for (const rest of [{ dirty: true }, { shortDesc: { edit: {} } }, { categories: { edit: {} } }]) {
		const view = s.openTab('kowiki', '수달' + s.WV.tabs.list.length, rest);
		await view.purge();
		assert.equal(view.reloads, 0);
		assert.equal(view.readStale, true);
		assert.match(s.notes.at(-1), /저장하지 않은 편집이 있어/);
	}
	assert.equal(s.purged.length, 3);

	// Typed while the wiki was at it
	const view = s.openTab('kowiki', '타자');
	s.state.onPurge = () => { view.dirty = true; };
	await view.purge(true);
	assert.equal(view.reloads, 0);
});

test('a refused purge is reported, a tab closed meanwhile is not loaded again', async () => {
	const s = setup();
	const view = s.openTab('kowiki', '수달');
	s.state.purge = { warnings: {}, purge: [{ title: '수달' }] };
	await view.purge();
	assert.equal(view.reloads, 0);
	assert.match(s.notes.at(-1), /새로 고치지 못했습니다/);
	assert.equal(view.saveButton.disabled, false);

	s.state.purge = null;
	s.state.onPurge = () => { s.WV.tabs.list.length = 0; };
	await view.purge();
	assert.equal(view.reloads, 0);
});
