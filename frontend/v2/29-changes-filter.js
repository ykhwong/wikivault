// The filters of the 최근 바뀜 tab (57-changes-tab.js): those of the wiki's own 특수:최근바뀜, and
// how each is asked for. What list=recentchanges can filter by itself goes in the request
// (params); the rest is sorted out here from what it answers (matches…). The tab 주시문서에 대한
// 바뀜 목록 (57-watchlist.js) has the same filters and one more, asked of list=watchlist (watchParams).
//
// Pure functions: nothing here touches mw, the DOM or the network, so
// frontend/tests/v2/changes-filter.test.js runs this file under Node as it is.
// Changes are entries of list=recentchanges (formatversion=2), newest first.
//
// A filter: { <group>: [chosen options] for every group below, namespaces: [ids], invert,
// associated, tag, days, limit, grouped }. As on the wiki, a group with nothing chosen, or
// with everything, leaves nothing out.

WV.changesFilter = (() => {
	// options: [name, label, explanation, parameter of the wiki's page that hides it, hidden there unless asked for]
	const GROUPS = [
		{
			key: 'watchlistactivity', title: '주시문서 활동', watchlist: true, options: [
				['unseen', '안 본 바뀜', '문서를 마지막으로 본 뒤의 바뀜'],
				['seen', '본 바뀜', '']
			]
		},
		{
			key: 'damaging', title: '기여 품질 예측', scores: true, options: [
				['likelygood', '양호할 가능성이 매우 높음', '문제가 거의 없는 편집'],
				['maybebad', '문제가 있을 수 있음', '문제 있는 편집을 대부분 찾지만 정확도는 낮습니다'],
				['likelybad', '문제가 있을 가능성이 높음', '정확도는 보통입니다'],
				['verylikelybad', '문제가 있을 가능성이 매우 높음', '정확도가 높습니다']
			]
		},
		{
			key: 'goodfaith', title: '사용자 의도 예측', scores: true, options: [
				['likelygood', '선의일 가능성이 매우 높음', '대부분의 선의의 편집'],
				['maybebad', '악의일 가능성이 있음', '악의적인 편집을 대부분 찾지만 정확도는 낮습니다'],
				['likelybad', '악의일 가능성이 높음', '정확도는 보통입니다'],
				['verylikelybad', '악의일 가능성이 매우 높음', '정확도가 높습니다']
			]
		},
		{
			key: 'userExpLevel', title: '사용자 등록 및 경험', options: [
				['unregistered', '등록 안 됨', 'IP 사용자와 임시 계정'],
				['registered', '등록됨', '로그인한 사용자'],
				['newcomer', '신입 사용자', '편집 10회 미만이거나 활동 4일 미만'],
				['learner', '학습자', '신입 사용자와 능숙한 사용자의 사이'],
				['experienced', '능숙한 사용자', '편집 500회 이상, 활동 30일 이상']
			]
		},
		{
			key: 'authorship', title: '기여의 저자', login: true, options: [
				['mine', '자신의 변경사항', '', 'hidemyself'],
				['others', '다른 사용자의 변경사항', '', 'hidebyothers']
			]
		},
		{
			key: 'automated', title: '자동으로 된 기여', options: [
				['bot', '봇', '자동 도구를 이용한 편집', 'hidebots', true],
				['human', '사람 (봇이 아님)', '', 'hidehumans']
			]
		},
		{
			key: 'significance', title: '의미', options: [
				['minor', '사소한 편집', '', 'hideminor'],
				['major', '사소하지 않은 편집', '', 'hidemajor']
			]
		},
		{
			key: 'lastRevision', title: '최신판', options: [
				['latest', '최신판', '문서의 가장 최근 바뀜만', 'hidelastrevision'],
				['previous', '최신판이 아님', '그 뒤에 다른 편집이 있는 바뀜', 'hidepreviousrevisions']
			]
		},
		{
			key: 'changeType', title: '차이 종류', options: [
				['edit', '문서 편집', '', 'hidepageedits'],
				['new', '문서 생성', '', 'hidenewpages'],
				['categorize', '분류 차이', '문서가 분류에 들어가거나 빠진 기록', 'hidecategorization', true],
				['external', '위키데이터 편집', '문서와 연결된 위키데이터 항목의 편집', 'hideWikibase', true],
				['log', '기록된 작업', '이동, 삭제, 차단, 올리기 등', 'hidelog'],
				['newusers', '계정 만들기', '', 'hidenewuserlog']
			]
		}
	];

	// Scores ([from, to] of the probability that an edit is damaging / made in good faith) each
	// option stands for. The wiki tells only some of them (meta=ores), so they are taken from
	// its settings: wgOresFiltersThresholds in wmf-config/ext-ORES.php (2027-01). Wikis that are not
	// here, or have no such scores (jawiki), do not get the two groups.
	const THRESHOLDS = {
		kowiki: {
			damaging: { likelygood: [0, 0.28], maybebad: [0.155, 1], likelybad: [0.694, 1], verylikelybad: [0.831, 1] },
			goodfaith: { likelygood: [0.61, 1], maybebad: [0, 0.62], likelybad: [0, 0.254] }
		},
		enwiki: {
			damaging: { likelygood: [0, 0.301], maybebad: [0.149, 1], likelybad: [0.629, 1], verylikelybad: [0.944, 1] },
			goodfaith: { likelygood: [0.777, 1], maybebad: [0, 0.925], likelybad: [0, 0.353], verylikelybad: [0, 0.065] }
		},
		zhwiki: {
			damaging: { likelygood: [0, 0.027], maybebad: [0.036, 1], likelybad: [0.432, 1] },
			goodfaith: { likelygood: [0.964, 1], maybebad: [0, 0.968], likelybad: [0, 0.913], verylikelybad: [0, 0.382] }
		}
	};

	const LIMITS = [50, 100, 250, 500];
	const DAYS = [[1 / 24, '1시간'], [2 / 24, '2시간'], [6 / 24, '6시간'], [12 / 24, '12시간'], [1, '1일'], [3, '3일'], [7, '7일'], [14, '14일'], [30, '30일']];
	const DAY_MS = 24 * 60 * 60 * 1000;

	const group = (key) => GROUPS.find((g) => g.key === key);
	const names = (g) => g.options.map((o) => o[0]);

	/** What the wiki's page shows when nothing was asked for: no bots, categories or Wikidata */
	function defaults() {
		const filter = { namespaces: [], invert: false, associated: false, tag: '', days: 7, limit: 50, grouped: false };
		GROUPS.forEach((g) => {
			filter[g.key] = g.options.some((o) => o[4]) ? g.options.filter((o) => !o[4]).map((o) => o[0]) : [];
		});
		return filter;
	}

	/** The options of a group that leave something out, or null */
	function active(filter, key) {
		const chosen = filter[key];
		return chosen.length && chosen.length < group(key).options.length ? chosen : null;
	}

	/**
	 * What the wiki's watchlist shows when nothing was asked for: as the user's preferences say.
	 * @param {function(string): *} option a preference of the wiki
	 */
	function watchDefaults(option) {
		const on = (name) => !!Number(option(name));
		const filter = defaults();
		filter.automated = on('watchlisthidebots') ? ['human'] : [];
		filter.significance = on('watchlisthideminor') ? ['major'] : [];
		filter.authorship = on('watchlisthideown') ? ['others'] : [];
		if (on('watchlisthideanons') !== on('watchlisthideliu')) filter.userExpLevel = [on('watchlisthideanons') ? 'registered' : 'unregistered'];
		filter.lastRevision = on('extendwatchlist') ? [] : ['latest'];
		const left = [on('watchlisthidecategorization') && 'categorize', !on('wlshowwikibase') && 'external'];
		filter.changeType = left.some(Boolean) ? names(group('changeType')).filter((t) => !left.includes(t)) : [];
		filter.days = nearest(DAYS.map((d) => d[0]), Number(option('watchlistdays')) || Infinity);
		filter.limit = nearest(LIMITS, Number(option('wllimit')) || 50);
		filter.grouped = on('usenewrc');
		return filter;
	}

	/** The groups a wiki can offer a user. @param {string|null} me the user's name; watchlist: for the watchlist? */
	function groupsFor(wiki, me, watchlist = false) {
		return GROUPS.filter((g) => (!g.watchlist || watchlist) && (!g.scores || THRESHOLDS[wiki]) && (!g.login || me)).map((g) => (g.scores
			? Object.assign({}, g, { options: g.options.filter((o) => THRESHOLDS[wiki][g.key][o[0]]) })
			: g));
	}

	const nearest = (list, value) => (value === Infinity ? Math.max(...list)
		: list.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a)));

	/**
	 * The filter an address of 특수:최근바뀜 asks for.
	 * @param {URLSearchParams} query
	 * @param {string} [sub] 특수:최근바뀜/100
	 * @param {Object} [filter] what it starts from; it is changed
	 */
	function fromQuery(query, sub = '', filter = defaults()) {
		const number = (value) => (value !== null && value !== '' && Number(value) > 0 ? Number(value) : null);
		GROUPS.forEach((g) => {
			if (g.options[0][3]) {
				if (!g.options.some((o) => query.has(o[3]))) return;
				const shown = g.options.filter((o) => (query.has(o[3]) ? !Number(query.get(o[3])) : !o[4])).map((o) => o[0]);
				filter[g.key] = shown.length === g.options.length ? [] : shown;
			} else if (query.get(g.key)) {
				filter[g.key] = query.get(g.key).split(/[;,]/).filter((name) => names(g).includes(name));
			}
		});
		// Before userExpLevel there were these two (익명 사용자 기여 in 바로 가기 still has them)
		if (!query.get('userExpLevel')) {
			const hidden = (name) => !!Number(query.get(name));
			if (hidden('hideliu') && !hidden('hideanons')) filter.userExpLevel = ['unregistered'];
			if (hidden('hideanons') && !hidden('hideliu')) filter.userExpLevel = ['registered'];
		}
		// Creating an account is a log entry, too
		if (Number(query.get('hidelog'))) filter.changeType = filter.changeType.filter((t) => t !== 'newusers');
		filter.namespaces = Array.from(new Set((query.get('namespace') || '').split(/[;,]/).filter((n) => /^\d+$/.test(n)).map(Number)));
		filter.invert = !!filter.namespaces.length && !!Number(query.get('invert'));
		filter.associated = !!filter.namespaces.length && !!Number(query.get('associated'));
		filter.tag = (query.get('tagfilter') || '').split('|')[0];
		const days = number(query.get('days'));
		if (days) filter.days = nearest(DAYS.map((d) => d[0]), days);
		const limit = number(query.get('limit')) || number(sub);
		if (limit) filter.limit = nearest(LIMITS, limit);
		if (query.has('enhanced')) filter.grouped = !!Number(query.get('enhanced'));
		return filter;
	}

	/**
	 * The same as the query of an address (an object): the wiki's page then shows the same.
	 * whole: also what 특수:최근바뀜 does anyway, for a page that starts from something else
	 */
	function toQuery(filter, whole = false) {
		const query = {};
		GROUPS.forEach((g) => {
			const chosen = active(filter, g.key);
			if (!g.options[0][3]) {
				if (chosen) query[g.key] = chosen.join(';');
				return;
			}
			g.options.forEach(([name, , , param, hidden]) => {
				let hide = !!chosen && !chosen.includes(name);
				if (name === 'log' && chosen && chosen.includes('newusers')) hide = false; // or it would hide those, too
				if (whole || hide !== !!hidden) query[param] = hide ? '1' : '0';
			});
		});
		if (filter.namespaces.length) {
			query.namespace = filter.namespaces.join(';');
			if (filter.invert) query.invert = '1';
			if (filter.associated) query.associated = '1';
		}
		if (filter.tag) query.tagfilter = filter.tag;
		query.days = String(Math.round(filter.days * 10000) / 10000);
		query.limit = String(filter.limit);
		query.enhanced = filter.grouped ? '1' : '0';
		return query;
	}

	/** Namespaces to ask for, or null for all. ids: every namespace of the wiki */
	function namespacesOf(filter, ids) {
		if (!filter.namespaces.length) return null;
		const chosen = new Set(filter.namespaces);
		if (filter.associated) filter.namespaces.forEach((n) => chosen.add(n % 2 ? n - 1 : n + 1));
		return ids.filter((n) => n >= 0 && chosen.has(n) !== filter.invert);
	}

	const scored = (filter) => !!(active(filter, 'damaging') || active(filter, 'goodfaith'));

	/** Kinds of changes to ask for (rctype); none: nothing can match */
	function typesOf(filter) {
		const chosen = active(filter, 'changeType') || names(group('changeType'));
		const types = Array.from(new Set(chosen.map((t) => (t === 'newusers' ? 'log' : t))));
		// Only edits have scores
		return scored(filter) ? types.filter((t) => t === 'edit' || t === 'new') : types;
	}

	/**
	 * Parameters of list=recentchanges.
	 * @param {{ids: number[], me: string|null}} wiki
	 * @returns {Object|null} null: nothing can match
	 */
	function params(filter, { ids, me }) {
		const types = typesOf(filter);
		const spaces = namespacesOf(filter, ids);
		if (!types.length || (spaces && !spaces.length)) return null;
		const only = (key) => {
			const chosen = active(filter, key);
			return chosen && chosen.length === 1 ? chosen[0] : null;
		};
		const show = [
			{ bot: 'bot', human: '!bot' }[only('automated')],
			{ minor: 'minor', major: '!minor' }[only('significance')],
			{ unregistered: 'anon', registered: '!anon' }[only('userExpLevel')]
		].filter(Boolean);
		const author = me ? only('authorship') : null;
		return {
			list: 'recentchanges',
			rctype: types.join('|'),
			rcnamespace: spaces ? spaces.join('|') : undefined,
			rcshow: show.join('|') || undefined,
			rctag: filter.tag || undefined,
			rcuser: author === 'mine' ? me : undefined,
			rcexcludeuser: author === 'others' ? me : undefined,
			// (log entries have no page they could be the latest revision of: they are not left out)
			rctoponly: only('lastRevision') === 'latest' && types.every((t) => t === 'edit' || t === 'new') ? 1 : undefined
		};
	}

	/** The same for list=watchlist, which cannot filter by tag but knows what the user has seen */
	function watchParams(filter, wiki) {
		const rc = params(filter, wiki);
		if (!rc) return null;
		const activity = active(filter, 'watchlistactivity');
		const revision = active(filter, 'lastRevision');
		return {
			list: 'watchlist',
			wltype: rc.rctype,
			wlnamespace: rc.rcnamespace,
			wlshow: [rc.rcshow, activity && (activity[0] === 'unseen' ? 'unread' : '!unread')].filter(Boolean).join('|') || undefined,
			wluser: rc.rcuser,
			wlexcludeuser: rc.rcexcludeuser,
			wlallrev: revision && revision[0] === 'latest' ? undefined : 1 // without it: log entries, and the latest revision of each page
		};
	}

	/** Is something left to sort out after the request? Then more is asked for at once. */
	function sifts(filter) {
		return scored(filter) || needsUsers(filter) || needsLatest(filter) ||
			(typesOf(filter).includes('log') && filter.changeType.includes('log') !== filter.changeType.includes('newusers'));
	}

	/** Must the edit counts of the users be known? */
	function needsUsers(filter) {
		const chosen = active(filter, 'userExpLevel');
		return !!chosen && chosen.some((l) => l === 'newcomer' || l === 'learner' || l === 'experienced');
	}

	/** Must the latest revisions of the pages be known? */
	function needsLatest(filter) {
		return !!active(filter, 'lastRevision');
	}

	/** By what the change itself says: kind of log entry, scores */
	function matches(change, filter, wiki) {
		if (change.type === 'log') {
			const chosen = active(filter, 'changeType');
			if (chosen && !chosen.includes(change.logtype === 'newusers' ? 'newusers' : 'log')) return false;
		}
		return ['damaging', 'goodfaith'].every((key) => {
			const chosen = active(filter, key);
			return !chosen || !THRESHOLDS[wiki] || levels(change, key, wiki).some((l) => chosen.includes(l));
		});
	}

	/** The options of a group of predictions an edit belongs to, the most certain one last; [] without a score */
	function levels(change, key, wiki) {
		const score = change.oresscores && change.oresscores[key] && change.oresscores[key].true;
		if (typeof score !== 'number' || !THRESHOLDS[wiki]) return [];
		return Object.entries(THRESHOLDS[wiki][key]).filter(([, [from, to]]) => score >= from && score <= to).map(([name]) => name);
	}

	/**
	 * By the experience of the user, counted as the wiki does.
	 * @param {{editcount: number, registration: string|null}|undefined} user of list=users
	 */
	function matchesUser(change, filter, user, now = Date.now()) {
		const chosen = active(filter, 'userExpLevel');
		if (!chosen) return true;
		if (change.type === 'external' || !change.user) return false;
		if (change.anon || change.temp) return chosen.includes('unregistered');
		if (chosen.includes('registered')) return true;
		if (!user || typeof user.editcount !== 'number') return false;
		// (accounts older than that record have no date)
		const days = user.registration ? (now - Date.parse(user.registration)) / DAY_MS : Infinity;
		const level = user.editcount < 10 || days < 4 ? 'newcomer' : user.editcount < 500 || days < 30 ? 'learner' : 'experienced';
		return chosen.includes(level);
	}

	/** By whether it is the page's latest revision; latestId: undefined when the page is gone */
	function matchesLatest(change, filter, latestId) {
		const chosen = active(filter, 'lastRevision');
		if (!chosen || (change.type !== 'edit' && change.type !== 'new')) return true;
		return chosen.includes(change.revid === latestId ? 'latest' : 'previous');
	}

	/** For sort(): newest first (rcid is not in time order) */
	function newestFirst(a, b) {
		return a.timestamp === b.timestamp ? b.rcid - a.rcid : a.timestamp < b.timestamp ? 1 : -1;
	}

	/**
	 * Changes of one day by page, at the place of the newest one; log entries by kind of log.
	 * from / to: the revisions a diff of all edits compares (0: nothing to compare)
	 * @returns {{key: string, changes: Object[], from: number, to: number, delta: number|null, users: [string, number][]}[]}
	 */
	function groups(changes) {
		const map = new Map();
		changes.forEach((c) => {
			const key = c.type === 'log' ? 'log:' + c.logtype : (c.type === 'new' ? 'edit' : c.type) + ':' + c.title;
			if (map.has(key)) map.get(key).push(c);
			else map.set(key, [c]);
		});
		return Array.from(map, ([key, list]) => {
			const newest = list[0];
			const oldest = list[list.length - 1];
			const edits = newest.type === 'edit' || newest.type === 'new';
			const users = new Map();
			list.forEach((c) => users.set(c.user || '', (users.get(c.user || '') || 0) + 1));
			return {
				key,
				changes: list,
				from: edits ? oldest.old_revid || (list.length > 1 ? oldest.revid : 0) : 0,
				to: edits ? newest.revid : 0,
				delta: edits && typeof newest.newlen === 'number' ? newest.newlen - (oldest.oldlen || 0) : null,
				users: Array.from(users)
			};
		});
	}

	/** What is set, for the line under the boxes: [{ key, text }]. nsName(id) -> name */
	function summary(filter, wikiGroups, nsName) {
		const parts = wikiGroups.filter((g) => active(filter, g.key)).map((g) => ({
			key: g.key,
			text: g.title + ': ' + g.options.filter((o) => filter[g.key].includes(o[0])).map((o) => o[1]).join(', ')
		}));
		if (filter.namespaces.length) {
			parts.push({
				key: 'namespaces',
				text: (filter.invert ? '이름공간 제외: ' : '이름공간: ') + filter.namespaces.map(nsName).join(', ') + (filter.associated ? ' (토론 짝 포함)' : '')
			});
		}
		return parts;
	}

	return {
		GROUPS, THRESHOLDS, LIMITS, DAYS, defaults, watchDefaults, active, groupsFor, fromQuery, toQuery, namespacesOf, params, watchParams, sifts,
		needsUsers, needsLatest, matches, levels, matchesUser, matchesLatest, newestFirst, groups, summary
	};
})();
