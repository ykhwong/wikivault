// Search tab (design §10.1: Enter on a title that does not exist opens a search).
// URI: wv://search/<wiki>/<query>. Special:Search could be framed on kowiki only,
// so results come from list=search on the target wiki and open as tabs.
//
// What it says and does is what 특수:검색 of Wikipedia does:
//   - no page of that title: a button that makes it, whether there are results or not
//   - nothing found, but a corrected spelling finds something: the results of that
//   - an image beside each result; 그림 표시 turns them off (kept in the browser)
//   - (not in 특수:검색) ✎ and 역사 beside each title: straight to the source editor or the history
//   - the best result of each sister project, and media. Wikipedia has them in a column on
//     the right; here they are cards under the results, named in one line over them.

WV.searchUri = (wiki, query) => WV.uri.internal('search/' + wiki + '/' + query);

/** A button that opens a page that does not exist yet, to write it (WV.searchbox.createPage) */
WV.createPageButton = (title, canCreate, onclick) => WV.h('button', {
	type: 'button',
	class: 'wv2-button wv2-create-page' + (canCreate ? ' wv2-button-primary' : ' wv2-disabled'),
	'aria-disabled': canCreate ? null : 'true',
	title: canCreate ? '원본 편집으로 엽니다' : '이 문서를 만들 권한이 없습니다',
	onclick
}, WV.icon('newPage'), WV.h('span', null, '새 문서 만들기: ' + title));

