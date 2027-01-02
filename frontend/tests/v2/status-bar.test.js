// Tests for the numbers of the status bar and their boxes (frontend/v2/70-statusbar.js,
// 70-status-popup.js): what the items say, and that a click opens a box that reads again.
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SOURCE = ['59-translate-quota.js', '70-status-popup.js', '70-statusbar.js']
	.map((f) => fs.readFileSync(path.join(__dirname, '../../v2', f), 'utf8')).join('\n;\n');

/** As much of an element as the status bar uses; a click calls its onclick */
function h(tag, props, ...children) {
	const classes = new Set();
	const el = {
		attributes: {}, hidden: !!(props && props.hidden), style: {}, classes, children: [], offsetWidth: 340, removed: false,
		classList: {
			add: (name) => classes.add(name), remove: (name) => classes.delete(name),
			toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); }
		},
		getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; },
		setAttribute(name, value) { this.attributes[name] = String(value); },
		removeAttribute(name) { delete this.attributes[name]; },
		addEventListener() {}, focus() {}, remove() { this.removed = true; }, appendChild() {},
		contains: () => false,
		getClientRects() { return this.hidden ? [] : [1]; },
		getBoundingClientRect: () => ({ left: 100, right: 200, top: 700 }),
		replaceChildren(...nodes) { this.children = nodes; },
		get textContent() { return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); },
		set textContent(text) { this.children = [String(text)]; },
		click() { props.onclick(); }
	};
	el.children = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false);
	return el;
}

const OK = { state: 'ok', limit: 10, used: 7, remaining: 3 };
const CITE = { state: 'ok', limit: 50, used: 1, remaining: 49 };
const COUNTS = { total: 1500000, nonRedirects: 700000, countedAt: Date.now() };

/** answers: path -> body, or null for a server that does not answer; may be changed later */
function setup(answers) {
	const asked = [];
	const listeners = {};
	const WV = {
		CONST: {
			MAIN_URI: '', HOME_WIKI: 'kowiki', WIKI_STATISTICS_PAGE: '특수:통계',
			API: { TRANSLATE_QUOTA: 'translate', CITE_QUOTA: 'cite', ARTICLE_COUNT: 'articles' }
		},
		shortcuts: { button: () => h('button') }, // shortcuts.test.js
		h, icon: () => h('span'), tabLink: (uri, href, attrs, ...children) => h('a', attrs, ...children),
		uri: { wiki: () => '' }, wikiUrl: () => '',
		auth: { whenVerified: async () => WV.loggedIn, headers: () => ({}) }, loggedIn: true,
		events: {
			on: (name, fn) => { (listeners[name] = listeners[name] || []).push(fn); },
			emit: (name, value) => (listeners[name] || []).forEach((fn) => fn(value))
		}
	};
	const document = { getElementById: () => null, body: h('body'), addEventListener() {}, removeEventListener() {}, activeElement: null };
	const window = { innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} };
	const fetch = async (url) => {
		asked.push(url);
		const body = answers[url];
		return { ok: !!body, status: body ? 200 : 503, json: async () => body };
	};
	new Function('WV', 'document', 'window', 'fetch', 'console', SOURCE)(WV, document, window, fetch, { warn() {} });
	const bar = WV.statusbar;
	bar.ARTICLES_MIN_SPIN_MS = 0;
	bar.create();
	bar.quotas.forEach((quota) => WV.events.on(quota.EVENT, () => bar.showAi()));
	const readAi = () => Promise.all(bar.quotas.map((quota) => quota.refresh()));
	return { WV, bar, asked, answers, readAi };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test('the AI item adds up what was used today, and names what is used up', async () => {
	const { bar, answers, readAi } = setup({ translate: OK, cite: CITE });
	const label = async (translate, cite) => {
		Object.assign(answers, { translate, cite });
		await readAi();
		return [bar.aiButton.textContent, bar.aiButton.classes.has('wv2-status-warning')];
	};
	const usedUp = (limit) => ({ state: 'used_up', limit, used: limit, remaining: 0 });
	const none = { state: 'not_allowed', limit: 0, used: 0, remaining: 0 };
	assert.deepEqual(await label(OK, CITE), ['AI 오늘 8회 사용', false]);
	assert.deepEqual(await label(usedUp(10), CITE), ['AI 오늘 11회 사용 · 번역 소진', true]);
	assert.deepEqual(await label(usedUp(10), usedUp(50)), ['AI 오늘 60회 사용 · 번역·출처 찾기 소진', true]);
	assert.deepEqual(await label(OK, none), ['AI 오늘 7회 사용 · 출처 찾기 사용 불가', true]);
	assert.deepEqual(await label(none, none), ['AI 사용 불가', true]);
	assert.deepEqual(await label({ state: 'ok', limit: null, used: 5, remaining: null }, CITE), ['AI 오늘 6회 사용', false]);
});

