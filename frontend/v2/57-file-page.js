// Tab of a local or cloud page file (local:///일반/컴퓨터.wiki), design §7.2.
//
// Modes: read (the editor's text rendered with kowiki's parser, as the page the path
// maps to) and source (the wiki's CodeMirror, 53-source-editor.js, with the same
// side preview as wiki pages). There is no visual editor outside kowiki.
//
// Saving is private (nothing is published), so it asks for no edit summary:
// Ctrl+S saves at once. Conflicts are checked as for wiki pages: the file's revision
// when it was read (local: lastModified and size; cloud: its save counter) must
// still be the current one, so a change made in another tab, program or computer is
// shown before it would be overwritten. The editor keeps a draft in IndexedDB.
//
// Before a local folder may be read again after a reload, the browser wants a click
// (requestPermission); the cloud space wants the WikiVault login. The tab shows that
// button instead of the editor, and loads once access is there.

WV.FilePageView = class {
	constructor(uri, parsed, ctx) {
		this.uri = uri;
		this.ctx = ctx;
		this.scheme = parsed.scheme;
		this.path = parsed.path;
		this.space = WV.spaces.forUri(uri);
		this.title = WV.uri.label(uri);
		this.needsSummary = false; // 모두 저장 saves it without the summary dialog
		this.doc = null;
		this.base = null;
		this.baseText = '';
		this.mode = null;
		this.started = false;
		this.editor = null;
		this.dirty = false;
		this.previewVisible = WV.sourcePreview.initial();
		this.outline = new WV.Outline(); // sidebar 개요 + breadcrumb (63-outline.js)
		this.onSpace = (scheme) => {
			if (scheme === this.scheme && this.gated) this.load();
		};
	}

	render(panel, toolbar) {
		this.panel = panel;
		this.modeButtons = {
			read: this.modeButton('read', '읽기'),
			source: this.modeButton('source', '원본 편집')
		};
		this.previewButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-action-preview',
			title: '원본 옆에 미리 보기 표시',
			hidden: true,
			onclick: () => this.togglePreview()
		}, '미리 보기');
		this.saveButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-action-primary',
			title: '저장 (Ctrl+S)',
			hidden: true,
			onclick: () => this.save()
		}, '저장');
		toolbar.append(
			WV.h('div', { class: 'wv2-tab-modes', role: 'group', 'aria-label': '보기 방식' }, this.modeButtons.read, this.modeButtons.source),
			this.previewButton,
			this.saveButton
		);
		this.banner = WV.h('div', { class: 'wv2-page-banner', hidden: true });
		this.readEl = WV.h('div', { class: 'wv2-wiki-page wv2-page-surface', hidden: true });
		this.sourceEl = WV.h('div', { class: 'wv2-source-split wv2-page-surface', hidden: true });
		this.statusEl = WV.h('div', { class: 'wv2-wiki-page' }, WV.h('div', { class: 'wv2-wiki-status' }, WV.loading.bar()));
		panel.classList.add('wv2-page-panel');
		panel.append(this.banner, this.statusEl, this.readEl, this.sourceEl);
		WV.events.on('space', this.onSpace);
		this.updateModeButtons();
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
		} else if (this.mode === 'source' && this.editor) {
			this.editor.focus();
		}
	}

	setStatus(...children) {
		this.statusEl.hidden = false;
		this.statusEl.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, ...children));
	}

	async load() {
		if (this.doc) return;
		this.gated = false;
		let doc;
		try {
			doc = await this.space.read(this.uri);
		} catch (e) {
			if (['needpermission', 'noroot', 'auth_required', 'unsupported'].includes(e.code)) {
				this.showGate(e);
				return;
			}
			console.warn('WikiVault v2: failed to read', this.uri, e);
			this.setStatus('파일을 불러오지 못했습니다. (' + ((e && e.message) || e) + ')');
			this.outline.showMessage('파일을 불러오지 못했습니다.');
			return;
		}
		if (this.doc) return; // loaded meanwhile (two retries at once)
		this.setDoc(doc);
		this.base = doc;
		this.baseText = doc.text;
		this.statusEl.hidden = true;
		const draft = await WV.drafts.get(this.uri);
		if (draft && draft.text !== doc.text) {
			this.base = Object.assign({}, doc, {
				revision: draft.baseRevId !== null && draft.baseRevId !== undefined ? { id: draft.baseRevId, timestamp: draft.baseTimestamp } : null,
				exists: draft.baseExists
			});
			this.baseText = draft.baseText !== undefined ? draft.baseText : doc.text;
			await this.setMode('source');
			this.editor.setValue(draft.text);
			this.onEditorChange(draft.text, { skipDraft: true });
			this.showDraftBanner(draft);
		} else {
			await this.setMode(this.requestedMode || 'source');
		}
	}

	/** The editor whose cursor the status bar shows (70-statusbar.js), null in read mode */
	cursorEditor() {
		return this.mode === 'source' ? this.editor : null;
	}

	/** Mode asked for from outside (terminal: open → read, vi → source), as in 55-wiki-page.js */
	requestMode(mode) {
		if (this.doc && this.mode) this.setMode(mode);
		else this.requestedMode = mode;
	}

	/** The button the space needs before it can be read: allow (local), log in (cloud) */
	showGate(error) {
		this.gated = true;
		this.outline.showMessage(error.message);
		const button = (label, onclick) => WV.h('button', { type: 'button', class: 'wv2-button wv2-button-primary', onclick }, label);
		if (error.code === 'needpermission') {
			this.setStatus(error.message + ' ', button('권한 허용', () => {
				WV.spaces.local().allow().then(() => this.load(), (e) => this.setStatus(String(e.message || e)));
			}));
		} else if (error.code === 'auth_required' && mw.config.get('wgUserName')) {
			this.setStatus(error.message + ' ', button('로그인', () => {
				WV.spaces.cloud().login().then(() => this.load(), (e) => this.setStatus(String(e.message || e)));
			}));
		} else {
			this.setStatus(error.message);
		}
	}

	setDoc(doc) {
		this.doc = doc;
		const tips = [this.title];
		if (!doc.exists) tips.push('아직 저장하지 않은 새 파일');
		if (doc.revision && doc.revision.timestamp) tips.push('마지막 저장: ' + new Date(doc.revision.timestamp).toLocaleString('ko-KR'));
		this.tooltip = tips.join('\n');
		this.ctx.refresh();
	}

	async setMode(mode) {
		if (!this.doc) return;
		WV.sourcePreview.leave(this, mode);
		this.mode = mode;
		this.readEl.hidden = mode !== 'read';
		this.sourceEl.hidden = mode !== 'source';
		if (mode === 'read') {
			this.renderInto(this.readEl, this.editor ? this.editor.getValue() : this.baseText);
			this.outline.showHtml(this.readEl);
		} else {
			await this.ensureEditor();
			this.outline.showEditor(this.editor);
			this.editor.focus();
		}
		this.updateModeButtons();
	}

	updateModeButtons() {
		Object.keys(this.modeButtons).forEach((mode) => {
			const selected = this.mode === mode;
			this.modeButtons[mode].classList.toggle('wv2-selected', selected);
			this.modeButtons[mode].setAttribute('aria-pressed', String(selected));
			this.modeButtons[mode].disabled = !this.doc;
		});
		this.previewButton.hidden = this.mode !== 'source';
		this.previewButton.classList.toggle('wv2-selected', this.previewVisible);
		this.saveButton.hidden = !this.doc;
	}

	async ensureEditor() {
		if (this.editor) return;
		this.editorHost = WV.h('div', { class: 'wv2-source-pane' });
		this.previewEl = WV.h('div', { class: 'wv2-source-preview wv2-wiki-page', hidden: !this.previewVisible });
		this.sourceEl.append(this.editorHost, this.previewEl);
		this.editorPromise = this.editorPromise || WV.SourceEditor.create(this.editorHost, {
			text: this.baseText,
			lang: 'ko',
			onChange: (text) => this.onEditorChange(text)
		});
		this.editor = await this.editorPromise;
		if (this.previewVisible) this.refreshPreview();
	}

	onEditorChange(text, options = {}) {
		this.updateDirty();
		this.outline.textChanged();
		if (!options.skipDraft) this.scheduleDraft();
		if (this.previewVisible) {
			clearTimeout(this.previewTimer);
			this.previewTimer = setTimeout(() => this.refreshPreview(), 1500);
		}
	}

	togglePreview() {
		this.previewVisible = !this.previewVisible;
		WV.sourcePreview.keep(this.previewVisible);
		if (this.previewEl) this.previewEl.hidden = !this.previewVisible;
		if (this.previewVisible) this.refreshPreview();
		this.updateModeButtons();
	}

	refreshPreview() {
		if (this.editor && this.previewEl) this.renderInto(this.previewEl, this.editor.getValue());
	}

	async renderInto(container, text) {
		const token = (container.wv2RenderToken || 0) + 1;
		container.wv2RenderToken = token;
		if (!container.firstChild) container.append(WV.h('div', { class: 'wv2-wiki-status' }, WV.loading.bar('미리 보기를 만드는 중…')));
		try {
			const result = await this.space.preview(this.uri, text);
			if (token !== container.wv2RenderToken) return;
			WV.wikiHtml.show(container, WV.CONST.HOME_WIKI, result);
		} catch (e) {
			if (token !== container.wv2RenderToken) return;
			container.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '미리 보기를 만들지 못했습니다. (' + ((e && e.message) || e) + ')'));
		}
	}

	// --- Dirty state and drafts ---

	updateDirty() {
		this.dirty = !!(this.editor && this.editor.getValue() !== this.baseText);
		this.ctx.setDirty(this.dirty);
	}

	scheduleDraft() {
		clearTimeout(this.draftTimer);
		this.draftTimer = setTimeout(() => this.writeDraft(), 800);
	}

	writeDraft() {
		clearTimeout(this.draftTimer);
		if (!this.editor) return Promise.resolve();
		const text = this.editor.getValue();
		if (text === this.baseText) return WV.drafts.remove(this.uri);
		return WV.drafts.put({
			uri: this.uri,
			text,
			baseText: this.baseText,
			baseRevId: this.base.revision ? this.base.revision.id : null,
			baseTimestamp: this.base.revision ? this.base.revision.timestamp : null,
			baseExists: this.base.exists
		});
	}

	showDraftBanner(draft) {
		const when = new Date(draft.savedAt).toLocaleString('ko-KR');
		const changed = this.doc.revision ? draft.baseRevId !== this.doc.revision.id : draft.baseExists;
		this.banner.replaceChildren(
			WV.h('span', null, '저장하지 않은 임시 저장본(' + when + ')을 불러왔습니다.' +
				(changed ? ' 그 뒤에 파일이 바뀌었으므로, 저장할 때 충돌로 알려 드립니다.' : '')),
			WV.h('button', { type: 'button', class: 'wv2-button', onclick: () => this.discardDraft() }, '임시 저장본 버리기'),
			WV.h('button', { type: 'button', class: 'wv2-icon-button', title: '닫기', onclick: () => { this.banner.hidden = true; } }, WV.icon('close'))
		);
		this.banner.hidden = false;
	}

	async discardDraft() {
		const ok = await WV.dialog.confirm('임시 저장본을 버리고 저장된 내용으로 되돌릴까요?', {
			title: '임시 저장본 버리기', okLabel: '버리기', destructive: true
		});
		if (!ok) return;
		this.banner.hidden = true;
		await WV.drafts.remove(this.uri);
		this.base = this.doc;
		this.baseText = this.doc.text;
		this.editor.setValue(this.doc.text);
		this.updateDirty();
		this.outline.textChanged();
		if (this.previewVisible) this.refreshPreview();
	}

	// --- Saving ---

	async save() {
		if (!this.doc) return false;
		if (this.mode !== 'source') await this.setMode('source');
		if (!this.dirty && this.doc.exists) {
			WV.notify('저장할 변경 사항이 없습니다.');
			return false;
		}
		return this.saveWith({});
	}

	canBatchSave() {
		return !!(this.dirty && this.editor);
	}

	saveWarning() {
		return null;
	}

	/** @returns {Promise<boolean>} saved */
	async saveWith() {
		const text = this.editor.getValue();
		this.saveButton.disabled = true;
		try {
			let result;
			try {
				result = await this.space.write(this.uri, text, { base: this.base });
			} catch (e) {
				if (!(e instanceof WV.ApiError) || !['editconflict', 'pagedeleted', 'articleexists'].includes(e.code)) throw e;
				const latest = await this.space.read(this.uri);
				if (!await this.confirmOverwrite(e.code)) return false;
				// Over what is there now (still checked: a third change in between is caught)
				result = await this.space.write(this.uri, text, { base: latest });
			}
			await this.afterSave(text, result);
			return true;
		} catch (e) {
			console.warn('WikiVault v2: save failed', this.uri, e);
			if (['needpermission', 'auth_required'].includes(e.code)) {
				await WV.dialog.alert(e.message + ' 내용은 편집기와 임시 저장본에 남아 있습니다.', { title: '저장 실패' });
			} else {
				await WV.dialog.alert(this.title + ' 파일을 저장하지 못했습니다: ' + ((e && e.message) || e) +
					(e && e.code ? ' (' + e.code + ')' : ''), { title: '저장 실패' });
			}
			return false;
		} finally {
			this.saveButton.disabled = false;
		}
	}

	/** 파일 → 다른 이름으로 저장 */
	saveAsSource() {
		return {
			text: this.editor ? this.editor.getValue() : this.baseText,
			name: WV.titlePath.displayName(WV.FileSpace.segments(this.path).pop() || ''),
			attribution: null
		};
	}

	async confirmOverwrite(code) {
		const where = this.scheme === 'local' ? '다른 프로그램이나 탭에서' : '다른 탭이나 컴퓨터에서';
		const messages = {
			editconflict: '편집하는 동안 ' + where + ' 이 파일을 고쳤습니다.',
			pagedeleted: '편집하는 동안 이 파일이 지워졌거나 옮겨졌습니다.',
			articleexists: '편집하는 동안 ' + where + ' 같은 이름의 파일을 만들었습니다.'
		};
		const action = await WV.dialog.choose($('<div>').append(
			$('<p>').text(messages[code]),
			$('<p>').text(code === 'pagedeleted'
				? '내 내용으로 저장하면 파일을 다시 만듭니다. 취소하면 내 내용은 편집기에 그대로 남습니다.'
				: '내 내용으로 저장하면 그 변경 사항을 덮어씁니다. 취소하면 내 내용은 편집기에 그대로 남습니다.')
		), {
			title: '저장 충돌',
			actions: [
				{ action: 'cancel', label: '취소', flags: 'safe' },
				{ action: 'overwrite', label: '내 내용으로 저장', flags: ['primary', 'destructive'] }
			]
		});
		return action === 'overwrite';
	}

	async afterSave(text, result) {
		await WV.drafts.remove(this.uri);
		clearTimeout(this.draftTimer);
		this.banner.hidden = true;
		this.baseText = text;
		const doc = Object.assign({}, this.doc, {
			exists: true,
			text,
			revision: { id: result.revid, timestamp: result.timestamp }
		});
		this.setDoc(doc);
		this.base = doc;
		this.updateDirty();
		WV.notify(result.nochange ? this.title + ': 바뀐 내용이 없습니다.' : this.title + ' 파일을 저장했습니다.');
	}

	dispose() {
		clearTimeout(this.draftTimer);
		clearTimeout(this.previewTimer);
		WV.events.off('space', this.onSpace);
		this.outline.dispose();
		if (this.editor) {
			WV.drafts.remove(this.uri); // closing the tab gave the changes up (tabs.close asked)
			this.editor.destroy();
		}
	}
};

WV.filePageTabType = {
	test: (parsed) => !!parsed && (parsed.scheme === 'local' || parsed.scheme === 'cloud') &&
		WV.titlePath.isPageFile(WV.FileSpace.segments(parsed.path).pop()),
	create: (uri, parsed, ctx) => new WV.FilePageView(uri, parsed, ctx)
};
