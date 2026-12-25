// Tests for the rows of the explorer (frontend/v2/65-explorer.js): a page comes before
// its folder, in the wiki, local and cloud spaces:
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

// files: { '/dir': ['A.wiki', 'A/', 'photo.png'] }; folder: a listFolder result
function setup({ files = {}, folder, create = null } = {}) {
	const WV = new Function(read('00-constants.js') + '\nreturn WV;')();
	WV.h = (tag, attrs, ...children) => ({
		tag, attrs, children: children.flat(Infinity).filter(Boolean),
		classList: { add() {}, remove() {} }, setAttribute() {}, scrollIntoView() {},
		replaceChildren(...nodes) { this.children = nodes; },
		append(...nodes) { this.children.push(...nodes); }
	});
	WV.icon = (name) => ({ icon: name });
	WV.loading = { TEXT: '...', status: (t) => t };
	WV.uri = {
		wiki: (wiki, title) => 'wiki://' + wiki + '/' + title,
		local: (p) => 'local://' + p,
		normalizePath: (p) => p
	};
	WV.FileSpace = { segments: (p) => p.split('/').filter(Boolean), join: (s) => '/' + s.join('/'), segmentFor: (n) => n };
	new Function('WV', read('25-title-path.js'))(WV);
	const table = WV.titlePath.tableFromSiteinfo(JSON.parse(read('../tests/v2/fixtures/kowiki-siteinfo.json')).query);
	WV.wiki = { table: async () => table, isHome: () => true };
	const local = {
		scheme: 'local',
		status: async () => ({ state: 'granted', name: 'root' }),
		list: async (p) => ({
			entries: files[p].map((n) => (n.endsWith('/')
				? { name: n.slice(0, -1), kind: 'folder', page: false }
				: { name: n, kind: 'file', page: WV.titlePath.isPageFile(n) }))
		})
	};
	WV.spaces = { local: () => local, wiki: () => ({ listFolder: async () => folder }) };
	WV.searchbox = { creatable: async () => create };
	new Function('WV', read('65-explorer.js'))(WV);
	const E = WV.explorer;
	const el = () => WV.h('div', {});
	Object.assign(E, {
		listEl: el(), pathEl: el(), upButton: {}, nsSelect: {}, searchInput: {}, fileBar: el(), pager: {}, prevButton: {}, nextButton: {}, pageLabel: {},
		save() {}, renderFileBar() {}, fillNsSelect() {}, annotate: async () => {},
		opened: []
	});
	E.openRead = (uri) => E.opened.push(uri);
	E.state = { space: folder ? 'wiki' : 'local', filePaths: { local: '/' }, filter: '', wiki: 'kowiki', ns: 2, dir: [], prefix: '', stack: [] };
	return E;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const show = (E) => E.items.map((i) => (i.self ? 'self' : i.kind) + ':' + i.label);
const button = (item) => item.el.children.find((c) => c.tag === 'button');
const key = (E, k, target = E.listEl) => {
	let prevented = false;
	E.onListKey({ key: k, target: { closest: () => (target.tag === 'button' ? target : null) }, preventDefault() { prevented = true; } });
	return prevented;
};

const FILES = {
	'/': ['A/', 'Only/', 'A.wiki', 'B.wiki', 'photo.png'],
	'/A': ['C/', 'Sub.wiki'],
	'/A/C': [],
	'/Only': ['X.wiki']
};

test('files: folders without a page, then pages; a page with a folder opens the page', async () => {
	const E = setup({ files: FILES });
	E.load();
	await settle();
	assert.deepEqual(show(E), ['folder:Only', 'both:A', 'page:B', 'other:photo.png']);
	assert.deepEqual(E.items.map((i) => i.el.children[0].icon), ['explorer', 'page', 'page', 'page']);
	assert.deepEqual(E.items.map((i) => !!button(i)), [false, true, false, false]);
	E.activateItem(1);
	assert.deepEqual(E.opened, ['local:///A.wiki']);
	assert.equal(E.state.filePaths.local, '/');
});

test('files: the folder button goes in; the page itself is the first row there', async () => {
	const E = setup({ files: FILES });
	E.load();
	await settle();
	button(E.items[1]).attrs.onclick({ stopPropagation() {} });
	await settle();
	assert.equal(E.state.filePaths.local, '/A');
	assert.deepEqual(show(E), ['self:A', 'folder:C', 'page:Sub']);
	E.activateItem(0);
	assert.deepEqual(E.opened, ['local:///A.wiki']);
	E.state.filter = 'sub';
	E.showFileItems();
	assert.ok(!show(E).includes('self:A')); // not a search result
	E.openFolder('/Only');
	await settle();
	assert.deepEqual(show(E), ['page:X']); // no page of its own
});

test('keys: Enter opens the page, → goes into the folder, ← back up', async () => {
	const E = setup({ files: FILES });
	E.load();
	await settle();
	E.select(1, false);
	key(E, 'Enter');
	assert.deepEqual(E.opened, ['local:///A.wiki']);
	key(E, 'ArrowRight');
	await settle();
	assert.equal(E.state.filePaths.local, '/A');
	E.select(2, false);
	key(E, 'ArrowRight'); // a page without a folder: stays
	assert.equal(E.state.filePaths.local, '/A');
	key(E, 'ArrowLeft');
	await settle();
	assert.equal(E.state.filePaths.local, '/');
	assert.equal(key(E, 'Enter', { tag: 'button' }), false); // Enter on a row's button is the button's
});

test('wiki: the same rows', async () => {
	const E = setup({ folder: {
		entries: [
			{ name: 'ChongDae', title: '사용자:ChongDae', folder: true, redirect: false },
			{ name: 'Only', title: null, folder: true, redirect: false },
			{ name: 'Page', title: '사용자:Page', folder: false, redirect: false }
		],
		self: null, next: null
	} });
	E.load();
	await settle();
	assert.deepEqual(show(E), ['both:ChongDae', 'folder:Only', 'page:Page']);
	assert.deepEqual(E.items.map((i) => i.el.children[0].icon), ['page', 'explorer', 'page']);
	E.activateItem(0);
	assert.deepEqual(E.opened, ['wiki://kowiki/사용자:ChongDae']);
	let went;
	E.goTo = (ns, dir) => { went = [ns, dir]; };
	button(E.items[0]).attrs.onclick({ stopPropagation() {} });
	assert.deepEqual(went, [2, ['ChongDae']]);
});

test('wiki: the folder\'s page comes first, but not on later pages or in a search', async () => {
	const E = setup({ folder: {
		entries: [{ name: '연습장', title: '사용자:ChongDae/연습장', folder: false, redirect: false }],
		self: { title: '사용자:ChongDae', redirect: false }, next: null
	} });
	E.state.dir = ['ChongDae'];
	E.load();
	await settle();
	assert.deepEqual(show(E), ['self:ChongDae', 'page:연습장']);
	E.activateItem(0);
	assert.deepEqual(E.opened, ['wiki://kowiki/사용자:ChongDae']);
	E.state.prefix = '연';
	E.load();
	await settle();
	assert.deepEqual(show(E), ['page:연습장']);
	E.state.prefix = '';
	E.state.stack = [null];
	E.load();
	await settle();
	assert.deepEqual(show(E), ['page:연습장']);
});

test('search: a folder of that name without a page comes above "문서 만들기"', async () => {
	const page = (name) => ({ name, title: '사용자:' + name, folder: false, redirect: false });
	const E = setup({
		folder: { entries: [page('Ykhwong-1'), { name: 'Ykhwong', title: null, folder: true, redirect: false }, page('Ykhwong2')], self: null, next: null },
		create: { title: '사용자:Ykhwong', canCreate: true }
	});
	E.state.prefix = 'Ykhwong';
	E.load();
	await settle();
	assert.deepEqual(show(E), ['folder:Ykhwong', 'create:Ykhwong', 'page:Ykhwong-1', 'page:Ykhwong2']);
	assert.deepEqual(E.items.map((i) => !!i.sepBefore), [false, false, true, false]);
});

test('search in files: the same, and without such a folder the create row stays first', async () => {
	const E = setup({ files: { '/': ['A/', 'AB/', 'BA/', 'B2.wiki'] } });
	E.load();
	await settle();
	E.state.filter = 'ba';
	E.showFileItems();
	assert.deepEqual(show(E), ['folder:BA', 'create:ba']);
	E.state.filter = 'B';
	E.showFileItems();
	assert.deepEqual(show(E), ['create:B', 'folder:AB', 'folder:BA', 'page:B2']);
	assert.deepEqual(E.items.map((i) => !!i.sepBefore), [false, true, false, false]);
});
