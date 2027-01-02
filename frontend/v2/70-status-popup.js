// The boxes of the status bar. Every item there that shows a number opens one with a click,
// and what the box shows is read again when it opens (70-statusbar.js).
//
//   WV.statusPopup  the box itself: above its item, one at a time, closed by a click outside,
//                   Escape, or a second click on the item. Also used by 71-notifications.js, and
//                   by 54-edit-notices.js under its icon.
//   WV.infoPopup    a box with numbers: heading, when they were read, a refresh icon, the
//                   numbers, and a line when they could not be read

WV.statusPopup = {
	MARGIN: 8, // to the edges of the window

	el: null,
	anchor: null,
	align: 'right',
	below: false,
	onClose: null,

	/** Is the box of this item open? */
	isOpen(anchor) {
		return !!this.el && this.anchor === anchor;
	},

	/**
	 * @param {Element} anchor the item of the status bar
	 * @param {{ label: string, className?: string, align?: 'left'|'right', below?: boolean, onClose?: Function }} options
	 *   align: the edges of the item and the box that are together;
	 *   below: under the item, for one at the top of the window
	 * @param {...Element} children
	 * @returns {Element} the box
	 */
	open(anchor, { label, className, align = 'right', below = false, onClose }, ...children) {
		this.close();
		this.anchor = anchor;
		this.align = align;
		this.below = below;
		this.onClose = onClose || null;
		this.el = WV.h('div', {
			class: 'wv2-notif-popup' + (className ? ' ' + className : ''), role: 'dialog', 'aria-label': label
		}, ...children);
		(document.getElementById('wv2-root') || document.body).appendChild(this.el);
		anchor.classList.add('wv2-selected');
		anchor.setAttribute('aria-expanded', 'true');
		this.onDocDown = (e) => {
			if (!this.el.contains(e.target) && !anchor.contains(e.target)) this.close();
		};
		this.onKey = (e) => {
			if (e.key !== 'Escape') return;
			if (this.el.contains(document.activeElement)) anchor.focus();
			this.close();
		};
		this.onResize = () => this.place();
		document.addEventListener('mousedown', this.onDocDown, true);
		document.addEventListener('keydown', this.onKey, true);
		window.addEventListener('resize', this.onResize);
		this.place();
		return this.el;
	},

	// Above (or below) the item, inside the window. (On a phone the style sheet puts it at the bottom.)
	place() {
		if (!this.el) return;
		// The item went away: narrower window, login lost
		if (!this.anchor.getClientRects().length) {
			this.close();
			return;
		}
		const r = this.anchor.getBoundingClientRect();
		const most = window.innerWidth - this.el.offsetWidth - this.MARGIN;
		const inside = (distance) => Math.max(this.MARGIN, Math.min(distance, most)) + 'px';
		if (this.below) {
			this.el.style.top = r.bottom + 2 + 'px';
			this.el.style.maxHeight = 'min(70vh, 560px, ' + Math.max(120, window.innerHeight - r.bottom - this.MARGIN) + 'px)';
		} else {
			this.el.style.bottom = Math.max(4, window.innerHeight - r.top + 2) + 'px';
		}
		if (this.align === 'left') this.el.style.left = inside(r.left);
		else this.el.style.right = inside(window.innerWidth - r.right);
	},

	close() {
		if (!this.el) return;
		const { anchor, onClose } = this;
		this.el.remove();
		this.el = null;
		this.anchor = null;
		this.onClose = null;
		anchor.classList.remove('wv2-selected');
		anchor.setAttribute('aria-expanded', 'false');
		document.removeEventListener('mousedown', this.onDocDown, true);
		document.removeEventListener('keydown', this.onKey, true);
		window.removeEventListener('resize', this.onResize);
		if (onClose) onClose();
	}
};

/**
 * What a box with numbers shows:
 * {
 *   label: heading,
 *   align: see WV.statusPopup.open,
 *   readAt(): when the numbers were read (ms since the epoch), null: not yet,
 *   content(): elements with the numbers known now,
 *   refresh(): reads them again; a promise of whether that worked,
 *   foot(): elements for the line at the bottom (optional)
 * }
 */
WV.infoPopup = {
	spec: null,
	token: 0,

	toggle(spec, anchor) {
		if (WV.statusPopup.isOpen(anchor)) {
			WV.statusPopup.close();
			return;
		}
		this.timeEl = WV.h('span', { class: 'wv2-info-time' });
		this.refreshButton = WV.h('button', {
			type: 'button',
			class: 'wv2-lang-edit wv2-info-refresh',
			title: '새로 고침',
			'aria-label': '새로 고침',
			onclick: () => this.reload()
		}, WV.icon('refresh'));
		this.bodyEl = WV.h('div', { class: 'wv2-info-body' });
		this.errorEl = WV.h('div', { class: 'wv2-info-error', role: 'status' });
		const foot = spec.foot ? spec.foot() : [];
		WV.statusPopup.open(anchor, {
			label: spec.label,
			className: 'wv2-info-popup',
			align: spec.align,
			onClose: () => {
				this.token++;
				this.spec = null;
			}
		},
		WV.h('div', { class: 'wv2-notif-head' }, WV.h('strong', null, spec.label), this.timeEl, this.refreshButton),
		this.bodyEl,
		this.errorEl,
		foot.length ? WV.h('div', { class: 'wv2-notif-foot' }, ...foot) : null);
		this.spec = spec;
		this.draw(spec);
		this.reload();
	},

	/** New numbers of a box: shown if it is the open one */
	draw(spec) {
		if (!this.spec || this.spec !== spec) return;
		const readAt = spec.readAt();
		this.timeEl.textContent = readAt ? this.time(readAt) + ' 조회' : '';
		this.timeEl.title = readAt ? new Date(readAt).toLocaleString('ko-KR') : '';
		this.bodyEl.replaceChildren(...spec.content());
		WV.statusPopup.place(); // the item may have moved with its text
	},

	async reload() {
		const spec = this.spec;
		if (!spec || this.refreshButton.getAttribute('aria-busy')) return;
		const token = ++this.token;
		this.refreshButton.setAttribute('aria-busy', 'true');
		const done = await spec.refresh();
		if (token !== this.token) return; // closed meanwhile
		this.refreshButton.removeAttribute('aria-busy');
		// Numbers shown before stay, with the time they were read
		this.errorEl.textContent = done ? '' : '새로 고치지 못했습니다. 잠시 후 다시 시도해 주세요.';
		this.draw(spec);
	},

	/** "13:05", with the date when that was another day */
	time(ms) {
		const date = new Date(ms);
		const today = date.toDateString() === new Date().toDateString();
		return date.toLocaleString('ko-KR', Object.assign(
			today ? {} : { month: 'long', day: 'numeric' },
			{ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
	}
};
