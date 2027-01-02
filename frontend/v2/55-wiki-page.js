// Tab of a wiki page (wiki://kowiki/컴퓨터), design §7.2.
//
// Modes (buttons on the bar under the tabs):
//   read     rendered HTML (action=parse); every page opens in this mode
//            (except a draft waiting to be restored)
//   source   wikitext on every wiki: WikiEditor / CodeMirror (53-source-editor.js) +
//            preview, saved through mw.Api/ForeignApi
//   visual   kowiki and enwiki (WIKIS[wiki].visual): the visual editor in an iframe.
//            kowiki's pages (54-visual-frame.js) are saved through its own dialog, those of
//            other wikis (54-visual-other-wiki.js) as the source is
// Source and visual are two views of one text (getText): going to visual hands the text
// over, and going back to source (or saving elsewhere) takes the changes made there.
// Once the text is saved, the tab goes to read mode (showSaved). Saving without a change is
// the wiki's null edit: the page is rendered anew (purge, also in the ☰ menu).
//
// One section alone can be edited too (the ✎ icons beside the headings in every mode,
// 54-section-icons.js; the 도입부 box beside the title for the lead): this.section then holds it and what is around it, both editors show
// only the section, and the tab's text (getText) is still the whole page. So drafts, edit
// conflicts and saving are those of the whole page. A bar over the editor leads back to it.
//
// What the user may do comes from the target wiki (intestactions, 26-spaces.js read()):
// without edit rights the source editor is read-only (copying still works).
// Protected pages show a lock on the tab; the protection level is in its tooltip and on the
// bar under the tabs.
//
// The text is kept as a draft in IndexedDB (23-drafts.js) while it has unsaved changes;
// reopening the page restores it, and saving it still checks for edits made since the
// draft's base revision (edit conflict). Changes still only in the visual editor are kept
// by VisualEditor itself until the browser tab is closed (WV.visualSession); on other wikis
// they go into the draft a moment after the last one (keepVisual).
//
// A draft with an origin holds additions translated from another Wikipedia (59-supplement.js):
// { summary: goes in front of the edit summary, source: the translated page, notes: [text] };
// or footnotes of 출처 찾기 (59-cite.js): source is null then, and cite says where they are from.
// The edit that saves either gets the change tag 'wikivault' (originTags).

WV.PROTECTION_LABELS = {
	autoconfirmed: '준보호',
	extendedconfirmed: '확장 준보호',
	templateeditor: '틀 편집자 보호',
	sysop: '보호'
};

