// Tests for 가리키는 문서 (frontend/v2/56-links-here.js, 29-body-link-text.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-26T00:00:00Z');

/**
 * A wiki of pages: { title: { text, links, templates, ns, redirect, age (days), indexed } }.
 * It answers as the API does, `size` pages at a time.
 */
function setup(pages = {}, { size = 500, fail = () => false } = {}) {
	const calls = [];
	const WV = {};
	new Function('WV', read('25-title-path.js'))(WV);
	const table = WV.titlePath.tableFromSiteinfo(JSON.parse(read('../tests/v2/fixtures/kowiki-siteinfo.json')).query);
	const all = Object.entries(pages).map(([title, p], i) => Object.assign({ title, id: i + 1, ns: 0, links: [], templates: [], age: 30, text: '' }, p));
	const split = (s) => (s === undefined ? [] : String(s).split('|'));
	const inNs = (p, ns) => ns === undefined || ns === '*' || p.ns === ns;
	const answer = (q) => {
		if (q.list === 'search') {
			const [, title] = /^linksto:"(.+?)" -insource:/.exec(q.srsearch);
			return { batchcomplete: true, query: { search: all.filter((p) => !p.redirect && inNs(p, q.srnamespace) && p.links.includes(title) &&
				!(p.indexed ?? p.text).includes(title)).map((p) => ({ title: p.title })) } };
		}
		if (q.list === 'embeddedin') {
			return { batchcomplete: true, query: { embeddedin: all.filter((p) => inNs(p, q.einamespace) && p.templates.includes(q.eititle)) } };
		}
		if (q.prop === 'redirects') {
			return { batchcomplete: true, query: { pages: split(q.titles).map((title) => ({
				title, ns: WV.titlePath.splitTitle(title, table).ns.id, redirects: all.filter((p) => p.redirect === title).map((p) => ({ title: p.title, ns: p.ns, fragment: p.fragment }))
			})) } };
		}
		if (q.prop === 'linkshere') {
			return { batchcomplete: true, query: { pages: split(q.titles).map((title) => ({
				title, linkshere: all.filter((p) => p.ns === 10 && p.links.includes(title)).map((p) => ({ title: p.title }))
			})) } };
		}
		if (q.pageids) {
			return { batchcomplete: true, query: { pages: split(q.pageids).map((id) => all[id - 1]).map((p) => (p.deleted
				? { pageid: p.id, missing: true }
				: { pageid: p.id, title: p.title, revisions: [{ revid: p.id * 10, slots: { main: { content: p.text } } }] })) } };
		}
		const targets = split(q.titles);
		const found = all.filter((p) => !p.redirect && inNs(p, q.glhnamespace) && p.links.some((l) => targets.includes(l)));
		const from = Number(q.glhcontinue || 0);
		return {
			batchcomplete: true,
			continue: from + size < found.length ? { glhcontinue: String(from + size), continue: 'glhcontinue||' } : undefined,
			query: { pages: found.slice(from, from + size).map((p) => ({
				pageid: p.id, title: p.title, ns: p.ns,
				revisions: q.prop.includes('revisions') ? [{ revid: p.id * 10, timestamp: new Date(NOW - p.age * DAY).toISOString() }] : undefined,
				links: split(q.pltitles).filter((l) => p.links.includes(l)).map((title) => ({ title })),
				templates: split(q.tltemplates).filter((t) => p.templates.includes(t)).map((title) => ({ title }))
			})) }
		};
	};
	WV.wiki = {
		table: async () => table,
		api: () => ({ post: async (q) => {
			calls.push(q);
			if (fail(q, calls)) throw new Error('ratelimited');
			return answer(q);
		} }),
		call: (p) => p
	};
	new Function('WV', read('29-body-link-text.js'))(WV);
	new Function('WV', 'console', read('56-links-here.js'))(WV, { warn() {} });
	const here = (title, options) => new WV.LinksHere('kowiki', title, Object.assign({ articlesOnly: true, now: () => NOW }, options));
	return { WV, calls, table, here };
}

const titles = (data, view) => data.lists[view].map((e) => e.title);
const everything = { maxTexts: Infinity, go: () => true, onProgress() {} };
const reads = (calls) => calls.filter((q) => q.pageids).map((q) => q.pageids.split('|').length);

const SEJONG = {
	'훈민정음': { links: ['세종'], text: '[[세종]]이 만들었다' },
	'태종': { links: ['세종'], templates: ['틀:국왕'], text: '아들 [[세종 |세종]] {{국왕}}' },
	'철종': { links: ['세종'], templates: ['틀:국왕'], text: '{{국왕}}' },
	'고종': { links: ['세종'], templates: ['틀:국왕'], text: '세종 때와 다르다 {{국왕}}' },
	'집현전': { links: ['세종대왕'], text: '[[세종대왕]]이' },
	'토론:태종': { ns: 1, links: ['세종'], text: '[[세종]]' },
	'틀:국왕': { ns: 10, links: ['세종'], text: '[[세종]]' },
	'세종대왕': { redirect: '세종' },
	'한글날 임금': { redirect: '세종', fragment: '업적' },
	'세종 대왕님': { redirect: '세종대왕' }
};

