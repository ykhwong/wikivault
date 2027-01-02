// Spaces (design §4): where pages and files live. The explorer, tabs and the
// terminal talk to every space through the same interface. This file has the
// interface and the wiki space; the local and cloud spaces are in 27-file-spaces.js.
//
// Space interface (methods a space does not support yet throw WV.NotSupported):
//   scheme                      'wiki' | 'local' | 'cloud'
//   uriFor(path)                -> Promise<string>  path '/일반/컴퓨터.wiki' -> URI
//   pathFor(uri)                -> Promise<string>  URI -> path (with '.wiki')
//   read(uri)                   -> Promise<Document> (wiki: also categories [{title, hidden}])
//   list(dirPath, options)      -> Promise<Listing>         (explorer step)
//   write(uri, text, options)   -> Promise<SaveResult>      (editor step)
//   preview(uri, text)          -> Promise<{displayTitle, html}>  rendered unsaved text
//   move(fromUri, toUri, options)                     (terminal mv, 68-terminal-commands.js)
//   purge(uri)                                        wiki only: the wiki renders the page anew
// Copying is read + write, so it works between spaces. Wiki pages can be deleted or
// tagged for speedy deletion from their tab (69-delete.js); the terminal deletes
// nothing, and files are never deleted. Wiki pages can be protected from their tab
// or with the terminal's pp (69-protect.js).
//
// Document: {
//   uri, title?, exists, text, contentModel?,
//   revision?: { id, timestamp },   // basetimestamp for edit conflicts
//   startTimestamp?,                // starttimestamp for edit conflicts
//   protection?: [{ type, level, expiry }],
//   actions?: { edit, move, protect, delete },   // intestactions of the target wiki
//   redirect?: boolean,
//   globalUser?: boolean,          // no page here, but the wiki shows Meta's (52-global-user.js)
//   associated?: { title, talk, exists } | null, // its talk page (talk: true), or a talk page's subject page
//   user?: { name, anon }           // who would save, on that wiki
// }
// SaveResult: { revid, timestamp, nochange }
// Save failures throw WV.ApiError; code 'editconflict' means someone saved in between.
// Listing: { entries: [{ name, kind: 'file'|'folder'|'both', uri? }], next? }
//
// Paths follow WV.titlePath (25-title-path.js): page files always end in '.wiki'.
// In the wiki space the path is relative to that wiki: /일반/컴퓨터.wiki is
// wiki://kowiki/컴퓨터 in the kowiki space and wiki://enwiki/컴퓨터 in the enwiki one.
// The local and cloud spaces use kowiki's namespace names (they have no language).

WV.NotSupported = class extends Error {
	constructor(what) {
		super(what + ' is not supported yet');
		this.name = 'NotSupported';
	}
};

