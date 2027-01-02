// A user page (or user talk page) that does not exist, in read mode of its tab: as on the
// wiki, a line says when nobody has registered that account, and a button makes the page.
// Enter on 사용자:이름 in the search box comes here too, whether or not there is such a
// user (WV.searchbox.go, 75-searchbox.js). A user with a page on Meta gets that one
// (52-global-user.js).

WV.missingUser = {
	/** Is there no such account on the wiki? false for IP addresses, and when it cannot be told */
	async unregistered(wiki, name) {
		if (mw.util.isIPAddress(name, true)) return false;
		try {
			const res = await WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query',
				list: 'users',
				ususers: name,
				formatversion: 2
			}));
			const user = res.query.users[0];
			return !!(user && (user.missing || user.invalid));
		} catch (e) {
			console.warn('WikiVault v2: user lookup failed', e);
			return false;
		}
	},

	/**
	 * @param {Object} doc the document of the tab (26-spaces.js read())
	 * @param {function()} onCreate the button was used
	 */
	async render(container, wiki, doc, canCreate, onCreate) {
		// As WV.wikiHtml.render: a later call for the same container wins
		const token = container.wv2RenderToken = (container.wv2RenderToken || 0) + 1;
		const name = WV.searchText.userOf(doc.title, doc.ns);
		const unregistered = await this.unregistered(wiki, name);
		if (container.wv2RenderToken !== token) return;
		container.replaceChildren(WV.h('div', { class: 'wv2-wiki-status wv2-missing-user' },
			WV.h('p', null, unregistered ? '"' + name + '" 사용자 계정은 이 위키에 등록되어 있지 않습니다.' : '이 문서는 아직 없습니다.'),
			WV.createPageButton(doc.title, canCreate, onCreate)));
	}
};
