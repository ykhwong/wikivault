// The 링크 최근 바뀜 tab: 특수:링크최근바뀜 of every wiki, the changes of the pages a page links to
// (or, the other way round, of those that link to it; of a category: of its members). It is
// the 최근 바뀜 tab (57-changes-tab.js) with another source: same filters, rows, groups and live updates.
//
// The API has no such list. The wiki itself makes it, as a special page put in a text that is
// only parsed ({{특수:링크최근바뀜|target=…}}, action=parse), and its rows are read here. So the wiki
// does all the filtering, predictions and experience of the users too, and:
//   - it does so for nobody in particular: there is no 자신의 변경사항 here
//   - there is no "go on from here": more rows are asked for with a higher limit
//   - of log entries it says little: the rest comes from list=logevents
// The page to start from is in the address; the filters begin as usual and are not remembered.

WV.LinkedChangesView = class extends WV.ChangesView {
	static get LIVE_KEY() { return WV.CONST.STORAGE_KEYS.LINKED_TAB_LIVE; }
	static get TIMES() { return WV.CONST.LINKED_TAB; }

	constructor(view, parts) {
		super(view, parts);
		this.remembers = false;
		this.filter = WV.changesFilter.fromQuery(new URLSearchParams(parts.query)); // (the subpage is no number here)
		this.target = (parts.sub || parts.query.get('target') || '').replace(/_/g, ' ').trim();
		this.toTarget = !!Number(parts.query.get('showlinkedto'));
		this.about = null; // { ns, missing } of the page
	}

	// --- Layout ---

	heading() {
		return WV.StreamList.prototype.heading.call(this, '링크된 문서의 최근 바뀜');
	}

	controls() {
		const [input, names] = this.nameInput('page', '문서 또는 분류 이름', this.target, () => this.openTarget(input.value));
		input.classList.add('wv2-lc-target');
		this.directionSelect = this.select([['0', ''], ['1', '']], this.toTarget ? '1' : '0', (v) => {
			this.toTarget = v === '1';
			this.filterChanged();
			this.load(true);
		});
		this.directionSelect.setAttribute('aria-label', '어느 쪽 링크를 따라갈지');
		this.targetLinkEl = WV.h('span', { class: 'wv2-lc-page' });
		this.showTarget();
		return WV.h('div', null,
			WV.h('div', { class: 'wv2-special-controls wv2-lc-controls' },
				input, names, this.button('보기', () => this.openTarget(input.value)), this.directionSelect, this.targetLinkEl),
			super.controls());
	}

	showTarget() {
		const category = !!this.about && this.about.ns === 14;
		const [from, to] = this.directionSelect.options;
		from.textContent = category ? '이 분류에 든 문서의 바뀜' : '이 문서가 링크한 문서의 바뀜';
		to.textContent = category ? '이 분류를 가리키는 문서의 바뀜' : '이 문서를 가리키는 문서의 바뀜';
		this.targetLinkEl.replaceChildren(...(this.target ? [this.toPage('문서 열기', this.target)] : []));
	}

	/** Another page: another tab in the place of this one, with the same filters */
	openTarget(value) {
		const title = value.replace(/_/g, ' ').trim();
		if (!title || title === this.target) {
			if (title) this.load(true);
			return;
		}
		const start = WV.changesFilter.toQuery(WV.changesFilter.defaults());
		const query = Object.fromEntries(Object.entries(WV.changesFilter.toQuery(this.filter)).filter(([key, v]) => start[key] !== v));
		if (this.toTarget) query.showlinkedto = '1';
		const question = title.includes('?'); // (it would end the name of the special page: WV.special.split)
		if (question) query.target = title;
		this.view.replaceWith(WV.special.uri(this.wiki, 'Recentchangeslinked', question ? '' : title, query));
	}

	// --- Filters ---

	groups() {
		return WV.changesFilter.groupsFor(this.wiki, null);
	}

	wikiUrl(query) {
		const question = this.target.includes('?');
		if (question) query.set('target', this.target);
		if (this.toTarget) query.set('showlinkedto', '1');
		return WV.special.url(this.wiki, { base: WV.special.title(this.wiki, 'Recentchangeslinked', question ? '' : this.target), query });
	}

	canGrow() {
		return !!this.target;
	}

	// --- Loading ---

	prepare() {
		return Promise.all([super.prepare(), this.loadTarget()]);
	}

	async loadTarget() {
		if (!this.target || this.about) return;
		try {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({ action: 'query', titles: this.target, formatversion: 2 }));
			const page = (res.query && res.query.pages && res.query.pages[0]) || {};
			this.about = { ns: page.ns, missing: !!page.missing };
			this.showTarget();
		} catch (e) {
			console.warn('WikiVault v2: page not looked up', this.wiki, this.target, e);
		}
	}

	/** The wiki sorts everything out itself */
	sifts() {
		return false;
	}

	oldest() {
		return undefined; // (its days are among the parameters)
	}

	async sift(list) {
		return this.unseen(list);
	}

	emptyText() {
		if (!this.target) return '문서나 분류의 이름을 넣으면 그 문서가 링크한 문서들의 최근 바뀜을 보여 줍니다.';
		if (this.about && this.about.missing) return '"' + this.target + '" 문서가 없습니다.';
		return super.emptyText();
	}

	/** end: only what came since then (poll). next: { shown, rows } how many rows were asked for before, and came */
	async ask({ limit, end, next }) {
		if (!this.target) return null;
		await this.tagsReady;
		const shown = (next && next.shown) || 0;
		const asked = Math.min(shown + limit, WV.CONST.LINKED_TAB.MAX_LIMIT);
		const params = Object.assign(WV.changesFilter.toQuery(this.filter), { enhanced: '0', limit: String(asked) });
		if (this.toTarget) params.showlinkedto = '1';
		if (end) params.from = end.replace(/\D/g, '').slice(0, 14);
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).post({
			action: 'parse', contentmodel: 'wikitext', prop: 'text', disablelimitreport: 1, disableeditsection: 1, formatversion: 2,
			text: WV.linkedChanges.wikitext(this.target, params)
		}));
		const doc = new DOMParser().parseFromString(res.parse.text, 'text/html');
		const rows = Array.from(doc.querySelectorAll('li.mw-changeslist-line'));
		const list = rows.map((li) => WV.linkedChanges.read(li, this.tags)).filter((c) => c && c.title)
			// What came in the meantime is not older than the last row: it is for the next poll
			.filter((c) => !shown || !this.since || c.timestamp <= this.since);
		await this.loadLogs(list);
		// The wiki leaves out rows it cannot show without making up for them (48 of 50): a few less are
		// not the end yet. It is when asking for more brings no more.
		const more = asked < WV.CONST.LINKED_TAB.MAX_LIMIT && rows.length >= asked / 2 && rows.length > ((next && next.rows) || 0);
		return { list, next: more ? { shown: asked, rows: rows.length } : null, now: new Date().toISOString() };
	}

	/** What was done, in the log entries that are new to the list */
	async loadLogs(list) {
		const logs = list.filter((c) => c.type === 'log' && c.logid && !this.seen.has(c.rcid));
		try {
			for (let i = 0; i < logs.length; i += 50) {
				const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
					action: 'query', list: 'logevents', leids: logs.slice(i, i + 50).map((c) => c.logid).join('|'), leprop: 'ids|title|parsedcomment|details', lelimit: 50, formatversion: 2
				}));
				const found = new Map(((res.query && res.query.logevents) || []).map((e) => [e.logid, e]));
				logs.forEach((c) => {
					const e = found.get(c.logid);
					if (!e) return;
					c.logparams = e.params || {};
					if (e.title) c.title = e.title;
					if (e.parsedcomment) c.parsedcomment = e.parsedcomment;
				});
			}
		} catch (e) {
			console.warn('WikiVault v2: log entries not loaded', this.wiki, e); // (the rows say enough)
		}
	}

	/** (the rows have no number of their own) */
	newestFirst(a, b) {
		return a.timestamp === b.timestamp ? 0 : a.timestamp < b.timestamp ? 1 : -1;
	}

	// --- Rows ---

	/** Here the edit of a Wikidata item is known, other than in the 최근 바뀜 tab */
	changeLinks(rev) {
		if (rev.type !== 'external' || !rev.itemDiff) return super.changeLinks(rev);
		return [WV.h('a', { href: rev.itemDiff, target: '_blank', rel: 'noopener', title: '위키데이터 항목의 차이 (새 브라우저 탭)' }, '차이'), this.historyLink(rev.title)];
	}

	/** (the wiki has made Wikidata's summaries readable already) */
	changeComment(rev) {
		return this.comment(rev);
	}
};

