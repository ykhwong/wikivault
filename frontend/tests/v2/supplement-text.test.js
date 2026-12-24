// Tests for frontend/v2/29-supplement-text.js:
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
['25-title-path.js', '28-outline-parse.js', '29-category-text.js', '29-supplement-text.js'].forEach((file) => {
	new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2', file), 'utf8'))(WV);
});
const st = WV.supplementText;
const siteinfo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/kowiki-siteinfo.json'), 'utf8'));
const ctx = WV.categoryText.context(WV.titlePath.tableFromSiteinfo(siteinfo.query || siteinfo));

const PAGE = [
	'{{도시 정보',
	'|이름 = 서울',
	'',
	'|그림 = Seoul.jpg',
	'}}',
	"'''서울'''은 도시이다.<ref name=\":0\">{{웹 인용|url=https://a.kr/1|제목=가}}</ref>",
	'',
	'== 역사 ==',
	'옛 이름은 한성이다.',
	'',
	'=== 근대 ===',
	'근대 내용.',
	'',
	'== 지리 ==',
	'* 한강',
	'* 남산',
	'',
	'== 같이 보기 ==',
	'* [[부산광역시]]',
	'',
	'== 각주 ==',
	'{{각주}}',
	'',
	'{{전거 통제}}',
	'{{기본정렬:서울}}',
	'[[분류:서울특별시| ]]',
	'[[분류:수도]]'
].join('\n');

const at = (needle, text = PAGE) => {
	const blocks = st.blocks(text, ctx);
	const i = blocks.findIndex((b) => text.slice(b.start, b.end).includes(needle));
	assert.notEqual(i, -1, needle);
	return i + 1;
};
const add = (after, text) => `<addition after="P${after}">\n${text}\n</addition>`;
const merge = (additions, options = {}) => st.merge({
	base: PAGE, answer: st.parse(additions.join('\n')), lang: 'en', ctx, ...options
});
/** Every line of the page is still there, in the same order */
const keeps = (result, page = PAGE) => {
	const lines = result.split('\n');
	let i = 0;
	page.split('\n').filter((l) => l.trim()).forEach((l) => {
		const found = lines.indexOf(l, i);
		assert.notEqual(found, -1, 'lost: ' + l);
		i = found + 1;
	});
};
const order = (text, ...needles) => {
	const found = needles.map((n) => text.indexOf(n));
	assert.ok(found.every((n) => n !== -1), JSON.stringify(found) + '\n' + text);
	assert.deepEqual(found, [...found].sort((a, b) => a - b), text);
};

test('blocks: templates, tables, comments and footnotes are not cut', () => {
	const text = '{{정보\n\n|a=1\n}}\n글.<ref>가\n\n나</ref>\n\n{|\n|-\n\n| x\n|}\n\n<!-- 가\n\n== 숨김 ==\n-->끝\n\n<div>\n\n안\n</div>';
	assert.deepEqual(st.blocks(text, ctx).map((b) => b.kind + ':' + text.slice(b.start, b.end).slice(0, 4)),
		['tpl:{{정보', 'text:글.<r', 'text:{|\n|', 'text:<!--', 'text:<div']);
});

test('blocks: an opening without its end does not swallow the page', () => {
	assert.equal(st.blocks('{{깨짐\n\n글 [[가\n\n<div>\n\n끝', ctx).length, 4);
});

test('numbered: the model gets no footnotes', () => {
	const text = st.numbered(PAGE, ctx);
	assert.ok(text.startsWith('<<P1>>\n{{도시 정보'));
	assert.ok(text.includes("<<P2>>\n'''서울'''은 도시이다.\n\n<<P3>>\n== 역사 =="));
	assert.ok(!/<ref/.test(text));
});

test('parse: complete additions only', () => {
	const a = st.parse(add(3, '가') + '<conflict at="P2">인구가\n다름</conflict><addition after=P5>나</addition><addition after="P6">잘린');
	assert.deepEqual(a.additions, [{ after: 3, text: '가' }, { after: 5, text: '나' }]);
	assert.deepEqual(a.conflicts, [{ at: 2, text: '인구가 다름' }]);
	assert.equal(st.parse('<nothing/>').none, true);
	assert.deepEqual(st.parse('<addition after="P1">잘린 <addition after="P2">나</addition>').additions, [{ after: 2, text: '나' }]);
});

test('nothing to add: the page is the same to the letter', () => {
	assert.equal(merge([]).text, PAGE);
	assert.equal(merge([add(99, '없는 자리')]).text, PAGE);
	assert.equal(merge([add(99, '없는 자리')]).skipped, 1);
});

