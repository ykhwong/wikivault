// Tests for the 🌐 counts on the welcome tab's 번역 제안 (frontend/v2/60-welcome.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

function setup(data, { fail = false, onFetch } = {}) {
	const batches = [];
	const WV = new Function(read('00-constants.js') + '\nreturn WV;')();
	WV.uri = { internal: (name) => 'wv://' + name, wiki: (wiki, title) => wiki + ':' + title };
	WV.h = (tag, attrs, ...children) => ({
		tag, attrs, children,
		replaceChildren(...nodes) { this.children = nodes; }
	});
	WV.icon = (name) => ({ icon: name });
	WV.wiki = { isHome: (w) => w === WV.CONST.HOME_WIKI };
	new Function('WV', read('65-explorer.js'))(WV);
	WV.explorer.fetchLangs = async (wiki, titles) => {
		batches.push(titles);
		if (onFetch) onFetch();
		if (fail) throw new Error('boom');
		return new Map(titles.filter((t) => t !== 'Gone').map((t) => [t, { count: t.length, ko: null, langs: null }]));
	};
	const fetch = async () => ({ ok: true, json: async () => data });
	const quiet = { warn() {} };
	new Function('WV', 'fetch', 'console', read('59-suggestions.js') + '\n;\n' + read('60-welcome.js'))(WV, fetch, quiet);
	const view = new WV.WelcomeView();
	view.listEl = WV.h('ul');
	return { WV, view, batches };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

test('the globe count follows the priority badge, beside the row button', async () => {
	const { WV, view } = setup({ bothJaZh: ['Alpha'], multiLang: ['Gone'] });
	const toggled = [];
	WV.langLinks.toggle = (anchor, wiki, title) => toggled.push([wiki, title]);
	await view.loadSuggestions();
	await settle();
	const [row, gone] = view.listEl.children;
	const [button, slot] = row.children;
	assert.equal(button.children[1].children[0], '중요도 높음');
	const count = slot.children[0];
	assert.equal(count.tag, 'button');
	assert.deepEqual(count.children, [{ icon: 'globe' }, '5']);
	count.attrs.onclick({ stopPropagation() {} });
	assert.deepEqual(toggled, [['enwiki', 'Alpha']]);
	assert.deepEqual(gone.children[1].children, []);
});

test('50 titles per request, and known counts are not asked again', async () => {
	const titles = Array.from({ length: 121 }, (_, i) => 'T' + i);
	const { WV, view, batches } = setup({ eitherJaZh: titles });
	WV.explorer.langCache.set('enwiki|T0', { count: 7, ko: null, langs: null });
	await view.loadSuggestions();
	await settle();
	assert.deepEqual(batches.map((b) => b.length), [50, 50, 20]);
	assert.equal(view.listEl.children[0].children[1].children[0].children[1], '7');
	assert.ok(view.listEl.children.every((row) => row.children[1].children.length === 1));
});

test('a failed lookup keeps the suggestions; a closed tab stops asking', async () => {
	const failed = setup({ bothJaZh: ['Alpha'] }, { fail: true });
	await failed.view.loadSuggestions();
	await settle();
	assert.equal(failed.view.listEl.children[0].children[0].children[0].children[0], 'Alpha');
	assert.deepEqual(failed.view.listEl.children[0].children[1].children, []);

	const titles = Array.from({ length: 120 }, (_, i) => 'T' + i);
	const closed = setup({ bothJaZh: titles }, { onFetch: () => closed.view.dispose() });
	await closed.view.loadSuggestions();
	await settle();
	assert.equal(closed.batches.length, 1);
});
