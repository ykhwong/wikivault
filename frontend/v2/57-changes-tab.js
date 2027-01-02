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
//             user, summary and one tag, at the right end 감사 표현 and 일괄 되돌리기. 문서별로
//             묶기 puts the changes of a page on a day in one row. The unfolded part has what the
//             row had to cut, the changes, and all that can be done with the edit: also 편집 취소
//             and IP 표시 (57-history-actions.js). Who may roll back gets the latest revisions of
//             the pages asked for after the rows are drawn (loadLatest).
//   live, and how more is loaded: 56-special-stream.js

WV.ChangesView = class extends WV.StreamList {
	static get NOUN() { return '바뀜'; }
	static get LIVE_KEY() { return WV.CONST.STORAGE_KEYS.CHANGES_TAB_LIVE; }
	static get FILTER_KEY() { return WV.CONST.STORAGE_KEYS.CHANGES_TAB; }
	static get PAGE() { return 'Recentchanges'; }
	static get TIMES() { return WV.CONST.CHANGES_TAB; }
	static get DEFAULTS_HELP() { return '봇, 분류 차이, 위키데이터 편집만 뺀 처음 상태로'; }

	constructor(view, parts) {
		super(view, parts);
		const query = parts.query.toString();
		this.remembers = !query && !parts.sub;
		const kept = this.remembers && WV.storage.get(this.constructor.FILTER_KEY, {})[this.wiki];
		this.filter = WV.changesFilter.fromQuery(new URLSearchParams(kept || query), parts.sub, this.defaults());
		this.users = new Map();   // name -> { editcount, registration }
		this.ready = null;        // promise: what is asked once for the tab
	}

	clear() {
		super.clear();
		this.latest = new Map();  // page -> its latest revision, for 일괄 되돌리기
	}

	// --- Layout ---

	heading() {
		return super.heading('최근 바뀜');
	}

	start() {
		this.tagsReady = this.loadTags();
		this.load(true);
	}

	controls() {
		const F = WV.changesFilter;
		this.filterPanel = this.newPanel();
		this.spacePanel = this.newPanel();
		this.filterButton = this.opener('필터', this.filterPanel, () => this.drawFilterPanel());
		this.spaceButton = this.opener('이름공간', this.spacePanel, () => this.drawSpacePanel());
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
		return WV.h('div', { class: 'wv2-special-controls' },
			WV.h('span', { class: 'wv2-hist-group' }, this.filterButton, this.spaceButton, this.tagSelect),
			WV.h('span', { class: 'wv2-hist-group' }, this.daysSelect, this.limitSelect),
			grouped, this.createLiveButton());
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

	/** The filter to start from */
	defaults() {
		return WV.changesFilter.defaults();
	}

	/** The filter as the query of the wiki's page (an object) */
	toQuery() {
		return WV.changesFilter.toQuery(this.filter);
	}

	/** The groups of filters this user is offered on this wiki */
	groups() {
		return WV.changesFilter.groupsFor(this.wiki, this.me);
	}

	/** The same list on the wiki itself. @param {URLSearchParams} query */
	wikiUrl(query) {
		return WV.special.url(this.wiki, { base: WV.special.title(this.wiki, this.constructor.PAGE), query });
	}

	/** Remembers the filter, and shows what is set */
	filterChanged() {
		const F = WV.changesFilter;
		const query = new URLSearchParams(this.toQuery());
		if (this.remembers) {
			const key = this.constructor.FILTER_KEY;
			WV.storage.set(key, Object.assign({}, WV.storage.get(key, {}), { [this.wiki]: query.toString() }));
		}
		this.view.setOpenUrl(this.wikiUrl(query));
		const parts = F.summary(this.filter, this.groups(), (id) => this.spaceName(id));
		if (this.filter.tag) parts.push({ key: 'tag', text: '태그: ' + (this.tagText(this.filter.tag) || this.filter.tag) });
		const start = this.defaults();
		const keys = F.GROUPS.map((g) => g.key).concat('namespaces', 'tag');
		const changed = keys.some((key) => String(this.filter[key]) !== String(start[key]));
		this.summaryEl.replaceChildren(
			...parts.map(({ key, text }) => this.chip(text,
				() => this.setFilter(key === 'tag' ? { tag: '' } : key === 'namespaces' ? { namespaces: [], invert: false, associated: false } : { [key]: [] }))),
			changed ? this.action('기본 필터로', this.constructor.DEFAULTS_HELP,
				() => this.setFilter(Object.fromEntries(keys.concat('invert', 'associated').map((key) => [key, start[key]])))) : '');
	}

	drawFilterPanel() {
		const groups = this.groups();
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
		this.drawSpaces(this.spacePanel);
	}

	// --- Loading ---

	/** What the list needs to know of the wiki and the user, once */
	prepare() {
		if (!this.ready) {
			this.ready = (async () => {
				await Promise.all([this.loadMe(), this.loadSpaces(), this.loadNames()]);
				this.rowsEl.classList.toggle('wv2-rc-tooled', !!this.me && !this.isTemp({ user: this.me }));
				// An address may ask for what this wiki or a user without an account does not have
				const groups = this.groups().map((g) => g.key);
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

	/** One request for changes. @returns {Promise<{list: Object[], next: Object|null, now: string}|null>} */
	async ask({ limit, end, next }) {
		const request = WV.changesFilter.params(this.filter, { ids: this.namespaces.map((n) => n.id), me: this.me });
		if (!request) return null;
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
			action: 'query',
			rcprop: 'title|ids|sizes|flags|user|parsedcomment|timestamp|loginfo|tags' + (WV.changesFilter.THRESHOLDS[this.wiki] ? '|oresscores' : ''),
			curtimestamp: 1,
			formatversion: 2,
			rclimit: limit,
			rcend: end
		}, request, next)));
		return { list: (res.query && res.query.recentchanges) || [], next: res.continue || null, now: res.curtimestamp };
	}

	/** The filter as far as it is for sift(): a list may leave out what the wiki has sorted out */
	sifted() {
		return this.filter;
	}

	/** Those of a list that match, each only once */
	async sift(list) {
		const F = WV.changesFilter;
		const filter = this.sifted();
		// (no title: hidden by an administrator)
		let found = this.unseen(list).filter((c) => c.title && F.matches(c, filter, this.wiki));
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
		const ids = Array.from(new Set(changes.filter((c) => c.pageid && this.isEdit(c)).map((c) => c.pageid)));
		for (let i = 0; i < ids.length; i += 50) {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query', prop: 'info', pageids: ids.slice(i, i + 50).join('|'), formatversion: 2
			}));
			((res.query && res.query.pages) || []).forEach((p) => latest.set(p.pageid, p.lastrevid));
		}
		return latest;
	}

	/**
	 * 일괄 되돌리기 is for the latest revision of a page only: asks for those of the pages with a
	 * change newer than what is known, and of the page just edited from here, if any.
	 */
	async loadLatest(edited) {
		if (!this.can('rollback')) return;
		const { latest } = this;
		const pages = new Set(this.entries.map((e) => e.rev).filter((r) => this.isEdit(r) && r.pageid &&
			(r.pageid === edited || !(latest.get(r.pageid) >= r.revid))).map((r) => r.pageid));
		if (!pages.size) return;
		const rows = this.entries.filter((e) => pages.has(e.rev.pageid));
		pages.forEach((id) => latest.delete(id));
		rows.forEach((e) => this.drawTools(e)); // (an older one has it no more)
		try {
			(await this.latestOf(rows.map((e) => e.rev))).forEach((revid, id) => latest.set(id, revid || Infinity)); // (deleted: none)
		} catch (e) {
			console.warn('WikiVault v2: latest revisions not loaded', this.wiki, e);
			return;
		}
		if (!this.disposed && latest === this.latest) rows.forEach((e) => this.drawTools(e));
	}

	sifts() {
		return WV.changesFilter.sifts(this.sifted());
	}

	oldest() {
		return new Date(Date.now() - this.filter.days * 24 * 60 * 60 * 1000).toISOString();
	}

	emptyText() {
		return '이 기간에 조건에 맞는 바뀜이 없습니다.';
	}

	/** With 최신판 only the newest change of a page stays */
	kept(old, fresh) {
		if (String(WV.changesFilter.active(this.filter, 'lastRevision')) !== 'latest') return old;
		const newest = new Map();
		fresh.forEach(({ rev }) => newest.set(rev.pageid, Math.max(rev.revid || 0, newest.get(rev.pageid) || 0)));
		return old.filter(({ rev }) => rev.type === 'log' || !(newest.get(rev.pageid) > rev.revid));
	}

	drawn() {
		this.loadLatest();
	}

	/** After an edit made from here (57-history-actions.js) */
	async edited(entry) {
		await super.edited(entry);
		this.loadLatest(entry.rev.pageid); // (the filter may keep the new edit out of the list)
	}

	// --- Rows ---

	isEdit(rev) {
		return rev.type === 'edit' || rev.type === 'new';
	}

	rowTools(rev, view) {
		if (!this.isEdit(rev)) return [];
		return [this.thanks(rev, view), this.latest.get(rev.pageid) === rev.revid ? this.rollback(rev, view) : null];
	}

	dayRows(day, entries) {
		return this.filter.grouped ? this.groupRows(day, entries) : super.dayRows(day, entries);
	}

	entry(change) {
		const rev = Object.assign({}, change, { parentid: change.old_revid || 0 });
		if (rev.type === 'external' && rev.user) rev.user = rev.user.replace(/^wikidata>/, '');
		const e = { rev, tagsEl: WV.h('span', { class: 'wv2-hist-tags' }), toolsEl: WV.h('span', { class: 'wv2-hist-tools' }) };
		e.el = WV.h('li', { class: 'wv2-rc-row', dataset: { title: rev.title } });
		e.toggle = this.createToggle(e);
		const comment = this.changeComment(rev);
		const flags = this.flags([rev.type === 'new' && ['새', '새 문서'], rev.minor && ['잔', '사소한 편집'], rev.bot && ['봇', '봇 편집']]);
		const target = rev.logparams && rev.logparams.target_title;
		e.el.append(
			e.toggle,
			WV.h('span', { class: 'wv2-hist-links' }, this.changeLinks(rev)),
			this.timeEl(rev.timestamp),
			WV.h('span', { class: 'wv2-rc-title' }, flags, this.titleLink(rev.title), target ? [' → ', this.titleLink(target)] : null),
			WV.h('span', { class: 'wv2-hist-delta' }, this.isEdit(rev) && typeof rev.newlen === 'number' ? this.size(rev.newlen - (rev.oldlen || 0)) : ''),
			WV.h('span', { class: 'wv2-hist-user' }, WV.icon('user'), this.author(rev), this.authorLinks(rev)),
			WV.h('div', { class: 'wv2-hist-text' },
				rev.type === 'log' ? WV.h('span', { class: 'wv2-sp-log wv2-rc-kind' }, this.logText(rev)) : null,
				comment ? WV.h('span', { class: 'wv2-hist-about', title: comment.textContent }, comment) : null,
				e.tagsEl, e.toolsEl));
		this.drawTags(e);
		this.drawTools(e);
		this.showToggle(e);
		return e;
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

	/** '이동', '차단 (1일)', '차단 · 차단 해제' */
	logText(rev) {
		const kind = WV.recentChanges.logLabel(rev.logtype);
		// ('가입 · 생성' says nothing more)
		const plain = rev.logaction === rev.logtype || rev.logtype === 'newusers';
		const action = plain ? '' : WV.logText.ACTIONS[rev.logaction] || rev.logaction || '';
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
			return this.groupRow(day + ' ' + group.key, members, this.groupCells(group, members));
		});
	}

	groupCells(group, members) {
		const { rev } = members[0];
		const count = members.length;
		const log = rev.type === 'log';
		const diff = group.from && group.to ? this.diff(group.to, group.from, '차이') : null;
		if (diff) diff.title = '바뀜 ' + count + '건을 모두 합친 차이';
		const links = log ? this.changeLinks(rev) : rev.type === 'categorize' ? [WV.h('span', { class: 'wv2-sp-muted' }, '차이')]
			: rev.type === 'external' ? this.changeLinks(rev) : [diff || WV.h('span', { class: 'wv2-sp-muted' }, '차이'), this.historyLink(rev.title)];
		const isNew = group.changes.some((c) => c.type === 'new');
		const people = group.users.map(([name, n]) => (name ? WV.historyText.shortName(name.replace(/^wikidata>/, '')) : '(숨겨진 사용자)') + (n > 1 ? ' ×' + n : ''));
		return [
			WV.h('span', { class: 'wv2-hist-links' }, links),
			this.timeEl(rev.timestamp),
			WV.h('span', { class: 'wv2-rc-title' }, this.flags([isNew && ['새', '새 문서']]),
				log ? this.special('기록: ' + WV.recentChanges.logLabel(rev.logtype), 'Log', rev.logtype) : this.titleLink(rev.title)),
			WV.h('span', { class: 'wv2-hist-delta' }, this.size(group.delta)),
			WV.h('span', { class: 'wv2-rc-count' }, '바뀜 ' + count + '건'),
			WV.h('div', { class: 'wv2-hist-text' }, WV.h('span', { class: 'wv2-hist-about wv2-sp-comment', title: people.join(', ') }, people.join(', ')))
		];
	}

	// --- Unfolding a row ---

	info(e) {
		const { rev } = e;
		const comment = this.changeComment(rev);
		e.allTagsEl = WV.h('p', { class: 'wv2-hist-alltags' });
		const target = rev.logparams && rev.logparams.target_title;
		return WV.h('div', { class: 'wv2-hist-info' },
			target ? WV.h('p', null, this.titleLink(rev.title), ' → ', this.titleLink(target)) : null,
			WV.h('p', { class: 'wv2-hist-who' }, WV.icon('user'), this.author(rev, true), this.authorLinks(rev)),
			comment ? WV.h('p', null, comment) : null,
			this.guesses(rev),
			e.allTagsEl);
	}
};