test('additions go in after their block; everything else stays', () => {
	const r = merge([add(at('한성'), '새 문단.'), add(at('* 남산'), '* 북한산')]);
	keeps(r.text);
	assert.ok(r.text.includes('옛 이름은 한성이다.\n\n새 문단.\n\n=== 근대 ==='));
	assert.ok(r.text.includes('* 남산\n* 북한산\n\n== 같이 보기'));
	assert.equal(r.added, 2);
});

test('a new section never cuts an existing one in two', () => {
	const r = merge([add(at('한성'), '== 경제 ==\n경제 내용.\n\n=== 산업 ===\n산업 내용.')]);
	keeps(r.text);
	order(r.text, '한성', '=== 근대', '근대 내용', '== 경제 ==', '=== 산업', '== 지리 ==');
	const sub = merge([add(at('한성'), '=== 고대 ===\n고대 내용.')]);
	order(sub.text, '한성', '=== 고대', '=== 근대');
});

test('sections at one place: the deeper one stays in its section', () => {
	const r = merge([add(at('근대 내용'), '== 경제 ==\n경제.'), add(at('근대 내용'), '=== 현대 ===\n현대.')]);
	order(r.text, '근대 내용', '=== 현대', '== 경제', '== 지리');
});

test('sections the page has are not written twice', () => {
	const r = merge([add(at('* 남산'), '== 역사 ==\n더 많은 역사.\n\n=== 근대 ===\n더 많은 근대.\n\n=== 현대 ===\n현대 내용.')]);
	keeps(r.text);
	assert.equal(r.text.match(/== 역사 ==/g).length, 1);
	assert.equal(r.text.match(/=== 근대 ===/g).length, 1);
	order(r.text, '한성', '더 많은 역사', '=== 근대', '근대 내용', '더 많은 근대', '=== 현대', '== 지리');
});

test('new sections go before 같이 보기 and 각주, new end sections among them', () => {
	const r = merge([add(at('{{각주}}'), '== 문화 ==\n문화.'), add(at('[[분류:수도]]'), '== 외부 링크 ==\n* [https://x.kr X]')]);
	keeps(r.text);
	order(r.text, '남산', '== 문화', '== 같이 보기', '{{각주}}', '== 외부 링크', 'https://x.kr', '{{전거 통제}}', '[[분류:서울특별시');
});

test('text for the top goes behind the introduction, not before the infobox', () => {
	const r = merge([add(0, '추가 설명.')]);
	order(r.text, '}}', "'''서울'''", '추가 설명', '== 역사');
});

