// Tests for the numbers of new pages (WV.untitled, frontend/v2/58-untitled.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const code = ['20-uri.js', '58-untitled.js'].map((f) => fs.readFileSync(path.join(__dirname, '../../v2', f), 'utf8')).join('\n;\n');

/** @param {number} next the id counter kept in the browser */
function setup(next = 1) {
	const drafts = new Map();
	let counter = next;
	const WV = {
		CONST: { STORAGE_KEYS: {} },
		dialog: {},
		sourcePreview: { initial: () => false },
		storage: { get: () => counter, set: (key, value) => { counter = value; } },
		drafts: {
			get: async (uri) => drafts.get(uri) || null,
			put: async (draft) => { drafts.set(draft.uri, draft); },
			remove: async (uri) => { drafts.delete(uri); }
		},
		tabs: {
			list: [],
			open(uri) {
				const parsed = WV.uri.parse(uri);
				assert.ok(WV.untitledTabType.test(parsed), uri);
				const tab = { uri };
				tab.view = WV.untitledTabType.create(uri, parsed, { setTitle(title) { tab.shown = title; }, setDirty() {} });
				this.list.push(tab);
				return tab;
			}
		}
	};
	new Function('WV', code)(WV);
	const close = (tab) => {
		WV.tabs.list.splice(WV.tabs.list.indexOf(tab), 1);
		tab.view.dispose();
	};
	return { WV, drafts, close };
}

test('new pages count from 1 again once all are closed, whatever was opened before', async () => {
	const { WV, close } = setup(57);
	const first = await WV.untitled.open();
	assert.equal(first.view.title, '제목 없음 1');
	const second = await WV.untitled.open();
	assert.equal(second.view.title, '제목 없음 2');
	close(first);
	assert.equal((await WV.untitled.open()).view.title, '제목 없음 3');
	[...WV.tabs.list].forEach(close);
	assert.equal((await WV.untitled.open()).view.title, '제목 없음 1');
});

test('the same number again is another draft', async () => {
	const { WV, drafts } = setup();
	const left = await WV.untitled.open({ text: '남은 글' });
	WV.tabs.list = []; // the window was closed: the draft stays
	const tab = await WV.untitled.open();
	assert.equal(tab.view.title, left.view.title);
	assert.notEqual(tab.uri, left.uri);
	assert.equal(drafts.get(left.uri).text, '남은 글');
});

test('two opened at once get two numbers', async () => {
	const { WV } = setup();
	const tabs = await Promise.all([WV.untitled.open(), WV.untitled.open()]);
	assert.deepEqual(tabs.map((t) => t.view.title), ['제목 없음 1', '제목 없음 2']);
});

test('a translation takes no number, and shows its name before it is loaded', async () => {
	const { WV } = setup();
	const tab = await WV.untitled.open({ meta: { label: '번역: Apple' } });
	assert.equal(tab.view.title, '제목 없음');
	await tab.view.showLabel();
	assert.equal(tab.shown, '번역: Apple');
	assert.equal((await WV.untitled.open()).view.title, '제목 없음 1');
});

test('a tab closed during its translation leaves no draft behind', async () => {
	const { WV, drafts, close } = setup();
	const tab = await WV.untitled.open({ meta: { label: '번역: Apple' } });
	close(tab);
	await tab.view.endStream('받은 부분', '번역을 중지했습니다.');
	await tab.view.writeDraft();
	assert.equal(drafts.size, 0);
});
