// Tests for global user pages (frontend/v2/52-global-user.js, read() in 26-spaces.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

/** answer(params): what the API of the page's wiki, or Meta's, says; throws { code } for an error */
function setup(answer) {
	const calls = [];
	const get = (site) => ({
		get: async (params) => {
			calls.push({ site, params });
			return answer(params);
		}
	});
	const WV = {
		CONST: { WIKIS: { kowiki: { lang: 'ko' } } },
		uri: { wiki: (wiki, title) => 'wiki://' + wiki + '/' + title, parse: (uri) => ({ scheme: 'wiki', wiki: 'kowiki', title: uri.slice(14) }) },
		wiki: { exists: () => true, api: () => get('kowiki'), call: (p) => p }
	};
	const mw = {
		ForeignApi: function (url, options) { return Object.assign(this, get(url), { options }); },
		html: { escape: (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;') },
		util: { wikiUrlencode: (s) => encodeURIComponent(s.replace(/ /g, '_')).replace(/%3A/g, ':') }
	};
	for (const file of ['26-spaces.js', '52-global-user.js']) {
		new Function('WV', 'mw', fs.readFileSync(path.join(__dirname, '../../v2', file), 'utf8'))(WV, mw);
	}
	return { WV, calls };
}

const readOf = async (page) => {
	const { WV } = setup(() => ({ query: { pages: [page] } }));
	return new WV.WikiSpace('kowiki').read('wiki://kowiki/' + page.title);
};

test('read: only a user page that is missing but known is a global one', async () => {
	const title = '사용자:A';
	const revisions = [{ revid: 1, timestamp: 't', slots: { main: { content: '' } } }];
	assert.equal((await readOf({ ns: 2, title, missing: true, known: true })).globalUser, true);
	assert.equal((await readOf({ ns: 2, title, missing: true })).globalUser, false);
	// Empty, but there: shown empty
	const blank = await readOf({ ns: 2, title, revisions });
	assert.deepEqual([blank.exists, blank.globalUser, blank.text], [true, false, '']);
	// A file on Commons is "known" too
	assert.equal((await readOf({ ns: 6, title: '파일:A.jpg', missing: true, known: true })).globalUser, false);
});

test('parse: Meta is asked for User:…, the title stays the wiki\'s', async () => {
	const { WV, calls } = setup(() => ({ parse: { text: '<p>hi</p>', modulestyles: ['x'] } }));
	const result = await WV.globalUser.parse('kowiki', '사용자:A & B');
	assert.equal(calls[0].site, 'https://meta.wikimedia.org/w/api.php');
	assert.equal(calls[0].params.page, 'User:A & B');
	assert.equal(calls[0].params.uselang, 'ko');
	assert.deepEqual(result, { title: '사용자:A & B', displayTitle: '사용자:A &amp; B', html: '<p>hi</p>', revid: null, moduleStyles: ['x'] });
	assert.equal(WV.globalUser.url('사용자:A B?'), 'https://meta.wikimedia.org/wiki/User:A_B%3F');
});

test('parse: gone from Meta is null, other errors are thrown', async () => {
	const failing = (code) => setup(() => { throw Object.assign(new Error(code), { code }); }).WV.globalUser.parse('kowiki', '사용자:A');
	assert.equal(await failing('missingtitle'), null);
	await assert.rejects(failing('http'), /http/);
});
