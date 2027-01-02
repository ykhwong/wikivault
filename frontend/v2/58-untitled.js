// Untitled tabs and "save as" (design §9, §10.2).
//
//   wv://untitled/57/2   a new page (파일 → 새 페이지, + beside the tabs), shown as '제목 없음 2'
//   wv://untitled/58     text with a name of its own: a translation (59-translate.js)
//
// The text has no place yet: it lives in the drafts store (23-drafts.js) under its URI, so a
// reload keeps it. Saving asks where to put it.
// The first number only tells the drafts apart. It is never used again: a draft left by a
// closed window, or open in another one, would be overwritten. The second is the one the
// user sees: one more than the highest among the open tabs, so 1 when there is none.
//
// The text is edited as source or in kowiki's visual editor (54-visual-hosted.js), two views
// of one text as in the page tabs (55-wiki-page.js): going back to the source, comparing and
// saving take the changes made in the visual editor (takeVisual); while it is open they also go
// into the draft a moment after the last one (keepVisual).
//
// WV.saveAs(text, options) asks for a place (kowiki sandbox subpage, draft namespace,
// any kowiki title, the local or the cloud space), warns before overwriting, and saves.
// Saving to a wiki asks for the edit summary; options.attribution(targetWiki) puts the
// source in front of it (copies and translations: CC BY-SA attribution).
//
// A tab with meta.supplement holds an existing Korean page with additions (59-supplement.js):
// 비교 shows what changed, and 기존 문서에서 열기 takes the text to the tab of that page.

/**
 * Edit summary text naming a wiki source, e.g. '[[:en:Computer]] (판 123) 번역'.
 * @returns {string|null} null when the source is no wiki page
 */
WV.attribution = (srcUri, srcDoc, targetWiki, verb) => {
	const p = WV.uri.parse(srcUri);
	if (!p || p.scheme !== 'wiki') return null;
	const title = (srcDoc && srcDoc.title) || p.title;
	const link = p.wiki === targetWiki ? '[[:' + title + ']]' : '[[:' + (WV.CONST.WIKIS[p.wiki] ? WV.CONST.WIKIS[p.wiki].lang : p.wiki.replace(/wiki$/, '')) + ':' + title + ']]';
	const rev = srcDoc && srcDoc.revision ? ' (판 ' + srcDoc.revision.id + ')' : '';
	return link + rev + verb;
};

WV.untitled = {
	jobs: {}, // uri -> function(view): work to start once the tab is shown (a translation)
	opening: new Set(), // numbers of the new pages whose tab is not there yet

	/**
	 * Opens a new untitled tab.
	 * @param {Object} [options] text, meta: { label, name, source, translation }, job(view)
	 */
	async open(options = {}) {
		const n = WV.storage.get(WV.CONST.STORAGE_KEYS.UNTITLED_NEXT, 1);
		WV.storage.set(WV.CONST.STORAGE_KEYS.UNTITLED_NEXT, n + 1);
		const meta = options.meta || {};
		const number = meta.label ? null : this.nextNumber();
		const uri = WV.uri.internal('untitled/' + n + (number ? '/' + number : ''));
		if (number) this.opening.add(number);
		try {
			await WV.drafts.put({ uri, untitled: true, text: options.text || '', meta });
			if (options.job) this.jobs[uri] = options.job;
			return WV.tabs.open(uri);
		} finally {
			this.opening.delete(number);
		}
	},

	/** The number in '제목 없음 2' for the next new page */
	nextNumber() {
		return Math.max(0, ...this.opening, ...WV.tabs.list.map((t) => this.numberOf(t.uri))) + 1;
	},

	/** @returns {number} 0 for what is no numbered new page */
	numberOf(uri) {
		const match = /^wv:\/\/untitled\/\d+\/(\d+)$/.exec(uri);
		return match ? Number(match[1]) : 0;
	}
};

