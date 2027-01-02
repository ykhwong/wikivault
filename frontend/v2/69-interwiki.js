// 인터위키 연결: a page tab whose page has no other languages shows 🌐 0
// ("다른 언어 위키백과에 없음"); clicking it opens this popup under the 🌐, the same
// popup as 다른 언어로 보기 (WV.langLinks.mount, 65-explorer.js; 55-wiki-page.js
// showLangs). Two steps inside it:
//
//   1. the language: every Wikipedia but the page's own, as rows like 다른 언어로 보기
//      (Korean name, autonym, code): kowiki, enwiki, zhwiki, jawiki and the recent
//      ones first, then the rest by name; the 언어 찾기 box filters them ("프랑스",
//      "fr", "français"), exact codes and names starting with the text first
//   2. the page there: the chosen language as a row (click = back to step 1), a title
//      box completed while typing (Wikipedia's completion search of that wiki,
//      WV.searchbox.complete) with the suggestions as rows below, and 연결
//
// 연결 links the two pages on Wikidata with wblinktitles: it adds the missing sitelink to
// the item one of them already has, or makes a new item with both (it refuses when both
// already have different items). Before that the target page is checked: it must exist
// (a redirect is followed) and must not already be linked with another page of this wiki.
// Problems are shown at the bottom of the popup.
//
// linked() is for every link made here (also 일반 문서로 게시, 73-publish.js): the 🌐 of open
// tabs counts it at once. The wikis learn of it from Wikidata only a little later, so both
// pages are purged, as the wiki's own link dialog does, until their language lists have it.

