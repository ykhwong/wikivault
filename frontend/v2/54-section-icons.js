// Icons beside the section headings: ✎ edits only that section (subsections included),
// 번역 translates only that section (pages of other Wikipedias than the Korean one).
// What they do is the page tab's (editSection / translateSection, 55-wiki-page.js).
//   WV.sectionIcons.forHtml(body, …)   read mode: in the heading's line, where the wiki has
//                                      its [편집] links (their section numbers are used)
//   new WV.SourceSectionIcons(editor, options)   over a WV.SourceEditor's text
//   new WV.VisualSectionIcons(frame, options)    over the visual editor's text
//
// The icons of the editors are not in the text: nothing foreign may get into it, or into
// the selection, the undo history or the clipboard. They are on a layer that lies over the
// text and lets every click through but those on the icons, placed after the end of each
// heading. CodeMirror and the visual editor can tell where that is; a <textarea> cannot, so
// its text is laid out once more in a hidden copy with the same font and width.
//
// Editor options: canEdit() / canTranslate(): which icons there are;
//   skipFirstEdit(): no ✎ at the first heading (it is the section being edited already);
//   onEdit(index, items), onTranslate(index): items are the headings of the text

WV.sectionIcons = {
	/** The icons of one heading; a function that is missing: no such icon */
	create({ onEdit, onTranslate }) {
		const button = (name, title, run) => WV.h('button', {
			type: 'button',
			class: 'wv2-section-icon wv2-section-icon-' + name,
			title,
			'aria-label': title,
			// Not the text's click: neither the focus nor the cursor moves
			onmousedown: (e) => {
				e.preventDefault();
				e.stopPropagation();
			},
			onclick: (e) => {
				e.preventDefault();
				e.stopPropagation();
				run(e);
			}
		}, WV.icon(name));
		return WV.h('span', { class: 'wv2-section-icons', contenteditable: 'false' },
			onEdit ? button('edit', '이 섹션만 편집 (하위 섹션 포함)', onEdit) : null,
			onTranslate ? button('translate', '이 섹션만 한국어로 번역 (하위 섹션 포함)', onTranslate) : null);
	},

	/** What an edit link of the wiki points to: { page, number, transcluded }, or null */
	parseLink(href) {
		let query;
		try {
			query = new URL(href, 'https://wiki.invalid').searchParams;
		} catch (e) {
			return null;
		}
		const m = /^(T-)?(\d+)$/.exec(query.get('section') || '');
		if (!m || !query.get('title')) return null;
		// T-1: the first section of the page (title) that is shown inside this one
		return { page: query.get('title').replace(/_/g, ' '), number: Number(m[2]), transcluded: !!m[1] };
	},

	/**
	 * Puts icons in place of the wiki's section edit links (or takes the links away).
	 * Headings made by templates have no link, so no icons.
	 * @param {HTMLElement} body the page's rendered text
	 * @param {Object} [actions] none: only take the links away
	 *   canEdit, canTranslate: booleans; onEdit(target), onTranslate(target)
	 *   target: { page, number, transcluded, level, text }
	 */
	forHtml(body, actions) {
		body.querySelectorAll('.mw-editsection').forEach((el) => {
			const link = el.querySelector('a[href*="section="]');
			const target = actions && link ? this.parseLink(link.getAttribute('href')) : null;
			const box = el.closest('.mw-heading') || el.parentElement;
			const heading = box.matches('h1, h2, h3, h4, h5, h6') ? box : box.querySelector('h1, h2, h3, h4, h5, h6');
			if (target && heading) {
				const copy = heading.cloneNode(true);
				copy.querySelectorAll('.mw-editsection, .mw-headline-number').forEach((x) => x.remove());
				target.level = Number(heading.tagName.slice(1));
				target.text = copy.textContent.replace(/\s+/g, ' ').trim();
				// Another page's section: whether it may be edited is for its own tab to say
				const icons = this.create({
					onEdit: (actions.canEdit || target.transcluded) && (() => actions.onEdit(target)),
					onTranslate: actions.canTranslate && !target.transcluded && (() => actions.onTranslate(target))
				});
				if (icons.firstChild) {
					icons.classList.add('mw-editsection'); // not part of the heading's text (63-outline.js)
					el.replaceWith(icons);
					return;
				}
			}
			el.remove();
		});
	}
};