test('a link in the text: written in any way, not in comments nor as a category', () => {
	const { WV, table } = setup();
	const has = (text, target, page) => WV.bodyLinkText.has(text, new Set([target]), table, page);
	['[[세종]]', '[[세종|왕]]', '[[ 세종 #업적|왕]]', '[[:세종]]', '[[%EC%84%B8%EC%A2%85]]', '[[파일:A.jpg|섬네일|[[세종]]의 초상]]',
		'{{본문|세종}}', '{{참고|태종|세종#업적}}', '{{본문|1=세종}}'].forEach((text) => assert.equal(has(text, '세종'), true, text));
	['세종', '[[세종시]]', '[[태종|세종]]', '[[en:세종]]', '<!-- [[세종]] -->', '<nowiki>[[세종]]</nowiki>', '{{인물 정보|세종}}', '']
		.forEach((text) => assert.equal(has(text, '세종'), false, text));
	assert.equal(has('[[iOS]]', 'IOS'), true);
	assert.equal(has('[[컴퓨터_과학]]', '컴퓨터 과학'), true);
	assert.equal(has('[[AT&amp;T]]', 'AT&T'), true);
	assert.equal(has('[[100%]]', '100%'), true);
	assert.equal(has('[[User:A/B]]', '사용자:A/B'), true);
	assert.equal(has('[[/B]]', '사용자:A/B', '사용자:A'), true);
	assert.equal(has('[[분류:왕]]', '분류:왕'), false);
	assert.equal(has('[[:분류:왕]]', '분류:왕'), true);
});

test('전체: one request for the redirects and one for the list', async () => {
	const { here, calls } = setup(SEJONG);
	const data = here('세종');
	await data.finish('all', everything);
	assert.deepEqual(titles(data, 'all').sort(), ['고종', '세종 대왕님', '세종대왕', '집현전', '철종', '태종', '한글날 임금', '훈민정음'].sort());
	assert.deepEqual(calls.map((q) => q.generator || q.prop), ['redirects', 'redirects', 'linkshere']);
	assert.equal(data.hasMore('all'), false);
});

test('more than 50 redirects: the links first, and only the templates of the pages at hand', async () => {
	const pages = Object.assign({}, SEJONG);
	for (let i = 0; i < 120; i++) pages['왕' + i] = { redirect: '세종' };
	pages['끝'] = { links: ['왕119'], text: '[[왕119]]' };
	const { here, calls } = setup(pages);
	const data = here('세종');
	await data.start();
	await data.step('all');
	assert.equal(calls.at(-1).generator, 'linkshere');
	await data.step('body');
	assert.equal(calls.filter((q) => q.prop === 'linkshere').length, 1);
	await data.finish('body', everything);
	assert.deepEqual(titles(data, 'body').sort(), ['끝', '집현전', '태종', '훈민정음']);
	await data.finish('redirects', everything);
	assert.equal(data.lists.redirects.length, 123);
	assert.ok(calls.every((q) => (q.titles || '').split('|').length <= 50));
});

test('넘겨주기: with their sections, and redirects to them', async () => {
	const { here } = setup(SEJONG);
	const data = here('세종');
	await data.finish('redirects', everything);
	assert.deepEqual(data.lists.redirects.map((e) => [e.title, e.via, e.fragment]),
		[['세종대왕', null, null], ['한글날 임금', null, '업적'], ['세종 대왕님', '세종대왕', null]]);
});

test('본문 링크 and 틀 안 링크: only the unclear page is read', async () => {
	const { here, calls } = setup(SEJONG);
	const data = here('세종');
	await data.finish('body', everything);
	assert.deepEqual(titles(data, 'body').sort(), ['집현전', '태종', '훈민정음']);
	assert.deepEqual(titles(data, 'template').sort(), ['고종', '철종']);
	assert.deepEqual(reads(calls), [2]); // 태종 and 고종: the template and the word
	assert.equal(data.hasMore('template'), false);
	// No regular expressions in searches
	calls.filter((q) => q.srsearch).forEach((q) => assert.ok(!q.srsearch.includes('/')));
	// Again: nothing changed, so nothing is read
	const again = here('세종');
	await again.finish('body', everything);
	assert.deepEqual(titles(again, 'body').sort(), ['집현전', '태종', '훈민정음']);
	assert.deepEqual(reads(calls), [2]);
});

test('just edited: the search index is not believed, the source is read', async () => {
	const { here } = setup({
		'틀:국왕': { ns: 10, links: ['세종'] },
		'새 링크': { links: ['세종'], templates: ['틀:국왕'], text: '[[세종]] {{국왕}}', indexed: '{{국왕}}', age: 0.01 }
	});
	const data = here('세종');
	await data.finish('template', everything);
	assert.deepEqual([titles(data, 'body'), titles(data, 'template')], [['새 링크'], []]);
});

