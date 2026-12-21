// Tabs (design §1, §7).
// A tab is identified by its URI (20-uri.js): opening a URI that is already open
// switches to that tab. Tab contents come from tab types (51-tab-views.js).
//
// The open tabs live in the URL hash, so a reload restores them:
//   #tabs=<uri>,<uri>&active=<index>
// Each URI is encodeURIComponent'ed (so a ',' in a title cannot split it).
// beforeunload warns while any tab has unsaved changes.

WV.tabs = {
	types: [],
	list: [],        // [{ id, uri, view, tabEl, panelEl, dirty }]
	activeId: null,
	nextId: 1,
	tabbar: null,
	breadcrumb: null, // left of the bar under the tabs: where the active tab's page is
	toolbar: null,    // right of that bar: the active tab's page actions (view.render's 2nd argument)
	panels: null,

	/**
	 * Registers a tab type.
	 * type.test(parsedUri) -> bool
	 * type.create(uri, parsedUri, ctx) -> view
	 *   view: { title: string, tooltip?: string, breadcrumb?: string, render(panelEl, toolbarEl?),
	 *           italic?: bool (preview tabs), persist?: false (left out of the URL hash),
	 *           badge?: string (e.g. protection level, shown with a lock),
	 *           save?(), canBatchSave?(), saveWith?(choice), needsSummary?: false (private files),
	 *           outline?: WV.Outline (section headings for the sidebar and breadcrumb, 63-outline.js),
 *           onActivate?(), dispose?() }
	 *   ctx: { setDirty(bool), setTitle(string), setBadge(string|null), refresh() }
	 * Types are tried in order; the fallback type is registered last.
	 */
	registerType(type) {
		this.types.push(type);
	},

	init(tabbar, breadcrumb, toolbar, panels) {
		this.tabbar = tabbar;
		this.breadcrumb = breadcrumb;
		this.toolbar = toolbar;
		this.panels = panels;

		// Wheel over the tab bar scrolls it sideways
		tabbar.addEventListener('wheel', (e) => {
			if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
				tabbar.scrollLeft += e.deltaY;
				e.preventDefault();
			}
		}, { passive: false });

		window.addEventListener('beforeunload', (e) => {
			if (!this.hasDirty()) return;
			e.preventDefault();
			e.returnValue = '';
		});
		window.addEventListener('hashchange', () => this.restoreFromHash());
	},

	get(id) {
		return this.list.find((t) => t.id === id) || null;
	},

	findByUri(uri) {
		return this.list.find((t) => t.uri === uri) || null;
	},

	active() {
		return this.get(this.activeId);
	},

	hasDirty() {
		return this.list.some((t) => t.dirty);
	},

	/**
	 * Opens a URI in a tab, or switches to it if it is already open.
	 * @returns {Object|null} the tab
	 */
	open(uri, options = {}) {
		const activate = options.activate !== false;
		const existing = this.findByUri(uri);
		if (existing) {
			if (activate) this.activate(existing.id);
			return existing;
		}
		const parsed = WV.uri.parse(uri);
		const type = this.types.find((t) => t.test(parsed, uri));
		if (!type) {
			console.warn('WikiVault v2: no tab type for', uri);
			return null;
		}

		const tab = { id: this.nextId++, uri, view: null, dirty: false };
		const ctx = {
			setDirty: (dirty) => this.setDirty(tab.id, dirty),
			setTitle: (title) => {
				tab.view.title = title;
				this.renderTab(tab);
			},
			setBadge: (badge) => {
				tab.view.badge = badge || null;
				this.renderTab(tab);
			},
			refresh: () => this.renderTab(tab)
		};
		tab.view = type.create(uri, parsed, ctx);

		tab.badgeEl = WV.h('span', { class: 'wv2-tab-badge', hidden: true });
		tab.labelEl = WV.h('span', { class: 'wv2-tab-label' });
		const closeButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-close',
			title: '닫기',
			'aria-label': '탭 닫기',
			onclick: (e) => {
				e.stopPropagation();
				this.close(tab.id);
			}
		}, WV.icon('close', 'wv2-icon-x'), WV.icon('dot', 'wv2-icon-dot'));
		tab.tabEl = WV.h('div', {
			class: 'wv2-tab',
			role: 'tab',
			onclick: () => {
				if (this.justDragged) return; // the click that ends a drag
				this.activate(tab.id);
			},
			onpointerdown: (e) => this.startDrag(tab, e),
			onauxclick: (e) => {
				if (e.button === 1) {
					e.preventDefault();
					this.close(tab.id);
				}
			},
			onmousedown: (e) => {
				if (e.button === 1) e.preventDefault(); // no autoscroll on middle click
			}
		}, tab.badgeEl, tab.labelEl, closeButton);
		tab.panelEl = WV.h('div', { class: 'wv2-tab-panel', role: 'tabpanel', hidden: true });
		tab.toolbarEl = WV.h('div', { class: 'wv2-tab-toolbar-items', style: { display: 'contents' } });

		this.list.push(tab);
		this.tabbar.appendChild(tab.tabEl);
		this.panels.appendChild(tab.panelEl);
		this.renderTab(tab);
		try {
			tab.view.render(tab.panelEl, tab.toolbarEl);
		} catch (e) {
			console.error('WikiVault v2: failed to render tab', uri, e);
			tab.panelEl.textContent = '이 탭을 표시하지 못했습니다.';
		}

		if (activate || this.activeId === null) {
			this.activate(tab.id);
		} else {
			this.saveToHash();
		}
		return tab;
	},

	renderTab(tab) {
		tab.labelEl.textContent = tab.view.title;
		tab.badgeEl.hidden = !tab.view.badge;
		tab.badgeEl.textContent = tab.view.badge ? '🔒 ' + tab.view.badge : '';
		tab.tabEl.title = tab.view.tooltip || tab.uri;
		tab.tabEl.classList.toggle('wv2-dirty', tab.dirty);
		tab.tabEl.classList.toggle('wv2-tab-italic', !!tab.view.italic);
		if (tab.id === this.activeId) this.refreshBreadcrumb();
	},

	// The page, then the path of section headings to the current one (63-outline.js)
	refreshBreadcrumb() {
		const tab = this.active();
		if (!tab) {
			this.breadcrumb.replaceChildren();
			return;
		}
		const label = tab.view.breadcrumb || WV.uri.label(tab.uri);
		this.breadcrumb.replaceChildren(
			WV.h('span', { class: 'wv2-breadcrumb-label', title: label }, label),
			...WV.outlinePanel.breadcrumbParts(tab.view.outline)
		);
	},

	activate(id) {
		const tab = this.get(id);
		if (!tab) return;
		this.list.forEach((t) => {
			const isActive = t.id === id;
			t.tabEl.classList.toggle('wv2-active', isActive);
			t.tabEl.setAttribute('aria-selected', String(isActive));
			t.panelEl.hidden = !isActive;
		});
		this.activeId = id;
		this.toolbar.replaceChildren(tab.toolbarEl);
		this.refreshBreadcrumb();
		tab.tabEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		if (tab.view.onActivate) tab.view.onActivate();
		this.saveToHash();
		WV.events.emit('tabs');
	},

	/**
	 * Closes a tab; asks first if it has unsaved changes.
	 * @returns {Promise<boolean>} whether it was closed
	 */
	async close(id) {
		const tab = this.get(id);
		if (!tab) return false;
		if (tab.dirty) {
			const ok = await WV.dialog.confirm(
				'"' + tab.view.title + '"에 저장하지 않은 변경 사항이 있습니다. 저장하지 않고 닫을까요?',
				{ title: '탭 닫기', okLabel: '저장하지 않고 닫기', destructive: true }
			);
			if (!ok) return false;
		}
		const index = this.list.indexOf(tab);
		this.list.splice(index, 1);
		try {
			if (tab.view.dispose) tab.view.dispose();
		} catch (e) {
			console.error('WikiVault v2: failed to dispose tab', tab.uri, e);
		}
		tab.tabEl.remove();
		tab.panelEl.remove();

		if (this.activeId === id) {
			this.activeId = null;
			const next = this.list[index] || this.list[index - 1];
			if (next) {
				this.activate(next.id);
			} else {
				this.toolbar.replaceChildren();
				this.refreshBreadcrumb();
				this.saveToHash();
				WV.events.emit('tabs');
			}
		} else {
			this.saveToHash();
			WV.events.emit('tabs');
		}
		return true;
	},

	// --- Reordering by drag ---

	/**
	 * Starts watching a press on a tab. Once the pointer moves a few pixels it
	 * becomes a drag: the tab is activated and moves to wherever the pointer
	 * passes the middle of another tab. The new order is saved on release.
	 */
	startDrag(tab, e) {
		if (e.button !== 0 || e.target.closest('.wv2-tab-close')) return;
		const tabEl = tab.tabEl;
		const startX = e.clientX;
		let dragging = false;

		const onMove = (ev) => {
			if (!dragging) {
				if (Math.abs(ev.clientX - startX) < 5) return;
				dragging = true;
				tabEl.classList.add('wv2-dragging');
				this.tabbar.classList.add('wv2-tabbar-dragging');
				if (this.activeId !== tab.id) this.activate(tab.id);
			}

			// Scroll the bar when the pointer nears its edges
			const bar = this.tabbar.getBoundingClientRect();
			if (ev.clientX < bar.left + 30) this.tabbar.scrollLeft -= 12;
			else if (ev.clientX > bar.right - 30) this.tabbar.scrollLeft += 12;

			// Target index: how many of the other tabs have their middle left of the pointer
			const others = this.list.filter((t) => t !== tab);
			let target = 0;
			others.forEach((t) => {
				const r = t.tabEl.getBoundingClientRect();
				if (r.left + r.width / 2 < ev.clientX) target++;
			});
			const from = this.list.indexOf(tab);
			if (from === target) return;
			// Move the tabs in between, not the dragged one: taking the dragged
			// element out of the DOM would drop its pointer capture.
			if (target > from) {
				this.list.slice(from + 1, target + 1).forEach((t) => this.tabbar.insertBefore(t.tabEl, tabEl));
			} else {
				this.list.slice(target, from).reverse().forEach((t) => this.tabbar.insertBefore(t.tabEl, tabEl.nextSibling));
			}
			others.splice(target, 0, tab);
			this.list = others;
		};

		const pointerId = e.pointerId;
		const onWindowMove = (ev) => { if (ev.pointerId === pointerId) onMove(ev); };
		const onEnd = (ev) => {
			if (ev.pointerId !== pointerId) return;
			window.removeEventListener('pointermove', onWindowMove);
			window.removeEventListener('pointerup', onEnd);
			window.removeEventListener('pointercancel', onEnd);
			if (!dragging) return;
			tabEl.classList.remove('wv2-dragging');
			this.tabbar.classList.remove('wv2-tabbar-dragging');
			// Swallow the click that follows this pointerup
			this.justDragged = true;
			setTimeout(() => { this.justDragged = false; }, 0);
			this.saveToHash();
			WV.events.emit('tabs');
		};

		// Capture keeps the events coming while the pointer is over an iframe;
		// the listeners are on window so a lost capture cannot end the drag early.
		try {
			tabEl.setPointerCapture(pointerId);
		} catch (err) { /* pointer already gone */ }
		window.addEventListener('pointermove', onWindowMove);
		window.addEventListener('pointerup', onEnd);
		window.addEventListener('pointercancel', onEnd);
	},

	setDirty(id, dirty) {
		const tab = this.get(id);
		if (!tab || tab.dirty === !!dirty) return;
		tab.dirty = !!dirty;
		this.renderTab(tab);
		WV.events.emit('tabs');
	},

	// --- URL hash ---

	parseHash() {
		const hash = location.hash.replace(/^#/, '');
		const result = { uris: [], active: 0 };
		hash.split('&').forEach((pair) => {
			const eq = pair.indexOf('=');
			if (eq === -1) return;
			const key = pair.slice(0, eq);
			const value = pair.slice(eq + 1);
			try {
				if (key === 'tabs') {
					result.uris = value.split(',').filter(Boolean).map(decodeURIComponent);
				} else if (key === 'active') {
					result.active = Math.max(0, parseInt(value, 10) || 0);
				}
			} catch (e) {
				console.warn('WikiVault v2: ignoring a malformed URL hash', e);
			}
		});
		return result;
	},

	saveToHash() {
		let hash = '';
		const kept = this.list.filter((t) => t.view.persist !== false);
		if (kept.length) {
			const index = Math.max(0, kept.findIndex((t) => t.id === this.activeId));
			hash = '#tabs=' + kept.map((t) => encodeURIComponent(t.uri)).join(',') + '&active=' + index;
		}
		if (hash === location.hash || (!hash && !location.hash)) return;
		// replaceState: switching tabs should not fill the browser history
		history.replaceState(history.state, '', location.pathname + location.search + hash);
	},

	/**
	 * Opens the tabs listed in the URL hash (called at startup, and when the hash
	 * is changed by hand). Tabs already open are kept.
	 * @returns {boolean} whether the hash listed any tab
	 */
	restoreFromHash() {
		const state = this.parseHash();
		if (!state.uris.length) return false;
		state.uris.forEach((uri) => this.open(uri, { activate: false }));
		const target = this.findByUri(state.uris[Math.min(state.active, state.uris.length - 1)]);
		if (target) this.activate(target.id);
		return true;
	}
};