WV.UntitledView = class {
	constructor(uri, parsed, ctx) {
		this.uri = uri;
		this.ctx = ctx;
		this.title = ['제목 없음', WV.untitled.numberOf(uri)].filter(Boolean).join(' ');
		this.tooltip = this.title;
		this.breadcrumb = '제목 없음 (저장하면 위치를 고릅니다)';
		this.text = '';
		this.meta = {};
		this.mode = null;          // 'source' | 'visual', null: not loaded yet, or a translation streams in
		this.modeToken = 0;
		this.editor = null;
		this.frame = null;         // WV.HostedVisualFrame
		this.started = false;
		this.streaming = false;
		this.previewVisible = WV.sourcePreview.initial();
		this.comparing = false;    // 비교 is shown instead of the editor
		this.comparedText = null;  // the text whose changes were shown last
	}

	render(panel, toolbar) {
		this.modeButtons = {
			source: this.modeButton('source', '원본 편집'),
			visual: this.modeButton('visual', '시각 편집')
		};
		this.previewButton = WV.h('button', { type: 'button', class: 'wv2-tab-action wv2-tab-action-preview', title: '원본 옆에 미리 보기 표시', onclick: () => this.togglePreview() }, '미리 보기');
		this.saveButton = WV.h('button', { type: 'button', class: 'wv2-tab-action wv2-tab-action-primary', title: '저장 위치를 고르고 저장 (Ctrl+S)', onclick: () => this.save() }, '저장…');
		// Of a supplemented page only (59-supplement.js)
		this.compareButton = WV.h('button', { type: 'button', class: 'wv2-tab-action', title: '기존 문서와 달라진 내용 보기', hidden: true, onclick: () => this.setComparing(!this.comparing) }, '비교');
		this.applyButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-action-primary',
			title: '보강한 내용을 기존 문서의 편집 탭에서 엽니다 (저장은 그 탭에서 합니다)',
			hidden: true,
			onclick: () => this.applySupplement()
		}, '기존 문서에서 열기');
		toolbar.append(
			WV.h('div', { class: 'wv2-tab-modes', role: 'group', 'aria-label': '편집 방식' }, this.modeButtons.source, this.modeButtons.visual),
			this.compareButton, this.previewButton, this.applyButton, this.saveButton
		);
		this.banner = WV.h('div', { class: 'wv2-page-banner', hidden: true });
		this.streamEl = WV.h('pre', { class: 'wv2-untitled-stream wv2-page-surface', hidden: true });
		this.sourceEl = WV.h('div', { class: 'wv2-source-split wv2-page-surface' });
		this.frameEl = WV.h('div', { class: 'wv2-frame-host wv2-page-surface', hidden: true }); // visual editor
		this.compareEl = WV.h('div', { class: 'wv2-compare wv2-page-surface', hidden: true });
		panel.classList.add('wv2-page-panel');
		panel.append(this.banner, this.streamEl, this.sourceEl, this.frameEl, this.compareEl);
		this.showLabel();
	}

	/** The name of a translation, also while its tab is in the background after a reload */
	async showLabel() {
		const draft = await WV.drafts.get(this.uri);
		if (this.started || this.disposed || !draft || !draft.meta || !draft.meta.label) return; // load() shows it
		this.title = this.tooltip = draft.meta.label;
		this.ctx.setTitle(this.title);
	}

	modeButton(mode, label) {
		return WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-mode',
			'aria-pressed': 'false',
			disabled: true,
			onclick: () => { if (!WV.sourcePreview.back(this, mode)) this.setMode(mode); }
		}, label);
	}

	onActivate() {
		if (!this.started) {
			this.started = true;
			this.load();
		} else if (this.cursorEditor()) {
			this.editor.focus();
		}
	}

	async load() {
		const draft = await WV.drafts.get(this.uri);
		this.text = (draft && draft.text) || '';
		this.meta = (draft && draft.meta) || {};
		this.applyMeta();
		const job = WV.untitled.jobs[this.uri];
		delete WV.untitled.jobs[this.uri];
		if (job) {
			job(this);
			return;
		}
		const t = this.meta.translation;
		if (t && t.state === 'running') {
			// The page was reloaded during the translation: the stream is gone
			if (this.meta.supplement) {
				await WV.supplement.finish(this, 'stopped', '번역이 끝나기 전에 페이지를 다시 불러와 중단되었습니다.', []);
				return;
			}
			t.state = 'stopped';
			this.writeDraft();
			this.showBanner('번역이 끝나기 전에 페이지를 다시 불러와 번역이 중단되었습니다. 받은 부분까지 남아 있습니다.');
		}
		await this.showEditor();
		if (this.meta.supplement) await this.setComparing(true);
	}

	/** The editor whose cursor the status bar shows (70-statusbar.js), null outside the source editor */
	cursorEditor() {
		return this.sourceEl && !this.sourceEl.hidden ? this.editor : null;
	}

	applyMeta() {
		if (this.meta.label) this.title = this.meta.label;
		this.tooltip = this.title + (this.meta.source ? '\n원본: [' + this.meta.source.wiki + '] ' + this.meta.source.title + ' (판 ' + this.meta.source.revid + ')' : '');
		this.ctx.setTitle(this.title);
		this.updateDirty();
		const supplemented = !!(this.meta.supplement && this.meta.supplement.state === 'ready');
		this.compareButton.hidden = this.applyButton.hidden = !supplemented;
		this.saveButton.classList.toggle('wv2-tab-action-primary', !supplemented);
	}

	showBanner(text, ...buttons) {
		this.banner.replaceChildren(WV.h('span', null, text), ...buttons,
			WV.h('button', { type: 'button', class: 'wv2-icon-button', title: '닫기', onclick: () => { this.banner.hidden = true; } }, WV.icon('close')));
		this.banner.hidden = false;
	}

	async showEditor() {
		this.streamEl.hidden = true;
		this.mode = 'source';
		this.updateView();
		if (!this.editor) {
			this.editorHost = WV.h('div', { class: 'wv2-source-pane' });
			this.previewEl = WV.h('div', { class: 'wv2-source-preview wv2-wiki-page', hidden: !this.previewVisible });
			this.sourceEl.append(this.editorHost, this.previewEl);
			this.editor = await WV.SourceEditor.create(this.editorHost, {
				text: this.text,
				lang: 'ko',
				onChange: (text) => this.onTextChange(text)
			});
		} else {
			this.editor.setValue(this.text);
		}
		if (this.previewVisible) this.refreshPreview();
		this.updateDirty();
		this.updateView(); // there is an editor now: the mode can be changed
		this.editor.focus();
	}

	onTextChange(text) {
		this.text = text;
		this.updateDirty();
		clearTimeout(this.draftTimer);
		this.draftTimer = setTimeout(() => this.writeDraft(), 800);
		if (this.previewVisible && this.mode === 'source') {
			clearTimeout(this.previewTimer);
			this.previewTimer = setTimeout(() => this.refreshPreview(), 1500);
		}
	}

	// --- Source and visual editor ---

	/** Shows what belongs to the mode, or the comparison instead */
	updateView() {
		const shown = this.comparing ? null : this.mode;
		this.sourceEl.hidden = shown !== 'source';
		this.frameEl.hidden = shown !== 'visual';
		this.compareEl.hidden = !this.comparing;
		Object.keys(this.modeButtons).forEach((mode) => {
			const button = this.modeButtons[mode];
			button.classList.toggle('wv2-selected', shown === mode);
			button.setAttribute('aria-pressed', String(shown === mode));
			button.disabled = this.streaming || !this.editor;
		});
		this.compareButton.classList.toggle('wv2-selected', this.comparing);
		this.previewButton.hidden = this.mode === 'visual';
		this.previewButton.disabled = this.comparing;
		WV.events.emit('cursor');
	}

	/** Also leaves the comparison */
	async setMode(mode) {
		if (this.streaming || !this.editor) return;
		WV.sourcePreview.leave(this, mode);
		const token = ++this.modeToken;
		if (mode === 'source') {
			// The source shows what was changed in the visual editor
			const taken = await this.takeVisual();
			if (token !== this.modeToken || this.disposed) return;
			if (!taken) mode = 'visual'; // the changes are only there
		}
		this.mode = mode;
		this.comparing = false;
		this.updateView();
		if (mode === 'visual') {
			this.showVisual(); // tells the user itself when it fails
			return;
		}
		if (this.previewVisible) this.refreshPreview();
		this.editor.focus();
	}

	/** Shows the tab's text in the visual editor */
	async showVisual() {
		const text = this.currentText();
		if (this.frame && this.frame.syncedText === text) return; // as it was left, with its undo history
		if (!this.frame) {
			const created = new WV.HostedVisualFrame(this.frameEl, {
				wiki: WV.CONST.HOME_WIKI,
				onSave: () => this.save(),
				onDirty: () => this.updateDirty(),
				onClosed: () => this.onFrameClosed(created),
				onSource: () => this.setMode('source'),
				onSettled: () => this.keepVisual()
			});
			this.frame = created;
		}
		const frame = this.frame;
		try {
			await frame.show({ text, base: {}, dirty: true, section: null });
		} catch (e) {
			if (this.frame !== frame) return; // closed on purpose
			console.warn('WikiVault v2: the visual editor failed', this.uri, e);
			this.dropFrame();
			WV.notify('시각 편집기를 열지 못했습니다. (' + ((e && e.message) || e) + ')', { type: 'error' });
			if (this.mode === 'visual') await this.setMode('source');
		}
	}

	/**
	 * Takes the changes made in the visual editor into the text.
	 * @returns {Promise<boolean>} false: they could not be converted (the user was told)
	 */
	takeVisual() {
		if (!this.frame) return Promise.resolve(true);
		if (!this.taking) {
			this.taking = this.pullVisual().finally(() => {
				this.taking = null;
			});
		}
		return this.taking;
	}

	async pullVisual() {
		const frame = this.frame;
		let text;
		try {
			text = await frame.takeText();
		} catch (e) {
			if (this.frame !== frame) return true; // closed: the changes were given up
			console.warn('WikiVault v2: failed to take the visual editor\'s text', this.uri, e);
			WV.notify('시각 편집기의 내용을 가져오지 못했습니다. 변경 사항은 시각 편집기에 그대로 있습니다. (' +
				((e && e.message) || e) + ')', { type: 'error' });
			return false;
		}
		if (this.frame === frame && text !== null) this.setText(text);
		return true;
	}

	/** A moment after the last change in the visual editor: into the text, and so into the draft */
	async keepVisual() {
		const frame = this.frame;
		if (!frame || this.taking || this.mode !== 'visual') return;
		let text = null;
		try {
			text = await frame.takeText({ quiet: true });
		} catch (e) {
			console.warn('WikiVault v2: failed to keep the visual editor\'s text', this.uri, e);
		}
		if (this.frame === frame && text !== null) this.setText(text);
	}

	setText(text) {
		if (this.editor.getValue() !== text) this.editor.setValue(text);
		this.onTextChange(text);
	}

	/** Closed with the editor's own button; changes that were not taken are gone */
	onFrameClosed(frame) {
		if (this.frame !== frame) return;
		this.dropFrame();
		this.updateDirty();
		if (this.mode === 'visual') this.setMode('source');
	}

	dropFrame() {
		if (!this.frame) return;
		const frame = this.frame;
		this.frame = null;
		frame.destroy();
	}

	// --- Streaming (translations) ---

	beginStream(message, onStop) {
		this.streaming = true;
		this.text = '';
		this.mode = null;
		this.updateView();
		this.streamEl.hidden = false;
		this.streamEl.textContent = '';
		this.showBanner(message, WV.h('button', { type: 'button', class: 'wv2-button', onclick: onStop }, '중지'));
		this.saveButton.disabled = true;
	}

	appendStream(chunk) {
		this.text += chunk;
		this.streamEl.textContent = this.text;
		this.streamEl.scrollTop = this.streamEl.scrollHeight;
		clearTimeout(this.draftTimer);
		this.draftTimer = setTimeout(() => this.writeDraft(), 1500);
	}

	async endStream(text, message) {
		if (this.disposed) return; // closed during the translation
		this.streaming = false;
		this.text = text;
		this.applyMeta();
		this.saveButton.disabled = false;
		if (message) this.showBanner(message);
		else this.banner.hidden = true;
		await this.writeDraft();
		await this.showEditor();
	}

	// --- Supplemented pages (59-supplement.js) ---

	currentText() {
		return this.editor ? this.editor.getValue() : this.text;
	}

	/** 비교: the changes to the existing page and what to check, instead of the editor */
	async setComparing(on) {
		const s = this.meta.supplement;
		if (!s || s.state !== 'ready') return;
		if (!on) {
			await this.setMode(this.mode);
			return;
		}
		const token = ++this.modeToken;
		if (!await this.takeVisual() || token !== this.modeToken || this.disposed) return;
		this.comparing = true;
		this.updateView();
		const text = this.currentText();
		const status = WV.h('div', { class: 'wv2-wiki-status' }, WV.loading.bar('기존 문서와 비교하는 중…'));
		this.compareEl.replaceChildren(WV.supplement.noteList(s.notes), status);
		try {
			const diff = await WV.supplement.diff(s.uri, s.baseText, text);
			if (!status.isConnected) return; // compared again in the meantime
			status.replaceWith(diff);
			this.comparedText = text;
		} catch (e) {
			status.replaceChildren('기존 문서와 비교하지 못했습니다. (' + ((e && e.message) || e) + ') 비교를 껐다가 다시 켜 주세요.');
		}
	}

	async applySupplement() {
		this.applyButton.disabled = true;
		try {
			if (!await this.takeVisual()) return;
			await WV.supplement.openInArticle(this);
		} finally {
			this.applyButton.disabled = false;
		}
	}

	/** Closes the tab without asking: its text is somewhere else now */
	async discard() {
		await WV.drafts.remove(this.uri);
		this.text = '';
		this.ctx.setDirty(false);
		await WV.tabs.close(WV.tabs.list.find((t) => t.view === this).id);
	}

	// --- Preview, dirty state, drafts ---

	togglePreview() {
		this.previewVisible = !this.previewVisible;
		WV.sourcePreview.keep(this.previewVisible);
		if (this.previewEl) this.previewEl.hidden = !this.previewVisible;
		this.previewButton.classList.toggle('wv2-selected', this.previewVisible);
		if (this.previewVisible) this.refreshPreview();
	}

	async refreshPreview() {
		if (!this.previewEl || this.mode !== 'source') return;
		const token = (this.previewToken || 0) + 1;
		this.previewToken = token;
		const title = this.meta.name || '제목 없음';
		try {
			const result = await WV.spaces.wiki(WV.CONST.HOME_WIKI).preview(WV.uri.wiki(WV.CONST.HOME_WIKI, title), this.text);
			if (token === this.previewToken) WV.wikiHtml.show(this.previewEl, WV.CONST.HOME_WIKI, result);
		} catch (e) {
			if (token === this.previewToken) this.previewEl.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '미리 보기를 만들지 못했습니다. (' + ((e && e.message) || e) + ')'));
		}
	}

	updateDirty() {
		this.ctx.setDirty(!!this.text || !!(this.frame && this.frame.modified));
	}

	writeDraft() {
		clearTimeout(this.draftTimer);
		if (this.disposed) return Promise.resolve(); // dispose() removed it for good
		return WV.drafts.put({ uri: this.uri, untitled: true, text: this.text, meta: this.meta });
	}

	// --- Saving ---

	save() {
		if (this.streaming) {
			WV.notify('번역이 끝난 뒤에 저장할 수 있습니다.');
			return Promise.resolve(false);
		}
		return this.saveAs();
	}

	saveAsSource() {
		const source = this.meta.source;
		return {
			text: this.currentText(),
			name: this.meta.name || '',
			noArticleMessage: this.meta.supplement
				? '보강한 문서는 여기에서 일반 문서에 바로 저장할 수 없습니다. \'기존 문서에서 열기\'로 기존 문서의 편집 탭에서 저장해 주세요.' : null,
			attribution: this.meta.supplement ? (targetWiki) => WV.supplement.copySummary(this, targetWiki) : source
				? (targetWiki) => WV.attribution(WV.uri.wiki(source.wiki, source.title), { title: source.title, revision: { id: source.revid } }, targetWiki, ' 번역')
				: null,
			// A fresh translation goes somewhere to be reviewed first (WikiVault subpage,
			// draft…), not straight into an article: 일반 문서로 게시 moves it later (73-publish.js)
			noArticle: !!this.meta.translation,
			// 일반 설정 → 토론 문서에 번역된 문서 틀 부착 (72-preferences.js)
			afterSave: source && this.meta.translation ? (uri) => WV.preferences.attachTemplate(uri, source) : null
		};
	}

	async saveAs() {
		if (!await this.takeVisual()) return false;
		const source = this.saveAsSource();
		if (!source.text.trim()) {
			WV.notify('저장할 내용이 없습니다.');
			return false;
		}
		const uri = await WV.saveAs(source.text, source);
		if (!uri) return false;
		await this.discard();
		const tab = WV.tabs.open(uri);
		// A new translation: how it becomes an article (61-next-card.js)
		if (this.meta.translation && !this.meta.supplement && tab && tab.view.whenLoaded) WV.nextCard.guide(tab.view);
		return true;
	}

	dispose() {
		this.disposed = true;
		clearTimeout(this.draftTimer);
		clearTimeout(this.previewTimer);
		if (this.onDispose) this.onDispose();
		this.dropFrame();
		WV.drafts.remove(this.uri); // tabs.close asked before giving the text up
		if (this.editor) this.editor.destroy();
	}
};

