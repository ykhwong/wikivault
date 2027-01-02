// Source editor for wikitext (design §7.2): a textarea with the wiki's own WikiEditor
// toolbar (ext.wikiEditor: B, I, links, …, as in the wiki's edit form) and the wiki's
// CodeMirror 6 syntax highlighting (ext.CodeMirror + ext.CodeMirror.mode.mediawiki),
// which the toolbar's 구문 강조 button turns on and off. Highlighting starts off; the
// last choice is kept per browser (WV.settings.syntaxHighlight), never saved to the
// wiki's own preference (usecodemirror). Read-only and non-wikitext editors have no
// toolbar; read-only ones follow the setting.
//
//   const editor = await WV.SourceEditor.create(container, { text, readOnly, plain, lang, onChange })
//   editor.getValue() / setValue(text) / focus() / setWrap(bool) / destroy()
//   editor.getCursorLine() / goToLine(n) / onCursor(fn) (for the outline, 63-outline.js)
//   editor.getCursor() → { line, col, selected, lines } (for the status bar, 70-statusbar.js)
//   editor.addTool(el)   puts a button at the right end of the toolbar (54-edit-notices.js)
//   editor.onLayout(fn)  called when the text, the wrapping or the highlighting changed: what
//                        is drawn over the text must be placed again (54-section-icons.js)
// onChange(text) is called on every edit made by the user or the toolbar (not by setValue).
// Read-only editors can still be selected and copied (design: "복사는 가능하다").
// The cursor starts at the top of the text.

