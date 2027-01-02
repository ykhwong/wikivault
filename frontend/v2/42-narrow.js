// Narrow windows and touch screens. The layout follows the width of the window alone (never the
// skin or the device), as 31-narrow-styles.js does; everything here rests in wider windows.
//
//   WV.viewport     phones lay the page out at their real width, whatever the skin asks for
//   WV.drawers      탐색기, 개요 and 최근 바뀜 lie over the tabs, one at a time, up to NARROW.DRAWERS
//   WV.toolbarMore  the page actions that do not fit go behind a ⋯ button
//   WV.sourcePreview  the preview takes the editor's place, up to NARROW.PHONE
//   WV.longPress    a long press opens the context menus on iOS, which sends no event for it
//   WV.keyboard     Safari lays the on-screen keyboard over the page: the UI shrinks to the rest

WV.narrow = {
	queries: {},

	query(width) {
		return this.queries[width] || (this.queries[width] = window.matchMedia('(max-width: ' + width + 'px)'));
	},

	/** Are the sidebars drawers? */
	drawers() {
		return this.query(WV.CONST.NARROW.DRAWERS).matches;
	},

	/** Is this the layout of a phone (☰, bar with buttons at the bottom)? */
	phone() {
		return this.query(WV.CONST.NARROW.PHONE).matches;
	},

	/** Is a finger the main pointer? */
	touch() {
		return window.matchMedia('(pointer: coarse)').matches;
	}
};

/**
 * Some skins (Vector legacy, Vector 2022 in its desktop view) tell phones to lay the page out
 * 1120 pixels wide and shrink it. While the UI is open its own request stands in the page;
 * closing gives the skin's back. Desktop browsers ignore both.
 */
WV.viewport = {
	// interactive-widget: the keyboard takes its room from the page (Chrome, Firefox), so that the
	// text being typed stays in view; for Safari see WV.keyboard. Zooming with two fingers stays possible.
	CONTENT: 'width=device-width, initial-scale=1, interactive-widget=resizes-content',
	meta: null,
	before: null, // the skin's own; null: it had none

	fit() {
		if (this.meta) return;
		this.meta = document.querySelector('meta[name="viewport"]');
		this.before = this.meta ? this.meta.getAttribute('content') : null;
		if (!this.meta) {
			this.meta = WV.h('meta', { name: 'viewport' });
			document.head.append(this.meta);
		}
		this.meta.setAttribute('content', this.CONTENT);
	},

	restore() {
		if (!this.meta) return;
		if (this.before === null) this.meta.remove();
		else this.meta.setAttribute('content', this.before);
		this.meta = null;
	}
};

/**
 * The sidebars. In a wide window they stand beside the tabs, shown as the user left them
 * (WV.settings); in a narrow one they are drawers, closed at first, and opening one changes
 * nothing of what is kept for wide windows. Whatever shows or hides a sidebar asks here.
 *   'explorer'  탐색기; in a wide window the left sidebar, with 개요 in it
 *   'outline'   개요 alone (narrow windows only)
 *   'changes'   the right sidebar: 최근 바뀜, 많이 본 문서, 문서 정보
 * In a wide window each section of a sidebar is folded by its title (setCollapsed of its panel);
 * in a drawer 탐색기 and 최근 바뀜 are always unfolded, whatever is kept for wide windows.
 */
WV.drawers = {
	SETTINGS: { explorer: 'explorerVisible', changes: 'recentChangesVisible' },
	current: null,
	opener: null,

	/** The shade over the tabs; app: WV.app, whose panes these are */
	init(app) {
		this.app = app;
		this.shade = WV.h('div', { class: 'wv2-shade', hidden: true, onclick: () => this.close() });
		WV.narrow.query(WV.CONST.NARROW.DRAWERS).addEventListener('change', () => {
			this.current = null;
			this.apply();
		});
		// After the popups' own Esc, which they take in the capture phase
		document.addEventListener('keydown', (e) => {
			if (e.key !== 'Escape' || e.defaultPrevented || !this.current || WV.dialog.isOpen()) return;
			e.preventDefault();
			this.close();
		});
		return this.shade;
	},

	isShown(name) {
		return WV.narrow.drawers() ? this.current === name : !!WV.settings[this.SETTINGS[name]];
	},

	show(name, shown) {
		if (!WV.narrow.drawers()) {
			WV.settings[this.SETTINGS[name]] = shown;
			return;
		}
		if (shown === (this.current === name)) return;
		if (shown && !this.current) this.opener = document.activeElement;
		this.current = shown ? name : null;
		this.apply();
		if (shown) this.pane().focus({ preventScroll: true });
		else this.giveFocusBack();
	},

	toggle(name) {
		this.show(name, !this.isShown(name));
	},

	/** Nothing to do in a wide window */
	close() {
		if (this.current) this.show(this.current, false);
	},

	pane() {
		return this.current === 'changes' ? WV.changesPanel.element : this.app.sidebar;
	},

	apply() {
		const outline = this.current === 'outline';
		WV.outlinePanel.setAlone(outline);
		this.app.sidebar.classList.toggle('wv2-drawer-outline', outline);
		const narrow = WV.narrow.drawers();
		this.app.sidebar.setAttribute('aria-label', outline ? '개요' : narrow ? '탐색기' : '왼쪽 사이드바');
		WV.changesPanel.element.setAttribute('aria-label', narrow ? '최근 바뀜' : '오른쪽 사이드바');
		// Drawers take the focus when they open; sidebars never do
		[this.app.sidebar, WV.changesPanel.element].forEach((pane) => {
			if (this.current) pane.tabIndex = -1;
			else pane.removeAttribute('tabindex');
		});
		this.app.applySidebar();
		this.app.applyChanges();
		this.shade.hidden = !this.current;
		WV.events.emit('drawers', this.current);
	},

	/** To the button that opened the drawer, never to a text: that would call the keyboard up */
	giveFocusBack() {
		const { opener } = this;
		this.opener = null;
		const at = document.activeElement;
		if (at && at !== document.body && at.getClientRects().length) return; // it went elsewhere
		if (opener && opener.isConnected && opener.matches('button')) opener.focus({ preventScroll: true });
	}
};

