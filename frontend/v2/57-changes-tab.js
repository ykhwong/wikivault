// The 최근 바뀜 tab: 특수:최근바뀜 of every wiki, drawn from the API (list=recentchanges) in the
// manner of the 역사 tab (57-history.js). The sidebar with the same name is another thing
// (64-recent-changes.js); the icon beside its title opens this tab.
//
//   filters   those of the wiki's own page (29-changes-filter.js), its namespaces, tags, period and
//             number of rows. What the API cannot filter by (predictions, experience of the
//             user, latest revision) is sorted out here: more changes are then asked for, in at
//             most ROUNDS requests at a time, until enough match. 특수:최근바뀜?… with the
//             parameters of the wiki's page sets them, 위키백과에서 열기 takes them along. They are
//             remembered for each wiki, unless the address asked for some.
//   rows      grouped by day, in columns: the arrow that unfolds it, 차이 / 역사, time, page, change,
//             user, summary and one tag. 문서별로 묶기 puts the changes of a page on a day in
//             one row. The unfolded part has what the row had to cut, the changes, and what can
//             be done with the edit: 감사 표현, 편집 취소, 되돌리기, IP 표시 (57-history-actions.js).
//   live      with 실시간 업데이트 new changes come in by themselves, every LIVE_MS; without, they
//             are looked for every CHECK_MS and wait behind a button. Only while the tab can be
//             seen. Rows do not move under the mouse or the keyboard focus (they wait behind the
//             button, too), and what is being read stays where it is.

