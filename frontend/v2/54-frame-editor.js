// kowiki's own editors in an iframe (design §7.2): the 2017 wikitext editor
// (veaction=editsource) and the visual editor (veaction=edit). action=edit cannot
// be framed (X-Frame-Options: DENY); these can, and are same-origin, so
// WikiVault reads their state and hides the skin around them.
//
// MediaWiki does the saving inside the frame: its save dialog asks for the
// summary, and it handles edit conflicts, CAPTCHAs, abuse filters and the like.
// Unsaved changes stay in the frame: VisualEditor's own auto-save keeps them
// across a reload of WikiVault (same browser tab), so no IndexedDB draft is kept.
//
//   const frame = new WV.FrameEditor(container, { title, onDirty, onSaved, onClosed, onMode })
//   frame.open('source' | 'visual')   loads, or switches the open editor in place
//   frame.showSaveDialog()             MediaWiki's save dialog (Ctrl+S, 파일 → 저장)
//   frame.modified                     unsaved changes in the frame
//   frame.destroy()

WV.FrameEditor = class {
	constructor(container, options) {
		this.container = container;
		this.options = options;
		this.mode = null;
		this.modified = false;
		this.target = null;
		this.pollTimer = null;
		this.bound = new WeakSet(); // targets whose events are followed (the frame's target outlives a teardown)
		this.iframe = WV.h('iframe', { class: 'wv2-frame', title: '위키 편집기' });
		this.status = WV.h('div', { class: 'wv2-frame-status' }, '편집기를 불러오는 중…');
		this.container.append(this.status, this.iframe);
		this.iframe.addEventListener('load', () => this.onLoad());
	}

	url(mode) {
		return mw.util.getUrl(this.options.title, {
			veaction: mode === 'visual' ? 'edit' : 'editsource',
			useskin: 'vector-2022' // the CSS below hides this skin's header, menus and footer
		});
	}

	/** Loads an editor, or switches the open one between source and visual */
	open(mode) {
		const surface = this.surface();
		if (surface && this.mode !== mode && this.modified) {
			// Unsaved changes: VisualEditor converts the open document in place.
			// (VisualEditor itself sometimes fails here and says so in its own dialog;
			// the changes stay in the editor either way.)
			this.mode = mode;
			if (mode === 'visual') this.target.switchToVisualEditor();
			else this.target.switchToWikitextEditor();
			return;
		}
		if (surface && this.mode === mode) return; // already open in that mode
		// No unsaved changes (or no editor open): load the other editor afresh
		this.mode = mode;
		clearInterval(this.pollTimer); // the old page must not hand over its (dying) editor
		this.target = null;
		this.setModified(false);
		this.status.hidden = false;
		this.status.textContent = '편집기를 불러오는 중…';
		this.iframe.src = this.url(mode);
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
		this.waitForTarget(win);
	}

	// Hide the skin around the editor (Vector 2022, forced by useskin)
	injectStyles(doc) {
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
				this.target = target;
				if (this.bound.has(target)) return;
				this.bound.add(target);
				target.on('save', () => {
					this.setModified(false);
					if (this.options.onSaved) this.options.onSaved();
				});
				target.on('teardown', () => {
					// Closed (after a save, or with the editor's own close button):
					// the frame now shows the page, not an editor
					this.target = null;
					this.setModified(false);
					if (this.options.onClosed) this.options.onClosed();
				});
			}
			if (this.target) {
				const surface = this.surface();
				if (surface) {
					const mode = surface.getMode() === 'source' ? 'source' : 'visual';
					if (mode !== this.mode) {
						this.mode = mode;
						if (this.options.onMode) this.options.onMode(mode);
					}
					this.setModified(!!surface.getModel().hasBeenModified());
				}
			} else if (Date.now() - started > 30000) {
				clearInterval(this.pollTimer);
			}
		}, 700);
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

	// Page links in the frame's page view open as WikiVault tabs; other links in a
	// browser tab. Inside an open editor, links are not followed anyway.
	onFrameClick(e, doc) {
		if (doc.documentElement.classList.contains('ve-active')) return;
		const a = e.target.closest && e.target.closest('a[href]');
		if (!a || e.button !== 0 || a.getAttribute('href').startsWith('#')) return;
		e.preventDefault();
		const title = WV.wikiHtml.titleFromUrl(a.href, location.host);
		if (title !== null && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
			WV.tabs.open(WV.uri.wiki(WV.CONST.HOME_WIKI, title));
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
