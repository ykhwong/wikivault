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
			WV.h('li', { class: 'wv2-suggest-status' }, '번역 제안을 불러오는 중…'));

		const link = (icon, label, props) => WV.h('li', null, WV.icon(icon), WV.h('a', props, label));
		panel.appendChild(WV.h('div', { class: 'wv2-welcome' },
			WV.h('h1', null, 'WikiVault에 오신 것을 환영합니다'),
			WV.h('p', { class: 'wv2-welcome-sub' }, '위키백과 문서를 탭으로 열고, 편집하고, 번역하는 작업 공간입니다.'),
			WV.h('div', { class: 'wv2-welcome-columns' },
				WV.h('section', null,
					WV.h('h2', null, '바로 가기'),
					WV.h('ul', { class: 'wv2-welcome-links' },
						link('home', '한국어 위키백과 대문', {
							href: WV.wikiUrl('kowiki', '위키백과:대문'),
							target: '_blank',
							rel: 'noopener'
						}),
						link('page', '위키백과 도움말', {
							href: WV.wikiUrl('kowiki', '도움말:목차'),
							target: '_blank',
							rel: 'noopener'
						})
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
		this.listEl.replaceChildren(...items.map((item) => WV.h('li', null,
			WV.h('button', {
				type: 'button',
				class: 'wv2-suggest-item',
				onclick: () => WV.tabs.open(WV.uri.wiki('enwiki', item.title))
			},
			WV.h('span', { class: 'wv2-suggest-title' }, item.title),
			WV.h('span', { class: 'wv2-badge ' + item.category.className }, item.category.label))
		)));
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
