// Often used special pages drawn from the API (56-special.js picks them):
//   최근바뀜 list=recentchanges      새문서 list=recentchanges rctype=new
//   주시문서목록 list=watchlist       기여 list=usercontribs
//   기록 list=logevents              편집필터기록 list=abuselog
//   가리키는문서 list=backlinks / embeddedin / imageusage
//   역사/문서 prop=revisions (other wikis, and kowiki when its history may not be framed)
//   알림 meta=notifications
// Each tab says at the top that it is a simple view, with a link to the full page
// in a new browser tab. Rows link to page tabs, diff tabs (특수:차이, framed) and
// contribution tabs. On kowiki, 특수:기여/사용자 itself may be framed, so there the
// list only asks for the user and opens that page.
//
// A definition: { heading(list), controls?(list) -> [elements], params(list) -> API
// parameters, items(res) -> [], row(item, list) -> element, rowTime?(item) -> ISO time
// (rows are grouped by day), next?(res) -> parameters of the next page | null,
// ready?(list) -> message when there is nothing to ask yet, needsLogin?: true }

WV.specialLists = {
	defs: {},

	accepts(wiki, parts) {
		const def = this.defs[parts.real];
		return !!def && (!def.accepts || def.accepts(wiki, parts));
	},

	create(view, parts) {
		return new WV.SpecialList(view, parts, this.defs[parts.real]);
	}
};

