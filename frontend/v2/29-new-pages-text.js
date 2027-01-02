// The search of the 새 문서 tab (57-new-pages.js): that of the wiki's own 특수:새문서, how it is asked
// for, and what the pages in the list still lack. What list=recentchanges can filter by goes in the
// request (params); tags to leave out, the size and what a page lacks are sorted out here (matches).
//
// Pure functions: nothing here touches mw, the DOM or the network, so
// frontend/tests/v2/new-pages-text.test.js runs this file under Node (29-changes-filter.js and
// 29-contribs-filter.js, which it needs, before it). Items are entries of list=recentchanges
// (formatversion=2, rctype=new), newest first; a state is what the page is like now:
//   { title, ns, length, redirect, missing, lastrevid, categories: [{ name, hidden }], links, languages,
//     item, disambiguation }   links: articles that link to it, null or undefined: not known
//
// A filter: { namespace: '' (all) or an id as text, invert, associated, user, tag, tagInvert,
// sizeMode: 'min' | 'max', size: '' or bytes, hideliu, hidebots, hideredirs, hidepatrolled, lacks:
// [names of LACKS], moved, to: '2026-12-31' (the latest day), oldest, limit }
//
// moved: also articles that were written as a user page or a draft and then moved (as WikiVault
// publishes translations). The wiki lists a page under the namespace it was made in, so they are not
// among the new articles; they come from the log of moves, at the time of the move (fromMove).

