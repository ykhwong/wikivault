// Search box in the title bar (design §10.1).
// Typing shows the same suggestions as Wikipedia's own search box (as v1 did): the
// completion search (generator=prefixsearch) of the chosen wiki with the profile of the
// user's 환경 설정 → 검색 완성 (cirrussearch-pref-completion-profile), each with its
// image, short description and the redirect it was found by ("X에서 넘어옴").
// Nothing opens while typing. Enter on a suggestion opens it; Enter on the typed text
// opens that page when it exists (redirects followed), else the search tab (56-search.js).

WV.searchbox = {
	DEBOUNCE_MS: 200,
	LIMIT: 10,
	items: [],
	selected: -1,
	token: 0,

	create() {
		this.wikiSelect = WV.h('select', { class: 'wv2-search-wiki', 'aria-label': '검색할 위키' },
			Object.keys(WV.CONST.WIKIS).map((id) => WV.h('option', { value: id, title: WV.CONST.WIKIS[id].label }, id)));
		this.wikiSelect.value = WV.CONST.HOME_WIKI;
		this.wikiSelect.addEventListener('change', () => {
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
		const wiki = this.wikiSelect.value;
		const token = ++this.token;
		if (!query) {
			this.show([]);
			return;
		}
		let pages = [];
		try {
			pages = await WV.searchbox.complete(wiki, query, { limit: this.LIMIT, ns: 0, details: true });
		} catch (e) {
			console.warn('WikiVault v2: completion search failed', e);
		}
		if (token !== this.token) return; // a newer query is on its way
		this.show(pages.map((p) => Object.assign({ kind: 'page' }, p))
			.concat([{ kind: 'search', title: query }]));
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

	/** One suggestion: image (or a placeholder), title (+ redirect), short description */
	optionContent(item) {
		if (item.kind === 'search') {
			return [WV.h('span', { class: 'wv2-search-thumb wv2-search-thumb-icon' }, WV.icon('search')),
				WV.h('span', { class: 'wv2-search-text' }, WV.h('span', { class: 'wv2-search-title' }, '"' + item.title + '"이(가) 포함된 문서 검색'))];
		}
		const thumb = item.thumb
			? WV.h('img', { class: 'wv2-search-thumb', src: item.thumb, alt: '', loading: 'lazy' })
			: WV.h('span', { class: 'wv2-search-thumb wv2-search-thumb-icon' }, WV.icon('image'));
		return [thumb, WV.h('span', { class: 'wv2-search-text' },
			WV.h('span', { class: 'wv2-search-title' }, item.title,
				item.from && item.from.length ? WV.h('span', { class: 'wv2-search-from' }, ' (' + item.from.join(', ') + '에서 넘어옴)') : null),
			item.description ? WV.h('span', { class: 'wv2-search-desc' }, item.description) : null)];
	},

	show(items) {
		this.items = items;
		this.selected = -1;
		this.dropdown.replaceChildren(...items.map((item, index) => WV.h('li', {
			class: 'wv2-search-option' + (item.kind === 'search' ? ' wv2-search-fulltext' : ''),
			role: 'option',
			title: item.kind === 'page' ? item.title : null,
			onmousedown: (e) => {
				e.preventDefault(); // keep the focus in the input
				this.pick(index);
			}
		}, ...this.optionContent(item))));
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
		const wiki = this.wikiSelect.value;
		this.close();
		WV.tabs.open(item.kind === 'search' ? WV.searchUri(wiki, item.title) : WV.uri.wiki(wiki, item.title));
	},

	// Enter on the typed text: the page itself if it exists, else a search
	async go(query) {
		if (!query) return;
		const wiki = this.wikiSelect.value;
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
		} catch (e) {
			console.warn('WikiVault v2: title lookup failed', e);
		}
		WV.tabs.open(title ? WV.uri.wiki(wiki, title) : WV.searchUri(wiki, query));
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
