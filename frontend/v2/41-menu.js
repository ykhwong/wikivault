// Menu bar (design §10.2), VS Code style: click a title to open its menu; while one
// is open, hovering another title switches to it. Esc or a click outside closes it.
//
// Menu definition: [{ label, items: [entry | '-'] }]
// entry: { label, run(), enabled?(): bool, checked?(): bool, shortcut?: string, tooltip?: string,
//          indent?: bool (belongs to the entry above it) }
//   or a submenu: { label, submenu(): [entry | '-'] } — built each time it opens, shown
//   beside its entry on hover, click or →; ← or Esc goes back to the parent menu.
// An entry without run (and not a submenu) is shown disabled (not built yet).
//
// On a phone (31-narrow-styles.js) a ☰ button takes the place of the titles: all menus in one
// list, each folded under its title, then the extra lines given to sheetButton().

WV.MenuBar = class {
	constructor(menus, root) {
		this.menus = menus;
		this.root = root;
		this.openIndex = -1;
		this.popup = null;
		this.sub = null; // { popup, entry }: the open submenu and the entry it belongs to
		this.sheet = null; // the list of the ☰ while it is open
		this.titles = menus.map((menu, index) => WV.h('button', {
			type: 'button',
			class: 'wv2-menubar-item',
			'aria-haspopup': 'true',
			onclick: () => (this.openIndex === index ? this.close() : this.open(index)),
			onmouseenter: () => {
				if (this.openIndex !== -1 && this.openIndex !== index) this.open(index);
			}
		}, menu.label));
		this.element = WV.h('div', { class: 'wv2-menubar', role: 'menubar' }, this.titles);

		this.onDocumentMouseDown = (e) => {
			if (this.sheet && !this.sheet.contains(e.target) && !this.sheetTitle.contains(e.target)) this.closeSheet();
			if (this.openIndex === -1) return;
			if (this.element.contains(e.target) || (this.popup && this.popup.contains(e.target))) return;
			if (this.sub && this.sub.popup.contains(e.target)) return;
			this.close();
		};
		this.onKeyDown = (e) => {
			if (this.sheet && ['Escape', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
				e.preventDefault();
				if (e.key === 'Escape') {
					this.closeSheet();
					this.sheetTitle.focus();
				} else {
					this.moveFocus(e.key === 'ArrowDown' ? 1 : -1, this.sheet);
				}
			}
			if (this.openIndex === -1) return;
			const inSub = !!this.sub && this.sub.popup.contains(document.activeElement);
			if (e.key === 'Escape') {
				e.preventDefault();
				if (inSub) this.closeSubmenu(true);
				else this.close();
			} else if (e.key === 'ArrowRight' && !inSub && document.activeElement && document.activeElement.wv2Submenu) {
				e.preventDefault();
				this.openSubmenu(document.activeElement, true);
			} else if (e.key === 'ArrowLeft' && inSub) {
				e.preventDefault();
				this.closeSubmenu(true);
			} else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
				e.preventDefault();
				const step = e.key === 'ArrowRight' ? 1 : -1;
				this.open((this.openIndex + step + this.menus.length) % this.menus.length, true);
			} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				this.moveFocus(e.key === 'ArrowDown' ? 1 : -1, inSub ? this.sub.popup : this.popup);
			}
		};
		document.addEventListener('mousedown', this.onDocumentMouseDown, true);
		document.addEventListener('keydown', this.onKeyDown, true);
		window.addEventListener('blur', () => this.close());
	}

	open(index, focusFirst) {
		this.close();
		this.openIndex = index;
		const title = this.titles[index];
		title.classList.add('wv2-open');
		title.setAttribute('aria-expanded', 'true');

		const entries = this.menus[index].items.map((item) => this.buildEntry(item, false));
		this.popup = WV.h('div', { class: 'wv2-menu', role: 'menu' }, entries);
		const rect = title.getBoundingClientRect();
		this.popup.style.left = rect.left + 'px';
		this.popup.style.top = rect.bottom + 2 + 'px';
		this.root.appendChild(this.popup);
		if (focusFirst) this.moveFocus(1, this.popup);
	}

	buildEntry(item, inSubmenu) {
		if (item === '-') return WV.h('div', { class: 'wv2-menu-separator', role: 'separator' });
		if (item.submenu && !inSubmenu) {
			const entry = WV.h('button', {
				type: 'button',
				class: 'wv2-menu-entry wv2-menu-parent',
				role: 'menuitem',
				'aria-haspopup': 'true',
				// detail 0: Enter or Space, so the submenu takes the focus
				onclick: (e) => this.openSubmenu(entry, e.detail === 0),
				onmouseenter: () => this.openSubmenu(entry, false)
			},
			WV.h('span', { class: 'wv2-menu-check' }),
			WV.h('span', { class: 'wv2-menu-label' }, item.label),
			WV.h('span', { class: 'wv2-menu-shortcut wv2-menu-arrow' }, WV.icon('chevron')));
			entry.wv2Submenu = item.submenu;
			return entry;
		}
		const enabled = !!item.run && (!item.enabled || item.enabled());
		const checked = item.checked ? item.checked() : null;
		return WV.h('button', {
			type: 'button',
			class: 'wv2-menu-entry' + (item.indent ? ' wv2-menu-indent' : ''),
			role: checked === null ? 'menuitem' : 'menuitemcheckbox',
			'aria-checked': checked === null ? null : String(checked),
			disabled: !enabled,
			title: 'tooltip' in item ? item.tooltip : (item.run ? null : '준비 중입니다'),
			// Moving onto another entry of the parent menu closes an open submenu
			onmouseenter: inSubmenu ? null : () => this.closeSubmenu(false),
			onclick: () => {
				this.close();
				try {
					item.run();
				} catch (e) {
					console.error('WikiVault v2: menu action failed', e);
				}
			}
		},
		WV.h('span', { class: 'wv2-menu-check' }, checked ? WV.icon('check') : null),
		WV.h('span', { class: 'wv2-menu-label' }, item.label),
		item.shortcut ? WV.h('span', { class: 'wv2-menu-shortcut' }, item.shortcut) : null);
	}

	openSubmenu(entry, focusFirst) {
		if (this.sub && this.sub.entry === entry) {
			if (focusFirst) this.moveFocus(1, this.sub.popup);
			return;
		}
		this.closeSubmenu(false);
		let items = [];
		try {
			items = entry.wv2Submenu() || [];
		} catch (e) {
			console.error('WikiVault v2: failed to build a submenu', e);
		}
		const popup = WV.h('div', { class: 'wv2-menu wv2-submenu', role: 'menu' },
			items.map((item) => this.buildEntry(item, true)));
		this.root.appendChild(popup);
		this.sub = { popup, entry };
		entry.classList.add('wv2-open');
		entry.setAttribute('aria-expanded', 'true');

		// Beside the parent menu, or on its left when there is no room on the right;
		// moved up when it would run past the bottom of the window
		const parent = this.popup.getBoundingClientRect();
		const row = entry.getBoundingClientRect();
		const width = popup.offsetWidth;
		const height = popup.offsetHeight;
		let left = parent.right - 2;
		if (left + width > window.innerWidth - 4) left = Math.max(4, parent.left - width + 2);
		popup.style.left = left + 'px';
		popup.style.top = Math.max(4, Math.min(row.top - 5, window.innerHeight - height - 4)) + 'px';
		if (focusFirst) this.moveFocus(1, popup);
	}

	closeSubmenu(focusParent) {
		if (!this.sub) return;
		const entry = this.sub.entry;
		this.sub.popup.remove();
		entry.classList.remove('wv2-open');
		entry.removeAttribute('aria-expanded');
		this.sub = null;
		if (focusParent) entry.focus();
	}

	moveFocus(step, popup) {
		if (!popup) return;
		const entries = Array.from(popup.querySelectorAll('.wv2-menu-entry:not(:disabled)')).filter((el) => el.getClientRects().length);
		if (!entries.length) return;
		const current = entries.indexOf(document.activeElement);
		const next = current === -1 ? (step > 0 ? 0 : entries.length - 1) : (current + step + entries.length) % entries.length;
		entries[next].focus();
	}

	// --- ☰ of a phone ---

	/** @param {function(): (Object|string|Element)[]} extras asked each time: entries, '-' or elements after the menus */
	sheetButton(extras) {
		this.sheetTitle = WV.h('button', {
			type: 'button',
			class: 'wv2-sheet-button',
			title: '메뉴',
			'aria-label': '메뉴',
			'aria-haspopup': 'true',
			'aria-expanded': 'false',
			onclick: () => (this.sheet ? this.closeSheet() : this.openSheet(extras()))
		}, WV.icon('menu'));
		return this.sheetTitle;
	}

	openSheet(extras) {
		this.close();
		this.sheet = WV.h('div', { class: 'wv2-menu wv2-sheet', role: 'menu' },
			...this.menus.map((menu) => this.sheetGroup(menu.label, () => menu.items)),
			...extras.map((item) => (item instanceof Element ? item : this.buildEntry(item, true))));
		this.root.appendChild(this.sheet);
		this.sheetTitle.setAttribute('aria-expanded', 'true');
	}

	/**
	 * A title and, once opened, its entries; items(): asked then, for what can be used now.
	 * It may give a promise, for entries that have to be loaded
	 */
	sheetGroup(label, items) {
		const fill = (list) => body.replaceChildren(...list.map((item) => (item.submenu
			? this.sheetGroup(item.label, () => item.submenu())
			: this.buildEntry(item, true))));
		const body = WV.h('div', { class: 'wv2-sheet-body', role: 'group', 'aria-label': label, hidden: true });
		const title = WV.h('button', {
			type: 'button',
			class: 'wv2-menu-entry wv2-sheet-title',
			role: 'menuitem',
			'aria-expanded': 'false',
			onclick: () => {
				body.hidden = !body.hidden;
				title.setAttribute('aria-expanded', String(!body.hidden));
				if (body.hidden || body.childElementCount) return;
				const list = items();
				if (Array.isArray(list)) {
					fill(list);
					return;
				}
				body.append(WV.loading.bar());
				list.then(fill);
			}
		}, WV.h('span', { class: 'wv2-menu-check' }, WV.icon('chevron')), WV.h('span', { class: 'wv2-menu-label' }, label));
		return WV.h('div', { class: 'wv2-sheet-group' }, title, body);
	}

	closeSheet() {
		if (!this.sheet) return;
		this.sheet.remove();
		this.sheet = null;
		this.sheetTitle.setAttribute('aria-expanded', 'false');
	}

	close() {
		this.closeSheet();
		if (this.openIndex === -1) return;
		this.closeSubmenu(false);
		const title = this.titles[this.openIndex];
		title.classList.remove('wv2-open');
		title.removeAttribute('aria-expanded');
		if (this.popup) this.popup.remove();
		this.popup = null;
		this.openIndex = -1;
	}
};

