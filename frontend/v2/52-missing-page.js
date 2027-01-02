// A page that does not exist, in its tab (55-wiki-page.js).
//
//   articles     read mode: a button that makes the page, earlier deletions and moves, and on
//                kowiki 다른 언어에서 찾기: pages of other Wikipedias to translate
//   categories   the same button over the list of their members (52-wiki-html.js)
//   files        where to upload one of that name; those on Commons are shown as ever
//   users        52-missing-user.js, 52-global-user.js
//   the others   the source editor at once; its ⚠ says that the page is new. Read mode, when
//                asked for, and users who may not make the page get the button and the log
//
// 다른 언어에서 찾기 looks, without being asked, in
//   1. the link that was clicked: {{임시링크|한국어|en|English}} names the original beside it
//   2. Wikidata: items whose Korean name is the title
// and, when the user presses 찾기, in the search of one Wikipedia with the title translated
// by machine. That is a guess, and is called one. An item with a Korean page is no page to
// translate: the title should become a redirect to it.
//
// 번역 opens the page in a tab of its own, whatever 기본 설정 says about links (the list stays),
// and the 번역 dialog with the title wanted here (59-translate.js).

WV.missingPage = {
	originals: new Map(), // uri of a page -> the original its link named: { host, title }
	MAX_ORIGINALS: 200,
	SEARCH_LIMIT: 5,

	/** A link to uri is opened: keeps the original that stands beside a red link */
	remember(uri, a) {
		const original = this.originalOf(a);
		if (!original) return;
		if (this.originals.size >= this.MAX_ORIGINALS) this.originals.delete(this.originals.keys().next().value);
		this.originals.set(uri, original);
	},

	/** <a class="new">한국어</a> <span>(<a class="extiw" href="https://en.wikipedia.org/wiki/…">영어판</a>)</span> */
	originalOf(a) {
		if (!a.classList || !a.classList.contains('new')) return null;
		let node = a.nextSibling;
		while (node && node.nodeType === 3 && !/[^\s([]/.test(node.textContent)) node = node.nextSibling;
		if (!node || node.nodeType !== 1) return null;
		const link = node.matches('a.extiw') ? node : node.querySelector('a.extiw');
		return link ? WV.missingPageText.pageOfUrl(link.href) : null;
	},

	/**
	 * What read mode shows instead of a text
	 * @param {Object} view the page tab, its doc loaded
	 * @returns {Element}
	 */
	element(view) {
		const { doc, wiki } = view;
		if (doc.ns === WV.fileMedia.FILE_NS) return this.fileElement(wiki, doc.title);
		const canCreate = view.canEdit();
		const logEl = WV.h('div', { class: 'wv2-missing-log', hidden: true });
		const logged = this.showLog(logEl, wiki, doc.title);
		const el = WV.h('div', { class: 'wv2-wiki-status wv2-missing-page' },
			WV.h('p', null, '이 문서는 아직 없습니다.'),
			canCreate ? null : WV.h('p', { class: 'wv2-missing-reason' }, this.reason(doc)),
			WV.createPageButton(doc.title, canCreate, () => {
				if (canCreate) view.setMode('source');
				else WV.searchbox.createPage(wiki, doc.title, false); // says why not
			}),
			logEl);
		if (WV.wiki.isHome(wiki) && doc.ns === 0) el.append(new WV.OtherLanguages(view, logged).el);
		return el;
	},

	/** Why the user cannot make the page */
	reason(doc) {
		const lock = (doc.protection || []).find((p) => p.type === 'create');
		if (lock) return '만들 수 없도록 보호된 제목입니다. (' + (WV.PROTECTION_LABELS[lock.level] || lock.level) + ')';
		return '이 문서를 만들 권한이 없습니다.' + (doc.user && doc.user.anon ? ' 로그인해 주세요.' : '');
	},

	fileElement(wiki, title) {
		const name = title.slice(title.indexOf(':') + 1);
		const link = (label, href) => WV.h('a', { href, target: '_blank', rel: 'noopener' }, label + ' ↗');
		const logEl = WV.h('div', { class: 'wv2-missing-log', hidden: true });
		this.showLog(logEl, wiki, title);
		return WV.h('div', { class: 'wv2-wiki-status wv2-missing-page' },
			WV.h('p', null, '"' + name + '" 이름의 파일이 없습니다. 이 이름을 쓰려면 파일을 먼저 올려야 합니다.'),
			WV.h('p', { class: 'wv2-missing-uploads' },
				link('위키미디어 공용에 올리기', 'https://commons.wikimedia.org/wiki/Special:UploadWizard'),
				link(WV.CONST.WIKIS[wiki].label + '에 올리기', WV.wikiUrl(wiki, 'Special:Upload', { wpDestFile: name }))),
			WV.h('p', { class: 'wv2-missing-note' }, '자유롭게 쓸 수 있는 파일은 공용에 올려야 모든 위키에서 쓸 수 있습니다.'),
			logEl);
	},

	/** Earlier deletions and moves of the page, as the wiki shows them. Never rejects */
	async showLog(el, wiki, title) {
		let entries;
		try {
			const res = await WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query', list: 'logevents', letitle: title, leprop: 'type|user|timestamp|comment|details', lelimit: 20, formatversion: 2
			}));
			entries = WV.missingPageText.log(res.query && res.query.logevents);
		} catch (e) {
			console.warn('WikiVault v2: log of a missing page failed', wiki, title, e);
			return;
		}
		if (!entries.length) return;
		el.append(
			WV.h('p', null, '⚠ 삭제되거나 옮겨진 적이 있는 문서입니다. 새로 만들기 전에 이유를 확인하세요. ',
				WV.h('button', { type: 'button', class: 'wv2-link-button', onclick: () => WV.special.openLog(wiki, title) }, '전체 기록')),
			WV.h('ul', null, entries.map((entry) => WV.h('li', null,
				new Date(entry.time).toLocaleDateString('ko-KR') + ' · ' + entry.user + ' · ' + entry.what,
				entry.to ? [' → ', this.pageLink(wiki, entry.to)] : null,
				entry.comment ? ': ' + entry.comment : null))));
		el.hidden = false;
	},

	/** Opens a new tab, as everything here does: this tab and its list stay */
	pageLink(wiki, title) {
		return WV.h('a', {
			href: WV.wikiUrl(wiki, title),
			onclick: (e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
				e.preventDefault();
				WV.redirects.open(WV.uri.wiki(wiki, title));
			}
		}, title);
	},

	// --- What the wikis know ---

	sourceWikis(first) {
		const wikis = WV.wikiList.offered().filter((wiki) => WV.translate.supports(wiki));
		return [...new Set([first, ...wikis])];
	},

	wikidata() {
		// Anonymous: only read
		if (!this.wikidataApi) this.wikidataApi = new mw.ForeignApi('https://www.wikidata.org/w/api.php', { anonymous: true });
		return this.wikidataApi;
	},

	/** What is shown of pages, for a query that names them: [{ title, thumb, description, ko, disambiguation }] */
	async pages(wiki, query) {
		const res = await WV.wiki.call(WV.wiki.api(wiki).get({
			action: 'query', ...query, prop: 'pageimages|description|langlinks|pageprops', piprop: 'thumbnail', pithumbsize: 160, pilimit: 'max',
			lllang: 'ko', lllimit: 'max', ppprop: 'disambiguation', formatversion: 2
		}));
		return ((res.query && res.query.pages) || []).filter((p) => !p.missing && !p.invalid)
			.sort((a, b) => (a.index || 0) - (b.index || 0))
			.map((p) => ({
				wiki,
				title: p.title,
				thumb: p.thumbnail ? p.thumbnail.source : null,
				description: p.description || '',
				ko: p.langlinks && p.langlinks[0] ? p.langlinks[0].title : null,
				disambiguation: !!(p.pageprops && p.pageprops.disambiguation !== undefined)
			}));
	},

	/** One page as pages() has it, null when it is not there */
	async page({ wiki, title }) {
		return (await this.pages(wiki, { titles: title, redirects: 1 }))[0] || null;
	},

	/**
	 * Candidates for a Korean title, found without the user's help:
	 * [{ from: 'link' | 'wikidata', ko, description, pages: [{ wiki, title }] }]
	 */
	async find(uri, title) {
		await WV.wikiList.load().catch(() => null); // names of the other Wikipedias; a stale list is fine
		const original = this.originals.get(uri);
		if (original) {
			const entry = (WV.wikiList.entries || []).find((e) => e.host === original.host);
			const wiki = entry ? entry.db : Object.keys(WV.CONST.WIKIS).find((w) => WV.CONST.WIKIS[w].host === original.host);
			const page = wiki && WV.wiki.exists(wiki) && WV.translate.supports(wiki)
				? await this.page({ wiki, title: original.title }).catch(() => null) : null;
			if (page) return [{ from: 'link', ko: page.ko === title ? null : page.ko, description: '', pages: [page] }];
		}
		const T = WV.missingPageText;
		const found = await WV.wiki.call(this.wikidata().get({
			action: 'wbsearchentities', search: T.plainName(title), language: 'ko', uselang: 'ko', type: 'item', limit: 20, formatversion: 2
		}));
		const ids = T.sameName(found.search, title);
		if (!ids.length) return [];
		const res = await WV.wiki.call(this.wikidata().get({
			action: 'wbgetentities', ids: ids.join('|'), props: 'sitelinks|descriptions', languages: 'ko|en', formatversion: 2
		}));
		return T.candidates(res.entities, ids, title, this.sourceWikis('enwiki'), (site) => WV.wiki.exists(site) && WV.translate.supports(site))
			.map((c) => ({ from: 'wikidata', ...c }));
	},

	/** The Korean title in the language of a Wikipedia, by machine */
	async translateTitle(title, wiki) {
		const code = WV.missingPageText.machineCode(WV.translate.langOf(wiki));
		const text = await WV.translate.fastTranslate(mw.html.escape(WV.missingPageText.plainName(title)), undefined, 'ko', { dest: code });
		return text.replace(/\s+/g, ' ').trim();
	},

	/** Candidates out of the search of a Wikipedia */
	async search(wiki, text, title) {
		const pages = await this.pages(wiki, { generator: 'search', gsrsearch: text, gsrnamespace: 0, gsrlimit: this.SEARCH_LIMIT });
		return pages.map((page) => ({ from: 'search', ko: page.ko === title ? null : page.ko, description: '', pages: [page] }));
	},

	/** The page in a new tab, and the 번역 dialog over it */
	translate(page, title) {
		const tab = WV.tabs.open(WV.uri.wiki(page.wiki, page.title));
		if (tab && tab.view.requestTranslate) tab.view.requestTranslate(title);
	}
};

