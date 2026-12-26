// Tests for the cards of the welcome tab (frontend/v2/29-welcome-cards.js,
// 59-suggestions.js, 60-welcome.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');
const WV = new Function(['00-constants.js', '20-uri.js', '29-welcome-cards.js'].map(read).join('\n;\n') + '\nreturn WV;')();
WV.wiki = { isHome: (wiki) => wiki === 'kowiki' };
WV.titlePath = { displayName: (s) => s };
const cards = WV.welcomeCards;

test('titles: all three lists, without lists and pages that grow every day', () => {
	assert.deepEqual(cards.titles({
		bothJaZh: ['Wren Day', 'List of ducks', 'Deaths in 2026'], eitherJaZh: ['Timeline of the war', '2026 in film'], multiLang: ['Barič'],
		descriptions: { 'Wren Day': { en: 'x' } }
	}), ['Wren Day', 'Barič']);
	assert.deepEqual(cards.titles({}), []);
});

test('order: with a picture first, the shorter ones of them before the long', () => {
	const pages = [{ n: 1, length: 10 }, { n: 2, thumb: 'x', length: 90000 }, { n: 3, thumb: 'x', length: 10 }, { n: 4, thumb: 'x', length: 20 }];
	assert.deepEqual(cards.order(pages).map((p) => p.n), [3, 4, 2, 1]);
});

test('shuffle keeps everything', () => {
	assert.deepEqual(cards.shuffle([1, 2, 3, 4], () => 0).sort(), [1, 2, 3, 4]);
});

test('sensitive: people of our time, politics and crimes, by category or title', () => {
	assert.equal(cards.sensitive('아무개', '글\n[[분류:1961년 출생]]'), true);
	assert.equal(cards.sensitive('아무개', '[[ 분류 : 살아있는 사람|ㄱ]]'), true);
	assert.equal(cards.sensitive('어떤 시위', ''), true);
	assert.equal(cards.sensitive('이순신', '그는 대통령이 아니다. [[분류:1545년 출생]] [[분류:조선의 무신]]'), false);
});

test('sentence: marked, without a footnote, and clear by itself', () => {
	const s = (text, more) => ({ text, needed: true, cited: false, ...more });
	const good = '수달은 사육하면 극심한 공포심을 갖게 되어서 키우면 안된다.';
	assert.equal(cards.sentence([
		s(good, { needed: false }), s(good, { cited: true }), s('짧은 문장이다.'), s('가'.repeat(120) + '다.'),
		s('이는 곧 채용되어 곳곳에서 의병들이 학살당했다고 한다.'), s('그러나 실제로 조사한 결과는 오류를 드러내고 있다.'),
		s('토요일과 일요일에만 서는 이 시장은 태국에서 가장 싸다.'), s('눈을 보호하려면 이러한 종류의 안경을 쓰는 것을 권한다.'), s('표 {| 가 남은 문장은 보여 줄 만한 것이 아니다.'),
		s(good), s('두 번째로 보여 줄 만한 문장도 여기에 하나 있다.')
	]), good);
	assert.equal(cards.sentence([]), null);
	// Names that only begin like such a word
	assert.ok(cards.sentence([s('이순신은 임진왜란 때 여러 해전에서 왜군을 물리쳤다.')]));
	assert.ok(cards.sentence([s('그리스의 섬은 모두 합하여 수천 개에 이른다고 한다.')]));
});

test('draftRows: last one first, by what they are; no empty ones', () => {
	const now = 1e9;
	const rows = cards.draftRows([
		{ uri: 'wiki://kowiki/사과', text: 'ㄱ', savedAt: 1 },
		{ uri: 'wiki://kowiki/배', text: 'ㄱ', savedAt: 2, origin: { cite: [{}], source: null } },
		{ uri: 'wiki://kowiki/감', text: 'ㄱ', savedAt: 3, origin: { source: { wiki: 'enwiki' } } },
		{ uri: 'wiki://enwiki/Apple', text: 'a', savedAt: 4 },
		{ uri: 'local:///폴더/글.wiki', text: 'ㄱ', savedAt: 5 },
		{ uri: 'wv://untitled/1', untitled: true, text: '첫 줄\n둘째 줄', meta: {}, savedAt: 6 },
		{ uri: 'wv://untitled/2', untitled: true, text: 'ㄱ', meta: { label: '번역: Apple', translation: { state: 'done' } }, savedAt: 7 },
		{ uri: 'wv://untitled/3', untitled: true, text: '  ', meta: {}, savedAt: 8 }
	], () => false, now);
	assert.deepEqual(rows.map((r) => [r.label, r.kind]), [
		['번역: Apple', '번역하던 문서'], ['첫 줄', '새 문서'], ['[local] /폴더/글.wiki', '편집하던 파일'], ['[enwiki] Apple', '편집하던 문서'],
		['감', '보강하던 문서'], ['배', '출처를 넣던 문서'], ['사과', '편집하던 문서']
	]);
});

