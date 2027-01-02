// Rendered HTML of wiki pages (action=parse).
//   WV.wikiHtml        renders a page (or a preview) into an element; used by the
//                      wiki page tab (54-wiki-page.js) and the preview tab; category
//                      pages also get their member lists (52-category-list.js), file
//                      pages the file and Commons' description (52-file-media.js)
//   WV.PreviewView     the explorer's preview tab (wv://preview), reused for every
//                      selection, never kept in the URL hash
// Parsed HTML comes from the wiki itself (already sanitized by MediaWiki). Links in it
// are relative to that wiki; they are made absolute, and wiki links open as tabs.

WV.wikiHtml = {
	/**
	 * Starts every request render() needs, all at once: the page text (action=parse),
	 * the file of a file page (52-file-media.js) and the member lists of a category
	 * (52-category-list.js). The last two cost nothing for other pages. The page tab
	 * calls it alongside read(); render() otherwise. uri: the page's wiki:// URI, if
	 * the caller has it.
	 */
	prefetch(wiki, title, uri) {
		const parse = WV.spaces.wiki(wiki).parse(uri || WV.uri.wiki(wiki, title));
		const file = WV.fileMedia.load(wiki, title).catch((e) => {
			console.warn('WikiVault v2: file info failed', wiki, title, e);
			return null;
		});
		const members = WV.categoryList.load(wiki, title);
		// no unhandled rejection when dropped (missing page, draft, error)
		parse.catch(() => {});
		members.catch(() => {});
		return { parse, file, members };
	},

	/**
	 * Renders a page into container. Returns the parse result (null if missing).
	 * Later calls on the same container win over slower earlier ones.
	 * pending: a prefetch() of that page already under way (the page tab starts it early)
	 * subtitle: an element kept under the title line (the page tab's 짧은 설명, 52-short-desc.js)
	 * onReply(id, title): a comment's [답변] was used (55-reply.js)
	 * sections: icons beside the section headings (WV.sectionIcons.forHtml); none without it.
	 *   sections.onEditLead(), sections.onTranslateLead(): the ✎ and 번역 icons of the
	 *   도입부 box beside the title; no box without either
	 * globalUser: a user page the wiki has not, but shows from Meta (52-global-user.js)
	 * onMissing(): the element shown when there is no such page (52-missing-page.js)
	 */
	async render(container, wiki, title, { pending, subtitle, onReply, sections, globalUser, onMissing }) {
		const token = (container.wv2RenderToken || 0) + 1;
		container.wv2RenderToken = token;
		// The title line first, grey lines where the text will be (the page tab may
		// have put them there already, before read() answered)
		this.placeholder(container, wiki, title, subtitle);
		if (globalUser) return this.renderGlobalUser(container, wiki, title, subtitle, token);
		// The text, a file page's file and a category's members are asked together
		const { parse, file: filePromise, members } = pending || this.prefetch(wiki, title);
		let result;
		try {
			result = await parse;
		} catch (e) {
			if (container.wv2RenderToken !== token) return null;
			console.warn('WikiVault v2: parse failed', wiki, title, e);
			container.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '문서를 불러오지 못했습니다. (' + String(e) + ')'));
			return null;
		}
		const file = await filePromise;
		if (container.wv2RenderToken !== token) return null;
		const isCurrent = () => container.wv2RenderToken === token;
		if (!result && file && file.info) {
			// A file on Commons with no page of that name here: the wiki still shows it
			result = { title: file.title, displayTitle: mw.html.escape(file.title), html: '', revid: null, moduleStyles: [] };
		}
		if (!result) {
			container.replaceChildren(onMissing ? onMissing() : WV.h('div', { class: 'wv2-wiki-status' }, '이 문서는 아직 없습니다.'));
			// A category lists its members even without a page of its own
			const wrap = WV.h('div', { class: 'wv2-wiki-html' });
			container.appendChild(wrap);
			WV.categoryList.attach(wrap, wiki, title, isCurrent, members);
			return null;
		}
		this.show(container, wiki, result, { titleActions: true, fadeIn: true, subtitle, sections });
		// At once, before the outline (63-outline.js) scans the new text for headings
		if (file) WV.fileMedia.decorate(container.querySelector('.wv2-wiki-html .mw-body-content'), wiki, file);
		// 하위 분류 / 문서 / 미디어 of a category page (52-category-list.js): not in action=parse
		WV.categoryList.attach(container.querySelector('.wv2-wiki-html'), wiki, result.title, isCurrent, members);
		WV.replies.attach(container.querySelector('.wv2-wiki-html'), wiki, result.title, (id) => onReply(id, result.title));
		return result;
	},

	/** render() of a global user page: nothing in it can be edited or answered from here */
	async renderGlobalUser(container, wiki, title, subtitle, token) {
		let result;
		try {
			result = await WV.globalUser.parse(wiki, title);
		} catch (e) {
			if (container.wv2RenderToken !== token) return null;
			console.warn('WikiVault v2: global user page failed', wiki, title, e);
			container.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' },
				'메타위키의 전역 사용자 문서를 불러오지 못했습니다. (' + ((e && e.message) || e) + ')'));
			return null;
		}
		if (container.wv2RenderToken !== token) return null;
		if (!result) {
			container.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '이 문서는 아직 없습니다.'));
			return null;
		}
		this.show(container, wiki, result, { titleActions: true, fadeIn: true, subtitle, origin: WV.globalUser.ORIGIN });
		container.querySelector('.wv2-wiki-html .mw-body-content').prepend(WV.globalUser.note(title));
		return result;
	},

	/**
	 * What a page shows until action=parse answers: its title line (title and copy
	 * icon, working already) and grey lines where the text will be. Kept if it is
	 * already there (same container), only the title is brought up to date.
	 */
	placeholder(container, wiki, title, subtitle) {
		const pending = this.pendingWrap(container);
		if (pending && pending.dataset.wiki === wiki) {
			const heading = pending.querySelector('.wv2-wiki-title');
			heading.textContent = title;
			heading.dataset.page = title;
			return;
		}
		const heading = WV.h('h1', { class: 'wv2-wiki-title', dataset: { page: title } }, title);
		container.replaceChildren(WV.h('div', { class: 'wv2-wiki-html wv2-wiki-pending', dataset: { wiki } },
			this.titleRow(heading), subtitle || null, WV.loading.skeleton('문서를 불러오는 중…')));
	},

	pendingWrap(container) {
		const first = container.firstElementChild;
		return first && first.classList.contains('wv2-wiki-pending') ? first : null;
	},

	/**
	 * Puts parsed HTML ({displayTitle, html} from action=parse) into container.
	 * options.titleActions: the copy icon right after the title (pages, not source
	 * previews), as in v1; the title line of a placeholder() there is reused.
	 * options.subtitle: an element under the title line, moved here from the placeholder
	 * options.sections: see render()
	 * options.origin: where the text's relative links lead, if not to that wiki
	 * options.fadeIn: the text fades in (after a placeholder, not for live previews)
	 */
	show(container, wiki, result, options = {}) {
		const lang = wiki.replace(/wiki$/, '');
		this.loadStyles(result.moduleStyles, result.html);
		const pending = options.titleActions ? this.pendingWrap(container) : null;
		const titlebar = pending && pending.querySelector('.wv2-wiki-titlebar');
		const heading = titlebar ? titlebar.querySelector('.wv2-wiki-title') : WV.h('h1', { class: 'wv2-wiki-title' });
		heading.innerHTML = result.displayTitle; // displaytitle HTML from the wiki
		if (result.title) heading.dataset.page = result.title;
		const body = WV.h('div', { class: 'mw-body-content' + (options.fadeIn ? ' wv2-fade-in' : ''), lang, dir: 'ltr' });
		body.innerHTML = result.html;
		WV.sectionIcons.forHtml(body, options.sections);
		this.fixLinks(body, wiki, options.origin);
		const top = titlebar || (options.titleActions ? this.titleRow(heading) : heading);
		const lead = options.titleActions && options.sections ? this.leadBox(options.sections) : null;
		if (lead) top.append(lead);
		// A new wrapper (not the placeholder's): the outline watches the container's children
		// Moving an element drops the focus: give it back if the subtitle is being edited
		const subtitle = options.subtitle || null;
		const focused = subtitle && subtitle.contains(document.activeElement) ? document.activeElement : null;
		const wrap = WV.h('div', { class: 'wv2-wiki-html' }, top, subtitle, body);
		this.markPage(wrap, wiki, result.title);
		container.replaceChildren(wrap);
		if (focused) focused.focus();
		this.activate(body);
	},

	/**
	 * Style modules a page view on the wiki has but Special:BlankPage (where v2 runs)
	 * has not. ext.wikimediamessages.styles holds Wikipedia's dark-mode fixes for
	 * common templates (infobox, navbox, hatnote, side boxes, inline backgrounds):
	 * without it they stay light in dark mode. The rest are content styles every page
	 * view gets (floats, collapsible and sortable tables, references).
	 */
	PAGE_STYLES: [
		'ext.wikimediamessages.styles',
		'mediawiki.skins.legacy',
		'jquery.makeCollapsible.styles',
		'jquery.tablesorter.styles',
		'ext.cite.styles'
	],

	/**
	 * Styles the wiki's skin adds to a page view only when the page's HTML has a certain
	 * class, so action=parse modulestyles does not name them: the buttons drawn with
	 * mw-ui-button (위키백과:사랑방's 새로운 주제), plain links without it.
	 */
	CLASS_STYLES: {
		'mw-ui-button': 'mediawiki.ui.button'
	},

	/**
	 * Loads PAGE_STYLES, the parser output's own module styles (action=parse
	 * modulestyles) and the CLASS_STYLES its html needs that this page has not loaded
	 * yet. Only modules registered here (on kowiki) can load; another wiki's are the
	 * same software, so the same names.
	 */
	loadStyles(moduleStyles, html) {
		const byClass = Object.keys(this.CLASS_STYLES)
			.filter((c) => (html || '').includes(c))
			.map((c) => this.CLASS_STYLES[c]);
		const wanted = this.PAGE_STYLES.concat(moduleStyles || [], byClass)
			.filter((m, i, all) => all.indexOf(m) === i && mw.loader.getState(m) === 'registered');
		if (wanted.length) mw.loader.load(wanted);
	},

	/**
	 * Makes sortable tables and the [펼치기]/[접기] of collapsible boxes work. Until this
	 * runs, their style modules only draw the arrows and the button. On a page view
	 * mediawiki.page.ready does it, through the wikipage.content hook; that hook is not
	 * fired here, since every gadget listening to it would run on the tab's text too.
	 */
	async activate(body) {
		const modules = [];
		if (body.querySelector('table.sortable')) modules.push('jquery.tablesorter');
		if (body.querySelector('.mw-collapsible')) modules.push('jquery.makeCollapsible');
		if (!modules.length) return;
		try {
			await mw.loader.using(modules);
		} catch (e) {
			console.warn('WikiVault v2: page scripts failed', modules, e);
			return;
		}
		if (!body.isConnected) return; // replaced by a newer text meanwhile
		// Sortable first: the sorter stumbles on the buttons makeCollapsible adds (T64878)
		if (modules.includes('jquery.tablesorter')) $(body).find('table.sortable').tablesorter();
		if (modules.includes('jquery.makeCollapsible')) $(body).find('.mw-collapsible').makeCollapsible();
	},

	/**
	 * data-ns / data-page on the wrapper stand for the page view's <body> classes
	 * (ns-0, page-Main_Page): Wikipedia keys some dark-mode rules to them, and here
	 * <body> is the blank page's. 30-styles.js has those rules for the wrapper.
	 */
	markPage(wrap, wiki, title) {
		if (!title) return;
		wrap.dataset.page = title.replace(/ /g, '_');
		WV.wiki.table(wiki).then((table) => {
			wrap.dataset.ns = String(WV.titlePath.splitTitle(title, table).ns.id);
		}, () => {});
	},

	/**
	 * The title line: title, then the copy icon. (The ☰ with the places elsewhere is in
	 * the page tab's toolbar: pageMenu().) Reads the heading when used, so the line of
	 * a placeholder still works once the page is in.
	 */
	titleRow(heading) {
		// The title as shown (display title)
		const copy = WV.h('button', {
			type: 'button',
			class: 'wv2-icon-button wv2-wiki-title-copy',
			title: '제목 복사',
			'aria-label': '제목 복사',
			onclick: () => WV.copyText(heading.textContent.replace(/\s+/g, ' ').trim())
		}, WV.icon('copy'));
		return WV.h('div', { class: 'wv2-wiki-titlebar' }, heading, copy);
	},

	/**
	 * The box beside the title with what can be done with the lead: 도입부, then ✎ and 번역,
	 * those there is a function for (none: null). It is named: icons alone there would look
	 * like the whole page's
	 */
	leadBox({ onEditLead, onTranslateLead }) {
		if (!onEditLead && !onTranslateLead) return null;
		const button = (icon, label, title, run) => WV.h('button', {
			type: 'button',
			class: 'wv2-lead-icon wv2-lead-' + icon,
			title,
			'aria-label': label,
			onclick: () => run()
		}, WV.icon(icon));
		return WV.h('div', { class: 'wv2-lead-box', role: 'group', 'aria-label': '도입부' },
			WV.h('span', { class: 'wv2-lead-label', title: '첫 섹션 제목 앞의 내용(정보상자 포함)' }, '도입부'),
			onEditLead ? button('edit', '도입부 편집', '도입부만 편집 (정보상자 포함)', onEditLead) : null,
			onTranslateLead ? button('translate', '도입부 번역', '도입부만 한국어로 번역 (정보상자 포함)', onTranslateLead) : null);
	},

	/**
	 * The ☰ toolbar button of a page tab: the page on Wikipedia and Wikidata, then
	 * searches elsewhere, all in browser tabs; last, 새로 고침 of the page itself.
	 * page(): { title: the page's real title (Wikipedia, Wikidata), text: the title as
	 * shown (display title, for searching) }, asked when an entry is chosen.
	 * purge: { enabled(), run() }; more: entries after the first one
	 */
	pageMenu(wiki, page, purge, more = []) {
		const search = (base) => () => WV.openExternal(base + encodeURIComponent(page().text));
		return WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-page-menu',
			title: '다른 곳에서 보기, 문서 새로 고침',
			'aria-label': '다른 곳에서 보기, 문서 새로 고침',
			'aria-haspopup': 'true',
			onclick: (e) => WV.popupMenu.toggle(e.currentTarget, [
				{ label: '위키백과에서 열기', run: () => WV.openExternal(WV.wikiUrl(wiki, page().title)) },
				...more,
				{ label: '위키데이터에서 보기', run: () => this.openWikidata(wiki, page().title) },
				'-',
				{ label: '네이버에서 찾기', run: search('https://search.naver.com/search.naver?query=') },
				{ label: '다음에서 찾기', run: search('https://search.daum.net/search?q=') },
				{ label: '구글에서 찾기', run: search('https://www.google.com/search?q=') },
				'-',
				{ label: '문서 새로 고침 (purge)', enabled: purge.enabled(), run: () => purge.run() }
			], { align: 'right' })
		}, WV.icon('menu'));
	},

	/**
	 * The page's Wikidata item (pageprops of its own wiki) in a browser tab.
	 * fragment: a section of the item page, e.g. 'sitelinks-wikipedia' (its Wikipedia links)
	 */
	async openWikidata(wiki, title, fragment) {
		const opened = await WV.openExternalLater(async () => {
			const res = await WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query', titles: title, prop: 'pageprops', ppprop: 'wikibase_item', redirects: 1, formatversion: 2
			}));
			const page = ((res.query && res.query.pages) || [])[0];
			const id = page && page.pageprops && page.pageprops.wikibase_item;
			return id ? 'https://www.wikidata.org/wiki/Special:EntityPage/' + encodeURIComponent(id) + (fragment ? '#' + fragment : '') : null;
		});
		if (!opened) WV.notify('위키데이터 항목을 찾을 수 없습니다.', { type: 'error' });
	},

	// Absolute URLs for another wiki's links; wiki links open as tabs
	fixLinks(body, wiki, origin) {
		this.absolutize(body, origin || 'https://' + WV.wiki.host(wiki));
		// Pages, special pages and diffs open as tabs (56-special.js)
		body.addEventListener('click', (e) => WV.special.onLinkClick(e, wiki));
	},

	/** Makes root-relative links and pictures (/wiki/…, /w/…) point to origin */
	absolutize(el, origin) {
		el.querySelectorAll('a[href]').forEach((a) => {
			const href = a.getAttribute('href');
			if (href.startsWith('/') && !href.startsWith('//')) a.setAttribute('href', origin + href);
		});
		el.querySelectorAll('img[src^="/"]:not([src^="//"])').forEach((img) => {
			img.setAttribute('src', origin + img.getAttribute('src'));
		});
	},

	/**
	 * The tab URI of a link on that wiki, or null (open it in the browser):
	 *   /wiki/X                         page X (special pages keep their query: 특수:기록?type=move)
	 *   /w/index.php?title=X&redlink=1  page X
	 *   /w/index.php?title=특수:…&…     that special page with its query
	 *   ?diff=N(&oldid=M), ?oldid=M     특수:차이/M/N, 특수:고유링크/M
	 *   X?action=history(&offset…)      특수:역사/X (with the rest of the query)
	 *   X?action=edit&section=new       the new topic tab (kowiki only, 55-new-topic.js)
	 * Other index.php links (edit, raw…) are left to the browser.
	 */
	uriFromUrl(url, wiki) {
		const host = WV.wiki.host(wiki);
		let u;
		try {
			u = new URL(url, 'https://' + host);
		} catch (e) {
			return null;
		}
		if (u.host !== host) return null;
		const q = new URLSearchParams(u.search);
		let title = null;
		if (u.pathname.startsWith('/wiki/')) {
			try {
				title = decodeURIComponent(u.pathname.slice(6));
			} catch (e) {
				return null;
			}
		} else if (u.pathname === '/w/index.php') {
			title = q.get('title');
			q.delete('title');
			const action = q.get('action');
			if (q.has('diff') && (!action || action === 'view')) {
				const sub = (q.get('oldid') ? q.get('oldid') + '/' : '') + q.get('diff');
				return WV.special.uri(wiki, 'Diff', sub);
			}
			if (q.has('oldid') && (!action || action === 'view') && [...q.keys()].length === 1) {
				return WV.special.uri(wiki, 'PermanentLink', q.get('oldid'));
			}
			if (title && q.get('redlink') === '1') return WV.uri.wiki(wiki, title);
		} else {
			return null;
		}
		if (!title) return null;
		title = title.replace(/_/g, ' ');
		const newTopic = WV.newTopic.fromQuery(wiki, title, q);
		if (newTopic) return newTopic;
		if (q.get('action') === 'history' && !WV.isSpecialTitle(title, wiki)) {
			q.delete('action');
			return WV.special.uri(wiki, 'History', title, q);
		}
		if (WV.isSpecialTitle(title, wiki)) {
			const s = q.toString();
			return WV.uri.wiki(wiki, s ? title + '?' + s : title);
		}
		if ([...q.keys()].length) return null; // not a plain page view
		return WV.uri.wiki(wiki, title);
	}
};

