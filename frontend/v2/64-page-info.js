// 문서 정보: statistics of the active tab's page, at the bottom of the right sidebar, under
// 많이 본 문서 (64-recent-changes.js). After kowiki's Gadget-XTools-ArticleInfo, but from
// XTools' JSON: its ready-made HTML would be put into the wiki's page as it is, and its
// links would leave WikiVault. The lines themselves: 29-page-info.js.
//
// It shows wiki page tabs and the explorer's preview of a wiki page; for anything else
// (special pages, local and cloud files, untitled tabs) it says that there is nothing.
//
// XTools is asked only while the section can be seen (unfolded, sidebar shown, browser tab
// in front) and the page has stayed active for DWELL_MS: passing through tabs asks nothing.
// Statistics and prose are two requests, sent together; each is shown when it comes.
// Answers are kept for KEEP_MS, or until the tab has a newer revision than they know
// (saved here): 'doc' event of the page tab. XTools may lag behind a save, so it is given
// SAVED_WAIT_MS, and is asked once per revision; the last edit is then the tab's own.
//
// The body has a fixed height: 많이 본 문서 above it must not move under the mouse when
// another tab is chosen or an answer comes.
//
// The icon beside the title leads to all of XTools' statistics of the page. It needs no
// answer from XTools, so it is there while the section is folded too; not without a page.

