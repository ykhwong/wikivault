// Tests for new topic links (frontend/v2/55-new-topic.js, uriFromUrl of 52-wiki-html.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {
	wiki: { host: (wiki) => wiki.replace(/wiki$/, '') + '.wikipedia.org', isHome: (wiki) => wiki === 'kowiki' },
	special: { uri: (wiki, real, sub) => 'wiki://' + wiki + '/Special:' + real + '/' + sub },
	isSpecialTitle: (title) => /^(Special|특수):/i.test(title),
	FrameEditor: class {}
};
['20-uri.js', '52-wiki-html.js', '55-new-topic.js'].forEach((file) => {
	new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2', file), 'utf8'))(WV);
});
const link = (title, rest, host = 'ko') =>
	'https://' + host + '.wikipedia.org/w/index.php?title=' + encodeURIComponent(title) + '&' + rest;
const uri = (url, wiki = 'kowiki') => WV.wikiHtml.uriFromUrl(url, wiki);

test('the button of 위키백과:사랑방 opens a new topic tab', () => {
	const u = uri(link('위키백과:사랑방/2026년_제52주', 'action=edit&section=new'));
	const p = WV.uri.parse(u);
	assert.equal(p.scheme, 'wv');
	const topic = WV.newTopic.parse(p.name);
	assert.equal(topic.wiki, 'kowiki');
	assert.equal(topic.title, '위키백과:사랑방/2026년 제52주');
	const url = new URL(WV.newTopic.url(topic, { veaction: 'editsource' }));
	assert.equal(url.host, 'ko.wikipedia.org');
	assert.deepEqual([...url.searchParams], [['title', topic.title], ['veaction', 'editsource'], ['section', 'new']]);
});

test('titles with ? & # and preload parameters survive', () => {
	const u = uri(link('토론:누구? A&B', 'action=edit&section=new&preload=' + encodeURIComponent('틀:가?나') +
		'&preloadparams%5B%5D=1&preloadparams%5B%5D=2'));
	const topic = WV.newTopic.parse(WV.uri.parse(u).name);
	assert.equal(topic.title, '토론:누구? A&B');
	assert.equal(topic.query.get('preload'), '틀:가?나');
	assert.deepEqual(new URL(WV.newTopic.url(topic, {})).searchParams.getAll('preloadparams[]'), ['1', '2']);
});

test('other links are handled as before', () => {
	assert.equal(uri(link('A', 'action=edit')), null);
	assert.equal(uri(link('A', 'action=edit&section=2')), null);
	assert.equal(uri(link('A', 'action=edit&section=new&nosummary=1')), null);
	assert.equal(uri(link('Talk:A', 'action=edit&section=new', 'en'), 'enwiki'), null);
	assert.equal(uri('https://ko.wikipedia.org/wiki/A_B'), 'wiki://kowiki/A B');
	assert.equal(uri(link('A', 'action=history')), 'wiki://kowiki/Special:History/A');
});

test('malformed tab URIs', () => {
	assert.equal(WV.newTopic.parse('newtopic/kowiki/%E0%A4%A'), null);
	assert.equal(WV.newTopic.parse('newtopic/kowiki/'), null);
	assert.equal(WV.newTopic.parse('welcome'), null);
});
