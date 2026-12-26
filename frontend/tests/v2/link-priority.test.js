// Tests for the lookup of 링크 중요도 (frontend/v2/55-link-priority.js):
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

// answers(params): the API's answer to one request
function setup(answers) {
	const calls = [];
	const WV = new Function(read('00-constants.js') + '\nreturn WV;')();
	WV.wiki = {
		isHome: (w) => w === WV.CONST.HOME_WIKI,
		api: () => ({ get: async (params) => { calls.push(params); return answers(params); } }),
		call: (p) => p
	};
	new Function('WV', read('65-explorer.js'))(WV);
	new Function('WV', read('55-link-priority.js'))(WV);
	return { WV, calls, lp: WV.linkPriority };
}

// pages: { title: { langs: { lang: title }, count } }
const answer = (pages, redirects = []) => (params) => ({
	query: {
		redirects,
		pages: Object.entries(pages).map(([title, p]) => {
			if (!p) return { title, missing: true };
			const out = { title };
			if (params.prop.includes('langlinkscount') && p.count) out.langlinkscount = p.count;
			if (p.langs[params.lllang]) out.langlinks = [{ lang: params.lllang, title: p.langs[params.lllang] }];
			return out;
		})
	}
});

const PAGES = {
	All: { langs: { ja: 'J', zh: 'Z' }, count: 40 },
	JaOnly: { langs: { ja: 'J' }, count: 20 },
	None: { langs: {}, count: 0 },
	Done: { langs: { ko: '완료', ja: 'J' }, count: 50 },
	Gone: null
};

test('all links of a page: one request per language, never per link', async () => {
	const { lp, calls } = setup(answer(PAGES));
	const infos = await lp.fetch('enwiki', 'Page');
	assert.deepEqual(calls.map((c) => c.lllang).sort(), ['ja', 'ko', 'zh']);
	assert.ok(calls.every((c) => c.generator === 'links' && c.titles === 'Page' && c.gplnamespace === 0));
	const mark = (t) => lp.describe(infos.get(t), 'enwiki').mark;
	assert.equal(mark('All').key, 'bothJaZh');
	assert.equal(mark('JaOnly').key, 'eitherJaZh');
	assert.equal(mark('None').key, 'multiLang');
	assert.equal(mark('Done'), null);
	assert.equal(lp.describe(infos.get('Done'), 'enwiki').tip, '한국어: 완료');
	assert.equal(infos.has('Gone'), false);
	assert.match(lp.describe(infos.get('All'), 'enwiki').tip, /영어·일본어·중국어판에 있음 · 다른 언어 40개/);
});

test('jawiki asks for en and zh; its own language counts', async () => {
	const { lp, calls } = setup(answer({ P: { langs: { en: 'E', zh: 'Z' }, count: 3 } }));
	const infos = await lp.fetch('jawiki', 'Page');
	assert.deepEqual(calls.map((c) => c.lllang).sort(), ['en', 'ko', 'zh']);
	assert.equal(lp.describe(infos.get('P'), 'jawiki').mark.key, 'bothJaZh');
});

test('redirects are judged by their target; into a section of a page kowiki has: its own mark', async () => {
	const { lp } = setup(answer(PAGES, [
		{ from: 'Alias', to: 'All' },
		{ from: 'Part', to: 'Done', tofragment: 'Some_part' },
		{ from: 'Whole', to: 'Done' },
		{ from: 'Twice', to: 'Part' },
		{ from: 'PartOfAll', to: 'All', tofragment: 'X' }
	]));
	const infos = await lp.fetch('enwiki', 'Page');
	const of = (t) => lp.describe(infos.get(t), 'enwiki');
	assert.equal(of('Alias').mark.key, 'bothJaZh');
	assert.match(of('Alias').tip, /"All" 문서로 넘겨주기$/);
	assert.equal(of('Part').mark, 'section');
	assert.match(of('Part').tip, /"Done" 문서의 "Some part" 섹션으로 넘겨주기/);
	assert.equal(of('Whole').mark, null);
	assert.equal(of('Twice').mark, 'section');
	assert.equal(of('PartOfAll').mark.key, 'bothJaZh');
});

test('long pages: the parts are put together, also a page whose languages come later', async () => {
	const { lp, calls } = setup((params) => {
		if (!params.gplcontinue && !params.llcontinue) {
			return { continue: { llcontinue: 'x', continue: '||' }, query: { pages: [{ title: 'A', langlinkscount: 7 }] } };
		}
		if (params.llcontinue) {
			return { continue: { gplcontinue: 'y', continue: '||' }, query: { pages: [{ title: 'A', langlinks: [{ lang: params.lllang, title: 'a-' + params.lllang }] }] } };
		}
		return { query: { pages: [{ title: 'B', langlinkscount: 2 }] } };
	});
	const infos = await lp.fetch('enwiki', 'Page');
	assert.equal(calls.length, 9);
	assert.equal(infos.get('A').ko, 'a-ko');
	assert.equal(infos.get('A').count, 7);
	assert.equal(infos.get('A').langs.zh, true);
	assert.equal(infos.get('B').ko, null);
});

test('a failed language fails the lookup: no wrong priorities', async () => {
	const { lp } = setup((params) => {
		if (params.lllang === 'zh') throw new Error('boom');
		return answer(PAGES)(params);
	});
	await assert.rejects(lp.fetch('enwiki', 'Page'), /boom/);
});

test('not on kowiki', () => {
	const { lp } = setup(answer({}));
	assert.equal(lp.supports('kowiki'), false);
	assert.equal(lp.supports('enwiki'), true);
});