WV.WikiPageView = class {
	constructor(uri, parsed, ctx) {
		this.uri = uri;
		this.ctx = ctx;
		this.wiki = parsed.wiki;
		this.pageTitle = parsed.title;
		this.title = WV.uri.label(uri);
		this.space = WV.spaces.wiki(this.wiki);
		this.doc = null;        // Document of the revision being edited (26-spaces.js)
		this.base = null;       // what conflicts are checked against (doc, or a restored draft's base)
		this.baseText = '';     // text of base: the editor is dirty when it differs
		this.mode = null;
		this.started = false;
		this.hasVisual = false; // can the visual editor be used?
		this.origin = null;     // where the draft's additions come from (see above)
		this.onLoaded = [];     // what waits for the page (whenLoaded)
		this.text = '';         // the text while there is no source editor yet (getText)
		this.editor = null;     // WV.SourceEditor of the whole text
		this.section = null;    // the section edited alone (openSection), with its own editor
		this.frame = null;      // WV.VisualFrame
		this.modeToken = 0;
		this.dirty = false;
		this.readStale = true;
		this.previewVisible = WV.sourcePreview.initial();
		this.outline = new WV.Outline(); // sidebar 개요 + breadcrumb (63-outline.js)
		this.shortDesc = new WV.ShortDesc(this); // under the title in read mode (52-short-desc.js)
		this.reply = new WV.ReplyBox(this); // [답변] of a comment in read mode (55-reply.js)
		// 링크 중요도 in read mode of other Wikipedias' pages (55-link-priority.js)
		this.linkMarks = WV.linkPriority.supports(this.wiki) ? new WV.LinkPriorityMarks(this) : null;
	}

	// --- Building ---

	render(panel, toolbar) {
		this.panel = panel;
		this.lockEl = WV.h('span', { class: 'wv2-tab-lock', hidden: true });
		this.modeButtons = {
			read: this.modeButton('read', '읽기'),
			source: this.modeButton('source', '원본 편집'),
			visual: this.modeButton('visual', '시각 편집')
		};
		this.modeButtons.visual.hidden = !WV.wiki.isHome(this.wiki) && !WV.CONST.WIKIS[this.wiki].visual;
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
		// Translation (design §7.2, §9): pages of any Wikipedia but the Korean one (59-translate.js)
		this.translateButton = WV.translate.supports(this.wiki) ? WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-action-translate',
			title: '한국어로 번역해 새 탭(제목 없음)에 넣기',
			disabled: true,
			onclick: () => WV.translate.start(this)
		}, WV.icon('translate'), '번역') : '';
		// 출처 찾기 (59-cite.js): in the same place on articles of the Korean one
		this.citeButton = WV.cite.supports(this.wiki) ? WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			hidden: true,
			onclick: () => WV.cite.open(this)
		}, WV.icon('search'), '출처 찾기') : '';
		// 일반 문서로 게시 (73-publish.js): kowiki translations outside the article
		// namespace that still have {{WikiVault 번역 검토 필요}}
		this.publishButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-action-primary',
			title: '일반 문서로 옮기고 인터위키를 연결합니다',
			hidden: true,
			onclick: () => WV.publish.open(this)
		}, '일반 문서로 게시');
		// Delete dialog (design §7.2, 69-delete.js); shown once the page is known to exist
		this.deleteButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			title: '삭제 / 빠른 삭제 요청',
			'aria-label': '삭제',
			hidden: true,
			onclick: () => WV.deletion.open(this)
		}, WV.icon('trash'));
		// Protect dialog (69-protect.js); shown only to users who may protect the page
		this.protectButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			title: '보호 설정',
			'aria-label': '보호',
			hidden: true,
			onclick: () => WV.protection.open(this)
		}, WV.icon('lock'));
		// 특수:기여/사용자 as a tab; shown only on user pages, their talk pages and subpages (setDoc)
		this.contribsLink = this.specialLink('Contributions', '기여', '', null,
			() => WV.special.openAbout(this.wiki, 'Contributions', this.pageUser));
		this.contribsLink.hidden = true;
		// 토론 of a page, 문서 of a talk page (updateTalkLink)
		this.talkLink = WV.h('a', {
			class: 'wv2-tab-action wv2-tab-action-talk',
			hidden: true,
			onclick: (e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
				e.preventDefault();
				WV.tabs.openLink(WV.uri.wiki(this.wiki, this.doc.associated.title), e.currentTarget);
			}
		});
		// 특수:이동/문서; shown only for existing pages the user may move
		this.moveLink = this.movePageLink();
		// Other-language count and (outside kowiki) the Korean page and the translation
		// priority, as in the explorer
		this.langsEl = WV.h('span', { class: 'wv2-explorer-meta wv2-tab-langs' });
		toolbar.append(
			this.lockEl,
			WV.h('div', { class: 'wv2-tab-modes', role: 'group', 'aria-label': '보기 방식' },
				this.modeButtons.read, this.modeButtons.source, this.modeButtons.visual),
			this.previewButton,
			this.saveButton,
			this.translateButton,
			this.citeButton,
			this.publishButton,
			this.linkMarks ? this.linkMarks.button : '',
			this.langsEl,
			this.contribsLink,
			this.talkLink,
			// The history as a tab (특수:역사/문서; 56-special.js), the pages linking here as a
			// popup (56-links-here.js); Ctrl/Shift+click: a browser tab
			this.specialLink('History', '역사', '문서 역사', WV.wikiUrl(this.wiki, this.pageTitle, { action: 'history' })),
			this.specialLink('Whatlinkshere', '가리키는 문서', '이 문서를 가리키는 문서',
				WV.wikiUrl(this.wiki, 'Special:WhatLinksHere/' + this.pageTitle),
				(link, title) => WV.linksHere.toggle(link, this.wiki, title)),
			// ☰: 위키백과에서 열기, 위키데이터에서 보기, searches elsewhere (52-wiki-html.js)
			WV.wikiHtml.pageMenu(this.wiki, () => {
				const title = this.doc ? this.doc.title : this.pageTitle;
				// The title as shown in read mode (display title), else the real one
				const heading = this.readEl.querySelector('.wv2-wiki-title');
				const text = heading && heading.textContent.replace(/\s+/g, ' ').trim();
				return { title, text: text || title };
			}, { enabled: () => !!(this.doc && this.doc.exists), run: () => this.purge() }),
			this.protectButton,
			this.moveLink,
			this.deleteButton
		);

		this.categoryBar = new WV.CategoryBar(this.wiki);
		this.categories = new WV.CategoryEditor(this, this.categoryBar); // ✎ in the bar (52-category-edit.js)
		// "X에서 넘어옴" when a link (or the terminal's open) followed a redirect here
		this.redirectNote = WV.h('div', { class: 'wv2-page-banner wv2-redirect-note', hidden: true });
		this.banner = WV.h('div', { class: 'wv2-page-banner', hidden: true });
		// "… 섹션만 편집하고 있습니다" over the editors
		this.sectionNote = WV.h('div', { class: 'wv2-page-banner wv2-section-note', hidden: true });
		// What to do next, after something was finished here (61-next-card.js)
		this.nextNote = WV.h('div', { class: 'wv2-page-banner wv2-next-card', role: 'status', hidden: true });
		this.readEl = WV.h('div', { class: 'wv2-wiki-page wv2-page-surface', hidden: true });
		this.sourceEl = WV.h('div', { class: 'wv2-source-split wv2-page-surface', hidden: true });
		this.frameEl = WV.h('div', { class: 'wv2-frame-host wv2-page-surface', hidden: true }); // visual editor
		// Until read() answers: the progress line (read mode shows the title line and
		// grey lines in readEl instead, see load())
		this.statusEl = WV.h('div', { class: 'wv2-wiki-page' },
			WV.h('div', { class: 'wv2-wiki-status' }, WV.loading.bar()));
		panel.classList.add('wv2-page-panel');
		panel.append(this.nextNote, this.redirectNote, this.categoryBar.el, this.banner, this.sectionNote, this.statusEl, this.readEl, this.sourceEl, this.frameEl);
		this.updateModeButtons();
	}

	/**
	 * A toolbar link that opens a special page about this page (real name, sub = this page) as a tab,
	 * or does open(link, page title) instead
	 */
	specialLink(real, label, title, href, open) {
		return WV.h('a', {
			class: 'wv2-tab-action',
			href,
			title,
			onclick: (e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
				e.preventDefault();
				const page = this.doc ? this.doc.title : this.pageTitle;
				if (open) open(e.currentTarget, page);
				else WV.special.openAbout(this.wiki, real, page);
			}
		}, label);
	}

	/** The move icon: 특수:이동/문서 as a tab (56-special-move.js) */
	movePageLink() {
		return WV.h('a', {
			class: 'wv2-tab-action wv2-tab-action-icon',
			href: WV.wikiUrl(this.wiki, 'Special:MovePage/' + this.pageTitle),
			title: '문서 이동',
			'aria-label': '이동',
			hidden: true,
			onclick: async (e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
				e.preventDefault();
				await WV.special.aliases(this.wiki).catch(() => {});
				const title = this.doc ? this.doc.title : this.pageTitle;
				// Special page URIs end the subpage at '?' (WV.special.split), which would name
				// another page (누구? -> 누구): such a title goes in the form's own parameter
				WV.tabs.open(title.includes('?')
					? WV.special.uri(this.wiki, 'Movepage', '', { wpOldTitle: title })
					: WV.special.uri(this.wiki, 'Movepage', title));
			}
		}, WV.icon('move'));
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

	// Loads on first activation, so tabs restored in the background cost nothing
	onActivate() {
		if (!this.started) {
			this.started = true;
			this.load();
		} else if (this.mode === 'source' && this.activeEditor()) {
			this.activeEditor().focus();
		}
	}

	async load() {
		// Read mode needs only the title: start rendering (action=parse, the wiki's parser
		// cache) together with read() instead of after it, as v1 does. Used only by the
		// first setMode('read') below; dropped otherwise (missing page, draft, error).
		// Wait a microtask first: callers ask for a mode (requestMode) right after
		// WV.tabs.open() activates the tab, and source mode needs no parse.
		await null;
		const willRead = !this.requestedMode || this.requestedMode === 'read';
		// (with a file page's file and a category's member lists: WV.wikiHtml.prefetch)
		this.readPrefetch = willRead ? WV.wikiHtml.prefetch(this.wiki, this.pageTitle, this.uri) : null;
		if (willRead) {
			// The title line (title, copy) at once, grey lines until the text is in;
			// wikiHtml.render() later keeps them (same container)
			WV.wikiHtml.placeholder(this.readEl, this.wiki, this.pageTitle, this.shortDesc.el);
			this.shortDesc.load();
			this.statusEl.hidden = true;
			this.readEl.hidden = false;
		}
		try {
			await this.loadDoc();
		} finally {
			this.readPrefetch = null;
		}
	}

	async loadDoc() {
		let doc;
		try {
			doc = await this.space.read(this.uri);
		} catch (e) {
			console.warn('WikiVault v2: failed to read', this.uri, e);
			this.readEl.hidden = true;
			this.readEl.replaceChildren();
			this.statusEl.hidden = false;
			this.statusEl.firstChild.textContent = '문서를 불러오지 못했습니다. (' + String((e && e.message) || e) + ')';
			this.outline.showMessage('문서를 불러오지 못했습니다.');
			this.onLoaded = [];
			return;
		}
		if (doc.ns === -1) {
			// A special page after all: the wiki's names were not known when the tab was
			// opened (a tab of the URL hash, in a browser without the siteinfo cache)
			await WV.wiki.siteinfo(this.wiki).catch(() => {});
			if (WV.isSpecialTitle(this.pageTitle, this.wiki)) {
				WV.tabs.reopen(this.uri);
				return;
			}
		}
		this.setDoc(doc);
		this.base = doc;
		this.baseText = doc.text;
		this.onLoaded.splice(0).forEach((run) => run());
		this.showLangs(doc);

		this.text = doc.text;

		const draft = this.canEdit() ? await WV.drafts.get(this.uri) : null;
		const hasDraft = !!(draft && draft.text !== doc.text);
		this.hasVisual = this.canEdit() && doc.contentModel === 'wikitext' && this.inVisualNamespace();
		this.statusEl.hidden = true;

		if (hasDraft) {
			this.base = Object.assign({}, doc, {
				revision: draft.baseTimestamp ? { id: draft.baseRevId, timestamp: draft.baseTimestamp } : null,
				startTimestamp: draft.startTimestamp,
				exists: draft.baseExists
			});
			this.baseText = draft.baseText !== undefined ? draft.baseText : doc.text;
			this.text = draft.text;
			this.origin = draft.origin || null;
		}
		// Reloaded while there were changes in the visual editor: it still has them
		const inVisual = this.hasVisual && WV.visualSession.waiting(this.uri, doc.title, this.text);
		if (hasDraft || inVisual) {
			if (hasDraft) this.showDraftBanner(draft);
			await this.setMode(inVisual ? 'visual' : 'source');
			this.updateDirty();
			this.outline.textChanged();
			if (this.requestedSection) await this.editSection(this.requestedSection);
		} else if (!this.requestedSection || !await this.editSection(this.requestedSection)) {
			let mode = this.requestedMode || 'read';
			if (mode === 'visual' && !this.hasVisual) {
				WV.notify(this.title + ': ' + this.noVisualReason() + '.');
				mode = 'read';
			}
			await this.setMode(mode);
		}
		this.requestedSection = null;
	}

	/**
	 * Fills the toolbar's language marks (nothing for a page that does not exist).
	 * 🌐 0 opens the 인터위키 연결 popup (69-interwiki.js), except on redirects.
	 * What is known already is shown at once, but the wiki is asked each time the page is
	 * loaded: links made since (here, on Wikidata, by others) would never show otherwise.
	 */
	async showLangs(doc) {
		this.langsEl.replaceChildren();
		this.drawnLangs = null;
		if (!doc.exists) return;
		this.drawLangs();
		await WV.explorer.langInfo(this.wiki, doc.title, { fresh: true });
		if (this.doc === doc) this.drawLangs();
	}

	/** Draws the language marks as they are known now (WV.explorer.langCache), if they changed */
	drawLangs() {
		if (!this.doc || !this.doc.exists) return;
		const { title } = this.doc;
		const info = WV.explorer.langCache.get(this.wiki + '|' + title);
		if (!info) return;
		const drawn = JSON.stringify([info.count, info.ko, info.langs]);
		if (drawn === this.drawnLangs) return;
		// A list open under the 🌐 would lose the button it belongs to
		if (WV.langLinks.popup && this.langsEl.contains(WV.langLinks.anchor)) return;
		this.drawnLangs = drawn;
		const options = WV.interwiki.applies(this) ? { link: (anchor) => WV.interwiki.toggle(anchor, this) } : {};
		this.langsEl.replaceChildren(...WV.explorer.langParts(info, this.wiki, title, options));
	}

	setDoc(doc) {
		this.doc = doc;
		const edit = (doc.protection || []).find((p) => p.type === 'edit');
		const level = edit ? (WV.PROTECTION_LABELS[edit.level] || edit.level) : null;
		const tips = [WV.uri.label(this.uri)];
		if (!doc.exists) tips.push(doc.globalUser ? '이 위키에는 없는 문서 (메타위키의 전역 사용자 문서를 표시)' : '아직 없는 문서');
		if (edit) tips.push('편집 보호: ' + level + (edit.expiry && edit.expiry !== 'infinity' ? ' (' + edit.expiry + '까지)' : ''));
		if (!this.canEdit()) tips.push('편집 권한이 없어 읽기 전용입니다');
		this.ctx.setBadge(level || (!this.canEdit() ? '읽기 전용' : null));
		this.tooltip = tips.join('\n');
		this.lockEl.hidden = !level && this.canEdit();
		this.lockEl.textContent = '🔒 ' + (level || '읽기 전용');
		this.lockEl.title = tips.slice(1).join('\n');
		this.categories.setDoc(doc);
		this.deleteButton.hidden = !doc.exists;
		this.protectButton.hidden = !(doc.actions && doc.actions.protect);
		this.moveLink.hidden = !(doc.exists && doc.actions && doc.actions.move);
		this.pageUser = WV.special.userOf(doc.ns, doc.title);
		this.contribsLink.hidden = !this.pageUser;
		if (this.pageUser) {
			this.contribsLink.href = WV.wikiUrl(this.wiki, 'Special:Contributions/' + this.pageUser);
			this.contribsLink.title = this.pageUser + ' 사용자의 기여';
		}
		this.updateTalkLink();
		this.tellSubjectPage();
		// The template, or (사용자:이름/WikiVault/…) v1's publish summary in the history
		this.publishButton.hidden = true;
		WV.publish.applies(this).then((shown) => {
			if (this.doc === doc) this.publishButton.hidden = !shown;
		}, () => {});
		if (this.translateButton) {
			this.translateButton.disabled = !doc.exists || doc.contentModel !== 'wikitext';
			this.translateButton.title = doc.exists ? '한국어로 번역해 새 탭(제목 없음)에 넣기' : '없는 문서는 번역할 수 없습니다';
		}
		if (this.citeButton) {
			this.citeButton.hidden = !doc.exists || doc.ns !== 0 || doc.redirect || doc.contentModel !== 'wikitext';
			this.citeButton.disabled = !this.canEdit();
			this.citeButton.title = this.canEdit() ? '출처가 없는 문장의 출처를 ' + WV.cite.SOURCE_WIKIS.map((w) => WV.cite.language(w)).join('·') + ' 위키백과 문서의 각주에서 찾기'
				: '편집 권한이 없는 문서에는 출처를 넣을 수 없습니다';
		}
		this.shortDesc.render(); // may it be edited? (enwiki: a matter of the page)
		this.ctx.refresh();
		WV.events.emit('doc', this); // 문서 정보 (64-page-info.js)
	}

	/** The toolbar's way between a page and its talk page: 토론, or 문서 on the talk page */
	updateTalkLink() {
		const other = this.doc.associated;
		this.talkLink.hidden = !other;
		if (!other) return;
		// (a subject page that is not there may still show something: a file of Commons, Meta's user page)
		const none = other.talk && !other.exists;
		this.talkLink.textContent = other.talk ? '토론' : '문서';
		this.talkLink.href = WV.wikiUrl(this.wiki, other.title);
		this.talkLink.title = other.title + (none ? '\n아직 토론 문서가 없습니다' : '');
		this.talkLink.classList.toggle('wv2-tab-action-none', none);
	}

	/** This talk page is there: the open tab of its page may have been read before it was made */
	tellSubjectPage() {
		const { associated, exists } = this.doc;
		if (!exists || !associated || associated.talk) return;
		const tab = WV.tabs.findByUri(WV.uri.wiki(this.wiki, associated.title));
		const doc = tab && tab.view.doc;
		if (!doc || !doc.associated || doc.associated.exists) return;
		doc.associated.exists = true;
		tab.view.updateTalkLink();
	}

	canEdit() {
		return !!(this.doc && this.doc.actions && this.doc.actions.edit);
	}

	/** Is the visual editor for pages of this namespace? (on kowiki its own frame tells) */
	inVisualNamespace() {
		return WV.wiki.isHome(this.wiki) || (WV.CONST.WIKIS[this.wiki].visual || []).includes(this.doc.ns);
	}

	// --- Translation from the outline (63-outline.js, 59-translate.js) ---

	/** Can the 개요's 번역 buttons translate this page? (existing wikitext pages of any Wikipedia but kowiki) */
	canTranslate() {
		return WV.translate.supports(this.wiki) && !!(this.doc && this.doc.exists && this.doc.contentModel === 'wikitext');
	}

	/**
	 * Wikitext of the section of an outline heading: from the editor's text while
	 * editing the source (the outline lists its headings), else from the current
	 * revision, matched to the rendered heading.
	 * @returns {Object|null} for WV.translate.start(); null: not found in the wikitext
	 */
	sectionSource(index) {
		const fromEditor = this.mode === 'source' && !!this.activeEditor();
		const text = fromEditor ? this.activeEditor().getValue() : this.doc.text;
		const heads = WV.outlineParse.fromWikitext(text);
		const k = fromEditor ? index : WV.outlineParse.matchHeading(heads, this.outline.items, index);
		if (k < 0 || !heads[k]) return null;
		return this.sectionPart(text, heads, k, fromEditor ? this.getText() : text);
	}

	/** The k-th heading's section of text, for WV.translate.start(); page: the whole page's text (its footnotes) */
	sectionPart(text, heads, k, page = text) {
		return { heading: heads[k].text, text: WV.outlineParse.sectionText(text, heads, k), page };
	}

	/** Translates what is before the first heading: of the edited text while editing the source */
	async translateLead() {
		// (with a section open, the editor has only that: getText() is the whole page)
		const page = this.mode === 'source' && this.activeEditor() ? this.getText() : this.doc.text;
		const text = WV.outlineParse.leadText(page);
		if (!text) {
			await WV.dialog.alert('이 문서에는 첫 섹션 제목 앞에 번역할 내용이 없습니다.', { title: '번역' });
			return;
		}
		await WV.translate.start(this, { lead: true, heading: '도입부', text, page });
	}

	/** 개요's 번역 button: index -1 (처음 위치) = the lead, else that section */
	async translateFromOutline(index) {
		if (index < 0) {
			this.translateLead();
			return;
		}
		const section = this.sectionSource(index);
		if (!section) {
			const item = this.outline.items[index];
			await WV.dialog.alert('"' + (item ? item.text : '') + '" 제목을 원본 위키텍스트에서 찾지 못했습니다. 틀이 만든 제목일 수 있습니다. 원본 편집 모드의 개요에서 다시 시도해 주세요.', { title: '번역' });
			return;
		}
		WV.translate.start(this, section);
	}

	// --- One section alone (the icons beside the headings, 54-section-icons.js) ---

	/** What the icons of an editor (source, visual) do here */
	iconOptions() {
		return {
			canEdit: () => this.canEdit(),
			canTranslate: () => this.canTranslate(),
			skipFirstEdit: () => !!this.section && !this.section.lead // the lead has no heading of its own
		};
	}

	/** Icons of read mode (WV.sectionIcons.forHtml) */
	readIcons() {
		const canEdit = this.canEdit() && this.doc.contentModel === 'wikitext';
		// Without headings the lead is the whole page: the toolbar's 원본 편집 and 번역
		const hasLead = WV.outlineParse.fromWikitext(this.doc.text).length > 0
			&& !!WV.outlineParse.leadText(this.doc.text);
		return {
			onEditLead: hasLead && canEdit ? () => this.editSection({ lead: true }) : null,
			onTranslateLead: hasLead && this.canTranslate() ? () => this.translateLead() : null,
			canEdit,
			canTranslate: this.canTranslate(),
			onEdit: (target) => {
				if (!target.transcluded) {
					this.editSection(target);
					return;
				}
				// 사랑방's weekly pages: the section is edited where it is
				const tab = WV.tabs.open(WV.uri.wiki(this.wiki, target.page));
				if (tab && tab.view.requestSection) tab.view.requestSection(target);
			},
			onTranslate: (target) => {
				const heads = WV.outlineParse.fromWikitext(this.doc.text);
				const k = WV.outlineParse.findNumbered(heads, target);
				if (k === -1) this.sectionNotFound(target.text, '번역');
				else WV.translate.start(this, this.sectionPart(this.doc.text, heads, k));
			}
		};
	}

	/** 번역 beside a heading in the visual editor: the section with the changes made there */
	async translateFromVisual(index, items) {
		if (!await this.takeVisual()) return;
		const text = this.getText();
		const heads = WV.outlineParse.fromWikitext(text);
		const k = WV.outlineParse.matchHeading(heads, items, index);
		if (!heads[k]) await this.sectionNotFound(items[index].text, '번역');
		else await WV.translate.start(this, this.sectionPart(text, heads, k));
	}

	sectionNotFound(name, title) {
		return WV.dialog.alert('"' + name + '" 제목을 원본 위키텍스트에서 찾지 못했습니다. 틀이 만든 제목이거나, 그 사이에 바뀌었을 수 있습니다.', { title });
	}

	/** Runs run() now, or once the page has been read (never, if that fails) */
	whenLoaded(run) {
		if (this.doc) run();
		else this.onLoaded.push(run);
	}

	/** 번역 asked for from another tab (59-suggestions.js), maybe before this one has loaded */
	requestTranslate() {
		this.whenLoaded(() => {
			// The dialog comes over the page while it is being shown, unless the user went elsewhere
			const active = WV.tabs.active();
			if (active && active.view === this) WV.translate.start(this);
		});
	}

	/** Asked for from another tab, maybe before this one has loaded (as requestMode) */
	requestSection(target) {
		if (this.doc && this.mode) {
			this.editSection(target);
			return;
		}
		this.requestedSection = target;
		this.requestedMode = 'source';
	}

	/**
	 * Edits only one section: in the visual editor if the tab shows it, else in the source.
	 * @param {Object} target one of
	 *   { number, level, text, transcluded }   a heading of the page as saved (read mode)
	 *   { items, index }                       one of the visual editor's headings
	 *   { index }                              one of the source editor's headings
	 *   { lead: true }                         what is before the first heading
	 * @returns {Promise<boolean>} false: it did not open (the user was told)
	 */
	async editSection(target) {
		if (!this.canEdit()) {
			WV.notify(this.title + ': 편집 권한이 없습니다.');
			return false;
		}
		if (!await this.takeVisual()) return false;
		const parse = WV.outlineParse;
		const text = this.getText();
		if (target.lead) {
			this.closeSection();
			this.section = parse.splitLead(text);
			await this.showSection();
			return true;
		}
		const heads = parse.fromWikitext(text);
		let k;
		if (target.items) {
			k = parse.matchHeading(heads, target.items, target.index);
		} else if (target.index !== undefined) {
			k = target.index + (this.section ? parse.fromWikitext(this.section.before).length : 0);
		} else {
			// The wiki's number counts the headings of the saved text; this one may have changed
			const saved = text === this.doc.text ? heads : parse.fromWikitext(this.doc.text);
			k = parse.findNumbered(saved, target);
			if (k !== -1 && saved !== heads) k = parse.matchHeading(heads, saved, k);
		}
		if (!heads[k]) {
			await this.sectionNotFound(target.items ? target.items[target.index].text : target.text || '', '섹션 편집');
			return false;
		}
		this.closeSection();
		this.section = parse.splitSection(text, heads, k);
		await this.showSection();
		return true;
	}

	/** Shows the section, or the whole text again, in the visual editor if the tab shows it, else in the source */
	async showSection() {
		if (this.mode === 'visual') {
			this.updateSectionNote();
			await this.showVisual();
		} else {
			await this.setMode('source');
			if (this.previewVisible) this.refreshPreview();
		}
	}

	/** Back to the whole page, at the place the section has in it */
	async leaveSection() {
		if (!this.section || !await this.takeVisual() || !this.section) return;
		const editor = this.section.editor;
		const line = this.section.before.split('\n').length + (editor ? editor.getCursorLine() - 1 : 0);
		this.closeSection();
		await this.showSection();
		if (this.mode === 'source' && !this.section && this.editor) this.editor.goToLine(line);
	}

	/** The section's text goes back into the whole; text: the whole, if it is known already */
	closeSection(text = this.getText()) {
		const section = this.section;
		if (!section) return;
		this.section = null;
		if (section.icons) section.icons.destroy();
		if (section.editor) section.editor.destroy();
		if (section.host) section.host.remove();
		this.setText(text);
		this.updateSectionNote();
	}

	updateSectionNote() {
		const shown = !!this.section && (this.mode === 'source' || this.mode === 'visual');
		this.sectionNote.hidden = !shown;
		if (!shown) return;
		this.sectionNote.replaceChildren(
			WV.h('span', null, this.section.lead ? '도입부만 편집하고 있습니다. (첫 섹션 제목 앞)'
				: '"' + this.section.heading + '" 섹션만 편집하고 있습니다. (하위 섹션 포함)'),
			WV.h('button', {
				type: 'button',
				class: 'wv2-button',
				title: '바꾼 내용을 그대로 두고 문서 전체를 편집합니다',
				onclick: () => this.leaveSection()
			}, '문서 전체 편집')
		);
	}

	/** The source editor in use: the section's, else that of the whole text (null: not there yet) */
	activeEditor() {
		return (this.section ? this.section.editor : this.editor) || null;
	}

	/** The icons over a source editor */
	sourceIcons(editor) {
		if (this.doc.contentModel !== 'wikitext') return null;
		return new WV.SourceSectionIcons(editor, Object.assign(this.iconOptions(), {
			onEdit: (index) => this.editSection({ index }),
			onTranslate: (index) => this.translateFromOutline(index)
		}));
	}

	// --- Modes ---

	async setMode(mode) {
		if (!this.doc) return;
		if (mode === 'visual' && !this.hasVisual) return;
		WV.sourcePreview.leave(this, mode);
		const token = ++this.modeToken;
		if (mode === 'source' && this.frame) {
			// The source shows what was changed in the visual editor
			await this.savedPromise;
			const taken = await this.takeVisual();
			if (token !== this.modeToken || !this.doc) return;
			if (!taken) mode = 'visual'; // the changes are only there
			else if (this.frame) this.frame.setVisible(false);
		}
		// Nothing was changed in the section: the next edit starts with the whole page again
		if (mode === 'read' && this.section && !this.textDirty() && !(this.frame && this.frame.modified)) this.closeSection();
		this.mode = mode;
		this.updateSectionNote();
		this.readEl.hidden = mode !== 'read';
		this.sourceEl.hidden = mode !== 'source';
		this.frameEl.hidden = mode !== 'visual';
		if (mode === 'read') {
			if (this.readStale) {
				this.readStale = false;
				this.readReady = false;
				const pending = this.readPrefetch; // started in load(), only on the first render
				this.readPrefetch = null;
				// A category without a page of its own still lists its members (52-category-list.js),
				// a file kept on Commons still shows itself and Commons' description (52-file-media.js),
				// a user without a page here the one on Meta (52-global-user.js)
				if (this.doc.exists || this.doc.globalUser || this.doc.ns === WV.categoryList.CATEGORY_NS || this.doc.ns === WV.fileMedia.FILE_NS) {
					if (!pending) this.shortDesc.load(); // load() asked already
					WV.wikiHtml.render(this.readEl, this.wiki, this.doc.title, {
						pending,
						subtitle: this.shortDesc.el,
						onReply: (id) => this.reply.open(id),
						sections: this.readIcons(),
						globalUser: this.doc.globalUser
					}).then((result) => {
						if (!result) return;
						this.readReady = true;
						if (this.linkMarks && this.doc.exists) this.linkMarks.rendered();
						this.reply.restore();
						this.scrollToFragment();
						this.openPendingReply();
					});
				} else if (WV.searchText.userOf(this.doc.title, this.doc.ns)) {
					WV.missingUser.render(this.readEl, this.wiki, this.doc, this.canEdit(), () => {
						if (this.canEdit()) this.setMode('source');
						else WV.searchbox.createPage(this.wiki, this.doc.title, false); // says why not
					});
				} else {
					this.readEl.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '이 문서는 아직 없습니다.'));
				}
			}
			if (this.doc.exists || this.doc.globalUser || this.doc.ns === WV.fileMedia.FILE_NS) this.outline.showHtml(this.readEl);
			else this.outline.showMessage('이 문서는 아직 없습니다.');
		} else if (mode === 'visual') {
			this.outline.showMessage('시각 편집기에서는 개요를 표시하지 않습니다. 읽기나 원본 편집 모드에서 볼 수 있습니다.');
			this.showVisual(); // tells the user itself when it fails
		} else {
			await (this.section ? this.ensureSectionEditor() : this.ensureEditor());
			if (token !== this.modeToken) return;
			if (this.editorHost) this.editorHost.hidden = !!this.section;
			const editor = this.activeEditor();
			this.outline.showEditor(editor);
			editor.focus();
		}
		this.updateModeButtons();
		WV.events.emit('cursor');
		this.openPendingReply();
	}

	// --- One text for the source and the visual editor ---

	/** The tab's wikitext. Changes still in the visual editor are not in it: takeVisual() first */
	getText() {
		const section = this.section;
		if (section) return WV.outlineParse.joinSection(section, section.editor ? section.editor.getValue() : section.text);
		return this.editor ? this.editor.getValue() : this.text;
	}

	/** (with a section open, the editor of the whole text gets it when that is closed) */
	setText(text) {
		this.text = text;
		if (this.section) {
			const next = WV.outlineParse.resplitSection(this.section, text);
			if (next) {
				Object.assign(this.section, next);
				const editor = this.section.editor;
				if (editor && editor.getValue() !== next.text) editor.setValue(next.text);
				this.updateSectionNote();
				return;
			}
			const name = this.section.heading;
			this.closeSection(text);
			if (this.mode === 'read') return;
			WV.notify('"' + name + '" 섹션을 더 이상 찾을 수 없어 문서 전체를 표시합니다.');
			this.showSection();
			return;
		}
		if (this.editor && this.editor.getValue() !== text) this.editor.setValue(text);
	}

	/** Is the text itself (visual changes aside) different from the page's? */
	textDirty() {
		return this.getText() !== this.baseText;
	}

	/** Shows the tab's text in the visual editor */
	async showVisual() {
		if (this.section) {
			// The section as it is now: its heading may have been edited, or be gone
			const now = WV.outlineParse.resplitSection(this.section, this.getText());
			if (now && now.number !== null) Object.assign(this.section, { number: now.number, level: now.level, heading: now.heading });
			else this.closeSection();
			this.updateSectionNote();
		}
		const number = this.section ? this.section.number : null;
		if (this.frame && this.frame.syncedSection !== number && this.frame.modified) {
			// Another part of the page is wanted than the one the changes are in
			if (!await this.takeVisual() || this.mode !== 'visual') return;
		}
		const text = this.getText();
		const dirty = this.textDirty();
		if (this.frame && this.frame.syncedText === text && this.frame.syncedSection === number) {
			this.frame.setVisible(true); // as it was left, with its undo history
			return;
		}
		// The page as it is: the editor loads it itself (or has it already, for another section)
		if (!dirty && !(this.frame && this.frame.loaded && this.frame.pageData)) this.dropFrame();
		if (!this.frame) {
			const Frame = WV.wiki.isHome(this.wiki) ? WV.VisualFrame : WV.OtherWikiVisualFrame;
			const created = new Frame(this.frameEl, {
				uri: this.uri,
				wiki: this.wiki,
				title: this.doc.title,
				ns: this.doc.ns,
				onSave: () => this.save(),
				onDirty: () => this.updateDirty(),
				onSaved: (data) => this.onFrameSaved(data),
				onClosed: () => this.onFrameClosed(created),
				onSource: () => this.setMode('source'),
				isLatest: () => this.isLatest(),
				summary: (text) => this.withOrigin(text),
				tags: () => this.originTags(),
				onConflict: () => this.onFrameConflict(),
				onWholePage: () => this.leaveSection(),
				onSettled: () => this.keepVisual(),
				icons: Object.assign(this.iconOptions(), {
					onEdit: (index, items) => this.editSection({ index, items }),
					onTranslate: (index, items) => this.translateFromVisual(index, items)
				})
			});
			this.frame = created;
		}
		const frame = this.frame;
		frame.setVisible(true);
		try {
			const { revid, recovered } = await frame.show({ text, base: this.base, dirty, section: this.section });
			if (this.frame !== frame) return;
			await this.matchVisual(frame, revid, recovered);
			if (this.frame !== frame || !this.section || this.mode !== 'visual') return;
			if (frame.syncedSection === null) {
				this.closeSection();
				WV.notify('시각 편집기에서 이 섹션만 열 수 없어 문서 전체를 표시합니다.');
			} else if (frame.syncedSection !== this.section.number) {
				await this.showVisual(); // the page was edited meanwhile: it is another number now
			}
		} catch (e) {
			if (this.frame !== frame) return; // closed on purpose
			console.warn('WikiVault v2: the visual editor failed', this.uri, e);
			this.dropFrame();
			WV.notify('시각 편집기를 열지 못했습니다. (' + ((e && e.message) || e) + ')', { type: 'error' });
			if (this.mode === 'visual') await this.setMode('source');
		}
	}

	/** The visual editor is there: is it on the same revision as the tab? */
	async matchVisual(frame, revid, recovered) {
		const baseId = (this.base.revision && this.base.revision.id) || 0;
		if (!this.textDirty() && revid !== baseId) {
			if (recovered) {
				// Changes kept from before a reload, made on an older revision: conflicts
				// are checked against that one
				const old = revid ? await this.space.readRevision(revid) : null;
				if (this.frame !== frame) return;
				this.base = Object.assign({}, this.doc, {
					exists: !!old,
					revision: old ? { id: old.id, timestamp: old.timestamp } : null
				});
				this.baseText = old ? old.text : '';
				this.setText(this.baseText);
			} else {
				// The page was edited since this tab read it
				const doc = await this.space.read(this.uri);
				if (this.frame !== frame || this.textDirty()) return;
				this.setBase(doc);
				frame.loadedText = this.baseText;
			}
			frame.syncedText = this.baseText;
		}
		// Gone back to the source before the changes kept from a reload were there
		if (this.mode === 'source' && frame.modified) {
			if (this.getText() === frame.syncedText) await this.takeVisual();
			else this.dropFrame();
		}
		this.updateDirty();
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
		if (this.frame === frame && text !== null) {
			this.setText(text);
			this.onEditorChange(text);
		}
		return true;
	}

	/**
	 * While only a section is open in the visual editor, or a page of another wiki, its changes
	 * go into the text (and the draft) now and then: VisualEditor itself cannot bring them back
	 * after a reload.
	 */
	async keepVisual() {
		const frame = this.frame;
		if (!frame || this.taking || this.mode !== 'visual') return;
		let text = null;
		try {
			text = await frame.takeText({ quiet: true });
		} catch (e) {
			console.warn('WikiVault v2: failed to keep the visual editor\'s text', this.uri, e);
		}
		if (this.frame !== frame || text === null) return;
		this.setText(text);
		this.onEditorChange(text);
	}

	/** Closes the visual editor; changes that were not taken are gone */
	dropFrame() {
		if (!this.frame) return;
		const frame = this.frame;
		this.frame = null;
		frame.destroy();
	}

	/** The page's current revision becomes the text being edited */
	setBase(doc) {
		this.setDoc(doc);
		this.base = doc;
		this.baseText = doc.text;
		this.setText(doc.text);
		this.outline.textChanged();
	}

	// --- Arrived through a redirect (WV.redirects.open) ---

	/**
	 * Shows "X에서 넘어옴" at the top of the tab, with a link to the redirect page
	 * itself (read mode, not followed again) and one to edit it (source mode).
	 * fragment: the section the redirect points to (scrolled to in read mode).
	 */
	showRedirectedFrom(fromTitle, fragment) {
		const fromUri = WV.uri.wiki(this.wiki, fromTitle);
		const openFrom = (mode) => {
			const existed = !!WV.tabs.findByUri(fromUri);
			const tab = WV.tabs.open(fromUri);
			// an open tab keeps its mode (and unsaved edits) unless editing was asked for
			if (tab && tab.view.requestMode && (mode === 'source' || !existed)) tab.view.requestMode(mode);
		};
		const fromLink = WV.h('a', {
			href: WV.wikiUrl(this.wiki, fromTitle, { redirect: 'no' }),
			title: fromTitle + ' (넘겨주기 문서 자체 열기)',
			onclick: (e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
				e.preventDefault();
				openFrom('read');
			}
		}, fromTitle);
		this.redirectNote.replaceChildren(
			WV.h('span', null, '↪ ', fromLink, '에서 넘어왔습니다.'),
			WV.h('button', {
				type: 'button',
				class: 'wv2-button',
				title: fromTitle + ' 넘겨주기 문서를 원본 편집 모드로 열기',
				onclick: () => openFrom('source')
			}, '넘겨주기 편집'),
			WV.h('button', {
				type: 'button',
				class: 'wv2-icon-button',
				title: '닫기',
				onclick: () => this.clearRedirectedFrom()
			}, WV.icon('close'))
		);
		this.redirectNote.hidden = false;
		this.fragment = fragment || null;
		if (this.readReady) this.scrollToFragment();
	}

	/**
	 * A new topic was posted here (55-new-topic.js): read mode shows it, scrolled to its
	 * heading. reload: the tab was open before, so its text is older. An open editor is
	 * left alone; only the next read mode is fresh.
	 */
	showNewTopic(subject, reload) {
		this.fragment = subject || null;
		if (!reload || !this.started) return;
		if (this.mode === 'read' && !this.dirty) this.reloadRead();
		else this.readStale = true;
	}

	/** A reply was posted here (55-reply.js): read mode shows it. id: the new comment */
	showReply(id) {
		if (this.mode === 'read' && this.dirty) {
			// Unsaved changes in an editor of this tab stay; only the text is drawn again
			this.fragment = id;
			this.readStale = true;
			this.setMode('read');
		} else {
			this.showNewTopic(id, true);
		}
	}

	/** Answers a comment (its [답변] in the preview tab), once read mode shows the page */
	startReply(id) {
		this.pendingReply = id;
		if (this.mode && this.mode !== 'read') this.setMode('read');
		else this.openPendingReply();
	}

	openPendingReply() {
		if (!this.pendingReply || this.mode !== 'read' || !this.readReady) return;
		const id = this.pendingReply;
		this.pendingReply = null;
		this.reply.open(id);
	}

	clearRedirectedFrom() {
		this.redirectNote.hidden = true;
		this.redirectNote.replaceChildren();
	}

	/** Scrolls read mode to the section a redirect pointed to, or to a new comment (once) */
	scrollToFragment() {
		const fragment = this.fragment;
		if (!fragment || this.mode !== 'read' || !this.readReady) return;
		this.fragment = null;
		const id = fragment.replace(/ /g, '_');
		const target = this.readEl.querySelector('[id="' + CSS.escape(id) + '"]');
		if (!target) return;
		if (!target.hasAttribute('data-mw-comment-start') || !id.startsWith('c-')) {
			target.scrollIntoView({ block: 'start' });
			return;
		}
		// A comment (its start is marked by an empty element): shown in its context
		const block = target.closest('li, dd, p') || target;
		block.scrollIntoView({ block: 'center' });
		block.classList.add('wv2-new-comment');
	}

	/** The editor whose cursor the status bar shows (70-statusbar.js), null outside source mode */
	cursorEditor() {
		return this.mode === 'source' ? this.activeEditor() : null;
	}

	/**
	 * Mode asked for from outside (terminal: open → read, vi → source; the explorer's
	 * context menu). Before the page has loaded it becomes the first mode; a restored
	 * draft stays in source. A page without the visual editor stays as it is (read mode
	 * at first), and the user is told why.
	 */
	requestMode(mode) {
		if (!this.doc || !this.mode) this.requestedMode = mode;
		else if (mode === 'visual' && !this.hasVisual) WV.notify(this.title + ': ' + this.noVisualReason() + '.');
		else this.setMode(mode);
	}

	/** Why the page (loaded, hasVisual false) cannot be edited in the visual editor */
	noVisualReason() {
		if (!this.canEdit()) return '편집 권한이 없습니다';
		return this.doc.contentModel !== 'wikitext' ? '위키텍스트 문서가 아니어서 시각 편집기를 쓸 수 없습니다'
			: '이 위키에서는 이 이름공간의 문서에 시각 편집기를 쓰지 않습니다';
	}

	updateModeButtons() {
		Object.keys(this.modeButtons).forEach((mode) => {
			const button = this.modeButtons[mode];
			const selected = this.mode === mode;
			button.classList.toggle('wv2-selected', selected);
			button.setAttribute('aria-pressed', String(selected));
			button.disabled = !this.doc;
		});
		this.modeButtons.source.textContent = this.canEdit() || !this.doc ? '원본 편집' : '원본 보기';
		if (this.doc && !this.hasVisual) {
			this.modeButtons.visual.disabled = true;
			this.modeButtons.visual.title = this.noVisualReason();
		}
		this.previewButton.hidden = this.mode !== 'source' || this.doc.contentModel !== 'wikitext';
		this.previewButton.classList.toggle('wv2-selected', this.previewVisible);
		this.saveButton.hidden = !(this.canEdit() && this.mode !== 'read');
		if (this.linkMarks) this.linkMarks.setVisible(this.mode === 'read' && !!this.doc && this.doc.exists);
	}

	// --- Source editor and preview ---

	/** The places in the tab: the editor of the whole text, a section's (before it), the preview */
	ensurePreviewPane() {
		if (this.previewEl) return;
		this.previewEl = WV.h('div', { class: 'wv2-source-preview wv2-wiki-page', hidden: !this.previewVisible });
		this.sourceEl.append(this.previewEl);
	}

	createEditor(host, text, onChange) {
		return WV.SourceEditor.create(host, {
			text,
			readOnly: !this.canEdit(),
			lang: WV.CONST.WIKIS[this.wiki].lang,
			plain: this.doc.contentModel !== 'wikitext',
			onChange
		});
	}

	async ensureSectionEditor() {
		const section = this.section;
		if (!section.opening) {
			this.ensurePreviewPane();
			section.host = WV.h('div', { class: 'wv2-source-pane' });
			this.sourceEl.prepend(section.host);
			if (this.editorHost) this.editorHost.hidden = true;
			const text = section.text;
			section.opening = this.createEditor(section.host, text, () => {
				if (this.section === section) this.onEditorChange(this.getText());
			}).then((editor) => {
				if (this.section !== section) { // closed while the editor was starting
					editor.destroy();
					return;
				}
				if (section.text !== text && editor.getValue() === text) editor.setValue(section.text);
				section.editor = editor;
				section.icons = this.sourceIcons(editor);
				if (this.previewVisible) this.refreshPreview();
			});
		}
		await section.opening;
	}

	async ensureEditor() {
		if (this.editor) return;
		if (this.editorPromise) {
			await this.editorPromise;
			return;
		}
		const text = this.text;
		this.editorHost = WV.h('div', { class: 'wv2-source-pane' });
		this.ensurePreviewPane();
		this.sourceEl.prepend(this.editorHost);
		this.editorPromise = this.createEditor(this.editorHost, text, (value) => this.onEditorChange(value));
		const editor = await this.editorPromise;
		// Set while the editor was starting
		if (this.text !== text && editor.getValue() === text) editor.setValue(this.text);
		this.editor = editor;
		this.icons = this.sourceIcons(editor);
		if (this.previewVisible) this.refreshPreview();
	}

	onEditorChange(text) {
		this.text = text;
		this.updateDirty();
		this.outline.textChanged();
		this.scheduleDraft();
		this.schedulePreview();
	}

	// Refreshes the preview a moment after the last change
	schedulePreview() {
		if (!this.previewVisible) return;
		clearTimeout(this.previewTimer);
		this.previewTimer = setTimeout(() => this.refreshPreview(), 1500);
	}

	togglePreview() {
		this.previewVisible = !this.previewVisible;
		WV.sourcePreview.keep(this.previewVisible);
		this.updatePreviewPane();
		if (this.previewVisible) this.refreshPreview();
		this.updateModeButtons();
	}

	updatePreviewPane() {
		if (this.previewEl) this.previewEl.hidden = !this.previewVisible;
	}

	async refreshPreview() {
		const el = this.previewEl;
		if (!el || el.hidden) return;
		// Of a section alone only that, as in the wiki's own section editing
		const text = this.section && this.section.editor ? this.section.editor.getValue() : this.getText();
		const token = (this.previewToken || 0) + 1;
		this.previewToken = token;
		if (!el.firstChild || el.querySelector(':scope > .wv2-wiki-status')) {
			el.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, WV.loading.bar('미리 보기를 만드는 중…')));
		}
		try {
			const result = await this.space.preview(this.uri, text);
			if (token !== this.previewToken) return;
			WV.wikiHtml.show(el, this.wiki, result);
		} catch (e) {
			if (token !== this.previewToken) return;
			el.replaceChildren(WV.h('div', { class: 'wv2-wiki-status' }, '미리 보기를 만들지 못했습니다. (' + e.message + ')'));
		}
	}

	// --- Dirty state and drafts ---

	updateDirty() {
		const frameDirty = !!(this.frame && this.frame.modified);
		this.dirty = this.textDirty() || frameDirty || this.reply.modified;
		this.ctx.setDirty(this.dirty);
	}

	scheduleDraft() {
		clearTimeout(this.draftTimer);
		this.draftTimer = setTimeout(() => this.writeDraft(), 800);
	}

	writeDraft() {
		clearTimeout(this.draftTimer);
		if (!this.doc || !this.canEdit()) return Promise.resolve();
		const text = this.getText();
		if (text === this.baseText) return WV.drafts.remove(this.uri);
		return WV.drafts.put({
			uri: this.uri,
			text,
			baseText: this.baseText,
			baseRevId: this.base.revision ? this.base.revision.id : null,
			baseTimestamp: this.base.revision ? this.base.revision.timestamp : null,
			startTimestamp: this.base.startTimestamp,
			baseExists: this.base.exists,
			...(this.origin && { origin: this.origin })
		});
	}

	showDraftBanner(draft) {
		const when = new Date(draft.savedAt).toLocaleString('ko-KR');
		const changed = this.doc.revision && draft.baseRevId !== this.doc.revision.id;
		const origin = draft.origin;
		this.banner.replaceChildren(
			WV.h('span', null,
				(origin ? (origin.source || !origin.cite ? '번역으로 보강한 내용입니다.' : '출처를 추가한 내용입니다.') + ' 아직 저장하지 않았습니다. 확인한 뒤 저장해 주세요.'
					: '저장하지 않은 임시 저장본(' + when + ')을 불러왔습니다.') +
				(changed ? ' 그 뒤에 문서가 바뀌었으므로, 저장할 때 편집 충돌로 알려 드립니다.' : ''),
				origin && origin.notes.length ? WV.supplement.noteList(origin.notes) : null),
			WV.h('button', { type: 'button', class: 'wv2-button', onclick: () => this.discardDraft() }, '임시 저장본 버리기'),
			WV.h('button', { type: 'button', class: 'wv2-icon-button', title: '닫기', onclick: () => { this.banner.hidden = true; } }, WV.icon('close'))
		);
		this.banner.hidden = false;
	}

	async discardDraft() {
		const ok = await WV.dialog.confirm('임시 저장본을 버리고 현재 판의 내용으로 되돌릴까요?', {
			title: '임시 저장본 버리기', okLabel: '버리기', destructive: true
		});
		if (!ok) return;
		this.banner.hidden = true;
		this.origin = null;
		await WV.drafts.remove(this.uri);
		clearTimeout(this.draftTimer);
		this.dropFrame();
		this.setBase(this.doc);
		if (this.mode === 'visual') this.showVisual();
		this.updateDirty();
		if (this.previewVisible) this.refreshPreview();
	}

	// --- Saving (design §7.2) ---

	/** 파일 → 저장, Ctrl+S, the 저장 button */
	async save() {
		if (this.shortDesc.isFocused()) {
			this.shortDesc.save();
			return false;
		}
		if (this.categories.isFocused()) {
			this.categories.save();
			return false;
		}
		if (!this.doc || !this.canEdit()) return false;
		if (this.mode === 'read' && this.reply.modified) {
			WV.notify('답변은 답변 상자 안의 버튼으로 게시해 주세요.');
			return false;
		}
		if (WV.wiki.isHome(this.wiki)) {
			// Changes still in the visual editor, or the user is in it: its own save dialog
			if (this.mode === 'read' && this.frame && this.frame.modified) await this.setMode('visual');
			if (this.mode === 'visual') {
				if (this.frame && this.frame.loaded && this.doc.exists) {
					this.frame.checkModified(); // typed just before
					if (!this.dirty) {
						await this.purge(true);
						return false;
					}
				}
				if (!this.frame || !this.frame.showSaveDialog()) WV.notify('편집기를 아직 불러오는 중입니다.');
				return false;
			}
		} else if (this.mode === 'visual') {
			if (!this.frame || !this.frame.loaded) {
				WV.notify('편집기를 아직 불러오는 중입니다.');
				return false;
			}
			this.frame.checkModified(); // typed just before
		}
		if (!this.activeEditor() && !this.dirty && this.mode !== 'visual') return false;
		if (!this.dirty && this.doc.exists) {
			if (this.mode === 'read') WV.notify('저장할 변경 사항이 없습니다.');
			else await this.purge(true);
			return false;
		}
		const choice = await WV.dialog.saveDialog({
			pages: [this.title],
			prefix: this.origin ? this.origin.summary : null,
			warning: this.saveWarning(),
			summary: this.section && !this.section.lead ? '/* ' + this.section.heading + ' */ ' : '' // as the wiki does
		});
		if (!choice) return false;
		return this.saveWith(choice);
	}

	/**
	 * Has the wiki render the page anew (templates, categories, language links…), then loads
	 * the tab again, in read mode as after a save. Unsaved changes stay: then the tab is left
	 * as it is. saving: 저장 was used without a change (the wiki's null edit).
	 */
	async purge(saving = false) {
		const doc = this.doc;
		if (!doc || !doc.exists || this.purging) return;
		const say = (text, options) => WV.notify(this.title + ': ' + text, Object.assign({ tag: 'wv2-purge' }, options));
		this.purging = true;
		this.saveButton.disabled = true;
		say(saving ? '바뀐 내용이 없어 새 판을 만들지 않고 문서를 새로 고치는 중…' : '문서를 새로 고치는 중…');
		try {
			await this.space.purge(this.uri);
		} catch (e) {
			console.warn('WikiVault v2: purge failed', this.uri, e);
			say('문서를 새로 고치지 못했습니다. (' + ((e && e.message) || e) + ')', { type: 'error' });
			return;
		} finally {
			this.purging = false;
			this.saveButton.disabled = false;
		}
		// Closed, or loaded again in the meantime
		const tab = WV.tabs.findByUri(this.uri);
		if (!tab || tab.view !== this || this.doc !== doc) return;
		if (this.frame) this.frame.checkModified();
		if (this.dirty || this.shortDesc.edit || this.categories.edit) {
			if (this.mode !== 'read') this.readStale = true;
			say('위키백과의 문서를 새로 고쳤습니다. 저장하지 않은 편집이 있어 이 탭은 그대로 두었습니다.');
			return;
		}
		if (this.section && !this.section.lead) this.fragment = this.section.heading;
		this.reloadRead();
		say(saving ? '바뀐 내용이 없어 새 판을 만들지 않고 문서를 새로 고쳤습니다.' : '문서를 새로 고쳤습니다.');
	}

	/** Can 모두 저장 save this tab with one shared summary? (also with changes made in the visual editor) */
	canBatchSave() {
		return !!(this.doc && this.canEdit() && (this.textDirty() || (this.frame && this.frame.modified)));
	}

	saveWarning() {
		if (this.doc.user && this.doc.user.anon) {
			return this.wiki + '에 로그인하지 않았습니다. 저장하면 편집자로 IP 주소가 공개됩니다.';
		}
		return null;
	}

	/**
	 * Saves the tab's text with a summary. Edit conflicts ask whether to
	 * overwrite; the editor keeps its text whatever happens.
	 * @returns {Promise<boolean>} saved
	 */
	async saveWith(choice) {
		if (!await this.takeVisual()) return false;
		const text = this.getText();
		const summary = this.withOrigin(choice.summary);
		const tags = this.originTags();
		const frame = this.mode === 'visual' ? this.frame : null;
		if (frame) frame.setSaving(true);
		this.saveButton.disabled = true;
		try {
			let result;
			try {
				result = await this.space.write(this.uri, text, { summary, minor: choice.minor, base: this.base, tags });
			} catch (e) {
				if (!(e instanceof WV.ApiError) || !['editconflict', 'pagedeleted', 'articleexists', 'missingtitle'].includes(e.code)) throw e;
				const latest = await this.space.read(this.uri);
				if (!await this.confirmOverwrite(e.code, latest)) return false;
				// Save over the latest revision (still checked: a third edit in between is caught)
				result = await this.space.write(this.uri, text, { summary, minor: choice.minor, base: latest, tags });
			}
			await this.afterSave(text, result);
			await this.showSaved();
			return true;
		} catch (e) {
			console.warn('WikiVault v2: save failed', this.uri, e);
			const active = WV.tabs.active();
			if (e && e.code === 'captcha' && this.hasVisual && WV.wiki.isHome(this.wiki) && active && active.view === this) {
				await this.saveWithCaptcha();
				return false;
			}
			await WV.dialog.alert(this.title + ' 문서를 저장하지 못했습니다: ' + ((e && e.message) || e) +
				(e && e.code ? ' (' + e.code + ')' : ''), { title: '저장 실패' });
			return false;
		} finally {
			this.saveButton.disabled = false;
			if (frame && this.frame === frame) frame.setSaving(false); // not saved: still the same editor
		}
	}

	/** An edit summary with the source of the additions in front of it (59-supplement.js, 59-cite.js) */
	withOrigin(summary) {
		return this.origin ? [this.origin.summary, summary].filter(Boolean).join(' ') : summary;
	}

	/**
	 * The change tag of an edit with additions (59-supplement.js, 59-cite.js), null: none. Only
	 * for registered accounts: IP users and temporary accounts may not add tags, and the wiki
	 * would refuse their edit.
	 */
	originTags() {
		const user = this.doc && this.doc.user;
		return this.origin && user && !user.anon && mw.user.isNamed() ? 'wikivault' : null;
	}

	/**
	 * The additions are in the page now: 토론 문서에 번역된 문서 틀 부착 (72-preferences.js), and
	 * for the statistics, which footnotes of 출처 찾기 (59-cite.js). Then something else to do is
	 * offered (61-next-card.js). text: as saved, null: not known; changed: is there a new revision?
	 */
	originSaved(text, changed = true) {
		const origin = this.origin;
		this.origin = null;
		if (origin && origin.cite) WV.cite.reportSaved(origin.cite, text);
		if (origin && origin.source) WV.preferences.attachTemplate(this.uri, origin.source);
		if (!origin || !changed || !WV.isHomeArticle(this.uri)) return;
		if (origin.cite) WV.suggestions.finish(this.wiki, this.pageTitle);
		WV.nextCard.offer(this, '\'' + this.pageTitle + '\' ' + (origin.source || !origin.cite ? '문서를 보강했습니다.' : '문서에 출처를 더했습니다.'));
	}

	/** The wiki asks for a CAPTCHA, which only its own save dialog (visual editor) can show */
	async saveWithCaptcha() {
		const ok = await WV.dialog.confirm('이 편집은 보안 문자(CAPTCHA)를 입력해야 저장할 수 있습니다. 보안 문자는 시각 편집기의 저장 창에서 입력할 수 있습니다. ' +
			'내용을 시각 편집기로 옮겨 저장 창을 열까요?', { title: '저장', okLabel: '시각 편집기로 옮기기' });
		if (!ok) return;
		await this.setMode('visual');
		if (this.frame && this.frame.running) await this.frame.running.catch(() => {});
		if (this.mode === 'visual') this.save();
	}

	async confirmOverwrite(code, latest) {
		const messages = {
			editconflict: '편집하는 동안 다른 사용자가 이 문서를 고쳤습니다' +
				(latest.revision ? ' (최신 판 ' + new Date(latest.revision.timestamp).toLocaleString('ko-KR') + ')' : '') + '.',
			pagedeleted: '편집하는 동안 이 문서가 삭제되었습니다.',
			missingtitle: '편집하는 동안 이 문서가 삭제되었습니다.',
			articleexists: '편집하는 동안 다른 사용자가 이 문서를 만들었습니다.'
		};
		const action = await WV.dialog.choose($('<div>').append(
			$('<p>').text(messages[code]),
			$('<p>').text('내 내용으로 저장하면 그 변경 사항을 덮어씁니다. 취소하면 내 내용은 편집기에 그대로 남습니다.'),
			latest.exists ? $('<p>').append($('<a>', {
				href: WV.wikiUrl(this.wiki, this.doc.title, { action: 'history' }), target: '_blank', rel: 'noopener'
			}).text('문서 역사 보기')) : null
		), {
			title: '편집 충돌',
			actions: [
				{ action: 'cancel', label: '취소', flags: 'safe' },
				{ action: 'overwrite', label: '내 내용으로 저장', flags: ['primary', 'destructive'] }
			]
		});
		return action === 'overwrite';
	}

	async afterSave(text, result) {
		await WV.drafts.remove(this.uri);
		this.originSaved(text, !result.nochange);
		clearTimeout(this.draftTimer);
		this.banner.hidden = true;
		this.baseText = text;
		this.readStale = true;
		this.dropFrame(); // it works on the revision before
		try {
			const doc = await this.space.read(this.uri);
			this.setDoc(doc);
			this.base = doc;
			// Pre-save transform (~~~~, subst:) changes the saved text: edit that from now on
			// (only when that read is the new revision: a lagging replica must not revert the editor)
			const isNew = doc.revision && result.revid && doc.revision.id === result.revid;
			if (isNew && doc.text !== text && this.getText() === text) {
				this.baseText = doc.text;
				this.setText(doc.text);
				this.outline.textChanged();
			}
		} catch (e) {
			// Saved, but not re-read: keep conflicts checked against the new revision
			this.base = Object.assign({}, this.base, {
				exists: true,
				revision: { id: result.revid, timestamp: result.timestamp },
				startTimestamp: result.timestamp
			});
		}
		this.updateDirty();
		WV.notify(result.nochange ? this.title + ': 바뀐 내용이 없어 새 판을 만들지 않았습니다.' : this.title + ' 문서를 저장했습니다.');
	}

	/**
	 * The edited text was saved: read mode shows the page, at the section if only one was
	 * edited (as the wiki does). The editor stays when something was typed while it was being
	 * saved, or when the wiki does not answer with the new page yet.
	 */
	async showSaved() {
		if (this.doc.exists && !this.textDirty()) {
			if (this.section && !this.section.lead) {
				// (its heading may have been edited too)
				this.fragment = (WV.outlineParse.resplitSection(this.section, this.getText()) || this.section).heading;
			}
			await this.setMode('read');
		} else if (this.mode === 'visual') {
			await this.showVisual();
		}
	}

	/**
	 * The category bar saved a new revision (only while nothing here was unsaved): the tab
	 * goes on from it, in the mode it is in.
	 * sameBody: only categories differ from the text shown, so read mode need not be drawn again
	 */
	async adoptSaved(text, result, sameBody) {
		if (!this.doc) return; // being loaded again: it gets the new revision anyway
		if (this.frame) this.frame.checkModified();
		if (this.dirty) {
			// Typed while it was being saved
			this.categories.setDoc(this.doc);
			WV.notify(this.title + ': 분류는 저장했습니다. 그사이 편집한 내용은 그대로 두었으며, 저장할 때 편집 충돌로 알려 드립니다.', { type: 'warn' });
			return;
		}
		const stale = this.readStale;
		this.baseText = text;
		this.setText(text);
		await this.afterSave(text, result);
		if (sameBody) this.readStale = stale;
		if (this.mode === 'visual') this.showVisual(); // afterSave() closed it
		if (this.mode === 'read' && this.readStale) await this.setMode('read');
	}

	/**
	 * Loads the page again from the wiki (after a speedy deletion tag was added).
	 * Unsaved changes are never thrown away: then the tab is left as it is.
	 */
	refresh() {
		if (this.dirty) {
			WV.notify(this.title + ': 문서가 바뀌었지만 저장하지 않은 편집이 있어 새로 고치지 않았습니다.');
			return;
		}
		this.dropFrame();
		this.closeSection();
		if (this.icons) this.icons.destroy();
		if (this.editor) this.editor.destroy();
		this.icons = null;
		this.editor = null;
		this.editorPromise = null;
		this.editorHost = null;
		this.previewEl = null;
		this.modeToken++;
		this.reply.close();
		this.sourceEl.replaceChildren();
		this.frameEl.replaceChildren();
		this.readEl.replaceChildren();
		this.readEl.hidden = this.sourceEl.hidden = this.frameEl.hidden = true;
		this.doc = null;
		this.mode = null;
		this.readStale = true;
		this.statusEl.hidden = false;
		this.statusEl.firstChild.replaceChildren(WV.loading.bar());
		this.outline.showMessage(WV.loading.TEXT);
		this.updateModeButtons();
		this.load();
	}

	/** The page got a new revision from read mode (짧은 설명 on enwiki): load it, stay in read mode */
	reloadRead() {
		this.requestedMode = 'read';
		this.refresh();
	}

	/** 파일 → 다른 이름으로 저장: the tab's text (after takeVisual) */
	saveAsSource() {
		return {
			text: this.getText(),
			name: this.doc ? this.doc.title : this.pageTitle,
			unsavedFrame: !!(this.frame && this.frame.modified),
			attribution: (targetWiki) => WV.attribution(this.uri, this.doc, targetWiki, '에서 복사')
		};
	}

	// --- The visual editor saves by itself ---

	onFrameSaved(data) {
		this.justSaved = true;
		this.readStale = true;
		clearTimeout(this.draftTimer);
		WV.notify(this.title + ' 문서를 저장했습니다.');
		this.savedPromise = this.readSaved((data && data.newrevid) || 0);
	}

	/** After a save in the visual editor: go on from the new revision */
	async readSaved(revid) {
		await WV.drafts.remove(this.uri);
		this.originSaved(null);
		this.banner.hidden = true;
		try {
			for (let i = 0; i < 4; i++) {
				if (i) await new Promise((resolve) => setTimeout(resolve, 1000));
				const doc = await this.space.read(this.uri);
				// (a lagging replica still answers with the old one)
				if (!revid || (doc.revision && doc.revision.id >= revid)) {
					this.setBase(doc);
					break;
				}
			}
		} catch (e) {
			// The old base stays: saving the source then reports an edit conflict
			console.warn('WikiVault v2: failed to read the saved page', this.uri, e);
		}
		this.updateDirty();
	}

	onFrameClosed(frame) {
		if (this.justSaved) {
			this.justSaved = false;
			setTimeout(async () => {
				await this.savedPromise;
				if (this.frame !== frame) return;
				this.dropFrame();
				if (this.mode === 'visual') this.showSaved();
			}, 300);
			return;
		}
		if (this.frame !== frame) return;
		this.dropFrame();
		this.updateDirty();
		if (this.mode === 'visual') this.setMode('read');
		if (this.textDirty()) WV.notify('시각 편집기를 닫았습니다. 원본 편집기의 저장하지 않은 내용은 그대로 있습니다.');
	}

	/** Is the page still at the revision the text was edited from? */
	async isLatest() {
		try {
			await this.space.checkLatest(this.doc.title, this.base);
			return true;
		} catch (e) {
			// Anything else (deleted, no connection) is for the editor's own save to report
			return !['editconflict', 'articleexists'].includes(e && e.code);
		}
	}

	/** The page was edited in between: the source editor's save can overwrite it, or not */
	async onFrameConflict() {
		await this.setMode('source');
		if (this.mode !== 'source') return;
		this.dropFrame();
		await WV.dialog.alert('편집하는 동안 이 문서에 새 판이 저장되어 저장하지 못했습니다. 내 내용은 원본 편집기로 옮겼습니다. ' +
			'문서 역사를 확인한 뒤 저장하면 덮어쓸지 다시 묻습니다.', { title: '편집 충돌' });
	}

	dispose() {
		this.categories.dispose();
		this.categoryBar.dispose();
		this.outline.dispose();
		this.shortDesc.dispose();
		this.reply.dispose();
		if (this.linkMarks) this.linkMarks.dispose();
		clearTimeout(this.draftTimer);
		clearTimeout(this.previewTimer);
		// The tab was closed: unsaved changes were given up (tabs.close asked first)
		if ((this.editor || this.section || this.frame) && this.canEdit()) WV.drafts.remove(this.uri);
		this.closeSection();
		if (this.icons) this.icons.destroy();
		if (this.editor) this.editor.destroy();
		this.dropFrame();
	}
};

