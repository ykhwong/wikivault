// Tests for frontend/v2/59-cite.js without its screen: the stream, and footnotes going into the article:
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const FILES = ['20-uri.js', '25-title-path.js', '28-outline-parse.js', '29-category-text.js', '29-supplement-text.js', '29-cite-text.js', '59-cite.js'];
const siteinfo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/kowiki-siteinfo.json'), 'utf8'));
const URI = 'wiki://kowiki/서울';
const PAGE = '서울은 큰 도시이다. 한강이 가운데를 흐른다.\n{{각주}}';
const REF = '<ref>{{cite web|url=https://a.example/1|title=A}}</ref>';

function setup({ latest = PAGE, exists = true, edit = true, draft = null, view = null, keeps = true, respond = null, langlinks } = {}) {
	const log = { requests: [], alerts: [], opened: [], closed: [], steps: [] };
	const drafts = new Map(draft ? [[URI, draft]] : []);
	let tab = view ? { id: 1, uri: URI, view } : null;
	const WV = {
		CONST: {
			HOME_WIKI: 'kowiki', MAIN_URI: 'https://server.test', API: { CITE: '/api/v2/cite/' },
			WIKIS: {
				enwiki: { host: 'en.wikipedia.org', lang: 'en', label: '영어 위키백과' },
				jawiki: { host: 'ja.wikipedia.org', lang: 'ja', label: '일본어 위키백과' },
				zhwiki: { host: 'zh.wikipedia.org', lang: 'zh', label: '중국어 위키백과' },
				kowiki: { host: 'ko.wikipedia.org', lang: 'ko', label: '한국어 위키백과' }
			}
		},
		wiki: { isHome: (w) => w === 'kowiki', api: () => ({ get: (p) => p }), call: async () => ({ query: { pages: [{ langlinks }] } }), table: async () => WV.titlePath.tableFromSiteinfo(siteinfo.query || siteinfo) },
		spaces: {
			wiki: () => ({
				read: async () => ({
					uri: URI, title: '서울', exists, redirect: false, contentModel: 'wikitext', text: latest, actions: { edit },
					revision: { id: 5, timestamp: 'T5' }, startTimestamp: 'S5'
				})
			})
		},
		auth: { headers: (h) => ({ ...h }), handleUnauthorized() { log.unauthorized = true; }, whenVerified: async () => true },
		dialog: { alert: async (m) => { log.alerts.push(m); } },
		drafts: {
			get: async (u) => drafts.get(u) || null,
			put: async (d) => { if (keeps) drafts.set(d.uri, d); },
			remove: async (u) => { drafts.delete(u); }
		},
		tabs: {
			findByUri: () => tab,
			setDirty: () => {},
			close: async () => { log.closed.push(URI); drafts.delete(URI); tab = null; }, // as the tab's dispose()
			open: (u) => { log.opened.push(u); return { view: { requestMode: (m) => log.opened.push(m) } }; }
		}
	};
	const fetch = async (url, init) => {
		log.requests.push({ url, body: init.body && JSON.parse(init.body) });
		return respond ? respond() : { ok: true, status: 200, json: async () => ({}) };
	};
	new Function('WV', 'fetch', FILES.map((f) => fs.readFileSync(path.join(__dirname, '../../v2', f), 'utf8')).join('\n;\n'))(WV, fetch);
	return { WV, log, drafts };
}

const item = (raw, more = {}) => ({
	raw, nth: 0, run: 'r1', wiki: 'enwiki', lang: 'en', summary: '[[:en:Seoul]] (판 7)의 각주로 출처 추가',
	footnotes: [{ key: REF, name: '', author: '', date: '', wikitext: REF }], ...more
});
const FIRST = '서울은 큰 도시이다.';

/** An answer whose stream comes in pieces of this many bytes */
const stream = (text, size = 7) => () => {
	const bytes = new TextEncoder().encode(text);
	return {
		ok: true, status: 200,
		body: new ReadableStream({
			start(c) {
				for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size));
				c.close();
			}
		})
	};
};
const event = (name, data) => 'event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n';

