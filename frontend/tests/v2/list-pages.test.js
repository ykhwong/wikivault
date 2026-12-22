// Tests for WikiSpace.listPages in frontend/v2/26-spaces.js:
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// A wiki in miser mode: scans gaplimit titles, then drops the redirects
function setup(all) {
	const calls = [];
	const api = {
		async get(params) {
			calls.push(params);
			const start = params.gapcontinue ? all.findIndex((p) => p.title === params.gapcontinue) : 0;
			const end = start + params.gaplimit;
			const found = all.slice(start, end)
				.filter((p) => params.gapfilterredir === 'all' || !p.redirect);
			const res = { query: { pages: found.reverse() } }; // generators return no order
			if (!found.length) delete res.query;
			if (all[end]) res.continue = { continue: 'gapcontinue||', gapcontinue: all[end].title };
			return res;
		}
	};
	const WV = { wiki: { exists: () => true, api: () => api } };
	new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2/26-spaces.js'), 'utf8'))(WV);
	return { space: new WV.WikiSpace('enwiki'), calls };
}

const titles = (n, isPage) => Array.from({ length: n }, (_, i) => (
	{ title: 'T' + String(i).padStart(5, '0'), redirect: !isPage(i) }
));

async function readAll(space, options) {
	const batches = [];
	let next = null;
	do {
		const result = await space.listPages(Object.assign({ next }, options));
		batches.push(result.pages.map((p) => p.title));
		next = result.next;
	} while (next);
	return batches;
}

for (const redirects of [false, true]) {
	test('every page once, in order, in full batches (redirects: ' + redirects + ')', async () => {
		const all = titles(2345, (i) => i % 7 === 0);
		const { space } = setup(all);
		const batches = await readAll(space, { limit: 50, redirects });
		assert.deepEqual(batches.flat(), all.filter((p) => redirects || !p.redirect).map((p) => p.title));
		batches.slice(0, -1).forEach((b) => assert.equal(b.length, 50));
	});
}

test('few requests among many redirects, none for pages already fetched', async () => {
	const { space, calls } = setup(titles(2000, (i) => i % 4 === 0)); // 125 of 500
	const first = await space.listPages({ limit: 50 });
	assert.equal(calls.length, 1);
	const second = await space.listPages({ limit: 50, next: first.next });
	assert.equal(calls.length, 1);
	const again = await space.listPages({ limit: 50, next: first.next }); // going back
	assert.deepEqual(again, second);
});

test('stops at the end and on an empty listing', async () => {
	const { space } = setup(titles(50, () => true));
	assert.equal((await space.listPages({ limit: 50 })).next, null);
	assert.deepEqual(await setup([]).space.listPages({ limit: 50 }), { pages: [], next: null });
});
