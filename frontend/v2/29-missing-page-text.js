// A page that does not exist (52-missing-page.js): what its tab opens with, and which pages of
// other Wikipedias may be about the same thing. Pure functions; tested in frontend/tests/v2.

WV.missingPageText = {
	/** Namespaces whose missing pages are shown in read mode: articles, users, files, categories */
	READ_NS: [0, 2, 6, 14],
	/** Items of Wikidata shown at most */
	MAX_ITEMS: 5,
	MAX_LOG: 3,

	/**
	 * Does the tab of this page open in the source editor at once? Pages that are not there,
	 * but for those that have something to show or to offer first, and for users who may not
	 * make them: an empty text that cannot be changed tells them nothing.
	 * @param {Object} doc 26-spaces.js read()
	 */
	opensInEditor(doc, canEdit) {
		return !doc.exists && !doc.globalUser && canEdit && !this.READ_NS.includes(doc.ns);
	},

	/** 'https://en.wikipedia.org/wiki/Alan_Turing#Life' -> { host, title }, null for other addresses */
	pageOfUrl(url) {
		const match = /^(?:https?:)?\/\/([a-z-]+\.(?:m\.)?wikipedia\.org)\/wiki\/([^?#]+)/.exec(url || '');
		if (!match) return null;
		try {
			return { host: match[1].replace('.m.', '.'), title: decodeURIComponent(match[2]).replace(/_/g, ' ') };
		} catch (e) {
			return null;
		}
	},

	/** '수성 (행성)' -> '수성': Wikidata's names have no such additions */
	plainName(title) {
		return title.replace(/\s*\([^()]*\)$/, '') || title;
	},

	hasHangul(text) {
		return /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3]/.test(text);
	},

	/**
	 * Items of Wikidata whose Korean name, or another name in Korean, is just this one
	 * @param {Object[]} found `search` of wbsearchentities (also names that only begin so)
	 * @returns {string[]} ids
	 */
	sameName(found, title) {
		const key = (text) => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
		const names = [key(title), key(this.plainName(title))];
		return (found || []).filter((item) => item.match && item.match.language === 'ko' && names.includes(key(item.match.text)))
			.map((item) => item.id).slice(0, this.MAX_ITEMS);
	},

	/**
	 * What the items say, in their order: { ko: the Korean page there is already, or null,
	 * description, pages: [{ wiki, title }] }. Items with no page of any Wikipedia are left out.
	 * @param {Object} entities of wbgetentities
	 * @param {string[]} wikis those WikiVault offers, the preferred one first. A page in another
	 *   Wikipedia is taken only when none of them has one
	 * @param {function(string): boolean} isSource can pages of this site be translated?
	 */
	candidates(entities, ids, title, wikis, isSource) {
		return ids.map((id) => {
			const entity = (entities || {})[id] || {};
			const links = entity.sitelinks || {};
			const texts = entity.descriptions || {};
			const ko = links.kowiki && links.kowiki.title !== title ? links.kowiki.title : null; // just deleted: still linked
			let sites = wikis.filter((wiki) => links[wiki]);
			if (!sites.length) sites = Object.keys(links).filter((site) => site !== 'kowiki' && isSource(site)).slice(0, 1);
			return {
				ko,
				description: ((texts.ko || texts.en) || {}).value || '',
				pages: sites.map((wiki) => ({ wiki, title: links[wiki].title }))
			};
		}).filter((c) => c.ko || c.pages.length);
	},

	/** The code the machine translation has for the language of a Wikipedia */
	machineCode(lang) {
		return { zh: 'zh-CN', simple: 'en', 'zh-yue': 'yue', nb: 'no', 'zh-classical': 'zh-TW', 'zh-min-nan': 'zh-TW' }[lang] || lang;
	},

	/**
	 * Deletions and moves of a page, the latest first: [{ time, user, what, to: the title it was
	 * moved to, or null, comment }]
	 * @param {Object[]} events of list=logevents
	 */
	log(events) {
		const WHAT = { 'delete/delete': '삭제', 'delete/delete_redir': '삭제', 'delete/restore': '복구', 'move/move': '이동', 'move/move_redir': '이동' };
		return (events || []).filter((e) => WHAT[e.type + '/' + e.action]).slice(0, this.MAX_LOG).map((e) => ({
			time: e.timestamp,
			user: e.user || '(숨겨진 사용자)',
			what: WHAT[e.type + '/' + e.action],
			to: (e.type === 'move' && e.params && e.params.target_title) || null,
			comment: e.comment || ''
		}));
	}
};