/** 다른 언어에서 찾기 under a missing article */
WV.OtherLanguages = class {
	/** @param {Promise} ready resolves when nothing above will move the list any more */
	constructor(view, ready) {
		this.view = view;
		this.title = view.doc.title;
		this.wiki = 'enwiki';
		this.searchToken = 0;
		this.foundEl = WV.h('div', { class: 'wv2-missing-found', role: 'status' }, WV.loading.bar('다른 언어의 문서를 찾는 중…'));
		this.searchEl = WV.h('div', { class: 'wv2-missing-found', role: 'status' });
		this.el = WV.h('section', { class: 'wv2-missing-languages' },
			WV.h('h2', null, '다른 언어에서 찾기'),
			WV.h('p', { class: 'wv2-missing-note' }, '같은 대상을 다룬 문서가 있으면 번역해서 만들 수 있습니다. 제목을 눌러 내용을 먼저 확인하세요.'),
			this.foundEl, this.form(), this.searchEl);
		this.find(ready);
	}

	async find(ready) {
		try {
			const [found] = await Promise.all([WV.missingPage.find(this.view.uri, this.title), ready]);
			this.show(this.foundEl, found, '위키데이터에 이 이름으로 등록된 문서가 없습니다. 아래에서 원어 제목으로 찾아보세요.');
		} catch (e) {
			console.warn('WikiVault v2: other languages of a missing page failed', this.title, e);
			this.foundEl.replaceChildren(this.note('자동으로 찾지 못했습니다. (' + ((e && e.message) || e) + ')'));
		}
	}

	note(text) {
		return WV.h('p', { class: 'wv2-missing-note' }, text);
	}

	form() {
		this.select = WV.h('select', { class: 'wv2-special-select', 'aria-label': '찾을 언어', onchange: () => this.pickWiki() });
		this.fillSelect();
		this.input = WV.h('input', {
			type: 'text',
			class: 'wv2-input',
			'aria-label': '원어 제목',
			placeholder: '원어 제목 (비워 두면 제목을 번역해 찾습니다)',
			oninput: () => { this.translated = false; }
		});
		if (!WV.missingPageText.hasHangul(this.title)) this.input.value = this.title;
		this.button = WV.h('button', { type: 'submit', class: 'wv2-button' }, '찾기');
		return WV.h('form', {
			class: 'wv2-missing-search',
			onsubmit: (e) => {
				e.preventDefault();
				this.search();
			}
		}, this.select, this.input, this.button);
	}

	fillSelect() {
		this.select.replaceChildren(
			...WV.missingPage.sourceWikis(this.wiki).map((wiki) => WV.h('option', { value: wiki }, WV.CONST.WIKIS[wiki].label)),
			WV.h('option', { value: '' }, '다른 위키…'));
		this.select.value = this.wiki;
	}

	async pickWiki() {
		const wiki = this.select.value || await WV.wikiList.ask();
		if (wiki && WV.translate.supports(wiki)) {
			if (wiki !== this.wiki && this.translated) this.input.value = ''; // a title in the other language
			this.wiki = wiki;
		}
		this.fillSelect();
	}

	async search() {
		const token = ++this.searchToken;
		const wiki = this.wiki;
		const typed = this.input.value.trim();
		this.button.disabled = true;
		this.searchEl.replaceChildren(WV.loading.bar('찾는 중…'));
		try {
			let text = typed;
			if (!text) {
				text = await WV.missingPage.translateTitle(this.title, wiki);
				if (!text) throw new Error('번역된 제목을 받지 못했습니다');
				if (!this.input.value && this.wiki === wiki) {
					this.input.value = text;
					this.translated = true; // may be corrected, and looked for again
				}
			}
			const found = await WV.missingPage.search(wiki, text, this.title);
			if (token === this.searchToken) this.show(this.searchEl, found, WV.CONST.WIKIS[wiki].label + '에서 "' + text + '" 문서를 찾지 못했습니다.');
		} catch (e) {
			if (token === this.searchToken) this.searchEl.replaceChildren(this.note('찾지 못했습니다. (' + ((e && e.message) || e) + ')'));
		} finally {
			this.button.disabled = false;
		}
	}

	show(el, found, none) {
		el.replaceChildren(found.length ? WV.h('ul', { class: 'wv2-missing-list' }, found.map((c) => this.row(c))) : this.note(none));
	}

	row(candidate) {
		const li = WV.h('li');
		this.draw(li, candidate, candidate.pages[0] || null);
		return li;
	}

	/** One candidate, shown by its page in one language. Picture and description may come later */
	async draw(li, candidate, page) {
		const fill = (shown) => li.replaceChildren(...this.rowContent(li, candidate, shown));
		li.wv2Shown = page;
		fill(page);
		if (!page || page.thumb !== undefined) return;
		const details = await WV.missingPage.page(page).catch(() => null);
		if (!details) return;
		Object.assign(page, details, { title: page.title });
		if (li.wv2Shown === page) fill(page);
	}

	rowContent(li, candidate, page) {
		const FROM = {
			link: '링크에 적힌 원문',
			wikidata: '위키데이터의 한국어 이름과 같음',
			search: '검색으로 찾은 추정 결과'
		};
		const label = (wiki) => WV.CONST.WIKIS[wiki].label.replace(/ 위키백과$/, '');
		const others = candidate.pages.filter((p) => p !== page);
		const description = candidate.description || (page && page.description) || '';
		const open = () => WV.tabs.open(WV.uri.wiki(page.wiki, page.title)); // a new tab: the list stays
		return [
			WV.h('span', { class: 'wv2-missing-thumb' }, page && page.thumb
				? WV.h('img', { src: page.thumb, alt: '', loading: 'lazy', decoding: 'async' }) : WV.icon('image')),
			WV.h('div', { class: 'wv2-missing-about' },
				page ? WV.h('div', null,
					WV.h('button', { type: 'button', class: 'wv2-link-button wv2-missing-title', lang: WV.CONST.WIKIS[page.wiki].lang, title: '새 탭에서 열기', onclick: open }, page.title),
					' ', WV.h('span', { class: 'wv2-missing-lang' }, label(page.wiki))) : null,
				description ? WV.h('div', null, description) : null,
				WV.h('div', { class: 'wv2-missing-note' }, FROM[candidate.from] + (page && page.disambiguation ? ' · 동음이의어 문서' : '')),
				others.length ? WV.h('div', { class: 'wv2-missing-note wv2-missing-others' }, '다른 언어: ', others.map((p) =>
					WV.h('button', { type: 'button', class: 'wv2-link-button', title: p.title, onclick: () => this.draw(li, candidate, p) }, label(p.wiki)))) : null,
				candidate.ko ? WV.h('div', { class: candidate.from === 'search' ? 'wv2-missing-note' : 'wv2-missing-exists' }, 
					candidate.from === 'search' ? '이 문서의 한국어판이 있습니다. 같은 대상이면 넘겨주기를 만드세요: ' : '이미 한국어 문서가 있습니다: ',
					WV.missingPage.pageLink('kowiki', candidate.ko)) : null),
			candidate.ko
				? WV.h('button', {
					type: 'button',
					class: 'wv2-button',
					disabled: !this.view.canEdit(),
					title: this.view.canEdit() ? '"' + candidate.ko + '" 문서로 넘겨주는 글을 편집기에 넣습니다 (저장은 직접 합니다)' : '이 문서를 만들 권한이 없습니다',
					onclick: () => this.view.startWith('#넘겨주기 [[' + candidate.ko + ']]')
				}, '넘겨주기 만들기')
				: WV.h('button', {
					type: 'button',
					class: 'wv2-button',
					title: '새 탭에서 이 문서를 열고 번역 창을 표시합니다',
					onclick: () => WV.missingPage.translate(page, this.title)
				}, WV.icon('translate'), WV.h('span', null, '번역'))
		];
	}
};
