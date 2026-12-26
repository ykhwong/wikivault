// Tests for 출처 제안 on the welcome tab (frontend/v2/60-welcome.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

function setup(answer) {
	const urls = [];
	const opened = [];
	const WV = new Function(read('00-constants.js') + '\n' + read('29-welcome-cards.js') + '\nreturn WV;')();
	WV.uri = { internal: (name) => 'wv://' + name };
	WV.h = (tag, attrs, ...children) => ({
		tag, attrs, children,
		replaceChildren(...nodes) { this.children = nodes; }
	});
	WV.cite = { uri: (title) => 'wv://cite/' + title };
	WV.tabs = { openLink: (uri) => opened.push(uri) };
	const fetch = async (url) => { urls.push(url); return answer(); };
	new Function('WV', 'fetch', 'console', read('59-suggestions.js') + '\n;\n' + read('60-welcome.js'))(WV, fetch, { warn() {} });
	const view = new WV.WelcomeView();
	view.listEl = WV.h('ul');
	view.citeListEl = WV.h('ul');
	view.citeMoreButton = { hidden: true };
	const titles = () => view.citeListEl.children.map((row) => row.children[0].children[0].children[0]);
	return { WV, view, urls, opened, titles };
}
const pagesOf = (n) => Array.from({ length: n }, (_, i) => ({ title: '문서' + i, source: 'Page ' + i }));
const ok = (pages) => async () => ({ ok: true, json: async () => ({ pages }) });

test('a suggestion opens 출처 찾기 of the article, and names the English one', async () => {
	const { view, urls, opened } = setup(ok([{ title: '에펠탑', source: 'Eiffel Tower' }]));
	await view.loadCiteSuggestions();
	assert.match(urls[0], /\/api\/v2\/cite\/suggestions$/);
	const [button] = view.citeListEl.children[0].children;
	assert.deepEqual(button.children.map((c) => c.children[0]), ['에펠탑', 'Eiffel Tower']);
	button.attrs.onclick({ currentTarget: null });
	assert.deepEqual(opened, ['wv://cite/에펠탑']);
	assert.equal(view.citeMoreButton.hidden, true);
});

test('다른 문서 보기 goes through all of them before any comes back', async () => {
	const { WV, view, titles } = setup(ok(pagesOf(75)));
	await view.loadCiteSuggestions();
	assert.equal(view.citeMoreButton.hidden, false);
	const seen = [...titles()];
	assert.equal(seen.length, WV.WelcomeView.CITE_COUNT);
	view.showCiteSuggestions();
	seen.push(...titles());
	view.showCiteSuggestions();
	seen.push(...titles().slice(0, 15));
	assert.equal(new Set(seen).size, 75);
});

test('a failure or an empty list is said in its own list only', async () => {
	const failed = setup(async () => ({ ok: false, status: 503 }));
	await failed.view.loadCiteSuggestions();
	assert.match(failed.view.citeListEl.children[0].children[0], /불러오지 못했습니다/);
	assert.deepEqual(failed.view.listEl.children, []);
	const empty = setup(ok([]));
	await empty.view.loadCiteSuggestions();
	assert.match(empty.view.citeListEl.children[0].children[0], /없습니다/);
});
