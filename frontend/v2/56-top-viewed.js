// 많이 본 문서 tab (wv://top-viewed): kowiki's most viewed articles of a day or a month,
// from the pageviews API of Wikimedia. The icon beside 많이 본 문서 in the 최근 바뀜 sidebar
// (64-recent-changes.js) opens it; the sidebar's own ten articles come through fetch() too.
//
// The API has one list of about 1,000 pages for every access method and one for all of them,
// none for two: those are added up here (WV.recentChanges.mergeTop, 29-recent-changes.js).
// It counts by UTC days; the last one is there some hours after it ended. Until the user
// chooses a date, the newest list there is gets shown. Browsers keep the answers for hours
// (cache-control), so nothing is kept here.

WV.TOP_VIEWED_URI = WV.uri.internal('top-viewed');

WV.topViewed = {
	API: 'https://wikimedia.org/api/rest_v1/metrics/pageviews/top/ko.wikipedia.org/',
	FIRST_DAY: '2015-07-01', // the API has nothing older
	METHODS: [
		['desktop', '데스크톱'],
		['mobile-app', '모바일 앱'],
		['mobile-web', '모바일 웹']
	],
	ALL: ['desktop', 'mobile-app', 'mobile-web'],

	/**
	 * @param {string} date 'YYYY-MM-DD' or 'YYYY-MM'
	 * @param {string[]} methods of METHODS
	 * @returns {Promise<{title: string, views: number}[]|null>} null: no list (yet) for that date
	 */
	async fetch(date, methods, limit) {
		const names = this.ALL.every((m) => methods.includes(m)) ? ['all-access'] : methods;
		const path = date.replace(/-/g, '/') + (date.length === 7 ? '/all-days' : '');
		const lists = await Promise.all(names.map(async (name) => {
			const res = await fetch(this.API + name + '/' + path, { credentials: 'omit' });
			if (res.status === 404) return null;
			if (!res.ok) throw new Error('HTTP ' + res.status);
			return (await res.json()).items[0].articles;
		}));
		// With one of two missing the sum would be wrong without a sign of it
		if (lists.includes(null)) return null;
		const siteinfo = await WV.wiki.siteinfo(WV.CONST.HOME_WIKI);
		return WV.recentChanges.topArticles(WV.recentChanges.mergeTop(lists), siteinfo, limit);
	}
};

