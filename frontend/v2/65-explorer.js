// Explorer (design §6), in the sidebar.
//   Space: 로컬 / 위키 / 클라우드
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
//   Click or arrow keys: preview tab (debounced); double click or Enter: own tab.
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
			local: spaceButton('local', '로컬', '내 컴퓨터의 폴더 하나'),
			wiki: spaceButton('wiki', '위키', '위키백과 문서'),
			cloud: spaceButton('cloud', '클라우드', 'WikiVault 서버의 내 비공개 폴더')
		};

		this.wikiSelect = WV.h('select', {
			class: 'wv2-input',
			'aria-label': '위키',
			onchange: () => this.setWiki(this.wikiSelect.value)
		}, Object.keys(WV.CONST.WIKIS).map((id) => WV.h('option', { value: id, selected: id === this.state.wiki }, id)));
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
				this.spaceButtons.local, this.spaceButtons.wiki, this.spaceButtons.cloud),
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
		this.setItems(items);
		if (!items.length) {
			this.setStatus(filter ? '"' + this.state.filter + '"이(가) 들어간 이름이 없습니다.' : '빈 폴더입니다. "새 문서"로 문서를 만들 수 있습니다.');
		}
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
		if (name === null) return;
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
			this.wikiSelect.value = wiki;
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
		this.setStatus('불러오는 중…');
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

		let result;
		try {
			result = await WV.spaces.wiki(s.wiki).listPages({
				ns: s.ns,
				prefix: s.prefix,
				redirects: s.redirects,
				limit: s.pageSize,
				next: s.current
			});
		} catch (e) {
			if (token !== this.loadToken) return;
			console.warn('WikiVault v2: listing failed', e);
			this.setStatus('목록을 불러오지 못했습니다. (' + String(e) + ')');
			this.updatePager(false);
			return;
		}
		if (token !== this.loadToken) return;
		s.next = result.next;
		const nsName = table.byId.get(s.ns).name;
		this.setItems(result.pages.map((p) => ({
			kind: 'page',
			title: p.title,
			redirect: p.redirect,
			label: s.ns === 0 ? p.title : p.title.slice(nsName.length + 1)
		})));
		if (!result.pages.length) this.setStatus(s.prefix ? '"' + s.prefix + '"(으)로 시작하는 문서가 없습니다.' : '문서가 없습니다.');
		this.updatePager(false);
	},

	setStatus(text) {
		this.items = [];
		this.selected = -1;
		this.listEl.replaceChildren(WV.h('div', { class: 'wv2-explorer-status' }, text));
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
		this.listEl.replaceChildren(...items.map((item, index) => {
			const folderLike = item.kind === 'folder' || item.kind === 'both';
			const openPage = item.kind === 'both' ? WV.h('button', {
				type: 'button',
				class: 'wv2-icon-button wv2-explorer-open',
				title: '같은 이름의 문서 열기',
				'aria-label': item.label + ' 문서 열기',
				onclick: (e) => {
					e.stopPropagation();
					WV.tabs.open(item.uri);
				}
			}, WV.icon('page')) : null;
			item.el = WV.h('div', {
				class: 'wv2-explorer-item' + (folderLike ? ' wv2-folder' : '') + (item.redirect ? ' wv2-redirect' : '') +
					(item.kind === 'other' ? ' wv2-other' : ''),
				role: 'option',
				'aria-selected': 'false',
				title: item.title ? item.title + (item.redirect ? ' (넘겨주기)' : '') : tips[item.kind] || item.label,
				onclick: () => this.activateItem(index, false),
				ondblclick: () => this.activateItem(index, true)
			},
			folderLike ? WV.icon('explorer') : WV.icon('page'),
			WV.h('span', { class: 'wv2-explorer-label' }, item.label),
			item.redirect ? WV.h('span', { class: 'wv2-explorer-tag' }, '↪') : null,
			openPage);
			return item.el;
		}));
		this.listEl.scrollTop = 0;
	},

	// --- Selection ---

	select(index) {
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
		if (item.kind === 'page' || (item.kind === 'both' && item.uri)) {
			clearTimeout(this.previewTimer);
			const wiki = this.state.wiki;
			this.previewTimer = setTimeout(() => {
				if (item.title) WV.showPreview(wiki, item.title);
				else WV.showFilePreview(item.uri);
			}, this.PREVIEW_DELAY_MS);
		}
	},

	// Click: select (folders open at once); double click / Enter: open in its own tab
	activateItem(index, open) {
		const item = this.items[index];
		if (!item) return;
		if (item.kind === 'folder' || item.kind === 'both') {
			if (item.path) this.openFolder(item.path);
			else this.setNamespace(item.ns);
			return;
		}
		this.select(index);
		if (open) {
			clearTimeout(this.previewTimer);
			if (item.kind === 'other') WV.notify('"' + item.label + '"은(는) 위키 문서(.wiki)가 아니어서 열 수 없습니다.');
			else WV.tabs.open(item.uri || WV.uri.wiki(this.state.wiki, item.title));
		}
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
			if (this.selected !== -1) this.activateItem(this.selected, true);
		} else if (e.key === 'Backspace') {
			e.preventDefault();
			this.goUp();
		}
	}
};
