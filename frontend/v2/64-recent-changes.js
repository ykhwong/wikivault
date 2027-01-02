// 최근 바뀜 sidebar, right of the tabs: kowiki's recent changes, live, and the most
// viewed articles of the last day under them, then 문서 정보 (64-page-info.js). Modelled on kowiki's own
// Gadget-RecentChangesSidebar (ykhwong).
//
// It is no tab, so it stays in view while pages are edited or translated (in a narrow window it
// is a drawer over the tabs: WV.drawers, 42-narrow.js). The button in the title bar and
// 보기 → 오른쪽 사이드바 show and hide the sidebar (WV.settings.recentChangesVisible); the titles
// fold its three sections, each for itself. 특수:최근바뀜 opens it too, unfolded
// (WV.tabs.open asks takes()); the icon beside its title opens the list with filters and summaries
// as a tab (57-changes-tab.js). With a query or on another wiki it is always a tab.
//
// Polling: every REFRESH_MS, only while the list can be seen (WikiVault open, browser
// tab in front, 최근 바뀜 not folded); at once when it can be seen again. A poll asks for what is new since the
// newest known change (with an overlap: changes can come in late), now and then for the
// whole list (changes of deleted pages go away). Errors: the list stays, polls get rarer.
//
// Rows do not move under the mouse: while it is over the list, or a row has the keyboard
// focus, new changes wait behind the "새 변경 N건" button. When the list is scrolled, the
// row at its top keeps its place.
//
// Bot edits and Wikidata edits (of the items of kowiki's pages) are shown unless their box
// is unticked. Wikidata edits are asked for apart from the wiki's own changes, each with
// its own limit: there are so many that they would push everything else out of one list.
//
// Merging, grouping and the tooltip's text: 29-recent-changes.js.

