// Explorer (design §6), in the left sidebar; its title folds it in a wide window.
//   Space: 위키 / 로컬 / 클라우드
//   In every space a page comes before its subpages: a page with a folder of the same
//   name is one row that opens the page, with a folder button on the right (→ key) that
//   goes into the folder; there the page itself is the first row, in bold. Only a folder
//   without such a page has the folder icon on the left and is entered by its name.
//   Local and cloud spaces (27-file-spaces.js): the real folders and files, no
//   '.wiki' shown ('A.wiki' + 'A/' are such a page with a folder); folders first.
//   Other files of a local folder are listed but cannot be opened. 새 문서 / 새 폴더 create in the folder shown; the search
//   box filters that folder. Before listing: connect a folder / allow access again
//   (local), log in to WikiVault (cloud).
//   Wiki space: wiki, namespace (a select; siteinfo, per wiki), redirects on/off,
//   shortcuts to 사용자:{me}/연습장, 사용자:{me}/WikiVault (logged in) and kowiki's 초안
//   namespace, prefix search,
//   pages of 50/100/200 with previous/next (continuation tokens kept on a stack;
//   no page numbers to jump to, no total count).
//   Subpages are folders to go into, as in the file spaces, split where the terminal
//   splits them (25-title-path.js: 사용자:A/B is, the article AC/DC is not). The path
//   above the list goes back up. The search box looks in the folder shown; a '/' typed in
//   it goes into that folder.
//   Searching with 넘겨주기 포함 off: when the text is exactly a redirect's title (case
//   aside), its target comes first ("컬러 — Color에서 넘어옴"), then the pages starting
//   with the text as before. Redirects that only start with the text are not listed.
//   Each page shows on the right in how many other languages it exists (the number of
//   Wikipedia's 언어 button), and outside kowiki whether kowiki has it ("ko"; struck
//   through when it does not; a click opens the Korean page). Pages kowiki lacks also
//   get the translation priority of the 번역 제안 as bars (3 high / 2 mid / 1 low:
//   en, ja, zh all there / two of them / fewer; priority()).
//   Click or Enter: own tab, in read mode; ↑/↓: preview tab (debounced); →: into the
//   folder; ← or Backspace: the folder above.
//   Right click (the menu key, a long press on Android) on a page: 읽기, 원본 편집, and in
//   the wiki space 시각 편집, 번역 (greyed where the wiki has none), 역사, 가리키는 문서.
//   Rows that are no page (folders only, other files, "X 문서 만들기") have no menu.
//   Searched name with no page (wiki: the exact title, redirects count as pages) or no
//   file (local, cloud: the name, case aside) of its own yet: a first row "X 문서 만들기"
//   opens it as a new page (wiki: source mode, WV.searchbox.createPage; greyed without
//   the right to create it), above a separator. When that name has a folder (subpages
//   without the page itself), the folder comes above that row.
// Defaults: kowiki, (일반), redirects left out. The last choice is kept per browser.

