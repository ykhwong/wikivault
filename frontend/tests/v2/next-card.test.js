// Tests for the bar over a page after something was finished (frontend/v2/61-next-card.js) and
// for when it comes (originSaved in 55-wiki-page.js, run in 73-publish.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');
const load = (WV, ...names) => new Function('WV', 'mw', 'console', names.map(read).join('\n;\n'))(WV, {}, { warn() {} });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const h = (tag, attrs, ...children) => ({
	tag, ...attrs, children: children.flat(), isConnected: true,
	replaceChildren(...nodes) { this.children = nodes; }
});
const textOf = (node) => (typeof node === 'string' ? node : (node.children || []).map(textOf).join(''));
const buttons = (view) => view.nextNote.children.filter((c) => c.tag === 'button');

const PAGE = { title: 'Wren Day', ko: '아일랜드의 축일', en: 'Irish holiday', machine: true, thumb: null };
const SENTENCE = { title: '수달', source: 'Otter', sentence: '수달은 물에서 산다.' };

function setup({ translate = async () => PAGE, cite = async () => SENTENCE, left = {}, order = (list) => list } = {}) {
	const log = [];
	const quota = (name) => ({ current: left[name] || null, unavailable: (q) => !!q && q.state !== 'ok' });
	const WV = {
		h, icon: (name) => name,
		welcomeCards: { shuffle: order },
		translateQuota: quota('translate'), citeQuota: quota('cite'),
		suggestions: {
			nextTranslate: translate, nextCite: cite,
			startTranslate: (title) => log.push(['translate', title]), startCite: (title) => log.push(['cite', title]),
			finish: (...page) => log.push(['finish', ...page])
		}
	};
	load(WV, '61-next-card.js');
	return { WV, log, view: { nextNote: h('div', { hidden: true }) } };
}

test('offers a page to translate and starts it', async () => {
	const { WV, log, view } = setup();
	await WV.nextCard.offer(view, '게시했습니다.');
	assert.equal(view.nextNote.hidden, false);
	const text = textOf(view.nextNote);
	assert.match(text, /^게시했습니다\. 이번에는 이 문서를/);
	assert.match(text, /Wren Day · 아일랜드의 축일 \(기계 번역\)/);
	buttons(view)[0].onclick();
	assert.deepEqual(log, [['translate', 'Wren Day']]);
	assert.equal(view.nextNote.hidden, true);
});

test('다른 제안 shows another one; closed meanwhile, it stays closed', async () => {
	let turn = 0;
	const { WV, log, view } = setup({ order: (list) => (turn++ % 2 ? [...list].reverse() : list) });
	await WV.nextCard.offer(view, '게시했습니다.');
	await buttons(view)[1].onclick();
	assert.match(textOf(view.nextNote), /“수달은 물에서 산다\.” \(수달\)/);
	buttons(view)[0].onclick();
	assert.deepEqual(log, [['cite', '수달']]);

	await WV.nextCard.offer(view, '게시했습니다.');
	const pending = buttons(view)[1].onclick();
	buttons(view)[2].onclick(); // 닫기
	await pending;
	assert.equal(view.nextNote.hidden, true);
});

test('what there are no AI calls left for is not offered; an unknown quota does not matter', () => {
	assert.deepEqual(setup({ left: { translate: { state: 'used_up' } } }).WV.nextCard.kinds(), ['cite']);
	assert.deepEqual(setup({ left: { cite: { state: 'blocked' }, translate: { state: 'ok' } } }).WV.nextCard.kinds(), ['translate']);
	assert.deepEqual(setup().WV.nextCard.kinds(), ['translate', 'cite']);
});

test('one kind fails: the other is offered; neither: no bar', async () => {
	const failing = async () => { throw new Error('offline'); };
	const one = setup({ translate: failing });
	await one.WV.nextCard.offer(one.view, '게시했습니다.');
	assert.match(textOf(one.view.nextNote), /수달/);
	const none = setup({ translate: failing, cite: async () => null });
	await none.WV.nextCard.offer(none.view, '게시했습니다.');
	assert.equal(none.view.nextNote.hidden, true);
});

test('a saved translation: how it goes on, by whether the user may move it; not where it cannot be published', async () => {
	const guided = async (applies, move) => {
		const { WV, view } = setup();
		WV.publish = { applies: async () => applies };
		Object.assign(view, { doc: { actions: { move } }, whenLoaded: (run) => run() });
		WV.nextCard.guide(view);
		await settle();
		return view.nextNote.hidden ? null : textOf(view.nextNote);
	};
	assert.match(await guided(true, true), /'일반 문서로 게시'를 누르면/);
	assert.match(await guided(true, false), /자동 인증된 사용자부터/);
	assert.equal(await guided(false, true), null);
});

// --- When it comes ---

test('saving an article with a supplement or footnotes offers the next thing; other saves do not', () => {
	const offers = [];
	const finished = [];
	const WV = {
		FrameEditor: class { attach() {} },
		cite: { reportSaved() {} }, preferences: { attachTemplate() {} },
		isHomeArticle: (uri) => !uri.includes('초안:'),
		suggestions: { finish: (...page) => finished.push(page) },
		nextCard: { offer: (view, lead) => offers.push(lead) }
	};
	load(WV, '54-visual-frame.js', '55-page-tools.js', '55-wiki-page.js');
	const saved = (origin, { title = '서울', changed } = {}) => {
		const view = Object.assign(Object.create(WV.WikiPageView.prototype), { uri: 'wiki://kowiki/' + title, wiki: 'kowiki', pageTitle: title, origin });
		view.originSaved('본문', changed);
		assert.equal(view.origin, null);
	};
	const cite = [{ run: 'r1', refs: ['x'] }];
	const source = { wiki: 'enwiki', title: 'Seoul' };
	saved({ cite, source: null });
	saved({ source });
	assert.deepEqual(offers, ['\'서울\' 문서에 출처를 더했습니다.', '\'서울\' 문서를 보강했습니다.']);
	assert.deepEqual(finished, [['kowiki', '서울']]);
	saved(null);
	saved({ source }, { changed: false });
	saved({ source }, { title: '초안:서울' });
	assert.equal(offers.length, 2);
});

test('publishing: the bar comes in the tab of the article, after the interlanguage link; not when the move fails', async () => {
	const run = async (move) => {
		const steps = [];
		const WV = {
			CONST: { WIKIS: {} },
			uri: { wiki: (wiki, title) => 'wiki://' + wiki + '/' + title },
			translate: { langOf: () => 'en' },
			spaces: { wiki: () => ({ move }) },
			notify() {}, dialog: { alert: async () => steps.push('alert') },
			termCommands: { retarget: async () => { await settle(); steps.push('retarget'); } },
			preferences: { attachTemplate() {} },
			suggestions: { finish: (...page) => steps.push(['finish', ...page]) },
			nextCard: { offerAt: (uri) => steps.push(['offer', uri]) }
		};
		load(WV, '73-publish.js');
		WV.publish.linkInterwiki = async () => { await settle(); steps.push('link'); };
		await WV.publish.run({ wiki: 'kowiki', uri: 'wiki://kowiki/초안:굴뚝새의 날' },
			{ title: '굴뚝새의 날', source: 'Wren Day', sourceWiki: 'enwiki', interwiki: true }, {});
		return steps;
	};
	assert.deepEqual(await run(async () => ({ to: '굴뚝새의 날' })),
		['retarget', 'link', ['finish', 'enwiki', 'Wren Day'], ['offer', 'wiki://kowiki/굴뚝새의 날']]);
	assert.deepEqual(await run(async () => { throw new Error('no'); }), ['alert']);
});
