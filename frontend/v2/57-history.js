// The 역사 tab: 특수:역사/문서 of every wiki, drawn from the API (prop=revisions).
//
//   rows      grouped by day, one line each, in columns: the arrow that unfolds it, 최신 / 이전
//             (diffs), box, time (that revision, 특수:고유링크), user and 토론, bytes, change,
//             summary and one tag, 감사 표현 / 편집 취소 / 되돌리기. What is cut (summary, name, the other
//             tags) is whole in the unfolded part, over the changes. Where the list is narrow
//             (by its own width, not the window's) a row has three lines instead. Tags
//             filter by themselves.
//   moving    the tab holds one stretch of the history at a time, 50 revisions and more on
//             request at either end. 최신, 최초, a date or a line of the 개요 start a new
//             stretch there, so the first revision is one request away.
//   개요       years and months (WV.HistoryIndex, 29-history-text.js); the month on top of the
//             window is marked, and is in the breadcrumb.
//   boxes     revisions are chosen for the bar at the bottom: 비교, 편집 취소, 태그 편집,
//             보이기/숨기기. They stay chosen when another part of the history is shown.
//   tools     those of the page's own tab (57-history-page.js)
// What needs a right shows only to users who have it on that wiki. The dialogs and the
// requests that change something are in 57-history-actions.js.