test('no sum while one of the two is not known; hidden without a login', async () => {
	const { WV, bar, readAi } = setup({ translate: OK, cite: null });
	await readAi();
	assert.equal(bar.aiButton.textContent, 'AI 사용량');
	bar.aiButton.click();
	assert.ok(WV.statusPopup.isOpen(bar.aiButton));
	WV.loggedIn = false;
	await readAi();
	assert.equal(bar.aiButton.hidden, true);
	assert.equal(WV.statusPopup.el, null); // its box went with it
});

test('a click opens the AI box and reads both again; a second click only closes it', async () => {
	const { WV, bar, asked, answers, readAi } = setup({ translate: OK, cite: CITE });
	await readAi();
	asked.length = 0;
	answers.translate = { ...OK, used: 8, remaining: 2 };
	bar.aiButton.click();
	assert.match(WV.infoPopup.bodyEl.textContent, /AI 번역3\/10회 남음.*AI 출처 찾기49\/50회 남음.*매일 0시/);
	await settle();
	assert.deepEqual(asked.sort(), ['cite', 'translate']);
	assert.match(WV.infoPopup.bodyEl.textContent, /AI 번역2\/10회 남음/);
	assert.match(WV.infoPopup.timeEl.textContent, /^\d\d:\d\d 조회$/);
	assert.equal(bar.aiButton.textContent, 'AI 오늘 9회 사용');
	bar.aiButton.click();
	await settle();
	assert.equal(WV.statusPopup.el, null);
	assert.equal(asked.length, 2);
});

test('article counts: one number in the bar, all of them in the box', async () => {
	const { WV, bar } = setup({ articles: COUNTS });
	assert.equal(await bar.refreshArticles(), true);
	assert.equal(bar.articlesButton.textContent, '전체 일반 문서 1,500,000개');
	assert.deepEqual(bar.notes(), ['전체 일반 문서 1,500,000개 (넘겨주기 제외 700,000개)']);
	bar.articlesButton.click();
	assert.match(WV.infoPopup.bodyEl.textContent, /1,500,000개넘겨주기 제외700,000개넘겨주기800,000개.*특수:통계/);
	await settle();
});

test('a failure is said in the box, the numbers before stay, and reading again clears it', async () => {
	const { WV, bar, asked, answers } = setup({ articles: COUNTS });
	await bar.refreshArticles();
	answers.articles = null;
	bar.articlesButton.click();
	await settle();
	assert.match(WV.infoPopup.errorEl.textContent, /새로 고치지 못했습니다/);
	assert.match(WV.infoPopup.bodyEl.textContent, /1,500,000개/);
	answers.articles = { ...COUNTS, total: 1500001 };
	WV.infoPopup.refreshButton.click();
	WV.infoPopup.refreshButton.click(); // still busy
	await settle();
	assert.equal(asked.length, 3);
	assert.equal(WV.infoPopup.errorEl.textContent, '');
	assert.match(WV.infoPopup.bodyEl.textContent, /1,500,001개/);
});

test('one box at a time, and a late answer does not draw into another one', async () => {
	const { WV, bar, readAi } = setup({ translate: OK, cite: CITE, articles: COUNTS });
	await readAi();
	bar.ARTICLES_MIN_SPIN_MS = 10;
	bar.articlesButton.click();
	bar.aiButton.click();
	assert.ok(WV.statusPopup.isOpen(bar.aiButton));
	assert.equal(bar.articlesButton.getAttribute('aria-expanded'), 'false');
	await settle();
	await settle();
	assert.match(WV.infoPopup.bodyEl.textContent, /^AI 번역/);
});
