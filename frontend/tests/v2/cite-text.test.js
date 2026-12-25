// Tests for frontend/v2/29-cite-text.js:
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
['25-title-path.js', '28-outline-parse.js', '29-category-text.js', '29-supplement-text.js', '29-cite-text.js'].forEach((file) => {
	new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2', file), 'utf8'))(WV);
});
const ct = WV.citeText;
const siteinfo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/kowiki-siteinfo.json'), 'utf8'));
const ctx = WV.categoryText.context(WV.titlePath.tableFromSiteinfo(siteinfo.query || siteinfo));

const texts = (page) => ct.sentences(page, ctx).map((s) => s.text);
const footnote = (n, more = {}) => {
	const wikitext = '<ref>{{cite book|title=T' + n + '|isbn=97811111111' + n + '1}}</ref>';
	return { key: wikitext, name: '', author: 'Smith, John', date: 'May 2001', wikitext, ...more };
};
/** Items for the sentences with these numbers */
const items = (page, wanted) => {
	const all = ct.sentences(page, ctx);
	return Object.entries(wanted).map(([i, footnotes]) => ({ raw: all[i].raw, nth: all[i].nth, footnotes }));
};

test('sentences: text as read, without markup', () => {
	assert.deepEqual(texts("'''에펠탑'''({{llang|fr|Tour Eiffel}})은 [[파리]]에 있는 [[탑|철탑]]이다. 높이는 {{convert|324|m|ft}}이다.\n"), [
		'에펠탑(Tour Eiffel)은 파리에 있는 철탑이다.', '높이는 324 m이다.'
	]);
	assert.deepEqual(texts('그는 {{임시링크|가나다 신문|en|Some Paper}}에 글을 썼다.'), ['그는 가나다 신문에 글을 썼다.']);
});

test('sentences: dates, numbers, initials and quotes do not end one', () => {
	assert.deepEqual(texts('1950. 6. 25.에 시작된 전쟁으로 3.5배가 늘었다. J. K. 롤링이 쓴 책이다.'), [
		'1950. 6. 25.에 시작된 전쟁으로 3.5배가 늘었다.', 'J. K. 롤링이 쓴 책이다.'
	]);
	assert.deepEqual(texts('그는 "나는 간다."라고 말하고 떠났다.다음 날에 돌아왔다.'), ['그는 "나는 간다."라고 말하고 떠났다.', '다음 날에 돌아왔다.']);
});

test('sentences: cited, cited later in the paragraph, and asked for', () => {
	const all = ct.sentences([
		'첫째 문장은 이렇게 끝난다. 둘째 문장은 각주가 있다.<ref>가</ref> 셋째 문장은 {{출처 필요|날짜=2020}} 표시가 앞에 있다.',
		'',
		'새 문단의 문장이다.{{출처 필요|날짜=2020}} 틀로 된 각주가 있다.{{sfn|Smith|2001}}{{efn|설명}}'
	].join('\n'), ctx);
	assert.deepEqual(all.map((s) => [s.cited, s.later, s.needed]), [
		[false, true, false], [true, false, false], [false, false, true], [false, true, true], [true, false, false]
	]);
	assert.deepEqual(ct.suggest(all, 30).map((s) => s.text.slice(0, 2)), ['셋째', '새 ']);
});

test('sentences: {{출처}} is the one for a sentence, {{사실}} is not', () => {
	const marked = (tag) => ct.sentences('첫째 문장은 이렇게 끝난다. 둘째 문장은 이렇게 끝난다.' + tag + ' 셋째 문장은 이렇게 끝난다.', ctx).map((s) => s.needed);
	['{{출처|날짜=2020-05-16}}', '{{출처}}', ' {{틀:출처_필요_문장}}', '{{Citation needed|date=May 2020}}', '{{cn}}', '{{Fact}}'].forEach((tag) => {
		assert.deepEqual(marked(tag), [false, true, false], tag);
	});
	assert.deepEqual(marked('{{사실|날짜=2020}}'), [false, false, false]);
	// The box of a whole page says nothing about the sentence behind it
	assert.deepEqual(ct.sentences('{{출처 필요|날짜=2020}} 첫째 문장은 이렇게 끝난다.', ctx).map((s) => s.needed), [false]);
});

