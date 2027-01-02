// Tests for the sidebars and their sections (frontend/v2/80-shell.js, 64-recent-changes.js,
// 65-explorer.js): what 보기 lists and does, and what goes on while 최근 바뀜 is folded:
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, '../../v2', f), 'utf8');

function element() {
	const classes = new Set();
	return {
		hidden: false, attributes: {}, classes,
		classList: { toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); } },
		setAttribute(name, value) { this.attributes[name] = String(value); }
	};
}

const panel = (collapsed = false) => ({
	collapsed,
	setCollapsed(value) { this.collapsed = value; },
	sync() {}
});

/** The modules with their elements left out; narrow: a window with drawers */
function load({ narrow = false, shown = { explorer: true, changes: true } } = {}) {
	const stored = {};
	const env = { narrow, timers: 0 };
	const document = { hidden: false };
	const WV = new Function('document', read('00-constants.js') + '\n;return WV;')(document);
	Object.assign(WV, {
		storage: { get: (key, value) => (key in stored ? stored[key] : value), set: (key, value) => { stored[key] = value; } },
		narrow: { drawers: () => env.narrow },
		drawers: {
			isShown: (name) => !!shown[name],
			show: (name, on) => { shown[name] = on; },
			toggle: (name) => { shown[name] = !shown[name]; }
		},
		outlinePanel: Object.assign(panel(), { setFill(fill) { this.fill = fill; } }),
		pageInfoPanel: panel(true)
	});
	const setTimeout = () => ++env.timers;
	const clearTimeout = () => { env.timers = 0; };
	['64-recent-changes.js', '65-explorer.js', '80-shell.js'].forEach((name) => {
		new Function('WV', 'document', 'setTimeout', 'clearTimeout', read(name))(WV, document, setTimeout, clearTimeout);
	});
	WV.app.root = { hidden: false };
	Object.assign(WV.explorer, { collapsed: false, header: element(), body: element() });
	const calls = { poll: 0, top: 0 };
	Object.assign(WV.changesPanel, {
		collapsed: false, topCollapsed: false, element: element(), header: element(),
		poll() { calls.poll++; },
		loadTop() { calls.top++; },
		applyTop() {}
	});
	const item = (label) => WV.app.paneItems().find((i) => i.label === label);
	return { WV, env, shown, stored, calls, item };
}

test('보기 lists each sidebar with its sections under it', () => {
	const { WV } = load();
	assert.deepEqual(WV.app.paneItems().map((i) => (i.indent ? '- ' : '') + i.label), [
		'왼쪽 사이드바', '- 탐색기', '- 개요',
		'오른쪽 사이드바', '- 최근 바뀜', '- 많이 본 문서', '- 문서 정보'
	]);
	assert.deepEqual(WV.app.paneItems().map((i) => i.checked()), [true, true, true, true, true, true, false]);
});

test('보기 in a narrow window lists the drawers, as before', () => {
	const { WV, shown, item } = load({ narrow: true, shown: {} });
	assert.deepEqual(WV.app.paneItems().map((i) => i.label), ['탐색기', '개요', '최근 바뀜', '문서 정보']);
	assert.ok(WV.app.paneItems().every((i) => !i.indent && !i.checked()));
	item('개요').run();
	assert.deepEqual(shown, { outline: true });
});

test('a section is folded alone; its sidebar and the other sections stay', () => {
	const { WV, shown, stored, item } = load();
	['탐색기', '최근 바뀜', '많이 본 문서'].forEach((label) => {
		item(label).run();
		assert.equal(item(label).checked(), false, label);
	});
	assert.deepEqual(shown, { explorer: true, changes: true });
	assert.equal(item('개요').checked(), true);
	const K = WV.CONST.STORAGE_KEYS;
	assert.deepEqual([K.EXPLORER_COLLAPSED, K.CHANGES_COLLAPSED, K.TOP_ARTICLES_COLLAPSED].map((key) => stored[key]), [true, true, true]);
});

test('a section of a hidden sidebar: the sidebar comes with it unfolded, folded before or not', () => {
	for (const collapsed of [true, false]) {
		const { WV, shown, item } = load({ shown: {} });
		WV.explorer.collapsed = collapsed;
		WV.changesPanel.topCollapsed = collapsed;
		assert.equal(item('탐색기').checked(), false);
		item('탐색기').run();
		item('많이 본 문서').run();
		assert.deepEqual(shown, { explorer: true, changes: true });
		assert.deepEqual([item('탐색기').checked(), item('많이 본 문서').checked()], [true, true]);
	}
});

test('개요 has the sidebar to itself while 탐색기 is folded', () => {
	const { WV } = load();
	WV.explorer.setCollapsed(true);
	assert.deepEqual([WV.explorer.body.hidden, WV.outlinePanel.fill], [true, true]);
	WV.explorer.setCollapsed(false);
	assert.deepEqual([WV.explorer.body.hidden, WV.outlinePanel.fill], [false, false]);
});

test('drawers are never folded, and what is kept for wide windows comes back', () => {
	const { WV, env } = load();
	WV.explorer.setCollapsed(true);
	WV.changesPanel.setCollapsed(true);
	env.narrow = true;
	WV.explorer.applyCollapsed();
	WV.changesPanel.applyCollapsed();
	assert.deepEqual([WV.explorer.body.hidden, WV.outlinePanel.fill, WV.changesPanel.element.classes.size], [false, false, 0]);
	assert.deepEqual([WV.explorer.header.disabled, WV.changesPanel.header.disabled], [true, true]);
	env.narrow = false;
	WV.explorer.applyCollapsed();
	WV.changesPanel.applyCollapsed();
	assert.equal(WV.explorer.body.hidden, true);
	assert.ok(WV.changesPanel.element.classes.has('wv2-changes-folded'));
});

test('최근 바뀜 is not asked for while folded; 많이 본 문서 still looks for a newer day', () => {
	const { WV, env, calls } = load();
	WV.changesPanel.setCollapsed(true);
	assert.deepEqual([calls, env.timers], [{ poll: 0, top: 1 }, 1]);
	WV.changesPanel.setCollapsed(false);
	assert.equal(calls.poll, 1);
	// Hidden with its sidebar: nothing at all
	WV.changesPanel.setCollapsed(true);
	WV.changesPanel.element.hidden = true;
	WV.changesPanel.sync();
	assert.deepEqual([calls, env.timers], [{ poll: 1, top: 2 }, 0]);
});
