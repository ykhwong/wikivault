// Special pages in tabs (design §7.1).
// Most special pages send X-Frame-Options: DENY (survey of every kowiki special
// page, 2026-12-20), so a special page tab shows its page in one of four ways:
//   frame  the few that may be framed: 검색, 버전, 추적용분류, 특수문서, 차이/…,
//          고유링크/…. The wiki's own page in an iframe, skin hidden, no notice —
//          when its headers allow it for this user (WV.special.frameAllowed); otherwise
//          list or html below.
//   history  역사/문서 of every wiki (57-history.js). action=history may be framed only
//          logged out; drawn from the API it is the same for everybody, and fills the 개요.
//   changes  최근바뀜 of every wiki (57-changes-tab.js), with the filters of the wiki's own page
//   watchlist  주시문서목록 of every wiki (57-watchlist.js): the same for the pages the user watches
//   saved  Saved, 저장된 항목 (57-saved-pages.js)
//   linked  링크최근바뀜 of every wiki (57-linked-changes.js): the same for the pages linked from one
//   log    기록 of every wiki (57-log-tab.js), with the search of the wiki's own page and more
//   abuselog  편집필터기록 and 편집필터기록/번호 of every wiki (57-abuse-log.js)
//   contribs  기여 of every wiki (57-contributions.js), with the search and the links of the wiki's own page
//   revision  차이/… and 고유링크/… of other wikis (57-revision-view.js)
//   newpages  새문서 of every wiki (57-new-pages.js)
//   list   often used ones drawn from the API (56-special-lists.js): 가리키는문서, 알림
//   move   이동/문서: a form that moves the page through the API (56-special-move.js)
//   html   any other one on kowiki: its HTML is fetched (same origin; the header only
//          stops framing, not reading) and its content put in the tab. The page's own
//          scripts do not run there.
// list, move and html tabs say so at the top, with a link to the full page in a new
// browser tab. Other wikis are another origin: their lists and the move
// form work through mw.ForeignApi, the rest shows only that link.
// Random pages (임의문서, 임의넘겨주기, 임의최상위문서) are picked with list=random
// and opened as ordinary page tabs.
// 특수:문서편집/문서 (EditPage) opens that page's own tab in source mode, as the wiki
// itself only redirects it to action=edit.
//
// URIs: wiki://kowiki/특수:기여/사용자명. The page's query follows a '?' (titles of
// special pages cannot contain one): wiki://kowiki/특수:기록?type=delete

