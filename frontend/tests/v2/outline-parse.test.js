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
