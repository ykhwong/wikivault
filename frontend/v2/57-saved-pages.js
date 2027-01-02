// The 저장된 항목 tab: 특수:Saved, the pages the user saved with the bookmark (55-page-marks.js, or on
// the wiki or in its app), and the lists made of them, 모음집 (특수:Saved/번호).
//
//   list      newest first, each with its picture and short description, asked of the page's own wiki
//             after the rows are there. Saved pages of all projects, where the wiki's own page shows
//             only its own: pages of other Wikipedias are saved from their tabs here, too.
//   모음집     a button each; make, rename and delete one. Every row has a menu that says which ones the
//             page is in. What is taken out of one stays saved.
//   bookmark  at the right end of each row: no longer saved. The row stays until the list is loaded
//             again, with an empty bookmark to take it back.
// Only for users with an account; nobody else can see the lists.

WV.SavedView = class extends WV.SpecialList {
	static get BATCH() { return 50; } // rows at a time; also the most titles one request may ask about

	constructor(view, parts) {
		super(view, parts, {});
		this.collection = Number((/^\d+/.exec(parts.sub) || [])[0]) || null; // a list's id; null: all saved pages
		this.sort = 'updated|descending';
		this.everywhere = true; // pages of all projects?
		this.lists = [];
		this.stale = false;
		this.offSaved = WV.events.on('saved', () => { this.stale = true; });
	}

	dispose() {
		this.token++;
		this.disposed = true;
		this.offSaved();
	}

	/** Something was saved or removed in another tab */
	onActivate() {
		if (this.stale && this.rowsEl) this.load(true);
	}

	// --- Layout ---

	render(panel, toolbar) {
		this.headingEl = WV.h('h1');
		this.listsEl = WV.h('div', { class: 'wv2-log-quick', role: 'group', 'aria-label': '모음집' });
		this.manageEl = WV.h('span', { class: 'wv2-hist-group' });
		this.infoEl = WV.h('p', { class: 'wv2-search-info', role: 'status' });
		this.rowsEl = WV.h('ul', { class: 'wv2-saved' });
		this.moreButton = this.button('더 보기', () => this.load(false));
		this.moreButton.hidden = true;
		const sort = this.select([['updated|descending', '최근에 저장한 순'], ['updated|ascending', '오래전에 저장한 순'], ['name|ascending', '이름순']], this.sort, (v) => {
			this.sort = v;
			this.load(true);
		});
		sort.setAttribute('aria-label', '정렬');
		const where = this.select([['all', '모든 위키'], ['here', WV.CONST.WIKIS[this.wiki].label + '만']], 'all', (v) => {
			this.everywhere = v === 'all';
			this.load(true);
		});
		where.setAttribute('aria-label', '어느 위키의 문서');
		this.controlsEl = WV.h('div', { class: 'wv2-special-controls' }, sort, where, this.manageEl);
		const page = WV.h('div', { class: 'wv2-special-page' },
			this.headingEl, this.listsEl, this.controlsEl, this.infoEl, this.rowsEl, this.moreButton);
		page.addEventListener('click', (e) => WV.special.onLinkClick(e, this.wiki));
		panel.append(WV.h('div', { class: 'wv2-special-body' }, page));
		toolbar.prepend(WV.h('button', {
			type: 'button', class: 'wv2-tab-action', title: '다시 불러오기', onclick: () => this.load(true)
		}, '새로 고침'));
		this.drawLists();
		this.load(true);
	}

	/** The list shown, or undefined (all saved pages, or a list that is not there) */
	current() {
		return this.lists.find((l) => l.id === this.collection && !l.default);
	}

	/** The title, the buttons of the 모음집, and what can be done with the one shown */
	drawLists() {
		const current = this.current();
		const title = '저장된 항목' + (current ? ' / ' + current.name : '');
		this.headingEl.textContent = title;
		this.view.setShownTitle(title);
		this.view.setOpenUrl(WV.special.url(this.wiki, {
			base: WV.special.title(this.wiki, 'Saved', current ? String(current.id) : ''), query: new URLSearchParams()
		}));
		const chip = (label, id) => WV.h('button', {
			type: 'button', class: 'wv2-log-type', 'aria-pressed': String((current ? current.id : null) === id), onclick: () => this.showList(id)
		}, label);
		const made = this.lists.filter((l) => !l.default);
		this.listsEl.hidden = !made.length;
		this.listsEl.replaceChildren(chip('모든 항목', null), ...made.map((l) => chip(l.name + ' (' + l.size.toLocaleString('ko-KR') + ')', l.id)));
		this.controlsEl.hidden = !!this.loggedOut;
		this.manageEl.replaceChildren(
			this.button('+ 모음집 만들기', () => this.createList()),
			...(current ? [this.button('이름 바꾸기', () => this.renameList(current)), this.button('모음집 삭제', () => this.deleteList(current))] : []));
	}

	showList(id) {
		this.collection = id;
		this.drawLists();
		this.load(true);
	}

	// --- Loading ---

	async load(reset) {
		const token = ++this.token;
		const late = () => token !== this.token;
		if (reset) {
			this.stale = false;
			this.next = null;
			this.rowsEl.replaceChildren();
			this.moreButton.hidden = true;
		}
		this.infoEl.replaceChildren(WV.loading.bar());
		this.moreButton.disabled = true;
		try {
			if (WV.wiki.isHome(this.wiki) && !mw.user.isNamed()) throw new WV.ApiError('notloggedin');
			if (reset) {
				this.lists = await WV.savedPages.lists(this.wiki);
				if (late()) return;
				this.loggedOut = false;
				if (this.collection && !this.current()) {
					const isDefault = this.lists.some((l) => l.id === this.collection);
					this.collection = null;
					if (!isDefault) WV.notify('모음집을 찾을 수 없어 모든 항목을 보여 줍니다.');
				}
				this.drawLists();
			}
			const answer = this.lists.length ? await this.ask(reset ? {} : this.next) : { entries: [], next: null };
			if (late()) return;
			const rows = answer.entries.map((entry) => this.row(entry));
			this.rowsEl.append(...rows.map((r) => r.el));
			this.next = answer.next;
			this.infoEl.textContent = this.rowsEl.childElementCount ? '' : this.emptyText();
			this.describe(rows);
		} catch (e) {
			if (late()) return;
			this.loggedOut = !!e && e.code === 'notloggedin';
			if (!this.loggedOut) console.warn('WikiVault v2: saved pages not loaded', this.wiki, e);
			this.infoEl.textContent = this.loggedOut ? WV.savedPages.errorText(e) : '불러오지 못했습니다. (' + WV.savedPages.errorText(e) + ')';
			this.drawLists();
		}
		this.moreButton.hidden = !this.next;
		this.moreButton.disabled = false;
	}

	async ask(next) {
		const [sort, dir] = this.sort.split('|');
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({
			action: 'query',
			list: 'readinglistentries',
			rlelists: this.collection || undefined,
			rleprojects: this.everywhere ? undefined : WV.savedPages.LOCAL,
			rlesort: sort,
			rledir: dir,
			rlelimit: this.constructor.BATCH,
			formatversion: 2
		}, next)));
		return { entries: (res.query && res.query.readinglistentries) || [], next: res.continue || null };
	}

	emptyText() {
		if (this.current()) return '이 모음집에 넣은 문서가 없습니다.';
		return '저장된 문서가 없습니다. 문서 탭 위의 책갈피 아이콘을 누르면 여기에 저장됩니다.';
	}

	// --- Rows ---

	row(entry) {
		const wiki = WV.savedPages.wikiOf(entry.project, this.wiki);
		const r = { page: { project: entry.project, title: entry.title }, wiki, saved: true };
		r.link = wiki ? this.link(entry.title, WV.uri.wiki(wiki, entry.title), WV.wikiUrl(wiki, entry.title))
			: WV.h('a', { href: entry.project + '/wiki/' + mw.util.wikiUrlencode(entry.title), target: '_blank', rel: 'noopener', title: '새 브라우저 탭' }, entry.title);
		r.pictureEl = WV.h('span', { class: 'wv2-saved-picture' }, WV.icon('page'));
		r.aboutEl = WV.h('div', { class: 'wv2-saved-about' });
		r.marksEl = WV.h('span', { class: 'wv2-saved-marks' });
		const place = wiki ? (wiki === this.wiki ? null : WV.CONST.WIKIS[wiki].label) : entry.project.replace(/^https?:\/\//, '');
		r.el = WV.h('li', null, r.pictureEl,
			WV.h('div', { class: 'wv2-saved-text' },
				WV.h('div', { class: 'wv2-saved-title' }, r.link, r.noteEl = WV.h('span', { class: 'wv2-sp-muted' })),
				r.aboutEl,
				WV.h('div', { class: 'wv2-search-meta' }, [place, WV.historyText.day(entry.updated).text + ' 저장'].filter(Boolean).join(' · '))),
			r.marksEl);
		this.drawMarks(r);
		return r;
	}

	drawMarks(r) {
		r.el.classList.toggle('wv2-saved-gone', !r.saved);
		const label = r.saved ? '저장된 항목에서 제거' : '다시 저장';
		r.marksEl.replaceChildren(
			r.saved ? WV.h('button', {
				type: 'button', class: 'wv2-button', 'aria-haspopup': 'menu', title: '이 문서를 넣을 모음집 고르기',
				onclick: (e) => this.openCollections(e.currentTarget, r)
			}, '모음집') : '',
			WV.h('button', {
				type: 'button', class: 'wv2-wl-star', title: label + ': ' + r.page.title, 'aria-label': label, 'aria-pressed': String(r.saved),
				onclick: (e) => this.toggleSaved(e.currentTarget, r)
			}, WV.icon(r.saved ? 'bookmarkOn' : 'bookmark')));
	}

	/** Pictures and descriptions, from each page's own wiki */
	describe(rows) {
		const byWiki = new Map();
		rows.filter((r) => r.wiki).forEach((r) => byWiki.set(r.wiki, (byWiki.get(r.wiki) || []).concat(r)));
		byWiki.forEach(async (list, wiki) => {
			try {
				const res = await WV.wiki.call(WV.wiki.api(wiki).get({
					action: 'query',
					titles: list.map((r) => r.page.title).join('|'),
					prop: 'description|pageimages',
					piprop: 'thumbnail',
					pithumbsize: 120,
					pilimit: 'max',
					redirects: 1,
					formatversion: 2
				}));
				if (this.disposed) return;
				const query = res.query || {};
				const pages = new Map((query.pages || []).map((p) => [p.title, p]));
				const normalized = new Map((query.normalized || []).map((n) => [n.from, n.to]));
				const redirects = new Map((query.redirects || []).map((n) => [n.from, n.to]));
				list.forEach((r) => {
					const title = normalized.get(r.page.title) || r.page.title;
					const target = redirects.get(title);
					const page = pages.get(target || title);
					if (target) r.noteEl.textContent = ' → ' + target;
					if (!page) return;
					if (page.missing) {
						r.noteEl.textContent = ' (없는 문서)';
						return;
					}
					r.aboutEl.textContent = page.description || '';
					if (page.thumbnail) r.pictureEl.replaceChildren(WV.h('img', { src: page.thumbnail.source, alt: '', loading: 'lazy', decoding: 'async' }));
				});
			} catch (e) {
				console.warn('WikiVault v2: saved pages not described', wiki, e); // (the titles are there)
			}
		});
	}

	// --- What can be done ---

	/** Runs something that changes the lists, and says so when it fails. @returns {Promise<boolean>} */
	async attempt(what, run) {
		try {
			await run();
			return true;
		} catch (e) {
			console.warn('WikiVault v2: saved pages not changed', this.wiki, e);
			WV.notify(what + ' (' + WV.savedPages.errorText(e) + ')', { type: 'error', tag: 'wv2-page-mark' });
			return false;
		}
	}

	/** The bookmarks of open page tabs follow; this list has the change already */
	changed() {
		WV.events.emit('saved');
		this.stale = false;
	}

	async toggleSaved(button, r) {
		button.disabled = true;
		const done = await this.attempt(r.saved ? '저장된 항목에서 제거하지 못했습니다.' : '저장하지 못했습니다.', async () => {
			if (!r.saved) await WV.savedPages.add(this.wiki, r.page);
			else if (!(await WV.savedPages.removeAsking(this.wiki, r.page, await WV.savedPages.lists(this.wiki, r.page)))) return;
			r.saved = !r.saved;
			this.changed();
		});
		if (this.disposed) return;
		if (done) {
			this.drawMarks(r);
			await this.refreshLists();
		}
		button.disabled = false;
	}

	/** The counts on the buttons */
	async refreshLists() {
		try {
			const lists = await WV.savedPages.lists(this.wiki);
			if (this.disposed) return;
			this.lists = lists;
			this.drawLists();
		} catch (e) {
			console.warn('WikiVault v2: lists of saved pages not loaded', this.wiki, e);
		}
	}

	async openCollections(button, r) {
		if (WV.popupMenu.popup && WV.popupMenu.anchor === button) {
			WV.popupMenu.close();
			return;
		}
		button.disabled = true;
		let inside = null;
		await this.attempt('모음집을 불러오지 못했습니다.', async () => { inside = await WV.savedPages.lists(this.wiki, r.page); });
		button.disabled = false;
		if (!inside || !button.isConnected) return;
		const made = this.lists.filter((l) => !l.default);
		WV.popupMenu.open(button, [
			...made.map((l) => {
				const checked = inside.some((i) => i.id === l.id);
				return { label: l.name, checked, run: () => (checked ? this.takeOut(r, l, inside) : this.putIn(r, l)) };
			}),
			...(made.length ? ['-'] : []),
			{ label: '새 모음집에 넣기…', run: () => this.createList(r) }
		], { align: 'right' });
	}

	async putIn(r, list) {
		const done = await this.attempt('모음집에 넣지 못했습니다.', () => WV.savedPages.add(this.wiki, r.page, list.id));
		if (!done) return;
		WV.notify(r.page.title + ': "' + list.name + '" 모음집에 넣었습니다.', { type: 'success', tag: 'wv2-page-mark' });
		this.changed();
		await this.refreshLists();
	}

	/** inside: the lists with the page. One that is in no other list would not be saved any more: it goes in the default one first */
	async takeOut(r, list, inside) {
		const done = await this.attempt('모음집에서 빼지 못했습니다.', async () => {
			if (inside.length === 1) await WV.savedPages.add(this.wiki, r.page);
			await WV.savedPages.remove(this.wiki, r.page, list.id);
		});
		if (!done) return;
		WV.notify(r.page.title + ': "' + list.name + '" 모음집에서 뺐습니다. 저장된 항목에는 남아 있습니다.', { type: 'success', tag: 'wv2-page-mark' });
		this.changed();
		if (this.collection === list.id) {
			r.el.remove();
			if (!this.rowsEl.childElementCount && !this.next) this.infoEl.textContent = this.emptyText();
		}
		await this.refreshLists();
	}

	/** r: a row whose page goes into it at once */
	async createList(r) {
		const name = await WV.dialog.prompt('모음집의 이름을 적어 주세요.', { title: '모음집 만들기', okLabel: '만들기' });
		if (!name) return;
		let id = null;
		const done = await this.attempt('모음집을 만들지 못했습니다.', async () => {
			// (an account that never saved anything has no lists at all yet)
			if (!this.lists.length) {
				await WV.savedPages.post(this.wiki, 'setup').catch((e) => {
					if (e.code !== 'readinglists-db-error-already-set-up') throw e;
				});
			}
			const res = await WV.savedPages.post(this.wiki, 'create', { name, rejectduplicates: 1 });
			id = res.create && res.create.id;
			if (r && id) await WV.savedPages.add(this.wiki, r.page, id);
		});
		if (done) {
			WV.notify('"' + name + '" 모음집을 만들었습니다.' + (r ? ' ' + r.page.title + ' 문서를 넣었습니다.' : ''), { type: 'success', tag: 'wv2-page-mark' });
			if (r) this.changed();
		}
		await this.refreshLists(); // (it may be there although the page could not be put in)
	}

	async renameList(list) {
		const name = await WV.dialog.prompt('모음집의 새 이름을 적어 주세요.', { title: '모음집 이름 바꾸기', okLabel: '바꾸기', value: list.name });
		if (!name || name === list.name) return;
		if (await this.attempt('이름을 바꾸지 못했습니다.', () => WV.savedPages.post(this.wiki, 'update', { list: list.id, name }))) await this.refreshLists();
	}

	async deleteList(list) {
		const ok = await WV.dialog.confirm('"' + list.name + '" 모음집을 삭제할까요? 되돌릴 수 없습니다. 이 모음집에만 들어 있는 문서는 저장된 항목에서도 사라집니다.', {
			title: '모음집 삭제', okLabel: '삭제'
		});
		if (!ok) return;
		if (!(await this.attempt('모음집을 삭제하지 못했습니다.', () => WV.savedPages.post(this.wiki, 'delete', { list: list.id })))) return;
		WV.notify('"' + list.name + '" 모음집을 삭제했습니다.', { type: 'success', tag: 'wv2-page-mark' });
		this.changed();
		this.showList(null);
	}
};