// Small dropdown under a button (e.g. the ☰ in a page tab's toolbar): one at a time;
// Esc, a click outside, or losing the window closes it.
// entries: [{ label, run(), href?, icon?, checked?: bool, enabled?: bool (default true) } | '-'];
// one with href is a link: a click runs it, Ctrl/Shift/middle click opens href in the browser.
// options.align 'right' lines its right edge up with the button's. Of a button that is itself
// behind the ⋯ of the toolbar (WV.toolbarMore), the menu opens under the ⋯.
WV.popupMenu = {
	popup: null,
	anchor: null,

	toggle(anchor, entries, options = {}) {
		if (this.popup && this.anchor === anchor) {
			this.close();
			return;
		}
		this.open(anchor, entries, options);
	},

	open(anchor, entries, options = {}) {
		this.close();
		this.bind();
		const items = entries.map((item) => (item === '-'
			? WV.h('div', { class: 'wv2-menu-separator', role: 'separator' })
			: WV.h(item.href ? 'a' : 'button', {
				type: item.href ? null : 'button',
				href: item.href,
				class: 'wv2-menu-entry' + (item.href ? ' wv2-menu-link' : ''),
				role: 'menuitem',
				disabled: item.enabled === false,
				onclick: (e) => {
					if (item.href) {
						if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
						e.preventDefault();
					}
					this.close();
					try {
						item.run();
					} catch (e) {
						console.error('WikiVault v2: menu action failed', e);
					}
				}
			},
			WV.h('span', { class: 'wv2-menu-check' }, item.checked ? WV.icon('check') : item.icon ? WV.icon(item.icon) : null),
			WV.h('span', { class: 'wv2-menu-label' }, item.label))));
		this.popup = WV.h('div', { class: 'wv2-menu', role: 'menu' }, items);
		this.anchor = anchor;
		anchor.classList.add('wv2-open');
		anchor.setAttribute('aria-expanded', 'true');
		(WV.app && WV.app.root ? WV.app.root : document.body).appendChild(this.popup);
		const rect = WV.toolbarMore.anchor(anchor).getBoundingClientRect();
		const width = this.popup.offsetWidth;
		const left = options.align === 'right' ? rect.right - width : rect.left;
		this.popup.style.left = Math.max(4, Math.min(left, window.innerWidth - width - 4)) + 'px';
		this.popup.style.top = rect.bottom + 2 + 'px';
		const room = window.innerHeight - rect.bottom - 6;
		if (this.popup.offsetHeight > room) Object.assign(this.popup.style, { maxHeight: room + 'px', overflowY: 'auto' });
		const first = this.popup.querySelector('.wv2-menu-entry:not(:disabled)');
		if (first) first.focus();
	},

	close() {
		if (!this.popup) return;
		this.popup.remove();
		if (this.anchor) {
			this.anchor.classList.remove('wv2-open');
			this.anchor.removeAttribute('aria-expanded');
		}
		this.popup = null;
		this.anchor = null;
	},

	bind() {
		if (this.bound) return;
		this.bound = true;
		document.addEventListener('mousedown', (e) => {
			if (!this.popup) return;
			if (this.popup.contains(e.target) || (this.anchor && this.anchor.contains(e.target))) return;
			this.close();
		}, true);
		document.addEventListener('keydown', (e) => {
			if (!this.popup) return;
			if (e.key === 'Escape') {
				e.preventDefault();
				const anchor = this.anchor;
				this.close();
				if (anchor) anchor.focus();
			} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				const list = Array.from(this.popup.querySelectorAll('.wv2-menu-entry:not(:disabled)'));
				const i = list.indexOf(document.activeElement);
				const step = e.key === 'ArrowDown' ? 1 : -1;
				const next = i === -1 ? 0 : (i + step + list.length) % list.length;
				if (list[next]) list[next].focus();
			}
		}, true);
		window.addEventListener('blur', () => this.close());
		// The page scrolled under it: the menu would float away from its button
		document.addEventListener('scroll', (e) => {
			if (this.popup && !this.popup.contains(e.target)) this.close();
		}, true);
	}
};