WV.special = {
	ALIAS_TTL_MS: 24 * 60 * 60 * 1000,
	aliasPromises: {},
	loaded: {}, // wiki -> alias table, once fetched (for the synchronous helpers)

	// May be framed (the survey above). Diff and PermanentLink only with an id.
	FRAME: ['Search', 'Version', 'TrackingCategories', 'Specialpages'],
	FRAME_WITH_SUB: ['Diff', 'PermanentLink'],
	// Pages whose subpage is only a parameter: another value is still the same page
	SUB_IS_PARAMETER: ['Search', 'Diff', 'PermanentLink'],
	RANDOM: {
		Randompage: { filter: 'nonredirects' },
		Randomredirect: { filter: 'redirects' },
		Randomrootpage: { filter: 'nonredirects', root: true }
	},

	// Pages with a class of their own, which is made with (view, parts) like the rest: canonical name -> WV.…
	VIEWS: {
		Recentchanges: 'ChangesView', Recentchangeslinked: 'LinkedChangesView', Contributions: 'ContribsView', Log: 'LogView', AbuseLog: 'AbuseLogView', Newpages: 'NewPagesView',
		Watchlist: 'WatchlistView', Saved: 'SavedView'
	},

	/** The class that draws the page, or null */
	viewOf(parts) {
		if (parts.real === 'AbuseLog' && !/^\d*$/.test(parts.sub)) return null; // 편집필터기록/hide: a form
		if (parts.real === 'Watchlist' && parts.sub) return null; // 주시문서목록/edit, /raw, /clear: forms
		if (parts.real === 'Saved' && (parts.query.has('limport') || parts.query.has('lexport'))) return null; // a list somebody shared
		return WV[this.VIEWS[parts.real]] || null;
	},

	/** Can a special page be shown in a tab of ours? Of other wikis only what is drawn from the API */
	inTab(wiki, real) {
		return WV.wiki.isHome(wiki) || !!this.VIEWS[real] || !!WV.specialLists.defs[real] || ['History', 'Diff', 'PermanentLink', 'Movepage'].includes(real);
	},

	key(name) {
		return String(name).replace(/ /g, '_').toLowerCase();
	},

	/**
	 * Special page names of a wiki (siteinfo specialpagealiases), cached for a day.
	 * @returns {Promise<{prefix: string, byAlias: Object, local: Object}>}
	 *   byAlias: lower-case alias -> canonical name; local: canonical name -> the wiki's own name
	 */
	aliases(wiki) {
		if (!this.aliasPromises[wiki]) {
			const storageKey = 'wikivault2_specialpages_' + wiki;
			const cached = WV.storage.get(storageKey, null);
			const fresh = cached && cached.aliases && Date.now() - cached.time < this.ALIAS_TTL_MS;
			const fetched = fresh ? Promise.resolve(cached.aliases) : WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query',
				meta: 'siteinfo',
				siprop: 'specialpagealiases',
				formatversion: 2
			})).then((res) => {
				const aliases = res.query.specialpagealiases;
				WV.storage.set(storageKey, { time: Date.now(), aliases });
				return aliases;
			});
			this.aliasPromises[wiki] = Promise.all([fetched, WV.wiki.siteinfo(wiki)]).then(([aliases, siteinfo]) => {
				const ns = siteinfo.namespaces && (siteinfo.namespaces[-1] || siteinfo.namespaces['-1']);
				const table = { prefix: (ns && ns.name) || 'Special', byAlias: {}, local: {} };
				aliases.forEach((a) => {
					table.local[a.realname] = a.aliases[0] || a.realname;
					table.byAlias[this.key(a.realname)] = a.realname;
					a.aliases.forEach((alias) => {
						table.byAlias[this.key(alias)] = a.realname;
					});
				});
				this.loaded[wiki] = table;
				return table;
			}, (err) => {
				delete this.aliasPromises[wiki]; // try again next time
				throw err;
			});
		}
		return this.aliasPromises[wiki];
	},

	/**
	 * '특수:기여/A/B?x=1' -> { name: '기여', sub: 'A/B', query: URLSearchParams, base: '특수:기여/A/B' }
	 * real (the canonical name) is filled in when the wiki's names are loaded.
	 */
	split(wiki, title) {
		let rest = String(title).slice(String(title).indexOf(':') + 1);
		let query = '';
		const q = rest.indexOf('?');
		if (q !== -1) {
			query = rest.slice(q + 1);
			rest = rest.slice(0, q);
		}
		const slash = rest.indexOf('/');
		const name = slash === -1 ? rest : rest.slice(0, slash);
		const sub = slash === -1 ? '' : rest.slice(slash + 1);
		const table = this.loaded[wiki];
		return {
			name,
			sub,
			query: new URLSearchParams(query),
			base: String(title).slice(0, String(title).length - (q === -1 ? 0 : query.length + 1)),
			real: table ? (table.byAlias[this.key(name)] || null) : null
		};
	},

	async resolve(wiki, title) {
		await this.aliases(wiki);
		return this.split(wiki, title);
	},

	/** '특수:기여/사용자' in the wiki's own names (falls back to the canonical ones) */
	title(wiki, real, sub, query) {
		const table = this.loaded[wiki];
		let title = (table ? table.prefix : 'Special') + ':' + ((table && table.local[real]) || real);
		if (sub) title += '/' + sub;
		const q = query ? new URLSearchParams(query).toString() : '';
		return q ? title + '?' + q : title;
	},

	uri(wiki, real, sub, query) {
		return WV.uri.wiki(wiki, this.title(wiki, real, sub, query));
	},

	/**
	 * The user a page belongs to: 'Benutzer:A/B' -> 'A' (user and user talk pages with their
	 * subpages); null for other pages. ns tells, as the namespaces have another name on every
	 * wiki, and some wikis have one for each gender (Benutzerin:A).
	 */
	userOf(ns, title) {
		if (ns !== 2 && ns !== 3) return null;
		return title.slice(title.indexOf(':') + 1).split('/')[0].trim() || null; // names have no '/'
	},

	/**
	 * Opens a special page about a page as a tab: real 'History', 'Whatlinkshere' or 'Recentchangeslinked';
	 * or about a user: 'Contributions', title = the user's name.
	 * Special page URIs end the subpage at '?' (split), which would name another page
	 * (누구? -> 누구): such a title goes in the form's own parameter, or for the history,
	 * which has none, to a browser tab.
	 * from: the clicked link, when it is inside a tab and follows 기본 설정 → 링크 열기
	 * (WV.tabs.openLink); without it always a tab of its own.
	 */
	async openAbout(wiki, real, title, from) {
		const question = title.includes('?');
		if (question && real === 'History') {
			WV.openExternal(WV.wikiUrl(wiki, title, { action: 'history' }));
			return;
		}
		// The wiki's own name (특수:역사), so the same page is always the same tab
		await this.aliases(wiki).catch(() => {});
		const uri = question ? this.uri(wiki, real, '', { target: title }) : this.uri(wiki, real, title);
		if (from) WV.tabs.openLink(uri, from, false);
		else WV.tabs.open(uri);
	},

	/** A special page that is about the user or the whole wiki, as a tab: 'Saved', 'Watchlist' */
	async openPage(wiki, real) {
		await this.aliases(wiki).catch(() => {});
		WV.tabs.open(this.uri(wiki, real));
	},

	/** What was done to a page (moves, deletions, protection …) as a tab: 특수:기록?page=… */
	async openLog(wiki, title) {
		await this.aliases(wiki).catch(() => {});
		WV.tabs.open(this.uri(wiki, 'Log', '', { page: title }));
	},

	/** '특수:기록?page=%EB%8C%80…' with its query in letters */
	readable(label) {
		return label.replace(/\?.*$/s, (query) => {
			try {
				return decodeURIComponent(query.replace(/\+/g, ' '));
			} catch (e) {
				return query;
			}
		});
	},

	/** The page on the wiki itself (for "open in a browser tab") */
	url(wiki, parts) {
		const q = new URLSearchParams(parts.query);
		Object.keys(WV.CONST.FRAME_PARAMS).forEach((key) => q.delete(key));
		const s = q.toString();
		return 'https://' + WV.wiki.host(wiki) + '/wiki/' + mw.util.wikiUrlencode(parts.base) + (s ? '?' + s : '');
	},

	/**
	 * Whether the wiki lets this page be framed for this user. Some pages are framable
	 * only for some users (action=history: only logged out). The page is on
	 * this origin, so its headers can be read first; when it may not be framed the tab
	 * falls back to the API list or the fetched HTML (SpecialView.start).
	 */
	async frameAllowed(url) {
		try {
			const res = await fetch(url, { method: 'HEAD', credentials: 'same-origin' });
			const xfo = (res.headers.get('x-frame-options') || '').trim().toLowerCase();
			const csp = res.headers.get('content-security-policy') || '';
			return xfo !== 'deny' && !/frame-ancestors\s+'none'/i.test(csp);
		} catch (e) {
			return true; // could not ask: try the frame
		}
	},

	canFrame(wiki, parts) {
		if (!WV.wiki.isHome(wiki) || !parts.real) return false;
		return this.FRAME.includes(parts.real) || (this.FRAME_WITH_SUB.includes(parts.real) && !!parts.sub);
	},

	/** WikiVault's statistics page (특수:빈문서/WikiVault/Statistics, shown by WV.StatsFrame) */
	isStats(wiki, parts) {
		return WV.wiki.isHome(wiki) && parts.real === 'Blankpage' && parts.sub.replace(/_/g, ' ') === WV.CONST.STATS_SUBPAGE;
	},

	/**
	 * The page a special page's subpage names, without the query; '' when there is none.
	 * Taken from the full title, not parts.sub: that ends at the first '?', which may
	 * belong to the page's title (특수:문서편집/누구?), and would name another page.
	 */
	wholeSub(fullTitle) {
		const title = fullTitle.replace(/\?[\w.*%+-]+=[^?]*$/, '');
		const slash = title.indexOf('/');
		return slash === -1 ? '' : title.slice(slash + 1).replace(/_/g, ' ').trim();
	},

	/**
	 * The page 특수:문서편집/X edits, or null (another special page, or no page given:
	 * the wiki's own form asks for one). The query is dropped, as the wiki does.
	 */
	editTarget(wiki, parts, fullTitle) {
		if (parts.real !== 'EditPage' || !parts.sub) return null;
		const title = this.wholeSub(fullTitle);
		return title && !WV.isSpecialTitle(title, wiki) ? title : null;
	},

	/** Is uri (a special page URI of this wiki) the page parts already shows? */
	samePage(uri, wiki, parts) {
		const p = WV.uri.parse(uri);
		if (!p || p.wiki !== wiki || !WV.isSpecialTitle(p.title, wiki)) return null;
		const other = this.split(wiki, p.title);
		if (!other.real || other.real !== parts.real) return null;
		if (other.sub !== parts.sub && !this.SUB_IS_PARAMETER.includes(parts.real)) return null;
		return other;
	},

	/** The yellow line at the top of list, move and html tabs */
	notice(url, text) {
		return WV.h('div', { class: 'wv2-page-banner wv2-special-notice' },
			WV.h('span', null,
				(text || 'WikiVault 안에서 간단히 보여 주는 화면이라 일부 기능만 쓸 수 있습니다.') +
				' 모든 기능을 사용하려면 이 링크를 사용하세요: ',
				WV.h('a', { href: url, target: '_blank', rel: 'noopener' }, '위키백과에서 열기 ↗')));
	},

	/**
	 * Click on a link of wiki content shown in a tab: pages, special pages and
	 * diffs open as tabs (or in place, when inPlace(uri) says it took it);
	 * anything else in a new browser tab. Ctrl/Shift+click is left to the browser.
	 */
	onLinkClick(e, wiki, inPlace) {
		const a = e.target.closest && e.target.closest('a[href]');
		if (!a || e.defaultPrevented || e.button !== 0) return;
		const href = a.getAttribute('href');
		if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return;
		const uri = a.dataset.wv2Uri || WV.wikiHtml.uriFromUrl(a.href, wiki);
		if (uri && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
			e.preventDefault();
			// redirects are followed to their target ("X에서 넘어옴", 55-wiki-page.js);
			// a new tab or this one, as 기본 설정 → 링크 열기 says (50-tabs.js)
			WV.missingPage.remember(uri, a); // 52-missing-page.js
			if (!(inPlace && inPlace(uri))) WV.tabs.openLink(uri, a);
			return;
		}
		if (!a.target) {
			a.target = '_blank';
			a.rel = 'noopener';
		}
	},

	/**
	 * Style modules of a fetched page that this page has not loaded yet, put in
	 * before WikiVault's own CSS (so they cannot override it). Skins are left out:
	 * this page already has its skin.
	 */
	addedStyles: new Set(),
	loadPageStyles(doc) {
		doc.querySelectorAll('link[rel="stylesheet"][href*="load.php"]').forEach((link) => {
			let url;
			try {
				url = new URL(link.getAttribute('href'), location.href);
			} catch (e) {
				return;
			}
			if (url.host !== location.host) return;
			const wanted = this.unpackModules(url.searchParams.get('modules') || '').filter((m) =>
				!m.startsWith('skins.') && !this.addedStyles.has(m) &&
				!['ready', 'loaded', 'executing'].includes(mw.loader.getState(m)));
			if (!wanted.length) return;
			wanted.forEach((m) => this.addedStyles.add(m));
			url.searchParams.set('modules', wanted.join('|'));
			const el = document.createElement('link');
			el.rel = 'stylesheet';
			el.href = url.toString();
			const ours = document.getElementById('wv2-styles');
			document.head.insertBefore(el, ours || null);
		});
	},

	// ResourceLoader's packed module list: 'a.b,c|d' -> ['a.b', 'a.c', 'd']
	unpackModules(packed) {
		const names = [];
		packed.split('|').filter(Boolean).forEach((group) => {
			const dot = group.lastIndexOf('.');
			if (dot === -1) {
				group.split(',').forEach((n) => names.push(n));
				return;
			}
			const prefix = group.slice(0, dot + 1);
			group.slice(dot + 1).split(',').forEach((n) => names.push(prefix + n));
		});
		return names;
	},

	/** An address in a framed page without the parameters of the frame, for use outside of it */
	withoutFrameParams(url) {
		const u = new URL(url, location.href);
		// (left alone without them: taking one out writes the whole query anew)
		Object.keys(WV.CONST.FRAME_PARAMS).forEach((key) => {
			if (u.searchParams.has(key)) u.searchParams.delete(key);
		});
		return u.toString();
	},

	/** Hides the skin around a framed page (Vector 2022, forced by FRAME_PARAMS) */
	hideFrameSkin(doc) {
		const style = doc.createElement('style');
		style.textContent = `
			.vector-header-container, .vector-sticky-header, #siteNotice, .mw-footer-container,
			.vector-column-start, .vector-column-end, .vector-page-titlebar, .vector-page-toolbar,
			#wikivault-floating-button, .vector-pinnable-header, #p-lang-btn { display: none !important; }
			.mw-page-container { max-width: none !important; padding: 0 16px !important; }
			.mw-page-container-inner { display: block !important; }
			.mw-content-container, .mw-body { max-width: none !important; margin: 0 !important; }
			.mw-body { padding-top: 8px !important; }
			html, body { background: var(--background-color-base, #fff); }
		`;
		(doc.head || doc.documentElement).appendChild(style);
	}
};