/**
 * Bar at the top of a wiki page tab with the page's categories (if it has any).
 * Folded: the ordinary categories on one line. The ▼ button on the right appears
 * when that line is not enough or when there are hidden categories (__HIDDENCAT__),
 * and unfolds everything: the ordinary ones, then on a new line the hidden ones
 * (dashed, muted), which are not shown while folded.
 * A click opens the category page as a tab (Ctrl/Shift+click: on the wiki).
 * The ✎ (pages whose categories may be edited; the bar is then there without any too)
 * puts WV.CategoryEditor's panel (52-category-edit.js) in the place of the list.
 */
WV.CategoryBar = class {
	constructor(wiki) {
		this.wiki = wiki;
		this.expanded = false;
		this.list = WV.h('div', { class: 'wv2-catbar-list' });
		this.toggle = WV.h('button', {
			type: 'button',
			class: 'wv2-icon-button wv2-catbar-toggle',
			title: '모든 분류 보기',
			'aria-expanded': 'false',
			hidden: true,
			onclick: () => this.setExpanded(!this.expanded)
		}, '▼');
		this.editButton = WV.h('button', {
			type: 'button',
			class: 'wv2-icon-button wv2-catbar-edit',
			title: '분류 편집',
			'aria-label': '분류 편집',
			hidden: true
		}, WV.icon('edit'));
		this.el = WV.h('div', { class: 'wv2-catbar', hidden: true, role: 'navigation', 'aria-label': '분류' },
			WV.h('span', { class: 'wv2-catbar-label' }, '분류'), this.list, this.editButton, this.toggle);
		this.observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.measure()) : null;
		if (this.observer) this.observer.observe(this.list);
	}

	/** editable: with the ✎ */
	set(categories, editable) {
		const host = WV.wiki.host(this.wiki);
		const item = (c) => WV.h('a', {
			class: 'wv2-catbar-item' + (c.hidden ? ' wv2-catbar-hidden' : ''),
			href: 'https://' + host + '/wiki/' + encodeURIComponent(c.title.replace(/ /g, '_')),
			target: '_blank',
			rel: 'noopener',
			title: c.title + (c.hidden ? ' (숨은 분류)' : ''),
			onclick: (e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
				e.preventDefault();
				WV.tabs.openLink(WV.uri.wiki(this.wiki, c.title), e.currentTarget);
			}
		}, c.title.replace(/^[^:]*:/, ''));
		const shown = categories.filter((c) => !c.hidden).map(item);
		const hidden = categories.filter((c) => c.hidden).map(item);
		// Line break before the hidden ones, used only while unfolded (CSS)
		const brk = shown.length && hidden.length ? [WV.h('span', { class: 'wv2-catbar-break', 'aria-hidden': 'true' })] : [];
		this.list.replaceChildren(...shown, ...brk, ...hidden,
			...(shown.length ? [] : [WV.h('span', { class: 'wv2-catbar-none' }, '없음')]));
		this.hiddenCount = hidden.length;
		this.editButton.hidden = !editable;
		this.el.hidden = !categories.length && !editable;
		this.updateToggleTitle();
		this.measure();
	}

	startEditing(panel) {
		this.panel = panel;
		this.el.insertBefore(panel, this.list);
		this.el.classList.add('wv2-catbar-editing');
	}

	stopEditing() {
		this.panel.remove();
		this.el.classList.remove('wv2-catbar-editing');
		this.measure();
	}

	setExpanded(expanded) {
		this.expanded = expanded;
		this.el.classList.toggle('wv2-catbar-expanded', expanded);
		this.toggle.textContent = expanded ? '▲' : '▼';
		this.toggle.setAttribute('aria-expanded', String(expanded));
		this.updateToggleTitle();
		this.measure();
	}

	updateToggleTitle() {
		this.toggle.title = this.expanded ? '분류 접기'
			: '모든 분류 보기' + (this.hiddenCount ? ' (숨은 분류 ' + this.hiddenCount + '개 포함)' : '');
	}

	// The ▼ button when there are hidden categories, or when one line is not
	// enough for the ordinary ones (it stays while unfolded)
	measure() {
		if (this.el.hidden || !this.list.firstChild) return;
		if (this.hiddenCount) {
			this.toggle.hidden = false;
			return;
		}
		const overflow = this.expanded
			? this.list.scrollHeight > this.list.firstChild.offsetHeight * 1.5 + 8
			: this.list.scrollWidth > this.list.clientWidth + 1;
		this.toggle.hidden = !overflow;
	}

	dispose() {
		if (this.observer) this.observer.disconnect();
	}
};

