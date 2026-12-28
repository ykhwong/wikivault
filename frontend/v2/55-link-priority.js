// 링크 중요도: in read mode of other Wikipedias' pages, marks the links to articles that
// have no Korean page with their translation priority (the bars of the explorer,
// WV.explorer.priority). Links with a Korean page get no mark; its title is in their tooltip.
//   WV.linkPriority    the lookup: every link of a page at once (generator=links, 500 per
//                      request and language), never link by link
//   WV.LinkPriorityMarks  the toolbar button and the marks of one page tab (55-wiki-page.js)
// A redirect is judged by the page it leads to. When it leads to a section of a page that
// Korean Wikipedia has, its subject may still have no Korean page: that gets its own mark.

WV.linkPriority = {
	/** Requests per language at most (500 links each) */
	MAX_PARTS: 20,

	supports(wiki) {
		return !WV.wiki.isHome(wiki);
	},

	/**
	 * The articles a page links to: Map title -> { count, ko, langs, target, section }.
	 * count, ko, langs: as WV.explorer.fetchLangs; target: the page a redirect leads to,
	 * section: the section there; both null for ordinary links. Missing pages are left out.
	 */
	async fetch(wiki, title) {
		const own = WV.CONST.WIKIS[wiki].lang;
		const others = WV.CONST.PRIORITY_LANGS.filter((l) => l !== own);
		const [main, ...extra] = await Promise.all(['ko', ...others].map((l) => this.linked(wiki, title, l)));
		const infos = new Map();
		main.pages.forEach((p, name) => {
			if (p.missing || p.invalid) return;
			const langs = {};
			WV.CONST.PRIORITY_LANGS.forEach((l) => { langs[l] = l === own; });
			others.forEach((l, i) => {
				const page = extra[i].pages.get(name);
				langs[l] = !!(page && page.link);
			});
			infos.set(name, { count: p.count, ko: p.link, langs, target: null, section: null });
		});
		main.redirects.forEach((first, from) => {
			let to = first;
			for (let i = 0; i < 3 && main.redirects.has(to.title); i++) to = main.redirects.get(to.title);
			const info = infos.get(to.title);
			if (info) infos.set(from, Object.assign({}, info, { target: to.title, section: to.section }));
		});
		return infos;
	},

	/** Which of the linked articles have a page in lang, over all parts of the answer */
	async linked(wiki, title, lang) {
		const pages = new Map();
		const redirects = new Map();
		let more = {};
		for (let part = 0; more && part < this.MAX_PARTS; part++) {
			const res = await WV.wiki.call(WV.wiki.api(wiki).get(Object.assign({
				action: 'query',
				generator: 'links',
				titles: title,
				gplnamespace: 0,
				gpllimit: 'max',
				redirects: 1,
				prop: lang === 'ko' ? 'langlinks|langlinkscount' : 'langlinks',
				lllang: lang,
				lllimit: 'max',
				formatversion: 2
			}, more)));
			const q = res.query || {};
			(q.redirects || []).forEach((r) => redirects.set(r.from, { title: r.to, section: r.tofragment || null }));
			// A page may come again in a later part, with what the first one had no room for
			(q.pages || []).forEach((p) => {
				const known = pages.get(p.title) || { link: null, count: 0, missing: !!p.missing, invalid: !!p.invalid };
				if (p.langlinks && p.langlinks[0]) known.link = p.langlinks[0].title;
				if (p.langlinkscount) known.count = p.langlinkscount;
				pages.set(p.title, known);
			});
			more = res.continue || null;
		}
		return { pages, redirects };
	},

	/**
	 * What to show at a link: { mark: a SUGGEST_CATEGORIES entry, 'section' or null, tip }
	 */
	describe(info, wiki) {
		const cat = WV.explorer.priority(info, wiki);
		const leads = info.target
			? '"' + info.target + '" 문서' + (info.section ? '의 "' + info.section.replace(/_/g, ' ') + '" 섹션으로' : '로') + ' 넘겨주기'
			: null;
		if (cat) {
			const names = { en: '영어', ja: '일본어', zh: '중국어' };
			const has = WV.CONST.PRIORITY_LANGS.filter((l) => info.langs[l]).map((l) => names[l]);
			return {
				mark: cat,
				tip: ['한국어 문서 없음 · 번역 ' + cat.label,
					(has.length ? has.join('·') + '판에 있음 · ' : '') + '다른 언어 ' + info.count + '개', leads].filter(Boolean).join('\n')
			};
		}
		if (info.ko && info.section) {
			return { mark: 'section', tip: leads + '\n그 문서는 한국어 "' + info.ko + '"에 있지만, 이 주제의 한국어 문서는 따로 없을 수 있습니다' };
		}
		return { mark: null, tip: info.ko ? '한국어: ' + info.ko : null };
	},

	/** The article a link of the text leads to, or null (pictures, red links, 편집, other sites…) */
	titleOf(a, wiki) {
		if (!a.textContent.trim() || a.matches('.new, .extiw, .external, .mw-selflink') || a.closest('.mw-editsection')) return null;
		const uri = WV.wikiHtml.uriFromUrl(a.href, wiki);
		const parsed = uri && WV.uri.parse(uri);
		return parsed && parsed.title && !WV.isSpecialTitle(parsed.title, wiki) ? parsed.title : null;
	}
};