WV.ChangesView = class extends WV.RevisionList {
	constructor(view, parts) {
		super(view, parts);
		const query = parts.query.toString();
		this.remembers = !query && !parts.sub;
		const kept = this.remembers && WV.storage.get(WV.CONST.STORAGE_KEYS.CHANGES_TAB, {})[this.wiki];
		this.filter = WV.changesFilter.fromQuery(new URLSearchParams(kept || query), parts.sub);
		this.live = !!WV.storage.get(WV.CONST.STORAGE_KEYS.CHANGES_TAB_LIVE, false);
		this.me = null;           // the user's name, null when not logged in
		this.namespaces = [];     // [{ id, name }]
		this.users = new Map();   // name -> { editcount, registration }
		this.ready = null;        // promise: what is asked once for the tab
		this.dayEls = new Map();  // day -> { el, list }
		this.groupEls = new Map();
		this.openGroups = new Set();
		this.fails = 0;
		this.lastPoll = 0;
		this.pointerInside = false;
		this.clear();
	}

	/** Nothing known: before the list is loaded anew */
	clear() {
		this.entries = [];        // newest first: [{ rev, el, toggle, tagsEl, detailsEl }]
		this.seen = new Set();    // rcids already looked at, shown or not
		this.spare = [];          // matching changes older than the last row
		this.waiting = [];        // matching changes newer than the first row
		this.missed = false;      // more new changes than one request tells
		this.next = null;         // where the API goes on; null: nothing older
		this.since = null;        // time of the newest change looked at
		this.dayEls.clear();
		this.groupEls.clear();
	}

	// --- Layout ---

	render(panel, toolbar) {
		this.infoEl = WV.h('p', { class: 'wv2-search-info', role: 'status' });
		this.summaryEl = WV.h('div', { class: 'wv2-rc-summary' });
		this.filterPanel = WV.h('div', { class: 'wv2-rc-panel', hidden: true });
		this.spacePanel = WV.h('div', { class: 'wv2-rc-panel', hidden: true });
		this.pendingButton = WV.h('button', { type: 'button', class: 'wv2-button wv2-rc-pending', hidden: true, onclick: () => this.reveal(true) });
		this.rowsEl = WV.h('div', { class: 'wv2-special-rows wv2-hist-rows' });
		this.rowsEl.addEventListener('pointerenter', (e) => { this.pointerInside = e.pointerType === 'mouse'; });
		this.rowsEl.addEventListener('pointerleave', () => {
			this.pointerInside = false;
			this.offer();
		});
		this.rowsEl.addEventListener('focusout', () => setTimeout(() => this.offer(), 0));
		this.olderButton = this.button('더 이전 바뀜 보기', () => this.load(false));
		this.olderButton.hidden = true;
		const page = WV.h('div', { class: 'wv2-special-page' },
			WV.h('h1', null, '최근 바뀜', WV.wiki.isHome(this.wiki) ? null : WV.h('span', { class: 'wv2-hist-total' }, WV.CONST.WIKIS[this.wiki].label)),
			this.controls(), this.filterPanel, this.spacePanel, this.summaryEl, this.infoEl,
			WV.h('div', { class: 'wv2-rc-pending-line' }, this.pendingButton), this.rowsEl, this.olderButton);
		page.addEventListener('click', (e) => WV.special.onLinkClick(e, this.wiki));
		this.scroller = WV.h('div', { class: 'wv2-special-body wv2-hist-body' }, page);
		panel.append(this.scroller);
		toolbar.prepend(WV.h('button', {
			type: 'button', class: 'wv2-tab-action', title: '다시 불러오기', onclick: () => this.load(true)
		}, '새로 고침'));
		this.wake = () => {
			if (this.canBeSeen() && Date.now() - this.lastPoll >= this.wait()) this.tick();
		};
		document.addEventListener('visibilitychange', this.wake);
		WV.events.on('tabs', this.wake);
		this.filterChanged();
		this.loadTags();
		this.load(true);
		this.schedule();
	}

	controls() {
		const F = WV.changesFilter;
		const opener = (label, panel, draw) => {
			const button = this.button(label, () => {
				const open = panel().hidden;
				[this.filterPanel, this.spacePanel].forEach((p) => { p.hidden = true; });
				[this.filterButton, this.spaceButton].forEach((b) => b.setAttribute('aria-expanded', 'false'));
				if (!open) return;
				draw();
				panel().hidden = false;
				button.setAttribute('aria-expanded', 'true');
			});
			button.classList.add('wv2-rc-opener');
			button.append(WV.icon('chevron'));
			button.setAttribute('aria-expanded', 'false');
			return button;
		};
		this.filterButton = opener('필터', () => this.filterPanel, () => this.drawFilterPanel());
		this.spaceButton = opener('이름공간', () => this.spacePanel, () => this.drawSpacePanel());
		this.tagSelect = this.select([['', '태그: 전체']], '', (tag) => this.setFilter({ tag }));
		this.tagSelect.setAttribute('aria-label', '이 태그가 붙은 바뀜만 보기');
		this.daysSelect = this.select(F.DAYS.map(([days, text]) => [days, '최근 ' + text]), this.filter.days, (v) => this.setFilter({ days: Number(v) }));
		this.daysSelect.setAttribute('aria-label', '기간');
		this.limitSelect = this.select(F.LIMITS.map((n) => [n, n + '개씩']), this.filter.limit, (v) => this.setFilter({ limit: Number(v) }));
		this.limitSelect.setAttribute('aria-label', '한 번에 보여 줄 개수');
		const grouped = this.checkbox('문서별로 묶기', this.filter.grouped, (on) => {
			this.filter.grouped = on;
			this.filterChanged();
			this.layout();
		});
		grouped.title = '같은 날 같은 문서의 바뀜을 한 줄로 묶습니다';
		this.liveButton = this.button('', () => {
			this.live = !this.live;
			WV.storage.set(WV.CONST.STORAGE_KEYS.CHANGES_TAB_LIVE, this.live);
			this.showLive();
			if (this.live) this.tick();
			else this.schedule();
		});
		this.liveButton.classList.add('wv2-rc-live');
		this.liveButton.append(WV.h('span', { class: 'wv2-rc-dot' }), '실시간 업데이트');
		this.showLive();
		return WV.h('div', { class: 'wv2-special-controls' },
			WV.h('span', { class: 'wv2-hist-group' }, this.filterButton, this.spaceButton, this.tagSelect),
			WV.h('span', { class: 'wv2-hist-group' }, this.daysSelect, this.limitSelect),
			grouped, this.liveButton);
	}

	showLive() {
		this.liveButton.setAttribute('aria-pressed', String(this.live));
		this.liveButton.title = this.live ? '새 바뀜이 저절로 나타납니다. 누르면 멈춥니다.' : '누르면 새 바뀜이 저절로 나타납니다.';
	}

	dispose() {
		this.token++;
		this.disposed = true;
		clearTimeout(this.timer);
		document.removeEventListener('visibilitychange', this.wake);
		WV.events.off('tabs', this.wake);
	}

	// --- Filters ---

	/** change: some parts of the filter. panel: the panel it was made in shows it already */
	setFilter(change, { panel = false } = {}) {
		Object.assign(this.filter, change);
		this.showTagFilter();
		if (!panel) {
			if (!this.filterPanel.hidden) this.drawFilterPanel();
			if (!this.spacePanel.hidden) this.drawSpacePanel();
		}
		this.filterChanged();
		this.load(true);
	}

	/** Remembers the filter, and shows what is set */
	filterChanged() {
		const F = WV.changesFilter;
		const query = new URLSearchParams(F.toQuery(this.filter));
		if (this.remembers) {
			const key = WV.CONST.STORAGE_KEYS.CHANGES_TAB;
			WV.storage.set(key, Object.assign({}, WV.storage.get(key, {}), { [this.wiki]: query.toString() }));
		}
		this.view.setOpenUrl(WV.special.url(this.wiki, { base: WV.special.title(this.wiki, 'Recentchanges'), query }));
		const nsName = (id) => (this.namespaces.find((n) => n.id === id) || { name: String(id) }).name;
		const parts = F.summary(this.filter, F.groupsFor(this.wiki, this.me), nsName);
		if (this.filter.tag) parts.push({ key: 'tag', text: '태그: ' + (this.tagText(this.filter.tag) || this.filter.tag) });
		const start = F.defaults();
		const keys = F.GROUPS.map((g) => g.key).concat('namespaces', 'tag');
		const changed = keys.some((key) => String(this.filter[key]) !== String(start[key]));
		this.summaryEl.replaceChildren(
			...parts.map(({ key, text }) => WV.h('span', { class: 'wv2-rc-chip' }, WV.h('span', null, text),
				WV.h('button', {
					type: 'button', title: '이 조건 없애기', 'aria-label': text + ' 조건 없애기',
					onclick: () => this.setFilter(key === 'tag' ? { tag: '' } : key === 'namespaces' ? { namespaces: [], invert: false, associated: false } : { [key]: [] })
				}, WV.icon('close')))),
			changed ? this.action('기본 필터로', '봇, 분류 차이, 위키데이터 편집만 뺀 처음 상태로',
				() => this.setFilter(Object.fromEntries(keys.concat('invert', 'associated').map((key) => [key, start[key]])))) : '');
	}

	drawFilterPanel() {
		const groups = WV.changesFilter.groupsFor(this.wiki, this.me);
		this.filterPanel.replaceChildren(
			WV.h('p', { class: 'wv2-rc-help' }, '묶음에서 고른 것만 보여 줍니다. 아무것도 고르지 않은 묶음은 모두 보여 줍니다.'),
			WV.h('div', { class: 'wv2-rc-groups' }, groups.map((g) => WV.h('fieldset', { class: 'wv2-rc-group' },
				WV.h('legend', null, g.title),
				g.options.map(([name, label, help]) => {
					const option = this.checkbox(label, this.filter[g.key].includes(name), (on) => {
						const chosen = this.filter[g.key].filter((n) => n !== name).concat(on ? name : []);
						this.setFilter({ [g.key]: chosen }, { panel: true });
					});
					if (help) option.title = help;
					return option;
				})))));
	}

	drawSpacePanel() {
		const toggle = (key, label, title) => {
			const box = this.checkbox(label, this.filter[key], (on) => {
				this.filter[key] = on;
				// Without a namespace it makes no difference yet
				if (this.filter.namespaces.length) this.setFilter({}, { panel: true });
			});
			box.title = title;
			return box;
		};
		this.spacePanel.replaceChildren(
			WV.h('div', { class: 'wv2-rc-options' },
				toggle('invert', '고른 이름공간 빼고 보기', '고른 이름공간을 뺀 나머지를 보여 줍니다'),
				toggle('associated', '토론 짝도 함께', '문서를 고르면 그 토론도, 토론을 고르면 그 문서도')),
			WV.h('div', { class: 'wv2-rc-spaces' }, this.namespaces.map(({ id, name }) =>
				this.checkbox(name, this.filter.namespaces.includes(id), (on) => {
					const namespaces = this.filter.namespaces.filter((n) => n !== id).concat(on ? id : []).sort((a, b) => a - b);
					this.setFilter({ namespaces }, { panel: true });
				}))));
	}

	// --- Loading ---

	/** What the list needs to know of the wiki and the user, once */
	prepare() {
		if (!this.ready) {
			this.ready = (async () => {
				const [info, , me] = await Promise.all([WV.wiki.siteinfo(this.wiki), this.loadNames(), this.ownName()]);
				this.namespaces = Object.values(info.namespaces || {}).filter((n) => n.id >= 0).sort((a, b) => a.id - b.id)
					.map((n) => ({ id: n.id, name: n.id === 0 ? '(일반)' : n.name }));
				this.me = me;
				// An address may ask for what this wiki or a user without an account does not have
				const groups = WV.changesFilter.groupsFor(this.wiki, me).map((g) => g.key);
				WV.changesFilter.GROUPS.forEach((g) => {
					if (!groups.includes(g.key)) this.filter[g.key] = [];
				});
				this.filterChanged();
				if (!this.filterPanel.hidden) this.drawFilterPanel();
				if (!this.spacePanel.hidden) this.drawSpacePanel();
			})();
			this.ready.catch(() => { this.ready = null; }); // asked again with the next load
		}
		return this.ready;
	}

	/** The user's name on this wiki, or null */
	async ownName() {
		if (WV.wiki.isHome(this.wiki)) return mw.user.isAnon() ? null : mw.user.getName();
		try {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({ action: 'query', meta: 'userinfo', formatversion: 2 }));
			const user = res.query.userinfo;
			return user.anon ? null : user.name;
		} catch (e) {
			return null;
		}
	}

	/** One request for changes. @returns {Promise<{list: Object[], next: Object|null, now: string}|null>} */
	async ask(params) {
		const request = WV.changesFilter.params(this.filter, { ids: this.namespaces.map((n) => n.id), me: this.me });
		if (!request) return null;
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
			action: 'query',
			rcprop: 'title|ids|sizes|flags|user|parsedcomment|timestamp|loginfo|tags' + (WV.changesFilter.THRESHOLDS[this.wiki] ? '|oresscores' : ''),
			curtimestamp: 1,
			formatversion: 2
		}, request, params)));
		return { list: (res.query && res.query.recentchanges) || [], next: res.continue || null, now: res.curtimestamp };
	}

	/** Those of a list that match, each only once */
	async sift(list) {
		const F = WV.changesFilter;
		const filter = this.filter;
		let found = list.filter((c) => !this.seen.has(c.rcid) && c.title); // (no title: hidden by an administrator)
		list.forEach((c) => this.seen.add(c.rcid));
		found = found.filter((c) => F.matches(c, filter, this.wiki));
		if (F.needsUsers(filter)) {
			await this.loadUsers(found);
			found = found.filter((c) => F.matchesUser(c, filter, this.users.get(c.user)));
		}
		if (F.needsLatest(filter)) {
			const latest = await this.latestOf(found);
			found = found.filter((c) => F.matchesLatest(c, filter, latest.get(c.pageid)));
		}
		return found;
	}

	async loadUsers(changes) {
		const names = Array.from(new Set(changes.filter((c) => c.user && !c.anon && !c.temp && !this.users.has(c.user)).map((c) => c.user)));
		for (let i = 0; i < names.length; i += 50) {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query', list: 'users', ususers: names.slice(i, i + 50).join('|'), usprop: 'editcount|registration', formatversion: 2
			}));
			((res.query && res.query.users) || []).forEach((u) => this.users.set(u.name, u));
		}
	}

	/** @returns {Promise<Map<number, number>>} page -> its latest revision */
	async latestOf(changes) {
		const latest = new Map();
		const ids = Array.from(new Set(changes.filter((c) => c.pageid && (c.type === 'edit' || c.type === 'new')).map((c) => c.pageid)));
		for (let i = 0; i < ids.length; i += 50) {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query', prop: 'info', pageids: ids.slice(i, i + 50).join('|'), formatversion: 2
			}));
			((res.query && res.query.pages) || []).forEach((p) => latest.set(p.pageid, p.lastrevid));
		}
		return latest;
	}

	/** The list anew, or more of it at the end. A later load makes an earlier one void. */
	async load(reset) {
		const token = ++this.token;
		const { ROUNDS } = WV.CONST.CHANGES_TAB;
		this.loading = true;
		this.infoEl.replaceChildren(WV.loading.bar());
		this.olderButton.disabled = true;
		let scanned = 0;
		let found = [];
		try {
			await this.prepare();
			if (token !== this.token) return;
			const { limit } = this.filter;
			if (reset) {
				this.clear();
				this.end = new Date(Date.now() - this.filter.days * 24 * 60 * 60 * 1000).toISOString();
			} else {
				found = this.spare;
				this.spare = [];
			}
			const sifts = WV.changesFilter.sifts(this.filter);
			let next = reset ? {} : this.next;
			for (let i = 0; next && found.length < limit && i < ROUNDS; i++) {
				const answer = await this.ask(Object.assign({ rclimit: sifts ? 500 : limit, rcend: this.end }, next));
				if (token !== this.token) return;
				if (!answer) {
					next = null;
					break;
				}
				if (!this.since) this.since = (answer.list[0] && answer.list[0].timestamp) || answer.now;
				const matching = await this.sift(answer.list);
				if (token !== this.token) return;
				scanned += answer.list.length;
				found = found.concat(matching);
				next = this.next = answer.next;
			}
			this.next = next;
			this.spare = found.slice(limit);
			this.entries = this.entries.concat(found.slice(0, limit).map((c) => this.entry(c)));
			this.fails = 0;
			this.infoEl.textContent = this.outcome(Math.min(found.length, limit), scanned, sifts);
			this.layout();
			if (reset) this.scroller.scrollTop = 0;
		} catch (e) {
			if (token !== this.token) return;
			console.warn('WikiVault v2: recent changes not loaded', this.wiki, e);
			this.spare = found.concat(this.spare); // (found before the error: shown next time)
			this.infoEl.textContent = '불러오지 못했습니다. (' + ((e && e.message) || e) + ')';
			if (reset) {
				this.entries = [];
				this.layout();
			}
		}
		this.loading = false;
		this.lastPoll = Date.now();
		this.olderButton.disabled = false;
		this.olderButton.hidden = !this.next && !this.spare.length;
		this.offer();
		this.schedule();
	}

	/** The line over the list: when there is nothing, or a search among many changes ended early */
	outcome(count, scanned, sifts) {
		if (this.next && sifts && count < this.filter.limit) {
			return '바뀜 ' + scanned.toLocaleString('ko-KR') + '건을 살펴 조건에 맞는 ' + count + '건을 찾았습니다. 더 이전 것은 목록 아래의 단추로 이어서 찾습니다.';
		}
		return this.entries.length ? '' : '이 기간에 조건에 맞는 바뀜이 없습니다.';
	}

	// --- New changes ---

	canBeSeen() {
		return !this.disposed && !document.hidden && this.scroller.getClientRects().length > 0;
	}

	wait() {
		const { LIVE_MS, CHECK_MS, MAX_WAIT_MS } = WV.CONST.CHANGES_TAB;
		return Math.min(MAX_WAIT_MS, (this.live ? LIVE_MS : CHECK_MS) * 2 ** this.fails);
	}

	schedule() {
		clearTimeout(this.timer);
		if (!this.disposed) this.timer = setTimeout(() => this.tick(), this.wait());
	}

	async tick() {
		clearTimeout(this.timer);
		if (this.canBeSeen()) await this.poll();
		this.schedule();
	}

	/** Asks for what came since the newest change known (with an overlap: changes can come in late) */
	async poll() {
		if (this.loading || this.polling || !this.since || this.missed) {
			this.offer();
			return;
		}
		const token = this.token;
		this.polling = true;
		this.lastPoll = Date.now();
		try {
			const answer = await this.ask({
				rclimit: 500, rcend: new Date(Date.parse(this.since) - WV.CONST.CHANGES.OVERLAP_MS).toISOString()
			});
			if (answer && token === this.token) {
				const found = await this.sift(answer.list);
				if (token === this.token) {
					if (answer.list[0] && answer.list[0].timestamp > this.since) this.since = answer.list[0].timestamp;
					this.missed = !!answer.next;
					this.waiting = found.concat(this.waiting).sort(WV.changesFilter.newestFirst);
				}
			}
			this.fails = 0;
		} catch (e) {
			this.fails++;
			console.warn('WikiVault v2: new changes not loaded', this.wiki, e);
		}
		this.polling = false;
		if (token === this.token && !this.disposed) this.offer();
	}

	/** Shows the new changes if nothing keeps them back, else the button for them */
	offer() {
		if (this.disposed || this.loading) return;
		const count = this.waiting.length;
		const held = this.pointerInside || !!this.rowsEl.querySelector(':focus-visible');
		if ((count || this.missed) && this.live && !held) {
			this.reveal(false);
			return;
		}
		this.pendingButton.hidden = !count && !this.missed;
		this.pendingButton.textContent = this.missed ? '새 바뀜이 많습니다. 목록 다시 불러오기' : '새 바뀜 ' + count + '건 보기';
	}

	/** The new changes on top. asked: by the button, so they are to be seen */
	reveal(asked) {
		if (this.missed) {
			this.load(true);
			return;
		}
		const fresh = this.waiting.map((c) => this.entry(c));
		this.waiting = [];
		this.pendingButton.hidden = true;
		if (!fresh.length) return;
		fresh.forEach((e) => e.el.classList.add('wv2-change-fresh'));
		setTimeout(() => fresh.forEach((e) => e.el.classList.remove('wv2-change-fresh')), 3000); // or unfolding a group marks them again
		let old = this.entries;
		if (String(WV.changesFilter.active(this.filter, 'lastRevision')) === 'latest') {
			const newest = new Map();
			fresh.forEach(({ rev }) => newest.set(rev.pageid, Math.max(rev.revid || 0, newest.get(rev.pageid) || 0)));
			old = old.filter(({ rev }) => rev.type === 'log' || !(newest.get(rev.pageid) > rev.revid));
		}
		this.entries = fresh.concat(old).sort((a, b) => WV.changesFilter.newestFirst(a.rev, b.rev));
		const extra = this.entries.splice(WV.CONST.CHANGES_TAB.MAX_ROWS);
		if (extra.length) {
			this.spare = extra.map((e) => e.rev).concat(this.spare);
			this.olderButton.hidden = false;
		}
		this.infoEl.textContent = '';
		const top = this.scroller.getBoundingClientRect().top;
		const reading = !asked && (this.rowsEl.getBoundingClientRect().top < top || this.entries.some((e) => e.detailsEl && !e.detailsEl.hidden));
		// What is being read stays in its place: the first row in view that does not go up itself
		const places = reading ? Array.from(this.rowsEl.querySelectorAll(':scope > ul > li'), (el) => ({ el, box: el.getBoundingClientRect() }))
			.filter(({ box }) => box.bottom > top) : [];
		this.layout();
		const titles = new Set(fresh.map((e) => e.rev.title));
		const mark = places.find(({ el }) => el.isConnected && !titles.has(el.dataset.title));
		if (mark) this.scroller.scrollTop += mark.el.getBoundingClientRect().top - mark.box.top;
		if (asked) this.scroller.scrollTop = 0;
	}

	/** After an edit made from here (57-history-actions.js) */
	async edited() {
		await this.poll();
		this.reveal(false);
	}

	// --- Rows ---

	/**
	 * Makes nodes the children of parent without touching those already in their place, so
	 * that open changes keep their scrolling and the focus stays.
	 */
	arrange(parent, nodes) {
		const wanted = new Set(nodes);
		Array.from(parent.childNodes).forEach((n) => {
			if (!wanted.has(n)) n.remove();
		});
		let at = parent.firstChild;
		nodes.forEach((n) => {
			if (n === at) at = at.nextSibling;
			else parent.insertBefore(n, at);
		});
	}

	layout() {
		const days = new Map();
		this.entries.forEach((e) => {
			const day = WV.historyText.day(e.rev.timestamp).text;
			if (!days.has(day)) days.set(day, []);
			days.get(day).push(e);
		});
		const nodes = [];
		days.forEach((entries, day) => {
			if (!this.dayEls.has(day)) this.dayEls.set(day, { el: this.dayHeading(entries[0].rev.timestamp), list: WV.h('ul') });
			const { el, list } = this.dayEls.get(day);
			nodes.push(el, list);
			this.arrange(list, this.filter.grouped ? this.groupRows(day, entries) : entries.map((e) => e.el));
		});
		this.arrange(this.rowsEl, nodes);
	}

	entry(change) {
		const rev = Object.assign({}, change, { parentid: change.old_revid || 0 });
		if (rev.type === 'external' && rev.user) rev.user = rev.user.replace(/^wikidata>/, '');
		const e = { rev, tagsEl: WV.h('span', { class: 'wv2-hist-tags' }) };
		e.el = WV.h('li', { class: 'wv2-rc-row', dataset: { title: rev.title } });
		e.toggle = WV.h('button', { type: 'button', class: 'wv2-hist-toggle', onclick: () => this.toggleDetails(e) }, WV.icon('chevron'));
		const comment = this.changeComment(rev);
		const flags = this.flags([rev.type === 'new' && ['새', '새 문서'], rev.minor && ['잔', '사소한 편집'], rev.bot && ['봇', '봇 편집']]);
		const edit = rev.type === 'edit' || rev.type === 'new';
		const target = rev.logparams && rev.logparams.target_title;
		e.el.append(
			e.toggle,
			WV.h('span', { class: 'wv2-hist-links' }, this.changeLinks(rev)),
			this.timeEl(rev.timestamp),
			WV.h('span', { class: 'wv2-rc-title' }, flags, this.titleLink(rev.title), target ? [' → ', this.titleLink(target)] : null),
			WV.h('span', { class: 'wv2-hist-delta' }, edit && typeof rev.newlen === 'number' ? this.size(rev.newlen - (rev.oldlen || 0)) : ''),
			WV.h('span', { class: 'wv2-hist-user' }, WV.icon('user'), this.author(rev), this.authorLinks(rev)),
			WV.h('div', { class: 'wv2-hist-text' },
				rev.type === 'log' ? WV.h('span', { class: 'wv2-sp-log wv2-rc-kind' }, this.logText(rev)) : null,
				comment ? WV.h('span', { class: 'wv2-hist-about', title: comment.textContent }, comment) : null,
				e.tagsEl));
		this.drawTags(e);
		this.showToggle(e);
		return e;
	}

	timeEl(iso) {
		const date = new Date(iso);
		return WV.h('span', { class: 'wv2-hist-time', title: date.toLocaleString('ko-KR') },
			date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
	}

	titleLink(title) {
		const link = this.page(title);
		link.title = title;
		return link;
	}

	/** 차이 and 역사, or what there is instead */
	changeLinks(rev) {
		const none = (text) => WV.h('span', { class: 'wv2-sp-muted' }, text);
		if (rev.type === 'log') return [this.special('기록', 'Log', rev.logtype)];
		if (rev.type === 'external') {
			// The API does not say which revision of the item it was
			return [WV.h('a', {
				href: 'https://www.wikidata.org/wiki/Special:ItemByTitle/' + this.wiki + '/' + mw.util.wikiUrlencode(rev.title),
				target: '_blank', rel: 'noopener', title: '위키데이터 항목 (새 브라우저 탭)'
			}, '항목'), this.historyLink(rev.title)];
		}
		const diff = rev.parentid && rev.revid ? this.diff(rev.revid, rev.parentid, '차이') : none('차이');
		return rev.type === 'categorize' ? [diff] : [diff, this.historyLink(rev.title)];
	}

	historyLink(title) {
		return WV.h('a', {
			href: WV.wikiUrl(this.wiki, title, { action: 'history' }),
			onclick: (e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
				e.preventDefault();
				WV.special.openAbout(this.wiki, 'History', title, e.currentTarget);
			}
		}, '역사');
	}

	/** '이동', '차단 (1일)', '차단 · 차단 해제' */
	logText(rev) {
		const kind = WV.recentChanges.logLabel(rev.logtype);
		// ('가입 · 생성' says nothing more)
		const plain = rev.logaction === rev.logtype || rev.logtype === 'newusers';
		const action = plain ? '' : WV.specialLists.LOG_ACTIONS[rev.logaction] || rev.logaction || '';
		const duration = rev.logparams && rev.logparams['duration-l10n'];
		return kind + (action ? ' · ' + action : '') + (duration ? ' (' + duration + ')' : '');
	}

	/** Who made the change; Wikidata's users are users there */
	author(rev, whole) {
		if (rev.type !== 'external' || !rev.user) return this.userName(rev, whole);
		return WV.h('a', {
			href: 'https://www.wikidata.org/wiki/Special:Contributions/' + mw.util.wikiUrlencode(rev.user),
			target: '_blank', rel: 'noopener', title: rev.user + ' (위키데이터에서의 기여, 새 브라우저 탭)'
		}, whole ? rev.user : WV.historyText.shortName(rev.user));
	}

	/** 토론 and 기여 (the name of an IP or a temporary account leads to its edits already) */
	authorLinks(rev) {
		if (!rev.user || rev.type === 'external') return [];
		const links = [this.talkLink(rev)];
		if (this.isNamed(rev)) {
			const edits = this.special('기여', 'Contributions', rev.user);
			edits.classList.add('wv2-hist-talk', 'wv2-rc-edits');
			links.push(edits);
		}
		return links;
	}

	changeComment(rev) {
		const span = this.comment(rev);
		if (!span || rev.type !== 'external') return span;
		// Wikidata's summaries begin with a code for the kind of edit ("wbsetclaim-create:2||1"), and
		// their links lead to items and properties, which this wiki does not have
		span.querySelectorAll('.autocomment').forEach((el) => el.remove());
		span.querySelectorAll('a.new').forEach((a) => {
			const title = new URL(a.href).searchParams.get('title');
			if (title) a.href = 'https://www.wikidata.org/wiki/' + mw.util.wikiUrlencode(title);
			a.classList.remove('new');
			a.removeAttribute('title');
		});
		return span.textContent.trim() ? span : null;
	}

	// --- Changes of a page as one row ---

	groupRows(day, entries) {
		const byId = new Map(entries.map((e) => [e.rev.rcid, e]));
		return WV.changesFilter.groups(entries.map((e) => e.rev)).map((group) => {
			const members = group.changes.map((c) => byId.get(c.rcid));
			if (members.length === 1) return members[0].el;
			const key = day + ' ' + group.key;
			if (!this.groupEls.has(key)) {
				const g = { key, head: WV.h('div', { class: 'wv2-rc-row wv2-rc-head' }), list: WV.h('ul') };
				g.el = WV.h('li', { class: 'wv2-rc-pages', dataset: { title: members[0].rev.title } }, g.head, g.list);
				this.groupEls.set(key, g);
			}
			const g = this.groupEls.get(key);
			this.drawGroup(g, group, members);
			this.arrange(g.list, members.map((e) => e.el));
			return g.el;
		});
	}

	drawGroup(g, group, members) {
		const { rev } = members[0];
		const count = members.length;
		const log = rev.type === 'log';
		const toggle = WV.h('button', {
			type: 'button', class: 'wv2-hist-toggle',
			onclick: () => {
				if (!this.openGroups.delete(g.key)) this.openGroups.add(g.key);
				show();
			}
		}, WV.icon('chevron'));
		const show = () => {
			const open = this.openGroups.has(g.key);
			g.list.hidden = !open;
			toggle.title = open ? '접기' : '바뀜 ' + count + '건 펼치기';
			toggle.setAttribute('aria-label', toggle.title);
			toggle.setAttribute('aria-expanded', String(open));
		};
		const diff = group.from && group.to ? this.diff(group.to, group.from, '차이') : null;
		if (diff) diff.title = '바뀜 ' + count + '건을 모두 합친 차이';
		const links = log ? this.changeLinks(rev) : rev.type === 'categorize' ? [WV.h('span', { class: 'wv2-sp-muted' }, '차이')]
			: rev.type === 'external' ? this.changeLinks(rev) : [diff || WV.h('span', { class: 'wv2-sp-muted' }, '차이'), this.historyLink(rev.title)];
		const isNew = group.changes.some((c) => c.type === 'new');
		const people = group.users.map(([name, n]) => (name ? WV.historyText.shortName(name.replace(/^wikidata>/, '')) : '(숨겨진 사용자)') + (n > 1 ? ' ×' + n : ''));
		const focused = g.head.contains(document.activeElement) && document.activeElement.classList.contains('wv2-hist-toggle');
		g.head.replaceChildren(
			toggle,
			WV.h('span', { class: 'wv2-hist-links' }, links),
			this.timeEl(rev.timestamp),
			WV.h('span', { class: 'wv2-rc-title' }, this.flags([isNew && ['새', '새 문서']]),
				log ? this.special('기록: ' + WV.recentChanges.logLabel(rev.logtype), 'Log', rev.logtype) : this.titleLink(rev.title)),
			WV.h('span', { class: 'wv2-hist-delta' }, this.size(group.delta)),
			WV.h('span', { class: 'wv2-rc-count' }, '바뀜 ' + count + '건'),
			WV.h('div', { class: 'wv2-hist-text' }, WV.h('span', { class: 'wv2-hist-about wv2-sp-comment', title: people.join(', ') }, people.join(', '))));
		if (focused) toggle.focus();
		show();
	}

	// --- Unfolding a row ---

	/** What the row had to cut, what can be done with the edit, and the changes (again after an error) */
	async toggleDetails(e) {
		if (e.detailsEl) {
			e.detailsEl.hidden = !e.detailsEl.hidden;
			this.showToggle(e);
			if (e.detailsEl.hidden || !e.diffFailed) return;
		} else {
			e.diffEl = WV.h('div');
			e.actionsEl = WV.h('p', { class: 'wv2-rc-actions' });
			e.detailsEl = WV.h('div', { class: 'wv2-hist-changes' }, this.info(e), e.actionsEl, e.diffEl);
			this.drawTags(e);
			e.el.append(e.detailsEl);
			this.showToggle(e);
		}
		const { rev } = e;
		if (rev.type !== 'edit' && rev.type !== 'new') return;
		new WV.ChangeActions(this, e).load();
		if (!rev.parentid) {
			e.diffEl.replaceChildren(WV.h('p', { class: 'wv2-hist-note' }, '이 편집으로 새로 만든 문서입니다.'));
			return;
		}
		e.diffFailed = false;
		e.diffEl.replaceChildren(WV.loading.bar());
		try {
			const { element } = await WV.revisionDiff.load(this.wiki, { fromrev: rev.parentid, torev: rev.revid });
			e.diffEl.replaceChildren(element);
		} catch (err) {
			e.diffEl.replaceChildren(WV.revisionDiff.error(err));
			e.diffFailed = true;
		}
	}

	info(e) {
		const { rev } = e;
		const comment = this.changeComment(rev);
		e.allTagsEl = WV.h('p', { class: 'wv2-hist-alltags' });
		const guesses = WV.changesFilter.groupsFor(this.wiki, this.me).filter((g) => g.scores).map((g) => {
			const level = WV.changesFilter.levels(rev, g.key, this.wiki).pop();
			return level && g.title + ': ' + g.options.find((o) => o[0] === level)[1] +
				' (' + (g.key === 'damaging' ? '문제 있는 편집일 확률 ' : '선의일 확률 ') + Math.round(rev.oresscores[g.key].true * 100) + '%)';
		}).filter(Boolean);
		const target = rev.logparams && rev.logparams.target_title;
		return WV.h('div', { class: 'wv2-hist-info' },
			target ? WV.h('p', null, this.titleLink(rev.title), ' → ', this.titleLink(target)) : null,
			WV.h('p', { class: 'wv2-hist-who' }, WV.icon('user'), this.author(rev, true), this.authorLinks(rev)),
			comment ? WV.h('p', null, comment) : null,
			guesses.length ? WV.h('p', { class: 'wv2-rc-guess' }, guesses.join(' · ')) : null,
			e.allTagsEl);
	}
};

