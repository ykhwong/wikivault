// Status bar (design §12).
//
// Every item with a number opens a box above it with a click, which reads the numbers again
// and has the refresh icon (70-status-popup.js); nothing is refreshed by a click on the item.
//
// Left: 바로 가기, links to kowiki's community pages (70-shortcuts.js), then
// "전체 일반 문서 N개", the articles of kowiki, from the server (database replica, kept
// there for a minute). Read at the start and when the box opens. The box has the number
// without redirects and a link to 특수:통계, whose number differs: pages without links are
// counted here.
//
// Right: "AI 오늘 N회 사용", AI translations and searches for sources together, and which of
// them is used up; hidden without a WikiVault login. The two are counted apart, and the box
// shows what is left of each (59-translate-quota.js). Read at the start, after every use, after
// a login or logout, when the window gets focus again and when the box opens.
// It stands right of the cursor position, which comes and goes, so that it keeps its place.
//
// Then unread notification counts of the kowiki account.
// Echo has two sections: 'alert' (bell) is shown as 중요 알림, 'message' (tray) as 알림.
// Refreshed every few minutes and when the window gets focus again.
// A click opens that section's box, like Wikipedia's (71-notifications.js); its
// 모든 알림 opens 특수:알림 as a tab (meta=notifications list, 56-special-lists.js).
//
// Cursor position of the active tab's source editor, like VS Code's "Ln 12, Col 5
// (3 selected)": WV.SourceEditor. Views offer the editor with cursorEditor(); hidden in
// read mode, the visual editor and tabs without an editor. A click asks for a line
// to go to (VS Code: Go to Line).
//
// In a narrow window the buttons of the drawers come first (탐색기, 개요, 최근 바뀜); on a phone
// they and the notifications are all there is, as large buttons (31-narrow-styles.js), and the
// numbers are at the end of the ☰, each on its line (notes()).