WV.SourceEditor = class {
	static loadCodeMirror() {
		if (!this.cmPromise) {
			this.cmPromise = Promise.resolve(mw.loader.using(['ext.CodeMirror', 'ext.CodeMirror.mode.mediawiki']))
				.then((req) => {
					const CodeMirror = req('ext.CodeMirror');
					const modeModule = req('ext.CodeMirror.mode.mediawiki');
					// The commands for the menu bar's 편집 (undo, search…); the editor works without them
					let commands = {};
					try {
						commands = req('ext.CodeMirror.lib');
					} catch (e) {
						console.warn('WikiVault v2: CodeMirror commands are unavailable', e);
					}
					const mediawiki = typeof modeModule === 'function' ? modeModule : modeModule.mediawiki;
					if (typeof CodeMirror !== 'function' || typeof mediawiki !== 'function') throw new Error('Unexpected CodeMirror modules');
					return { CodeMirror, mediawiki, commands };
				})
				.catch((e) => {
					console.warn('WikiVault v2: CodeMirror is unavailable, using a plain textarea', e);
					return null;
				});
		}
		return this.cmPromise;
	}

	// WikiEditor, and CodeMirror's WikiEditor flavour (its toggle button, search, preferences)
	static loadToolbar() {
		if (!this.toolbarPromise) {
			this.toolbarPromise = Promise.resolve(mw.loader.using(['ext.wikiEditor', 'ext.CodeMirror.WikiEditor']))
				.then((req) => {
					const CodeMirrorWikiEditor = req('ext.CodeMirror.WikiEditor');
					if (typeof mw.addWikiEditor !== 'function' || typeof CodeMirrorWikiEditor !== 'function') throw new Error('Unexpected WikiEditor modules');
					return { CodeMirrorWikiEditor };
				})
				.catch((e) => {
					console.warn('WikiVault v2: WikiEditor is unavailable, no toolbar', e);
					return null;
				});
		}
		return this.toolbarPromise;
	}

	static async create(container, options) {
		const editor = new WV.SourceEditor(container, options);
		await editor.init();
		return editor;
	}

	constructor(container, options) {
		this.container = container;
		this.options = options;
		this.settingValue = false;
		this.cm = null;          // CodeMirror, once highlighting was turned on (it may be off again)
		this.toolbar = null;     // { CodeMirrorWikiEditor } when the WikiEditor toolbar is shown
		this.lastValue = options.text || '';
		this.layoutListeners = [];
	}

	/** @returns {Function} stops calling fn */
	onLayout(fn) {
		this.layoutListeners.push(fn);
		return () => {
			this.layoutListeners = this.layoutListeners.filter((f) => f !== fn);
		};
	}

	layoutChanged() {
		this.layoutListeners.forEach((fn) => fn());
	}

	async init() {
		const o = this.options;
		this.wrapper = WV.h('div', { class: 'wv2-source-editor' });
		this.textarea = WV.h('textarea', {
			class: 'wv2-source-textarea',
			spellcheck: 'false',
			lang: o.lang || null,
			'aria-label': '원본 편집기'
		});
		this.textarea.value = this.lastValue;
		this.textarea.readOnly = !!o.readOnly;
		this.wrapper.appendChild(this.textarea);
		this.container.appendChild(this.wrapper);
		WV.editMenu.forSource(this);
		// Setting the value leaves the textarea's cursor at the end, and CodeMirror
		// starts from the textarea's selection: put it at the top
		this.textarea.setSelectionRange(0, 0);
		this.textarea.scrollTop = 0;
		this.setWrap(WV.settings.wordWrap);

		// Edits in the textarea (typing, and the toolbar, which changes the value
		// through jQuery.textSelection without an input event)
		const check = () => this.checkChanged();
		['input', 'keyup', 'cut', 'paste', 'drop'].forEach((name) => this.textarea.addEventListener(name, check));
		$(this.textarea).on('encapsulateSelection', check);
		// Edits in CodeMirror
		this.onCmInput = (update) => {
			if (this.cm && update.view === this.cm.view && update.docChanged) this.checkChanged();
		};
		mw.hook('ext.CodeMirror.input').add(this.onCmInput);
		// The toolbar's 구문 강조 button (CodeMirror's own, once CodeMirror exists)
		this.onCmToggle = (active, cm) => {
			if (!cm || cm !== this.cm) return;
			WV.settings.syntaxHighlight = active;
			if (!active) this.checkChanged();
			WV.events.emit('cursor');
			this.layoutChanged();
		};
		mw.hook('ext.CodeMirror.toggle').add(this.onCmToggle);
		this.offSettings = WV.events.on('settings', (key, value) => {
			if (key === 'wordWrap') this.setWrap(value);
		});

		// plain: not wikitext (JavaScript, CSS, JSON pages): no toolbar, no wikitext highlighting
		if (o.plain) return;
		if (!o.readOnly) {
			const toolbar = await WV.SourceEditor.loadToolbar();
			if (toolbar && this.wrapper.isConnected) {
				try {
					mw.addWikiEditor($(this.textarea));
					this.toolbar = toolbar;
					// CodeMirror's styles hide the toolbar's groups unless the editor is marked as
					// wikitext; CodeMirror sets this when it starts, which may be never here
					const ui = this.wrapper.querySelector('.wikiEditor-ui');
					if (ui) ui.classList.add('ext-codemirror-mediawiki');
				} catch (e) {
					console.warn('WikiVault v2: WikiEditor failed, no toolbar', e);
				}
			}
		}
		if (WV.settings.syntaxHighlight) await this.setHighlight(true);
		else if (this.toolbar) this.addHighlightButton();
	}

	// The 구문 강조 button while CodeMirror does not exist yet. It looks like CodeMirror's own
	// (same group, label and icon); CodeMirror replaces it with its own when it starts.
	addHighlightButton() {
		const msg = (key, fallback) => (mw.message(key).exists() ? mw.msg(key) : fallback);
		$(this.textarea).wikiEditor('addToToolbar', {
			section: 'main',
			groups: {
				codemirror: {
					tools: {
						CodeMirror: {
							type: 'element',
							element: () => {
								const button = new OO.ui.ToggleButtonWidget({
									label: msg('codemirror-toggle-label-short', '구문 강조'),
									title: msg('codemirror-toggle-label', '구문 강조'),
									icon: 'highlight',
									value: false,
									framed: false,
									classes: ['tool', 'cm-mw-toggle-wikieditor']
								});
								button.on('change', (on) => {
									if (on) this.setHighlight(true);
								});
								return button.$element;
							}
						}
					}
				}
			}
		});
	}

	/** Puts el at the right end of the toolbar, before its search icon; without a toolbar, on a line of its own */
	addTool(el) {
		const toolbar = this.wrapper.querySelector('.wikiEditor-ui-toolbar');
		if (toolbar) {
			const end = toolbar.querySelector(':scope > .section-secondary');
			(end || toolbar).prepend(el);
		} else {
			if (!this.toolLine) {
				this.toolLine = WV.h('div', { class: 'wv2-source-tools' });
				this.wrapper.prepend(this.toolLine);
			}
			this.toolLine.append(el);
		}
		this.layoutChanged();
	}

	/** Turns syntax highlighting (CodeMirror) on or off; the text and the cursor stay */
	async setHighlight(on) {
		if (!on) {
			if (this.cm && this.cm.isActive) this.cm.toggle(false);
			return;
		}
		if (this.cm) {
			if (!this.cm.isActive) this.cm.toggle(true);
			return;
		}
		const lib = await WV.SourceEditor.loadCodeMirror();
		if (!lib || this.cm || !this.wrapper.isConnected) return;
		const Editor = this.toolbar ? this.toolbar.CodeMirrorWikiEditor : lib.CodeMirror;
		try {
			const cm = new Editor(this.textarea, lib.mediawiki());
			// The choice is WikiVault's (WV.settings.syntaxHighlight), not the wiki's preference
			cm.setCodeMirrorPreference = () => {};
			this.cm = cm;
			this.commands = lib.commands;
			cm.initialize(); // fires ext.CodeMirror.toggle → onCmToggle saves the setting
		} catch (e) {
			console.warn('WikiVault v2: CodeMirror failed, using a plain textarea', e);
			this.cm = null;
		}
	}

	// The open CodeMirror view, null while highlighting is off
	view() {
		return this.cm && this.cm.isActive && this.cm.view ? this.cm.view : null;
	}

	// --- For the menu bar's 편집 (47-edit-bar.js): functions, false where one cannot be used now ---

	/** With highlighting off: WikiEditor's 찾아 바꾸기 dialog, which comes with its toolbar */
	searchActions() {
		const open = () => $(this.textarea).wikiEditor('openDialog', 'search-and-replace');
		const boxes = '#wikieditor-toolbar-replace-search, #wikieditor-toolbar-replace-replace';
		return {
			find: !!this.toolbar && open,
			replace: !!this.toolbar && (() => {
				open();
				WV.editMenu.focusReplace(document, boxes);
			})
		};
	}

	/** With highlighting on: CodeMirror's commands */
	commandActions() {
		const view = this.view();
		const c = this.commands;
		const writable = !this.options.readOnly;
		const search = !!c.openSearchPanel && (() => c.openSearchPanel(view));
		return {
			undo: writable && !!c.undo && c.undoDepth(view.state) > 0 && (() => c.undo(view)),
			redo: writable && !!c.redo && c.redoDepth(view.state) > 0 && (() => c.redo(view)),
			find: search,
			replace: writable && search && (() => {
				search();
				WV.editMenu.focusReplace(document, '.cm-panels input[name="cm-search"], .cm-panels input[name="replace"]');
			}),
			selectAll: !!c.selectAll && (() => c.selectAll(view))
		};
	}

	checkChanged() {
		const value = this.getValue();
		if (value === this.lastValue) return;
		this.lastValue = value;
		if (!this.settingValue) this.changed();
		this.layoutChanged();
	}

	changed() {
		if (this.options.onChange) this.options.onChange(this.lastValue);
	}

	getValue() {
		const view = this.view();
		return view ? view.state.doc.toString() : this.textarea.value;
	}

	setValue(text) {
		this.settingValue = true;
		try {
			const view = this.view();
			if (view) {
				view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
			} else {
				this.textarea.value = text;
			}
			this.lastValue = text;
		} finally {
			this.settingValue = false;
		}
		WV.events.emit('cursor'); // a programmatic change fires no DOM event for the status bar
		this.layoutChanged();
	}

	focus() {
		const view = this.view();
		if (view) view.focus();
		else this.textarea.focus();
	}

	/** Line of the cursor, counted from 1 (for the outline, 63-outline.js) */
	getCursorLine() {
		const view = this.view();
		if (view) {
			const state = view.state;
			return state.doc.lineAt(state.selection.main.head).number;
		}
		return this.textarea.value.slice(0, this.textarea.selectionStart).split('\n').length;
	}

	/**
	 * Cursor for the status bar (70-statusbar.js), like VS Code's "Ln 12, Col 5 (3 selected)":
	 * line and col counted from 1, selected = characters in the selection(s), lines = total lines.
	 */
	getCursor() {
		const view = this.view();
		if (view) {
			const state = view.state;
			const head = state.selection.main.head;
			const line = state.doc.lineAt(head);
			const selected = state.selection.ranges.reduce((sum, r) => sum + (r.to - r.from), 0);
			return { line: line.number, col: head - line.from + 1, selected, lines: state.doc.lines };
		}
		const ta = this.textarea;
		const head = ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd;
		const before = ta.value.slice(0, head);
		const lineStart = before.lastIndexOf('\n') + 1;
		return {
			line: before.split('\n').length,
			col: head - lineStart + 1,
			selected: ta.selectionEnd - ta.selectionStart,
			lines: ta.value.split('\n').length
		};
	}

	/**
	 * Calls fn whenever the cursor may have moved (keys, clicks, focus).
	 * @returns {Function} stops calling it
	 */
	onCursor(fn) {
		const events = ['keyup', 'mouseup', 'focusin'];
		events.forEach((name) => this.wrapper.addEventListener(name, fn));
		return () => events.forEach((name) => this.wrapper.removeEventListener(name, fn));
	}

	/** Puts the cursor at the start of a line (from 1) and scrolls it to the top */
	goToLine(line) {
		const view = this.view();
		if (view) {
			const doc = view.state.doc;
			const pos = doc.line(Math.max(1, Math.min(line, doc.lines))).from;
			const EditorView = view.constructor;
			view.dispatch({
				selection: { anchor: pos },
				effects: typeof EditorView.scrollIntoView === 'function' ? EditorView.scrollIntoView(pos, { y: 'start', yMargin: 8 }) : undefined,
				scrollIntoView: typeof EditorView.scrollIntoView !== 'function'
			});
			view.focus();
			WV.events.emit('cursor'); // a programmatic move fires no DOM event for the status bar
			return;
		}
		const ta = this.textarea;
		const lines = ta.value.split('\n');
		const n = Math.max(1, Math.min(line, lines.length));
		const pos = lines.slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0);
		ta.focus();
		ta.setSelectionRange(pos, pos);
		// Approximate without wrapping: line height times the line number
		const lineHeight = parseFloat(getComputedStyle(ta).lineHeight) || 18;
		ta.scrollTop = Math.max(0, (n - 1) * lineHeight - 8);
		WV.events.emit('cursor');
	}

	// Line wrapping follows 보기 → 자동 줄 바꿈. CodeMirror measures lines from the
	// DOM, so a CSS switch plus a re-measure is enough.
	setWrap(wrap) {
		this.wrapper.classList.toggle('wv2-wrap', !!wrap);
		this.wrapper.classList.toggle('wv2-nowrap', !wrap);
		const view = this.view();
		if (view) view.requestMeasure();
		this.layoutChanged();
	}

	destroy() {
		if (this.offSettings) this.offSettings();
		mw.hook('ext.CodeMirror.input').remove(this.onCmInput);
		mw.hook('ext.CodeMirror.toggle').remove(this.onCmToggle);
		if (this.cm) {
			try {
				this.cm.destroy();
			} catch (e) {
				console.warn('WikiVault v2: CodeMirror destroy failed', e);
			}
		}
		this.wrapper.remove();
	}
};
