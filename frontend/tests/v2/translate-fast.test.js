// Tests for 고속 번역 (runFast) of frontend/v2/59-translate.js: the page's wikitext is sent
// as it is, and the answer goes into the tab.
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../v2/59-translate.js'), 'utf8');

async function run({ answer, onStart = () => {}, job = {} }) {
	const calls = [];
	const WV = {
		CONST: {
			MAIN_URI: 'https://server.test',
			API: { FAST_TRANSLATE: '/api/fast-translate' },
			WIKIS: { frwiki: { host: 'fr.wikipedia.org', lang: 'fr' } }
		},
		notify: () => {}
	};
	const fetch = async (url, init) => { calls.push(JSON.parse(init.body)); return answer(init); };
	new Function('WV', 'mw', 'fetch', SOURCE)(WV, { config: { get: () => 'Tester' } }, fetch);
	Object.assign(WV.translate, { koreanCategories: async () => [], isTemplate: async () => false });
	const view = {
		meta: {}, text: '',
		beginStream(label, stop) { onStart(stop); },
		appendStream(text) { this.text += text; },
		async endStream(text, message) { this.text = text; this.message = message; }
	};
	await WV.translate.runFast(view, { wiki: 'frwiki', title: 'Paris', text: '[[Seine]]<ref>x</ref>', label: '"Paris"', section: false, ...job },
		{ removeMissing: true, removeMedia: false });
	return { calls, view };
}

test('sends the wikitext with the source wiki and what to take out', async () => {
	const { calls, view } = await run({ answer: () => ({ ok: true, json: async () => ({ translatedText: '[[센강]]<ref>x</ref>' }) }) });
	assert.deepEqual(calls, [{
		username: 'Tester', prompt: '[[Seine]]<ref>x</ref>', wikitext: true, title: 'Paris',
		source_host: 'fr.wikipedia.org', remove_missing_templates: true, remove_missing_media: false
	}]);
	assert.equal(view.text, '[[센강]]<ref>x</ref>\n{{WikiVault 번역 검토 필요|번역된 원문=:fr:Paris}}\n');
	assert.equal(view.meta.translation.state, 'done');
});

test('a section: only its text, and no review template', async () => {
	const { calls, view } = await run({
		job: { text: '== Seine ==\nText', section: true },
		answer: () => ({ ok: true, json: async () => ({ translatedText: '== 센강 ==\n글' }) })
	});
	assert.equal(calls[0].prompt, '== Seine ==\nText');
	assert.equal(calls[0].title, 'Paris');
	assert.equal(view.text, '== 센강 ==\n글');
});

test('a server error leaves the tab empty and says why', async () => {
	const { view } = await run({ answer: () => ({ ok: false, status: 500, json: async () => ({ error: '한도 초과' }) }) });
	assert.equal(view.meta.translation.state, 'failed');
	assert.match(view.message, /한도 초과/);
	assert.equal(view.text, '');
});

test('stopped while waiting', async () => {
	const { view } = await run({
		onStart: (stop) => stop(),
		answer: ({ signal }) => { if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' }); }
	});
	assert.equal(view.message, '번역을 중지했습니다.');
});