test('sentences: marked ones are chosen first, then the others, in the order of the page', () => {
	const page = '가나다 문장은 이렇게 끝난다. 라마바 문장은 이렇게 끝난다. 사아자 문장은 이렇게 끝난다.{{출처}} 차카타 문장은 이렇게 끝난다.{{출처}}';
	const chosen = (max) => ct.suggest(ct.sentences(page, ctx), max).map((s) => s.text.slice(0, 3));
	assert.deepEqual([chosen(1), chosen(2), chosen(3)], [['사아자'], ['사아자', '차카타'], ['가나다', '사아자', '차카타']]);
});

test('sentences: those within {{출처|1=…}}', () => {
	const read = (page) => ct.sentences(page, ctx).map((s) => [s.text, s.cited, s.needed]);
	assert.deepEqual(read("앞 문장은 이렇게 끝난다.{{출처|날짜=2021|1='''안의''' [[문장|첫 문장]]은 이렇다. 안의 둘째 문장은 이렇다.}} 뒤 문장은 이렇게 끝난다."), [
		['앞 문장은 이렇게 끝난다.', false, false], ['안의 첫 문장은 이렇다.', false, true],
		['안의 둘째 문장은 이렇다.', false, true], ['뒤 문장은 이렇게 끝난다.', false, false]
	]);
	// Alone in its line, without a full stop, or with a footnote behind it
	assert.deepEqual(read('{{출처|줄 전체가 틀에 들어 있는 문장이다}}'), [['줄 전체가 틀에 들어 있는 문장이다', false, true]]);
	assert.deepEqual(read('{{출처|1=틀 뒤에 각주가 있는 문장이다.}}<ref>가</ref>'), [['틀 뒤에 각주가 있는 문장이다.', true, true]]);
	// Part of a sentence, and one that begins before it
	assert.deepEqual(read('이 나라의 인구는 {{출처|1=약 백만 명}}이라고 한다. 다음 문장은 이렇게 끝난다.'), [
		['이 나라의 인구는 약 백만 명이라고 한다.', false, true], ['다음 문장은 이렇게 끝난다.', false, false]
	]);
	assert.deepEqual(read('이 문장은 밖에서 {{출처|1=시작되어 안에서 끝난다. 이 문장은 안에만 있는 것이다.}}'), [
		['이 문장은 밖에서 시작되어 안에서 끝난다.', false, true], ['이 문장은 안에만 있는 것이다.', false, true]
	]);
});

test('sentences: nothing from lists of names, tables, pictures, templates and the sections at the end', () => {
	const page = [
		'{{도시 정보\n|설명 = 상자 안의 문장이다. 이것도 문장이다.\n}}',
		'[[파일:A.jpg|섬네일|그림 설명은 문장이 아니다.]]본문의 문장은 이것이다.',
		'',
		'== 역사 ==',
		'* 1990년 개교',
		'* 1991년에는 첫 졸업식이 열렸다.',
		'{|\n| 표 안의 문장이다.\n|}',
		'== 같이 보기 ==',
		'여기의 문장은 세지 않는다.'
	].join('\n');
	const all = ct.sentences(page, ctx);
	assert.deepEqual(all.map((s) => [s.section, s.text]), [['', '본문의 문장은 이것이다.'], ['역사', '1991년에는 첫 졸업식이 열렸다.']]);
});

test('sentences: a long run of comments and footnotes is no problem', { timeout: 5000 }, () => {
	const text = '문장이 하나 있는데 끝나지 않고' + '<!-- x -->'.repeat(500) + ' 그리고' + '<ref>a</ref>'.repeat(500) + ' x';
	assert.deepEqual(ct.sentences(text, ctx), []);
});

test('insert: behind the full stop, before 출처 필요; the rest of the page stays', () => {
	const page = '첫째 문장은 이렇게 끝난다. 둘째 문장은 이렇게 끝난다.{{출처 필요}} 셋째 문장은 온점이 없다\n\n== 각주 ==\n{{각주}}\n';
	const one = footnote(1);
	const two = footnote(2);
	const result = ct.insert(page, ctx, items(page, { 0: [one], 1: [two] }));
	assert.equal(result.text, '첫째 문장은 이렇게 끝난다.' + one.wikitext + ' 둘째 문장은 이렇게 끝난다.' + two.wikitext +
		'{{출처 필요}} 셋째 문장은 온점이 없다\n\n== 각주 ==\n{{각주}}\n');
	assert.equal(result.count, 2);
	assert.equal(result.first, page.indexOf(' 둘째'));
	assert.equal(result.reflist, false);
});

