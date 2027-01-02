// Tests for 바로 가기 (frontend/v2/29-shortcuts-text.js, 70-shortcuts.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');
const BASE = 'https://ko.wikipedia.org/';

/** HTML as a tree with what the parser uses of the DOM; well-formed HTML only */
function tree(html) {
	const root = { nodeType: 1, nodeName: 'BODY', childNodes: [] };
	const open = [root];
	const decode = (s) => s.replace(/&lt;/g, '<').replace(/&amp;/g, '&');
	for (const [, close, tag, attrs, text] of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/g)) {
		const parent = open[open.length - 1];
		if (text !== undefined) {
			parent.childNodes.push({ nodeType: 3, nodeName: '#text', nodeValue: decode(text), childNodes: [] });
		} else if (close) {
			open.pop();
		} else {
			const values = Object.fromEntries([...attrs.matchAll(/([a-z-]+)="([^"]*)"/g)].map((m) => [m[1], decode(m[2])]));
			const el = { nodeType: 1, nodeName: tag.toUpperCase(), childNodes: [], getAttribute: (n) => (n in values ? values[n] : null) };
			parent.childNodes.push(el);
			if (!['link', 'br', 'img'].includes(tag)) open.push(el);
		}
	}
	return root;
}

// As the wiki gives it, with fewer links
const TABLE = `<table class="plainlinks" id="recentchangestext">
<tbody><tr>
<th style="text-align: right;">최근 바뀜 |
</th>
<td><style>.hlist li{margin:0}</style><div class="hlist">
<ul><li><a href="/wiki/A" title="특수:기록">기록</a></li>
<li><a class="external text" href="https://ko.wikipedia.org/w/index.php?title=R&amp;hideliu=1&amp;hideanons=0">익명 사용자 기여</a></li></ul>
</div>
</td></tr>
<tr>
<th><a href="/wiki/H">도움말</a> |
</th>
<td><link rel="x" /><div class="hlist">
<ul><li><a href="/wiki/G">길라잡이</a>
<ul><li><a href="/wiki/Q">빠른 길라잡이</a></li></ul></li>
<li><a href="/wiki/Z">질문방</a>(<a href="/wiki/Z/53">제53주</a>)</li>
<li>후보
<ul><li><a href="/wiki/F">알찬 <b>글</b></a></li></ul></li>
<li>링크 없음</li></ul>
</div>
</td></tr></tbody></table>`;

function pure() {
	const WV = {};
	new Function('WV', read('29-shortcuts-text.js'))(WV);
	return WV.shortcutsText;
}

test('the table: headings without their line, links, lists in lists', () => {
	const [changes, help, ...more] = pure().parse(tree(TABLE), BASE);
	assert.equal(more.length, 0);
	assert.deepEqual(changes.parts, [{ text: '최근 바뀜' }]);
	assert.deepEqual(changes.items.map((i) => i.parts), [
		[{ text: '기록', href: BASE + 'wiki/A' }],
		[{ text: '익명 사용자 기여', href: BASE + 'w/index.php?title=R&hideliu=1&hideanons=0' }]
	]);
	assert.deepEqual(help.parts, [{ text: '도움말', href: BASE + 'wiki/H' }]);
	assert.equal(help.items.length, 3); // not the one without a link
	assert.deepEqual(help.items[0].items[0].parts, [{ text: '빠른 길라잡이', href: BASE + 'wiki/Q' }]);
	assert.deepEqual(help.items[1].parts.map((p) => p.text), ['질문방', '(', '제53주', ')']);
	assert.deepEqual(help.items[2].parts, [{ text: '후보' }]);
});

test('one line for each link in the menu of a phone', () => {
	const t = pure();
	assert.deepEqual(t.lines(t.parse(tree(TABLE), BASE)[1]).map((l) => l.label),
		['도움말', '길라잡이', '빠른 길라잡이', '질문방', '질문방 (제53주)', '후보: 알찬 글']);
});

test('something else than the table gives nothing; only addresses of the web are links', () => {
	const t = pure();
	assert.deepEqual(t.parse(tree('<p><a href="/wiki/A">A</a></p>'), BASE), []);
	assert.deepEqual(t.parse(tree('<table><tr><th>X</th><td><ul><li><a href="javascript:alert(1)">A</a></li></ul></td></tr></table>'), BASE), []);
});

test('the day changes at midnight in Korea', () => {
	const { day } = pure();
	const at = (s) => day(Date.parse(s));
	assert.equal(at('2027-01-31T14:59:59Z'), at('2027-01-30T15:00:00Z'));
	assert.equal(at('2027-01-31T15:00:00Z'), at('2027-01-31T14:59:59Z') + 1);
});

// --- 70-shortcuts.js ---