WV.PREVIEW_URI = WV.uri.internal('preview');

WV.PreviewView = class {
	constructor(ctx) {
		this.ctx = ctx;
		this.title = '미리 보기';
		this.persist = false;   // not saved in the URL hash
		this.current = null;
		this.outline = new WV.Outline(); // sidebar 개요 + breadcrumb (63-outline.js)
	}

	render(panel) {
		this.content = WV.h('div', { class: 'wv2-wiki-page' },
			WV.h('div', { class: 'wv2-wiki-status' }, '탐색기에서 문서를 고르면 여기에 미리 보기가 나옵니다.'));
		panel.appendChild(this.content);
		this.outline.showHtml(this.content);
	}

	dispose() {
		this.outline.dispose();
	}

	show(wiki, title) {
		if (this.current && this.current.wiki === wiki && this.current.title === title) return;
		this.current = { wiki, title };
		this.renderToken = (this.renderToken || 0) + 1;
		this.ctx.setTitle('미리 보기: ' + title);
		this.breadcrumb = WV.uri.label(WV.uri.wiki(wiki, title));
		WV.tabs.refreshBreadcrumb();
		WV.wikiHtml.render(this.content, wiki, title, {
			// Not here: the next selection would replace the text being written
			onReply: (id, page) => {
				const tab = WV.tabs.open(WV.uri.wiki(wiki, page));
				if (tab && tab.view.startReply) tab.view.startReply(id);
			}
		});
	}

	/** A local or cloud page file, rendered with kowiki's parser */
	async showFile(uri) {
		if (this.current && this.current.uri === uri) return;
		this.current = { uri };
		const token = (this.renderToken || 0) + 1;
		this.renderToken = token;
		this.ctx.setTitle('미리 보기: ' + WV.uri.label(uri).replace(/^\[\w+\] /, ''));
		this.breadcrumb = WV.uri.label(uri);
		WV.tabs.refreshBreadcrumb();
		this.content.replaceChildren(WV.h('div', { class: 'wv2-wiki-html' }, WV.loading.skeleton('미리 보기를 만드는 중…')));
		const space = WV.spaces.forUri(uri);
		try {
			const doc = await space.read(uri);
			if (token !== this.renderToken) return;
			if (!doc.exists) {
				this.content.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '파일이 없습니다.'));
				return;
			}
			const result = await space.preview(uri, doc.text);
			if (token !== this.renderToken) return;
			WV.wikiHtml.show(this.content, WV.CONST.HOME_WIKI, result, { fadeIn: true });
		} catch (e) {
			if (token !== this.renderToken) return;
			this.content.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '미리 보기를 만들지 못했습니다. (' + ((e && e.message) || e) + ')'));
		}
	}
};

WV.previewTabType = {
	test: (parsed) => !!parsed && parsed.scheme === 'wv' && parsed.name === 'preview',
	create: (uri, parsed, ctx) => new WV.PreviewView(ctx)
};

/**
 * Shows a page in the preview tab, opening that tab if needed, without taking
 * the focus away from the explorer.
 */
WV.showPreview = (wiki, title) => {
	const tab = WV.tabs.open(WV.PREVIEW_URI);
	if (tab) tab.view.show(wiki, title);
};

/** The same for a local or cloud page file */
WV.showFilePreview = (uri) => {
	const tab = WV.tabs.open(WV.PREVIEW_URI);
	if (tab) tab.view.showFile(uri);
};