WV.HistoryView = class extends WV.SpecialList {
	constructor(view, parts) {
		super(view, parts, {});
		this.title = parts.sub.replace(/_/g, ' ');
		this.filter = { user: '', tag: parts.query.get('tagfilter') || '' };
		this.start = { time: WV.historyText.offsetTime(parts.query.get('offset')) };
		if (!this.start.time) this.start = parts.query.get('dir') === 'prev' ? { oldest: true } : {};
		this.entries = [];       // newest first: [{ rev, el, check, toggle, deltaEl, detailsEl }]
		this.days = [];          // [{ el, key: '2026-12' }]
		this.hasNewer = false;
		this.nextId = null;      // the first revision after the last row
		this.sizes = new Map();  // revid -> bytes
		this.chosen = new Map(); // revid -> revision
		this.ips = new Map();    // revid -> IP or null: only while the tab is open
		this.index = new WV.HistoryIndex();
		this.rights = new Set();
		this.canEdit = false;
		this.me = null;          // the user's name, null when not logged in
		this.latestId = null;
		this.tags = {};
		this.names = {};
		view.outline = new WV.Outline();
		this.timeline = new WV.HistoryTimeline(this);
		this.page = new WV.HistoryPage(this);
	}

	get filtered() {
		return !!(this.filter.user || this.filter.tag);
	}

	can(right) {
		return this.rights.has(right);
	}

	// --- Layout ---

	render(panel, toolbar) {
		this.totalEl = WV.h('span', { class: 'wv2-hist-total' });
		this.infoEl = WV.h('p', { class: 'wv2-search-info' });
		this.filterEl = WV.h('p', { class: 'wv2-hist-filter', hidden: true });
		this.rowsEl = WV.h('div', { class: 'wv2-special-rows wv2-hist-rows' });
		this.newerButton = this.button('더 최근 판 보기', () => this.loadNewer());
		this.olderButton = this.button('더 이전 판 보기', () => this.loadOlder());
		this.newerButton.hidden = this.olderButton.hidden = true;
		const page = WV.h('div', { class: 'wv2-special-page' },
			WV.h('h1', null, this.title + ' 문서의 역사', this.totalEl),
			this.controls(), this.filterEl, this.infoEl, this.newerButton, this.rowsEl, this.olderButton);
		page.addEventListener('click', (e) => WV.special.onLinkClick(e, this.wiki));
		this.scroller = WV.h('div', { class: 'wv2-special-body wv2-hist-body' }, page);
		this.scroller.addEventListener('scroll', () => this.timeline.scrolled(), { passive: true });
		this.bar = WV.h('div', { class: 'wv2-hist-bar', hidden: true, role: 'toolbar', 'aria-label': '선택한 판' });
		panel.append(this.scroller, this.bar);
		this.page.render(toolbar);
		this.view.outline.use(this.timeline);
		this.loadTags();
		if (this.filtered) this.setFilter({});
		else if (this.start.oldest) this.goOldest();
		else this.show(this.start);
	}

	controls() {
		this.dateInput = WV.h('input', {
			type: 'date',
			class: 'wv2-special-input',
			'aria-label': '이동할 날짜',
			onkeydown: (e) => {
				if (e.key === 'Enter') this.goDate();
			}
		});
		this.userInput = this.input('사용자', '', () => this.setFilter({ user: this.userInput.value.trim() }));
		this.userInput.setAttribute('aria-label', '이 사용자의 편집만 보기 (Enter)');
		this.tagSelect = this.select([['', '태그: 전체']], '', (tag) => this.setFilter({ tag }));
		this.tagSelect.setAttribute('aria-label', '이 태그가 붙은 판만 보기');
		this.ipButton = this.button('IP 모두 표시', () => WV.historyActions.revealIps(this, this.hiddenIps()));
		this.ipButton.hidden = true;
		return WV.h('div', { class: 'wv2-special-controls' },
			WV.h('span', { class: 'wv2-hist-group' },
				this.button('최신', () => this.goLatest()), this.button('최초', () => this.goOldest())),
			WV.h('span', { class: 'wv2-hist-group' },
				WV.h('label', { class: 'wv2-hist-date' }, '날짜', this.dateInput), this.button('이동', () => this.goDate())),
			WV.h('span', { class: 'wv2-hist-group' },
				this.userInput, this.button('거르기', () => this.setFilter({ user: this.userInput.value.trim() })), this.tagSelect),
			this.ipButton);
	}

	onActivate() {
		this.timeline.update();
	}

	dispose() {
		this.token++;
		this.page.dispose();
		this.ips.clear();
		this.view.outline.dispose();
	}

	// --- Loading ---

	/** One request for revisions; also what the user may do with them */
	async ask(params) {
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
			action: 'query',
			prop: 'revisions|info',
			titles: this.title,
			intestactions: 'edit',
			meta: 'userinfo',
			uiprop: 'rights',
			rvprop: 'ids|timestamp|user|size|parsedcomment|flags|tags',
			rvuser: this.filter.user || undefined,
			rvtag: this.filter.tag || undefined,
			formatversion: 2
		}, params)));
		const query = res.query || {};
		const page = (query.pages && query.pages[0]) || {};
		const user = query.userinfo || {};
		this.rights = new Set(user.rights || []);
		this.anon = !!user.anon;
		this.me = this.anon ? null : user.name || null;
		this.missing = !!(page.missing || page.invalid);
		this.canEdit = !!(page.actions && page.actions.edit);
		this.latestId = this.index.latestId = page.lastrevid || null;
		const revs = page.revisions || [];
		revs.forEach((r) => this.sizes.set(r.revid, r.size));
		return { revs, more: !!res.continue };
	}

	/** Older revisions: 50 and the one after them (its size gives the last row's change) */
	async askOlder(params) {
		const { revs } = await this.ask(Object.assign({ rvlimit: 51 }, params));
		return { revs: revs.slice(0, 50), nextId: revs[50] ? revs[50].revid : null, known: revs };
	}

	/**
	 * Runs one load; a later one makes it void. work() gets the answer and puts it in.
	 * @returns {Promise<boolean>}
	 */
	async run(ask, work) {
		const token = ++this.token;
		this.infoEl.replaceChildren(WV.loading.bar());
		this.newerButton.disabled = this.olderButton.disabled = true;
		let answer;
		try {
			if (!this.names.user) {
				const info = await WV.wiki.siteinfo(this.wiki);
				this.names = { user: info.namespaces[2].name, talk: info.namespaces[3].name };
			}
			answer = await ask();
		} catch (e) {
			if (token !== this.token) return false;
			console.warn('WikiVault v2: history not loaded', this.wiki, this.title, e);
			this.infoEl.textContent = '불러오지 못했습니다. (' + ((e && e.message) || e) + ')';
			this.newerButton.disabled = this.olderButton.disabled = false;
			this.timeline.update();
			return false;
		}
		if (token !== this.token) return false;
		this.infoEl.textContent = '';
		work(answer);
		this.newerButton.disabled = this.olderButton.disabled = false;
		this.newerButton.hidden = !this.hasNewer;
		this.olderButton.hidden = !this.nextId;
		if (!this.entries.length) {
			this.infoEl.textContent = this.missing ? '없는 문서입니다.' : this.filtered ? '조건에 맞는 판이 없습니다.' : '항목이 없습니다.';
		}
		this.ipButton.hidden = !this.hiddenIps().length;
		this.updateBar();
		this.timeline.refresh();
		this.fillSizes(token);
		return true;
	}

	/**
	 * A new stretch of the history: from the latest revision, the first one ({ oldest })
	 * or the last one before a time ({ time }: ISO).
	 */
	async show({ time, oldest } = {}) {
		const done = await this.run(
			() => (oldest ? this.ask({ rvdir: 'newer', rvlimit: 50 }) : this.askOlder(time ? { rvstart: time } : {})),
			(answer) => {
				const revs = oldest ? answer.revs.slice().reverse() : answer.revs;
				if (oldest) {
					this.hasNewer = answer.more;
					this.nextId = null;
				} else {
					// (with a filter it takes another request to know)
					this.hasNewer = !!time && !(revs[0] && revs[0].revid === this.latestId);
					this.nextId = answer.nextId;
				}
				this.learn(oldest ? revs : answer.known, time && Date.parse(time) + 999);
				if (oldest && !this.filtered && revs.length) this.setFirst(revs[revs.length - 1]);
				this.entries = revs.map((r) => this.entry(r));
				this.layout();
				this.scroller.scrollTop = oldest ? this.scroller.scrollHeight : 0;
			});
		if (done && !this.surveyed) this.survey();
		return done;
	}

	loadOlder() {
		return this.run(() => this.askOlder({ rvstartid: this.nextId }), (answer) => {
			this.nextId = answer.nextId;
			this.learn(answer.known);
			this.add(answer.revs);
		});
	}

	loadNewer() {
		const newest = this.entries[0] && this.entries[0].rev;
		if (!newest) return this.show();
		// Starts at the newest row itself, so that the two stretches are known to meet
		return this.run(() => this.ask({ rvdir: 'newer', rvstartid: newest.revid, rvlimit: 51 }), (answer) => {
			this.hasNewer = answer.more;
			const revs = answer.revs.slice().reverse();
			this.learn(revs);
			this.add(revs);
		});
	}

	/** Rows at either end; what is in view stays where it is */
	add(revs) {
		const have = new Set(this.entries.map((e) => e.rev.revid));
		const fresh = revs.filter((r) => !have.has(r.revid)).map((r) => this.entry(r));
		const mark = this.entries[0] && this.entries[0].el;
		const before = mark ? mark.getBoundingClientRect().top : 0;
		this.entries = this.entries.concat(fresh).sort((a, b) => WV.historyText.newestFirst(a.rev, b.rev));
		this.newerButton.hidden = !this.hasNewer;
		this.layout();
		if (mark) this.scroller.scrollTop += mark.getBoundingClientRect().top - before;
	}

	/** For the 개요; a filtered list has gaps */
	learn(revs, until) {
		if (!this.filtered) this.index.add(revs, until || 0);
	}

	setFirst(rev) {
		this.index.first = { revid: rev.revid, timestamp: rev.timestamp };
		this.dateInput.min = WV.historyText.monthKey(rev.timestamp) + '-01';
	}

	/**
	 * What the 개요 needs beyond the rows: for short histories every revision (ids and
	 * times of up to 500 in one request), for long ones the first revision and how many.
	 */
	async survey() {
		this.surveyed = true;
		const api = WV.wiki.api(this.wiki);
		const light = { action: 'query', prop: 'revisions', titles: this.title, rvprop: 'ids|timestamp', formatversion: 2 };
		const revisions = (res) => (res.query && res.query.pages && res.query.pages[0] && res.query.pages[0].revisions) || [];
		try {
			const res = await WV.wiki.call(api.get(Object.assign({ rvlimit: 500 }, light)));
			const revs = revisions(res);
			if (!revs.length) return;
			this.index.add(revs);
			if (!res.continue) {
				this.setFirst(revs[revs.length - 1]);
				this.setTotal(revs.length);
			} else {
				const [first, total] = await Promise.all([
					WV.wiki.call(api.get(Object.assign({ rvdir: 'newer', rvlimit: 1 }, light))),
					this.count().catch(() => null)
				]);
				if (revisions(first)[0]) this.setFirst(revisions(first)[0]);
				if (total) this.setTotal(total.count, total.limit);
			}
			this.timeline.refresh();
		} catch (e) {
			this.surveyed = false; // with the next stretch again
			console.warn('WikiVault v2: history not surveyed', this.wiki, this.title, e);
		}
	}

	/** @returns {Promise<{count: number, limit: boolean}>} limit: there are more */
	async count() {
		const res = await fetch('https://' + WV.wiki.host(this.wiki) + '/w/rest.php/v1/page/' +
			encodeURIComponent(this.title.replace(/ /g, '_')) + '/history/counts/edits');
		if (!res.ok) throw new Error('HTTP ' + res.status);
		return res.json();
	}

	setTotal(count, more) {
		this.totalEl.textContent = '총 ' + count.toLocaleString('ko-KR') + '판' + (more ? ' 이상' : '');
	}

	/** In a filtered list the revision before a row is not there: its size is asked for apart */
	async fillSizes(token) {
		const missing = this.entries.filter((e) => e.rev.parentid && !this.sizes.has(e.rev.parentid));
		for (let i = 0; i < missing.length; i += 50) {
			const part = missing.slice(i, i + 50);
			try {
				const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
					action: 'query', prop: 'revisions', revids: part.map((e) => e.rev.parentid).join('|'), rvprop: 'ids|size', formatversion: 2
				}));
				((res.query && res.query.pages) || []).forEach((p) => (p.revisions || []).forEach((r) => this.sizes.set(r.revid, r.size)));
			} catch (e) {
				console.warn('WikiVault v2: sizes not loaded', e);
				return;
			}
			if (token !== this.token) return;
			part.forEach((e) => {
				if (!this.sizes.has(e.rev.parentid)) this.sizes.set(e.rev.parentid, null); // deleted: not asked again
				this.drawDelta(e);
			});
		}
	}

	// --- Moving ---

	async goLatest(again) {
		if (again) {
			this.surveyed = false;
			this.index = new WV.HistoryIndex();
		}
		if (again || this.hasNewer || !this.entries.length) await this.show();
		this.scroller.scrollTop = 0;
		this.timeline.unpin();
	}

	async goOldest() {
		if (this.nextId || !this.entries.length) await this.show({ oldest: true });
		this.scroller.scrollTop = this.scroller.scrollHeight;
		const last = this.entries[this.entries.length - 1];
		// (its month is at the bottom of the window, not on top)
		this.timeline.pinned = last ? WV.historyText.monthKey(last.rev.timestamp) : null;
		this.timeline.update();
		if (last) this.flash(last.el);
	}

	goDate() {
		const time = WV.historyText.endOfDay(this.dateInput.value);
		if (!time) {
			WV.notify('이동할 날짜를 골라 주세요.', { tag: 'wv2-history' });
			return;
		}
		this.goTime(time, this.dateInput.value.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1년 $2월 $3일'));
	}

	/** The last revision up to time (ISO) on top */
	async goTime(time, label) {
		if (!await this.show({ time })) return;
		this.timeline.unpin();
		if (this.entries.length) return;
		if (this.filtered) return;
		WV.notify(label + '에는 아직 문서가 없었습니다. 첫 판을 보여 줍니다.', { tag: 'wv2-history' });
		await this.goOldest();
	}

	flash(el) {
		el.classList.remove('wv2-new-comment');
		void el.offsetWidth; // starts the animation anew
		el.classList.add('wv2-new-comment');
	}

	setFilter(change) {
		Object.assign(this.filter, change);
		this.userInput.value = this.filter.user;
		this.showTagFilter();
		this.filterEl.hidden = !this.filtered;
		this.filterEl.replaceChildren(
			[this.filter.user && '사용자 ' + this.filter.user, this.filter.tag && '태그 ' + (this.tagText(this.filter.tag) || this.filter.tag)]
				.filter(Boolean).join(', ') + '만 보는 중입니다. ',
			WV.h('button', { type: 'button', class: 'wv2-link-button', onclick: () => this.setFilter({ user: '', tag: '' }) }, '모두 보기'));
		this.show();
	}

	// --- Tags ---

	async loadTags() {
		try {
			this.tags = await WV.historyActions.tags(this.wiki);
		} catch (e) {
			console.warn('WikiVault v2: tags not loaded', this.wiki, e);
			return;
		}
		const active = Object.keys(this.tags).filter((t) => this.tags[t].active && this.tags[t].text)
			.sort((a, b) => this.tags[a].text.localeCompare(this.tags[b].text, 'ko'));
		this.tagSelect.append(...active.map((t) => WV.h('option', { value: t }, this.tags[t].text)));
		this.showTagFilter();
		this.entries.forEach((e) => this.drawTags(e));
	}

	showTagFilter() {
		const tag = this.filter.tag;
		if (tag && !Array.from(this.tagSelect.options).some((o) => o.value === tag)) {
			this.tagSelect.append(WV.h('option', { value: tag }, this.tagText(tag) || tag));
		}
		this.tagSelect.value = tag;
	}

	/** '' for tags the wiki keeps out of sight */
	tagText(tag) {
		return this.tags[tag] ? this.tags[tag].text : tag;
	}

	// --- Rows ---

	/** Rows under their days; also after rows were added */
	layout() {
		this.days = [];
		const nodes = [];
		let list = null;
		let last = null;
		this.entries.forEach((e) => {
			const day = WV.historyText.day(e.rev.timestamp).text;
			if (day !== last) {
				last = day;
				list = WV.h('ul');
				const el = this.dayHeading(e.rev.timestamp);
				nodes.push(el, list);
				this.days.push({ el, list, key: WV.historyText.monthKey(e.rev.timestamp) });
			}
			list.append(e.el);
		});
		// How many that day, unless more of them may follow
		this.days.forEach((d, i) => {
			if ((i === 0 && this.hasNewer) || (i === this.days.length - 1 && this.nextId)) return;
			d.el.append(WV.h('span', { class: 'wv2-hist-count' }, d.list.children.length + '판'));
		});
		this.rowsEl.replaceChildren(...nodes);
	}

	entry(rev) {
		const e = { rev };
		e.check = WV.h('input', {
			type: 'checkbox',
			class: 'wv2-hist-check',
			'aria-label': '이 판 선택',
			onclick: (ev) => this.onCheck(e, ev.shiftKey)
		});
		e.check.checked = this.chosen.has(rev.revid);
		e.deltaEl = WV.h('span', { class: 'wv2-hist-delta' });
		e.tagsEl = WV.h('span', { class: 'wv2-hist-tags' });
		e.ipEl = WV.h('span', { class: 'wv2-hist-ip' });
		e.el = WV.h('li', { class: 'wv2-hist-row' });
		this.drawRow(e);
		return e;
	}

	/** A revision whose tags or visibility were changed */
	drawRow(e) {
		const r = e.rev;
		// Hidden text can be read by administrators only
		const readable = !r.texthidden || this.can('deletedtext');
		const none = (text) => WV.h('span', { class: 'wv2-sp-muted' }, text);
		const time = new Date(r.timestamp).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
		const timeEl = readable ? this.special(time, 'PermanentLink', String(r.revid)) : WV.h('span', { title: '숨겨진 판입니다.' }, time);
		timeEl.classList.add('wv2-hist-time');
		if (readable) timeEl.title = '이 판 보기 (' + r.revid + ')';
		if (r.texthidden) timeEl.classList.add('wv2-hist-hidden');
		this.drawDelta(e);
		this.drawTags(e);
		this.drawIp(e);
		const links = () => [
			readable && r.revid !== this.latestId ? this.diff(this.latestId, r.revid, '최신') : none('최신'),
			readable && r.parentid ? this.diff(r.revid, r.parentid, '이전') : none('이전')
		];
		const flags = this.flags([!r.parentid && ['새', '새 문서'], r.minor && ['잔', '사소한 편집']]);
		const comment = this.comment(r);
		e.toggle = WV.h('button', { type: 'button', class: 'wv2-hist-toggle', onclick: () => this.toggleDetails(e) }, WV.icon('chevron'));
		e.el.replaceChildren(
			e.toggle,
			WV.h('span', { class: 'wv2-hist-links' }, links()),
			WV.h('label', { class: 'wv2-hist-pick' }, e.check),
			timeEl,
			WV.h('span', { class: 'wv2-hist-user' }, WV.icon('user'), this.userName(r), this.talkLink(r)),
			WV.h('span', { class: 'wv2-hist-size', title: '바이트' }, typeof r.size === 'number' ? r.size.toLocaleString('ko-KR') : ''),
			e.deltaEl,
			WV.h('div', { class: 'wv2-hist-text' }, e.ipEl,
				flags.length || comment ? WV.h('span', { class: 'wv2-hist-about', title: comment ? comment.textContent : null }, flags, comment) : null,
				e.tagsEl),
			WV.h('span', { class: 'wv2-hist-tools' },
				// (only in a narrow list: 최신, 이전 and 토론 have no place in its first line)
				WV.h('span', { class: 'wv2-hist-narrow' }, links(), this.talkLink(r)),
				this.thanks(r), // first: not every row has it, and 편집 취소 stays in line
				this.canEdit && WV.historyText.undoRange([r]) ? this.action('편집 취소', '이 편집만 취소', () => WV.historyActions.undo(this, [r])) : null,
				this.canRollback(r) ? this.action('되돌리기', r.user + '의 잇따른 편집을 모두 되돌리기', () => WV.historyActions.rollback(this, r)) : null),
			e.detailsEl || '');
		if (e.detailsEl) this.drawInfo(e);
		this.showToggle(e);
	}

	action(label, title, run) {
		return WV.h('button', { type: 'button', class: 'wv2-link-button', title, onclick: run }, label);
	}

	/** 감사 표현, or that it was done; only for users with an account */
	thanks(r) {
		const isTemp = (name) => this.isTemp({ user: name });
		if (!this.me || isTemp(this.me) || !WV.historyText.canThank(r, this.me, this.isTemp(r))) return null;
		return WV.historyActions.hasThanked(this.wiki, r.revid)
			? WV.h('span', { class: 'wv2-hist-thanked', title: '이 편집에 감사를 표했습니다.' }, '감사 완료')
			: this.action('감사 표현', r.user + '에게 이 편집에 대한 감사 알림 보내기', () => WV.historyActions.thank(this, r));
	}

	canRollback(r) {
		return this.can('rollback') && this.canEdit && r.revid === this.latestId && !!r.parentid && !!r.user && !r.userhidden;
	}

	isTemp(r) {
		return !!r.temp || (!!r.user && !!mw.util.isTemporaryUser && mw.util.isTemporaryUser(r.user));
	}

	toPage(text, title) {
		return this.link(text, WV.uri.wiki(this.wiki, title), WV.wikiUrl(this.wiki, title));
	}

	isNamed(r) {
		return !r.anon && !this.isTemp(r);
	}

	/** To the user's own page, for an IP or a temporary account to its edits; cut to fit unless whole */
	userName(r, whole) {
		if (!r.user) return WV.h('span', { class: 'wv2-sp-muted wv2-hist-hidden' }, '(숨겨진 사용자)');
		const text = whole ? r.user : WV.historyText.shortName(r.user);
		const name = this.isNamed(r) ? this.toPage(text, this.names.user + ':' + r.user) : this.special(text, 'Contributions', r.user);
		name.title = r.user;
		if (r.userhidden) name.classList.add('wv2-hist-hidden');
		return name;
	}

	talkLink(r) {
		if (!r.user) return null;
		const link = this.toPage('토론', this.names.talk + ':' + r.user);
		link.title = r.user + ' 사용자의 토론 문서';
		link.classList.add('wv2-hist-talk');
		return link;
	}

	comment(r) {
		if (!r.parsedcomment) return r.commenthidden ? WV.h('span', { class: 'wv2-sp-muted wv2-hist-hidden' }, '(숨겨진 편집 요약)') : null;
		const span = WV.h('span', { class: 'wv2-sp-comment' });
		span.innerHTML = r.parsedcomment; // HTML from the wiki; no brackets: it has a column of its own
		WV.wikiHtml.absolutize(span, 'https://' + WV.wiki.host(this.wiki));
		if (r.commenthidden) span.classList.add('wv2-hist-hidden');
		return span;
	}

	drawDelta(e) {
		const r = e.rev;
		const before = r.parentid ? this.sizes.get(r.parentid) : 0;
		const known = typeof r.size === 'number' && typeof before === 'number';
		e.deltaEl.replaceChildren(known ? this.size(r.size - before) : '');
	}

	/** The most telling tag and how many more there are; all of them in the unfolded part */
	drawTags(e) {
		const tags = WV.historyText.sortTags((e.rev.tags || []).filter((t) => this.tagText(t)));
		const more = tags.slice(1);
		e.tagsEl.replaceChildren(...tags.slice(0, 1).map((t) => this.tag(t)));
		if (more.length) {
			e.tagsEl.append(WV.h('button', {
				type: 'button',
				class: 'wv2-hist-tag wv2-hist-more',
				title: more.map((t) => this.tagText(t)).join(', '),
				'aria-label': '태그 ' + more.length + '개 더 보기',
				onclick: () => this.toggleDetails(e)
			}, '+' + more.length));
		}
		if (e.allTagsEl) e.allTagsEl.replaceChildren(...tags.map((t) => this.tag(t)));
	}

	tag(name) {
		const text = this.tagText(name);
		return WV.h('button', {
			type: 'button',
			class: 'wv2-hist-tag',
			title: text + '\n이 태그가 붙은 판만 보기: ' + name,
			onclick: () => this.setFilter({ tag: name })
		}, text);
	}

	// --- IP addresses of temporary accounts ---

	/** Revisions in the list whose IP could be asked for */
	hiddenIps() {
		if (!WV.historyActions.canSeeIps(this)) return [];
		return this.entries.map((e) => e.rev).filter((r) => this.isTemp(r) && r.user && !this.ips.has(r.revid));
	}

	drawIp(e) {
		const r = e.rev;
		e.ipEl.replaceChildren();
		if (!r.user || !this.isTemp(r) || !WV.historyActions.canSeeIps(this)) return;
		if (!this.ips.has(r.revid)) {
			e.ipEl.append(' ', this.action('IP 표시', '이 편집에 쓰인 IP 주소를 위키에 묻습니다. 위키에 열람 기록이 남을 수 있습니다.',
				() => WV.historyActions.revealIps(this, [r])));
			return;
		}
		const ip = this.ips.get(r.revid);
		e.ipEl.append(' ', ip ? this.special(ip, 'Contributions', ip) : WV.h('span', { class: 'wv2-sp-muted' }, '(IP 기록 없음)'));
	}

	showIps(found) {
		found.forEach((ip, revid) => this.ips.set(revid, ip));
		this.entries.filter((e) => found.has(e.rev.revid)).forEach((e) => this.drawIp(e));
		this.ipButton.hidden = !this.hiddenIps().length;
	}

	// --- Unfolding a row ---

	/** What the row had to cut, and the changes (loaded the first time, and again after an error) */
	async toggleDetails(e) {
		if (e.detailsEl) {
			e.detailsEl.hidden = !e.detailsEl.hidden;
			this.showToggle(e);
			if (e.detailsEl.hidden || !e.diffFailed) return;
		} else {
			e.infoEl = WV.h('div', { class: 'wv2-hist-info' });
			e.diffEl = WV.h('div');
			e.detailsEl = WV.h('div', { class: 'wv2-hist-changes' }, e.infoEl, e.diffEl);
			this.drawInfo(e);
			e.el.append(e.detailsEl);
			this.showToggle(e);
		}
		const r = e.rev;
		if (!r.parentid || (r.texthidden && !this.can('deletedtext'))) return;
		e.diffFailed = false;
		e.diffEl.replaceChildren(WV.loading.bar());
		try {
			const { element } = await WV.revisionDiff.load(this.wiki, { fromrev: r.parentid, torev: r.revid });
			e.diffEl.replaceChildren(element);
		} catch (err) {
			e.diffEl.replaceChildren(WV.revisionDiff.error(err));
			e.diffFailed = true;
		}
	}

	/** User with talk page and edits (the name of an IP leads to those already), summary, tags */
	drawInfo(e) {
		const r = e.rev;
		const comment = this.comment(r);
		e.allTagsEl = WV.h('p', { class: 'wv2-hist-alltags' });
		e.infoEl.replaceChildren(
			WV.h('p', { class: 'wv2-hist-who' }, WV.icon('user'), this.userName(r, true), this.talkLink(r),
				r.user && this.isNamed(r) ? this.special('기여', 'Contributions', r.user) : null),
			comment ? WV.h('p', null, comment) : '',
			e.allTagsEl);
		this.drawTags(e);
	}

	showToggle(e) {
		const open = !!e.detailsEl && !e.detailsEl.hidden;
		e.toggle.title = open ? '접기' : '펼치기: 요약 전체, 태그, 바뀐 내용';
		e.toggle.setAttribute('aria-label', open ? '접기' : '펼치기');
		e.toggle.setAttribute('aria-expanded', String(open));
	}

	// --- Chosen revisions ---

	/** Shift+click: everything from the box clicked before, as in lists of files */
	onCheck(e, range) {
		const on = e.check.checked;
		const from = range && this.lastChecked ? this.entries.indexOf(this.lastChecked) : -1;
		const at = this.entries.indexOf(e);
		const list = from === -1 ? [e] : this.entries.slice(Math.min(from, at), Math.max(from, at) + 1);
		list.forEach((x) => {
			x.check.checked = on;
			if (on) this.chosen.set(x.rev.revid, x.rev);
			else this.chosen.delete(x.rev.revid);
		});
		this.lastChecked = e;
		this.updateBar();
	}

	clearChosen() {
		this.chosen.clear();
		this.entries.forEach((e) => { e.check.checked = false; });
		this.updateBar();
	}

	updateBar() {
		const revs = Array.from(this.chosen.values());
		this.bar.hidden = !revs.length;
		if (!revs.length) return;
		const pair = WV.historyText.comparePair(revs, this.latestId);
		const range = WV.historyText.undoRange(revs);
		const tool = (label, title, enabled, run) => {
			const el = this.button(label, run);
			el.disabled = !enabled;
			el.title = title;
			return el;
		};
		this.bar.replaceChildren(...[
			WV.h('span', { class: 'wv2-hist-chosen', role: 'status' }, revs.length + '개 선택'),
			tool(revs.length === 1 ? (revs[0].revid === this.latestId ? '이전 판과 비교' : '최신 판과 비교') : '비교',
				revs.length > 2 ? '비교할 판을 두 개까지만 골라 주세요.' : pair ? '' : '비교할 이전 판이 없습니다.',
				!!pair, () => WV.tabs.open(WV.special.uri(this.wiki, 'Diff', pair.from + '/' + pair.to))),
			this.canEdit && tool('편집 취소', range ? '' : '사이에 빠진 판 없이 이어진 판만 함께 취소할 수 있습니다. 첫 판과 숨겨진 판은 취소할 수 없습니다.',
				!!range, () => WV.historyActions.undo(this, revs)),
			this.can('changetags') && !this.anon && tool('태그 편집', '', true, () => WV.historyActions.editTags(this, revs)),
			this.can('deleterevision') && tool('보이기/숨기기', '', true, () => WV.historyActions.setVisibility(this, revs)),
			tool('선택 해제', '', true, () => this.clearChosen())
		].filter(Boolean));
	}

	/** Its row anew, when it is (still) in the list */
	redrawRevision(revid) {
		const e = this.entries.find((x) => x.rev.revid === revid);
		if (e) this.drawRow(e);
	}

	/** Asks again for revisions just changed (tags, visibility) and draws their rows anew */
	async refreshRevisions(ids) {
		for (let i = 0; i < ids.length; i += 50) {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query', prop: 'revisions', revids: ids.slice(i, i + 50).join('|'),
				rvprop: 'ids|timestamp|user|size|parsedcomment|flags|tags', formatversion: 2
			}));
			((res.query && res.query.pages) || []).forEach((p) => (p.revisions || []).forEach((r) => {
				if (this.chosen.has(r.revid)) this.chosen.set(r.revid, r);
				const e = this.entries.find((x) => x.rev.revid === r.revid);
				if (!e) return;
				e.rev = r;
				this.drawRow(e);
			}));
		}
		this.updateBar();
	}

	/** After an edit made from here: the new revision on top, the page's own tab anew */
	edited() {
		this.clearChosen();
		const tab = WV.tabs.findByUri(WV.uri.wiki(this.wiki, this.title));
		if (tab && !tab.dirty && typeof tab.view.refresh === 'function') tab.view.refresh();
		this.setFilter({ user: '', tag: '' }); // loads, too
		this.surveyed = false;
	}
};

