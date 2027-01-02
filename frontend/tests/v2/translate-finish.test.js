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