WV.SpecialList = class {
	constructor(view, parts, def) {
		this.view = view;
		this.wiki = view.wiki;
		this.parts = parts;
		this.def = def;
		this.state = def.initial ? def.initial(parts, this) : {};
		this.token = 0;
	}

	render(panel, toolbar) {
		this.notice = WV.special.notice(WV.special.url(this.wiki, this.parts));
		this.headingEl = WV.h('h1', null, '');
		this.controlsEl = WV.h('div', { class: 'wv2-special-controls', hidden: true });
		this.infoEl = WV.h('p', { class: 'wv2-search-info' });
		this.rowsEl = WV.h('div', { class: 'wv2-special-rows' });
		this.moreButton = WV.h('button', { type: 'button', class: 'wv2-button', hidden: true, onclick: () => this.load(false) }, '더 보기');
		const page = WV.h('div', { class: 'wv2-special-page' },
			this.headingEl, this.controlsEl, this.infoEl, this.rowsEl, this.moreButton);
		page.addEventListener('click', (e) => WV.special.onLinkClick(e, this.wiki));
		panel.append(this.notice, WV.h('div', { class: 'wv2-special-body' }, page));
		toolbar.prepend(WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			title: '다시 불러오기',
			onclick: () => this.reload()
		}, '새로 고침'));
		if (this.def.controls) {
			this.controlsEl.append(...this.def.controls(this));
			this.controlsEl.hidden = false;
		}
		this.reload();
	}

	reload() {
		this.headingEl.textContent = this.def.heading(this);
		this.load(true);
	}

	async load(reset) {
		const token = ++this.token;
		if (reset) {
			this.next = null;
			this.lastDay = null;
			this.rowsEl.replaceChildren();
			this.moreButton.hidden = true;
		}
		const waiting = this.def.ready && this.def.ready(this);
		if (waiting) {
			this.infoEl.replaceChildren(WV.loading.status(waiting));
			return;
		}
		if (this.def.needsLogin && WV.wiki.isHome(this.wiki) && mw.user.isAnon()) {
			this.infoEl.textContent = '로그인해야 볼 수 있습니다.';
			return;
		}
		this.infoEl.replaceChildren(WV.loading.bar());
		this.moreButton.disabled = true;
		let res;
		try {
			const params = Object.assign({ action: 'query', formatversion: 2 }, this.def.params(this), reset ? {} : this.next);
			res = await WV.wiki.call(WV.wiki.api(this.wiki).get(params));
		} catch (e) {
			if (token !== this.token) return;
			this.infoEl.textContent = e.code === 'notloggedin' || e.code === 'login-required'
				? '로그인해야 볼 수 있습니다.'
				: '불러오지 못했습니다. (' + e.message + ')';
			this.moreButton.disabled = false;
			return;
		}
		if (token !== this.token) return;
		const items = this.def.items(res) || [];
		if (reset) this.infoEl.textContent = items.length ? '' : '항목이 없습니다.';
		else this.infoEl.textContent = '';
		let list = this.rowsEl.lastElementChild && this.rowsEl.lastElementChild.tagName === 'UL' ? this.rowsEl.lastElementChild : null;
		items.forEach((item) => {
			const time = this.def.rowTime && this.def.rowTime(item);
			if (time) {
				const day = new Date(time).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
				if (day !== this.lastDay) {
					this.lastDay = day;
					this.rowsEl.append(WV.h('h3', { class: 'wv2-special-day' }, day));
					list = null;
				}
			}
			if (!list) {
				list = WV.h('ul');
				this.rowsEl.append(list);
			}
			let row;
			try {
				row = this.def.row(item, this);
			} catch (e) {
				console.warn('WikiVault v2: special list row failed', item, e);
				return;
			}
			list.append(row);
		});
		this.next = this.def.next ? this.def.next(res) : (res.continue || null);
		this.moreButton.hidden = !this.next;
		this.moreButton.disabled = false;
	}

	// --- pieces of rows ---

	link(text, uri, href, className) {
		return WV.h('a', { href, class: className || null, dataset: { wv2Uri: uri } }, text);
	}

	page(title) {
		return this.link(title, WV.uri.wiki(this.wiki, title), WV.wikiUrl(this.wiki, title));
	}

	special(text, real, sub, query) {
		const parts = { base: WV.special.title(this.wiki, real, sub), query: new URLSearchParams(query || {}) };
		return this.link(text, WV.special.uri(this.wiki, real, sub, query), WV.special.url(this.wiki, parts));
	}

	user(name) {
		if (!name) return WV.h('span', { class: 'wv2-sp-muted' }, '(숨겨진 사용자)');
		return this.special(name, 'Contributions', name);
	}

	diff(revid, oldid, label) {
		if (!revid) return null;
		return this.special(label || '차이', 'Diff', (oldid ? oldid + '/' : '') + revid);
	}

	time(iso) {
		return WV.h('span', { class: 'wv2-sp-time' },
			new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false }));
	}

	size(delta) {
		if (typeof delta !== 'number') return null;
		const cls = delta > 0 ? 'wv2-sp-plus' : delta < 0 ? 'wv2-sp-minus' : 'wv2-sp-muted';
		return WV.h('span', { class: 'wv2-sp-size ' + cls }, (delta > 0 ? '+' : '') + delta.toLocaleString('ko-KR'));
	}

	comment(html) {
		if (!html) return null;
		const span = WV.h('span', { class: 'wv2-sp-comment' });
		span.innerHTML = '(' + html + ')'; // parsedcomment: HTML from the wiki
		return span;
	}

	flags(list) {
		return list.filter(Boolean).map(([text, title]) => WV.h('abbr', { class: 'wv2-sp-flag', title }, text));
	}

	sep() {
		return WV.h('span', { class: 'wv2-sp-sep' }, '·');
	}

	// --- controls ---

	input(placeholder, value, onEnter) {
		const el = WV.h('input', {
			type: 'text',
			class: 'wv2-special-input',
			placeholder,
			value: value || '',
			onkeydown: (e) => {
				if (e.key === 'Enter') onEnter();
			}
		});
		return el;
	}

	checkbox(label, checked, onChange) {
		const box = WV.h('input', { type: 'checkbox', checked: !!checked, onchange: () => onChange(box.checked) });
		return WV.h('label', { class: 'wv2-special-check' }, box, label);
	}

	select(options, value, onChange) {
		const el = WV.h('select', { class: 'wv2-special-select', onchange: () => onChange(el.value) },
			options.map(([v, text]) => WV.h('option', { value: v, selected: String(v) === String(value) }, text)));
		return el;
	}

	button(label, onClick) {
		return WV.h('button', { type: 'button', class: 'wv2-button', onclick: onClick }, label);
	}

	/** Namespace dropdown (전체 + the wiki's namespaces), filled once siteinfo is there */
	namespaceSelect(value, onChange) {
		const el = this.select([['', '이름공간: 전체']], value, onChange);
		WV.wiki.siteinfo(this.wiki).then((info) => {
			Object.values(info.namespaces || {})
				.filter((ns) => ns.id >= 0)
				.sort((a, b) => a.id - b.id)
				.forEach((ns) => el.append(WV.h('option', { value: ns.id, selected: String(ns.id) === String(value) },
					ns.id === 0 ? '(일반)' : ns.name)));
		}, () => {});
		return el;
	}
};

