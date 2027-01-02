// Tests for 토론 / 문서 in the toolbar of a page tab (frontend/v2/55-page-tools.js, read() in
// 26-spaces.js) and for the toolbar moving together in wide windows (42-narrow.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const load = (WV, files, ...more) => files.forEach((file) =>
	new Function('WV', 'mw', 'window', 'getComputedStyle', fs.readFileSync(path.join(__dirname, '../../v2', file), 'utf8'))(WV, {}, ...more));
const classList = () => {
	const names = new Set();
	return { add: (n) => names.add(n), remove: (n) => names.delete(n), toggle: (n, on) => (on ? names.add(n) : names.delete(n)), contains: (n) => names.has(n) };
};

test('read: the talk page of a page, the page of a talk page', async () => {
	let page;
	const WV = {
		uri: { wiki: (w, t) => 'wiki://' + w + '/' + t, parse: (u) => ({ scheme: 'wiki', wiki: 'kowiki', title: u.slice(14) }) },
		wiki: { exists: () => true, api: () => ({ get: async () => ({ query: { pages: [page] } }) }) }
	};
	load(WV, ['26-spaces.js']);
	const associated = async (p) => {
		page = p;
		return (await new WV.WikiSpace('kowiki').read('wiki://kowiki/' + p.title)).associated;
	};
	assert.deepEqual(await associated({ ns: 0, title: 'A', associatedpage: '토론:A', talkid: 5 }), { title: '토론:A', talk: true, exists: true });
	assert.deepEqual(await associated({ ns: 118, title: '초안:A', associatedpage: '초안토론:A' }), { title: '초안토론:A', talk: true, exists: false });
	assert.deepEqual(await associated({ ns: 3, title: '사용자토론:A', associatedpage: '사용자:A', subjectid: 7 }), { title: '사용자:A', talk: false, exists: true });
	assert.equal(await associated({ ns: 2600, title: '주제:A' }), null);
});

test('the link: its words, and none yet', () => {
	const tabs = {};
	const WV = { uri: { wiki: (w, t) => t }, wikiUrl: (w, t) => 'https://' + w + '/' + t, tabs: { findByUri: (u) => tabs[u] || null } };
	load(WV, ['55-page-tools.js', '55-wiki-page.js']);
	const view = (doc) => Object.assign(Object.create(WV.WikiPageView.prototype), { wiki: 'kowiki', doc, talkLink: { classList: classList() } });
	const page = view({ exists: true, associated: { title: '토론:A', talk: true, exists: false } });
	page.updateTalkLink();
	assert.equal(page.talkLink.textContent, '토론');
	assert.equal(page.talkLink.href, 'https://kowiki/토론:A');
	assert.match(page.talkLink.title, /아직 토론 문서가 없습니다/);
	assert.ok(page.talkLink.classList.contains('wv2-tab-action-none'));

	const talk = view({ exists: true, associated: { title: 'A', talk: false, exists: false } });
	talk.updateTalkLink();
	assert.equal(talk.talkLink.textContent, '문서');
	assert.equal(talk.talkLink.title, 'A');
	assert.ok(!talk.talkLink.classList.contains('wv2-tab-action-none'));

	// The talk page was made after the tab of its page was read
	tabs.A = { view: page };
	talk.tellSubjectPage();
	assert.equal(page.talkLink.title, '토론:A');
	assert.ok(!page.talkLink.classList.contains('wv2-tab-action-none'));

	const none = view({ exists: true, associated: null });
	none.updateTalkLink();
	none.tellSubjectPage();
	assert.equal(none.talkLink.hidden, true);
});

test('a wide window: the actions move together only when there is no room', () => {
	const WV = { CONST: { NARROW: { DRAWERS: 900, PHONE: 600 } }, h: () => ({}) };
	load(WV, ['42-narrow.js'], { matchMedia: () => ({ matches: false }) }, () => ({ paddingLeft: '32px', paddingRight: '8px', columnGap: '8px' }));
	const tight = (bar, actions) => {
		const parentElement = { clientWidth: bar, classList: classList() };
		Object.assign(WV.toolbarMore, { button: {}, actions: { parentElement, offsetWidth: actions, firstElementChild: null } });
		WV.toolbarMore.fit();
		return parentElement.classList.contains('wv2-tight');
	};
	assert.equal(tight(724, 676), false);
	assert.equal(tight(724, 677), true);
	assert.equal(tight(0, 677), false); // not on screen
});