/** What the layers of both editors share: a set of icons per heading, placed by place() */
WV.SectionIconLayer = class {
	constructor(options) {
		this.options = options;
		this.layer = WV.h('div', { class: 'wv2-section-layer' });
		this.icons = [];
		this.key = null;
	}

	/** Draws the icons again if the headings or what can be done with them changed */
	setItems(items) {
		this.items = items;
		const o = this.options;
		const edit = o.canEdit();
		const translate = o.canTranslate();
		const skip = !!(o.skipFirstEdit && o.skipFirstEdit());
		const key = [items.length, edit, translate, skip].join();
		if (key === this.key) return;
		this.key = key;
		this.icons = !edit && !translate ? [] : items.map((item, i) => WV.sectionIcons.create({
			onEdit: edit && !(skip && i === 0) && (() => o.onEdit(i, this.items)),
			onTranslate: translate && (() => o.onTranslate(i, this.items))
		}));
		this.layer.replaceChildren(...this.icons);
	}

	/**
	 * Puts the icons of a heading after its end; at: null hides them.
	 * @param {{x: number, top: number, bottom: number}|null} at in the layer's coordinates
	 * @param {number} right where the text ends: the icons stay inside
	 */
	place(i, at, right) {
		const el = this.icons[i];
		if (!at) {
			el.style.display = 'none';
			return;
		}
		el.style.display = '';
		const width = el.childElementCount * 22;
		el.style.left = Math.round(Math.max(0, Math.min(at.x + 8, right - width - 4))) + 'px';
		el.style.top = Math.round((at.top + at.bottom) / 2) + 'px';
	}
};

WV.SourceSectionIcons = class extends WV.SectionIconLayer {
	constructor(editor, options) {
		super(options);
		this.editor = editor;
		this.layer.classList.add('wv2-section-layer-source');
		editor.wrapper.append(this.layer);
		this.offLayout = editor.onLayout(() => this.schedule(100));
		// Capture: neither of the two scrolling elements' events bubble
		this.onScroll = () => this.schedule(0, true);
		editor.wrapper.addEventListener('scroll', this.onScroll, true);
		this.observer = new ResizeObserver(() => this.schedule(0));
		this.observer.observe(editor.wrapper);
		this.observer.observe(editor.textarea); // the toolbar unfolds: only the text's size changes
		this.schedule(0);
	}

	/** delay: in ms, 0: the next frame. scrolled: only the position changed */
	schedule(delay, scrolled) {
		if (!scrolled) this.stale = true;
		if (delay) {
			clearTimeout(this.timer);
			this.timer = setTimeout(() => this.schedule(0), delay);
			return;
		}
		if (this.frame) return;
		this.frame = requestAnimationFrame(() => {
			this.frame = null;
			this.update();
		});
	}

	update() {
		const view = this.editor.view();
		const box = view ? view.scrollDOM : this.editor.textarea;
		if (!box.clientWidth || !this.editor.wrapper.isConnected) return; // hidden: resized when shown
		if (this.stale) {
			this.text = this.editor.getValue();
			this.setItems(WV.outlineParse.fromWikitext(this.text));
		}
		// The layer lies exactly over what is seen of the text (without its scroll bars)
		const rect = box.getBoundingClientRect();
		const outer = this.editor.wrapper.getBoundingClientRect();
		Object.assign(this.layer.style, {
			left: rect.left + box.clientLeft - outer.left + 'px',
			top: rect.top + box.clientTop - outer.top + 'px',
			width: box.clientWidth + 'px',
			height: box.clientHeight + 'px'
		});
		if (this.icons.length) {
			if (view) this.placeInCodeMirror(view, rect);
			else this.placeInTextarea(box);
		}
		this.stale = false;
	}

	placeInCodeMirror(view, rect) {
		const doc = view.state.doc;
		this.items.forEach((item, i) => {
			// Lines that are not drawn have no coordinates. (The text can be newer than the
			// headings for a moment)
			const at = item.line <= doc.lines ? view.coordsAtPos(doc.line(item.line).to, -1) : null;
			this.place(i, at && {
				x: at.right - rect.left,
				top: at.top - rect.top,
				bottom: at.bottom - rect.top
			}, view.scrollDOM.clientWidth);
		});
	}

	placeInTextarea(textarea) {
		if (this.stale || !this.ends) this.ends = this.measure(textarea);
		this.items.forEach((item, i) => {
			const end = this.ends[i];
			const top = end.top - textarea.scrollTop;
			const shown = top > -end.height && top < textarea.clientHeight;
			this.place(i, shown ? { x: end.x - textarea.scrollLeft, top, bottom: top + end.height } : null, textarea.clientWidth);
		});
	}

	/** Where the heading lines end in the textarea's text, from a copy laid out the same way */
	measure(textarea) {
		const style = getComputedStyle(textarea);
		const copy = document.createElement('div');
		['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'fontStretch', 'fontKerning',
			'fontFeatureSettings', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform',
			'tabSize', 'whiteSpace', 'wordBreak', 'overflowWrap', 'lineBreak', 'direction',
			'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].forEach((name) => {
			copy.style[name] = style[name];
		});
		copy.lang = textarea.lang;
		copy.className = 'wv2-section-measure';
		copy.setAttribute('aria-hidden', 'true');
		copy.style.width = textarea.clientWidth + 'px';
		const lines = this.text.split('\n');
		let from = 0;
		const marks = this.items.map((item) => {
			const mark = document.createElement('span');
			mark.textContent = '\u200b';
			copy.append((from ? '\n' : '') + lines.slice(from, item.line).join('\n'), mark);
			from = item.line;
			return mark;
		});
		this.editor.wrapper.append(copy);
		const box = copy.getBoundingClientRect();
		const ends = marks.map((mark) => {
			const r = mark.getBoundingClientRect();
			return { x: r.left - box.left, top: r.top - box.top, height: r.height };
		});
		copy.remove();
		return ends;
	}

	destroy() {
		clearTimeout(this.timer);
		cancelAnimationFrame(this.frame);
		this.offLayout();
		this.observer.disconnect();
		this.editor.wrapper.removeEventListener('scroll', this.onScroll, true);
		this.layer.remove();
	}
};