WV.SearchView = class {
	constructor(uri, wiki, query) {
		this.uri = uri;
		this.wiki = wiki;
		this.query = query;
		this.asked = query; // what is searched for: the corrected spelling once the wiki has put it in
		this.title = '검색: ' + query;
		this.breadcrumb = '[' + wiki + '] "' + query + '" 검색 결과';
		this.offset = 0;
		this.PAGE = 20;
		this.titles = null; // of the results shown, null until the first ones are there
		this.total = null;
		this.noImage = new Map(); // title -> the image slots not asked for yet
	}

	render(panel, toolbar) {
		toolbar.append(WV.titleList.button(() => this.titleSource()), WV.h('a', {
			class: 'wv2-tab-action',
			href: 'https://' + WV.wiki.host(this.wiki) + '/w/index.php?' + new URLSearchParams({ search: this.query, fulltext: '1' }),
			target: '_blank',
			rel: 'noopener'
		}, WV.icon('page'), '위키백과에서 검색'));
		this.info = WV.h('div', { class: 'wv2-search-info', role: 'status' }, WV.loading.bar('검색하는 중…'));
		this.imageSwitch = WV.h('input', {
			type: 'checkbox',
			role: 'switch',
			onchange: () => { WV.settings.searchImages = this.imageSwitch.checked; }
		});
		this.create = WV.h('div', { class: 'wv2-search-create-row', hidden: true });
		this.sisterJump = WV.h('div', { class: 'wv2-sister-jump', hidden: true });
		this.sisters = WV.h('div', { class: 'wv2-search-sisters', hidden: true });
		this.list = WV.h('ol', { class: 'wv2-search-results' });
		this.more = WV.h('button', { type: 'button', class: 'wv2-button', hidden: true, onclick: () => this.load() }, '더 보기');
		panel.appendChild(WV.h('div', { class: 'wv2-search-page' },
			WV.h('h1', null, '"' + this.query + '" 검색 결과'),
			WV.h('div', { class: 'wv2-search-head' }, this.info,
				WV.h('label', { class: 'wv2-switch', title: '검색 결과 왼쪽에 문서의 그림을 표시합니다' }, '그림 표시', this.imageSwitch)),
			this.create, this.sisterJump, this.list, this.more, this.sisters));
		this.offSettings = WV.events.on('settings', (key) => {
			if (key === 'searchImages') this.applyImages();
		});
		this.applyImages();
		this.load();
	}

	dispose() {
		this.offSettings();
	}

	/** What 제목 목록 starts with (56-title-list.js) */
	titleSource() {
		return this.titles && WV.titleList.apiSource(this.wiki, this.asked,
			{ titles: this.titles, total: this.total, more: this.offset !== null });
	}

	async load() {
		this.more.disabled = true;
		const first = this.offset === 0;
		const media = first ? this.findMedia() : null;
		let res, missing, captions;
		try {
			[res, missing, captions] = await Promise.all([
				WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
					action: 'query',
					list: 'search',
					srsearch: this.asked,
					srlimit: this.PAGE,
					sroffset: this.offset,
					srprop: 'snippet|timestamp|size',
					srinfo: 'totalhits|suggestion|rewrittenquery',
					formatversion: 2
				}, first ? { srinterwiki: 1, srenablerewrites: 1 } : {}))),
				first && !WV.searchText.hasKeyword(this.query) ? WV.searchbox.creatable(this.wiki, this.query) : null,
				first ? WV.searchSisters.captions(this.wiki) : null
			]);
		} catch (e) {
			this.info.textContent = '검색하지 못했습니다. (' + e.message + ')';
			this.more.disabled = false;
			return;
		}
		const results = (res.query && res.query.search) || [];
		if (first) {
			this.showInfo((res.query && res.query.searchinfo) || {}, results.length > 0);
			if (missing) this.showCreate(missing);
			WV.searchSisters.show(this.sisterJump, this.sisters,
				WV.searchText.sisters(res.query && res.query.interwikisearch, captions, this.query), media, results.length > 0);
		}
		results.forEach((r) => this.list.appendChild(this.resultRow(r)));
		this.titles = (this.titles || []).concat(results.map((r) => r.title));
		this.offset = res.continue ? res.continue.sroffset : null;
		this.more.hidden = this.offset === null;
		this.more.disabled = false;
		this.loadImages();
	}

	/** The line over the results. info: searchinfo of list=search */
	showInfo(info, found) {
		this.total = typeof info.totalhits === 'number' ? info.totalhits : null;
		const search = (query) => WV.h('button', {
			type: 'button',
			class: 'wv2-link-button',
			onclick: () => WV.tabs.open(WV.searchUri(this.wiki, query))
		}, query);
		const count = info.totalhits ? '약 ' + info.totalhits.toLocaleString('ko-KR') + '건' : '';
		if (!found) {
			this.info.replaceChildren('검색어와 일치하는 결과가 없습니다.');
		} else if (info.rewrittenquery) {
			this.asked = info.rewrittenquery;
			this.info.replaceChildren('\'', search(info.rewrittenquery), '\'의 결과를 보여주고 있습니다. \'' + this.query + '\'의 결과가 없습니다.',
				count ? ' · ' + count : '');
		} else {
			this.info.replaceChildren(count);
		}
		if (info.suggestion) {
			this.info.append(this.info.textContent ? ' · ' : '', search(info.suggestion), ' 문서를 찾고 있으신가요?');
		}
	}

	/** missing: what WV.searchbox.creatable() says */
	showCreate({ title, canCreate }) {
		this.create.replaceChildren(WV.createPageButton(title, canCreate, () => WV.searchbox.createPage(this.wiki, title, canCreate)));
		this.create.hidden = false;
	}

	resultRow(r) {
		const open = (e) => WV.tabs.openLink(WV.uri.wiki(this.wiki, r.title), e.currentTarget, false);
		const snippet = WV.h('div', { class: 'wv2-search-snippet' });
		snippet.innerHTML = r.snippet; // highlighted snippet HTML from the wiki
		// The title beside it is the link for the keyboard and for screen readers
		const image = WV.h('button', { type: 'button', class: 'wv2-search-image', tabindex: '-1', 'aria-hidden': 'true', onclick: open }, WV.icon('image'));
		this.noImage.set(r.title, (this.noImage.get(r.title) || []).concat(image));
		return WV.h('li', null, image, WV.h('div', { class: 'wv2-search-result' },
			WV.h('div', { class: 'wv2-search-line' },
				WV.h('button', { type: 'button', class: 'wv2-link-button wv2-search-title', onclick: open }, r.title),
				this.actions(r.title)),
			snippet,
			WV.h('div', { class: 'wv2-search-meta' },
				Math.round(r.size / 1024 * 10) / 10 + ' KB · ' + new Date(r.timestamp).toLocaleDateString('ko-KR'))));
	}

	/** ✎ and 역사 of a result: links, so Ctrl/Shift+click opens the wiki's own page */
	actions(title) {
		const link = (icon, label, action, run) => WV.h('a', {
			class: 'wv2-section-icon',
			href: WV.wikiUrl(this.wiki, title, { action }),
			title: label,
			'aria-label': title + ' ' + label,
			onclick: (e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
				e.preventDefault();
				run(e.currentTarget);
			}
		}, WV.icon(icon));
		return WV.h('span', { class: 'wv2-search-actions' },
			link('edit', '편집', 'edit', async (from) => {
				const { tab } = await WV.tabs.openLink(WV.uri.wiki(this.wiki, title), from, false);
				if (tab && tab.view.requestMode) tab.view.requestMode('source');
			}),
			link('history', '역사', 'history', (from) => WV.special.openAbout(this.wiki, 'History', title, from)));
	}

	// --- Images ---

	applyImages() {
		const on = WV.settings.searchImages;
		this.imageSwitch.checked = on;
		this.list.classList.toggle('wv2-search-no-images', !on);
		if (on) this.loadImages();
	}

	/** Puts the pages' images in their slots; nothing is asked for while they are turned off */
	async loadImages() {
		if (!WV.settings.searchImages || !this.noImage.size) return;
		const slots = this.noImage;
		this.noImage = new Map();
		const titles = [...slots.keys()];
		for (let i = 0; i < titles.length; i += 50) {
			try {
				const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
					action: 'query',
					titles: titles.slice(i, i + 50).join('|'),
					prop: 'pageimages',
					piprop: 'thumbnail',
					pithumbsize: 250,
					pilimit: 'max',
					formatversion: 2
				}));
				((res.query && res.query.pages) || []).forEach((p) => {
					if (!p.thumbnail) return;
					(slots.get(p.title) || []).forEach((slot) => slot.replaceChildren(
						WV.h('img', { src: p.thumbnail.source, alt: '', loading: 'lazy', decoding: 'async' })));
				});
			} catch (e) {
				console.warn('WikiVault v2: images of search results failed', e);
			}
		}
	}

	/** The first files found for the words: 멀티미디어 among the sister projects */
	async findMedia() {
		// Left out where the wiki itself leaves it out (enwiki)
		if (WV.CONST.WIKIS[this.wiki].searchMedia === false) return null;
		try {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query',
				generator: 'search',
				gsrsearch: this.query,
				gsrnamespace: 6,
				gsrlimit: 3,
				prop: 'pageimages',
				piprop: 'thumbnail',
				pithumbsize: 250,
				pilimit: 3,
				formatversion: 2
			}));
			const files = ((res.query && res.query.pages) || [])
				.filter((p) => p.ns === 6 && p.thumbnail)
				.sort((a, b) => a.index - b.index);
			return files.length ? { wiki: this.wiki, query: this.query, files } : null;
		} catch (e) {
			console.warn('WikiVault v2: media search failed', e);
			return null;
		}
	}
};