WV.LinkPriorityMarks = class {
	/** view: the page tab (WV.WikiPageView): wiki, doc, readEl */
	constructor(view) {
		this.view = view;
		this.on = WV.storage.get(WV.CONST.STORAGE_KEYS.LINK_PRIORITY, false);
		this.token = 0;
		this.ready = false; // is the text there?
		this.button = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-link-priority-button',
			hidden: true,
			onclick: () => this.toggle()
		}, WV.icon('priorityHigh'), '링크 중요도');
		this.updateButton();
	}

	updateButton(tip) {
		this.button.classList.toggle('wv2-selected', this.on);
		this.button.setAttribute('aria-pressed', String(this.on));
		this.button.title = tip || '한국어 문서가 없는 링크에 번역 중요도 표시';
	}

	/** The button belongs to read mode of an existing page */
	setVisible(visible) {
		this.button.hidden = !visible;
	}

	toggle() {
		this.on = !this.on;
		WV.storage.set(WV.CONST.STORAGE_KEYS.LINK_PRIORITY, this.on);
		this.updateButton();
		if (this.on) this.show(true);
		else this.clear();
	}

	/** The text was drawn anew, without marks (its links may have changed) */
	rendered() {
		this.ready = true;
		this.infos = null;
		if (this.on) this.show(false);
	}

	/** asked: by the button, not because the setting is on (then a page with nothing to mark says so) */
	async show(asked) {
		if (!this.ready) return; // rendered() comes
		const token = ++this.token;
		this.button.classList.add('wv2-busy');
		this.button.setAttribute('aria-busy', 'true');
		try {
			const infos = this.infos || await WV.linkPriority.fetch(this.view.wiki, this.view.doc.title);
			if (token !== this.token) return;
			this.infos = infos;
			this.mark(asked);
		} catch (e) {
			if (token !== this.token) return;
			console.warn('WikiVault v2: link priorities failed', e);
			WV.notify('링크 중요도를 불러오지 못했습니다. (' + ((e && e.message) || e) + ')', { type: 'error' });
			// Off in this tab, so that the button tries again; the setting stays
			this.on = false;
			this.updateButton();
		} finally {
			if (token === this.token) this.idle();
		}
	}

	idle() {
		this.button.classList.remove('wv2-busy');
		this.button.removeAttribute('aria-busy');
	}

	mark(asked) {
		const body = this.view.readEl.querySelector('.wv2-wiki-html .mw-body-content');
		if (!body) return;
		this.removeMarks();
		const { wiki } = this.view;
		const found = new Map(); // title -> category, each article counted once
		body.querySelectorAll('a[href]').forEach((a) => {
			const title = WV.linkPriority.titleOf(a, wiki);
			const info = title && this.infos.get(title);
			if (!info) return;
			const { mark, tip } = WV.linkPriority.describe(info, wiki);
			if (tip) {
				a.dataset.wv2LinkTitle = a.title;
				a.title = a.title ? a.title + '\n' + tip : tip;
			}
			if (!mark) return;
			const section = mark === 'section';
			if (!section) found.set(info.target || title, mark);
			a.append(WV.h('span', {
				class: 'wv2-link-mark ' + (section ? 'wv2-link-mark-section' : 'wv2-priority ' + mark.className),
				role: 'img',
				'aria-label': section ? '섹션으로 넘겨주기' : '한국어 문서 없음, 번역 ' + mark.label
			}, WV.icon(section ? 'sectionRedirect' : mark.icon)));
		});
		const counts = WV.CONST.SUGGEST_CATEGORIES.map((cat) =>
			cat.label.replace('중요도 ', '') + ' ' + [...found.values()].filter((c) => c === cat).length);
		this.updateButton(found.size
			? '한국어 문서가 없는 링크 ' + found.size + '개: ' + counts.join(', ')
			: '한국어 문서가 없는 링크가 없습니다');
		if (asked && !found.size) WV.notify('이 문서에는 한국어 문서가 없는 링크가 없습니다.');
	}

	removeMarks() {
		this.view.readEl.querySelectorAll('.wv2-link-mark').forEach((el) => el.remove());
		this.view.readEl.querySelectorAll('a[data-wv2-link-title]').forEach((a) => {
			if (a.dataset.wv2LinkTitle) a.title = a.dataset.wv2LinkTitle;
			else a.removeAttribute('title');
			delete a.dataset.wv2LinkTitle;
		});
	}

	clear() {
		this.token++;
		this.idle();
		this.removeMarks();
	}

	dispose() {
		this.token++;
	}
};
