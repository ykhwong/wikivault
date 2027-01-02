// Words of a search (56-search.js, 75-searchbox.js): the namespace the wiki knows it by,
// and what the results of the sister projects say.
//
// Pure functions: nothing here touches mw, the DOM or the network
// (frontend/tests/v2/search.test.js). table: a wiki's namespace table (25-title-path.js).

WV.searchText = {
	// Names of the sister projects, as kowiki's 미디어위키:Search-interwiki-custom has them.
	// That page only names the boxes; which projects are searched is in the configuration of
	// the Wikimedia sites ($wgCirrusSearchCrossProjectSearchBlockList), and the API follows it.
	SISTERS: {
		wikt: '위키낱말사전 검색 결과',
		s: '위키문헌 검색 결과',
		n: '위키뉴스 검색 결과',
		q: '위키인용집 검색 결과',
		v: '위키배움터 검색 결과',
		b: '위키책 검색 결과',
		voy: '위키여행 검색 결과'
	},

	/** Names of their logos in the wiki's icon module, as 특수:검색 uses them */
	LOGOS: {
		wikt: 'logoWiktionary',
		s: 'logoWikisource',
		n: 'logoWikinews',
		q: 'logoWikiquote',
		v: 'logoWikiversity',
		b: 'logoWikibooks',
		voy: 'logoWikivoyage'
	},

	// Words of the search itself that look like a namespace ("intitle:지구"): no page is meant
	KEYWORD_RE: /(?:^|\s)[-!]?(?:intitle|insource|incategory|deepcat|deepcategory|linksto|hastemplate|prefix|morelike|morelikethis|inlanguage|contentmodel|subpageof|haswbstatement|hasdescription|hascaption|filetype|filemime|filesize|fileres|filew|filewidth|fileh|fileheight|filebits|articletopic|articlecountry|hasrecommendation|pageid|lasteditdate|creationdate|boost-templates|prefer-recent|neartitle|nearcoord|boost-neartitle|boost-nearcoord|all|local):/i,

	hasKeyword(query) {
		return this.KEYWORD_RE.test(query);
	},

	/** '사:홍길동', 'User:홍길동' → '사용자:홍길동'; 'Draft:A' → '초안:A'. The rest stays as typed */
	localQuery(query, table) {
		const text = String(query).trim().replace(/^:\s*/, '');
		const colon = text.indexOf(':');
		if (colon <= 0) return query;
		const { ns } = WV.titlePath.splitTitle(text, table);
		return ns.id === 0 ? query : ns.name + ':' + text.slice(colon + 1).trim();
	},

	/** 미디어위키:Search-interwiki-custom: one "prefix:name of the box" per line */
	sisterCaptions(message) {
		const captions = Object.assign({}, this.SISTERS);
		String(message || '').split('\n').forEach((line) => {
			const colon = line.indexOf(':');
			if (colon > 0 && line.slice(colon + 1).trim()) captions[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
		});
		return captions;
	},

	/**
	 * The best result of each sister project, in the search's order.
	 * @param {Object} found query.interwikisearch of list=search&srinterwiki=1
	 * @returns {{prefix: string, caption: string, title: string, url: string, searchUrl: string, snippet: string}[]}
	 *   snippet: HTML
	 */
	sisters(found, captions, query) {
		return Object.entries(found || {}).map(([prefix, results]) => {
			const first = results && results[0];
			if (!first || !/^https:\/\//.test(first.url || '')) return null;
			const host = new URL(first.url).host;
			return {
				prefix,
				caption: captions[prefix] || host,
				title: first.title,
				url: first.url,
				searchUrl: 'https://' + host + '/wiki/Special:Search?' + new URLSearchParams({ search: query, fulltext: '1' }),
				snippet: first.snippet || ''
			};
		}).filter(Boolean);
	},

	/** The account a user page or its talk page belongs to ('사용자:이름/연습장' → '이름'); null for other pages */
	userOf(title, ns) {
		if (ns !== 2 && ns !== 3) return null;
		return title.slice(title.indexOf(':') + 1).split('/')[0] || null;
	}
};
