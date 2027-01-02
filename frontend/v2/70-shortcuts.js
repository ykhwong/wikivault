// 바로 가기: kowiki's own collection of links for its community (help, 사랑방, requests, logs…),
// which 특수:최근바뀜 has folded under "다른 검토 도구". A button at the left of the status bar
// opens them in a box (WV.statusPopup); on a phone they are in the ☰ (sheetItem).
//
// The links come from the wiki's page (미디어위키:Recentchangestext, read by
// 29-shortcuts-text.js), so that editing it there is enough. They are read when first
// wanted and kept in the browser for the day: some lead to the page of this month or week.
// If they cannot be read, yesterday's are shown, or else a link to the wiki's page.

WV.shortcuts = {
	LABEL: '바로 가기',
	PAGE: '미디어위키:Recentchangestext',
	running: null,
	token: 0,

	button() {
		const button = WV.h('button', {
			type: 'button',
			class: 'wv2-status-item wv2-status-shortcuts',
			title: '바로 가기: 위키백과의 도움말, 토론, 요청 문서',
			'aria-label': this.LABEL,
			'aria-haspopup': 'dialog',
			'aria-expanded': 'false',
			onclick: () => this.toggle(button)
		}, WV.icon('signpost'), WV.h('span', { class: 'wv2-status-long' }, this.LABEL));
		return button;
	},

	// --- The links ---

	/** The sections read today, or null */
	known() {
		const kept = this.kept();
		return kept && WV.shortcutsText.day(kept.time) === WV.shortcutsText.day(Date.now()) ? kept.sections : null;
	},

	kept() {
		const kept = WV.storage.get(WV.CONST.STORAGE_KEYS.SHORTCUTS, null);
		return kept && Number.isFinite(kept.time) && Array.isArray(kept.sections) && kept.sections.length ? kept : null;
	},

	/** @returns {Promise<Object[]|null>} the sections, null: they could not be read */
	load() {
		const known = this.known();
		if (known) return Promise.resolve(known);
		if (!this.running) {
			this.running = this.read().catch((e) => {
				console.warn('WikiVault v2: failed to load the shortcuts', e);
				const kept = this.kept();
				return kept ? kept.sections : null;
			}).finally(() => {
				this.running = null;
			});
		}
		return this.running;
	},

	async read() {
		const wiki = WV.CONST.HOME_WIKI;
		const res = await WV.wiki.api(wiki).get({
			action: 'parse',
			// Not page=…: its HTML may be one from before the month or the week changed
			text: '{{' + this.PAGE + '}}',
			title: this.PAGE,
			contentmodel: 'wikitext',
			prop: 'text',
			disablelimitreport: 1,
			formatversion: 2
		});
		// A document of its own: nothing in it is loaded or run
		const doc = new DOMParser().parseFromString(res.parse.text, 'text/html');
		const sections = WV.shortcutsText.parse(doc.body, 'https://' + WV.wiki.host(wiki) + '/');
		if (!sections.length) throw new Error('No links found in ' + this.PAGE);
		WV.storage.set(WV.CONST.STORAGE_KEYS.SHORTCUTS, { time: Date.now(), sections });
		return sections;
	},

	/** Opens a link as a tab; what no tab can show in the browser */
	open(href) {
		const uri = WV.wikiHtml.uriFromUrl(href, WV.CONST.HOME_WIKI);
		if (uri) WV.redirects.open(uri);
		else WV.openExternal(href);
	},

	// --- The box ---

	toggle(anchor) {
		if (WV.statusPopup.isOpen(anchor)) {
			WV.statusPopup.close();
			return;
		}
		const known = this.known();
		const body = WV.h('div', { class: 'wv2-shortcuts-body' }, known ? this.rows(known) : WV.loading.bar());
		WV.statusPopup.open(anchor, {
			label: this.LABEL,
			className: 'wv2-shortcuts-popup',
			align: 'left',
			onClose: () => { this.token++; }
		}, WV.h('div', { class: 'wv2-notif-head' }, WV.h('strong', null, this.LABEL)), body);
		if (known) return;
		const token = ++this.token;
		this.load().then((sections) => {
			if (token !== this.token) return; // closed meanwhile
			body.replaceChildren(...(sections ? this.rows(sections) : [this.failed()]));
			WV.statusPopup.place();
		});
	},

	rows(sections) {
		return sections.map((section) => WV.h('section', { class: 'wv2-shortcuts-row' },
			WV.h('h3', null, this.parts(section)),
			this.list(section.items)));
	},

	list(items) {
		return WV.h('ul', null, items.map((item) => WV.h('li', null,
			WV.h('span', { class: 'wv2-shortcuts-item' }, this.parts(item)),
			item.items.length ? this.list(item.items) : null)));
	},

	parts(item) {
		return item.parts.map((part) => (part.href ? this.link(part.href, part.text) : part.text));
	},

	link(href, text) {
		return WV.h('a', {
			href,
			target: '_blank', // Ctrl+click and the like; the box stays for the next one
			rel: 'noopener',
			onclick: (e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
				e.preventDefault();
				WV.statusPopup.close();
				this.open(href);
			}
		}, text);
	},

	failed() {
		return WV.h('p', { class: 'wv2-shortcuts-failed' }, '바로 가기를 불러오지 못했습니다. ',
			this.link(WV.wikiUrl(WV.CONST.HOME_WIKI, this.PAGE), '위키백과의 원본 문서 열기'));
	},

	// --- ☰ of a phone ---

	/** For sheetExtras (80-shell.js): the sections folded under 바로 가기, their links under them */
	sheetItem(menubar) {
		const entry = ({ label, href }) => ({ label, tooltip: null, run: () => this.open(href) });
		const groups = (sections) => (sections
			? sections.map((section) => ({
				label: WV.shortcutsText.plain(section),
				submenu: () => WV.shortcutsText.lines(section).map(entry)
			}))
			: [entry({ label: '불러오지 못함: 원본 문서 열기', href: WV.wikiUrl(WV.CONST.HOME_WIKI, this.PAGE) })]);
		return menubar.sheetGroup(this.LABEL, () => {
			const known = this.known();
			return known ? groups(known) : this.load().then(groups);
		});
	}
};