// --- 최근바뀜, 새문서, 주시문서목록: one row format ---

WV.specialLists.changeRow = (c, L) => {
	const row = WV.h('li');
	row.append(L.time(c.timestamp), ' ');
	if (c.type === 'log') {
		row.append(WV.h('span', { class: 'wv2-sp-muted' }, '(기록: ' + c.logtype + '/' + c.logaction + ')'), ' ');
	} else {
		row.append('(', c.type === 'new' ? WV.h('span', { class: 'wv2-sp-muted' }, '차이') : L.diff(c.revid, c.old_revid), ') ');
	}
	row.append(...L.flags([
		c.type === 'new' && ['새', '새 문서'],
		c.minor && ['잔', '사소한 편집'],
		c.bot && ['봇', '봇 편집']
	]), ' ');
	row.append(L.page(c.title));
	if (c.type !== 'log' && typeof c.newlen === 'number') {
		row.append(L.sep(), L.size(c.newlen - (c.oldlen || 0)));
	}
	row.append(L.sep(), L.user(c.user), ' ');
	const comment = L.comment(c.parsedcomment);
	if (comment) row.append(comment);
	return row;
};

WV.specialLists.changes = (kind) => ({
	needsLogin: kind === 'watchlist',
	initial: (parts) => ({
		namespace: parts.query.get('namespace') || (kind === 'new' ? '0' : ''),
		hidebots: kind === 'new' ? false : true,
		hideminor: false,
		hideredirs: true
	}),
	heading: () => ({ recent: '최근 바뀜', new: '새 문서', watchlist: '주시문서 목록' })[kind],
	controls: (L) => [
		L.namespaceSelect(L.state.namespace, (v) => {
			L.state.namespace = v;
			L.reload();
		}),
		kind !== 'new' && L.checkbox('봇 숨기기', L.state.hidebots, (v) => {
			L.state.hidebots = v;
			L.reload();
		}),
		kind !== 'new' && L.checkbox('사소한 편집 숨기기', L.state.hideminor, (v) => {
			L.state.hideminor = v;
			L.reload();
		}),
		kind === 'new' && L.checkbox('넘겨주기 숨기기', L.state.hideredirs, (v) => {
			L.state.hideredirs = v;
			L.reload();
		})
	].filter(Boolean),
	params: (L) => {
		const s = L.state;
		const show = [];
		if (s.hidebots && kind !== 'new') show.push('!bot');
		if (s.hideminor && kind !== 'new') show.push('!minor');
		if (s.hideredirs && kind === 'new') show.push('!redirect');
		if (kind === 'watchlist') {
			return {
				list: 'watchlist',
				wlprop: 'ids|title|flags|user|parsedcomment|timestamp|sizes|loginfo',
				wltype: 'edit|new|log',
				wllimit: 50,
				wlshow: show.join('|') || undefined,
				wlnamespace: s.namespace || undefined
			};
		}
		return {
			list: 'recentchanges',
			rcprop: 'title|ids|sizes|flags|user|parsedcomment|timestamp|loginfo',
			rctype: kind === 'new' ? 'new' : 'edit|new|log',
			rclimit: 50,
			rcshow: show.join('|') || undefined,
			rcnamespace: s.namespace || undefined
		};
	},
	items: (res) => res.query && (kind === 'watchlist' ? res.query.watchlist : res.query.recentchanges),
	rowTime: (c) => c.timestamp,
	row: WV.specialLists.changeRow
});

WV.specialLists.defs.Recentchanges = WV.specialLists.changes('recent');
WV.specialLists.defs.Newpages = WV.specialLists.changes('new');
WV.specialLists.defs.Watchlist = WV.specialLists.changes('watchlist');