WV.untitledTabType = {
	test: (parsed) => !!parsed && parsed.scheme === 'wv' && /^untitled\/\d+(\/\d+)?$/.test(parsed.name),
	create: (uri, parsed, ctx) => new WV.UntitledView(uri, parsed, ctx)
};

// --- Save as ---

WV.SAVE_PLACES = [
	{ id: 'wikivault', label: 'WikiVault 하위 문서 (내 사용자 문서 아래)', wiki: true },
	{ id: 'sandbox', label: '연습장 (내 사용자 문서 아래)', wiki: true },
	{ id: 'draft', label: '초안 이름공간', wiki: true },
	{ id: 'local', label: '로컬 스페이스 (내 컴퓨터의 연결한 폴더)' },
	{ id: 'cloud', label: '클라우드 스페이스' },
	{ id: 'wiki', label: '한국어 위키백과 (제목 직접 입력)', wiki: true }
];

/**
 * URI a place and a name stand for.
 * @returns {Promise<string>}
 */
WV.saveTarget = async (place, name) => {
	const text = String(name || '').replace(/_/g, ' ').trim();
	if (!text) throw new Error('이름을 입력해 주세요.');
	const home = WV.CONST.HOME_WIKI;
	if (place === 'wikivault') return WV.uri.wiki(home, '사용자:' + mw.config.get('wgUserName') + '/WikiVault/' + text);
	if (place === 'sandbox') return WV.uri.wiki(home, '사용자:' + mw.config.get('wgUserName') + '/연습장/' + text);
	if (place === 'draft') return WV.uri.wiki(home, '초안:' + text);
	if (place === 'wiki') return WV.uri.wiki(home, text);
	// Files: the path of the kowiki title (컴퓨터 -> /일반/컴퓨터.wiki)
	const path = WV.titlePath.toPath(text, await WV.wiki.table(home)).path;
	return WV.uri[place](path);
};

