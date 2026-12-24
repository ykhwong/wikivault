// Explorer (design §6), in the sidebar.
//   Space: 위키 / 로컬 / 클라우드
//   Local and cloud spaces (27-file-spaces.js): the real folders and files, no
//   '.wiki' shown; a page and a folder of the same name ('A.wiki' + 'A/') are one
//   folder you can also open as a page. Other files of a local folder are listed
//   but cannot be opened. 새 문서 / 새 폴더 create in the folder shown; the search
//   box filters that folder. Before listing: connect a folder / allow access again
//   (local), log in to WikiVault (cloud).
//   Wiki space: wiki, namespace folders (siteinfo, per wiki), redirects on/off,
//   prefix search, shortcuts to 사용자:{me}/연습장 and 사용자:{me}/WikiVault,
//   pages of 50/100/200 with previous/next (continuation tokens kept on a stack;
//   no page numbers to jump to, no total count).
//   Searching with 넘겨주기 포함 off: when the text is exactly a redirect's title (case
//   aside), its target comes first ("컬러 — Color에서 넘어옴"), then the pages starting
//   with the text as before. Redirects that only start with the text are not listed.
//   Each page shows on the right in how many other languages it exists (the number of
//   Wikipedia's 언어 button), and outside kowiki whether kowiki has it ("ko"; struck
//   through when it does not; a click opens the Korean page). Pages kowiki lacks also
//   get the translation priority of the 번역 제안 as bars (3 high / 2 mid / 1 low:
//   en, ja, zh all there / two of them / fewer; priority()).
//   Click or Enter: own tab, in read mode; arrow keys: preview tab (debounced).
//   Searched name with no page (wiki: the exact title, redirects count as pages) or no
//   file (local, cloud: the name, case aside) of its own yet: a first row "X 문서 만들기"
//   opens it as a new page (wiki: source mode, WV.searchbox.createPage; greyed without
//   the right to create it), above a separator.
// Defaults: kowiki, (일반), redirects left out. The last choice is kept per browser.

