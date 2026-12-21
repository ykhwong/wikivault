// Wiki API access (design §2): the user's own wiki session, no OAuth.
//   kowiki: mw.Api; other wikis: mw.ForeignApi (CORS with the central login)
// siteinfo (namespaces, aliases) is cached per wiki: in memory, and in
// localStorage for a day, since namespace setups rarely change.

WV.wiki = {
	apis: {},
	siteinfoPromises: {},
	tablePromises: {},
	SITEINFO_TTL_MS: 24 * 60 * 60 * 1000,

	/** A wiki WikiVault can open: configured, or any other Wikipedia (added on first use, 21-wiki-list.js) */
	exists(wiki) {
		return Object.prototype.hasOwnProperty.call(WV.CONST.WIKIS, wiki) || WV.wikiList.ensure(wiki);
	},

	host(wiki) {
		if (!this.exists(wiki)) throw new Error('Unknown wiki: ' + wiki);
		return WV.CONST.WIKIS[wiki].host;
	},

	isHome(wiki) {
		return wiki === WV.CONST.HOME_WIKI;
	},

	/** @returns {mw.Api} */
	api(wiki) {
		if (!this.apis[wiki]) {
			this.apis[wiki] = this.isHome(wiki)
				? new mw.Api()
				: new mw.ForeignApi('https://' + this.host(wiki) + '/w/api.php');
		}
		return this.apis[wiki];
	},

	/**
	 * siteinfo namespaces + namespacealiases (formatversion 2 `query` object)
	 * @returns {Promise<Object>}
	 */
	siteinfo(wiki) {
		if (!this.siteinfoPromises[wiki]) {
			const key = 'wikivault2_siteinfo_' + wiki;
			const cached = WV.storage.get(key, null);
			if (cached && cached.query && Date.now() - cached.time < this.SITEINFO_TTL_MS) {
				this.siteinfoPromises[wiki] = Promise.resolve(cached.query);
			} else {
				this.siteinfoPromises[wiki] = Promise.resolve(this.api(wiki).get({
					action: 'query',
					meta: 'siteinfo',
					siprop: 'namespaces|namespacealiases',
					formatversion: 2
				})).then((res) => {
					const query = { namespaces: res.query.namespaces, namespacealiases: res.query.namespacealiases };
					WV.storage.set(key, { time: Date.now(), query });
					return query;
				}, (err) => {
					delete this.siteinfoPromises[wiki]; // try again next time
					throw err;
				});
			}
		}
		return this.siteinfoPromises[wiki];
	},

	/**
	 * Namespace table for WV.titlePath (25-title-path.js)
	 * @returns {Promise<Object>}
	 */
	table(wiki) {
		if (!this.tablePromises[wiki]) {
			this.tablePromises[wiki] = this.siteinfo(wiki).then(
				(query) => WV.titlePath.tableFromSiteinfo(query),
				(err) => {
					delete this.tablePromises[wiki];
					throw err;
				}
			);
		}
		return this.tablePromises[wiki];
	}
};

/**
 * Error of a wiki API call, with the API's own code and message.
 * mw.Api rejects with (code, result); `await` would keep only the code.
 */
WV.ApiError = class extends Error {
	constructor(code, result) {
		const info = (result && result.error && result.error.info) ||
			(result && result.textStatus) || String(code);
		super(info);
		this.name = 'ApiError';
		this.code = String(code);
		this.result = result || null;
	}
};

/** Turns an mw.Api promise into a native one that rejects with WV.ApiError */
WV.wiki.call = (apiPromise) => new Promise((resolve, reject) => {
	apiPromise.then(resolve, (code, result) => reject(new WV.ApiError(code, result)));
});
