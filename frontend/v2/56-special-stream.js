// A list of what happened on the wiki, newest first, that grows at both ends: older rows by a
// button, new ones by themselves. Common to the 최근 바뀜 (57-changes-tab.js), 링크 최근 바뀜
// (57-linked-changes.js), 기록 (57-log-tab.js) and 편집 필터 기록 tabs (57-abuse-log.js).
//
//   loading   what the wiki cannot filter by is sorted out here (sift): more is then asked for, in at
//             most ROUNDS requests at a time, until enough match.
//   live      with 실시간 업데이트 new rows come in by themselves, every LIVE_MS; without, they
//             are looked for every CHECK_MS and wait behind a button. Only while the tab can be
//             seen. Rows do not move under the mouse or the keyboard focus (they wait behind the
//             button, too), and what is being read stays where it is.
//   groups    several entries as one row that unfolds into them (groupRow)
//
// A list that extends this one says:
//   static get NOUN()       '바뀜', '기록': what its entries are called (ending in a consonant)
//   static get LIVE_KEY()   the storage key of 실시간 업데이트
//   static get TIMES()      { LIVE_MS, CHECK_MS }
//   heading(), controls()   the title (nodes) and the element with the boxes
//   filterChanged()         shows what is set, and sets the address of 위키백과에서 열기
//   prepare()               asked before the first load: what has to be known once
//   ask({ limit, end, next })  one request: { list: newest first, next, now }, null: nothing can match
//   idOf(item), sift(list)  which of them are new to the list and match (default: all new ones)
//   sifts(), batch()        is anything sorted out in sift()? how many are asked for at once
//   entry(item)             its row: { rev: item, el, toggle, … } (56-special-revisions.js)
// this.filter has limit at least. An item has timestamp.