test('the clear cases come before the source of the others', async () => {
	const { here, calls } = setup(SEJONG, { size: 2 });
	const data = here('세종');
	await data.start();
	while (!data.lists.body.length) await data.step('body');
	assert.deepEqual(titles(data, 'body'), ['훈민정음']);
	assert.deepEqual(reads(calls), []);
	await data.finish('body', everything);
	assert.deepEqual(titles(data, 'body').sort(), ['집현전', '태종', '훈민정음']);
	assert.equal(data.entries.size, 7); // without the redirect to a redirect, which this view does not need
});

test('too many templates: their users are not guessed, everything is read', async () => {
	const pages = { '말레': { links: ['서울'], text: '{{자매 도시|서울}}' }, '한강': { links: ['서울'], text: '[[서울]]' } };
	for (let i = 0; i < 201; i++) pages['틀:T' + i] = { ns: 10, links: ['서울'] };
	const { here, calls } = setup(pages);
	const data = here('서울');
	await data.finish('body', everything);
	assert.deepEqual([titles(data, 'body'), titles(data, 'template')], [['한강'], ['말레']]);
	assert.ok(!calls.some((q) => q.tltemplates));
});

test('more than 50 templates: asked 50 at a time', async () => {
	const pages = { '말레': { links: ['서울'], templates: ['틀:T70'], text: '{{T70}}' }, '한강': { links: ['서울'], text: '[[서울]]' } };
	for (let i = 0; i < 80; i++) pages['틀:T' + i] = { ns: 10, links: ['서울'] };
	const { here, calls } = setup(pages);
	const data = here('서울');
	await data.finish('body', everything);
	assert.deepEqual([titles(data, 'body'), titles(data, 'template')], [['한강'], ['말레']]);
	assert.deepEqual(calls.filter((q) => q.tltemplates).map((q) => q.tltemplates.split('|').length), [50, 30]);
});

test('copying: stops before reading too much, and when told to', async () => {
	const pages = { '틀:국왕': { ns: 10, links: ['세종'] }, '훈민정음': { links: ['세종'], text: '[[세종]]' } };
	for (let i = 0; i < 120; i++) pages['P' + i] = { links: ['세종'], templates: ['틀:국왕'], text: '세종 {{국왕}}' };
	const { here, calls } = setup(pages);
	const data = here('세종');
	assert.equal(await data.finish('body', Object.assign({}, everything, { maxTexts: 100 })), 120);
	assert.deepEqual([titles(data, 'body'), reads(calls)], [['훈민정음'], []]);
	let go = true;
	assert.equal(await data.finish('body', { maxTexts: Infinity, go: () => go, onProgress() { go = false; } }), 70);
	assert.equal(await data.finish('body', everything), 0);
	assert.deepEqual(reads(calls), [50, 50, 20]);
	assert.equal(data.lists.template.length, 120);
});

test('a failed request can be repeated: nothing is lost, nothing comes twice', async () => {
	let broken = 0;
	const { here } = setup(SEJONG, { size: 2, fail: (q, calls) => calls.length % 3 === 0 && ++broken < 5 });
	const data = here('세종');
	let errors = 0;
	for (let i = 0; i < 20; i++) {
		try {
			await data.finish('body', everything);
			break;
		} catch (e) {
			errors++;
		}
	}
	assert.ok(errors > 0);
	assert.deepEqual(titles(data, 'body').sort(), ['집현전', '태종', '훈민정음']);
	assert.deepEqual(titles(data, 'template').sort(), ['고종', '철종']);
	assert.equal(new Set(titles(data, 'all')).size, titles(data, 'all').length);
});

test('a deleted page is in neither list', async () => {
	const { here } = setup({ '틀:국왕': { ns: 10, links: ['세종'] }, 'X': { links: ['세종'], templates: ['틀:국왕'], text: '세종', deleted: true } });
	const data = here('세종');
	await data.finish('body', everything);
	assert.deepEqual([titles(data, 'body'), titles(data, 'template')], [[], []]);
});

test('a template: the pages using it; its own 보기 link is no link of theirs', async () => {
	const { here } = setup({
		'철종': { links: ['틀:국왕'], templates: ['틀:국왕'], text: '{{국왕}}' },
		'백:틀 모음': { ns: 4, links: ['틀:국왕'], text: '[[틀:국왕]]' }
	});
	const data = here('틀:국왕', { articlesOnly: false });
	await data.finish('uses', everything); // before the links
	await data.finish('all', everything);
	await data.finish('body', everything);
	assert.deepEqual(titles(data, 'uses'), ['철종']);
	assert.deepEqual(titles(data, 'all').sort(), ['백:틀 모음', '철종']);
	assert.deepEqual([titles(data, 'body'), titles(data, 'template')], [['백:틀 모음'], ['철종']]);
});
