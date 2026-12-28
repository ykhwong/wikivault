// kowiki's own editors in an iframe (design §7.2): the visual editor (veaction=edit,
// 54-visual-frame.js) and the tools for new topics and replies (55-new-topic.js,
// 55-reply.js). action=edit cannot be framed (X-Frame-Options: DENY); these can, and are
// same-origin, so WikiVault reads their state and hides the skin around them.
//
// MediaWiki does the saving inside the frame: its save dialog asks for the
// summary, and it handles CAPTCHAs, abuse filters and the like.
//
//   const frame = new WV.FrameEditor(container, { title, onDirty, onSaved, onClosed })
//   frame.open('source' | 'visual')    loads an editor
//   frame.showSaveDialog()             MediaWiki's save dialog (Ctrl+S, 파일 → 저장)
//   frame.modified                     unsaved changes in the frame
//   frame.destroy()

/**
 * Keeps the editors opened in WikiVault apart from the user's editing on the wiki itself.
 *
 * kowiki has one edit tab, which opens the editor used last. VisualEditor notes that one
 * whenever it starts (mw.libs.ve.setEditorPreference: the VEE cookie and, logged in, the
 * preference visualeditor-editor of the account), so 시각 편집 here would make it the
 * default of the wiki's own 편집, and a new topic here the source editor. In WikiVault's
 * frames nothing is noted. Only the frame's own copy of the function is replaced.
 */
WV.editorChoice = {
	MODULE: 'ext.visualEditor.desktopArticleTarget.init', // defines the function, before any editor starts

	/** Has the page of a window, loaded or still loading, leave the choice alone */
	guard(win) {
		// The wiki's queue for scripts that wait for a module: also works before its loader is there
		(win.RLQ = win.RLQ || []).push([this.MODULE, () => {
			win.mw.libs.ve.setEditorPreference = () => win.$.Deferred().resolve().promise();
		}]);
	},

	/**
	 * Loads a page with an editor in a frame. The guard has to be there before the editor
	 * starts, which may be long before the frame's load event.
	 */
	loadFrame(iframe, url) {
		const before = iframe.contentDocument;
		const stop = () => {
			clearInterval(timer);
			iframe.removeEventListener('load', check);
		};
		const check = () => {
			if (!iframe.isConnected) {
				stop();
				return;
			}
			const doc = iframe.contentDocument; // null: another site's, on the way through a login
			if (!doc || doc === before || doc.URL === 'about:blank') return;
			stop();
			this.guard(iframe.contentWindow);
		};
		// Right after the old page has gone the new one is there, before any script of it runs
		if (before) {
			iframe.contentWindow.addEventListener('pagehide', () => {
				const channel = new MessageChannel(); // not a timeout: those are slow in a background tab
				channel.port1.onmessage = () => {
					channel.port1.close();
					check();
				};
				channel.port2.postMessage(null);
			}, { once: true });
		}
		// In case that event does not come
		const timer = setInterval(check, 20);
		iframe.addEventListener('load', check);
		WV.backGuard.loadFrame(iframe, url);
	}
};