/** The 개요 of a 역사 tab (a provider of WV.Outline, 63-outline.js) */
WV.HistoryTimeline = class {
	constructor(history) {
		this.history = history;
		this.items = [];
		this.current = -1;
		this.status = WV.loading.TEXT;
		this.pinned = null; // the line last clicked: stays marked while it is in view
		this.look = {
			plain: true,
			top: { text: '최신 판', title: '최신 판으로' },
			bottom: { text: '최초 판', title: '문서를 만든 첫 판으로' }
		};
	}

	changed() {
		this.history.view.outline.changed();
	}

	/** The lines anew: more of the history is known */
	refresh() {
		this.items = this.history.index.items();
		this.status = this.items.length ? null : this.history.missing ? '없는 문서입니다.' : '표시할 판이 없습니다.';
		this.current = this.find();
		this.changed();
	}

	/** Only the marked line */
	update() {
		if (!this.items.length) {
			if (this.status === WV.loading.TEXT && !this.history.infoEl.querySelector('.wv2-loadbar')) this.refresh();
			return;
		}
		const current = this.find();
		if (current === this.current) return;
		this.current = current;
		this.changed();
	}

	scrolled() {
		if (this.frame) return;
		this.frame = requestAnimationFrame(() => {
			this.frame = null;
			this.update();
		});
	}

	unpin() {
		this.pinned = null;
		this.update();
	}

	/** The line of a month, or of its year while the month has none */
	indexOf(key) {
		const at = this.items.findIndex((i) => i.key === key);
		return at !== -1 ? at : this.items.findIndex((i) => i.key === key.slice(0, 4));
	}

	/** The days of a year or a month in the list */
	daysOf(key) {
		return this.history.days.filter((d) => d.key === key || d.key.startsWith(key + '-'));
	}

	/** The month of the day on top of the window */
	find() {
		const { days, scroller } = this.history;
		if (!days.length || !scroller.clientHeight) return this.current < this.items.length ? this.current : -1;
		const box = scroller.getBoundingClientRect();
		if (this.pinned) {
			const seen = this.daysOf(this.pinned).some((d) =>
				d.el.getBoundingClientRect().top < box.bottom && d.list.getBoundingClientRect().bottom > box.top);
			if (seen) return this.indexOf(this.pinned);
			this.pinned = null;
		}
		const top = days.find((d) => d.list.getBoundingClientRect().bottom > box.top + 12) || days[days.length - 1];
		return this.indexOf(top.key);
	}

	/** A year or a month: its last revision on top, loaded first when it is not in the list */
	async reveal(index) {
		const item = this.items[index];
		const h = this.history;
		const [day] = this.daysOf(item.key);
		// (the first day of the list may be in the middle of that month)
		if (day && (day !== h.days[0] || !h.hasNewer)) {
			this.pinned = item.key;
			day.el.scrollIntoView({ block: 'start' });
			this.update();
			return;
		}
		const end = Math.min(WV.historyText.span(item.key)[1], Date.now());
		if (!await h.show({ time: new Date(end).toISOString().replace(/\.\d+Z$/, 'Z') })) return;
		this.pinned = item.key;
		this.update();
		if (!h.filtered && !this.daysOf(item.key).length) {
			WV.notify(item.text + '에는 편집이 없어 그 앞의 판을 보여 줍니다.', { tag: 'wv2-history' });
		}
	}

	revealTop() {
		this.history.goLatest();
	}

	revealBottom() {
		this.history.goOldest();
	}

	dispose() {
		if (this.frame) cancelAnimationFrame(this.frame);
	}
};
