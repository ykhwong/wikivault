// kowiki's visual editor in an iframe (veaction=edit), sharing its text with the source
// editor of the same tab (55-wiki-page.js; for texts that are no page of kowiki:
// WV.HostedVisualFrame, 54-visual-hosted.js). The wikitext goes in and out the way
// VisualEditor's own switch between its two modes does it: Parsoid turns the wikitext
// into the document and back, and leaves alone what was not edited. Nothing is saved
// to the wiki by that.
//
//   const frame = new WV.VisualFrame(container, { uri, title, onDirty, onSaved(data), onClosed,
//     onSource, isLatest, onConflict, icons, onWholePage, onSettled })
//   await frame.show({ text, base, dirty, section })   shows a text; dirty: it differs from
//                                             the page's; section: only this one (see below)
//   await frame.takeText()                    the text with the user's changes, null: none since
//                                             the text was last shown or taken
//   frame.syncedText                          the text last shown or taken
//   frame.syncedSection                       number of the section shown alone, null: all is shown
//   frame.modified                            changes that were not taken yet
// options.onSource() is called for the editor's own switch to the source editor,
// options.isLatest() before a save (resolves to false: the page was edited in between),
// options.summary(text) gives the edit summary to save with for the one typed in the dialog,
// options.tags() the change tags of the edit (null: none; VisualEditor's own are added by itself),
// options.onConflict() when a save met an edit conflict.
//
// One section: VisualEditor can open a part of a document (the wiki's mobile site does it).
// It still holds the whole one, so taking the text and saving work as before.
// options.onWholePage() is called for the editor's own button that leads back to all of it.
// VisualEditor keeps the changes for a reload only with the whole document open (of kowiki's pages); while a
// section is, options.onSettled() is called a moment after the last change instead, to
// take the text (takeText({ quiet: true })) and keep it as a draft.
// options.icons: the icons beside the headings (WV.VisualSectionIcons, 54-section-icons.js), none: no icons.

/**
 * VisualEditor keeps unsaved changes across a reload in the session storage of the
 * browser tab (one page at a time). Next to it WikiVault notes which wikitext they
 * were made on, to know whether they belong to the text of a restored draft.
 */
WV.visualSession = {
	KEY: 'wikivault2_visual_text',
	VE_KEYS: ['ve-docstate', 've-dochtml', 've-selection', 've-changes'],

	/** Short fingerprint of a text (cyrb53): the text itself could fill the storage */
	hash(text) {
		let a = 0xdeadbeef;
		let b = 0x41c6ce57;
		for (let i = 0; i < text.length; i++) {
			const c = text.charCodeAt(i);
			a = Math.imul(a ^ c, 2654435761);
			b = Math.imul(b ^ c, 1597334677);
		}
		a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
		b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
		return text.length + ':' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
	},

	read(key) {
		try {
			return JSON.parse(sessionStorage.getItem(key));
		} catch (e) {
			return null;
		}
	},

	/** visible: the visual editor is what the user works in now */
	remember(uri, text, visible) {
		try {
			sessionStorage.setItem(this.KEY, JSON.stringify({ uri, hash: this.hash(text), visible }));
		} catch (e) { /* full or blocked: changes are then not taken for this text's */ }
	},

	/** Were VisualEditor's kept changes made on this text? */
	matches(uri, text) {
		const note = this.read(this.KEY);
		return !!note && note.uri === uri && note.hash === this.hash(text);
	},

	/** Does VisualEditor keep something of this page? */
	holds(title) {
		const state = this.read('ve-docstate');
		return !!(state && state.request && state.request.pageName === title.replace(/ /g, '_'));
	},

	/** Was the user in the visual editor, with changes the text does not have? */
	waiting(uri, title, text) {
		const changes = this.read('ve-changes');
		return this.holds(title) && Array.isArray(changes) && changes.length > 0 &&
			this.matches(uri, text) && this.read(this.KEY).visible === true;
	},

	/** Forgets the changes kept for a page: they were given up, or are in the text now */
	clear(title) {
		if (!this.holds(title)) return;
		this.VE_KEYS.concat(this.KEY).forEach((key) => sessionStorage.removeItem(key));
	}
};

