// What the 기여 tab (57-contributions.js) asks for and offers: the search of the wiki's own
// 특수:기여 (what goes in the request, what is sorted out here), and the links about the user
// with the rights each of them needs.
//
// Pure functions: nothing here touches mw, the DOM or the network, so
// frontend/tests/v2/contribs-filter.test.js runs this file under Node (with
// 29-changes-filter.js, whose namespacesOf and THRESHOLDS are used).
// Edits are entries of list=usercontribs (formatversion=2).
//
// A filter: { namespaces: [ids], invert, associated, tag, tagInvert, top, fresh, major, review,
// hidden, from, to, limit, oldest }; from and to are days ('2026-12-31', both included) or ''.
// oldest: the list begins at the first edit, not the latest.

WV.contribsFilter = (() => {
	// The boxes: [key, parameter of the wiki's page, label, explanation]
	const CHECKS = [
		['top', 'topOnly', '최신판만', '지금 문서의 최신판인 편집만'],
		['fresh', 'newOnly', '새 글만', '문서를 새로 만든 편집만'],
		['major', 'hideMinor', '사소한 편집 숨기기', ''],
		['review', 'hidenondamaging', '정상으로 보이는 편집 숨기기', '문제가 있을 수 있다고 예측된 편집만'],
		['hidden', 'deletedOnly', '숨겨진 판만', '편집자, 요약이나 내용을 숨긴 판만']
	];
	const LIMITS = [50, 100, 250, 500];

	const defaults = () => ({
		namespaces: [], invert: false, associated: false, tag: '', tagInvert: false, top: false, fresh: false, major: false,
		review: false, hidden: false, from: '', to: '', limit: 50, oldest: false
	});

	/** The boxes a wiki can offer a user. @param {(right: string) => boolean} can */
	const checksFor = (wiki, can) => CHECKS.filter(([key]) =>
		(key === 'review' ? !!WV.changesFilter.THRESHOLDS[wiki] : key === 'hidden' ? can('deletedhistory') : true));

	/** '2026-12-31', or '' for anything else, also a year still being typed (0202) */
	function day(value) {
		const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value || '');
		if (!m || Number(m[1]) < 2001) return ''; // Wikipedia began in 2001
		const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
		return date.getMonth() === Number(m[2]) - 1 && date.getDate() === Number(m[3]) ? value : '';
	}

	/**
	 * The first or the last second of a day, as ISO; undefined without a day. A day of the browser's
	 * time zone, as the days the rows are under (the wiki's page takes those of UTC).
	 */
	function edge(value, end) {
		if (!day(value)) return undefined;
		const [y, m, d] = value.split('-').map(Number);
		return new Date(new Date(y, m - 1, d + (end ? 1 : 0)).getTime() - (end ? 1000 : 0)).toISOString();
	}

	/** The filter an address of 특수:기여 asks for. @param {URLSearchParams} query */
	function fromQuery(query) {
		const filter = defaults();
		const on = (name) => !!query.get(name) && query.get(name) !== '0';
		const boxes = query.getAll('wpfilters[]').concat(query.getAll('wpfilters'));
		const spaces = query.getAll('namespace').concat(query.getAll('namespace[]')).join('|');
		filter.namespaces = Array.from(new Set(spaces.split(/[|;,\n]/).filter((n) => /^\d+$/.test(n)).map(Number)));
		filter.invert = !!filter.namespaces.length && (on('nsInvert') || boxes.includes('nsInvert'));
		filter.associated = !!filter.namespaces.length && (on('associated') || boxes.includes('associated'));
		filter.tag = (query.get('tagfilter') || '').split('|')[0];
		filter.tagInvert = !!filter.tag && on('tagInvert');
		CHECKS.forEach(([key, param]) => { filter[key] = on(param); });
		filter.from = day(query.get('start'));
		filter.to = day(query.get('end'));
		const limit = Number(query.get('limit'));
		if (limit > 0) filter.limit = LIMITS.reduce((a, b) => (Math.abs(b - limit) < Math.abs(a - limit) ? b : a));
		filter.oldest = query.get('dir') === 'prev' && !query.get('offset');
		return filter;
	}

	/**
	 * The same as the query of an address, only what is not as usual. @returns {URLSearchParams}
	 * The wiki's page takes only one namespace as yet (2027-01); namespace[]=0&namespace[]=4 shows all
	 * of them there, and will be right once its new form, for several, has come.
	 */
	function toQuery(filter) {
		const query = new URLSearchParams();
		if (filter.namespaces.length) {
			filter.namespaces.forEach((n, i, all) => query.append(all.length > 1 ? 'namespace[]' : 'namespace', String(n)));
			if (filter.invert) query.set('nsInvert', '1');
			if (filter.associated) query.set('associated', '1');
		}
		if (filter.tag) {
			query.set('tagfilter', filter.tag);
			if (filter.tagInvert) query.set('tagInvert', '1');
		}
		CHECKS.forEach(([key, param]) => { if (filter[key]) query.set(param, '1'); });
		if (filter.from) query.set('start', filter.from);
		if (filter.to) query.set('end', filter.to);
		if (filter.limit !== 50) query.set('limit', String(filter.limit));
		if (filter.oldest) query.set('dir', 'prev');
		return query;
	}

	/**
	 * Parameters of list=usercontribs, without those of the user.
	 * @param {number[]} ids every namespace of the wiki
	 * @returns {Object|null} null: nothing can match
	 */
	function params(filter, ids) {
		const spaces = WV.changesFilter.namespacesOf(filter, ids);
		if (spaces && !spaces.length) return null;
		const from = edge(filter.from, false);
		const to = edge(filter.to, true);
		if (from && to && from > to) return null;
		const show = [filter.top && 'top', filter.fresh && 'new', filter.major && '!minor', filter.review && 'oresreview'].filter(Boolean);
		return {
			list: 'usercontribs',
			ucdir: filter.oldest ? 'newer' : 'older',
			ucstart: filter.oldest ? from : to,
			ucend: filter.oldest ? to : from,
			ucnamespace: spaces ? spaces.join('|') : undefined,
			ucshow: show.join('|') || undefined,
			uctag: filter.tag && !filter.tagInvert ? filter.tag : undefined
		};
	}

	/** Is something left to sort out after the request? Then more is asked for at once. */
	const sifts = (filter) => filter.hidden || !!(filter.tag && filter.tagInvert);

	const matches = (edit, filter) =>
		(!filter.hidden || !!(edit.userhidden || edit.commenthidden || edit.texthidden)) &&
		!(filter.tag && filter.tagInvert && (edit.tags || []).includes(filter.tag));

	/** For sort(): newest first */
	const newestFirst = (a, b) => (a.timestamp === b.timestamp ? b.revid - a.revid : a.timestamp < b.timestamp ? 1 : -1);

	/** '이름공간', '이름공간: (일반), 토론', '이름공간 3개 제외': for the button. nsName(id) -> name */
	function spacesText(filter, nsName) {
		const { namespaces, invert, associated } = filter;
		if (!namespaces.length) return '이름공간: 전체';
		const which = namespaces.length > 2 ? ' ' + namespaces.length + '개' : ': ' + namespaces.map(nsName).join(', ');
		return '이름공간' + which + (associated ? ' + 토론 짝' : '') + (invert ? ' 제외' : '');
	}

	// --- The user ---

	/** 'range' (of IP addresses), 'ip', 'temp' or 'user' */
	function kind(name, { isIP, isTemp }) {
		const slash = /^(.+)\/\d{1,3}$/.exec(name);
		if (slash && isIP(slash[1])) return 'range';
		return isIP(name) ? 'ip' : isTemp(name) ? 'temp' : 'user';
	}

	/** The wider ranges the wiki's page leads to from an IP address or a range: ['1.2.3.4/16', …] */
	function widerRanges(name) {
		const [address, size] = name.split('/');
		const v6 = address.includes(':');
		return (v6 ? [32, 48, 64] : [16, 24]).filter((n) => n < (size ? Number(size) : v6 ? 128 : 32)).map((n) => address + '/' + n);
	}

	/**
	 * The links about the user, in the order of the wiki's page, each only for those the wiki
	 * shows it to (ContributionsSpecialPage::getUserLinks and the hooks of its extensions).
	 * @param {Object} about
	 * @param {string} about.name
	 * @param {string} about.kind
	 * @param {string} about.userPage '사용자:…'
	 * @param {boolean} about.exists there is such an account (an IP always "exists")
	 * @param {boolean} about.attached it is part of a global account
	 * @param {boolean} about.blocked the very user or range is blocked on this wiki
	 * @param {boolean} about.loggedIn the one who looks is
	 * @param {boolean} about.changesGroups … and may give or take some user group
	 * @param {(right: string) => boolean} about.can
	 * @param {(page: string) => boolean} about.has does the wiki have this special page?
	 * @returns {{key: string, label: string, title?: string, page?: string, sub?: string, query?: Object, out?: boolean}[]}
	 *   page: canonical name of the special page; without one the talk page ('talk') or the log on
	 *   Meta ('globalblocklog'). out: a form that needs the wiki's own scripts, or another site
	 */
	function links({ name, kind: what, userPage, exists, attached, blocked, loggedIn, changesGroups, can, has }) {
		if (!exists) return [];
		const ip = what === 'ip' || what === 'range';
		const range = what === 'range';
		// An address ends the subpage at '?'
		const named = (page, param) => (name.includes('?') ? { page, query: { [param]: name } } : { page, sub: name });
		return [
			!range && { key: 'talk', label: '토론' },
			can('block') && Object.assign({ key: 'block', label: blocked ? '차단 관리' : '차단', out: true }, named('Block', 'wpTarget')),
			{ key: 'blocklog', label: '차단 기록', page: 'Log', query: { type: 'block', page: userPage } },
			!ip && Object.assign({ key: 'uploads', label: '올린 파일' }, named('Listfiles', 'user')),
			!range && { key: 'log', label: '기록', title: '이 사용자가 한 작업의 기록', page: 'Log', query: { user: name } },
			!range && can('deletedhistory') && Object.assign({ key: 'deleted', label: '삭제된 사용자 기여' }, named('DeletedContributions', 'target')),
			loggedIn && (ip || attached) && has('GlobalContributions') &&
				Object.assign({ key: 'global', label: '전역 기여', out: true }, named('GlobalContributions', 'target')),
			what === 'user' && changesGroups && Object.assign({ key: 'rights', label: '사용자 권한 관리', out: true }, named('Userrights', 'user')),
			has('GlobalBlockList') && { key: 'globalblocklog', label: '전역 차단 기록', out: true },
			!range && can('nuke') && { key: 'nuke', label: '문서 대량 삭제', title: '이 사용자가 만든 문서를 한꺼번에 삭제', page: 'Nuke', query: { target: name }, out: true },
			!ip && attached && has('CentralAuth') && Object.assign({ key: 'centralauth', label: '통합 계정' }, named('CentralAuth', 'target')),
			can('abusefilter-log') && has('AbuseLog') && { key: 'abuselog', label: '편집 필터 기록', page: 'AbuseLog', query: { wpSearchUser: name } }
		].filter(Boolean);
	}

	return {
		CHECKS, LIMITS, defaults, checksFor, day, edge, fromQuery, toQuery, params, sifts, matches, newestFirst, spacesText,
		kind, widerRanges, links
	};
})();