/** Over the visual editor in frame (WV.VisualFrame); a new one for every surface it opens */
WV.VisualSectionIcons = class extends WV.SectionIconLayer {
	constructor(frame, options) {
		super(options);
		const surface = frame.surface();
		const win = frame.iframe.contentWindow;
		this.model = surface.getModel();
		this.view = surface.getView();
		this.root = this.view.$attachedRootNode[0];
		this.addStyles(win.document);
		// Beside the editable element, in what scrolls with it
		this.view.$element[0].append(this.layer);
		this.onUpdate = () => {
			clearTimeout(this.timer);
			this.timer = setTimeout(() => this.update(), 100);
		};
		this.model.on('documentUpdate', this.onUpdate);
		// Pictures and templates that come in later, the window's width
		this.observer = new win.ResizeObserver(this.onUpdate);
		this.observer.observe(this.root);
		this.update();
	}

	addStyles(doc) {
		if (doc.getElementById('wv2-section-icon-styles')) return;
		const style = doc.createElement('style');
		style.id = 'wv2-section-icon-styles';
		style.textContent = WV.SECTION_ICON_CSS;
		doc.head.append(style);
	}

	/** Every heading of the document (as the wikitext has them), those of the open section with el */
	headings() {
		const doc = this.model.getDocument();
		const rootView = this.view.getDocument().getDocumentNode();
		return doc.getNodesByType('mwHeading', true).map((node) => {
			const range = node.getRange();
			const shown = rootView.getNodeFromOffset(range.start);
			const el = shown && shown.$element && shown.$element[0];
			return {
				level: node.getAttribute('level'),
				text: doc.data.getText(false, range).replace(/\s+/g, ' ').trim(),
				el: el && this.root.contains(el) ? el : null
			};
		}).filter((item) => item.text);
	}

	update() {
		if (!this.root.isConnected) return;
		const items = this.headings();
		this.setItems(items);
		if (!this.icons.length) return;
		const origin = this.layer.getBoundingClientRect();
		const right = this.root.getBoundingClientRect().right - origin.left;
		const first = items.find((item) => item.el);
		const skip = this.options.skipFirstEdit();
		items.forEach((item, i) => {
			if (!item.el || (skip && item === first)) {
				this.place(i, null);
				return;
			}
			const range = item.el.ownerDocument.createRange();
			range.selectNodeContents(item.el);
			const rects = range.getClientRects();
			const end = rects[rects.length - 1] || item.el.getBoundingClientRect();
			this.place(i, { x: end.right - origin.left, top: end.top - origin.top, bottom: end.bottom - origin.top }, right);
		});
	}

	destroy() {
		clearTimeout(this.timer);
		this.observer.disconnect();
		this.model.off('documentUpdate', this.onUpdate);
		this.layer.remove();
	}
};