test('draftRows: a translation that may be going on in another window is left out', () => {
	const draft = { uri: 'wv://untitled/1', untitled: true, text: 'ㄱ', meta: { translation: { state: 'running' } }, savedAt: 1000 };
	const count = (isOpen, now) => cards.draftRows([draft], () => isOpen, now).length;
	assert.equal(count(false, 2000), 0);
	assert.equal(count(true, 2000), 1);
	assert.equal(count(false, 1001 + cards.RUNNING_MS), 1);
});

// --- 59-suggestions.js, 60-welcome.js ---

function view({ pages, cite, wiki, langs = {} }) {
	const asked = [];
	const V = { ...WV, storage: { get: (key, d) => d, set() {} }, explorer: { langCache: new Map(Object.entries(langs)), fetchLangs: async () => new Map() } };
	V.wiki = { ...WV.wiki, call: (p) => p, api: (name) => ({ get: async (params) => { asked.push([name, params]); return wiki(name, params); } }) };
	V.cite = { context: async () => ({}), uri: (t) => 'wv://cite/' + t };
	// Sentences of these texts: one a line, all marked
	V.citeText = { sentences: (text) => text.split('\n').map((t) => ({ text: t, needed: true, cited: false })) };
	const fetch = async (url) => ({ ok: true, json: async () => (/suggestions$/.test(url) ? { pages: cite } : pages) });
	new Function('WV', 'fetch', 'console', read('59-suggestions.js') + '\n;\n' + read('60-welcome.js'))(V, fetch, { warn() {} });
	return { V, s: V.suggestions, asked };
}

test('the queue to translate: Korean description, else the wiki\'s English one; none that has a Korean page by now', async () => {
	const { s } = view({
		pages: { bothJaZh: ['A', 'B', 'C'], descriptions: { A: { en: 'species of bird', ko: '새의 한 종', machine: true } } },
		langs: { 'enwiki|C': { count: 3, ko: '씨' }, 'enwiki|A': { count: 5, ko: null } },
		wiki: () => ({ query: { pages: ['A', 'B', 'C'].map((title) => ({ title, length: 10, description: 'said of ' + title })) } })
	});
	const queue = (await s.translateQueue()).sort((a, b) => (a.title < b.title ? -1 : 1));
	assert.deepEqual(queue.map((p) => [p.title, p.ko, p.en, p.machine]), [['A', '새의 한 종', 'species of bird', true], ['B', '', 'said of B', false]]);
	assert.equal(queue[0].info.count, 5);
});

test('the sentence to ask about: sensitive articles are passed over, and one request reads ten', async () => {
	const cite = Array.from({ length: 12 }, (_, i) => ({ title: '문서' + i, source: 'Page ' + i }));
	const good = '문서마다 하나씩 있는 문장으로 길이도 충분히 길다.';
	const { s, asked } = view({
		cite,
		wiki: (name, params) => ({ query: { pages: params.titles.split('|').map((title) => ({
			title, description: '설명', revisions: [{ slots: { main: { content: title === '문서5' ? good : good + '\n[[분류:살아있는 사람]]' } } }]
		})) } })
	});
	const found = await s.nextCite();
	assert.deepEqual([found.title, found.source, found.sentence, found.description], ['문서5', 'Page 5', good, '설명']);
	assert.equal(asked[0][1].titles.split('|').length, 10);
});

test('no sentence anywhere: gives up after some requests', async () => {
	const cite = Array.from({ length: 200 }, (_, i) => ({ title: '문서' + i, source: 'P' }));
	const { s, asked } = view({
		cite, wiki: (name, params) => ({ query: { pages: params.titles.split('|').map((title) => ({ title, missing: true })) } })
	});
	assert.equal(await s.nextCite(), null);
	assert.equal(asked.length, 4);
	assert.equal(new Set(asked.flatMap(([, p]) => p.titles.split('|'))).size, 40);
});

