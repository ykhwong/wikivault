// What the lists of revisions have in common: the 역사 tab (57-history.js), the 최근 바뀜 tab
// (57-changes-tab.js) and the 기여 tab (57-contributions.js). Users, summaries and change tags of a
// row, and the button that unfolds it (WV.RevisionList); for the two with many pages also the
// namespaces, the unfolded part and what can be done with an edit (WV.EditList, WV.ChangeActions).
//
// A row is { rev, toggle, tagsEl, allTagsEl?, detailsEl? }; rev is a revision of the API
// (user, anon, temp, userhidden, parsedcomment, commenthidden, tags). A list has
// this.entries (its rows), this.filter.tag, this.tagSelect, setFilter(change) and
// toggleDetails(row).

WV.RevisionList = class extends WV.SpecialList {
	constructor(view, parts) {
		super(view, parts, {});
		this.entries = [];
		this.tags = {};  // the wiki's change tags (WV.historyActions.tags)
		this.names = {}; // { user, talk }: how the wiki calls the namespaces of users
	}

	/** Before the first rows are drawn */
	async loadNames() {
		if (this.names.user) return;
		const info = await WV.wiki.siteinfo(this.wiki);
		this.names = { user: info.namespaces[2].name, talk: info.namespaces[3].name };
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

	// --- Pieces of rows ---

	action(label, title, run) {
		return WV.h('button', { type: 'button', class: 'wv2-link-button', title, onclick: run }, label);
	}

	/**
	 * What can be done with one revision: 감사 표현, 편집 취소, 일괄 되돌리기.
	 * @param {Object} view what 57-history-actions.js works with: me, anon, can(right), canEdit, latestId, …
	 */
	revisionTools(r, view = this) {
		return [
			this.thanks(r, view), // first: not every row has it, and 편집 취소 stays in line
			view.canEdit && WV.historyText.undoRange([r]) ? this.action('편집 취소', '이 편집만 취소', () => WV.historyActions.undo(view, [r])) : null,
			view.canEdit && r.revid === view.latestId ? this.rollback(r, view) : null
		];
	}

	/** 일괄 되돌리기 of the latest revision of a page (the caller knows that it is), for those who may */
	rollback(r, view) {
		if (!view.can('rollback') || !r.parentid || !r.user || r.userhidden) return null;
		return this.action('일괄 되돌리기', r.user + '의 잇따른 편집을 모두 되돌리기', () => WV.historyActions.rollback(view, r));
	}

	/** 감사 표현, or that it was done; only for users with an account */
	thanks(r, view) {
		if (!view.me || this.isTemp({ user: view.me }) || !WV.historyText.canThank(r, view.me, this.isTemp(r))) return null;
		return WV.historyActions.hasThanked(this.wiki, r.revid)
			? WV.h('span', { class: 'wv2-hist-thanked', title: '이 편집에 감사를 표했습니다.' }, '감사 완료')
			: this.action('감사 표현', r.user + '에게 이 편집에 대한 감사 알림 보내기', () => WV.historyActions.thank(view, r));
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

	showToggle(e) {
		const open = !!e.detailsEl && !e.detailsEl.hidden;
		e.toggle.title = open ? '접기' : '펼치기: 요약 전체, 태그, 바뀐 내용';
		e.toggle.setAttribute('aria-label', open ? '접기' : '펼치기');
		e.toggle.setAttribute('aria-expanded', String(open));
	}
};

/**
 * A list of edits to many pages: the 최근 바뀜 and 기여 tabs. Its rows unfold with what can be done
 * with the edit (WV.ChangeActions) and the changes. A revision here has type ('edit' or 'new'; anything
 * else has no changes to show), title, pageid and oresscores, too. A list has info(row), edited(row)
 * and rowTools(rev, view): what can be done from the row itself, at its right end (row.toolsEl).
 */
WV.EditList = class extends WV.RevisionList {
	constructor(view, parts) {
		super(view, parts);
		this.me = null;       // the user's name, null when not logged in
		this.rights = new Set(); // the user's
		this.namespaces = []; // [{ id, name }]
		this.openers = [];    // [{ button, panel }]
	}

	can(right) {
		return this.rights.has(right);
	}

	/** The user's name (null without an account) and rights on this wiki */
	async loadMe() {
		const home = WV.wiki.isHome(this.wiki);
		this.me = home && !mw.user.isAnon() ? mw.user.getName() : null;
		if (home && !this.me) return;
		try {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({ action: 'query', meta: 'userinfo', uiprop: 'rights', formatversion: 2 }));
			const user = res.query.userinfo;
			this.me = user.anon ? null : user.name;
			this.rights = new Set(user.rights || []);
		} catch (e) {
			console.warn('WikiVault v2: user not loaded', this.wiki, e);
		}
	}

	async loadSpaces() {
		const info = await WV.wiki.siteinfo(this.wiki);
		this.namespaces = Object.values(info.namespaces || {}).filter((n) => n.id >= 0).sort((a, b) => a.id - b.id)
			.map((n) => ({ id: n.id, name: n.id === 0 ? '(일반)' : n.name }));
	}

	spaceName(id) {
		return (this.namespaces.find((n) => n.id === id) || { name: String(id) }).name;
	}

	/** A button that opens its panel and closes the others. draw(): fills the panel */
	opener(label, panel, draw) {
		const button = this.button('', () => {
			const open = panel.hidden;
			this.openers.forEach((o) => {
				o.panel.hidden = true;
				o.button.setAttribute('aria-expanded', 'false');
			});
			if (!open) return;
			draw();
			panel.hidden = false;
			button.setAttribute('aria-expanded', 'true');
		});
		button.classList.add('wv2-rc-opener');
		button.append(WV.h('span', null, label), WV.icon('chevron'));
		button.setAttribute('aria-expanded', 'false');
		this.openers.push({ button, panel });
		return button;
	}

	/** The namespaces to choose from, in a panel: this.filter.namespaces, invert and associated */
	drawSpaces(panel) {
		const toggle = (key, label, title) => {
			const box = this.checkbox(label, this.filter[key], (on) => {
				this.filter[key] = on;
				// Without a namespace it makes no difference yet
				if (this.filter.namespaces.length) this.setFilter({}, { panel: true });
			});
			box.title = title;
			return box;
		};
		panel.replaceChildren(
			WV.h('div', { class: 'wv2-rc-options' },
				toggle('invert', '고른 이름공간 빼고 보기', '고른 이름공간을 뺀 나머지를 보여 줍니다'),
				toggle('associated', '토론 짝도 함께', '문서를 고르면 그 토론도, 토론을 고르면 그 문서도')),
			WV.h('div', { class: 'wv2-rc-spaces' }, this.namespaces.map(({ id, name }) =>
				this.checkbox(name, this.filter.namespaces.includes(id), (on) => {
					const namespaces = this.filter.namespaces.filter((n) => n !== id).concat(on ? id : []).sort((a, b) => a - b);
					this.setFilter({ namespaces }, { panel: true });
				}))));
	}

	// --- Pieces of rows ---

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

	/** What the wiki's predictions say of an edit, or null */
	guesses(rev) {
		const texts = WV.changesFilter.groupsFor(this.wiki, this.me).filter((g) => g.scores).map((g) => {
			const level = WV.changesFilter.levels(rev, g.key, this.wiki).pop();
			return level && g.title + ': ' + g.options.find((o) => o[0] === level)[1] +
				' (' + (g.key === 'damaging' ? '문제 있는 편집일 확률 ' : '선의일 확률 ') + Math.round(rev.oresscores[g.key].true * 100) + '%)';
		}).filter(Boolean);
		return texts.length ? WV.h('p', { class: 'wv2-rc-guess' }, texts.join(' · ')) : null;
	}

	/** Drawn again when the rights, the latest revision of the page or the thanks change */
	drawTools(e) {
		const view = new WV.ChangeActions(this, e);
		view.rights = this.rights;
		view.me = this.me;
		view.anon = !this.me;
		e.toolsEl.replaceChildren(...this.rowTools(e.rev, view).filter(Boolean));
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
		e.actions = new WV.ChangeActions(this, e);
		e.actions.load();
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
};

/**
 * What can be done with one edit of the list. It is the "view" 57-history-actions.js gets: the
 * user's rights and the page's latest revision are asked for when the row is unfolded (entry.actions).
 * The tools of the row itself have one of their own, with what the list knows (drawTools).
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
		const { rev, actionsEl } = this.entry;
		if (!actionsEl) return; // not unfolded
		actionsEl.replaceChildren(...this.list.revisionTools(rev, this).filter(Boolean), this.ipPart(rev) || '');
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

	/** After thanks: both in the row and in its unfolded part */
	redrawRevision() {
		if (this.entry.actions) this.entry.actions.draw();
		this.list.drawTools(this.entry);
	}

	edited() {
		const tab = WV.tabs.findByUri(WV.uri.wiki(this.wiki, this.title));
		if (tab && !tab.dirty && typeof tab.view.refresh === 'function') tab.view.refresh();
		if (this.entry.actions) this.entry.actions.load();
		return this.list.edited(this.entry);
	}
};
