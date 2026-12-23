// Tests for the translation priority in frontend/v2/65-explorer.js
// (WV.explorer.fetchLangs / priority):
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

// pages: { title: { links: { lang: title }, count } }; redirects: { from: to }
function setup(pages, redirects = {}, { fail = [] } = {}) {
	const calls = [];
	const api = {
		async get(params) {
			calls.push(params);
			if (fail.includes(params.lllang)) throw new Error('boom');
			const asked = params.titles.split('|');
			const q = { redirects: [], pages: [] };
			asked.forEach((t) => {
				const to = redirects[t];
				if (to) q.redirects.push({ from: t, to });
				const title = to || t;
				const p = pages[title];
				if (!p) { q.pages.push({ title, missing: true }); return; }
				const out = { title };
				if (params.prop.includes('langlinkscount')) out.langlinkscount = p.count || 0;
				if (params.lllang && p.links[params.lllang]) out.langlinks = [{ lang: params.lllang, title: p.links[params.lllang] }];
				q.pages.push(out);
			});
			return { query: q };
		}
	};
	const WV = new Function(read('00-constants.js') + '\nreturn WV;')();
	WV.wiki = { isHome: (w) => w === WV.CONST.HOME_WIKI, api: () => api, call: (p) => p };
	WV.h = (tag, attrs, ...children) => ({ tag, attrs, children });
	WV.icon = (name) => ({ icon: name });
	new Function('WV', read('65-explorer.js'))(WV);
	return { WV, calls };
}

const PAGES = {
	All: { links: { ja: 'J', zh: 'Z' }, count: 40 },
	JaOnly: { links: { ja: 'J' }, count: 20 },
	None: { links: { de: 'D' }, count: 3 },
	Done: { links: { ko: '완료', ja: 'J', zh: 'Z' }, count: 50 }
};

test('enwiki: ja+zh high, one mid, none low, Korean page none', async () => {
	const { WV, calls } = setup(PAGES, { Alias: 'All' });
	const infos = await WV.explorer.fetchLangs('enwiki', ['All', 'JaOnly', 'None', 'Done', 'Alias', 'Gone']);
	const p = (t) => WV.explorer.priority(infos.get(t), 'enwiki');
	assert.equal(p('All').key, 'bothJaZh');
	assert.equal(p('Alias').key, 'bothJaZh');
	assert.equal(p('JaOnly').key, 'eitherJaZh');
	assert.equal(p('None').key, 'multiLang');
	assert.equal(p('Done'), null);
	assert.equal(infos.get('Done').ko, '완료');
	assert.equal(infos.has('Gone'), false);
	assert.equal(infos.get('All').count, 40);
	// ko + ja + zh; en is the wiki's own language
	assert.deepEqual(calls.map((c) => c.lllang).sort(), ['ja', 'ko', 'zh']);
});

test('jawiki: its own language counts as ja', async () => {
	const { WV } = setup({ P: { links: { en: 'E', zh: 'Z' } }, Q: { links: { en: 'E' } }, R: { links: {} } });
	const infos = await WV.explorer.fetchLangs('jawiki', ['P', 'Q', 'R']);
	assert.equal(WV.explorer.priority(infos.get('P'), 'jawiki').key, 'bothJaZh');
	assert.equal(WV.explorer.priority(infos.get('Q'), 'jawiki').key, 'eitherJaZh');
	assert.equal(WV.explorer.priority(infos.get('R'), 'jawiki').key, 'multiLang');
});

test('kowiki: no priority, and only one request', async () => {
	const { WV, calls } = setup({ 문서: { links: { ja: 'J', zh: 'Z' }, count: 9 } });
	const infos = await WV.explorer.fetchLangs('kowiki', ['문서']);
	assert.equal(calls.length, 1);
	assert.equal(infos.get('문서').langs, null);
	assert.equal(WV.explorer.priority(infos.get('문서'), 'kowiki'), null);
	assert.equal(WV.explorer.priorityPart(infos.get('문서'), 'kowiki'), null);
});

