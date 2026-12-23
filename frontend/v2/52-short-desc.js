// 짧은 설명 of a wiki page tab: the line under the title line in read mode, with a ✎
// right after it that turns the line into a text box (Enter / 저장, Esc / 취소).
// The logic follows en:MediaWiki:Gadget-Shortdesc-helper.js:
//   most wikis   the description of the page's Wikidata item, in the wiki's language;
//                saved with wbsetdescription
//   enwiki       (localShortDesc in WV.CONST.WIKIS) the page's {{Short description|…}},
//                Wikidata's while it has none; always saved into the page. When there was
//                none anywhere, the new one is also added to Wikidata.
// A Korean one can also be filled in from another language's (69-short-desc-langs.js).
// Nothing is shown for pages without one, except articles and drafts ("문서 설명 없음" + ✎).
// WV.WikiPageView (55-wiki-page.js) owns one and gives its element to WV.wikiHtml.
// Wikitext handling: 29-short-desc-text.js.

WV.ShortDesc = class {
	constructor(view) {
		this.view = view;
		this.wiki = view.wiki;
		this.local = !!WV.CONST.WIKIS[view.wiki].localShortDesc;
		this.facts = null;   // see load()
		this.edit = null;    // the open text box
		this.saved = null;   // what was just saved here: the wiki's API may lag behind
		this.token = 0;
		// Its line is kept free from the start for titles that look like articles, so the
		// text below does not jump when the description arrives
		this.el = WV.h('div', { class: 'wv2-shortdesc', hidden: view.pageTitle.includes(':') });
	}

	dispose() {
		this.token++;
		if (this.edit) this.stopLangs(this.edit);
		this.edit = null;
	}

	/** Asks the page's own wiki; the description is Wikidata's ('central') or the page's ('local') */
	async load() {
		const token = ++this.token;
		let page;
		try {
			const res = await WV.wiki.call(WV.wiki.api(this.wiki).get({
				action: 'query',
				titles: this.view.pageTitle,
				prop: 'description|info|pageprops',
				ppprop: 'wikibase_item|disambiguation',
				formatversion: 2
			}));
			page = res.query && res.query.pages && res.query.pages[0];
		} catch (e) {
			console.warn('WikiVault v2: short description failed', this.wiki, this.view.pageTitle, e);
		}
		if (token !== this.token) return;
		if (!page || page.missing || page.invalid) {
			this.facts = null;
			if (!this.edit) this.el.hidden = true;
			return;
		}
		const props = page.pageprops || {};
		this.facts = {
			ns: page.ns,
			redirect: !!page.redirect,
			lang: page.pagelanguage || WV.CONST.WIKIS[this.wiki].lang, // nowiki: nb, not no
			qid: props.wikibase_item || null,
			disambiguation: props.disambiguation !== undefined,
			description: (page.description || '').trim(),
			source: page.descriptionsource || null
		};
		if (this.saved && Date.now() - this.saved.time < 60 * 1000) {
			Object.assign(this.facts, { description: this.saved.description, source: this.saved.source });
		}
		this.render();
	}

	/** The page's own template (enwiki), as of the revision the tab has read */
	template() {
		return this.local && this.view.doc ? WV.shortDescText.find(this.view.doc.text) : null;
	}

	/** Why the description cannot be edited here, or null */
	problem() {
		const f = this.facts;
		if (mw.user.isAnon()) return '짧은 설명을 고치려면 로그인해 주세요.';
		if (!this.local) {
			if (f.source === 'local') return '문서 안에서 정한 설명이어서 여기에서 고칠 수 없습니다.';
			return f.qid ? null : '연결된 위키데이터 항목이 없어 짧은 설명을 넣을 수 없습니다. 먼저 인터위키를 연결하거나 위키데이터 항목을 만들어 주세요.';
		}
		const doc = this.view.doc;
		if (!doc) return '문서를 아직 불러오는 중입니다.';
		if (!this.view.canEdit()) return '이 문서를 편집할 권한이 없습니다.';
		// Templates, categories, modules…: a description there would spread to other pages
		if (doc.contentModel !== 'wikitext' || [10, 14, 710, 828, 2300, 2302].includes(f.ns)) return '이 종류의 문서에는 짧은 설명을 넣지 않습니다.';
		if (f.source === 'local' && !this.template() &&
			(f.disambiguation || this.view.readEl.querySelector('#disambigbox'))) return '동음이의어 틀이 자동으로 넣은 설명이어서 고칠 필요가 없습니다.';
		if (this.view.dirty) return '저장하지 않은 편집이 있습니다. 먼저 저장하거나 되돌린 뒤 짧은 설명을 고쳐 주세요.';
		return null;
	}

	// --- Showing ---

	render() {
		const f = this.facts;
		if (this.edit || !f) return;
		const blank = !f.description && f.source === 'local'; // {{Short description|none}}
		const missing = !f.description && !blank;
		this.el.hidden = missing && !([0, 118].includes(f.ns) && !f.redirect);
		if (this.el.hidden) return;
		const problem = this.problem();
		const label = missing ? '짧은 설명 추가' : '짧은 설명 수정';
		this.button = WV.h('button', {
			type: 'button',
			class: 'wv2-icon-button wv2-shortdesc-edit' + (problem ? ' wv2-shortdesc-locked' : ''),
			title: problem || label,
			'aria-label': label,
			'aria-disabled': problem ? 'true' : null, // still clickable: it says why
			onclick: () => this.open()
		}, WV.icon('edit'));
		const guide = '위키백과:짧은 설명';
		const text = missing
			? [WV.tabLink(WV.uri.wiki(WV.CONST.HOME_WIKI, guide), WV.wikiUrl(WV.CONST.HOME_WIKI, guide), { title: guide }, '문서 설명'), ' 없음']
			: blank ? '일부러 비워 둔 짧은 설명입니다' : f.description;
		this.el.replaceChildren(WV.h('div', { class: 'wv2-shortdesc-line' },
			WV.h('span', {
				class: 'wv2-shortdesc-text',
				lang: f.description ? f.lang : null
			}, text),
			this.local && f.source === 'central' ? WV.h('span', { class: 'wv2-shortdesc-source', title: '문서에는 짧은 설명이 없어 위키데이터의 설명을 보여 줍니다' }, '위키데이터') : null,
			this.button));
	}

	// --- Editing ---

	open() {
		if (this.edit || !this.facts) return;
		const problem = this.problem();
		if (problem) {
			WV.notify(problem);
			return;
		}
		const f = this.facts;
		// Too generic to be worth importing into the page (as in the gadget)
		const useless = this.local && f.source === 'central' && f.description === 'Wikimedia project page';
		const initial = useless ? '' : f.description;
		const e = this.edit = { initial, busy: false, template: this.template(), entity: Promise.resolve(null) };
		e.input = WV.h('input', {
			type: 'text',
			class: 'wv2-input wv2-shortdesc-input',
			value: initial,
			maxlength: 250, // Wikidata's limit
			lang: f.lang,
			autocomplete: 'off',
			placeholder: '짧은 설명',
			'aria-label': '짧은 설명',
			oninput: () => {
				e.error = e.from = null;
				this.update();
			},
			onkeydown: (ev) => {
				if (ev.isComposing || ev.keyCode === 229) return; // Enter that ends a Korean composition
				if (ev.key === 'Enter') {
					ev.preventDefault();
					this.save();
				} else if (ev.key === 'Escape') {
					ev.preventDefault();
					ev.stopPropagation();
					this.cancel();
				}
			}
		});
		e.count = WV.h('span', { class: 'wv2-shortdesc-count', title: '글자 수 (40자 이하를 권장합니다)' });
		e.saveButton = WV.h('button', { type: 'button', class: 'wv2-button wv2-button-primary', onclick: () => this.save() }, '저장');
		e.cancelButton = WV.h('button', { type: 'button', class: 'wv2-button', onclick: () => this.cancel() }, '취소');
		e.note = WV.h('div', { class: 'wv2-shortdesc-note', 'aria-live': 'polite' });
		e.langsButton = f.qid && WV.shortDescLangs.supports(f.lang) ? WV.h('button', {
			type: 'button',
			class: 'wv2-link-button wv2-shortdesc-langs',
			title: '위키데이터에 있는 다른 언어의 짧은 설명을 골라 한국어로 번역해 넣습니다',
			'aria-haspopup': 'true',
			onclick: () => WV.shortDescLangs.toggle(e.langsButton, () => this.langEntries(e), (entry) => this.fillFrom(e, entry))
		}, '다른 언어 설명 번역하기') : null;
		this.el.replaceChildren(
			WV.h('div', { class: 'wv2-shortdesc-line' }, e.input, e.count, e.saveButton, e.cancelButton),
			WV.h('div', { class: 'wv2-shortdesc-foot' }, e.note, e.langsButton));
		this.update();
		e.input.focus();
		e.input.select();

		// Wikidata's own current value: what this wiki shows may be a little old, and its
		// revision lets Wikidata notice an edit made in between
		if (f.qid && (!this.local || this.kind() === 'add')) {
			e.entity = this.readEntity(f).catch((err) => {
				console.warn('WikiVault v2: Wikidata item not read', f.qid, err);
				return null;
			});
			if (!this.local) {
				e.entity.then((entity) => {
					if (!entity || this.edit !== e || e.busy || entity.value === e.initial) return;
					const untouched = e.input.value === e.initial;
					f.description = e.initial = entity.value;
					f.source = entity.value ? 'central' : null;
					if (untouched) e.input.value = entity.value;
					this.update();
				});
			}
		}
	}

	// --- From another language (69-short-desc-langs.js) ---

	/** The other languages' descriptions, asked once per text box */
	langEntries(e) {
		if (!e.langs) {
			const f = this.facts;
			e.langs = this.readDescriptions(f).then((entity) => WV.shortDescLangs.entries(entity.descriptions, f.lang));
			e.langs.catch(() => { e.langs = null; }); // try again next time
		}
		return e.langs;
	}

	/** Puts the translation of a chosen description into the text box; saving is up to the user */
	async fillFrom(e, entry) {
		if (this.edit !== e || e.busy || e.translating) return;
		const controller = e.translating = new AbortController();
		e.error = e.from = null;
		this.update();
		e.input.focus();
		let text = '';
		let error = null;
		try {
			text = await WV.shortDescLangs.translate(entry, controller.signal);
			if (!text) error = '번역된 설명을 받지 못했습니다.';
		} catch (err) {
			error = '설명을 번역하지 못했습니다: ' + ((err && err.message) || err);
		}
		if (this.edit !== e) return; // cancelled, or the tab was closed
		e.translating = null;
		e.error = error;
		if (!error) {
			e.input.value = text;
			e.from = entry;
		}
		this.update();
		e.input.focus();
	}

	/** Drops a translation under way and the language popup of this text box */
	stopLangs(e) {
		if (e.translating) e.translating.abort();
		if (e.langsButton && WV.langLinks.anchor === e.langsButton) WV.langLinks.close();
	}

	// --- Saving ---

	/** What saving does on enwiki: see WV.shortDescText.summary */
	kind() {
		if (this.edit.template) return 'change';
		if (this.facts.source === 'local') return 'custom';
		return this.facts.description ? 'local' : 'add';
	}

	unchanged() {
		const value = WV.shortDescText.clean(this.edit.input.value);
		// enwiki: saving Wikidata's description as it is copies it into the page
		return value === this.edit.initial && !(this.local && this.facts.source === 'central' && value);
	}

	/** The counter, the buttons and the line under the box, after any change */
	update() {
		const e = this.edit;
		const length = [...e.input.value.trim()].length;
		e.count.textContent = String(length);
		e.count.classList.toggle('wv2-shortdesc-long', length > 40);
		e.count.classList.toggle('wv2-shortdesc-too-long', length > 60);
		e.input.disabled = e.cancelButton.disabled = e.busy;
		e.input.readOnly = !!e.translating; // keeps the focus, so Esc still cancels
		e.saveButton.disabled = e.busy || !!e.translating || this.unchanged();
		if (e.langsButton) e.langsButton.disabled = e.busy || !!e.translating;
		e.note.classList.toggle('wv2-shortdesc-error', !!e.error);
		e.note.replaceChildren(e.busy ? WV.loading.bar('저장하는 중…')
			: e.translating ? WV.loading.bar('번역하는 중…')
				: e.error || (e.from ? e.from.name + ' 설명 "' + e.from.text + '"에서 가져왔습니다. 확인한 뒤 저장해 주세요.\n' : '') + this.hint());
	}

	/** Where the text goes: these are public edits */
	hint() {
		const f = this.facts;
		const empty = !this.edit.input.value.trim();
		if (!this.local) {
			return empty && this.edit.initial ? '비워 둔 채 저장하면 위키데이터 ' + f.qid + '의 설명(' + f.lang + ')을 지웁니다.'
				: '위키데이터 ' + f.qid + '의 설명(' + f.lang + ')으로 저장합니다.';
		}
		if (empty && this.edit.initial) return '비워 둔 채 저장하면 일부러 비운 설명(none)으로 문서에 저장합니다.';
		const text = '문서의 {{Short description}} 틀로 저장합니다.';
		const kind = this.kind();
		if (kind === 'custom') return text + ' 지금 설명은 다른 틀이 자동으로 넣은 것입니다.';
		return kind === 'add' && f.qid ? text + ' 위키데이터에도 설명이 없으면 함께 추가합니다.' : text;
	}

	cancel() {
		if (!this.edit || this.edit.busy) return;
		this.close();
		if (this.button) this.button.focus();
	}

	close() {
		this.stopLangs(this.edit);
		this.edit = null;
		this.render();
	}

	/** Is the text box in use? Ctrl+S then saves the description, not the page */
	isFocused() {
		return !!this.edit && this.el.contains(document.activeElement);
	}

	async save() {
		const e = this.edit;
		if (!e || e.busy || e.translating) return;
		if (this.unchanged()) {
			this.cancel();
			return;
		}
		this.stopLangs(e);
		const value = WV.shortDescText.clean(e.input.value);
		e.error = this.problem() || (this.local && WV.shortDescText.hasMarkup(value) ? '짧은 설명에는 위키 문법({{ }}, [[ ]])을 쓸 수 없습니다.' : null);
		e.busy = !e.error;
		this.update();
		if (e.error) return;
		let result;
		try {
			result = this.local ? await this.saveToPage(e, value) : await this.saveToWikidata(e, value);
		} catch (err) {
			console.warn('WikiVault v2: short description not saved', this.wiki, this.view.pageTitle, err);
			const error = this.errorText(err);
			if (this.edit !== e) { // the tab was closed meanwhile
				WV.notify(error, { type: 'error' });
				return;
			}
			e.busy = false;
			e.error = error;
			this.update();
			e.input.focus();
			return;
		}
		WV.notify(this.view.title + ': 짧은 설명을 저장했습니다.', { type: 'success' });
		if (this.edit !== e) return;
		this.token++; // an answer still on its way is older than this
		this.saved = Object.assign({ time: Date.now() }, result);
		Object.assign(this.facts, result);
		this.close();
		if (this.local) this.view.reloadRead(); // a new revision of the page
		else if (this.button) this.button.focus();
	}

	/** @returns {Promise<{description: string, source: string|null}>} what the page shows from now on */
	async saveToWikidata(e, value) {
		await this.setEntity(this.facts, value, await e.entity);
		return { description: value, source: value ? 'central' : null };
	}

	async saveToPage(e, value) {
		const text = WV.shortDescText;
		const f = this.facts;
		const kind = this.kind();
		// The text as it is now, not as it was when the tab was opened
		const base = await this.view.space.read(this.view.uri);
		if (!base.exists) throw new Error('문서가 삭제되었습니다.');
		if (!base.user || base.user.anon) throw new WV.ApiError('assertuserfailed');
		const now = text.find(base.text);
		if ((now && now.value) !== (e.template && e.template.value)) throw new WV.ApiError('editconflict');
		const description = text.forPage(value, f.source === 'local');
		await this.view.space.write(this.view.uri, text.apply(base.text, description, base.redirect), {
			summary: text.summary(kind, f.description, description),
			base
		});
		if (kind === 'add' && description !== 'none') {
			const entity = await e.entity;
			if (entity && !entity.value) {
				await this.setEntity(f, value, entity).catch((err) => {
					console.warn('WikiVault v2: Wikidata description not added', f.qid, err);
					WV.notify('문서에는 저장했지만 위키데이터에는 설명을 추가하지 못했습니다: ' + ((err && err.message) || err), { type: 'warn' });
				});
			}
		}
		return { description: description === 'none' ? '' : description, source: 'local' };
	}

	// --- Wikidata ---

	wikidata() {
		return new mw.ForeignApi('https://www.wikidata.org/w/api.php');
	}

	/** @returns {Promise<{value: string, revid: number}>} the item's description now */
	async readEntity(f) {
		const entity = await this.readDescriptions(f, f.lang);
		const d = (entity.descriptions || {})[f.lang];
		return { value: d ? d.value : '', revid: entity.lastrevid };
	}

	/** The item with its descriptions: in one language, or in all of them */
	async readDescriptions(f, lang) {
		const params = { action: 'wbgetentities', ids: f.qid, props: 'descriptions|info', formatversion: 2 };
		if (lang) params.languages = lang;
		const res = await WV.wiki.call(this.wikidata().get(params));
		const entity = Object.values(res.entities || {})[0]; // a merged item answers under its new id
		if (!entity || entity.missing !== undefined) throw new Error('No such item: ' + f.qid);
		return entity;
	}

	setEntity(f, value, entity) {
		const params = {
			action: 'wbsetdescription',
			id: f.qid,
			language: f.lang,
			value,
			summary: 'WikiVault의 도움을 받아 짧은 설명 편집',
			assert: 'user',
			formatversion: 2
		};
		if (entity) params.baserevid = entity.revid;
		return WV.wiki.call(this.wikidata().postWithToken('csrf', params));
	}

	errorText(e) {
		const code = e && e.code;
		const place = this.local ? WV.CONST.WIKIS[this.wiki].label : '위키데이터';
		if (code === 'assertuserfailed' || code === 'notloggedin') return place + '에 로그인되어 있지 않습니다. 한 번 접속해 로그인 상태를 확인한 뒤 다시 해 주세요.';
		if (code === 'permissiondenied' || code === 'protectedpage') return place + '에서 편집할 권한이 없습니다. (' + code + ')';
		if (code === 'editconflict') return '그사이 다른 편집이 있었습니다. 취소하고 문서를 다시 연 뒤 고쳐 주세요.';
		return '저장하지 못했습니다: ' + ((e && e.message) || e) + (code ? ' (' + code + ')' : '');
	}
};
