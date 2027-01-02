// Tests for how 링크 최근 바뀜 asks for the wiki's list and reads its rows (frontend/v2/57-linked-changes.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = { ChangesView: class {} };
new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2/57-linked-changes.js'), 'utf8'))(WV);
const C = WV.linkedChanges;

test('nothing in a title or a parameter can end the braces', () => {
	assert.equal(C.wikitext('대한민국', { days: '7', namespace: '0;1' }), '{{Special:Recentchangeslinked|target=대한민국|days=7|namespace=0;1}}');
	const text = C.wikitext('A}}{{B|limit=5', { tagfilter: '[[x]]<b>' });
	assert.equal(text.match(/[{}]/g).length, 4);
	assert.equal(text.match(/\|/g).length, 2);
});

test('tags are found by the classes the wiki makes of their names', () => {
	assert.equal(C.className('mw-undo'), 'mw-undo');
	assert.equal(C.className('OAuth CID: 1804'), 'OAuth_CID_1804');
	const tags = { 'OAuth CID: 1804': {}, wikieditor: {} };
	assert.deepEqual(C.tagsOf(['mw-line-even', 'mw-tag-wikieditor', 'mw-tag-marker-wikieditor', 'mw-tag-OAuth_CID_1804'], tags), ['wikieditor', 'OAuth CID: 1804']);
	assert.deepEqual(C.tagsOf(['mw-tag-unknown'], tags), ['unknown']);
});