/**
 * What can be done with one edit of the list. It is the "view" 57-history-actions.js gets: the
 * user's rights and the page's latest revision are asked for when the row is unfolded.
 */
WV.ChangeActions = class {
	constructor(list, entry) {
		this.list = list;
		this.entry = entry;
		this.wiki = list.wiki;
		this.title = entry.rev.title;
		this.rights = new Set();
		this.ip = undefined;
	}

	can(right) {
		return this.rights.has(right);
	}

	async load() {
		try {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query', prop: 'info', pageids: this.entry.rev.pageid, intestactions: 'edit', meta: 'userinfo', uiprop: 'rights', formatversion: 2
			}));
			const page = (res.query.pages && res.query.pages[0]) || {};
			const user = res.query.userinfo || {};
			this.title = page.title || this.title; // it may have been moved since
			this.latestId = page.lastrevid || null;
			this.canEdit = !page.missing && !!(page.actions && page.actions.edit);
			this.rights = new Set(user.rights || []);
			this.anon = !!user.anon;
			this.me = this.anon ? null : user.name || null;
			this.draw();
		} catch (e) {
			console.warn('WikiVault v2: rights for a change not loaded', e);
		}
	}

	draw() {
		const { rev } = this.entry;
		this.entry.actionsEl.replaceChildren(...this.list.revisionTools(rev, this).filter(Boolean), this.ipPart(rev) || '');
	}

	ipPart(rev) {
		if (!rev.user || !this.list.isTemp(rev) || !WV.historyActions.canSeeIps(this)) return null;
		if (this.ip === undefined) {
			return this.list.action('IP 표시', '이 편집에 쓰인 IP 주소를 위키에 묻습니다. 위키에 열람 기록이 남을 수 있습니다.',
				() => WV.historyActions.revealIps(this, [rev]));
		}
		return this.ip ? this.list.special(this.ip, 'Contributions', this.ip) : WV.h('span', { class: 'wv2-sp-muted' }, '(IP 기록 없음)');
	}

	showIps(found) {
		this.ip = found.get(this.entry.rev.revid) || null;
		this.draw();
	}

	redrawRevision() {
		this.draw();
	}

	edited() {
		const tab = WV.tabs.findByUri(WV.uri.wiki(this.wiki, this.title));
		if (tab && !tab.dirty && typeof tab.view.refresh === 'function') tab.view.refresh();
		this.load();
		return this.list.edited();
	}
};