WV.WikiSpace = class {
	constructor(wiki) {
		if (!WV.wiki.exists(wiki)) throw new Error('Unknown wiki: ' + wiki);
		this.scheme = 'wiki';
		this.wiki = wiki;
	}

	titleOf(uri) {
		const p = WV.uri.parse(uri);
		if (!p || p.scheme !== 'wiki' || p.wiki !== this.wiki) throw new Error('Not a page of ' + this.wiki + ': ' + uri);
		return p.title;
	}

	/** @returns {Promise<string>} null if the path is no page file */
	async uriFor(path) {
		const result = WV.titlePath.fromPath(path, await WV.wiki.table(this.wiki));
		return result ? WV.uri.wiki(this.wiki, result.title) : null;
	}

	async pathFor(uri) {
		return WV.titlePath.toPath(this.titleOf(uri), await WV.wiki.table(this.wiki)).path;
	}

	/**
	 * Current text of a page, with what an editor needs: revision and start
	 * timestamps (edit conflicts), protection, and what the user may do there,
	 * asked of the target wiki itself (a kowiki admin can be a plain user on enwiki).
	 * @returns {Promise<Object>} Document (see above)
	 */
	async read(uri, { text = true } = {}) {
		const title = this.titleOf(uri);
		const res = await WV.wiki.api(this.wiki).get({
			action: 'query',
			titles: title,
			prop: text ? 'revisions|info|categories' : 'revisions|info',
			rvprop: text ? 'ids|timestamp|content' : 'ids|timestamp',
			clprop: text ? 'hidden' : undefined,
			cllimit: text ? 'max' : undefined,
			rvslots: text ? 'main' : undefined,
			inprop: 'protection|watched|associatedpage|talkid|subjectid',
			intestactions: 'edit|create|move|protect|delete',
			meta: 'userinfo',
			curtimestamp: 1,
			formatversion: 2
		});
		const page = (res.query && res.query.pages && res.query.pages[0]) || {};
		if (page.invalid) throw new Error('Invalid title: ' + title + (page.invalidreason ? ' (' + page.invalidreason + ')' : ''));
		const rev = page.revisions && page.revisions[0];
		const slot = rev && rev.slots && rev.slots.main;
		const isTalk = page.ns % 2 === 1;
		// 'edit' alone does not say whether a page that is not there may be made (enwiki: not by everybody)
		const { create, ...actions } = page.actions || {};
		if (page.missing && !create) actions.edit = false;
		return {
			uri: WV.uri.wiki(this.wiki, page.title || title),
			title: page.title || title,
			ns: typeof page.ns === 'number' ? page.ns : null,
			exists: !page.missing,
			globalUser: !!(page.missing && page.known && page.ns === 2),
			text: slot ? slot.content : '',
			contentModel: (slot && slot.contentmodel) || page.contentmodel || 'wikitext',
			revision: rev ? { id: rev.revid, timestamp: rev.timestamp } : null,
			startTimestamp: res.curtimestamp,
			protection: page.protection || [],
			actions,
			redirect: !!page.redirect,
			watched: !!page.watched, // by the user
			associated: page.associatedpage
				? { title: page.associatedpage, talk: !isTalk, exists: !!(isTalk ? page.subjectid : page.talkid) }
				: null,
			// categories of the saved revision; hidden ones carry __HIDDENCAT__
			categories: (page.categories || []).map((c) => ({ title: c.title, hidden: !!c.hidden })),
			user: res.query && res.query.userinfo
				? { name: res.query.userinfo.name, anon: !!res.query.userinfo.anon }
				: null
		};
	}

	/**
	 * Text of one revision
	 * @returns {Promise<{id: number, timestamp: string, text: string}>}
	 */
	async readRevision(revid) {
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
			action: 'query',
			revids: revid,
			prop: 'revisions',
			rvprop: 'ids|timestamp|content',
			rvslots: 'main',
			formatversion: 2
		}));
		const page = (res.query && res.query.pages && res.query.pages[0]) || {};
		const rev = page.revisions && page.revisions[0];
		if (!rev) throw new Error('No such revision: ' + revid);
		return { id: rev.revid, timestamp: rev.timestamp, text: rev.slots.main.content || '' };
	}

	/**
	 * Saves a page (design §7.2). base is the Document the text was edited from:
	 * its revision timestamp and start timestamp let MediaWiki detect an edit made
	 * in between (editconflict) or a deletion (pagedeleted), and its exists flag
	 * stops a page created in between from being overwritten (articleexists).
	 * @param {Object} options summary, minor, tags (change tags), base (Document), force (no conflict check)
	 * @returns {Promise<{revid: number, timestamp: string, nochange: boolean}>}
	 */
	async write(uri, text, options = {}) {
		const title = this.titleOf(uri);
		const base = options.base || {};
		const params = {
			action: 'edit',
			title,
			text,
			summary: options.summary || '',
			formatversion: 2
		};
		if (options.minor) params.minor = 1;
		if (options.tags) params.tags = options.tags;
		if (!options.force) {
			if (base.revision) params.basetimestamp = base.revision.timestamp;
			if (base.startTimestamp) params.starttimestamp = base.startTimestamp;
			if (base.exists === false) params.createonly = 1;
			else if (base.exists) params.nocreate = 1;
		}
		// Logged in when the page was opened: never fall back to saving as an IP
		if (base.user && !base.user.anon) params.assert = 'user';
		// MediaWiki reports no conflict when every revision since basetimestamp is the
		// user's own (EditPage's "same user" rule), so a second tab or another window of
		// the same user would be overwritten silently. Check the latest revision first.
		if (!options.force) await this.checkLatest(title, base);
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).postWithEditToken(params));
		const edit = res.edit || {};
		if (edit.result !== 'Success') {
			// CAPTCHA, or an extension that stopped the edit without an API error
			throw new WV.ApiError(edit.captcha ? 'captcha' : 'editfailed', {
				error: { info: edit.captcha ? '보안 문자(CAPTCHA)를 입력해야 합니다. 위키백과에서 직접 저장해 주세요.' : '저장하지 못했습니다.' },
				edit
			});
		}
		return { revid: edit.newrevid || null, timestamp: edit.newtimestamp || null, nochange: !!edit.nochange };
	}

	/**
	 * Has the wiki render a page anew, with its links tables (language links, categories…):
	 * what a null edit is for, but it makes no edit and needs no edit right.
	 */
	async purge(uri) {
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).post({
			action: 'purge', titles: this.titleOf(uri), forcelinkupdate: 1, formatversion: 2
		}));
		const page = (res.purge || [])[0] || {};
		const fail = (code, info) => {
			throw new WV.ApiError(code, { error: { code, info } });
		};
		if (page.missing) fail('missingtitle', '없는 문서입니다.');
		// Too many in a short time is only a warning in the answer
		if (!page.purged || !page.linkupdate) fail('ratelimited', '위키백과가 요청을 받아들이지 않았습니다. 잠시 뒤 다시 해 주세요.');
	}

	/**
	 * Throws WV.ApiError 'editconflict' (or 'articleexists' / 'pagedeleted') when the
	 * page is no longer at the base revision. Who made the newer revision does not matter.
	 */
	async checkLatest(title, base) {
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
			action: 'query',
			titles: title,
			prop: 'revisions',
			rvprop: 'ids|timestamp|user',
			formatversion: 2
		}));
		const page = (res.query && res.query.pages && res.query.pages[0]) || {};
		const rev = page.revisions && page.revisions[0];
		const fail = (code, info) => {
			throw new WV.ApiError(code, { error: { code, info } });
		};
		if (base.exists === false && !page.missing) fail('articleexists', 'The page was created in the meantime.');
		if (base.exists && page.missing) fail('pagedeleted', 'The page was deleted in the meantime.');
		if (base.revision && rev && rev.revid !== base.revision.id) {
			fail('editconflict', 'Edit conflict: revision ' + rev.revid + ' by ' + rev.user + ' was saved in the meantime.');
		}
	}

	/**
	 * Renders unsaved wikitext as it would show on that page (action=parse, pre-save
	 * transform applied, so ~~~~ and subst: show as they will be saved).
	 * @returns {Promise<{title: string, displayTitle: string, html: string, moduleStyles: string[]}>}
	 */
	async preview(uri, text) {
		const title = this.titleOf(uri);
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).post({
			action: 'parse',
			title,
			text,
			pst: 1,
			preview: 1,
			contentmodel: 'wikitext',
			prop: 'text|displaytitle|modules', // modules: modulestyles comes with it
			disableeditsection: 1,
			disabletoc: 1, // headings are listed in the sidebar's 개요 (63-outline.js)
			disablelimitreport: 1,
			formatversion: 2
		}));
		const p = res.parse;
		return { title: p.title || title, displayTitle: p.displaytitle || title, html: p.text, moduleStyles: p.modulestyles || [] };
	}

	/** Sorts [{ title }] of one namespace the way the wiki lists them, in place */
	static sortPages(pages, ns) {
		// MediaWiki sorts by the stored title: underscores for spaces, no namespace
		// prefix, by code point. Plain string comparison of that key matches.
		const key = (title) => (ns === 0 ? title : title.slice(title.indexOf(':') + 1)).replace(/ /g, '_');
		return pages.sort((a, b) => (key(a.title) < key(b.title) ? -1 : key(a.title) > key(b.title) ? 1 : 0));
	}

	/**
	 * One page of titles in a namespace (list=allpages as a generator, so the
	 * redirect flag comes along). Continuation only goes forward: callers keep
	 * the `next` values they got to go back (no jumping, no total count).
	 * `next` is opaque: { rest: pages already fetched, after: API continuation|null }.
	 * @param {Object} options
	 *   ns: namespace id; prefix: title prefix without the namespace ('' for all);
	 *   redirects: include redirects; limit: 1-500; next: the previous result's next
	 * @returns {Promise<{pages: {title: string, redirect: boolean}[], next: Object|null}>}
	 */
	async listPages(options) {
		const limit = Math.min(500, Math.max(1, options.limit || 50));
		const MAX_ROUNDS = 10;
		const ns = options.ns || 0;
		const pages = options.next ? options.next.rest.slice() : [];
		let after = options.next ? options.next.after : null;
		let more = !options.next || !!after;
		// Wikipedia runs in miser mode: gapfilterredir is applied after the limit, so a
		// batch of 50 can come back with 2-6 pages where enwiki has many redirects, and
		// filling one page took up to 10 requests in a row. A batch of 500 takes about as
		// long as one of 50, so scan 500 at a time and keep what is left over for the
		// next page, which then often needs no request at all.
		const batch = options.redirects ? limit : 500;
		for (let round = 0; round < MAX_ROUNDS && more && pages.length < limit; round++) {
			const params = {
				action: 'query',
				generator: 'allpages',
				gapnamespace: ns,
				gaplimit: batch,
				gapfilterredir: options.redirects ? 'all' : 'nonredirects',
				prop: 'info',
				formatversion: 2
			};
			if (options.prefix) params.gapprefix = options.prefix;
			const res = await WV.wiki.api(this.wiki).get(Object.assign(params, after || {}));
			((res.query && res.query.pages) || []).forEach((p) => pages.push({ title: p.title, redirect: !!p.redirect }));
			after = res.continue || null;
			more = !!after;
		}
		WV.WikiSpace.sortPages(pages, ns); // generator results are not in order
		const rest = pages.splice(limit);
		return { pages, next: rest.length || after ? { rest, after } : null };
	}

	/**
	 * One page of a folder's entries, for the explorer: the pages right in it and its
	 * folders, by the rules of 25-title-path.js. A page with subpages is one entry with
	 * both a title and folder: true. (The terminal groups listPages itself, 66-term-fs.js.)
	 * @param {Object} options
	 *   ns: namespace id; dir: folder names under the namespace ([] for the namespace);
	 *   prefix: start of the names in the folder; redirects, limit, next: as in listPages
	 * @returns {Promise<{entries: {name: string, title: string|null, folder: boolean, redirect: boolean}[],
	 *   self: {title: string, redirect: boolean}|null, next: Object|null}>}
	 *   title: the page of that name, null when there is none; self: the folder's own page
	 */
	async listFolder(options) {
		const MAX_ROUNDS = 10;
		const table = await WV.wiki.table(this.wiki);
		const ns = options.ns || 0;
		const dir = options.dir || [];
		const depth = dir.length;
		const limit = Math.min(500, Math.max(1, options.limit || 50));
		const nsPrefix = ns === 0 ? '' : table.byId.get(ns).name + ':';
		const base = dir.map((name) => name + '/').join('');
		// Path parts of a title in this folder, or null (토론:A/B is not in 토론:A's folder)
		const partsIn = (title) => {
			const parts = WV.titlePath.partsOf(title, table);
			return parts.length > depth && dir.every((name, i) => parts[i] === name) ? parts : null;
		};
		const next = options.next;
		const entries = next ? next.rest.map((e) => Object.assign({}, e)) : []; // next stays usable for going back
		const folders = new Set(next ? next.folders : []);
		const byName = new Map(entries.map((e) => [e.name, e]));
		let after = next ? next.after : null;
		let more = !next || !!after;
		// 500 at a time, as subpages of one folder and hidden redirects (see listPages)
		// give few entries; the main namespace with redirects needs no more than it shows
		const batch = options.redirects && ns === 0 ? Math.min(500, limit + 1) : 500;
		// One entry more than shown: a page and its folder (A, then A/B) stay together
		for (let round = 0; round < MAX_ROUNDS && more && entries.length <= limit; round++) {
			const params = {
				action: 'query',
				generator: 'allpages',
				gapnamespace: ns,
				gaplimit: batch,
				gapfilterredir: options.redirects ? 'all' : 'nonredirects',
				prop: 'info',
				formatversion: 2
			};
			if (base || options.prefix) params.gapprefix = base + (options.prefix || '');
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign(params, after || {})));
			const pages = ((res.query && res.query.pages) || []).slice();
			WV.WikiSpace.sortPages(pages, ns).forEach((p) => {
				const parts = partsIn(p.title);
				if (!parts) return;
				const name = parts[depth];
				const known = byName.get(name);
				if (parts.length === depth + 1) {
					if (known) Object.assign(known, { title: p.title, redirect: !!p.redirect });
					else add({ name, title: p.title, folder: false, redirect: !!p.redirect });
				} else if (!folders.has(name)) {
					folders.add(name);
					if (known) known.folder = true;
					else add({ name, title: null, folder: true, redirect: false });
				}
			});
			after = res.continue || null;
			more = !!after;
			// The rest of a folder already listed is skipped: go on after 'A/…' ('0' is the
			// character after '/'). Not where 'A/…' also holds pages outside the folder (토론).
			const at = after && after.gapcontinue ? partsIn(nsPrefix + after.gapcontinue) : null;
			if (at && at.length > depth + 1 && folders.has(at[depth])) {
				const inside = partsIn(nsPrefix + base + at[depth] + '/x');
				if (inside && inside.length > depth + 1) after = { gapfrom: base + at[depth] + '0' };
			}
		}
		function add(entry) {
			entries.push(entry);
			byName.set(entry.name, entry);
		}
		const rest = entries.splice(limit);

		// Pages of the folders' names: hidden redirects, and pages listed before another
		// name that sorts between them and their subpages (A, A-1, A/B)
		const unknown = entries.filter((e) => e.folder && !e.title);
		const selfTitle = depth ? nsPrefix + dir.join('/') : null;
		const found = await this.existing(unknown.map((e) => nsPrefix + base + e.name).concat(selfTitle || []));
		unknown.forEach((e) => {
			const page = found.get(nsPrefix + base + e.name);
			if (page) Object.assign(e, page);
		});
		return {
			entries,
			self: (selfTitle && found.get(selfTitle)) || null,
			next: rest.length || after ? { rest, after, folders: [...folders] } : null
		};
	}

	/**
	 * Which of the titles exist: Map title as asked -> { title, redirect }. A failed
	 * lookup leaves its titles out.
	 */
	async existing(titles) {
		const result = new Map();
		for (let i = 0; i < titles.length; i += 50) {
			const batch = titles.slice(i, i + 50);
			let q;
			try {
				q = (await WV.wiki.call(WV.wiki.api(this.wiki).get({
					action: 'query', titles: batch.join('|'), prop: 'info', formatversion: 2
				}))).query || {};
			} catch (e) {
				console.warn('WikiVault v2: page lookup failed', e);
				continue;
			}
			const normalized = new Map((q.normalized || []).map((n) => [n.from, n.to]));
			const pages = new Map((q.pages || []).map((p) => [p.title, p]));
			batch.forEach((t) => {
				const p = pages.get(normalized.get(t) || t);
				if (p && !p.missing && !p.invalid) result.set(t, { title: p.title, redirect: !!p.redirect });
			});
		}
		return result;
	}

	/**
	 * Rendered HTML of the current revision (action=parse), for read-only views.
	 * @returns {Promise<{title: string, displayTitle: string, html: string, revid: number, moduleStyles: string[]}|null>}
	 *   null if the page does not exist
	 */
	async parse(uri) {
		const title = this.titleOf(uri);
		try {
			const res = await WV.wiki.api(this.wiki).get({
				action: 'parse',
				page: title,
				prop: 'text|displaytitle|revid|modules', // modules: modulestyles comes with it
				// (with the section edit links: 54-section-icons.js reads the section numbers in them)
				disabletoc: 1, // headings are listed in the sidebar's 개요 (63-outline.js)
				disablelimitreport: 1,
				formatversion: 2
			});
			const p = res.parse;
			return { title: p.title, displayTitle: p.displaytitle || p.title, html: p.text, revid: p.revid, moduleStyles: p.modulestyles || [] };
		} catch (code) {
			if (code === 'missingtitle') return null;
			throw code;
		}
	}

	list() {
		return Promise.reject(new WV.NotSupported('Listing the wiki space by path'));
	}

	/**
	 * What moving a page involves (terminal mv, design §8), asked of the target wiki:
	 * may the user move it, may they leave no redirect (suppressredirect) or move
	 * subpages, and is there a talk page or are there subpages to take along.
	 * @returns {Promise<Object>} { title, exists, canMove, talk: title|null, hasSubpages,
	 *   rights: { suppressredirect, movesubpages }, target: { title, exists } }
	 */
	async moveInfo(uri, toTitle) {
		const title = this.titleOf(uri);
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
			action: 'query',
			titles: [title, toTitle].join('|'),
			prop: 'info',
			inprop: 'talkid|subjectid',
			intestactions: 'move',
			meta: 'userinfo',
			uiprop: 'rights',
			formatversion: 2
		}));
		const pages = (res.query && res.query.pages) || [];
		const norm = {};
		((res.query && res.query.normalized) || []).forEach((n) => { norm[n.from] = n.to; });
		const find = (t) => pages.find((p) => p.title === (norm[t] || t)) || {};
		const page = find(title);
		const target = find(toTitle);
		if (page.invalid || target.invalid) throw WV.spaceError('invalidtitle', '올바르지 않은 제목입니다: ' + (page.invalid ? title : toTitle));
		const table = await WV.wiki.table(this.wiki);
		const ns = table.byId.get(page.ns || 0);
		let hasSubpages = false;
		if (!page.missing && ns && ns.subpages) {
			const rest = page.ns ? page.title.slice(page.title.indexOf(':') + 1) : page.title;
			const sub = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query', list: 'allpages', apnamespace: page.ns || 0, apprefix: rest + '/', aplimit: 1, formatversion: 2
			}));
			hasSubpages = !!(sub.query && sub.query.allpages && sub.query.allpages.length);
		}
		let talk = null;
		if (page.talkid) {
			const talkRes = await WV.wiki.call(WV.wiki.api(this.wiki).get({ action: 'query', pageids: page.talkid, formatversion: 2 }));
			talk = (talkRes.query.pages[0] || {}).title || null;
		}
		const rights = (res.query && res.query.userinfo && res.query.userinfo.rights) || [];
		return {
			title: page.title || title,
			exists: !page.missing,
			canMove: !!(page.actions && page.actions.move),
			talk,
			hasSubpages,
			rights: { suppressredirect: rights.includes('suppressredirect'), movesubpages: rights.includes('move-subpages') },
			anon: !!(res.query && res.query.userinfo && res.query.userinfo.anon),
			target: { title: target.title || toTitle, exists: !!target.title && !target.missing }
		};
	}

	/**
	 * What deleting a page involves (design §7.2): may the user delete it or only tag
	 * it, is a speedy deletion already requested (the wiki's tracking template), its
	 * talk page and its creator (to notify on enwiki).
	 */
	async deletionInfo(uri) {
		const title = this.titleOf(uri);
		const speedy = WV.CONST.WIKIS[this.wiki].speedy || null;
		const params = {
			action: 'query',
			titles: title,
			prop: speedy ? 'info|templates|revisions' : 'info|revisions',
			inprop: 'talkid',
			intestactions: 'edit|delete',
			rvdir: 'newer',
			rvlimit: 1,
			rvprop: 'user|timestamp',
			meta: 'userinfo',
			formatversion: 2
		};
		if (speedy) params.tltemplates = speedy.tracking;
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(params));
		const page = (res.query.pages || [])[0] || {};
		let talk = null;
		if (page.talkid) {
			const t = await WV.wiki.call(WV.wiki.api(this.wiki).get({ action: 'query', pageids: page.talkid, formatversion: 2 }));
			talk = (t.query.pages[0] || {}).title || null;
		}
		const user = res.query.userinfo || {};
		return {
			title: page.title || title,
			ns: page.ns || 0,
			exists: !page.missing && !page.invalid,
			redirect: !!page.redirect,
			canDelete: !!(page.actions && page.actions.delete),
			canEdit: !!(page.actions && page.actions.edit),
			tagged: !!(page.templates && page.templates.length),
			canRequestSpeedy: !!speedy,
			talk,
			creator: page.revisions && page.revisions[0] ? page.revisions[0].user : null,
			me: user.name || null,
			anon: !!user.anon
		};
	}

	/**
	 * Reason presets of the wiki's own delete form (MediaWiki:Deletereason-dropdown),
	 * expanded for this page (the list depends on the namespace).
	 * @returns {Promise<{group: string, reason: string, label: string, code: string|null}[]>}
	 */
	async deleteReasons(uri) {
		return this.reasonPresets(uri, 'Deletereason-dropdown');
	}

	/** Reason presets of the wiki's own protect form (MediaWiki:Protect-dropdown) */
	async protectReasons(uri) {
		return this.reasonPresets(uri, 'Protect-dropdown');
	}

	/** Reason presets of the wiki's own move form (MediaWiki:Movepage-reason-dropdown) */
	async moveReasons(uri) {
		return this.reasonPresets(uri, 'Movepage-reason-dropdown');
	}

	/** A '* group / ** reason' dropdown message of the wiki, expanded for the page */
	async reasonPresets(uri, message) {
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).post({
			action: 'expandtemplates',
			title: this.titleOf(uri),
			text: '{{MediaWiki:' + message + '}}',
			prop: 'wikitext',
			formatversion: 2
		}));
		const plain = (text) => text.replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/&#32;/g, ' ').replace(/\s+/g, ' ').trim();
		const items = [];
		let group = '';
		String(res.expandtemplates.wikitext || '').split('\n').forEach((line) => {
			const m = /^(\*+)\s*(.*)$/.exec(line.trim());
			if (!m || !m[2]) return;
			if (m[1].length === 1) {
				group = plain(m[2]);
				return;
			}
			const label = plain(m[2]);
			const code = /^([A-Z]{1,2}\d+)\b/.exec(label);
			items.push({ group, reason: m[2].trim(), label, code: code ? code[1] : null });
		});
		return items;
	}

	/**
	 * What protecting a page involves (design §7.2): may the user protect it, which
	 * restriction types apply (edit/move, upload for files; create for missing pages),
	 * the wiki's levels, the current protection, and the expiry presets
	 * (MediaWiki:Protect-expiry-options, 'label:value,...').
	 */
	async protectionInfo(uri) {
		const title = this.titleOf(uri);
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
			action: 'query',
			titles: title,
			prop: 'info',
			inprop: 'protection',
			intestactions: 'protect',
			meta: 'siteinfo|userinfo|allmessages',
			siprop: 'restrictions',
			ammessages: 'protect-expiry-options',
			formatversion: 2
		}));
		const page = (res.query.pages || [])[0] || {};
		const r = res.query.restrictions || {};
		const exists = !page.missing && !page.invalid;
		const types = (r.types || ['edit', 'move', 'upload', 'create'])
			.filter((t) => (exists ? t !== 'create' : t === 'create'))
			.filter((t) => t !== 'upload' || page.ns === 6);
		const current = {};
		const inherited = [];
		let cascade = false;
		(page.protection || []).forEach((p) => {
			if (p.source) {
				inherited.push(p); // cascading protection from another page
				return;
			}
			current[p.type] = { level: p.level, expiry: p.expiry };
			if (p.cascade !== undefined && p.cascade !== false) cascade = true;
		});
		const msg = ((res.query.allmessages || [])[0] || {}).content || '';
		const expiries = msg && msg !== '-'
			? msg.split(',').map((part) => {
				const i = part.indexOf(':');
				return i < 0 ? { label: part.trim(), value: part.trim() } : { label: part.slice(0, i).trim(), value: part.slice(i + 1).trim() };
			}).filter((e) => e.label && e.value)
			: [];
		return {
			title: page.title || title,
			ns: page.ns || 0,
			exists,
			invalid: !!page.invalid,
			canProtect: !!(page.actions && page.actions.protect),
			types,
			levels: r.levels || ['', 'autoconfirmed', 'sysop'],
			cascadingLevels: r.cascadinglevels || ['sysop'],
			current,
			cascade,
			inherited,
			expiries,
			anon: !!(res.query.userinfo || {}).anon
		};
	}

	/**
	 * Sets the protection of a page. options.protections: { edit: { level, expiry }, ... }
	 * (level '' lifts that type); options.reason, options.cascade.
	 */
	async protect(uri, options = {}) {
		const types = Object.keys(options.protections || {});
		const params = {
			action: 'protect',
			title: this.titleOf(uri),
			protections: types.map((t) => t + '=' + (options.protections[t].level || 'all')).join('|'),
			expiry: types.map((t) => (options.protections[t].level && options.protections[t].expiry) || 'infinite').join('|'),
			reason: options.reason || '',
			formatversion: 2
		};
		if (options.cascade) params.cascade = 1;
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).postWithToken('csrf', params));
		return res.protect || {};
	}

	/** Deletes a page. options: reason, deletetalk */
	async remove(uri, options = {}) {
		const params = { action: 'delete', title: this.titleOf(uri), reason: options.reason || '', formatversion: 2 };
		if (options.deletetalk) params.deletetalk = 1;
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).postWithToken('csrf', params));
		return res.delete || {};
	}

	/**
	 * Requests a speedy deletion: puts the tag at the very top (it must be above a
	 * redirect, or the redirect keeps working), without touching the rest.
	 */
	async requestDeletion(uri, tag, summary) {
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).postWithEditToken({
			action: 'edit',
			title: this.titleOf(uri),
			prependtext: tag + '\n',
			summary,
			nocreate: 1,
			assert: 'user',
			formatversion: 2
		}));
		const edit = res.edit || {};
		if (edit.result !== 'Success') throw new WV.ApiError('editfailed', { error: { info: '삭제 신청 틀을 붙이지 못했습니다.' }, edit });
		return edit;
	}

	/** Adds a message at the end of a page (enwiki: telling the creator) */
	async appendTo(title, text, summary) {
		return WV.wiki.call(WV.wiki.api(this.wiki).postWithEditToken({
			action: 'edit', title, appendtext: text, summary, assert: 'user', formatversion: 2
		}));
	}

	/**
	 * Moves (renames) a page. options: reason, noredirect, movetalk, movesubpages.
	 * @returns {Promise<Object>} the API's move result
	 */
	async move(uri, toUri, options = {}) {
		const p = WV.uri.parse(toUri);
		if (!p || p.scheme !== 'wiki' || p.wiki !== this.wiki) throw WV.spaceError('crossspace', '다른 위키로는 옮길 수 없습니다.');
		const params = {
			action: 'move',
			from: this.titleOf(uri),
			to: p.title,
			reason: options.reason || '',
			formatversion: 2
		};
		if (options.noredirect) params.noredirect = 1;
		if (options.movetalk) params.movetalk = 1;
		if (options.movesubpages) params.movesubpages = 1;
		if (options.assertUser) params.assert = 'user';
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).postWithToken('csrf', params));
		return res.move || {};
	}
};

WV.spaces = {
	wikiSpaces: {},

	/** The wiki space of one wiki, e.g. WV.spaces.wiki('enwiki') */
	wiki(wiki) {
		if (!this.wikiSpaces[wiki]) this.wikiSpaces[wiki] = new WV.WikiSpace(wiki);
		return this.wikiSpaces[wiki];
	},

	/** The local space (one folder of this computer) */
	local() {
		if (!this.localSpace) this.localSpace = new WV.LocalSpace();
		return this.localSpace;
	},

	/** The cloud space (the user's private folder on the WikiVault server) */
	cloud() {
		if (!this.cloudSpace) this.cloudSpace = new WV.CloudSpace();
		return this.cloudSpace;
	},

	/** The space a URI belongs to */
	forUri(uri) {
		const p = WV.uri.parse(uri);
		if (!p) return null;
		if (p.scheme === 'wiki') return WV.wiki.exists(p.wiki) ? this.wiki(p.wiki) : null;
		if (p.scheme === 'local') return this.local();
		if (p.scheme === 'cloud') return this.cloud();
		return null;
	}
};
