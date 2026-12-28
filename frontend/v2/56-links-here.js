// 가리키는 문서: the pages linking to a page, in a popup under the toolbar's link (55-wiki-page.js)
// or the explorer's row (65-explorer.js). The full list is still a tab: 특수:가리키는문서
// (56-special-lists.js; 탭으로 열기 in the popup).
//   WV.LinksHere   what links to one page, loaded step by step
//   WV.linksHere   the popup: 전체 | 본문 링크 | 넘겨주기 | 틀 안 링크, and 제목 복사
//
// The wiki does not say whether a link is in a page's own text or comes from a template in
// it (a navigation box). What tells them apart, cheapest first:
//   1. The templates that link to the page: an article using none of them has the link in
//      its text. Only with TEMPLATES_MAX of them at most; templates can also make links from
//      their parameters, which matters for pages that very many templates link to.
//   2. One word search (never a regular expression): an article without the page's name in
//      its source has the link from a template. The search index is some minutes behind, so
//      this is not used for pages edited within RECENT_MS.
//   3. The source of the rest, TEXTS at a time and only as far as someone looks.
// The lists themselves come from the wiki's link tables, not from the search: people look
// here right after they fixed a link or made a redirect.
// Links through redirects to the page count as links to it.

WV.LinksHere = class {
	/** options.articlesOnly: only pages in the main namespace; ns: that of the page, if known */
	constructor(wiki, title, options = {}) {
		this.wiki = wiki;
		this.title = title;
		this.ns = options.ns || 0;
		this.articlesOnly = !!options.articlesOnly;
		this.now = options.now || Date.now;
		this.entries = new Map(); // title -> entry
		// Each list only grows at its end. uses: pages using this template or file
		this.lists = { all: [], body: [], redirects: [], template: [], uses: [] };
		this.unsure = []; // entries to look up in their source
		this.parts = [];  // loaded, but not looked into yet: [{ group, start, entries }]
		this.next = null; // where the list goes on: { group, start }
		this.groups = []; // the page and its redirects, 50 at a time
		this.usesNext = null;
		this.doublesNext = null; // the next redirects whose own redirects are to be loaded (index in targets)
		this.templates = []; // of each group: { complete, titles }
		this.searched = false;
		this.absent = new Set();
		this.dry = {}; // view -> the last part had nothing for it
		this.queue = Promise.resolve();
	}

	// --- Requests ---

	query(params) {
		// post: up to 50 titles three times over are too long for an address
		return WV.wiki.call(WV.wiki.api(this.wiki).post(Object.assign({ action: 'query', formatversion: 2 }, params)));
	}

	/** All parts of an answer about the same pages. @returns {Promise<Object|null>} where the next pages start */
	async batch(params, start, each) {
		let more = start;
		do {
			const res = await this.query(Object.assign({}, params, more));
			((res.query && res.query.pages) || []).forEach(each);
			more = res.continue || null;
			if (res.batchcomplete) return more;
		} while (more);
		return null;
	}

	/** One after the other: steps for the list and for 제목 복사 may be asked for at the same time */
	lock(work) {
		const result = this.queue.then(work);
		this.queue = result.catch(() => {});
		return result;
	}

	// --- Steps ---

	/** The redirects to the page. Before anything else */
	start() {
		return this.lock(async () => {
			if (this.groups.length) return;
			const redirects = [];
			let ns = 0;
			let more = {};
			while (more) {
				const res = await this.query(Object.assign({
					titles: this.title, prop: 'redirects', rdprop: 'title|fragment', rdlimit: 'max'
				}, more));
				const page = res.query && res.query.pages && res.query.pages[0];
				if (!page || page.invalid) throw new Error('올바른 문서 제목이 아닙니다');
				this.title = page.title;
				ns = page.ns;
				redirects.push(...(page.redirects || []));
				more = res.continue || null;
			}
			this.ns = ns;
			this.table = await WV.wiki.table(this.wiki);
			const targets = [this.title, ...redirects.map((r) => r.title)];
			const groups = [];
			for (let i = 0; i < targets.length; i += 50) groups.push(targets.slice(i, i + 50));
			redirects.forEach((r) => this.addRedirect(r, null));
			this.targets = new Set(targets);
			this.doublesNext = redirects.length ? 1 : null;
			this.next = { group: 0, start: {} };
			this.usesNext = this.hasUses() ? {} : null;
			this.groups = groups;
		});
	}

	/** Pages can use templates and files */
	hasUses() {
		return this.ns === 10 || this.ns === 6;
	}

	add(entry, ...lists) {
		if (!this.entries.has(entry.title)) {
			this.entries.set(entry.title, entry);
			this.lists.all.push(entry);
		}
		lists.forEach((name) => this.lists[name].push(entry));
	}

	addRedirect(r, via) {
		if (this.entries.has(r.title) || r.title === this.title || (this.articlesOnly && r.ns !== 0)) return;
		this.add({ title: r.title, ns: r.ns, kind: 'redirect', via, fragment: r.fragment || null }, 'redirects');
	}

	/** Redirects to the next 50 redirects (some pages have thousands: Hangul in English) */
	async loadDoubles() {
		const from = this.doublesNext;
		await this.batch({ titles: [...this.targets].slice(from, from + 50).join('|'), prop: 'redirects', rdprop: 'title|fragment', rdlimit: 'max' }, {},
			(p) => (p.redirects || []).forEach((r) => this.addRedirect(r, p.title)));
		this.doublesNext = from + 50 < this.targets.size ? from + 50 : null;
	}

	generator(targets) {
		return {
			generator: 'linkshere',
			titles: targets.join('|'),
			glhnamespace: this.articlesOnly ? 0 : undefined,
			glhshow: '!redirect',
			glhlimit: WV.LinksHere.PART
		};
	}

	/** The next pages of the list, not told apart yet */
	async loadPart() {
		const { group, start } = this.next;
		const targets = this.groups[group];
		const found = [];
		const more = await this.batch(Object.assign(this.generator(targets), { prop: 'revisions', rvprop: 'ids|timestamp' }), start, (p) => {
			const known = this.entries.get(p.title);
			const rev = p.revisions && p.revisions[0];
			// Here already: with its revision still to come, or from a group before
			if (known && known.kind !== 'uses') {
				if (rev && !known.revid && known.kind === 'new') this.setRevision(known, rev);
				return;
			}
			const entry = Object.assign(known || { title: p.title, ns: p.ns },
				{ id: p.pageid, kind: 'new', links: new Set(), uses: false, seen: 0 });
			if (rev) this.setRevision(entry, rev);
			this.add(entry);
			found.push(entry);
		});
		this.parts.push({ group, start, entries: found });
		if (more) this.next = { group, start: more };
		else this.next = group + 1 < this.groups.length ? { group: group + 1, start: {} } : null;
	}

	setRevision(entry, rev) {
		entry.revid = rev.revid;
		entry.time = Date.parse(rev.timestamp) || 0;
	}

	/** The templates that link to the pages of a group; complete: false when they are too many */
	async loadTemplates(group) {
		const { TEMPLATES_MAX } = WV.LinksHere;
		// A template links to itself (보기 · 토론 · 편집) without being in the list
		const titles = new Set(this.ns === 10 ? [this.title] : []);
		let more = {};
		while (more && titles.size <= TEMPLATES_MAX) {
			const res = await this.query(Object.assign({
				titles: this.groups[group].join('|'), prop: 'linkshere', lhnamespace: 10, lhprop: 'title', lhshow: '!redirect', lhlimit: 500
			}, more));
			((res.query && res.query.pages) || []).forEach((p) => (p.linkshere || []).forEach((t) => {
				// Not used by articles
				if (!/\/(설명문서|연습장|시험장|doc|sandbox|testcases)$/i.test(t.title)) titles.add(t.title);
			}));
			more = res.continue || null;
		}
		this.templates[group] = { complete: titles.size <= TEMPLATES_MAX, titles: [...titles] };
	}

	/** Which of its links and templates the pages of a part have, and with that, the clear cases */
	async sortPart() {
		const part = this.parts[0];
		const targets = this.groups[part.group];
		if (!this.templates[part.group]) await this.loadTemplates(part.group);
		const { complete, titles } = this.templates[part.group];
		const entries = new Map(part.entries.map((e) => [e.title, e]));
		// Again from the beginning when a request failed half way
		part.entries.forEach((e) => { e.seen = 0; });
		const templates = complete ? titles : [];
		const rounds = Math.max(1, Math.ceil(templates.length / 50));
		for (let i = 0; i < rounds; i++) {
			const some = templates.slice(i * 50, i * 50 + 50);
			const params = this.generator(targets);
			const props = [];
			if (i === 0) {
				props.push('links');
				Object.assign(params, { pltitles: targets.join('|'), pllimit: 'max' });
			}
			if (some.length) {
				props.push('templates');
				Object.assign(params, { tltemplates: some.join('|'), tllimit: 'max' });
			}
			params.prop = props.join('|');
			const seen = new Set();
			await this.batch(params, part.start, (p) => {
				const entry = entries.get(p.title);
				if (!entry) return;
				seen.add(entry);
				(p.links || []).forEach((l) => entry.links.add(l.title));
				if (p.templates && p.templates.length) entry.uses = true;
			});
			seen.forEach((entry) => entry.seen++);
		}
		this.parts.shift();
		part.entries.forEach((entry) => {
			if (this.isAbsent(entry)) this.settle(entry, 'template');
			else if (complete && entry.ns === 0 && !entry.uses && entry.seen === rounds) this.settle(entry, 'body');
			else this.unsure.push(entry);
		});
	}

	settle(entry, kind) {
		entry.kind = kind;
		if (kind === 'body' || kind === 'template') this.lists[kind].push(entry);
	}

	/** Did the word search say that the page's name is not in the source? */
	isAbsent(entry) {
		return this.absent.has(entry.title) && entry.links.size === 1 && entry.links.has(this.title) &&
			entry.time < this.now() - WV.LinksHere.RECENT_MS;
	}

	async search() {
		// The search cannot look for names without letters, nor for quotation marks
		if (/[\p{L}\p{N}]/u.test(this.title) && !this.title.includes('"')) {
			try {
				let more = {};
				for (let i = 0; more && i < WV.LinksHere.SEARCHES; i++) {
					const res = await this.query(Object.assign({
						list: 'search',
						srsearch: 'linksto:"' + this.title + '" -insource:"' + this.title + '"',
						srnamespace: this.articlesOnly ? 0 : '*',
						srlimit: 500,
						srprop: '',
						srinfo: ''
					}, more));
					((res.query && res.query.search) || []).forEach((r) => this.absent.add(r.title));
					more = res.continue || null;
				}
			} catch (e) {
				// Only saves reading: without it more pages are looked up in their source
				console.warn('WikiVault v2: search for links here failed', e);
			}
		}
		this.searched = true;
		const rest = [];
		this.unsure.forEach((entry) => {
			if (this.isAbsent(entry)) this.settle(entry, 'template');
			else rest.push(entry);
		});
		this.unsure = rest;
	}

	/** Reads the source of the next unsure pages */
	async readTexts() {
		const { cache, TEXTS } = WV.LinksHere;
		const some = this.unsure.slice(0, TEXTS);
		const key = (entry, revid) => [this.wiki, revid, ...[...entry.links].sort()].join('|');
		const answers = new Map(some.map((e) => [e, cache.get(key(e, e.revid))]));
		const ask = new Map(some.filter((e) => answers.get(e) === undefined).map((e) => [e.id, e]));
		if (ask.size) {
			await this.batch({ pageids: [...ask.keys()].join('|'), prop: 'revisions', rvprop: 'ids|content', rvslots: 'main' }, {}, (p) => {
				const entry = ask.get(p.pageid);
				const rev = p.revisions && p.revisions[0];
				if (!entry || !rev) return;
				const found = WV.bodyLinkText.has(rev.slots.main.content, this.targets, this.table, p.title);
				answers.set(entry, found);
				if (cache.size > 20000) cache.clear();
				cache.set(key(entry, rev.revid), found);
			});
		}
		this.unsure = this.unsure.slice(some.length);
		// No text: deleted in the meantime
		some.forEach((e) => this.settle(e, answers.get(e) === undefined ? 'gone' : answers.get(e) ? 'body' : 'template'));
	}

	async loadUses() {
		const file = this.ns === 6;
		const res = await this.query(Object.assign(file
			? { list: 'imageusage', iutitle: this.title, iulimit: 500, iunamespace: this.articlesOnly ? 0 : undefined }
			: { list: 'embeddedin', eititle: this.title, eilimit: 500, einamespace: this.articlesOnly ? 0 : undefined }, this.usesNext));
		((res.query && res.query[file ? 'imageusage' : 'embeddedin']) || []).forEach((p) => {
			this.add(this.entries.get(p.title) || { title: p.title, ns: p.ns, kind: 'uses' }, 'uses');
		});
		this.usesNext = res.continue || null;
	}

	// --- What to do next ---

	/** Can the view still grow? */
	hasMore(view) {
		if (!this.groups.length) return true;
		if (view === 'redirects') return !!this.doublesNext;
		if (view === 'uses') return !!this.usesNext;
		if (view === 'all') return !!this.next || !!this.doublesNext || !!this.usesNext;
		return !!(this.next || this.parts.length || this.unsure.length);
	}

	/**
	 * One more step for the view: the clear cases first, sources last.
	 * all: the whole list is wanted (no sources before the rest is told apart)
	 * @returns {Promise<boolean>} false: nothing left to do
	 */
	step(view, all) {
		return this.lock(async () => {
			if (!this.hasMore(view)) return false;
			if (view === 'redirects') await this.loadDoubles();
			else if (view === 'uses') await this.loadUses();
			else if (view === 'all') {
				// The redirects first, unless they are very many
				if (this.doublesNext && (!this.next || this.groups.length === 1)) await this.loadDoubles();
				else if (this.next) await this.loadPart();
				else await this.loadUses();
			} else if (this.parts.length) {
				const before = this.lists[view].length;
				await this.sortPart();
				this.dry[view] = this.lists[view].length === before;
			} else if (!this.searched && this.unsure.length && (view === 'template' || this.dry[view] || !this.next)) {
				await this.search();
			} else if (this.next && (all || !this.dry[view] || this.unsure.length < WV.LinksHere.TEXTS)) {
				await this.loadPart();
			} else {
				await this.readTexts();
			}
			return true;
		});
	}

	/**
	 * Loads the whole view. Stops before reading more than maxTexts sources.
	 * @param {{maxTexts: number, go: function(): boolean, onProgress: function()}} options go(): false stops
	 * @returns {Promise<number>} pages that are still unsure
	 */
	async finish(view, { maxTexts, go, onProgress }) {
		await this.start();
		const sorted = () => !this.next && !this.parts.length && (this.searched || !this.unsure.length);
		const kinds = view === 'body' || view === 'template';
		while (go() && !(kinds && sorted() && this.unsure.length > maxTexts) && await this.step(view, true)) onProgress();
		return kinds ? this.unsure.length : 0;
	}
};

