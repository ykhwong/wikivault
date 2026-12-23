// Menu bar (design §10.2), VS Code style: click a title to open its menu; while one
// is open, hovering another title switches to it. Esc or a click outside closes it.
//
// Menu definition: [{ label, items: [entry | '-'] }]
// entry: { label, run(), enabled?(): bool, checked?(): bool, shortcut?: string }
// An entry without run is shown disabled (not built yet).

WV.MenuBar = class {
	constructor(menus, root) {
		this.menus = menus;
		this.root = root;
		this.openIndex = -1;
		this.popup = null;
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
			if (this.openIndex === -1) return;
			if (this.element.contains(e.target) || (this.popup && this.popup.contains(e.target))) return;
			this.close();
		};
		this.onKeyDown = (e) => {
			if (this.openIndex === -1) return;
			if (e.key === 'Escape') {
				e.preventDefault();
				this.close();
			} else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
				e.preventDefault();
				const step = e.key === 'ArrowRight' ? 1 : -1;
				this.open((this.openIndex + step + this.menus.length) % this.menus.length, true);
			} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				this.moveFocus(e.key === 'ArrowDown' ? 1 : -1);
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

		const entries = this.menus[index].items.map((item) => {
			if (item === '-') return WV.h('div', { class: 'wv2-menu-separator', role: 'separator' });
			const enabled = !!item.run && (!item.enabled || item.enabled());
			const checked = item.checked ? item.checked() : null;
			return WV.h('button', {
				type: 'button',
				class: 'wv2-menu-entry',
				role: checked === null ? 'menuitem' : 'menuitemcheckbox',
				'aria-checked': checked === null ? null : String(checked),
				disabled: !enabled,
				title: item.run ? null : '준비 중입니다',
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
		});
		this.popup = WV.h('div', { class: 'wv2-menu', role: 'menu' }, entries);
		const rect = title.getBoundingClientRect();
		this.popup.style.left = rect.left + 'px';
		this.popup.style.top = rect.bottom + 2 + 'px';
		this.root.appendChild(this.popup);
		if (focusFirst) this.moveFocus(1);
	}

	moveFocus(step) {
		if (!this.popup) return;
		const entries = Array.from(this.popup.querySelectorAll('.wv2-menu-entry:not(:disabled)'));
		if (!entries.length) return;
		const current = entries.indexOf(document.activeElement);
		const next = current === -1 ? (step > 0 ? 0 : entries.length - 1) : (current + step + entries.length) % entries.length;
		entries[next].focus();
	}

	close() {
		if (this.openIndex === -1) return;
		const title = this.titles[this.openIndex];
		title.classList.remove('wv2-open');
		title.removeAttribute('aria-expanded');
		if (this.popup) this.popup.remove();
		this.popup = null;
		this.openIndex = -1;
	}
};

// Small dropdown under a button (e.g. the ☰ beside a page title): one at a time;
// Esc, a click outside, or losing the window closes it.
// entries: [{ label, run() } | '-']; options.align 'right' lines its right edge up with the button's.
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
			: WV.h('button', {
				type: 'button',
				class: 'wv2-menu-entry',
				role: 'menuitem',
				onclick: () => {
					this.close();
					try {
						item.run();
					} catch (e) {
						console.error('WikiVault v2: menu action failed', e);
					}
				}
			},
			WV.h('span', { class: 'wv2-menu-check' }, item.icon ? WV.icon(item.icon) : null),
			WV.h('span', { class: 'wv2-menu-label' }, item.label))));
		this.popup = WV.h('div', { class: 'wv2-menu', role: 'menu' }, items);
		this.anchor = anchor;
		anchor.classList.add('wv2-open');
		anchor.setAttribute('aria-expanded', 'true');
		(WV.app && WV.app.root ? WV.app.root : document.body).appendChild(this.popup);
		const rect = anchor.getBoundingClientRect();
		const width = this.popup.offsetWidth;
		const left = options.align === 'right' ? rect.right - width : rect.left;
		this.popup.style.left = Math.max(4, Math.min(left, window.innerWidth - width - 4)) + 'px';
		this.popup.style.top = rect.bottom + 2 + 'px';
		const first = this.popup.querySelector('.wv2-menu-entry');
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
				const list = Array.from(this.popup.querySelectorAll('.wv2-menu-entry'));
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