WV.TopViewedView = class {
	constructor(uri) {
		this.uri = uri;
		this.wiki = WV.CONST.HOME_WIKI;
		this.title = '많이 본 문서';
		this.breadcrumb = '[' + this.wiki + '] 많이 본 문서';
		this.unit = 'day';
		this.chosen = { day: null, month: null }; // null: the newest there is
		this.shown = { day: null, month: null };  // what the date boxes say
		this.methods = new Set(WV.topViewed.ALL);
		this.token = 0;
	}

	render(panel, toolbar) {
		toolbar.append(WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			title: '다시 불러오기',
			onclick: () => this.load()
		}, '새로 고침'), WV.h('a', {
			class: 'wv2-tab-action',
			href: WV.CONST.TOP_VIEWED_URL,
			target: '_blank',
			rel: 'noopener noreferrer',
			title: '위키미디어 통계 사이트의 목록(지난달)을 새 브라우저 탭으로 엽니다'
		}, WV.icon('page'), '위키미디어 통계에서 보기'));

		this.info = WV.h('p', { class: 'wv2-search-info', role: 'status' });
		this.note = WV.h('p', { class: 'wv2-topviewed-note' });
		this.rows = WV.h('tbody');
		this.table = WV.h('table', { class: 'wv2-topviewed-table', hidden: true },
			WV.h('thead', null, WV.h('tr', null, ['순위', '문서', '조회수'].map((t) => WV.h('th', { scope: 'col' }, t)))),
			this.rows);
		const page = WV.h('div', { class: 'wv2-special-page wv2-topviewed' },
			WV.h('h1', null, '많이 본 문서'), this.controls(), this.info, this.note, this.table);
		page.addEventListener('click', (e) => WV.special.onLinkClick(e, this.wiki));
		panel.append(WV.h('div', { class: 'wv2-special-body' }, page));
		this.load();
	}

	dispose() {
		this.token++;
	}

	// --- Date and access methods ---

	/** The first and the last date that can be chosen, and the one before it, in the unit shown */
	range() {
		const rc = WV.recentChanges;
		const newest = this.unit === 'day' ? rc.topDates(Date.now()) : rc.topMonths(Date.now());
		return { min: WV.topViewed.FIRST_DAY.slice(0, newest[0].length), max: newest[0], newest };
	}

	controls() {
		this.unitSelect = WV.h('select', {
			class: 'wv2-special-select',
			'aria-label': '집계 단위',
			onchange: () => {
				this.unit = this.unitSelect.value;
				this.load();
			}
		}, WV.h('option', { value: 'day' }, '하루'), WV.h('option', { value: 'month' }, '한 달'));
		// While a year is typed the box has dates like 0002-12-28: those are left alone
		this.dayInput = WV.h('input', {
			type: 'date',
			class: 'wv2-special-input',
			'aria-label': '날짜',
			onchange: () => {
				const { min, max } = this.range();
				const date = this.dayInput.value;
				if (date >= min && date <= max && date !== this.shown.day) this.choose(date);
			},
			onblur: () => this.syncControls()
		});
		// No <input type="month">: Firefox and Safari have only a text box for it
		this.monthSelect = WV.h('select', {
			class: 'wv2-special-select',
			'aria-label': '달',
			onchange: () => this.choose(this.monthSelect.value)
		});
		const step = (n, label) => WV.h('button', {
			type: 'button',
			class: 'wv2-icon-button',
			title: label,
			'aria-label': label,
			onclick: () => this.choose(WV.recentChanges.shiftDate(this.shown[this.unit], n))
		}, n < 0 ? '◀' : '▶');
		this.prev = step(-1, '이전');
		this.next = step(1, '다음');
		return WV.h('div', { class: 'wv2-special-controls' },
			WV.h('div', { class: 'wv2-topviewed-group' }, this.unitSelect, this.prev, this.dayInput, this.monthSelect, this.next),
			WV.h('div', { class: 'wv2-topviewed-group', role: 'group', 'aria-label': '접속 방식' },
				WV.topViewed.METHODS.map(([name, label]) => {
					const box = WV.h('input', {
						type: 'checkbox',
						checked: true,
						onchange: () => {
							if (box.checked) this.methods.add(name);
							else this.methods.delete(name);
							this.load();
						}
					});
					return WV.h('label', { class: 'wv2-special-check' }, box, label);
				})));
	}

	choose(date) {
		this.chosen[this.unit] = date;
		this.load();
	}

	syncControls() {
		const { min, max } = this.range();
		const date = this.shown[this.unit];
		const byDay = this.unit === 'day';
		this.dayInput.hidden = !byDay;
		this.monthSelect.hidden = byDay;
		if (byDay) {
			this.dayInput.min = min;
			this.dayInput.max = max;
			if (this.dayInput.value !== date) this.dayInput.value = date;
		} else {
			if (this.monthSelect.options.length === 0 || this.monthSelect.options[0].value !== max) {
				const months = [];
				for (let m = max; m >= min; m = WV.recentChanges.shiftDate(m, -1)) months.push(m);
				this.monthSelect.replaceChildren(...months.map((m) =>
					WV.h('option', { value: m }, m.slice(0, 4) + '년 ' + Number(m.slice(5)) + '월')));
			}
			this.monthSelect.value = date;
		}
		this.prev.disabled = date <= min;
		this.next.disabled = date >= max;
	}

	// --- The list ---

	async load() {
		const token = ++this.token;
		const unit = this.unit;
		const chosen = this.chosen[unit];
		const methods = WV.topViewed.ALL.filter((m) => this.methods.has(m));
		const { newest } = this.range();
		this.shown[unit] = chosen || this.shown[unit] || newest[0];
		this.syncControls();
		if (!methods.length) {
			this.show(null, '접속 방식을 하나 이상 골라 주세요.');
			return;
		}
		// The rows stay until the new ones are there: the page does not jump
		this.table.setAttribute('aria-busy', 'true');
		this.info.replaceChildren(WV.loading.status(WV.loading.TEXT));
		try {
			for (const date of chosen ? [chosen] : newest) {
				const articles = await WV.topViewed.fetch(date, methods);
				if (token !== this.token) return;
				if (!articles) continue;
				this.shown[unit] = date;
				this.syncControls();
				this.show(articles, WV.recentChanges.topPeriod(date) + ' · 문서 ' + articles.length.toLocaleString('ko-KR') + '개', methods);
				return;
			}
			this.show(null, '이 기간의 통계가 없습니다. 최근 통계는 기간이 끝나고 몇 시간 뒤에 나옵니다.');
		} catch (e) {
			if (token !== this.token) return;
			console.warn('WikiVault v2: most viewed articles not loaded', e);
			this.show(null, '불러오지 못했습니다. (' + e.message + ')');
		}
	}

	/** articles: null when there is only a message */
	show(articles, message, methods) {
		this.table.removeAttribute('aria-busy');
		this.info.textContent = message;
		this.table.hidden = !articles;
		this.note.textContent = !articles ? ''
			: '일반 문서만 보여 줍니다. 위키미디어가 UTC 하루 단위로 집계하며 1,000위 정도까지만 제공합니다.'
				+ (methods.length === 2 ? ' 두 접속 방식의 목록을 더한 값이라, 한쪽 목록에만 있는 문서는 실제보다 적게 나옵니다.' : '');
		this.rows.replaceChildren(...(articles || []).map(({ title, views }, i) => WV.h('tr', null,
			WV.h('td', null, (i + 1).toLocaleString('ko-KR')),
			WV.h('td', null, WV.h('a', {
				href: WV.wikiUrl(this.wiki, title),
				dataset: { wv2Uri: WV.uri.wiki(this.wiki, title) }
			}, title)),
			WV.h('td', null, views.toLocaleString('ko-KR')))));
	}
};

WV.topViewedTabType = {
	test: (parsed) => !!parsed && parsed.scheme === 'wv' && parsed.name === 'top-viewed',
	create: (uri) => new WV.TopViewedView(uri)
};
