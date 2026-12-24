// Notification popups of the status bar (70-statusbar.js), like Wikipedia's own:
// 중요 알림 = Echo's 'alert' section, 알림 = 'message' (Notices). A click on either
// opens a small box above it with the latest notifications of that section:
//   heading + 모두 읽음으로 표시 (action=echomarkread all + sections)
//   rows: icon, header, body, secondary links, time, read/unread dot
//         (a click on a row marks it read and opens its link as a tab when it can)
//   footer: 모든 알림 (특수:알림 tab) and 알림 환경 설정 (a browser tab: DENY)
// Opening a box marks the section seen (action=echomarkseen), as Wikipedia does.
// Only the home wiki (kowiki) account's local notifications.

WV.notifPopup = {
	LIMIT: 25,
	SECTIONS: {
		alert: { label: '중요 알림', empty: '중요 알림이 없습니다.' },
		message: { label: '알림', empty: '알림이 없습니다.' }
	},
	el: null,
	section: null,
	anchor: null,
	token: 0,

	api() {
		return new mw.Api();
	},

	toggle(section, anchor) {
		if (this.el && this.section === section) {
			this.close();
			return;
		}
		this.open(section, anchor);
	},

	open(section, anchor) {
		this.close();
		this.section = section;
		this.anchor = anchor;
		const info = this.SECTIONS[section];
		this.markAllButton = WV.h('button', {
			type: 'button',
			class: 'wv2-notif-link',
			hidden: true,
			onclick: () => this.markAllRead()
		}, '모두 읽음으로 표시');
		this.listEl = WV.h('div', { class: 'wv2-notif-list' },
			WV.h('div', { class: 'wv2-notif-status' }, WV.loading.bar()));
		this.el = WV.h('div', { class: 'wv2-notif-popup', role: 'dialog', 'aria-label': info.label },
			WV.h('div', { class: 'wv2-notif-head' },
				WV.h('strong', null, info.label),
				this.markAllButton),
			this.listEl,
			WV.h('div', { class: 'wv2-notif-foot' },
				WV.h('button', {
					type: 'button',
					class: 'wv2-notif-foot-button',
					onclick: async () => {
						this.close();
						// The wiki's own name (특수:알림), so it is the same tab as from anywhere else
						await WV.special.aliases(WV.CONST.HOME_WIKI).catch(() => {});
						WV.tabs.open(WV.special.uri(WV.CONST.HOME_WIKI, 'Notifications'));
					}
				}, WV.icon('tray'), '모든 알림'),
				WV.h('a', {
					class: 'wv2-notif-foot-button',
					href: WV.wikiUrl(WV.CONST.HOME_WIKI, 'Special:Preferences') + '#mw-prefsection-echo',
					target: '_blank',
					rel: 'noopener',
					title: '알림 환경 설정 (새 브라우저 탭)',
					onclick: () => this.close()
				}, '환경 설정')));
		(document.getElementById('wv2-root') || document.body).appendChild(this.el);
		anchor.classList.add('wv2-selected');
		this.place();
		this.onDocDown = (e) => {
			if (!this.el.contains(e.target) && !anchor.contains(e.target)) this.close();
		};
		this.onKey = (e) => {
			if (e.key === 'Escape') this.close();
		};
		this.onResize = () => this.place();
		document.addEventListener('mousedown', this.onDocDown, true);
		document.addEventListener('keydown', this.onKey, true);
		window.addEventListener('resize', this.onResize);
		this.load();
	},

	// Above the status bar item, right edges together, inside the window
	place() {
		if (!this.el || !this.anchor) return;
		const r = this.anchor.getBoundingClientRect();
		this.el.style.bottom = Math.max(4, window.innerHeight - r.top + 2) + 'px';
		this.el.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
	},

	close() {
		if (!this.el) return;
		this.token++;
		this.el.remove();
		this.el = null;
		if (this.anchor) this.anchor.classList.remove('wv2-selected');
		document.removeEventListener('mousedown', this.onDocDown, true);
		document.removeEventListener('keydown', this.onKey, true);
		window.removeEventListener('resize', this.onResize);
		this.section = null;
		this.anchor = null;
	},

	async load() {
		const token = ++this.token;
		const section = this.section;
		let res;
		try {
			res = await this.api().get({
				action: 'query',
				meta: 'notifications',
				notsections: section,
				notprop: 'list|count',
				notformat: 'model',
				notlimit: this.LIMIT,
				formatversion: 2
			});
		} catch (e) {
			if (token !== this.token) return;
			this.listEl.replaceChildren(WV.h('div', { class: 'wv2-notif-status' },
				'알림을 불러오지 못했습니다. (' + ((e && e.message) || e) + ')'));
			return;
		}
		if (token !== this.token) return;
		const n = (res.query && res.query.notifications) || {};
		// Echo picks the latest ones but lists them oldest first: newest on top here
		this.items = (n.list || []).sort((a, b) => this.timeOf(b) - this.timeOf(a));
		this.render();
		this.markSeen(section);
	},

	render() {
		const info = this.SECTIONS[this.section];
		if (!this.items.length) {
			this.listEl.replaceChildren(WV.h('div', { class: 'wv2-notif-status' }, info.empty));
		} else {
			this.listEl.replaceChildren(...this.items.map((item) => this.row(item)));
		}
		this.markAllButton.hidden = !this.items.some((item) => !item.read);
	},

	row(item) {
		const model = item['*'] || {};
		const links = model.links || {};
		const primary = links.primary && links.primary.url;
		const unread = !item.read;

		const icon = model.iconUrl
			? WV.h('img', { class: 'wv2-notif-icon', src: model.iconUrl, alt: '' })
			: WV.h('span', { class: 'wv2-notif-icon' });
		const header = WV.h('div', { class: 'wv2-notif-header' });
		header.innerHTML = model.header || item.type || ''; // notification text from the wiki
		const parts = [header];
		if (model.body) {
			const body = WV.h('div', { class: 'wv2-notif-body' });
			body.innerHTML = model.body;
			parts.push(body);
		}
		const secondary = (links.secondary || []).filter((l) => l && l.url && l.label).slice(0, 3);
		const meta = WV.h('div', { class: 'wv2-notif-meta' },
			...secondary.map((l) => WV.h('a', {
				class: 'wv2-notif-secondary',
				href: l.url,
				title: l.tooltip || l.description || null,
				onclick: (e) => {
					e.stopPropagation();
					e.preventDefault();
					this.follow(item, l.url);
				}
			}, l.label)),
			WV.h('span', { class: 'wv2-notif-time', title: this.fullTime(item) }, this.relativeTime(item)));
		parts.push(meta);

		const dot = WV.h('button', {
			type: 'button',
			class: 'wv2-notif-dot' + (unread ? ' wv2-notif-dot-unread' : ''),
			title: unread ? '읽음으로 표시' : '읽지 않음으로 표시',
			'aria-label': unread ? '읽음으로 표시' : '읽지 않음으로 표시',
			onclick: (e) => {
				e.stopPropagation();
				this.setRead(item, unread);
			}
		});
		return WV.h('div', {
			class: 'wv2-notif-item' + (unread ? ' wv2-notif-unread' : '') + (primary ? ' wv2-notif-clickable' : ''),
			onclick: (e) => {
				// links inside the header/body text: follow them the same way
				const a = e.target.closest && e.target.closest('a[href]');
				if (e.ctrlKey || e.metaKey || e.shiftKey) return;
				e.preventDefault();
				const url = a ? a.href : primary;
				if (url) this.follow(item, url);
			}
		}, icon, WV.h('div', { class: 'wv2-notif-main' }, ...parts), dot);
	},

	// Marks the notification read and opens url: as a WikiVault tab when it is a page,
	// special page or diff of the home wiki, otherwise in a browser tab
	follow(item, url) {
		if (!item.read) this.setRead(item, true);
		let clean = url;
		try {
			const u = new URL(url, location.href);
			// Echo's own "mark read on visit" parameters: done here through the API
			u.searchParams.delete('markasread');
			u.searchParams.delete('markasreadwiki');
			clean = u.toString();
		} catch (e) { /* keep url */ }
		this.close();
		const uri = WV.wikiHtml.uriFromUrl(clean, WV.CONST.HOME_WIKI);
		if (uri) WV.redirects.open(uri);
		else WV.openExternal(clean);
	},

	async setRead(item, read) {
		const before = item.read;
		item.read = read ? (item.read || new Date().toISOString()) : undefined;
		if (this.el) this.render();
		try {
			await this.api().postWithToken('csrf', Object.assign({ action: 'echomarkread' },
				read ? { list: item.id } : { unreadlist: item.id }));
		} catch (e) {
			item.read = before;
			if (this.el) this.render();
			WV.notify('알림 상태를 바꾸지 못했습니다. (' + ((e && e.message) || e) + ')', { type: 'error' });
			return;
		}
		WV.statusbar.refresh();
	},

	async markAllRead() {
		const section = this.section;
		const items = this.items || [];
		const before = items.map((item) => item.read);
		items.forEach((item) => {
			if (!item.read) item.read = new Date().toISOString();
		});
		this.render();
		try {
			await this.api().postWithToken('csrf', { action: 'echomarkread', all: 1, sections: section });
		} catch (e) {
			items.forEach((item, i) => {
				item.read = before[i];
			});
			if (this.el && this.section === section) this.render();
			WV.notify('알림을 읽음으로 표시하지 못했습니다. (' + ((e && e.message) || e) + ')', { type: 'error' });
			return;
		}
		WV.statusbar.refresh();
	},

	// Seen (not read): Wikipedia does this when its box opens. Failures do not matter.
	markSeen(section) {
		this.api().postWithToken('csrf', { action: 'echomarkseen', type: section }).catch(() => {});
	},

	timeOf(item) {
		const t = item.timestamp || {};
		if (t.utciso8601) return new Date(t.utciso8601);
		if (t.utcunix) return new Date(Number(t.utcunix) * 1000);
		return null;
	},

	fullTime(item) {
		const d = this.timeOf(item);
		return d ? d.toLocaleString('ko-KR') : '';
	},

	// "방금", "5분", "3시간", "2일", then the date (like Wikipedia's box)
	relativeTime(item) {
		const d = this.timeOf(item);
		if (!d) return '';
		const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
		if (s < 60) return '방금';
		if (s < 3600) return Math.floor(s / 60) + '분';
		if (s < 86400) return Math.floor(s / 3600) + '시간';
		if (s < 7 * 86400) return Math.floor(s / 86400) + '일';
		const sameYear = d.getFullYear() === new Date().getFullYear();
		return d.toLocaleDateString('ko-KR', sameYear ? { month: 'long', day: 'numeric' } : { year: 'numeric', month: 'long', day: 'numeric' });
	}
};