/**
 * The page actions of a tab (.wv2-tab-actions) in a narrow window: those that do not fit are
 * hidden, the least needed first, and listed by the ⋯ button, whose entries press the hidden
 * buttons themselves. It follows every change of the toolbar and of its width.
 * In a wide window they only move closer together when there is no room (.wv2-tight).
 */
WV.toolbarMore = {
	// What stays longest; everything else goes first, from the right; before all others 보호, 이동
	// and 삭제 (.wv2-tab-action-rare): the ☰ to the right of them is needed more often
	KEEP: ['.wv2-tab-modes', '.wv2-tab-action-primary', '.wv2-tab-action-translate', '.wv2-tab-action-preview', '.wv2-tab-action-talk'],
	BREADCRUMB_MIN: 140, // px left for the title beside the actions (a phone has none)

	create(actions) {
		this.actions = actions;
		this.button = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-more',
			title: '더 보기',
			'aria-label': '더 보기',
			'aria-haspopup': 'true',
			hidden: true,
			onclick: (e) => WV.popupMenu.toggle(e.currentTarget, this.entries(), { align: 'right' })
		}, WV.icon('more'));
		// (class is not watched: it is what fit() changes)
		new MutationObserver(() => this.fit()).observe(actions, {
			childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden']
		});
		const width = new ResizeObserver(() => this.fit());
		width.observe(actions);
		requestAnimationFrame(() => width.observe(actions.parentElement));
		return this.button;
	},

	items() {
		const holder = this.actions.firstElementChild;
		return holder ? Array.from(holder.children).filter((el) => !el.hidden) : [];
	},

	/** Position in the queue for a place in the toolbar */
	rank(el, index) {
		const kept = this.KEEP.findIndex((selector) => el.matches(selector));
		return kept === -1 ? this.KEEP.length + index + (el.matches('.wv2-tab-action-rare') ? 100 : 0) : kept;
	},

	fit() {
		const items = this.items();
		items.forEach((el) => el.classList.remove('wv2-in-menu'));
		this.button.hidden = true;
		const bar = this.actions.parentElement;
		if (!bar) return;
		bar.classList.remove('wv2-tight');
		if (!bar.clientWidth) return;
		const style = getComputedStyle(bar);
		let room = bar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
		if (!WV.narrow.drawers()) {
			// (the title beside them has given up its room by then, but not the gap)
			if (this.actions.offsetWidth > room - (parseFloat(style.columnGap) || 0)) bar.classList.add('wv2-tight');
			return;
		}
		if (!WV.narrow.phone()) room -= this.BREADCRUMB_MIN;
		if (this.actions.offsetWidth <= room) return;
		this.button.hidden = false;
		room -= this.button.offsetWidth + (parseFloat(style.columnGap) || 0);
		const queue = items.map((el, i) => [this.rank(el, i), el]).sort((a, b) => b[0] - a[0]).slice(0, -1);
		for (const [, el] of queue) {
			if (this.actions.offsetWidth <= room) break;
			el.classList.add('wv2-in-menu');
		}
	},

	/** What the ⋯ lists: every button and link among the hidden ones, or their text when there is none */
	entries() {
		const label = (el) => el.textContent.trim() || el.getAttribute('aria-label') || el.title;
		return this.items().filter((el) => el.classList.contains('wv2-in-menu')).flatMap((el) => {
			const controls = el.matches('button, a') ? [el] : Array.from(el.querySelectorAll('button, a')).filter((c) => !c.hidden);
			if (!controls.length) return label(el) ? [{ label: label(el), enabled: false }] : [];
			return controls.map((control) => ({
				// A bare number or "ko" says nothing in a list: what its tooltip says, without the part on clicking
				label: el.matches('button, a') ? label(control) : control.title.replace(/ \(클릭해서.*\)$/, ''),
				checked: control.classList.contains('wv2-selected'),
				enabled: !control.disabled,
				run: () => control.click()
			}));
		});
	},

	/** Where a popup of el opens: at the ⋯ while el is behind it */
	anchor(el) {
		return !el.getClientRects().length && this.actions && this.actions.contains(el) ? this.button : el;
	}
};

