// The 새 문서 tab: 특수:새문서 of every wiki, drawn from the API (list=recentchanges, rctype=new).
//
//   search    that of the wiki's own page (29-new-pages-text.js): namespace, user, tag, size, what is
//             hidden. 특수:새문서?… sets it, 위키백과에서 열기 takes it along. Besides 손볼 곳: only
//             articles without a category, without links to them …, which that page cannot find.
//   rows      time, page, size, who made it, what it lacks and the summary. The wiki is asked what the
//             pages are like now, 50 in a request (loadStates), after the rows are drawn or, when the
//             filter needs it, before. As on the wiki's page the size is that of now, and a page that
//             was moved has its new title, and the first one behind it. 사용자별로 묶기 puts what a user
//             made on a day in one row.
//   moved     옮겨 온 문서도 (off at first) puts articles that were moved from 사용자: or 초안: among the
//             others, at the time of the move. Each request for new pages is followed by one or two for
//             the moves in the same stretch of time (movesIn).
//   unfolded  how the page begins, with its picture; its categories, links and languages; what was
//             changed since it was made
//   patrol    who may see what was patrolled gets a mark at the pages that were not, and 점검
//   live, and how more is loaded: 56-special-stream.js
//
// The wiki keeps recent changes for 30 days. Older pages are in its log of pages made
// (특수:기록?type=create), which the end of the list leads to.

