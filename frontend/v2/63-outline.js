// Outline: the section headings of the active tab, shown in two places instead of
// the table of contents inside the page (action=parse gets disabletoc):
//   - the 개요 section at the bottom of the sidebar (VS Code's Outline view):
//     every heading, indented by level and numbered like a table of contents;
//     the current one is highlighted; a click goes there. 처음 위치 above them goes
//     back to the top (current while before the first heading). Foldable, resizable.
//     On pages of other Wikipedias (not kowiki) each line shows a 번역 button on hover: that section only
//     (view.translateFromOutline, 55-wiki-page.js); on 처음 위치, what is before the first heading.
//   - the breadcrumb under the tabs: the page, then the path of headings down to
//     the current one; each one opens the list of its siblings (VS Code's symbol
//     breadcrumbs). At the lead (before the first heading) a › opens the top level.
//
// Tab views that have headings own a WV.Outline (view.outline) and point it at what
// they show:
//   outline.showHtml(container)   rendered HTML (read mode, preview tab): headings of
//                                 the page, the current one follows the scrolling
//   outline.showEditor(editor)    WV.SourceEditor: "== x ==" lines of the wikitext, the
//                                 current one follows the cursor; call
//                                 outline.textChanged() after the text changed
//   outline.use(provider)         anything else: 57-history.js lists years and months of a
//                                 page's history. provider: { items, current, status,
//                                 reveal(index), revealTop(), dispose() }, and its look:
//                                 { top, bottom: { text, title }, plain: true (no numbers) };
//                                 bottom needs revealBottom(). Items may have a count.
//   outline.showMessage(text)     nothing to list (loading, iframe editor, …)
// Every change is announced with WV.events.emit('outline', outline).

WV.Outline = class {
	constructor() {
		this.provider = null;
		this.message = WV.loading.TEXT;
	}

	get items() {
		return this.provider ? this.provider.items : [];
	}

	get current() {
		return this.provider ? this.provider.current : -1;
	}

	/** What to show instead of the list (loading, error…), or null */
	get status() {
		return this.message || (this.provider && this.provider.status) || null;
	}

	/** How the sidebar draws the list (see the top of this file) */
	get look() {
		return (this.provider && this.provider.look) || {};
	}

	showHtml(container) {
		if (this.provider && this.provider.container === container) return;
		this.use(new WV.Outline.HtmlProvider(container, () => this.changed()));
	}

	showEditor(editor) {
		if (this.provider && this.provider.editor === editor) return;
		this.use(new WV.Outline.EditorProvider(editor, () => this.changed()));
	}

	showMessage(text) {
		this.use(null, text);
	}

	use(provider, message = null) {
		if (this.provider) this.provider.dispose();
		this.provider = provider;
		this.message = message;
		this.changed();
	}

	textChanged() {
		if (this.provider && this.provider.textChanged) this.provider.textChanged();
	}

	reveal(index) {
		if (this.provider && index >= 0 && index < this.items.length) this.provider.reveal(index);
	}

	/** 처음 위치: the top of the page (or the first line of the editor) */
	revealTop() {
		if (this.provider) this.provider.revealTop();
	}

	/** The line under the list, for providers whose look has one */
	revealBottom() {
		if (this.provider && this.provider.revealBottom) this.provider.revealBottom();
	}

	changed() {
		WV.events.emit('outline', this);
	}

	dispose() {
		if (this.provider) this.provider.dispose();
		this.provider = null;
	}
};

