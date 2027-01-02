// What the lists of revisions have in common: the 역사 tab (57-history.js) and the 최근 바뀜 tab
// (57-changes-tab.js). Users, summaries and change tags of a row, and the button that
// unfolds it.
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
	 * What can be done with one revision: 감사 표현, 편집 취소, 되돌리기.
	 * @param {Object} view what 57-history-actions.js works with: me, anon, can(right), canEdit, latestId, …
	 */
	revisionTools(r, view = this) {
		const rollback = view.can('rollback') && view.canEdit && r.revid === view.latestId && !!r.parentid && !!r.user && !r.userhidden;
		return [
			this.thanks(r, view), // first: not every row has it, and 편집 취소 stays in line
			view.canEdit && WV.historyText.undoRange([r]) ? this.action('편집 취소', '이 편집만 취소', () => WV.historyActions.undo(view, [r])) : null,
			rollback ? this.action('되돌리기', r.user + '의 잇따른 편집을 모두 되돌리기', () => WV.historyActions.rollback(view, r)) : null
		];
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