/** A special page tab: picks frame, list, move or html once the page's name is known */
WV.SpecialView = class {
	constructor(uri, parsed, ctx) {
		this.uri = uri;
		this.wiki = parsed.wiki;
		this.fullTitle = parsed.title;
		this.ctx = ctx;
		this.title = parsed.title.replace(/\?.*$/s, '');
		this.tooltip = this.breadcrumb = WV.special.readable(WV.uri.label(uri)); // (shown over the tab)
		this.inner = null;
	}

	render(panel, toolbar) {
		this.panel = panel;
		panel.classList.add('wv2-page-panel');
		this.openLink = WV.h('a', {
			class: 'wv2-tab-action',
			href: WV.wikiUrl(this.wiki, this.title),
			target: '_blank',
			rel: 'noopener',
			title: '위키백과에서 열기 (새 브라우저 탭)'
		}, WV.icon('page'), '위키백과에서 열기');
		this.toolbar = toolbar;
		toolbar.append(this.openLink);
		panel.append(this.status(WV.loading.bar()));
		this.start();
	}

	status(text) {
		return WV.h('div', { class: 'wv2-special-body' },
			WV.h('div', { class: 'wv2-wiki-page' }, WV.h('div', { class: 'wv2-wiki-status' }, text)));
	}

	async start() {
		let parts;
		try {
			parts = await WV.special.resolve(this.wiki, this.fullTitle);
		} catch (e) {
			console.warn('WikiVault v2: special page names not loaded', this.wiki, e);
			this.panel.replaceChildren(this.status('특수 문서 정보를 불러오지 못했습니다. (' + ((e && e.message) || e) + ')'));
			return;
		}
		this.parts = parts;
		this.setOpenUrl(WV.special.url(this.wiki, parts));
		this.panel.replaceChildren();
		const real = parts.real;
		if (real && WV.special.RANDOM[real]) {
			this.persist = false;
			this.openRandom(WV.special.RANDOM[real]);
			return;
		}
		const editTitle = WV.special.editTarget(this.wiki, parts, this.fullTitle);
		if (editTitle) {
			this.persist = false;
			this.replaceWith(WV.uri.wiki(this.wiki, editTitle), 'source');
			return;
		}
		const move = WV.specialMove.request(parts, this.fullTitle);
		if (WV.special.isStats(this.wiki, parts)) {
			this.inner = new WV.StatsFrame(this);
		} else if (real === 'History' && parts.sub) {
			this.inner = new WV.HistoryView(this, parts);
		} else if (WV.special.viewOf(parts)) {
			this.inner = new (WV.special.viewOf(parts))(this, parts);
		} else if (WV.RevisionView.accepts(this.wiki, parts)) {
			this.inner = new WV.RevisionView(this, parts);
		} else if (WV.special.canFrame(this.wiki, parts) && await WV.special.frameAllowed(WV.SpecialFrame.url(parts))) {
			this.inner = new WV.SpecialFrame(this, parts);
		} else if (real && WV.specialLists && WV.specialLists.accepts(this.wiki, parts)) {
			this.inner = WV.specialLists.create(this, parts);
		} else if (move) {
			this.inner = new WV.SpecialMove(this, move);
		} else if (WV.wiki.isHome(this.wiki)) {
			this.inner = new WV.SpecialHtml(this, parts);
		} else {
			const url = WV.special.url(this.wiki, parts);
			this.panel.append(WV.h('div', { class: 'wv2-placeholder' },
				WV.h('h2', null, this.title),
				WV.h('p', null, '다른 위키의 이 특수 문서는 WikiVault 안에 표시할 수 없습니다. 위키백과에서 열어 주세요.'),
				WV.h('p', null, WV.h('a', { href: url, target: '_blank', rel: 'noopener' }, url))));
			return;
		}
		this.inner.render(this.panel, this.toolbar);
		// 제목 목록 of the search results (56-title-list.js)
		if (real === 'Search' && this.inner.searchPage) {
			this.toolbar.prepend(WV.titleList.button(() => {
				const page = this.inner.searchPage();
				return page && WV.titleList.pageSource(page.root, page.url);
			}));
		}
	}

	setOpenUrl(url) {
		if (this.openLink) this.openLink.href = url;
	}

	/** Shows another page of the same special page in place (title of the tab follows) */
	setShownTitle(title) {
		if (title && title !== this.title) {
			this.title = title;
			this.ctx.setTitle(title);
		}
	}

	/**
	 * Puts another tab in this one's place (a random page, a redirect to a page, the
	 * page to edit); if that page is already open, only closes this tab.
	 * mode: the mode to show the page in (view.requestMode), e.g. 'source'
	 */
	replaceWith(uri, mode) {
		const tab = WV.tabs.findByUri(this.uri);
		const wasActive = !!tab && WV.tabs.activeId === tab.id;
		const opened = WV.tabs.open(uri, { activate: wasActive, replace: tab ? tab.id : null });
		if (mode && opened && opened.view.requestMode) opened.view.requestMode(mode);
		if (tab && opened !== tab && WV.tabs.get(tab.id)) WV.tabs.close(tab.id);
	}

	async openRandom(how) {
		this.panel.append(this.status(WV.loading.bar('임의 문서를 고르는 중…')));
		try {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query',
				list: 'random',
				rnnamespace: 0,
				rnfilterredir: how.filter,
				rnlimit: how.root ? 20 : 1,
				formatversion: 2
			}));
			const pages = (res.query && res.query.random) || [];
			const page = how.root ? (pages.find((p) => !p.title.includes('/')) || pages[0]) : pages[0];
			if (!page) throw new Error('문서가 없습니다.');
			this.replaceWith(WV.uri.wiki(this.wiki, page.title));
		} catch (e) {
			this.panel.replaceChildren(this.status('임의 문서를 고르지 못했습니다. (' + ((e && e.message) || e) + ')'));
		}
	}

	onActivate() {
		if (this.inner && this.inner.onActivate) this.inner.onActivate();
	}

	dispose() {
		if (this.inner && this.inner.dispose) this.inner.dispose();
	}
};