WV.explorer = {
	STORAGE_KEY: 'wikivault2_explorer',
	PAGE_SIZES: [50, 100, 200],
	PREVIEW_DELAY_MS: 250,
	SEARCH_DELAY_MS: 300,

	state: null,
	element: null,
	loadToken: 0,
	items: [],          // [{ kind: 'folder'|'both'|'page'|'other'|'create', dir?, path?, title?, uri?, redirect?, self?, el }]
	                    // both: a page with a folder; self: the page of the folder shown
	selected: -1,

	/** The section of the sidebar: its title and its body, two elements above 개요 (63-outline.js) */
	createSection() {
		this.collapsed = !!WV.storage.get(WV.CONST.STORAGE_KEYS.EXPLORER_COLLAPSED, false);
		this.header = WV.h('button', {
			type: 'button',
			class: 'wv2-sidebar-header wv2-outline-header wv2-explorer-header',
			onclick: () => this.setCollapsed(!this.collapsed)
		}, WV.icon('chevron', 'wv2-outline-chevron'), WV.h('span', null, '탐색기'));
		this.body = WV.h('div', { class: 'wv2-sidebar-body' }, this.create());
		return [this.header, this.body];
	},

	setCollapsed(collapsed) {
		this.collapsed = collapsed;
		WV.storage.set(WV.CONST.STORAGE_KEYS.EXPLORER_COLLAPSED, collapsed);
		this.applyCollapsed();
	},

	/** Also called when the window gets narrow or wide (WV.app.applySidebar): a drawer is never folded */
	applyCollapsed() {
		const narrow = WV.narrow.drawers();
		const folded = this.collapsed && !narrow;
		this.header.classList.toggle('wv2-collapsed', folded);
		this.header.setAttribute('aria-expanded', String(!folded));
		this.header.title = narrow ? '' : folded ? '탐색기 펼치기' : '탐색기 접기';
		this.header.disabled = narrow; // there it is only a title
		this.body.hidden = folded;
		WV.outlinePanel.setFill(folded);
	},

	create() {
		const saved = WV.storage.get(this.STORAGE_KEY, {}) || {};
		const savedPaths = saved.filePaths || {};
		this.state = {
			space: ['wiki', 'local', 'cloud'].includes(saved.space) ? saved.space : 'wiki',
			filePaths: {   // folder shown in each file space
				local: typeof savedPaths.local === 'string' ? savedPaths.local : '/',
				cloud: typeof savedPaths.cloud === 'string' ? savedPaths.cloud : '/'
			},
			filter: '',    // file spaces: name filter of the folder shown
			wiki: WV.wiki.exists(saved.wiki) ? saved.wiki : WV.CONST.HOME_WIKI,
			ns: Number.isInteger(saved.ns) ? saved.ns : 0,
			dir: Array.isArray(saved.dir) && saved.dir.every((x) => x && typeof x === 'string') ? saved.dir : [], // folder shown in the namespace
			redirects: !!saved.redirects,
			pageSize: this.PAGE_SIZES.includes(saved.pageSize) ? saved.pageSize : this.PAGE_SIZES[0],
			prefix: '',
			stack: [],     // continuation of the pages before the current one (first page: null)
			current: null, // continuation the current page was loaded with
			next: null
		};

		const spaceButton = (id, label, title) => WV.h('button', {
			type: 'button',
			class: 'wv2-seg-button',
			title,
			'aria-pressed': 'false',
			onclick: () => this.setSpace(id)
		}, label);
		this.spaceButtons = {
			wiki: spaceButton('wiki', '위키', '위키백과 문서'),
			local: spaceButton('local', '로컬', '내 컴퓨터의 폴더 하나'),
			cloud: spaceButton('cloud', '클라우드', 'WikiVault 서버의 내 비공개 폴더')
		};

		// kowiki, enwiki, zhwiki, jawiki, the recently used ones, and 다른 위키… (21-wiki-list.js)
		this.wikiSelect = WV.h('select', { class: 'wv2-input', 'aria-label': '위키' });
		this.fillWikiSelect = WV.wikiList.bindSelect(this.wikiSelect, () => this.state.wiki, (wiki) => this.setWiki(wiki));
		this.nsSelect = WV.h('select', {
			class: 'wv2-input',
			'aria-label': '이름공간',
			title: '이름공간',
			disabled: true, // until the namespaces are known (fillNsSelect)
			onchange: () => this.goTo(Number(this.nsSelect.value))
		});
		this.redirectBox = WV.h('input', {
			type: 'checkbox',
			checked: this.state.redirects,
			onchange: () => {
				this.state.redirects = this.redirectBox.checked;
				this.save();
				this.reload();
			}
		});
		this.upButton = WV.h('button', {
			type: 'button',
			class: 'wv2-icon-button',
			title: '상위 폴더로',
			'aria-label': '상위 폴더',
			onclick: () => this.goUp()
		}, '↑');
		this.pathEl = WV.h('span', { class: 'wv2-explorer-path' });
		this.searchInput = WV.h('input', {
			type: 'search',
			class: 'wv2-input wv2-explorer-search',
			placeholder: '제목 앞부분으로 찾기',
			'aria-label': '제목 앞부분으로 찾기',
			oninput: () => {
				clearTimeout(this.searchTimer);
				this.searchTimer = setTimeout(() => this.applySearch(), this.state.space === 'wiki' ? this.SEARCH_DELAY_MS : 0);
			},
			onkeydown: (e) => {
				if (e.key === 'Enter') {
					clearTimeout(this.searchTimer);
					this.applySearch();
				} else if (e.key === 'ArrowDown') {
					e.preventDefault();
					this.listEl.focus();
					this.select(Math.max(0, this.selected));
				}
			}
		});
		this.listEl = WV.h('div', {
			class: 'wv2-explorer-list',
			role: 'listbox',
			tabindex: '0',
			'aria-label': '문서 목록',
			onkeydown: (e) => this.onListKey(e),
			oncontextmenu: (e) => this.onListMenu(e)
		});
		this.prevButton = WV.h('button', { type: 'button', class: 'wv2-icon-button', title: '이전', 'aria-label': '이전', onclick: () => this.prevPage() }, '◀');
		this.nextButton = WV.h('button', { type: 'button', class: 'wv2-icon-button', title: '다음', 'aria-label': '다음', onclick: () => this.nextPage() }, '▶');
		this.pageLabel = WV.h('span', { class: 'wv2-explorer-page' });
		this.sizeSelect = WV.h('select', {
			class: 'wv2-input',
			'aria-label': '한 번에 보일 개수',
			onchange: () => {
				this.state.pageSize = Number(this.sizeSelect.value);
				this.save();
				this.reload();
			}
		}, this.PAGE_SIZES.map((n) => WV.h('option', { value: n, selected: n === this.state.pageSize }, n + '개')));
		this.pager = WV.h('div', { class: 'wv2-explorer-pager' }, this.prevButton, this.pageLabel, this.nextButton, this.sizeSelect);

		this.shortcutsEl = WV.h('div', { class: 'wv2-explorer-shortcuts' });
		const me = mw.config.get('wgUserName');
		const shortcut = (label, title, ns, dir) => WV.h('button', {
			type: 'button',
			class: 'wv2-link-button',
			title,
			onclick: () => this.goTo(ns, dir, '', WV.CONST.HOME_WIKI)
		}, label);
		const mine = (label, name) => shortcut(label, '사용자:' + me + '/' + name + ' 및 그 하위 문서', 2, [me, name]);
		this.shortcutsEl.append('바로가기: ');
		if (me) this.shortcutsEl.append(mine('내 연습장', '연습장'), ' · ', mine('내 WikiVault', 'WikiVault'), ' · ');
		this.shortcutsEl.append(shortcut('초안', '한국어 위키백과의 초안 이름공간', 118, []));

		this.wikiRow = WV.h('div', { class: 'wv2-explorer-row' }, this.wikiSelect, this.nsSelect);
		this.redirectRow = WV.h('div', { class: 'wv2-explorer-row' },
			WV.h('label', { class: 'wv2-check' }, this.redirectBox, '넘겨주기 포함'));
		this.fileBar = WV.h('div', { class: 'wv2-explorer-filebar', hidden: true });

		this.element = WV.h('div', { class: 'wv2-explorer' },
			WV.h('div', { class: 'wv2-seg', role: 'group', 'aria-label': '스페이스' },
				this.spaceButtons.wiki, this.spaceButtons.local, this.spaceButtons.cloud),
			this.wikiRow,
			this.redirectRow,
			this.shortcutsEl,
			this.fileBar,
			WV.h('div', { class: 'wv2-explorer-row wv2-explorer-pathbar' }, this.upButton, this.pathEl),
			this.searchInput,
			this.listEl,
			this.pager
		);
		this.applySpace();
		return this.element;
	},

	start() {
		// A file saved, a folder made, access granted or a login: show it
		WV.events.on('space', (scheme) => {
			if (scheme !== this.state.space) return;
			clearTimeout(this.spaceTimer);
			this.spaceTimer = setTimeout(() => this.load(), 100);
		});
		this.reload();
	},

	save() {
		const s = this.state;
		WV.storage.set(this.STORAGE_KEY, {
			space: s.space, filePaths: s.filePaths, wiki: s.wiki, ns: s.ns, dir: s.dir, redirects: s.redirects, pageSize: s.pageSize
		});
	},

	// --- Spaces ---

	setSpace(space) {
		if (space === this.state.space) return;
		this.state.space = space;
		this.state.filter = '';
		this.state.prefix = '';
		this.searchInput.value = '';
		this.applySpace();
		this.save();
		this.reload();
	},

	applySpace() {
		const space = this.state.space;
		Object.keys(this.spaceButtons).forEach((id) => {
			this.spaceButtons[id].classList.toggle('wv2-selected', id === space);
			this.spaceButtons[id].setAttribute('aria-pressed', String(id === space));
		});
		const wiki = space === 'wiki';
		this.wikiRow.hidden = !wiki;
		this.redirectRow.hidden = !wiki;
		this.shortcutsEl.hidden = !wiki;
		this.fileBar.hidden = wiki;
		this.pager.hidden = !wiki;
		this.searchInput.placeholder = wiki ? '제목 앞부분으로 찾기' : '이 폴더에서 이름으로 찾기';
		this.searchInput.setAttribute('aria-label', this.searchInput.placeholder);
	},

	fileSpace() {
		return WV.spaces[this.state.space]();
	},

	goUp() {
		if (this.state.space === 'wiki') {
			if (this.state.dir.length) this.goTo(this.state.ns, this.state.dir.slice(0, -1));
			return;
		}
		const segments = WV.FileSpace.segments(this.state.filePaths[this.state.space]);
		if (!segments.length) return;
		segments.pop();
		this.openFolder(WV.FileSpace.join(segments));
	},

	openFolder(path) {
		this.state.filePaths[this.state.space] = WV.uri.normalizePath(path);
		this.state.filter = '';
		this.searchInput.value = '';
		this.save();
		this.load();
	},

	async loadFiles(token) {
		const s = this.state;
		const scheme = s.space;
		const space = this.fileSpace();
		this.upButton.disabled = true;
		this.pathEl.textContent = '[' + scheme + ']';
		this.pathEl.title = '';
		this.fileBar.replaceChildren();
		let status;
		try {
			status = await space.status();
		} catch (e) {
			status = { state: 'error', error: e };
		}
		if (token !== this.loadToken) return;
		if (status.state !== 'granted') {
			this.showGate(scheme, status);
			return;
		}
		this.searchInput.hidden = false;
		const path = s.filePaths[scheme] || '/';
		let result;
		let self;
		try {
			[result, self] = await Promise.all([space.list(path), this.filePageOf(space, path)]);
		} catch (e) {
			if (token !== this.loadToken) return;
			if (e.code === 'notfound' && path !== '/') {
				s.filePaths[scheme] = '/';
				this.save();
				this.load();
				return;
			}
			if (['needpermission', 'noroot', 'auth_required'].includes(e.code)) {
				this.showGate(scheme, await space.status().catch(() => ({ state: 'error', error: e })));
				return;
			}
			console.warn('WikiVault v2: listing failed', scheme, path, e);
			this.setStatus('목록을 불러오지 못했습니다. (' + ((e && e.message) || e) + ')');
			return;
		}
		if (token !== this.loadToken) return;
		const segments = WV.FileSpace.segments(path);
		this.upButton.disabled = !segments.length;
		this.pathEl.textContent = '[' + scheme + '] /' + segments.map((x) => WV.titlePath.displayName(x)).join('/');
		this.pathEl.title = scheme === 'local' ? '연결한 폴더: ' + status.name : '';
		this.renderFileBar(scheme, status, result);
		this.listing = { scheme, path, entries: result.entries, self };
		this.showFileItems();
	},

	/** URI of the page file beside a folder ('/A/B' -> '/A/B.wiki'), or null when there is none */
	async filePageOf(space, path) {
		const segments = WV.FileSpace.segments(path);
		if (!segments.length) return null;
		const name = segments.pop() + WV.titlePath.EXT;
		try {
			const { entries } = await space.list(WV.FileSpace.join(segments));
			return entries.some((e) => e.kind === 'file' && e.name === name)
				? WV.uri[space.scheme](WV.FileSpace.join(segments.concat(name))) : null;
		} catch (e) {
			return null; // the listing of the folder itself reports what is wrong
		}
	},

	showFileItems() {
		const { scheme, path, entries, self } = this.listing;
		const EXT = WV.titlePath.EXT;
		const filter = this.state.filter.toLowerCase();
		const dir = WV.FileSpace.segments(path);
		const names = new Set(entries.map((e) => e.kind + ':' + e.name));
		const items = [];
		entries.forEach((e) => {
			const label = e.kind === 'file' && !e.page ? e.name : WV.titlePath.displayName(e.name);
			if (filter && !label.toLowerCase().includes(filter)) return;
			const itemPath = WV.FileSpace.join(dir.concat(e.name));
			if (e.kind === 'folder') {
				if (names.has('file:' + e.name + EXT)) return; // shown with its page
				items.push({ kind: 'folder', path: itemPath, label });
			} else if (e.page) {
				const withFolder = names.has('folder:' + e.name.slice(0, -EXT.length));
				items.push({
					kind: withFolder ? 'both' : 'page',
					path: withFolder ? itemPath.slice(0, -EXT.length) : itemPath, // both: the folder's
					label,
					uri: WV.uri[scheme](itemPath)
				});
			} else {
				items.push({ kind: 'other', path: itemPath, label });
			}
		});
		const found = items.length;
		const name = this.state.filter;
		if (name && !items.some((it) => (it.kind === 'page' || it.kind === 'both') && it.label.toLowerCase() === filter)) {
			let valid = true;
			try {
				WV.FileSpace.segmentFor(name, 'file');
			} catch (e) {
				valid = false; // not a possible file name: no row
			}
			if (valid) this.addCreateItem(items, { name, label: name, canCreate: true });
		}
		if (self && !filter) items.unshift({ kind: 'page', self: true, uri: self, label: WV.titlePath.displayName(dir[dir.length - 1]) });
		this.setItems(items);
		if (!found) {
			this.showNote(filter ? '"' + this.state.filter + '" 항목이 들어간 이름이 없습니다.' : '빈 폴더입니다. "새 문서"로 문서를 만들 수 있습니다.');
		}
	},

	/**
	 * The "X 문서 만들기" row first (above a separator when other rows follow), or
	 * second: below the folder X, when only its subpages exist
	 */
	addCreateItem(items, create) {
		const name = create.label.toLowerCase();
		const at = items.findIndex((it) => it.kind === 'folder' && it.label.toLowerCase() === name);
		const top = at === -1 ? [] : items.splice(at, 1);
		if (top.length && top[0].sepBefore) { // it began a group: the next row does now
			top[0].sepBefore = false;
			if (items[at]) items[at].sepBefore = true;
		}
		if (items.length) items[0].sepBefore = true;
		items.unshift(...top, Object.assign({ kind: 'create' }, create));
	},

	/** A message in the list: alone, or under the rows shown (the "X 문서 만들기" row) */
	showNote(text) {
		if (!this.items.length) this.setStatus(text);
		else this.listEl.append(WV.h('div', { class: 'wv2-explorer-status' }, text));
	},

	renderFileBar(scheme, status, result) {
		const button = (label, title, onclick) => WV.h('button', { type: 'button', class: 'wv2-link-button', title, onclick }, label);
		const parts = [
			button('새 문서', '이 폴더에 새 문서(.wiki)를 만듭니다', () => this.newFile()),
			' · ',
			button('새 폴더', '이 폴더 안에 폴더를 만듭니다', () => this.newFolder())
		];
		if (scheme === 'local') {
			parts.push(' · ', button('다른 폴더', '다른 폴더를 연결합니다', () => this.connectLocal()),
				' · ', button('연결 해제', '이 브라우저에서 폴더 연결을 끊습니다 (파일은 그대로 남습니다)', () => this.disconnectLocal()));
		}
		const info = scheme === 'local'
			? WV.h('div', { class: 'wv2-explorer-spaceinfo', title: '연결한 폴더' }, WV.icon('explorer'), ' ', status.name)
			: result.usage
				? WV.h('div', { class: 'wv2-explorer-spaceinfo' }, '사용량 ' + this.formatBytes(result.usage.bytes) + ' / ' +
					this.formatBytes(result.usage.limits.totalBytes) + ' · 항목 ' + result.usage.entries + ' / ' + result.usage.limits.entries)
				: null;
		this.fileBar.replaceChildren(info || '', WV.h('div', null, parts));
	},

	formatBytes(n) {
		if (n < 1024) return n + 'B';
		if (n < 1024 * 1024) return (n / 1024).toFixed(1) + 'KB';
		return (n / 1024 / 1024).toFixed(1) + 'MB';
	},

	/** What to do before a file space can be listed: connect, allow, log in */
	showGate(scheme, status) {
		this.items = [];
		this.selected = -1;
		this.searchInput.hidden = true;
		const action = (label, onclick, primary) => WV.h('button', {
			type: 'button',
			class: 'wv2-button' + (primary ? ' wv2-button-primary' : ''),
			onclick
		}, label);
		let message;
		const actions = [];
		if (scheme === 'local') {
			if (status.state === 'unsupported') {
				message = '로컬 스페이스는 폴더 연결(showDirectoryPicker)을 지원하는 브라우저에서만 쓸 수 있습니다. 크롬이나 엣지를 권장합니다.';
			} else if (status.state === 'none') {
				message = '내 컴퓨터의 폴더 하나를 연결합니다. 문서는 그 폴더에 .wiki 파일로 저장됩니다. 연결은 이 브라우저에만 기억됩니다.';
				actions.push(action('폴더 연결', () => this.connectLocal(), true));
			} else if (status.state === 'prompt') {
				message = '로컬 폴더 "' + status.name + '"에 접근하려면 권한을 다시 허용해 주세요. 브라우저가 세션마다 한 번씩 묻습니다.';
				actions.push(action('권한 허용', () => this.allowLocal(), true),
					action('다른 폴더 연결', () => this.connectLocal()),
					action('연결 해제', () => this.disconnectLocal()));
			}
		} else if (status.state === 'login') {
			if (mw.config.get('wgUserName')) {
				message = '클라우드 스페이스는 WikiVault 서버에 있는 나만 볼 수 있는 폴더입니다. 위키백과 계정으로 WikiVault에 로그인해 주세요.';
				actions.push(action('로그인', () => this.loginCloud(), true));
			} else {
				message = '클라우드 스페이스를 쓰려면 먼저 위키백과에 로그인해야 합니다.';
			}
		}
		if (status.state === 'error') {
			message = '스페이스를 열지 못했습니다. (' + ((status.error && status.error.message) || status.error) + ')';
		}
		this.listEl.replaceChildren(WV.h('div', { class: 'wv2-explorer-gate' },
			WV.h('p', null, message || ''), actions.length ? WV.h('div', { class: 'wv2-explorer-gate-actions' }, actions) : null));
	},

	async runAction(fn) {
		try {
			await fn();
		} catch (e) {
			console.warn('WikiVault v2: explorer action failed', e);
			await WV.dialog.alert((e && e.message) || String(e), { title: '탐색기' });
		}
		this.load();
	},

	connectLocal() {
		return this.runAction(async () => {
			if (await WV.spaces.local().connect()) {
				this.state.filePaths.local = '/';
				this.save();
			}
		});
	},

	allowLocal() {
		return this.runAction(() => WV.spaces.local().allow());
	},

	async disconnectLocal() {
		const ok = await WV.dialog.confirm('이 브라우저에서 로컬 폴더 연결을 끊을까요? 폴더와 파일은 컴퓨터에 그대로 남습니다.', {
			title: '연결 해제', okLabel: '연결 해제'
		});
		if (ok) this.runAction(() => WV.spaces.local().disconnect());
	},

	loginCloud() {
		// Synchronous from the click, or the popup is blocked
		const login = WV.spaces.cloud().login();
		return this.runAction(() => login);
	},

	async newFile() {
		const name = await WV.dialog.prompt('새 문서의 이름을 입력해 주세요.', {
			title: '새 문서',
			okLabel: '만들기',
			help: '.wiki 파일로 만들어집니다. 이름 안의 "/"는 폴더가 아니라 이름의 일부입니다. 첫 저장 때 파일이 생깁니다.'
		});
		if (name !== null) this.openNewFile(name);
	},

	/** A new document of that name in the folder shown, as a tab (the file appears on the first save) */
	async openNewFile(name) {
		try {
			const segment = WV.FileSpace.segmentFor(name, 'file');
			const path = WV.FileSpace.join(WV.FileSpace.segments(this.state.filePaths[this.state.space]).concat(segment));
			WV.tabs.open(WV.uri[this.state.space](path));
		} catch (e) {
			await WV.dialog.alert(e.message, { title: '새 문서' });
		}
	},

	async newFolder() {
		const name = await WV.dialog.prompt('새 폴더의 이름을 입력해 주세요.', { title: '새 폴더', okLabel: '만들기' });
		if (name === null) return;
		this.runAction(async () => {
			const segment = WV.FileSpace.segmentFor(name, 'folder');
			await this.fileSpace().mkdir(WV.FileSpace.join(WV.FileSpace.segments(this.state.filePaths[this.state.space]).concat(segment)));
		});
	},

	/**
	 * Shows a folder (terminal "vi ."): a wiki id ('kowiki') or 'local' / 'cloud',
	 * and a terminal path (/사용자/이름/연습장).
	 */
	async reveal(spaceId, path) {
		WV.drawers.show('explorer', true);
		if (this.collapsed && !WV.narrow.drawers()) this.setCollapsed(false);
		if (WV.wiki.exists(spaceId)) {
			this.setSpace('wiki');
			const table = await WV.wiki.table(spaceId);
			const info = WV.titlePath.folderInfo(path, table);
			// The root of a wiki (its namespaces) is the select: show the articles
			const dir = info ? WV.FileSpace.segments(path).slice(1).map(WV.titlePath.decodeSegment) : [];
			this.goTo(info ? info.ns : 0, dir, '', spaceId);
		} else {
			this.setSpace(spaceId);
			this.openFolder(path);
		}
	},

	// --- Navigation ---

	setWiki(wiki) {
		this.state.wiki = wiki;
		this.goTo(0); // namespace ids differ between wikis
	},

	/** Shows a wiki folder: dir = its names under the namespace, prefix = search text in it */
	goTo(ns, dir, prefix, wiki) {
		if (wiki && wiki !== this.state.wiki) {
			this.state.wiki = wiki;
			this.fillWikiSelect();
		}
		this.state.ns = ns;
		this.state.dir = dir || [];
		this.state.prefix = prefix || '';
		this.searchInput.value = this.state.prefix;
		this.save();
		this.reload();
	},

	// A namespace prefix in the search box ("사용자:이름") switches the namespace, and a
	// '/' that splits folders there ("이름/연습") goes into the folder
	async applySearch() {
		const text = this.searchInput.value.trim();
		if (this.state.space !== 'wiki') {
			this.state.filter = text;
			if (this.listing) this.showFileItems();
			return;
		}
		let table;
		try {
			table = await WV.wiki.table(this.state.wiki);
		} catch (e) {
			table = null;
		}
		if (table && text.includes(':')) {
			const split = WV.titlePath.splitTitle(text, table);
			if (split.ns.id !== 0 || text.startsWith(':')) {
				const at = WV.titlePath.splitFolder(split.ns.id, split.rest, table);
				this.goTo(split.ns.id, at.dir, at.prefix);
				return;
			}
		}
		if (table && text.includes('/') && table.byId.has(this.state.ns)) {
			const { ns, dir } = this.state;
			const at = WV.titlePath.splitFolder(ns, dir.concat(text).join('/'), table);
			if (at.dir.length > dir.length) {
				this.goTo(ns, at.dir, at.prefix);
				return;
			}
		}
		if (text === this.state.prefix && this.items.length) return;
		this.state.prefix = text;
		this.save();
		this.reload();
	},

	reload() {
		this.state.stack = [];
		this.state.current = null;
		this.load();
	},

	nextPage() {
		if (!this.state.next) return;
		this.state.stack.push(this.state.current);
		this.state.current = this.state.next;
		this.load();
	},

	prevPage() {
		if (!this.state.stack.length) return;
		this.state.current = this.state.stack.pop();
		this.load();
	},

	// --- Loading ---

	async load() {
		const token = ++this.loadToken;
		const s = this.state;
		this.setStatus(WV.loading.TEXT);
		if (s.space !== 'wiki') {
			this.loadFiles(token);
			return;
		}
		this.updatePager(true);
		if (this.nsWiki !== s.wiki) this.nsSelect.disabled = true;
		let table;
		try {
			table = await WV.wiki.table(s.wiki);
		} catch (e) {
			if (token === this.loadToken) this.setStatus('이름공간 정보를 불러오지 못했습니다.');
			return;
		}
		if (token !== this.loadToken) return;
		if (!table.byId.has(s.ns)) {
			s.ns = 0;
			s.dir = [];
		}
		this.fillNsSelect(table);
		this.showPath(table);

		const nsName = table.byId.get(s.ns).name;
		const full = (rest) => (s.ns === 0 ? rest : nsName + ':' + rest);
		const base = s.dir.map((name) => name + '/').join('');
		// Found through redirects (first page only, when redirects are not listed themselves)
		const viaRedirects = s.prefix && !s.redirects && !s.stack.length
			? this.redirectMatches(s.wiki, s.ns, base + s.prefix).catch((e) => {
				console.warn('WikiVault v2: redirect search failed', e);
				return [];
			})
			: Promise.resolve([]);
		// The searched title itself, when no page has it yet (first page only)
		const missing = s.prefix && !s.stack.length
			? WV.searchbox.creatable(s.wiki, full(base + s.prefix))
			: Promise.resolve(null);
		let result;
		let redirected;
		let create;
		try {
			[result, redirected, create] = await Promise.all([WV.spaces.wiki(s.wiki).listFolder({
				ns: s.ns,
				dir: s.dir,
				prefix: s.prefix,
				redirects: s.redirects,
				limit: s.pageSize,
				next: s.current
			}), viaRedirects, missing]);
		} catch (e) {
			if (token !== this.loadToken) return;
			console.warn('WikiVault v2: listing failed', e);
			this.setStatus('목록을 불러오지 못했습니다. (' + String(e) + ')');
			this.updatePager(false);
			return;
		}
		if (token !== this.loadToken) return;
		// A folder without subpages (yet) whose own page is missing too: offer that page
		if (s.dir.length && !s.prefix && !s.stack.length && !result.entries.length && !result.next && !result.self) {
			create = await WV.searchbox.creatable(s.wiki, full(s.dir.join('/')));
			if (token !== this.loadToken) return;
		}
		s.next = result.next;
		// Names in the folder shown; a page elsewhere keeps its path in the namespace
		const label = (title) => [full(base), full('')].reduce((t, start) => (
			t === title && start && title.startsWith(start) ? title.slice(start.length) : t), title);
		const items = redirected.map((r) => ({ kind: 'page', title: r.title, from: r.from, label: label(r.title) }))
			.concat(result.entries.map((e) => ({
				kind: !e.folder ? 'page' : e.title ? 'both' : 'folder',
				dir: e.folder ? s.dir.concat(e.name) : null,
				title: e.title,
				uri: e.title ? WV.uri.wiki(s.wiki, e.title) : null,
				redirect: e.redirect,
				label: e.name
			})));
		if (redirected.length && result.entries.length) items[redirected.length].sepBefore = true;
		const found = items.length;
		if (create) this.addCreateItem(items, { title: create.title, label: label(create.title), canCreate: create.canCreate });
		// The folder's own page, above its subpages
		if (result.self && !s.prefix && !s.stack.length) {
			items.unshift({
				kind: 'page', self: true, title: result.self.title, redirect: result.self.redirect, label: s.dir[s.dir.length - 1]
			});
		}
		this.setItems(items);
		if (!found) {
			this.showNote(s.prefix ? '"' + s.prefix + '" 항목으로 시작하는 문서가 없습니다.'
				: s.dir.length ? '하위 문서가 없습니다.' : '문서가 없습니다.');
		}
		this.annotate(token, s.wiki, items);
		this.updatePager(false);
	},

	/** The namespaces of the wiki shown, by their folder names (일반 for articles) */
	fillNsSelect(table) {
		if (this.nsWiki !== this.state.wiki) {
			this.nsWiki = this.state.wiki;
			this.nsSelect.replaceChildren(...table.namespaces.slice().sort((a, b) => a.id - b.id)
				.map((ns) => WV.h('option', { value: ns.id }, WV.titlePath.nsFolder(ns.id, table))));
		}
		this.nsSelect.value = String(this.state.ns);
		this.nsSelect.disabled = false;
	},

	/** 사용자 / 이름 / 연습장: a click on a folder above the one shown goes there */
	showPath(table) {
		const { ns, dir } = this.state;
		const names = [WV.titlePath.nsFolder(ns, table)].concat(dir);
		this.upButton.disabled = !dir.length;
		this.pathEl.title = '[' + this.state.wiki + '] /' + names.join('/');
		this.pathEl.replaceChildren(WV.h('span', { class: 'wv2-explorer-crumbs' }, names.map((name, i) => (
			i === names.length - 1
				? WV.h('span', { class: 'wv2-explorer-crumb-current' }, name)
				: [WV.h('button', {
					type: 'button',
					class: 'wv2-link-button',
					title: name + ' 폴더로',
					onclick: () => this.goTo(ns, dir.slice(0, i))
				}, name), WV.h('span', { class: 'wv2-explorer-crumb-sep', 'aria-hidden': 'true' }, '/')]
		))));
	},

	/**
	 * The redirect whose title is exactly the text (case aside), as its target:
	 * [{ title, from: [redirects] }] (Color → [{ title: '컬러', from: ['Color'] }]).
	 * Redirects that only start with the text (컬러 CRT…) are left out.
	 */
	async redirectMatches(wiki, ns, prefix) {
		const norm = (t) => String(t).replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
		const table = await WV.wiki.table(wiki);
		const nsName = ns === 0 ? '' : table.byId.get(ns).name;
		const full = (t) => (ns === 0 || t.startsWith(nsName + ':') ? t : nsName + ':' + t);
		const wanted = norm(full(prefix));
		const result = [];
		const add = (title, from) => {
			if (norm(from) !== wanted) return;
			const known = result.find((r) => r.title === title);
			if (known) {
				if (!known.from.includes(from)) known.from.push(from);
			} else {
				result.push({ title, from: [from] });
			}
		};
		// The title itself (titles=X&redirects=1), and redirects Wikipedia's search
		// reports for it whose title differs only in case (color, COLOR → 컬러)
		const [exact, searched] = await Promise.all([
			WV.wiki.call(WV.wiki.api(wiki).get({ action: 'query', titles: full(prefix), redirects: 1, formatversion: 2 })).catch(() => null),
			WV.searchbox.complete(wiki, prefix, { ns, limit: 10 }).catch(() => [])
		]);
		((exact && exact.query && exact.query.redirects) || []).forEach((r) => add(r.to, r.from));
		searched.forEach((p) => p.from.forEach((from) => add(p.title, from)));
		return result;
	},

	// --- Languages (other Wikipedias, kowiki) ---

	// 'wiki|title' -> { count, ko: title|null, langs: { en, ja, zh }|null, linkedAt? }
	// linkedAt: noted by 인터위키 연결 (69-interwiki.js), the wiki may not know it yet
	langCache: new Map(),
	LINKED_KEEP_MS: 10 * 60 * 1000,

	/**
	 * Puts the language count (and outside kowiki the Korean page and the
	 * translation priority) on the page items, once known. Redirects count as
	 * their target. 50 titles per request.
	 */
	async annotate(token, wiki, items) {
		const pages = items.filter((it) => (it.kind === 'page' || it.kind === 'both') && it.title);
		const missing = [...new Set(pages.map((it) => it.title))].filter((t) => !this.langCache.has(wiki + '|' + t));
		for (let i = 0; i < missing.length; i += 50) {
			const batch = missing.slice(i, i + 50);
			let infos;
			try {
				infos = await this.fetchLangs(wiki, batch);
			} catch (e) {
				console.warn('WikiVault v2: language counts failed', e);
				return;
			}
			infos.forEach((info, t) => this.langCache.set(wiki + '|' + t, info));
			if (token !== this.loadToken) return;
			pages.forEach((it) => this.showLangs(it, wiki));
		}
		if (token === this.loadToken) pages.forEach((it) => this.showLangs(it, wiki));
	},

	showLangs(item, wiki) {
		const info = this.langCache.get(wiki + '|' + item.title);
		if (!info || !item.metaEl || item.metaEl.firstChild) return;
		item.metaEl.append(...this.langParts(info, wiki, item.title));
	},

	/**
	 * The language count (and outside kowiki the Korean page) of one page, as
	 * annotate finds it; null for a missing page or when the lookup fails.
	 * Shared with the page tabs' toolbar (55-wiki-page.js). fresh: asks the wiki even when
	 * it is known. An answer without a link made here a moment ago (linkedAt; also one made
	 * while the wiki was being asked) does not replace what is known.
	 * @returns {Promise<{count: number, ko: string|null, langs: Object|null}|null>}
	 */
	async langInfo(wiki, title, { fresh = false } = {}) {
		const key = wiki + '|' + title;
		if (!fresh && this.langCache.has(key)) return this.langCache.get(key);
		let infos;
		try {
			infos = await this.fetchLangs(wiki, [title]);
		} catch (e) {
			console.warn('WikiVault v2: language count failed', e);
			return this.langCache.get(key) || null;
		}
		const info = infos.get(title) || null;
		const known = this.langCache.get(key);
		if (known && known.linkedAt && Date.now() - known.linkedAt < this.LINKED_KEEP_MS &&
			(!info || !info.count || (known.ko && !info.ko))) return known;
		if (info) this.langCache.set(key, info);
		return info;
	},

	/**
	 * Language facts of up to 50 titles of one wiki: Map title -> info (missing
	 * pages left out). Outside kowiki also whether en/ja/zh have the page (one
	 * lllang request each, beside the ko one), for the translation priority; if
	 * those fail, langs is null and no priority is shown.
	 */
	async fetchLangs(wiki, titles) {
		const home = WV.wiki.isHome(wiki);
		const api = WV.wiki.api(wiki);
		const query = (prop, lang) => WV.wiki.call(api.get(Object.assign({
			action: 'query',
			titles: titles.join('|'),
			redirects: 1,
			prop,
			formatversion: 2
		}, lang ? { lllang: lang, lllimit: 'max' } : {})));
		const own = (WV.CONST.WIKIS[wiki] && WV.CONST.WIKIS[wiki].lang) || '';
		const others = home ? [] : WV.CONST.PRIORITY_LANGS.filter((l) => l !== own);
		const [main, ...extra] = await Promise.all([
			query(home ? 'langlinkscount' : 'langlinkscount|langlinks', home ? null : 'ko'),
			...others.map((l) => query('langlinks', l).catch((e) => {
				console.warn('WikiVault v2: ' + l + ' language links failed', e);
				return null;
			}))
		]);
		const mainPages = this.pagesByTitle(main, titles);
		const extraPages = extra.map((res) => res && this.pagesByTitle(res, titles));
		const linked = (p) => !!(p && p.langlinks && p.langlinks[0]);
		const result = new Map();
		titles.forEach((t) => {
			const p = mainPages[t];
			if (!p || p.missing || p.invalid) return;
			let langs = null;
			if (!home && extraPages.every(Boolean)) {
				langs = {};
				WV.CONST.PRIORITY_LANGS.forEach((l) => { langs[l] = l === own; });
				others.forEach((l, i) => { langs[l] = linked(extraPages[i][t]); });
			}
			result.set(t, {
				count: p.langlinkscount || 0,
				ko: !home && linked(p) ? p.langlinks[0].title : null,
				langs
			});
		});
		return result;
	},

	/** title as asked -> its page in a query result (normalized, redirects followed) */
	pagesByTitle(res, titles) {
		const q = (res && res.query) || {};
		const normalized = {};
		(q.normalized || []).forEach((n) => { normalized[n.from] = n.to; });
		const redirects = {};
		(q.redirects || []).forEach((r) => { redirects[r.from] = r.to; });
		const byTitle = {};
		(q.pages || []).forEach((p) => { byTitle[p.title] = p; });
		const out = {};
		titles.forEach((t) => {
			const name = normalized[t] || t;
			out[t] = byTitle[redirects[name] || name];
		});
		return out;
	},

	/**
	 * The translation priority of a page (a WV.CONST.SUGGEST_CATEGORIES entry), or
	 * null: on kowiki, when kowiki has the page, or when it is not known. Of en, ja
	 * and zh (the page's own language counts): all three → high, two → mid, else low.
	 */
	priority(info, wiki) {
		if (WV.wiki.isHome(wiki) || !info || info.ko || !info.langs) return null;
		const found = WV.CONST.PRIORITY_LANGS.filter((l) => info.langs[l]).length;
		const cats = WV.CONST.SUGGEST_CATEGORIES;
		return found >= 3 ? cats[0] : found === 2 ? cats[1] : cats[2];
	},

	/** The priority mark; outside kowiki an empty slot when there is none (rows line up) */
	priorityPart(info, wiki) {
		if (WV.wiki.isHome(wiki)) return null;
		const cat = this.priority(info, wiki);
		if (!cat) return WV.h('span', { class: 'wv2-priority wv2-empty', 'aria-hidden': 'true' });
		return WV.h('span', {
			class: 'wv2-priority ' + cat.className,
			title: '번역 ' + cat.label,
			role: 'img',
			'aria-label': '번역 ' + cat.label
		}, WV.icon(cat.icon));
	},

	/**
	 * The translation priority and the ko mark (outside kowiki) and the globe count
	 * (langCount, with the same title and options), as elements.
	 */
	langParts(info, wiki, title, options = {}) {
		const parts = [];
		if (!WV.wiki.isHome(wiki)) {
			parts.push(this.priorityPart(info, wiki));
			parts.push(info.ko
				? WV.h('button', {
					type: 'button',
					class: 'wv2-explorer-ko',
					title: '한국어 위키백과: ' + info.ko + ' (클릭해서 열기)',
					'aria-label': '한국어 위키백과에 있음: ' + info.ko,
					onclick: (e) => {
						e.stopPropagation();
						this.openRead(WV.uri.wiki(WV.CONST.HOME_WIKI, info.ko));
					}
				}, 'ko')
				: WV.h('span', { class: 'wv2-explorer-ko wv2-missing', title: '한국어 위키백과에 없음', 'aria-label': '한국어 위키백과에 없음' }, 'ko'));
		}
		parts.push(this.langCount(info, wiki, title, options));
		return parts;
	},

	/**
	 * The globe count alone (also the 번역 제안 of the welcome tab, 60-welcome.js).
	 * With a title, a non-zero count is a button listing the other languages
	 * (WV.langLinks). options.link (page tabs, 55-wiki-page.js): a zero count is a
	 * button that calls it with itself (the 인터위키 연결 popup, 69-interwiki.js).
	 */
	langCount(info, wiki, title, options = {}) {
		const linkable = !info.count && typeof options.link === 'function';
		const clickable = !!(title && info.count) || linkable;
		const count = WV.h(clickable ? 'button' : 'span', {
			type: clickable ? 'button' : null,
			class: 'wv2-explorer-langs' + (info.count ? '' : ' wv2-zero') + (clickable ? ' wv2-clickable' : ''),
			title: info.count
				? '다른 언어 위키백과 ' + info.count + '개' + (clickable ? ' (클릭해서 목록 보기)' : '')
				: '다른 언어 위키백과에 없음' + (linkable ? ' (클릭해서 인터위키 연결)' : ''),
			'aria-haspopup': clickable ? (linkable ? 'dialog' : 'menu') : null,
			onclick: clickable ? (e) => {
				e.stopPropagation();
				if (linkable) options.link(count);
				else WV.langLinks.toggle(count, wiki, title);
			} : null
		}, WV.icon('globe'), String(info.count));
		return count;
	},

	setStatus(text) {
		this.items = [];
		this.selected = -1;
		this.listEl.replaceChildren(WV.h('div', { class: 'wv2-explorer-status' }, WV.loading.status(text)));
	},

	updatePager(loading) {
		const s = this.state;
		this.pager.hidden = s.space !== 'wiki';
		this.searchInput.hidden = false;
		this.prevButton.disabled = loading || !s.stack.length;
		this.nextButton.disabled = loading || !s.next;
		this.pageLabel.textContent = (s.stack.length + 1) + '쪽';
	},

	setItems(items) {
		this.items = items;
		this.selected = -1;
		const tips = { other: '위키 문서(.wiki)가 아니어서 열 수 없습니다' };
		const rows = [];
		items.forEach((item, index) => {
			if (item.sepBefore) rows.push(WV.h('div', { class: 'wv2-explorer-sep', role: 'separator' }));
			rows.push(this.itemElement(item, index, tips));
		});
		this.listEl.replaceChildren(...rows);
		this.listEl.scrollTop = 0;
	},

	/** One row of the list (wiki pages get a slot for their languages, showLangs) */
	itemElement(item, index, tips) {
		if (item.kind === 'create') {
			item.el = WV.h('div', {
				class: 'wv2-explorer-item wv2-explorer-create' + (item.canCreate ? '' : ' wv2-disabled'),
				role: 'option',
				'aria-selected': 'false',
				'aria-disabled': item.canCreate ? null : 'true',
				title: !item.canCreate ? '이 문서를 만들 권한이 없습니다'
					: item.title ? item.title + ' (새 탭에서 원본 편집으로 엽니다)' : '이 폴더에 새 문서(.wiki)를 만듭니다',
				onclick: () => this.activateItem(index)
			}, WV.icon('newPage'), WV.h('span', { class: 'wv2-explorer-label' }, '"' + item.label + '" 문서 만들기'));
			return item.el;
		}
		const folder = item.kind === 'folder';
		const enter = item.kind === 'both' ? WV.h('button', {
			type: 'button',
			class: 'wv2-explorer-enter',
			title: '하위 문서 보기 (→)',
			'aria-label': item.label + '의 하위 문서 보기',
			onclick: (e) => {
				e.stopPropagation();
				this.enterItem(item);
			}
		}, WV.icon('explorer'), WV.icon('chevron')) : null;
		const from = item.from && item.from.length ? item.from.join(', ') + '에서 넘어옴' : null;
		item.metaEl = (item.kind === 'page' || item.kind === 'both') && item.title && this.state.space === 'wiki' ? WV.h('span', { class: 'wv2-explorer-meta' }) : null;
		item.el = WV.h('div', {
			class: 'wv2-explorer-item' + (folder ? ' wv2-folder' : '') + (item.self ? ' wv2-self' : '') + (item.redirect ? ' wv2-redirect' : '') +
				(item.kind === 'other' ? ' wv2-other' : '') + (from ? ' wv2-via-redirect' : ''),
			role: 'option',
			'aria-selected': 'false',
			title: item.title ? item.title + (item.redirect ? ' (넘겨주기)' : '') + (from ? '\n' + from : '') : tips[item.kind] || item.label,
			onclick: () => this.activateItem(index)
		},
		WV.icon(folder ? 'explorer' : 'page'),
		from
			? WV.h('span', { class: 'wv2-explorer-label wv2-explorer-label2' },
				WV.h('span', { class: 'wv2-explorer-name' }, item.label), WV.h('span', { class: 'wv2-explorer-from' }, from))
			: WV.h('span', { class: 'wv2-explorer-label' }, item.label),
		item.redirect ? WV.h('span', { class: 'wv2-explorer-tag' }, '↪') : null,
		item.metaEl,
		enter);
		return item.el;
	},

	// --- Selection ---

	// (no preview in a narrow window: its tab would close the drawer)
	select(index, preview = !WV.narrow.drawers()) {
		if (!this.items.length) return;
		index = Math.max(0, Math.min(this.items.length - 1, index));
		if (this.items[this.selected]) {
			this.items[this.selected].el.classList.remove('wv2-selected');
			this.items[this.selected].el.setAttribute('aria-selected', 'false');
		}
		this.selected = index;
		const item = this.items[index];
		item.el.classList.add('wv2-selected');
		item.el.setAttribute('aria-selected', 'true');
		item.el.scrollIntoView({ block: 'nearest' });
		if (preview && (item.kind === 'page' || item.kind === 'both')) {
			clearTimeout(this.previewTimer);
			const wiki = this.state.wiki;
			this.previewTimer = setTimeout(() => {
				if (item.title) WV.showPreview(wiki, item.title);
				else WV.showFilePreview(item.uri);
			}, this.PREVIEW_DELAY_MS);
		}
	},

	/** Goes into the folder of a row, if it has one */
	enterItem(item) {
		if (!item || (item.kind !== 'folder' && item.kind !== 'both')) return;
		clearTimeout(this.previewTimer);
		if (item.path) this.openFolder(item.path);
		else this.goTo(this.state.ns, item.dir);
	},

	// Click / double click / Enter: pages (with or without a folder) open in their own tab, in read mode
	activateItem(index) {
		const item = this.items[index];
		if (!item) return;
		if (item.kind === 'folder') {
			this.enterItem(item);
			return;
		}
		this.select(index, false);
		clearTimeout(this.previewTimer);
		if (item.kind === 'create') {
			if (item.title) WV.searchbox.createPage(this.state.wiki, item.title, item.canCreate);
			else this.openNewFile(item.name);
			return;
		}
		if (item.kind === 'other') WV.notify('"' + item.label + '" 항목은 위키 문서(.wiki)가 아니어서 열 수 없습니다.');
		else this.openRead(item.uri || WV.uri.wiki(this.state.wiki, item.title));
	},

	/** A page in its own tab, in read mode. A tab already open keeps its mode (and any unsaved edit). */
	openRead(uri) {
		const existed = !!WV.tabs.findByUri(uri);
		const tab = WV.tabs.open(uri);
		if (tab && !existed && tab.view.requestMode) tab.view.requestMode('read');
	},

	// --- Context menu ---

	/** Right click on a row; the menu key opens the menu of the selected row, under it */
	onListMenu(e) {
		let index = this.items.findIndex((it) => it.el && it.el.contains(e.target));
		let at = e;
		if (index === -1) {
			// Beside the rows: only the menu key means the selected one (button 2: the mouse)
			if (e.target !== this.listEl || e.button === 2 || e.pointerType === 'touch' || !this.items[this.selected]) return;
			index = this.selected;
			const rect = this.items[index].el.getBoundingClientRect();
			at = { clientX: rect.left + 24, clientY: rect.bottom };
		}
		const entries = this.menuEntries(this.items[index]);
		if (!entries) return;
		clearTimeout(this.previewTimer);
		this.select(index, false);
		WV.editMenu.openEntries(entries, at);
	},

	/** @returns {(Object|null)[]|null} for WV.editMenu.openEntries(); null: no menu (not a page) */
	menuEntries(item) {
		if (item.kind !== 'page' && item.kind !== 'both') return null;
		const { space, wiki, ns } = this.state;
		const uri = item.uri || WV.uri.wiki(wiki, item.title);
		const entries = [
			{ label: '읽기', run: () => this.openMode(uri, 'read') },
			{ label: '원본 편집', run: () => this.openMode(uri, 'source') }
		];
		if (space !== 'wiki') return entries;
		const visual = WV.wiki.isHome(wiki) || (WV.CONST.WIKIS[wiki].visual || []).includes(ns);
		return entries.concat([
			{ label: '시각 편집', enabled: visual, run: () => this.openMode(uri, 'visual') },
			{
				label: '번역',
				enabled: WV.translate.supports(wiki),
				run: () => {
					const tab = WV.tabs.open(uri);
					if (tab && tab.view.requestTranslate) tab.view.requestTranslate();
				}
			},
			null,
			{ label: '역사', run: () => WV.special.openAbout(wiki, 'History', item.title) },
			{ label: '가리키는 문서', run: () => WV.linksHere.open(item.el, wiki, item.title, { beside: true }) }
		]);
	},

	/** A page in its own tab, in that mode, also when the tab is open already (unsaved changes are kept) */
	openMode(uri, mode) {
		const tab = WV.tabs.open(uri);
		if (tab && tab.view.requestMode) tab.view.requestMode(mode);
	},

	onListKey(e) {
		// Enter on a button in a row (folder, languages, ko) is that button's
		if (e.key === 'Enter' && e.target.closest('button')) return;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			this.select(this.selected + (e.key === 'ArrowDown' ? 1 : -1));
		} else if (e.key === 'Home' || e.key === 'End') {
			e.preventDefault();
			this.select(e.key === 'Home' ? 0 : this.items.length - 1);
		} else if (e.key === 'Enter') {
			e.preventDefault();
			if (this.selected !== -1) this.activateItem(this.selected);
		} else if (e.key === 'ArrowRight') {
			e.preventDefault();
			this.enterItem(this.items[this.selected]);
		} else if (e.key === 'ArrowLeft' || e.key === 'Backspace') {
			e.preventDefault();
			clearTimeout(this.previewTimer);
			this.goUp();
		}
	}
};