test('insert: a {{출처|1=…}} goes and its text stays, once all of it has a source', () => {
	const page = '{{출처|날짜=2021|1=안의 첫 문장은 이렇다. 안의 둘째 문장은 이렇다.}} {{출처|1=온점이 밖에 있는 문장이다}}.\n\n{{출처|온점이 없는 문장이다}}\n{{각주}}';
	const f = [1, 2, 3, 4].map((n) => footnote(n));
	const result = ct.insert(page, ctx, items(page, { 0: [f[0]], 1: [f[1]], 2: [f[2]], 3: [f[3]] }));
	assert.equal(result.done.length, 4);
	assert.equal(result.text, '안의 첫 문장은 이렇다.' + f[0].wikitext + ' 안의 둘째 문장은 이렇다.' + f[1].wikitext +
		' 온점이 밖에 있는 문장이다.' + f[2].wikitext + '\n\n온점이 없는 문장이다' + f[3].wikitext + '\n{{각주}}');
	assert.deepEqual([result.cleared, result.kept, result.first], [3, 0, '안의 첫 문장은 이렇다.'.length]);
	assert.deepEqual(ct.sentences(result.text, ctx).map((s) => [s.cited, s.needed]), Array(4).fill([true, false]));

	// Only one of its two sentences: it stays around both, until the other one has a source too
	const half = ct.insert(page, ctx, items(page, { 1: [f[1]] }));
	assert.ok(half.text.startsWith('{{출처|날짜=2021|1=안의 첫 문장은 이렇다. 안의 둘째 문장은 이렇다.' + f[1].wikitext + '}} {{출처|1='));
	assert.deepEqual([half.cleared, half.kept], [0, 1]);
	assert.equal(ct.insert(half.text, ctx, items(page, { 1: [f[1]] })).cited.length, 1);
	const rest = ct.insert(half.text, ctx, items(page, { 0: [f[0]] }));
	assert.ok(rest.text.startsWith('안의 첫 문장은 이렇다.' + f[0].wikitext + ' 안의 둘째 문장은 이렇다.' + f[1].wikitext + ' {{출처|1='));
	// … but not when the first one has a source for a part of it only
	const partial = ct.insert(half.text, ctx, items(page, { 0: [f[0]] }), items(page, { 1: [] }));
	assert.deepEqual([partial.cleared, partial.kept], [0, 1]);
	// Words in it that are no sentence of their own have no source either
	const bits = '{{출처|1=안의 첫 문장은 이렇다. 그 밖의 여러 가지}}\n{{각주}}';
	assert.equal(ct.insert(bits, ctx, items(bits, { 0: [f[0]] })).cleared, 0);
});

test('insert: the {{출처}} of a sentence goes with it, others stay', () => {
	const one = footnote(1);
	const put = (page, keep) => {
		const { text, cleared, kept } = ct.insert(page + '\n{{각주}}', ctx, items(page, { 0: [one] }), keep && items(page, { 0: [] }));
		return [text.slice(0, -'\n{{각주}}'.length).split(one.wikitext).join('#'), cleared, kept];
	};
	assert.deepEqual(put('첫째 문장은 이렇게 끝난다.{{출처|날짜=2020}} 둘째 문장은 이렇게 끝난다.{{출처}}'), ['첫째 문장은 이렇게 끝난다.# 둘째 문장은 이렇게 끝난다.{{출처}}', 1, 0]);
	assert.deepEqual(put('첫째 문장은 이렇게 끝난다. {{출처}} 둘째 문장이다.'), ['첫째 문장은 이렇게 끝난다.# 둘째 문장이다.', 1, 0]);
	assert.deepEqual(put('첫째 문장은 이렇게 끝난다{{cn}}.'), ['첫째 문장은 이렇게 끝난다.#', 1, 0]);
	assert.deepEqual(put('인구의 99.9%{{출처|날짜=2023-01-10}} 이상이 여기에 산다. 둘째 문장이다.'), ['인구의 99.9% 이상이 여기에 산다.# 둘째 문장이다.', 1, 0]);
	// A source for a part of the sentence only, and the box of a whole page
	assert.deepEqual(put('첫째 문장은 이렇게 끝난다.{{출처}} 둘째 문장이다.', true), ['첫째 문장은 이렇게 끝난다.#{{출처}} 둘째 문장이다.', 0, 1]);
	assert.deepEqual(put('{{출처 필요|날짜=2020}}\n첫째 문장은 이렇게 끝난다.'), ['{{출처 필요|날짜=2020}}\n첫째 문장은 이렇게 끝난다.#', 0, 0]);
});