/** Special pages that may be framed: the wiki's own page, skin hidden */
WV.SpecialFrame = class {
	constructor(view, parts) {
		this.view = view;
		this.wiki = view.wiki;
		this.parts = parts;
	}

	render(panel) {
		this.iframe = WV.h('iframe', { class: 'wv2-frame', title: this.view.title });
		this.statusEl = WV.h('div', { class: 'wv2-frame-status' }, WV.loading.bar());
		panel.append(WV.h('div', { class: 'wv2-frame-host wv2-page-surface' }, this.statusEl, this.iframe));
		this.iframe.addEventListener('load', () => this.onLoad());
		this.iframe.src = this.frameUrl(this.parts);
	}

	frameUrl(parts) {
		return WV.SpecialFrame.url(parts);
	}

	/** The index.php address a framed special page is shown with */
	static url(parts) {
		const q = new URLSearchParams(parts.query);
		if (parts.real === 'Diff') {
			const ids = parts.sub.split('/');
			if (ids.length > 1) q.set('oldid', ids[0]);
			q.set('diff', ids[ids.length - 1]);
		} else if (parts.real === 'PermanentLink') {
			q.set('oldid', parts.sub);
		} else {
			q.set('title', parts.base);
		}
		Object.entries(WV.CONST.FRAME_PARAMS).forEach(([key, value]) => q.set(key, value));
		return mw.util.wikiScript() + '?' + q.toString();
	}

	onLoad() {
		let win;
		let doc;
		try {
			win = this.iframe.contentWindow;
			doc = this.iframe.contentDocument;
		} catch (e) {
			return; // another site
		}
		if (!doc || !win || win.location.href === 'about:blank') return;
		this.statusEl.hidden = true;
		WV.special.hideFrameSkin(doc);
		WV.editMenu.forFrame(this.iframe);

		// Where the frame is now: the "open" link follows it
		this.view.setOpenUrl(WV.special.withoutFrameParams(win.location.href));

		// A search that went straight to a page ("가기"): open that page as a page tab
		const config = win.mw && win.mw.config;
		const ns = config && config.get('wgCanonicalNamespace');
		if (config && ns !== 'Special' && !['Diff', 'PermanentLink'].includes(this.parts.real)) {
			const page = config.get('wgPageName');
			if (page) {
				WV.tabs.open(WV.uri.wiki(this.wiki, page));
				// Back to the special page (not history.back(): WV.backGuard is on top)
				if (this.lastUrl) WV.backGuard.loadFrame(this.iframe, this.lastUrl);
				return;
			}
		}
		this.lastUrl = win.location.href;

		// Forms (search box, filters) keep the parameters of the frame
		doc.querySelectorAll('form').forEach((form) => {
			if ((form.method || 'get').toLowerCase() !== 'get') return;
			Object.entries(WV.CONST.FRAME_PARAMS).forEach(([name, value]) => {
				if (form.querySelector('input[name="' + name + '"]')) return;
				const input = doc.createElement('input');
				input.type = 'hidden';
				input.name = name;
				input.value = value;
				form.appendChild(input);
			});
		});
		doc.addEventListener('click', (e) => this.onFrameClick(e));
	}

	/** 특수:검색 as it is shown now, null while it loads (for 제목 목록) */
	searchPage() {
		const doc = this.statusEl.hidden ? this.iframe.contentDocument : null;
		return doc && this.lastUrl ? { root: doc, url: this.lastUrl } : null;
	}

	// Links of the same page (next results, older diffs) stay in the frame; other
	// pages open as tabs; anything else in a browser tab.
	onFrameClick(e) {
		const a = e.target.closest && e.target.closest('a[href]');
		if (!a || e.defaultPrevented || e.button !== 0) return;
		const href = a.getAttribute('href');
		if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return;
		e.preventDefault();
		const url = WV.special.withoutFrameParams(a.href);
		const uri = WV.wikiHtml.uriFromUrl(url, this.wiki);
		if (!uri || e.ctrlKey || e.metaKey || e.shiftKey) {
			WV.openExternal(url);
			return;
		}
		const same = WV.special.samePage(uri, this.wiki, this.parts);
		if (same) {
			this.statusEl.hidden = false;
			WV.backGuard.loadFrame(this.iframe, this.frameUrl(same));
			return;
		}
		WV.tabs.openLink(uri, this.iframe, false);
	}

	dispose() {
		this.iframe.remove();
	}
};

