// Global user pages: what a wiki shows on 사용자:이름 when it has no such page itself.
// The page is then the one of Meta-Wiki (meta.wikimedia.org/wiki/User:이름), as the
// GlobalUserPage extension shows it. action=parse on the wiki itself only says
// missingtitle, so the text is asked of Meta here (WV.wikiHtml.render, 52-wiki-html.js).
//
// Whether there is one is for the wiki to say: such a page is "missing" and "known" at once
// (globalUser of read(), 26-spaces.js). So its own rules hold: no subpages, no accounts that
// are not global, no page with __NOGLOBAL__. A local page wins even when it is empty.

WV.globalUser = {
	ORIGIN: 'https://meta.wikimedia.org',

	api() {
		// Anonymous: the page reads the same for everyone (parser cache)
		if (!this.metaApi) this.metaApi = new mw.ForeignApi(this.ORIGIN + '/w/api.php', { anonymous: true });
		return this.metaApi;
	},

	/** Meta's name of a user page: '사용자:이름' -> 'User:이름' */
	pageName(title) {
		return 'User:' + title.slice(title.indexOf(':') + 1);
	},

	url(title) {
		return this.ORIGIN + '/wiki/' + mw.util.wikiUrlencode(this.pageName(title));
	},

	/**
	 * Meta's page of the user, in the wiki's language, under the wiki's own title.
	 * @param {string} title the user page as the wiki calls it ('사용자:이름')
	 * @returns {Promise<Object|null>} as WikiSpace.parse(); null: Meta has none (any more)
	 */
	async parse(wiki, title) {
		let res;
		try {
			res = await WV.wiki.call(this.api().get({
				action: 'parse',
				page: this.pageName(title),
				prop: 'text|modules', // modules: modulestyles comes with it
				uselang: WV.CONST.WIKIS[wiki].lang,
				disableeditsection: 1,
				disabletoc: 1,
				disablelimitreport: 1,
				formatversion: 2
			}));
		} catch (e) {
			if (e.code === 'missingtitle') return null;
			throw e;
		}
		return { title, displayTitle: mw.html.escape(title), html: res.parse.text, revid: null, moduleStyles: res.parse.modulestyles || [] };
	},

	/** The line above the text that says where it is from */
	note(title) {
		return WV.h('div', { class: 'wv2-global-user-note' },
			'이 위키에는 사용자 문서가 없어 ',
			WV.h('a', { href: this.url(title) }, '메타위키의 전역 사용자 문서'),
			'를 표시합니다.');
	}
};
