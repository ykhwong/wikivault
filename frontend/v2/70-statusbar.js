// Status bar (design §12).
//
// Left: article counts of kowiki, "전체 일반 문서 N개 (넘겨주기 제외 N개)", from the
// server (database replica, kept there for a minute). Read once at the start, then only
// with the refresh icon. Pages without links are counted too (unlike 특수:통계); the
// tooltip says so and gives the time of the count.
//
// Right: AI translations left today, "AI 번역 7/10회 남음" (59-translate-quota.js); hidden
// without a WikiVault login. Read at the start, after every translation and when the window
// gets focus again; a click reads it again. It stands right of the cursor position, which
// comes and goes, so that it keeps its place.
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

WV.statusbar = {
	element: null,
	timer: null,
	lastRefresh: 0,
	articlesLoading: false,
	ARTICLES_TIMEOUT_MS: 45 * 1000,
	ARTICLES_MIN_SPIN_MS: 600, // a quick (cached) answer still shows that the click worked

	create() {
		const item = (section, icon, label) => {
			const count = WV.h('span', null, '–');
			const button = WV.h('button', {
				type: 'button',
				class: 'wv2-status-item',
				hidden: true,
				title: label + ' 보기',
				'aria-haspopup': 'dialog',
				onclick: () => WV.notifPopup.toggle(section, button)
			}, WV.icon(icon), label + ': ', count, '건');
			return { button, count };
		};
		this.alert = item('alert', 'bell', '중요 알림');
		this.message = item('message', 'tray', '알림');
		this.cursorButton = WV.h('button', {
			type: 'button',
			class: 'wv2-status-item',
			hidden: true,
			title: '줄로 이동',
			onclick: () => this.goToLine()
		});
		this.quota = WV.h('button', {
			type: 'button',
			class: 'wv2-status-item wv2-status-quota',
			hidden: true,
			onclick: () => this.refreshQuota()
		});
		this.articlesTotal = WV.h('span', null, '전체 일반 문서 –');
		this.articlesNonRedirects = WV.h('span', { class: 'wv2-article-nonredirects' });
		this.articles = WV.h('span', { class: 'wv2-status-item wv2-article-count' }, this.articlesTotal, this.articlesNonRedirects);
		this.articlesRefresh = WV.h('button', {
			type: 'button',
			class: 'wv2-status-item wv2-article-refresh',
			title: '문서 수 갱신',
			'aria-label': '문서 수 갱신',
			onclick: () => this.refreshArticles(true)
		}, WV.icon('refresh'));
		this.element = WV.h('footer', { class: 'wv2-statusbar' },
			this.articles,
			this.articlesRefresh,
			WV.h('span', { class: 'wv2-statusbar-spacer' }),
			this.cursorButton,
			this.quota,
			this.alert.button,
			this.message.button
		);
		return this.element;
	},

	start() {
		this.startCursor();
		this.refreshArticles();
		if (mw.user.isAnon()) return;
		WV.events.on('quota', (quota) => this.showQuota(quota));
		WV.translateQuota.refresh();
		this.refresh();
		this.timer = setInterval(() => this.refresh(), WV.CONST.NOTIFICATION_REFRESH_MS);
		window.addEventListener('focus', () => {
			if (Date.now() - this.lastRefresh > 30 * 1000) this.refresh();
			WV.translateQuota.refreshIfStale();
		});
	},

	// --- Article counts ---

	/** @param {boolean} [clicked] the user asked for it: say so when it fails */
	async refreshArticles(clicked) {
		if (this.articlesLoading) return;
		this.articlesLoading = true;
		this.articlesRefresh.setAttribute('aria-busy', 'true');
		const spin = new Promise((resolve) => setTimeout(resolve, this.ARTICLES_MIN_SPIN_MS));
		try {
			const res = await fetch(WV.CONST.MAIN_URI + WV.CONST.API.ARTICLE_COUNT, {
				signal: AbortSignal.timeout(this.ARTICLES_TIMEOUT_MS)
			});
			if (!res.ok) throw new Error('HTTP ' + res.status);
			this.showArticles(await res.json());
		} catch (e) {
			console.warn('WikiVault v2: failed to load article counts', e);
			// Counts shown before stay, with the time they were counted
			if (!this.articles.title) this.articles.title = '문서 수를 불러오지 못했습니다. 오른쪽 아이콘을 누르면 다시 조회합니다.';
			if (clicked) WV.notify('문서 수를 갱신하지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error', tag: 'wv2-article-count' });
		}
		await spin;
		this.articlesRefresh.removeAttribute('aria-busy');
		this.articlesLoading = false;
	},

	showArticles({ total, nonRedirects, countedAt }) {
		if (![total, nonRedirects, countedAt].every(Number.isFinite)) throw new Error('Unexpected answer');
		const count = (n) => n.toLocaleString('ko-KR') + '개';
		const time = new Date(countedAt).toLocaleString('ko-KR', {
			month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
		});
		this.articlesTotal.textContent = '전체 일반 문서 ' + count(total);
		this.articlesNonRedirects.textContent = '(넘겨주기 제외 ' + count(nonRedirects) + ')';
		this.articles.title = [
			'한국어 위키백과의 일반 문서 이름공간에 있는 모든 문서 수입니다. 넘겨주기를 제외하면 ' + count(nonRedirects) + '입니다.',
			'두 수치 모두 막다른 문서를 포함하므로 특수:통계의 문서 수와 다를 수 있습니다.',
			time + ' 조회'
		].join('\n');
	},

	// --- AI translations left today ---

	showQuota(quota) {
		this.quota.hidden = !quota;
		if (!quota) return;
		this.quota.textContent = WV.translateQuota.label(quota);
		this.quota.title = WV.translateQuota.tooltip(quota);
		this.quota.classList.toggle('wv2-status-warning', WV.translateQuota.unavailable(quota));
	},

	async refreshQuota() {
		if (this.quota.getAttribute('aria-busy')) return;
		this.quota.setAttribute('aria-busy', 'true');
		const quota = await WV.translateQuota.refresh();
		this.quota.removeAttribute('aria-busy');
		// Still shown without an answer: the server could not be asked (a lost login hides it)
		if (!quota && !this.quota.hidden) WV.notify('남은 AI 번역 횟수를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error', tag: 'wv2-translate-quota' });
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
