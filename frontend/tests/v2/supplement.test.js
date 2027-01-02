// Tests for frontend/v2/59-supplement.js and the stream of 59-translate.js it uses:
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const FILES = ['20-uri.js', '25-title-path.js', '28-outline-parse.js', '29-category-text.js', '29-supplement-text.js', '59-supplement.js', '59-translate.js'];
const siteinfo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/kowiki-siteinfo.json'), 'utf8'));
const PAGE = '서울은 도시이다.\n\n[[분류:도시|서울]]';
const URI = 'wiki://kowiki/서울';

const chunk = (text, finishReason) => JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] });
const END = '\nevent: end\ndata: [DONE]\n';

function setup({ body = '', status = 200, latest = PAGE, draft = null, tab = null, confirm = true } = {}) {
	const log = { requests: [], alerts: [], notes: [], opened: [], closed: [], comparing: [] };
	const drafts = new Map(draft ? [[URI, draft]] : []);
	const doc = () => ({
		uri: URI, title: '서울', exists: true, redirect: false, contentModel: 'wikitext', text: latest, actions: { edit: true },
		revision: { id: 5, timestamp: 'T5' }, startTimestamp: 'S', categories: [{ title: '분류:도시' }]
	});
	const WV = {
		CONST: {
			HOME_WIKI: 'kowiki', MAIN_URI: 'https://server.test', API: { TRANSLATE: '/api/translate' },
			WIKIS: { enwiki: { host: 'en.wikipedia.org', lang: 'en', label: '영어판' }, kowiki: { host: 'ko.wikipedia.org', lang: 'ko' } }
		},
		wiki: { isHome: (w) => w === 'kowiki', exists: () => true, table: async () => WV.titlePath.tableFromSiteinfo(siteinfo.query || siteinfo) },
		redirects: { resolve: async () => null },
		spaces: { wiki: () => ({ read: async () => doc() }) },
		publish: { TEMPLATE_RE: /WikiVault 번역 검토 필요/ },
		preferences: { translationParams: () => ({}) },
		auth: { headers: (h) => h, handleUnauthorized() {} },
		translateQuota: { refresh: async () => null, reason: () => '' },
		attribution: (uri, d, wiki, verb) => '[[' + uri + ']] (판 ' + d.revision.id + ')' + verb,
		dialog: { alert: async (m) => { log.alerts.push(m); }, confirm: async () => confirm },
		notify: (m) => { log.notes.push(m); },
		drafts: {
			get: async (u) => drafts.get(u) || null,
			put: async (d) => { drafts.set(d.uri, d); },
			remove: async (u) => { drafts.delete(u); }
		},
		tabs: {
			findByUri: () => tab, setDirty: () => {}, close: async (id) => { log.closed.push(id); },
			open: (u) => { log.opened.push(u); return { view: { requestMode: (m) => log.opened.push(m) } }; }
		}
	};
	const fetch = async (url, init) => {
		log.requests.push(JSON.parse(init.body));
		return {
			ok: status === 200, status, json: async () => ({ error: 'x' }),
			body: new Response(body).body
		};
	};
	new Function('WV', 'mw', 'fetch', FILES.map((f) => fs.readFileSync(path.join(__dirname, '../../v2', f), 'utf8')).join('\n;\n'))(
		WV, { config: { get: () => 'Tester' } }, fetch);
	WV.translate.koreanCategories = async () => ['분류:도시', '분류:수도'];
	const job = { wiki: 'enwiki', title: 'Seoul', text: 'Seoul', label: '"Seoul"' };
	const view = {
		meta: { source: { wiki: 'enwiki', title: 'Seoul', revid: 7 }, supplement: WV.supplement.meta(job, doc()) },
		text: '', comparedText: null,
		beginStream() { this.text = ''; }, appendStream(t) { this.text += t; },
		async endStream(text, message) { this.text = text; this.message = message; },
		async setComparing(on) { log.comparing.push(on); this.comparedText = this.text; },
		currentText() { return this.text; },
		async discard() { log.closed.push('untitled'); }
	};
	return { WV, log, drafts, view, run: () => WV.supplement.run(view, job, { removeMissing: true }) };
}

test('the answer becomes additions to the page, and the changes are shown', async () => {
	const { log, view, run } = setup({ body: chunk('<addition after="P1">\n새 ') + chunk('글.\n</addition><conflict at="P1">인구</conflict>', 'STOP') + END });
	await run();
	assert.deepEqual(log.requests[0].supplement, {
		enabled: true, additions: true, title: '서울', page: '<<P1>>\n서울은 도시이다.\n\n<<P2>>\n[[분류:도시|서울]]'
	});
	assert.equal(view.text, '서울은 도시이다.\n\n새 글.\n\n{{WikiVault 번역 검토 필요|번역된 원문=:en:Seoul}}\n\n[[분류:도시|서울]]\n[[분류:수도]]');
	assert.equal(view.meta.supplement.state, 'ready');
	assert.ok(view.meta.supplement.notes.some((n) => n.includes('인구')));
	assert.deepEqual(log.comparing, [true]);
});

