// Welcome tab (design §11): wv://welcome
//
// Two views, switched at the top; the one chosen last is shown the next time:
//   추천 카드 (cards)  one page to translate and one sentence without a source, each with a
//                      button that starts the work
//   전체 목록 (list)   번역 제안 and 출처 제안 in full
// Under both: the drafts to go on with (이어서 하기). The suggestions come from
// 59-suggestions.js. Nothing is read before the tab is shown, and a view only when it is chosen.

WV.WELCOME_URI = WV.uri.internal('welcome');

WV.WelcomeView = class {
	/** 출처 제안 shown at a time, out of the few hundred that the server lists */
	static CITE_COUNT = 30;
	static DRAFT_COUNT = 3;

	constructor() {
		this.title = '환영합니다';
		this.breadcrumb = 'WikiVault';
		this.disposed = false;
		this.shown = {};    // views that were filled
		this.view = null;
		this.allDrafts = false;
	}

	render(panel) {
		this.viewButtons = {};
		const viewButton = (view, label) => {
			this.viewButtons[view] = WV.h('button', {
				type: 'button', class: 'wv2-seg-button', onclick: () => this.setView(view, true)
			}, label);
			return this.viewButtons[view];
		};
		this.cardsEl = this.createCards();
		this.listsEl = this.createLists();
		panel.appendChild(WV.h('div', { class: 'wv2-welcome' },
			WV.h('div', { class: 'wv2-welcome-head' },
				WV.h('div', null,
					WV.h('h1', null, '오늘은 어떤 문서를 채워 볼까요?'),
					WV.h('p', { class: 'wv2-welcome-sub' }, '하나만 골라도 충분해요. 저장하기 전에는 위키백과에 아무것도 올라가지 않습니다.')),
				WV.h('div', { class: 'wv2-seg wv2-welcome-views', role: 'group', 'aria-label': '보기 방식' },
					viewButton('cards', '추천 카드'), viewButton('list', '전체 목록'))),
			this.cardsEl, this.listsEl, this.draftsEl, this.footerEl));
		this.setView(WV.storage.get(WV.CONST.STORAGE_KEYS.WELCOME_VIEW, 'cards') === 'list' ? 'list' : 'cards');
	}

	onActivate() {
		this.activated = true;
		this.fill();
		this.loadDrafts(); // they change while other tabs are used
	}

	setView(view, chosen = false) {
		this.view = view;
		if (chosen) WV.storage.set(WV.CONST.STORAGE_KEYS.WELCOME_VIEW, view);
		this.cardsEl.hidden = this.footerEl.hidden = view !== 'cards'; // the lists have the links beside them
		this.listsEl.hidden = view !== 'list';
		Object.entries(this.viewButtons).forEach(([name, button]) => {
			button.classList.toggle('wv2-selected', name === view);
			button.setAttribute('aria-pressed', String(name === view));
		});
		this.fill();
	}

	isFinished(card) {
		return !!card.page && WV.suggestions.isFinished(...card.page);
	}

	/** Loads the view that is shown, the first time */
	fill() {
		if (!this.activated) return;
		if (this.shown[this.view]) {
			// Cards of what was finished since are turned
			if (this.view === 'cards') {
				if (this.isFinished(this.translateCard)) this.nextTranslate();
				if (this.isFinished(this.citeCard)) this.nextCite();
			}
			return;
		}
		this.shown[this.view] = true;
		if (this.view === 'list') {
			this.loadSuggestions();
			this.loadCiteSuggestions();
		} else {
			this.nextTranslate();
			this.nextCite();
		}
	}

	// --- 추천 카드 ---

	createCards() {
		const card = (icon, label) => {
			const body = WV.h('div', { class: 'wv2-card-body', 'aria-live': 'polite' });
			const actions = WV.h('div', { class: 'wv2-card-actions', hidden: true });
			const el = WV.h('section', { class: 'wv2-card' },
				WV.h('div', { class: 'wv2-suggest-head' },
					WV.h('h2', { class: 'wv2-card-label' }, WV.icon(icon), label),
					WV.h('button', { type: 'button', class: 'wv2-link-button', onclick: () => this.setView('list', true) }, '모두 보기')),
				body, actions);
			return { el, body, actions, token: 0 };
		};
		this.translateCard = card('translate', '아직 한국어로 읽을 수 없는 문서');
		this.citeCard = card('search', '이 문장, 출처가 있을까요?');
		this.draftsEl = WV.h('section', { class: 'wv2-welcome-drafts', hidden: true });
		this.footerEl = WV.h('ul', { class: 'wv2-welcome-links wv2-welcome-footer' }, this.links());
		return WV.h('div', { class: 'wv2-cards', hidden: true }, this.translateCard.el, this.citeCard.el);
	}

	/**
	 * Shows the next one on a card. next(): { page: [wiki, title], body, actions } or null when there is none;
	 * the card keeps its size and says what is wrong when it fails.
	 */
	async turn(card, next, loading, empty) {
		const token = ++card.token;
		card.actions.querySelectorAll('button').forEach((b) => { b.disabled = true; });
		if (!card.filled) card.body.replaceChildren(WV.loading.bar(loading));
		else card.body.classList.add('wv2-card-turning');
		let shown;
		try {
			shown = await next() || { body: [WV.h('p', { class: 'wv2-card-status' }, empty)], actions: [] };
		} catch (e) {
			if (this.disposed) return;
			console.warn('WikiVault v2: a card of the welcome tab failed', e);
			shown = {
				body: [WV.h('p', { class: 'wv2-card-status' }, '제안을 불러오지 못했습니다.')],
				actions: [WV.h('button', { type: 'button', class: 'wv2-button', onclick: () => this.turn(card, next, loading, empty) }, '다시 시도')]
			};
		}
		if (this.disposed || token !== card.token) return;
		card.filled = true;
		card.page = shown.page || null;
		card.body.classList.remove('wv2-card-turning');
		card.body.replaceChildren(...shown.body);
		card.actions.replaceChildren(...shown.actions);
		card.actions.hidden = !shown.actions.length;
	}

	/** The two buttons of a card */
	cardActions(label, start, other, next) {
		return [
			WV.h('button', { type: 'button', class: 'wv2-button wv2-card-start', onclick: (e) => start(e.currentTarget) }, label),
			WV.h('button', { type: 'button', class: 'wv2-button', onclick: next }, WV.icon('refresh'), other)
		];
	}

	nextTranslate() {
		return this.turn(this.translateCard, () => this.translateChoice(), '번역할 문서를 고르는 중…', '지금은 번역 제안이 없습니다.');
	}

	async translateChoice() {
		const page = await WV.suggestions.nextTranslate();
		if (!page) return null;
		const { title, info } = page;
		const description = page.ko || page.en;
		const facts = WV.h('p', { class: 'wv2-card-facts' });
		const addFact = (fact) => { if (fact) facts.append(...(facts.hasChildNodes() ? [' · ', fact] : [fact])); };
		addFact(WV.welcomeCards.elsewhere(info));
		addFact(this.langsFact(info, title));
		WV.suggestions.pageViews(title).then((views) => {
			addFact(views && '영어판 최근 30일 조회 ' + views.toLocaleString('ko-KR') + '회');
		});
		return {
			page: ['enwiki', title],
			body: [
				WV.h('div', { class: 'wv2-card-picture' }, page.thumb
					? WV.h('img', { src: page.thumb, alt: '', loading: 'lazy', draggable: 'false' })
					: WV.icon('page')),
				WV.h('p', { class: 'wv2-card-title', lang: 'en' }, WV.tabLink(WV.uri.wiki('enwiki', title), WV.wikiUrl('enwiki', title), { title: '영어 문서 읽기' }, title)),
				description ? WV.h('p', { class: 'wv2-card-text' },
					WV.h('span', { lang: page.ko ? null : 'en' }, description),
					page.ko && page.machine ? WV.h('span', { class: 'wv2-card-machine', title: '영어 설명을 기계 번역한 것입니다: ' + page.en }, '기계 번역') : null) : null,
				facts
			].filter(Boolean),
			actions: this.cardActions('한국어로 옮겨 보기', (button) => WV.suggestions.startTranslate(title, button), '다른 문서', () => this.nextTranslate())
		};
	}

	/** The 🌐 count in words; opens the same list of languages (65-explorer.js). Without the English page itself */
	langsFact(info, title) {
		if (!info || !info.count) return null;
		const button = WV.h('button', {
			type: 'button',
			class: 'wv2-link-button',
			title: '클릭해서 언어 목록 보기',
			'aria-haspopup': 'menu',
			'data-menu-align': 'start',
			onclick: () => WV.langLinks.toggle(button, 'enwiki', title)
		}, '영어 외 ' + info.count + '개 언어로 읽을 수 있음');
		return button;
	}

	nextCite() {
		return this.turn(this.citeCard, () => this.citeChoice(), '출처가 필요한 문장을 고르는 중…', '지금은 보여 드릴 문장이 없습니다. 전체 목록에서 문서를 골라 보세요.');
	}

	async citeChoice() {
		const found = await WV.suggestions.nextCite();
		if (!found) return null;
		const { title, source, description, sentence } = found;
		return {
			page: ['kowiki', title],
			body: [
				WV.h('blockquote', { class: 'wv2-card-quote' }, sentence),
				WV.h('p', { class: 'wv2-card-title' }, WV.tabLink(WV.uri.wiki('kowiki', title), WV.wikiUrl('kowiki', title), { title: '문서 읽기' }, title)),
				description ? WV.h('p', { class: 'wv2-card-text' }, description) : null,
				WV.h('p', { class: 'wv2-card-facts' }, '영어 문서 ', WV.h('span', { lang: 'en' }, source), '의 각주에서 단서를 찾아봅니다.')
			].filter(Boolean),
			actions: this.cardActions('출처 찾아보기', (button) => WV.suggestions.startCite(title, button), '다른 문장', () => this.nextCite())
		};
	}

	// --- 이어서 하기 ---

	async loadDrafts() {
		const drafts = await WV.drafts.list();
		if (this.disposed) return;
		const rows = WV.welcomeCards.draftRows(drafts, (uri) => !!WV.tabs.findByUri(uri));
		const shown = this.allDrafts ? rows : rows.slice(0, WV.WelcomeView.DRAFT_COUNT);
		const more = rows.length - shown.length;
		this.draftsEl.hidden = !rows.length;
		this.draftsEl.replaceChildren(
			WV.h('h2', null, '이어서 하기'),
			WV.h('ul', { class: 'wv2-welcome-links' }, shown.map((row) => WV.h('li', null, WV.icon('edit'),
				WV.h('button', { type: 'button', class: 'wv2-link-button wv2-draft-link', onclick: () => WV.tabs.open(row.uri) }, row.label),
				WV.h('span', { class: 'wv2-welcome-note' }, row.kind + ' · ' + new Date(row.savedAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }))))),
			...(more ? [WV.h('button', {
				type: 'button', class: 'wv2-link-button', onclick: () => { this.allDrafts = true; this.loadDrafts(); }
			}, more + '개 더 보기')] : []));
	}

	// --- 전체 목록 ---

	/** The links of both views, as list items */
	links() {
		const link = (icon, label, title, note) => WV.h('li', null, WV.icon(icon),
			WV.tabLink(WV.uri.wiki('kowiki', title), WV.wikiUrl('kowiki', title), null, label),
			note ? WV.h('span', { class: 'wv2-welcome-note' }, note) : null);
		// Not a wiki page: a new browser tab
		const external = (icon, label, url, note) => WV.h('li', null, WV.icon(icon),
			WV.h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', title: '새 브라우저 탭에서 열기' }, label),
			note ? WV.h('span', { class: 'wv2-welcome-note' }, note) : null);
		return [
			link('home', '한국어 위키백과 대문', '위키백과:대문'),
			link('page', '위키백과 도움말', '도움말:목차'),
			// The same links as v1's 유용한 링크 (core.js)
			link('page', '번역이 필요한 짧은 문서', '위키백과:데이터베이스 보고서/번역이 필요한 짧은 문서', '문서 보강 대상'),
			external('chart', '가장 많이 읽은 문서', WV.CONST.TOP_VIEWED_URL, '문서 보강 대상'),
			link('page', '문서 작성 요청', '위키백과:문서 작성 요청')
		];
	}

	createLists() {
		this.listEl = WV.h('ul', { class: 'wv2-suggest-list', 'aria-label': '번역 제안 문서' },
			WV.h('li', { class: 'wv2-suggest-status' }, WV.loading.bar('번역 제안을 불러오는 중…')));
		this.citeListEl = WV.h('ul', { class: 'wv2-suggest-list', 'aria-label': '출처 제안 문서' },
			WV.h('li', { class: 'wv2-suggest-status' }, WV.loading.bar('출처 제안을 불러오는 중…')));
		this.citeMoreButton = WV.h('button', {
			type: 'button', class: 'wv2-link-button', hidden: true, onclick: () => this.showCiteSuggestions()
		}, '다른 문서 보기');
		const links = this.links();
		return WV.h('div', { class: 'wv2-welcome-columns', hidden: true },
			WV.h('section', null,
				WV.h('h2', null, '바로 가기'),
				WV.h('ul', { class: 'wv2-welcome-links' }, links.slice(0, 2)),
				WV.h('h2', { class: 'wv2-welcome-subheading' }, '유용한 링크'),
				WV.h('ul', { class: 'wv2-welcome-links' }, links.slice(2))
			),
			WV.h('div', { class: 'wv2-suggest-columns' },
				WV.h('section', null,
					WV.h('h2', null, '번역 제안 (영어 위키백과)'),
					this.listEl,
					WV.h('p', { class: 'wv2-suggest-hint' }, '항목을 누르면 영어 위키백과 문서가 새 탭으로 열립니다.')
				),
				WV.h('section', null,
					WV.h('div', { class: 'wv2-suggest-head' }, WV.h('h2', null, '출처 제안 (한국어 위키백과)'), this.citeMoreButton),
					this.citeListEl,
					WV.h('p', { class: 'wv2-suggest-hint' },
						"'출처가 필요한 글'로 분류되고 영어 문서에 출처가 있는 문서입니다. 항목을 누르면 출처 찾기 탭이 열립니다.")
				)
			)
		);
	}

	async loadSuggestions() {
		let data;
		try {
			data = await WV.suggestions.pages();
		} catch (e) {
			console.warn('WikiVault v2: failed to load suggested pages', e);
			this.showStatus('번역 제안을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.');
			return;
		}

		const items = [];
		WV.CONST.SUGGEST_CATEGORIES.forEach((category) => {
			(data[category.key] || []).forEach((title) => items.push({ title, category }));
		});
		if (!items.length) {
			this.showStatus('지금은 번역 제안이 없습니다.');
			return;
		}
		// The 🌐 count is a button of its own, so it goes beside the row's button
		items.forEach((item) => { item.langsEl = WV.h('span', { class: 'wv2-explorer-meta wv2-suggest-langs' }); });
		this.listEl.replaceChildren(...items.map((item) => WV.h('li', { class: 'wv2-suggest-row' },
			WV.h('button', {
				type: 'button',
				class: 'wv2-suggest-item',
				onclick: (e) => WV.tabs.openLink(WV.uri.wiki('enwiki', item.title), e.currentTarget, false)
			},
			WV.h('span', { class: 'wv2-suggest-title' }, item.title),
			WV.h('span', { class: 'wv2-badge ' + item.category.className }, item.category.label)),
			item.langsEl
		)));
		WV.suggestions.fillLangs(items.map((item) => item.title), (titles) => {
			const known = new Set(titles);
			items.filter((item) => known.has(item.title)).forEach((item) => {
				const info = WV.explorer.langCache.get('enwiki|' + item.title);
				if (info) item.langsEl.replaceChildren(WV.explorer.langCount(info, 'enwiki', item.title));
			});
		}, () => this.disposed);
	}

	/** 출처 제안: articles tagged as needing sources, whose English article has some */
	async loadCiteSuggestions() {
		let pages;
		try {
			pages = await WV.suggestions.citePages();
		} catch (e) {
			console.warn('WikiVault v2: failed to load source suggestions', e);
			this.showStatus('출처 제안을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.', this.citeListEl);
			return;
		}
		if (!pages.length) {
			this.showStatus('지금은 출처 제안이 없습니다.', this.citeListEl);
			return;
		}
		// In random order, or everybody would be sent to the same few articles
		this.citePages = WV.welcomeCards.shuffle([...pages]);
		this.citeMoreButton.hidden = pages.length <= WV.WelcomeView.CITE_COUNT;
		this.showCiteSuggestions();
	}

	/** The next ones; those shown go to the end */
	showCiteSuggestions() {
		const shown = this.citePages.splice(0, WV.WelcomeView.CITE_COUNT);
		this.citePages.push(...shown);
		this.citeListEl.replaceChildren(...shown.map(({ title, source }) => WV.h('li', { class: 'wv2-suggest-row wv2-suggest-cite' },
			WV.h('button', {
				type: 'button',
				class: 'wv2-suggest-item',
				onclick: (e) => WV.tabs.openLink(WV.cite.uri(title), e.currentTarget, false)
			},
			WV.h('span', { class: 'wv2-suggest-title' }, title),
			WV.h('span', { class: 'wv2-suggest-source', lang: 'en' }, source)))));
		this.citeListEl.scrollTop = 0;
	}

	showStatus(text, listEl = this.listEl) {
		listEl.replaceChildren(WV.h('li', { class: 'wv2-suggest-status' }, text));
	}

	dispose() {
		this.disposed = true;
	}
};

WV.welcomeTabType = {
	test: (parsed) => !!parsed && parsed.scheme === 'wv' && parsed.name === 'welcome',
	create: () => new WV.WelcomeView()
};
