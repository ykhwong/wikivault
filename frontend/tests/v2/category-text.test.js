// Tests for frontend/v2/29-category-text.js:
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
['25-title-path.js', '29-category-text.js'].forEach((file) => {
	new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2', file), 'utf8'))(WV);
});
const ct = WV.categoryText;
const siteinfo = (wiki) => {
	const json = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', wiki + '-siteinfo.json'), 'utf8'));
	return json.query || json;
};
const UNCAT = /\{\{\s*(?:분류[\s_]*필요|[Uu]ncategorized)\s*(?:\|[^{}]*)?\}\}/;
const ko = ct.context(WV.titlePath.tableFromSiteinfo(siteinfo('kowiki')), UNCAT);
const en = ct.context(WV.titlePath.tableFromSiteinfo(siteinfo('enwiki')));

const names = (text, ctx = ko) => ct.links(text, ctx).map((l) => l.name);
const remove = (name) => ({ from: name, to: null });
const add = (name, key = '', hidden = false) => ({ from: null, to: name, key, hidden });
const rename = (from, to, key = '') => ({ from, to, key });
const apply = (text, ...changes) => ct.apply(text, changes, ko);

test('context: the local name and the canonical one', () => {
	assert.equal(ko.ns, '분류');
	assert.ok(ko.names.includes('분류') && ko.names.includes('category'));
	assert.equal(en.ns, 'Category');
});

test('finds category links, whatever their spelling, with their keys', () => {
	const text = '[[분류:한국의 산]]\n[[ category : iPhone_모델 | 가 나]]\n[[분류:서울| ]]\n[[CATEGORY:R&amp;B|{{PAGENAME}}]]';
	assert.deepEqual(ct.links(text, ko).map((l) => [l.name, l.key]), [
		['한국의 산', ''], ['IPhone 모델', ' 가 나'], ['서울', ' '], ['R&B', '{{PAGENAME}}']
	]);
	ct.links(text, ko).forEach((l) => assert.match(text.slice(l.start, l.end), /^\[\[.*\]\]$/));
});

test('leaves out what is no category of the page', () => {
	assert.deepEqual(names('[[:분류:A]] [[분류]] [[파일:B.jpg|분류:C]] [[분류:{{X}}]]'), []);
	assert.deepEqual(names('<!-- [[분류:A]] --><nowiki>[[분류:B]]</nowiki><pre>[[분류:C]]</pre><includeonly>[[분류:D]]</includeonly>[[분류:E]]'), ['E']);
	assert.deepEqual(names('<nowiki />[[분류:A]]<nowiki/>[[분류:B]]'), ['A', 'B']);
	assert.deepEqual(names('[[분류:A]] <!-- never closed [[분류:B]]'), ['A']);
});

test('cleanName and parseInput', () => {
	assert.equal(ct.cleanName(' 분류: 한국의_산 ', ko), '한국의 산');
	assert.equal(ct.cleanName('category:mountains', ko), 'Mountains');
	assert.equal(ct.cleanName('ßeta', ko), 'ßeta');
	assert.equal(ct.cleanName('스타워즈: 에피소드', ko), '스타워즈: 에피소드');
	assert.deepEqual(ct.parseInput('서울| ', ko), { name: '서울', key: ' ' });
	assert.deepEqual(ct.parseInput('서울', ko), { name: '서울', key: '' });
	assert.equal(ct.inputProblem({ name: '서울', key: ' ' }), null);
	assert.ok(ct.inputProblem({ name: 'A]]', key: '' }));
	assert.ok(ct.inputProblem({ name: 'A', key: 'x]]' }));
});

test('removes a category with its line', () => {
	assert.equal(apply('본문\n\n[[분류:A]]\n[[분류:B]]\n[[분류:C]]', remove('B')).text, '본문\n\n[[분류:A]]\n[[분류:C]]');
	assert.equal(apply('본문\n\n[[분류:A]]\n[[분류:B]]', remove('B')).text, '본문\n\n[[분류:A]]');
	assert.equal(apply('[[분류:A]]\n본문', remove('A')).text, '본문');
	assert.equal(apply('[[분류:A]]', remove('A')).text, '');
	assert.equal(apply('본문\n\n[[분류:A]]\n\n[[en:X]]', remove('A')).text, '본문\n\n[[en:X]]');
});

test('removes a category between others on one line', () => {
	assert.equal(apply('[[분류:A]] [[분류:B]] [[분류:C]]', remove('B')).text, '[[분류:A]] [[분류:C]]');
	assert.equal(apply('[[분류:A]] [[분류:B]]', remove('B')).text, '[[분류:A]]');
	assert.equal(apply('[[분류:A]] [[분류:B]]', remove('A')).text, '[[분류:B]]');
	assert.equal(apply('[[분류:A]][[분류:B]][[분류:C]]', remove('B')).text, '[[분류:A]][[분류:C]]');
	assert.equal(apply('끝.[[분류:A]]\n다음', remove('A')).text, '끝.\n다음');
});