/** Headings of rendered wiki HTML inside container (re-read whenever its content is replaced) */
WV.Outline.HtmlProvider = class {
	constructor(container, onChange) {
		this.container = container;
		this.onChange = onChange;
		this.items = [];
		this.current = -1;
		this.pinned = -1; // the heading last revealed: stays current while it is in view
		this.observer = new MutationObserver(() => this.scan());
		this.observer.observe(container, { childList: true });
		this.onScroll = (e) => {
			const target = e.target;
			if (!target || target === document || !target.contains || !target.contains(this.container)) return;
			if (this.frame) return;
			this.frame = requestAnimationFrame(() => {
				this.frame = null;
				this.updateCurrent();
			});
		};
		document.addEventListener('scroll', this.onScroll, true);
		this.scan(true);
	}

	scan(silent) {
		const body = this.container.querySelector('.mw-body-content');
		const items = [];
		if (body) {
			let headings = Array.from(body.querySelectorAll('h1, h2, h3, h4, h5, h6'));
			// Section headings only: MediaWiki's (div.mw-heading > hN, or the older
			// hN > span.mw-headline), not headings inside templates' own HTML
			const sections = headings.filter((h) => h.parentElement.classList.contains('mw-heading') || h.querySelector('.mw-headline'));
			if (sections.length) headings = sections;
			headings.forEach((h) => {
				const copy = h.cloneNode(true);
				copy.querySelectorAll('.mw-editsection, .mw-headline-number').forEach((el) => el.remove());
				const text = copy.textContent.replace(/\s+/g, ' ').trim();
				if (!text) return;
				const wrapper = h.parentElement.classList.contains('mw-heading') ? h.parentElement : h;
				items.push({ level: Number(h.tagName.slice(1)), text, el: wrapper });
			});
		}
		this.items = items;
		// Not rendered yet (loading, or failed): the container's own status line
		const statusEl = body ? null : this.container.querySelector('.wv2-wiki-status');
		this.status = body ? null : (statusEl && statusEl.textContent ? statusEl.textContent : WV.loading.TEXT);
		this.current = -1;
		this.pinned = -1;
		this.updateCurrent(true);
		if (!silent) this.onChange();
	}

	scroller() {
		for (let el = this.container; el && el !== document.body; el = el.parentElement) {
			const overflow = getComputedStyle(el).overflowY;
			if (overflow === 'auto' || overflow === 'scroll') return el;
		}
		return this.container;
	}

	updateCurrent(silent) {
		if (!this.items.length || this.container.hidden) return;
		const box = this.scroller().getBoundingClientRect();
		let current = -1;
		if (this.pinned !== -1) {
			const r = this.items[this.pinned].el.getBoundingClientRect();
			if (r.bottom > box.top && r.top < box.bottom) current = this.pinned;
			else this.pinned = -1;
		}
		if (current === -1) {
			const line = box.top + 12;
			this.items.forEach((item, i) => {
				if (item.el.getBoundingClientRect().top <= line) current = i;
			});
		}
		if (current === this.current) return;
		this.current = current;
		if (!silent) this.onChange();
	}

	reveal(index) {
		this.pinned = index;
		this.items[index].el.scrollIntoView({ block: 'start' });
		this.updateCurrent();
	}

	revealTop() {
		this.pinned = -1;
		this.scroller().scrollTop = 0;
		this.updateCurrent();
	}

	dispose() {
		this.observer.disconnect();
		document.removeEventListener('scroll', this.onScroll, true);
		if (this.frame) cancelAnimationFrame(this.frame);
	}
};

/** "== x ==" lines of a WV.SourceEditor; the current section is the cursor's */
WV.Outline.EditorProvider = class {
	constructor(editor, onChange) {
		this.editor = editor;
		this.onChange = onChange;
		this.items = [];
		this.current = -1;
		this.offCursor = editor.onCursor(() => this.updateCurrent());
		this.scan(true);
	}

	scan(silent) {
		this.items = WV.outlineParse.fromWikitext(this.editor.getValue());
		this.current = -1;
		this.updateCurrent(true);
		if (!silent) this.onChange();
	}

	textChanged() {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.scan(), 300);
	}

	updateCurrent(silent) {
		const line = this.editor.getCursorLine();
		let current = -1;
		this.items.forEach((item, i) => {
			if (item.line <= line) current = i;
		});
		if (current === this.current) return;
		this.current = current;
		if (!silent) this.onChange();
	}

	reveal(index) {
		this.editor.goToLine(this.items[index].line);
		this.updateCurrent();
	}

	revealTop() {
		this.editor.goToLine(1);
		this.updateCurrent();
	}

	dispose() {
		clearTimeout(this.timer);
		this.offCursor();
	}
};

