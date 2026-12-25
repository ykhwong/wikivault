// Wiki title <-> file path mapping (design §5).
// Used by every space, the terminal, and copying/saving between spaces.
//
// Pure functions: nothing here touches mw, the DOM or the network, so
// frontend/tests/v2/title-path.test.js runs this file under Node as it is.
// Namespace data comes in as a "namespace table" built from siteinfo
// (tableFromSiteinfo), one per wiki.
//
// A path is a list of segments under the space root:
//   사용자:이름/연습장/A    -> /사용자/이름/연습장/A.wiki
//   토론:AC/DC             -> /토론/AC%2FDC.wiki
//   토론:AC/DC/Archive 2   -> /토론/AC%2FDC/Archive 2.wiki
//   컴퓨터                 -> /일반/컴퓨터.wiki
//
// Rules
// 1. The first segment is the namespace folder: the wiki's local namespace name,
//    or MAIN_FOLDER ('일반') for the main namespace.
// 2. Where '/' splits folders:
//    - Main, Talk, Draft, Draft talk (ids 0, 1, 118, 119; by id because kowiki's
//      Draft namespaces have Korean canonical names): '/' is part of the file
//      name, whatever siteinfo says, so they map 1:1 to main-namespace titles.
//      Archive exception: the first '/' that is followed by 보관, 보존 or
//      archive/Archive starts subpage folders (토론:A/보존1 -> /토론/A/보존1.wiki).
//    - Other namespaces with subpages (siteinfo `subpages`): '/' is a folder separator.
//      Exception: under 사용자:{name}/WikiVault/ the rest is one file name.
//    - Other namespaces without subpages (e.g. 파일, 분류): '/' is part of the name.
//    A '/' only splits between two non-empty parts: 'A//B' and a trailing '/'
//    stay in the name.
// 3. Every page file ends in '.wiki', even if the title ends in '.js' etc.
// 4. Escaping (percent-encoding, upper-case hex), per segment:
//    % : ? " * / \ < > | and control characters; trailing dots and spaces (Windows
//    drops them); a leading character of a Windows device name (CON, NUL, COM1...).
//    Other characters, Korean included, are kept as they are.
// Reverse (fromPath): decode every segment and join them with '/'. Paths that the
// forward mapping would not produce (e.g. /일반/A/B.wiki) still give a title, with
// canonical: false, so callers can refuse them.