Object.assign(WV.LinksHere, {
	PART: 500,          // pages per request
	TEXTS: 50,          // sources per request (the wiki's limit)
	TEMPLATES_MAX: 200, // 50 per request and part
	SEARCHES: 4,        // of 500 results
	RECENT_MS: 24 * 60 * 60 * 1000,
	/** wiki, revision and links looked for -> is one of them in the source? */
	cache: new Map()
});

WV.linksHere = {
	ROWS: 200,     // rows shown at first, and more at the end of the list
	STEPS: 8,      // steps without filling them; then a button goes on
	COPY_TEXTS: 300, // 제목 복사 reads this many sources at most without being asked

	state: null,

	toggle(anchor, wiki, title) {
		if (WV.langLinks.popup && WV.langLinks.anchor === anchor) WV.langLinks.close();
		else this.open(anchor, wiki, title);
	},

	/** options.beside: to the right of the anchor (a row of the explorer), not under it */
	open(anchor, wiki, title, options = {}) {
		const s = this.state = { wiki, title, view: 'all', popup: null, job: null, articlesOnly: true, chosen: false };
		s.tabsEl = WV.h('div', { class: 'wv2-seg wv2-links-views', role: 'group', 'aria-label': '보기' });
		s.listEl = WV.h('div', {
			class: 'wv2-lang-list wv2-links-list',
			onscroll: () => {
				const el = s.listEl;
				if (el.scrollTop + el.clientHeight < el.scrollHeight - 200 || s.shown < s.want || s.error) return;
				if (s.shown < s.data.lists[s.view].length || s.data.hasMore(s.view)) this.more(s);
			}
		});
		s.rowsEl = WV.h('div');
		s.endEl = WV.h('div', { class: 'wv2-links-end' });
		s.listEl.append(s.rowsEl, s.endEl);
		s.check = WV.h('input', {
			type: 'checkbox',
			onchange: () => {
				s.chosen = true;
				s.articlesOnly = s.check.checked;
				this.reload(s);
			}
		});
		s.statusEl = WV.h('span', { class: 'wv2-links-status', role: 'status' });
		s.copyButton = WV.h('button', {
			type: 'button', class: 'wv2-button wv2-button-primary', onclick: () => this.copy(s)
		}, '제목 복사');
		const head = [
			WV.h('span', { class: 'wv2-links-title', title }, '"' + title + '" 항목을 가리키는 문서'),
			WV.h('button', {
				type: 'button', class: 'wv2-lang-edit', title: '새로 고침', 'aria-label': '새로 고침', onclick: () => this.reload(s)
			}, WV.icon('refresh'))
		];
		const foot = WV.h('div', { class: 'wv2-links-foot' },
			WV.h('label', { class: 'wv2-check' }, s.check, '일반 문서만'),
			WV.h('button', {
				type: 'button',
				class: 'wv2-link-button',
				title: '특수:가리키는문서를 탭으로 열기',
				onclick: () => {
					WV.langLinks.close();
					WV.special.openAbout(wiki, 'Whatlinkshere', title);
				}
			}, '탭으로 열기'),
			s.statusEl, s.copyButton);
		s.popup = WV.langLinks.mount(anchor, head, [s.tabsEl, s.listEl, foot], { listEl: s.listEl });
		s.popup.classList.add('wv2-links-popup');
		WV.langLinks.place(); // wider now
		if (options.beside && !WV.narrow.phone()) {
			const row = anchor.getBoundingClientRect();
			const { offsetWidth: width, offsetHeight: height } = s.popup;
			s.popup.style.left = Math.max(8, Math.min(row.right + 4, window.innerWidth - width - 8)) + 'px';
			s.popup.style.top = Math.max(8, Math.min(row.top, window.innerHeight - height - 8)) + 'px';
		}
		this.reload(s);
	},

	isOpen(s) {
		return this.state === s && WV.langLinks.popup === s.popup;
	},

	/** Everything anew */
	async reload(s) {
		if (s.job) s.job.stop = true;
		s.job = null;
		// Of articles, articles are looked for; of templates, files and others every page
		const table = await WV.wiki.table(s.wiki).catch(() => null);
		if (!this.isOpen(s)) return;
		const ns = table ? WV.titlePath.splitTitle(s.title, table).ns.id : 0;
		if (!s.chosen) s.articlesOnly = ns === 0;
		s.check.checked = s.articlesOnly;
		s.data = new WV.LinksHere(s.wiki, s.title, { articlesOnly: s.articlesOnly, ns });
		this.show(s, s.view);
	},

	/** Shows a view from its beginning */
	show(s, view) {
		s.view = view;
		s.want = this.ROWS;
		s.shown = 0;
		s.error = null;
		s.rowsEl.replaceChildren();
		s.listEl.scrollTop = 0;
		this.render(s);
		this.run(s);
	},

	more(s) {
		s.want = Math.max(s.want, s.shown) + this.ROWS;
		s.error = null;
		this.run(s);
	},

	/** Loads until the list has the rows wanted. One run per WV.LinksHere, for the view shown then */
	async run(s) {
		const { data } = s;
		const current = () => this.isOpen(s) && s.data === data;
		if (data.running) return;
		data.running = true;
		let view = null;
		let steps = 0;
		try {
			await data.start();
			while (current()) {
				if (view !== s.view) {
					view = s.view;
					steps = 0;
				}
				this.render(s);
				if (data.lists[view].length >= s.want || steps++ >= this.STEPS || !await data.step(view)) break;
			}
		} catch (e) {
			console.warn('WikiVault v2: links here failed', e);
			if (current()) s.error = e;
		}
		data.running = false;
		if (current()) this.render(s);
	},

	// --- Drawing ---

	views(s) {
		const data = s.data;
		const last = !data.hasUses() ? ['template', '틀 안 링크', '본문에는 없고 틀(둘러보기 틀 등)을 통해서만 링크된 문서']
			: data.ns === 6 ? ['uses', '파일 사용', '이 파일을 사용하는 문서']
				: ['uses', '틀 사용', '이 틀을 사용하는 문서'];
		return [
			['all', '전체', '이 문서를 가리키는 모든 문서'],
			['body', '본문 링크', '본문에 직접 링크한 문서'],
			['redirects', '넘겨주기', '이 문서로 넘겨주는 문서'],
			last
		];
	},

	/** "1,941", "500+" while there may be more, '' before anything is known */
	count(data, view) {
		const n = data.lists[view].length;
		const more = data.hasMore(view);
		return more && !n ? '' : n.toLocaleString('ko-KR') + (more ? '+' : '');
	},

	render(s) {
		const { data } = s;
		const views = this.views(s);
		if (!views.some(([name]) => name === s.view)) s.view = 'all';
		s.tabsEl.replaceChildren(...views.map(([name, label, tip]) => {
			const count = this.count(data, name);
			return WV.h('button', {
				type: 'button',
				class: 'wv2-seg-button' + (name === s.view ? ' wv2-selected' : ''),
				'aria-pressed': String(name === s.view),
				title: tip,
				onclick: () => this.show(s, name)
			}, label, count && WV.h('span', { class: 'wv2-links-count' }, ' ' + count));
		}));
		const list = data.lists[s.view];
		const upTo = Math.min(list.length, s.want);
		if (upTo > s.shown) {
			s.rowsEl.append(...list.slice(s.shown, upTo).map((entry) => this.row(s, entry)));
			s.shown = upTo;
		}
		s.endEl.replaceChildren(...[this.end(s, list)].filter(Boolean));
		this.renderFoot(s);
	},

	row(s, entry) {
		const redirect = entry.kind === 'redirect';
		const uri = WV.uri.wiki(s.wiki, entry.title);
		let note = '';
		if (redirect) {
			note = (entry.via ? '이중 넘겨주기: ' + entry.via : '넘겨주기') +
				(entry.fragment ? ' → #' + entry.fragment.replace(/_/g, ' ') : '');
		} else if (s.view === 'body' && entry.links.size && !entry.links.has(s.data.title)) {
			note = [...entry.links].join(', ') + ' 거침';
		}
		return WV.h('a', {
			class: 'wv2-menu-entry wv2-links-row',
			href: WV.wikiUrl(s.wiki, entry.title, redirect ? { redirect: 'no' } : null),
			title: entry.title + (note ? '\n' + note : '') + '\n(Ctrl/Shift+클릭: 브라우저 탭)',
			onclick: (e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
				e.preventDefault();
				WV.langLinks.close();
				// A redirect itself: its target is the page this is about
				if (redirect) WV.tabs.open(uri);
				else WV.explorer.openRead(uri);
			}
		}, WV.h('span', { class: 'wv2-links-name' }, entry.title), note && WV.h('span', { class: 'wv2-links-note' }, note));
	},

	/** What stands under the rows */
	end(s, list) {
		const { data } = s;
		const status = (...content) => WV.h('div', { class: 'wv2-lang-status' }, ...content);
		const button = (label) => WV.h('button', { type: 'button', class: 'wv2-link-button', onclick: () => this.more(s) }, label);
		if (s.error) return status('불러오지 못했습니다. (' + ((s.error && s.error.message) || s.error) + ') ', button('다시 시도'));
		if (data.running && s.shown < s.want) return status(WV.loading.bar());
		if (s.shown < list.length || data.hasMore(s.view)) return status(button('더 보기'));
		if (list.length) return null;
		return status({
			all: '이 문서를 가리키는 문서가 없습니다.',
			body: '본문에 링크한 문서가 없습니다.',
			redirects: '이 문서로 넘겨주는 문서가 없습니다.',
			template: '틀을 통해서만 링크된 문서가 없습니다.',
			uses: '사용하는 문서가 없습니다.'
		}[s.view]);
	},

	renderFoot(s) {
		const { data, job, view } = s;
		const number = (n) => n.toLocaleString('ko-KR');
		const kinds = view === 'body' || view === 'template';
		let status = '';
		if (job) {
			status = kinds && data.searched && !data.next && !data.parts.length
				? '원본 확인 중… ' + number(data.unsure.length) + '개 남음'
				: '가져오는 중… ' + number(data.lists[job.view].length) + '개';
		} else if (kinds && data.unsure.length && !data.running) {
			status = WV.h('button', {
				type: 'button',
				class: 'wv2-link-button',
				title: '본문 링크인지 틀 안 링크인지 아직 모르는 문서의 원본을 모두 확인합니다 (50개에 2초쯤)',
				onclick: () => this.work(s, Infinity)
			}, '확인 안 된 문서 ' + number(data.unsure.length) + '개 확인');
		}
		s.statusEl.replaceChildren(...(status ? [status] : []));
		s.copyButton.textContent = job ? '중지' : '제목 복사';
		s.copyButton.title = job ? '' : '지금 보기의 제목을 한 줄에 하나씩 모두 복사';
	},

	// --- 제목 복사 ---

	/** Loads the whole view. @returns {Promise<number|null>} pages still unsure; null: stopped or failed */
	async work(s, maxTexts) {
		const { data, view } = s;
		const job = s.job = { stop: false, view };
		const go = () => !job.stop && this.isOpen(s) && s.data === data;
		this.render(s);
		let left = null;
		try {
			left = await data.finish(view, { maxTexts, go, onProgress: () => go() && this.render(s) });
		} catch (e) {
			console.warn('WikiVault v2: links here failed', e);
			if (go()) {
				WV.notify('목록을 모두 가져오지 못했습니다. 잠시 후 다시 시도해 주세요. (' + ((e && e.message) || e) + ')', { type: 'error', tag: 'wv2-copy' });
			}
			left = null;
		}
		const done = go();
		if (s.job === job) s.job = null;
		if (this.isOpen(s)) this.render(s);
		return done ? left : null;
	},

	async copy(s) {
		if (s.job) {
			s.job.stop = true;
			return;
		}
		const { data, view } = s;
		const loaded = !data.hasMore(view);
		const left = loaded ? 0 : await this.work(s, this.COPY_TEXTS);
		if (left === null) return;
		const titles = data.lists[view].map((entry) => entry.title);
		const rest = left ? '확인 안 된 문서 ' + left.toLocaleString('ko-KR') + '개는 빠졌습니다.' : '';
		if (!titles.length) {
			WV.notify('복사할 제목이 없습니다.' + (rest ? ' ' + rest : ''), { tag: 'wv2-copy' });
			return;
		}
		try {
			await navigator.clipboard.writeText(titles.join('\n'));
			WV.notify('제목 ' + titles.length.toLocaleString('ko-KR') + '개를 복사했습니다.' + (rest ? ' ' + rest : ''),
				{ type: 'success', tag: 'wv2-copy' });
		} catch (e) {
			console.warn('WikiVault v2: copy failed', e);
			// Some browsers copy only right after a click
			WV.notify(loaded ? '클립보드 복사에 실패했습니다.' : '제목을 모두 가져왔습니다. "제목 복사"를 한 번 더 눌러 주세요.',
				{ type: loaded ? 'error' : 'info', tag: 'wv2-copy' });
		}
	}
};