test('removes every copy of it, but none in comments', () => {
	assert.equal(apply('[[분류:A]]\n<!-- [[분류:A]] -->\n[[Category:a|x]]\n[[분류:B]]', remove('A')).text, '<!-- [[분류:A]] -->\n[[분류:B]]');
});

test('changes a category in its place', () => {
	assert.equal(apply('[[분류:A|k]]\n[[Category:B]]\n[[분류:C]]', rename('B', '새 분류', '키')).text, '[[분류:A|k]]\n[[분류:새 분류|키]]\n[[분류:C]]');
	assert.equal(apply('[[분류:A|k]]', rename('A', 'A', '')).text, '[[분류:A]]');
	assert.equal(apply('[[분류:A]]\n[[분류:B]]\n[[분류:A]]', rename('A', 'C')).text, '[[분류:C]]\n[[분류:B]]');
	// "$&" is plain text
	assert.equal(apply('[[분류:A]]', rename('A', 'US$&', '$1')).text, '[[분류:US$&|$1]]');
});

test('adds after the last category', () => {
	assert.equal(apply('본문\n\n[[분류:A]]\n', add('B', ' ')).text, '본문\n\n[[분류:A]]\n[[분류:B| ]]\n');
	assert.equal(apply('[[분류:A]] <!-- 확인 -->\n{{틀}}', add('B')).text, '[[분류:A]] <!-- 확인 -->\n[[분류:B]]\n{{틀}}');
	assert.equal(apply('[[분류:A]]</noinclude>', add('B')).text, '[[분류:A]]\n[[분류:B]]\n</noinclude>');
	assert.equal(apply('[[분류:A]]\n<!-- [[분류:Z]] -->', add('B')).text, '[[분류:A]]\n[[분류:B]]\n<!-- [[분류:Z]] -->');
});

test('adds to a page without categories: at the end, before interlanguage links', () => {
	assert.equal(apply('본문\n', add('A')).text, '본문\n\n[[분류:A]]');
	assert.equal(apply('', add('A')).text, '[[분류:A]]');
	assert.equal(apply('본문\n\n[[en:X]]\n[[zh-yue:Y]]', add('A')).text, '본문\n\n[[분류:A]]\n\n[[en:X]]\n[[zh-yue:Y]]');
	assert.equal(ct.apply('Text', [add('A')], en).text, 'Text\n\n[[Category:A]]');
});

test('says what cannot be done, and changes nothing then', () => {
	assert.deepEqual(apply('[[분류:A]]', remove('B')), { error: 'missing', name: 'B' });
	assert.deepEqual(apply('[[분류:A]]', add('A')), { error: 'exists', name: 'A' });
	assert.deepEqual(apply('[[분류:A]]\n[[분류:B]]', rename('A', 'B')), { error: 'exists', name: 'B' });
});

test('several changes at once, in an order that works', () => {
	const text = '[[분류:A]]\n[[분류:B]]\n[[분류:C]]';
	assert.equal(apply(text, rename('A', 'B'), rename('B', 'D'), remove('C'), add('E')).text, '[[분류:B]]\n[[분류:D]]\n[[분류:E]]');
	assert.equal(apply(text, rename('A', 'C'), remove('C')).text, '[[분류:C]]\n[[분류:B]]');
	assert.equal(apply(text, remove('A'), remove('B'), remove('C'), add('E')).text, '[[분류:E]]');
});

test('{{분류 필요}} goes when a visible category is added', () => {
	assert.deepEqual(apply('{{분류 필요|날짜=2026-12-24}}\n본문', add('A')), { text: '본문\n\n[[분류:A]]', uncat: true });
	assert.equal(apply('{{분류 필요}}\n본문', add('A', '', true)).uncat, false);
	assert.equal(apply('<nowiki>{{분류 필요}}</nowiki>', add('A')).uncat, false);
	assert.equal(apply('{{분류 필요}}\n[[분류:A]]', remove('A')).uncat, false);
});

test('edit summaries', () => {
	const k = { korean: true };
	assert.equal(ct.summary([add('A')], ko, k), '[[분류:A]] 추가함');
	assert.equal(ct.summary([remove('A')], ko, k), '[[분류:A]] 삭제함');
	assert.equal(ct.summary([rename('A', 'B')], ko, k), '[[분류:A]] 삭제함, [[분류:B]] 추가함');
	assert.equal(ct.summary([rename('A', 'A', 'k')], ko, k), '[[분류:A]]의 정렬 키를 바꿈: "k"');
	assert.equal(ct.summary([add('A')], ko, { korean: true, uncat: true }), '[[분류:A]] 추가함, {{분류 필요}} 제거함');
	assert.equal(ct.summary([remove('A'), add('B'), rename('C', 'D')], ko, k), '−[[분류:A]], +[[분류:B]], ±[[분류:C]]→[[분류:D]]');
	assert.equal(ct.summary([add('B')], en), '+[[Category:B]]');
	const many = Array.from({ length: 60 }, (_, i) => add('긴 분류 이름 ' + i));
	assert.equal(ct.summary(many, ko, k), '+ 60개의 분류');
});
