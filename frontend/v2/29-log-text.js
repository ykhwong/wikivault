// What the 기록 tab (57-log-tab.js) asks for and says: the conditions of the wiki's own
// 특수:기록 (what goes in the request, what is sorted out here), what an entry tells in a few
// words, and what can be done from it with which right.
//
// Pure functions: nothing here touches mw, the DOM or the network, so
// frontend/tests/v2/log-text.test.js runs this file under Node (with 29-changes-filter.js and
// 29-contribs-filter.js, whose day() and edge() are used).
// Entries are those of list=logevents (formatversion=2).
//
// A filter: { type, action, user, page, namespace, tag, tagInvert, extra, temp, from, to, limit,
// oldest, logid }. type '': all logs, without those of EXTRA that extra does not name; action: a
// kind within a type ('restore'); temp: also the automatic creation of temporary accounts;
// from, to: days ('2026-12-31', both included).

WV.logText = (() => {
	const LIMITS = [50, 100, 250, 500];

	// Left out of 모든 기록 unless asked for, as on the wiki ($wgFilterLogTypes): [type, label, shown at first]
	const EXTRA = [['thanks', '감사', false], ['patrol', '점검', false], ['tag', '태그', false], ['newusers', '계정 만들기', true]];

	// The ones asked for most, as buttons
	const QUICK = [['', '모두'], ['delete', '삭제'], ['move', '이동'], ['block', '차단'], ['protect', '보호'], ['upload', '올리기'],
		['create', '문서 만들기'], ['rights', '권한'], ['newusers', '계정 만들기'], ['abusefilter', '편집 필터 변경']];

	// Logs only some users may read, and the right they need. The wiki's page does not offer them to others
	const RESTRICTED = {
		suppress: 'suppressionlog', 'checkuser-temporary-account': 'checkuser-temporary-account-log', ipinfo: 'ipinfo-view-log',
		oath: 'oathauth-view-log', spamblacklist: 'spamblacklistlog', titleblacklist: 'titleblacklistlog', urlshortener: 'urlshortener-view-log',
		abusefilterprivatedetails: 'abusefilter-privatedetails-log', 'abusefilter-protected-vars': 'abusefilter-protected-vars-log',
		abusefilterblockeddomainhit: 'spamblacklistlog', deferredblock: 'block'
	};

	// A kind of the wiki's form that stands for several actions of the API
	const ACTION_SETS = {
		'delete/delete_redir': ['delete_redir', 'delete_redir2'],
		'newusers/create': ['create', 'newusers'],
		'merge/merge': ['merge', 'merge-into'],
		'growthexperiments/mentorassignmentchanges': ['claimmentee', 'claimmentee-no-previous-mentor', 'setmentor', 'setmentor-no-previous-mentor'],
		'gblrights/groupprms': ['groupperms', 'groupprms2', 'groupprms3'],
		'gblrights/setmodify': ['newset', 'setchange', 'setnewtype', 'setrename', 'deleteset']
	};

	// What an entry is called, by its action; where that is not enough, by type/action
	const ACTIONS = {
		delete: '삭제', restore: '되살림', revision: '판 숨기기', event: '기록 숨기기', delete_redir: '넘겨주기 삭제', delete_redir2: '넘겨주기 삭제',
		move: '이동', move_redir: '넘겨주기 위로 이동',
		protect: '보호', unprotect: '보호 해제', modify: '보호 설정 바꿈', move_prot: '보호 설정 옮김',
		block: '차단', unblock: '차단 해제', reblock: '차단 설정 바꿈',
		upload: '올림', overwrite: '새 판 올림', revert: '되돌림',
		rights: '권한 바꿈', autopromote: '자동 권한 부여',
		create: '생성', create2: '생성', autocreate: '자동 생성', byemail: '생성 (이메일)',
		patrol: '점검', autopatrol: '자동 점검', renameuser: '이름 바꿈', merge: '역사 합침', 'merge-into': '역사 합침',
		thank: '감사', hit: '필터 적용'
	};
	const KINDS = {
		'create/create': '문서 생성',
		'newusers/create': '계정 생성', 'newusers/newusers': '계정 생성', 'newusers/create2': '계정 생성 (대신)', 'newusers/byemail': '계정 생성 (이메일)',
		'newusers/autocreate': '계정 자동 생성', 'newusers/forcecreatelocal': '계정 강제 생성',
		'tag/update': '태그 바꿈', 'contentmodel/change': '콘텐츠 모델 바꿈', 'contentmodel/new': '특수 모델 문서',
		'abusefilter/modify': '편집 필터 수정', 'abusefilter/create': '편집 필터 생성',
		'managetags/create': '태그 만듦', 'managetags/delete': '태그 지움', 'managetags/activate': '태그 켬', 'managetags/deactivate': '태그 끔',
		'gblblock/whitelist': '전역 차단 예외', 'gblblock/dwhitelist': '전역 차단 예외 취소', 'gblblock/modify': '전역 차단 바꿈',
		'globalauth/setstatus': '전역 계정 상태', 'globalauth/delete': '전역 계정 삭제',
		'growthexperiments/addlink': '링크 제안', 'growthexperiments/addimage': '이미지 제안'
	};
	const TAKEN = ['delete/delete', 'block/block', 'block/reblock', 'delete/revision', 'delete/event', 'suppress/delete', 'suppress/block'];
	const GIVEN = ['delete/restore', 'block/unblock', 'create/create', 'upload/upload', 'upload/overwrite', 'protect/unprotect'];

	const BLOCK_FLAGS = {
		anononly: '로그인하지 않은 사용자만', nocreate: '계정 만들기 금지', noautoblock: '자동 차단 안 함', noemail: '이메일 금지',
		nousertalk: '자신의 토론 문서 편집 금지', hiddenname: '사용자 이름 숨김'
	};
	const PROTECTED = { edit: '편집', move: '이동', create: '만들기', upload: '올리기' };
	const HIDDEN_PARTS = { content: '내용', comment: '요약', user: '사용자' };

	const defaults = () => ({
		type: '', action: '', user: '', page: '', namespace: '', tag: '', tagInvert: false,
		extra: EXTRA.filter((e) => e[2]).map((e) => e[0]), temp: false, from: '', to: '', limit: 50, oldest: false, logid: ''
	});

	const text = (value) => String(value || '').replace(/_/g, ' ').trim();

	/**
	 * The filter an address of 특수:기록 asks for.
	 * @param {URLSearchParams} query
	 * @param {{userSpace?: string}} [names] how the wiki calls the namespace of users
	 */
	function fromQuery(query, { userSpace = 'User' } = {}) {
		const filter = defaults();
		const on = (name) => !!query.get(name) && query.get(name) !== '0';
		filter.type = text(query.get('type')).toLowerCase();
		// (the identifiers of tabs have spaces for underscores: 20-uri.js)
		filter.action = filter.type ? (query.get('subtype') || '').trim().replace(/ /g, '_') : '';
		filter.user = text(query.get('user'));
		filter.page = text(query.get('page'));
		const oldName = text(query.get('oldname'));
		if (oldName && filter.type === 'renameuser' && !filter.page) filter.page = userSpace + ':' + oldName;
		filter.tag = (query.get('tagfilter') || '').split('|')[0];
		filter.tagInvert = !!filter.tag && on('tagInvert');
		const boxes = query.getAll('wpfilters[]');
		const sent = query.has('wpFormIdentifier');
		if (boxes.length || sent) filter.extra = EXTRA.map((e) => e[0]).filter((type) => boxes.includes(type));
		filter.temp = sent && !on('excludetempacct');
		filter.to = WV.contribsFilter.day(query.get('wpdate'));
		const limit = Number(query.get('limit'));
		if (limit > 0) filter.limit = LIMITS.reduce((a, b) => (Math.abs(b - limit) < Math.abs(a - limit) ? b : a));
		filter.oldest = query.get('dir') === 'prev' && !query.get('offset');
		filter.logid = /^\d+$/.test(query.get('logid') || '') ? query.get('logid') : '';
		return filter;
	}

	/** What 특수:기록/… names: a log, a log and a user, or a user. @param {(type: string) => boolean} isType */
	function fromSub(sub, isType) {
		const name = text(sub);
		if (!name) return {};
		if (isType(name.toLowerCase())) return { type: name.toLowerCase() };
		const [first, ...rest] = name.split('/');
		return rest.length === 1 && isType(first.toLowerCase()) ? { type: first.toLowerCase(), user: rest[0] } : { user: name };
	}

	/**
	 * The same as the query of an address, only what is not as usual. @returns {URLSearchParams}
	 * (The wiki's page has no namespaces and no first day.)
	 */
	function toQuery(filter) {
		const query = new URLSearchParams();
		if (filter.logid) query.set('logid', filter.logid);
		if (filter.type) query.set('type', filter.type);
		if (filter.type && filter.action) query.set('subtype', filter.action);
		if (filter.user) query.set('user', filter.user);
		if (filter.page) query.set('page', filter.page);
		if (filter.tag) {
			query.set('tagfilter', filter.tag);
			if (filter.tagInvert) query.set('tagInvert', '1');
		}
		if (filter.to) query.set('wpdate', filter.to);
		if (String(filter.extra) !== String(defaults().extra) || filter.temp) {
			query.set('wpFormIdentifier', 'logeventslist');
			filter.extra.forEach((type) => query.append('wpfilters[]', type));
			if (!filter.temp) query.set('excludetempacct', '1');
		}
		if (filter.limit !== 50) query.set('limit', String(filter.limit));
		if (filter.oldest) query.set('dir', 'prev');
		return query;
	}

	/** The actions of the API a kind stands for */
	const actionsOf = (type, action) => ACTION_SETS[type + '/' + action] || [action];

	/** Can the API ask for the kind by itself? @param {(name: string) => boolean} knows 'delete/restore' */
	const asksAction = (filter, knows) => !!filter.type && !!filter.action &&
		actionsOf(filter.type, filter.action).length === 1 && knows(filter.type + '/' + filter.action);

	/**
	 * Parameters of list=logevents.
	 * @param {(name: string) => boolean} knows is this an action the API takes?
	 * @returns {Object|null} null: nothing can match
	 */
	function params(filter, knows) {
		if (filter.logid) return { list: 'logevents', leids: filter.logid };
		const from = WV.contribsFilter.edge(filter.from, false);
		const to = WV.contribsFilter.edge(filter.to, true);
		if (from && to && from > to) return null;
		const action = asksAction(filter, knows);
		return {
			list: 'logevents',
			ledir: filter.oldest ? 'newer' : 'older',
			lestart: filter.oldest ? from : to,
			leend: filter.oldest ? to : from,
			letype: filter.type && !action ? filter.type : undefined,
			leaction: action ? filter.type + '/' + filter.action : undefined,
			leuser: filter.user || undefined,
			letitle: filter.page || undefined,
			lenamespace: filter.page || filter.namespace === '' ? undefined : filter.namespace, // (not both)
			letag: filter.tag && !filter.tagInvert ? filter.tag : undefined
		};
	}

	/** Is so much left out after the request that more should be asked for at once? */
	function sifts(filter, knows) {
		if (filter.logid) return false;
		return (!!filter.tag && filter.tagInvert) || (!!filter.type && !!filter.action && !asksAction(filter, knows)) ||
			(!filter.type && !filter.extra.includes('newusers'));
	}

	/** What the request could not leave out. @param {(name: string) => boolean} isTemp */
	function matches(entry, filter, isTemp) {
		if (filter.logid) return true;
		if (filter.tag && filter.tagInvert && (entry.tags || []).includes(filter.tag)) return false;
		if (entry.type === 'newusers' && !filter.temp && !!entry.user && isTemp(entry.user)) return false;
		if (filter.type) return !filter.action || actionsOf(filter.type, filter.action).includes(entry.action);
		return filter.extra.includes(entry.type) || !EXTRA.some((e) => e[0] === entry.type);
	}

	/** For sort(): newest first */
	const newestFirst = (a, b) => (a.timestamp === b.timestamp ? b.logid - a.logid : a.timestamp < b.timestamp ? 1 : -1);

	// --- What an entry says ---

	/** '차단', '문서 생성'. @param {Object} [labels] kinds as the wiki calls them: type -> { action: label } */
	function kind(entry, labels = {}) {
		const key = entry.type + '/' + entry.action;
		const own = (labels[entry.type] || {})[entry.action];
		// (modify, create … mean something else in every log)
		const common = ['delete', 'move', 'protect', 'block', 'upload', 'rights', 'patrol', 'renameuser', 'merge', 'thanks', 'suppress'].includes(entry.type);
		return KINDS[key] || (common && ACTIONS[entry.action]) || own || entry.action || entry.type || '(숨겨진 작업)';
	}

	/** 'minus' for what takes something away, 'plus' for what gives, or '' */
	function tone(entry) {
		const key = entry.type + '/' + entry.action;
		return TAKEN.includes(key) ? 'minus' : GIVEN.includes(key) ? 'plus' : '';
	}

	/** The other page of an entry: { before: ' → ', title }, or null. @param {string} userSpace */
	function target(entry, userSpace) {
		const p = entry.params || {};
		if (p.target_title) return { before: ' → ', title: p.target_title };
		if (p.dest_title) return { before: ' → ', title: p.dest_title };
		if (p.src_title) return { before: ' ← ', title: p.src_title };
		if (p.oldtitle_title) return { before: ' ← ', title: p.oldtitle_title };
		if (entry.type === 'renameuser' && p.newuser) return { before: ' → ', title: userSpace + ':' + p.newuser };
		return null;
	}

	const never = (expiry) => !expiry || /^(inf|never)/i.test(expiry);

	/**
	 * What its parameters tell, in short phrases.
	 * @param {Object} entry
	 * @param {Object} names
	 * @param {(iso: string) => string} names.date
	 * @param {(group: string) => string} names.group
	 * @param {(tag: string) => string} names.tag
	 * @param {(ns: number) => string} names.space
	 * @returns {string[]}
	 */
	function details(entry, { date, group, tag, space }) {
		const p = entry.params || {};
		const until = (expiry) => (never(expiry) ? '무기한' : date(expiry) + '까지');
		switch (entry.type) {
			case 'block':
			case 'suppress': {
				if (entry.action !== 'block' && entry.action !== 'reblock') break;
				const limits = p.restrictions || {};
				const pages = (limits.pages || []).map((x) => x.page_title || x.title).filter(Boolean);
				const spaces = (limits.namespaces || []).map(space);
				return [until(p.expiry)].concat(p.sitewide === false
					? ['일부만 차단' + (pages.length || spaces.length ? ': ' + pages.concat(spaces).join(', ') : '')] : [],
				(p.flags || []).map((f) => BLOCK_FLAGS[f]).filter(Boolean));
			}
			case 'protect': {
				const list = (p.details || []).map((d) => ({ what: PROTECTED[d.type] || d.type, who: group(d.level) + '만, ' + until(d.expiry) }));
				const same = list.length > 1 && list.every((d) => d.who === list[0].who);
				return (same ? [list.map((d) => d.what).join('·') + ': ' + list[0].who] : list.map((d) => d.what + ': ' + d.who))
					.concat(p.cascade ? ['연쇄 보호'] : []);
			}
			case 'rights':
			case 'gblrights': {
				const before = p.oldgroups || p.oldGroups || [];
				const after = p.newgroups || p.newGroups || [];
				const ends = new Map((p.newmetadata || p.newMetadata || []).map((m) => [m.group, m.expiry]));
				const changes = after.filter((g) => !before.includes(g))
					.map((g) => '+ ' + group(g) + (ends.has(g) && !never(ends.get(g)) ? ' (' + until(ends.get(g)) + ')' : ''))
					.concat(before.filter((g) => !after.includes(g)).map((g) => '− ' + group(g)));
				return changes.length || !after.length ? changes : ['기한 바꿈: ' + after.map((g) => group(g) + ' (' + until(ends.get(g)) + ')').join(', ')];
			}
			case 'move':
				return p.suppressredirect ? ['넘겨주기를 남기지 않음'] : [];
			case 'delete': {
				if (entry.action === 'restore' && p.count) {
					return [p.count.revisions && '판 ' + p.count.revisions + '개', p.count.files && '파일 ' + p.count.files + '개'].filter(Boolean);
				}
				if (!p.new || !p.old) break;
				const parts = Object.keys(HIDDEN_PARTS);
				const hid = parts.filter((k) => p.new[k] && !p.old[k]).map((k) => HIDDEN_PARTS[k]);
				const showed = parts.filter((k) => !p.new[k] && p.old[k]).map((k) => HIDDEN_PARTS[k]);
				return [(entry.action === 'event' ? '기록 ' : '판 ') + (p.ids || []).length + '개', hid.length && hid.join('·') + ' 숨김', showed.length && showed.join('·') + ' 보임'].filter(Boolean);
			}
			case 'renameuser':
				return p.edits ? ['편집 ' + Number(p.edits).toLocaleString('ko-KR') + '회'] : [];
			case 'tag':
				return (p.tagsAdded || []).map((t) => '+ ' + tag(t)).concat((p.tagsRemoved || []).map((t) => '− ' + tag(t)));
			case 'contentmodel':
				return p.newmodel ? [p.oldmodel + ' → ' + p.newmodel] : [];
			case 'managetags':
				return p.tag ? [p.tag] : [];
			case 'import':
				return [p.count && '판 ' + p.count + '개', p.interwiki_title].filter(Boolean);
			case 'massmessage':
				return p.subject ? ['"' + p.subject + '"'] : [];
			case 'growthexperiments':
				return p.count ? [p.count + '개'] : [];
			case 'globalauth':
				return (p.added || []).map((s) => '+ ' + s).concat((p.removed || []).map((s) => '− ' + s));
		}
		return [];
	}

	/** The revision an entry is about, or 0 */
	function revision(entry) {
		const p = entry.params || {};
		return Number(entry.revid || p.revid || p.curid) || 0;
	}

	/**
	 * What can be done from an entry, each only for those who may (the links the wiki's page has
	 * at the end of a row, LogFormatter::getActionLinks).
	 * @param {Object} entry
	 * @param {(right: string) => boolean} can
	 * @returns {{label: string, title: string, page: string, sub?: string, query?: Object, out?: boolean}[]}
	 *   page: canonical name of the special page; out: a form that needs the wiki's own scripts
	 */
	function tools(entry, can) {
		const key = entry.type + '/' + entry.action;
		const { title } = entry;
		const p = entry.params || {};
		if (!title) return [];
		const user = title.slice(title.indexOf(':') + 1);
		const named = (page, param, value) => (value.includes('?') ? { page, query: { [param]: value } } : { page, sub: value });
		const list = [];
		if (key === 'move/move' && can('move') && p.target_title) {
			list.push({ label: '되돌리기', title: '"' + title + '"(으)로 도로 옮기기', page: 'Movepage', query: { wpOldTitle: p.target_title, wpNewTitle: title, wpReason: '되돌림' } });
		}
		if (['delete/delete', 'delete/delete_redir', 'delete/delete_redir2'].includes(key) && can('deletedhistory')) {
			list.push({ label: can('undelete') ? '되살리기' : '삭제된 판', title: '삭제된 판 보기' + (can('undelete') ? ', 되살리기' : ''), page: 'Undelete', query: { target: title }, out: true });
		}
		if ((key === 'block/block' || key === 'block/reblock') && can('block')) {
			list.push(Object.assign({ label: '차단 해제', title: user + ' 차단 해제', out: true }, named('Unblock', 'wpTarget', user)),
				Object.assign({ label: '차단 바꾸기', title: user + '의 차단 설정 바꾸기', out: true }, named('Block', 'wpTarget', user)));
		}
		if (entry.type === 'protect' && can('protect')) {
			list.push(Object.assign({ label: '보호 바꾸기', title: '보호 설정 바꾸기', out: true }, named('ProtectPage', 'page', title)));
		}
		if (entry.type === 'rights' && can('userrights')) {
			list.push(Object.assign({ label: '권한 관리', title: user + '의 권한 바꾸기', out: true }, named('Userrights', 'user', user)));
		}
		return list;
	}

	/** Shown in the unfolded part: hiding the entry itself */
	const hideTool = (entry, can) => (can('deletelogentry')
		? { label: '보이기/숨기기', title: '이 기록의 대상, 요약이나 사용자를 숨기기', page: 'Revisiondelete', query: { type: 'logging', ['ids[' + entry.logid + ']']: '1' }, out: true } : null);

	/**
	 * Entries that follow each other and are the same work of the same user: [[entry, …], …].
	 * An administrator who deletes forty pages in a row is one line then.
	 */
	function runs(entries) {
		const list = [];
		entries.forEach((e) => {
			const last = list[list.length - 1];
			if (last && e.user && last[0].user === e.user && last[0].type === e.type && last[0].action === e.action) last.push(e);
			else list.push([e]);
		});
		return list;
	}

	/** What is set, for the line under the boxes: [{ keys, text }]; keys: the parts of the filter to take back */
	function summary(filter, { typeName, actionName, spaceName, tagName }) {
		const list = [];
		const add = (keys, value) => list.push({ keys, text: value });
		if (filter.logid) add(['logid'], '기록 번호: ' + filter.logid);
		if (filter.type) add(['type', 'action'], typeName(filter.type) + (filter.action ? ': ' + actionName(filter.type, filter.action) : ''));
		if (filter.user) add(['user'], '작업한 사용자: ' + filter.user);
		if (filter.page) add(['page'], '대상: ' + filter.page);
		else if (filter.namespace !== '') add(['namespace'], '이름공간: ' + spaceName(Number(filter.namespace)));
		if (filter.tag) add(['tag', 'tagInvert'], (filter.tagInvert ? '태그 제외: ' : '태그: ') + tagName(filter.tag));
		if (filter.from || filter.to) add(['from', 'to'], '기간: ' + filter.from + ' ~ ' + filter.to);
		return list;
	}

	return {
		LIMITS, EXTRA, QUICK, RESTRICTED, ACTION_SETS, ACTIONS, defaults, fromQuery, fromSub, toQuery, actionsOf, params, sifts, matches, newestFirst,
		kind, tone, target, details, revision, tools, hideTool, runs, summary
	};
})();