/** Is the URI a kowiki article (namespace 0)? Fresh translations may not be saved there. */
WV.isHomeArticle = (uri) => {
	const p = WV.uri.parse(uri);
	if (!p || p.scheme !== 'wiki' || !WV.wiki.isHome(p.wiki)) return false;
	try {
		return new mw.Title(p.title).getNamespaceId() === 0;
	} catch (e) {
		return false;
	}
};

WV.NO_ARTICLE_MESSAGE = '번역한 문서는 일반 문서에 바로 게시할 수 없습니다. 먼저 WikiVault 하위 문서나 초안 등에 게시해 검토한 뒤, ' +
	'그 문서 탭의 \'일반 문서로 게시\'로 옮겨 주세요.';

/**
 * Asks where to save: a place and a name.
 * @param {Object} [options] name, noArticle (a fresh translation: kowiki articles are refused),
 *   noArticleMessage (why, if not WV.NO_ARTICLE_MESSAGE)
 * @returns {Promise<string|null>} the target URI
 */
WV.dialog.saveAsDialog = async function (options = {}) {
	const loggedIn = !!mw.config.get('wgUserName');
	const places = WV.SAVE_PLACES.filter((p) => (p.id !== 'sandbox' && p.id !== 'wikivault') || loggedIn);
	// A translation starts on the WikiVault subpage (as v1 publishes); other text where it was last saved
	const lastPlace = WV.storage.get(WV.CONST.STORAGE_KEYS.SAVE_PLACE, places[0].id);
	const placeInput = new OO.ui.RadioSelectInputWidget({
		options: places.map((p) => ({ data: p.id, label: p.label })),
		value: options.noArticle && loggedIn ? 'wikivault' : lastPlace
	});
	if (!places.some((p) => p.id === placeInput.getValue())) placeInput.setValue(places[0].id);
	const nameInput = new OO.ui.TextInputWidget({ value: options.name || '', placeholder: '문서 제목' });
	const targetEl = $('<p>').addClass('wv2-dialog-help');
	let current = null;
	const update = async () => {
		const token = {};
		current = token;
		try {
			const uri = await WV.saveTarget(placeInput.getValue(), nameInput.getValue());
			if (current !== token) return;
			const blocked = !!options.noArticle && WV.isHomeArticle(uri);
			targetEl.toggleClass('wv2-dialog-error', blocked)
				.text(blocked ? '⚠ ' + WV.uri.label(uri) + ': ' + (options.noArticleMessage || WV.NO_ARTICLE_MESSAGE) : '저장 위치: ' + WV.uri.label(uri));
		} catch (e) {
			if (current === token) targetEl.text(e.message);
		}
	};
	placeInput.on('change', update);
	nameInput.on('change', update);
	update();
	const $content = $('<div>').addClass('wv2-save-dialog').append(
		new OO.ui.FieldLayout(placeInput, { label: '저장할 곳', align: 'top' }).$element,
		new OO.ui.FieldLayout(nameInput, { label: '제목', align: 'top' }).$element,
		targetEl,
		$('<p>').addClass('wv2-dialog-help').text('로컬·클라우드에는 제목에 맞는 경로(예: /일반/컴퓨터.wiki)로 저장합니다.'),
		options.noArticle
			? $('<p>').addClass('wv2-dialog-help').text('번역한 문서는 검토를 위해 일반 문서가 아닌 곳(WikiVault 하위 문서, 초안 등)에 먼저 게시합니다.')
			: null
	);
	const win = this.manager.openWindow(this.messageDialog, {
		title: '다른 이름으로 저장',
		message: $content,
		size: 'medium',
		actions: [
			{ action: 'cancel', label: '취소', flags: 'safe' },
			{ action: 'accept', label: '다음', flags: ['primary', 'progressive'] }
		]
	});
	nameInput.on('enter', () => this.messageDialog.executeAction('accept'));
	Promise.resolve(win.opened).then(() => nameInput.focus());
	const data = await Promise.resolve(win.closed);
	if (!data || data.action !== 'accept') return null;
	WV.storage.set(WV.CONST.STORAGE_KEYS.SAVE_PLACE, placeInput.getValue());
	return WV.saveTarget(placeInput.getValue(), nameInput.getValue());
};

