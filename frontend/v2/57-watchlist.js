// The tab 주시문서에 대한 바뀜 목록: 특수:주시문서목록 of every wiki, the changes of the pages the user
// watches. It is the 최근 바뀜 tab (57-changes-tab.js) with another source, list=watchlist: same
// filters, rows, groups and live updates. What is different:
//
//   filters   they start as the user's preferences on kowiki say (주시문서 목록 there), as on the
//             wiki itself: so mostly only the latest change of each page. 안 본 바뀜 is one of them.
//             The API cannot filter by tag here: that is sorted out in the tab.
//   seen      the wiki remembers which changes of a watched page the user has not seen. They have a
//             dot. Opening the page or a change from here, or unfolding the change, tells the wiki,
//             as looking at it there would; 모두 본 것으로 표시 does so for every page.
//   ★         at the right end of each row: no longer watch the page. The row stays until the list is
//             loaded again, with a ☆ to take it back.
// Only for users with an account.

WV.WatchlistView = class extends WV.ChangesView {
	static get LIVE_KEY() { return WV.CONST.STORAGE_KEYS.WATCHLIST_TAB_LIVE; }
	static get FILTER_KEY() { return WV.CONST.STORAGE_KEYS.WATCHLIST_TAB; }
	static get TIMES() { return WV.CONST.WATCHLIST_TAB; }
	static get PAGE() { return 'Watchlist'; }
	static get DEFAULTS_HELP() { return '위키백과 환경 설정의 주시문서 목록과 같은 처음 상태로'; }
	// Of other wikis the preferences are not known: what Wikipedias give a new user
	static get PREFERENCES() { return { watchlistdays: 3, wllimit: 250, watchlisthidecategorization: 1 }; }

	constructor(view, parts) {
		super(view, parts);
		this.loggedOut = WV.wiki.isHome(this.wiki) && !mw.user.isNamed();
		this.unwatched = new Set(); // pages (pairKey) no longer watched since they were listed
		this.offWatched = WV.events.on('watched', (wiki, title, watched) => this.watchedChanged(wiki, title, watched));
	}

	dispose() {
		this.offWatched();
		super.dispose();
	}

	// --- Layout ---

	heading() {
		return WV.StreamList.prototype.heading.call(this, '주시문서에 대한 바뀜 목록');
	}

	controls() {
		this.seenButton = this.button('모두 본 것으로 표시', () => this.markAllSeen());
		this.seenButton.title = '모든 주시문서의 바뀜을 본 것으로 표시';
		this.seenButton.disabled = this.loggedOut;
		const edit = this.special('주시문서 편집', 'EditWatchlist');
		edit.title = '주시하는 문서를 모두 보고 고르기';
		if (!WV.wiki.isHome(this.wiki)) this.outside(edit);
		return WV.h('div', null, super.controls(), WV.h('div', { class: 'wv2-wl-actions' }, this.seenButton, edit));
	}

	// --- Filters ---

	defaults() {
		const option = WV.wiki.isHome(this.wiki) ? (name) => mw.user.options.get(name) : (name) => this.constructor.PREFERENCES[name];
		return WV.changesFilter.watchDefaults(option);
	}

	/** Everything is said, as the wiki's page starts from the preferences */
	toQuery() {
		const latest = String(WV.changesFilter.active(this.filter, 'lastRevision')) === 'latest';
		return Object.assign(WV.changesFilter.toQuery(this.filter, true), { extended: latest ? '0' : '1' });
	}

	groups() {
		return WV.changesFilter.groupsFor(this.wiki, this.me, true);
	}

	/** The wiki itself leaves out all but the latest revisions */
	sifted() {
		const latest = String(WV.changesFilter.active(this.filter, 'lastRevision')) === 'latest';
		return latest ? Object.assign({}, this.filter, { lastRevision: [] }) : this.filter;
	}

	sifts() {
		return super.sifts() || !!this.filter.tag;
	}

	// --- Loading ---

	canGrow() {
		return !this.loggedOut;
	}

	async prepare() {
		await super.prepare();
		this.loggedOut = !this.me || this.isTemp({ user: this.me });
		this.seenButton.disabled = this.loggedOut;
		this.showLive();
	}

	async ask({ limit, end, next }) {
		if (this.loggedOut) return null;
		const request = WV.changesFilter.watchParams(this.filter, { ids: this.namespaces.map((n) => n.id), me: this.me });
		if (!request) return null;
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
			action: 'query',
			wlprop: 'ids|title|flags|user|parsedcomment|timestamp|sizes|loginfo|tags|notificationtimestamp' +
				(WV.changesFilter.THRESHOLDS[this.wiki] ? '|oresscores' : ''),
			curtimestamp: 1,
			formatversion: 2,
			wllimit: limit,
			wlend: end
		}, request, next)));
		const list = (res.query && res.query.watchlist) || [];
		// (they come without a number of their own)
		list.forEach((c) => { c.rcid = [c.type, c.logid || c.revid || '', c.timestamp, c.title, c.user].join(':'); });
		return { list, next: res.continue || null, now: res.curtimestamp };
	}

	async sift(list) {
		const { tag } = this.filter;
		const found = await super.sift(list);
		return tag ? found.filter((c) => (c.tags || []).includes(tag)) : found;
	}

	newestFirst(a, b) {
		return a.timestamp === b.timestamp ? (b.revid || 0) - (a.revid || 0) : a.timestamp < b.timestamp ? 1 : -1;
	}

	emptyText() {
		return this.loggedOut ? '로그인해야 볼 수 있습니다.' : '이 기간에 조건에 맞는 주시문서의 바뀜이 없습니다.';
	}

	// --- Rows ---

	entry(change) {
		const e = super.entry(change);
		const { rev } = e;
		const title = e.el.querySelector('.wv2-rc-title');
		e.dotEl = this.dot();
		title.prepend(e.dotEl);
		this.onOpen(title.querySelector('a'), () => this.saw(rev));
		if (this.isEdit(rev) && rev.parentid) this.onOpen(e.el.querySelector('.wv2-hist-links a'), () => this.saw(rev, rev.revid));
		this.showSeen(e);
		return e;
	}

	groupCells(group, members) {
		const cells = super.groupCells(group, members);
		const { rev } = members[0];
		const [links, , title] = cells;
		if (members.some((e) => this.isUnseen(e.rev))) title.prepend(this.dot());
		if (rev.type === 'log') return cells; // (of several pages)
		this.onOpen(title.querySelector('a'), () => this.saw(rev));
		if (group.from && group.to) this.onOpen(links.querySelector('a'), () => this.saw(rev, group.to));
		cells[cells.length - 1].append(WV.h('span', { class: 'wv2-hist-tools' }, this.star(rev)));
		return cells;
	}

	rowTools(rev, view) {
		return [...super.rowTools(rev, view), this.star(rev)];
	}

	/** Opened with any button or key */
	onOpen(link, run) {
		if (!link) return;
		link.addEventListener('click', run);
		link.addEventListener('auxclick', (e) => {
			if (e.button === 1) run();
		});
	}

	async toggleDetails(e) {
		const done = super.toggleDetails(e);
		if (!e.detailsEl.hidden && this.isEdit(e.rev)) this.saw(e.rev, e.rev.revid);
		await done;
	}

	// --- Seen or not ---

	dot() {
		return WV.h('span', { class: 'wv2-wl-dot', role: 'img', title: '아직 안 본 바뀜', 'aria-label': '아직 안 본 바뀜' });
	}

	isUnseen(rev) {
		return !!rev.notificationtimestamp && rev.timestamp >= rev.notificationtimestamp;
	}

	showSeen(e) {
		const unseen = this.isUnseen(e.rev);
		e.dotEl.hidden = !unseen;
		e.el.classList.toggle('wv2-wl-unseen', unseen);
	}

	/** Every item known, shown or not yet */
	items() {
		return [...this.entries.map((e) => e.rev), ...this.spare, ...this.waiting];
	}

	/** These were seen now, as the wiki was told */
	setSeen(items) {
		items.forEach((rev) => { rev.notificationtimestamp = ''; });
		this.entries.forEach((e) => this.showSeen(e));
		if (this.filter.grouped) this.layout();
	}

	/** The page was looked at, or its changes up to a revision */
	async saw(rev, upTo) {
		const items = this.items().filter((r) => r.title === rev.title && this.isUnseen(r) && (!upTo || !(r.revid > upTo)));
		if (!items.length) return;
		try {
			await this.postSeen(Object.assign({ titles: rev.title }, upTo ? { newerthanrevid: upTo } : {}));
		} catch (e) {
			console.warn('WikiVault v2: change not marked as seen', this.wiki, rev.title, e);
			return;
		}
		if (!this.disposed) this.setSeen(items);
	}

	async markAllSeen() {
		const ok = await WV.dialog.confirm('모든 주시문서의 바뀜을 본 것으로 표시할까요? 지금 목록에 없는 문서도 포함되며, 되돌릴 수 없습니다.', {
			title: '모두 본 것으로 표시', okLabel: '모두 표시'
		});
		if (!ok) return;
		const items = this.items();
		this.seenButton.disabled = true;
		try {
			await this.postSeen({ entirewatchlist: 1 });
			if (!this.disposed) this.setSeen(items);
			WV.notify('모든 바뀜을 본 것으로 표시했습니다.', { type: 'success' });
		} catch (e) {
			WV.notify('본 것으로 표시하지 못했습니다. (' + ((e && e.message) || e) + ')', { type: 'error' });
		}
		this.seenButton.disabled = false;
	}

	postSeen(params) {
		return WV.wiki.call(WV.wiki.api(this.wiki).postWithToken('csrf', Object.assign({ action: 'setnotificationtimestamp', formatversion: 2 }, params)));
	}

	// --- 주시 해제 ---

	/** The same for a page and its talk page, which are watched together */
	pairKey(title) {
		const colon = title.indexOf(':');
		const prefix = colon === -1 ? null : title.slice(0, colon);
		const space = prefix && this.namespaces.find((n) => n.id !== 0 && n.name === prefix);
		return space ? (space.id - (space.id % 2)) + ':' + title.slice(colon + 1) : '0:' + title;
	}

	star(rev) {
		const watched = !this.unwatched.has(this.pairKey(rev.title));
		const label = watched ? '주시 해제' : '다시 주시';
		return WV.h('button', {
			type: 'button',
			class: 'wv2-wl-star',
			title: label + ': ' + rev.title,
			'aria-label': label,
			'aria-pressed': String(watched),
			onclick: (e) => this.toggleWatch(e.currentTarget, rev.title, !watched)
		}, WV.icon(watched ? 'starOn' : 'star'));
	}

	async toggleWatch(button, title, watched) {
		button.disabled = true;
		try {
			await WV.watching.set(this.wiki, title, watched); // ('watched': the stars are drawn again)
			WV.notify(title + ': ' + (watched ? '주시문서 목록에 추가했습니다.' : '주시문서 목록에서 뺐습니다.'), { type: 'success', tag: 'wv2-page-mark' });
		} catch (e) {
			button.disabled = false;
			WV.notify(title + ': 주시 여부를 바꾸지 못했습니다. (' + ((e && e.message) || e) + ')', { type: 'error', tag: 'wv2-page-mark' });
		}
	}

	/** From here or from the page's own tab */
	watchedChanged(wiki, title, watched) {
		if (wiki !== this.wiki) return;
		const key = this.pairKey(title);
		if (watched) this.unwatched.delete(key);
		else this.unwatched.add(key);
		this.entries.forEach((e) => {
			if (this.pairKey(e.rev.title) === key) this.drawTools(e);
		});
		if (this.filter.grouped) this.layout();
	}
};
