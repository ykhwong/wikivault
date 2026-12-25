// Tests for frontend/v2/28-outline-parse.js:
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2/28-outline-parse.js'), 'utf8'))(WV);
const op = WV.outlineParse;

const summary = (items) => items.map((i) => i.level + ':' + i.text + '@' + i.line);

test('headings with levels and lines', () => {
	const text = [
		'도입부',
		'== 역사 ==',
		'본문',
		'=== 근대 ===',
		'==== [[조선|조선 시대]] ====',
		"== '''현대''' ==  ",
		'===== 깊은 단계 ====='
	].join('\n');
	assert.deepEqual(summary(op.fromWikitext(text)), [
		'2:역사@2', '3:근대@4', '4:조선 시대@5', '2:현대@6', '5:깊은 단계@7'
	]);
});

test('unequal runs keep the extra = in the text', () => {
	assert.deepEqual(summary(op.fromWikitext('=== 가 ==')), ['2:= 가@1']);
});

test('not headings: comments, nowiki, pre, text after the closing =', () => {
	const text = [
		'<!--',
		'== 주석 안 ==',
		'-->',
		'<pre>',
		'== pre 안 ==',
		'</pre>',
		'<nowiki>== 한 줄 nowiki ==</nowiki>',
		'== 뒤에 글 == 있음',
		'== 진짜 == <!-- 주석 -->',
		'<syntaxhighlight lang="text">',
		'== 코드 ==',
		'</syntaxhighlight>',
		'== 끝 =='
	].join('\n');
	assert.deepEqual(summary(op.fromWikitext(text)), ['2:진짜@9', '2:끝@13']);
});

test('parents, chain and siblings (skipped levels too)', () => {
	const items = [2, 3, 4, 3, 2, 4, 3].map((level, i) => ({ level, text: String(i) }));
	assert.deepEqual(op.parents(items), [-1, 0, 1, 0, -1, 4, 4]);
	assert.deepEqual(op.chain(items, 2), [0, 1, 2]);
	assert.deepEqual(op.chain(items, 6), [4, 6]);
	assert.deepEqual(op.siblings(items, 1), [1, 3]);
	assert.deepEqual(op.siblings(items, 0), [0, 4]);
	assert.deepEqual(op.siblings(items, 5), [5, 6]);
	assert.deepEqual(op.siblings(items, -1), [0, 4]);
});

test('sectionText: a section with its subsections, up to the next one of its level', () => {
	const text = ['Lead', '== A ==', 'a', '=== A1 ===', 'a1', '== B ==', 'b', '', '[[Category:X]]'].join('\n');
	const items = op.fromWikitext(text);
	assert.equal(op.sectionText(text, items, 0), '== A ==\na\n=== A1 ===\na1\n');
	assert.equal(op.sectionText(text, items, 1), '=== A1 ===\na1\n');
	assert.equal(op.sectionText(text, items, 2), '== B ==\nb\n\n[[Category:X]]\n');
});

test('matchHeading: by level and text (repeats counted), else by position', () => {
	const wiki = [{ level: 2, text: 'History' }, { level: 3, text: 'Notes' }, { level: 2, text: 'Later' }, { level: 3, text: 'Notes' }];
	const shown = [{ level: 2, text: 'History' }, { level: 3, text: 'Notes' }, { level: 2, text: 'Later' }, { level: 3, text: 'Notes' }];
	assert.equal(op.matchHeading(wiki, shown, 3), 3);
	assert.equal(op.matchHeading(wiki, shown, 1), 1);
	// A template heading in the rendered page: the others still match by text
	const withTemplate = [{ level: 2, text: 'History' }, { level: 2, text: 'From a template' }, { level: 2, text: 'Later' }];
	assert.equal(op.matchHeading(wiki, withTemplate, 2), 2);
	assert.equal(op.matchHeading(wiki, withTemplate, 1), -1);
	// Text differs (markup in the heading) but the counts agree: same position
	assert.equal(op.matchHeading([{ level: 2, text: '{{lang|fr|Paris}}' }], [{ level: 2, text: 'Paris' }], 0), 0);
});

// --- Editing one section ---

const PAGE = [
	'도입부', '',
	'== 역사 ==', '역사 본문', '',
	'=== 근대 ===', '근대 본문', '', '',
	'== 문화 ==', '문화 본문', '',
	'== 같이 보기 ==', '* [[가]]', ''
].join('\n');

const split = (text, k) => op.splitSection(text, op.fromWikitext(text), k);

