// 편집 in the menu bar (80-shell.js): the entries work on the same targets as the context
// menu (46-context-menu.js), and on the editor or text of the open tab when no text has
// the focus. Each editor's own commands and search boxes are used:
//   a text box      the browser's history; search: WikiEditor's 찾아 바꾸기 dialog
//   CodeMirror      its history and search panel      (53-source-editor.js)
//   VisualEditor    its history and search bar        (visualActions)
//   a text to read  모두 선택 only: a page cannot open the browser's search (Ctrl+F)

Object.assign(WV.editMenu, {
	held: null,    // the target of the text with the focus or the selection
	heldTab: null, // the target of the open tab

	/**
	 * A press on the menu bar takes the focus out of the text, so the targets are looked up
	 * just before (Enter on a title comes as a click without a press: detail 0).
	 */
	forMenuBar(menubar) {
		const hold = () => {
			if (menubar.openIndex === -1 && !menubar.sheet) this.hold();
		};
		[menubar.element, menubar.sheetTitle].forEach((el) => {
			el.addEventListener('mousedown', hold, true);
			el.addEventListener('click', (e) => {
				if (e.detail === 0) hold();
			}, true);
		});
		this.listenForReplace(document);
		this.listenForSelectAll();
	},

	hold() {
		this.held = this.current();
		this.heldTab = this.tabTarget();
	},

	/** The menu bar's entry for 'cut', 'copy' or 'paste' */
	menuBarEntry(name, label, shortcut) {
		return {
			label,
			shortcut,
			enabled: () => !!(this.held && this.held[name]),
			run: () => this[name](this.held)
		};
	},

	/** The menu bar's entry for one of a target's actions */
	menuBarAction(name, label, shortcut) {
		const menu = this;
		return {
			label,
			shortcut,
			get tooltip() {
				if (menu.holder(name) || (name !== 'find' && name !== 'replace')) return null;
				return name === 'find' ? '여기서는 Ctrl+F를 눌러 브라우저의 찾기를 쓰세요' : '원본 편집기나 시각 편집기에서 쓸 수 있습니다';
			},
			enabled: () => !!this.holder(name),
			run: () => this.act(this.holder(name), name)
		};
	},

	/** The target an action works on; null: it cannot be used now */
	holder(name) {
		const can = (target) => !!(target && target.actions && target.actions[name]);
		if (can(this.held)) return this.held;
		// 찾기 with the focus in some other box (the search box on top…) is for the tab
		if (this.held && name !== 'find' && name !== 'replace') return null;
		return name !== 'clear' && can(this.heldTab) ? this.heldTab : null;
	},

	async act(target, name) {
		const away = target.rich && target.doc.defaultView.frameElement !== document.activeElement;
		target.focus();
		// VisualEditor takes the text up again a moment after the focus is back
		if (away) await new Promise((resolve) => setTimeout(resolve, 100));
		if (target.doc.defaultView) target.actions[name]();
	},

	/** The target of the text with the focus, else of the selected text; null: neither */
	current() {
		const inDocument = (doc) => {
			const active = doc.activeElement;
			if (active && active.tagName === 'IFRAME' && active.getClientRects().length) {
				const inner = this.frameDocument(active);
				return inner && inDocument(inner);
			}
			const target = active && this.targetAt(active);
			if (target && (target.copy || target.paste)) return target;
			const selection = doc.getSelection();
			const node = selection && !selection.isCollapsed && selection.anchorNode;
			return node ? this.targetAt(node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement) : null;
		};
		return inDocument(document);
	},

	/** The target of what the open tab shows: an editor, else a text to read */
	tabTarget() {
		const tab = WV.tabs.active();
		if (!tab || !tab.panelEl) return null;
		const shown = (root, selector) => Array.from(root.querySelectorAll(selector)).find((el) => el.getClientRects().length);
		const editor = shown(tab.panelEl, '.wv2-source-editor');
		if (editor) return this.targetAt(shown(editor, '.cm-content, .wv2-source-textarea'));
		const text = shown(tab.panelEl, WV.CONST.READABLE);
		const frame = shown(tab.panelEl, 'iframe');
		// (a frame inside a text is the box for a reply; a text beside a frame, its preview)
		if (!frame || (text && text.contains(frame))) return this.targetAt(text);
		const doc = this.frameDocument(frame);
		return doc && this.targetAt(shown(doc, '.ve-ce-surface') || shown(doc, '.mw-body'));
	},

	/** null for another site's page */
	frameDocument(iframe) {
		try {
			return iframe.contentDocument;
		} catch (e) {
			return null;
		}
	},

	targetAt(at) {
		if (!at || !at.getClientRects().length) return null; // in a tab in the background
		for (let node = at; node; node = node.parentNode) {
			const resolve = this.resolvers.get(node);
			const target = resolve && resolve(at);
			if (target) return target;
		}
		return null;
	},

	/** @param {Element} surfaceEl VisualEditor's .ve-ui-surface */
	visualActions(iframe, surfaceEl, selected) {
		const win = iframe.contentWindow;
		const ve = win.ve;
		const target = ve && ve.init && ve.init.target;
		const surface = target && (target.surfaces || []).find((s) => s.$element[0] === surfaceEl);
		if (!surface) return {};
		const model = surface.getModel();
		const view = surface.getView();
		const command = (name) => () => {
			if (!view.isFocused()) view.focus();
			surface.executeCommand(name);
		};
		const find = (replace) => () => {
			command('findAndReplace')();
			if (replace) this.focusReplace(win.document, '.ve-ui-findAndReplaceDialog input[type="text"]');
		};
		// Not in the boxes for replies and new topics
		const searchable = !!surface.commandRegistry.lookup('findAndReplace');
		return {
			undo: model.canUndo() && command('undo'),
			redo: model.canRedo() && command('redo'),
			// As VisualEditor's own cut does it: right for tables, templates… too
			clear: selected && (() => ve.ce.keyDownHandlerFactory.executeHandlersForKey(
				win.OO.ui.Keys.BACKSPACE, model.getSelection().getName(), view, win.$.Event('cut'))),
			find: searchable && find(false),
			replace: searchable && find(true),
			selectAll: command('selectAll')
		};
	},

	/**
	 * 바꾸기 opens the same boxes as 찾기. With the text to find filled in (the selection),
	 * the next thing to type is the replacement.
	 * @param {string} selector finds the box to search and the one to replace, in this order
	 */
	async focusReplace(doc, selector) {
		for (let i = 0; i < 40; i++) {
			const [find, replace] = Array.from(doc.querySelectorAll(selector)).filter((el) => el.getClientRects().length);
			if (replace && doc.activeElement === find) {
				if (find.value) replace.select();
				return;
			}
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	},

	/**
	 * Ctrl+A outside the text boxes and editors: the text of the open tab. The browser would
	 * take every text of the document, also the wiki's page behind the UI. Never the contents
	 * of an editor that does not have the focus: the next key would replace them.
	 */
	listenForSelectAll() {
		document.addEventListener('keydown', (e) => {
			if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.defaultPrevented || WV.app.root.hidden) return;
			// With the Korean keyboard on, key may be a Hangul letter
			if (/^[a-z]$/i.test(e.key) ? e.key.toLowerCase() !== 'a' : e.code !== 'KeyA') return;
			const NO_TEXT = '[type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"]';
			if (e.target.isContentEditable || e.target.matches('textarea, input:not(' + NO_TEXT + ')')) return;
			e.preventDefault();
			if (WV.dialog.isOpen()) return;
			const target = this.current() || this.tabTarget();
			// (focusForCopy: printed text of the terminal is selected)
			if (target && (target.paste === undefined || target.focusForCopy)) this.act(target, 'selectAll');
		});
	},

	/** Ctrl+H, which no editor has (the browser would open its history); the other keys work by themselves */
	listenForReplace(doc) {
		doc.addEventListener('keydown', (e) => {
			if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.code !== 'KeyH' || WV.app.root.hidden) return;
			if (/Mac/.test(navigator.platform)) return; // deletes a character there
			if (WV.dialog.isOpen()) return;
			this.hold();
			const target = this.holder('replace');
			if (!target) return;
			e.preventDefault();
			this.act(target, 'replace');
		});
	}
});