WV.wikiPageTabType = {
	test: (parsed) => !!parsed && parsed.scheme === 'wiki' && WV.wiki.exists(parsed.wiki) && !WV.isSpecialTitle(parsed.title, parsed.wiki),
	create: (uri, parsed, ctx) => new WV.WikiPageView(uri, parsed, ctx)
};

/**
 * 모두 저장 (design §7.2): wiki pages are public, so they are saved only after one
 * shared confirmation with the list of pages. New topics and replies are posted with
 * the wiki's own tools (iframe), so they are left out and named. Local and
 * cloud files (needsSummary: false) are private: they are saved with the others,
 * or at once when no wiki page is among them.
 */
WV.saveAll = async () => {
	const dirty = WV.tabs.list.filter((t) => t.dirty);
	const batch = dirty.filter((t) => t.view.canBatchSave && t.view.canBatchSave());
	const left = dirty.filter((t) => !batch.includes(t));
	const files = batch.filter((t) => t.view.needsSummary === false);
	const pages = batch.filter((t) => !files.includes(t));
	if (!batch.length) {
		await WV.dialog.alert(left.length
			? '위키 편집기(iframe) 탭은 각 탭에서 저장해 주세요: ' + left.map((t) => t.view.title).join(', ')
			: '저장할 변경 사항이 없습니다.', { title: '모두 저장' });
		return;
	}
	let choice = {};
	if (pages.length) {
		const warnings = [];
		if (files.length) warnings.push('로컬·클라우드 파일 ' + files.length + '개도 함께 저장합니다.');
		if (left.length) warnings.push('위키 편집기(iframe) 탭 ' + left.length + '개는 제외합니다. 각 탭에서 저장해 주세요.');
		const anon = pages.find((t) => t.view.saveWarning());
		if (anon) warnings.push(anon.view.saveWarning());
		choice = await WV.dialog.saveDialog({ pages: pages.map((t) => t.view.title), warning: warnings.join(' ') || null });
		if (!choice) return;
	}
	let saved = 0;
	for (const tab of files.concat(pages)) {
		if (WV.tabs.get(tab.id) && await tab.view.saveWith(choice)) saved++;
	}
	WV.notify(batch.length + '개 중 ' + saved + '개를 저장했습니다.' +
		(!pages.length && left.length ? ' 위키 편집기(iframe) 탭 ' + left.length + '개는 각 탭에서 저장해 주세요.' : ''));
};

