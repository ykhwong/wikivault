// Tests for what keeps kowiki's names and templates out of other wikis' pages in the visual
// editor (WV.otherWiki, frontend/v2/54-visual-other-wiki.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = { HostedVisualFrame: class {} };
new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2/54-visual-other-wiki.js'), 'utf8'))(WV);
const other = WV.otherWiki;

test('questions about pages, files and templates go to the page\'s wiki', () => {
	assert.equal(other.asksPageWiki({ action: 'query', prop: 'info', titles: 'Seoul' }), true);
	assert.equal(other.asksPageWiki({ action: 'query', meta: 'filerepoinfo' }), true);
	assert.equal(other.asksPageWiki({ action: 'templatedata', titles: 'Template:Cite web' }), true);
	assert.equal(other.asksPageWiki({ action: 'visualeditor', paction: 'parse' }), true);
});

test('what is about the user, and everything that writes, stays with kowiki', () => {
	assert.equal(other.asksPageWiki({ action: 'query', meta: 'tokens' }), false);
	assert.equal(other.asksPageWiki({ action: 'query', meta: 'siteinfo|userinfo' }), false);
	assert.equal(other.asksPageWiki({ action: 'query', meta: ['notifications'] }), false);
	['edit', 'options', 'visualeditoredit', 'upload', 'acquiretempusername', 'centralauthtoken'].forEach((action) => {
		assert.equal(other.asksPageWiki({ action }), false, action);
	});
	assert.equal(other.asksPageWiki({}), false);
});

test('namespace names are the wiki\'s, with its aliases and the canonical names', () => {
	const config = other.namespaceConfig({
		namespaces: {
			0: { id: 0, name: '' },
			4: { id: 4, name: 'Wikipedia', canonical: 'Project' },
			5: { id: 5, name: 'Wikipedia talk', canonical: 'Project talk' },
			14: { id: 14, name: 'Category', canonical: 'Category' }
		},
		namespacealiases: [{ id: 4, alias: 'WP' }]
	});
	assert.equal(config.wgFormattedNamespaces[14], 'Category');
	assert.deepEqual(config.wgNamespaceIds, {
		'': 0, wikipedia: 4, project: 4, wp: 4, wikipedia_talk: 5, project_talk: 5, category: 14
	});
});

const page = (title, content) => ({ title, revisions: [{ slots: { main: { content } } }] });

test('citation templates are read from the wiki\'s own pages', () => {
	const found = other.parseCitations([
		page(other.MAP_PAGE, '{"webpage": "Cite web"}'),
		page(other.TOOLS_PAGE, '[{"name": "web", "template": "Cite web"}, {"name": "broken"}]')
	]);
	assert.deepEqual(found, { tools: [{ name: 'web', template: 'Cite web' }], map: { webpage: 'Cite web' } });
	assert.deepEqual(other.parseCitations([{ title: other.TOOLS_PAGE, missing: true }, page(other.MAP_PAGE, '{')]),
		{ tools: [], map: null });
});

const editor = () => {
	const make = (template) => ({ static: { template } });
	const factory = (list) => ({ list, lookup: (name) => list[name] });
	return {
		ui: {
			mwCitationTools: [{ name: 'web', template: '웹 인용' }, { name: 'book', template: '서적 인용' }],
			mwCitoidMap: { webpage: '웹 인용' },
			toolFactory: factory({ 'cite-web': make('웹 인용'), 'cite-book': make('서적 인용') }),
			contextItemFactory: factory({ 'cite-web': make('웹 인용'), 'cite-book': make('서적 인용') })
		}
	};
};

test('kowiki\'s citation templates are replaced, and dropped where the wiki has none', () => {
	const ve = editor();
	const list = ve.ui.mwCitationTools;
	other.useCitations(ve, { tools: [{ name: 'web', template: 'Cite web' }], map: { webpage: 'Cite web' } });
	assert.equal(ve.ui.mwCitationTools, list);
	assert.deepEqual(list, [{ name: 'web', template: 'Cite web' }]);
	assert.equal(ve.ui.toolFactory.lookup('cite-web').static.template, 'Cite web');
	assert.equal(ve.ui.contextItemFactory.lookup('cite-book').static.template, null);
	assert.deepEqual(ve.ui.mwCitoidMap, { webpage: 'Cite web' });
});