// What the other projects found: a card each (위키낱말사전, 위키문헌, 위키책 … and 멀티미디어)
// under the results, with the text that was found and a link to all results there. Over the
// results there is only one line that names them and leads to their cards.
// They are not pages of a Wikipedia, so they open in the browser; files open as tabs.
WV.searchSisters = {
	ICON_MODULE: 'oojs-ui.styles.icons-wikimedia', // the logos 특수:검색 has in its boxes
	captionPromise: null,

	/** Names of the cards; kowiki's own are on 미디어위키:Search-interwiki-custom */
	captions(wiki) {
		if (!WV.wiki.isHome(wiki)) return Promise.resolve(WV.searchText.sisterCaptions(''));
		if (!this.captionPromise) {
			this.captionPromise = WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query',
				meta: 'allmessages',
				ammessages: 'search-interwiki-custom',
				amlang: 'ko',
				formatversion: 2
			})).then((res) => WV.searchText.sisterCaptions(res.query.allmessages[0].content), (e) => {
				console.warn('WikiVault v2: names of the sister projects failed', e);
				this.captionPromise = null; // try again next time
				return WV.searchText.sisterCaptions('');
			});
		}
		return this.captionPromise;
	},

	/**
	 * jump: the line over the results; el: the place of the cards.
	 * sisters: WV.searchText.sisters(); media: promise of SearchView.findMedia().
	 * The line keeps its place while the media are on their way, so the results do not jump.
	 * hasResults: without any, the cards are in sight and the line is left out
	 */
	async show(jump, el, sisters, media, hasResults) {
		if (sisters.length) mw.loader.load(this.ICON_MODULE);
		const grid = WV.h('div', { class: 'wv2-sister-grid' });
		const links = WV.h('span', { class: 'wv2-sister-links' });
		const add = (name, card) => {
			grid.appendChild(card);
			links.appendChild(WV.h('button', {
				type: 'button',
				class: 'wv2-link-button',
				title: '아래의 ' + name + ' 결과로 이동',
				onclick: () => this.reveal(card)
			}, name));
		};
		const update = () => {
			el.hidden = !grid.childElementCount;
		};
		el.replaceChildren(WV.h('h2', null, '다른 프로젝트의 검색 결과'), grid);
		jump.replaceChildren('다른 프로젝트: ', links);
		// Short names: 위키문헌 검색 결과 → 위키문헌
		sisters.forEach((s) => {
			const name = s.caption.replace(/ 검색 결과$/, '');
			add(name, this.sisterCard(s, name));
		});
		update();
		jump.hidden = !hasResults;
		jump.classList.toggle('wv2-pending', !sisters.length);
		const found = await media;
		if (found) add('멀티미디어', this.mediaCard(found));
		update();
		jump.hidden = !hasResults || el.hidden;
		jump.classList.remove('wv2-pending');
	},

	reveal(card) {
		const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		card.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
		card.querySelector('a').focus({ preventScroll: true });
		card.classList.remove('wv2-sister-shown');
		void card.offsetWidth; // starts the animation again
		card.classList.add('wv2-sister-shown');
	},

	external: (href, attrs, ...children) => WV.h('a', Object.assign({ href, target: '_blank', rel: 'noopener' }, attrs), ...children),

	card(name, icon, all, ...content) {
		return WV.h('section', { class: 'wv2-sister', 'aria-label': name + ' 검색 결과' },
			WV.h('div', { class: 'wv2-sister-head' }, icon, WV.h('span', { class: 'wv2-sister-name' }, name)),
			content,
			this.external(all, { class: 'wv2-sister-all', 'aria-label': name + '의 모든 결과 보기 (새 창)' }, '모든 결과 보기', WV.icon('openOut')));
	},

	sisterCard({ prefix, title, url, searchUrl, snippet }, name) {
		const logo = WV.searchText.LOGOS[prefix];
		const text = WV.h('p', { class: 'wv2-sister-text wv2-search-snippet' });
		text.innerHTML = snippet; // highlighted snippet HTML from the wiki, as in the results
		return this.card(name,
			logo ? WV.h('span', { class: 'wv2-sister-logo oo-ui-iconElement-icon oo-ui-icon-' + logo, 'aria-hidden': 'true' }) : WV.icon('page'),
			searchUrl,
			this.external(url, { class: 'wv2-sister-title', title }, title),
			text);
	},

	mediaCard({ wiki, query, files }) {
		const all = 'https://' + WV.wiki.host(wiki) + '/w/index.php?' +
			new URLSearchParams({ title: 'Special:Search', search: query, fulltext: '1', profile: 'images' });
		return this.card('멀티미디어', WV.icon('image'), all,
			WV.h('div', { class: 'wv2-sister-media' }, files.map((f) => WV.tabLink(
				WV.uri.wiki(wiki, f.title), WV.wikiUrl(wiki, f.title), { title: f.title, 'aria-label': f.title },
				WV.h('img', { src: f.thumbnail.source, alt: '', loading: 'lazy', decoding: 'async' })))));
	}
};

WV.searchTabType = {
	test: (parsed) => !!parsed && parsed.scheme === 'wv' && /^search\/[a-z]+\/./s.test(parsed.name),
	create: (uri, parsed) => {
		const rest = parsed.name.slice('search/'.length);
		const slash = rest.indexOf('/');
		const wiki = rest.slice(0, slash);
		if (!WV.wiki.exists(wiki)) return new WV.PlaceholderView(uri, parsed);
		return new WV.SearchView(uri, wiki, rest.slice(slash + 1));
	}
};
