// The visual editor for pages of another Wikipedia (WIKIS[wiki].visual, 00-constants.js).
//
// That wiki's own editor would be on another site, where a frame cannot be reached: its text
// could not be shared with the source editor. So the frame opens kowiki's editor (on an empty
// page, HOST_PAGE) and gives it the other wiki's page. The other wiki turns its wikitext into
// the document and back, renders its templates and describes their parameters; kowiki only
// lends the program. Saving is WikiVault's (55-wiki-page.js), as for the source editor.
//
// What the program takes from the wiki it runs on has to be replaced, or kowiki's words and
// templates would get into the other wiki's page (WV.otherWiki):
//   namespace names          [[분류:…]], [[위키백과:…]]
//   words of its settings    {{기본정렬:…}}, {{보일제목:…}}, 특수:책찾기
//   citation templates       {{웹 인용}}
//   its address              where links lead, and which pasted ones are the wiki's own
//   the API                  which pages, files and templates exist, and searching for them
// Left out: favourite templates (page ids of kowiki, in the user's preferences) and browsing templates by category (it
// starts from a category of kowiki).

WV.otherWiki = {
	/** Read requests that are about the page's wiki; everything else stays with kowiki */
	ACTIONS: ['query', 'parse', 'templatedata', 'visualeditor', 'editcheckreferenceurl', 'sanitize-mapdata'],
	/** meta= of action=query that is about the user on kowiki */
	OWN_META: ['tokens', 'userinfo', 'notifications'],
	/** The editor's settings with kowiki's words. The English ones are right on every wiki */
	EDITOR_WORDS: {
		defaultSortPrefix: 'DEFAULTSORT',
		displayTitlePrefix: 'DISPLAYTITLE',
		specialBooksources: 'Special:BookSources'
	},
	/** Tabs of the template search that are about kowiki */
	TEMPLATE_TABS: ['template-list', 'category-browser'],
	TOOLS_PAGE: 'MediaWiki:Cite-tool-definition.json',
	MAP_PAGE: 'MediaWiki:Citoid-template-type-map.json',
	citationPromises: {},

	/** Does a request made to kowiki by the editor belong to the page's wiki? */
	asksPageWiki(params) {
		if (!this.ACTIONS.includes(params.action)) return false;
		const meta = [].concat(params.meta || []).join('|').split('|');
		return !meta.some((name) => this.OWN_META.includes(name));
	},

	/**
	 * mw.config's namespace names and ids of a wiki
	 * @param {{namespaces: Object, namespacealiases: Object[]}} siteinfo WV.wiki.siteinfo()
	 */
	namespaceConfig(siteinfo) {
		const names = {};
		const ids = {};
		const key = (name) => name.toLowerCase().replace(/ /g, '_');
		(siteinfo.namespacealiases || []).forEach((a) => {
			ids[key(a.alias)] = a.id;
		});
		Object.values(siteinfo.namespaces).forEach((ns) => {
			names[ns.id] = ns.name;
			if (ns.canonical) ids[key(ns.canonical)] = ns.id;
			ids[key(ns.name)] = ns.id;
		});
		return { wgFormattedNamespaces: names, wgNamespaceIds: ids };
	},

	/**
	 * The wiki's templates for citations: { tools: [{ name, template }], map: { webpage: 'Cite web', … } }.
	 * Empty when they cannot be read: better no such tools than those of kowiki.
	 */
	citations(wiki) {
		if (!this.citationPromises[wiki]) {
			this.citationPromises[wiki] = WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query',
				titles: [this.TOOLS_PAGE, this.MAP_PAGE],
				prop: 'revisions',
				rvprop: 'content',
				rvslots: 'main',
				formatversion: 2
			})).then((res) => this.parseCitations(res.query.pages)).catch((e) => {
				console.warn('WikiVault v2: failed to read the citation templates', wiki, e);
				delete this.citationPromises[wiki]; // try again next time
				return { tools: [], map: null };
			});
		}
		return this.citationPromises[wiki];
	},

	parseCitations(pages) {
		const read = (title) => {
			const page = pages.find((p) => p.title === title);
			const revision = page && page.revisions && page.revisions[0];
			try {
				return revision ? JSON.parse(revision.slots.main.content) : null;
			} catch (e) {
				return null;
			}
		};
		const tools = read(this.TOOLS_PAGE);
		const map = read(this.MAP_PAGE);
		return {
			tools: Array.isArray(tools) ? tools.filter((t) => t && t.name && t.template) : [],
			map: map && typeof map === 'object' && !Array.isArray(map) ? map : null
		};
	},

	/** Puts the wiki's citation templates in place of kowiki's */
	useCitations(ve, { tools, map }) {
		const kept = (ve.ui.mwCitationTools || []).filter((own) => {
			const tool = tools.find((t) => t.name === own.name);
			const template = tool ? tool.template : null;
			own.template = template;
			// (made from the definitions when the editor was loaded)
			[ve.ui.toolFactory, ve.ui.contextItemFactory].forEach((factory) => {
				const made = factory.lookup('cite-' + own.name);
				if (made) made.static.template = template;
			});
			return !!tool;
		});
		// The array itself: others may hold on to it
		if (ve.ui.mwCitationTools) ve.ui.mwCitationTools.splice(0, Infinity, ...kept);
		ve.ui.mwCitoidMap = map; // null: no automatic citations
	},

	/**
	 * From now on mw.Api in the frame asks the page's wiki where a request is about it.
	 * Also for the parts of the editor that are loaded only when they are used (the searches
	 * for templates and pictures).
	 * @param {Object} mw the frame's
	 * @param {Object} content mw.ForeignApi of the page's wiki
	 * @returns {Function} (options) => mw.Api that asks kowiki whatever the request
	 */
	redirectApi(mw, content) {
		const ownUrl = new mw.Api().defaults.ajax.url;
		const ajax = mw.Api.prototype.ajax;
		mw.Api.prototype.ajax = function (parameters, ajaxOptions) {
			// Another address: mw.ForeignApi (also content itself), or not the API at all, e.g.
			// the service that looks up citations
			if (this.defaults.ajax.url === ownUrl) {
				const all = Object.assign({}, this.defaults.parameters, parameters);
				if (WV.otherWiki.asksPageWiki(all)) return content.ajax(all, ajaxOptions);
			}
			return ajax.call(this, parameters, ajaxOptions);
		};
		return (options) => Object.assign(new mw.Api(options), { ajax });
	}
};