WV.VisualFrame = class extends WV.FrameEditor {
	constructor(container, options) {
		super(container, options);
		this.loaded = false;      // the editor is there and shows syncedText (plus the user's changes)
		this.syncedText = null;
		this.syncedSection = null;
		this.pageData = null;     // promise of the page as it is, as the editor got it from the wiki
		this.icons = null;
		this.loadedText = null;   // the text the editor's undo history starts from, null: not known
		this.syncedLength = 0;    // length of the document's history when syncedText was right
		this.visible = true;      // the user works in this editor now (see setVisible)
		this.wanted = null;
		this.running = null;
	}

	/**
	 * Shows a text. Called again before it is there, the last text wins.
	 * @param {{text: string, base: Object, dirty: boolean, section: Object|null}} wanted base: the
	 *   Document the text was edited from (26-spaces.js); dirty: false when the text is the page's
	 *   own; section: { number, level, heading } of the only section to show, number 0: the lead
	 *   (syncedSection stays null when the wiki's document does not have it)
	 * @returns {Promise<{revid: number, recovered: boolean}>} the revision the editor works on;
	 *   recovered: with changes VisualEditor kept from before a reload
	 */
	show(wanted) {
		this.wanted = wanted;
		this.syncedText = wanted.text;
		this.syncedSection = null;
		this.loaded = false;
		this.dropIcons();
		if (!this.running) {
			this.running = this.run().finally(() => {
				this.running = null;
			});
		}
		return this.running;
	}

	async run() {
		let shown = null;
		let recovered = false;
		if (!this.target) {
			const first = this.wanted;
			await this.start();
			const opened = this.takeOver(first);
			recovered = opened.recovered;
			this.pageData = opened.pageData;
			if (first === this.wanted && opened.shown) shown = first;
		}
		while (shown !== this.wanted) {
			shown = this.wanted;
			recovered = false;
			await this.putText(shown);
		}
		this.loadedText = recovered ? null : shown.text;
		this.syncedLength = recovered ? -1 : this.historyLength();
		this.loaded = true;
		this.remember();
		this.setModified(this.hasChanges());
		try {
			if (this.options.icons) this.icons = new WV.VisualSectionIcons(this, this.options.icons);
		} catch (e) {
			console.warn('WikiVault v2: no section icons in the visual editor', e); // it works without
		}
		if (this.settleDelay()) this.followChanges();
		return { revid: this.target.revid || 0, recovered };
	}

	/**
	 * What start() has opened
	 * @returns {{shown: boolean, recovered: boolean, pageData: Promise|null}} shown: it is the wanted
	 *   text already; recovered: with changes kept from before a reload; pageData: see the constructor
	 */
	takeOver(wanted) {
		const recovered = !!this.target.recovered &&
			(!wanted.dirty || WV.visualSession.matches(this.options.uri, wanted.text));
		return {
			shown: recovered || (!wanted.dirty && !wanted.section),
			recovered,
			pageData: this.target.recovered ? null : this.target.originalDataPromise
		};
	}

	/** Notes the text the editor's kept changes belong to */
	remember() {
		WV.visualSession.remember(this.options.uri, this.syncedText, this.visible);
	}

	/** Gives up the changes the editor keeps */
	forget() {
		WV.visualSession.clear(this.options.title);
	}

	/** onSettled: how long after the last change (ms); 0: the editor itself keeps them for a reload */
	settleDelay() {
		return this.syncedSection !== null ? 3000 : 0;
	}

	/** Loads the wiki's page with the editor open */
	start() {
		return new Promise((resolve, reject) => {
			this.starting = { resolve, reject };
			this.open('visual');
		});
	}

	waitForTarget(win) {
		super.waitForTarget(win);
		clearInterval(this.startTimer);
		if (!this.starting) return; // loaded again by the wiki: a page was created
		const started = Date.now();
		this.startTimer = setInterval(() => {
			const target = win.ve && win.ve.init && win.ve.init.target;
			// (activating: also while the wiki asks whether to restore kept changes)
			const active = win.document.documentElement.classList.contains('ve-active'); // set a moment later
			if (active && target && target.active && !target.activating && target.getSurface()) {
				clearInterval(this.startTimer);
				this.attach(target);
				this.starting.resolve();
				this.starting = null;
			} else if (!target && Date.now() - started > 60000) {
				clearInterval(this.startTimer);
				this.starting.reject(new Error('편집기가 열리지 않았습니다.'));
				this.starting = null;
			}
		}, 100);
	}

	attach(target) {
		const known = this.bound.has(target);
		super.attach(target);
		if (known) return;
		// The source editor is WikiVault's own, not the wiki's in this frame
		target.switchToWikitextEditor = () => this.options.onSource();
		// Under an open section
		const whole = target.switchToFullPageButtonBottom;
		if (whole) whole.off('click').on('click', () => this.options.onWholePage());
		// MediaWiki sees no conflict in edits of the same user (another window), see 26-spaces.js
		const startSave = target.startSave;
		target.startSave = async (options) => {
			if (!await this.options.isLatest()) {
				target.editConflict();
				return;
			}
			const tags = this.options.tags();
			startSave.call(target, { ...options, summary: this.options.summary(options.summary), ...(tags && { tags }) });
		};
		// The wiki resolves conflicts on a page that may not be framed (action=submit)
		target.editConflict = () => {
			target.saveDialog.popPending();
			target.saveDialog.close();
			this.options.onConflict();
		};
	}

	/** Replaces the open document (as VisualEditor's switchToVisualEditor does) */
	async putText({ text, base, dirty, section }) {
		const win = this.iframe.contentWindow;
		const target = this.target;
		const revision = base.revision;
		// What is open is not the user's text: not to be seen, or typed into
		this.iframe.style.visibility = 'hidden';
		const own = !dirty && this.pageData; // the page as it is: nothing to convert
		this.setBusy(own ? '문서를 불러오는 중…' : '원본 편집기의 내용을 불러오는 중…');
		try {
			const data = await WV.wiki.call(own || win.mw.libs.ve.targetLoader.requestParsoidData(target.getPageName(), {
				oldId: revision ? revision.id : undefined,
				targetName: target.constructor.static.trackingName,
				modified: true,
				wikitext: text,
				section: null
			}));
			const doc = data && data.visualeditor;
			if (!doc || typeof doc.content !== 'string') throw new Error('위키의 응답이 올바르지 않습니다.');
			// The answer names the latest revision's time: edits made since the text's own
			// base would go unnoticed when saving
			if (!own && base.startTimestamp) doc.starttimestamp = base.startTimestamp;
			if (!own && (revision || base.startTimestamp)) doc.basetimestamp = revision ? revision.timestamp : base.startTimestamp;
			if (this.target !== target) throw new Error('편집기가 닫혔습니다.');
			this.beforeOpen(doc);
			const number = section ? this.findSection(doc.content, section) : null;
			target.section = number === null ? null : String(number);
			target.enableVisualSectionEditing = number !== null;
			target.visibleSection = null;
			target.initialEditSummary = null; // set by the editor: the section's name
			this.syncedSection = number;
			let timer;
			await Promise.race([
				target.reloadSurface('visual', win.$.Deferred().resolve(data).promise()),
				new Promise((resolve, reject) => {
					timer = setTimeout(() => reject(new Error('편집기가 응답하지 않습니다.')), 60000);
				})
			]).finally(() => clearTimeout(timer));
		} finally {
			this.iframe.style.visibility = '';
			this.setBusy(null);
		}
	}

	/** doc: the wiki's answer (action=visualeditor) that is opened next */
	beforeOpen() {}

	/** The number of a section in the wiki's document (its data-mw-section-id), or null */
	findSection(html, section) {
		if (section.number === null) return null;
		const el = new DOMParser().parseFromString(html, 'text/html')
			.querySelector('section[data-mw-section-id="' + section.number + '"]');
		if (section.lead) return el ? section.number : null; // no heading to compare
		const heading = el && el.querySelector('h1, h2, h3, h4, h5, h6');
		return heading && Number(heading.tagName.slice(1)) === section.level ? section.number : null;
	}

	/** Calls onSettled a moment after the last change */
	followChanges() {
		this.surface().getModel().on('documentUpdate', () => {
			clearTimeout(this.settleTimer);
			this.settleTimer = setTimeout(() => {
				if (this.loaded && this.hasChanges()) this.options.onSettled();
			}, this.settleDelay());
		});
	}

	dropIcons() {
		if (this.icons) this.icons.destroy();
		this.icons = null;
	}

	setBusy(label) {
		this.status.hidden = !label;
		if (label) this.status.replaceChildren(WV.loading.bar(label));
	}

	// Grows with every change, also with undo
	historyLength() {
		return this.surface().getModel().getDocument().getCompleteHistoryLength();
	}

	/** Changes that syncedText does not have */
	hasChanges() {
		const surface = this.loaded && this.surface();
		if (!surface || this.historyLength() === this.syncedLength) return false;
		// All undone again
		return !(this.syncedText === this.loadedText && !surface.getModel().hasBeenModified());
	}

	/**
	 * The wikitext with the changes made since it was last shown or taken
	 * @param {{quiet: boolean}} [options] quiet: in the background: nothing is shown, and null
	 *   also when it is not the moment for it (being converted already, typed on meanwhile)
	 * @returns {Promise<string|null>} null: no changes. Rejects when the wiki could not convert it
	 */
	async takeText({ quiet = false } = {}) {
		if (!this.hasChanges() || (quiet && this.target.serializing)) return null;
		if (!quiet) this.setBusy('시각 편집기의 내용을 가져오는 중…');
		try {
			for (;;) {
				const target = this.target;
				// One that is still going on may be of an older state, and would be returned again
				if (target.serializing) await Promise.resolve(target.serializing).catch(() => {});
				if (!this.surface()) throw new Error('편집기가 닫혔습니다.');
				const length = this.historyLength();
				let text = this.loadedText;
				if (text === null || this.surface().getModel().hasBeenModified()) {
					// (VisualEditor shows the error itself and resolves with nothing)
					const data = await target.serialize(target.getDocToSave());
					if (!data || typeof data.content !== 'string') throw new Error('위키텍스트로 바꾸지 못했습니다.');
					text = data.content;
				}
				if (!this.surface()) throw new Error('편집기가 닫혔습니다.');
				if (length !== this.historyLength()) { // typed on in the meantime
					if (quiet) return null;
					continue;
				}
				this.syncedText = text;
				this.syncedLength = length;
				this.remember();
				this.setModified(false);
				return text;
			}
		} finally {
			if (!quiet) this.setBusy(null);
		}
	}

	/** Did the user go to this editor, or on to the source? (which of the two a reload opens) */
	setVisible(visible) {
		this.visible = visible;
		if (this.loaded) this.remember();
	}

	/** Looks for changes now, not only at the next turn of the poll */
	checkModified() {
		if (this.loaded) this.setModified(this.hasChanges());
	}

	/** While the text is being saved: nothing can be typed that would then be lost */
	setSaving(saving) {
		this.iframe.inert = saving;
		this.setBusy(saving ? '저장하는 중…' : null);
	}

	showSaveDialog() {
		return this.loaded && super.showSaveDialog();
	}

	/** Also gives up the changes VisualEditor keeps for a reload */
	destroy() {
		clearInterval(this.startTimer);
		clearTimeout(this.settleTimer);
		this.loaded = false;
		this.dropIcons();
		super.destroy();
		this.forget();
		if (this.starting) this.starting.reject(new Error('편집기가 닫혔습니다.'));
		this.starting = null;
	}
};