async function find(respond) {
	const { WV, log } = setup({ respond });
	const got = [];
	let error = null;
	try {
		await WV.cite.find({ title: '서울' }, new AbortController().signal, (name, data) => got.push([name, data]));
	} catch (e) {
		error = e;
	}
	return { got, error, log };
}

test('events are read however the stream is cut', async () => {
	const { got, error } = await find(stream(event('source', { run_id: 'r' }) + event('quick', { results: [{ note: '한글' }] }) + event('end', {})));
	assert.equal(error, null);
	assert.deepEqual(got, [['source', { run_id: 'r' }], ['quick', { results: [{ note: '한글' }] }]]);
});

test('a stream without its end is an error, and what came is kept', async () => {
	const { got, error } = await find(stream(event('quick', { results: [] }) + 'event: de'));
	assert.equal(got.length, 1);
	assert.match(error.message, /끊겼습니다/);
	assert.equal(error.refused, false);
});

test('a refused search says why', async () => {
	const refuse = (status, code) => find(() => ({ ok: false, status, json: async () => ({ code }) }));
	assert.match((await refuse(429, 'used_up')).error.message, /횟수를 모두 사용/);
	assert.match((await refuse(422, 'no_footnotes')).error.message, /각주가 없습니다/);
	assert.match((await refuse(500, 'constructor')).error.message, /서버 오류 \(500\)/);
	const { error, log } = await refuse(401, 'auth_required');
	assert.equal(error.refused, true);
	assert.equal(log.unauthorized, true);
});

test('footnotes go into the article tab as an unsaved edit', async () => {
	const { WV, log, drafts } = setup();
	const result = await WV.cite.insert(URI, [item(FIRST)]);
	assert.equal(result.done.length, 1);
	const { origin, ...draft } = drafts.get(URI);
	assert.deepEqual(draft, {
		uri: URI, text: PAGE.replace(FIRST, FIRST + REF), baseText: PAGE, baseRevId: 5, baseTimestamp: 'T5', startTimestamp: 'S5', baseExists: true
	});
	assert.equal(origin.summary, '[[:en:Seoul]] (판 7)의 각주로 출처 추가');
	assert.match(origin.notes[0], /^영어 위키백과에서 찾은 각주 1개/);
	assert.equal(origin.source, null); // else the talk page would get the template of a translation
	assert.deepEqual(origin.cite, [{ run: 'r1', refs: [REF.slice(5, -6)] }]);
	assert.deepEqual(log.opened, [URI, 'source']);
});

test('unsaved edits of an open tab stay, on the revision they were made on', async () => {
	const text = '사용자가 쓴 문장이 있다. ' + PAGE;
	const before = { summary: '[[:en:Seoul]] (판 6) 번역으로 내용 보강', source: { wiki: 'enwiki', title: 'Seoul' }, notes: ['가'] };
	const { WV, log, drafts } = setup({
		latest: '다른 사용자가 고친 글.',
		view: {
			doc: {}, dirty: false, baseText: PAGE, origin: before, getText: () => text, textDirty: () => true, takeVisual: async () => true,
			base: { revision: { id: 4, timestamp: 'T4' }, startTimestamp: 'S4', exists: true }
		}
	});
	await WV.cite.insert(URI, [item(FIRST)]);
	const draft = drafts.get(URI);
	assert.equal(draft.text, text.replace(FIRST, FIRST + REF));
	assert.deepEqual([draft.baseText, draft.baseRevId, draft.startTimestamp], [PAGE, 4, 'S4']);
	assert.equal(draft.origin.summary, before.summary + ', [[:en:Seoul]] (판 7)의 각주로 출처 추가');
	assert.deepEqual(draft.origin.source, before.source);
	assert.equal(draft.origin.notes[0], '가');
	assert.deepEqual(log.closed, [URI]);
});

