// Identifiers for everything that can be opened in a tab (design §3)
//   wiki://kowiki/컴퓨터, wiki://enwiki/Computer   a wiki page (title as written, spaces kept)
//   local:///폴더/파일                              a file of the local space
//   cloud:///폴더/파일                              a file of the cloud space
//   wv://welcome                                    WikiVault's own pages
// A URI is a plain string; parse() splits it. Titles may contain '/', '?', '#',
// so this is not a URL parser: the wiki id ends at the first '/' and the rest
// is the title.

WV.uri = {
	wiki(wiki, title) {
		return 'wiki://' + wiki + '/' + String(title).replace(/_/g, ' ');
	},
	local(path) {
		return 'local://' + WV.uri.normalizePath(path);
	},
	cloud(path) {
		return 'cloud://' + WV.uri.normalizePath(path);
	},
	internal(name) {
		return 'wv://' + name;
	},

	// '/a//b/' -> '/a/b'
	normalizePath(path) {
		const parts = String(path || '').split('/').filter(Boolean);
		return '/' + parts.join('/');
	},

	/**
	 * @returns {{scheme: string, wiki?: string, title?: string, path?: string, name?: string}|null}
	 */
	parse(uri) {
		const match = /^([a-z]+):\/\/(.*)$/s.exec(String(uri || ''));
		if (!match) return null;
		const scheme = match[1];
		const rest = match[2];
		if (scheme === 'wiki') {
			const slash = rest.indexOf('/');
			if (slash <= 0 || slash === rest.length - 1) return null;
			return { scheme, wiki: rest.slice(0, slash), title: rest.slice(slash + 1) };
		}
		if (scheme === 'local' || scheme === 'cloud') {
			if (!rest.startsWith('/')) return null;
			return { scheme, path: WV.uri.normalizePath(rest) };
		}
		if (scheme === 'wv') {
			return rest ? { scheme, name: rest } : null;
		}
		return null;
	},

	// Tab label, e.g. '[enwiki] Computer', '[local] /wiki/컴퓨터'.
	// Local and cloud paths are shown as the explorer shows them: escapes decoded,
	// no '.wiki' (/토론/AC%2FDC.wiki -> /토론/AC/DC).
	label(uri) {
		const p = WV.uri.parse(uri);
		if (!p) return String(uri);
		if (p.scheme === 'wiki') return '[' + p.wiki + '] ' + p.title;
		if (p.scheme === 'local' || p.scheme === 'cloud') {
			const shown = p.path.split('/').filter(Boolean).map((s) => WV.titlePath.displayName(s));
			return '[' + p.scheme + '] /' + shown.join('/');
		}
		return p.name;
	}
};