test('a failed ja/zh lookup keeps the count but shows no priority', async () => {
	const { WV } = setup(PAGES, {}, { fail: ['zh'] });
	const infos = await WV.explorer.fetchLangs('enwiki', ['All']);
	assert.equal(infos.get('All').count, 40);
	assert.equal(WV.explorer.priority(infos.get('All'), 'enwiki'), null);
	assert.equal(WV.explorer.priorityPart(infos.get('All'), 'enwiki').attrs.class, 'wv2-priority wv2-empty');
});

test('the mark says only the priority', async () => {
	const { WV } = setup(PAGES);
	const infos = await WV.explorer.fetchLangs('enwiki', ['JaOnly']);
	const part = WV.explorer.priorityPart(infos.get('JaOnly'), 'enwiki');
	assert.equal(part.attrs.class, 'wv2-priority wv2-badge-mid');
	assert.equal(part.attrs.title, '번역 중요도 보통');
	assert.deepEqual(part.children, [{ icon: 'priorityMid' }]);
});

// The title bar's search box (75-searchbox.js) shows the same marks (kowiki: the count only)
function setupSearchbox(pages) {
	const { WV, calls } = setup(pages);
	WV.h = (tag, attrs, ...children) => ({
		tag, attrs, children,
		listeners: [],
		addEventListener(type, fn, capture) { this.listeners.push({ type, capture }); },
		replaceChildren(...nodes) { this.children = nodes; }
	});
	const document = { activeElement: null };
	new Function('WV', 'document', read('75-searchbox.js'))(WV, document);
	WV.searchbox.dropdown = WV.h('ul');
	WV.searchbox.input = {};
	return { WV, calls };
}

test('search box: suggestions get the marks outside kowiki', async () => {
	const { WV } = setupSearchbox(PAGES);
	const sb = WV.searchbox;
	const token = ++sb.token;
	sb.show([{ kind: 'page', title: 'All' }, { kind: 'page', title: 'Done' }, { kind: 'search', title: 'a' }], 'enwiki');
	assert.equal(sb.items[2].metaEl, null);
	await sb.annotate(token, 'enwiki', sb.items);
	const [prio, ko, count] = sb.items[0].metaEl.children;
	assert.equal(prio.attrs.class, 'wv2-priority wv2-badge-high');
	assert.equal(ko.attrs.class, 'wv2-explorer-ko wv2-missing');
	assert.equal(count.tag, 'span'); // no language menu inside the list
	assert.equal(sb.items[1].metaEl.children[0].attrs.class, 'wv2-priority wv2-empty');
	assert.equal(sb.items[1].metaEl.children[1].tag, 'button'); // opens 완료 on kowiki
	assert.deepEqual(sb.items[0].metaEl.listeners, [{ type: 'click', capture: true }]);
});

test('search box: the count only on kowiki, and a newer query wins', async () => {
	const { WV, calls } = setupSearchbox(PAGES);
	const sb = WV.searchbox;
	sb.show([{ kind: 'page', title: 'All' }], 'kowiki');
	await sb.annotate(++sb.token, 'kowiki', sb.items);
	assert.equal(calls.length, 1); // no ko/ja/zh/en lookups
	const parts = sb.items[0].metaEl.children;
	assert.equal(parts.length, 1);
	assert.equal(parts[0].attrs.class, 'wv2-explorer-langs');
	assert.deepEqual(parts[0].children, [{ icon: 'globe' }, '40']);

	const token = ++sb.token;
	sb.show([{ kind: 'page', title: 'JaOnly' }], 'enwiki');
	const pending = sb.annotate(token, 'enwiki', sb.items);
	sb.token++; // the user typed on
	await pending;
	assert.deepEqual(sb.items[0].metaEl.children, []);
});