test('a draft of a closed tab is continued, and a second time adds to the first', async () => {
	const { WV, drafts } = setup({ draft: { uri: URI, text: '임시로 쓴 글이 있다. ' + PAGE, baseText: PAGE, baseRevId: 3, baseTimestamp: 'T3', startTimestamp: 'S3', baseExists: true } });
	const second = REF.replace('/1', '/2');
	await WV.cite.insert(URI, [item(FIRST)]);
	await WV.cite.insert(URI, [item('한강이 가운데를 흐른다.', { footnotes: [{ key: second, wikitext: second }] })]);
	const draft = drafts.get(URI);
	assert.equal(draft.text, '임시로 쓴 글이 있다. 서울은 큰 도시이다.' + REF + ' 한강이 가운데를 흐른다.' + second + '\n{{각주}}');
	assert.equal(draft.baseRevId, 3);
	assert.equal(draft.origin.summary, '[[:en:Seoul]] (판 7)의 각주로 출처 추가');
	assert.equal(draft.origin.cite[0].refs.length, 2);
});

test('the {{출처}} of a sentence goes with it, unless only a part of it has a source; the tab says so', async () => {
	const latest = PAGE.replace(FIRST, FIRST + '{{출처|날짜=2020}}');
	const { WV, drafts } = setup({ latest });
	await WV.cite.insert(URI, [item(FIRST)]);
	assert.equal(drafts.get(URI).text, PAGE.replace(FIRST, FIRST + REF));
	assert.match(drafts.get(URI).origin.notes.join('\n'), /틀 1개를 지웠습니다/);
	const partly = setup({ latest });
	await partly.WV.cite.insert(URI, [item(FIRST)], [item(FIRST)]);
	assert.equal(partly.drafts.get(URI).text, latest.replace(FIRST, FIRST + REF));
	assert.match(partly.drafts.get(URI).origin.notes.join('\n'), /틀 1개는 .* 남겼습니다/);
});

test('nothing changes when the sentence is gone, the page is protected or no draft can be kept', async () => {
	for (const options of [{ latest: '다른 글이 되었다.' }, { edit: false }, { exists: false }, { keeps: false }]) {
		const { WV, log, drafts } = setup(options);
		await WV.cite.insert(URI, [item(FIRST)]);
		assert.equal(log.alerts.length, 1);
		assert.equal(drafts.size, 0);
		assert.deepEqual(log.opened, []);
	}
});

test('after saving, the footnotes still in the page are reported', async () => {
	const { WV, log } = setup();
	const cite = [{ run: 'r1', refs: ['A', 'B'] }, { run: 'r2', refs: ['C'] }];
	WV.cite.reportSaved(cite, 'x A y');
	WV.cite.reportSaved(cite, null);
	assert.deepEqual(log.requests.map((r) => r.body), [{ run_id: 'r1', saved: 1 }, { run_id: 'r1', saved: 2 }, { run_id: 'r2', saved: 1 }]);
	assert.equal(log.requests[0].url, 'https://server.test/api/v2/cite/saved');
});

// --- Several languages ---

test('the linked pages of the wikis that can be read, in the order offered', async () => {
	const links = [{ lang: 'fr', title: 'Séoul' }, { lang: 'ja', title: 'ソウル#歴史' }, { lang: 'en', title: 'Seoul' }];
	assert.deepEqual(Object.entries(await setup({ langlinks: links }).WV.cite.counterparts('서울')), [['enwiki', 'Seoul'], ['jawiki', 'ソウル']]);
	assert.deepEqual(await setup().WV.cite.counterparts('서울'), {});
});

test('the article tab says from which Wikipedias the footnotes are', async () => {
	const { WV, drafts } = setup();
	const other = REF.replace('/1', '/2');
	await WV.cite.insert(URI, [item(FIRST), item('한강이 가운데를 흐른다.', { run: 'r2', wiki: 'jawiki', lang: 'ja', summary: '[[:ja:ソウル]] (판 8)의 각주로 출처 추가', footnotes: [{ key: other, wikitext: other }] })]);
	const { origin } = drafts.get(URI);
	assert.match(origin.notes[0], /^영어·일본어 위키백과에서 찾은 각주 2개/);
	assert.equal(origin.summary, '[[:en:Seoul]] (판 7)의 각주로 출처 추가, [[:ja:ソウル]] (판 8)의 각주로 출처 추가');
	assert.deepEqual(origin.cite.map((c) => c.run), ['r1', 'r2']);
});