WV.pageInfoPanel = {
	DWELL_MS: 600,
	SAVED_WAIT_MS: 5000,
	KEEP_MS: 10 * 60 * 1000,
	RETRY_MS: 60 * 1000,    // a page that failed is asked again by itself after this at the earliest
	TIMEOUT_MS: 30 * 1000,
	MAX_KEPT: 50,

	element: null,
	kept: new Map(), // key -> entry (see ask), the oldest first
	drawn: null,     // what the body shows (draw)
	timer: null,
	timerFor: null,

	create() {
		this.header = WV.h('button', {
			type: 'button',
			class: 'wv2-sidebar-header wv2-outline-header'
		}, WV.icon('chevron', 'wv2-outline-chevron'), WV.h('span', null, '문서 정보'));
		this.out = WV.h('a', {
			class: 'wv2-changes-out',
			target: '_blank',
			rel: 'noopener',
			title: '전체 통계: XTools에서 이 문서의 전체 통계를 새 브라우저 탭으로 엽니다',
			'aria-label': '이 문서의 전체 통계를 새 브라우저 탭으로 보기',
			hidden: true
		}, WV.icon('openOut'));
		// The whole line folds the section, but for the icon in it (as in 많이 본 문서)
		const head = WV.h('div', {
			class: 'wv2-top-head',
			onclick: (e) => {
				if (!this.out.contains(e.target)) this.setCollapsed(!this.collapsed);
			}
		}, this.header, this.out);
		this.body = WV.h('div', { class: 'wv2-pageinfo-body' });
		this.element = WV.h('section', { class: 'wv2-pageinfo', 'aria-label': '문서 정보' }, head, this.body);
		this.collapsed = !!WV.storage.get(WV.CONST.STORAGE_KEYS.PAGE_INFO_COLLAPSED, false);
		this.applyCollapsed();
		['tabs', 'outline', 'doc'].forEach((name) => WV.events.on(name, () => this.sync()));
		return this.element;
	},

	setCollapsed(collapsed) {
		this.collapsed = collapsed;
		WV.storage.set(WV.CONST.STORAGE_KEYS.PAGE_INFO_COLLAPSED, collapsed);
		this.applyCollapsed();
		this.sync();
	},

	applyCollapsed() {
		this.element.classList.toggle('wv2-collapsed', this.collapsed);
		this.header.setAttribute('aria-expanded', String(!this.collapsed));
		this.body.hidden = this.collapsed;
	},

	canBeSeen() {
		return !this.collapsed && WV.changesPanel.canBeSeen();
	},

	/** The page of the active tab: { key, wiki, title, missing, latest }, or null */
	target() {
		const tab = WV.tabs.active();
		if (!tab) return null;
		const view = tab.view;
		let page = WV.uri.parse(tab.uri);
		if (tab.uri === WV.PREVIEW_URI) page = view.current && view.current.wiki ? view.current : null;
		else if (!page || page.scheme !== 'wiki') page = null;
		if (!page || !WV.wiki.exists(page.wiki) || WV.isSpecialTitle(page.title, page.wiki)) return null;
		const doc = view instanceof WV.WikiPageView ? view.doc : null;
		const title = (doc && doc.title) || page.title;
		return {
			key: page.wiki + '/' + title,
			wiki: page.wiki,
			title,
			missing: !!doc && !doc.exists,
			latest: (doc && doc.exists && doc.revision) || null
		};
	},

	/** Called whenever the page, its revision or what can be seen may have changed; cheap */
	sync() {
		if (!this.element) return;
		const target = this.target();
		this.updateOut(target);
		if (!this.canBeSeen()) {
			this.cancel();
			return;
		}
		this.draw(target);
		if (!target || target.missing) {
			this.cancel();
			return;
		}
		const wait = this.waitFor(target);
		if (wait === null) {
			this.cancel();
			return;
		}
		const timerFor = target.key + '@' + (target.latest ? target.latest.id : '');
		if (this.timer && this.timerFor === timerFor) return;
		this.cancel();
		this.timerFor = timerFor;
		this.timer = setTimeout(() => {
			this.timer = null;
			this.ask(target);
		}, wait);
	},

	/** The icon beside the title: only for a page that XTools can know */
	updateOut(target) {
		this.out.hidden = !target || target.missing;
		if (!this.out.hidden) this.out.href = WV.pageInfo.fullUrl(WV.wiki.host(target.wiki), target.title);
	},

	cancel() {
		clearTimeout(this.timer);
		this.timer = null;
	},

	/** How long to wait before asking for the page; null: nothing to ask */
	waitFor(target) {
		const entry = this.kept.get(target.key);
		if (!entry) return this.DWELL_MS;
		if (entry.pending) return null;
		const age = Date.now() - entry.time;
		if (entry.failed) return age > this.RETRY_MS ? this.DWELL_MS : null;
		if (age > this.KEEP_MS) return this.DWELL_MS;
		const saved = WV.pageInfo.isBehind(entry.info, target.latest) && target.latest.id > entry.revision;
		return saved ? this.SAVED_WAIT_MS : null;
	},

	/** Asks XTools for both parts; what was known of the page stays until the answers are there */
	async ask(target) {
		const before = this.kept.get(target.key);
		const entry = {
			info: before ? before.info : null,
			prose: before ? before.prose : null,
			infoState: 'loading',   // 'loading' | 'ok' | 'none' (XTools does not know the page) | 'error'
			proseState: 'loading',
			userPrefix: before ? before.userPrefix : 'User',
			revision: target.latest ? target.latest.id : 0,
			time: Date.now(),
			pending: true,
			failed: false
		};
		this.kept.delete(target.key); // to the end: the newest
		this.kept.set(target.key, entry);
		if (this.kept.size > this.MAX_KEPT) this.kept.delete(this.kept.keys().next().value);
		this.redraw(target.key);

		// The wiki's own names (사용자, 특수:차이), so that a page is always the same tab
		const names = Promise.all([WV.wiki.siteinfo(target.wiki), WV.special.aliases(target.wiki)]).then(([siteinfo]) => {
			const user = siteinfo.namespaces && siteinfo.namespaces[2];
			if (user && user.name) entry.userPrefix = user.name;
		}).catch(() => {}); // the English names work too

		const load = async (kind, name) => {
			try {
				const [data] = await Promise.all([this.fetch(kind, target), names]);
				entry[name] = data;
				entry[name + 'State'] = data ? 'ok' : 'none';
			} catch (e) {
				console.warn('WikiVault v2: page statistics not loaded', kind, target.key, e);
				entry[name + 'State'] = 'error';
			}
			this.redraw(target.key);
		};
		await Promise.all([load('articleinfo', 'info'), load('prose', 'prose')]);
		entry.pending = false;
		entry.failed = [entry.infoState, entry.proseState].some((s) => s !== 'ok');
		entry.time = Date.now();
		this.sync(); // the page may have been saved meanwhile
	},

	/** @returns {Promise<Object|null>} null: XTools does not know the page */
	async fetch(kind, target) {
		const abort = new AbortController();
		const timer = setTimeout(() => abort.abort(), this.TIMEOUT_MS);
		try {
			const res = await fetch(WV.pageInfo.apiUrl(kind, WV.wiki.host(target.wiki), target.title), {
				credentials: 'omit',
				signal: abort.signal
			});
			if (res.status === 404) return null;
			if (!res.ok) throw new Error('HTTP ' + res.status);
			return await res.json();
		} finally {
			clearTimeout(timer);
		}
	},

	retry() {
		const target = this.target();
		const entry = target && this.kept.get(target.key);
		if (!target || (entry && entry.pending)) return;
		this.cancel();
		this.ask(target);
	},

	// --- Drawing ---

	/** An answer for key came: drawn if its page is still the active one */
	redraw(key) {
		if (!this.canBeSeen()) return;
		const target = this.target();
		if (target && target.key === key) this.draw(target);
	},

	draw(target) {
		const entry = target ? this.kept.get(target.key) : null;
		// Nothing changed since the last time (the outline reports every scrolled heading)
		const state = !target ? '' : [
			target.key, target.missing, target.latest ? target.latest.id : 0,
			entry ? entry.time + entry.infoState + entry.proseState : '', Math.floor(Date.now() / 60000)
		].join('|');
		if (this.drawn === state) return;
		this.drawn = state;

		if (!target) {
			this.message('이 탭에는 표시할 문서 정보가 없습니다.');
		} else if (target.missing) {
			this.message('아직 없는 문서입니다.');
		} else if (!entry || (entry.infoState === 'loading' && !entry.info && !entry.prose)) {
			this.message(WV.loading.TEXT);
		} else if (entry.infoState === 'none') {
			this.message('XTools에 이 문서의 정보가 없습니다. 새 문서는 조금 뒤에 나올 수 있습니다.', true);
		} else if (entry.infoState === 'error' && !entry.info && entry.proseState !== 'ok') {
			this.message('문서 정보를 불러오지 못했습니다.', true);
		} else {
			this.list(target, entry);
		}
	},

	message(text, retry) {
		this.body.replaceChildren(WV.h('div', { class: 'wv2-pageinfo-message', role: 'status' },
			WV.loading.status(text),
			retry ? [' ', this.retryButton()] : null));
	},

	retryButton() {
		return WV.h('button', { type: 'button', class: 'wv2-link-button', onclick: () => this.retry() }, '다시 시도');
	},

	list(target, entry) {
		const rows = WV.pageInfo.rows(entry.info, entry.prose, target.latest, Date.now());
		const grade = WV.pageInfo.grade(entry.info);
		const failed = entry.infoState === 'error' || entry.proseState === 'error';
		const foot = failed ? WV.h('span', null, '일부를 불러오지 못함 ', this.retryButton())
			: grade ? WV.h('span', { title: '이 위키의 문서 품질 등급' }, '문서 등급 ' + grade) : null;
		this.body.replaceChildren(
			WV.h('dl', { class: 'wv2-pageinfo-list' }, rows.map((row) => WV.h('div', { title: row.title || null },
				WV.h('dt', null, row.label),
				WV.h('dd', null, row.parts.map((part, i) => [i ? ' · ' : null, this.part(target, part, entry)]))))),
			...(foot ? [WV.h('div', { class: 'wv2-pageinfo-foot' }, foot)] : []));
	},

	/** Links with a wv2Uri open as tabs: the sidebar's click handler (WV.special.onLinkClick) */
	part(target, { text, link }, entry) {
		if (!link) return text;
		const { wiki, title } = target;
		if (link.to === 'views') {
			return WV.h('a', {
				href: WV.pageInfo.viewsUrl(WV.wiki.host(wiki), title, link.days),
				target: '_blank',
				rel: 'noopener',
				title: '날짜별 조회수를 새 브라우저 탭으로 엽니다'
			}, text);
		}
		if (link.to === 'history') {
			return WV.h('a', {
				href: WV.wikiUrl(wiki, title, { action: 'history' }),
				title: '문서 역사',
				onclick: (e) => {
					if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
					e.preventDefault();
					WV.special.openAbout(wiki, 'History', title);
				}
			}, text);
		}
		if (link.to === 'user') {
			// Users without an account have no user page to speak of: their edits
			const anon = mw.util.isIPAddress(link.name) || (mw.util.isTemporaryUser && mw.util.isTemporaryUser(link.name));
			const page = entry.userPrefix + ':' + link.name;
			return WV.h('a', {
				href: WV.wikiUrl(wiki, anon ? 'Special:Contributions/' + link.name : page),
				title: '최초 작성자: ' + link.name,
				dataset: { wv2Uri: anon ? WV.special.uri(wiki, 'Contributions', link.name) : WV.uri.wiki(wiki, page) }
			}, text);
		}
		const real = link.to === 'diff' ? 'Diff' : 'PermanentLink';
		return WV.h('a', {
			href: WV.wikiUrl(wiki, 'Special:' + real + '/' + link.id),
			dataset: { wv2Uri: WV.special.uri(wiki, real, String(link.id)) }
		}, text);
	}
};
