// WikiVault's own context menu where text is read or written (the browser's is off
// everywhere, 45-browser-guards.js): right click, the menu key, a long press on Android.
// iOS sends no 'contextmenu' event and keeps its own selection bubble.
//
//   WV.editMenu.init(root)          every text box of the UI (search, dialogs, popups…):
//                                   잘라내기, 복사, 붙여넣기; every text to read (WV.CONST.READABLE): 복사
//   WV.editMenu.forSource(editor)   CodeMirror                 (53-source-editor.js)
//   WV.editMenu.forTerminal(term)                              (67-terminal.js)
//   WV.editMenu.forFrame(iframe)    the wiki's editors and pages in frames
//                                   (54-frame-editor.js, 56-special.js)
//   WV.editMenu.openEntries(entries, e)   a menu of other actions: the tabs' (50-tabs.js),
//                                   the explorer's (65-explorer.js)
// The menu bar's 편집 works on the same targets: 47-edit-bar.js.
// On a link in a text to read: open it in a new tab, copy its address.
//
// The entries do what Ctrl+X/C/V do: the editors get the browser's own cut and copy
// events, and a paste event with the clipboard's contents. So the menu never takes the
// focus (nor the selection) away from the text; its keys are read from the document.
//
// A target is what the menu works on:
//   doc     its document (a frame's own for kowiki's editors)
//   focus() puts the focus back into the text (a text to read: the selection)
//   focusForCopy()  the same for copying, where that differs (the terminal)
//   field   its <input> or <textarea>, if it is one
//   rich    pasted HTML is of use too (VisualEditor)
//   remove() deletes the selected text, where the browser's cut command does nothing
//            (CodeMirror, in browsers with the EditContext API)
//   link    { url, uri }: the link there; uri null: it opens in the browser
//   cut, copy, paste   may be used now; undefined: not in the menu
//   actions { undo, redo, clear, find, replace, selectAll }: functions for the menu bar's
//            편집; one that is missing or false cannot be used now