// The other languages of a page, from its 🌐 count (explorer rows, page tab toolbar):
// kowiki, enwiki, zhwiki, jawiki first, then the rest by their Korean names. A click
// opens that page as a tab (the wiki is added to WV.CONST.WIKIS, 21-wiki-list.js);
// Ctrl/Shift+click opens it in a browser tab. The pencil in the head opens the page's
// Wikidata item at its Wikipedia links, to edit them there.
// With options { head, pick } it is a list to choose from instead (번역 보강, 59-supplement.js):
// head is its title, and a click calls pick(link).
WV.langLinks = {
	popup: null,
	anchor: null,

	toggle(anchor, wiki, title, options = {}) {
		if (this.popup && this.anchor === anchor) {
			this.close();
			return;
		}
		this.open(anchor, wiki, title, options);
	},

	async open(anchor, wiki, title, options = {}) {
		this.pick = options.pick || null;
		this.listEl = WV.h('div', { class: 'wv2-lang-list', role: 'menu' }, WV.h('div', { class: 'wv2-lang-status' }, WV.loading.bar()));
		this.filterEl = WV.h('input', {
			type: 'search',
			class: 'wv2-input wv2-lang-filter',
			placeholder: '언어 찾기 (예: 프랑스, fr)',
			'aria-label': '언어 찾기',
			hidden: true,
			oninput: () => this.render(),
			onkeydown: (e) => {
				if (e.key === 'ArrowDown') {
					e.preventDefault();
					const first = this.listEl.querySelector('.wv2-menu-entry');
					if (first) first.focus();
				} else if (e.key === 'Enter') {
					const first = this.listEl.querySelector('.wv2-menu-entry');
					if (first) first.click();
				}
			}
		});
		const head = options.head ? [WV.h('span', {}, options.head)] : [WV.h('span', {}, '다른 언어로 보기'), WV.h('button', {
			type: 'button',
			class: 'wv2-lang-edit',
			title: '위키데이터에서 언어 링크 수정 (새 탭)',
			'aria-label': '위키데이터에서 언어 링크 수정 (새 탭)',
			onclick: () => {
				this.close();
				WV.wikiHtml.openWikidata(wiki, title, 'sitelinks-wikipedia');
			}
		}, WV.icon('edit'))];
		const popup = this.mount(anchor, head, [this.filterEl, this.listEl], { filterEl: this.filterEl, listEl: this.listEl });
		try {
			this.links = await this.load(wiki, title);
		} catch (e) {
			if (this.popup !== popup) return;
			this.listEl.replaceChildren(WV.h('div', { class: 'wv2-lang-status' }, '목록을 불러오지 못했습니다.'));
			return;
		}
		if (this.popup !== popup) return;
		this.filterEl.hidden = this.links.length <= 10;
		this.render();
		this.place();
		// (a finger is quicker than the keyboard that the box would call up)
		(this.filterEl.hidden || WV.narrow.touch() ? this.listEl.querySelector('.wv2-menu-entry') : this.filterEl)?.focus();
	},

	/**
	 * The popup under the 🌐 anchor (also the 인터위키 연결 popup, 69-interwiki.js):
	 * a head line (text or nodes), then the given nodes. Esc or a click outside closes it; ↑/↓ move
	 * between the .wv2-menu-entry rows of parts.listEl, ↑ on the first one goes back to
	 * parts.filterEl. Both can be swapped later with setParts().
	 * @returns {HTMLElement} the popup (this.popup until it is closed)
	 */
	mount(anchor, head, nodes, parts) {
		this.close();
		this.anchor = anchor;
		anchor.classList.add('wv2-open');
		this.setParts(parts);
		this.popup = WV.h('div', { class: 'wv2-menu wv2-lang-menu' },
			WV.h('div', { class: 'wv2-lang-head' }, head), ...nodes);
		(WV.app.root || document.body).appendChild(this.popup);
		this.place();
		this.onDown = (e) => {
			if (this.popup && !this.popup.contains(e.target) && !anchor.contains(e.target)) this.close();
		};
		this.onKey = (e) => {
			if (e.key === 'Escape' && this.popup) {
				e.preventDefault();
				this.close();
				anchor.focus();
			} else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && this.popup && this.popup.contains(document.activeElement)) {
				const { listEl, filterEl } = this.nav;
				const entries = listEl ? [...listEl.querySelectorAll('.wv2-menu-entry')] : [];
				const i = entries.indexOf(document.activeElement);
				if (i === -1) return;
				e.preventDefault();
				if (e.key === 'ArrowUp' && i === 0) {
					if (filterEl) filterEl.focus();
				} else if (entries[i + (e.key === 'ArrowDown' ? 1 : -1)]) entries[i + (e.key === 'ArrowDown' ? 1 : -1)].focus();
			}
		};
		document.addEventListener('mousedown', this.onDown, true);
		document.addEventListener('keydown', this.onKey, true);
		return this.popup;
	},

	/** Which list ↑/↓ walk through, and the input above it */
	setParts(parts) {
		this.nav = { listEl: (parts && parts.listEl) || null, filterEl: (parts && parts.filterEl) || null };
	},

	/** [{ db, lang, name, title, url }] in the order shown */
	async load(wiki, title) {
		const [res] = await Promise.all([
			WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query', titles: title, redirects: 1, prop: 'langlinks', lllimit: 'max',
				llprop: 'url|langname|autonym', llinlanguagecode: 'ko', formatversion: 2
			})),
			WV.wikiList.load().catch(() => null)
		]);
		const page = (res.query && res.query.pages && res.query.pages[0]) || {};
		const pinned = WV.wikiList.PINNED;
		const links = (page.langlinks || []).map((l) => {
			const known = WV.wikiList.byLang(l.lang);
			return {
				db: known ? known.db : l.lang.replace(/-/g, '_') + 'wiki',
				lang: l.lang,
				name: l.langname || (known && known.name) || l.lang,
				autonym: l.autonym || '',
				title: l.title,
				url: l.url
			};
		});
		const rank = (l) => (pinned.includes(l.db) ? pinned.indexOf(l.db) : pinned.length);
		links.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ko'));
		return links;
	},

	render() {
		const q = this.filterEl.value.trim().toLowerCase();
		const shown = this.links.filter((l) => !q || l.name.toLowerCase().includes(q) || l.lang.startsWith(q) ||
			l.db.startsWith(q) || l.autonym.toLowerCase().includes(q) || l.title.toLowerCase().includes(q));
		const pinnedCount = shown.filter((l) => WV.wikiList.PINNED.includes(l.db)).length;
		const rows = [];
		shown.forEach((l, i) => {
			if (i === pinnedCount && pinnedCount && !q) rows.push(WV.h('div', { class: 'wv2-explorer-sep', role: 'separator' }));
			rows.push(WV.h('button', {
				type: 'button',
				class: 'wv2-menu-entry wv2-lang-entry',
				role: 'menuitem',
				title: '[' + l.db + '] ' + l.title + (this.pick ? '' : ' (Ctrl/Shift+클릭: 브라우저 탭)'),
				onclick: (e) => this.follow(l, e)
			},
			WV.h('span', { class: 'wv2-lang-name' }, l.name),
			WV.h('span', { class: 'wv2-lang-title' }, l.title),
			WV.h('span', { class: 'wv2-lang-code' }, l.lang)));
		});
		this.listEl.replaceChildren(...(rows.length ? rows : [WV.h('div', { class: 'wv2-lang-status' }, this.links.length
			? '맞는 언어가 없습니다.' : '연결이 위키백과에 아직 반영되지 않았습니다. 잠시 뒤 다시 열어 주세요.')]));
	},

	follow(link, e) {
		this.close();
		if (this.pick) {
			this.pick(link);
			return;
		}
		if (e.ctrlKey || e.shiftKey || e.metaKey || !WV.wikiList.ensure(link.db)) {
			WV.openExternal(link.url);
			return;
		}
		WV.explorer.openRead(WV.uri.wiki(link.db, link.title));
	},

	/** Under the anchor, their right edges in line (data-menu-align="start": the left ones), kept inside the window */
	place() {
		if (!this.popup || !this.anchor) return;
		const r = WV.toolbarMore.anchor(this.anchor).getBoundingClientRect();
		const width = this.popup.offsetWidth;
		const height = this.popup.offsetHeight;
		const left = Math.max(8, Math.min(this.anchor.dataset.menuAlign === 'start' ? r.left : r.right - width, window.innerWidth - width - 8));
		const below = r.bottom + 2;
		const top = below + height > window.innerHeight - 8 ? Math.max(8, r.top - 2 - height) : below;
		this.popup.style.left = left + 'px';
		this.popup.style.top = top + 'px';
	},

	close() {
		if (!this.popup) return;
		this.popup.remove();
		this.popup = null;
		if (this.anchor) this.anchor.classList.remove('wv2-open');
		this.anchor = null;
		document.removeEventListener('mousedown', this.onDown, true);
		document.removeEventListener('keydown', this.onKey, true);
	}
};
