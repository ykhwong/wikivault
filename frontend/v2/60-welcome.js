// Welcome tab (design §11): wv://welcome

WV.WELCOME_URI = WV.uri.internal('welcome');

WV.WelcomeView = class {
	constructor() {
		this.title = '환영합니다';
		this.breadcrumb = 'WikiVault';
		this.abort = null;
	}

	render(panel) {
		this.listEl = WV.h('ul', { class: 'wv2-suggest-list', 'aria-label': '번역 제안 문서' },
			WV.h('li', { class: 'wv2-suggest-status' }, WV.loading.bar('번역 제안을 불러오는 중…')));

		const link = (icon, label, title, note) => WV.h('li', null, WV.icon(icon),
			WV.tabLink(WV.uri.wiki('kowiki', title), WV.wikiUrl('kowiki', title), null, label),
			note ? WV.h('span', { class: 'wv2-welcome-note' }, note) : null);
		// Not a wiki page: a new browser tab
		const external = (icon, label, url, note) => WV.h('li', null, WV.icon(icon),
			WV.h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', title: '새 브라우저 탭에서 열기' }, label),
			note ? WV.h('span', { class: 'wv2-welcome-note' }, note) : null);
		panel.appendChild(WV.h('div', { class: 'wv2-welcome' },
			WV.h('h1', null, 'WikiVault에 오신 것을 환영합니다'),
			WV.h('p', { class: 'wv2-welcome-sub' }, '위키백과 문서를 탭으로 열고, 편집하고, 번역하는 작업 공간입니다.'),
			WV.h('div', { class: 'wv2-welcome-columns' },
				WV.h('section', null,
					WV.h('h2', null, '바로 가기'),
					WV.h('ul', { class: 'wv2-welcome-links' },
						link('home', '한국어 위키백과 대문', '위키백과:대문'),
						link('page', '위키백과 도움말', '도움말:목차')
					),
					// The same links as v1's 유용한 링크 (core.js)
					WV.h('h2', { class: 'wv2-welcome-subheading' }, '유용한 링크'),
					WV.h('ul', { class: 'wv2-welcome-links' },
						link('page', '번역이 필요한 짧은 문서', '위키백과:데이터베이스 보고서/번역이 필요한 짧은 문서', '문서 보강 대상'),
						external('chart', '가장 많이 읽은 문서', WV.CONST.TOP_VIEWED_URL, '문서 보강 대상'),
						link('page', '문서 작성 요청', '위키백과:문서 작성 요청')
					)
				),
				WV.h('section', null,
					WV.h('h2', null, '번역 제안 (영어 위키백과)'),
					this.listEl,
					WV.h('p', { class: 'wv2-suggest-hint' }, '항목을 누르면 영어 위키백과 문서가 새 탭으로 열립니다.')
				)
			)
		));
		this.loadSuggestions();
	}

	async loadSuggestions() {
		this.abort = new AbortController();
		let data;
		try {
			const res = await fetch(WV.CONST.MAIN_URI + WV.CONST.API.SUGGESTED_PAGES, { signal: this.abort.signal });
			if (!res.ok) throw new Error('HTTP ' + res.status);
			data = await res.json();
		} catch (e) {
			if (e.name === 'AbortError') return;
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
		this.loadLangCounts(items);
	}

	/**
	 * Puts the 🌐 count (as in the explorer, 65-explorer.js, sharing its cache) on the
	 * suggestions, once known. 50 titles per request; without it the rows stay as they are.
	 */
	async loadLangCounts(items) {
		const signal = this.abort.signal;
		const cache = WV.explorer.langCache;
		const show = (list) => list.forEach((item) => {
			const info = cache.get('enwiki|' + item.title);
			if (info) item.langsEl.replaceChildren(WV.explorer.langCount(info, 'enwiki', item.title));
		});
		show(items);
		const missing = items.filter((item) => !cache.has('enwiki|' + item.title));
		for (let i = 0; i < missing.length && !signal.aborted; i += 50) {
			const batch = missing.slice(i, i + 50);
			try {
				const infos = await WV.explorer.fetchLangs('enwiki', batch.map((item) => item.title));
				infos.forEach((info, title) => cache.set('enwiki|' + title, info));
			} catch (e) {
				console.warn('WikiVault v2: language counts failed', e);
				return;
			}
			if (!signal.aborted) show(batch);
		}
	}

	showStatus(text) {
		this.listEl.replaceChildren(WV.h('li', { class: 'wv2-suggest-status' }, text));
	}

	dispose() {
		if (this.abort) this.abort.abort();
	}
};

WV.welcomeTabType = {
	test: (parsed) => !!parsed && parsed.scheme === 'wv' && parsed.name === 'welcome',
	create: () => new WV.WelcomeView()
};
