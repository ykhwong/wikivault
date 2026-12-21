// Status bar (design §12): unread notification counts of the kowiki account.
// Echo has two sections: 'alert' (bell) is shown as 중요 알림, 'message' (tray) as 알림.
// Refreshed every few minutes and when the window gets focus again.
// A click opens that section's box, like Wikipedia's (71-notifications.js); its
// 모든 알림 opens 특수:알림 as a tab (meta=notifications list, 56-special-lists.js).
//
// Cursor position of the active tab's source editor, like VS Code's "Ln 12, Col 5
// (3 selected)": CodeMirror (WV.SourceEditor) and kowiki's 2017 wikitext editor in
// its iframe (WV.FrameEditor). Views offer the editor with cursorEditor(); hidden in
// read mode, the visual editor and tabs without an editor. A click asks for a line
// to go to (VS Code: Go to Line).

WV.statusbar = {
	element: null,
	timer: null,
	lastRefresh: 0,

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
		this.element = WV.h('footer', { class: 'wv2-statusbar' },
			WV.h('span', { class: 'wv2-status-item', style: { cursor: 'default' } }, 'WikiVault ' + WV.CONST.VERSION),
			WV.h('span', { class: 'wv2-statusbar-spacer' }),
			this.cursorButton,
			this.alert.button,
			this.message.button
		);
		return this.element;
	},

	start() {
		this.startCursor();
		if (mw.user.isAnon()) return;
		this.refresh();
		this.timer = setInterval(() => this.refresh(), WV.CONST.NOTIFICATION_REFRESH_MS);
		window.addEventListener('focus', () => {
			if (Date.now() - this.lastRefresh > 30 * 1000) this.refresh();
		});
	},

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
		// The iframe editor reports its moves itself (WV.FrameEditor → 'cursor').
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