WV.NewPagesView = class extends WV.StreamList {
	static get NOUN() { return '항목'; }
	static get LIVE_KEY() { return WV.CONST.STORAGE_KEYS.NEW_PAGES_LIVE; }
	static get TIMES() { return WV.CONST.LOG_TAB; }

	constructor(view, parts) {
		super(view, parts);
		this.filter = WV.newPagesText.fromQuery(parts.query, parts.sub);
		this.grouped = !!WV.storage.get(WV.CONST.STORAGE_KEYS.NEW_PAGES_GROUPED, false);
	}

	clear() {
		super.clear();
		this.states = new Map(); // page id -> what the page is like now
		this.movedPages = new Set(); // ids of those already in the list (one may be moved twice)
	}

	// --- Layout ---

	heading() {
		const links = [this.special('문서 만들기 기록', 'Log', '', { type: 'create' }), this.special('새 파일', 'Newimages')];
		if (!WV.special.inTab(this.wiki, 'Newimages')) this.outside(links[1]);
		return [super.heading('새 문서'), WV.h('nav', { class: 'wv2-uc-links', 'aria-label': '관련 문서' }, links)];
	}

	controls() {
		const N = WV.newPagesText;
		this.lackButtons = N.lacksOf(this.wiki).map(([name, label, title]) => {
			const el = WV.h('button', { type: 'button', class: 'wv2-log-type', title: title + '\n이런 일반 문서만 보기', onclick: () => this.toggleLack(name) }, label);
			return { name, el };
		});
		this.spaceSelect = this.namespaceSelect(this.filter.namespace, (namespace) => this.setFilter({ namespace }));
		this.spaceSelect.setAttribute('aria-label', '이름공간');
		const go = () => this.setFilter({ user: this.userInput.value.trim() });
		const [userInput, users] = this.nameInput('user', '만든 사용자', this.filter.user, go);
		this.userInput = userInput;
		this.limitSelect = this.select(N.LIMITS.map((n) => [n, n + '개씩']), this.filter.limit, (v) => this.setFilter({ limit: Number(v) }));
		this.limitSelect.setAttribute('aria-label', '한 번에 보여 줄 개수');
		const grouped = this.checkbox('사용자별로 묶기', this.grouped, (on) => {
			this.grouped = on;
			WV.storage.set(WV.CONST.STORAGE_KEYS.NEW_PAGES_GROUPED, on);
			this.layout();
		});
		grouped.title = '같은 날 한 사용자가 만든 문서를 한 줄로 묶습니다';
		const moved = this.checkbox('옮겨 온 문서도', this.filter.moved, (on) => this.setFilter({ moved: on }));
		this.movedBox = moved.firstElementChild;
		this.movedLabel = moved;
		const panel = this.newPanel();
		const more = this.opener('자세히', panel, () => this.syncControls());
		this.drawPanel(panel);
		return WV.h('div', null,
			WV.h('div', { class: 'wv2-log-quick', role: 'group', 'aria-label': '손볼 곳이 있는 문서' },
				WV.h('span', { class: 'wv2-np-label' }, '손볼 곳'), this.lackButtons.map((b) => b.el)),
			WV.h('div', { class: 'wv2-special-controls' },
				WV.h('span', { class: 'wv2-hist-group' }, this.spaceSelect, userInput, users, this.button('보기', go)),
				WV.h('span', { class: 'wv2-hist-group' }, more, this.limitSelect),
				moved, grouped, this.createLiveButton()));
	}

	drawPanel(panel) {
		const field = (label, ...els) => WV.h('div', { class: 'wv2-log-field' }, WV.h('span', null, label), ...els);
		this.boxes = {};
		const box = (name, label, title, change) => {
			const el = this.checkbox(label, this.filter[name], change || ((on) => this.setFilter({ [name]: on })));
			if (title) el.title = title;
			this.boxes[name] = el.firstElementChild;
			this.boxes[name].wrapper = el;
			return el;
		};
		const hides = WV.newPagesText.HIDES.map(([name, label]) => box(name, label));
		const size = () => {
			const value = this.sizeInput.value.trim();
			this.setFilter({ size: Number(value) > 0 ? String(Math.floor(Number(value))) : '' });
		};
		this.sizeInput = WV.h('input', {
			type: 'number', min: 0, step: 100, class: 'wv2-special-input wv2-np-size', 'aria-label': '크기 (바이트)', placeholder: '바이트', value: this.filter.size, onchange: size
		});
		this.sizeSelect = this.select([['min', '바이트 이상'], ['max', '바이트 이하']], this.filter.sizeMode, (sizeMode) => {
			if (this.filter.size) this.setFilter({ sizeMode });
			else this.filter.sizeMode = sizeMode;
		});
		this.sizeSelect.setAttribute('aria-label', '크기의 기준');
		this.tagSelect = this.select([['', '태그: 전체']], '', (tag) => this.setFilter({ tag }));
		this.tagSelect.setAttribute('aria-label', '태그');
		const invert = box('tagInvert', '이 태그가 붙은 것을 빼고 보기', '', (on) => {
			if (this.filter.tag) this.setFilter({ tagInvert: on });
			else this.filter.tagInvert = on;
		});
		this.toInput = this.dateInput('이 날까지 만든 문서', this.filter.to, (to) => this.setFilter({ to }));
		this.orderSelect = this.select([['', '최신 문서부터'], ['1', '오래된 문서부터']], '', (v) => this.setFilter({ oldest: !!v }));
		this.orderSelect.setAttribute('aria-label', '순서');
		panel.replaceChildren(
			field('이름공간', box('invert', '고른 이름공간 빼고 보기', '고른 이름공간을 뺀 나머지를 보여 줍니다'), box('associated', '토론 짝도 함께', '문서를 고르면 그 토론도, 토론을 고르면 그 문서도')),
			field('숨기기', hides),
			field('지금 크기', this.sizeInput, this.sizeSelect),
			field('태그', this.tagSelect, invert),
			field('만든 날', this.toInput, '까지', this.orderSelect));
	}

	/** The boxes as the filter says */
	syncControls() {
		const { filter, boxes } = this;
		this.lackButtons.forEach(({ name, el }) => el.setAttribute('aria-pressed', String(filter.lacks.includes(name))));
		this.spaceSelect.value = filter.namespace;
		this.userInput.value = filter.user;
		this.limitSelect.value = String(filter.limit);
		const takesMoved = WV.newPagesText.takesMoved(filter);
		this.movedBox.checked = filter.moved;
		this.movedBox.disabled = !takesMoved;
		this.movedLabel.title = takesMoved ? '사용자 문서나 초안으로 쓴 뒤 일반 문서로 옮긴 것도 옮긴 때에 맞추어 함께 보여 줍니다' : '이름공간이 (일반)일 때 쓸 수 있습니다';
		Object.entries(boxes).forEach(([name, el]) => { el.checked = filter[name]; });
		boxes.invert.disabled = boxes.associated.disabled = !filter.namespace;
		boxes.hideliu.disabled = !!filter.user;
		boxes.hideliu.wrapper.title = filter.user ? '사용자를 정하면 쓰이지 않습니다' : 'IP 사용자와 임시 계정이 만든 문서만 봅니다';
		boxes.hidepatrolled.wrapper.hidden = !this.seesPatrol();
		this.sizeInput.value = filter.size;
		this.sizeSelect.value = filter.sizeMode;
		this.toInput.value = filter.to;
		this.orderSelect.value = filter.oldest ? '1' : '';
		this.showTagFilter();
	}

	start() {
		this.endEl = WV.h('p', { class: 'wv2-hist-note', hidden: true });
		this.olderButton.after(this.endEl);
		this.syncControls();
		this.loadTags();
		this.load(true);
	}

	// --- Filters ---

	setFilter(change) {
		const { filter } = this;
		Object.assign(filter, change);
		if (!filter.tag) filter.tagInvert = false;
		if (!filter.namespace) filter.invert = filter.associated = false;
		if (!WV.newPagesText.takesMoved(filter)) filter.moved = false;
		// Only articles are looked at for what they lack
		if (!change.lacks && (filter.namespace !== '0' || filter.invert)) filter.lacks = [];
		this.syncControls();
		this.filterChanged();
		this.load(true);
	}

	toggleLack(name) {
		const { lacks } = this.filter;
		this.setFilter({
			lacks: lacks.includes(name) ? lacks.filter((l) => l !== name) : lacks.concat(name), namespace: '0', invert: false, associated: false
		});
	}

	filterChanged() {
		const N = WV.newPagesText;
		this.view.setOpenUrl(WV.special.url(this.wiki, { base: WV.special.title(this.wiki, 'Newpages'), query: N.toQuery(this.filter) }));
		this.showLive();
		const start = N.defaults();
		const back = (keys) => Object.fromEntries(keys.map((key) => [key, start[key]]));
		const set = N.summary(this.filter, { spaceName: (id) => this.spaceName(id), tagName: (t) => this.tagText(t) || t });
		this.summaryEl.replaceChildren(...set.map(({ keys, text }) => this.chip(text, () => this.setFilter(back(keys)))),
			set.length > 1 ? this.action('모두 지우기', '조건을 모두 없애고 처음 목록으로', () => this.setFilter(back(set.flatMap((s) => s.keys)))) : '');
	}

	canGrow() {
		return !this.filter.to && !this.filter.oldest;
	}

	olderLabel() {
		return '새 문서 더 보기';
	}

	emptyText() {
		return '조건에 맞는 새 문서가 없습니다.';
	}

	// --- Loading ---

	/** May the user see which pages were patrolled? (The wiki refuses the whole request otherwise.) */
	seesPatrol() {
		return this.can('patrol') || this.can('patrolmarks');
	}

	prepare() {
		if (!this.ready) {
			this.ready = (async () => {
				await Promise.all([this.loadMe(), this.loadSpaces(), this.loadNames()]);
				if (!this.seesPatrol()) this.filter.hidepatrolled = false;
				this.syncControls();
				this.filterChanged();
			})();
			this.ready.catch(() => { this.ready = null; });
		}
		return this.ready;
	}

	sifts() {
		return WV.newPagesText.sifts(this.filter);
	}

	/** When the pages have to be looked at first, not too many at once: each 50 are a request */
	batch() {
		return WV.newPagesText.needsState(this.filter) ? Math.max(150, this.filter.limit) : super.batch();
	}

	async ask({ limit, end, next }) {
		const request = WV.newPagesText.params(this.filter, { ids: this.namespaces.map((n) => n.id), patrol: this.seesPatrol() });
		if (!request) return null;
		if (end) request.rcend = end;
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
			action: 'query',
			rcprop: 'title|ids|sizes|flags|user|parsedcomment|timestamp|tags|redirect' + (this.seesPatrol() ? '|patrolled' : '') +
				(WV.changesFilter.THRESHOLDS[this.wiki] ? '|oresscores' : ''),
			rclimit: limit, curtimestamp: 1, formatversion: 2
		}, request, next.rc)));
		const list = (res.query && res.query.recentchanges) || [];
		const last = list[list.length - 1];
		// The stretch of time this answer is about: to its last page, or as far as the list goes
		const until = res.continue && last ? last.timestamp : request.rcend || (this.filter.oldest ? undefined : this.monthAgo());
		const moves = await this.movesIn(next.until || request.rcstart || (this.filter.oldest ? this.monthAgo() : undefined), until);
		return {
			list: moves.length ? list.concat(moves).sort((a, b) => this.newestFirst(a, b) * (this.filter.oldest ? -1 : 1)) : list,
			next: res.continue ? { rc: res.continue, until } : null,
			now: res.curtimestamp
		};
	}

	/** The wiki keeps new pages that long */
	monthAgo() {
		return new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
	}

	/** Articles moved from 사용자: and 초안: between two times, if they are wanted */
	async movesIn(start, end) {
		const N = WV.newPagesText;
		const lists = await Promise.all(N.moveParams(this.filter, this.namespaces.map((n) => n.id), start, end).map(async (request) => {
			const found = [];
			let next = {};
			for (let part = 0; next && part < WV.CONST.NEW_PAGES.PARTS; part++) {
				const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
					action: 'query', leprop: 'ids|title|type|user|timestamp|parsedcomment|details|tags', lelimit: 500, formatversion: 2
				}, request, next)));
				found.push(...((res.query && res.query.logevents) || []));
				next = res.continue || null;
			}
			return found;
		}));
		return lists.flat().map(N.fromMove).filter(Boolean);
	}

	idOf(item) {
		return WV.newPagesText.idOf(item);
	}

	newestFirst(a, b) {
		return WV.newPagesText.newestFirst(a, b);
	}

	async sift(list) {
		const N = WV.newPagesText;
		const fresh = this.unseen(list);
		const { states, filter } = this;
		fresh.forEach((item) => {
			if (item.moved) item.temp = this.isTemp(item); // (the log does not say it)
		});
		await this.loadStates(N.needsState(filter) ? fresh : fresh.filter((item) => item.moved), states, filter.lacks.includes('links'));
		return fresh.filter((item) => {
			if (!N.matches(item, filter, states.get(item.pageid), this.wiki)) return false;
			if (!item.moved) return true;
			const known = this.movedPages.has(item.pageid);
			this.movedPages.add(item.pageid);
			return !known;
		});
	}

	/**
	 * What the pages of some items are like now: those not known yet.
	 * @param {Map} [states] those of the list as it was when asked
	 * @param {boolean} [links] also how many articles link to them: the slow part, left for the pages
	 *   that get a row unless the filter needs it. Until then a state has links: undefined.
	 */
	async loadStates(items, states = this.states, links = true) {
		const unknown = (id) => id && (!states.has(id) || (links && states.get(id).links === undefined));
		const ids = Array.from(new Set(items.map((i) => i.pageid))).filter(unknown);
		const chunks = [];
		for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
		const work = async () => {
			while (chunks.length) await this.askStates(chunks.shift(), states, links);
		};
		await Promise.all(Array.from({ length: WV.CONST.NEW_PAGES.AT_ONCE }, work));
	}

	/** One request about at most 50 pages; a long answer comes in parts */
	async askStates(ids, states, links) {
		const found = new Map(); // (told only when whole)
		let next = {};
		for (let part = 0; next && part < WV.CONST.NEW_PAGES.PARTS; part++) {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
				action: 'query', pageids: ids.join('|'), prop: 'info|pageprops|categories|langlinkscount' + (links ? '|linkshere' : ''),
				ppprop: 'disambiguation|wikibase_item', clprop: 'hidden', cllimit: 'max', formatversion: 2
			}, links ? { lhprop: 'pageid', lhnamespace: 0, lhshow: '!redirect', lhlimit: 'max' } : null, next)));
			WV.newPagesText.readStates((res.query && res.query.pages) || [], found);
			next = res.continue || null;
		}
		found.forEach((state, id) => {
			if (!links) state.links = undefined;
			// Cut off: a page with no links so far may have some. Categories come in full long before.
			else if (next && !state.links) state.links = null;
			states.set(id, state);
		});
	}

	/** After rows were drawn: what the pages are like, and where older ones are */
	async drawn() {
		const more = this.next || this.spare.length;
		this.endEl.hidden = !!more || this.filter.oldest;
		if (!this.endEl.hidden) {
			const query = { type: 'create' };
			if (this.filter.user) query.user = this.filter.user;
			this.endEl.replaceChildren('최근 30일 동안 만든 문서만 여기에 나옵니다. 더 오래된 것은 ', this.special('문서 만들기 기록', 'Log', '', query), '에서 볼 수 있습니다.');
		}
		const { states } = this;
		const waiting = this.entries.filter(({ rev }) => rev.pageid && (!states.has(rev.pageid) || states.get(rev.pageid).links === undefined));
		if (!waiting.length) return;
		try {
			await this.loadStates(waiting.map((e) => e.rev), states);
		} catch (e) {
			console.warn('WikiVault v2: state of the new pages not loaded', this.wiki, e); // (the list works without)
			return;
		}
		if (!this.disposed && states === this.states) waiting.forEach((e) => this.drawState(e));
	}

	// --- Rows ---

	entry(item) {
		const rev = Object.assign({}, item, { parentid: 0 });
		const e = {
			rev,
			titleEl: WV.h('span', { class: 'wv2-rc-title' }),
			sizeEl: WV.h('span', { class: 'wv2-hist-delta wv2-np-bytes' }),
			lacksEl: WV.h('span', { class: 'wv2-np-lacks' }),
			tagsEl: WV.h('span', { class: 'wv2-hist-tags' }),
			toolsEl: WV.h('span', { class: 'wv2-hist-tools' })
		};
		e.el = WV.h('li', { class: 'wv2-rc-row wv2-np-row', dataset: { title: rev.title } });
		e.toggle = this.createToggle(e);
		const comment = this.comment(rev);
		const about = comment && WV.h('span', { class: 'wv2-hist-about', title: comment.textContent }, this.withoutPrefix(comment));
		e.el.append(e.toggle, this.timeEl(rev.timestamp), e.titleEl, e.sizeEl,
			WV.h('span', { class: 'wv2-hist-user' }, WV.icon('user'), this.userName(rev), this.authorLinks(rev)),
			WV.h('div', { class: 'wv2-hist-text' }, e.lacksEl, about, e.tagsEl, e.toolsEl));
		this.drawState(e);
		this.drawTags(e);
		this.drawTools(e);
		this.showToggle(e);
		return e;
	}

	/** kowiki's own summary of a page made without one begins with what the whole list is about */
	withoutPrefix(comment) {
		const first = comment.firstChild;
		if (WV.wiki.isHome(this.wiki) && first && first.nodeType === Node.TEXT_NODE) first.data = first.data.replace(/^새 문서: /, '');
		return comment;
	}

	stateOf(e) {
		return this.states.get(e.rev.pageid);
	}

	/** The title as it is now */
	titleOf(e) {
		const state = this.stateOf(e);
		return (state && state.title) || e.rev.title;
	}

	/** What may have changed since the page was made, and what it lacks */
	drawState(e) {
		const { rev } = e;
		const state = this.stateOf(e);
		const title = this.titleOf(e);
		const link = this.titleLink(title);
		if (state && state.missing) link.classList.add('new');
		e.titleEl.replaceChildren(
			...this.flags([rev.moved && ['옮', '사용자 문서나 초안에서 옮겨 온 문서 (시각과 사용자는 옮긴 때의 것)'], rev.unpatrolled && ['!', '아직 점검하지 않은 문서'], rev.bot && ['봇', '봇이 만든 문서'],
				(state ? state.redirect : rev.redirect) && ['넘', '넘겨주기 문서']]),
			link,
			state && state.disambiguation ? WV.h('span', { class: 'wv2-np-first' }, '동음이의') : '',
			title !== rev.title ? WV.h('span', { class: 'wv2-np-first', title: (rev.moved ? '옮기기 전 제목: ' : '처음 제목: ') + rev.title }, '← ' + rev.title) : '');
		e.sizeEl.textContent = state && state.missing ? '' : WV.newPagesText.sizeOf(rev, state).toLocaleString('ko-KR');
		e.sizeEl.title = '바이트';
		e.lacksEl.replaceChildren(...(state && state.missing ? [WV.h('span', { class: 'wv2-log-kind wv2-tone-minus' }, '삭제됨')]
			: this.lackBadges(state)));
	}

	lackBadges(state) {
		const lacking = WV.newPagesText.lacking(state, this.wiki);
		return WV.newPagesText.LACKS.filter(([name]) => lacking.includes(name)).reverse().map(([name, label, title, short]) => WV.h('button', {
			type: 'button', class: 'wv2-log-kind' + (name === 'deletion' ? ' wv2-tone-minus' : name === 'item' ? '' : ' wv2-tone-warn'),
			title: title + '\n이런 문서만 보기', onclick: () => { if (!this.filter.lacks.includes(name)) this.toggleLack(name); }
		}, short || label));
	}

	showToggle(e) {
		super.showToggle(e);
		if (!e.detailsEl || e.detailsEl.hidden) e.toggle.title = '펼치기: 문서의 첫머리, 분류, 할 수 있는 일';
	}

	rowTools(rev, view) {
		return [this.patrolTool(rev), this.thanks(rev, view)];
	}

	revisionTools(rev, view) {
		return [this.patrolTool(rev), ...super.revisionTools(rev, view)];
	}

	dayRows(day, entries) {
		if (!this.grouped) return super.dayRows(day, entries);
		const byId = new Map(entries.map((e) => [this.idOf(e.rev), e]));
		return WV.newPagesText.byUser(entries.map((e) => e.rev)).map((items) => {
			const members = items.map((rev) => byId.get(this.idOf(rev)));
			if (members.length === 1) return members[0].el;
			const { rev } = members[0];
			const titles = members.map((e) => this.titleOf(e)).join(', ');
			return this.groupRow(day + ' ' + rev.user, members, [
				this.timeEl(rev.timestamp),
				WV.h('span', { class: 'wv2-rc-title' }, '새 문서 ' + members.length + '개'),
				WV.h('span', { class: 'wv2-hist-delta wv2-np-bytes' }),
				WV.h('span', { class: 'wv2-hist-user' }, WV.icon('user'), this.userName(rev), this.authorLinks(rev)),
				WV.h('div', { class: 'wv2-hist-text' }, WV.h('span', { class: 'wv2-hist-about wv2-sp-comment', title: titles }, titles))
			], 'wv2-np-row');
		});
	}

	// --- Patrol ---

	patrolTool(rev) {
		if (!rev.unpatrolled || !this.can('patrol')) return null;
		return this.action('점검', '이 문서를 점검한 것으로 표시', (event) => this.patrol(rev, event.currentTarget));
	}

	async patrol(rev, button) {
		button.disabled = true;
		try {
			await WV.historyActions.post({ wiki: this.wiki, anon: !this.me }, 'patrol', { action: 'patrol', rcid: rev.rcid });
		} catch (err) {
			button.disabled = false;
			await WV.historyActions.failed('점검', err);
			return;
		}
		rev.unpatrolled = false;
		rev.patrolled = true;
		WV.notify('"' + rev.title + '" 문서를 점검한 것으로 표시했습니다.', { type: 'success' });
		const e = this.entries.find((x) => x.rev === rev);
		if (!e) return;
		this.drawState(e);
		this.drawTools(e);
		if (e.actions) e.actions.draw();
	}

	// --- Unfolding a row ---

	info(e) {
		const { rev } = e;
		const comment = this.comment(rev);
		e.allTagsEl = WV.h('p', { class: 'wv2-hist-alltags' });
		e.factsEl = WV.h('div', { class: 'wv2-al-facts' });
		e.linksEl = WV.h('p', { class: 'wv2-rc-actions' });
		return WV.h('div', { class: 'wv2-hist-info' },
			WV.h('p', { class: 'wv2-hist-who' }, WV.icon('user'), this.userName(rev, true), this.authorLinks(rev)),
			comment ? WV.h('p', null, comment) : null,
			e.factsEl, this.guesses(rev), e.allTagsEl, e.linksEl);
	}

	async toggleDetails(e) {
		const first = !e.detailsEl;
		await super.toggleDetails(e);
		if (first || (e.pageFailed && !e.detailsEl.hidden)) await this.showPage(e);
	}

	drawFacts(e) {
		const { rev } = e;
		const state = this.stateOf(e);
		const title = this.titleOf(e);
		const only = (user) => this.setFilter(Object.assign(WV.newPagesText.defaults(), { limit: this.filter.limit, namespace: '', user }));
		const gone = !state || state.missing;
		e.linksEl.replaceChildren(...[
			!gone && this.special('편집', 'EditPage', title),
			this.historyLink(title),
			rev.revid && this.special(rev.moved ? '옮길 때의 판' : '만들 때의 판', 'PermanentLink', String(rev.revid)),
			!gone && rev.revid && state.lastrevid > rev.revid && this.diff(state.lastrevid, rev.revid, rev.moved ? '옮긴 뒤 바뀐 내용' : '만든 뒤 바뀐 내용'),
			this.action('이 문서의 기록', '이동, 보호, 삭제 등', () => WV.special.openLog(this.wiki, title)),
			rev.user && rev.user !== this.filter.user && this.action('이 사용자가 만든 문서', rev.user + '의 새 문서를 모두 보기', () => only(rev.user))
		].filter(Boolean));
		if (gone) return;
		const bytes = (n) => n.toLocaleString('ko-KR') + '바이트';
		const shown = state.categories.filter((c) => !c.hidden);
		const none = (text) => WV.h('span', { class: 'wv2-sp-muted' }, text);
		const facts = [
			['크기', bytes(state.length) + (typeof rev.newlen === 'number' && state.length !== rev.newlen ? ' (만들 때 ' + bytes(rev.newlen) + ')' : '')],
			['가리키는 일반 문서', this.action(typeof state.links === 'number' ? state.links.toLocaleString('ko-KR') + '개' : '보기', '이 문서를 가리키는 문서 보기',
				() => WV.special.openAbout(this.wiki, 'Whatlinkshere', title))],
			state.ns === 0 && ['다른 언어', state.languages + '개'],
			state.ns === 0 && ['위키데이터', state.item ? WV.h('a', {
				href: 'https://www.wikidata.org/wiki/' + state.item, target: '_blank', rel: 'noopener', title: '위키데이터 항목 (새 브라우저 탭)'
			}, state.item) : none('연결 안 됨')],
			title !== rev.title && (rev.moved ? ['옮기기 전', this.titleLink(rev.title)] : ['처음 제목', rev.title]),
			['분류', shown.length ? shown.flatMap((c, i) => [i ? ' · ' : '', this.link(c.name, WV.uri.wiki(this.wiki, c.title), WV.wikiUrl(this.wiki, c.title))]) : none('없음')]
		].filter(Boolean);
		e.factsEl.replaceChildren(WV.h('dl', null, facts.map(([name, value]) => WV.h('div', null, WV.h('dt', null, name), WV.h('dd', null, value)))));
	}

	/** How the page begins now */
	async showPage(e) {
		const { rev } = e;
		e.pageFailed = false;
		e.diffEl.replaceChildren(WV.loading.bar());
		try {
			const [res] = await Promise.all([WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query', pageids: rev.pageid, redirects: 1, prop: 'extracts|pageimages|description', exintro: 1, explaintext: 1, exchars: 600,
				piprop: 'thumbnail', pithumbsize: 240, formatversion: 2
			})), this.loadStates([rev])]);
			if (this.disposed) return;
			this.drawFacts(e);
			const query = res.query || {};
			const page = (query.pages && query.pages[0]) || { missing: true };
			const target = query.redirects && query.redirects[0];
			const note = (...text) => WV.h('p', { class: 'wv2-hist-note' }, ...text);
			if (target) {
				e.diffEl.replaceChildren(note('넘겨주기 문서입니다. → ', this.titleLink(target.to)));
				return;
			}
			if (page.missing) {
				e.diffEl.replaceChildren(note('이 문서는 이제 없습니다.'));
				return;
			}
			const text = (page.extract || '').trim();
			e.diffEl.replaceChildren(WV.h('div', { class: 'wv2-np-page' },
				page.thumbnail ? WV.h('img', { src: page.thumbnail.source, alt: '', loading: 'lazy' }) : null,
				WV.h('div', null,
					page.description ? WV.h('p', { class: 'wv2-sp-muted' }, page.description) : null,
					text && text !== '...' ? WV.h('p', { class: 'wv2-np-text' }, text) : note('머리말에 보여 줄 글이 없습니다.'))));
		} catch (err) {
			e.pageFailed = true;
			this.drawFacts(e);
			e.diffEl.replaceChildren(WV.revisionDiff.error(err));
		}
	}
};
