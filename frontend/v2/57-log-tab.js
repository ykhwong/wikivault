// The 기록 tab: 특수:기록 of every wiki, drawn from the API (list=logevents).
//
//   search    that of the wiki's own page (29-log-text.js): kind of log and, within it, of action,
//             who did it, to what, tag, what is left out of 모든 기록; besides a period with a first day
//             and the namespace, which that page lacks. Buttons for the kinds asked for most.
//             특수:기록?… and 특수:기록/삭제 set it, 위키백과에서 열기 takes it along.
//   rows      time, what was done (coloured: taken away / given), to what, by whom, and the
//             particulars in words: for how long, which groups, how many revisions. At the right
//             end what can be done from there, for those who may (이동 되돌리기, 차단 해제 …).
//             이어진 작업 묶기 makes one row of the same work done many times in a row.
//   unfolded  everything in full, the same log about this page or user, and the thing itself: the
//             edit that was patrolled or tagged, the picture that was uploaded
//   live, and how more is loaded: 56-special-stream.js

WV.LogView = class extends WV.StreamList {
	static get NOUN() { return '기록'; }
	static get LIVE_KEY() { return WV.CONST.STORAGE_KEYS.LOG_TAB_LIVE; }
	static get TIMES() { return WV.CONST.LOG_TAB; }

	constructor(view, parts) {
		super(view, parts);
		this.filter = WV.logText.fromQuery(parts.query);
		this.grouped = !!WV.storage.get(WV.CONST.STORAGE_KEYS.LOG_TAB_GROUPED, false);
		this.types = {};        // type -> what the wiki calls the log
		this.kinds = {};        // type -> { action: what the wiki calls it }
		this.actions = new Set(); // 'move/move': those the API can be asked for
		this.groupNames = {};   // group of users -> name
	}

	// --- Layout ---

	heading() {
		return super.heading('기록');
	}

	controls() {
		const L = WV.logText;
		const aria = (el, label) => {
			el.setAttribute('aria-label', label);
			return el;
		};
		this.quickEl = WV.h('div', { class: 'wv2-log-quick', role: 'group', 'aria-label': '자주 보는 기록' });
		this.typeSelect = aria(this.select([['', '모든 기록']], '', (type) => this.setFilter({ type, action: '' })), '기록의 종류');
		this.actionSelect = aria(this.select([['', '작업: 전체']], '', (action) => this.setFilter({ action })), '작업의 종류');
		const go = () => this.setFilter({ user: this.userInput.value.trim(), page: this.pageInput.value.trim() });
		const [userInput, users] = this.nameInput('user', '작업한 사용자', this.filter.user, go);
		const [pageInput, pages] = this.nameInput('page', '대상 (문서·사용자)', this.filter.page, go);
		Object.assign(this, { userInput, pageInput });
		pageInput.title = '문서 이름, 또는 사용자:이름';
		this.limitSelect = aria(this.select(L.LIMITS.map((n) => [n, n + '개씩']), this.filter.limit, (v) => this.setFilter({ limit: Number(v) })), '한 번에 보여 줄 개수');
		const grouped = this.checkbox('이어진 작업 묶기', this.grouped, (on) => {
			this.grouped = on;
			WV.storage.set(WV.CONST.STORAGE_KEYS.LOG_TAB_GROUPED, on);
			this.layout();
		});
		grouped.title = '한 사용자가 잇따라 한 같은 작업을 한 줄로 묶습니다';
		const panel = this.newPanel();
		const more = this.opener('자세히', panel, () => this.syncControls());
		this.drawPanel(panel);
		return WV.h('div', null, this.quickEl, WV.h('div', { class: 'wv2-special-controls' },
			WV.h('span', { class: 'wv2-hist-group' }, this.typeSelect, this.actionSelect),
			WV.h('span', { class: 'wv2-hist-group' }, userInput, users, pageInput, pages, this.button('보기', go)),
			WV.h('span', { class: 'wv2-hist-group' }, more, this.limitSelect),
			grouped, this.createLiveButton()));
	}

	/** Namespace, period, tag, and what 모든 기록 shows */
	drawPanel(panel) {
		const field = (label, ...els) => WV.h('div', { class: 'wv2-log-field' }, WV.h('span', null, label), ...els);
		this.spaceSelect = this.namespaceSelect(this.filter.namespace, (namespace) => this.setFilter({ namespace }));
		this.spaceSelect.setAttribute('aria-label', '대상의 이름공간');
		this.fromInput = this.dateInput('이 날부터', this.filter.from, (from) => this.setFilter({ from }));
		this.toInput = this.dateInput('이 날까지', this.filter.to, (to) => this.setFilter({ to }));
		this.orderSelect = this.select([['', '최신 기록부터'], ['1', '오래된 기록부터']], '', (v) => this.setFilter({ oldest: !!v }));
		this.orderSelect.setAttribute('aria-label', '순서');
		this.tagSelect = this.select([['', '태그: 전체']], '', (tag) => this.setFilter({ tag }));
		this.tagSelect.setAttribute('aria-label', '태그');
		const invert = this.checkbox('이 태그가 붙은 것을 빼고 보기', this.filter.tagInvert, (on) => {
			if (this.filter.tag) this.setFilter({ tagInvert: on });
			else this.filter.tagInvert = on;
		});
		this.invertBox = invert.firstElementChild;
		this.extraBoxes = WV.logText.EXTRA.map(([type, label]) => {
			const el = this.checkbox(label, false, (on) => this.setFilter({ extra: WV.logText.EXTRA.map((e) => e[0]).filter((t) => (t === type ? on : this.filter.extra.includes(t))) }));
			return { type, el, box: el.firstElementChild };
		});
		const temp = this.checkbox('임시 계정 자동 생성', false, (on) => this.setFilter({ temp: on }));
		temp.title = '로그인하지 않은 사람이 처음 편집할 때 저절로 만들어지는 계정';
		this.tempBox = temp.firstElementChild;
		panel.replaceChildren(
			field('이름공간', this.spaceSelect),
			field('기간', this.fromInput, '~', this.toInput, this.orderSelect),
			field('태그', this.tagSelect, invert),
			field('모든 기록에 함께 보기', this.extraBoxes.map((b) => b.el), temp));
	}

	/** The boxes as the filter says */
	syncControls() {
		const { filter } = this;
		this.userInput.value = filter.user;
		this.pageInput.value = filter.page;
		this.limitSelect.value = String(filter.limit);
		this.spaceSelect.value = filter.page ? '' : filter.namespace;
		this.spaceSelect.disabled = !!filter.page; // (the wiki takes one of them)
		this.spaceSelect.title = filter.page ? '대상을 정하면 이름공간은 쓰이지 않습니다' : '';
		this.fromInput.value = filter.from;
		this.toInput.value = filter.to;
		this.orderSelect.value = filter.oldest ? '1' : '';
		this.invertBox.checked = filter.tagInvert;
		this.extraBoxes.forEach((b) => {
			b.box.checked = filter.type ? filter.type === b.type : filter.extra.includes(b.type);
			b.box.disabled = !!filter.type;
		});
		this.tempBox.checked = filter.temp;
		this.tempBox.disabled = filter.type ? filter.type !== 'newusers' : !filter.extra.includes('newusers');
		this.showTagFilter();
		this.drawTypes();
	}

	drawTypes() {
		const { filter, types } = this;
		const names = Object.keys(types).filter((t) => t === filter.type || this.mayRead(t)).sort((a, b) => types[a].localeCompare(types[b], 'ko'));
		if (filter.type && !names.includes(filter.type)) names.push(filter.type);
		const option = (value, text) => WV.h('option', { value }, text);
		this.typeSelect.replaceChildren(option('', '모든 기록'), ...names.map((t) => option(t, this.typeName(t))));
		this.typeSelect.value = filter.type;
		const kinds = Object.entries(this.kinds[filter.type] || {}).filter(([action]) => action !== 'delete_redir2'); // (the same as delete_redir)
		if (filter.action && !kinds.some(([a]) => a === filter.action)) kinds.push([filter.action, filter.action]);
		this.actionSelect.hidden = kinds.length < 2;
		this.actionSelect.replaceChildren(option('', '작업: 전체'), ...kinds.map(([a, text]) => option(a, text)));
		this.actionSelect.value = filter.action;
		this.quickEl.replaceChildren(...WV.logText.QUICK.filter(([type]) => !type || types[type] || !names.length).map(([type, label]) =>
			WV.h('button', {
				type: 'button', class: 'wv2-log-type', 'aria-pressed': String(filter.type === type && !filter.logid),
				onclick: () => this.setFilter({ type, action: '', logid: '' })
			}, label)));
	}

	mayRead(type) {
		const right = WV.logText.RESTRICTED[type];
		return !right || this.can(right);
	}

	typeName(type) {
		return this.types[type] || type;
	}

	actionName(type, action) {
		return (this.kinds[type] || {})[action] || action;
	}

	start() {
		this.syncControls();
		this.loadTags();
		this.load(true);
	}

	// --- Filters ---

	setFilter(change) {
		// (one entry is no list: any other condition leaves it)
		Object.assign(this.filter, { logid: '' }, change);
		if (!this.filter.tag) this.filter.tagInvert = false;
		this.syncControls();
		this.filterChanged();
		this.load(true);
	}

	filterChanged() {
		const L = WV.logText;
		this.view.setOpenUrl(WV.special.url(this.wiki, { base: WV.special.title(this.wiki, 'Log'), query: L.toQuery(this.filter) }));
		this.showLive();
		const start = L.defaults();
		const back = (keys) => Object.fromEntries(keys.map((key) => [key, start[key]]));
		const set = L.summary(this.filter, {
			typeName: (t) => this.typeName(t), actionName: (t, a) => this.actionName(t, a), spaceName: (id) => this.spaceName(id), tagName: (t) => this.tagText(t) || t
		});
		this.summaryEl.replaceChildren(...set.map(({ keys, text }) => this.chip(text, () => this.setFilter(back(keys)))),
			set.length > 1 ? this.action('모두 지우기', '조건을 모두 없애고 처음 목록으로', () => this.setFilter(back(set.flatMap((s) => s.keys)))) : '');
	}

	canGrow() {
		return !this.filter.logid && !this.filter.to && !this.filter.oldest;
	}

	olderLabel() {
		return '기록 더 보기';
	}

	// --- Loading ---

	/** What is asked once: the user, names of namespaces, logs, actions and groups */
	prepare() {
		if (!this.ready) {
			this.ready = (async () => {
				await Promise.all([this.loadMe(), this.loadSpaces(), this.loadNames(), this.loadTypes(), this.loadGroups()]);
				const { parts } = this;
				this.filter.page = this.filter.page || WV.logText.fromQuery(parts.query, { userSpace: this.names.user }).page; // (oldname=)
				if (parts.sub && !this.subRead) Object.assign(this.filter, WV.logText.fromSub(parts.sub, (t) => !!this.types[t]));
				this.subRead = true;
				this.syncControls();
				this.filterChanged();
			})();
			this.ready.catch(() => { this.ready = null; });
		}
		return this.ready;
	}

	async messages(params) {
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
			action: 'query', meta: 'allmessages', amlang: WV.CONST.WIKIS[this.wiki].lang, formatversion: 2
		}, params)));
		return ((res.query && res.query.allmessages) || []).filter((m) => !m.missing && m.content);
	}

	/** The wiki's logs and the kinds of actions in them, in its own words */
	async loadTypes() {
		try {
			const api = WV.wiki.api(this.wiki);
			const res = await WV.wiki.call(api.get({ action: 'paraminfo', modules: 'query+logevents', formatversion: 2 }));
			const values = (name) => {
				const param = res.paraminfo.modules[0].parameters.find((p) => p.name === name);
				return (param && Array.isArray(param.type) ? param.type : []).filter(Boolean);
			};
			const types = values('type');
			this.actions = new Set(values('action'));
			const messageOf = (t) => WV.LogView.NAMES[t] || 'log-name-' + t;
			const asked = types.map(messageOf);
			const chunks = [];
			for (let i = 0; i < asked.length; i += 50) chunks.push(asked.slice(i, i + 50));
			const [kinds, ...names] = await Promise.all([this.messages({ amprefix: 'log-action-filter-' }), ...chunks.map((c) => this.messages({ ammessages: c.join('|') }))]);
			const text = new Map(names.flat().map((m) => [m.name.toLowerCase(), m.content]));
			types.forEach((t) => { this.types[t] = text.get(messageOf(t).toLowerCase()) || t; });
			// 'delete-restore': the longest log's name it begins with ('pagetriage-curation-tag')
			const longest = types.slice().sort((a, b) => b.length - a.length);
			kinds.forEach((m) => {
				const name = m.name.slice('log-action-filter-'.length);
				const type = longest.find((t) => name.startsWith(t + '-'));
				if (!type) return;
				const action = name.slice(type.length + 1);
				if (!this.actions.has(type + '/' + action) && !WV.logText.ACTION_SETS[type + '/' + action]) return;
				(this.kinds[type] = this.kinds[type] || {})[action] = m.content;
			});
		} catch (e) {
			console.warn('WikiVault v2: names of the logs not loaded', this.wiki, e); // (the list works without)
		}
	}

	async loadGroups() {
		try {
			(await this.messages({ amprefix: 'group-' })).filter((m) => !/-member$|\.(css|js)$/.test(m.name))
				.forEach((m) => { this.groupNames[m.name.slice('group-'.length)] = m.content; });
		} catch (e) {
			console.warn('WikiVault v2: names of groups not loaded', this.wiki, e);
		}
	}

	knows(name) {
		return !this.actions.size || this.actions.has(name);
	}

	idOf(entry) {
		return entry.logid;
	}

	newestFirst(a, b) {
		return WV.logText.newestFirst(a, b);
	}

	sifts() {
		return WV.logText.sifts(this.filter, (name) => this.knows(name));
	}

	/** Of all logs some entries fall away (new temporary accounts …): a few more at once */
	batch() {
		const { limit, type } = this.filter;
		return this.sifts() ? 500 : Math.min(500, type && type !== 'newusers' ? limit : limit * 3);
	}

	async ask({ limit, end, next }) {
		const request = WV.logText.params(this.filter, (name) => this.knows(name));
		if (!request) return null;
		if (end) request.leend = end;
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
			action: 'query', leprop: 'ids|title|type|user|timestamp|parsedcomment|details|tags', lelimit: limit, curtimestamp: 1, formatversion: 2
		}, request, next)));
		return { list: (res.query && res.query.logevents) || [], next: (!this.filter.logid && res.continue) || null, now: res.curtimestamp };
	}

	async sift(list) {
		return this.unseen(list).filter((e) => WV.logText.matches(e, this.filter, (user) => this.isTemp({ user })));
	}

	errorText(e) {
		if (e && (e.code === 'permissiondenied' || e.code === 'badvalue')) return '이 기록을 볼 권한이 없거나 이 위키에 없는 기록입니다.';
		return super.errorText(e);
	}

	emptyText() {
		return this.filter.logid ? '그런 번호의 기록이 없거나 볼 수 없습니다.' : super.emptyText();
	}

	drawn() {
		// One entry: at once in full
		if (this.filter.logid && this.entries.length === 1 && !this.entries[0].detailsEl) this.toggleDetails(this.entries[0]);
	}

	// --- Rows ---

	entry(item) {
		const rev = Object.assign({}, item);
		const e = { rev, tagsEl: WV.h('span', { class: 'wv2-hist-tags' }), toolsEl: WV.h('span', { class: 'wv2-hist-tools' }) };
		e.el = WV.h('li', { class: 'wv2-rc-row wv2-log-row', dataset: { title: rev.title || '' } });
		e.toggle = this.createToggle(e);
		const comment = this.comment(rev);
		const details = this.details(rev).join(' · ');
		e.el.append(e.toggle, this.timeEl(rev.timestamp), this.kindEl(rev),
			WV.h('span', { class: 'wv2-rc-title' }, this.subject(rev)),
			WV.h('span', { class: 'wv2-hist-user' }, WV.icon('user'), this.userName(rev), this.authorLinks(rev)),
			WV.h('div', { class: 'wv2-hist-text' },
				details || comment ? WV.h('span', { class: 'wv2-hist-about', title: [details, comment && comment.textContent].filter(Boolean).join(' · ') },
					details, details && comment ? ' · ' : null, comment) : null,
				e.tagsEl, e.toolsEl));
		this.drawTags(e);
		this.drawTools(e);
		this.showToggle(e);
		return e;
	}

	showToggle(e) {
		super.showToggle(e);
		if (!e.detailsEl || e.detailsEl.hidden) e.toggle.title = '펼치기: 전체 내용과 관련 기록';
	}

	/** 'metawiki>A': rights can be changed from Meta, by its users */
	userName(rev, whole) {
		const m = /^(\w+)>(.+)$/.exec(rev.user || '');
		if (!m) return super.userName(rev, whole);
		if (m[1] !== 'metawiki') return WV.h('span', { title: rev.user }, rev.user);
		return WV.h('a', {
			href: 'https://meta.wikimedia.org/wiki/Special:Contributions/' + mw.util.wikiUrlencode(m[2]),
			target: '_blank', rel: 'noopener', title: m[2] + ' (메타위키 사용자, 새 브라우저 탭)'
		}, m[2] + ' (메타)');
	}

	/** What was done, as a badge; the log it is in as its tooltip */
	kindEl(rev) {
		const tone = WV.logText.tone(rev);
		const el = WV.h('button', {
			type: 'button', class: 'wv2-log-kind' + (tone ? ' wv2-tone-' + tone : ''), title: this.typeName(rev.type) + '\n이 작업만 보기',
			onclick: () => this.setFilter({ type: rev.type, action: (this.kinds[rev.type] || {})[rev.action] ? rev.action : '' })
		}, WV.logText.kind(rev, this.kinds));
		if (!rev.type) el.disabled = true;
		return el;
	}

	/** The page or user it was done to, and the other page if there is one */
	subject(rev) {
		if (!rev.title) return WV.h('span', { class: 'wv2-sp-muted wv2-hist-hidden' }, '(숨겨진 대상)');
		const other = WV.logText.target(rev, this.names.user);
		const link = this.titleLink(rev.title);
		if (rev.actionhidden) link.classList.add('wv2-hist-hidden');
		return other ? [link, other.before, this.titleLink(other.title)] : [link];
	}

	details(rev) {
		return WV.logText.details(rev, {
			date: (iso) => WV.historyText.day(iso).text + ' ' + new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
			group: (g) => (rev.type === 'protect' && !g ? '모든 사용자' : this.groupNames[g] || g),
			tag: (t) => this.tagText(t) || t,
			space: (ns) => this.spaceName(ns)
		});
	}

	tool(t) {
		const a = this.special(t.label, t.page, t.sub, t.query);
		a.title = t.title;
		a.classList.add('wv2-log-tool');
		return t.out ? this.outside(a) : a;
	}

	rowTools(rev) {
		return WV.logText.tools(rev, (right) => this.can(right)).map((t) => this.tool(t));
	}

	dayRows(day, entries) {
		if (!this.grouped) return super.dayRows(day, entries);
		const byId = new Map(entries.map((e) => [e.rev.logid, e]));
		return WV.logText.runs(entries.map((e) => e.rev)).map((run) => {
			const members = run.map((rev) => byId.get(rev.logid));
			if (members.length === 1) return members[0].el;
			const { rev } = members[0];
			const titles = Array.from(new Set(run.map((r) => r.title || '(숨겨진 대상)')));
			return this.groupRow(day + ' ' + run[run.length - 1].logid, members, [
				this.timeEl(rev.timestamp), this.kindEl(rev),
				WV.h('span', { class: 'wv2-rc-title' }, members.length + '건'),
				WV.h('span', { class: 'wv2-hist-user' }, WV.icon('user'), this.userName(rev), this.authorLinks(rev)),
				WV.h('div', { class: 'wv2-hist-text' }, WV.h('span', { class: 'wv2-hist-about wv2-sp-comment', title: titles.join(', ') }, titles.join(', ')))
			], 'wv2-log-row');
		});
	}

	// --- Unfolding a row ---

	info(e) {
		const { rev } = e;
		const comment = this.comment(rev);
		e.allTagsEl = WV.h('p', { class: 'wv2-hist-alltags' });
		const details = this.details(rev);
		return WV.h('div', { class: 'wv2-hist-info' },
			WV.h('p', null, WV.h('strong', null, WV.logText.kind(rev, this.kinds)), ' ', this.subject(rev)),
			details.length ? WV.h('ul', { class: 'wv2-log-details' }, details.map((d) => WV.h('li', null, d))) : null,
			WV.h('p', { class: 'wv2-hist-who' }, WV.icon('user'), this.userName(rev, true), this.authorLinks(rev)),
			comment ? WV.h('p', null, comment) : null,
			e.allTagsEl,
			WV.h('p', { class: 'wv2-hist-time' }, new Date(rev.timestamp).toLocaleString('ko-KR') + (rev.type ? ' · ' + this.typeName(rev.type) : '') + ' · 기록 번호 ' + rev.logid));
	}

	/** Other entries about the same, and the thing the entry is about */
	async toggleDetails(e) {
		const first = !e.detailsEl;
		await super.toggleDetails(e);
		if (first) {
			this.drawActions(e);
			this.showThing(e);
		}
	}

	drawActions(e) {
		const { rev } = e;
		const hide = WV.logText.hideTool(rev, (right) => this.can(right));
		const revision = WV.logText.revision(rev);
		const only = (label, title, change) => this.action(label, title, () => this.setFilter(Object.assign(WV.logText.defaults(), { limit: this.filter.limit }, change)));
		e.actionsEl.replaceChildren(...[
			rev.title && only('이 대상의 모든 기록', '"' + rev.title + '"에 한 작업을 모두 보기', { page: rev.title }),
			rev.user && only('이 사용자가 한 작업', rev.user + '의 기록을 모두 보기', { user: rev.user }),
			revision && rev.type !== 'create' && this.special('차이', 'Diff', String(revision)),
			revision && this.special('이 판 보기', 'PermanentLink', String(revision)),
			...this.rowTools(rev),
			hide && this.tool(hide)
		].filter(Boolean));
	}

	/** The edit that was patrolled or tagged; the file that was uploaded */
	async showThing(e) {
		const { rev } = e;
		const revision = WV.logText.revision(rev);
		try {
			if ((rev.type === 'patrol' || rev.type === 'tag') && revision) {
				e.diffEl.replaceChildren(WV.loading.bar());
				const { element, info } = await WV.revisionDiff.load(this.wiki, { fromrev: revision, torelative: 'prev' });
				e.diffEl.replaceChildren(info.fromrevid ? element : WV.h('p', { class: 'wv2-hist-note' }, '이 편집으로 새로 만든 문서입니다.'));
			} else if (rev.type === 'upload' && rev.title && !rev.actionhidden) {
				const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
					action: 'query', titles: rev.title, prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: 320, iiurlheight: 240, formatversion: 2
				}));
				const page = res.query.pages[0] || {};
				const file = page.imageinfo && page.imageinfo[0];
				e.diffEl.replaceChildren(file && file.thumburl
					? WV.h('figure', { class: 'wv2-log-file' }, WV.h('img', { src: file.thumburl, alt: rev.title, loading: 'lazy' }),
						WV.h('figcaption', null, '지금의 파일: ' + file.width + ' × ' + file.height + ' · ' + file.mime))
					: WV.h('p', { class: 'wv2-hist-note' }, '이 파일은 이제 없습니다.'));
			}
		} catch (err) {
			e.diffEl.replaceChildren(WV.revisionDiff.error(err));
		}
	}
};

// Core logs are named by older messages ($wgLogNames), some extensions' by their own; the rest by log-name-<type>
WV.LogView.NAMES = {
	block: 'blocklogpage', delete: 'dellogpage', import: 'importlogpage', merge: 'mergelog',
	move: 'movelogpage', newusers: 'newuserlogpage', patrol: 'patrol-log-page', protect: 'protectlogpage',
	rights: 'rightslog', suppress: 'suppressionlog', upload: 'uploadlogpage',
	gblblock: 'globalblocking-logpage', gblrights: 'centralauth-rightslog-name', globalauth: 'centralauth-log-name',
	usermerge: 'wikimedia-usermerge-logpage', abusefilter: 'abusefilter-log-name', 'abusefilter-protected-vars': 'abusefilter-protected-vars-log-name',
	abusefilterprivatedetails: 'abusefilterprivatedetails-log-name', 'checkuser-temporary-account': 'checkuser-temporary-account-log-name',
	review: 'review-logpage', stable: 'stable-logpage', growthexperiments: 'growthexperiments-log-name', ipinfo: 'ipinfo-log-name', oath: 'oath-log-name'
};