WV.newPagesText = (() => {
	// What an article may lack: [name, label, explanation, shorter label for rows]. The last two are told by the categories that
	// templates put pages in, whose names are known for kowiki only.
	const LACKS = [
		['category', '분류 없음', '들어간 분류가 없습니다'],
		['links', '가리키는 문서 없음', '이 문서로 링크한 일반 문서가 없습니다 (외톨이 문서)', '외톨이'],
		['item', '위키데이터 없음', '위키데이터 항목과 연결되지 않아 다른 언어 판과 이어지지 않습니다'],
		['sources', '출처 필요', '출처가 필요하다는 틀이 붙어 있습니다'],
		['deletion', '삭제 논의', '삭제 신청이나 토론 중입니다']
	];
	const CATEGORIES = {
		kowiki: {
			sources: ['전체에 출처가 필요한 글', '출처가 필요한 모든 글', '추가적인 출처가 필요한 모든 글'],
			deletion: ['삭제 신청 문서', '삭제 신청 이의 문서', '삭제 제안 문서', '삭제 토론 중인 문서']
		}
	};
	// The boxes of the wiki's page: [name, label, set at first]
	const HIDES = [
		['hideliu', '등록된 사용자 숨기기', false],
		['hidebots', '봇 숨기기', false],
		['hideredirs', '넘겨주기 숨기기', true],
		['hidepatrolled', '점검한 문서 숨기기', false]
	];
	const LIMITS = [20, 50, 100, 250, 500];
	const DRAFT_SPACES = [2, 118]; // 사용자, 초안 (not every wiki has the latter)

	function defaults() {
		const filter = {
			namespace: '0', invert: false, associated: false, user: '', tag: '', tagInvert: false, sizeMode: 'min', size: '', lacks: [], moved: false, to: '', oldest: false, limit: 50
		};
		HIDES.forEach(([name, , set]) => { filter[name] = set; });
		return filter;
	}

	const text = (value) => (value || '').replace(/_/g, ' ').trim();
	const nearest = (limit) => LIMITS.reduce((a, b) => (Math.abs(b - limit) < Math.abs(a - limit) ? b : a));
	const two = (n) => String(n).padStart(2, '0');

	/** '20261231150000' (UTC), the time before which the list begins -> the day it belongs to here */
	function dayOf(offset) {
		const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(offset || '');
		if (!m) return '';
		const date = new Date(Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) - 1000);
		return WV.contribsFilter.day(date.getFullYear() + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate()));
	}

	function offsetOf(day) {
		const end = WV.contribsFilter.edge(day, true);
		return end ? new Date(Date.parse(end) + 1000).toISOString().replace(/\D/g, '').slice(0, 14) : '';
	}

	/**
	 * The filter an address of 특수:새문서 asks for.
	 * @param {URLSearchParams} query
	 * @param {string} [sub] 특수:새문서/100, 특수:새문서/namespace=10,limit=100
	 */
	function fromQuery(query, sub = '') {
		const all = new URLSearchParams(query);
		sub.split(',').map((s) => s.trim()).filter(Boolean).forEach((part) => {
			const [name, value] = part.split('=');
			if (/^\d+$/.test(name)) all.set('limit', name);
			else if (value !== undefined) all.set(name.trim(), value);
			else if (name === 'showredirs') all.set('hideredirs', '0');
			else if (HIDES.some((h) => h[0] === name)) all.set(name, '1');
		});
		const filter = defaults();
		const on = (name) => !!all.get(name) && all.get(name) !== '0';
		const namespace = all.get('namespace');
		if (namespace === '' || namespace === 'all') filter.namespace = '';
		else if (/^\d+$/.test(namespace || '')) filter.namespace = String(Number(namespace));
		filter.invert = !!filter.namespace && on('invert');
		filter.associated = !!filter.namespace && on('associated');
		filter.user = text(all.get('username'));
		filter.tag = (all.get('tagfilter') || '').split('|')[0];
		filter.tagInvert = !!filter.tag && on('tagInvert');
		filter.size = Number(all.get('size')) > 0 ? String(Math.floor(Number(all.get('size')))) : '';
		filter.sizeMode = all.get('size-mode') === 'max' ? 'max' : 'min';
		HIDES.forEach(([name]) => {
			if (all.has(name)) filter[name] = on(name);
		});
		filter.to = dayOf(all.get('offset'));
		filter.oldest = all.get('dir') === 'prev' && !all.get('offset');
		if (Number(all.get('limit')) > 0) filter.limit = nearest(Number(all.get('limit')));
		return filter;
	}

	/** The same as the query of an address, only what is not as usual. (The wiki's page knows neither what is lacking nor moved pages.) */
	function toQuery(filter) {
		const query = new URLSearchParams();
		const usual = defaults();
		if (filter.namespace !== usual.namespace) query.set('namespace', filter.namespace || 'all');
		if (filter.namespace && filter.invert) query.set('invert', '1');
		if (filter.namespace && filter.associated) query.set('associated', '1');
		if (filter.user) query.set('username', filter.user);
		if (filter.tag) {
			query.set('tagfilter', filter.tag);
			if (filter.tagInvert) query.set('tagInvert', '1');
		}
		if (filter.size) {
			query.set('size-mode', filter.sizeMode);
			query.set('size', filter.size);
		}
		HIDES.forEach(([name]) => {
			if (filter[name] !== usual[name]) query.set(name, filter[name] ? '1' : '0');
		});
		if (filter.to && !filter.oldest) query.set('offset', offsetOf(filter.to));
		if (filter.oldest) query.set('dir', 'prev');
		if (filter.limit !== usual.limit) query.set('limit', String(filter.limit));
		return query;
	}

	/**
	 * Parameters of list=recentchanges, or null when nothing can match.
	 * @param {{ids: number[], patrol: boolean}} wiki its namespaces; may the user see what was patrolled?
	 */
	function params(filter, { ids, patrol }) {
		const spaces = WV.changesFilter.namespacesOf({
			namespaces: filter.namespace ? [Number(filter.namespace)] : [], invert: filter.invert, associated: filter.associated
		}, ids);
		if (spaces && !spaces.length) return null;
		const show = [
			filter.hideliu && !filter.user && 'anon', // (the wiki's page does not look at it when a user is named)
			filter.hidebots && '!bot',
			filter.hideredirs && '!redirect',
			filter.hidepatrolled && patrol && '!patrolled'
		].filter(Boolean);
		const to = WV.contribsFilter.edge(filter.to, true);
		return {
			list: 'recentchanges',
			rctype: 'new',
			rcdir: filter.oldest ? 'newer' : 'older',
			rcstart: filter.oldest ? undefined : to,
			rcend: filter.oldest ? to : undefined,
			rcnamespace: spaces ? spaces.join('|') : undefined,
			rcuser: filter.user || undefined,
			rctag: filter.tag && !filter.tagInvert ? filter.tag : undefined,
			rcshow: show.join('|') || undefined
		};
	}

	/** Can moved pages be asked for? Only articles are looked for among them. */
	function takesMoved(filter) {
		return filter.namespace === '0' && !filter.invert;
	}

	/**
	 * Parameters of list=logevents for the moves between two times: one request for each namespace
	 * that articles are written in.
	 * @param {number[]} ids the wiki's namespaces
	 * @param {string} [start] where the list begins (ISO), in its own direction; end: where it ends
	 */
	function moveParams(filter, ids, start, end) {
		if (!filter.moved || !takesMoved(filter)) return [];
		return DRAFT_SPACES.filter((id) => ids.includes(id)).map((id) => ({
			list: 'logevents',
			letype: 'move',
			lenamespace: id,
			ledir: filter.oldest ? 'newer' : 'older',
			lestart: start,
			leend: end,
			leuser: filter.user || undefined,
			letag: filter.tag && !filter.tagInvert ? filter.tag : undefined
		}));
	}

	/** A move as an item of the list, or null when it did not make an article */
	function fromMove(entry) {
		const { logpage, params: to } = entry;
		if (!logpage || !to || to.target_ns !== 0 || !entry.title) return null;
		return {
			type: 'new', moved: true, logid: entry.logid, pageid: logpage, revid: entry.revid, ns: 0, title: entry.title, user: entry.user,
			userhidden: entry.userhidden, temp: entry.temp, anon: entry.anon, timestamp: entry.timestamp, parsedcomment: entry.parsedcomment, tags: entry.tags || []
		};
	}

	const idOf = (item) => (item.moved ? 'move ' + item.logid : item.rcid);

	/** For sort() */
	function newestFirst(a, b) {
		if (a.timestamp !== b.timestamp) return a.timestamp < b.timestamp ? 1 : -1;
		return (b.rcid || 0) - (a.rcid || 0);
	}

	/** Must the pages be known as they are now to tell which ones match? */
	function needsState(filter) {
		return !!filter.size || filter.lacks.length > 0;
	}

	function sifts(filter) {
		return needsState(filter) || (!!filter.tag && filter.tagInvert);
	}

	/** state: undefined when it is not known or not needed; it is for moved pages */
	function matches(item, filter, state, wiki) {
		if (!item.title) return false; // hidden by an administrator
		if (item.moved) {
			// What the request could not leave out. It may have been moved back, or deleted.
			if (!state || state.missing || state.ns !== 0 || (filter.hideredirs && state.redirect)) return false;
			if (filter.hideliu && !filter.user && !item.temp && !item.anon) return false;
		}
		if (filter.tag && filter.tagInvert && (item.tags || []).includes(filter.tag)) return false;
		if (filter.size) {
			const size = sizeOf(item, state);
			if (filter.sizeMode === 'max' ? size > Number(filter.size) : size < Number(filter.size)) return false;
		}
		return !filter.lacks.length || lacking(state, wiki).some((name) => filter.lacks.includes(name));
	}

	/** In bytes: as it is now, as in the wiki's page, or as it was made */
	function sizeOf(item, state) {
		return state && typeof state.length === 'number' ? state.length : item.newlen || 0;
	}

	const named = (state, names = []) => state.categories.some((c) => names.includes(c.name));

	/** What can be looked for on a wiki: entries of LACKS */
	function lacksOf(wiki) {
		return LACKS.filter(([name]) => !['sources', 'deletion'].includes(name) || CATEGORIES[wiki]);
	}

	/** Names of what an article lacks; [] for other pages */
	function lacking(state, wiki) {
		if (!state || state.missing || state.ns !== 0 || state.redirect) return [];
		const { sources, deletion } = CATEGORIES[wiki] || {};
		return [
			!state.categories.some((c) => !c.hidden && !(deletion || []).includes(c.name)) && 'category',
			state.links === 0 && !state.disambiguation && 'links', // (nobody has to link to a disambiguation page)
			!state.item && 'item',
			named(state, sources) && 'sources',
			named(state, deletion) && 'deletion'
		].filter(Boolean);
	}

	/**
	 * Adds one answer of prop=info|pageprops|categories|linkshere|langlinkscount to the states; a long answer
	 * comes in parts. @param {Map<number, Object>} states by page id
	 */
	function readStates(pages, states) {
		pages.forEach((p) => {
			if (!states.has(p.pageid)) states.set(p.pageid, { categories: [], links: 0, languages: 0, item: '', disambiguation: false });
			const s = states.get(p.pageid);
			if (p.missing) s.missing = true;
			if (p.title) Object.assign(s, { title: p.title, ns: p.ns });
			if (typeof p.length === 'number') Object.assign(s, { length: p.length, lastrevid: p.lastrevid, redirect: !!p.redirect });
			(p.categories || []).forEach((c) => s.categories.push({ name: c.title.slice(c.title.indexOf(':') + 1), title: c.title, hidden: !!c.hidden }));
			s.links += (p.linkshere || []).length;
			if (p.langlinkscount) s.languages = p.langlinkscount;
			if (p.pageprops) {
				s.item = p.pageprops.wikibase_item || s.item;
				s.disambiguation = s.disambiguation || p.pageprops.disambiguation !== undefined;
			}
		});
	}

	/** Entries of a day by who made the pages, each user at the place of the newest one. @returns {Object[][]} */
	function byUser(items) {
		const map = new Map();
		items.forEach((item) => {
			const key = item.user || 'hidden ' + idOf(item);
			if (map.has(key)) map.get(key).push(item);
			else map.set(key, [item]);
		});
		return Array.from(map.values());
	}

	/** What is set, for the line under the boxes: [{ keys, text }]; keys: the parts of the filter to take back */
	function summary(filter, { spaceName, tagName }) {
		const list = [];
		const add = (keys, value) => list.push({ keys, text: value });
		if (filter.namespace !== '0' || filter.invert || filter.associated) {
			add(['namespace', 'invert', 'associated'], !filter.namespace ? '이름공간: 전체'
				: (filter.invert ? '이름공간 제외: ' : '이름공간: ') + spaceName(Number(filter.namespace)) + (filter.associated ? ' (토론 짝 포함)' : ''));
		}
		if (filter.lacks.length) add(['lacks'], '손볼 곳: ' + LACKS.filter((l) => filter.lacks.includes(l[0])).map((l) => l[1]).join(', '));
		if (filter.moved && takesMoved(filter)) add(['moved'], '옮겨 온 문서 포함');
		if (filter.user) add(['user'], '만든 사용자: ' + filter.user);
		if (filter.tag) add(['tag', 'tagInvert'], (filter.tagInvert ? '태그 제외: ' : '태그: ') + tagName(filter.tag));
		if (filter.size) add(['size', 'sizeMode'], '크기: ' + Number(filter.size).toLocaleString('ko-KR') + '바이트 ' + (filter.sizeMode === 'max' ? '이하' : '이상'));
		HIDES.forEach(([name, label, set]) => {
			if (filter[name] !== set) add([name], set ? label.replace('숨기기', '보기') : label);
		});
		if (filter.to) add(['to'], filter.to + '까지');
		if (filter.oldest) add(['oldest'], '오래된 문서부터');
		return list;
	}

	return {
		LACKS, HIDES, LIMITS, defaults, fromQuery, toQuery, params, takesMoved, moveParams, fromMove, idOf, newestFirst, needsState, sifts, matches, sizeOf, lacksOf, lacking, readStates, byUser, summary
	};
})();