WV.titlePath = (() => {
	const EXT = '.wiki';
	const MAIN_FOLDER = '일반';
	const FLAT_NS = [0, 1, 118, 119];      // never subpages
	const ARCHIVE_NS = [0, 1, 118, 119];   // archive exception applies
	const USER_NS = 2;
	const ARCHIVE_RE = /^(보관|보존|[aA]rchive)/;
	const WIKIVAULT_RE = /^([^/]+)\/WikiVault\/(.+)$/s;
	const ESCAPE_RE = /[%:?"*/\\<>|\x00-\x1f\x7f]/g;
	const RESERVED_RE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;

	const hex = (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0');

	function encodeSegment(text) {
		let out = String(text).replace(ESCAPE_RE, hex);
		out = out.replace(/[. ]+$/, (tail) => tail.replace(/[. ]/g, hex));
		const base = out.split('.')[0].replace(/ +$/, '');
		if (RESERVED_RE.test(base)) out = hex(out[0]) + out.slice(1);
		return out;
	}

	function decodeSegment(text) {
		return String(text).replace(/%([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
	}

	// Split on '/' with a non-'/' character on both sides
	const splitSubpages = (text) => text.split(/(?<=[^/])\/(?=[^/])/);

	const normalizeName = (name) => String(name).replace(/_/g, ' ').trim().toLowerCase();

	/**
	 * Builds a namespace table from action=query&meta=siteinfo
	 * &siprop=namespaces|namespacealiases&formatversion=2 (the `query` object).
	 * Media (-2) and Special (-1) are left out: they are not pages.
	 */
	function tableFromSiteinfo(query, options = {}) {
		const namespaces = Object.values(query.namespaces || {})
			.filter((ns) => ns.id >= 0)
			.map((ns) => ({
				id: ns.id,
				name: ns.name,
				canonical: ns.canonical || '',
				subpages: !!ns.subpages,
				case: ns.case || 'first-letter'
			}));
		const byId = new Map(namespaces.map((ns) => [ns.id, ns]));
		const byName = new Map();
		const add = (name, ns) => {
			const key = normalizeName(name);
			if (key && ns && !byName.has(key)) byName.set(key, ns);
		};
		namespaces.forEach((ns) => {
			add(ns.name, ns);
			add(ns.canonical, ns);
		});
		(query.namespacealiases || []).forEach((a) => add(a.alias, byId.get(a.id)));
		return { namespaces, byId, byName, mainFolder: options.mainFolder || MAIN_FOLDER };
	}

	/**
	 * Splits a title into namespace and the rest, normalized the way MediaWiki
	 * would: underscores to spaces, first letter upper-cased where the namespace
	 * is case: first-letter. Prefixes that are no namespace stay in the title.
	 * @returns {{ns: Object, rest: string}}
	 */
	function splitTitle(title, table) {
		let text = String(title).replace(/_/g, ' ').replace(/ +/g, ' ').trim();
		let ns = table.byId.get(0);
		// A leading ':' (as in [[:분류:A]]) is dropped; the namespace still counts
		if (text.startsWith(':')) text = text.slice(1).trim();
		const colon = text.indexOf(':');
		if (colon > 0) {
			const found = table.byName.get(normalizeName(text.slice(0, colon)));
			if (found) {
				ns = found;
				text = text.slice(colon + 1).trim();
			}
		}
		if (ns.case === 'first-letter' && text) {
			const first = String.fromCodePoint(text.codePointAt(0));
			text = first.toUpperCase() + text.slice(first.length);
		}
		return { ns, rest: text };
	}

	const fullTitle = (ns, rest) => (ns.id === 0 ? rest : ns.name + ':' + rest);

	const nsFolder = (ns, table) => (ns.id === 0 ? table.mainFolder : ns.name);

	// The parts of the title after the namespace folder, before encoding
	function titleParts(ns, rest) {
		if (FLAT_NS.includes(ns.id)) {
			if (ARCHIVE_NS.includes(ns.id)) {
				for (let i = rest.indexOf('/'); i !== -1; i = rest.indexOf('/', i + 1)) {
					if (i > 0 && rest[i - 1] !== '/' && ARCHIVE_RE.test(rest.slice(i + 1))) {
						return [rest.slice(0, i), ...splitSubpages(rest.slice(i + 1))];
					}
				}
			}
			return [rest];
		}
		if (ns.id === USER_NS) {
			const m = WIKIVAULT_RE.exec(rest);
			if (m) return [m[1], 'WikiVault', m[2]];
		}
		return ns.subpages ? splitSubpages(rest) : [rest];
	}

	/**
	 * @returns {{title: string, ns: number, segments: string[], path: string}}
	 *   title: the normalized full title; segments: encoded, last one with '.wiki'
	 */
	function toPath(title, table) {
		const { ns, rest } = splitTitle(title, table);
		if (!rest) throw new Error('Empty title: ' + title);
		const parts = titleParts(ns, rest);
		const segments = [nsFolder(ns, table), ...parts].map(encodeSegment);
		segments[segments.length - 1] += EXT;
		return { title: fullTitle(ns, rest), ns: ns.id, segments, path: '/' + segments.join('/') };
	}

	const splitPath = (path) => (Array.isArray(path) ? path.slice() : String(path).split('/').filter(Boolean));

	function nsFromFolder(segment, table) {
		const name = decodeSegment(segment);
		if (name === table.mainFolder) return table.byId.get(0);
		return table.namespaces.find((ns) => ns.id !== 0 && ns.name === name) || null;
	}

	/**
	 * Title of a page file.
	 * @param {string|string[]} path '/토론/A/보존1.wiki' or its segments
	 * @returns {{title: string, ns: number, canonical: boolean}|null}
	 *   null when it is not a page file (no '.wiki', no namespace folder)
	 */
	function fromPath(path, table) {
		const segments = splitPath(path);
		if (segments.length < 2) return null;
		const last = segments[segments.length - 1];
		if (!isPageFile(last)) return null;
		const ns = nsFromFolder(segments[0], table);
		if (!ns) return null;
		const parts = segments.slice(1);
		parts[parts.length - 1] = last.slice(0, -EXT.length);
		const rest = parts.map(decodeSegment).join('/');
		const title = fullTitle(ns, rest);
		let canonical = false;
		try {
			canonical = toPath(title, table).path === '/' + segments.join('/');
		} catch (e) {
			canonical = false;
		}
		return { title, ns: ns.id, canonical };
	}

	/**
	 * What a folder stands for: a namespace, and the title prefix of the pages
	 * inside it ('' for the namespace folder itself).
	 *   /사용자/이름/연습장 -> { ns: 2, prefix: '이름/연습장/' }
	 * @returns {{ns: number, prefix: string}|null} null for the root or an unknown folder
	 */
	function folderInfo(path, table) {
		const segments = splitPath(path);
		if (!segments.length) return null;
		const ns = nsFromFolder(segments[0], table);
		if (!ns) return null;
		const rest = segments.slice(1).map(decodeSegment);
		return { ns: ns.id, prefix: rest.length ? rest.join('/') + '/' : '' };
	}

	/**
	 * The folders and the name of a title under its namespace, as shown (not
	 * escaped, no '.wiki'): 사용자:이름/연습장/A -> ['이름', '연습장', 'A'].
	 * @returns {string[]} [] when there is no title
	 */
	function partsOf(title, table) {
		const { ns, rest } = splitTitle(title, table);
		return rest ? titleParts(ns, rest) : [];
	}

	/**
	 * Splits typed text (a title without its namespace) into the folders it is in
	 * and the start of a name there: 사용자 '이름/연습' -> { dir: ['이름'], prefix: '연습' }.
	 * '/' splits only where it does for titles: 토론 'AC/D' -> { dir: [], prefix: 'AC/D' }.
	 * @returns {{dir: string[], prefix: string}}
	 */
	function splitFolder(nsId, text, table) {
		const { rest } = splitTitle(fullTitle(table.byId.get(nsId), text), table);
		if (!rest) return { dir: [], prefix: '' };
		// One more character makes a trailing '/' a separator ('이름/')
		const parts = titleParts(table.byId.get(nsId), rest + 'x');
		return { dir: parts.slice(0, -1), prefix: parts[parts.length - 1].slice(0, -1) };
	}

	function isPageFile(name) {
		return typeof name === 'string' && name.length > EXT.length && name.endsWith(EXT);
	}

	// File name as the explorer shows it: no '.wiki', escapes decoded
	function displayName(name) {
		const base = isPageFile(name) ? name.slice(0, -EXT.length) : name;
		return decodeSegment(base);
	}

	return {
		EXT,
		MAIN_FOLDER,
		tableFromSiteinfo,
		splitTitle,
		toPath,
		fromPath,
		folderInfo,
		partsOf,
		splitFolder,
		nsFolder: (nsId, table) => nsFolder(table.byId.get(nsId), table),
		encodeSegment,
		decodeSegment,
		isPageFile,
		displayName
	};
})();