WV.changesPanel = {
	TITLE: '특수:최근바뀜',

	element: null,
	changes: [],     // what is known, newest first: both sources together
	sources: { local: [], wikidata: [] },
	shownIds: null,  // Set of the rcids in the list; null: nothing drawn yet
	timer: null,
	token: 0,
	busy: false,
	fails: 0,
	lastAt: 0,       // last poll
	fullAt: 0,       // last poll for the whole list
	pointerInside: false,
	topRetryAt: 0,

	create() {
		const K = WV.CONST.STORAGE_KEYS;
		const wiki = WV.CONST.HOME_WIKI;
		this.bots = WV.storage.get(K.CHANGES_BOTS, true);
		this.wikidata = WV.storage.get(K.CHANGES_WIKIDATA, true);
		this.collapsed = !!WV.storage.get(K.CHANGES_COLLAPSED, false);

		const filter = (label, title, name, key) => {
			const box = WV.h('input', {
				type: 'checkbox',
				checked: this[name],
				onchange: () => {
					this[name] = box.checked;
					WV.storage.set(key, this[name]);
					this.reset();
				}
			});
			return WV.h('label', { class: 'wv2-check', title }, box, label);
		};
		this.pendingButton = WV.h('button', {
			type: 'button',
			class: 'wv2-changes-pending',
			hidden: true,
			onclick: () => {
				this.draw();
				this.list.scrollTop = 0;
			}
		});
		this.list = WV.h('ul', { class: 'wv2-changes-list', 'aria-label': '최근 바뀜 목록' });
		this.list.addEventListener('pointerenter', (e) => {
			this.pointerInside = e.pointerType === 'mouse';
		});
		this.list.addEventListener('pointerleave', () => {
			this.pointerInside = false;
			this.show();
		});
		this.list.addEventListener('focusout', () => setTimeout(() => this.show(), 0));
		this.status = WV.h('div', { class: 'wv2-changes-status', role: 'status', hidden: true });

		this.header = WV.h('button', {
			type: 'button',
			class: 'wv2-sidebar-header wv2-outline-header'
		}, WV.icon('chevron', 'wv2-outline-chevron'), WV.h('span', null, '최근 바뀜'));
		const out = WV.h('button', {
			type: 'button',
			class: 'wv2-changes-out',
			title: '탭으로 보기: 필터, 이름공간, 편집 요약이 있는 목록을 탭으로 엽니다',
			'aria-label': '최근 바뀜을 탭으로 보기',
			onclick: () => WV.tabs.open(WV.uri.wiki(wiki, this.TITLE), { asTab: true })
		}, WV.icon('openOut'));
		// Only in a drawer (31-narrow-styles.js), which it closes as a whole
		const close = WV.h('button', {
			type: 'button',
			class: 'wv2-changes-close',
			title: '최근 바뀜 숨기기 (보기 메뉴에서 다시 표시)',
			'aria-label': '최근 바뀜 숨기기',
			onclick: () => WV.drawers.show('changes', false)
		}, WV.icon('close'));
		// The whole line folds the section, but for the icons in it (as in 많이 본 문서)
		const head = WV.h('div', {
			class: 'wv2-sidebar-header wv2-top-head wv2-changes-head',
			onclick: (e) => {
				if (out.contains(e.target) || close.contains(e.target) || WV.narrow.drawers()) return;
				this.setCollapsed(!this.collapsed);
			}
		}, this.header, out, close);

		this.element = WV.h('aside', { class: 'wv2-sidebar wv2-changes', 'aria-label': '오른쪽 사이드바' },
			head,
			WV.h('div', { class: 'wv2-changes-bar' },
				filter('봇', '봇 편집 표시', 'bots', K.CHANGES_BOTS),
				filter('위키데이터', '한국어 위키백과 문서와 연결된 위키데이터 항목의 편집 표시', 'wikidata', K.CHANGES_WIKIDATA),
				WV.h('span', { class: 'wv2-changes-spacer' }),
				this.pendingButton),
			this.list,
			this.status,
			this.createTop(),
			WV.pageInfoPanel.create()
		);
		this.element.addEventListener('click', (e) => WV.special.onLinkClick(e, wiki));
		document.addEventListener('visibilitychange', () => this.sync());
		this.showStatus(WV.loading.TEXT);
		return this.element;
	},

	/** Is this what the sidebar shows (특수:최근바뀜 of kowiki, nothing added)? */
	takes(uri) {
		const p = WV.uri.parse(uri);
		return !!p && p.scheme === 'wiki' && WV.wiki.isHome(p.wiki) && WV.recentChanges.isListTitle(p.title);
	},

	/** 특수:최근바뀜 was opened: shows the list, and marks it in case it was there already */
	reveal() {
		if (!WV.drawers.isShown('changes')) WV.drawers.show('changes', true);
		if (this.folded()) this.setCollapsed(false);
		this.element.classList.remove('wv2-flash');
		void this.element.offsetWidth; // restarts the animation
		this.element.classList.add('wv2-flash');
	},

	// --- Folding (the list with its boxes; the sections under it stay) ---

	setCollapsed(collapsed) {
		this.collapsed = collapsed;
		WV.storage.set(WV.CONST.STORAGE_KEYS.CHANGES_COLLAPSED, collapsed);
		this.applyCollapsed();
		this.sync();
	},

	/** A drawer always has the list */
	folded() {
		return this.collapsed && !WV.narrow.drawers();
	},

	/** Also called when the window gets narrow or wide (WV.app.applyChanges) */
	applyCollapsed() {
		const folded = this.folded();
		this.element.classList.toggle('wv2-changes-folded', folded);
		this.header.setAttribute('aria-expanded', String(!folded));
		this.header.disabled = WV.narrow.drawers(); // there it is only a title
	},

	// --- Polling ---

	/** Can the sidebar be seen? (64-page-info.js asks too) */
	canBeSeen() {
		return !this.element.hidden && !WV.app.root.hidden && !document.hidden;
	},

	listCanBeSeen() {
		return this.canBeSeen() && !this.folded();
	},

	/** Starts or stops polling: called whenever the sidebar or the list may have come into view or gone */
	sync() {
		clearTimeout(this.timer);
		WV.pageInfoPanel.sync(); // seen and hidden together with the sidebar
		if (!this.listCanBeSeen()) {
			this.pointerInside = false; // a hidden list gets no pointerleave
			if (this.canBeSeen()) {
				// No polls that 많이 본 문서 could come along with: it looks for a newer day itself
				this.loadTop();
				this.timer = setTimeout(() => this.sync(), WV.CONST.CHANGES.REFRESH_MS);
			}
			return;
		}
		if (this.busy) return; // the running poll sets the next one itself
		const wait = this.lastAt + WV.CONST.CHANGES.REFRESH_MS - Date.now();
		if (wait > 0) this.timer = setTimeout(() => this.poll(), wait);
		else this.poll();
	},

	/** Another filter: the list starts over */
	reset() {
		this.changes = [];
		this.sources = { local: [], wikidata: [] };
		this.shownIds = null;
		this.list.replaceChildren();
		this.pendingButton.hidden = true;
		this.showStatus(WV.loading.TEXT);
		this.poll();
	},

	async poll() {
		clearTimeout(this.timer);
		const C = WV.CONST.CHANGES;
		const token = ++this.token;
		const full = !this.changes.length || Date.now() - this.fullAt > C.FULL_REFRESH_MS;
		this.busy = true;
		this.lastAt = Date.now();
		try {
			// The wiki's own names of special pages, for the diff links (cached for a day)
			await WV.special.aliases(WV.CONST.HOME_WIKI).catch(() => {});
			const [local, wikidata] = await Promise.all([
				this.fetchSource('edit|new|log', this.sources.local, C.LIMIT, full),
				this.wikidata ? this.fetchSource('external', this.sources.wikidata, C.WIKIDATA_LIMIT, full) : []
			]);
			if (token !== this.token) return;
			if (full) this.fullAt = Date.now();
			this.sources = { local, wikidata };
			this.changes = WV.recentChanges.merge(local, wikidata, C.LIMIT + C.WIKIDATA_LIMIT);
			this.fails = 0;
			this.showStatus(this.changes.length ? '' : '항목이 없습니다.');
			this.show();
			this.loadTop();
		} catch (e) {
			if (token !== this.token) return;
			this.fails++;
			console.warn('WikiVault v2: recent changes not loaded', e);
			this.showStatus('불러오지 못했습니다. 잠시 후 다시 시도합니다.');
		}
		this.busy = false;
		if (!this.listCanBeSeen()) return;
		this.timer = setTimeout(() => this.poll(), Math.min(C.MAX_WAIT_MS, C.REFRESH_MS * 2 ** this.fails));
	},

	/** One source brought up to date: the known changes with the new ones, or the whole list again */
	async fetchSource(types, known, limit, full) {
		const newest = full ? null : known[0];
		const res = await WV.wiki.call(WV.wiki.api(WV.CONST.HOME_WIKI).get({
			action: 'query',
			list: 'recentchanges',
			rcprop: 'title|ids|sizes|flags|user|comment|timestamp|loginfo',
			rctype: types,
			rcshow: this.bots ? undefined : '!bot',
			rclimit: limit,
			rcend: newest ? new Date(Date.parse(newest.timestamp) - WV.CONST.CHANGES.OVERLAP_MS).toISOString() : undefined,
			formatversion: 2
		}));
		return WV.recentChanges.merge(newest ? known : [], (res.query && res.query.recentchanges) || [], limit);
	},

	showStatus(text) {
		this.status.hidden = !text;
		this.status.replaceChildren(WV.loading.status(text));
	},

	// --- List ---

	/** Draws the known changes, unless that would move rows the user is about to click */
	show() {
		const ids = this.changes.map((c) => c.rcid);
		const fresh = this.shownIds ? ids.filter((id) => !this.shownIds.has(id)).length : ids.length;
		if (this.shownIds && !fresh && ids.length === this.shownIds.size) {
			this.pendingButton.hidden = true;
			return;
		}
		if (this.shownIds && (this.pointerInside || this.list.querySelector(':focus-visible'))) {
			this.pendingButton.hidden = !fresh;
			this.pendingButton.textContent = '새 변경 ' + fresh + '건';
			return;
		}
		this.draw();
	},

	draw() {
		const before = this.shownIds;
		const anchor = this.list.scrollTop > 0 ? this.topRow() : null;
		this.list.replaceChildren(...WV.recentChanges.group(this.changes).map((row) => {
			const el = this.row(row);
			if (before && !before.has(row.id)) el.classList.add('wv2-change-fresh');
			return el;
		}));
		this.shownIds = new Set(this.changes.map((c) => c.rcid));
		this.pendingButton.hidden = true;
		const same = anchor && Array.from(this.list.children).find((el) => el.dataset.key === anchor.key);
		if (same) this.list.scrollTop = same.offsetTop - this.list.offsetTop - anchor.offset;
	},

	/** The first row in view and how far it is from the top of the list */
	topRow() {
		const top = this.list.scrollTop;
		const el = Array.from(this.list.children).find((li) => li.offsetTop - this.list.offsetTop + li.offsetHeight > top);
		return el ? { key: el.dataset.key, offset: el.offsetTop - this.list.offsetTop - top } : null;
	},

	row(row) {
		const wiki = WV.CONST.HOME_WIKI;
		const date = new Date(row.time);
		const time = date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
		const tooltip = WV.recentChanges.describe(row, date.toLocaleString('ko-KR', {
			month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
		}));
		let timeEl = WV.h('span', { class: 'wv2-change-time' }, time);
		if (row.from && row.to) {
			const sub = row.from + '/' + row.to;
			timeEl = WV.h('a', {
				class: 'wv2-change-time',
				href: WV.wikiUrl(wiki, 'Special:Diff/' + sub),
				title: tooltip + '\n(누르면 차이를 엽니다)',
				dataset: { wv2Uri: WV.special.uri(wiki, 'Diff', sub) }
			}, time);
		} else if (row.wikidata) {
			// The API does not say which Wikidata revision it was: the item itself
			timeEl = WV.h('a', {
				class: 'wv2-change-time',
				href: 'https://www.wikidata.org/wiki/Special:ItemByTitle/' + wiki + '/' + mw.util.wikiUrlencode(row.title),
				target: '_blank',
				rel: 'noopener',
				title: tooltip + '\n(누르면 위키데이터 항목을 새 브라우저 탭으로 엽니다)'
			}, time);
		}
		let size = null;
		if (row.wikidata) {
			size = WV.h('span', { class: 'wv2-sp-muted' }, '데이터');
		} else if (row.log !== null) {
			size = WV.h('span', { class: 'wv2-sp-muted' }, WV.recentChanges.logLabel(row.log));
		} else if (row.delta !== null) {
			size = WV.h('span', { class: 'wv2-sp-size ' + (row.delta > 0 ? 'wv2-sp-plus' : row.delta < 0 ? 'wv2-sp-minus' : 'wv2-sp-muted') },
				(row.delta > 0 ? '+' : '') + row.delta.toLocaleString('ko-KR'));
		}
		return WV.h('li', { class: 'wv2-change', title: tooltip, dataset: { key: row.key } },
			row.isNew ? WV.h('abbr', { class: 'wv2-sp-flag', title: '새 문서' }, '새') : null,
			WV.h('a', {
				class: 'wv2-change-title',
				href: WV.wikiUrl(wiki, row.title),
				dataset: { wv2Uri: WV.uri.wiki(wiki, row.title) }
			}, row.title),
			row.changes.length > 1 ? WV.h('span', { class: 'wv2-change-count' }, '×' + row.changes.length) : null,
			WV.h('span', { class: 'wv2-change-size' }, size),
			timeEl);
	},

	// --- 많이 본 문서 (pageviews API; one list per day, kept in localStorage) ---

	createTop() {
		this.topHeader = WV.h('button', {
			type: 'button',
			class: 'wv2-sidebar-header wv2-outline-header'
		}, WV.icon('chevron', 'wv2-outline-chevron'), WV.h('span', null, '많이 본 문서'));
		const out = WV.h('button', {
			type: 'button',
			class: 'wv2-changes-out',
			title: '전체 목록: 날짜와 접속 방식을 고를 수 있는 목록을 탭으로 엽니다',
			'aria-label': '많이 본 문서 전체 목록을 탭으로 보기',
			onclick: () => WV.tabs.open(WV.TOP_VIEWED_URI) // 56-top-viewed.js
		}, WV.icon('openOut'));
		// The whole line folds the section, as in 개요 and 문서 정보, but for the icon in it
		// (a button cannot be inside the other one)
		const head = WV.h('div', {
			class: 'wv2-top-head',
			onclick: (e) => {
				if (!out.contains(e.target)) this.setTopCollapsed(!this.topCollapsed);
			}
		}, this.topHeader, out);
		this.topList = WV.h('ol', { class: 'wv2-top-list' });
		// The period scrolls with the list: in a low window it would leave no room for the articles
		this.topPeriod = WV.h('div', { class: 'wv2-top-period', title: '집계 기간 (위키미디어가 UTC 하루 단위로 집계합니다)' });
		this.topBody = WV.h('div', { class: 'wv2-top-body' }, this.topList, this.topPeriod);
		this.topElement = WV.h('section', { class: 'wv2-top' }, head, this.topBody);
		this.topCollapsed = !!WV.storage.get(WV.CONST.STORAGE_KEYS.TOP_ARTICLES_COLLAPSED, false);
		this.applyTop();
		const kept = WV.storage.get(WV.CONST.STORAGE_KEYS.TOP_ARTICLES, null);
		if (kept && kept.date && Array.isArray(kept.articles)) this.showTop(kept);
		return this.topElement;
	},

	setTopCollapsed(collapsed) {
		this.topCollapsed = collapsed;
		WV.storage.set(WV.CONST.STORAGE_KEYS.TOP_ARTICLES_COLLAPSED, collapsed);
		this.applyTop();
		this.loadTop();
	},

	applyTop() {
		this.topElement.classList.toggle('wv2-collapsed', this.topCollapsed);
		this.topHeader.setAttribute('aria-expanded', String(!this.topCollapsed));
		this.topBody.hidden = this.topCollapsed;
	},

	showTop(top) {
		this.top = top;
		this.topPeriod.textContent = WV.recentChanges.topPeriod(top.date);
		const wiki = WV.CONST.HOME_WIKI;
		this.topList.replaceChildren(...top.articles.map(({ title, views }) => WV.h('li', null,
			WV.h('a', {
				href: WV.wikiUrl(wiki, title),
				title: title + '\n조회수 ' + views.toLocaleString('ko-KR') + '회',
				dataset: { wv2Uri: WV.uri.wiki(wiki, title) }
			}, title))));
	},

	/** Called after every poll, or in its place (sync); asks only when a newer day may be there */
	async loadTop() {
		const C = WV.CONST.CHANGES;
		const days = WV.recentChanges.topDates(Date.now());
		if (this.topCollapsed || (this.top && this.top.date === days[0]) || Date.now() < this.topRetryAt) return;
		// The last day is ready some hours after it ended: until then the day before
		this.topRetryAt = Date.now() + C.TOP_RETRY_MS;
		for (const date of days) {
			if (this.top && this.top.date === date) return;
			try {
				const articles = await WV.topViewed.fetch(date, WV.topViewed.ALL, C.TOP_LIMIT);
				if (!articles) continue;
				const top = { date, articles };
				WV.storage.set(WV.CONST.STORAGE_KEYS.TOP_ARTICLES, top);
				this.showTop(top);
				return;
			} catch (e) {
				console.warn('WikiVault v2: most viewed articles not loaded', date, e);
				break;
			}
		}
		if (!this.top) this.topList.replaceChildren(WV.h('li', { class: 'wv2-top-empty' }, '불러오지 못했습니다.'));
	},

	/**
	 * The wiki's own gadget would go on polling behind WikiVault. If it runs, it only idles
	 * once its box is gone; if it comes later, it does not start when there is a box.
	 */
	quietGadget() {
		const box = document.getElementById('rcSidebar');
		if (box || document.getElementById('ca-recentchanges')) {
			if (box) box.remove();
			return;
		}
		document.body.append(WV.h('div', { id: 'rcSidebar', hidden: true }));
	}
};
