// Does the wikitext of a page itself link to a page? As pure functions (tested in
// frontend/tests/v2/links-here.test.js). Used by 가리키는 문서 (56-links-here.js): the
// wiki does not tell whether a link comes from the text or from a template in it.
//   WV.bodyLinkText.has(text, targets, table, page) -> boolean

WV.bodyLinkText = {
	// What shows no links: comments, nowiki, code
	HIDDEN: /<!--[\s\S]*?(?:-->|$)|<(nowiki|pre|syntaxhighlight|source)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi,
	LINK: /\[\[([^[\]|#{}\n<>]+)(?=[\]|#])/g,
	// Templates that only point to other pages: a page named in them counts as linked by the text
	POINTERS: new RegExp('\\{\\{\\s*(?:' + [
		'본문', '주 문서', '참고', '관련 문서', '상세', '더 보기', '구별',
		'main', 'main article', 'see also', 'seealso', 'further', 'further information', 'details', 'distinguish',
		'主条目', '主條目', '参见', '參見', '另见', '另見', '参看', '參看', '参照', '詳細記事'
	].map((name) => name.replace(/ /g, '[ _]')).join('|') + ')\\s*\\|([^{}]*)\\}\\}', 'gi'),

	decode(name) {
		const text = name.replace(/&(?:nbsp|#160);/g, ' ').replace(/&amp;/g, '&').replace(/&(?:quot|#34);/g, '"').replace(/&#0?39;/g, "'");
		if (!text.includes('%')) return text;
		try {
			return decodeURIComponent(text);
		} catch (e) {
			return text; // "100%"
		}
	},

	/** The page a name in the text means, as the API writes it. page: the title of the text's own page, for [[/subpage]] */
	resolve(name, table, page) {
		let text = this.decode(name).trim();
		if (text.startsWith('/') && page) text = page + text.replace(/\/+$/, '');
		const { ns, rest } = WV.titlePath.splitTitle(text, table);
		return { ns: ns.id, title: ns.id === 0 ? rest : ns.name + ':' + rest, shown: text.startsWith(':') };
	},

	/**
	 * @param {string} text wikitext
	 * @param {Set<string>} targets titles as the API writes them (the page and its redirects)
	 * @param {Object} table WV.wiki.table() of the wiki
	 */
	has(text, targets, table, page) {
		const source = String(text || '').replace(this.HIDDEN, '');
		for (const m of source.matchAll(this.LINK)) {
			const link = this.resolve(m[1], table, page);
			// [[분류:A]] and [[파일:A]] are no links, [[:분류:A]] is
			if (targets.has(link.title) && (link.shown || (link.ns !== 6 && link.ns !== 14))) return true;
		}
		for (const m of source.matchAll(this.POINTERS)) {
			const names = m[1].split('|').map((arg) => arg.replace(/^\s*\d+\s*=/, '').split('#')[0]);
			if (names.some((name) => name.trim() && targets.has(this.resolve(name, table, page).title))) return true;
		}
		return false;
	}
};
