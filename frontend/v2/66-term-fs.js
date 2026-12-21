// Paths of the terminal (design §8): one tree per space, with the file names of
// 25-title-path.js (escaped segments, page files end in '.wiki').
//
//   kowiki:/일반/컴퓨터.wiki     the page 컴퓨터 on kowiki
//   enwiki:/User/Name/A.wiki     User:Name/A on enwiki
//   local:/일반/컴퓨터.wiki      a file of the connected local folder
//   cloud:/일반/컴퓨터.wiki      a file of the cloud space
//
// A path typed in the terminal is relative to the working folder unless it starts
// with '/'. A space prefix ("local:", "enwiki:") reaches another space, from its root
// when the rest is relative. '.' and '..' work as usual.
// The root of a wiki space holds one folder per namespace (siteinfo; the main
// namespace is /일반); a wiki folder lists the pages whose path is under it.

WV.termfs = {
	// The spaces offered by name (start prompt, space without a name): kowiki, enwiki,
	// zhwiki, jawiki, the recently used wikis, local, cloud. Any other Wikipedia is a
	// space too (space frwiki, frwiki:/일반), looked up in 21-wiki-list.js.
	SPACES: () => WV.wikiList.offered().concat(['local', 'cloud']),

	isWiki(spaceId) {
		return WV.wiki.exists(spaceId);
	},

	isSpace(spaceId) {
		return spaceId === 'local' || spaceId === 'cloud' || this.isWiki(spaceId);
	},

	space(spaceId) {
		return this.isWiki(spaceId) ? WV.spaces.wiki(spaceId) : WV.spaces[spaceId]();
	},

	/**
	 * @param {{space: string, path: string}} cwd
	 * @param {string} arg as typed (quotes already removed)
	 * @returns {{space: string, segments: string[], path: string}}
	 */
	resolve(cwd, arg) {
		let space = cwd.space;
		let text = String(arg === undefined ? '' : arg);
		let base = WV.FileSpace.segments(cwd.path);
		const m = /^([a-z_]+):\/*(.*)$/s.exec(text);
		if (m && this.isSpace(m[1])) {
			space = m[1];
			text = '/' + m[2];
		}
		if (text.startsWith('/')) base = [];
		const segments = base.slice();
		text.split('/').forEach((part) => {
			if (!part || part === '.') return;
			if (part === '..') segments.pop();
			else segments.push(part);
		});
		return { space, segments, path: WV.FileSpace.join(segments) };
	},

	show(loc) {
		return loc.space + ':' + loc.path;
	},

	name(loc) {
		return loc.segments[loc.segments.length - 1] || '';
	},

	isPage(loc) {
		return WV.titlePath.isPageFile(this.name(loc));
	},

	/**
	 * URI of a page file, or null. Wiki paths must be the canonical path of their
	 * title (/일반/AC%2FDC.wiki, not /일반/AC/DC.wiki): error 'noncanonical' names it.
	 */
	async uri(loc) {
		if (!this.isPage(loc)) return null;
		if (!this.isWiki(loc.space)) return WV.uri[loc.space](loc.path);
		const table = await WV.wiki.table(loc.space);
		const r = WV.titlePath.fromPath(loc.segments, table);
		if (!r) return null;
		if (!r.canonical) {
			const canonical = WV.titlePath.toPath(r.title, table).path;
			throw WV.spaceError('noncanonical', '"' + r.title + '" 문서의 경로는 ' + canonical + ' 입니다.');
		}
		return WV.uri.wiki(loc.space, r.title);
	},

	/** Location of a URI (for messages and tab completion) */
	async locOf(uri) {
		const p = WV.uri.parse(uri);
		if (!p) return null;
		const path = p.scheme === 'wiki' ? await WV.spaces.wiki(p.wiki).pathFor(uri) : p.path;
		const segments = WV.FileSpace.segments(path);
		return { space: p.scheme === 'wiki' ? p.wiki : p.scheme, segments, path: WV.FileSpace.join(segments) };
	},

	/**
	 * Throws unless the file space can be used now. ask(question) -> Promise<bool>
	 * asks the user (in the terminal) whether to grant access or log in: those need
	 * the key press that answered, as browser user activation.
	 */
	async ensureAccess(spaceId, ask) {
		if (this.isWiki(spaceId)) return;
		const space = this.space(spaceId);
		const status = await space.status();
		if (status.state === 'granted') return;
		if (spaceId === 'local') {
			if (status.state === 'unsupported') throw WV.spaceError('unsupported', '이 브라우저는 로컬 스페이스를 지원하지 않습니다. 크롬을 권장합니다.');
			if (status.state === 'none') throw WV.spaceError('noroot', '연결한 로컬 폴더가 없습니다. 탐색기의 로컬 스페이스에서 폴더를 연결해 주세요.');
			if (await ask('로컬 폴더 "' + status.name + '"에 접근하려면 권한을 다시 허용해야 합니다. 허용할까요?', true)) {
				if (await space.allow()) return;
			}
			throw WV.spaceError('needpermission', '로컬 폴더에 접근할 권한이 없습니다.');
		}
		if (!mw.config.get('wgUserName')) throw WV.spaceError('auth_required', '클라우드 스페이스를 쓰려면 먼저 위키백과에 로그인해야 합니다.');
		if (await ask('클라우드 스페이스를 쓰려면 WikiVault에 로그인해야 합니다. 로그인 창을 열까요?', true)) {
			await space.login();
			if ((await space.status()).state === 'granted') return;
		}
		throw WV.spaceError('auth_required', 'WikiVault에 로그인하지 않았습니다.');
	},

	/**
	 * What is at a location.
	 * @returns {Promise<'folder'|'file'|'other'|null>}
	 */
	async stat(loc) {
		if (!loc.segments.length) return 'folder';
		if (this.isWiki(loc.space)) {
			const table = await WV.wiki.table(loc.space);
			if (this.isPage(loc)) {
				const uri = await this.uri(loc);
				if (!uri) return null;
				const res = await WV.wiki.call(WV.wiki.api(loc.space).get({ action: 'query', titles: WV.uri.parse(uri).title, formatversion: 2 }));
				const page = (res.query.pages || [])[0] || {};
				return page.missing || page.invalid ? null : 'file';
			}
			const info = WV.titlePath.folderInfo(loc.segments, table);
			if (!info) return null;
			if (loc.segments.length === 1) return 'folder';
			const listing = await this.listWikiFolder(loc, null, 50);
			return listing.entries.length ? 'folder' : null;
		}
		const parent = { space: loc.space, segments: loc.segments.slice(0, -1) };
		parent.path = WV.FileSpace.join(parent.segments);
		let listing;
		try {
			listing = await this.space(loc.space).list(parent.path);
		} catch (e) {
			if (e.code === 'notfound') return null;
			throw e;
		}
		const entry = listing.entries.find((e) => e.name === this.name(loc));
		if (!entry) return null;
		return entry.kind === 'folder' ? 'folder' : entry.page ? 'file' : 'other';
	},

	/**
	 * One batch of a folder's entries: { entries: [{ name, kind: 'folder'|'file'|'other' }], next }.
	 * Local and cloud folders come whole; wiki folders in batches of `limit` pages
	 * (pass the returned next back for the following batch).
	 * @param {string} [prefix] only names starting with it (tab completion)
	 * @param {{redirects?: boolean}} [options] redirects: false leaves wiki redirects out (ls without -a)
	 */
	async list(loc, next, limit, prefix, options) {
		const redirects = !options || options.redirects !== false;
		if (this.isWiki(loc.space)) {
			if (!loc.segments.length) {
				const table = await WV.wiki.table(loc.space);
				const entries = table.namespaces.slice().sort((a, b) => a.id - b.id)
					.map((ns) => ({ name: WV.titlePath.encodeSegment(WV.titlePath.nsFolder(ns.id, table)), kind: 'folder' }))
					.filter((e) => !prefix || e.name.startsWith(prefix));
				return { entries, next: null };
			}
			return this.listWikiFolder(loc, next, limit, prefix, redirects);
		}
		const result = await this.space(loc.space).list(loc.path);
		const entries = result.entries
			.map((e) => ({ name: e.name, kind: e.kind === 'folder' ? 'folder' : e.page ? 'file' : 'other' }))
			.filter((e) => !prefix || e.name.startsWith(prefix));
		return { entries, next: null };
	},

	// Pages whose title starts with the folder's prefix, grouped by the next path
	// segment. next: { api: continuation, seen: folder names already shown }.
	async listWikiFolder(loc, next, limit, prefix, redirects) {
		const table = await WV.wiki.table(loc.space);
		const info = WV.titlePath.folderInfo(loc.segments, table);
		if (!info) throw WV.spaceError('notfound', '이름공간 폴더가 아닙니다: ' + loc.path);
		const titlePrefix = info.prefix + (prefix ? WV.titlePath.decodeSegment(prefix.replace(/\.wiki$/, '')) : '');
		const result = await WV.spaces.wiki(loc.space).listPages({
			ns: info.ns,
			prefix: titlePrefix,
			redirects: redirects !== false,
			limit: limit || 200,
			next: next ? next.api : null
		});
		const seen = new Set(next ? next.seen : []);
		const entries = [];
		const depth = loc.segments.length;
		result.pages.forEach((p) => {
			let segments;
			try {
				segments = WV.titlePath.toPath(p.title, table).segments;
			} catch (e) {
				return;
			}
			if (segments.length <= depth) return;
			for (let i = 0; i < depth; i++) {
				if (segments[i] !== loc.segments[i]) return; // e.g. 일반:AC/DC is not under /일반/AC
			}
			const name = segments[depth];
			if (prefix && !name.startsWith(prefix)) return;
			if (segments.length === depth + 1) {
				entries.push({ name, kind: 'file', redirect: p.redirect });
			} else if (!seen.has(name)) {
				seen.add(name);
				entries.push({ name, kind: 'folder' });
			}
		});
		return { entries, next: result.next ? { api: result.next, seen: [...seen] } : null };
	}
};