test('none of kowiki\'s citation templates is left when the wiki\'s cannot be read', () => {
	const ve = editor();
	other.useCitations(ve, { tools: [], map: null });
	assert.doesNotMatch(JSON.stringify([ve.ui.mwCitationTools, ve.ui.mwCitoidMap, ve.ui.toolFactory.list, ve.ui.contextItemFactory.list]), /인용/);
});

test('mw.Api asks the page\'s wiki only where it should', () => {
	const asked = [];
	const mw = {
		Api: class {
			constructor(options = {}) {
				this.defaults = { parameters: { action: 'query' }, ajax: Object.assign({ url: '/w/api.php' }, options.ajax) };
			}
		}
	};
	mw.Api.prototype.ajax = function (params) { asked.push([this.defaults.ajax.url, params.action || 'query']); };
	const existing = new mw.Api();
	const content = new mw.Api({ ajax: { url: 'https://en.wikipedia.org/w/api.php' } });
	const localApi = other.redirectApi(mw, content);
	existing.ajax({ titles: 'Seoul' });
	new mw.Api().ajax({ action: 'options' });
	new mw.Api({ ajax: { url: '/api/rest_v1/data/citation/x' } }).ajax({});
	localApi().ajax({ titles: 'Seoul' });
	assert.deepEqual(asked, [
		['https://en.wikipedia.org/w/api.php', 'query'],
		['/w/api.php', 'options'],
		['/api/rest_v1/data/citation/x', 'query'],
		['/w/api.php', 'query']
	]);
});

const readCheckSections = (answer) => {
	WV.wiki = { api: () => ({ get: async () => ({ query: { pages: [answer] } }) }), call: (request) => request };
	return other.checkSections('enwiki');
};

test('the sections the checks leave alone are read from the wiki\'s own settings', async (t) => {
	t.mock.method(console, 'warn', () => {});
	const settings = {
		externalLink: { ignoreSections: ['external links'] },
		addReference: { ignoreSections: ['references'], maximumEditCount: 200 },
		disambiguation: { ignoreSections: ['see also'] }
	};
	assert.deepEqual(await readCheckSections(page(other.CHECKS_PAGE, JSON.stringify(settings))),
		{ externalLink: ['external links'], addReference: ['references'] });
	assert.deepEqual(await readCheckSections(page(other.CHECKS_PAGE, '{"paste": {}, "addReference": {}}')), {});
	assert.deepEqual(await readCheckSections(page(other.CHECKS_PAGE, '{')), {});
	assert.deepEqual(await readCheckSections({ title: other.CHECKS_PAGE, missing: true }), {});
});

const checks = () => {
	const dropped = [];
	const config = {
		addReference: { ignoreLeadSection: true, ignoreSections: ['각주'] },
		externalLink: { ignoreSections: ['외부 링크'] }
	};
	return { dropped, config, mw: { editcheck: { config, editCheckFactory: { unregister: (name) => dropped.push(name) } } } };
};

test('the checks get the wiki\'s sections and keep their other settings', () => {
	const { mw, config, dropped } = checks();
	other.useCheckSections(mw, { externalLink: ['external links'], addReference: ['references'] });
	assert.deepEqual(config, {
		addReference: { ignoreLeadSection: true, ignoreSections: ['references'] },
		externalLink: { ignoreSections: ['external links'] }
	});
	assert.deepEqual(dropped, []);
});

test('without the wiki\'s sections only the check for external links is dropped', () => {
	const { mw, config, dropped } = checks();
	other.useCheckSections(mw, {});
	assert.deepEqual(dropped, ['externalLink']);
	assert.deepEqual(config.addReference, checks().config.addReference);
	other.useCheckSections({}, {}); // no checks at all
});