WV.explorer = {
	STORAGE_KEY: 'wikivault2_explorer',
	PAGE_SIZES: [50, 100, 200],
	PREVIEW_DELAY_MS: 250,
	SEARCH_DELAY_MS: 300,

	state: null,
	element: null,
	loadToken: 0,
	items: [],          // [{ kind: 'folder'|'page', ns?, title?, redirect?, el }]
	selected: -1,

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
			ns: Number.isInteger(saved.ns) || saved.ns === null ? saved.ns : 0, // null: namespace folders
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
			onkeydown: (e) => this.onListKey(e)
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
		if (me) {
			const shortcut = (label, prefix) => WV.h('button', {
				type: 'button',
				class: 'wv2-link-button',
				title: '사용자:' + prefix + ' 및 그 하위 문서',
				onclick: () => this.goTo(2, prefix, WV.CONST.HOME_WIKI)
			}, label);
			this.shortcutsEl.append('바로가기: ', shortcut('내 연습장', me + '/연습장'), ' · ', shortcut('내 WikiVault', me + '/WikiVault'));
		}

		this.wikiRow = WV.h('div', { class: 'wv2-explorer-row' },
			this.wikiSelect,
			WV.h('label', { class: 'wv2-check' }, this.redirectBox, '넘겨주기 포함')
		);
		this.fileBar = WV.h('div', { class: 'wv2-explorer-filebar', hidden: true });

		this.element = WV.h('div', { class: 'wv2-explorer' },
			WV.h('div', { class: 'wv2-seg', role: 'group', 'aria-label': '스페이스' },
				this.spaceButtons.wiki, this.spaceButtons.local, this.spaceButtons.cloud),
			this.wikiRow,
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
			space: s.space, filePaths: s.filePaths, wiki: s.wiki, ns: s.ns, redirects: s.redirects, pageSize: s.pageSize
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
			if (this.state.ns !== null) this.setNamespace(null);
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
		try {
			result = await space.list(path);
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
		this.listing = { scheme, path, entries: result.entries };
		this.showFileItems();
	},

	showFileItems() {
		const { scheme, path, entries } = this.listing;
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
				const withPage = names.has('file:' + e.name + EXT);
				items.push({ kind: withPage ? 'both' : 'folder', path: itemPath, label, uri: withPage ? WV.uri[scheme](itemPath + EXT) : null });
			} else if (e.page) {
				if (names.has('folder:' + e.name.slice(0, -EXT.length))) return; // shown with its folder
				items.push({ kind: 'page', path: itemPath, label, uri: WV.uri[scheme](itemPath) });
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
		this.setItems(items);
		if (!found) {
			this.showNote(filter ? '"' + this.state.filter + '" 항목이 들어간 이름이 없습니다.' : '빈 폴더입니다. "새 문서"로 문서를 만들 수 있습니다.');
		}
	},

	/** The "X 문서 만들기" row first (above a separator when other rows follow) */
	addCreateItem(items, create) {
		if (items.length) items[0].sepBefore = true;
		items.unshift(Object.assign({ kind: 'create' }, create));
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
		WV.settings.explorerVisible = true;
		if (WV.wiki.exists(spaceId)) {
			this.setSpace('wiki');
			const table = await WV.wiki.table(spaceId);
			const info = WV.titlePath.folderInfo(path, table);
			this.goTo(info ? info.ns : null, info ? info.prefix : '', spaceId);
		} else {
			this.setSpace(spaceId);
			this.openFolder(path);
		}
	},

	// --- Navigation ---

	setWiki(wiki) {
		this.state.wiki = wiki;
		this.state.ns = this.state.ns === null ? null : 0; // namespace ids differ between wikis
		this.state.prefix = '';
		this.searchInput.value = '';
		this.save();
		this.reload();
	},

	setNamespace(ns) {
		this.state.ns = ns;
		this.state.prefix = '';
		this.searchInput.value = '';
		this.save();
		this.reload();
	},

	goTo(ns, prefix, wiki) {
		if (wiki && wiki !== this.state.wiki) {
			this.state.wiki = wiki;
			this.fillWikiSelect();
		}
		this.state.ns = ns;
		this.state.prefix = prefix || '';
		this.searchInput.value = this.state.prefix;
		this.save();
		this.reload();
	},

	// A namespace prefix in the search box ("사용자:이름") switches the folder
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
				this.goTo(split.ns.id, split.rest);
				return;
			}
		}
		if (this.state.ns === null) this.state.ns = 0;
		if (text === this.state.prefix && this.state.ns !== null && this.items.length) return;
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
		let table;
		try {
			table = await WV.wiki.table(s.wiki);
		} catch (e) {
			if (token === this.loadToken) this.setStatus('이름공간 정보를 불러오지 못했습니다.');
			return;
		}
		if (token !== this.loadToken) return;
		if (s.ns !== null && !table.byId.has(s.ns)) s.ns = 0;

		const atRoot = s.ns === null;
		this.upButton.disabled = atRoot;
		this.pathEl.textContent = '[' + s.wiki + '] /' + (atRoot ? '' : WV.titlePath.nsFolder(s.ns, table)) +
			(s.prefix ? '  (' + s.prefix + '…)' : '');

		if (atRoot) {
			s.next = null;
			const folders = table.namespaces.slice().sort((a, b) => a.id - b.id);
			this.setItems(folders.map((ns) => ({ kind: 'folder', ns: ns.id, label: WV.titlePath.nsFolder(ns.id, table) })));
			this.updatePager(false);
			return;
		}

		// Found through redirects (first page only, when redirects are not listed themselves)
		const viaRedirects = s.prefix && !s.redirects && !s.stack.length
			? this.redirectMatches(s.wiki, s.ns, s.prefix).catch((e) => {
				console.warn('WikiVault v2: redirect search failed', e);
				return [];
			})
			: Promise.resolve([]);
		// The searched title itself, when no page has it yet (first page only)
		const nsName = table.byId.get(s.ns).name;
		const missing = s.prefix && !s.stack.length
			? WV.searchbox.creatable(s.wiki, s.ns === 0 ? s.prefix : nsName + ':' + s.prefix)
			: Promise.resolve(null);
		let result;
		let redirected;
		let create;
		try {
			[result, redirected, create] = await Promise.all([WV.spaces.wiki(s.wiki).listPages({
				ns: s.ns,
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
		s.next = result.next;
		const label = (title) => (s.ns === 0 || !title.startsWith(nsName + ':') ? title : title.slice(nsName.length + 1));
		const items = redirected.map((r) => ({ kind: 'page', title: r.title, from: r.from, label: label(r.title) }))
			.concat(result.pages.map((p) => ({ kind: 'page', title: p.title, redirect: p.redirect, label: label(p.title) })));
		if (redirected.length && result.pages.length) items[redirected.length].sepBefore = true;
		const found = items.length;
		if (create) this.addCreateItem(items, { title: create.title, label: label(create.title), canCreate: create.canCreate });
		this.setItems(items);
		if (!found) this.showNote(s.prefix ? '"' + s.prefix + '" 항목으로 시작하는 문서가 없습니다.' : '문서가 없습니다.');
		else this.annotate(token, s.wiki, items);
		this.updatePager(false);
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

	langCache: new Map(), // 'wiki|title' -> { count, ko: title|null, langs: { en, ja, zh }|null }

	/**
	 * Puts the language count (and outside kowiki the Korean page and the
	 * translation priority) on the page items, once known. Redirects count as
	 * their target. 50 titles per request.
	 */
	async annotate(token, wiki, items) {
		const pages = items.filter((it) => it.kind === 'page' && it.title);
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
	 * Shared with the page tabs' toolbar (55-wiki-page.js).
	 * @returns {Promise<{count: number, ko: string|null, langs: Object|null}|null>}
	 */
	async langInfo(wiki, title) {
		const key = wiki + '|' + title;
		if (this.langCache.has(key)) return this.langCache.get(key);
		let infos;
		try {
			infos = await this.fetchLangs(wiki, [title]);
		} catch (e) {
			console.warn('WikiVault v2: language count failed', e);
			return null;
		}
		const info = infos.get(title) || null;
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
		const atRoot = s.ns === null;
		this.pager.hidden = atRoot || s.space !== 'wiki';
		this.searchInput.hidden = false;
		this.prevButton.disabled = loading || !s.stack.length;
		this.nextButton.disabled = loading || !s.next;
		this.pageLabel.textContent = (s.stack.length + 1) + '쪽';
	},

	setItems(items) {
		this.items = items;
		this.selected = -1;
		const tips = {
			both: '폴더 (같은 이름의 문서도 있습니다. 오른쪽 아이콘으로 엽니다)',
			other: '위키 문서(.wiki)가 아니어서 열 수 없습니다'
		};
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
		const folderLike = item.kind === 'folder' || item.kind === 'both';
		const openPage = item.kind === 'both' ? WV.h('button', {
			type: 'button',
			class: 'wv2-icon-button wv2-explorer-open',
			title: '같은 이름의 문서 열기',
			'aria-label': item.label + ' 문서 열기',
			onclick: (e) => {
				e.stopPropagation();
				this.openRead(item.uri);
			}
		}, WV.icon('page')) : null;
		const from = item.from && item.from.length ? item.from.join(', ') + '에서 넘어옴' : null;
		item.metaEl = item.kind === 'page' && item.title && this.state.space === 'wiki' ? WV.h('span', { class: 'wv2-explorer-meta' }) : null;
		item.el = WV.h('div', {
			class: 'wv2-explorer-item' + (folderLike ? ' wv2-folder' : '') + (item.redirect ? ' wv2-redirect' : '') +
				(item.kind === 'other' ? ' wv2-other' : '') + (from ? ' wv2-via-redirect' : ''),
			role: 'option',
			'aria-selected': 'false',
			title: item.title ? item.title + (item.redirect ? ' (넘겨주기)' : '') + (from ? '\n' + from : '') : tips[item.kind] || item.label,
			onclick: () => this.activateItem(index)
		},
		folderLike ? WV.icon('explorer') : WV.icon('page'),
		from
			? WV.h('span', { class: 'wv2-explorer-label wv2-explorer-label2' },
				WV.h('span', { class: 'wv2-explorer-name' }, item.label), WV.h('span', { class: 'wv2-explorer-from' }, from))
			: WV.h('span', { class: 'wv2-explorer-label' }, item.label),
		item.redirect ? WV.h('span', { class: 'wv2-explorer-tag' }, '↪') : null,
		item.metaEl,
		openPage);
		return item.el;
	},

	// --- Selection ---

	select(index, preview = true) {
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
		if (preview && (item.kind === 'page' || (item.kind === 'both' && item.uri))) {
			clearTimeout(this.previewTimer);
			const wiki = this.state.wiki;
			this.previewTimer = setTimeout(() => {
				if (item.title) WV.showPreview(wiki, item.title);
				else WV.showFilePreview(item.uri);
			}, this.PREVIEW_DELAY_MS);
		}
	},

	// Click / double click / Enter: folders open at once; pages open in their own tab, in read mode
	activateItem(index) {
		const item = this.items[index];
		if (!item) return;
		if (item.kind === 'folder' || item.kind === 'both') {
			if (item.path) this.openFolder(item.path);
			else this.setNamespace(item.ns);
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

	onListKey(e) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			this.select(this.selected + (e.key === 'ArrowDown' ? 1 : -1));
		} else if (e.key === 'Home' || e.key === 'End') {
			e.preventDefault();
			this.select(e.key === 'Home' ? 0 : this.items.length - 1);
		} else if (e.key === 'Enter') {
			e.preventDefault();
			if (this.selected !== -1) this.activateItem(this.selected);
		} else if (e.key === 'Backspace') {
			e.preventDefault();
			this.goUp();
		}
	}
};

// The other languages of a page, from its 🌐 count (explorer rows, page tab toolbar):
// kowiki, enwiki, zhwiki, jawiki first, then the rest by their Korean names. A click
// opens that page as a tab (the wiki is added to WV.CONST.WIKIS, 21-wiki-list.js);
// Ctrl/Shift+click opens it in a browser tab. The pencil in the head opens the page's
// Wikidata item at its Wikipedia links, to edit them there.
WV.langLinks = {
	popup: null,
	anchor: null,

	toggle(anchor, wiki, title) {
		if (this.popup && this.anchor === anchor) {
			this.close();
			return;
		}
		this.open(anchor, wiki, title);
	},

	async open(anchor, wiki, title) {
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
		const head = [WV.h('span', {}, '다른 언어로 보기'), WV.h('button', {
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
		(this.filterEl.hidden ? this.listEl.querySelector('.wv2-menu-entry') : this.filterEl)?.focus();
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
				title: '[' + l.db + '] ' + l.title + ' (Ctrl/Shift+클릭: 브라우저 탭)',
				onclick: (e) => this.follow(l, e)
			},
			WV.h('span', { class: 'wv2-lang-name' }, l.name),
			WV.h('span', { class: 'wv2-lang-title' }, l.title),
			WV.h('span', { class: 'wv2-lang-code' }, l.lang)));
		});
		this.listEl.replaceChildren(...(rows.length ? rows : [WV.h('div', { class: 'wv2-lang-status' }, '맞는 언어가 없습니다.')]));
	},

	follow(link, e) {
		this.close();
		if (e.ctrlKey || e.shiftKey || e.metaKey || !WV.wikiList.ensure(link.db)) {
			WV.openExternal(link.url);
			return;
		}
		WV.explorer.openRead(WV.uri.wiki(link.db, link.title));
	},

	/** Under the anchor, kept inside the window */
	place() {
		if (!this.popup || !this.anchor) return;
		const r = this.anchor.getBoundingClientRect();
		const width = this.popup.offsetWidth;
		const height = this.popup.offsetHeight;
		const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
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