// --- 기여 ---

WV.specialLists.defs.Contributions = {
	// kowiki frames 특수:기여/사용자 itself (56-special.js); this covers the form
	// without a user there, and other wikis
	initial: (parts) => ({ user: parts.sub || parts.query.get('target') || '', namespace: parts.query.get('namespace') || '' }),
	heading: (L) => (L.state.user ? L.state.user + ' 사용자의 기여' : '사용자 기여'),
	controls: (L) => {
		const user = L.input('사용자 이름 또는 IP', L.state.user, () => go());
		const go = () => {
			const name = user.value.trim();
			if (!name) return;
			if (WV.wiki.isHome(L.wiki)) {
				L.view.replaceWith(WV.special.uri(L.wiki, 'Contributions', name));
				return;
			}
			L.state.user = name;
			L.reload();
		};
		return [
			user,
			L.namespaceSelect(L.state.namespace, (v) => {
				L.state.namespace = v;
				if (L.state.user) L.reload();
			}),
			L.button('보기', go)
		];
	},
	ready: (L) => (L.state.user ? null : '기여 목록을 볼 사용자 이름을 넣어 주세요.'),
	params: (L) => ({
		list: 'usercontribs',
		ucuser: L.state.user,
		ucprop: 'ids|title|timestamp|parsedcomment|size|sizediff|flags',
		uclimit: 50,
		ucnamespace: L.state.namespace || undefined
	}),
	items: (res) => res.query && res.query.usercontribs,
	rowTime: (c) => c.timestamp,
	row: (c, L) => {
		const row = WV.h('li');
		row.append(L.time(c.timestamp), ' (',
			c.parentid ? L.diff(c.revid, c.parentid) : WV.h('span', { class: 'wv2-sp-muted' }, '차이'), ') ');
		row.append(...L.flags([
			c.new && ['새', '새 문서'],
			c.minor && ['잔', '사소한 편집']
		]), ' ', L.page(c.title));
		if (typeof c.sizediff === 'number') row.append(L.sep(), L.size(c.sizediff));
		row.append(' ');
		const comment = L.comment(c.parsedcomment);
		if (comment) row.append(comment);
		if (c.top) row.append(' ', WV.h('strong', { class: 'wv2-sp-muted' }, '(최신)'));
		return row;
	}
};

// --- 역사/문서: other wikis, and kowiki when logged in (action=history is then DENY; 56-special.js) ---

WV.specialLists.defs.History = {
	accepts: (wiki, parts) => !!parts.sub,
	initial: (parts) => ({ page: parts.sub.replace(/_/g, ' ') }),
	heading: (L) => L.state.page + ' 문서의 역사',
	params: (L) => ({
		prop: 'revisions',
		titles: L.state.page,
		rvprop: 'ids|timestamp|user|size|parsedcomment|flags',
		// One more than shown: the size change of the last row needs the revision before it
		rvlimit: 51
	}),
	items: (res) => {
		const page = res.query && res.query.pages && res.query.pages[0];
		if (!page || page.missing) return [];
		const revs = page.revisions || [];
		const more = !!res.continue && revs.length > 50;
		const shown = more ? revs.slice(0, 50) : revs;
		shown.forEach((r, i) => {
			const before = revs[i + 1];
			r.sizediff = before ? r.size - before.size : (r.parentid ? null : r.size);
		});
		return shown;
	},
	// Continue from the 51st revision (fetched but not shown)
	next: (res) => {
		const page = res.query && res.query.pages && res.query.pages[0];
		const revs = (page && page.revisions) || [];
		if (!res.continue || revs.length <= 50) return null; // everything is shown
		return { rvstartid: revs[50].revid };
	},
	rowTime: (r) => r.timestamp,
	row: (r, L) => {
		const row = WV.h('li');
		row.append(L.time(r.timestamp), ' (',
			r.parentid ? L.diff(r.revid, r.parentid, '이전') : WV.h('span', { class: 'wv2-sp-muted' }, '이전'), ') ');
		row.append(...L.flags([
			!r.parentid && ['새', '새 문서'],
			r.minor && ['잔', '사소한 편집']
		]), ' ', L.user(r.user));
		if (typeof r.size === 'number') {
			row.append(L.sep(), WV.h('span', { class: 'wv2-sp-muted' }, r.size.toLocaleString('ko-KR') + ' 바이트'));
		}
		if (typeof r.sizediff === 'number') row.append(' ', L.size(r.sizediff));
		row.append(' ');
		const comment = L.comment(r.parsedcomment);
		if (comment) row.append(comment);
		return row;
	}
};