WV.statusbar = {
	element: null,
	timer: null,
	lastRefresh: 0,
	articleCounts: null, // { total, nonRedirects, countedAt }, the last ones read
	articlesRunning: null,
	ARTICLES_TIMEOUT_MS: 45 * 1000,
	ARTICLES_MIN_SPIN_MS: 600, // a quick (cached) answer still shows that the click worked

	create() {
		const item = (section, icon, label) => {
			const count = WV.h('span', { class: 'wv2-status-count' }, '–');
			const button = WV.h('button', {
				type: 'button',
				class: 'wv2-status-item wv2-status-notif',
				hidden: true,
				title: label + ' 보기',
				'aria-haspopup': 'dialog',
				'aria-expanded': 'false',
				onclick: () => WV.notifPopup.toggle(section, button)
			}, WV.icon(icon), WV.h('span', { class: 'wv2-status-long' }, label + ':'), WV.h('span', { class: 'wv2-status-short' }, label),
			count, WV.h('span', { class: 'wv2-status-long' }, '건'));
			return { button, count };
		};
		this.alert = item('alert', 'bell', '중요 알림');
		this.message = item('message', 'tray', '알림');
		this.cursorButton = WV.h('button', {
			type: 'button',
			class: 'wv2-status-item wv2-status-cursor',
			hidden: true,
			title: '줄로 이동',
			onclick: () => this.goToLine()
		});
		this.quotas = [WV.translateQuota, WV.citeQuota];
		this.aiButton = WV.h('button', {
			type: 'button',
			class: 'wv2-status-item wv2-status-ai',
			hidden: true,
			'aria-haspopup': 'dialog',
			'aria-expanded': 'false',
			onclick: () => WV.infoPopup.toggle(this.aiBox, this.aiButton)
		});
		this.articlesButton = WV.h('button', {
			type: 'button',
			class: 'wv2-status-item wv2-article-count',
			title: '문서 수 보기',
			'aria-haspopup': 'dialog',
			'aria-expanded': 'false',
			onclick: () => WV.infoPopup.toggle(this.articlesBox, this.articlesButton)
		}, '전체 일반 문서 –');
		// The sidebars of a narrow window (WV.drawers, 42-narrow.js; hidden in a wide one)
		this.panes = [['explorer', 'explorer', '탐색기'], ['outline', 'outline', '개요'], ['changes', 'changes', '최근 바뀜']].map(([name, icon, label]) => {
			const button = WV.h('button', {
				type: 'button',
				class: 'wv2-status-item wv2-status-pane',
				'aria-expanded': 'false',
				onclick: () => WV.drawers.toggle(name)
			}, WV.icon(icon), label);
			WV.events.on('drawers', (current) => {
				button.classList.toggle('wv2-selected', current === name);
				button.setAttribute('aria-expanded', String(current === name));
			});
			return button;
		});
		this.element = WV.h('footer', { class: 'wv2-statusbar' },
			...this.panes,
			WV.shortcuts.button(),
			this.articlesButton,
			WV.h('span', { class: 'wv2-statusbar-spacer' }),
			this.cursorButton,
			this.aiButton,
			this.alert.button,
			this.message.button
		);
		return this.element;
	},

	start() {
		this.startCursor();
		this.refreshArticles();
		if (mw.user.isAnon()) return;
		this.quotas.forEach((quota) => {
			WV.events.on(quota.EVENT, () => this.showAi());
			quota.refresh();
		});
		WV.events.on('login', () => this.quotas.forEach((quota) => quota.refresh()));
		this.refresh();
		this.timer = setInterval(() => this.refresh(), WV.CONST.NOTIFICATION_REFRESH_MS);
		window.addEventListener('focus', () => {
			if (Date.now() - this.lastRefresh > 30 * 1000) this.refresh();
			this.quotas.forEach((quota) => quota.refreshIfStale());
		});
	},

	/** The numbers as lines of text, for the ☰ of a phone */
	notes() {
		const counts = this.articleCounts;
		return this.quotas.filter((quota) => quota.current).map((quota) => quota.label(quota.current)).concat(
			'전체 일반 문서 ' + (counts ? this.pages(counts.total) + ' (넘겨주기 제외 ' + this.pages(counts.nonRedirects) + ')' : '–'));
	},

	// --- Article counts ---

	pages: (n) => n.toLocaleString('ko-KR') + '개',

	/** @returns {Promise<boolean>} whether they could be read; a call while they are read shares it */
	refreshArticles() {
		if (!this.articlesRunning) {
			this.articlesRunning = this.loadArticles().finally(() => {
				this.articlesRunning = null;
			});
		}
		return this.articlesRunning;
	},

	async loadArticles() {
		const spin = new Promise((resolve) => setTimeout(resolve, this.ARTICLES_MIN_SPIN_MS));
		let done = false;
		try {
			const res = await fetch(WV.CONST.MAIN_URI + WV.CONST.API.ARTICLE_COUNT, {
				signal: AbortSignal.timeout(this.ARTICLES_TIMEOUT_MS)
			});
			if (!res.ok) throw new Error('HTTP ' + res.status);
			this.showArticles(await res.json());
			done = true;
		} catch (e) {
			console.warn('WikiVault v2: failed to load article counts', e);
		}
		await spin;
		return done;
	},

	showArticles({ total, nonRedirects, countedAt }) {
		if (![total, nonRedirects, countedAt].every(Number.isFinite)) throw new Error('Unexpected answer');
		this.articleCounts = { total, nonRedirects, countedAt };
		this.articlesButton.textContent = '전체 일반 문서 ' + this.pages(total);
		WV.infoPopup.draw(this.articlesBox);
	},

	articlesBox: {
		label: '한국어 위키백과 문서 수',
		align: 'left',
		readAt: () => WV.statusbar.articleCounts && WV.statusbar.articleCounts.countedAt,
		refresh: () => WV.statusbar.refreshArticles(),
		content() {
			const { articleCounts: counts, pages } = WV.statusbar;
			const row = (label, n) => WV.h('div', { class: 'wv2-info-row' },
				WV.h('span', null, label), WV.h('span', { class: 'wv2-info-value' }, counts ? pages(n(counts)) : '–'));
			return [
				row('전체 일반 문서', (c) => c.total),
				row('넘겨주기 제외', (c) => c.nonRedirects),
				row('넘겨주기', (c) => c.total - c.nonRedirects),
				WV.h('p', { class: 'wv2-info-note' }, '막다른 문서를 포함하므로 특수:통계의 문서 수와 다를 수 있습니다.')
			];
		},
		foot() {
			const page = WV.CONST.WIKI_STATISTICS_PAGE;
			const link = WV.tabLink(WV.uri.wiki(WV.CONST.HOME_WIKI, page), WV.wikiUrl(WV.CONST.HOME_WIKI, page),
				{ class: 'wv2-notif-foot-button' }, WV.icon('chart'), page + ' 열기');
			link.addEventListener('click', () => WV.statusPopup.close());
			return [link];
		}
	},

	// --- AI translations and searches today ---

	showAi() {
		const known = this.quotas.filter((quota) => quota.current);
		this.aiButton.hidden = !known.length;
		if (known.length) {
			this.aiButton.textContent = this.aiLabel();
			this.aiButton.title = known.map((quota) => quota.label(quota.current)).concat('누르면 자세히 봅니다.').join('\n');
			this.aiButton.classList.toggle('wv2-status-warning', known.some((quota) => quota.unavailable(quota.current)));
		}
		if (known.length) WV.infoPopup.draw(this.aiBox);
		else if (WV.statusPopup.isOpen(this.aiButton)) WV.statusPopup.close(); // login lost
	},

	/** "AI 오늘 8회 사용", "AI 오늘 15회 사용 · 번역 소진" */
	aiLabel() {
		const names = (states) => this.quotas
			.filter((quota) => quota.current && states.includes(quota.current.state))
			.map((quota) => quota.SHORT);
		const usedUp = names(['used_up']);
		const refused = names(['not_allowed', 'blocked']);
		if (refused.length === this.quotas.length) return 'AI 사용 불가';
		// One of them could not be read: no sum
		const all = this.quotas.every((quota) => quota.current);
		return [
			all ? 'AI 오늘 ' + this.quotas.reduce((sum, quota) => sum + quota.current.used, 0) + '회 사용' : 'AI 사용량',
			usedUp.length ? usedUp.join('·') + ' 소진' : null,
			refused.length ? refused.join('·') + ' 사용 불가' : null
		].filter(Boolean).join(' · ');
	},

	aiBox: {
		label: 'AI 사용량',
		align: 'right',
		// Of the older one: both are at least as new as this
		readAt() {
			const times = WV.statusbar.quotas.filter((quota) => quota.current).map((quota) => quota.readAt);
			return times.length ? Math.min(...times) : null;
		},
		async refresh() {
			const answers = await Promise.all(WV.statusbar.quotas.map((quota) => quota.refresh()));
			return answers.every(Boolean);
		},
		content() {
			const { quotas } = WV.statusbar;
			const rows = quotas.map((quota) => {
				const now = quota.current;
				return WV.h('div', { class: 'wv2-info-quota' },
					WV.h('div', { class: 'wv2-info-row' },
						WV.h('span', null, quota.NAME),
						WV.h('span', { class: 'wv2-info-value' + (quota.unavailable(now) ? ' wv2-info-none' : '') }, now ? quota.left(now) : '–')),
					// Fills up with what was used
					now && now.limit ? WV.h('div', { class: 'wv2-info-meter' + (quota.unavailable(now) ? ' wv2-info-none' : ''), 'aria-hidden': 'true' },
						WV.h('div', { style: { width: Math.min(100, now.used / now.limit * 100) + '%' } })) : null,
					now ? quota.details(now).map((line) => WV.h('p', { class: 'wv2-info-note' }, line)) : null);
			});
			if (quotas.some((quota) => quota.current && quota.current.limit)) {
				rows.push(WV.h('p', { class: 'wv2-info-note' }, '매일 0시(한국 시간)에 초기화됩니다.'));
			}
			return rows;
		}
	},

	// --- Notifications ---

	async refresh() {
		this.lastRefresh = Date.now();
		try {
			const res = await new mw.Api().get({
				action: 'query',
				meta: 'notifications',
				notprop: 'count',
				notsections: 'alert|message',
				notgroupbysection: 1,
				formatversion: 2
			});
			const n = (res.query && res.query.notifications) || {};
			this.show(this.alert, n.alert);
			this.show(this.message, n.message);
		} catch (e) {
			console.warn('WikiVault v2: failed to load notification counts', e);
		}
	},

	show(item, section) {
		if (!section) return;
		const count = Number(section.rawcount !== undefined ? section.rawcount : section.count) || 0;
		item.count.textContent = String(count);
		item.count.classList.toggle('wv2-zero', !count);
		item.button.hidden = false;
	},

	// --- Cursor position ---

	startCursor() {
		const schedule = () => this.scheduleCursor();
		// CodeMirror and textareas: the page's own selection, keys and clicks.
		document.addEventListener('selectionchange', schedule);
		['keyup', 'mouseup', 'input'].forEach((name) => document.addEventListener(name, schedule, true));
		['cursor', 'tabs', 'outline'].forEach((name) => WV.events.on(name, schedule));
		this.updateCursor();
	},

	scheduleCursor() {
		// Once per burst of events, after the editor has handled them
		if (this.cursorTimer) return;
		this.cursorTimer = setTimeout(() => {
			this.cursorTimer = null;
			this.updateCursor();
		}, 0);
	},

	activeEditor() {
		const tab = WV.tabs.active();
		const view = tab && tab.view;
		return (view && typeof view.cursorEditor === 'function' && view.cursorEditor()) || null;
	},

	updateCursor() {
		const editor = this.activeEditor();
		let cursor = null;
		try {
			cursor = editor && editor.getCursor ? editor.getCursor() : null;
		} catch (e) {
			cursor = null; // editor still loading or being torn down
		}
		if (!cursor) {
			this.cursorButton.hidden = true;
			return;
		}
		const text = 'Ln ' + cursor.line + ', Col ' + cursor.col + (cursor.selected ? ' (' + cursor.selected + ' selected)' : '');
		if (this.cursorButton.textContent !== text) this.cursorButton.textContent = text;
		this.cursorButton.hidden = false;
	},

	async goToLine() {
		const editor = this.activeEditor();
		const cursor = editor && editor.getCursor ? editor.getCursor() : null;
		if (!cursor) return;
		const answer = await WV.dialog.prompt('이동할 줄 번호 (1–' + cursor.lines + ')', {
			title: '줄로 이동',
			value: String(cursor.line),
			okLabel: '이동'
		});
		if (answer === null) return;
		const line = parseInt(answer, 10);
		if (!Number.isFinite(line)) return;
		// The tab may have changed while the dialog was open
		if (this.activeEditor() !== editor) return;
		editor.goToLine(Math.max(1, Math.min(line, cursor.lines)));
		this.scheduleCursor();
	}
};
