// Status bar (design §12): unread notification counts of the kowiki account.
// Echo has two sections: 'alert' (bell) is shown as 중요 알림, 'message' (tray) as 알림.
// Refreshed every few minutes and when the window gets focus again.
// Special:Notifications cannot be shown in a frame (X-Frame-Options), so a click
// opens it in a new browser tab.

WV.statusbar = {
	element: null,
	timer: null,
	lastRefresh: 0,

	create() {
		const item = (icon, label) => {
			const count = WV.h('span', null, '–');
			const button = WV.h('button', {
				type: 'button',
				class: 'wv2-status-item',
				hidden: true,
				onclick: () => WV.openExternal(WV.wikiUrl('kowiki', 'Special:Notifications'))
			}, WV.icon(icon), label + ': ', count, '건');
			return { button, count };
		};
		this.alert = item('bell', '중요 알림');
		this.message = item('tray', '알림');
		this.element = WV.h('footer', { class: 'wv2-statusbar' },
			WV.h('span', { class: 'wv2-status-item', style: { cursor: 'default' } }, 'WikiVault ' + WV.CONST.VERSION),
			WV.h('span', { class: 'wv2-statusbar-spacer' }),
			this.alert.button,
			this.message.button
		);
		return this.element;
	},

	start() {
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
	}
};
