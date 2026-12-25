// Tests for WikiSpace.listFolder in frontend/v2/26-spaces.js (the explorer's wiki folders):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');
const siteinfo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/kowiki-siteinfo.json'), 'utf8'));

// A kowiki of these titles ('>X' is a redirect X), answering allpages and titles= as MediaWiki does
function setup(titles) {
	const calls = [];
	const WV = {};
	new Function('WV', read('25-title-path.js'))(WV);
	const table = WV.titlePath.tableFromSiteinfo(siteinfo.query || siteinfo);
	const all = titles.map((t) => {
		const title = t.replace(/^>/, '');
		const { ns, rest } = WV.titlePath.splitTitle(title, table);
		return { title, ns: ns.id, key: rest.replace(/ /g, '_'), redirect: t.startsWith('>') };
	}).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
	const out = (p) => ({ title: p.title, redirect: p.redirect || undefined });
	const api = {
		async get(params) {
			calls.push(params);
			if (params.titles) {
				return { query: { pages: params.titles.split('|').map((t) => {
					const p = all.find((x) => x.title === t);
					return p ? out(p) : { title: t, missing: true };
				}) } };
			}
			const from = params.gapcontinue || (params.gapfrom || '').replace(/ /g, '_');
			const prefix = (params.gapprefix || '').replace(/ /g, '_');
			const range = all.filter((p) => p.ns === params.gapnamespace && p.key >= from && p.key.startsWith(prefix));
			const found = range.slice(0, params.gaplimit).filter((p) => params.gapfilterredir === 'all' || !p.redirect);
			const res = found.length ? { query: { pages: found.map(out).reverse() } } : {}; // no order
			if (range[params.gaplimit]) res.continue = { continue: 'gapcontinue||', gapcontinue: range[params.gaplimit].key };
			return res;
		}
	};
	WV.wiki = { exists: () => true, api: () => api, call: (p) => p, table: async () => table };
	new Function('WV', read('26-spaces.js'))(WV);
	return { space: new WV.WikiSpace('kowiki'), calls };
}

// 'A/' folder, 'A' page, 'A/+' both, '>' redirect
const show = (e) => (e.redirect ? '>' : '') + e.name + (e.folder ? '/' + (e.title ? '+' : '') : '');
const listed = async (space, options) => (await space.listFolder(options)).entries.map(show);
const many = (n, name) => Array.from({ length: n }, (_, i) => name(String(i).padStart(4, '0')));

const USERS = ['사용자:가', '사용자:가/연습장', '사용자:가/연습장/표', '사용자:가/WikiVault/AC/DC', '사용자:나', '사용자:다/메모'];

test('subpages are folders, one level at a time', async () => {
	const { space } = setup(USERS);
	assert.deepEqual(await listed(space, { ns: 2 }), ['가/+', '나', '다/']);
	assert.deepEqual(await listed(space, { ns: 2, dir: ['가'] }), ['WikiVault/', '연습장/+']);
	assert.deepEqual(await listed(space, { ns: 2, dir: ['가', '연습장'] }), ['표']);
	assert.deepEqual(await listed(space, { ns: 2, dir: ['가', 'WikiVault'] }), ['AC/DC']); // one name (25-title-path.js)
});

test('the folder\'s own page, and the search text in a folder', async () => {
	const { space } = setup(USERS);
	assert.equal((await space.listFolder({ ns: 2, dir: ['가', '연습장'] })).self.title, '사용자:가/연습장');
	assert.equal((await space.listFolder({ ns: 2, dir: ['다'] })).self, null);
	assert.equal((await space.listFolder({ ns: 2 })).self, null);
	assert.deepEqual(await listed(space, { ns: 2, dir: ['가'], prefix: '연' }), ['연습장/+']);
	assert.deepEqual(await listed(space, { ns: 2, dir: ['나'] }), []);
});

test('articles and talk pages split only at archives', async () => {
	const { space } = setup(['AC/DC', '컴퓨터', '토론:AC/DC', '토론:컴퓨터', '토론:컴퓨터/보존1', '토론:컴퓨터/잡담']);
	assert.deepEqual(await listed(space, { ns: 0 }), ['AC/DC', '컴퓨터']);
	assert.deepEqual(await listed(space, { ns: 1 }), ['AC/DC', '컴퓨터/+', '컴퓨터/잡담']);
	assert.deepEqual(await listed(space, { ns: 1, dir: ['컴퓨터'] }), ['보존1']);
});

test('a page hidden as a redirect still belongs to its folder', async () => {
	const { space } = setup(['>사용자:가', '사용자:가/메모', '>사용자:나']);
	assert.deepEqual(await listed(space, { ns: 2 }), ['>가/+']);
	assert.deepEqual(await listed(space, { ns: 2, redirects: true }), ['>가/+', '>나']);
});

test('a page and its subpages with another name between them are one entry', async () => {
	const { space } = setup(['사용자:가', '사용자:가-1', '사용자:가/메모']);
	assert.deepEqual(await listed(space, { ns: 2 }), ['가/+', '가-1']);
});

test('a huge folder is skipped, not read through', async () => {
	const { space, calls } = setup(['사용자:가', ...many(6000, (i) => '사용자:가/' + i), '사용자:나', '사용자:나/메모']);
	const result = await space.listFolder({ ns: 2, limit: 50 });
	assert.deepEqual(result.entries.map(show), ['가/+', '나/+']);
	assert.equal(result.next, null);
	assert.equal(calls.length, 2);
});

test('talk pages are read through: a folder prefix also holds pages outside it', async () => {
	const { space } = setup([...many(700, (i) => '토론:가/보존' + i), '토론:가/잡담', '토론:나']);
	assert.deepEqual(await listed(space, { ns: 1 }), ['가/', '가/잡담', '나']);
});

for (const redirects of [false, true]) {
	test('every entry once over the pages, and back again (redirects: ' + redirects + ')', async () => {
		const names = many(330, (i) => '사용자:U' + i);
		const { space } = setup(names.flatMap((n, i) => [(i % 5 ? '' : '>') + n].concat(i % 3 ? [] : [n + '/a', n + '/b/c'])));
		const pages = [];
		const nexts = [null];
		while (pages.length === 0 || nexts[pages.length]) {
			const r = await space.listFolder({ ns: 2, limit: 50, redirects, next: nexts[pages.length] });
			pages.push(r.entries.map(show));
			nexts.push(r.next);
		}
		const expected = names.flatMap((n, i) => {
			if (!redirects && i % 5 === 0 && i % 3) return []; // a hidden redirect without subpages
			return [(i % 5 ? '' : '>') + n.slice(4) + (i % 3 ? '' : '/+')];
		});
		assert.deepEqual(pages.flat(), expected);
		pages.slice(0, -1).forEach((p) => assert.equal(p.length, 50));
		const again = await space.listFolder({ ns: 2, limit: 50, redirects, next: nexts[1] });
		assert.deepEqual(again.entries.map(show), pages[1]);
	});
}
