// What the 편집 필터 기록 tab (57-abuse-log.js) asks for and says: the search of the wiki's own
// 특수:편집필터기록 (what goes in the request, what is sorted out here), several filters set off
// by one edit as one row, and the facts the log keeps of an edit.
//
// Pure functions: nothing here touches mw, the DOM or the network, so
// frontend/tests/v2/abuse-log-text.test.js runs this file under Node (with 29-changes-filter.js
// and 29-contribs-filter.js, whose day() and edge() are used).
// Entries are those of list=abuselog (formatversion=2).
//
// A filter: { user, title, filters: [ids], action, taken, impact, from, to, limit, oldest, logid };
// action: what the user did ('edit'), taken: what the filter did ('disallow', NOTHING for nothing),
// impact: '' | 'saved' | 'stopped'; from, to: days ('2026-12-31', both included).

WV.abuseLogText = (() => {
	const LIMITS = [50, 100, 250, 500];
	const NOTHING = 'noactions';

	// What set the filter off: [name of the API, label]; anything else is OTHER
	const ACTIONS = [['edit', '편집'], ['move', '이동'], ['createaccount', '계정 만들기'], ['autocreateaccount', '계정 자동 생성'],
		['upload', '올리기'], ['stashupload', '임시 올리기'], ['delete', '삭제']];
	const OTHER = 'other';

	// What the filter did, the gravest first: [name, label, tone]
	const TAKEN = [['block', '차단', 'minus'], ['rangeblock', '광역 차단', 'minus'], ['degroup', '권한 해제', 'minus'], ['blockautopromote', '자동 인증 막음', 'minus'],
		['disallow', '불허', 'minus'], ['throttle', '속도 제한', 'warn'], ['warn', '경고', 'warn'], ['showcaptcha', 'CAPTCHA', 'warn'], ['tag', '태그', ''], [NOTHING, '기록만', '']];

	// wpSearchImpact of the wiki's page
	const IMPACTS = [['', '모든 결과', '0'], ['saved', '저장된 것만', '1'], ['stopped', '저장되지 않은 것만', '2']];

	const defaults = () => ({
		user: '', title: '', filters: [], action: '', taken: '', impact: '', from: '', to: '', limit: 50, oldest: false, logid: ''
	});

	const text = (value) => String(value || '').replace(/_/g, ' ').trim();
	const labelOf = (list, name) => (list.find((o) => o[0] === name) || [name, name])[1];

	/** The day of a time as the wiki's form writes it ('2026-12-31T00:00:00Z', '20261231000000', '2026-12-31'), or '' */
	function dayOf(value) {
		const m = /^(\d{4})-?(\d\d)-?(\d\d)(?:[T ]?(\d\d):?(\d\d))?/.exec(value || '');
		if (!m) return '';
		if (!m[4]) return WV.contribsFilter.day(m.slice(1, 4).join('-'));
		// (a time of UTC: the day it is in the browser's time zone, as edge() takes it)
		const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])));
		return WV.contribsFilter.day([d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'));
	}

	/**
	 * The search an address of 특수:편집필터기록 asks for.
	 * @param {URLSearchParams} query
	 * @param {string} [sub] 특수:편집필터기록/123: one entry
	 */
	function fromQuery(query, sub = '') {
		const filter = defaults();
		filter.user = text(query.get('wpSearchUser'));
		filter.title = text(query.get('wpSearchTitle'));
		filter.filters = Array.from(new Set((query.get('wpSearchFilter') || '').split(/[|,\s]+/).filter((id) => /^(global-)?\d+$/.test(id))));
		const action = query.get('wpSearchAction');
		if (action === OTHER || ACTIONS.some((a) => a[0] === action)) filter.action = action;
		const taken = query.get('wpSearchActionTaken');
		if (TAKEN.some((a) => a[0] === taken)) filter.taken = taken;
		filter.impact = (IMPACTS.find((i) => i[2] === query.get('wpSearchImpact')) || IMPACTS[0])[0];
		filter.from = dayOf(query.get('wpSearchPeriodStart'));
		filter.to = dayOf(query.get('wpSearchPeriodEnd'));
		const limit = Number(query.get('limit'));
		if (limit > 0) filter.limit = LIMITS.reduce((a, b) => (Math.abs(b - limit) < Math.abs(a - limit) ? b : a));
		filter.oldest = query.get('dir') === 'prev' && !query.get('offset');
		filter.logid = /^\d+$/.test(sub) ? sub : '';
		return filter;
	}

	/** The same as the query of an address, only what is not as usual. @returns {URLSearchParams} */
	function toQuery(filter) {
		const query = new URLSearchParams();
		const set = (name, value) => { if (value) query.set(name, value); };
		set('wpSearchUser', filter.user);
		set('wpSearchTitle', filter.title);
		set('wpSearchFilter', filter.filters.join('|'));
		set('wpSearchAction', filter.action);
		set('wpSearchActionTaken', filter.taken);
		if (filter.impact) query.set('wpSearchImpact', IMPACTS.find((i) => i[0] === filter.impact)[2]);
		set('wpSearchPeriodStart', WV.contribsFilter.edge(filter.from, false));
		set('wpSearchPeriodEnd', WV.contribsFilter.edge(filter.to, true));
		if (filter.limit !== 50) query.set('limit', String(filter.limit));
		if (filter.oldest) query.set('dir', 'prev');
		return query;
	}

	/**
	 * Parameters of list=abuselog.
	 * @param {boolean} detailed may the user see details? Only then the API takes the numbers of filters
	 * @returns {Object|null} null: nothing can match
	 */
	function params(filter, detailed) {
		if (filter.logid) return { list: 'abuselog', afllogid: filter.logid };
		const from = WV.contribsFilter.edge(filter.from, false);
		const to = WV.contribsFilter.edge(filter.to, true);
		if (from && to && from > to) return null;
		return {
			list: 'abuselog',
			afldir: filter.oldest ? 'newer' : 'older',
			aflstart: filter.oldest ? from : to,
			aflend: filter.oldest ? to : from,
			afluser: filter.user || undefined,
			afltitle: filter.title || undefined,
			aflfilter: detailed && filter.filters.length ? filter.filters.join('|') : undefined
		};
	}

	const sifts = (filter, detailed) => !filter.logid && !!(filter.action || filter.taken || filter.impact || (filter.filters.length && !detailed));

	const takenOf = (entry) => {
		const list = String(entry.result || '').split(',').map((s) => s.trim()).filter(Boolean);
		return list.length ? list : [NOTHING];
	};

	/**
	 * What the request could not leave out.
	 * @param {string[]|null} names the descriptions of the filters asked for; null: the API has sorted them out
	 */
	function matches(entry, filter, names) {
		if (filter.logid) return true;
		if (filter.action === OTHER ? ACTIONS.some((a) => a[0] === entry.action) : filter.action && entry.action !== filter.action) return false;
		if (filter.taken && !takenOf(entry).includes(filter.taken)) return false;
		if (filter.impact && !!entry.revid !== (filter.impact === 'saved')) return false;
		return !names || !filter.filters.length || names.includes(entry.filter);
	}

	/** For sort(): newest first */
	const newestFirst = (a, b) => (a.timestamp === b.timestamp ? b.id - a.id : a.timestamp < b.timestamp ? 1 : -1);

	const keyOf = (e) => [e.timestamp, e.user, e.action, e.title].join('|');

	/**
	 * An edit that sets off several filters is an entry for each of them: put together as one
	 * attempt, { …of the first entry, hits: [entries] }. Entries can be attempts already.
	 */
	function attempts(entries) {
		const list = [];
		entries.forEach((e) => {
			const last = list[list.length - 1];
			const hits = e.hits || [e];
			if (last && keyOf(last) === keyOf(e)) {
				last.hits = last.hits.concat(hits);
				last.revid = last.revid || e.revid;
			} else {
				list.push(Object.assign({}, e, { hits }));
			}
		});
		return list;
	}

	/** The gravest thing the filters did: { name, label, tone } */
	function verdict(attempt) {
		const all = attempt.hits.flatMap(takenOf);
		const [name, label, tone] = TAKEN.find((t) => all.includes(t[0])) || [all[0], all[0], ''];
		return { name, label, tone };
	}

	/** '경고, 태그' */
	const takenText = (entry) => takenOf(entry).map((name) => labelOf(TAKEN, name)).join(', ');

	/** '3년', '5개월', '12일', '4시간', '방금' from seconds */
	function age(seconds) {
		const s = Number(seconds);
		if (!(s >= 0)) return '';
		const [count, unit] = [[365 * 86400, '년'], [30 * 86400, '개월'], [86400, '일'], [3600, '시간'], [60, '분']]
			.map(([size, name]) => [Math.floor(s / size), name]).find(([n]) => n > 0) || [0, ''];
		return count ? count + unit : '1분 미만';
	}

	/**
	 * What matters of the variables an entry keeps. @param {Object} vars details of the API
	 * @returns {[string, string][]} [name, value]
	 */
	function facts(vars) {
		const list = [];
		const add = (name, value) => { if (value !== '' && value !== undefined && value !== null) list.push([name, String(value)]); };
		const count = (n) => Number(n).toLocaleString('ko-KR');
		if (typeof vars.user_editcount === 'number') add('사용자의 편집 횟수', count(vars.user_editcount) + '회');
		if (Number(vars.user_age) > 0) add('계정을 만든 지', age(vars.user_age));
		add('새 계정', vars.accountname || vars.account_name);
		if (vars.user_mobile) add('기기', vars.user_app ? '모바일 앱' : '모바일');
		add('옮기려던 제목', vars.moved_to_prefixedtitle);
		add('편집 요약', vars.summary);
		const delta = typeof vars.edit_delta === 'number' ? vars.edit_delta
			: typeof vars.new_size === 'number' && typeof vars.old_size === 'number' ? vars.new_size - vars.old_size : null;
		if (delta !== null) add('크기 변화', (delta > 0 ? '+' : '') + count(delta) + '바이트');
		return list;
	}

	/** What is set, for the line under the boxes: [{ keys, text }]. filterName(id) -> description */
	function summary(filter, filterName) {
		const list = [];
		const add = (keys, value) => list.push({ keys, text: value });
		if (filter.logid) add(['logid'], '기록 번호: ' + filter.logid);
		if (filter.user) add(['user'], '사용자: ' + filter.user);
		if (filter.title) add(['title'], '문서: ' + filter.title);
		if (filter.filters.length) add(['filters'], '필터: ' + filter.filters.map(filterName).join(', '));
		if (filter.action) add(['action'], '작업: ' + (filter.action === OTHER ? '기타' : labelOf(ACTIONS, filter.action)));
		if (filter.taken) add(['taken'], '조치: ' + labelOf(TAKEN, filter.taken));
		if (filter.impact) add(['impact'], labelOf(IMPACTS, filter.impact));
		if (filter.from || filter.to) add(['from', 'to'], '기간: ' + filter.from + ' ~ ' + filter.to);
		return list;
	}

	return {
		LIMITS, ACTIONS, OTHER, TAKEN, IMPACTS, defaults, fromQuery, toQuery, params, sifts, matches, newestFirst, attempts, verdict, takenText, age, facts, summary,
		actionLabel: (name) => labelOf(ACTIONS, name)
	};
})();
