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
	 *           persist?: false (left out of the URL hash),
	 *           badge?: string (e.g. protection level; the tab shows only a lock, this is its aria-label),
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
		// Changed by hand only: going back and returning (WV.backGuard) passes older
		// hashes, whose tabs may have been closed since
		window.addEventListener('hashchange', () => {
			if (WV.backGuard.current() >= 0) return;
			this.restoreFromHash();
			if (!WV.app.root.hidden) WV.backGuard.arm();
		});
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

	/** Is the whole tab to be seen in the tab bar? */
	inView(tab) {
		const bar = this.tabbar.getBoundingClientRect();
		const r = tab.tabEl.getBoundingClientRect();
		return r.left >= bar.left - 1 && r.right <= bar.right + 1;
	},

	hasDirty() {
		return this.list.some((t) => t.dirty);
	},

	/** The tab whose panel holds el (also an element inside a frame of a panel), or null */
	fromElement(el) {
		let node = el;
		try {
			while (node && node.ownerDocument && node.ownerDocument !== document) {
				node = node.ownerDocument.defaultView && node.ownerDocument.defaultView.frameElement;
			}
		} catch (e) {
			return null; // a cross-origin frame
		}
		if (!node) return null;
		return this.list.find((t) => t.panelEl.contains(node)) || null;
	},

	/**
	 * Opens a link clicked inside a tab (page text, lists, frames, the welcome tab).
	 * 기본 설정 → 링크 열기 (WV.preferences.linkTarget): 'new' (the default) opens
	 * a new tab; 'same' puts the linked page in the tab that holds the link, in its
	 * place in the tab bar. Redirects are followed unless follow is false.
	 * Links outside tabs (title bar, menus, explorer, terminal) always use WV.tabs.open.
	 * @param {Element} from the clicked link
	 * @returns {Promise<{tab: Object|null, redirect: Object|null}>}
	 */
	async openLink(uri, from, follow = true) {
		// After the click's dispatch: the tab holding the link may go away
		await null;
		const source = WV.preferences.linkTarget() === 'same' ? this.fromElement(from) : null;
		const options = source ? { replace: source.id } : {};
		return follow ? WV.redirects.open(uri, options) : { tab: this.open(uri, options), redirect: null };
	},

	/**
	 * Opens a URI in a tab, or switches to it if it is already open.
	 * options.replace: id of a tab the new one takes the place of (it is closed);
	 * ignored for a tab with unsaved changes, which stays open.
	 * 특수:최근바뀜 shows the 최근 바뀜 sidebar instead (64-recent-changes.js), unless
	 * options.asTab asks for the tab.
	 * options.again: a new tab even if the URI is open (reopen())
	 * @returns {Object|null} the tab
	 */
	open(uri, options = {}) {
		if (!options.asTab && !options.restoring && WV.changesPanel.takes(uri)) {
			WV.changesPanel.reveal();
			return null;
		}
		let activate = options.activate !== false;
		const existing = options.again ? null : this.findByUri(uri);
		if (existing) {
			if (!options.restoring) WV.recentTabs.record(uri, existing.view.title);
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
				const active = this.active();
				const shown = active && this.inView(active);
				tab.view.title = title;
				this.renderTab(tab);
				// A longer title may push the active tab out of the bar
				if (shown) active.tabEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
				WV.recentTabs.rename(tab.uri, title);
			},
			setBadge: (badge) => {
				tab.view.badge = badge || null;
				this.renderTab(tab);
			},
			refresh: () => this.renderTab(tab)
		};
		tab.view = type.create(uri, parsed, ctx);
		// Tabs reopened from the URL hash were recorded when they were first opened
		if (!options.restoring) WV.recentTabs.record(uri, tab.view.title);

		tab.badgeEl = WV.h('span', { class: 'wv2-tab-badge', role: 'img', hidden: true });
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
			},
			oncontextmenu: (e) => this.openMenu(tab, e)
		}, tab.badgeEl, tab.labelEl, closeButton);
		tab.panelEl = WV.h('div', { class: 'wv2-tab-panel', role: 'tabpanel', hidden: true });
		tab.toolbarEl = WV.h('div', { class: 'wv2-tab-toolbar-items', style: { display: 'contents' } });

		const replaced = options.replace ? this.get(options.replace) : null;
		const replacing = replaced && !replaced.dirty ? replaced : null;
		if (replacing) {
			this.list.splice(this.list.indexOf(replacing), 0, tab);
			this.tabbar.insertBefore(tab.tabEl, replacing.tabEl);
		} else {
			this.list.push(tab);
			this.tabbar.appendChild(tab.tabEl);
		}
		this.panels.appendChild(tab.panelEl);
		this.renderTab(tab);
		try {
			tab.view.render(tab.panelEl, tab.toolbarEl);
		} catch (e) {
			console.error('WikiVault v2: failed to render tab', uri, e);
			tab.panelEl.textContent = '이 탭을 표시하지 못했습니다.';
		}

		if (replacing) {
			if (this.activeId === replacing.id) activate = true;
			this.remove(replacing);
		}
		if (activate || this.activeId === null || !this.get(this.activeId)) {
			this.activate(tab.id);
		} else {
			this.saveToHash();
			if (replacing) WV.events.emit('tabs');
		}
		return tab;
	},

	/** Makes the tab of a URI anew, in its place: another tab type may take it now */
	reopen(uri) {
		const tab = this.findByUri(uri);
		if (tab && !tab.dirty) this.open(uri, { again: true, replace: tab.id, activate: false, restoring: true });
	},

	renderTab(tab) {
		tab.labelEl.textContent = tab.view.title;
		tab.badgeEl.hidden = !tab.view.badge;
		tab.badgeEl.textContent = tab.view.badge ? '🔒' : '';
		tab.badgeEl.setAttribute('aria-label', tab.view.badge || '');
		tab.tabEl.title = tab.view.tooltip || tab.uri;
		tab.tabEl.classList.toggle('wv2-dirty', tab.dirty);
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
		WV.drawers.close(); // in a narrow window it lies over the tab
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
		this.remove(tab);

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

	/** Right click on a tab (a long press on Android); the tab is not switched to */
	openMenu(tab, e) {
		const last = this.list[this.list.length - 1];
		WV.editMenu.openEntries([
			{ label: '닫기', run: () => this.close(tab.id) },
			{ label: '기타 항목 닫기', enabled: this.list.length > 1, run: () => this.closeOthers(tab.id) },
			{ label: '오른쪽에 있는 항목 닫기', enabled: tab !== last, run: () => this.closeToRight(tab.id) },
			{ label: '모두 닫기', run: () => this.closeAll() }
		], e);
	},

	closeAll() {
		return this.closeMany(this.list, '모든 탭 닫기');
	},

	closeOthers(id) {
		return this.closeMany(this.list.filter((t) => t.id !== id), '기타 탭 닫기', id);
	},

	closeToRight(id) {
		const index = this.list.findIndex((t) => t.id === id);
		if (index === -1) return Promise.resolve(false);
		return this.closeMany(this.list.slice(index + 1), '오른쪽 탭 닫기', id);
	},

	/**
	 * Closes several tabs; asks once first if any has unsaved changes (all stay open
	 * when the answer is no).
	 * @param {Object[]} tabs
	 * @param {string} title of the question
	 * @param {number} [nextId] the tab to switch to if the active one is closed
	 * @returns {Promise<boolean>} whether they were closed
	 */
	async closeMany(tabs, title, nextId) {
		if (!tabs.length) return false;
		const closing = [...tabs]; // remove() changes this.list
		const dirty = closing.filter((t) => t.dirty);
		if (dirty.length) {
			const what = dirty.length === 1
				? '"' + dirty[0].view.title + '"에'
				: '탭 ' + dirty.length + '개에';
			const ok = await WV.dialog.confirm(
				what + ' 저장하지 않은 변경 사항이 있습니다. 저장하지 않고 모두 닫을까요?',
				{ title, okLabel: '저장하지 않고 닫기', destructive: true }
			);
			if (!ok) return false;
		}
		// Some may have been closed while the question was open
		closing.filter((t) => this.list.includes(t)).forEach((t) => this.remove(t));
		if (!this.active()) {
			this.activeId = null;
			const next = this.get(nextId) || this.list[0];
			if (next) {
				this.activate(next.id);
				return true;
			}
			this.toolbar.replaceChildren();
			this.refreshBreadcrumb();
		}
		this.saveToHash();
		WV.events.emit('tabs');
		return true;
	},

	/** Takes a tab out of the list and the page, without asking (close() asks) */
	remove(tab) {
		this.list.splice(this.list.indexOf(tab), 1);
		try {
			if (tab.view.dispose) tab.view.dispose();
		} catch (e) {
			console.error('WikiVault v2: failed to dispose tab', tab.uri, e);
		}
		tab.tabEl.remove();
		tab.panelEl.remove();
		// e.g. 특수:임의문서, which replaced itself with the page it picked
		if (tab.view.persist === false) WV.recentTabs.forget(tab.uri);
	},

	// --- Reordering by drag ---

	/**
	 * Starts watching a press on a tab. Once the pointer moves a few pixels it
	 * becomes a drag: the tab is activated and moves to wherever the pointer
	 * passes the middle of another tab. The new order is saved on release.
	 */
	startDrag(tab, e) {
		if (e.button !== 0 || e.target.closest('.wv2-tab-close')) return;
		if (e.pointerType === 'touch') return; // a finger scrolls the bar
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
		state.uris.forEach((uri) => this.open(uri, { activate: false, restoring: true }));
		const target = this.findByUri(state.uris[Math.min(state.active, state.uris.length - 1)]);
		if (target) this.activate(target.id);
		return true;
	}
};

