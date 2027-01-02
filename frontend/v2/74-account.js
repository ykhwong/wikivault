// Account button at the right of the title bar, and the same entries in the ☰ of a phone.
//
// There are two logins: the wiki's own (who edits; fixed when the page was loaded) and
// WikiVault's (OAuth, 24-login.js: AI translation, finding sources, cloud space).
//
//   logged out of the wiki   "로그인", a link to the wiki's login page in a new browser tab
//   logged in to the wiki    the user name and a menu: WikiVault login or logout, and the
//                            user's own page, talk page, contributions, saved pages and
//                            watchlist on kowiki, which need no WikiVault login. A dot on the icon: not logged in to
//                            WikiVault. It is only a hint, as much works without it.
//
// Temporary accounts have a name and pages of their own, but no OAuth: they get the wiki's
// login in the menu instead of WikiVault's.

WV.account = {
	button: null,
	dot: null,
	known: false, // whether the saved WikiVault session was checked
	awaitingWiki: false, // the wiki's login page was opened from here

	/** The user name on the wiki, null when logged out */
	name: () => mw.config.get('wgUserName') || null,

	create() {
		const name = this.name();
		if (!name) {
			this.button = WV.h('a', {
				class: 'wv2-titlebar-button wv2-account wv2-account-anon',
				href: this.wikiLoginUrl(),
				target: '_blank',
				rel: 'noopener',
				title: '위키백과에 로그인 (새 브라우저 탭)',
				onclick: () => this.awaitWikiLogin()
			}, WV.icon('user'), WV.h('span', { class: 'wv2-account-name' }, '로그인'));
			return this.button;
		}
		this.dot = WV.h('span', { class: 'wv2-account-dot', hidden: true });
		this.button = WV.h('button', {
			type: 'button',
			class: 'wv2-titlebar-button wv2-account',
			'aria-haspopup': 'menu',
			onclick: () => WV.popupMenu.toggle(this.button, this.entries(), { align: 'right' })
		},
		WV.h('span', { class: 'wv2-account-icon' }, WV.icon('user'), this.dot),
		WV.h('span', { class: 'wv2-account-name' }, name),
		WV.icon('chevron', 'wv2-account-arrow'));
		this.show();
		WV.events.on('login', () => this.show());
		// No dot before it is known whether the saved session is still good
		WV.auth.whenVerified().then(() => {
			this.known = true;
			this.show();
		});
		return this.button;
	},

	show() {
		const missing = !!this.known && mw.user.isNamed() && !WV.auth.hasSession();
		const label = this.name() + (missing ? ' · WikiVault에 로그인하지 않음' : '');
		this.dot.hidden = !missing;
		this.button.title = label;
		this.button.setAttribute('aria-label', '계정: ' + label);
	},

	/** For WV.popupMenu */
	entries() {
		return [...this.loginEntries(), '-', ...this.pageEntries(), ...this.listEntries(), ...this.logoutEntries()];
	},

	loginEntries() {
		if (!mw.user.isNamed()) {
			return [{
				label: '위키백과 로그인',
				icon: 'openOut',
				href: this.wikiLoginUrl(),
				run: () => {
					WV.openExternal(this.wikiLoginUrl());
					this.awaitWikiLogin();
				}
			}];
		}
		return WV.auth.hasSession()
			? [{ label: 'WikiVault 로그인됨', checked: true, enabled: false }]
			: [{ label: 'WikiVault 로그인', run: () => this.login() }];
	},

	logoutEntries() {
		return WV.auth.hasSession() ? ['-', { label: 'WikiVault 로그아웃', run: () => this.logout() }] : [];
	},

	/** Always those of kowiki, whatever wiki the active tab is of */
	pageEntries() {
		const wiki = WV.CONST.HOME_WIKI;
		const name = this.name();
		const namespaces = mw.config.get('wgFormattedNamespaces');
		const page = (label, ns) => {
			const title = namespaces[ns] + ':' + name;
			return { label, href: WV.wikiUrl(wiki, title), run: () => WV.redirects.open(WV.uri.wiki(wiki, title)) };
		};
		return [
			page('사용자 문서', 2),
			page('토론', 3),
			{
				label: '기여',
				href: WV.wikiUrl(wiki, 'Special:Contributions/' + name),
				run: () => WV.special.openAbout(wiki, 'Contributions', name)
			}
		];
	},

	/** What the wiki keeps for the user (57-saved-pages.js, 57-watchlist.js); temporary accounts have neither */
	listEntries() {
		if (!mw.user.isNamed()) return [];
		const wiki = WV.CONST.HOME_WIKI;
		const list = (label, real) => ({ label, href: WV.wikiUrl(wiki, 'Special:' + real), run: () => WV.special.openPage(wiki, real) });
		return ['-', list('저장된 항목', 'Saved'), list('주시문서에 대한 바뀜 목록', 'Watchlist')];
	},

	/** For the ☰ of a phone (sheetExtras, 80-shell.js): the entries folded under the name */
	sheetItem(menubar) {
		const name = this.name();
		if (!name) {
			return {
				label: '위키백과 로그인',
				run: () => {
					WV.openExternal(this.wikiLoginUrl());
					this.awaitWikiLogin();
				}
			};
		}
		// The menu bar asks with functions what the small menus have as values
		return menubar.sheetGroup('계정: ' + name, () => this.entries().map((item) => (item === '-' ? item : {
			label: item.label,
			run: item.run,
			tooltip: null,
			checked: item.checked ? () => true : null
		})));
	},

	// --- WikiVault ---

	/** Call it from a click: it opens a popup at once */
	async login() {
		const title = 'WikiVault 로그인';
		let session;
		try {
			session = await WV.auth.login();
		} catch (e) {
			await WV.dialog.alert('로그인하지 못했습니다: ' + ((e && e.message) || e), { title });
			return;
		}
		if (WV.auth.hasSession()) {
			WV.notify(session.username + ' 님으로 WikiVault에 로그인했습니다.', { type: 'success' });
		} else {
			// shared/auth.js keeps no session of another account
			await WV.dialog.alert('로그인 창에서 승인한 계정(' + session.username + ')이 지금 위키백과에 로그인한 계정(' +
				this.name() + ')과 다릅니다. 같은 계정으로 다시 로그인해 주세요.', { title });
		}
	},

	logout() {
		WV.auth.logout();
		WV.notify('WikiVault에서 로그아웃했습니다. 위키백과 로그인은 그대로입니다.', { type: 'success' });
	},

	// --- The wiki ---

	wikiLoginUrl: () => WV.wikiUrl(WV.CONST.HOME_WIKI, 'Special:UserLogin'),

	/** The page knows its user from when it was loaded: back from the login page, offer to load it again */
	awaitWikiLogin() {
		if (this.awaitingWiki) return;
		this.awaitingWiki = true;
		const onFocus = async () => {
			let user;
			try {
				const res = await new mw.Api().get({ action: 'query', meta: 'userinfo', formatversion: 2 });
				user = res.query.userinfo;
			} catch (e) {
				return; // asked again at the next focus
			}
			if (!this.awaitingWiki || user.anon || user.temp || user.name === this.name()) return;
			this.awaitingWiki = false;
			window.removeEventListener('focus', onFocus);
			const ok = await WV.dialog.confirm(user.name + ' 님으로 위키백과에 로그인했습니다. WikiVault에 적용하려면 페이지를 새로 고쳐야 합니다. 열린 탭은 다시 열립니다.', {
				title: '위키백과 로그인', okLabel: '새로 고침', cancelLabel: '나중에'
			});
			if (ok) location.reload();
		};
		window.addEventListener('focus', onFocus);
	}
};
