// Tests for narrow windows (frontend/v2/42-narrow.js): the sidebars as drawers leave what is kept
// for wide windows alone, the preview, the page's viewport, the keyboard:
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, '../../v2', f), 'utf8');

function element(attributes = {}) {
	const classes = new Set();
	return {
		attributes: { ...attributes }, hidden: false, style: { setProperty(k, v) { this[k] = v; } }, classes,
		classList: { toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); } },
		getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; },
		setAttribute(name, value) { this.attributes[name] = String(value); },
		removeAttribute(name) { delete this.attributes[name]; },
		addEventListener() {}, append() {}, focus() {}, remove() { this.removed = true; },
		matches: () => true, getClientRects: () => [1], isConnected: true
	};
}

/** The module in a window of a width that setWidth() changes; stored: what localStorage has */
function load(width, { coarse = false, meta = null } = {}) {
	const queries = [];
	const stored = {};
	const env = { width };
	const window = {
		matchMedia(text) {
			const max = /max-width: (\d+)px/.exec(text);
			const query = { listeners: [], addEventListener: (name, fn) => query.listeners.push(fn) };
			Object.defineProperty(query, 'matches', { get: () => (max ? env.width <= Number(max[1]) : coarse) });
			queries.push(query);
			return query;
		}
	};
	const document = {
		body: element(), activeElement: null, documentElement: { clientHeight: 800 },
		head: { append(el) { document.meta = el; } }, meta,
		querySelector: () => document.meta, addEventListener() {}
	};
	const navigator = { userAgent: '', platform: '', maxTouchPoints: 0 };
	const WV = new Function('window', 'document', 'navigator', [
		read('00-constants.js'),
		'return WV;'
	].join('\n;\n'))(window, document, navigator);
	const settings = { explorerVisible: true, recentChangesVisible: false };
	Object.assign(WV, {
		h: (tag, attributes) => element(attributes),
		events: { emit() {} },
		dialog: { isOpen: () => false },
		storage: { get: (key, value) => (key in stored ? stored[key] : value), set: (key, value) => { stored[key] = value; } },
		settings,
		outlinePanel: { setAlone(alone) { this.alone = alone; } },
		changesPanel: { element: element() }
	});
	new Function('WV', 'window', 'document', 'navigator', read('42-narrow.js'))(WV, window, document, navigator);
	const setWidth = (value) => {
		const before = queries.map((q) => q.matches);
		env.width = value;
		queries.forEach((q, i) => { if (q.matches !== before[i]) q.listeners.forEach((fn) => fn()); });
	};
	const app = { sidebar: element(), applied: 0, applySidebar() { this.applied++; }, applyChanges() {} };
	return { WV, document, settings, stored, setWidth, app };
}

test('in a wide window a sidebar is shown and hidden by its setting', () => {
	const { WV, settings, app } = load(901);
	WV.drawers.init(app);
	assert.deepEqual([WV.drawers.isShown('explorer'), WV.drawers.isShown('changes')], [true, false]);
	WV.drawers.toggle('explorer');
	WV.drawers.show('changes', true);
	assert.deepEqual(settings, { explorerVisible: false, recentChangesVisible: true });
	WV.drawers.close(); // a tab was opened
	assert.equal(settings.recentChangesVisible, true);
	assert.equal(WV.drawers.current, null);
});

test('in a narrow window the drawers are closed at first, open one at a time and change no setting', () => {
	const { WV, settings, app } = load(900);
	const shade = WV.drawers.init(app);
	assert.equal(WV.drawers.isShown('explorer'), false);
	WV.drawers.toggle('explorer');
	assert.deepEqual([WV.drawers.isShown('explorer'), shade.hidden], [true, false]);
	WV.drawers.toggle('outline');
	assert.deepEqual([WV.drawers.current, WV.outlinePanel.alone, app.sidebar.classes.has('wv2-drawer-outline')], ['outline', true, true]);
	WV.drawers.toggle('changes');
	assert.deepEqual([WV.drawers.current, WV.outlinePanel.alone], ['changes', false]);
	WV.drawers.close();
	assert.deepEqual([WV.drawers.current, shade.hidden], [null, true]);
	assert.deepEqual(settings, { explorerVisible: true, recentChangesVisible: false });
});

