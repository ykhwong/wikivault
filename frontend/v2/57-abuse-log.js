// The 편집 필터 기록 tab: 특수:편집필터기록 of every wiki, drawn from the API (list=abuselog), and
// 특수:편집필터기록/123, one entry of it.
//
//   search    that of the wiki's own page (29-abuse-log-text.js): user, page, what they did, what
//             the filter did, whether the edit was saved, period, and filters, which are picked
//             from the wiki's list by their description instead of by number. What the API cannot
//             search by is sorted out here (56-special-stream.js).
//   rows      an edit that set off several filters is one row: time, the gravest thing that was
//             done, the page, the user, the filters, and 차이 or that it was not saved
//   unfolded  every filter with what it did, and the edit itself. One that was saved can be
//             thanked for or undone there. One that was not is shown by comparing the texts the
//             log keeps, to those who may see its details (abusefilter-log-detail), with the facts the
//             filters went by.

WV.AbuseLogView = class extends WV.StreamList {
	static get NOUN() { return '기록'; }
	static get LIVE_KEY() { return WV.CONST.STORAGE_KEYS.ABUSE_LOG_LIVE; }
	static get TIMES() { return WV.CONST.LOG_TAB; }

	constructor(view, parts) {
		super(view, parts);
		this.filter = WV.abuseLogText.fromQuery(parts.query, parts.sub);
		this.filters = null; // the wiki's filters [{ id, description, … }], once loaded
	}

	get detailed() {
		return this.can('abusefilter-log-detail');
	}

	// --- Layout ---

	heading() {
		const title = super.heading(this.filter.logid ? '편집 필터 기록 ' + this.filter.logid : '편집 필터 기록');
		this.navEl = WV.h('nav', { class: 'wv2-uc-links', 'aria-label': '편집 필터 관련 문서' });
		return [title, this.navEl];
	}

	controls() {
		const A = WV.abuseLogText;
		const choice = (label, options, key) => {
			const el = this.select(options, this.filter[key], (v) => this.setFilter({ [key]: v }));
			el.setAttribute('aria-label', label);
			return el;
		};
		const go = () => this.setFilter({ user: this.userInput.value.trim(), title: this.pageInput.value.trim() });
		const [userInput, users] = this.nameInput('user', '사용자', this.filter.user, go);
		const [pageInput, pages] = this.nameInput('page', '문서', this.filter.title, go);
		Object.assign(this, { userInput, pageInput });
		this.choices = {
			action: choice('사용자가 한 작업', [['', '작업: 전체'], ...A.ACTIONS, [A.OTHER, '기타']], 'action'),
			taken: choice('필터가 한 조치', [['', '조치: 전체'], ...A.TAKEN.map(([name, label]) => [name, label])], 'taken'),
			impact: choice('저장 여부', A.IMPACTS.map(([name, label]) => [name, label]), 'impact'),
			limit: this.select(A.LIMITS.map((n) => [n, n + '개씩']), this.filter.limit, (v) => this.setFilter({ limit: Number(v) }))
		};
		this.choices.limit.setAttribute('aria-label', '한 번에 보여 줄 개수');
		this.fromInput = this.dateInput('이 날부터', this.filter.from, (from) => this.setFilter({ from }));
		this.toInput = this.dateInput('이 날까지', this.filter.to, (to) => this.setFilter({ to }));
		this.orderSelect = this.select([['', '최신 기록부터'], ['1', '오래된 기록부터']], '', (v) => this.setFilter({ oldest: !!v }));
		this.orderSelect.setAttribute('aria-label', '순서');
		this.filterPanel = this.newPanel();
		return WV.h('div', { class: 'wv2-special-controls' },
			WV.h('span', { class: 'wv2-hist-group' }, userInput, users, pageInput, pages, this.button('보기', go)),
			WV.h('span', { class: 'wv2-hist-group' }, this.opener('필터 고르기', this.filterPanel, () => this.drawFilterPanel()),
				this.choices.taken, this.choices.impact, this.choices.action),
			WV.h('span', { class: 'wv2-hist-date' }, this.fromInput, '~', this.toInput),
			WV.h('span', { class: 'wv2-hist-group' }, this.orderSelect, this.choices.limit),
			this.createLiveButton());
	}

	syncControls() {
		this.userInput.value = this.filter.user;
		this.pageInput.value = this.filter.title;
		Object.entries(this.choices).forEach(([key, el]) => { el.value = String(this.filter[key]); });
		this.fromInput.value = this.filter.from;
		this.toInput.value = this.filter.to;
		this.orderSelect.value = this.filter.oldest ? '1' : '';
	}

	/** Pages about the filters; the last two only for those who may use them */
	drawNav() {
		const mayTest = this.can('abusefilter-modify') || this.can('abusefilter-view-private');
		const pages = [['편집 필터 목록', ''], ['최근 필터의 바뀜', 'history'], ['과거의 편집 검토하기', 'examine']]
			.concat(mayTest ? [['필터 시험하기', 'test'], ['도구', 'tools']] : []);
		this.navEl.replaceChildren(...(this.filter.logid ? [this.special('← 편집 필터 기록 전체', 'AbuseLog')] : []),
			...pages.map(([label, sub]) => {
				const a = this.special(label, 'AbuseFilter', sub);
				return WV.special.inTab(this.wiki, 'AbuseFilter') ? a : this.outside(a);
			}));
	}

	/** The wiki's filters to choose from, those at work first */
	async drawFilterPanel() {
		const panel = this.filterPanel;
		if (!this.filters) {
			panel.replaceChildren(WV.loading.bar());
			await this.loadFilters();
		}
		if (!this.filters) {
			panel.replaceChildren(WV.h('p', { class: 'wv2-rc-help' }, '필터 목록을 불러오지 못했습니다.'));
			return;
		}
		const list = WV.h('div', { class: 'wv2-al-filters' });
		const search = this.input('설명이나 번호로 찾기', '', () => {});
		search.setAttribute('aria-label', '필터 찾기');
		let all = false;
		const draw = () => {
			const words = search.value.trim().toLowerCase();
			const shown = this.filters.filter((f) => this.filter.filters.includes(String(f.id)) ||
				((all || f.enabled) && (!words || String(f.id) === words || f.description.toLowerCase().includes(words))));
			list.replaceChildren(...shown.map((f) => {
				const about = '#' + f.id + (f.private ? ' · 비공개' : '') + (f.deleted ? ' · 삭제됨' : f.enabled ? '' : ' · 꺼짐');
				return this.checkbox(WV.h('span', null, f.description + ' ', WV.h('span', { class: 'wv2-sp-muted' }, about)), this.filter.filters.includes(String(f.id)), (on) => {
					this.setFilter({ filters: this.filter.filters.filter((id) => id !== String(f.id)).concat(on ? String(f.id) : []) });
				});
			}), shown.length ? '' : WV.h('p', { class: 'wv2-rc-help' }, '맞는 필터가 없습니다.'));
		};
		search.addEventListener('input', draw);
		panel.replaceChildren(WV.h('div', { class: 'wv2-rc-options' }, search, this.checkbox('꺼진 필터와 지운 필터도', false, (on) => {
			all = on;
			draw();
		})), list);
		draw();
	}

	/** Once; null when it did not work */
	loadFilters() {
		if (!this.filtersLoading) {
			this.filtersLoading = (async () => {
				const found = [];
				let next = {};
				while (next && found.length < 5000) {
					const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
						action: 'query', list: 'abusefilters', abflimit: 500, abfprop: 'id|description|status|private', formatversion: 2
					}, next)));
					found.push(...((res.query && res.query.abusefilters) || []).map((f) => Object.assign({ description: '(설명 없음)' }, f)));
					next = res.continue;
				}
				this.filters = found.sort((a, b) => b.enabled - a.enabled || a.description.localeCompare(b.description, 'ko'));
				return this.filters;
			})().catch((e) => {
				console.warn('WikiVault v2: filters not loaded', this.wiki, e);
				this.filtersLoading = null;
				return null;
			});
		}
		return this.filtersLoading;
	}

	filterName(id) {
		const filter = (this.filters || []).find((f) => String(f.id) === String(id));
		return filter ? filter.description + ' (#' + id + ')' : '#' + id;
	}

	/** The number of the filter of an entry: the wiki tells it only to some, others find it by the description */
	idOfFilter(hit) {
		if (hit.filter_id) return String(hit.filter_id);
		const same = (this.filters || []).filter((f) => f.description === hit.filter);
		return same.length === 1 ? String(same[0].id) : '';
	}

	// --- Filters ---

	setFilter(change) {
		if (this.filter.logid) { // one entry: the search is a tab of its own
			const query = WV.abuseLogText.toQuery(Object.assign({}, this.filter, { logid: '' }, change));
			WV.tabs.open(WV.special.uri(this.wiki, 'AbuseLog', '', query));
			this.syncControls();
			return;
		}
		Object.assign(this.filter, change);
		this.syncControls();
		this.filterChanged();
		this.load(true);
	}

	filterChanged() {
		const A = WV.abuseLogText;
		const { filter } = this;
		this.view.setOpenUrl(WV.special.url(this.wiki, { base: WV.special.title(this.wiki, 'AbuseLog', filter.logid), query: A.toQuery(filter) }));
		this.showLive();
		const start = A.defaults();
		const back = (keys) => Object.fromEntries(keys.map((key) => [key, start[key]]));
		const set = filter.logid ? [] : A.summary(filter, (id) => this.filterName(id));
		this.summaryEl.replaceChildren(...set.map(({ keys, text }) => this.chip(text, () => {
			this.setFilter(back(keys));
			if (keys.includes('filters') && !this.filterPanel.hidden) this.drawFilterPanel();
		})), set.length > 1 ? this.action('모두 지우기', '조건을 모두 없애고 처음 목록으로', () => this.setFilter(back(set.flatMap((s) => s.keys)))) : '');
	}

	canGrow() {
		return !this.filter.logid && !this.filter.to && !this.filter.oldest;
	}

	olderLabel() {
		return '기록 더 보기';
	}

	// --- Loading ---

	prepare() {
		if (!this.ready) {
			this.ready = (async () => {
				await Promise.all([this.loadMe(), this.loadNames()]);
				this.syncControls();
				this.drawNav();
			})();
			this.ready.catch(() => { this.ready = null; });
		}
		// The filters asked for are found by their description, where the API does not take numbers
		return this.ready.then(async () => {
			if (!this.filter.filters.length) return;
			const known = !!this.filters;
			if (!await this.loadFilters() && !this.detailed) throw new Error('필터 목록을 불러오지 못했습니다.');
			if (!known) this.filterChanged();
		});
	}

	sifts() {
		return WV.abuseLogText.sifts(this.filter, this.detailed);
	}

	async ask({ limit, end, next }) {
		const request = WV.abuseLogText.params(this.filter, this.detailed);
		if (!request) return null;
		if (end) request.aflend = end;
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
			action: 'query', aflprop: 'ids|filter|user|title|action|result|timestamp|hidden|revid', afllimit: limit, curtimestamp: 1, formatversion: 2
		}, request, next)));
		return { list: (res.query && res.query.abuselog) || [], next: (!this.filter.logid && res.continue) || null, now: res.curtimestamp };
	}

	idOf(hit) {
		return hit.id;
	}

	newestFirst(a, b) {
		return WV.abuseLogText.newestFirst(a, b);
	}

	async sift(list) {
		const names = this.detailed ? null : (this.filters || []).filter((f) => this.filter.filters.includes(String(f.id))).map((f) => f.description);
		const found = this.unseen(list).filter((hit) => WV.abuseLogText.matches(hit, this.filter, names));
		// The last row may be an edit whose other filters come only now
		const last = this.entries[this.entries.length - 1];
		if (!last) return found;
		return found.filter((hit) => {
			const joined = WV.abuseLogText.attempts([last.rev, hit]);
			if (joined.length > 1) return true;
			last.rev.hits = joined[0].hits;
			last.rev.revid = joined[0].revid;
			this.fill(last);
			return false;
		});
	}

	combine(found, more) {
		return WV.abuseLogText.attempts(found.concat(more));
	}

	errorText(e) {
		if (e && /permission/.test(e.code || '')) return '이 위키의 편집 필터 기록을 볼 권한이 없습니다.';
		if (e && e.code === 'badvalue') return '이 위키에는 편집 필터 기록이 없습니다.';
		return super.errorText(e);
	}

	emptyText() {
		return this.filter.logid ? '그런 번호의 기록이 없거나 볼 수 없습니다.' : super.emptyText();
	}

	drawn() {
		if (this.filter.logid && this.entries.length === 1 && !this.entries[0].detailsEl) this.toggleDetails(this.entries[0]);
	}

	// --- Rows ---

	entry(attempt) {
		const e = { rev: Object.assign({}, attempt), tagsEl: WV.h('span'), toolsEl: WV.h('span', { class: 'wv2-hist-tools' }) };
		e.el = WV.h('li', { class: 'wv2-rc-row wv2-log-row', dataset: { title: e.rev.title || '' } });
		e.toggle = this.createToggle(e);
		this.fill(e);
		return e;
	}

	/** What the row shows, anew when another filter of the same edit turns up */
	fill(e) {
		const A = WV.abuseLogText;
		const { rev } = e;
		const verdict = A.verdict(rev);
		const names = rev.hits.map((h) => h.filter || '(비공개 필터)');
		const what = rev.hits.map((h, i) => names[i] + ' (' + A.takenText(h) + ')').join(' · ');
		const kind = WV.h('button', {
			type: 'button', class: 'wv2-log-kind' + (verdict.tone ? ' wv2-tone-' + verdict.tone : ''), title: '필터의 조치: ' + verdict.label + '\n이 조치만 보기',
			onclick: () => this.setFilter({ taken: verdict.name })
		}, verdict.label);
		e.el.replaceChildren(e.toggle, this.timeEl(rev.timestamp), kind,
			WV.h('span', { class: 'wv2-rc-title' }, rev.action === 'edit' ? null : WV.h('span', { class: 'wv2-sp-log wv2-al-action' }, A.actionLabel(rev.action)),
				rev.title ? this.titleLink(rev.title) : null),
			WV.h('span', { class: 'wv2-hist-user' }, WV.icon('user'), this.userName(rev), this.authorLinks(rev)),
			WV.h('div', { class: 'wv2-hist-text' },
				WV.h('span', { class: 'wv2-hist-about' + (rev.hidden ? ' wv2-hist-hidden' : ''), title: what }, names.join(' · ')), e.toolsEl),
			...(e.detailsEl ? [e.detailsEl] : []));
		e.toolsEl.replaceChildren(this.outcomeEl(rev));
		this.showToggle(e);
	}

	showToggle(e) {
		super.showToggle(e);
		if (!e.detailsEl || e.detailsEl.hidden) e.toggle.title = '펼치기: 작동한 필터와 편집 내용';
	}

	/** 차이 of an edit that was saved, or that it was not */
	outcomeEl(rev) {
		if (rev.revid) return this.special('차이', 'Diff', String(rev.revid));
		if (rev.action !== 'edit') return WV.h('span');
		return WV.h('span', { class: 'wv2-sp-muted', title: '이 편집은 저장되지 않았습니다' }, '저장 안 됨');
	}

	/** Thanks and the like belong to the unfolded part (WV.ChangeActions asks for them here) */
	rowTools(rev) {
		return [this.outcomeEl(rev)];
	}

	// --- Unfolding a row ---

	info(e) {
		const { rev } = e;
		e.hitsEl = WV.h('ul', { class: 'wv2-al-hits' });
		e.factsEl = WV.h('div', { class: 'wv2-al-facts' });
		this.drawHits(e);
		if (!this.filters) this.loadFilters().then((found) => { if (found && !this.disposed) this.drawHits(e); });
		return WV.h('div', { class: 'wv2-hist-info' },
			WV.h('p', null, WV.h('strong', null, WV.abuseLogText.actionLabel(rev.action)), ' ', rev.title ? this.titleLink(rev.title) : ''),
			WV.h('p', { class: 'wv2-hist-who' }, WV.icon('user'), this.userName(rev, true), this.authorLinks(rev),
				rev.user ? this.action('이 사용자의 편집 필터 기록', rev.user + '의 기록만 보기', () => this.setFilter({ user: rev.user })) : null),
			e.hitsEl, e.factsEl);
	}

	/** Every filter that was set off: what it did, its page, its entry */
	drawHits(e) {
		e.hitsEl.replaceChildren(...e.rev.hits.map((hit) => {
			const id = this.idOfFilter(hit);
			const name = hit.filter || '(비공개 필터)';
			let filter = WV.h('span', null, name);
			if (id && !hit.filter_id) filter = this.special(name, 'AbuseFilter', id);
			else if (id) filter = this.special(name, 'AbuseFilter', id.replace(/^global-/, ''));
			if (id.startsWith('global-')) filter = WV.h('a', { href: 'https://meta.wikimedia.org/wiki/Special:AbuseFilter/' + id.slice(7), target: '_blank', rel: 'noopener' }, name);
			else if (id && !WV.special.inTab(this.wiki, 'AbuseFilter')) filter = this.outside(filter);
			return WV.h('li', null, filter, id ? WV.h('span', { class: 'wv2-sp-muted' }, ' #' + id) : null,
				this.sep(), WV.abuseLogText.takenText(hit),
				hit.id === Number(this.filter.logid) ? null : [this.sep(), this.special('기록 ' + hit.id, 'AbuseLog', String(hit.id))],
				id ? [this.sep(), this.action('이 필터만 보기', '"' + name + '" 필터가 작동한 기록만', () => this.setFilter({ filters: [id] }))] : null,
				this.can('abusefilter-hide-log') && !id.startsWith('global-') ? [this.sep(), this.outside(this.special('숨기기', 'AbuseLog', 'hide', { ['hideids[' + hit.id + ']']: '1' }))] : null);
		}));
	}

	async toggleDetails(e) {
		const first = !e.detailsEl;
		await super.toggleDetails(e);
		if (first || (e.editFailed && !e.detailsEl.hidden)) this.showEdit(e);
	}

	/** The changes: of the revision, or of the texts the log keeps */
	async showEdit(e) {
		const { rev } = e;
		e.editFailed = false;
		e.diffEl.replaceChildren(WV.loading.bar());
		const note = (text) => e.diffEl.replaceChildren(WV.h('p', { class: 'wv2-hist-note' }, text));
		try {
			const [vars, saved] = await Promise.all([
				this.detailed ? this.loadVars(rev) : null,
				rev.revid ? WV.revisionDiff.load(this.wiki, { fromrev: rev.revid, torelative: 'prev' }) : null
			]);
			if (vars) this.drawFacts(e, vars);
			if (saved) {
				const { element, info } = saved;
				if (info.fromrevid) e.diffEl.replaceChildren(element);
				else note('이 편집으로 새로 만든 문서입니다.');
				// Now it is known well enough to be thanked for or undone (WV.ChangeActions)
				Object.assign(rev, { type: 'edit', parentid: info.fromrevid || 0, pageid: info.topageid || info.toid, title: info.totitle || rev.title });
				if (!rev.pageid) return;
				e.actions = new WV.ChangeActions(this, e);
				await e.actions.load();
			} else if (rev.action !== 'edit') {
				note('편집이 아니라서 비교할 내용이 없습니다.');
			} else if (!this.detailed) {
				note('저장되지 않은 편집입니다. 쓰려던 내용은 편집 필터 기록의 세부 내용을 볼 권한이 있는 사용자에게만 보입니다.');
			} else if (!vars || typeof vars.new_wikitext !== 'string') {
				note('이 기록의 세부 내용은 볼 수 없습니다.');
			} else {
				e.diffEl.replaceChildren(await this.compareTexts(rev.title, vars.old_wikitext || '', vars.new_wikitext));
			}
		} catch (err) {
			e.editFailed = true;
			e.diffEl.replaceChildren(WV.revisionDiff.error(err));
		}
	}

	async loadVars(rev) {
		// The same for every filter of the edit; those of private ones are not told (nor is their number)
		const hit = rev.hits.find((h) => h.filter_id) || rev.hits[0];
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
			action: 'query', list: 'abuselog', afllogid: hit.id, aflprop: 'ids|details', formatversion: 2
		}));
		const entry = res.query && res.query.abuselog && res.query.abuselog[0];
		const vars = entry && entry.details;
		return vars && !Array.isArray(vars) && Object.keys(vars).length ? vars : null;
	}

	async compareTexts(title, from, to) {
		mw.loader.load('mediawiki.diff.styles');
		const inline = WV.narrow.phone();
		const side = (name, text) => ({ [name + 'slots']: 'main', [name + 'text-main']: text, [name + 'contentmodel-main']: 'wikitext' });
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).post(Object.assign({
			action: 'compare', prop: 'diff', difftype: inline ? 'inline' : 'table', formatversion: 2, fromtitle: title, totitle: title
		}, side('from', from), side('to', to))));
		return WV.revisionDiff.draw(res.compare && res.compare.body, inline);
	}

	/** What the filters went by: the telling ones, and all of them in a table */
	drawFacts(e, vars) {
		const facts = WV.abuseLogText.facts(vars);
		const text = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
		e.factsEl.replaceChildren(
			facts.length ? WV.h('dl', null, facts.map(([name, value]) => WV.h('div', null, WV.h('dt', null, name), WV.h('dd', null, value)))) : '',
			WV.h('details', { class: 'wv2-al-vars' }, WV.h('summary', null, '필터가 살핀 변수 ' + Object.keys(vars).length + '개'),
				WV.h('table', null, WV.h('tbody', null, Object.keys(vars).sort().map((name) =>
					WV.h('tr', null, WV.h('th', { scope: 'row' }, name), WV.h('td', null, WV.h('pre', null, text(vars[name])))))))));
	}

	/** After an edit made from here: the log has nothing new of it */
	async edited() {}
};
