// The two marks a user gives a page, as icons in the bar under the tabs (55-page-tools.js):
//   ☆ / ★      주시: the wiki's watchlist (its changes: 57-watchlist.js)
//   bookmark   저장된 항목: the wiki's saved pages (특수:Saved, extension ReadingLists; 57-saved-pages.js)
// Filled: the page has the mark; a click gives or takes it. Both are the wiki's own, kept with the
// account there, and need only the wiki's login: without one they are not shown.
//
// Saved pages are in lists: the default one, and those the user made (모음집). One set of lists
// serves all projects, so a page of enwiki is among them, too. As on the wiki, only articles are
// offered to be saved.

/** The API of the saved pages. A page is { project: 'https://ko.wikipedia.org' or '@local', title } */
WV.savedPages = {
	LOCAL: '@local', // the wiki that is asked

	ERRORS: {
		'readinglists-db-error-duplicate-list': '같은 이름의 모음집이 이미 있습니다.',
		'readinglists-db-error-list-limit': '모음집을 더 만들 수 없습니다.',
		'readinglists-db-error-entry-limit': '이 목록에는 문서를 더 넣을 수 없습니다.',
		'readinglists-db-error-no-such-list': '모음집을 찾을 수 없습니다.',
		'readinglists-db-error-not-own-list': '모음집을 찾을 수 없습니다.',
		'readinglists-db-error-list-deleted': '지워진 모음집입니다.',
		notloggedin: '로그인해야 볼 수 있습니다.'
	},

	errorText(e) {
		return this.ERRORS[e && e.code] || (e && e.message) || String(e);
	},

	/** Nothing was ever saved with this account: it has no lists, which is no error */
	isNew(e) {
		return !!e && e.code === 'readinglists-db-error-not-set-up';
	},

	post(wiki, command, params) {
		return WV.wiki.call(WV.wiki.api(wiki).postWithToken('csrf', Object.assign({ action: 'readinglists', command, formatversion: 2 }, params)));
	},

	/**
	 * The user's lists, the default one among them ({ id, name, default, size, updated }).
	 * @param {{project, title}} [page] only those with this page
	 */
	async lists(wiki, page) {
		const params = Object.assign({ action: 'query', meta: 'readinglists', rllimit: 'max', formatversion: 2 },
			page ? { rlproject: page.project, rltitle: page.title } : { rlsort: 'updated', rldir: 'descending' });
		const found = [];
		let next = {};
		try {
			while (next) {
				const res = await WV.wiki.call(WV.wiki.api(wiki).get(Object.assign({}, params, next)));
				found.push(...((res.query && res.query.readinglists) || []));
				next = res.continue || null;
			}
		} catch (e) {
			if (this.isNew(e)) return [];
			throw e;
		}
		return found;
	},

	/** list: a list's id; none: the default one, which the wiki makes if there is none */
	add(wiki, page, list) {
		return this.post(wiki, 'createentry', { project: page.project, title: page.title, list });
	},

	/** list: only out of this one; none: out of all */
	remove(wiki, page, list) {
		return this.post(wiki, 'deleteentry', { project: page.project, title: page.title, list });
	},

	/**
	 * Takes a page out of all lists, and asks first if it is in lists the user made, as the wiki does.
	 * @param {Object[]} lists those with the page
	 * @returns {Promise<boolean>} whether it was done
	 */
	async removeAsking(wiki, page, lists) {
		const names = lists.filter((l) => !l.default).map((l) => l.name);
		if (names.length) {
			const ok = await WV.dialog.confirm('"' + page.title + '" 문서는 모음집에도 들어 있습니다: ' + names.join(', ') +
				'. 저장된 항목에서 제거하면 이 모음집에서도 빠집니다.', { title: '저장된 항목에서 제거', okLabel: '제거' });
			if (!ok) return false;
		}
		await this.remove(wiki, page);
		return true;
	},

	/** The Wikipedia a project is, or null (another project, or an unknown one) */
	wikiOf(project, wiki) {
		if (project === this.LOCAL) return wiki;
		const host = String(project).replace(/^https?:\/\//, '').replace(/\/.*$/, '');
		const known = Object.keys(WV.CONST.WIKIS).find((w) => WV.CONST.WIKIS[w].host === host);
		if (known) return known;
		const lang = /^([a-z-]+)\.wikipedia\.org$/.exec(host);
		const db = lang && lang[1].replace(/-/g, '_') + 'wiki';
		return db && WV.wiki.exists(db) && WV.wiki.host(db) === host ? db : null;
	}
};

/** Watching and unwatching; a page and its talk page are always watched together */
WV.watching = {
	set(wiki, title, watched) {
		return WV.wiki.call(WV.wiki.api(wiki).postWithToken('watch', {
			action: 'watch', titles: title, unwatch: watched ? undefined : 1, formatversion: 2
		})).then(() => WV.events.emit('watched', wiki, title, watched));
	}
};

WV.PageMarks = class {
	/** @param {WV.PageTools} tools with wiki and, once it is known, doc */
	constructor(tools) {
		this.tools = tools;
		const button = (run) => WV.h('button', { type: 'button', class: 'wv2-tab-action wv2-tab-mark', hidden: true, onclick: run });
		this.watchButton = button(() => this.toggleWatch());
		this.saveButton = button(() => this.toggleSaved());
		// The same page may be open in another tab (its 역사), or be in a list
		this.offs = [
			WV.events.on('watched', (wiki, title, watched) => {
				const { doc } = tools;
				if (!doc || wiki !== tools.wiki || (title !== doc.title && !(doc.associated && doc.associated.title === title))) return;
				doc.watched = watched;
				this.draw();
			}),
			WV.events.on('saved', () => this.loadSaved())
		];
	}

	dispose() {
		this.offs.forEach((off) => off());
		this.disposed = true;
	}

	/** For tools.doc */
	update() {
		const { doc } = this.tools;
		const name = doc.user && !doc.user.anon ? doc.user.name : null;
		const member = !!name && !(mw.util.isTemporaryUser && mw.util.isTemporaryUser(name));
		this.watchButton.hidden = !member;
		this.saveButton.hidden = !member || !doc.exists || doc.ns !== 0;
		this.draw();
		if (!doc.savedIn) this.loadSaved();
	}

	/** Which lists the page is in */
	async loadSaved() {
		const { doc, wiki } = this.tools;
		if (this.disposed || !doc || this.saveButton.hidden) return;
		const asked = this.asked = {};
		try {
			const lists = await WV.savedPages.lists(wiki, this.page());
			if (asked !== this.asked || this.tools.doc !== doc) return;
			doc.savedIn = lists;
		} catch (e) {
			console.warn('WikiVault v2: saved state of a page not loaded', wiki, doc.title, e);
		}
		this.draw();
	}

	page() {
		return { project: WV.savedPages.LOCAL, title: this.tools.doc.title };
	}

	draw() {
		const { doc } = this.tools;
		const show = (button, on, icon, label) => {
			button.replaceChildren(WV.icon(on ? icon + 'On' : icon));
			button.title = label;
			button.setAttribute('aria-label', label);
			button.setAttribute('aria-pressed', String(on));
		};
		const saved = !!(doc.savedIn && doc.savedIn.length);
		show(this.watchButton, !!doc.watched, 'star', doc.watched ? '문서 주시 해제' : '문서 주시');
		show(this.saveButton, saved, 'bookmark', saved ? '저장된 항목에서 제거' : '저장된 항목에 추가');
		this.watchButton.disabled = !!this.watchBusy;
		this.saveButton.disabled = !!this.saveBusy || !doc.savedIn; // not before it is known which of the two it is
	}

	async toggleWatch() {
		const { doc, wiki } = this.tools;
		const watched = !doc.watched;
		this.watchBusy = true;
		this.draw();
		try {
			await WV.watching.set(wiki, doc.title, watched);
			doc.watched = watched;
			this.say(doc.title, watched ? '주시문서 목록에 추가했습니다.' : '주시문서 목록에서 뺐습니다.', { type: 'success' });
		} catch (e) {
			console.warn('WikiVault v2: watching failed', wiki, doc.title, e);
			this.say(doc.title, (watched ? '주시하지 못했습니다. (' : '주시를 해제하지 못했습니다. (') + ((e && e.message) || e) + ')', { type: 'error' });
		}
		this.watchBusy = false;
		this.draw();
	}

	async toggleSaved() {
		const { doc, wiki } = this.tools;
		const saved = doc.savedIn.length > 0;
		this.saveBusy = true;
		this.draw();
		try {
			if (!saved) await WV.savedPages.add(wiki, this.page());
			if (!saved || await WV.savedPages.removeAsking(wiki, this.page(), doc.savedIn)) {
				doc.savedIn = saved ? [] : [{ default: true }]; // (the lists themselves are asked for again at once)
				this.say(doc.title, saved ? '저장된 항목에서 제거했습니다.' : '저장된 항목에 추가했습니다.', { type: 'success' });
				WV.events.emit('saved');
			}
		} catch (e) {
			console.warn('WikiVault v2: saving a page failed', wiki, doc.title, e);
			this.say(doc.title, (saved ? '저장된 항목에서 제거하지 못했습니다. (' : '저장된 항목에 추가하지 못했습니다. (') + WV.savedPages.errorText(e) + ')', { type: 'error' });
		}
		this.saveBusy = false;
		this.draw();
	}

	say(title, text, options) {
		WV.notify(title + ': ' + text, Object.assign({ tag: 'wv2-page-mark' }, options));
	}
};
