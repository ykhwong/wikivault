// The visual editor for a text that is no page of kowiki: that of an untitled tab
// (58-untitled.js), or a page of another wiki (WV.OtherWikiVisualFrame,
// 54-visual-other-wiki.js).
//
// kowiki's editor only opens on a page of kowiki. So the frame opens it on an empty page
// below the user's own (url) and replaces what is open with the text. Nothing is ever saved
// to that page: saving is the tab's own (options.onSave), as for the source editor.
//
//   new WV.HostedVisualFrame(container, { wiki, onSave, onDirty, onClosed, onSource, onSettled })
//   options.wiki: the wiki the text is for
// The rest is as in WV.VisualFrame (54-visual-frame.js). Nothing is kept for a reload by the
// editor itself: options.onSettled() is called a moment after the last change, to keep the
// text as a draft.

WV.HostedVisualFrame = class extends WV.VisualFrame {
	constructor(container, options) {
		super(container, options);
		this.wiki = options.wiki;
	}

	// An empty page of kowiki where the editor may be used; nothing is ever saved there
	url() {
		const user = mw.user.getName() || 'WikiVault';
		return mw.util.getUrl('User:' + user + '/WikiVault/' + this.wiki, {
			veaction: 'edit',
			vehidebetadialog: 1,
			...WV.CONST.FRAME_PARAMS
		});
	}

	open(mode) {
		super.open(mode);
		this.iframe.style.visibility = 'hidden'; // until putText() has shown the real text
	}

	onLoad() {
		super.onLoad();
		if (!this.loaded) this.setBusy('편집기를 불러오는 중…');
	}

	async start() {
		await super.start();
		if (!this.target) throw new Error('편집기가 닫혔습니다.');
		await this.adapt();
	}

	// What the editor has opened is only the empty page
	takeOver() {
		return { shown: false, recovered: false, pageData: this.pageData };
	}

	/** Takes the empty page out of the editor's hands: its saving, notices and names */
	adapt() {
		const target = this.target;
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
		this.addStyle(`
			/* "< 사용자:…/WikiVault": the way up from the empty page */
			#contentSub .subpages { display: none !important; }
		`);
	}

	addStyle(css) {
		const doc = this.iframe.contentDocument;
		const style = doc.createElement('style');
		style.textContent = css;
		doc.head.append(style);
	}

	// The wiki's answer is about the empty page: its notices say nothing about the text
	beforeOpen(doc) {
		doc.notices = [];
	}

	// No changes are kept for a reload by the editor itself
	remember() {}

	forget() {}

	settleDelay() {
		return this.syncedSection !== null ? super.settleDelay() : 5000; // the whole text is converted
	}

	/** Ctrl+S in the frame */
	showSaveDialog() {
		this.options.onSave();
		return true;
	}
};
