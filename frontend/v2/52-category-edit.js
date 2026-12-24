// Editing the categories of a wiki page tab, in its category bar (WV.CategoryBar,
// 55-wiki-page.js): the ✎ at the end of the bar turns it into chips to rename, take out
// or add to. After commons:MediaWiki:Gadget-HotCat.js, always in its "multi" way: the
// changes are collected and 저장 makes one edit of them. As the gadget does, it
//   - suggests categories while typing, and lists a category's sub- and parent categories
//   - takes "이름|정렬 키"
//   - puts the target in for a category redirect, and offers the choices of a
//     disambiguation category (WV.CONST.WIKIS categories: the wiki's HotCat settings)
//   - leaves alone what is not written in the page itself (a template's categories)
// The changes are made in the page's latest text, not in the one the tab has read, so
// other people's edits in between stay. Wikitext handling: 29-category-text.js.

WV.CategoryEditor = class {
	constructor(view, bar) {
		this.view = view;
		this.bar = bar;
		this.wiki = view.wiki;
		this.config = WV.CONST.WIKIS[view.wiki].categories || {};
		this.edit = null;  // see open()
		this.saved = null; // the categories after a save here: the wiki's own list may lag behind
		bar.editButton.addEventListener('click', () => this.open());
	}

	dispose() {
		if (this.edit) this.closeField();
		this.edit = null;
	}

	/** The tab has read the page: its categories go into the bar */
	setDoc(doc) {
		const id = doc.revision ? doc.revision.id : 0;
		if (this.saved && id > this.saved.revid) this.saved = null;
		if (this.saved) doc.categories = this.saved.categories;
		this.bar.set(doc.categories || [], this.applies(doc));
	}

	/** Is this a page whose categories are edited here? (as HotCat's disable()) */
	applies(doc) {
		if (!doc.actions || !doc.actions.edit || doc.contentModel !== 'wikitext') return false;
		// A category without a page yet can be put into others, which creates it
		if (!doc.exists && doc.ns !== WV.categoryList.CATEGORY_NS) return false;
		// MediaWiki messages, templates, modules: a category there is meant for the pages using them
		if ([8, 10, 828].includes(doc.ns)) return false;
		return !(this.config.skip && this.config.skip(doc.title, doc.ns));
	}

	/** Why the categories cannot be edited now, or null */
	problem() {
		const doc = this.view.doc;
		if (!doc) return '문서를 아직 불러오는 중입니다.';
		if (this.view.frame) this.view.frame.checkModified(); // typed just before
		if (this.view.dirty) return '저장하지 않은 편집이 있습니다. 먼저 저장하거나 되돌린 뒤 분류를 고쳐 주세요.';
		return null;
	}

	// --- Opening and closing ---

	async open() {
		if (this.edit || this.opening) return;
		const problem = this.problem();
		if (problem) {
			WV.notify(problem);
			return;
		}
		this.opening = true;
		let table;
		try {
			table = await WV.wiki.table(this.wiki);
		} catch (e) {
			WV.notify('분류 편집을 시작하지 못했습니다. (' + String((e && e.message) || e) + ')', { type: 'error' });
			return;
		} finally {
			this.opening = false;
		}
		const doc = this.view.doc;
		if (!doc) return;
		const ctx = this.ctx = WV.categoryText.context(table, this.config.uncat);
		const keys = new Map(); // (written twice: the last sort key counts)
		// The tab's text (nothing in it is unsaved): right after a save doc may still be the revision before
		WV.categoryText.links(this.view.getText(), ctx).forEach((l) => keys.set(l.name, l.key));
		const items = (doc.categories || []).map((c) => {
			const name = c.title.slice(c.title.indexOf(':') + 1);
			const item = { name, key: keys.get(name) || '', hidden: c.hidden, removed: false, locked: null, original: null };
			item.original = { name, key: item.key };
			if (!keys.has(name)) item.locked = '틀이 넣은 분류여서 여기에서 고칠 수 없습니다';
			else if (this.blocked(name)) item.locked = '이 위키에서 틀로만 넣는 분류여서 여기에서 고칠 수 없습니다';
			return item;
		});
		this.edit = { items, field: null, busy: false, error: null, info: null };
		this.build();
		this.addButton.focus();
	}

	blocked(name) {
		return !!(this.config.blocked && this.config.blocked.test(name));
	}

	close() {
		this.closeField();
		this.edit = null;
		this.bar.stopEditing();
	}

	async cancel() {
		const e = this.edit;
		if (!e || e.busy) return;
		if (this.changes().length > 1 && !await WV.dialog.confirm('바꾼 분류 ' + this.changes().length + '개를 저장하지 않고 닫을까요?', {
			title: '분류 편집', okLabel: '저장하지 않고 닫기', destructive: true
		})) return;
		if (this.edit !== e || e.busy) return;
		this.close();
		this.bar.editButton.focus();
	}

	/** Is the user in it? Ctrl+S then saves the categories, not the page */
	isFocused() {
		return !!this.edit && this.panel.contains(document.activeElement);
	}

	// --- What was changed ---

	/** For WV.categoryText.apply and summary */
	changes() {
		const list = [];
		this.edit.items.forEach((it) => {
			const from = it.original;
			if (it.removed) list.push({ from: from.name, to: null });
			else if (!from) list.push({ from: null, to: it.name, key: it.key, hidden: it.hidden });
			else if (this.isChanged(it)) list.push({ from: from.name, to: it.name, key: it.key, hidden: it.hidden });
		});
		return list;
	}

	isChanged(it) {
		return !!it.original && (it.name !== it.original.name || it.key !== it.original.key);
	}

	/** The page's categories once the changes are saved, for the bar */
	expected() {
		return this.edit.items.filter((it) => !it.removed)
			.map((it) => ({ title: this.ctx.ns + ':' + it.name, hidden: !!it.hidden }));
	}

	remove(it) {
		if (it.original) {
			Object.assign(it, it.original, { removed: true, missing: false });
			if (it.wasHidden !== undefined) it.hidden = it.wasHidden;
		} else {
			this.edit.items = this.edit.items.filter((other) => other !== it);
		}
		this.changed();
	}

	restore(it) {
		Object.assign(it, it.original, { removed: false, missing: false });
		if (it.wasHidden !== undefined) it.hidden = it.wasHidden;
		this.changed();
	}

	changed() {
		this.edit.error = this.edit.info = null;
		this.draw();
	}

	// --- Drawing ---

	build() {
		this.list = WV.h('div', { class: 'wv2-catedit-list' });
		this.addButton = WV.h('button', {
			type: 'button',
			class: 'wv2-button wv2-catedit-add',
			onclick: () => this.openField(null)
		}, '+ 분류 추가');
		this.note = WV.h('div', { class: 'wv2-catedit-note', 'aria-live': 'polite' });
		this.saveButton = WV.h('button', { type: 'button', class: 'wv2-button wv2-button-primary', onclick: () => this.save() }, '저장');
		this.cancelButton = WV.h('button', { type: 'button', class: 'wv2-button', onclick: () => this.cancel() }, '취소');
		this.panel = WV.h('div', {
			class: 'wv2-catedit',
			role: 'group',
			'aria-label': '분류 편집',
			onkeydown: (ev) => {
				if (ev.key !== 'Escape' || ev.isComposing) return;
				ev.preventDefault();
				ev.stopPropagation();
				if (this.edit.field) this.leaveField();
				else this.cancel();
			}
		}, this.list, WV.h('div', { class: 'wv2-catedit-foot' }, this.note, this.saveButton, this.cancelButton));
		this.bar.startEditing(this.panel);
		this.draw();
	}

	draw() {
		const e = this.edit;
		// Hidden categories of templates only tell about upkeep: nothing to do with them here
		const own = e.items.filter((it) => !it.locked);
		const others = e.items.filter((it) => it.locked && !it.hidden);
		const field = e.field;
		const nodes = own.map((it) => (field && field.item === it ? field.el : this.chip(it)));
		nodes.push(field && !field.item ? field.el : this.addButton);
		if (others.length) {
			nodes.push(WV.h('span', { class: 'wv2-catbar-break', 'aria-hidden': 'true' }),
				...others.map((it) => WV.h('span', { class: 'wv2-catedit-chip wv2-catedit-locked', title: it.locked }, it.name)));
		}
		const focused = field && field.el.contains(document.activeElement) ? document.activeElement : null;
		this.list.replaceChildren(...nodes);
		if (focused) focused.focus(); // moving an element drops the focus
		this.update();
	}

	chip(it) {
		const changed = this.isChanged(it);
		const label = [
			changed && it.name !== it.original.name ? [WV.h('s', null, it.original.name), ' → '] : null,
			it.name,
			it.key || (changed && it.original.key) ? WV.h('span', { class: 'wv2-catedit-key', title: '정렬 키' }, '|' + it.key.replace(/ /g, '␣')) : null
		];
		const state = it.removed ? ' wv2-catedit-removed' : changed || !it.original ? ' wv2-catedit-changed' : '';
		const undo = it.removed || changed;
		return WV.h('span', { class: 'wv2-catedit-chip' + state + (it.missing ? ' wv2-catedit-missing' : '') },
			it.removed ? WV.h('span', { class: 'wv2-catedit-name' }, label) : WV.h('button', {
				type: 'button',
				class: 'wv2-catedit-name',
				title: (it.missing ? '아직 문서가 없는 분류입니다. ' : '') + '눌러서 바꾸기',
				onclick: () => this.openField(it)
			}, label),
			undo ? WV.h('button', {
				type: 'button',
				class: 'wv2-catedit-x',
				title: '되돌리기',
				'aria-label': it.name + ' 되돌리기',
				onclick: () => this.act(() => this.restore(it))
			}, '↺') : null,
			it.removed ? null : WV.h('button', {
				type: 'button',
				class: 'wv2-catedit-x',
				title: '빼기',
				'aria-label': it.name + ' 빼기',
				onclick: () => this.act(() => this.remove(it))
			}, WV.icon('close')));
	}

	/** Buttons of a chip: the chip is drawn anew, so the focus goes to a place that stays */
	act(fn) {
		if (this.edit.busy) return;
		fn();
		if (this.edit.field) this.edit.field.input.focus();
		else this.addButton.focus();
	}

	/** The line under the chips and the buttons, after any change */
	update() {
		const e = this.edit;
		const changes = this.changes();
		const pending = !!(e.field && this.fieldChanged());
		this.panel.inert = e.busy;
		this.saveButton.disabled = e.busy || (!changes.length && !pending);
		this.note.classList.toggle('wv2-catedit-error', !!e.error);
		this.note.replaceChildren(e.busy ? WV.loading.bar('저장하는 중…') : e.error || (e.info ? e.info + ' ' : '') + (changes.length
			? '저장하면 바로 공개됩니다. 편집 요약: ' + WV.categoryText.summary(changes, this.ctx, { korean: WV.wiki.isHome(this.wiki) })
			: e.field ? '"이름|정렬 키"로 정렬 키도 넣을 수 있습니다.' : '이름을 누르면 바꾸고 ×를 누르면 뺍니다. 모아서 한 번에 저장합니다.'));
	}

	fail(message) {
		this.edit.error = message;
		this.update();
	}

	// --- The text box (one at a time) ---

	/** item: the category being changed, null: a new one */
	async openField(item) {
		const e = this.edit;
		if (e.busy) return;
		if (e.field && this.fieldChanged() && !await this.accept()) return;
		if (this.edit !== e || e.busy || (item && !e.items.includes(item))) return;
		this.closeField();
		e.error = e.info = null;
		const f = e.field = { item, token: 0, rows: [], selected: -1, initial: item ? item.name + (item.key ? '|' + item.key : '') : '' };
		f.input = WV.h('input', {
			type: 'text',
			class: 'wv2-input wv2-catedit-input',
			value: f.initial,
			lang: WV.CONST.WIKIS[this.wiki].lang,
			autocomplete: 'off',
			spellcheck: 'false',
			placeholder: '분류 이름',
			role: 'combobox',
			'aria-label': item ? item.name + ' 분류 바꾸기' : '새 분류',
			'aria-autocomplete': 'list',
			'aria-expanded': 'false',
			oninput: () => {
				e.error = e.info = null;
				this.update();
				this.scheduleSuggest();
			},
			onkeydown: (ev) => this.onFieldKey(ev),
			onblur: () => setTimeout(() => {
				if (!f.el.contains(document.activeElement)) this.hideRows(f);
			}, 150)
		});
		f.dropdown = WV.h('ul', { class: 'wv2-catedit-dropdown', role: 'listbox', hidden: true });
		const button = (label, title, run) => WV.h('button', { type: 'button', class: 'wv2-icon-button', title, 'aria-label': title, onclick: run }, label);
		f.el = WV.h('span', { class: 'wv2-catedit-field' }, f.input,
			button('↓', '하위 분류에서 고르기', () => this.browse('sub')),
			button('↑', '상위 분류에서 고르기', () => this.browse('parent')),
			button(WV.icon('check'), '확인 (Enter)', () => this.accept()),
			button(WV.icon('close'), '취소 (Esc)', () => this.leaveField()),
			f.dropdown);
		this.draw();
		f.input.focus();
		// Before the sort key, where the name is changed
		const end = item ? item.name.length : 0;
		f.input.setSelectionRange(end, end);
	}

	closeField() {
		const f = this.edit.field;
		if (!f) return;
		clearTimeout(f.timer);
		f.token++;
		this.edit.field = null;
	}

	/** Closes the text box without taking what is in it */
	leaveField() {
		this.closeField();
		this.changed();
		this.addButton.focus();
	}

	fieldChanged() {
		const f = this.edit.field;
		return !!f.input.value.trim() && f.input.value !== f.initial;
	}

	onFieldKey(ev) {
		if (ev.isComposing || ev.keyCode === 229) return; // Enter that ends a Korean composition
		const f = this.edit.field;
		if (ev.key === 'Enter') {
			ev.preventDefault();
			this.accept();
		} else if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && f.rows.length) {
			ev.preventDefault();
			const n = f.rows.length;
			const step = ev.key === 'ArrowDown' ? 1 : -1;
			this.select(f.dropdown.hidden ? f.selected : f.selected === -1 ? (step > 0 ? 0 : n - 1) : (f.selected + step + n) % n);
			this.showDropdown(f, true);
		}
	}

	// --- Suggestions ---

	scheduleSuggest() {
		const f = this.edit.field;
		clearTimeout(f.timer);
		f.token++;
		f.timer = setTimeout(() => this.suggest(f), 200);
	}

	/** Names in the category namespace from an API answer's titles */
	names(titles) {
		const prefix = this.ctx.ns + ':';
		return [...new Set(titles.filter((t) => t.startsWith(prefix)).map((t) => t.slice(prefix.length)))];
	}

	get(params) {
		return WV.wiki.call(WV.wiki.api(this.wiki).get(Object.assign({ action: 'query', formatversion: 2 }, params)));
	}

	/** HotCat's "combined" engine: the search's completion, and the page list for what it does not know yet */
	async suggest(f) {
		const { name } = WV.categoryText.parseInput(f.input.value, this.ctx);
		if (!name) {
			this.setRows(f, []);
			return;
		}
		const token = ++f.token;
		const quiet = (e) => {
			console.warn('WikiVault v2: category suggestions failed', this.wiki, e);
			return [];
		};
		const [found, listed] = await Promise.all([
			WV.searchbox.complete(this.wiki, name, { ns: 14, limit: 10 }).catch(quiet),
			this.get({ list: 'allpages', apnamespace: 14, apprefix: name, aplimit: 10 })
				.then((res) => res.query.allpages.map((p) => p.title)).catch(quiet)
		]);
		if (token !== f.token) return;
		const from = new Map(found.map((p) => [p.title.slice(p.title.indexOf(':') + 1), p.from]));
		const names = this.names(found.map((p) => p.title).concat(listed)).slice(0, 15);
		// The typed one first, if it is there
		names.sort((a, b) => (b === name) - (a === name));
		this.setRows(f, names.map((n) => ({ name: n, from: this.names(from.get(n) || []) })));
	}

	/** Lists the sub- or parent categories of the one in the box */
	async browse(kind) {
		const f = this.edit.field;
		const { name } = WV.categoryText.parseInput(f.input.value, this.ctx);
		f.input.focus();
		if (!name) {
			this.fail('먼저 분류 이름을 적어 주세요.');
			return;
		}
		clearTimeout(f.timer);
		const token = ++f.token;
		const label = kind === 'sub' ? '하위 분류' : '상위 분류';
		this.setRows(f, [], WV.loading.bar(null, { inline: true }));
		const title = this.ctx.ns + ':' + name;
		let names;
		try {
			if (kind === 'sub') {
				const res = await this.get({ list: 'categorymembers', cmtype: 'subcat', cmlimit: 'max', cmtitle: title });
				names = this.names(res.query.categorymembers.map((m) => m.title));
			} else {
				const res = await this.get({ prop: 'categories', clshow: '!hidden', cllimit: 'max', titles: title });
				names = this.names((res.query.pages[0].categories || []).map((c) => c.title));
			}
		} catch (e) {
			if (token === f.token) this.setRows(f, [], label + '를 불러오지 못했습니다. (' + ((e && e.message) || e) + ')');
			return;
		}
		if (token !== f.token) return;
		this.setRows(f, names.map((n) => ({ name: n })), names.length ? '"' + name + '"의 ' + label : '"' + name + '"에는 ' + label + '가 없습니다.');
	}

	/** Fills the list under the box. head: a line above the names */
	setRows(f, rows, head) {
		f.rows = rows;
		f.selected = -1;
		f.dropdown.replaceChildren(...[
			head ? WV.h('li', { class: 'wv2-catedit-head', role: 'presentation' }, head) : null,
			...rows.map((row, i) => WV.h('li', {
				class: 'wv2-catedit-option',
				role: 'option',
				'aria-selected': 'false',
				onmousedown: (ev) => {
					ev.preventDefault(); // keep the focus in the box
					this.select(i);
					this.hideRows(f);
				}
			}, row.name, row.from && row.from.length ? WV.h('span', { class: 'wv2-catedit-from' }, ' (' + row.from.join(', ') + '에서 넘어옴)') : null))
		].filter(Boolean));
		this.showDropdown(f, !!(head || rows.length) && f.el.contains(document.activeElement));
	}

	showDropdown(f, shown) {
		f.dropdown.hidden = !shown;
		f.input.setAttribute('aria-expanded', String(shown));
	}

	hideRows(f) {
		this.showDropdown(f, false);
	}

	/** Puts a listed name into the box; the sort key there stays, as in HotCat */
	select(index) {
		const f = this.edit.field;
		const row = f.rows[index];
		if (!row) return;
		f.selected = index;
		const { key } = WV.categoryText.parseInput(f.input.value, this.ctx);
		f.input.value = row.name + (key ? '|' + key : '');
		f.input.setSelectionRange(row.name.length, row.name.length);
		f.dropdown.querySelectorAll('.wv2-catedit-option').forEach((li, i) => {
			li.classList.toggle('wv2-selected', i === index);
			li.setAttribute('aria-selected', String(i === index));
			if (i === index) li.scrollIntoView({ block: 'nearest' });
		});
		this.edit.error = this.edit.info = null;
		this.update();
	}

	// --- Taking what is in the box ---

	/**
	 * What the wiki knows about a category.
	 * @returns {Promise<{name: string, missing: boolean, hidden: boolean, targets: string[]}>}
	 *   targets: where a redirect points to (one), or the choices of a disambiguation category
	 */
	async lookup(name) {
		const res = await this.get({
			titles: this.ctx.ns + ':' + name,
			prop: 'info|links|categories|categoryinfo',
			plnamespace: 14,
			pllimit: 'max',
			cllimit: 'max'
		});
		const page = res.query && res.query.pages && res.query.pages[0];
		if (!page || page.invalid || page.ns !== 14) throw new WV.ApiError('invalidtitle', { error: { info: '올바르지 않은 분류 이름입니다.' } });
		const own = page.title.slice(page.title.indexOf(':') + 1);
		const markers = [this.config.redirect, this.config.disambig].filter(Boolean);
		const pointsOn = page.redirect || this.names((page.categories || []).map((c) => c.title)).some((c) => markers.includes(c));
		return {
			name: own,
			missing: !!page.missing,
			hidden: !!(page.categoryinfo && page.categoryinfo.hidden),
			targets: pointsOn ? this.names((page.links || []).map((l) => l.title)).filter((n) => n !== own && !markers.includes(n)) : []
		};
	}

	/**
	 * Takes the category in the box into the list.
	 * @returns {Promise<boolean>} false: it stays open, and says why
	 */
	accept() {
		const e = this.edit;
		if (!e.accepting) {
			e.accepting = this.takeField(e).finally(() => { e.accepting = null; });
		}
		return e.accepting;
	}

	async takeField(e) {
		const f = e.field;
		const text = WV.categoryText;
		if (!f) return true;
		if (!this.fieldChanged()) {
			this.leaveField();
			return true;
		}
		const typed = f.input.value;
		const input = text.parseInput(typed, this.ctx);
		const invalid = !input.name ? '분류 이름을 적어 주세요.' : text.inputProblem(input);
		if (invalid) {
			this.fail(invalid);
			return false;
		}
		clearTimeout(f.timer);
		const token = ++f.token;
		this.hideRows(f);
		let found = { name: input.name, missing: f.item ? f.item.missing : false, hidden: f.item ? f.item.hidden : false, targets: [] };
		let info = null;
		if (!f.item || input.name !== f.item.name) {
			try {
				found = await this.lookup(input.name);
				if (found.targets.length === 1) {
					const old = found.name;
					found = await this.lookup(found.targets[0]);
					info = '"' + old + '" 분류는 넘겨주기여서 "' + found.name + '" 분류로 바꿔 넣었습니다.';
				} else if (found.targets.length) {
					if (this.edit !== e || e.field !== f || token !== f.token) return false;
					f.input.focus();
					this.setRows(f, found.targets.map((n) => ({ name: n })), '"' + found.name + '" 분류는 동음이의어입니다. 알맞은 분류를 고르세요.');
					return false;
				}
			} catch (err) {
				if (this.edit !== e || e.field !== f || token !== f.token) return false;
				console.warn('WikiVault v2: category lookup failed', this.wiki, input.name, err);
				this.fail('분류를 확인하지 못했습니다: ' + ((err && err.message) || err));
				return false;
			}
			// Cancelled, or typed on meanwhile
			if (this.edit !== e || e.field !== f || token !== f.token) return false;
			if (found.missing) info = '"' + found.name + '"은(는) 아직 문서가 없는 분류입니다.';
		}
		if (this.blocked(found.name)) {
			this.fail('"' + found.name + '" 분류는 이 위키에서 틀로만 넣습니다.');
			return false;
		}
		const twin = e.items.find((it) => it !== f.item && it.name === found.name);
		if (twin && !twin.removed) {
			this.fail('"' + found.name + '" 분류가 이미 있습니다.');
			return false;
		}
		const now = { name: found.name, key: input.key, hidden: found.hidden, missing: found.missing };
		if (twin && !f.item) {
			// Taken out just before: it is put back in its place
			Object.assign(twin, now, { removed: false });
		} else if (f.item) {
			if (f.item.original && f.item.wasHidden === undefined) f.item.wasHidden = f.item.hidden;
			Object.assign(f.item, now);
		} else {
			e.items.push(Object.assign(now, { original: null, removed: false, locked: null }));
		}
		this.closeField();
		this.changed();
		e.info = info;
		this.update();
		this.addButton.focus();
		return true;
	}

	// --- Saving ---

	async save() {
		const e = this.edit;
		if (!e || e.busy || e.saving) return;
		e.saving = true; // (the questions below; busy: the edit itself)
		try {
			if (e.field && this.fieldChanged() && !await this.accept()) return;
			if (this.edit !== e) return;
			if (e.field) this.leaveField();
			const changes = this.changes();
			if (!changes.length) return;
			const problem = this.problem();
			if (problem) {
				this.fail(problem);
				return;
			}
			const warning = this.view.saveWarning();
			if (warning && !await WV.dialog.confirm(warning, { title: '분류 저장', okLabel: '저장' })) return;
			if (this.edit !== e) return;
			e.busy = true;
			e.error = null;
			this.update();
			await this.publish(e, changes);
		} catch (err) {
			console.warn('WikiVault v2: categories not saved', this.view.uri, err);
			const message = this.errorText(err);
			if (this.edit !== e) WV.notify(this.view.title + ': ' + message, { type: 'error' }); // the tab was closed
			else {
				e.busy = false;
				this.fail(message);
			}
		} finally {
			e.saving = false;
		}
	}

	async publish(e, changes) {
		const view = this.view;
		const read = view.doc;
		const expected = this.expected();
		let latest;
		let done;
		let result;
		for (let attempt = 0; !result; attempt++) {
			latest = await view.space.read(view.uri);
			if (read.exists && !latest.exists) throw new Error('문서가 삭제되었습니다.');
			if (read.user && !read.user.anon && (!latest.user || latest.user.anon)) throw new WV.ApiError('assertuserfailed');
			done = WV.categoryText.apply(latest.text, changes, this.ctx);
			if (done.error) {
				throw new Error(done.error === 'exists' ? '"' + done.name + '" 분류가 문서에 이미 있습니다.'
					: '"' + done.name + '" 분류를 문서의 위키텍스트에서 찾지 못했습니다. 그사이 다른 편집이 있었는지 확인해 주세요.');
			}
			try {
				result = await view.space.write(view.uri, done.text, {
					summary: WV.categoryText.summary(changes, this.ctx, { korean: WV.wiki.isHome(this.wiki), uncat: done.uncat }),
					minor: changes.length === 1 && read.exists && this.config.minor !== false, // as HotCat
					base: latest
				});
			} catch (err) {
				// Someone saved between reading and writing: once more, on their text
				if (attempt || !err || err.code !== 'editconflict') throw err;
			}
		}
		if (result.revid) {
			this.saved = {
				revid: result.revid,
				categories: await this.readCategories(result.revid).catch((err) => {
					console.warn('WikiVault v2: new categories not read', view.uri, err);
					return expected;
				})
			};
		}
		if (this.edit !== e) {
			WV.notify(view.title + ': 분류를 저장했습니다.', { type: 'success' });
			return;
		}
		this.close();
		const sameBody = read.exists && !done.uncat && !!read.revision && latest.revision.id === read.revision.id;
		await view.adoptSaved(done.text, result, sameBody);
	}

	/**
	 * The categories of a revision as the parser finds them. (prop=categories, which the tab
	 * reads otherwise, is brought up to date only a while after the save.)
	 */
	async readCategories(revid) {
		const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({ action: 'parse', oldid: revid, prop: 'categories', formatversion: 2 }));
		return res.parse.categories.map((c) => ({ title: this.ctx.ns + ':' + c.category.replace(/_/g, ' '), hidden: !!c.hidden }));
	}

	errorText(e) {
		const code = e && e.code;
		if (code === 'assertuserfailed') return '로그인이 풀렸습니다. ' + WV.CONST.WIKIS[this.wiki].label + '에 로그인되어 있는지 확인한 뒤 다시 해 주세요.';
		if (code === 'editconflict') return '그사이 다른 편집이 있었습니다. 다시 저장해 주세요.';
		return '저장하지 못했습니다: ' + ((e && e.message) || e) + (code ? ' (' + code + ')' : '');
	}
};