test('insert: a footnote used twice gets a name, one that the page does not have', () => {
	const page = '첫째 문장은 이렇게 끝난다. 둘째 문장은 이렇게 끝난다. 셋째에는 있다.<ref name="Smith 2001">다른 책</ref>\n{{각주}}';
	const one = footnote(1);
	const { text, count } = ct.insert(page, ctx, items(page, { 1: [one], 0: [one] }));
	assert.equal(count, 1);
	assert.equal(text, '첫째 문장은 이렇게 끝난다.<ref name="en-Smith 2001">' + one.wikitext.slice(5) +
		' 둘째 문장은 이렇게 끝난다.<ref name="en-Smith 2001" /> 셋째에는 있다.<ref name="Smith 2001">다른 책</ref>\n{{각주}}');
});

test('insert: a source the page cites already is not written again, nor changed', () => {
	const own = '<ref>{{서적 인용|제목=가|isbn=9781111111111}}</ref>';
	const page = '첫째 문장은 이렇게 끝난다. 둘째에는 이미 각주가 있다.' + own + '\n{{각주}}';
	const { text } = ct.insert(page, ctx, items(page, { 0: [footnote(1)] }));
	assert.equal(text, '첫째 문장은 이렇게 끝난다.<ref name="Smith 2001" /> 둘째에는 이미 각주가 있다.<ref name="Smith 2001"' + own.slice(4) + '\n{{각주}}');
});

test('refName: its own name, author and year, or the title', () => {
	const name = (f) => ct.refName(f, new Set());
	assert.equal(name({ name: 'BBC "news"', author: 'Kim' }), 'BBC news');
	assert.equal(name({ name: ':0', author: 'Kim, A', date: '1 May 1999' }), 'Kim 1999');
	assert.equal(name({ name: '', author: '', title: 'A very long title of a book, which goes on' }), 'A very long title of a book, w');
	assert.equal(name({}), 'cite');
	assert.equal(ct.refName({ name: 'a' }, new Set(['a'])), 'a-2');
});

test('insert: the page was edited meanwhile', () => {
	const before = '첫째 문장은 이렇게 끝난다. 둘째 문장은 이렇게 끝난다. 셋째 문장은 이렇게 끝난다.\n{{각주}}';
	const list = items(before, { 0: [footnote(1)], 1: [footnote(2)], 2: [footnote(3)] });
	const now = '새로 쓴 문장이 앞에 있다. 첫째 문장은 바뀌었다. 둘째 문장은 이렇게 끝난다.<ref>나</ref> 셋째 문장은 이렇게 끝난다.\n{{각주}}';
	const result = ct.insert(now, ctx, list);
	assert.deepEqual([result.done, result.cited, result.lost], [[list[2]], [list[1]], [list[0]]]);
	assert.equal(result.text, now.replace('\n{{각주}}', list[2].footnotes[0].wikitext + '\n{{각주}}'));
	assert.equal(ct.insert(now, ctx, [list[0]]).text, now);
});

test('insert: the same sentence twice in the page', () => {
	const page = '같은 문장이 두 번 나온다.\n\n같은 문장이 두 번 나온다.\n{{각주}}';
	const one = footnote(1);
	assert.equal(ct.insert(page, ctx, items(page, { 1: [one] })).text, page.replace('.\n{{', '.' + one.wikitext + '\n{{'));
});

test('insert: a list of footnotes where there is none', () => {
	const one = footnote(1);
	const add = (page) => {
		const result = ct.insert(page, ctx, items(page, { 0: [one] }));
		assert.equal(result.reflist, true);
		return result.text.replace(one.wikitext, '*');
	};
	assert.equal(add('문장이 하나만 있는 문서이다.'), '문장이 하나만 있는 문서이다.*\n\n== 각주 ==\n{{각주}}\n');
	assert.equal(add('문장이 하나만 있는 문서이다.\n\n{{토막글}}\n\n[[분류:가]]'),
		'문장이 하나만 있는 문서이다.*\n\n== 각주 ==\n{{각주}}\n\n{{토막글}}\n\n[[분류:가]]');
	assert.equal(add('문장이 하나만 있는 문서이다.\n\n== 외부 링크 ==\n* [https://a.kr 가]'),
		'문장이 하나만 있는 문서이다.*\n\n== 각주 ==\n{{각주}}\n\n== 외부 링크 ==\n* [https://a.kr 가]');
	assert.equal(add('문장이 하나만 있는 문서이다.\n\n== 각주 ==\n\n[[분류:가]]'),
		'문장이 하나만 있는 문서이다.*\n\n== 각주 ==\n{{각주}}\n\n[[분류:가]]');
});
