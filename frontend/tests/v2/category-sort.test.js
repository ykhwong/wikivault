// Tests for frontend/v2/29-category-sort.js:
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2/29-category-sort.js'), 'utf8'))(WV);
const cs = WV.categorySort;

test('Hangul syllables are listed under their first consonant (kowiki, uppercase)', () => {
	assert.equal(cs.firstLetter('대한민국의 시집', '', 'uppercase'), 'ㄷ');
	assert.equal(cs.firstLetter('시집', '', 'uppercase'), 'ㅅ');
	assert.equal(cs.firstLetter('가나', '', 'uppercase'), 'ㄱ');
	assert.equal(cs.firstLetter('까치', '', 'uppercase'), 'ㄱ'); // tense consonants with the plain one
	assert.equal(cs.firstLetter('낗', '', 'uppercase'), 'ㄱ');
	assert.equal(cs.firstLetter('나무', '', 'uppercase'), 'ㄴ');
	assert.equal(cs.firstLetter('힣', '', 'uppercase'), 'ㅎ');
	assert.equal(cs.firstLetter('하늘', '', 'uppercase'), 'ㅎ');
});

test('other characters: upper-cased first character (uppercase)', () => {
	assert.equal(cs.firstLetter('dongyi', '', 'uppercase'), 'D');
	assert.equal(cs.firstLetter('9m88', '', 'uppercase'), '9');
	assert.equal(cs.firstLetter('Ωmega', '', 'uppercase'), 'Ω');
	assert.equal(cs.firstLetter('éclair', '', 'uppercase'), 'É');
	assert.equal(cs.firstLetter('𝒜 math', '', 'uppercase'), '𝒜'); // astral code point kept whole
});

test('the sort key prefix wins over the title', () => {
	assert.equal(cs.firstLetter('대한민국에 관한 목록', '*', 'uppercase'), '*');
	assert.equal(cs.firstLetter('김기성', '기성', 'uppercase'), 'ㄱ');
	assert.equal(cs.firstLetter('Anything', ' ', 'uppercase'), ' ');
});

test('uca collations (approximated): accents dropped, digits as 0-9 with -u-kn', () => {
	assert.equal(cs.firstLetter('éclair', '', 'uca-default-u-kn'), 'E');
	assert.equal(cs.firstLetter('1990s', '', 'uca-default-u-kn'), '0-9');
	assert.equal(cs.firstLetter('1990s', '', 'uca-default'), '1');
	assert.equal(cs.firstLetter('apple', '', 'uca-default'), 'A');
});

test('groups: consecutive members under one heading', () => {
	const m = (text, prefix = '') => ({ title: text, text, prefix });
	const groups = cs.groups([m('A.Y'), m('AIKA'), m('BBT'), m('김기성'), m('까치'), m('나무')], 'uppercase');
	assert.deepEqual(groups.map((g) => g.letter + ':' + g.members.length), ['A:2', 'B:1', 'ㄱ:2', 'ㄴ:1']);
});

test('count lines as kowiki words them', () => {
	// all on one page, stored count agrees
	assert.equal(cs.countText('subcat', 19, 19, false, 200), '다음은 이 분류에 속하는 하위 분류 19개 가운데 19개입니다.');
	assert.equal(cs.countText('subcat', 1, 1, false, 200), '이 분류에는 하위 분류 1개만이 속해 있습니다.');
	// first of many pages
	assert.equal(cs.countText('page', 200, 2726, false, 200), '다음은 이 분류에 속하는 문서 2,726개 가운데 200개입니다.');
	// stored count off, everything listed: the number listed
	assert.equal(cs.countText('file', 5, 7, false, 200), '다음은 이 분류에 속하는 파일 5개 가운데 5개입니다.');
	assert.equal(cs.countText('page', 3, null, false, 200), '다음은 이 분류에 속하는 문서 3개 가운데 3개입니다.');
	// a later page with a stored count that is too small: the limited form
	assert.equal(cs.countText('page', 200, 150, true, 200), '이 분류에 문서 200개가 있습니다.');
	assert.equal(cs.countText('file', 40, 10, true, 200), '이 분류에 파일이 40개 있습니다.');
	assert.equal(cs.countText('subcat', 1, 0, true, 200), '이 분류에 하위 분류가 있습니다.');
	// a later page with a sensible count
	assert.equal(cs.countText('page', 126, 2726, true, 200), '다음은 이 분류에 속하는 문서 2,726개 가운데 126개입니다.');
});

test('CategoryTree counts', () => {
	assert.deepEqual(cs.treeCounts({ subcats: 164, pages: 11, files: 0 }),
		{ text: '(164 C, 11 P)', title: '하위 분류 164개, 문서 11개, 파일 0개를 포함하고 있습니다' });
	assert.equal(cs.treeCounts({ subcats: 2 }).text, '(2 C)');
	assert.equal(cs.treeCounts({}).text, '(비어 있음)');
	assert.equal(cs.treeCounts({ files: 3 }).text, '(3 F)');
});