// 파일 → 최근 항목 열기: the tabs opened most recently, newest first, kept in
// localStorage [{ uri, title }] (at most WV.CONST.RECENT_TABS_MAX). Left out: the
// welcome tab, the explorer's preview tab, new topic tabs and untitled tabs (their text
// lives only in a draft that is gone once they are saved or closed).
WV.recentTabs = {
	skip(uri) {
		return uri === WV.WELCOME_URI || uri === WV.PREVIEW_URI || /^wv:\/\/(untitled|newtopic)\//.test(uri);
	},

	list() {
		const stored = WV.storage.get(WV.CONST.STORAGE_KEYS.RECENT_TABS, []);
		return (Array.isArray(stored) ? stored : [])
			.filter((e) => e && typeof e.uri === 'string' && !this.skip(e.uri))
			.slice(0, WV.CONST.RECENT_TABS_MAX);
	},

	save(list) {
		WV.storage.set(WV.CONST.STORAGE_KEYS.RECENT_TABS, list.slice(0, WV.CONST.RECENT_TABS_MAX));
	},

	record(uri, title) {
		if (this.skip(uri)) return;
		const entry = { uri, title: title || WV.uri.label(uri) };
		this.save([entry].concat(this.list().filter((e) => e.uri !== uri)));
	},

	/** A tab's title changed (e.g. a page loaded its display title): keep its place */
	rename(uri, title) {
		if (!title) return;
		const list = this.list();
		const entry = list.find((e) => e.uri === uri);
		if (!entry || entry.title === title) return;
		entry.title = title;
		this.save(list);
	},

	forget(uri) {
		const list = this.list();
		const kept = list.filter((e) => e.uri !== uri);
		if (kept.length !== list.length) this.save(kept);
	},

	clear() {
		this.save([]);
	},

	/**
	 * Which wiki a recent tab belongs to, shown dimmed beside its name when the name
	 * does not say it already (page tabs read "[kowiki] 컴퓨터", special pages and
	 * searches do not)
	 */
	place(entry) {
		if (/^\[/.test(entry.title)) return '';
		const p = WV.uri.parse(entry.uri);
		if (!p) return '';
		if (p.scheme === 'wiki') return p.wiki;
		const search = /^search\/([^/]+)\//.exec(p.name || '');
		return search ? search[1] : '';
	}
};
