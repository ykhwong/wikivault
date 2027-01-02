// Tests for when frontend/v2/59-translate.js asks for the WikiVault login: only for the
// AI translation (/api/translate), never for /api/fast-translate.
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../v2/59-translate.js'), 'utf8');

const VIEW = {
	wiki: 'enwiki',
	doc: { exists: true, title: 'Seoul', text: "'''Seoul'''", categories: [], revision: { id: 7 } }
};
const AI = { koTitle: '서울', request: '짧게', fast: false };
const FAST = { koTitle: '', request: '', fast: true };

/** answers: what the options dialog returns, in turn; logins: what ensureLogin() returns, in turn */
function setup({ answers = [], logins = [], fetch = null } = {}) {
	const log = [];
	const WV = {
		CONST: {
			MAIN_URI: 'https://server.test',
			API: { FAST_TRANSLATE: '/api/fast-translate' },
			WIKIS: { enwiki: { host: 'en.wikipedia.org', lang: 'en', label: '영어판' } }
		},
		wiki: { isHome: (wiki) => wiki === 'kowiki' },
		dialog: { alert: async () => { log.push('alert'); } },
		untitled: { open: async ({ job }) => { log.push('open'); await job({}); } },
		// Nothing of the login may be touched by the fast translation
		auth: new Proxy({}, { get: (_, name) => { throw new Error('WV.auth.' + String(name) + ' used'); } })
	};
	const mw = { config: { get: () => 'Tester' } };
	new Function('WV', 'mw', 'fetch', SOURCE)(WV, mw, fetch);
	const previous = [];
	Object.assign(WV.translate, {
		koreanTitle: async () => null,
		optionsDialog: async (wiki, title, koTitle, section, before) => {
			log.push('dialog');
			previous.push(before);
			return answers.shift();
		},
		ensureLogin: async () => { log.push('login'); return logins.shift(); },
		run: async () => { log.push('run'); },
		runFast: async () => { log.push('runFast'); }
	});
	return { WV, log, previous };
}

test('fast translation: no login', async () => {
	const { WV, log } = setup({ answers: [FAST] });
	await WV.translate.start(VIEW);
	assert.deepEqual(log, ['dialog', 'open', 'runFast']);
});

test('AI translation: the login comes after the dialog', async () => {
	const { WV, log } = setup({ answers: [AI], logins: [true] });
	await WV.translate.start(VIEW);
	assert.deepEqual(log, ['dialog', 'login', 'open', 'run']);
});

test('closing the dialog asks for no login', async () => {
	const { WV, log } = setup({ answers: [null] });
	await WV.translate.start(VIEW);
	assert.deepEqual(log, ['dialog']);
});

test('login declined: the dialog comes back with its input, and fast translation still works', async () => {
	const { WV, log, previous } = setup({ answers: [AI, FAST], logins: [false] });
	await WV.translate.start(VIEW);
	assert.deepEqual(log, ['dialog', 'login', 'dialog', 'open', 'runFast']);
	assert.deepEqual(previous, [null, AI]);
});

test('fastTranslate sends no session token', async () => {
	const calls = [];
	const { WV } = setup({
		fetch: async (url, init) => {
			calls.push({ url, init });
			return { ok: true, status: 200, json: async () => ({ translatedText: '서울' }) };
		}
	});
	assert.equal(await WV.translate.translateTitle('Seoul'), '서울');
	assert.equal(calls[0].url, 'https://server.test/api/fast-translate');
	assert.deepEqual(Object.keys(calls[0].init.headers), ['Content-Type']);
});

test('a whole template is sent with its Korean categories; an article and a part are sent as they are', async () => {
	const sent = async (title, section = null) => {
		const { WV } = setup({ answers: [FAST] });
		let text;
		WV.refText = { fill: (t) => ({ text: t, count: 0 }) };
		Object.assign(WV.translate, {
			localizeCategories: async (wiki, t) => t + ' → ko',
			runFast: async (tab, job) => { ({ text } = job); }
		});
		await WV.translate.start({ ...VIEW, doc: { ...VIEW.doc, title, text: 'whole' } }, section);
		return text;
	};
	assert.equal(await sent('Template:Seoul'), 'whole → ko');
	assert.equal(await sent('Seoul'), 'whole');
	assert.equal(await sent('Template:Seoul', { heading: 'A', text: 'part', page: 'whole' }), 'part');
});