/**
 * WikiVault's statistics page. Special:BlankPage sends X-Frame-Options: DENY, and
 * the page is drawn by a script (/api/stats/app.js, run by gadget.js there), so the
 * tab frames a page that may be framed (특수:검색, same origin, skin hidden) and runs
 * that script inside the frame: the script's own window, jQuery, mw and URL hash.
 */
WV.StatsFrame = class {
	constructor(view) {
		this.view = view;
		this.started = false;
	}

	render(panel, toolbar) {
		this.view.setShownTitle('WikiVault 통계');
		this.iframe = WV.h('iframe', { class: 'wv2-frame', title: 'WikiVault 통계' });
		this.statusEl = WV.h('div', { class: 'wv2-frame-status' }, WV.loading.bar('통계를 불러오는 중…'));
		panel.append(WV.h('div', { class: 'wv2-frame-host wv2-page-surface' }, this.statusEl, this.iframe));
		toolbar.prepend(WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			title: '다시 불러오기',
			onclick: () => this.load()
		}, '새로 고침'));
		this.iframe.addEventListener('load', () => this.onLoad());
		this.load();
	}

	load() {
		this.started = false;
		this.statusEl.hidden = false;
		this.statusEl.replaceChildren(WV.loading.bar('통계를 불러오는 중…'));
		this.iframe.src = mw.util.getUrl(WV.CONST.STATS_HOST_PAGE, WV.CONST.FRAME_PARAMS);
	}

	async onLoad() {
		let win;
		let doc;
		try {
			win = this.iframe.contentWindow;
			doc = this.iframe.contentDocument;
		} catch (e) {
			return;
		}
		if (!doc || !win || win.location.href === 'about:blank' || this.started) return;
		this.started = true;
		WV.special.hideFrameSkin(doc);
		WV.editMenu.forFrame(this.iframe);
		// The theme of the full-screen UI (the frame's own may lag behind a switch)
		const classes = doc.documentElement.classList;
		WV.theme.CLASSES.forEach((c) => classes.toggle(c, document.documentElement.classList.contains(c)));
		// The host page's search box may have taken the focus
		if (doc.activeElement && doc.activeElement !== doc.body) doc.activeElement.blur();
		const content = doc.getElementById('mw-content-text');
		if (content) content.textContent = '';
		doc.addEventListener('click', (e) => this.onFrameClick(e));

		let code;
		try {
			const res = await fetch(WV.CONST.MAIN_URI + WV.CONST.API.STATS_SCRIPT);
			if (!res.ok) throw new Error('HTTP ' + res.status);
			code = await res.text();
		} catch (e) {
			console.warn('WikiVault v2: statistics script not loaded', e);
			this.statusEl.textContent = 'WikiVault 통계를 불러오지 못했습니다. 잠시 후 새로 고침을 눌러 주세요.';
			return;
		}
		if (this.iframe.contentWindow !== win) return; // reloaded meanwhile
		try {
			// The frame's own Function: the script runs with the frame's globals
			new win.Function('WIKIVAULT_MAIN_URI', code)(WV.CONST.MAIN_URI);
		} catch (e) {
			console.error('WikiVault v2: statistics script error', e);
			this.statusEl.textContent = 'WikiVault 통계를 실행하지 못했습니다. 콘솔을 확인해 주세요.';
			return;
		}
		this.statusEl.hidden = true;
	}

	// Wiki pages (user pages of the tables) open as tabs; other sites in a browser
	// tab; the script's own links (href="#…") stay with it.
	onFrameClick(e) {
		const a = e.target.closest && e.target.closest('a[href]');
		if (!a || e.defaultPrevented || e.button !== 0) return;
		const href = a.getAttribute('href');
		if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return;
		e.preventDefault();
		const uri = WV.wikiHtml.uriFromUrl(a.href, this.view.wiki);
		if (!uri || e.ctrlKey || e.metaKey || e.shiftKey) WV.openExternal(a.href);
		else WV.tabs.openLink(uri, this.iframe);
	}

	dispose() {
		this.iframe.remove();
	}
};