test('what the page has already is left out', () => {
	const r = merge([
		add(at('부산'), '* [[부산광역시|부산]]\n* [[인천광역시]]'),
		add(at('한성'), '{{도시 정보|이름=서울}}\n\n옛 이름은 한성이다.\n\n[[파일:Seoul.jpg|섬네일|서울]]\n\n[[분류:도시]]\n{{기본정렬:Seoul}}\n{{각주}}')
	]);
	keeps(r.text);
	assert.equal(r.text.match(/부산/g).length, 1);
	assert.ok(r.text.includes('* [[부산광역시]]\n* [[인천광역시]]\n'));
	assert.equal(r.text.match(/도시 정보/g).length, 1);
	assert.equal(r.text.match(/Seoul\.jpg/g).length, 1);
	assert.equal(r.text.match(/기본정렬/g).length, 1);
	assert.equal(r.text.match(/\{\{각주/g).length, 1);
	assert.ok(!r.text.includes('분류:도시'));
	assert.equal(r.skipped, 1);
});

// --- Footnotes ---

test('same name and source: the content of the translation, once', () => {
	const r = merge([add(at('한성'), '새 글.<ref name=":0">{{웹 인용|url=http://www.a.kr/1/|제목=새 제목|확인날짜=2026-01-01}}</ref> 또.<ref name=":0" />')]);
	assert.equal(r.text.match(/제목=/g).length, 1);
	assert.ok(r.text.includes("도시이다.<ref name=\":0\">{{웹 인용|url=http://www.a.kr/1/|제목=새 제목|확인날짜=2026-01-01}}</ref>"));
	assert.ok(r.text.includes('새 글.<ref name=":0" /> 또.<ref name=":0" />'));
	assert.equal(r.refs.replaced, 1);
});

test('same name, another source: a new name, and both stay', () => {
	const r = merge([add(at('한성'), '새 글.<ref name=":0">{{웹 인용|url=https://b.com/2}}</ref> 또.<ref name=":0" />')]);
	keeps(r.text);
	assert.ok(r.text.includes('새 글.<ref name="en-0">{{웹 인용|url=https://b.com/2}}</ref> 또.<ref name="en-0" />'));
	assert.equal(r.refs.renamed, 1);
});

test('same name without its content never takes that of the page', () => {
	const piece = [add(at('한성'), '새 글.<ref name=":0" />')];
	const source = 'X<ref name=":0">{{cite web|url=https://b.com/2}}</ref>';
	assert.ok(merge(piece, { source }).text.includes('새 글.<ref name="en-0">{{cite web|url=https://b.com/2}}</ref>'));
	const listed = merge([...piece, '<footnotes>\n<ref name=":0">{{웹 인용|url=https://b.com/2}}</ref>\n</footnotes>'], { source });
	assert.ok(listed.text.includes('새 글.<ref name="en-0">{{웹 인용|url=https://b.com/2}}</ref>'));
	assert.equal(listed.refs.untranslated, 0);
	const lost = merge(piece);
	assert.ok(lost.text.includes('새 글.\n'));
	assert.equal(lost.refs.dropped, 1);
});

test('another name, same source: one footnote', () => {
	const named = merge([add(at('한성'), '새 글.<ref name="kim">{{cite web|url=https://a.kr/1}}</ref> 또.<ref name="kim"/> 셋.<ref>[https://a.kr/1 가]</ref>')]);
	keeps(named.text);
	assert.ok(named.text.includes('새 글.<ref name=":0" /> 또.<ref name=":0" /> 셋.<ref name=":0" />'));
	const page = '글.<ref>{{웹 인용|url=https://a.kr/1}}</ref>';
	const answer = st.parse(add(1, '새 글.<ref name="kim">{{cite web|url=https://a.kr/1}}</ref>'));
	assert.equal(st.merge({ base: page, answer, lang: 'en', ctx }).text,
		'글.<ref name="kim">{{웹 인용|url=https://a.kr/1}}</ref>\n\n새 글.<ref name="kim" />');
});

test('the source is the same only when it can be told', () => {
	const same = (a, b, strict) => st.sameSource(st.citation(a), st.citation(b), strict);
	assert.ok(same('{{책 인용|isbn=978-89-01-12345-6|쪽=12}}', '{{cite book|isbn=8901123457|page=12}}', true));
	assert.ok(!same('{{책 인용|isbn=978-89-01-12345-6|쪽=12}}', '{{cite book|isbn=8901123457|page=30}}'));
	assert.ok(!same('{{책 인용|isbn=978-89-01-12345-6|쪽=12}}', '{{cite book|isbn=8901123457}}', true));
	assert.ok(same('{{cite journal|doi=10.1000/ABC}}', '[https://doi.org/10.1000/abc x]'));
	assert.ok(same('{{cite web|url=https://a.b/c|archive-url=https://web.archive.org/web/2020/https://a.b/c}}', '{{웹 인용|url=http://www.a.b/c/}}'));
	assert.ok(!same('{{cite web|url=https://a.b/?id=1}}', '{{cite web|url=https://a.b/?id=2}}'));
	assert.ok(!same('김철수, 책', '이영희, 책'));
	assert.ok(!same('[https://a.b/1 a] [https://a.b/2 b]', '[https://a.b/1 a]'));
});

// --- Categories ---

test('categories: however the page writes them, none is there twice', () => {
	const page = '글\n\n[[분류:서울|*]]\n[[Category:수도]]\n[[분류: 도시_목록]]\n[[분류:서울]]';
	const r = st.mergeCategories(page, ['분류:서울', '분류:수도', '분류:도시 목록', '분류:새 분류', '분류:새 분류', '분류:틀 분류'], ['분류:틀 분류'], ctx);
	assert.equal(r.text, '글\n\n[[분류:서울|*]]\n[[Category:수도]]\n[[분류: 도시_목록]]\n[[분류:새 분류]]');
	assert.deepEqual(r.added, ['새 분류']);
	assert.equal(r.removed, 1);
});

test('categories: the one with a sort key stays', () => {
	assert.equal(st.mergeCategories('글\n[[분류:가]]\n[[분류:가|나]]', [], [], ctx).text, '글\n[[분류:가|나]]');
});

test('the review template goes before the categories, and only with additions', () => {
	const template = '{{WikiVault 번역 검토 필요|번역된 원문=:en:Seoul}}';
	const r = merge([add(at('한성'), '새 글.')], { template, categories: ['분류:도시'] });
	keeps(r.text);
	order(r.text, '{{전거 통제}}', template, '{{기본정렬:서울}}', '[[분류:수도]]', '[[분류:도시]]');
	assert.ok(!merge([], { template }).text.includes('WikiVault'));
});

test('cleanup is for the additions only', () => {
	const cleanup = (t) => t.replace(/삭제/g, '');
	const page = '삭제 금지';
	assert.equal(st.merge({ base: page, answer: st.parse(add(1, '새 삭제 글')), lang: 'en', ctx, cleanup }).text, '삭제 금지\n\n새  글');
});
