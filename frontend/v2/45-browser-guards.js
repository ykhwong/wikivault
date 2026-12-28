// What the browser does by itself and must not do while the full-screen UI is open:
// going back in the history, its own context menu, and dragging parts of the interface.

/**
 * Keeps the browser's back button (also Alt+←, the mouse's back button, swipes) from
 * leaving WikiVault. A page cannot cancel "back", so an extra history entry (a guard)
 * lies on top of the page's own: going back only reaches the entry below, in the same
 * document, and popstate returns to the guard.
 *
 * Frames share the history of the browser tab: a page loaded in one adds an entry above
 * the guard, and back would then change the frame. So another guard goes on top of it
 * (cover()), and scripts in frames replace their entry instead of adding one.
 *
 * Entries are numbered in history.state[KEY]: 0 the page's own, 1… the guards.
 * Browsers skip the guard while the user has not clicked or typed in the page yet, and
 * the list of the back button (long press) can still jump further back.
 */
WV.backGuard = {
	KEY: 'wv2Guard',
	MAX_LENGTH: 50, // where browsers stop counting history.length
	top: 0,         // number of the topmost guard
	topKey: null,   // its key in the Navigation API
	length: 0,      // history.length when it was added

	init() {
		window.addEventListener('popstate', () => this.onPopState());
		// Back from another page, restored as it was: that page is still ahead in the history
		window.addEventListener('pageshow', (e) => {
			if (e.persisted && !WV.app.root.hidden) this.push();
		});
	},

	/** Number of the current entry; -1: not one of ours (the URL hash was changed by hand) */
	current() {
		const n = history.state && history.state[this.KEY];
		return Number.isInteger(n) ? n : -1;
	},

	/** Called whenever the UI opens: there is a guard on top from now on */
	arm() {
		const n = this.current();
		if (n > 0 && n === this.top) {
			this.cover();
			return;
		}
		// Numbers only grow, also after an entry of the user's own (a hash changed by hand)
		if (n < 0) history.replaceState({ ...history.state, [this.KEY]: this.top }, '');
		this.push();
	},

	push() {
		this.top = Math.max(0, this.current()) + 1;
		history.pushState({ ...history.state, [this.KEY]: this.top }, '');
		this.topKey = window.navigation && window.navigation.currentEntry ? window.navigation.currentEntry.key : null;
		this.length = history.length;
	},

	/** Puts a new guard on top if a frame has added entries above the last one */
	cover() {
		if (WV.app.root.hidden || this.current() !== this.top) return;
		if (history.length !== this.length || history.length >= this.MAX_LENGTH) this.push();
	},

	onPopState() {
		const n = this.current();
		if (n < 0) return;
		if (n >= this.top) {
			this.cover();
			return;
		}
		// The UI is closed: go on past the guards, out of the page
		if (WV.app.root.hidden) {
			history.back();
			return;
		}
		WV.drawers.close(); // what a phone's back button is expected to do
		const nav = window.navigation;
		if (nav && this.topKey && nav.entries().some((entry) => entry.key === this.topKey)) {
			const result = nav.traverseTo(this.topKey);
			// Rejected when another navigation takes over: its popstate comes here again
			result.committed.catch(() => {});
			result.finished.catch(() => {});
		} else {
			history.forward();
		}
	},

	/** Loads a page in a frame without adding a history entry (setting src again adds one) */
	loadFrame(iframe, url) {
		if (iframe.contentWindow) iframe.contentWindow.location.replace(new URL(url, location.href).href);
		else iframe.src = url;
	},

	/** A page has loaded in a frame; win: its window, null for another site's */
	onFrameLoad(win) {
		if (win) {
			const frameHistory = win.history;
			frameHistory.pushState = (state, unused, url) => frameHistory.replaceState(state, unused, url);
			win.addEventListener('hashchange', () => this.cover()); // links to a section
		}
		this.cover();
	}
};

/**
 * No browser context menu on a right click anywhere in the UI, frames included.
 * The event itself still reaches the elements: WikiVault's own menu
 * (46-context-menu.js) opens on it.
 */
WV.contextMenu = {
	block(doc) {
		doc.addEventListener('contextmenu', (e) => {
			if (!WV.app.root.hidden) e.preventDefault();
		}, true);
	}
};

/**
 * Links and pictures of the interface cannot be dragged away (selecting its text is off in
 * 30-styles.js), and what is dropped on it does nothing: the browser would open a dropped
 * file or link in place of WikiVault. Texts to read and to write keep the browser's own
 * drag and drop. Frames look after themselves.
 */
WV.dragGuard = {
	WRITABLE: 'input, textarea, [contenteditable="true"], .cm-content',

	init(root) {
		document.addEventListener('dragstart', (e) => {
			// Selected text is dragged by its text node
			const at = e.target.nodeType === Node.ELEMENT_NODE ? e.target : e.target.parentElement;
			if (!at || !root.contains(at)) return;
			// draggable: made to be dragged, e.g. the chips of an OOUI widget
			if (at.closest(this.WRITABLE + ', .wv2-term, [draggable="true"], ' + WV.CONST.READABLE)) return;
			e.preventDefault();
		}, true);
		// Not in the capture phase: an editor that takes the drop itself comes first
		['dragover', 'drop'].forEach((name) => document.addEventListener(name, (e) => {
			if (root.hidden || e.defaultPrevented) return;
			const at = e.target.nodeType === Node.ELEMENT_NODE ? e.target : e.target.parentElement;
			const field = at && at.closest(this.WRITABLE);
			if (field && (field.type === 'file' || !e.dataTransfer.types.includes('Files'))) return;
			e.preventDefault();
			// (over a text the editor may still take the file when it is dropped)
			if (!field) e.dataTransfer.dropEffect = 'none';
		}));
	}
};

WV.browserGuards = {
	/** Called once, when the UI is built */
	init(root) {
		WV.backGuard.init();
		WV.contextMenu.block(document);
		WV.dragGuard.init(root);
		// Every page loaded in any frame of the UI (load does not bubble: capture)
		root.addEventListener('load', (e) => {
			if (e.target.tagName !== 'IFRAME') return;
			let win = null;
			try {
				if (e.target.contentDocument) win = e.target.contentWindow;
			} catch (err) { /* another site */ }
			if (win) WV.contextMenu.block(win.document);
			WV.backGuard.onFrameLoad(win);
		}, true);
	}
};