/**
 * 미리 보기 of the source editors (55-wiki-page.js, 57-file-page.js, 58-untitled.js): beside the
 * text, remembered for the next page. On a phone it covers the text instead: it starts off, and
 * every way back to the editor turns it off.
 */
WV.sourcePreview = {
	initial() {
		return !WV.narrow.phone() && WV.storage.get(WV.CONST.STORAGE_KEYS.SOURCE_PREVIEW, false);
	},

	keep(visible) {
		if (!WV.narrow.phone()) WV.storage.set(WV.CONST.STORAGE_KEYS.SOURCE_PREVIEW, visible);
	},

	/** 원본 편집 was pressed: back from the preview to the text? */
	back(view, mode) {
		if (mode !== 'source' || view.mode !== 'source' || !view.previewVisible || !WV.narrow.phone()) return false;
		view.togglePreview();
		return true;
	},

	/** The view changes to mode: the source editor will not open covered the next time */
	leave(view, mode) {
		if (mode !== 'source' && view.previewVisible && WV.narrow.phone()) view.togglePreview();
	}
};

/** iOS sends no 'contextmenu' event for a long press: sent here for what has a menu of its own */
WV.longPress = {
	MS: 500,
	MOVE_MAX: 10, // px; more is scrolling
	TARGETS: '.wv2-tab, .wv2-explorer-item',

	needed() {
		return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	},

	init(root) {
		if (!this.needed()) return;
		let press = null; // { x, y, timer, done }
		const stop = () => {
			if (press) clearTimeout(press.timer);
			press = null;
		};
		root.addEventListener('touchstart', (e) => {
			stop();
			if (e.touches.length !== 1 || !e.target.closest(this.TARGETS)) return;
			const { clientX: x, clientY: y } = e.touches[0];
			const at = e.target;
			const current = press = { x, y, done: false };
			current.timer = setTimeout(() => {
				current.done = true;
				at.dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'touch' }));
			}, this.MS);
		}, { passive: true });
		root.addEventListener('touchmove', (e) => {
			const t = e.touches[0];
			if (press && !press.done && Math.hypot(t.clientX - press.x, t.clientY - press.y) > this.MOVE_MAX) stop();
		}, { passive: true });
		root.addEventListener('touchend', (e) => {
			if (press && press.done) e.preventDefault(); // no click: it would open the tab or the page
			stop();
		}, { passive: false });
		root.addEventListener('touchcancel', stop);
	}
};

/**
 * The on-screen keyboard. Chrome and Firefox make the page smaller for it (WV.viewport); Safari
 * lays it over the page, so the UI shrinks to what is left. .wv2-typing: it is open.
 */
WV.keyboard = {
	MIN: 120, // px; what comes and goes with the browser's own bars is less
	width: 0,
	full: 0,  // the height without a keyboard

	init(root) {
		const view = window.visualViewport;
		if (!view) return;
		const update = () => this.update(root, view);
		['resize', 'scroll'].forEach((name) => view.addEventListener(name, update));
		['focusin', 'focusout'].forEach((name) => root.addEventListener(name, () => setTimeout(update, 100)));
	},

	/** @param {{ width, height, offsetTop, scale }} view window.visualViewport */
	update(root, view) {
		if (root.hidden || Math.abs(view.scale - 1) > 0.01) return; // zoomed in by the user
		if (view.width !== this.width) {
			this.width = view.width; // turned round
			this.full = 0;
		}
		this.full = Math.max(this.full, view.height);
		const at = document.activeElement;
		const open = WV.narrow.touch() && this.full - view.height > this.MIN &&
			!!at && at.matches('input, textarea, [contenteditable="true"], iframe');
		root.classList.toggle('wv2-typing', open);
		const page = document.documentElement.clientHeight;
		const covered = open && page - view.height > this.MIN;
		root.style.top = covered ? view.offsetTop + 'px' : '';
		root.style.bottom = covered ? 'auto' : '';
		root.style.height = covered ? view.height + 'px' : '';
		root.style.setProperty('--wv2-keyboard', (covered ? Math.max(0, page - view.height - view.offsetTop) : 0) + 'px');
	}
};