WV.OtherWikiVisualFrame = class extends WV.VisualFrame {
	constructor(container, options) {
		super(container, options); // also: wiki, ns, onSave
		this.wiki = options.wiki;
		this.noticesShown = false; // the page's notices open by themselves the first time
	}

	// An empty page of kowiki where the editor may be used; nothing is ever saved there
	url() {
		const user = mw.user.getName() || 'WikiVault';
		return mw.util.getUrl('User:' + user + '/WikiVault/' + this.wiki, {
			veaction: 'edit',
			vehidebetadialog: 1,
			useskin: 'vector-2022'
		});
	}

	open(mode) {
		super.open(mode);
		this.iframe.style.visibility = 'hidden'; // until putText() has shown the real page
	}

	onLoad() {
		super.onLoad();
		if (!this.loaded) this.setBusy('편집기를 불러오는 중…');
	}

	async start() {
		// Asked at once, while the editor loads
		const settings = Promise.all([WV.wiki.siteinfo(this.wiki), WV.otherWiki.citations(this.wiki)]);
		settings.catch(() => {}); // reported below
		if (!this.wanted.dirty) this.pageData = this.requestPage(this.wanted.base.revision);
		await super.start();
		await this.iframe.contentWindow.mw.loader.using(['mediawiki.ForeignApi']);
		const [siteinfo, citations] = await settings;
		if (!this.target) throw new Error('편집기가 닫혔습니다.');
		this.adapt(siteinfo, citations);
	}

	/**
	 * The page as it is, as the editor wants it. The very revision the tab has: a newer one
	 * would be saved as if it came from the tab's, and right after a save the wiki may still
	 * answer with the one before.
	 */
	requestPage(revision) {
		const params = {
			action: 'visualeditor',
			paction: 'parse',
			page: this.options.title,
			uselang: mw.config.get('wgUserLanguage'),
			formatversion: 2
		};
		if (revision) params.oldid = revision.id;
		const request = WV.wiki.api(this.wiki).get(params);
		request.catch(() => {}); // reported by putText()
		return request;
	}

	// What the editor has opened is only the empty page
	takeOver() {
		return { shown: false, recovered: false, pageData: this.pageData };
	}

	/** Makes the editor work for the page's wiki */
	adapt(siteinfo, citations) {
		const win = this.iframe.contentWindow;
		const { mw: frameMw, ve } = win;
		const target = this.target;
		const root = 'https://' + WV.wiki.host(this.wiki);
		const url = root + '/w/api.php';

		frameMw.config.set(WV.otherWiki.namespaceConfig(siteinfo));
		frameMw.config.set('wgNamespaceNumber', this.options.ns);
		frameMw.config.set({ wgArticlePath: root + '/wiki/$1', wgScript: root + '/w/index.php' });
		Object.assign(frameMw.config.get('wgVisualEditorConfig'), WV.otherWiki.EDITOR_WORDS);
		WV.otherWiki.useCitations(ve, citations);

		const content = new frameMw.ForeignApi(url, { parameters: { formatversion: 2 } });
		const localApi = WV.otherWiki.redirectApi(frameMw, content);
		// (each one made asks again who the user is there: one for all)
		target.getContentApi = (doc, options) => (options && Object.keys(options).length
			? new frameMw.ForeignApi(url, Object.assign({}, options, {
				parameters: Object.assign({ formatversion: 2 }, options.parameters)
			}))
			: content);
		target.getLocalApi = (options = {}) => localApi(Object.assign({}, options, {
			parameters: Object.assign({ formatversion: 2 }, options.parameters)
		}));
		const platform = ve.init.platform;
		platform.linkCache = new ve.init.mw.LinkCache(content);
		platform.imageInfoCache = new ve.init.mw.ImageInfoCache(content);
		platform.galleryImageInfoCache = new ve.init.mw.GalleryImageInfoCache(content);
		platform.templateDataCache = new ve.init.mw.TemplateDataCache(content);

		target.pageName = this.options.title.replace(/ /g, '_');
		target.showSaveDialog = () => this.options.onSave();
		// The notices of the empty page, which open by themselves
		const notices = target.toolbar.tools.notices;
		if (notices) {
			notices.getPopup().toggle(false);
			notices.getPopup().toggle = () => notices.getPopup();
		}
		// Nothing for a reload in the session storage: that has room for one page, maybe one
		// of kowiki with changes. The text is taken into the tab's draft instead (followChanges)
		target.initAutosave = target.storeDocState = target.clearDocState = () => {};

		this.trimTemplateSearch(win);
		this.hideOwnParts(win.document);
	}

	/** Leaves out what the template search has from kowiki */
	trimTemplateSearch(win) {
		const layout = win.OO.ui.IndexLayout.prototype;
		const addTabPanels = layout.addTabPanels;
		layout.addTabPanels = function (panels, ...rest) {
			const shown = this.$element.hasClass('ext-templatedata-search-tabs')
				? panels.filter((panel) => !WV.otherWiki.TEMPLATE_TABS.includes(panel.getName()))
				: panels;
			return shown.length ? addTabPanels.call(this, shown, ...rest) : this;
		};
	}

	/** Hides what is there because of the wiki, or the page, that the editor was opened on */
	hideOwnParts(doc) {
		const style = doc.createElement('style');
		style.textContent = `
			/* "< 사용자:…/WikiVault": the way up from the empty page */
			#contentSub .subpages,
			/* Make a template a favourite: would write into kowiki's list */
			.ve-ui-mwTemplatePage-favorite,
			.ext-templatedata-TemplateMenuItem > .oo-ui-buttonInputWidget { display: none !important; }
		`;
		doc.head.append(style);
	}

	async putText(wanted) {
		await super.putText(wanted);
		if (this.noticesShown) return;
		this.noticesShown = true;
		const notices = this.target.toolbar.tools.notices; // (none: the page has no notices)
		if (notices) notices.getPopup().toggle(true);
	}

	beforeOpen(doc) {
		// Shown in the frame: links from the wiki's root would lead to kowiki
		const root = 'href="https://' + WV.wiki.host(this.wiki) + '/';
		Object.keys(doc.notices || {}).forEach((key) => {
			if (typeof doc.notices[key] === 'string') doc.notices[key] = doc.notices[key].replace(/href="\/(?!\/)/g, root);
		});
		const body = new DOMParser().parseFromString(doc.content, 'text/html').body;
		const lang = body.getAttribute('lang') || WV.CONST.WIKIS[this.wiki].lang;
		Object.assign(this.iframe.contentWindow.mw.config.get('wgVisualEditor'), {
			pageLanguageCode: lang,
			pageLanguageDir: body.getAttribute('dir') || 'ltr',
			pageVariantFallbacks: lang
		});
	}

	// No changes are kept for a reload by the editor itself
	remember() {}

	forget() {}

	settleDelay() {
		return this.syncedSection ? super.settleDelay() : 5000; // the whole page is converted
	}

	/** Ctrl+S in the frame */
	showSaveDialog() {
		this.options.onSave();
		return true;
	}
};