WV.editMenu = {
	popup: null,
	stop: null,     // removes the listeners of the open menu
	lastCopy: null, // what a kowiki editor put on the clipboard last, see remember()
	resolvers: new WeakMap(), // element or document → its resolve(), see attach()

	/** Called once, when the UI is built */
	init(root) {
		// The document: some dialogs of the wiki's toolbar lie outside root
		this.attach(document, (at) => {
			if (root.hidden) return null;
			const field = this.fieldTarget(at);
			if (field) return field;
			const text = at.closest(WV.CONST.READABLE);
			if (!text || at.closest('input, textarea, select')) return null;
			return this.readTarget(at, text);
		});
	},

	/** resolve(element) → target, or null: no menu there, or that of an element around it */
	attach(node, resolve) {
		this.resolvers.set(node, resolve);
		node.addEventListener('contextmenu', (e) => {
			// After the mouse button's own work: VisualEditor selects a template in a timeout
			setTimeout(() => {
				if (e.wv2Menu) return; // opened by an element inside
				// (and draws the marks of the selection, which were clicked, again)
				const at = e.target.isConnected ? e.target : e.target.ownerDocument.elementFromPoint(e.clientX, e.clientY);
				const target = at && at.closest && resolve(at);
				if (!target) return;
				e.wv2Menu = true;
				this.open(target, e);
			});
		});
	},

	readTarget(at, text) {
		const doc = at.ownerDocument;
		return {
			doc,
			focus: this.selectionKeeper(doc),
			link: this.linkAt(at),
			copy: this.hasSelection(text),
			actions: { selectAll: () => this.selectContents(text) }
		};
	},

	/** @returns {function()} selects again what is selected now, if a click in a menu has undone it */
	selectionKeeper(doc) {
		const selection = doc.getSelection();
		const range = selection && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
		return () => {
			if (!range || !selection.isCollapsed) return;
			selection.removeAllRanges();
			selection.addRange(range);
		};
	},

	selectContents(el) {
		el.ownerDocument.defaultView.focus();
		el.ownerDocument.getSelection().selectAllChildren(el);
	},

	/** The link at an element; null also for sections of the same page and buttons drawn as links */
	linkAt(at) {
		const a = at.closest('a[href]');
		const href = a && a.getAttribute('href');
		if (!href || href.startsWith('#') || !/^https?:$/.test(a.protocol)) return null;
		const wiki = Object.keys(WV.CONST.WIKIS).find((w) => WV.CONST.WIKIS[w].host === a.host);
		return { el: a, url: a.href, uri: a.dataset.wv2Uri || (wiki ? WV.wikiHtml.uriFromUrl(a.href, wiki) : null) };
	},

	forSource(editor) {
		this.attach(editor.wrapper, (at) => {
			const field = this.fieldTarget(at); // the textarea, or a box of CodeMirror's search
			if (field && field.field === editor.textarea) Object.assign(field.actions, editor.searchActions());
			if (field) return field;
			const view = editor.view();
			if (!view || !view.scrollDOM.contains(at)) return null; // the toolbar
			const selected = editor.getCursor().selected > 0;
			const writable = !editor.options.readOnly;
			const remove = () => view.dispatch(view.state.replaceSelection(''), { userEvent: 'delete.cut', scrollIntoView: true });
			return {
				doc: document,
				focus: () => view.focus(),
				remove,
				actions: Object.assign(editor.commandActions(), { clear: selected && writable && remove }),
				cut: selected && writable,
				copy: selected,
				paste: writable
			};
		});
	},

	/** Called for every page the frame loads (same origin) */
	forFrame(iframe) {
		const doc = iframe.contentDocument;
		const focus = () => {
			if (document.activeElement !== iframe) iframe.contentWindow.focus();
		};
		this.remember(doc);
		this.listenForReplace(doc);
		this.attach(doc, (at) => {
			const field = this.fieldTarget(at);
			if (field) return field;
			// VisualEditor's text, or the marks over a selected template or picture (a layer beside it)
			const text = at.closest('.ve-ce-surface, .ve-ce-surface-highlights');
			if (text) {
				const surface = text.closest('.ve-ui-surface') || text;
				const selected = this.hasSelection(surface);
				const active = doc.activeElement;
				return {
					doc,
					rich: true,
					focus: () => {
						focus();
						// VisualEditor lets go of the text when the focus leaves the frame
						if (surface.contains(active) && doc.activeElement !== active) active.focus({ preventScroll: true });
					},
					cut: selected,
					copy: selected,
					paste: true,
					actions: this.visualActions(iframe, surface, selected)
				};
			}
			// The page: not while it is being edited, nor the editors' own buttons and dialogs
			if (doc.documentElement.classList.contains('ve-active') || !at.closest('.mw-body')) return null;
			if (at.closest('input, select, .oo-ui-window, .ext-discussiontools-ui-newTopic, .ext-discussiontools-ui-replyWidget')) return null;
			const target = this.readTarget(at, doc.body);
			target.actions.selectAll = () => this.selectContents(at.closest('.mw-body'));
			const select = target.focus;
			target.focus = () => {
				focus();
				select();
			};
			return target;
		});
	},

	forTerminal(term) {
		this.attach(term.element, () => {
			const target = this.fieldTarget(term.input);
			// While a command runs there is no line to type in
			if (term.line.hidden) target.cut = target.paste = false;
			// Printed text: may be copied only
			if (this.hasSelection(term.output)) {
				target.cut = false;
				target.copy = true;
				target.focusForCopy = this.selectionKeeper(document);
				target.actions = { selectAll: () => this.selectContents(term.output) };
			}
			return target;
		});
	},

	fieldTarget(at) {
		const field = at.closest('input, textarea');
		if (!field || typeof field.selectionStart !== 'number') return null; // a checkbox, a button…
		const selected = field.selectionStart !== field.selectionEnd;
		const writable = !field.readOnly && !field.disabled;
		const doc = field.ownerDocument;
		const command = (name) => () => doc.execCommand(name);
		return {
			doc,
			field,
			focus: () => field.focus({ preventScroll: true }),
			actions: {
				// The browser's own history, the one of Ctrl+Z
				undo: writable && doc.queryCommandEnabled('undo') && command('undo'),
				redo: writable && doc.queryCommandEnabled('redo') && command('redo'),
				clear: selected && writable && command('delete'),
				selectAll: field.value !== '' && (() => field.select())
			},
			cut: selected && writable,
			copy: selected,
			paste: writable
		};
	},

	/** Is any text of el selected? (Not the text of an input: that has its own selection) */
	hasSelection(el) {
		const selection = el.ownerDocument.getSelection();
		return !!selection && selection.rangeCount > 0 && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(el);
	},

	// --- The menu ---

	open(target, e) {
		const command = (name, label, shortcut) => (target[name] === undefined ? null
			: this.entry(label, shortcut, target[name], () => this[name](target)));
		const link = target.link;
		this.show([link ? [
			this.entry(link.uri ? '새 탭에서 열기' : '새 브라우저 탭에서 열기', null, true, () => {
				if (link.uri) {
					WV.missingPage.remember(link.uri, link.el); // as a click does (52-missing-page.js)
					WV.redirects.open(link.uri);
				} else WV.openExternal(link.url);
			}),
			this.entry('링크 주소 복사', null, true, () => WV.copyText(link.url)),
			WV.h('div', { class: 'wv2-menu-separator', role: 'separator' })
		] : null,
		command('cut', '잘라내기', 'Ctrl+X'), command('copy', '복사', 'Ctrl+C'), command('paste', '붙여넣기', 'Ctrl+V')], target.doc, e);
	},

	/**
	 * A menu of actions that have nothing to do with a text, at the pointer
	 * @param {(Object|null)[]} entries [{ label, enabled?: bool (default true), run() }]; null: a separator
	 * @param {MouseEvent|{clientX, clientY}} e the contextmenu event (of this document, not of a frame's), or a place
	 */
	openEntries(entries, e) {
		this.show(entries.map((item) => (item
			? this.entry(item.label, null, item.enabled !== false, item.run)
			: WV.h('div', { class: 'wv2-menu-separator', role: 'separator' }))), document, e);
	},

	entry(label, shortcut, enabled, run) {
		return WV.h('button', {
			type: 'button',
			class: 'wv2-menu-entry',
			role: 'menuitem',
			tabindex: '-1',
			disabled: !enabled,
			onclick: () => {
				this.close();
				run();
			}
		},
		WV.h('span', { class: 'wv2-menu-check' }),
		WV.h('span', { class: 'wv2-menu-label' }, label),
		shortcut ? WV.h('span', { class: 'wv2-menu-shortcut' }, shortcut) : null);
	},

	/** doc: the document e comes from */
	show(children, doc, e) {
		this.close();
		const popup = this.popup = WV.h('div', {
			class: 'wv2-menu wv2-context-menu',
			role: 'menu'
		}, children);
		WV.app.root.appendChild(popup);
		this.place(popup, doc, e);
		this.listen(popup, doc);
	},

	place(popup, doc, e) {
		let x = e.clientX;
		let y = e.clientY;
		const frame = doc.defaultView.frameElement;
		if (frame && doc !== document) {
			const rect = frame.getBoundingClientRect();
			x += rect.left;
			y += rect.top;
		}
		const width = popup.offsetWidth;
		const height = popup.offsetHeight;
		let top = y + height > window.innerHeight - 4 ? y - height : y;
		if (e.pointerType === 'touch') {
			// Clear of the finger and of the selection's handles, which hang under the text
			top = y - height - 24;
			if (top < 4) top = y + 40;
		}
		popup.style.left = Math.max(4, Math.min(x, window.innerWidth - width - 4)) + 'px';
		popup.style.top = Math.max(4, Math.min(top, window.innerHeight - height - 4)) + 'px';
	},

	/** Closes on a click elsewhere, the wheel, Esc, typing, or when the window loses the focus */
	listen(popup, doc) {
		const outside = (e) => {
			if (!popup.contains(e.target)) this.close();
		};
		const press = (e) => {
			if (!popup.contains(e.target)) return;
			e.preventDefault();  // the text keeps the focus and the selection
			e.stopPropagation(); // no click outside for the popup whose text box this menu is for
		};
		const key = (e) => this.onKey(e, popup);
		const close = () => this.close();
		// On the windows: before the listeners other popups have on the document
		const win = doc.defaultView;
		const wins = win === window ? [window] : [window, win];
		wins.forEach((w) => {
			w.addEventListener('pointerdown', outside, true);
			w.addEventListener('wheel', outside, { capture: true, passive: true });
			w.addEventListener('mousedown', press, true);
			w.addEventListener('keydown', key, true);
		});
		win.addEventListener('blur', close);
		win.addEventListener('pagehide', close);
		this.stop = () => {
			wins.forEach((w) => {
				w.removeEventListener('pointerdown', outside, true);
				w.removeEventListener('wheel', outside, true);
				w.removeEventListener('mousedown', press, true);
				w.removeEventListener('keydown', key, true);
			});
			win.removeEventListener('blur', close);
			win.removeEventListener('pagehide', close);
		};
	},

	onKey(e, popup) {
		if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
		const entries = Array.from(popup.querySelectorAll('.wv2-menu-entry:not(:disabled)'));
		const current = entries.findIndex((el) => el.classList.contains('wv2-current'));
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			const step = e.key === 'ArrowDown' ? 1 : -1;
			const next = current === -1 ? (step > 0 ? 0 : entries.length - 1) : (current + step + entries.length) % entries.length;
			entries.forEach((el, i) => el.classList.toggle('wv2-current', i === next));
		} else if (e.key === 'Enter' && current !== -1) {
			entries[current].click();
		} else {
			this.close();
			if (e.key !== 'Escape' && e.key !== 'Enter') return; // typing goes on in the text
		}
		e.preventDefault();
		e.stopPropagation();
	},

	close() {
		if (!this.popup) return;
		this.popup.remove();
		this.popup = null;
		this.stop();
	},

	// --- The entries ---

	cut(target) {
		target.focus();
		const done = target.doc.execCommand(target.remove ? 'copy' : 'cut');
		if (done && target.remove) target.remove();
		if (!done) WV.notify('잘라내지 못했습니다. Ctrl+X를 눌러 주세요.', { type: 'error', tag: 'wv2-copy' });
	},

	copy(target) {
		(target.focusForCopy || target.focus)();
		if (!target.doc.execCommand('copy')) WV.notify('복사하지 못했습니다. Ctrl+C를 눌러 주세요.', { type: 'error', tag: 'wv2-copy' });
	},

	async paste(target) {
		let data; // { type: value }
		// VisualEditor takes the text up again a moment after the focus is back (from the
		// menu bar), with the selection it had
		const away = target.rich && target.doc.defaultView.frameElement !== document.activeElement;
		target.focus();
		try {
			data = await this.readClipboard(target.rich);
		} catch (e) {
			console.warn('WikiVault v2: clipboard not read', e);
			WV.notify('브라우저가 클립보드 읽기를 허용하지 않았습니다. 주소창의 사이트 권한에서 클립보드를 허용하거나 Ctrl+V를 눌러 주세요.', { type: 'error', tag: 'wv2-copy' });
			return;
		}
		if (!Object.values(data).some(Boolean)) return; // empty, or only a picture
		if (away) await new Promise((resolve) => setTimeout(resolve, 100));
		const win = target.doc.defaultView;
		if (!win || (target.field && !target.field.isConnected)) return; // closed meanwhile
		target.focus();
		const transfer = new win.DataTransfer();
		Object.keys(data).forEach((type) => transfer.setData(type, data[type]));
		const at = target.field || target.doc.activeElement;
		// CodeMirror inserts the text itself (and cancels the event)
		if (!at.dispatchEvent(new win.ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))) return;
		// The rest is what the browser does after a real paste event. VisualEditor has moved
		// the focus to a hidden box for that, and takes the contents over from there.
		const html = target.rich && data['text/html'];
		if (html && win.ve) {
			// Never raw: inserted HTML could run scripts (event handlers of pictures…)
			target.doc.execCommand('insertHTML', false, win.ve.sanitizeHtmlToDocument(html).body.innerHTML);
			return;
		}
		let text = data['text/plain'] || '';
		if (target.field && target.field.tagName === 'INPUT') text = text.replace(/\n+$/, '').replace(/\n+/g, ' ');
		if (text) target.doc.execCommand('insertText', false, text);
	},

	/** @returns {Promise<Object>} type → value; throws when the browser or the user refuses */
	async readClipboard(rich) {
		const clean = (text) => text.replace(/\r\n?/g, '\n');
		if (!rich || !navigator.clipboard.read) return { 'text/plain': clean(await navigator.clipboard.readText()) };
		const data = {};
		// unsanitized: as in a real paste event; VisualEditor cleans the HTML itself
		const items = await navigator.clipboard.read({ unsanitized: ['text/html'] });
		for (const type of ['text/plain', 'text/html']) {
			const item = items.find((i) => i.types.includes(type));
			if (item) data[type] = await (await item.getType(type)).text();
		}
		if (data['text/plain']) data['text/plain'] = clean(data['text/plain']);
		if (this.lastCopy && this.lastCopy['text/plain'] === data['text/plain']) return this.lastCopy;
		return data;
	},

	/**
	 * VisualEditor marks what it copies with a type of its own, by which it pastes
	 * templates and references whole. Pages cannot read that type from the clipboard
	 * outside a real paste event, so it is kept here.
	 */
	remember(doc) {
		const keep = (e) => {
			const data = {};
			Array.from(e.clipboardData.types).forEach((type) => { data[type] = e.clipboardData.getData(type); });
			if (data['text/plain']) data['text/plain'] = data['text/plain'].replace(/\r\n?/g, '\n');
			this.lastCopy = data['text/plain'] ? data : null;
		};
		doc.addEventListener('copy', keep);
		doc.addEventListener('cut', keep);
	}
};
