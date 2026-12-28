// Tests for the move form (frontend/v2/56-special-move.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = { CONST: { WIKIS: { enwiki: { label: '영어 위키백과' } } } };
['20-uri.js', '56-special.js', '56-special-move.js'].forEach((file) => {
	new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2', file), 'utf8'))(WV);
});
WV.special.loaded.enwiki = {
	prefix: 'Special',
	byAlias: { movepage: 'Movepage', editpage: 'EditPage', log: 'Log' },
	local: { Movepage: 'MovePage' }
};
WV.isSpecialTitle = (title) => /^Special:/.test(title);
const request = (title) => WV.specialMove.request(WV.special.split('enwiki', title), title);

test('the page to move, from the address of the tab', () => {
	assert.deepEqual(request('Special:MovePage/Computer'), { title: 'Computer', newTitle: 'Computer', reason: '' });
	assert.equal(request('Special:MovePage/User:A_B/C/D').title, 'User:A B/C/D');
	assert.equal(request('Special:MovePage'), null);
	assert.equal(request('Special:Log/Computer'), null);
});

test("a title with '?' is not cut short, which would move another page", () => {
	const uri = WV.special.uri('enwiki', 'Movepage', '', { wpOldTitle: 'Who? A&B/C' });
	assert.equal(request(WV.uri.parse(uri).title).title, 'Who? A&B/C');
	assert.equal(request('Special:MovePage/Who?').title, 'Who?');
	assert.equal(request('Special:MovePage/Who?/B').title, 'Who?/B');
});

test('links may fill in the form', () => {
	assert.deepEqual(request('Special:MovePage/Draft:A?wpNewTitle=A_B&wpReason=Per+talk'),
		{ title: 'Draft:A', newTitle: 'A B', reason: 'Per talk' });
	assert.equal(request('Special:MovePage?wpNewTitle=A/B'), null);
});

test('특수:문서편집 still names its page', () => {
	const edit = (title) => WV.special.editTarget('enwiki', WV.special.split('enwiki', title), title);
	assert.equal(edit('Special:EditPage/Who?'), 'Who?');
	assert.equal(edit('Special:EditPage/A_B/C?action=edit'), 'A B/C');
	assert.equal(edit('Special:EditPage'), null);
});

test('new titles', () => {
	const { problem } = WV.specialMove;
	assert.equal(problem('A', 'User:B/누구?'), null);
	['', 'A', 'B#C', 'B|C', '[B]'].forEach((title) => assert.ok(problem('A', title), title));
});

test('the summary: a preset, typed text, or both', () => {
	const { reason } = WV.specialMove;
	assert.equal(reason('[[백:이동 요청|이동 요청]]에 따름', ' 토론 참고 '), '[[백:이동 요청|이동 요청]]에 따름: 토론 참고');
	assert.equal(reason('', '오타'), '오타');
	assert.equal(reason('오타', ''), '오타');
	assert.equal(reason(null, ' '), '');
});

test('subpages left behind', () => {
	const { subpagesFailed } = WV.specialMove;
	assert.equal(subpagesFailed({}), false);
	assert.equal(subpagesFailed({ subpages: [{ from: 'A/1', to: 'B/1' }], 'subpages-talk': [] }), false);
	assert.equal(subpagesFailed({ subpages: [{ from: 'A/1', to: 'B/1' }, { from: 'A/2', errors: [] }] }), true);
	assert.equal(subpagesFailed({ 'subpages-talk': { errors: [] } }), true);
});