test('an answer that was cut off: complete additions only, and it is said', async () => {
	const { view, run } = setup({ body: chunk('<addition after="P1">가</addition><addition after="P1">잘린 글', 'MAX_TOKENS') + END });
	await run();
	assert.ok(view.text.includes('\n\n가\n\n') && !view.text.includes('잘린'));
	assert.match(view.meta.supplement.notes[0], /끊겼습니다/);
});

test('a whole page instead of additions (an old server) is not put into the page', async () => {
	const { view, run } = setup({ body: chunk('서울은 큰 도시이다.', 'STOP') + END });
	await run();
	assert.equal(view.meta.supplement, undefined);
	assert.match(view.message, /읽지 못했습니다/);
});

test('a refused request leaves no supplement', async () => {
	const { view, run } = setup({ status: 429 });
	await run();
	assert.equal(view.meta.supplement, undefined);
	assert.equal(view.text, '');
	assert.match(view.message, /요청이 너무 많습니다/);
});

test('기존 문서에서 열기: only after the changes were shown; the draft has the first revision as its base', async () => {
	const { WV, log, drafts, view, run } = setup({ body: chunk('<addition after="P1">가</addition>', 'STOP') + END });
	await run();
	view.text += '\n고침';
	assert.equal(await WV.supplement.openInArticle(view), false);
	assert.deepEqual(log.opened, []);
	assert.equal(await WV.supplement.openInArticle(view), true);
	const draft = drafts.get(URI);
	assert.equal(draft.text, view.text);
	assert.equal(draft.baseText, PAGE);
	assert.deepEqual([draft.baseRevId, draft.baseTimestamp, draft.startTimestamp, draft.baseExists], [5, 'T5', 'S', true]);
	assert.match(draft.origin.summary, /Seoul\]\] \(판 7\) 번역으로 내용 보강/);
	assert.deepEqual(log.opened, [URI, 'source']);
	assert.deepEqual(log.closed, ['untitled']);
});

test('기존 문서에서 열기: other unsaved edits are only given up when the user says so', async () => {
	const other = { uri: URI, text: '내 편집' };
	const options = { body: chunk('<addition after="P1">가</addition>', 'STOP') + END, draft: other, tab: { id: 3, dirty: true } };
	const no = setup({ ...options, confirm: false });
	await no.run();
	assert.equal(await no.WV.supplement.openInArticle(no.view), false);
	assert.equal(no.drafts.get(URI), other);
	assert.deepEqual(no.log.closed, []);
	const yes = setup(options);
	await yes.run();
	assert.equal(await yes.WV.supplement.openInArticle(yes.view), true);
	assert.equal(yes.drafts.get(URI).text, yes.view.text);
	assert.deepEqual(yes.log.closed, [3, 'untitled']);
});

test('번역 보강 of the Korean page: the dialog for the language chosen, with the option checked', async () => {
	const start = async (options, link = { db: 'enwiki', name: '영어', title: 'Seoul#History' }) => {
		const t = setup(options);
		const read = [];
		const started = [];
		t.WV.wikiList = { ensure: (db) => db !== 'xxwiki' };
		t.WV.spaces.wiki = (wiki) => ({ read: async (uri) => { read.push(uri); return { title: 'Seoul', exists: true, wiki }; } });
		t.WV.translate.start = async (...args) => { started.push(args); };
		await t.WV.supplement.startFrom({ uri: URI, wiki: 'kowiki', doc: { title: '서울' } }, link);
		return { read, started, alerts: t.log.alerts };
	};
	const ok = await start({});
	assert.deepEqual(ok.read, ['wiki://enwiki/Seoul']);
	assert.deepEqual(ok.started, [[{ wiki: 'enwiki', doc: { title: 'Seoul', exists: true, wiki: 'enwiki' } }, null, null, '서울']]);
	// Unsaved edits are not in what is supplemented: asked before anything is read
	assert.deepEqual((await start({ tab: { dirty: true }, confirm: false })).read, []);
	assert.equal((await start({ tab: { dirty: true } })).started.length, 1);
	const unknown = await start({}, { db: 'xxwiki', name: '어떤 언어', title: 'X' });
	assert.deepEqual([unknown.started.length, unknown.alerts.length], [0, 1]);
});

test('번역 보강: the Korean title is taken as given, not looked up', async () => {
	const { WV } = setup();
	let given = null;
	WV.translate.koreanTitle = async () => { throw new Error('looked up'); };
	WV.translate.optionsDialog = async (...args) => { given = args; return null; };
	const view = { wiki: 'enwiki', doc: { exists: true, title: 'Seoul', text: '' } };
	await WV.translate.start(view, null, null, '서울');
	assert.deepEqual([given[2], given[6]], ['서울', true]);
	WV.translate.koreanTitle = async () => '서울특별시';
	await WV.translate.start(view);
	assert.deepEqual([given[2], given[6]], ['서울특별시', false]);
});
