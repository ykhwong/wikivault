// The page a 역사 tab (57-history.js) is about, with the tools of its bar: those of the page's
// own tab (WV.PageTools, 55-page-tools.js). It is the "view" the dialogs started there get.
//
// Reading, editing, translating and publishing go on in the page's own tab, which is opened
// for it; that tab keeps what is unsaved in it. The list of revisions does not wait for
// what the tools need to know (one request for the page, one for its languages).

WV.HistoryPage = class extends WV.PageTools {
	constructor(history) {
		super();
		this.history = history;
		this.wiki = history.wiki;
		this.pageTitle = this.title = history.title;
		this.uri = WV.uri.wiki(this.wiki, this.title);
		this.space = WV.spaces.wiki(this.wiki);
		this.doc = null;
		this.token = 0;
	}

	render(toolbar) {
		const refresh = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			title: '최신 판부터 다시 불러오기',
			onclick: () => {
				this.history.goLatest(true);
				this.load();
			}
		}, '새로 고침');
		// (instead of the 위키백과에서 열기 of special pages: it is in the ☰ here)
		toolbar.replaceChildren(refresh, ...this.createTools({}, true).filter(Boolean));
		// They only lead to the page's tab, which knows itself what it can show
		Object.values(this.modeButtons).forEach((button) => {
			button.disabled = false;
			button.removeAttribute('aria-pressed');
		});
		this.load();
	}

	async load() {
		const token = ++this.token;
		let doc;
		try {
			doc = await this.space.read(this.uri, { text: this.needsText() });
		} catch (e) {
			console.warn('WikiVault v2: page of the history not read', this.uri, e);
			return;
		}
		if (token !== this.token) return;
		this.doc = doc;
		this.updateTools();
		this.modeButtons.source.textContent = this.canEdit() ? '원본 편집' : '원본 보기';
		const visual = this.allowsVisual();
		this.modeButtons.visual.disabled = !visual;
		this.modeButtons.visual.title = visual ? '' : this.noVisualReason();
		this.showLangs(doc).catch((e) => console.warn('WikiVault v2: languages not loaded', this.uri, e));
	}

	/** 일반 문서로 게시 looks for a template in the text of kowiki's pages outside the articles */
	needsText() {
		if (!WV.wiki.isHome(this.wiki)) return false;
		try {
			const ns = new mw.Title(this.pageTitle).getNamespaceId();
			return ns !== 0 && ns % 2 === 0;
		} catch (e) {
			return false;
		}
	}

	// --- What the tools do here ---

	/** The page's own tab, in front; opened if there is none */
	openPage() {
		const tab = WV.tabs.open(this.uri);
		return tab && tab.view;
	}

	pressMode(mode) {
		const view = this.openPage();
		if (view && view.requestMode && view.mode !== mode) view.requestMode(mode);
	}

	translatePage() {
		const view = this.openPage();
		if (view && view.requestTranslate) view.requestTranslate();
	}

	publishPage() {
		const view = this.openPage();
		if (view && view.whenLoaded) view.whenLoaded(() => WV.publish.open(view));
	}

	async purge() {
		const tab = WV.tabs.findByUri(this.uri);
		if (tab && tab.view.doc && tab.view.purge) {
			await tab.view.purge();
			return;
		}
		const say = (text, options) => WV.notify(this.title + ': ' + text, Object.assign({ tag: 'wv2-purge' }, options));
		say('문서를 새로 고치는 중…');
		try {
			await this.space.purge(this.uri);
			say('문서를 새로 고쳤습니다.');
		} catch (e) {
			console.warn('WikiVault v2: purge failed', this.uri, e);
			say('문서를 새로 고치지 못했습니다. (' + ((e && e.message) || e) + ')', { type: 'error' });
		}
	}

	protectionChanged() {
		this.load();
	}

	/** After a request for deletion: the page has a new revision (69-delete.js) */
	refresh() {
		this.history.edited();
		this.load();
	}

	/** The page was deleted from here (69-delete.js): its own tab goes, unless there is unsaved text in it */
	async onDeleted() {
		const tab = WV.tabs.findByUri(this.uri);
		if (tab && !tab.dirty) await WV.tabs.close(tab.id);
		await this.history.goLatest(true);
		this.load();
	}

	dispose() {
		this.disposeTools();
		this.token++;
	}
};