WV.interwiki = {
	HEAD: '인터위키 연결',
	SUMMARY: 'WikiVault의 도움을 받아 인터위키 연결',
	DEBOUNCE_MS: 200,
	LIMIT: 10,
	// After a link: when the pages are purged and asked for their languages (again)
	CONFIRM_MS: [1000, 5000, 15000],

	state: null,

	/** Can this page tab offer the popup? (an existing page that is not a redirect) */
	applies(view) {
		return !!(view && view.doc && view.doc.exists && !view.doc.redirect);
	},

	/** From a page tab's 🌐 0: opens the popup, or closes it when it is open there */
	toggle(anchor, view) {
		if (WV.langLinks.popup && WV.langLinks.anchor === anchor) {
			WV.langLinks.close();
			return;
		}
		this.open(anchor, view);
	},

	async open(anchor, view) {
		if (!this.applies(view)) return;
		const body = WV.h('div', { class: 'wv2-interwiki-body' }, this.status(WV.loading.bar()));
		const s = this.state = {
			view,
			wiki: view.wiki,
			pageTitle: view.doc.title || view.pageTitle,
			body,
			popup: null,
			target: null,
			token: 0,
			busy: false
		};
		s.popup = WV.langLinks.mount(anchor, this.HEAD, [body], null);
		if (mw.user.isAnon()) {
			body.replaceChildren(this.status('로그인하지 않았습니다. 인터위키는 위키데이터를 편집해 연결하므로 로그인한 뒤에 해 주세요.'));
			return;
		}
		await WV.wikiList.load().catch(() => null); // the language list (a stale one is fine)
		if (!this.isOpen(s)) return;
		this.showLanguages(s, '');
	},

	isOpen(s) {
		return this.state === s && WV.langLinks.popup === s.popup;
	},

	status(content, className) {
		return WV.h('div', { class: 'wv2-lang-status' + (className ? ' ' + className : '') }, content);
	},

	// --- Step 1: the language ---

	showLanguages(s, query) {
		s.target = null;
		s.token++;
		const list = WV.h('div', { class: 'wv2-lang-list', role: 'menu' });
		const filter = WV.h('input', {
			type: 'search',
			class: 'wv2-input wv2-lang-filter',
			placeholder: '언어 찾기 (예: 프랑스, fr)',
			'aria-label': '언어 찾기',
			value: query,
			oninput: () => render(),
			onkeydown: (e) => {
				if (e.isComposing || e.keyCode === 229) return;
				const first = list.querySelector('.wv2-menu-entry');
				if (e.key === 'ArrowDown' && first) {
					e.preventDefault();
					first.focus();
				} else if (e.key === 'Enter' && first) {
					e.preventDefault();
					first.click();
				}
			}
		});
		const render = () => {
			const q = filter.value.trim().toLowerCase();
			const shown = this.languages(s.wiki, q);
			const offered = WV.wikiList.offered();
			const top = q ? 0 : shown.filter((e) => offered.includes(e.db)).length;
			const rows = [];
			shown.forEach((e, i) => {
				if (i === top && top) rows.push(WV.h('div', { class: 'wv2-explorer-sep', role: 'separator' }));
				rows.push(WV.h('button', {
					type: 'button',
					class: 'wv2-menu-entry wv2-lang-entry',
					role: 'menuitem',
					title: '[' + e.db + '] ' + WV.wikiList.label(e) + '의 문서와 연결',
					onclick: () => this.showTitle(s, e)
				}, ...this.langCells(e)));
			});
			list.replaceChildren(...(rows.length ? rows : [this.status('맞는 언어가 없습니다.')]));
		};
		s.body.replaceChildren(filter, list);
		WV.langLinks.setParts({ filterEl: filter, listEl: list });
		render();
		WV.langLinks.place();
		filter.focus();
	},

	/** A language row's cells, as in 다른 언어로 보기: name, autonym, code */
	langCells(e) {
		return [
			WV.h('span', { class: 'wv2-lang-name' }, e.name),
			WV.h('span', { class: 'wv2-lang-title' }, e.autonym && e.autonym !== e.name ? e.autonym : ''),
			WV.h('span', { class: 'wv2-lang-code' }, e.lang)
		];
	},

	/**
	 * Every Wikipedia but `wiki`, matching q: the offered ones (pinned, recent) first,
	 * then by Korean name; with q, the code itself first, then names starting with it.
	 */
	languages(wiki, q) {
		const offered = WV.wikiList.offered().filter((db) => db !== wiki);
		const all = (WV.wikiList.entries || []).filter((e) => e.db !== wiki);
		const known = new Set(all.map((e) => e.db));
		// Without the list (it never loaded): at least the offered ones
		offered.forEach((db) => {
			if (known.has(db) || !WV.CONST.WIKIS[db]) return;
			const w = WV.CONST.WIKIS[db];
			all.push({ db, lang: w.lang, name: w.label.replace(/ 위키백과$/, ''), autonym: '' });
		});
		const rank = (e) => (offered.includes(e.db) ? offered.indexOf(e.db) : offered.length);
		const sorted = all.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ko'));
		if (!q) return sorted;
		const score = (e) => {
			const name = e.name.toLowerCase();
			const autonym = (e.autonym || '').toLowerCase();
			if (e.lang === q || e.db === q) return 0;
			if (name.startsWith(q) || autonym.startsWith(q) || e.lang.startsWith(q)) return 1;
			if (name.includes(q) || autonym.includes(q) || e.db.startsWith(q)) return 2;
			return -1;
		};
		return sorted.map((e, i) => ({ e, i, s: score(e) }))
			.filter((x) => x.s !== -1)
			.sort((a, b) => a.s - b.s || a.i - b.i)
			.map((x) => x.e);
	},

	// --- Step 2: the page ---

	showTitle(s, entry) {
		if (!WV.wikiList.ensure(entry.db)) {
			s.body.append(this.status('이 위키는 열 수 없습니다: ' + entry.db, 'wv2-interwiki-error'));
			return;
		}
		s.target = entry;
		s.token++;
		const chosen = WV.h('button', {
			type: 'button',
			class: 'wv2-menu-entry wv2-lang-entry wv2-interwiki-chosen',
			title: '언어 다시 고르기',
			onclick: () => this.showLanguages(s, '')
		}, WV.h('span', { class: 'wv2-interwiki-back', 'aria-hidden': 'true' }, '‹'), ...this.langCells(entry));
		const list = WV.h('div', { class: 'wv2-lang-list', role: 'menu' });
		const input = WV.h('input', {
			type: 'search',
			class: 'wv2-input wv2-lang-filter',
			placeholder: '문서 제목 (입력하면 자동 완성)',
			'aria-label': '연결할 문서 제목',
			autocomplete: 'off',
			spellcheck: 'false',
			oninput: () => {
				this.setMessage(s, null);
				clearTimeout(s.timer);
				s.timer = setTimeout(() => this.suggest(s), this.DEBOUNCE_MS);
			},
			onkeydown: (e) => {
				if (e.isComposing || e.keyCode === 229) return; // Enter that ends a Korean composition
				const first = list.querySelector('.wv2-menu-entry');
				if (e.key === 'ArrowDown' && first) {
					e.preventDefault();
					first.focus();
				} else if (e.key === 'Enter') {
					e.preventDefault();
					this.submit(s);
				}
			}
		});
		s.input = input;
		s.list = list;
		s.message = WV.h('div', { class: 'wv2-interwiki-message', hidden: true });
		s.button = WV.h('button', { type: 'button', class: 'wv2-button wv2-button-primary', onclick: () => this.submit(s) }, '연결');
		s.body.replaceChildren(chosen, input, list,
			WV.h('div', { class: 'wv2-interwiki-foot' }, s.message, s.button));
		WV.langLinks.setParts({ filterEl: input, listEl: list });
		WV.langLinks.place();
		input.focus();
	},

	/** The completion search of the chosen wiki, as rows under the title box */
	async suggest(s) {
		const text = s.input.value.trim();
		const token = ++s.token;
		if (!text) {
			s.list.replaceChildren();
			WV.langLinks.place();
			return;
		}
		let pages;
		try {
			pages = await WV.searchbox.complete(s.target.db, text, { limit: this.LIMIT, ns: 0, details: true });
		} catch (e) {
			console.warn('WikiVault v2: completion search failed', e);
			pages = null;
		}
		if (token !== s.token || !this.isOpen(s)) return;
		if (!pages) {
			s.list.replaceChildren(this.status('제목을 찾지 못했습니다.'));
		} else {
			s.list.replaceChildren(...(pages.length ? pages.map((p) => this.pageRow(s, p)) : [this.status('맞는 문서가 없습니다.')]));
		}
		WV.langLinks.place();
	},

	pageRow(s, p) {
		const from = p.from && p.from.length ? p.from.join(', ') + '에서 넘어옴' : '';
		return WV.h('button', {
			type: 'button',
			class: 'wv2-menu-entry wv2-lang-entry wv2-interwiki-page',
			role: 'menuitem',
			title: p.title + (from ? ' (' + from + ')' : '') + (p.description ? '\n' + p.description : ''),
			onclick: () => {
				s.token++; // a search still on its way would replace the rows
				clearTimeout(s.timer);
				s.input.value = p.title;
				this.setMessage(s, null);
				s.input.focus();
			}
		},
		WV.h('span', { class: 'wv2-interwiki-name' }, p.title, from ? WV.h('span', { class: 'wv2-lang-code' }, ' ← ' + p.from.join(', ')) : null),
		WV.h('span', { class: 'wv2-lang-title' }, p.description || ''));
	},

	/** A line above 연결: null hides it; error, or (busy) the progress line */
	setMessage(s, content, error) {
		if (!s.message) return;
		s.message.hidden = content === null;
		s.message.classList.toggle('wv2-interwiki-error', !!error);
		s.message.replaceChildren(...(content === null ? [] : [content]));
		WV.langLinks.place();
	},

	async submit(s) {
		if (s.busy || !s.target) return;
		const title = s.input.value.trim();
		if (!title) {
			this.setMessage(s, '연결할 문서 제목을 적어 주세요.', true);
			return;
		}
		s.busy = true;
		s.button.disabled = true;
		clearTimeout(s.timer);
		s.token++;
		this.setMessage(s, WV.loading.bar());
		let result;
		try {
			result = await this.check(s.wiki, s.pageTitle, s.target.db, title);
			if (!result.problem) result.problem = await this.link(s.wiki, s.pageTitle, result);
		} catch (e) {
			result = { problem: '확인하지 못했습니다: ' + ((e && e.message) || e) };
		}
		s.busy = false;
		s.button.disabled = false;
		if (result.problem) {
			if (this.isOpen(s)) this.setMessage(s, result.problem, true);
			else WV.notify(result.problem, { type: 'error' });
			return;
		}
		if (this.isOpen(s)) WV.langLinks.close();
		const label = WV.CONST.WIKIS[result.wiki].label;
		WV.notify(result.already
			? '이미 ' + label + '의 "' + result.title + '" 문서와 연결되어 있습니다. 위키백과에 반영되기까지 잠시 걸릴 수 있습니다.'
			: label + '의 "' + result.title + '" 문서와 연결했습니다.' +
				(result.redirectFrom ? ' ("' + result.redirectFrom + '" 항목은 넘겨주기여서 그 대상과 연결했습니다.)' : ''),
		{ type: 'success' });
		this.linked({ wiki: s.wiki, title: s.pageTitle }, result, result.already ? result.count : result.count + 1);
	},

	/**
	 * Is the target page there, and free to be linked?
	 * count: in how many other languages the target is there now
	 * @returns {Promise<{wiki: string, title: string, redirectFrom?: string, already: boolean, count: number}|{problem: string}>}
	 */
	async check(wiki, pageTitle, target, title) {
		if (target === wiki) return { problem: '같은 위키의 문서끼리는 연결할 수 없습니다.' };
		const label = WV.CONST.WIKIS[target].label;
		const res = await WV.wiki.call(WV.wiki.api(target).get({
			action: 'query', titles: title, redirects: 1, prop: 'langlinks|langlinkscount', lllang: WV.translate.langOf(wiki), formatversion: 2
		}));
		const q = res.query || {};
		const page = q.pages && q.pages[0];
		if (!page || page.invalid) return { problem: '"' + title + '" 항목은 ' + label + '에서 올바른 제목이 아닙니다.' };
		if (page.missing) return { problem: label + '에 "' + title + '" 문서가 없습니다.' };
		const linked = page.langlinks && page.langlinks[0] ? page.langlinks[0].title : null;
		if (linked && linked !== pageTitle) {
			return { problem: label + '의 "' + page.title + '" 문서는 이미 [' + wiki + '] ' + linked + ' 문서와 연결되어 있습니다.' };
		}
		const redirect = (q.redirects || [])[0];
		return { wiki: target, title: page.title, redirectFrom: redirect ? redirect.from : undefined, already: linked === pageTitle, count: page.langlinkscount || 0 };
	},

	/** Links the two pages on Wikidata. @returns {Promise<string|null>} what went wrong, or null */
	async link(wiki, pageTitle, target) {
		if (target.already) return null;
		try {
			const wikidata = new mw.ForeignApi('https://www.wikidata.org/w/api.php');
			await WV.wiki.call(wikidata.postWithToken('csrf', {
				action: 'wblinktitles',
				fromsite: wiki,
				fromtitle: pageTitle,
				tosite: target.wiki,
				totitle: target.title,
				summary: this.SUMMARY,
				assert: 'user',
				formatversion: 2
			}));
			return null;
		} catch (e) {
			console.error('WikiVault v2: wblinktitles failed', e);
			return this.errorText(e);
		}
	},

	errorText(e) {
		const code = e && e.code;
		if (code === 'assertuserfailed' || code === 'notloggedin') return '위키데이터에 로그인되어 있지 않습니다. 위키데이터에 한 번 접속해 로그인 상태를 확인한 뒤 다시 해 주세요.';
		if (code === 'permissiondenied' || code === 'protectedpage') return '위키데이터에서 이 항목을 편집할 권한이 없습니다. (' + code + ')';
		const text = '인터위키를 연결하지 못했습니다: ' + ((e && e.message) || e) + (code ? ' (' + code + ')' : '');
		// Both pages already belong to (different) items: only a merge on Wikidata helps
		if (/both.*item|already.*item|failed-save|sitelink-conflict|common-item/i.test(String(code) + ' ' + ((e && e.message) || ''))) {
			return text + '\n두 문서가 이미 서로 다른 위키데이터 항목에 있으면 위키데이터에서 항목을 병합해야 합니다.';
		}
		return text;
	},

	// --- After a link ---

	/**
	 * page and target ({ wiki, title }) are linked on Wikidata now, in one item: each has
	 * `count` other languages. Not waited for: it goes on until the wikis know it too.
	 */
	linked(page, target, count) {
		this.remember(page, target, count);
		// (a page nobody has asked about yet is asked when it is opened)
		if (WV.explorer.langCache.has(target.wiki + '|' + target.title)) this.remember(target, page, count);
		return this.confirm([page, target]);
	},

	/** The language facts of a page (toolbar, explorer) count its link with other at once */
	remember(page, other, count) {
		const cache = WV.explorer.langCache;
		const key = page.wiki + '|' + page.title;
		const info = Object.assign({ ko: null, langs: null }, cache.get(key), { count: Math.max(1, count), linkedAt: Date.now() });
		const lang = WV.translate.langOf(other.wiki);
		if (WV.wiki.isHome(other.wiki)) info.ko = other.title;
		if (info.langs && Object.prototype.hasOwnProperty.call(info.langs, lang)) info.langs = Object.assign({}, info.langs, { [lang]: true });
		cache.set(key, info);
		this.redraw(page);
	},

	redraw(page) {
		WV.tabs.list.forEach((tab) => {
			const view = (tab.view.inner && tab.view.inner.page) || tab.view; // (a 역사 tab: 57-history-page.js)
			if (view.drawLangs && view.wiki === page.wiki && view.doc && view.doc.title === page.title) view.drawLangs();
		});
	},

	/** Purges the pages until their own wikis know the link; what these say then replaces what was noted */
	async confirm(pages) {
		for (const wait of this.CONFIRM_MS) {
			await new Promise((resolve) => setTimeout(resolve, wait));
			const left = await Promise.all(pages.map(async (page) => {
				try {
					await WV.spaces.wiki(page.wiki).purge(WV.uri.wiki(page.wiki, page.title));
				} catch (e) {
					console.warn('WikiVault v2: purge after linking failed', page, e);
				}
				if (!WV.explorer.langCache.has(page.wiki + '|' + page.title)) return false;
				const info = await WV.explorer.langInfo(page.wiki, page.title, { fresh: true });
				this.redraw(page);
				return !!(info && info.linkedAt); // still only what was noted here
			}));
			pages = pages.filter((page, i) => left[i]);
			if (!pages.length) return;
		}
	}
};
