// Short descriptions kept in the page itself, as pure functions (tested in
// frontend/tests/v2/short-desc-text.test.js). Only enwiki has them ({{Short description|…}},
// WV.CONST.WIKIS localShortDesc); every other wiki shows Wikidata's description.
// Follows en:MediaWiki:Gadget-Shortdesc-helper.js. Used by 52-short-desc.js.

WV.shortDescText = {
	START: /\{\{\s*short[ _]+description\s*\|/i,

	/**
	 * The {{Short description|…}} of a page. Templates inside it ({{!}}) are allowed.
	 * @returns {{start: number, end: number, value: string}|null} value: its first parameter
	 */
	find(wikitext) {
		const text = String(wikitext || '');
		const m = this.START.exec(text);
		if (!m) return null;
		const from = m.index + m[0].length;
		let depth = 1;
		let i = from;
		while (i < text.length) {
			const two = text.substr(i, 2);
			if (two === '{{') {
				depth++;
				i += 2;
			} else if (two === '}}') {
				depth--;
				i += 2;
				if (!depth) {
					const value = text.slice(from, i - 2).split('|')[0].replace(/^\s*1\s*=/, '').trim();
					return { start: m.index, end: i, value };
				}
			} else {
				i++;
			}
		}
		return null; // never closed
	},

	/** Odd spaces to plain ones, invisible characters out (ZWJ/ZWNJ stay: some scripts need them) */
	clean(text) {
		return String(text).replace(/[\u00A0\u2009\u200A\u202F\s]+/g, ' ').replace(/[\u200B\uFEFF]/g, '').trim();
	},

	/**
	 * What is written into the template: an en dash in year ranges, a capital first
	 * letter (unless a local description is only being edited), 'none' when empty.
	 */
	forPage(text, keepCase) {
		let s = this.clean(text).replace(/(\d\d+)-(\d\d+)/, '$1–$2');
		if (!s || s.toLowerCase() === 'none') return 'none';
		if (!keepCase) s = s.charAt(0).toUpperCase() + s.slice(1);
		return s;
	},

	/** Wikitext a description cannot hold (it is plain text, and would break the template) */
	hasMarkup(text) {
		return /\{\{|\}\}|\[\[|\]\]/.test(text);
	},

	/** The wikitext with this description: the template replaced, or added (redirects: at the end) */
	apply(wikitext, description, isRedirect) {
		const template = '{{Short description|' + (description.includes('=') ? '1=' : '') +
			description.replace(/\|/g, '{{!}}') + '}}';
		const found = this.find(wikitext);
		if (found) return wikitext.slice(0, found.start) + template + wikitext.slice(found.end);
		return isRedirect ? wikitext + '\n' + template : template + '\n' + wikitext;
	},

	/**
	 * Edit summary, worded as the gadget's.
	 * kind: 'change' (the page's template), 'custom' (over one a template generates),
	 *       'local' (over Wikidata's), 'add' (there was none)
	 */
	summary(kind, from, to) {
		const none = to === 'none';
		const sd = '[[Wikipedia:Short description|short description]]';
		const blank = '[[WP:SDNONE|intentionally blank]]';
		if (kind === 'change') {
			return 'Changing ' + sd + ' from "' + (from || 'none') + '" to ' + (none ? 'one that is ' + blank : '"' + to + '"');
		}
		if (kind === 'custom') {
			return none ? 'Adding ' + blank + ' description, instead of automatically generated description'
				: 'Adding ' + sd + ': "' + to + '", overriding automatically generated description';
		}
		if (kind === 'local') {
			if (!none && to.toLowerCase() === String(from).toLowerCase()) return 'Importing Wikidata ' + sd + ': "' + to + '"';
			return none ? 'Adding ' + blank + ' description, overriding Wikidata description "' + from + '"'
				: 'Adding local ' + sd + ': "' + to + '", overriding Wikidata description "' + from + '"';
		}
		return none ? 'Adding ' + blank + ' description' : 'Adding ' + sd + ': "' + to + '"';
	}
};