/** Asking for the wiki's list, and reading its rows */
WV.linkedChanges = {
	/** @param {string} target @param {Object} params of 특수:링크최근바뀜 */
	wikitext(target, params) {
		// (what no title and no parameter has would end the braces)
		const safe = (value) => String(value).replace(/[{}|[\]<>\n]/g, ' ').trim();
		return '{{Special:Recentchangeslinked|target=' + safe(target) +
			Object.entries(params).map(([key, value]) => '|' + key + '=' + safe(value)).join('') + '}}';
	},

	TYPES: { edit: 'edit', new: 'new', log: 'log', categorize: 'categorize', wikibase: 'external' },

	/** The name of a tag as it is in a class (Sanitizer::escapeClass) */
	className(tag) {
		return tag.replace(/(^[0-9-])|[\x00-\x20!"#$%&'()*+,./:;<=>?@[\]^`{|}~\u00a0]+/g, '_');
	},

	/**
	 * A row as list=recentchanges would tell it.
	 * @param {Element} li
	 * @param {Object} tags the wiki's tags, by name
	 */
	read(li, tags) {
		const classes = Array.from(li.classList);
		const source = classes.map((c) => /^mw-changeslist-src-(?:mw-)?(\w+)$/.exec(c)).find(Boolean);
		const type = this.TYPES[source && source[1]];
		const ts = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(li.dataset.mwTs || '');
		if (!type || !ts) return null;
		const text = (selector) => {
			const el = li.querySelector(selector);
			return el ? el.textContent.trim() : '';
		};
		const params = (selector) => {
			const a = li.querySelector(selector);
			return a ? new URL(a.getAttribute('href'), 'https://localhost/').searchParams : new URLSearchParams();
		};
		const number = (value) => Number(value) || 0;
		const line = li.querySelector('[data-target-page]');
		const user = li.querySelector('.mw-userlink');
		const diff = params('a.mw-changeslist-diff');
		const c = {
			type,
			timestamp: ts[1] + '-' + ts[2] + '-' + ts[3] + 'T' + ts[4] + ':' + ts[5] + ':' + ts[6] + 'Z',
			title: (line && line.dataset.targetPage) || text('.mw-title a') || '',
			revid: number(li.dataset.mwRevid),
			old_revid: number(diff.get('oldid')),
			pageid: number(diff.get('curid')) || number(params('a.mw-changeslist-history').get('curid')),
			user: user ? user.textContent.trim() : '',
			anon: !!user && user.classList.contains('mw-anonuserlink'),
			temp: !!user && user.classList.contains('mw-tempuserlink'),
			userhidden: !user,
			minor: !!li.querySelector('abbr.minoredit'),
			bot: !!li.querySelector('abbr.botedit'),
			tags: this.tagsOf(classes, tags)
		};
		const bytes = li.querySelector('.mw-diff-bytes');
		if (bytes && (type === 'edit' || type === 'new')) {
			c.newlen = number((bytes.getAttribute('title') || '').replace(/\D/g, ''));
			c.oldlen = c.newlen - number(bytes.textContent.replace(/[\u2212\u2013]/g, '-').replace(/[^\d-]/g, ''));
		}
		if (type === 'log') {
			c.logid = number(li.dataset.mwLogid);
			[c.logtype, c.logaction] = (li.dataset.mwLogaction || '').split('/');
		}
		const item = type === 'external' && li.querySelector('a.extiw[href*="diff="]');
		if (item) c.itemDiff = item.href;
		const comment = li.querySelector('.comment');
		if (comment && comment.closest('.history-deleted')) c.commenthidden = true;
		else if (comment) c.parsedcomment = this.withoutBrackets(comment);
		c.rcid = [type, c.logid || c.revid || (item ? new URL(item.href).searchParams.get('diff') : ''), li.dataset.mwTs, c.title, c.user].join(':');
		return c;
	},

	tagsOf(classes, tags) {
		if (!this.names || this.names.of !== tags) this.names = { of: tags, map: new Map(Object.keys(tags).map((t) => [this.className(t), t])) };
		const found = classes.filter((c) => c.startsWith('mw-tag-')).map((c) => c.replace(/^mw-tag-(marker-)?/, ''));
		return Array.from(new Set(found)).map((name) => this.names.map.get(name) || name);
	},

	/** Older rows have their summary in brackets, newer ones have them from the style sheet */
	withoutBrackets(el) {
		if (!el.classList.contains('comment--without-parentheses') && /^\(.*\)$/s.test(el.textContent)) {
			const first = el.firstChild;
			const last = el.lastChild;
			if (first.nodeType === 3 && last.nodeType === 3) {
				first.data = first.data.replace(/^\(\u200e?/, '');
				last.data = last.data.replace(/\)$/, '');
			}
		}
		return el.innerHTML.trim();
	}
};
