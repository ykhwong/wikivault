// Edit notices in the source editor: what the wiki shows above its own edit form (틀:편집 안내
// of 위키백과:사랑방, 새 문서 안내, 보호 안내, the warning of users who are not logged in …).
// The visual editor has them behind the ⚠ of its toolbar; WikiEditor has nothing for them, so
// the source editor gets the same here: a ⚠ in its toolbar with a box that opens by itself
// the first time, and no icon on pages without notices.
//
//   const notices = new WV.EditNotices(view)   one for a page tab (55-wiki-page.js)
//   notices.load()           asks the wiki, once for each revision of the tab
//   notices.show(editor)     source mode shows this WV.SourceEditor
//   notices.update()         the tab, or its source mode, was left or came back
//
// The texts come from the wiki's API with the settings the visual editor asks with, so both
// show the same ones.

WV.editNotices = {
	/** What the visual editor leaves out (ApiVisualEditor.php) */
	SKIP: ['editpage-head-copy-warn', 'editnotice-notext'],

	/** Not seen by the reader: styles, links for administrators, what a template hides */
	UNSEEN: 'style, script, link, .editnotice-link, .editnotice-redlink, .mbox-image, .mbox-imageright, [style*="display:none"], [style*="display: none"]',

	/** @returns {Promise<{key: string, html: string}[]>} */
	async fetch(wiki, title) {
		const res = await WV.wiki.call(WV.wiki.api(wiki).get({
			action: 'query',
			titles: title,
			prop: 'info',
			inprop: 'editintro',
			ineditintrostyle: 'lessframes',
			ineditintroskip: this.SKIP,
			uselang: mw.config.get('wgUserLanguage'),
			formatversion: 2
		}));
		const page = ((res.query && res.query.pages) || [])[0];
		const intro = (page && page.editintro) || {};
		return Object.keys(intro)
			.map((key) => ({ key, html: intro[key] }))
			.filter(({ html }) => typeof html === 'string' && this.hasText(html));
	},

	/** Would the box have something to show for it? */
	hasText(html) {
		const body = new DOMParser().parseFromString(html, 'text/html').body;
		body.querySelectorAll(this.UNSEEN).forEach((el) => el.remove());
		return !!body.textContent.trim() || !!body.querySelector('img');
	},

	/** The notices, one under the other; onLeave(): a link in them opened a tab */
	draw(wiki, notices, onLeave) {
		WV.wikiHtml.loadStyles([], notices.map(({ html }) => html).join(''));
		const list = WV.h('div', { class: 'wv2-wiki-html wv2-edit-notices' }, notices.map(({ key, html }) => {
			const item = WV.h('div', { class: 'wv2-edit-notice' });
			item.innerHTML = html; // from the wiki, as the page texts are
			// 로그인, 계정 만들기: only the wiki's own pages can do that
			if (key === 'anoneditwarning') {
				item.querySelectorAll('a[href]').forEach((a) => Object.assign(a, { target: '_blank', rel: 'noopener' }));
				item.addEventListener('click', (e) => e.stopPropagation());
			}
			return item;
		}));
		WV.wikiHtml.fixLinks(list, wiki);
		list.addEventListener('click', (e) => {
			if (e.defaultPrevented && e.target.closest('a[href]')) onLeave();
		});
		return list;
	}
};

WV.EditNotices = class {
	constructor(view) {
		this.view = view;
		this.list = [];
		this.doc = null;     // the Document (26-spaces.js) the list was asked for
		this.opened = false; // the box opens by itself only once
		this.button = WV.h('button', {
			type: 'button',
			class: 'wv2-edit-notices-button',
			'aria-haspopup': 'dialog',
			'aria-expanded': 'false',
			onclick: () => this.toggle()
		}, WV.icon('warning'));
		this.offTabs = WV.events.on('tabs', () => this.update());
	}

	/** @returns {Promise<void>} never rejects: without notices the editor works as ever */
	load() {
		const doc = this.view.doc;
		// Without edit rights the source is only read
		if (!this.view.canEdit()) return Promise.resolve();
		if (this.doc !== doc) {
			this.doc = doc;
			this.loading = WV.editNotices.fetch(this.view.wiki, doc.title).then((list) => {
				if (this.doc === doc) this.list = list;
			}, (e) => {
				console.warn('WikiVault v2: failed to read the edit notices', doc.title, e);
				if (this.doc === doc) this.doc = null; // asked again next time
			});
		}
		return this.loading;
	}

	async show(editor) {
		await this.load();
		if (this.view.mode !== 'source' || this.view.activeEditor() !== editor) return;
		if (!this.list.length) {
			this.close();
			this.button.remove();
			return;
		}
		this.button.title = this.label();
		this.button.setAttribute('aria-label', this.label());
		editor.addTool(this.button);
		this.update();
	}

	/** As the visual editor says it */
	label() {
		return '알림 ' + this.list.length + '개';
	}

	visible() {
		return this.button.isConnected && this.button.getClientRects().length > 0;
	}

	/** Opens the box if it is still to be seen, closes one whose icon is gone from the screen */
	update() {
		if (!this.visible()) this.close();
		else if (!this.opened && !WV.statusPopup.el) this.open();
	}

	toggle() {
		if (WV.statusPopup.isOpen(this.button)) this.close();
		else this.open();
	}

	open() {
		this.opened = true;
		const list = WV.editNotices.draw(this.view.wiki, this.list, () => this.close());
		// The cursor stays in the text: the box may have opened by itself
		WV.statusPopup.open(this.button, { label: this.label(), className: 'wv2-edit-notices-popup', below: true },
			WV.h('div', { class: 'wv2-notif-head' },
				WV.h('strong', null, this.label()),
				WV.h('button', {
					type: 'button',
					class: 'wv2-icon-button',
					title: '닫기',
					'aria-label': '닫기',
					onclick: () => this.close()
				}, WV.icon('close'))),
			list);
		WV.wikiHtml.activate(list);
	}

	close() {
		if (WV.statusPopup.isOpen(this.button)) WV.statusPopup.close();
	}

	dispose() {
		this.offTabs();
		this.close();
	}
};