// --- 기록 ---

// Actions of common logs; others are shown as the API names them
WV.specialLists.LOG_ACTIONS = {
	delete: '삭제', restore: '되살림', revision: '판 숨기기', event: '기록 숨기기', delete_redir: '넘겨주기 삭제',
	move: '이동', move_redir: '넘겨주기 위로 이동',
	protect: '보호', unprotect: '보호 해제', modify: '보호 설정 바꿈', move_prot: '보호 설정 옮김',
	block: '차단', unblock: '차단 해제', reblock: '차단 설정 바꿈',
	upload: '올림', overwrite: '새 판 올림', revert: '되돌림',
	rights: '권한 바꿈', autopromote: '자동 권한 부여',
	create: '생성', create2: '생성', autocreate: '자동 생성', byemail: '생성 (이메일)',
	patrol: '검토', autopatrol: '자동 검토', renameuser: '이름 바꿈', merge: '역사 합침',
	thank: '감사', hit: '필터 적용'
};

// Core logs are named by older messages ($wgLogNames); the rest by log-name-<type>
WV.specialLists.LOG_NAME_MESSAGES = {
	block: 'blocklogpage', delete: 'dellogpage', import: 'importlogpage', merge: 'mergelog',
	move: 'movelogpage', newusers: 'newuserlogpage', patrol: 'patrol-log-page', protect: 'protectlogpage',
	rights: 'rightslog', suppress: 'suppressionlog', upload: 'uploadlogpage', tag: 'tag-log'
};

WV.specialLists.defs.Log = {
	initial: (parts, L) => ({
		// 특수:기록/delete is a log type, 특수:기록/사용자 a user (decided once the types are known)
		type: parts.query.get('type') || '',
		user: parts.query.get('user') || '',
		page: parts.query.get('page') || '',
		sub: parts.sub,
		types: null
	}),
	heading: (L) => {
		const t = L.state.type && L.state.types && L.state.types[L.state.type];
		return t || '기록';
	},
	controls: (L) => {
		const type = L.select([['', '모든 기록']], L.state.type, (v) => {
			L.state.type = v;
			L.reload();
		});
		const user = L.input('사용자', L.state.user, () => go());
		const page = L.input('대상 (문서·사용자)', L.state.page, () => go());
		const go = () => {
			L.state.user = user.value.trim();
			L.state.page = page.value.trim();
			L.reload();
		};
		// The wiki's log types (letype values), named in its language by
		// MediaWiki:Log-name-<type>. (amprefix=log-name- misses core logs such as delete.)
		const api = WV.wiki.api(L.wiki);
		L.state.typesLoading = WV.wiki.call(api.get({
			action: 'paraminfo',
			modules: 'query+logevents',
			formatversion: 2
		})).then((res) => {
			const param = res.paraminfo.modules[0].parameters.find((p) => p.name === 'type');
			const names = ((param && Array.isArray(param.type)) ? param.type : []).filter(Boolean);
			const messageOf = (t) => WV.specialLists.LOG_NAME_MESSAGES[t] || 'log-name-' + t;
			const messages = names.map(messageOf);
			const chunks = [];
			for (let i = 0; i < messages.length; i += 50) chunks.push(messages.slice(i, i + 50));
			return Promise.all(chunks.map((chunk) => WV.wiki.call(api.get({
				action: 'query',
				meta: 'allmessages',
				ammessages: chunk.join('|'),
				amlang: WV.CONST.WIKIS[L.wiki].lang,
				formatversion: 2
			})))).then((results) => {
				const text = {};
				results.forEach((msgs) => (msgs.query.allmessages || []).forEach((m) => {
					if (!m.missing && m.content) text[m.name.toLowerCase()] = m.content;
				}));
				const types = {};
				names.forEach((t) => {
					types[t] = text[messageOf(t).toLowerCase()] || t;
				});
				return types;
			});
		}).catch(() => ({})).then((types) => {
			L.state.types = types;
			Object.keys(types).sort((a, b) => types[a].localeCompare(types[b], 'ko')).forEach((t) => {
				type.append(WV.h('option', { value: t, selected: t === L.state.type }, types[t]));
			});
			if (L.state.sub) {
				if (types[L.state.sub.toLowerCase()]) L.state.type = L.state.sub.toLowerCase();
				else L.state.user = L.state.sub;
				L.state.sub = '';
				type.value = L.state.type;
				user.value = L.state.user;
			}
			L.reload();
		});
		return [type, user, page, L.button('보기', go)];
	},
	ready: (L) => (L.state.types ? null : WV.loading.TEXT),
	params: (L) => ({
		list: 'logevents',
		leprop: 'ids|title|type|user|timestamp|parsedcomment|details',
		lelimit: 50,
		letype: L.state.type || undefined,
		leuser: L.state.user || undefined,
		letitle: L.state.page || undefined
	}),
	items: (res) => res.query && res.query.logevents,
	rowTime: (e) => e.timestamp,
	row: (e, L) => {
		const row = WV.h('li');
		const typeName = (L.state.types && L.state.types[e.type]) || e.type;
		const action = WV.specialLists.LOG_ACTIONS[e.action] || e.action;
		row.append(L.time(e.timestamp), ' ', L.user(e.user), ' ',
			WV.h('span', { class: 'wv2-sp-log' }, typeName + ' · ' + action), ' ');
		if (e.title) row.append(L.page(e.title));
		if (e.params && e.params.target_title) row.append(' → ', L.page(e.params.target_title));
		row.append(' ');
		const comment = L.comment(e.parsedcomment);
		if (comment) row.append(comment);
		return row;
	}
};