test('splitSection: with subsections, blank lines after it stay outside', () => {
	const s = split(PAGE, 0);
	assert.equal(s.number, 1);
	assert.equal(s.heading, '역사');
	assert.equal(s.text, '== 역사 ==\n역사 본문\n\n=== 근대 ===\n근대 본문');
	assert.equal(s.before, '도입부\n\n');
	assert.equal(s.after.slice(0, 6), '\n\n\n== ');
	op.fromWikitext(PAGE).forEach((item, k) => {
		const part = split(PAGE, k);
		assert.equal(part.before + part.text + part.after, PAGE);
		assert.equal(op.joinSection(part, part.text), PAGE); // untouched: nothing changes
	});
	assert.equal(split(PAGE, 3).after, '\n'); // the last one
});

test('joinSection: changed, and emptied', () => {
	const s = split(PAGE, 1);
	assert.equal(op.joinSection(s, '=== 근대 ===\n새 본문\n\n'), PAGE.replace('근대 본문', '새 본문'));
	assert.equal(op.joinSection(s, ''), PAGE.replace('=== 근대 ===\n근대 본문\n\n\n', ''));
});

test('resplitSection: follows changes of the section, and of the rest', () => {
	const s = split(PAGE, 1);
	const inside = op.resplitSection(s, PAGE.replace('=== 근대 ===\n근대 본문', '=== 근현대 ===\n고친 본문'));
	assert.equal(inside.heading, '근현대');
	assert.equal(inside.number, 2);
	assert.equal(inside.text, '=== 근현대 ===\n고친 본문');
	const outside = op.resplitSection(s, PAGE.replace('도입부', '== 새 섹션 ==\n도입부'));
	assert.equal(outside.number, 3);
	assert.equal(outside.text, s.text);
	// The heading was taken away, the text is still there
	const bare = op.resplitSection(s, PAGE.replace('=== 근대 ===\n', ''));
	assert.equal(bare.number, null);
	assert.equal(bare.text, '근대 본문');
	assert.equal(op.resplitSection(s, '도입부만 남음'), null);
});

test('splitLead: the lead as a section, there and back', () => {
	const s = op.splitLead(PAGE);
	assert.equal(s.number, 0);
	assert.equal(s.text, '도입부');
	assert.equal(s.before + s.text + s.after, PAGE);
	assert.equal(op.joinSection(s, s.text), PAGE); // untouched: nothing changes
	assert.equal(op.joinSection(s, '새 도입부\n'), PAGE.replace('도입부', '새 도입부'));

	// Changed, also with a heading written into it, and with the rest changed
	const changed = op.resplitSection(s, PAGE.replace('도입부', '고친 도입부\n== 새 섹션 =='));
	assert.equal(changed.number, 0);
	assert.equal(changed.text, '고친 도입부\n== 새 섹션 ==');
	const outside = op.resplitSection(s, PAGE.replace('문화 본문', '고친 본문'));
	assert.equal(outside.text, '도입부');
	assert.ok(outside.after.includes('고친 본문'));

	// Emptied, then written again
	const without = op.joinSection(s, '');
	assert.equal(without, PAGE.slice(PAGE.indexOf('== 역사')));
	const empty = op.resplitSection(s, without);
	assert.equal(empty.text, '');
	assert.equal(op.joinSection(empty, '도입부'), PAGE);
	assert.equal(op.joinSection(empty, ''), without);
});

test('findNumbered: the number decides, the name for sections shown in other pages', () => {
	const items = op.fromWikitext('== 가 ==\n== 나{{앵커|x}} ==\n=== 나 ===\n== 나 ==');
	assert.equal(op.findNumbered(items, { number: 2, level: 2, text: '나' }), 1);
	assert.equal(op.findNumbered(items, { number: 1, level: 2, text: '나', transcluded: true }), 3);
	assert.equal(op.findNumbered(items, { number: 3, level: 2, text: '나' }), 3); // level differs
	assert.equal(op.findNumbered(items, { number: 9, level: 2, text: '없음' }), -1);
});

test('leadText: what is before the first heading', () => {
	assert.equal(op.leadText('{{정보상자}}\n도입부\n\n== 역사 ==\n본문'), '{{정보상자}}\n도입부\n');
	assert.equal(op.leadText('<!--\n== 주석 ==\n-->\n도입부\n=== 가 ==='), '<!--\n== 주석 ==\n-->\n도입부\n');
	assert.equal(op.leadText('\n== 역사 ==\n본문'), '');
	assert.equal(op.leadText('제목 없는 문서'), '제목 없는 문서\n');
	assert.equal(op.leadText(''), '');
});
