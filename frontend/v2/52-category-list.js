// Members of a category page (하위 분류 / 문서 / 미디어), drawn under the page text in
// read mode and in the preview tab (WV.wikiHtml.render, 52-wiki-html.js).
// action=parse only returns the category page's own text: the lists on Wikipedia come
// from MediaWiki's CategoryViewer, so they are built here from list=categorymembers,
// laid out the way the wiki does (groups by first letter, 200 per page with
// 이전 페이지 / 다음 페이지, CategoryTree's "(164 C, 11 P)" and ▸ to unfold a subcategory).
// Grouping and wording: 29-category-sort.js.

WV.categoryList = {
	LIMIT: 200,        // per page and kind, as on the wiki
	DETAIL_BATCH: 50,  // titles per prop=… request (the limit for ordinary users)
	CATEGORY_NS: 14,

	KINDS: [
		{ kind: 'subcat', id: 'mw-subcategories', heading: () => '하위 분류' },
		{ kind: 'page', id: 'mw-pages', heading: (name) => '"' + name + '" 분류에 속하는 문서' },
		{ kind: 'file', id: 'mw-category-media', heading: (name) => '"' + name + '" 분류에 속하는 미디어' }
	],

	async isCategory(wiki, title) {
		const table = await WV.wiki.table(wiki);
		return WV.titlePath.splitTitle(title, table).ns.id === this.CATEGORY_NS;
	},

	/**
	 * Everything the member lists need, asked all at once: the category's counts and
	 * the wiki's collation, and the first page of each kind with its details.
	 * Resolves to null when title is not a category (no request then: the namespace
	 * table is cached). WV.wikiHtml starts it together with action=parse, so the
	 * lists do not wait for the page text.
	 */
	async load(wiki, title) {
		let category = false;
		try {
			category = await this.isCategory(wiki, title);
		} catch (e) {
			console.warn('WikiVault v2: namespace table failed', wiki, e);
		}
		if (!category) return null;
		const api = WV.wiki.api(wiki);
		// cmtitle is normalized by the API: the member lists need not wait for the
		// category's own title and counts
		const ctx = { wiki, api, title, name: '', info: {}, collation: 'uppercase' };
		const sections = this.KINDS.map((k) => Object.assign({ ctx, cont: null, stack: [] }, k));
		const [res, ...firsts] = await Promise.all([
			api.get({
				action: 'query',
				titles: title,
				prop: 'categoryinfo',
				meta: 'siteinfo',
				siprop: 'general',
				formatversion: 2
			}),
			...sections.map((s) => this.loadPage(s, null))
		]);
		const page = (res.query && res.query.pages && res.query.pages[0]) || {};
		ctx.title = page.title || title;
		ctx.name = ctx.title.slice(ctx.title.indexOf(':') + 1);
		ctx.info = page.categoryinfo || {};
		ctx.collation = (res.query && res.query.general && res.query.general.categorycollation) || 'uppercase';
		return { sections, firsts };
	},

	/**
	 * Appends the member lists to parent when title is a category. loaded: a load()
	 * of that title already under way (started alongside the page text); asked here
	 * otherwise. isCurrent() turns false once the container shows something else
	 * (a newer render): nothing is drawn then.
	 */
	async attach(parent, wiki, title, isCurrent, loaded) {
		const data = loaded || this.load(wiki, title);
		// Not a category: known without a request (cached namespace table)
		if (!(await this.isCategory(wiki, title).catch(() => false)) || !isCurrent()) return;
		const lang = wiki.replace(/wiki$/, '');
		const el = WV.h('div', { class: 'wv2-category-list', lang, dir: 'ltr' },
			WV.h('div', { class: 'wv2-category-status' }, WV.loading.bar('분류 목록을 불러오는 중…')));
		parent.appendChild(el);
		try {
			const result = await data;
			if (result && isCurrent()) this.fill(el, result);
		} catch (e) {
			if (!isCurrent()) return;
			console.warn('WikiVault v2: category members failed', wiki, title, e);
			el.replaceChildren(WV.h('p', { class: 'wv2-category-status' }, '분류 목록을 불러오지 못했습니다. (' + String((e && e.message) || e) + ')'));
		}
	},

	/** Draws what load() brought */
	fill(el, { sections, firsts }) {
		const shown = sections.filter((s, i) => firsts[i].members.length);
		if (!shown.length) {
			el.replaceChildren(WV.h('p', null, '현재 이 분류에는 문서나 미디어가 하나도 없습니다.'));
			return;
		}
		el.replaceChildren(...shown.map((s) => {
			s.el = WV.h('div', { class: 'wv2-category-section', id: s.id });
			this.draw(s, firsts[sections.indexOf(s)]);
			return s.el;
		}));
	},

	/** One page (LIMIT) of one kind of members, with what each needs to be drawn */
	async loadPage(section, cont) {
		const { ctx } = section;
		const res = await ctx.api.get(Object.assign({
			action: 'query',
			list: 'categorymembers',
			cmtitle: ctx.title,
			cmtype: section.kind,
			cmprop: 'title|sortkeyprefix',
			cmlimit: this.LIMIT,
			formatversion: 2
		}, cont || {}));
		const members = ((res.query && res.query.categorymembers) || []).map((m) => ({
			title: m.title,
			// the title without the namespace: what the sort key defaults to
			text: m.ns === 0 ? m.title : m.title.slice(m.title.indexOf(':') + 1),
			prefix: m.sortkeyprefix || ''
		}));
		const details = members.length ? await this.details(ctx, section.kind, members.map((m) => m.title)) : new Map();
		members.forEach((m) => { m.detail = details.get(m.title) || {}; });
		return { members, next: res.continue || null };
	},

	/** prop=… of the listed titles: counts of subcategories, redirect flags, thumbnails */
	async details(ctx, kind, titles) {
		const props = {
			subcat: { prop: 'categoryinfo' },
			page: { prop: 'info' },
			file: { prop: 'imageinfo', iiprop: 'url', iiurlwidth: 120, iiurlheight: 120 }
		}[kind];
		const map = new Map();
		const batches = [];
		for (let i = 0; i < titles.length; i += this.DETAIL_BATCH) batches.push(titles.slice(i, i + this.DETAIL_BATCH));
		await Promise.all(batches.map(async (batch) => {
			try {
				const res = await ctx.api.get(Object.assign({ action: 'query', titles: batch.join('|'), formatversion: 2 }, props));
				((res.query && res.query.pages) || []).forEach((p) => map.set(p.title, p));
			} catch (e) {
				// the list itself is still shown, without counts or thumbnails
				console.warn('WikiVault v2: category member details failed', e);
			}
		}));
		return map;
	},

	// --- Drawing ---

	draw(section, result) {
		const { ctx, kind } = section;
		section.next = result.next;
		const total = { subcat: ctx.info.subcats, page: ctx.info.pages, file: ctx.info.files }[kind];
		const notFirst = section.stack.length > 0;
		const nav = () => this.nav(section);
		const body = kind === 'file'
			? WV.h('div', { class: 'wv2-category-gallery' }, result.members.map((m) => this.fileItem(ctx, m)))
			: WV.h('div', { class: 'wv2-category-columns' }, WV.categorySort.groups(result.members, ctx.collation).map((g) =>
				WV.h('div', { class: 'wv2-category-group' },
					WV.h('h3', null, g.letter),
					WV.h('ul', null, g.members.map((m) => (kind === 'subcat' ? this.subcatItem(ctx, m) : this.pageItem(ctx, m)))))));
		// (replaceChildren would put a null in as the text "null")
		section.el.replaceChildren(...[
			WV.h('h2', null, section.heading(ctx.name)),
			WV.h('p', null, WV.categorySort.countText(kind, result.members.length, typeof total === 'number' ? total : null, notFirst, this.LIMIT)),
			nav(),
			body,
			nav()
		].filter(Boolean));
	},

	/** (이전 페이지) (다음 페이지), only when there is more than one page */
	nav(section) {
		const hasPrev = section.stack.length > 0;
		const hasNext = !!section.next;
		if (!hasPrev && !hasNext) return null;
		const link = (label, enabled, go) => (enabled
			? WV.h('button', { type: 'button', class: 'wv2-category-navlink', onclick: go }, label)
			: label);
		return WV.h('div', { class: 'wv2-category-nav' },
			'(', link('이전 페이지', hasPrev, () => this.turn(section, -1)), ') (',
			link('다음 페이지', hasNext, () => this.turn(section, 1)), ')');
	},

	async turn(section, dir) {
		if (section.busy) return;
		const cont = dir > 0 ? section.next : section.stack[section.stack.length - 2] || null;
		section.busy = true;
		section.el.classList.add('wv2-category-loading');
		try {
			const result = await this.loadPage(section, cont);
			if (dir > 0) section.stack.push(cont);
			else section.stack.pop();
			this.draw(section, result);
			section.el.scrollIntoView({ block: 'start' });
		} catch (e) {
			WV.notify('분류 목록을 불러오지 못했습니다. (' + String((e && e.message) || e) + ')', { type: 'error' });
		} finally {
			section.busy = false;
			section.el.classList.remove('wv2-category-loading');
		}
	},

	link(ctx, title, text, attrs) {
		return WV.tabLink(WV.uri.wiki(ctx.wiki, title), WV.wikiUrl(ctx.wiki, title), Object.assign({ title }, attrs || {}), text);
	},

	pageItem(ctx, m) {
		const a = this.link(ctx, m.title, m.title);
		return WV.h('li', m.detail.redirect ? { class: 'wv2-category-redirect' } : null, a);
	},

	/** A subcategory with CategoryTree's counts; ▸ unfolds its own subcategories */
	subcatItem(ctx, m) {
		const info = m.detail.categoryinfo || {};
		const counts = WV.categorySort.treeCounts(info);
		const children = WV.h('div', { class: 'wv2-cattree-children', hidden: true });
		const toggle = info.subcats
			? WV.h('button', {
				type: 'button',
				class: 'wv2-cattree-toggle',
				'aria-expanded': 'false',
				title: '펼치기',
				onclick: () => this.unfold(ctx, m.title, toggle, children)
			}, '▸')
			: WV.h('span', { class: 'wv2-cattree-toggle wv2-cattree-leaf', 'aria-hidden': 'true' }, '•');
		return WV.h('li', { class: 'wv2-cattree-item' },
			WV.h('div', null, toggle, ' ', this.link(ctx, m.title, m.text), ' ',
				WV.h('span', { class: 'wv2-cattree-count', title: counts.title }, counts.text)),
			children);
	},

	async unfold(ctx, title, toggle, children) {
		const open = toggle.getAttribute('aria-expanded') !== 'true';
		toggle.setAttribute('aria-expanded', String(open));
		toggle.textContent = open ? '▾' : '▸';
		toggle.title = open ? '접기' : '펼치기';
		children.hidden = !open;
		if (!open || children.dataset.loaded) return;
		children.dataset.loaded = '1';
		children.replaceChildren(WV.h('div', { class: 'wv2-category-status' }, WV.loading.bar(null, { inline: true })));
		try {
			const sub = { ctx: Object.assign({}, ctx, { title }), kind: 'subcat' };
			const result = await this.loadPage(sub, null);
			children.replaceChildren(...[
				result.members.length
					? WV.h('ul', null, result.members.map((m) => this.subcatItem(ctx, m)))
					: WV.h('div', { class: 'wv2-category-status' }, '하위 분류 없음'),
				result.next ? WV.h('div', { class: 'wv2-category-status' }, '… ', this.link(ctx, title, '더 보기')) : null
			].filter(Boolean));
		} catch (e) {
			delete children.dataset.loaded;
			children.replaceChildren(WV.h('div', { class: 'wv2-category-status' }, '불러오지 못했습니다. (' + String((e && e.message) || e) + ')'));
		}
	},

	fileItem(ctx, m) {
		const ii = m.detail.imageinfo && m.detail.imageinfo[0];
		const thumb = ii && (ii.thumburl || ii.url);
		return WV.h('div', { class: 'wv2-category-file' },
			this.link(ctx, m.title, thumb
				? WV.h('img', { src: thumb, alt: m.text, loading: 'lazy', decoding: 'async' })
				: WV.h('span', { class: 'wv2-category-nothumb' }, m.text), { class: 'wv2-category-thumb' }),
			WV.h('div', { class: 'wv2-category-filename' }, this.link(ctx, m.title, m.text)));
	}
};