/** A tab with these sentences, without its screen */
function tabOf(count, options) {
	const env = setup(options);
	env.WV.citeQuota = { refresh() {} };
	env.WV.notify = (m) => env.log.alerts.push(m);
	env.WV.translate = { ensureLogin: async () => true };
	env.WV.attribution = (uri) => uri;
	const view = new env.WV.CiteView('wv://cite/서울', '서울', {});
	view.draw = view.drawToolbar = view.redraw = () => {};
	view.sources = { enwiki: 'Seoul', jawiki: 'ソウル' };
	view.wiki = 'enwiki';
	view.sentences = Array.from({ length: count }, (_, i) => ({ id: 's' + i, key: 'k' + i, raw: '문장' + i, nth: 0, text: '문장' + i, section: '', selected: true, tried: new Set() }));
	return { ...env, view };
}
const found = (id, verdict, footnotes = []) => ({ id, verdict, note: '', missing: [], evidence: footnotes.length ? [{ text: 'E', footnotes }] : [] });
const answer = (results, wikitext = REF) => stream(event('source', { run_id: 'r', title: 'T', revid: 1, url: 'u' }) +
	event('deep', { status: 'ok', results, footnotes: [{ id: 'f1', wikitext }] }) + event('end', {}), 4096);
const ids = (list) => list.map((s) => s.id);

test('what was not found in one language can be looked for in another, and only that', async () => {
	let respond = answer([found('s0', 'match', ['f1']), found('s1', 'none'), found('s2', 'conflict'), found('s3', 'unchecked')]);
	const { view, log } = tabOf(4, { respond: () => respond() });
	await view.start();
	assert.deepEqual(log.requests[0].body.source, { host: 'en.wikipedia.org', title: 'Seoul' });
	assert.deepEqual(ids(view.open()), ['s3']); // nobody answered about it
	assert.deepEqual(ids(view.open('jawiki')), ['s1', 's2', 's3']);

	view.searchAgain('jawiki');
	assert.deepEqual([view.wiki, view.mode], ['jawiki', 'pick']);
	assert.equal(log.requests.length, 1); // the user starts it
	respond = answer([found('s1', 'partial', ['f1']), found('s2', 'none'), found('s3', 'none')]);
	await view.start();
	assert.deepEqual(log.requests[1].body.source, { host: 'ja.wikipedia.org', title: 'ソウル' });
	assert.deepEqual(log.requests[1].body.sentences.map((s) => s.id), ['s1', 's2', 's3']);
	const [s0, s1, s2, s3] = view.sentences;
	assert.deepEqual([s0, s1, s2, s3].map((s) => [s.result.verdict, s.run.wiki]),
		[['match', 'enwiki'], ['partial', 'jawiki'], ['conflict', 'enwiki'], ['none', 'jawiki']]);
	assert.deepEqual([...s1.picked], ['f1']);
	assert.equal(view.triedLabel(s2), '영어·일본어');
	assert.deepEqual(view.open(), []);
});

test('the deep check of a second language replaces its own quick one, not what is worth more', () => {
	const { view } = tabOf(1);
	const [s] = view.sentences;
	const byId = new Map([['s0', s]]);
	const english = { wiki: 'enwiki', footnotes: new Map() };
	view.receive(english, byId, { results: [found('s0', 'conflict')] });
	const before = new Map([[s, { run: s.run, result: s.result }]]);
	const japanese = { wiki: 'jawiki', footnotes: new Map() };
	view.receive(japanese, byId, { results: [found('s0', 'match', ['f1'])], footnotes: [{ id: 'f1', wikitext: REF }] }, before);
	assert.equal(s.run, japanese);
	view.receive(japanese, byId, { results: [found('s0', 'none')] }, before);
	assert.equal(s.run, english);
	assert.equal(s.result.verdict, 'conflict');
	assert.equal(s.picked.size, 0);
});

test('a refused search leaves the sentences as they were', async () => {
	const { view } = tabOf(2, { respond: () => ({ ok: false, status: 422, json: async () => ({ code: 'no_footnotes' }) }) });
	await view.start();
	assert.equal(view.mode, 'pick');
	assert.equal(view.open().length, 2);
	assert.match(view.message.text, /가져올 각주가 없습니다/);
});
