// The 기여 tab: 특수:기여/사용자 of every wiki, drawn from the API (list=usercontribs) in the manner
// of the 역사 and 최근 바뀜 tabs; the user can be an IP address or a range of them, too.
//
//   head      edits and age of the account, blocks (of this wiki, global) and a global lock, and
//             the links of the wiki's own page about the user, each only for those who may
//             use it (29-contribs-filter.js). Those marked with an arrow are forms that need the wiki's
//             own scripts, or are on another site: they open in a browser tab.
//   search    the 기여 검색 of the wiki's page: another user, namespaces, tag, period, latest
//             revisions, new pages … A change shows at once. 특수:기여/…?… with the parameters
//             of the wiki's page sets them, 위키백과에서 열기 takes them along.
//   새 기여    on one's own page, as on the wiki: a new page, a translation, a file
//   rows      grouped by day, in columns: the arrow that unfolds it, 차이 / 역사, time (that
//             revision), page with 최신 and 되돌리기 (for those who may), change, summary and one
//             tag; in a range also the address. The unfolded part is that of 최근 바뀜
//             (WV.EditList, 56-special-revisions.js).
//   최초       begins at the first edit; more then come on top

WV.ContribsView = class extends WV.EditList {
	constructor(view, parts) {
		super(view, parts);
		this.name = (parts.sub || parts.query.get('target') || '').replace(/_/g, ' ').trim();
		this.kind = WV.contribsFilter.kind(this.name, {
			isIP: (text) => mw.util.isIPAddress(text),
			isTemp: (text) => this.isTemp({ user: text })
		});
		this.filter = WV.contribsFilter.fromQuery(parts.query);
		if (!WV.changesFilter.THRESHOLDS[this.wiki]) this.filter.review = false;
		this.rights = new Set();
		this.about = null;  // what loadUser found
		this.next = null;   // where the API goes on; null: nothing more
		this.spare = [];    // edits found beyond the last row
	}

	can(right) {
		return this.rights.has(right);
	}

	// --- Layout ---

	render(panel, toolbar) {
		const F = WV.contribsFilter;
		this.factsEl = WV.h('span', { class: 'wv2-hist-total' });
		this.newButton = WV.h('button', {
			type: 'button', class: 'wv2-button wv2-button-primary wv2-uc-new', hidden: true, 'aria-haspopup': 'true', onclick: () => this.newMenu()
		}, '+ 새 기여');
		this.linksEl = WV.h('nav', { class: 'wv2-uc-links', 'aria-label': '이 사용자', hidden: !this.name });
		this.rangesEl = WV.h('p', { class: 'wv2-uc-ranges', hidden: true });
		this.statusEl = WV.h('div', { class: 'wv2-uc-status' });
		this.spacePanel = WV.h('div', { class: 'wv2-rc-panel', hidden: true });
		this.infoEl = WV.h('p', { class: 'wv2-search-info', role: 'status' });
		this.rowsEl = WV.h('div', { class: 'wv2-special-rows wv2-hist-rows' });
		this.newerButton = this.button('더 최근 기여 보기', () => this.load(false));
		this.olderButton = this.button('더 이전 기여 보기', () => this.load(false));
		this.newerButton.hidden = this.olderButton.hidden = true;
		const ranges = this.kind === 'ip' || this.kind === 'range' ? F.widerRanges(this.name) : [];
		if (ranges.length) {
			this.rangesEl.hidden = false;
			this.rangesEl.append('더 넓은 대역 보기: ', ...ranges.map((r) => this.special(r.slice(r.indexOf('/')), 'Contributions', r)));
		}
		this.headingEl = WV.h('h1');
		this.drawHeading();
		const page = WV.h('div', { class: 'wv2-special-page' },
			WV.h('div', { class: 'wv2-uc-head' }, this.headingEl, this.newButton),
			this.linksEl, this.rangesEl, this.statusEl, this.controls(), this.spacePanel, this.infoEl,
			this.newerButton, this.rowsEl, this.olderButton);
		page.addEventListener('click', (e) => WV.special.onLinkClick(e, this.wiki));
		this.scroller = WV.h('div', { class: 'wv2-special-body wv2-hist-body' }, page);
		panel.append(this.scroller);
		toolbar.prepend(WV.h('button', {
			type: 'button', class: 'wv2-tab-action', title: '다시 불러오기', onclick: () => this.reload()
		}, '새로 고침'));
		this.filterChanged();
		this.loadTags();
		this.reload();
		if (!this.name) this.userInput.focus();
	}

	/** Whose edits these are; to the user's page once the wiki's namespaces are known */
	drawHeading() {
		if (!this.name) {
			this.headingEl.replaceChildren('사용자 기여');
			return;
		}
		const name = this.kind === 'user' && this.names.user ? this.toPage(this.name, this.names.user + ':' + this.name) : this.name;
		const before = { user: '', temp: '임시 계정 ', ip: 'IP 주소 ', range: 'IP 대역 ' }[this.kind];
		this.headingEl.replaceChildren(before, name, this.kind === 'user' ? ' 사용자의 기여' : '의 기여', this.factsEl);
	}

	controls() {
		const F = WV.contribsFilter;
		const group = (...nodes) => WV.h('span', { class: 'wv2-hist-group' }, nodes);
		const users = WV.h('datalist', { id: 'wv2-uc-users-' + (WV.ContribsView.count = (WV.ContribsView.count || 0) + 1) });
		this.userInput = this.input('사용자 이름, IP 주소나 대역', this.name, () => this.goUser());
		this.userInput.classList.add('wv2-uc-user');
		this.userInput.setAttribute('aria-label', '기여를 볼 사용자 이름, IP 주소나 대역');
		this.userInput.setAttribute('list', users.id);
		this.userInput.addEventListener('input', () => {
			clearTimeout(this.suggestTimer);
			this.suggestTimer = setTimeout(() => this.suggest(users), 300);
		});
		this.spaceButton = this.opener('', this.spacePanel, () => this.drawSpaces(this.spacePanel));
		this.tagSelect = this.select([['', '태그: 전체']], '', (tag) => this.setFilter({ tag }));
		this.tagSelect.setAttribute('aria-label', '이 태그가 붙은 편집만 보기');
		this.tagInvert = this.checkbox('이 태그 빼고 보기', this.filter.tagInvert, (on) => this.setFilter({ tagInvert: on }));
		const date = (key, label) => {
			const el = WV.h('input', { type: 'date', class: 'wv2-special-input', 'aria-label': label, min: '2001-01-15' });
			// (a year being typed gives dates such as 0202-12-31: left alone)
			el.addEventListener('change', () => {
				if (!el.value || F.day(el.value)) this.setFilter({ [key]: el.value });
			});
			return el;
		};
		this.fromInput = date('from', '이날부터');
		this.toInput = date('to', '이날까지');
		this.limitSelect = this.select(F.LIMITS.map((n) => [n, n + '개씩']), this.filter.limit, (v) => this.setFilter({ limit: Number(v) }));
		this.limitSelect.setAttribute('aria-label', '한 번에 보여 줄 개수');
		this.latestButton = this.button('최신', () => this.setFilter({ oldest: false }));
		this.latestButton.title = '가장 최근 기여부터 보기';
		this.oldestButton = this.button('최초', () => this.setFilter({ oldest: true }));
		this.oldestButton.title = '첫 기여부터 보기';
		this.checksEl = WV.h('span', { class: 'wv2-uc-checks' });
		this.clearButton = this.action('조건 모두 없애기', '이름공간, 태그, 기간 등의 조건을 모두 없앱니다',
			() => this.setFilter(Object.assign(F.defaults(), { limit: this.filter.limit, oldest: this.filter.oldest })));
		return WV.h('div', { class: 'wv2-special-controls', role: 'search', 'aria-label': '기여 검색' },
			group(this.userInput, users, this.button('기여 검색', () => this.goUser())),
			group(this.spaceButton, this.tagSelect, this.tagInvert),
			group(WV.h('span', { class: 'wv2-hist-date' }, '기간', this.fromInput, '~', this.toInput)),
			group(this.latestButton, this.oldestButton, this.limitSelect),
			this.checksEl, this.clearButton);
	}

	dispose() {
		this.token++;
		this.disposed = true;
		clearTimeout(this.suggestTimer);
	}

	// --- Search ---

	/** Names that begin with what is typed */
	async suggest(datalist) {
		const text = this.userInput.value.trim();
		if (text.length < 2 || /^[\d.:/]+$/.test(text)) return;
		try {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query', list: 'allusers', auprefix: text.charAt(0).toUpperCase() + text.slice(1), aulimit: 10, formatversion: 2
			}));
			if (this.disposed || this.userInput.value.trim() !== text) return;
			datalist.replaceChildren(...((res.query && res.query.allusers) || []).map((u) => WV.h('option', { value: u.name })));
		} catch (e) {
			// it is only a help for typing
		}
	}

	/** Another user's edits, in this tab's place and with the same conditions */
	goUser() {
		const space = this.names.user ? [this.names.user, 'User'] : ['User'];
		let name = this.userInput.value.replace(/_/g, ' ').trim();
		const colon = name.indexOf(':');
		if (space.some((s) => s.toLowerCase() === name.slice(0, colon).trim().toLowerCase())) name = name.slice(colon + 1).trim();
		if (!name) {
			this.userInput.focus();
			return;
		}
		if (name === this.name) {
			this.reload();
			return;
		}
		const query = WV.contribsFilter.toQuery(this.filter);
		const question = name.includes('?'); // (it would end the title)
		if (question) query.set('target', name);
		this.view.replaceWith(WV.special.uri(this.wiki, 'Contributions', question ? '' : name, query));
	}

	/** change: some parts of the filter. panel: the panel it was made in shows it already */
	setFilter(change, { panel = false } = {}) {
		if (change.tag !== undefined && change.tagInvert === undefined && change.tag !== this.filter.tag) this.filter.tagInvert = false;
		Object.assign(this.filter, change);
		this.showTagFilter();
		if (!panel && !this.spacePanel.hidden) this.drawSpaces(this.spacePanel);
		this.filterChanged();
		if (this.name) this.load(true);
	}

	/** The boxes as the filter is, and the address of the same list on the wiki */
	filterChanged() {
		const F = WV.contribsFilter;
		const { filter } = this;
		this.spaceButton.firstChild.textContent = F.spacesText(filter, (id) => this.spaceName(id));
		this.tagInvert.hidden = !filter.tag;
		this.tagInvert.firstChild.checked = filter.tagInvert;
		if (F.day(this.fromInput.value) !== filter.from) this.fromInput.value = filter.from;
		if (F.day(this.toInput.value) !== filter.to) this.toInput.value = filter.to;
		this.latestButton.setAttribute('aria-pressed', String(!filter.oldest));
		this.oldestButton.setAttribute('aria-pressed', String(filter.oldest));
		this.drawChecks();
		const query = F.toQuery(filter);
		this.clearButton.hidden = !Array.from(query.keys()).some((key) => key !== 'limit' && key !== 'dir');
		const sub = this.name.includes('?') ? '' : this.name;
		if (!sub && this.name) query.set('target', this.name);
		this.view.setOpenUrl(WV.special.url(this.wiki, { base: WV.special.title(this.wiki, 'Contributions', sub), query }));
	}

	/** Kept while the same ones are offered, so that the focus stays */
	drawChecks() {
		const checks = WV.contribsFilter.checksFor(this.wiki, (right) => this.can(right));
		const keys = checks.map(([key]) => key).join();
		if (this.checksEl.dataset.keys !== keys) {
			this.checksEl.dataset.keys = keys;
			this.checksEl.replaceChildren(...checks.map(([key, , label, help]) => {
				const box = this.checkbox(label, false, (on) => this.setFilter({ [key]: on }));
				box.dataset.key = key;
				if (help) box.title = help;
				return box;
			}));
		}
		Array.from(this.checksEl.children).forEach((box) => { box.firstChild.checked = this.filter[box.dataset.key]; });
	}

	// --- The user ---

	reload() {
		if (!this.name) {
			this.infoEl.textContent = '기여를 볼 사용자 이름이나 IP 주소를 넣어 주세요.';
			if (WV.wiki.isHome(this.wiki) && mw.user.isNamed()) {
				this.infoEl.append(' ', this.special('내 기여 보기', 'Contributions', mw.user.getName()));
			}
			return;
		}
		this.loadUser();
		this.load(true);
	}

	/** The account, its blocks, and what the one who looks may do */
	async loadUser() {
		const byName = this.kind === 'user' || this.kind === 'temp';
		const blocks = this.kind === 'ip' ? { bkip: this.name, bgip: this.name } : { bkusers: this.name, bgtargets: this.name };
		const ask = (params) => WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({ action: 'query', formatversion: 2 }, params)));
		const rights = { meta: 'userinfo', uiprop: 'rights|changeablegroups' };
		let query;
		try {
			const [res] = await Promise.all([ask(Object.assign({
				list: 'blocks|globalblocks' + (byName ? '|users' : ''),
				bkprop: 'user|by|timestamp|expiry|parsedreason|flags',
				bgprop: 'target|by|timestamp|expiry|reason'
			}, blocks, rights, byName ? {
				meta: 'userinfo|globaluserinfo', guiuser: this.name, ususers: this.name, usprop: 'editcount|registration|centralids'
			} : {})), this.loadNames()]);
			query = res.query || {};
		} catch (e) {
			console.warn('WikiVault v2: user not loaded', this.wiki, this.name, e);
			query = null;
		}
		if (this.disposed) return;
		if (!query) {
			this.linksEl.textContent = '사용자 정보를 불러오지 못했습니다.';
			return;
		}
		const me = query.userinfo || {};
		const user = (query.users && query.users[0]) || {};
		const groups = me.changeablegroups || {};
		this.me = me.anon ? null : me.name || null;
		this.rights = new Set(me.rights || []);
		if (user.name && !user.missing) this.name = user.name; // as the wiki writes it
		const isMe = !!this.me && this.me === this.name;
		this.about = {
			exists: byName ? !user.missing && !user.invalid : true,
			editcount: user.editcount,
			registration: user.registration,
			attached: !!(user.attachedlocal && user.attachedlocal.CentralAuth),
			locked: !!(query.globaluserinfo && query.globaluserinfo.locked),
			blocks: (query.blocks || []).filter((b) => b.user), // (an autoblock does not tell its address)
			globalBlocks: query.globalblocks || [],
			changesGroups: this.can('userrights') || [].concat(groups.add || [], groups.remove || [],
				isMe ? (groups['add-self'] || []).concat(groups['remove-self'] || []) : []).length > 0
		};
		this.drawHeading();
		this.drawFacts();
		this.drawLinks();
		this.drawStatus();
		this.newButton.hidden = !isMe;
		if (this.filter.hidden && !this.can('deletedhistory')) this.setFilter({ hidden: false });
		else this.drawChecks();
		this.entries.forEach((e) => this.drawTop(e));
	}

	drawFacts() {
		const { exists, editcount, registration } = this.about;
		const facts = [];
		if (exists && typeof editcount === 'number') facts.push('편집 ' + editcount.toLocaleString('ko-KR') + '회');
		if (exists && registration) facts.push(WV.historyText.day(registration).text + ' 가입');
		this.factsEl.textContent = facts.join(' · ');
	}

	drawLinks() {
		const { about } = this;
		const table = WV.special.loaded[this.wiki];
		const links = WV.contribsFilter.links({
			name: this.name, kind: this.kind, userPage: this.names.user + ':' + this.name,
			exists: about.exists, attached: about.attached, changesGroups: about.changesGroups, loggedIn: !!this.me,
			blocked: about.blocks.some((b) => this.isBlockOf(b.user)),
			can: (right) => this.can(right),
			has: (page) => !!(table && table.local[page])
		});
		this.linksEl.hidden = !links.length;
		this.linksEl.replaceChildren(...links.map((l) => this.userLink(l)));
	}

	/** Is this target the very user or range of the tab (not a range around it)? */
	isBlockOf(target) {
		const plain = (text) => String(mw.util.sanitizeIP ? mw.util.sanitizeIP(text) || text : text).toUpperCase();
		return this.kind === 'user' || this.kind === 'temp' ? target === this.name : plain(target) === plain(this.name);
	}

	userLink(l) {
		let a;
		if (l.key === 'talk') {
			a = this.toPage(l.label, this.names.talk + ':' + this.name);
		} else if (l.key === 'globalblocklog') {
			a = WV.h('a', { href: 'https://meta.wikimedia.org/wiki/Special:Log?' + new URLSearchParams({ type: 'gblblock', page: this.name }) }, l.label);
		} else {
			a = this.special(l.label, l.page, l.sub, l.query);
		}
		// Of other wikis only the lists drawn from the API can be shown in a tab
		const out = l.out || (l.page && !WV.wiki.isHome(this.wiki) && !WV.specialLists.defs[l.page]);
		if (l.title) a.title = l.title;
		if (out) {
			a.target = '_blank';
			a.rel = 'noopener';
			a.title = (l.title ? l.title + ' ' : '') + '(새 브라우저 탭)';
			delete a.dataset.wv2Uri;
			a.append(WV.icon('openOut'));
			a.addEventListener('click', (e) => e.stopPropagation()); // or WV.special.onLinkClick would make it a tab
		}
		return a;
	}

	/** No such account, a lock, blocks: what the wiki's page warns of */
	drawStatus() {
		const { exists, locked, blocks, globalBlocks } = this.about;
		const date = (iso) => (/^inf/.test(iso || '') ? '무기한' : WV.historyText.day(iso).text + '까지');
		const line = (title, b, reason) => WV.h('p', null, WV.h('strong', null, title), ' ' + WV.historyText.day(b.timestamp).text + '부터 ' + date(b.expiry),
			b.by ? [' · 차단한 사용자: ', b.by] : null, reason ? [' · 사유: ', reason] : null);
		const target = (name, what) => (this.isBlockOf(name) ? what : '이 IP 주소가 든 대역 ' + name + '이(가) ' + what);
		const html = (source) => {
			const span = WV.h('span');
			span.innerHTML = source; // HTML from the wiki
			WV.wikiHtml.absolutize(span, 'https://' + WV.wiki.host(this.wiki));
			return span;
		};
		this.statusEl.replaceChildren(...[
			!exists && WV.h('p', null, '"' + this.name + '" 사용자 계정은 등록되어 있지 않습니다.'),
			locked && WV.h('p', null, WV.h('strong', null, '전역 잠긴 계정'), ' 모든 위키에서 로그인할 수 없습니다.'),
			...blocks.map((b) => line(target(b.user, b.partial ? '일부 문서나 이름공간에서 차단됨' : '차단됨'), b, b.parsedreason && html(b.parsedreason))),
			...globalBlocks.map((b) => line(target(b.target, '전역 차단됨'), b, WV.recentChanges.cleanComment(b.reason || '')))
		].filter(Boolean));
	}

	// --- 새 기여 ---

	newMenu() {
		const entries = [{ label: '새 문서 만들기', icon: 'newPage', run: () => this.newPage() }];
		if (WV.wiki.isHome(this.wiki)) {
			entries.push({ label: '번역할 문서 고르기', icon: 'translate', run: () => WV.tabs.open(WV.WELCOME_URI) });
		}
		const upload = 'https://commons.wikimedia.org/wiki/Special:UploadWizard';
		entries.push({ label: '파일 올리기 (위키미디어 공용 ↗)', icon: 'image', href: upload, run: () => WV.openExternal(upload) });
		WV.popupMenu.toggle(this.newButton, entries, { align: 'right' });
	}

	async newPage() {
		const title = await WV.dialog.prompt('새로 쓸 문서의 제목을 입력해 주세요.', { title: '새 문서 만들기', okLabel: '만들기' });
		if (!title) return;
		const page = await WV.searchbox.creatable(this.wiki, title);
		if (page) WV.searchbox.createPage(this.wiki, page.title, page.canCreate);
		else WV.notify('"' + title + '" 문서는 이미 있거나, 문서 제목으로 쓸 수 없는 이름입니다.');
	}

	// --- Loading ---

	/** The list anew, or more of it. A later load makes an earlier one void. */
	async load(reset) {
		const F = WV.contribsFilter;
		const token = ++this.token;
		const { limit, oldest } = this.filter;
		const sifts = F.sifts(this.filter);
		this.infoEl.replaceChildren(WV.loading.bar());
		this.newerButton.disabled = this.olderButton.disabled = true;
		let found = reset ? [] : this.spare;
		let next = reset ? {} : this.next;
		let scanned = 0;
		try {
			await Promise.all([this.loadSpaces(), this.loadNames()]);
			if (token !== this.token) return;
			this.spaceButton.firstChild.textContent = F.spacesText(this.filter, (id) => this.spaceName(id));
			const params = F.params(this.filter, this.namespaces.map((n) => n.id));
			if (!params) next = null;
			for (let i = 0; next && found.length < limit && i < WV.CONST.CHANGES_TAB.ROUNDS; i++) {
				const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
					action: 'query',
					ucprop: 'ids|title|timestamp|parsedcomment|size|sizediff|flags|tags' + (WV.changesFilter.THRESHOLDS[this.wiki] ? '|oresscores' : ''),
					uclimit: sifts ? 500 : limit,
					formatversion: 2
				}, this.kind === 'range' ? { uciprange: this.name } : { ucuser: this.name }, params, next)));
				if (token !== this.token) return;
				const list = (res.query && res.query.usercontribs) || [];
				scanned += list.length;
				found = found.concat(list.filter((c) => F.matches(c, this.filter)));
				next = res.continue || null;
			}
		} catch (e) {
			if (token !== this.token) return;
			console.warn('WikiVault v2: contributions not loaded', this.wiki, this.name, e);
			this.infoEl.textContent = '불러오지 못했습니다. (' + ((e && e.message) || e) + ')';
			if (reset) {
				this.entries = [];
				this.next = null;
				this.spare = [];
				this.layout();
				this.newerButton.hidden = this.olderButton.hidden = true;
			}
			this.newerButton.disabled = this.olderButton.disabled = false;
			return;
		}
		this.next = next;
		this.spare = found.slice(limit);
		const fresh = found.slice(0, limit).map((c) => this.entry(c));
		const mark = !reset && this.entries[0] && this.entries[0].el;
		const before = mark ? mark.getBoundingClientRect().top : 0;
		this.entries = (reset ? [] : this.entries).concat(fresh).sort((a, b) => F.newestFirst(a.rev, b.rev));
		const more = !!this.next || this.spare.length > 0;
		this.newerButton.hidden = !(more && oldest);
		this.olderButton.hidden = !(more && !oldest);
		this.newerButton.disabled = this.olderButton.disabled = false;
		this.infoEl.textContent = this.outcome(fresh.length, scanned, sifts);
		this.layout();
		if (reset) this.scroller.scrollTop = oldest ? this.scroller.scrollHeight : 0;
		else if (mark) this.scroller.scrollTop += mark.getBoundingClientRect().top - before;
	}

	/** The line over the list: when there is nothing, or a search among many edits ended early */
	outcome(count, scanned, sifts) {
		if (this.next && sifts && count < this.filter.limit) {
			return '기여 ' + scanned.toLocaleString('ko-KR') + '건을 살펴 조건에 맞는 ' + count + '건을 찾았습니다. "' +
				(this.filter.oldest ? '더 최근' : '더 이전') + ' 기여 보기"로 이어서 찾습니다.';
		}
		if (this.entries.length) return '';
		return this.clearButton.hidden ? '기여가 없습니다.' : '조건에 맞는 기여가 없습니다.';
	}

	/** After an edit made from here: it is on top of that page now, and maybe of this list */
	edited(entry) {
		if (this.me && this.me === this.name) return this.load(true);
		this.entries.filter((e) => e.rev.pageid === entry.rev.pageid && e.rev.top).forEach((e) => {
			e.rev.top = false;
			this.drawTop(e);
		});
		return null;
	}

	// --- Rows ---

	layout() {
		const nodes = [];
		let list = null;
		let last = null;
		this.entries.forEach((e) => {
			const day = WV.historyText.day(e.rev.timestamp).text;
			if (day !== last) {
				last = day;
				list = WV.h('ul');
				nodes.push(this.dayHeading(e.rev.timestamp), list);
			}
			list.append(e.el);
		});
		this.rowsEl.replaceChildren(...nodes);
	}

	entry(edit) {
		const rev = Object.assign({}, edit, { type: edit.new ? 'new' : 'edit' });
		const e = { rev, tagsEl: WV.h('span', { class: 'wv2-hist-tags' }), topEl: WV.h('span', { class: 'wv2-uc-top' }) };
		const range = this.kind === 'range';
		const comment = this.comment(rev);
		e.toggle = WV.h('button', { type: 'button', class: 'wv2-hist-toggle', onclick: () => this.toggleDetails(e) }, WV.icon('chevron'));
		e.el = WV.h('li', { class: 'wv2-rc-row wv2-uc-row' + (range ? ' wv2-uc-range' : '') },
			e.toggle,
			WV.h('span', { class: 'wv2-hist-links' },
				rev.parentid ? this.diff(rev.revid, rev.parentid, '차이') : WV.h('span', { class: 'wv2-sp-muted' }, '차이'), this.historyLink(rev.title)),
			this.revisionTime(rev),
			WV.h('span', { class: 'wv2-rc-title' }, this.flags([edit.new && ['새', '새 문서'], rev.minor && ['잔', '사소한 편집']]), this.titleLink(rev.title), e.topEl),
			WV.h('span', { class: 'wv2-hist-delta' }, this.size(rev.sizediff)),
			range ? WV.h('span', { class: 'wv2-hist-user' }, WV.icon('user'), this.userName(rev), this.talkLink(rev)) : null,
			WV.h('div', { class: 'wv2-hist-text' },
				comment ? WV.h('span', { class: 'wv2-hist-about', title: comment.textContent }, comment) : null, e.tagsEl));
		this.drawTop(e);
		this.drawTags(e);
		this.showToggle(e);
		return e;
	}

	revisionTime(rev) {
		const time = this.timeEl(rev.timestamp);
		const link = this.special(time.textContent, 'PermanentLink', String(rev.revid));
		link.className = 'wv2-hist-time' + (rev.texthidden ? ' wv2-hist-hidden' : '');
		link.title = time.title + (rev.texthidden ? ' (숨겨진 판)' : ', 이 판 보기');
		return link;
	}

	/** 최신, and 되돌리기 for those who may; drawn again once the rights are known */
	drawTop(e) {
		const { rev } = e;
		const may = rev.top && rev.parentid && rev.user && !rev.userhidden && this.can('rollback');
		e.topEl.replaceChildren(
			rev.top ? WV.h('span', { class: 'wv2-uc-latest', title: '지금 이 문서의 최신판입니다' }, '최신') : '',
			may ? this.action('되돌리기', rev.user + '의 잇따른 편집을 모두 되돌리기', () => {
				const actions = new WV.ChangeActions(this, e);
				actions.rights = this.rights;
				actions.me = this.me;
				actions.anon = !this.me;
				WV.historyActions.rollback(actions, rev);
			}) : '');
	}

	info(e) {
		const { rev } = e;
		const comment = this.comment(rev);
		e.allTagsEl = WV.h('p', { class: 'wv2-hist-alltags' });
		return WV.h('div', { class: 'wv2-hist-info' },
			WV.h('p', null, this.titleLink(rev.title), typeof rev.size === 'number' ? ' · ' + rev.size.toLocaleString('ko-KR') + '바이트' : ''),
			this.kind === 'range' ? WV.h('p', { class: 'wv2-hist-who' }, WV.icon('user'), this.userName(rev, true), this.talkLink(rev)) : null,
			comment ? WV.h('p', null, comment) : null,
			this.guesses(rev),
			e.allTagsEl);
	}
};
