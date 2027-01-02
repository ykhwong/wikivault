// Full-screen layout (design §1, §10): title bar (logo, menus, search, sidebars, light/dark, account, close),
// left sidebar (탐색기, 개요), editor group (tabs, bar under the tabs, tab panels), right sidebar
// (최근 바뀜, 많이 본 문서, 문서 정보), status bar.
//
// A sidebar is shown and hidden as a whole, by its button in the title bar or in 보기; the
// sections in it are folded one by one, by their titles or in 보기. Both are kept.

WV.app = {
	root: null,
	sidebar: null,
	sash: null,
	changesSash: null,
	paneButtons: {}, // name in WV.drawers -> what brings its button up to date
	menubar: null,

	build() {
		const C = WV.CONST;

		// Title bar
		this.menubar = new WV.MenuBar(this.menuDefinition(), null);
		const titlebar = WV.h('header', { class: 'wv2-titlebar' },
			this.menubar.sheetButton(() => this.sheetExtras()),
			WV.h('div', { class: 'wv2-logo', title: 'WikiVault ' + C.VERSION }, WV.icon('logo'), WV.h('span', { class: 'wv2-logo-text' }, 'WikiVault')),
			this.menubar.element,
			WV.searchbox.create(),
			WV.h('button', {
				type: 'button',
				class: 'wv2-switch-v1',
				title: 'WikiVault v1(기존 창)으로 전환합니다. 마법사 아이콘도 v1을 엽니다.',
				onclick: () => this.switchToV1()
			}, 'v1으로 전환'),
			this.paneButton('explorer', '왼쪽 사이드바', '탐색기, 개요', 'sidebarLeft'),
			this.paneButton('changes', '오른쪽 사이드바', '최근 바뀜, 많이 본 문서, 문서 정보', 'sidebarRight'),
			this.themeButton(),
			WV.account.create(),
			WV.h('button', {
				type: 'button',
				class: 'wv2-close',
				title: 'WikiVault 닫기',
				'aria-label': 'WikiVault 닫기',
				onclick: () => this.close()
			}, WV.icon('close'))
		);

		// Sidebar: explorer (65-explorer.js), and the active tab's outline under it (63-outline.js)
		this.sidebar = WV.h('aside', { class: 'wv2-sidebar', 'aria-label': '왼쪽 사이드바' },
			WV.explorer.createSection(),
			WV.outlinePanel.create()
		);
		this.sash = WV.h('div', { class: 'wv2-sash', role: 'separator', 'aria-orientation': 'vertical', title: '드래그해서 너비 조절' });
		this.setupSash(this.sash, this.sidebar, 1, C.SIDEBAR, C.STORAGE_KEYS.SIDEBAR_WIDTH);

		// Right sidebar: 최근 바뀜 (64-recent-changes.js)
		const changes = WV.changesPanel.create();
		this.changesSash = WV.h('div', { class: 'wv2-sash', role: 'separator', 'aria-orientation': 'vertical', title: '드래그해서 너비 조절' });
		this.setupSash(this.changesSash, changes, -1, C.CHANGES, C.STORAGE_KEYS.CHANGES_WIDTH);

		// Editor group
		const tabbar = WV.h('div', { class: 'wv2-tabbar', role: 'tablist' });
		const breadcrumb = WV.h('div', { class: 'wv2-breadcrumb' });
		const actions = WV.h('div', { class: 'wv2-tab-actions' });
		const panels = WV.h('div', { class: 'wv2-tab-panels' },
			// Seen while no tab is open (30-styles.js). One child: .wv2-empty is a flex box
			WV.h('div', { class: 'wv2-empty' }, WV.h('div', null,
				'열린 탭이 없습니다. ',
				WV.h('button', {
					type: 'button',
					class: 'wv2-link-button',
					onclick: () => WV.tabs.open(WV.WELCOME_URI)
				}, '환영합니다 탭 열기'))));
		// + stays beside the tabs when they scroll, and when there is none
		const newTab = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-new',
			title: '새 페이지',
			'aria-label': '새 페이지',
			onclick: () => WV.untitled.open()
		}, WV.icon('plus'));
		const editorGroup = WV.h('main', { class: 'wv2-editor-group' },
			WV.h('div', { class: 'wv2-tabstrip' }, tabbar, newTab),
			WV.h('div', { class: 'wv2-tab-toolbar' }, breadcrumb, actions, WV.toolbarMore.create(actions)),
			panels,
			WV.terminalPanel.create() // design §8, under the editors
		);

		this.root = WV.h('div', { id: 'wv2-root', class: 'wv2' },
			titlebar,
			WV.h('div', { class: 'wv2-main' }, this.sidebar, this.sash, editorGroup, this.changesSash, changes, WV.drawers.init(this)),
			WV.statusbar.create()
		);
		this.menubar.root = this.root;
		document.body.appendChild(this.root);

		WV.browserGuards.init(this.root);
		WV.editMenu.init(this.root);
		WV.longPress.init(this.root);
		WV.keyboard.init(this.root);
		WV.editMenu.forMenuBar(this.menubar);
		WV.dialog.init(this.root);
		WV.tabs.init(tabbar, breadcrumb, actions, panels);
		this.applySidebar();
		this.applyChanges();
		WV.events.on('settings', (key) => {
			if (key === 'explorerVisible') this.applySidebar();
			if (key === 'recentChangesVisible') this.applyChanges();
		});
		window.matchMedia(C.CHANGES.WIDE_WINDOW).addEventListener('change', () => this.applyChanges());

		// Ctrl+S saves the active tab (inside kowiki's editor frames, 54-frame-editor.js
		// catches it); never the browser's "save page"
		document.addEventListener('keydown', (e) => {
			if (this.root.hidden || WV.dialog.isOpen()) return;
			if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
				e.preventDefault();
				if (e.shiftKey) WV.saveAll();
				else this.saveActive();
			}
		}, true);
	},

	saveActive() {
		const tab = WV.tabs.active();
		if (tab && tab.view.save) tab.view.save();
	},

	/** 파일 → 다른 이름으로 저장: the active tab's text to a place the user picks */
	async saveAsActive() {
		const tab = WV.tabs.active();
		if (!tab || !tab.view.saveAsSource) return;
		if (tab.view.saveAs) {
			tab.view.saveAs();
			return;
		}
		// Changes made in the visual editor come along
		if (tab.view.takeVisual) await tab.view.takeVisual();
		const source = tab.view.saveAsSource();
		if (source.unsavedFrame) {
			const ok = await WV.dialog.confirm('시각 편집기의 변경 사항을 가져오지 못해 그 내용은 들어가지 않습니다. 원본 편집기의 내용으로 다른 이름으로 저장할까요?', {
				title: '다른 이름으로 저장', okLabel: '계속'
			});
			if (!ok) return;
		}
		const uri = await WV.saveAs(source.text, source);
		if (uri) WV.tabs.open(uri);
	},

	// --- Sidebars ---

	applySidebar() {
		this.applyPane(this.sidebar, this.sash, WV.drawers.isShown('explorer') || WV.drawers.current === 'outline', WV.CONST.SIDEBAR, WV.CONST.STORAGE_KEYS.SIDEBAR_WIDTH);
		WV.explorer.applyCollapsed();
		this.paneButtons.explorer();
	},

	applyChanges() {
		this.applyPane(WV.changesPanel.element, this.changesSash, WV.drawers.isShown('changes'), WV.CONST.CHANGES, WV.CONST.STORAGE_KEYS.CHANGES_WIDTH);
		WV.changesPanel.applyCollapsed();
		WV.changesPanel.sync();
		this.paneButtons.changes();
	},

	applyPane(pane, sash, visible, limits, widthKey) {
		const width = Math.min(limits.MAX, Math.max(limits.MIN, WV.storage.get(widthKey, limits.DEFAULT)));
		pane.hidden = !visible;
		sash.hidden = !visible || WV.narrow.drawers();
		pane.style.width = width + 'px';
	},

	/** direction: 1 for a pane left of its sash, -1 for one right of it */
	setupSash(sash, pane, direction, limits, widthKey) {
		sash.addEventListener('pointerdown', (e) => {
			if (e.button !== 0) return;
			e.preventDefault();
			const startX = e.clientX;
			const startWidth = pane.getBoundingClientRect().width;
			sash.setPointerCapture(e.pointerId);
			sash.classList.add('wv2-dragging');
			const move = (ev) => {
				const width = Math.min(limits.MAX, Math.max(limits.MIN, startWidth + direction * (ev.clientX - startX)));
				pane.style.width = width + 'px';
			};
			const up = () => {
				sash.classList.remove('wv2-dragging');
				sash.removeEventListener('pointermove', move);
				sash.removeEventListener('pointerup', up);
				sash.removeEventListener('pointercancel', up);
				WV.storage.set(widthKey, Math.round(pane.getBoundingClientRect().width));
			};
			sash.addEventListener('pointermove', move);
			sash.addEventListener('pointerup', up);
			sash.addEventListener('pointercancel', up);
		});
	},

	/** Shows and hides a whole sidebar (wide windows; in a narrow one the status bar has the drawers) */
	paneButton(name, label, sections, icon) {
		const button = WV.h('button', {
			type: 'button',
			class: 'wv2-titlebar-button wv2-pane-toggle',
			'aria-label': label,
			onclick: () => WV.drawers.toggle(name)
		});
		this.paneButtons[name] = () => {
			const shown = WV.drawers.isShown(name);
			button.replaceChildren(WV.icon(shown ? icon + 'On' : icon));
			button.title = label + (shown ? ' 숨기기' : ' 표시') + ' (' + sections + ')';
			button.setAttribute('aria-pressed', String(shown));
		};
		return button;
	},

	/** Light/dark toggle of the title bar (WV.theme): a moon in light mode, a sun in dark mode */
	themeButton() {
		const button = WV.h('button', { type: 'button', class: 'wv2-titlebar-button', onclick: () => WV.theme.toggle() });
		const update = (dark) => {
			const label = dark ? '라이트 모드로 전환' : '다크 모드로 전환';
			button.replaceChildren(WV.icon(dark ? 'sun' : 'moon'));
			button.title = label;
			button.setAttribute('aria-label', label);
		};
		update(WV.theme.isDark());
		WV.theme.onChange(update);
		return button;
	},

	// --- Open / close ---

	open() {
		this.setDocumentTitle();
		WV.viewport.fit();
		this.root.hidden = false;
		document.documentElement.classList.add('wv2-open');
		WV.backGuard.arm();
		const reopen = document.getElementById('wv2-reopen');
		if (reopen) reopen.remove();
		WV.changesPanel.sync();
	},

	// Browser tab title: "WikiVault v2 - 위키백과, …" instead of the blank page's "빈 문서 - 위키백과, …"
	// (the wiki's own suffix after " - " is kept)
	setDocumentTitle() {
		const name = 'WikiVault v2';
		if (document.title.startsWith(name)) return;
		const cut = document.title.indexOf(' - ');
		document.title = name + (cut >= 0 ? document.title.slice(cut) : '');
	},

	// Hides the UI and leaves the blank page with a button to bring it back.
	// Open tabs stay as they are (and in the URL hash), so nothing is lost.
	/**
	 * Back to v1: the floating button opens v1 from now on (gadget.js reads
	 * 'wikivault_ui_version'), and the v1 window opens on the page this goes to
	 * (core.js reads 'wikivault_open_v1'): the active tab's kowiki page, else the
	 * page v2 was opened from, else the main page.
	 */
	async switchToV1() {
		const ok = await WV.dialog.confirm($('<div>').append(
			$('<p>').text('WikiVault v1으로 전환할까요? 앞으로 마법사 아이콘을 누르면 v1이 열립니다. v1 창 위쪽의 "v2로 전환"으로 언제든 돌아올 수 있습니다.'),
			WV.tabs.hasDirty() ? $('<p>').addClass('wv2-dialog-help').text('저장하지 않은 탭이 있습니다. 전환하면 브라우저가 페이지를 떠날지 한 번 더 묻습니다.') : null
		), { title: 'v1으로 전환', okLabel: 'v1으로 전환' });
		if (!ok) return;
		try {
			localStorage.setItem('wikivault_ui_version', 'v1');
			sessionStorage.setItem('wikivault_open_v1', '1');
		} catch (e) { /* storage unavailable: v1 just does not open by itself */ }
		location.href = this.v1Destination();
	},

	v1Destination() {
		const tab = WV.tabs.active();
		const p = tab && WV.uri.parse(tab.uri);
		if (p && p.scheme === 'wiki' && p.wiki === WV.CONST.HOME_WIKI && p.title && !WV.isSpecialTitle(p.title)) {
			return mw.util.getUrl(p.title);
		}
		try {
			const ref = new URL(document.referrer);
			if (ref.origin === location.origin && ref.pathname !== location.pathname && !/^\/wiki\/(특수|Special):(빈문서|BlankPage)\/WikiVault/i.test(decodeURIComponent(ref.pathname))) {
				return ref.href;
			}
		} catch (e) { /* no referrer */ }
		return mw.util.getUrl(mw.config.get('wgMainPageTitle') || '위키백과:대문');
	},

	close() {
		this.menubar.close();
		WV.drawers.close();
		this.root.hidden = true;
		document.documentElement.classList.remove('wv2-open');
		WV.viewport.restore();
		WV.changesPanel.sync();
		const content = document.getElementById('mw-content-text');
		if (content && !document.getElementById('wv2-reopen')) {
			const button = new OO.ui.ButtonWidget({ label: 'WikiVault 다시 열기', flags: ['progressive', 'primary'] });
			button.on('click', () => this.open());
			content.prepend(WV.h('div', { id: 'wv2-reopen', class: 'wv2-reopen' }, button.$element[0]));
		}
	},

	// The update times come from the server (GET /api/v2/info: newest modification
	// time of the backend code and of the v2 script files); they fill in once it answers.
	// They are shown in KST whatever the browser's own time zone is.
	showAbout() {
		const format = (ms) => new Date(ms).toLocaleString('ko-KR', {
			year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
			timeZone: 'Asia/Seoul'
		}) + ' (KST)';
		const backend = $('<span>').append(WV.loading.bar(null, { inline: true }));
		const frontend = $('<span>').append(WV.loading.bar(null, { inline: true }));
		fetch(WV.CONST.MAIN_URI + WV.CONST.API.INFO)
			.then((res) => (res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status))))
			.then((info) => {
				backend.text(info.backendUpdatedAt ? format(info.backendUpdatedAt) : '알 수 없음');
				frontend.text(info.frontendUpdatedAt ? format(info.frontendUpdatedAt) : '알 수 없음');
			})
			.catch(() => {
				backend.text('알 수 없음 (서버에 연결하지 못했습니다)');
				frontend.text('알 수 없음');
			});
		return WV.dialog.alert($('<div>').append(
			$('<p>').text('WikiVault ' + WV.CONST.VERSION),
			$('<p>').text('위키백과 문서 편집·번역 작업 공간입니다.'),
			$('<p>').addClass('wv2-about-update').append('백엔드 업데이트 일시: ', backend),
			$('<p>').addClass('wv2-about-update').append('프론트엔드 업데이트 일시: ', frontend)
		), { title: '정보' });
	},

	/** 파일 → 최근 항목 열기: the recently opened tabs (WV.recentTabs, 50-tabs.js), newest first */
	recentMenu() {
		const recent = WV.recentTabs.list();
		const items = recent.length
			? recent.map((entry) => ({
				label: entry.title,
				shortcut: WV.recentTabs.place(entry) || null,
				tooltip: WV.uri.label(entry.uri),
				run: () => WV.tabs.open(entry.uri, { asTab: true })
			}))
			: [{ label: '최근 항목 없음', tooltip: null }];
		return items.concat('-', {
			label: '최근 항목 지우기',
			run: () => WV.recentTabs.clear(),
			enabled: () => recent.length > 0
		});
	},

	/** The end of the ☰ of a phone: what the title bar and the status bar have in wider windows */
	sheetExtras() {
		const { cursorButton } = WV.statusbar;
		const notes = WV.statusbar.notes().map((text) => WV.h('div', { class: 'wv2-sheet-note' }, text));
		return [
			WV.shortcuts.sheetItem(this.menubar),
			WV.account.sheetItem(this.menubar),
			'-',
			...(cursorButton.hidden ? [] : [{ label: '줄로 이동', run: () => WV.statusbar.goToLine() }]),
			{ label: 'v1으로 전환', run: () => this.switchToV1() },
			'-',
			...notes
		];
	},

	/**
	 * The panes in 보기: each sidebar with its sections under it. In a narrow window, where
	 * 탐색기, 개요 and 최근 바뀜 are drawers of their own, those (as in the status bar).
	 */
	paneItems() {
		const pane = (label, name) => ({
			label,
			run: () => WV.drawers.toggle(name),
			checked: () => WV.drawers.isShown(name)
		});
		// In a hidden sidebar: shows it with the section unfolded
		const section = (label, name, panel) => ({
			label,
			run: () => {
				const shown = WV.drawers.isShown(name);
				if (!shown) WV.drawers.show(name, true);
				panel.setCollapsed(shown && !panel.collapsed);
			},
			checked: () => WV.drawers.isShown(name) && !panel.collapsed
		});
		const pageInfo = section('문서 정보', 'changes', WV.pageInfoPanel);
		if (WV.narrow.drawers()) {
			return [pane('탐색기', 'explorer'), pane('개요', 'outline'), pane('최근 바뀜', 'changes'), pageInfo];
		}
		const { changesPanel } = WV;
		const top = {
			get collapsed() { return changesPanel.topCollapsed; },
			setCollapsed: (collapsed) => changesPanel.setTopCollapsed(collapsed)
		};
		const inside = (items) => items.map((item) => ({ ...item, indent: true }));
		return [
			pane('왼쪽 사이드바', 'explorer'),
			...inside([section('탐색기', 'explorer', WV.explorer), section('개요', 'explorer', WV.outlinePanel)]),
			pane('오른쪽 사이드바', 'changes'),
			...inside([section('최근 바뀜', 'changes', changesPanel), section('많이 본 문서', 'changes', top), pageInfo])
		];
	},

	// --- Menus (design §10.2) ---
	// Entries without run are not built yet and show disabled.

	menuDefinition() {
		const closeActiveTab = () => {
			const tab = WV.tabs.active();
			if (tab) WV.tabs.close(tab.id);
		};
		return [
			{
				label: '파일',
				items: [
					{ label: '새 페이지', run: () => WV.untitled.open() },
					{ label: '최근 항목 열기', submenu: () => this.recentMenu() },
					'-',
					{
						label: '저장',
						shortcut: 'Ctrl+S',
						run: () => this.saveActive(),
						enabled: () => { const t = WV.tabs.active(); return !!(t && t.view.save); }
					},
					{
						label: '다른 이름으로 저장',
						run: () => this.saveAsActive(),
						enabled: () => { const t = WV.tabs.active(); return !!(t && t.view.saveAsSource && (!t.view.doc || t.view.doc.exists || t.view.editor)); }
					},
					{ label: '모두 저장', shortcut: 'Ctrl+Shift+S', run: () => WV.saveAll(), enabled: () => WV.tabs.hasDirty() },
					'-',
					{ label: '기본 설정', run: () => WV.preferences.open() },
					{ label: '현재 탭 닫기', run: closeActiveTab, enabled: () => !!WV.tabs.active() },
					{ label: '모든 탭 닫기', run: () => WV.tabs.closeAll(), enabled: () => WV.tabs.list.length > 0 }
				]
			},
			{
				label: '편집',
				items: [
					WV.editMenu.menuBarAction('undo', '실행 취소', 'Ctrl+Z'),
					WV.editMenu.menuBarAction('redo', '다시 실행', 'Ctrl+Y'),
					'-',
					WV.editMenu.menuBarEntry('cut', '잘라내기', 'Ctrl+X'),
					WV.editMenu.menuBarEntry('copy', '복사', 'Ctrl+C'),
					WV.editMenu.menuBarEntry('paste', '붙여넣기', 'Ctrl+V'),
					WV.editMenu.menuBarAction('clear', '지우기', 'Delete'),
					'-',
					WV.editMenu.menuBarAction('find', '찾기', 'Ctrl+F'),
					WV.editMenu.menuBarAction('replace', '바꾸기', 'Ctrl+H'),
					'-',
					WV.editMenu.menuBarAction('selectAll', '모두 선택', 'Ctrl+A')
				]
			},
			{
				label: '보기',
				// Asked for each time the menu opens: it depends on the window's width
				get items() {
					return [
						...WV.app.paneItems(),
						'-',
						{
							label: '다크 모드',
							run: () => WV.theme.toggle(),
							checked: () => WV.theme.isDark()
						},
						{
							label: '자동 줄 바꿈',
							run: () => { WV.settings.wordWrap = !WV.settings.wordWrap; },
							checked: () => WV.settings.wordWrap
						}
					];
				}
			},
			{
				label: '터미널',
				items: [
					{ label: '새 터미널', run: () => WV.terminalPanel.newTerminal() },
					{
						label: '터미널 패널',
						shortcut: 'Ctrl+`',
						run: () => WV.terminalPanel.toggle(),
						checked: () => !WV.terminalPanel.element.hidden
					}
				]
			},
			{
				label: '도움말',
				items: [
					{ label: '환영합니다', run: () => WV.tabs.open(WV.WELCOME_URI) },
					{ label: 'WikiVault 통계', run: () => WV.tabs.open(WV.uri.wiki(WV.CONST.HOME_WIKI, WV.CONST.STATS_PAGE)) },
					{ label: '위키백과 도움말', run: () => WV.tabs.open(WV.uri.wiki('kowiki', '도움말:목차')) },
					'-',
					{ label: '정보', run: () => this.showAbout() }
				]
			}
		];
	}
};