// --- 편집필터기록 ---

WV.specialLists.defs.AbuseLog = {
	accepts: (wiki, parts) => !parts.sub, // 특수:편집필터기록/123 is one entry (html)
	initial: (parts) => ({
		user: parts.query.get('wpSearchUser') || '',
		title: parts.query.get('wpSearchTitle') || '',
		filter: parts.query.get('wpSearchFilter') || ''
	}),
	heading: () => '편집 필터 기록',
	controls: (L) => {
		const user = L.input('사용자', L.state.user, () => go());
		const title = L.input('문서', L.state.title, () => go());
		const filter = L.input('필터 번호', L.state.filter, () => go());
		filter.size = 8;
		const go = () => {
			L.state.user = user.value.trim();
			L.state.title = title.value.trim();
			L.state.filter = filter.value.trim();
			L.reload();
		};
		return [user, title, filter, L.button('보기', go)];
	},
	params: (L) => ({
		list: 'abuselog',
		aflprop: 'ids|filter|user|title|action|result|timestamp|revid',
		afllimit: 50,
		afluser: L.state.user || undefined,
		afltitle: L.state.title || undefined,
		aflfilter: L.state.filter || undefined
	}),
	items: (res) => res.query && res.query.abuselog,
	rowTime: (e) => e.timestamp,
	row: (e, L) => {
		const row = WV.h('li');
		row.append(L.time(e.timestamp), ' ', L.user(e.user), ' ',
			WV.h('span', { class: 'wv2-sp-muted' }, '(' + (e.action || '') + ')'), ' ');
		if (e.title) row.append(L.page(e.title), ' ');
		row.append(WV.h('span', { class: 'wv2-sp-log' },
			'필터 ' + (e.filter_id !== undefined && e.filter_id !== '' ? '#' + e.filter_id + ' ' : '') + (e.filter || '')));
		if (e.result) row.append(' ', WV.h('span', { class: 'wv2-sp-muted' }, '→ ' + e.result));
		row.append(L.sep(), L.special('상세', 'AbuseLog', String(e.id)));
		if (e.revid) row.append(L.sep(), L.special('판', 'PermanentLink', String(e.revid)));
		return row;
	}
};