/**
 * Any other special page of kowiki: its HTML, fetched, with the content put in
 * the tab. Links and GET forms of the same page change the tab in place (a back
 * button returns); other pages open as tabs; POST forms go to a browser tab.
 */
WV.SpecialHtml = class {
	constructor(view, parts) {
		this.view = view;
		this.wiki = view.wiki;
		this.parts = parts;
		this.history = [];
		this.token = 0;
	}

	render(panel, toolbar) {
		this.notice = WV.special.notice(WV.special.url(this.wiki, this.parts));
		this.content = WV.h('div', { class: 'wv2-wiki-page' });
		this.body = WV.h('div', { class: 'wv2-special-body' }, this.content);
		panel.append(this.notice, this.body);
		this.backButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			hidden: true,
			title: '이 탭에서 보던 앞 화면으로',
			onclick: () => this.back()
		}, '← 뒤로');
		this.refreshButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			title: '다시 불러오기',
			onclick: () => this.load()
		}, '새로 고침');
		toolbar.prepend(this.backButton, this.refreshButton);
		this.content.addEventListener('click', (e) => WV.special.onLinkClick(e, this.wiki, (uri) => this.inPlace(uri)));
		this.content.addEventListener('submit', (e) => this.onSubmit(e));
		this.load();
	}

	/** 특수:검색 as it is shown now, null while it loads (for 제목 목록) */
	searchPage() {
		return this.content.querySelector('.wv2-special-html')
			? { root: this.content, url: WV.special.url(this.wiki, this.parts) } : null;
	}

	/** Shows another page of the same special page here; false: open it as a tab */
	inPlace(uri) {
		const same = WV.special.samePage(uri, this.wiki, this.parts);
		if (!same) return false;
		this.history.push(this.parts);
		this.parts = same;
		this.load();
		return true;
	}

	back() {
		if (!this.history.length) return;
		this.parts = this.history.pop();
		this.load();
	}

	onSubmit(e) {
		const form = e.target;
		if (!(form instanceof HTMLFormElement)) return;
		if ((form.method || 'get').toLowerCase() !== 'get') {
			// Changes something (or needs the page's scripts): the real page, in a browser tab
			form.target = '_blank';
			return;
		}
		e.preventDefault();
		let url;
		try {
			url = new URL(form.getAttribute('action') || mw.util.wikiScript(), location.href);
		} catch (err) {
			return;
		}
		new URLSearchParams(new FormData(form, e.submitter || undefined)).forEach((value, key) => {
			if (!(key in WV.CONST.FRAME_PARAMS)) url.searchParams.append(key, value);
		});
		const uri = WV.wikiHtml.uriFromUrl(url.toString(), this.wiki);
		if (!uri) {
			WV.openExternal(url.toString());
		} else if (!this.inPlace(uri)) {
			WV.tabs.open(uri);
		}
	}

	async load() {
		const token = ++this.token;
		const parts = this.parts;
		this.backButton.hidden = !this.history.length;
		this.view.setShownTitle(parts.base);
		const openUrl = WV.special.url(this.wiki, parts);
		this.view.setOpenUrl(openUrl);
		this.notice.querySelector('a').href = openUrl;
		this.content.replaceChildren(WV.loading.skeleton());

		const q = new URLSearchParams(parts.query);
		q.set('title', parts.base);
		let res;
		let text;
		try {
			res = await fetch(mw.util.wikiScript() + '?' + q.toString(), { credentials: 'same-origin' });
			text = await res.text();
		} catch (e) {
			// e.g. a redirect to another site (특수:전역기여 -> Meta), which cannot be read
			if (token !== this.token) return;
			this.content.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' },
				'이 특수 문서를 불러오지 못했습니다. 위의 링크로 위키백과에서 열어 주세요.'));
			return;
		}
		if (token !== this.token) return;

		if (res.redirected) {
			const target = WV.wikiHtml.uriFromUrl(res.url, this.wiki);
			const p = target && WV.uri.parse(target);
			if (p && !WV.isSpecialTitle(p.title, p.wiki)) {
				// 특수:내사용자문서 and the like: the page itself, as a page tab
				this.view.replaceWith(target);
				return;
			}
			const other = p && WV.special.split(this.wiki, p.title);
			if (other && other.real === 'Contributions' && this.parts.real !== 'Contributions') {
				this.view.replaceWith(target); // 특수:내기여
				return;
			}
			if (other && (other.real === 'Userlogin' || other.real === 'CreateAccount')) {
				this.content.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' },
					'로그인해야 볼 수 있는 특수 문서입니다. 로그인한 뒤 다시 열어 주세요.'));
				return;
			}
		}

		const doc = new DOMParser().parseFromString(text, 'text/html');
		const main = doc.getElementById('mw-content-text');
		if (!main) {
			this.content.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' },
				'내용을 찾지 못했습니다. 위의 링크로 위키백과에서 열어 주세요.'));
			return;
		}
		WV.special.loadPageStyles(doc);
		const heading = doc.getElementById('firstHeading');
		const subtitle = doc.getElementById('mw-content-subtitle') || doc.getElementById('contentSub');
		[main, subtitle].forEach((el) => el && this.clean(el));

		const wrapper = WV.h('div', { class: 'wv2-wiki-html wv2-special-html' });
		const h1 = WV.h('h1', { class: 'wv2-wiki-title' }, heading ? heading.textContent.trim() : parts.base);
		wrapper.append(h1);
		if (subtitle && subtitle.textContent.trim()) {
			wrapper.append(WV.h('div', { class: 'wv2-special-subtitle' }, ...Array.from(subtitle.childNodes)));
		}
		const body = WV.h('div', { class: (main.className || '') + ' mw-body-content', lang: doc.documentElement.lang || 'ko' });
		body.append(...Array.from(main.childNodes));
		wrapper.append(body);
		this.content.replaceChildren(wrapper);
		this.body.scrollTop = 0;
	}

	// No scripts (they would not run anyway); <noscript> fallbacks are what to show
	clean(root) {
		root.querySelectorAll('script').forEach((el) => el.remove());
		root.querySelectorAll('noscript').forEach((el) => el.replaceWith(...Array.from(el.childNodes)));
		// Lists of changes (특수:링크최근바뀜): until the wiki's script has drawn its filters, its
		// styles show a spinner instead of the options and of "no changes"
		root.querySelectorAll('.mw-rcfilters-container, .mw-rcfilters-spinner').forEach((el) => el.remove());
		root.querySelectorAll('.mw-rcfilters-head').forEach((el) => el.classList.remove('mw-rcfilters-head'));
		root.querySelectorAll('.mw-changeslist-empty').forEach((el) => el.classList.remove('mw-changeslist-empty'));
		root.querySelectorAll('[id]').forEach((el) => {
			// ids of the fetched page must not clash with this page's (e.g. #mw-content-text)
			if (document.getElementById(el.id)) el.removeAttribute('id');
		});
	}
};

// Before the placeholder (which accepts anything)
WV.specialTabType = {
	test: (parsed) => !!parsed && parsed.scheme === 'wiki' && WV.wiki.exists(parsed.wiki) && WV.isSpecialTitle(parsed.title, parsed.wiki),
	create: (uri, parsed, ctx) => new WV.SpecialView(uri, parsed, ctx)
};