test('both views read the suggestions once, but again after a failure', async () => {
	const { s } = view({ pages: {}, wiki: () => ({}) });
	let calls = 0;
	const load = async () => { if (++calls === 1) throw new Error('offline'); return 1; };
	await assert.rejects(s.once('x', load));
	assert.deepEqual(await Promise.all([s.once('x', load), s.once('x', load)]), [1, 1]);
	assert.equal(calls, 2);
});

test('what was finished is not offered again, the others take turns', async () => {
	const { s } = view({
		pages: { bothJaZh: ['A', 'B', 'C'] },
		wiki: () => ({ query: { pages: ['A', 'B', 'C'].map((title) => ({ title, length: 10 })) } })
	});
	const first = (await s.nextTranslate()).title;
	s.finish('enwiki', first);
	const seen = [];
	for (let i = 0; i < 4; i++) seen.push((await s.nextTranslate()).title);
	assert.ok(!seen.includes(first));
	assert.deepEqual([seen[0], seen[1]], [seen[2], seen[3]]);
	['A', 'B', 'C'].forEach((title) => s.finish('enwiki', title));
	assert.equal(await s.nextTranslate(), null);
});

test('the priority as a reason: which of Japanese and Chinese have the page, never that it is low', () => {
	const said = (ja, zh) => cards.elsewhere({ count: 20, ko: null, langs: { en: true, ja, zh } });
	assert.equal(said(true, true), '일본어·중국어판에는 있어요');
	assert.equal(said(true, false), '일본어판에는 있어요');
	assert.equal(said(false, true), '중국어판에는 있어요');
	assert.equal(said(false, false), '');
	assert.equal(cards.elsewhere({ count: 20, ko: null, langs: null }), '');
	assert.equal(cards.elsewhere(null), '');
});

test('the facts of a card to translate: reason, languages with their list, views', async () => {
	const { V, s } = view({ wiki: () => ({}) });
	V.h = (tag, attrs, ...children) => ({
		tag, attrs, children: children.flat().filter((c) => c != null),
		append(...nodes) { this.children.push(...nodes); },
		hasChildNodes() { return this.children.length > 0; }
	});
	V.icon = (name) => name;
	V.tabLink = (uri, url, attrs, label) => label;
	V.wikiUrl = () => '';
	V.uri = { ...V.uri, wiki: (wiki, title) => wiki + ':' + title };
	const toggled = [];
	V.langLinks = { toggle: (anchor, wiki, title) => toggled.push([anchor, wiki, title]) };
	s.pageViews = async () => 12345;
	const facts = async (info) => {
		s.nextTranslate = async () => ({ title: 'A', en: 'a thing', info });
		const { body } = await new V.WelcomeView().translateChoice();
		await new Promise((resolve) => setTimeout(resolve, 0));
		return body[body.length - 1].children;
	};
	const text = (nodes) => nodes.map((n) => (typeof n === 'string' ? n : n.children.join(''))).join('');
	const views = '영어판 최근 30일 조회 12,345회';

	const all = await facts({ count: 42, ko: null, langs: { en: true, ja: true, zh: true } });
	assert.equal(text(all), '일본어·중국어판에는 있어요 · 영어 외 42개 언어로 읽을 수 있음 · ' + views);
	const button = all.find((n) => n.tag === 'button');
	button.attrs.onclick();
	assert.deepEqual(toggled, [[button, 'enwiki', 'A']]);

	assert.equal(text(await facts({ count: 17, ko: null, langs: { en: true, ja: false, zh: false } })), '영어 외 17개 언어로 읽을 수 있음 · ' + views);
	assert.equal(text(await facts(null)), views);
});

test('back on the tab, only a card of something finished is turned', () => {
	const { V, s } = view({ wiki: () => ({}) });
	const v = new V.WelcomeView();
	const turned = [];
	Object.assign(v, {
		activated: true, view: 'cards', shown: { cards: true },
		translateCard: { page: ['enwiki', 'A'] }, citeCard: { page: ['kowiki', '가'] },
		nextTranslate: () => turned.push('translate'), nextCite: () => turned.push('cite')
	});
	v.fill();
	assert.deepEqual(turned, []);
	s.finish('kowiki', '가');
	v.fill();
	assert.deepEqual(turned, ['cite']);
});
