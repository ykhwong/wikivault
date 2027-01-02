// Tests for what frontend/v2/59-translate.js adds to a finished translation: the review
// template, then the categories.
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../v2/59-translate.js'), 'utf8');

async function finish({ categories = [], isTemplate = false, section = false, state = 'done' } = {}) {
	const WV = { CONST: { WIKIS: { frwiki: { lang: 'fr' } } } };
	new Function('WV', SOURCE)(WV);
	Object.assign(WV.translate, {
		koreanCategories: async () => categories,
		isTemplate: async () => isTemplate
	});
	let result;
	const view = { meta: {}, text: '본문', endStream: async (text) => { result = text; } };
	await WV.translate.finisher(view, { wiki: 'frwiki', title: 'Paris', text: '', section })(state, '');
	return result;
}

test('the review template comes before the categories', async () => {
	assert.equal(
		await finish({ categories: ['분류:파리', '분류:프랑스의 도시'] }),
		'본문\n{{WikiVault 번역 검토 필요|번역된 원문=:fr:Paris}}\n\n[[분류:파리]]\n[[분류:프랑스의 도시]]'
	);
});

test('no Korean categories: the review template only', async () => {
	assert.equal(await finish(), '본문\n{{WikiVault 번역 검토 필요|번역된 원문=:fr:Paris}}\n');
});

test('nothing is added to templates, sections and unfinished translations', async () => {
	const categories = ['분류:파리'];
	assert.equal(await finish({ categories, isTemplate: true }), '본문');
	assert.equal(await finish({ categories, section: true }), '본문');
	assert.equal(await finish({ categories, state: 'stopped' }), '본문');
});

test('every category with a Korean one is found, also more than the 10 links the API gives by default', async () => {
	const names = Array.from({ length: 60 }, (_, i) => 'Category:C' + i);
	const requests = [];
	const WV = {
		wiki: {
			siteinfo: async () => ({ namespaces: { 14: { id: 14, name: 'Category', canonical: 'Category' } } }),
			api: () => ({ get: (params) => params }),
			call: async (params) => {
				const titles = params.titles.split('|');
				requests.push(titles.length);
				let room = params.lllimit === 'max' ? 500 : 10;
				return {
					query: {
						pages: titles.map((title) => (room-- > 0
							? { title, langlinks: [{ lang: 'ko', title: title.replace('Category:C', '분류:분류') }] }
							: { title }))
					}
				};
			}
		}
	};
	new Function('WV', SOURCE)(WV);
	const found = await WV.translate.koreanCategories('enwiki', names.map((n) => '[[' + n + '|key]]').join('\n'));
	assert.deepEqual(found, names.map((n) => n.replace('Category:C', '분류:분류')));
	assert.deepEqual(requests, [50, 10]);
});

/** WV.translate on a wiki where these categories have a Korean one; moved: { from: to } */
function withCategories(korean, { normalized = {}, redirects = {} } = {}) {
	const pairs = (o) => Object.entries(o).map(([from, to]) => ({ from, to }));
	const WV = {
		wiki: {
			siteinfo: async () => ({
				namespaces: {
					10: { id: 10, name: 'Modèle', canonical: 'Template' },
					14: { id: 14, name: 'Catégorie', canonical: 'Category' }
				}
			}),
			api: () => ({ get: (params) => params }),
			call: async (params) => ({
				query: {
					normalized: pairs(normalized),
					redirects: pairs(redirects),
					pages: params.titles.split('|').map((t) => normalized[t] || t).map((t) => redirects[t] || t)
						.map((title) => (korean[title] ? { title, langlinks: [{ lang: 'ko', title: korean[title] }] } : { title }))
				}
			})
		}
	};
	new Function('WV', SOURCE)(WV);
	return WV.translate;
}

test('templates: categories get their Korean name where they are', async () => {
	const translate = withCategories({ 'Catégorie:Paris': '분류:파리', 'Category:Erreur': '분류:오류' });
	assert.equal(
		await translate.localizeCategories('frwiki', [
			'{{#if:{{{1|}}}||[[Category:Erreur|{{PAGENAME}}]]}}<noinclude>',
			'{{Documentation}}',
			'[[Catégorie:Sans coréen]]',
			'[[Catégorie:Paris|*]]',
			'</noinclude>[[:Catégorie:Paris]]'
		].join('\n')),
		[
			'{{#if:{{{1|}}}||[[분류:오류|{{PAGENAME}}]]}}<noinclude>',
			'{{Documentation}}',
			'[[분류:파리|*]]',
			'</noinclude>[[:Catégorie:Paris]]'
		].join('\n')
	);
});

test('templates: a category without a Korean one goes, the line around it stays', async () => {
	const translate = withCategories({});
	assert.equal(await translate.localizeCategories('frwiki', '<noinclude>[[Catégorie:X]]</noinclude>\nB'), '<noinclude></noinclude>\nB');
	assert.equal(await translate.localizeCategories('frwiki', '[[Catégorie:X]]</noinclude>'), '</noinclude>');
	assert.equal(await translate.localizeCategories('frwiki', 'A [[Catégorie:X]]\nB'), 'A \nB');
});

test('templates: names as the text writes them, through normalization and redirects', async () => {
	const translate = withCategories({ 'Catégorie:Ville de France': '분류:프랑스의 도시' }, {
		normalized: { 'catégorie:villes_de_France': 'Catégorie:Villes de France' },
		redirects: { 'Catégorie:Villes de France': 'Catégorie:Ville de France' }
	});
	assert.equal(await translate.localizeCategories('frwiki', '[[catégorie:villes_de_France]]'), '[[분류:프랑스의 도시]]');
});

test('templates: names made by the template are left to the server', async () => {
	const translate = withCategories({});
	const text = '[[Catégorie:{{{1}}}]]\n[[Catégorie:{{{1|x}}}]]';
	assert.equal(await translate.localizeCategories('frwiki', text), text);
});

test('sort keys: signs and magic words stay, words of the other language go', () => {
	const translate = withCategories({});
	assert.deepEqual([' ', '*', '{{PAGENAME}}', '{{{tri|}}}', '2020'].map((k) => translate.koreanSortKey(k)),
		['| ', '|*', '|{{PAGENAME}}', '|{{{tri|}}}', '|2020']);
	assert.deepEqual([undefined, '', 'Paris', 'パリ'].map((k) => translate.koreanSortKey(k)), ['', '', '', '']);
});