/**
 * Saves text to a place the user picks (design §9): warns before overwriting, asks
 * for the edit summary on wikis (the attribution goes first), and saves.
 * @param {Object} options name (suggested title), attribution(targetWiki) -> string|null,
 *   noArticle: refuse kowiki articles (a fresh translation),
 *   afterSave(uri): run once it is saved (not awaited)
 * @returns {Promise<string|null>} the saved URI
 */
WV.saveAs = async (text, options = {}) => {
	let name = options.name;
	for (;;) {
		let uri;
		try {
			uri = await WV.dialog.saveAsDialog({ name, noArticle: options.noArticle, noArticleMessage: options.noArticleMessage });
		} catch (e) {
			await WV.dialog.alert(e.message, { title: '다른 이름으로 저장' });
			continue;
		}
		if (!uri) return null;
		if (options.noArticle && WV.isHomeArticle(uri)) {
			await WV.dialog.alert(options.noArticleMessage || WV.NO_ARTICLE_MESSAGE, { title: '일반 문서에는 저장할 수 없습니다' });
			name = WV.uri.parse(uri).title;
			continue;
		}
		name = null;
		try {
			if (await WV.saveTo(uri, text, options)) return uri;
		} catch (e) {
			console.warn('WikiVault v2: save as failed', uri, e);
			await WV.dialog.alert(WV.uri.label(uri) + ' 에 저장하지 못했습니다: ' + ((e && e.message) || e) +
				(e && e.code ? ' (' + e.code + ')' : ''), { title: '저장 실패' });
		}
		return null;
	}
};

