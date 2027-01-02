// Tests for the edit notices of the source editor (frontend/v2/54-edit-notices.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const code = fs.readFileSync(path.join(__dirname, '../../v2/54-edit-notices.js'), 'utf8');

/** A page tab in source mode; answers: what the wiki says to each request, an Error: it fails */
function setup(answers) {
	const asked = [];
	const button = {
		isConnected: false, onScreen: true, attributes: {},
		setAttribute(name, value) { this.attributes[name] = value; },
		getClientRects() { return this.isConnected && this.onScreen ? [{}] : []; },
		remove() { this.isConnected = false; }
	};
	const WV = {
		h: (tag, props) => (props && props.class === 'wv2-edit-notices-button' ? button : {}),
		icon: () => ({}),
		events: { on: () => () => {} },
		wiki: {
			call: (p) => p,
			api: (wiki) => ({
				get: async (params) => {
					asked.push({ wiki, params });
					const answer = answers.shift();
					if (answer instanceof Error) throw answer;
					return { query: { pages: [{ title: params.titles, editintro: answer }] } };
				}
			})
		},
		wikiHtml: { activate() {} },
		statusPopup: {
			el: null, anchor: null, count: 0,
			isOpen(anchor) { return !!this.el && this.anchor === anchor; },
			open(anchor) { Object.assign(this, { el: {}, anchor, count: this.count + 1 }); },
			close() { this.el = null; }
		}
	};
	new Function('WV', 'mw', 'console', code)(WV, { config: { get: () => 'ko' } }, { warn() {} });
	WV.editNotices.hasText = (html) => html !== '';
	WV.editNotices.draw = () => ({});
	const editor = { addTool(el) { el.isConnected = true; } };
	const view = { wiki: 'kowiki', mode: 'source', doc: { title: '위키백과:사랑방' }, canEdit: () => true, activeEditor: () => editor };
	return { WV, asked, button, editor, view, notices: new WV.EditNotices(view), popup: WV.statusPopup };
}

test('asks for what the visual editor shows; empty notices are left out', async () => {
	const { WV, asked } = setup([{ 'editnotice-4': '<b>주의</b>', 'editnotice-4-x': '' }, undefined]);
	assert.deepEqual(await WV.editNotices.fetch('kowiki', '위키백과:사랑방'), [{ key: 'editnotice-4', html: '<b>주의</b>' }]);
	assert.equal(asked[0].params.inprop, 'editintro');
	assert.deepEqual(asked[0].params.ineditintroskip, ['editpage-head-copy-warn', 'editnotice-notext']);
	assert.deepEqual(await WV.editNotices.fetch('kowiki', 'A'), []);
});

test('the box opens by itself once, the icon stays', async () => {
	const { notices, popup, button, editor, view, asked } = setup([{ a: 'x', b: 'y' }]);
	await notices.show(editor);
	assert.equal(popup.count, 1);
	assert.equal(button.title, '알림 2개');
	button.onScreen = false; // read mode, or another tab
	notices.update();
	assert.equal(popup.el, null);
	button.onScreen = true;
	view.mode = 'source';
	await notices.show(editor);
	assert.equal(popup.count, 1);
	assert.equal(button.isConnected, true);
	assert.equal(asked.length, 1);
	notices.toggle();
	assert.equal(popup.count, 2);
});

test('the tab was left while the editor started: the box waits for it', async () => {
	const { notices, popup, button, editor } = setup([{ a: 'x' }]);
	button.onScreen = false;
	await notices.show(editor);
	assert.equal(popup.count, 0);
	button.onScreen = true;
	notices.update();
	assert.equal(popup.count, 1);
});

test('no notices, no edit rights: no icon', async () => {
	const none = setup([{}]);
	await none.notices.show(none.editor);
	assert.equal(none.button.isConnected, false);
	const locked = setup([{ a: 'x' }]);
	locked.view.canEdit = () => false;
	await locked.notices.show(locked.editor);
	assert.equal(locked.button.isConnected, false);
	assert.equal(locked.asked.length, 0);
});

test('asked again for a new revision, and after a failure', async () => {
	const { notices, button, editor, view, asked } = setup([new Error('offline'), { a: 'x' }, {}]);
	await notices.show(editor);
	assert.equal(button.isConnected, false);
	await notices.show(editor);
	assert.equal(button.isConnected, true);
	view.doc = { title: '위키백과:사랑방' }; // saved: the page is no new one any more
	await notices.show(editor);
	assert.equal(button.isConnected, false);
	assert.equal(asked.length, 3);
});
