// Tests for frontend/v2/29-ref-text.js:
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2/29-ref-text.js'), 'utf8'))(WV);
const fill = (part, page) => WV.refText.fill(part, page);

test('a footnote defined elsewhere gets its content, at its first use only', () => {
	const part = '가<ref name="a"/> 나<ref name=a /> 다';
	const page = part + '\n== 역사 ==\n라<ref name="a">{{cite web|title=A}}</ref>';
	assert.deepEqual(fill(part, page), { text: '가<ref name="a">{{cite web|title=A}}</ref> 나<ref name=a /> 다', count: 1 });
});

test('nothing to fill: the text is the same', () => {
	const part = '가<ref name="a">A</ref><ref name="a"/><ref>이름 없음</ref><ref name="b"/>';
	assert.deepEqual(fill(part, part), { text: part, count: 0 }); // b is defined nowhere
	// Used before its definition in the same part
	const later = '가<ref name="a"/> 나<ref name="a">A</ref>';
	assert.deepEqual(fill(later, later + '<ref name="a">B</ref>'), { text: later, count: 0 });
});

test('definitions in the list of references, also without their group', () => {
	assert.equal(fill('<ref name="a"/>', '{{reflist|refs=\n<ref name="a">A</ref>}}').text, '<ref name="a">A</ref>');
	assert.equal(
		fill('<ref group="주" name="a"/>', '<references group="주"><ref name="a">A</ref></references>').text,
		'<ref group="주" name="a">A</ref>'
	);
});

test('the same name in another group is another footnote', () => {
	const page = '<ref name="a" group="주">설명</ref><ref name="a">출처</ref>';
	assert.equal(fill('<ref name="a"/>', page).text, '<ref name="a">출처</ref>');
	assert.equal(fill('<ref name="a"/>', '<ref name="a" group="주">설명</ref>').count, 0);
});

test('comments and nowiki count neither as uses nor as definitions', () => {
	const hidden = '<!-- <ref name="a"/> --><nowiki><ref name="a"/></nowiki>';
	assert.deepEqual(fill(hidden, hidden + '<ref name="a">A</ref>'), { text: hidden, count: 0 });
	assert.equal(fill('<ref name="a"/>', '<!-- <ref name="a">옛</ref> --><ref name="a">새</ref>').text, '<ref name="a">새</ref>');
});

test('$ in a footnote stays as it is', () => {
	assert.equal(fill('<ref name="a"/>', '<ref name="a">$& $1</ref>').text, '<ref name="a">$& $1</ref>');
});