WV.saveTo = async (uri, text, options) => {
	const space = WV.spaces.forUri(uri);
	const label = WV.uri.label(uri);
	const p = WV.uri.parse(uri);
	if (p.scheme !== 'wiki') {
		const status = await space.status();
		if (status.state === 'prompt') await space.allow();
		else if (status.state === 'login') await space.login();
		else if (status.state === 'none') throw new Error('연결한 로컬 폴더가 없습니다. 탐색기의 로컬 스페이스에서 폴더를 먼저 연결해 주세요.');
		else if (status.state === 'unsupported') throw new Error('이 브라우저는 로컬 스페이스를 지원하지 않습니다.');
	}
	const doc = await space.read(uri);
	if (p.scheme === 'wiki' && doc.actions && !doc.actions.edit) throw new Error('이 문서를 편집할 권한이 없습니다.');
	if (doc.exists) {
		const ok = await WV.dialog.confirm(label + ' 항목은 이미 있습니다. 저장하면 지금 내용을 덮어씁니다.', {
			title: '덮어쓰기', okLabel: '덮어쓰기', destructive: true
		});
		if (!ok) return false;
	}
	let summary = '';
	let minor = false;
	if (p.scheme === 'wiki') {
		const attribution = options.attribution ? options.attribution(p.wiki) : null;
		const choice = await WV.dialog.saveDialog({
			pages: [label],
			prefix: attribution,
			warning: doc.user && doc.user.anon ? p.wiki + '에 로그인하지 않았습니다. 저장하면 편집자로 IP 주소가 공개됩니다.' : null
		});
		if (!choice) return false;
		summary = [attribution, choice.summary].filter(Boolean).join(' ');
		minor = choice.minor;
	}
	const result = await space.write(uri, text, { summary, minor, base: doc, tags: options.noArticle ? 'wikivault' : null });
	WV.notify(result.nochange ? label + ': 바뀐 내용이 없습니다.' : label + ' 에 저장했습니다.');
	if (options.afterSave) options.afterSave(uri);
	return true;
};