WV.StreamList = class extends WV.EditList {
	constructor(view, parts) {
		super(view, parts);
		this.live = !!WV.storage.get(this.constructor.LIVE_KEY, false);
		this.dayEls = new Map();   // day -> { el, list }
		this.groupEls = new Map(); // key -> { el, head, list }
		this.openGroups = new Set();
		this.fails = 0;
		this.lastPoll = 0;
		this.pointerInside = false;
		this.clear();
	}

	/** Nothing known: before the list is loaded anew */
	clear() {
		this.entries = [];        // newest first: [{ rev, el, toggle, tagsEl, toolsEl, detailsEl }]
		this.seen = new Set();    // ids already looked at, shown or not
		this.spare = [];          // matching items older than the last row
		this.waiting = [];        // matching items newer than the first row
		this.missed = false;      // more new ones than one request tells
		this.next = null;         // where the API goes on; null: nothing older
		this.since = null;        // time of the newest item looked at
		this.dayEls.clear();
		this.groupEls.clear();
	}

	// --- What a list may say for itself ---

	idOf(item) {
		return item.rcid;
	}

	newestFirst(a, b) {
		return WV.changesFilter.newestFirst(a, b);
	}

	sifts() {
		return false;
	}

	batch() {
		return this.sifts() ? 500 : this.filter.limit;
	}

	async sift(list) {
		return this.unseen(list);
	}

	/** Those of a list that were not looked at yet */
	unseen(list) {
		const fresh = list.filter((item) => !this.seen.has(this.idOf(item)));
		list.forEach((item) => this.seen.add(this.idOf(item)));
		return fresh;
	}

	/** Items found one request after the other */
	combine(found, more) {
		return found.concat(more);
	}

	/** Does the list end at its latest entry, so that new ones belong in it? */
	canGrow() {
		return true;
	}

	/** The oldest time to ask for (ISO), undefined for all */
	oldest() {
		return undefined;
	}

	/** Entries that stay when newer ones come */
	kept(old) {
		return old;
	}

	/** After rows were drawn */
	drawn() {}

	olderLabel() {
		return '더 이전 ' + this.constructor.NOUN + ' 보기';
	}

	emptyText() {
		return '조건에 맞는 ' + this.constructor.NOUN + '이 없습니다.';
	}

	// --- Layout ---

	render(panel, toolbar) {
		this.infoEl = WV.h('p', { class: 'wv2-search-info', role: 'status' });
		this.summaryEl = WV.h('div', { class: 'wv2-rc-summary' });
		this.pendingButton = WV.h('button', { type: 'button', class: 'wv2-button wv2-rc-pending', hidden: true, onclick: () => this.reveal(true) });
		this.rowsEl = WV.h('div', { class: 'wv2-special-rows wv2-hist-rows' });
		this.rowsEl.addEventListener('pointerenter', (e) => { this.pointerInside = e.pointerType === 'mouse'; });
		this.rowsEl.addEventListener('pointerleave', () => {
			this.pointerInside = false;
			this.offer();
		});
		this.rowsEl.addEventListener('focusout', () => setTimeout(() => this.offer(), 0));
		this.olderButton = this.button(this.olderLabel(), () => this.load(false));
		this.olderButton.hidden = true;
		const controls = this.controls();
		const page = WV.h('div', { class: 'wv2-special-page' }, this.heading(), controls, this.openers.map((o) => o.panel),
			this.summaryEl, this.infoEl, WV.h('div', { class: 'wv2-rc-pending-line' }, this.pendingButton), this.rowsEl, this.olderButton);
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
		this.start();
		this.schedule();
	}

	/** The first load */
	start() {
		this.load(true);
	}

	/** The title, and the wiki when it is not kowiki */
	heading(...title) {
		return WV.h('h1', null, ...title, WV.wiki.isHome(this.wiki) ? null : WV.h('span', { class: 'wv2-hist-total' }, WV.CONST.WIKIS[this.wiki].label));
	}

	newPanel() {
		return WV.h('div', { class: 'wv2-rc-panel', hidden: true });
	}

	createLiveButton() {
		this.liveButton = this.button('', () => {
			this.live = !this.live;
			WV.storage.set(this.constructor.LIVE_KEY, this.live);
			this.showLive();
			if (this.live) this.tick();
			else this.schedule();
		});
		this.liveButton.classList.add('wv2-rc-live');
		this.liveButton.append(WV.h('span', { class: 'wv2-rc-dot' }), '실시간 업데이트');
		this.showLive();
		return this.liveButton;
	}

	showLive() {
		const noun = this.constructor.NOUN;
		this.liveButton.hidden = !this.canGrow();
		this.liveButton.setAttribute('aria-pressed', String(this.live));
		this.liveButton.title = this.live ? '새 ' + noun + '이 저절로 나타납니다. 누르면 멈춥니다.' : '누르면 새 ' + noun + '이 저절로 나타납니다.';
	}

	/** One condition that is set, with a button that takes it away */
	chip(text, clear) {
		return WV.h('span', { class: 'wv2-rc-chip' }, WV.h('span', null, text),
			WV.h('button', { type: 'button', title: '이 조건 없애기', 'aria-label': text + ' 조건 없애기', onclick: clear }, WV.icon('close')));
	}

	/**
	 * A text box that offers names while one types: users, or pages.
	 * @returns {HTMLElement[]} the box and its list
	 */
	nameInput(kind, label, value, onEnter) {
		const list = WV.h('datalist', { id: 'wv2-names-' + (WV.StreamList.count = (WV.StreamList.count || 0) + 1) });
		const input = this.input(label, value, onEnter);
		input.setAttribute('aria-label', label);
		input.setAttribute('list', list.id);
		let timer;
		input.addEventListener('input', () => {
			clearTimeout(timer);
			timer = setTimeout(async () => {
				const text = input.value.trim();
				if (text.length < (kind === 'user' ? 2 : 1)) return;
				try {
					const names = await this.namesLike(kind, text);
					if (!this.disposed && input.value.trim() === text) list.replaceChildren(...names.map((name) => WV.h('option', { value: name })));
				} catch (e) {
					// it is only a help for typing
				}
			}, 300);
		});
		return [input, list];
	}

	async namesLike(kind, text) {
		const get = (params) => WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({ formatversion: 2 }, params)));
		if (kind === 'user') {
			if (/^[\d.:/]+$/.test(text)) return [];
			const res = await get({ action: 'query', list: 'allusers', auprefix: text.charAt(0).toUpperCase() + text.slice(1), aulimit: 10 });
			return ((res.query && res.query.allusers) || []).map((u) => u.name);
		}
		const res = await get({ action: 'opensearch', search: text, limit: 10, namespace: '*', redirects: 'return' });
		return res[1] || [];
	}

	/** A date box; a year still being typed (0202-12-31) is left alone */
	dateInput(label, value, onChange) {
		const el = WV.h('input', { type: 'date', class: 'wv2-special-input', 'aria-label': label, min: '2001-01-15', value });
		el.addEventListener('change', () => {
			if (!el.value || WV.contribsFilter.day(el.value)) onChange(el.value);
		});
		return el;
	}

	dispose() {
		this.token++;
		this.disposed = true;
		clearTimeout(this.timer);
		document.removeEventListener('visibilitychange', this.wake);
		WV.events.off('tabs', this.wake);
	}

	// --- Loading ---

	prepare() {
		return null;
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
				this.end = this.oldest();
			} else {
				found = this.spare;
				this.spare = [];
			}
			const sifts = this.sifts();
			let next = reset ? {} : this.next;
			for (let i = 0; next && found.length < limit && i < ROUNDS; i++) {
				const answer = await this.ask({ limit: this.batch(), end: this.end, next });
				if (token !== this.token) return;
				if (!answer) {
					next = null;
					break;
				}
				if (!this.since) this.since = (answer.list[0] && answer.list[0].timestamp) || answer.now;
				const matching = await this.sift(answer.list);
				if (token !== this.token) return;
				scanned += answer.list.length;
				found = this.combine(found, matching);
				next = this.next = answer.next;
			}
			this.next = next;
			this.spare = found.slice(limit);
			this.entries = this.entries.concat(found.slice(0, limit).map((item) => this.entry(item)));
			this.fails = 0;
			this.infoEl.textContent = this.outcome(Math.min(found.length, limit), scanned, sifts);
			this.layout();
			this.drawn();
			if (reset) this.scroller.scrollTop = 0;
		} catch (e) {
			if (token !== this.token) return;
			console.warn('WikiVault v2: list not loaded', this.wiki, this.parts.real, e);
			this.spare = found.concat(this.spare); // (found before the error: shown next time)
			this.infoEl.textContent = this.errorText(e);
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

	errorText(e) {
		return '불러오지 못했습니다. (' + ((e && e.message) || e) + ')';
	}

	/** The line over the list: when there is nothing, or a search among many entries ended early */
	outcome(count, scanned, sifts) {
		if (this.next && sifts && count < this.filter.limit) {
			return this.constructor.NOUN + ' ' + scanned.toLocaleString('ko-KR') + '건을 살펴 조건에 맞는 ' + count + '건을 찾았습니다. 목록 아래의 단추로 이어서 찾습니다.';
		}
		return this.entries.length ? '' : this.emptyText();
	}

	// --- New entries ---

	canBeSeen() {
		return !this.disposed && !document.hidden && this.scroller.getClientRects().length > 0;
	}

	wait() {
		const { LIVE_MS, CHECK_MS } = this.constructor.TIMES;
		return Math.min(WV.CONST.CHANGES_TAB.MAX_WAIT_MS, (this.live ? LIVE_MS : CHECK_MS) * 2 ** this.fails);
	}

	schedule() {
		clearTimeout(this.timer);
		if (!this.disposed) this.timer = setTimeout(() => this.tick(), this.wait());
	}

	async tick() {
		clearTimeout(this.timer);
		if (this.canGrow() && this.canBeSeen()) await this.poll();
		this.schedule();
	}

	/** Asks for what came since the newest entry known (with an overlap: some can come in late) */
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
				limit: 500, end: new Date(Date.parse(this.since) - WV.CONST.CHANGES.OVERLAP_MS).toISOString(), next: {}
			});
			if (answer && token === this.token) {
				const found = await this.sift(answer.list);
				if (token === this.token) {
					if (answer.list[0] && answer.list[0].timestamp > this.since) this.since = answer.list[0].timestamp;
					this.missed = !!answer.next;
					this.waiting = this.combine(found, this.waiting).sort((a, b) => this.newestFirst(a, b));
				}
			}
			this.fails = 0;
		} catch (e) {
			this.fails++;
			console.warn('WikiVault v2: new entries not loaded', this.wiki, this.parts.real, e);
		}
		this.polling = false;
		if (token === this.token && !this.disposed) this.offer();
	}

	/** Shows the new entries if nothing keeps them back, else the button for them */
	offer() {
		if (this.disposed || this.loading) return;
		const noun = this.constructor.NOUN;
		const count = this.waiting.length;
		const held = this.pointerInside || !!this.rowsEl.querySelector(':focus-visible');
		if ((count || this.missed) && this.live && !held) {
			this.reveal(false);
			return;
		}
		this.pendingButton.hidden = !count && !this.missed;
		this.pendingButton.textContent = this.missed ? '새 ' + noun + '이 많습니다. 목록 다시 불러오기' : '새 ' + noun + ' ' + count + '건 보기';
	}

	/** The new entries on top. asked: by the button, so they are to be seen */
	reveal(asked) {
		if (this.missed) {
			this.load(true);
			return;
		}
		const fresh = this.waiting.map((item) => this.entry(item));
		this.waiting = [];
		this.pendingButton.hidden = true;
		if (!fresh.length) return;
		fresh.forEach((e) => e.el.classList.add('wv2-change-fresh'));
		setTimeout(() => fresh.forEach((e) => e.el.classList.remove('wv2-change-fresh')), 3000); // or unfolding a group marks them again
		this.entries = fresh.concat(this.kept(this.entries, fresh)).sort((a, b) => this.newestFirst(a.rev, b.rev));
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
		this.drawn();
		const titles = new Set(fresh.map((e) => e.rev.title));
		const mark = places.find(({ el }) => el.isConnected && !titles.has(el.dataset.title));
		if (mark) this.scroller.scrollTop += mark.el.getBoundingClientRect().top - mark.box.top;
		if (asked) this.scroller.scrollTop = 0;
	}

	/** After an edit made from here (57-history-actions.js) */
	async edited() {
		if (!this.canGrow()) return;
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
			this.arrange(list, this.dayRows(day, entries));
		});
		this.arrange(this.rowsEl, nodes);
	}

	/** The rows of a day */
	dayRows(day, entries) {
		return entries.map((e) => e.el);
	}

	/**
	 * Several entries as one row that unfolds into them. The row and whether it is open are kept
	 * under key while the list grows.
	 * @param {Object[]} members entries
	 * @param {Node[]} cells what the row shows after its arrow
	 */
	groupRow(key, members, cells, className = '') {
		if (!this.groupEls.has(key)) {
			const made = { head: WV.h('div', { class: 'wv2-rc-row wv2-rc-head ' + className }), list: WV.h('ul') };
			made.el = WV.h('li', { class: 'wv2-rc-pages', dataset: { title: members[0].rev.title || '' } }, made.head, made.list);
			this.groupEls.set(key, made);
		}
		const g = this.groupEls.get(key);
		const toggle = WV.h('button', {
			type: 'button', class: 'wv2-hist-toggle',
			onclick: () => {
				if (!this.openGroups.delete(key)) this.openGroups.add(key);
				show();
			}
		}, WV.icon('chevron'));
		const show = () => {
			const open = this.openGroups.has(key);
			g.list.hidden = !open;
			toggle.title = open ? '접기' : this.constructor.NOUN + ' ' + members.length + '건 펼치기';
			toggle.setAttribute('aria-label', toggle.title);
			toggle.setAttribute('aria-expanded', String(open));
		};
		const focused = g.head.contains(document.activeElement) && document.activeElement.classList.contains('wv2-hist-toggle');
		g.head.replaceChildren(toggle, ...cells);
		if (focused) toggle.focus();
		show();
		this.arrange(g.list, members.map((e) => e.el));
		return g.el;
	}

	/** The arrow that unfolds a row */
	createToggle(e) {
		return WV.h('button', { type: 'button', class: 'wv2-hist-toggle', onclick: () => this.toggleDetails(e) }, WV.icon('chevron'));
	}

	/** Makes a link open a new browser tab: a page of the wiki that cannot be shown in one of ours */
	outside(a) {
		a.target = '_blank';
		a.rel = 'noopener';
		a.title = (a.title ? a.title + ' ' : '') + '(새 브라우저 탭)';
		delete a.dataset.wv2Uri;
		a.append(WV.icon('openOut'));
		a.classList.add('wv2-out');
		a.addEventListener('click', (e) => e.stopPropagation()); // or WV.special.onLinkClick would make it a tab
		return a;
	}

	/** 토론 and 기여 (the name of an IP or a temporary account leads to its edits already) */
	authorLinks(rev) {
		if (!rev.user || rev.type === 'external' || rev.user.includes('>')) return [];
		const links = [this.talkLink(rev)];
		if (this.isNamed(rev)) {
			const edits = this.special('기여', 'Contributions', rev.user);
			edits.classList.add('wv2-hist-talk', 'wv2-rc-edits');
			links.push(edits);
		}
		return links;
	}
};
