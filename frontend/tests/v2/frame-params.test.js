// Tests for the address parameters of framed pages (WV.CONST.FRAME_PARAMS): every frame
// gets them, no address used outside of a frame does (frontend/v2/54-*.js, 55-*.js, 56-special.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const V2 = path.join(__dirname, '../../v2');
const read = (f) => fs.readFileSync(path.join(V2, f), 'utf8');
const query = (url) => new URL(url, 'https://ko.wikipedia.org').searchParams;

const mw = {
	user: { getName: () => null },
	util: {
		wikiScript: () => '/w/index.php',
		wikiUrlencode: (title) => encodeURIComponent(title),
		getUrl: (title, params) => '/w/index.php?' + new URLSearchParams({ title, ...params })
	}
};
const location = { href: 'https://ko.wikipedia.org/wiki/특수:빈문서/WikiVault', host: 'ko.wikipedia.org' };
const WV = new Function('mw', 'location', [
	read('00-constants.js'),
	'WV.wiki = { host: (wiki) => WV.CONST.WIKIS[wiki].host };',
	...['54-frame-editor.js', '54-visual-frame.js', '54-visual-hosted.js', '55-new-topic.js', '55-reply.js', '56-special.js'].map(read),
	'return WV;'
].join('\n;\n'))(mw, location);

const made = (type, fields) => Object.assign(Object.create(type.prototype), fields);

function assertFramed(url) {
	assert.equal(query(url).get('useskin'), 'vector-2022');
	assert.equal(query(url).get('useformat'), 'desktop');
}

test('every frame asks for the hidden skin and for the desktop pages', () => {
	const options = { title: '서울' };
	assertFramed(made(WV.FrameEditor, { options }).url('visual'));
	assertFramed(made(WV.HostedVisualFrame, { wiki: 'enwiki' }).url());
	assertFramed(made(WV.ReplyFrame, { options }).url());
	assertFramed(made(WV.NewTopicFrame, { topic: { wiki: 'kowiki', title: '토론:서울', query: new URLSearchParams() } }).url());
	assertFramed(WV.SpecialFrame.url({ real: 'Search', base: '특수:검색', sub: '', query: 'search=서울&useformat=mobile' }));
});

test('the editor of a frame is still the one asked for', () => {
	const frame = made(WV.FrameEditor, { options: { title: '서울' } });
	assert.equal(query(frame.url('visual')).get('veaction'), 'edit');
	assert.equal(query(frame.url('source')).get('veaction'), 'editsource');
});

test('addresses for outside of a frame go without the parameters', () => {
	const url = WV.special.url('kowiki', { base: '특수:검색', query: 'search=a&useskin=vector-2022&useformat=desktop' });
	assert.equal(new URL(url).search, '?search=a');
	assert.equal(new URL(WV.special.withoutFrameParams('/w/index.php?title=A&useskin=vector-2022&useformat=desktop&offset=20')).search, '?title=A&offset=20');
	const plain = 'https://example.org/?q=a%20b&x';
	assert.equal(WV.special.withoutFrameParams(plain), plain);
});
