// Search tab (design §10.1: Enter on a title that does not exist opens a search).
// URI: wv://search/<wiki>/<query>. Special:Search could be framed on kowiki only,
// so results come from list=search on the target wiki and open as tabs.

WV.searchUri = (wiki, query) => WV.uri.internal('search/' + wiki + '/' + query);

WV.SearchView = class {
	constructor(uri, wiki, query) {
		this.uri = uri;
		this.wiki = wiki;
		this.query = query;
		this.title = '검색: ' + query;
		this.breadcrumb = '[' + wiki + '] "' + query + '" 검색 결과';
		this.offset = 0;
		this.PAGE = 20;
		this.titles = null; // of the results shown, null until the first ones are there
		this.total = null;
	}

	render(panel, toolbar) {
		toolbar.append(WV.titleList.button(() => this.titleSource()), WV.h('a', {
			class: 'wv2-tab-action',
			href: 'https://' + WV.wiki.host(this.wiki) + '/w/index.php?' + new URLSearchParams({ search: this.query, fulltext: '1' }),
			target: '_blank',
			rel: 'noopener'
		}, WV.icon('page'), '위키백과에서 검색'));
		this.info = WV.h('div', { class: 'wv2-search-info' }, WV.loading.bar('검색하는 중…'));
		this.list = WV.h('ol', { class: 'wv2-search-results' });
		this.more = WV.h('button', { type: 'button', class: 'wv2-button', hidden: true, onclick: () => this.load() }, '더 보기');
		panel.appendChild(WV.h('div', { class: 'wv2-search-page' },
			WV.h('h1', null, '"' + this.query + '" 검색 결과'),
			this.info, this.list, this.more));
		this.load();
	}

	/** What 제목 목록 starts with (56-title-list.js) */
	titleSource() {
		return this.titles && WV.titleList.apiSource(this.wiki, this.query,
			{ titles: this.titles, total: this.total, more: this.offset !== null });
	}

	async load() {
		this.more.disabled = true;
		let res;
		try {
			res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query',
				list: 'search',
				srsearch: this.query,
				srlimit: this.PAGE,
				sroffset: this.offset,
				srprop: 'snippet|timestamp|size',
				srinfo: 'totalhits|suggestion',
				formatversion: 2
			}));
		} catch (e) {
			this.info.textContent = '검색하지 못했습니다. (' + e.message + ')';
			this.more.disabled = false;
			return;
		}
		const results = (res.query && res.query.search) || [];
		const info = (res.query && res.query.searchinfo) || {};
		if (this.offset === 0) {
			this.total = typeof info.totalhits === 'number' ? info.totalhits : null;
			this.info.replaceChildren(info.totalhits
				? '약 ' + info.totalhits.toLocaleString('ko-KR') + '건'
				: '결과가 없습니다.');
			if (info.suggestion) {
				this.info.append(' · 다음을 찾으셨나요? ', WV.h('button', {
					type: 'button',
					class: 'wv2-link-button',
					onclick: () => WV.tabs.open(WV.searchUri(this.wiki, info.suggestion))
				}, info.suggestion));
			}
		}
		results.forEach((r) => {
			const snippet = WV.h('div', { class: 'wv2-search-snippet' });
			snippet.innerHTML = r.snippet; // highlighted snippet HTML from the wiki
			this.list.appendChild(WV.h('li', null,
				WV.h('button', {
					type: 'button',
					class: 'wv2-link-button wv2-search-title',
					onclick: (e) => WV.tabs.openLink(WV.uri.wiki(this.wiki, r.title), e.currentTarget, false)
				}, r.title),
				snippet,
				WV.h('div', { class: 'wv2-search-meta' },
					Math.round(r.size / 1024 * 10) / 10 + ' KB · ' + new Date(r.timestamp).toLocaleDateString('ko-KR'))
			));
		});
		this.titles = (this.titles || []).concat(results.map((r) => r.title));
		this.offset = res.continue ? res.continue.sroffset : null;
		this.more.hidden = this.offset === null;
		this.more.disabled = false;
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