test('a window made wider has its sidebars back as they were', () => {
	const { WV, setWidth, app } = load(400);
	WV.drawers.init(app);
	WV.drawers.toggle('changes');
	setWidth(960);
	assert.equal(WV.drawers.current, null);
	assert.deepEqual([WV.drawers.isShown('explorer'), WV.drawers.isShown('changes')], [true, false]);
	setWidth(800);
	assert.equal(WV.drawers.isShown('explorer'), false);
});

test('the real width is asked for while the UI is open, then the skin has its own back', () => {
	const meta = element({ content: 'width=1120' });
	const { WV } = load(375, { meta });
	WV.viewport.fit();
	WV.viewport.fit();
	assert.match(meta.getAttribute('content'), /^width=device-width, initial-scale=1\b/);
	assert.doesNotMatch(meta.getAttribute('content'), /user-scalable|maximum-scale/);
	WV.viewport.restore();
	WV.viewport.restore();
	assert.equal(meta.getAttribute('content'), 'width=1120');

	const none = load(375);
	WV.viewport.meta = null;
	none.WV.viewport.fit();
	assert.ok(none.document.meta);
	none.WV.viewport.restore();
	assert.equal(none.document.meta.removed, true);
});

test('the preview is remembered in wide windows only, and never hides the editor of a phone by itself', () => {
	const view = () => ({ mode: 'source', previewVisible: true, toggled: 0, togglePreview() { this.previewVisible = !this.previewVisible; this.toggled++; } });
	const wide = load(1000);
	wide.WV.sourcePreview.keep(true);
	assert.equal(wide.WV.sourcePreview.initial(), true);
	const a = view();
	assert.equal(wide.WV.sourcePreview.back(a, 'source'), false);
	wide.WV.sourcePreview.leave(a, 'read');
	assert.equal(a.toggled, 0);

	const phone = load(600);
	const key = phone.WV.CONST.STORAGE_KEYS.SOURCE_PREVIEW;
	phone.stored[key] = true;
	assert.equal(phone.WV.sourcePreview.initial(), false);
	phone.WV.sourcePreview.keep(false);
	assert.equal(phone.stored[key], true);
	const b = view();
	assert.equal(phone.WV.sourcePreview.back(b, 'source'), true);
	assert.equal(b.previewVisible, false);
	assert.equal(phone.WV.sourcePreview.back(b, 'source'), false);
	const c = view();
	phone.WV.sourcePreview.leave(c, 'read');
	assert.equal(c.previewVisible, false);
});

test('the keyboard: the UI shrinks where it lies over the page, and only while something is typed', () => {
	const { WV, document } = load(375, { coarse: true });
	const root = element();
	const view = { width: 375, height: 800, offsetTop: 0, scale: 1 };
	WV.keyboard.update(root, view);
	Object.assign(view, { height: 460, offsetTop: 30 });
	WV.keyboard.update(root, view); // a split screen
	assert.equal(root.classes.has('wv2-typing'), false);
	document.activeElement = element();
	WV.keyboard.update(root, view); // Safari
	assert.equal(root.classes.has('wv2-typing'), true);
	assert.deepEqual([root.style.top, root.style.height, root.style['--wv2-keyboard']], ['30px', '460px', '310px']);
	document.documentElement.clientHeight = 460; // Chrome: the page itself is smaller
	view.offsetTop = 0;
	WV.keyboard.update(root, view);
	assert.equal(root.classes.has('wv2-typing'), true);
	assert.deepEqual([root.style.height, root.style['--wv2-keyboard']], ['', '0px']);
	view.height = 740; // only the browser's bars
	WV.keyboard.update(root, view);
	assert.equal(root.classes.has('wv2-typing'), false);
});

test('without the narrow rules nothing is left for a wide window with a mouse', () => {
	const WV = new Function(read('00-constants.js') + '\n;\n' + read('31-narrow-styles.js') + '\n;return WV;')();
	let depth = 0;
	const outside = WV.NARROW_CSS.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((line) => {
		const top = depth === 0;
		depth += (line.match(/{/g) || []).length - (line.match(/}/g) || []).length;
		return top && line.trim() && !line.startsWith('@');
	});
	assert.equal(depth, 0);
	// Only parts that wide windows never show
	assert.deepEqual(outside.map((line) => line.replace(/ *{.*/, '')), ['.wv2-shade, .wv2-status-pane, .wv2-status-short, .wv2-sheet-button', '.wv2-in-menu']);
});
