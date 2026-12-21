// Source editor for wikitext (design §7.2): the wiki's own CodeMirror 6
// (ext.CodeMirror + ext.CodeMirror.mode.mediawiki, as in the wiki's edit form),
// or a plain textarea when that cannot be loaded.
//
//   const editor = await WV.SourceEditor.create(container, { text, readOnly, plain, lang, onChange })
//   editor.getValue() / setValue(text) / focus() / setWrap(bool) / destroy()
//   editor.getCursorLine() / goToLine(n) / onCursor(fn) (for the outline, 63-outline.js)
//   editor.getCursor() → { line, col, selected, lines } (for the status bar, 70-statusbar.js)
// onChange(text) is called on every edit made by the user (not by setValue).
// Read-only editors can still be selected and copied (design: "복사는 가능하다").

WV.SourceEditor = class {
	static loadCodeMirror() {
		if (!this.cmPromise) {
			this.cmPromise = Promise.resolve(mw.loader.using(['ext.CodeMirror', 'ext.CodeMirror.mode.mediawiki']))
				.then((req) => {
					const CodeMirror = req('ext.CodeMirror');
					const modeModule = req('ext.CodeMirror.mode.mediawiki');
					const mediawiki = typeof modeModule === 'function' ? modeModule : modeModule.mediawiki;
					if (typeof CodeMirror !== 'function' || typeof mediawiki !== 'function') throw new Error('Unexpected CodeMirror modules');
					return { CodeMirror, mediawiki };
				})
				.catch((e) => {
					console.warn('WikiVault v2: CodeMirror is unavailable, using a plain textarea', e);
					return null;
				});
		}
		return this.cmPromise;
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
		this.cm = null;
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
		this.textarea.value = o.text || '';
		this.textarea.readOnly = !!o.readOnly;
		this.wrapper.appendChild(this.textarea);
		this.container.appendChild(this.wrapper);
		this.setWrap(WV.settings.wordWrap);

		// plain: not wikitext (JavaScript, CSS, JSON pages): no wikitext highlighting
		const lib = o.plain ? null : await WV.SourceEditor.loadCodeMirror();
		if (lib && this.wrapper.isConnected) {
			try {
				this.cm = new lib.CodeMirror(this.textarea, lib.mediawiki());
				this.cm.initialize();
				this.onCmInput = (update) => {
					if (update.view === this.cm.view && update.docChanged && !this.settingValue) this.changed();
				};
				mw.hook('ext.CodeMirror.input').add(this.onCmInput);
			} catch (e) {
				console.warn('WikiVault v2: CodeMirror failed, using a plain textarea', e);
				this.cm = null;
			}
		}
		if (!this.cm) {
			this.textarea.addEventListener('input', () => this.changed());
		}
		this.offSettings = WV.events.on('settings', (key, value) => {
			if (key === 'wordWrap') this.setWrap(value);
		});
	}

	changed() {
		if (this.options.onChange) this.options.onChange(this.getValue());
	}

	getValue() {
		return this.cm ? this.cm.view.state.doc.toString() : this.textarea.value;
	}

	setValue(text) {
		this.settingValue = true;
		try {
			if (this.cm) {
				const view = this.cm.view;
				view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
			} else {
				this.textarea.value = text;
			}
		} finally {
			this.settingValue = false;
		}
		WV.events.emit('cursor'); // a programmatic change fires no DOM event for the status bar
	}

	focus() {
		if (this.cm) this.cm.view.focus();
		else this.textarea.focus();
	}

	/** Line of the cursor, counted from 1 (for the outline, 63-outline.js) */
	getCursorLine() {
		if (this.cm) {
			const state = this.cm.view.state;
			return state.doc.lineAt(state.selection.main.head).number;
		}
		return this.textarea.value.slice(0, this.textarea.selectionStart).split('\n').length;
	}

	/**
	 * Cursor for the status bar (70-statusbar.js), like VS Code's "Ln 12, Col 5 (3 selected)":
	 * line and col counted from 1, selected = characters in the selection(s), lines = total lines.
	 */
	getCursor() {
		if (this.cm) {
			const state = this.cm.view.state;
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
		if (this.cm) {
			const view = this.cm.view;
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
		if (this.cm) this.cm.view.requestMeasure();
	}

	destroy() {
		if (this.offSettings) this.offSettings();
		if (this.onCmInput) mw.hook('ext.CodeMirror.input').remove(this.onCmInput);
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
