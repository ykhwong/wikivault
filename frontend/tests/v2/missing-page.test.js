// Tests for pages that do not exist (frontend/v2/29-missing-page-text.js, 52-missing-page.js,
// read() in 26-spaces.js, the title handed to 59-translate.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WIKIS = {
	kowiki: { host: 'ko.wikipedia.org', lang: 'ko', label: '한국어 위키백과' },
	enwiki: { host: 'en.wikipedia.org', lang: 'en', label: '영어 위키백과' },
	jawiki: { host: 'ja.wikipedia.org', lang: 'ja', label: '일본어 위키백과' },
	frwiki: { host: 'fr.wikipedia.org', lang: 'fr', label: '프랑스어 위키백과' }
};

/** answer(site, params): what an API says */
function setup(answer = () => ({})) {
	const calls = [];
	const api = (site) => ({
		get: async (params) => {
			calls.push({ site, params });
			return answer(site, params);
		}
	});
	const WV = {
		CONST: { HOME_WIKI: 'kowiki', WIKIS, API: {} },
		uri: { wiki: (wiki, title) => 'wiki://' + wiki + '/' + title, parse: (uri) => ({ scheme: 'wiki', wiki: 'kowiki', title: uri.slice(14) }) },
		wikiList: { entries: null, load: async () => [], offered: () => ['kowiki', 'enwiki', 'jawiki'] },
		wiki: { exists: (w) => w in WIKIS, isHome: (w) => w === 'kowiki', api, call: (p) => p },
		dialog: { alert: async () => {} }
	};
	const mw = {
		ForeignApi: function () { return api('wikidata'); },
		html: { escape: (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;') },
		config: { get: () => 'Tester' }
	};
	['26-spaces.js', '29-missing-page-text.js', '52-missing-page.js', '59-translate.js'].forEach((file) =>
		new Function('WV', 'mw', 'console', fs.readFileSync(path.join(__dirname, '../../v2', file), 'utf8'))(WV, mw, { warn() {} }));
	return { WV, calls };
}

test('which missing pages open in the editor at once', () => {
	const T = setup().WV.missingPageText;
	const opens = (ns, more = {}, canEdit = true) => T.opensInEditor({ exists: false, globalUser: false, ns, ...more }, canEdit);
	[1, 3, 4, 10, 118, 828].forEach((ns) => assert.equal(opens(ns), true, 'ns ' + ns));
	[0, 2, 6, 14].forEach((ns) => assert.equal(opens(ns), false, 'ns ' + ns));
	assert.equal(opens(4, {}, false), false); // may not make it: told why instead
	assert.equal(opens(4, { exists: true }), false);
	assert.equal(opens(3, { globalUser: true }), false);
});

test('read: a page that is not there can be edited only by those who may make it', async () => {
	const edit = async (page) => {
		const { WV } = setup(() => ({ query: { pages: [{ ns: 0, title: 'A', ...page }] } }));
		return (await new WV.WikiSpace('kowiki').read('wiki://kowiki/A')).actions.edit;
	};
	assert.equal(await edit({ missing: true, actions: { edit: true, create: true } }), true);
	assert.equal(await edit({ missing: true, actions: { edit: true, create: false } }), false);
	assert.equal(await edit({ actions: { edit: true, create: false } }), true);
});

test('the original beside a red link', () => {
	const { WV } = setup();
	const text = (textContent) => ({ nodeType: 3, textContent });
	const extiw = { href: 'https://en.wikipedia.org/wiki/Alan_Turing_(film)#Cast' };
	const span = { nodeType: 1, matches: () => false, querySelector: (s) => (s === 'a.extiw' ? extiw : null) };
	const link = (red, ...after) => {
		after.forEach((node, i) => { node.nextSibling = after[i + 1] || null; });
		return { classList: { contains: () => red }, nextSibling: after[0] || null };
	};
	const expected = { host: 'en.wikipedia.org', title: 'Alan Turing (film)' };
	assert.deepEqual(WV.missingPage.originalOf(link(true, text(' ('), span)), expected);
	assert.equal(WV.missingPage.originalOf(link(false, span)), null);
	assert.equal(WV.missingPage.originalOf(link(true, text('과 다른 문서 '), span)), null); // belongs to other words
	assert.equal(WV.missingPage.originalOf(link(true)), null);
	assert.equal(WV.missingPageText.pageOfUrl('https://www.wikidata.org/wiki/Q1'), null);
	assert.equal(WV.missingPageText.pageOfUrl('https://en.wikipedia.org/wiki/%E0%A4%A'), null);
});

test('Wikidata: only the very name in Korean counts', () => {
	const T = setup().WV.missingPageText;
	const item = (id, text, language = 'ko') => ({ id, match: { type: 'label', language, text } });
	const found = [item('Q1', '수성'), item('Q2', '수성구'), item('Q3', '수성', 'ja'), item('Q4', '수성 (행성)')];
	assert.deepEqual(T.sameName(found, '수성 (행성)'), ['Q1', 'Q4']);
	assert.deepEqual(T.sameName(undefined, '수성'), []);
});

test('candidates: offered wikis first, another one if need be, what is in Korean already', () => {
	const T = setup().WV.missingPageText;
	const links = (o) => ({ sitelinks: Object.fromEntries(Object.entries(o).map(([k, title]) => [k, { title }])) });
	const entities = {
		Q1: { ...links({ jawiki: 'あ', enwiki: 'A', frwiki: 'Á', commonswiki: 'A' }), descriptions: { en: { value: 'thing' }, ko: { value: '것' } } },
		Q2: links({ frwiki: 'B', commonswiki: 'B' }),
		Q3: links({ kowiki: '다른 제목', enwiki: 'C' }),
		Q4: links({ commonswiki: 'D' }),
		Q5: links({ kowiki: '제목', enwiki: 'E' })
	};
	const out = T.candidates(entities, ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'], '제목', ['enwiki', 'jawiki'], (site) => site === 'frwiki');
	assert.deepEqual(out, [
		{ ko: null, description: '것', pages: [{ wiki: 'enwiki', title: 'A' }, { wiki: 'jawiki', title: 'あ' }] },
		{ ko: null, description: '', pages: [{ wiki: 'frwiki', title: 'B' }] },
		{ ko: '다른 제목', description: '', pages: [{ wiki: 'enwiki', title: 'C' }] },
		{ ko: null, description: '', pages: [{ wiki: 'enwiki', title: 'E' }] } // the deleted page itself
	]);
});

test('find: the original of the link is enough; without one Wikidata is asked', async () => {
	const { WV, calls } = setup((site, params) => {
		if (site === 'enwiki') return { query: { pages: [{ title: 'Alan Turing', langlinks: [{ lang: 'ko', title: '앨런 튜링' }] }] } };
		if (params.action === 'wbsearchentities') return { search: [{ id: 'Q7', match: { language: 'ko', text: '튜링' } }] };
		return { entities: { Q7: { sitelinks: { enwiki: { title: 'Alan Turing' } } } } };
	});
	WV.missingPage.originals.set('wiki://kowiki/튜링', { host: 'en.wikipedia.org', title: 'Alan Turing' });
	const [linked] = await WV.missingPage.find('wiki://kowiki/튜링', '튜링');
	assert.deepEqual([linked.from, linked.ko, linked.pages[0].title], ['link', '앨런 튜링', 'Alan Turing']);
	assert.deepEqual(calls.map((c) => c.site), ['enwiki']);
	const [known] = await WV.missingPage.find('wiki://kowiki/다른', '튜링');
	assert.deepEqual([known.from, known.ko, known.pages], ['wikidata', null, [{ wiki: 'enwiki', title: 'Alan Turing' }]]);
});

test('find: an original that is gone falls back to Wikidata', async () => {
	const { WV } = setup((site) => (site === 'enwiki' ? { query: { pages: [{ title: 'X', missing: true }] } } : { search: [] }));
	WV.missingPage.originals.set('u', { host: 'en.wikipedia.org', title: 'X' });
	assert.deepEqual(await WV.missingPage.find('u', '없음'), []);
});

test('search: the order of the search, Korean counterparts; the title goes to the machine escaped', async () => {
	const { WV } = setup(() => ({ query: { pages: [
		{ title: 'B', index: 2, langlinks: [{ title: '비' }] },
		{ title: 'A', index: 1, description: 'd', pageprops: { disambiguation: '' } }
	] } }));
	const found = await WV.missingPage.search('enwiki', 'x', '제목');
	assert.deepEqual(found.map((c) => [c.from, c.pages[0].title, c.ko, c.pages[0].disambiguation]), [['search', 'A', null, true], ['search', 'B', '비', false]]);
	const asked = [];
	WV.translate.fastTranslate = async (...args) => { asked.push(args); return ' Mercury\n'; };
	assert.equal(await WV.missingPage.translateTitle('A&B (행성)', 'enwiki'), 'Mercury');
	assert.deepEqual(asked[0], ['A&amp;B', undefined, 'ko', { dest: 'en' }]);
	assert.equal(WV.missingPageText.machineCode('zh'), 'zh-CN');
});

test('log: deletions and moves only, the latest three', () => {
	const T = setup().WV.missingPageText;
	const e = (type, action, more) => ({ type, action, timestamp: 't', user: 'U', comment: 'c', params: {}, ...more });
	const out = T.log([e('patrol', 'patrol'), e('move', 'move', { params: { target_title: 'B' } }), e('delete', 'delete', { user: undefined }),
		e('delete', 'revision'), e('delete', 'restore'), e('delete', 'delete')]);
	assert.deepEqual(out.map((l) => [l.what, l.to, l.user]), [['이동', 'B', 'U'], ['삭제', null, '(숨겨진 사용자)'], ['복구', null, 'U']]);
});

test('translation: the title wanted is in the dialog, and names the result also of 고속 번역', async () => {
	const names = async (answer, wanted, korean = null) => {
		const { WV } = setup();
		let given = null;
		let name = null;
		WV.untitled = { open: async ({ meta }) => { name = meta.name; } };
		Object.assign(WV.translate, {
			koreanTitle: async () => korean,
			isTemplatePage: async () => false,
			ensureLogin: async () => true,
			optionsDialog: async (...args) => { given = args[5]; return answer; }
		});
		await WV.translate.start({ wiki: 'enwiki', doc: { exists: true, title: 'Seoul', text: '', revision: null } }, null, wanted);
		return [given, name];
	};
	const fast = { koTitle: '', fast: true };
	assert.deepEqual(await names(fast, '서울시'), ['서울시', '서울시']);
	assert.deepEqual(await names(fast, null), [null, 'Seoul']);
	assert.deepEqual(await names({ koTitle: '고친 제목', fast: false }, '서울시'), ['서울시', '고친 제목']);
	assert.deepEqual(await names(fast, '서울시', '서울'), ['서울시', '서울']);
});