function setup({ html = TABLE, stored = null } = {}) {
	const store = { s: stored };
	const state = { html, asked: 0, opened: [] };
	const h = (tag, props, ...children) => ({
		tag, props: props || {}, children: children.flat(Infinity).filter(Boolean),
		replaceChildren(...nodes) { this.children = nodes; },
		get textContent() { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); }
	});
	const WV = {
		CONST: { HOME_WIKI: 'kowiki', STORAGE_KEYS: { SHORTCUTS: 's' } },
		h, icon: () => h('span'), loading: { bar: () => h('loading') },
		storage: { get: (key, fallback) => store[key] || fallback, set: (key, value) => { store[key] = value; } },
		wikiUrl: (wiki, title) => BASE + 'wiki/' + title,
		wikiHtml: { uriFromUrl: (href) => (href.startsWith(BASE) ? 'wiki:' + href.slice(BASE.length) : null) },
		redirects: { open: (uri) => state.opened.push(uri) },
		openExternal: (href) => state.opened.push(href),
		wiki: {
			host: () => 'ko.wikipedia.org',
			api: () => ({
				get: async () => {
					state.asked++;
					if (state.html === null) throw new Error('http');
					return { parse: { text: state.html } };
				}
			})
		},
		statusPopup: {
			anchor: null, place() {},
			isOpen(anchor) { return this.anchor === anchor; },
			open(anchor, options, ...children) { Object.assign(this, { anchor, options, box: h('div', null, ...children) }); },
			close() { this.anchor = null; this.options.onClose(); }
		}
	};
	class DOMParser { parseFromString(text) { return { body: tree(text) }; } }
	new Function('WV', 'DOMParser', 'console', read('29-shortcuts-text.js') + '\n;\n' + read('70-shortcuts.js'))(WV, DOMParser, { warn() {} });
	return { WV, store, state };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const links = (el) => (typeof el === 'string' ? [] : (el.tag === 'a' ? [el] : []).concat(el.children.flatMap(links)));
const click = (a, more) => {
	const e = Object.assign({ button: 0, prevented: false, preventDefault() { this.prevented = true; } }, more);
	a.props.onclick(e);
	return e.prevented;
};

test('the box: read once a day, a click opens a tab and closes it, Ctrl+click is the browser\'s', async () => {
	const { WV, state, store } = setup();
	const button = WV.shortcuts.button();
	button.props.onclick();
	assert.equal(links(WV.statusPopup.box).length, 0);
	await settle();
	assert.deepEqual(links(WV.statusPopup.box).map((a) => a.textContent),
		['기록', '익명 사용자 기여', '도움말', '길라잡이', '빠른 길라잡이', '질문방', '제53주', '알찬 글']);
	assert.equal(click(links(WV.statusPopup.box)[0], { ctrlKey: true }), false);
	assert.ok(WV.statusPopup.isOpen(button));
	assert.equal(click(links(WV.statusPopup.box)[0]), true);
	assert.equal(WV.statusPopup.isOpen(button), false);
	assert.deepEqual(state.opened, ['wiki:wiki/A']);
	button.props.onclick();
	assert.equal(links(WV.statusPopup.box).length, 8); // at once
	button.props.onclick();
	assert.equal(WV.statusPopup.isOpen(button), false);
	assert.equal(state.asked, 1);
	store.s.time -= 24 * 60 * 60 * 1000;
	button.props.onclick();
	await settle();
	assert.equal(state.asked, 2);
});

test('not readable: yesterday\'s links, or else one to the wiki\'s page; the next time it asks again', async () => {
	for (const html of [null, '<p>changed</p>']) {
		const { WV, state, store } = setup({ html });
		const button = WV.shortcuts.button();
		button.props.onclick();
		await settle();
		assert.match(WV.statusPopup.box.textContent, /불러오지 못했습니다/);
		assert.deepEqual(links(WV.statusPopup.box).map((a) => a.props.href), [BASE + 'wiki/미디어위키:Recentchangestext']);
		assert.equal(store.s, null);
		WV.statusPopup.close();
		state.html = TABLE;
		button.props.onclick();
		await settle();
		assert.equal(links(WV.statusPopup.box).length, 8);
		WV.statusPopup.close();
		state.html = html;
		store.s.time -= 24 * 60 * 60 * 1000;
		button.props.onclick();
		await settle();
		assert.equal(links(WV.statusPopup.box).length, 8);
	}
});

test('a box closed before the answer stays closed', async () => {
	const { WV } = setup();
	const button = WV.shortcuts.button();
	button.props.onclick();
	const { box } = WV.statusPopup;
	button.props.onclick();
	await settle();
	assert.equal(links(box).length, 0);
});

test('the ☰ of a phone: sections, and their links in them', async () => {
	const { WV, state } = setup();
	const menubar = { sheetGroup: (label, items) => ({ label, items }) };
	const group = WV.shortcuts.sheetItem(menubar);
	assert.equal(group.label, '바로 가기');
	assert.equal(state.asked, 0); // only when it is unfolded
	const sections = await group.items();
	assert.deepEqual(sections.map((s) => s.label), ['최근 바뀜', '도움말']);
	sections[1].submenu()[4].run();
	assert.deepEqual(state.opened, ['wiki:wiki/Z/53']);
	assert.ok(Array.isArray(group.items()));
	const failed = await setup({ html: null }).WV.shortcuts.sheetItem(menubar).items();
	assert.deepEqual(failed.map((e) => e.label), ['불러오지 못함: 원본 문서 열기']);
});
