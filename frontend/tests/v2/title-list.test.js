// Tests for 제목 목록 (frontend/v2/56-title-list.js):
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function setup(answers) {
	const calls = [];
	const WV = {
		wiki: {
			api: () => ({ get: async (params) => { calls.push(params); return answers(params); } }),
			call: (p) => p
		}
	};
	const location = { href: 'https://ko.wikipedia.org/wiki/특수:빈문서/WikiVault' };
	new Function('WV', 'location', fs.readFileSync(path.join(__dirname, '../../v2/56-title-list.js'), 'utf8'))(WV, location);
	return { WV, calls, tl: WV.titleList };
}

const signal = { aborted: false };
const link = (title, ...classes) => ({ classList: { contains: (c) => classes.includes(c) }, getAttribute: () => title });

test('the titles as they are, each once, without sister projects', () => {
	const { tl } = setup();
	const root = { querySelectorAll: () => [link('AT&T'), link('가 "나"'), link('AT&T'), link('b:책', 'extiw'), link(null)] };
	assert.deepEqual(tl.fromPage(root), ['AT&T', '가 "나"']);
});

test('the same search, 5,000 at a time: its conditions stay', () => {
	const { tl } = setup();
	const url = new URL(tl.pageUrl('https://ko.wikipedia.org/w/index.php?title=특수:검색&search=A%26B&ns0=1&ns4=1&sort=x&limit=20&offset=40&go=보기', 5000));
	assert.equal(url.searchParams.get('search'), 'A&B');
	assert.equal(url.searchParams.get('ns4'), '1');
	assert.equal(url.searchParams.get('sort'), 'x');
	assert.equal(url.searchParams.get('limit'), '5000');
	assert.equal(url.searchParams.get('offset'), '5000');
	assert.equal(url.searchParams.get('fulltext'), '1');
	assert.equal(url.searchParams.has('go'), false);
});

test('v2 search: as many per request as allowed, up to 10,000', async () => {
	const { tl, calls } = setup(({ sroffset }) => ({
		query: { search: [{ title: 'T' + sroffset }, { title: 'same' }] },
		continue: { sroffset: sroffset + 5000 }
	}));
	const progress = [];
	const titles = await tl.apiSource('kowiki', '학교', { titles: [], total: 94225, more: true })
		.all((t) => progress.push(t.length), signal);
	assert.deepEqual(calls.map((c) => [c.srlimit, c.sroffset]), [['max', 0], ['max', 5000]]);
	assert.deepEqual(titles, ['T0', 'same', 'T5000']);
	assert.deepEqual(progress, [2, 3]);
});

test('ends with the last results; an error keeps the titles so far', async () => {
	const { tl, calls } = setup(() => ({ query: { search: [{ title: 'A' }] } }));
	assert.deepEqual(await tl.apiSource('kowiki', 'a', {}).all(() => {}, signal), ['A']);
	assert.equal(calls.length, 1);

	const broken = setup(({ sroffset }) => {
		if (sroffset) throw new Error('boom');
		return { query: { search: [{ title: 'A' }] }, continue: { sroffset: 500 } };
	});
	await assert.rejects(broken.tl.apiSource('kowiki', 'a', {}).all(() => {}, signal),
		(e) => e.message === 'boom' && e.titles.length === 1);
});
