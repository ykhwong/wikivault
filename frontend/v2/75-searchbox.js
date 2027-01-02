// Search box in the title bar (design §10.1).
// Typing shows the same suggestions as Wikipedia's own search box (as v1 did): the
// completion search (generator=prefixsearch) of the chosen wiki with the profile of the
// user's 환경 설정 → 검색 완성 (cirrussearch-pref-completion-profile), each with its
// image, short description and the redirect it was found by ("X에서 넘어옴").
// Nothing opens while typing. Enter on a suggestion opens it; Enter on the typed text
// opens that page when it exists (redirects followed; upper and lower case aside, as the
// wiki's own 보기 does), a user page also when it does not (52-missing-user.js says whether
// there is such a user), else the search tab (56-search.js).
// A namespace may be typed by any of its names: 사:A and User:A search for 사용자:A.
// Each suggestion also shows, as v1 did, in how many other languages it exists, and
// outside kowiki whether kowiki has it and its translation priority: the explorer's
// marks (65-explorer.js langParts, sharing its cache). The ko mark opens the Korean page.
// When the typed title itself does not exist, a last row "X 문서 만들기" opens that
// page as a tab in source mode (creatable / createPage, shared with the explorer);
// without the right to create it the row stays, greyed, and says so.

WV.searchbox = {
	DEBOUNCE_MS: 200,
	LIMIT: 10,
	items: [],
	selected: -1,
	token: 0,

	create() {
		// kowiki, enwiki, zhwiki, jawiki, the recently used ones, and 다른 위키… (21-wiki-list.js)
		this.wiki = WV.CONST.HOME_WIKI;
		this.wikiSelect = WV.h('select', { class: 'wv2-search-wiki', 'aria-label': '검색할 위키' });
		WV.wikiList.bindSelect(this.wikiSelect, () => this.wiki, (wiki) => {
			this.wiki = wiki;
			this.input.focus();
			this.suggest();
		});
		this.input = WV.h('input', {
			type: 'search',
			placeholder: '문서 검색',
			'aria-label': '문서 검색',
			'aria-autocomplete': 'list',
			autocomplete: 'off',
			spellcheck: 'false',
			oninput: () => this.schedule(),
			onkeydown: (e) => this.onKey(e),
			onfocus: () => { if (this.items.length) this.dropdown.hidden = false; },
			onblur: () => setTimeout(() => { this.dropdown.hidden = true; }, 150)
		});
		this.dropdown = WV.h('ul', { class: 'wv2-search-dropdown', role: 'listbox', hidden: true });
		return WV.h('div', { class: 'wv2-search' }, this.wikiSelect,
			WV.h('div', { class: 'wv2-search-field' }, this.input, this.dropdown));
	},

	schedule() {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.suggest(), this.DEBOUNCE_MS);
	},

	async suggest() {
		const query = this.input.value.trim();
		const wiki = this.wiki;
		const token = ++this.token;
		if (!query) {
			this.show([]);
			return;
		}
		const [pages, missing, local] = await Promise.all([
			WV.searchbox.complete(wiki, query, { limit: this.LIMIT, ns: 0, details: true }).catch((e) => {
				console.warn('WikiVault v2: completion search failed', e);
				return [];
			}),
			this.creatable(wiki, query),
			this.localQuery(wiki, query)
		]);
		if (token !== this.token) return; // a newer query is on its way
		this.show(pages.map((p) => Object.assign({ kind: 'page' }, p))
			.concat([{ kind: 'search', title: local }])
			.concat(missing ? [{ kind: 'create', title: missing.title, canCreate: missing.canCreate }] : []), wiki);
		this.annotate(token, wiki, this.items);
	},

	/** Fills the language slots of the suggestions (on kowiki the count only), once known */
	async annotate(token, wiki, items) {
		const pages = items.filter((it) => it.kind === 'page' && it.metaEl);
		if (!pages.length) return;
		const cache = WV.explorer.langCache;
		const missing = [...new Set(pages.map((it) => it.title))].filter((t) => !cache.has(wiki + '|' + t));
		if (missing.length) {
			try {
				const infos = await WV.explorer.fetchLangs(wiki, missing);
				infos.forEach((info, t) => cache.set(wiki + '|' + t, info));
			} catch (e) {
				console.warn('WikiVault v2: language counts failed', e);
				return;
			}
		}
		if (token !== this.token) return;
		pages.forEach((it) => {
			const info = cache.get(wiki + '|' + it.title);
			// No title: the 🌐 count stays a plain mark (its language menu would close the list)
			if (info) it.metaEl.replaceChildren(...WV.explorer.langParts(info, wiki));
		});
	},

	/**
	 * The slot for a suggestion's language marks. A click on the ko mark opens the
	 * Korean page (its own handler) instead of the suggestion, and closes the list.
	 */
	langSlot() {
		const slot = WV.h('span', {
			class: 'wv2-explorer-meta wv2-search-langs',
			onmousedown: (e) => {
				if (!e.target.closest('button')) return;
				e.preventDefault(); // keep the focus in the input
				e.stopPropagation(); // not a pick of the suggestion
			}
		});
		slot.addEventListener('click', (e) => {
			if (e.target.closest('button')) this.close();
		}, true);
		return slot;
	},

	/**
	 * The query with its namespace by the wiki's own name (WV.searchText.localQuery). Every
	 * wiki has its own names and aliases (siteinfo). Some have two names for users, by the
	 * user's gender (Benutzer / Benutzerin): only the wiki can tell which one it is.
	 */
	async localQuery(wiki, query) {
		if (!query.includes(':')) return query;
		try {
			const table = await WV.wiki.table(wiki);
			const local = WV.searchText.localQuery(query, table);
			if (WV.wiki.isHome(wiki) || ![2, 3].includes(WV.titlePath.splitTitle(local, table).ns.id)) return local;
			const res = await WV.wiki.call(WV.wiki.api(wiki).get({ action: 'query', titles: local, formatversion: 2 }));
			const page = res.query && res.query.pages && res.query.pages[0];
			if (!page || page.invalid) return local;
			return page.title.slice(0, page.title.indexOf(':')) + local.slice(local.indexOf(':'));
		} catch (e) {
			console.warn('WikiVault v2: namespaces not loaded', e);
			return query;
		}
	},

	/** The user's 검색 완성 preference (completion profile), or null for the wiki's default */
	profile() {
		const value = mw.user && mw.user.options ? mw.user.options.get('cirrussearch-pref-completion-profile') : null;
		return typeof value === 'string' && value ? value : null;
	},

	/**
	 * Wikipedia's title completion search (also used by the explorer, 65-explorer.js).
	 * @param {Object} options limit, ns (namespace id), details (image + short description)
	 * @returns {Promise<{title: string, from: string[], description?: string, thumb?: string}[]>}
	 *   in the search's order; from: the redirects it was found by
	 */
	async complete(wiki, query, options = {}) {
		const params = {
			action: 'query',
			generator: 'prefixsearch',
			gpssearch: query,
			gpsnamespace: options.ns || 0,
			gpslimit: options.limit || 10,
			redirects: 1,
			formatversion: 2
		};
		if (options.details) {
			Object.assign(params, { prop: 'pageimages|description', piprop: 'thumbnail', pithumbsize: 80, pilimit: 'max' });
		}
		const profile = this.profile();
		let res;
		try {
			res = await WV.wiki.call(WV.wiki.api(wiki).get(Object.assign({ gpsprofile: profile || undefined }, params)));
		} catch (e) {
			if (!profile) throw e;
			res = await WV.wiki.call(WV.wiki.api(wiki).get(params)); // that wiki does not know the profile
		}
		const q = res.query || {};
		const from = {};
		(q.redirects || []).forEach((r) => { (from[r.to] = from[r.to] || []).push(r.from); });
		return (q.pages || [])
			.filter((p) => !p.missing && !p.invalid)
			.sort((a, b) => (a.index || 0) - (b.index || 0))
			.map((p) => ({
				title: p.title,
				from: from[p.title] || [],
				description: p.description || '',
				thumb: p.thumbnail ? p.thumbnail.source : null
			}));
	},

	/**
	 * The typed title, when no page has it (redirects count as pages) and it could be
	 * one: { title (normalized, with its namespace), canCreate (intestactions=create) }.
	 * null when the page exists, the title is invalid, special or another wiki's
	 * (interwiki prefix), or the lookup failed. Shared with the explorer (65-explorer.js).
	 * @returns {Promise<{title: string, canCreate: boolean}|null>}
	 */
	async creatable(wiki, title) {
		if (!title || WV.isSpecialTitle(title, wiki)) return null;
		let res;
		try {
			res = await WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query',
				titles: title,
				prop: 'info',
				intestactions: 'create',
				formatversion: 2
			}));
		} catch (e) {
			console.warn('WikiVault v2: title lookup failed', e);
			return null;
		}
		const q = res.query || {};
		const page = q.pages && q.pages[0];
		if (!page || !page.missing || page.invalid || page.special || (q.interwiki && q.interwiki.length)) return null;
		return { title: page.title, canCreate: !!(page.actions && page.actions.create) };
	},

	/**
	 * Opens a page that does not exist yet as a tab, in source mode, to write it
	 * (an open tab of it switches to source mode, as terminal vi does).
	 * Without the right to create it, only says so.
	 */
	createPage(wiki, title, canCreate) {
		if (!canCreate) {
			WV.notify('"' + title + '" 문서를 만들 권한이 없습니다.' + (mw.config.get('wgUserName') ? '' : ' 로그인해 주세요.'));
			return;
		}
		const tab = WV.tabs.open(WV.uri.wiki(wiki, title));
		if (tab && tab.view.requestMode) tab.view.requestMode('source');
	},

	/** One suggestion: image (or a placeholder), title (+ redirect), short description */
	optionContent(item) {
		if (item.kind === 'create') {
			return [WV.h('span', { class: 'wv2-search-thumb wv2-search-thumb-icon' }, WV.icon('newPage')),
				WV.h('span', { class: 'wv2-search-text' },
					WV.h('span', { class: 'wv2-search-title' }, '"' + item.title + '" 문서 만들기'),
					item.canCreate ? null : WV.h('span', { class: 'wv2-search-desc' }, '이 문서를 만들 권한이 없습니다'))];
		}
		if (item.kind === 'search') {
			return [WV.h('span', { class: 'wv2-search-thumb wv2-search-thumb-icon' }, WV.icon('search')),
				WV.h('span', { class: 'wv2-search-text' }, WV.h('span', { class: 'wv2-search-title' }, '"' + item.title + '" 항목이 포함된 문서 검색'))];
		}
		const thumb = item.thumb
			? WV.h('img', { class: 'wv2-search-thumb', src: item.thumb, alt: '', loading: 'lazy' })
			: WV.h('span', { class: 'wv2-search-thumb wv2-search-thumb-icon' }, WV.icon('image'));
		return [thumb, WV.h('span', { class: 'wv2-search-text' },
			WV.h('span', { class: 'wv2-search-title' }, item.title,
				item.from && item.from.length ? WV.h('span', { class: 'wv2-search-from' }, ' (' + item.from.join(', ') + '에서 넘어옴)') : null),
			item.description ? WV.h('span', { class: 'wv2-search-desc' }, item.description) : null)];
	},

	show(items, wiki) {
		this.items = items;
		this.selected = -1;
		items.forEach((item) => { item.metaEl = wiki && item.kind === 'page' ? this.langSlot() : null; });
		this.dropdown.replaceChildren(...items.map((item, index) => WV.h('li', {
			class: 'wv2-search-option' + (item.kind === 'search' ? ' wv2-search-fulltext' : '') +
				(item.kind === 'create' ? ' wv2-search-create' + (item.canCreate ? '' : ' wv2-disabled') : ''),
			role: 'option',
			'aria-disabled': item.kind === 'create' && !item.canCreate ? 'true' : null,
			title: item.kind === 'page' ? item.title
				: item.kind === 'create' ? (item.canCreate ? '새 탭에서 원본 편집으로 엽니다' : '이 문서를 만들 권한이 없습니다') : null,
			onmousedown: (e) => {
				e.preventDefault(); // keep the focus in the input
				this.pick(index);
			}
		}, ...this.optionContent(item), item.metaEl)));
		this.dropdown.hidden = !items.length || document.activeElement !== this.input;
	},

	highlight(index) {
		this.selected = index;
		Array.from(this.dropdown.children).forEach((li, i) => {
			li.classList.toggle('wv2-selected', i === index);
			li.setAttribute('aria-selected', String(i === index));
		});
	},

	onKey(e) {
		if (e.isComposing || e.keyCode === 229) return; // Enter that ends an IME composition (Korean input)
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			if (!this.items.length) return;
			e.preventDefault();
			this.dropdown.hidden = false;
			const n = this.items.length;
			const next = this.selected === -1 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (this.selected + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
			this.highlight(next);
		} else if (e.key === 'Enter') {
			e.preventDefault();
			if (this.selected !== -1) this.pick(this.selected);
			else this.go(this.input.value.trim());
		} else if (e.key === 'Escape') {
			if (!this.dropdown.hidden) {
				e.preventDefault();
				this.dropdown.hidden = true;
			}
		}
	},

	pick(index) {
		const item = this.items[index];
		if (!item) return;
		const wiki = this.wiki;
		this.close();
		if (item.kind === 'create') this.createPage(wiki, item.title, item.canCreate);
		else WV.tabs.open(item.kind === 'search' ? WV.searchUri(wiki, item.title) : WV.uri.wiki(wiki, item.title));
	},

	// Enter on the typed text: the page itself if it exists, a user page in any case, else a search
	async go(query) {
		if (!query) return;
		const wiki = this.wiki;
		this.close();
		let title = null;
		try {
			const res = await WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query',
				titles: query,
				redirects: 1,
				formatversion: 2
			}));
			const page = res.query && res.query.pages && res.query.pages[0];
			if (page && !page.missing && !page.invalid) title = page.title;
			// Special pages are "missing" but real: open them as they are
			if (page && page.special) title = page.title;
			if (page && page.missing && !page.invalid && !title) {
				title = page.ns === 2 ? page.title : await this.nearMatch(wiki, query);
			}
		} catch (e) {
			console.warn('WikiVault v2: title lookup failed', e);
		}
		WV.tabs.open(title ? WV.uri.wiki(wiki, title) : WV.searchUri(wiki, await this.localQuery(wiki, query)));
	},

	/** The page the wiki's own 보기 goes to for a title that is written otherwise ("ALBERT einstein"), or null */
	async nearMatch(wiki, query) {
		const res = await WV.wiki.call(WV.wiki.api(wiki).get({
			action: 'query',
			generator: 'search',
			gsrwhat: 'nearmatch',
			gsrsearch: query,
			gsrlimit: 1,
			redirects: 1,
			formatversion: 2
		}));
		const page = res.query && res.query.pages && res.query.pages[0];
		return page && !page.missing && !page.invalid ? page.title : null;
	},

	close() {
		clearTimeout(this.timer);
		this.token++;
		this.dropdown.hidden = true;
		this.input.value = '';
		this.items = [];
		this.input.blur();
	}
};
