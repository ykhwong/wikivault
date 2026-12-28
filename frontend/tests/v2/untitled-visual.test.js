// Tests for the visual editor of untitled tabs: one text in both editors, nothing lost on the
// way (WV.UntitledView, frontend/v2/58-untitled.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const code = ['42-narrow.js', '58-untitled.js'].map((f) => fs.readFileSync(path.join(__dirname, '../../v2', f), 'utf8')).join('\n;\n');

const element = () => ({
	hidden: false, disabled: false, classList: { add() {}, toggle() {} },
	append() {}, replaceChildren() {}, replaceWith() {}, setAttribute() {}, isConnected: true
});

/** An untitled tab with its source editor open. log.shown: texts given to the visual editor */
async function open(text, meta = {}) {
	const log = { shown: [], notes: [], saved: [], compared: [], drafts: new Map(), dirty: null, destroyed: 0 };
	const WV = {
		CONST: { HOME_WIKI: 'kowiki', STORAGE_KEYS: {}, NARROW: {} },
		storage: { get: (key, value) => value, set() {} },
		events: { emit() {} },
		dialog: {},
		h: element,
		icon: element,
		loading: { bar: element },
		notify: (message) => log.notes.push(message),
		drafts: {
			get: async () => ({ text, meta }),
			put: async (draft) => { log.drafts.set(draft.uri, draft.text); },
			remove: async (uri) => { log.drafts.delete(uri); }
		},
		supplement: { noteList: element, diff: async (uri, before, after) => { log.compared.push(after); return element(); } },
		SourceEditor: {
			create: async (host, options) => {
				let value = options.text;
				return { getValue: () => value, setValue: (v) => { value = v; }, focus() {}, destroy() {} };
			}
		},
		HostedVisualFrame: class {
			constructor(host, options) {
				Object.assign(this, { options, typed: null, modified: false });
			}

			async show(wanted) {
				if (WV.failing) throw new Error('no editor');
				log.shown.push(wanted.text);
				this.syncedText = wanted.text;
			}

			type(value) {
				this.typed = value;
				this.modified = true;
				this.options.onDirty();
			}

			async takeText() {
				if (this.broken) throw new Error('no conversion');
				const value = this.typed;
				if (value === null) return null;
				this.typed = null;
				this.modified = false;
				this.syncedText = value;
				return value;
			}

			destroy() { log.destroyed++; }
		}
	};
	new Function('WV', 'console', 'window', code)(WV, { warn() {} }, { matchMedia: () => ({ matches: false }) });
	WV.saveAs = async (saved) => { log.saved.push(saved); return null; };
	const view = new WV.UntitledView('wv://untitled/1', { name: 'untitled/1' }, { setTitle() {}, setDirty: (d) => { log.dirty = d; } });
	view.render(element(), element());
	await view.load();
	return { WV, view, log };
}

test('an empty tab opens in the visual editor, and what is typed there is in the source', async () => {
	const { view, log } = await open('');
	assert.equal(view.modeButtons.visual.disabled, false);
	await view.setMode('visual');
	assert.deepEqual(log.shown, ['']);
	assert.deepEqual([view.sourceEl.hidden, view.frameEl.hidden], [true, false]);
	assert.equal(log.dirty, false);
	view.frame.type('안녕');
	assert.equal(log.dirty, true);
	await view.setMode('source');
	assert.equal(view.editor.getValue(), '안녕');
	assert.deepEqual([view.sourceEl.hidden, view.frameEl.hidden], [false, true]);
	view.dispose();
});

test('the visual editor is left as it was unless the source was changed', async () => {
	const { view, log } = await open('가');
	await view.setMode('visual');
	await view.setMode('source');
	await view.setMode('visual');
	assert.deepEqual(log.shown, ['가']);
	await view.setMode('source');
	view.editor.setValue('나');
	view.onTextChange('나');
	await view.setMode('visual');
	assert.deepEqual(log.shown, ['가', '나']);
	view.dispose();
});

test('saving and the draft have the changes of the visual editor', async () => {
	const { view, log } = await open('가');
	await view.setMode('visual');
	view.frame.type('가나');
	await view.keepVisual();
	await view.writeDraft();
	assert.equal(log.drafts.get(view.uri), '가나');
	view.frame.type('가나다');
	await view.save();
	assert.deepEqual(log.saved, ['가나다']);
	view.dispose();
});

test('changes that cannot be converted stay in the visual editor, and nothing older is saved', async () => {
	const { view, log } = await open('가');
	await view.setMode('visual');
	view.frame.type('가나');
	view.frame.broken = true;
	await view.setMode('source');
	assert.equal(view.mode, 'visual');
	assert.equal(await view.save(), false);
	assert.deepEqual(log.saved, []);
	assert.equal(view.frame.modified, true);
	view.dispose();
});

test('the source comes back when the visual editor does not open, or is closed', async () => {
	const { WV, view, log } = await open('가');
	WV.failing = true;
	view.setMode('visual');
	await new Promise((resolve) => setTimeout(resolve, 10));
	assert.deepEqual([view.mode, view.frame, log.notes.length], ['source', null, 1]);
	WV.failing = false;
	await view.setMode('visual');
	view.frame.options.onClosed();
	await new Promise((resolve) => setTimeout(resolve, 10));
	assert.deepEqual([view.mode, view.frame, view.editor.getValue()], ['source', null, '가']);
	view.dispose();
});

test('a supplemented page is compared with the changes of the visual editor, and goes back to it', async () => {
	const { view, log } = await open('가나', { supplement: { state: 'ready', baseText: '가', notes: [] } });
	assert.deepEqual([view.comparing, view.compareEl.hidden, view.sourceEl.hidden], [true, false, true]);
	await view.setMode('visual');
	assert.deepEqual([view.comparing, view.compareEl.hidden, view.frameEl.hidden], [false, true, false]);
	view.frame.type('가나다');
	await view.setComparing(true);
	assert.deepEqual(log.compared, ['가나', '가나다']);
	assert.equal(view.comparedText, '가나다');
	assert.equal(view.frameEl.hidden, true);
	await view.setComparing(false);
	assert.deepEqual([view.mode, view.frameEl.hidden], ['visual', false]);
	view.dispose();
});

test('no editor while a translation streams in; closing the tab closes the visual editor', async () => {
	const { view, log } = await open('');
	view.beginStream('번역 중…', () => {});
	assert.deepEqual([view.modeButtons.visual.disabled, view.sourceEl.hidden, view.streamEl.hidden], [true, true, false]);
	await view.setMode('visual');
	assert.equal(view.frame, null);
	await view.endStream('번역', '');
	assert.deepEqual([view.mode, view.modeButtons.visual.disabled, view.streamEl.hidden], ['source', false, true]);
	await view.setMode('visual');
	assert.deepEqual(log.shown, ['번역']);
	view.dispose();
	assert.deepEqual([log.destroyed, view.frame, log.drafts.size], [1, null, 0]);
});