/**
 * Opening a page the way a link click does: a redirect is followed to its target,
 * whose tab then says where it came from (showRedirectedFrom: "X에서 넘어옴" with a
 * link to edit the redirect). Used by links in pages and the terminal's open.
 * The explorer and the terminal's vi open a redirect page itself (WV.tabs.open).
 */
WV.redirects = {
	/**
	 * The target of a redirect on the same wiki, or null (no redirect, special page,
	 * missing page, a redirect to another wiki, or the lookup failed)
	 * @returns {Promise<{wiki: string, from: string, to: string, fragment: string|null}|null>}
	 */
	async resolve(uri) {
		const p = WV.uri.parse(uri);
		if (!p || p.scheme !== 'wiki' || !WV.wiki.exists(p.wiki) || WV.isSpecialTitle(p.title, p.wiki)) return null;
		// An open tab of a page known not to be a redirect: nothing to ask
		const open = WV.tabs.findByUri(uri);
		if (open && open.view.doc && !open.view.doc.redirect) return null;
		let res;
		try {
			res = await WV.wiki.api(p.wiki).get({ action: 'query', titles: p.title, redirects: 1, formatversion: 2 });
		} catch (e) {
			console.warn('WikiVault v2: redirect lookup failed', uri, e);
			return null;
		}
		const r = res.query && res.query.redirects && res.query.redirects[0];
		if (!r || r.tointerwiki || !r.to) return null;
		return { wiki: p.wiki, from: r.from, to: r.to, fragment: r.tofragment || null };
	},

	/**
	 * Opens uri as a tab, following a redirect.
	 * @returns {Promise<{tab: Object|null, redirect: Object|null}>}
	 */
	async open(uri, options) {
		const redirect = await this.resolve(uri);
		if (!redirect) return { tab: WV.tabs.open(uri, options), redirect: null };
		const tab = WV.tabs.open(WV.uri.wiki(redirect.wiki, redirect.to), options);
		if (tab && tab.view.showRedirectedFrom) tab.view.showRedirectedFrom(redirect.from, redirect.fragment);
		return { tab, redirect };
	}
};
