// Tests for the mode of a page tab after a save (WV.WikiPageView in
// frontend/v2/55-wiki-page.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const notes = [];
const WV = {
	ApiError: class extends Error {},
	drafts: { remove: async () => {} },
	notify: (text) => notes.push(text),
	dialog: { alert: async (text) => { throw new Error('alert: ' + text); } },
	tabs: { active: () => null },
	wiki: { isHome: () => true }
};
for (const file of ['28-outline-parse.js', '55-page-tools.js', '55-wiki-page.js']) {
	new Function('WV', 'mw', fs.readFileSync(path.join(__dirname, '../../v2', file), 'utf8'))(WV, { user: { isNamed: () => true } });
}

const TEXT = '도입부\n\n== 역사 ==\n옛 내용\n\n== 지리 ==\n산';

/** A page tab without its screen, edited to text; answer: what the wiki reads after the save */
function page({ mode = 'source', text = TEXT + '!', answer = {}, ...rest } = {}) {
	const modes = [];
	const view = Object.assign(Object.create(WV.WikiPageView.prototype), {
		uri: 'wiki://kowiki/서울', wiki: 'kowiki', title: '서울', mode, text, baseText: TEXT, origin: null,
		frame: null, section: null, editor: null, saveButton: {}, banner: {}, sectionNote: {},
		reply: { modified: false }, outline: { textChanged() {} }, ctx: { setDirty() {} },
		doc: { exists: true, user: null }, base: { exists: true, revision: { id: 5 } },
		setDoc(doc) { this.doc = doc; },
		async setMode(next) { modes.push(next); this.mode = next; },
		async showVisual() { modes.push('visual again'); },
		space: {
			write: async () => ({ revid: 6 }),
			read: async () => ({ exists: true, text: view.getText(), revision: { id: 6 }, ...answer })
		}
	}, rest);
	return { view, modes };
}
const SAVE = { summary: '', minor: false };
const frame = () => ({ modified: false, takeText: async () => null, setSaving() {}, checkModified() {}, destroy() {} });

test('a save goes to read mode, from the source and the visual editor', async () => {
	for (const options of [{}, { mode: 'visual', frame: frame() }, { mode: 'read' }]) {
		const { view, modes } = page(options);
		assert.equal(await view.saveWith(SAVE), true);
		assert.deepEqual(modes, ['read']);
		assert.equal(view.readStale, true);
		assert.equal(view.dirty, false);
	}
});

test('a failed save keeps the editor', async () => {
	const { view, modes } = page();
	view.space.write = async () => { throw new WV.ApiError('x'); };
	WV.dialog.alert = async () => {};
	assert.equal(await view.saveWith(SAVE), false);
	assert.deepEqual(modes, []);
});

test('the editor stays when something was typed during the save', async () => {
	const { view, modes } = page();
	view.space.write = async () => { view.text += ' 더'; return { revid: 6 }; };
	assert.equal(await view.saveWith(SAVE), true);
	assert.deepEqual(modes, []);
	assert.equal(view.dirty, true);
});

test('and when the wiki does not know the new page yet', async () => {
	const { view, modes } = page({ answer: { exists: false, revision: null } });
	assert.equal(await view.saveWith(SAVE), true);
	assert.deepEqual(modes, []);
});

test('after a section alone was edited, read mode opens at it', async () => {
	const { view } = page();
	const heads = WV.outlineParse.fromWikitext(TEXT);
	view.section = Object.assign(WV.outlineParse.splitSection(TEXT, heads, 0), { editor: { getValue: () => '== 옛 역사 ==\n새 내용' } });
	await view.saveWith(SAVE);
	assert.equal(view.fragment, '옛 역사');

	const lead = page().view;
	lead.section = WV.outlineParse.splitLead(TEXT);
	await lead.saveWith(SAVE);
	assert.equal(lead.fragment, undefined);
});

test('the visual editor of kowiki, which saves by itself, closes into read mode', async () => {
	const own = frame();
	const { view, modes } = page({ mode: 'visual', text: TEXT, frame: own, answer: { text: TEXT + '!' } });
	view.onFrameSaved({ newrevid: 6 });
	view.onFrameClosed(own);
	await new Promise((resolve) => setTimeout(resolve, 350));
	assert.deepEqual(modes, ['read']);
	assert.equal(view.frame, null);
	assert.equal(view.getText(), TEXT + '!');
});

test('saving categories leaves the mode as it is', async () => {
	for (const [mode, expected] of [['source', []], ['visual', ['visual again']], ['read', ['read']]]) {
		const { view, modes } = page({ mode, text: TEXT, readStale: false });
		await view.adoptSaved(TEXT + '\n[[분류:가]]', { revid: 6 }, false);
		assert.deepEqual(modes, expected);
	}
});