// --- 가리키는문서 ---

WV.specialLists.defs.Whatlinkshere = {
	initial: (parts) => ({
		target: parts.sub || parts.query.get('target') || '',
		kind: 'links',
		namespace: parts.query.get('namespace') || ''
	}),
	heading: (L) => (L.state.target ? '"' + L.state.target + '" 항목을 가리키는 문서' : '여기를 가리키는 문서'),
	controls: (L) => {
		const target = L.input('대상 문서', L.state.target, () => go());
		target.size = 30;
		const go = () => {
			L.state.target = target.value.trim();
			L.reload();
		};
		return [
			target,
			L.select([['links', '링크'], ['embeds', '틀 포함'], ['files', '파일 사용']], L.state.kind, (v) => {
				L.state.kind = v;
				L.reload();
			}),
			L.namespaceSelect(L.state.namespace, (v) => {
				L.state.namespace = v;
				L.reload();
			}),
			L.button('보기', go)
		];
	},
	ready: (L) => (L.state.target ? null : '대상 문서 이름을 넣어 주세요.'),
	params: (L) => {
		const s = L.state;
		const ns = s.namespace || undefined;
		if (s.kind === 'embeds') return { list: 'embeddedin', eititle: s.target, eilimit: 100, einamespace: ns };
		if (s.kind === 'files') return { list: 'imageusage', iutitle: s.target, iulimit: 100, iunamespace: ns };
		return { list: 'backlinks', bltitle: s.target, bllimit: 100, blredirect: 1, blnamespace: ns };
	},
	items: (res) => res.query && (res.query.backlinks || res.query.embeddedin || res.query.imageusage),
	row: (p, L) => {
		const row = WV.h('li', null, L.page(p.title));
		if (p.redirect) row.append(' ', WV.h('span', { class: 'wv2-sp-muted' }, '(넘겨주기 문서)'));
		if (p.redirlinks && p.redirlinks.length) {
			row.append(WV.h('ul', null, p.redirlinks.map((r) => WV.h('li', null, L.page(r.title)))));
		}
		return row;
	}
};

// --- 알림 ---

WV.specialLists.defs.Notifications = {
	needsLogin: true,
	initial: () => ({ unreadOnly: false }),
	heading: () => '알림',
	controls: (L) => [L.checkbox('읽지 않은 알림만', L.state.unreadOnly, (v) => {
		L.state.unreadOnly = v;
		L.reload();
	})],
	params: (L) => ({
		meta: 'notifications',
		notprop: 'list',
		notformat: 'model',
		notsections: 'alert|message',
		notfilter: L.state.unreadOnly ? '!read' : 'read|!read',
		notlimit: 50
	}),
	// Echo gives the latest ones first page by page, but each page oldest first: turned round here
	items: (res) => {
		const list = (res.query && res.query.notifications && res.query.notifications.list) || [];
		const time = (n) => Date.parse(WV.specialLists.defs.Notifications.rowTime(n)) || 0;
		return list.sort((a, b) => time(b) - time(a));
	},
	next: (res) => {
		const n = res.query && res.query.notifications;
		return n && n.continue ? { notcontinue: n.continue } : null;
	},
	rowTime: (n) => n.timestamp && (n.timestamp.utciso8601 || (n.timestamp.utcunix && new Date(n.timestamp.utcunix * 1000).toISOString())),
	row: (n, L) => {
		const model = n['*'] || {};
		const primary = model.links && model.links.primary && model.links.primary.url;
		const header = WV.h(primary ? 'a' : 'span', primary ? { href: primary } : null);
		header.innerHTML = model.header || n.type || ''; // notification text from the wiki
		const row = WV.h('li', { class: n.read ? null : 'wv2-sp-unread' });
		const time = L.rowTimeOf(n);
		row.append(time ? L.time(time) : '', ' ', header);
		if (model.body) {
			const body = WV.h('div', { class: 'wv2-sp-comment wv2-sp-body' });
			body.innerHTML = model.body;
			row.append(body);
		}
		return row;
	}
};

WV.SpecialList.prototype.rowTimeOf = function (item) {
	return this.def.rowTime ? this.def.rowTime(item) : null;
};