WV.FrameEditor = class {
	constructor(container, options) {
		this.container = container;
		this.options = options;
		this.modified = false;
		this.target = null;
		this.pollTimer = null;
		this.bound = new WeakSet(); // targets whose events are followed (the frame's target outlives a teardown)
		this.iframe = WV.h('iframe', { class: 'wv2-frame', title: '위키 편집기' });
		this.status = WV.h('div', { class: 'wv2-frame-status' }, WV.loading.bar('편집기를 불러오는 중…'));
		this.container.append(this.status, this.iframe);
		this.iframe.addEventListener('load', () => this.onLoad());
	}

	url(mode) {
		return mw.util.getUrl(this.options.title, {
			veaction: mode === 'visual' ? 'edit' : 'editsource',
			...WV.CONST.FRAME_PARAMS // the CSS below hides this skin's header, menus and footer
		});
	}

	open(mode) {
		clearInterval(this.pollTimer); // the old page must not hand over its (dying) editor
		this.target = null;
		this.setModified(false);
		this.status.hidden = false;
		this.status.replaceChildren(WV.loading.bar('편집기를 불러오는 중…'));
		WV.editorChoice.loadFrame(this.iframe, this.url(mode));
	}

	// The open editor's surface; null while the frame shows the page (not editing)
	surface() {
		try {
			if (!this.iframe.contentDocument.documentElement.classList.contains('ve-active')) return null;
			return (this.target && this.target.getSurface && this.target.getSurface()) || null;
		} catch (e) {
			return null;
		}
	}

	onLoad() {
		let win;
		let doc;
		try {
			win = this.iframe.contentWindow;
			doc = this.iframe.contentDocument;
		} catch (e) {
			return; // navigated to another site (a link in the frame)
		}
		if (!doc || !win || win.location.href === 'about:blank') return;
		this.status.hidden = true;
		this.target = null;
		this.injectStyles(doc);
		doc.addEventListener('keydown', (e) => {
			if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
				e.preventDefault();
				this.showSaveDialog();
			}
		}, true);
		doc.addEventListener('click', (e) => this.onFrameClick(e, doc), true);
		WV.editMenu.forFrame(this.iframe);
		this.waitForTarget(win);
	}

	// Hide the skin around the editor (Vector 2022, forced by FRAME_PARAMS)
	injectStyles(doc) {
		WV.special.hideFrameSkin(doc);
	}

	// Waits for VisualEditor to start in the frame, then follows its events
	waitForTarget(win) {
		clearInterval(this.pollTimer);
		const started = Date.now();
		this.pollTimer = setInterval(() => {
			if (!this.iframe.isConnected) {
				clearInterval(this.pollTimer);
				return;
			}
			const ve = win.ve;
			const target = ve && ve.init && ve.init.target;
			const active = win.document.documentElement.classList.contains('ve-active');
			if (target !== this.target && active && target && target.getSurface && target.getSurface()) {
				this.attach(target);
			}
			if (this.target) {
				const surface = this.surface();
				if (surface) this.setModified(this.hasChanges(surface));
			} else if (Date.now() - started > 30000) {
				clearInterval(this.pollTimer);
			}
		}, 700);
	}

	/** Follows the events of the frame's editor */
	attach(target) {
		this.target = target;
		if (this.bound.has(target)) return;
		this.bound.add(target);
		target.on('save', (data) => {
			this.setModified(false);
			if (this.options.onSaved) this.options.onSaved(data);
		});
		target.on('teardown', () => {
			// Closed (after a save, or with the editor's own close button):
			// the frame now shows the page, not an editor
			this.target = null;
			this.setModified(false);
			if (this.options.onClosed) this.options.onClosed();
		});
	}

	/** Unsaved changes in the open editor (55-new-topic.js adds the subject line) */
	hasChanges(surface) {
		return !!surface.getModel().hasBeenModified();
	}

	setModified(modified) {
		if (this.modified === modified) return;
		this.modified = modified;
		if (this.options.onDirty) this.options.onDirty(modified);
	}

	showSaveDialog() {
		if (this.target && this.surface()) {
			this.target.showSaveDialog();
			return true;
		}
		return false;
	}

	// Page, special page and diff links in the frame's page view open as WikiVault tabs; other links in a
	// browser tab. Inside an open editor, links are not followed anyway.
	onFrameClick(e, doc) {
		if (doc.documentElement.classList.contains('ve-active')) return;
		const a = e.target.closest && e.target.closest('a[href]');
		if (!a || e.button !== 0 || a.getAttribute('href').startsWith('#')) return;
		e.preventDefault();
		const uri = WV.wikiHtml.uriFromUrl(a.href, WV.CONST.HOME_WIKI);
		if (uri !== null && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
			WV.tabs.openLink(uri, a, false);
		} else {
			WV.openExternal(a.href);
		}
	}

	focus() {
		try {
			this.iframe.contentWindow.focus();
		} catch (e) { /* not loaded */ }
	}

	// Removing the frame (rather than navigating it away) skips its beforeunload
	// prompt: WikiVault has already asked before closing a modified tab.
	destroy() {
		clearInterval(this.pollTimer);
		this.target = null;
		this.iframe.remove();
		this.status.remove();
	}
};