/** The 개요 section of the sidebar, and the headings part of the breadcrumb */
WV.outlinePanel = {
	element: null,
	body: null,
	renderedItems: null,
	entries: [],
	popup: null,

	create() {
		const C = WV.CONST;
		this.chevron = WV.icon('chevron', 'wv2-outline-chevron');
		this.header = WV.h('button', {
			type: 'button',
			class: 'wv2-sidebar-header wv2-outline-header',
			'aria-expanded': 'true',
			onclick: () => { if (!this.alone) this.setCollapsed(!this.collapsed); }
		}, this.chevron, WV.h('span', null, '개요'));
		this.body = WV.h('div', { class: 'wv2-outline-body', role: 'tree', 'aria-label': '개요' });
		this.sash = WV.h('div', { class: 'wv2-outline-sash', role: 'separator', 'aria-orientation': 'horizontal', title: '드래그해서 높이 조절' });
		this.element = WV.h('section', { class: 'wv2-outline' }, this.sash, this.header, this.body);
		this.collapsed = !!WV.storage.get(C.STORAGE_KEYS.OUTLINE_COLLAPSED, false);
		this.height = WV.storage.get(C.STORAGE_KEYS.OUTLINE_HEIGHT, C.OUTLINE.DEFAULT);
		this.setupSash();
		this.applyLayout();

		WV.events.on('tabs', () => this.refresh());
		WV.events.on('outline', (outline) => {
			const tab = WV.tabs.active();
			if (tab && tab.view.outline === outline) {
				this.refresh();
				WV.tabs.refreshBreadcrumb();
			}
		});
		document.addEventListener('mousedown', (e) => {
			if (this.popup && !this.popup.contains(e.target) && !(this.popupAnchor && this.popupAnchor.contains(e.target))) this.closePopup();
		}, true);
		document.addEventListener('keydown', (e) => {
			if (!this.popup) return;
			if (e.key === 'Escape') {
				e.preventDefault();
				this.closePopup();
			} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				const entries = Array.from(this.popup.querySelectorAll('.wv2-menu-entry'));
				const at = entries.indexOf(document.activeElement);
				const step = e.key === 'ArrowDown' ? 1 : -1;
				const next = at === -1 ? (step > 0 ? 0 : entries.length - 1) : (at + step + entries.length) % entries.length;
				if (entries[next]) entries[next].focus();
			}
		}, true);
		window.addEventListener('blur', () => this.closePopup());
		this.refresh();
		return this.element;
	},

	activeOutline() {
		const tab = WV.tabs.active();
		return tab ? tab.view.outline || null : undefined;
	},

	// --- Sidebar section ---

	setCollapsed(collapsed) {
		this.collapsed = collapsed;
		WV.storage.set(WV.CONST.STORAGE_KEYS.OUTLINE_COLLAPSED, collapsed);
		this.applyLayout();
		if (!collapsed) this.refresh();
	},

	/** Alone in its drawer (narrow windows, 42-narrow.js): as high as that, never folded */
	setAlone(alone) {
		if (!!this.alone === alone) return;
		this.alone = alone;
		this.applyLayout();
		this.refresh();
	},

	/** 탐색기 above it is folded (65-explorer.js): the whole sidebar is its own, no height to choose */
	setFill(fill) {
		if (!!this.fill === fill) return;
		this.fill = fill;
		this.applyLayout();
	},

	applyLayout() {
		const collapsed = this.collapsed && !this.alone;
		const whole = this.alone || this.fill;
		this.element.classList.toggle('wv2-collapsed', collapsed);
		this.header.setAttribute('aria-expanded', String(!collapsed));
		this.header.title = this.alone ? '' : collapsed ? '개요 펼치기' : '개요 접기';
		this.body.hidden = collapsed;
		this.element.classList.toggle('wv2-outline-fill', !!this.fill && !collapsed);
		this.sash.hidden = collapsed || whole;
		this.element.style.height = collapsed || whole ? '' : this.height + 'px';
	},

	setupSash() {
		this.sash.addEventListener('pointerdown', (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			const O = WV.CONST.OUTLINE;
			const startY = e.clientY;
			const startHeight = this.element.getBoundingClientRect().height;
			const sidebar = this.element.parentElement.getBoundingClientRect().height;
			const max = Math.max(O.MIN, sidebar - O.EXPLORER_MIN);
			this.sash.setPointerCapture(e.pointerId);
			this.sash.classList.add('wv2-dragging');
			const move = (ev) => {
				this.height = Math.round(Math.min(max, Math.max(O.MIN, startHeight - (ev.clientY - startY))));
				this.element.style.height = this.height + 'px';
			};
			const up = () => {
				this.sash.classList.remove('wv2-dragging');
				this.sash.removeEventListener('pointermove', move);
				this.sash.removeEventListener('pointerup', up);
				this.sash.removeEventListener('pointercancel', up);
				WV.storage.set(WV.CONST.STORAGE_KEYS.OUTLINE_HEIGHT, this.height);
			};
			this.sash.addEventListener('pointermove', move);
			this.sash.addEventListener('pointerup', up);
			this.sash.addEventListener('pointercancel', up);
		});
	},

	/** Section numbers like a table of contents: 1, 1.1, 1.2, 2 … */
	numbers(items) {
		const parents = WV.outlineParse.parents(items);
		const counts = {};
		const result = [];
		items.forEach((item, i) => {
			const p = parents[i];
			counts[p] = (counts[p] || 0) + 1;
			result.push((p === -1 ? '' : result[p] + '.') + counts[p]);
		});
		return result;
	},

	/**
	 * One line of the list: the heading (click: go there) and, when translatable,
	 * a 번역 button shown while the line is hovered (index -1: 처음 위치, the lead;
	 * 'bottom': the line under the list, 63-outline.js's look.bottom).
	 */
	row(index, indent, title, translatable, ...label) {
		const go = WV.h('button', {
			type: 'button',
			class: 'wv2-outline-item',
			style: { paddingLeft: indent + 'px' },
			title,
			onclick: () => {
				const o = this.activeOutline();
				if (!o) return;
				if (index === 'bottom') o.revealBottom();
				else if (index < 0) o.revealTop();
				else o.reveal(index);
				WV.drawers.close();
			}
		}, ...label);
		const translate = translatable ? WV.h('button', {
			type: 'button',
			class: 'wv2-outline-translate',
			title: index < 0 ? '도입부(첫 섹션 제목 앞)만 한국어로 번역' : '이 섹션(하위 섹션 포함)만 한국어로 번역',
			onclick: () => {
				const tab = WV.tabs.active();
				WV.drawers.close();
				if (tab && tab.view.translateFromOutline) tab.view.translateFromOutline(index);
			}
		}, '번역') : null;
		return WV.h('div', { class: 'wv2-outline-row', role: 'treeitem' }, go, translate);
	},

	refresh() {
		if (!this.element || (this.collapsed && !this.alone)) return;
		const outline = this.activeOutline();
		const items = outline ? outline.items : [];
		const message = outline === undefined ? '열린 탭이 없습니다.'
			: outline === null ? '이 탭에는 개요가 없습니다.'
				: outline.status || (!items.length ? '이 문서에는 섹션 제목이 없습니다.' : null);
		if (message) {
			this.renderedItems = null;
			this.entries = [];
			this.body.replaceChildren(WV.h('div', { class: 'wv2-outline-empty' }, WV.loading.status(message)));
			return;
		}
		// 번역 buttons (shown on hover) only on tabs that can translate (other Wikipedias' pages, WV.translate.supports)
		const view = WV.tabs.active().view;
		const translatable = !!(view.canTranslate && view.canTranslate());
		if (items !== this.renderedItems || translatable !== this.renderedTranslatable) {
			this.renderedItems = items;
			this.renderedTranslatable = translatable;
			const parents = WV.outlineParse.parents(items);
			const depth = [];
			const look = outline.look;
			const numbers = look.plain ? null : this.numbers(items);
			this.entries = items.map((item, i) => {
				depth[i] = parents[i] === -1 ? 0 : depth[parents[i]] + 1;
				return this.row(i, 12 + depth[i] * 14, item.text, translatable,
					numbers && WV.h('span', { class: 'wv2-outline-number' }, numbers[i]),
					WV.h('span', { class: 'wv2-outline-text' }, item.text),
					typeof item.count === 'number' && WV.h('span', { class: 'wv2-outline-count' }, item.count.toLocaleString('ko-KR')));
			});
			// 처음 위치: back to the top of the page; current while before the first heading.
			// Its 번역 translates the lead (the whole page: the tab's toolbar).
			const top = look.top || { text: '처음 위치', title: '문서 맨 위로' };
			this.topEntry = this.row(-1, 12, top.title, translatable, WV.h('span', { class: 'wv2-outline-text' }, top.text));
			this.topEntry.classList.add('wv2-outline-top');
			this.body.replaceChildren(this.topEntry, ...this.entries);
			if (look.bottom) {
				this.body.append(this.row('bottom', 12, look.bottom.title, false, WV.h('span', { class: 'wv2-outline-text' }, look.bottom.text)));
			}
		}
		const current = outline.current;
		this.topEntry.classList.toggle('wv2-current', current === -1);
		this.topEntry.setAttribute('aria-selected', String(current === -1));
		this.entries.forEach((el, i) => {
			const on = i === current;
			el.classList.toggle('wv2-current', on);
			el.setAttribute('aria-selected', String(on));
		});
		const el = current === -1 ? this.topEntry : this.entries[current];
		if (el) {
			const box = this.body.getBoundingClientRect();
			const r = el.getBoundingClientRect();
			if (r.top < box.top || r.bottom > box.bottom) el.scrollIntoView({ block: 'nearest' });
		}
	},

	// --- Breadcrumb ---

	/** The breadcrumb's parts after the page label, for view's outline */
	breadcrumbParts(outline) {
		this.closePopup();
		if (!outline || !outline.items.length) return [];
		const items = outline.items;
		const chain = WV.outlineParse.chain(items, outline.current);
		const sep = () => WV.icon('chevron', 'wv2-crumb-sep');
		if (!chain.length) {
			return [WV.h('button', {
				type: 'button',
				class: 'wv2-crumb wv2-crumb-more',
				title: '섹션 목록',
				'aria-label': '섹션 목록',
				onclick: (e) => this.openPopup(e.currentTarget, outline, -1)
			}, WV.icon('chevron'))];
		}
		const parts = [];
		chain.forEach((index) => {
			parts.push(sep(), WV.h('button', {
				type: 'button',
				class: 'wv2-crumb',
				title: items[index].text,
				onclick: (e) => this.openPopup(e.currentTarget, outline, index)
			}, items[index].text));
		});
		return parts;
	},

	/** Dropdown under a breadcrumb part: the headings beside index (same parent) */
	openPopup(anchor, outline, index) {
		if (this.popup && this.popupAnchor === anchor) {
			this.closePopup();
			return;
		}
		this.closePopup();
		const items = outline.items;
		const siblings = WV.outlineParse.siblings(items, index);
		const numbers = outline.look.plain ? null : this.numbers(items);
		const entries = siblings.map((i) => WV.h('button', {
			type: 'button',
			class: 'wv2-menu-entry' + (i === index ? ' wv2-crumb-selected' : ''),
			role: 'menuitem',
			title: items[i].text,
			onclick: () => {
				this.closePopup();
				outline.reveal(i);
			}
		},
		WV.h('span', { class: 'wv2-menu-check' }, i === index ? WV.icon('check') : null),
		numbers && WV.h('span', { class: 'wv2-outline-number' }, numbers[i]),
		WV.h('span', { class: 'wv2-menu-label' }, items[i].text)));
		this.popup = WV.h('div', { class: 'wv2-menu wv2-crumb-menu', role: 'menu' }, entries);
		this.popupAnchor = anchor;
		anchor.classList.add('wv2-open');
		const rect = anchor.getBoundingClientRect();
		this.popup.style.left = rect.left + 'px';
		this.popup.style.top = rect.bottom + 2 + 'px';
		(WV.app.root || document.body).appendChild(this.popup);
		const selected = this.popup.querySelector('.wv2-crumb-selected') || this.popup.querySelector('.wv2-menu-entry');
		if (selected) {
			selected.scrollIntoView({ block: 'nearest' });
			selected.focus();
		}
	},

	closePopup() {
		if (!this.popup) return;
		this.popup.remove();
		if (this.popupAnchor) this.popupAnchor.classList.remove('wv2-open');
		this.popup = null;
		this.popupAnchor = null;
	}
};
