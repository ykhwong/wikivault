// The tools of a wiki page in the bar under the tabs, the same in the page's own tab
// (55-wiki-page.js) and in its 역사 tab (57-history-page.js): 읽기 / 원본 편집 / 시각 편집,
// 번역 or 번역 보강 and 출처 찾기, 일반 문서로 게시, languages, 기여, 토론, 역사, 가리키는 문서, 주시 (☆),
// 저장된 항목 (55-page-marks.js), 보호, 이동, 삭제, ☰.
//
// Which of them show is a matter of the page and the user's rights on it (this.doc, as
// read() of 26-spaces.js gives it): updateTools() once it is known. The dialogs
// (69-delete.js, 69-protect.js, …) get the object itself as the "view" they work for.
//
// A class that extends this one has wiki, uri, pageTitle, space and doc, and says what the
// buttons do there: pressMode(mode), translatePage(), publishPage(), purge(), and, if
// something is to be done after them, protectionChanged().

WV.PageTools = class {
	/** Makes the buttons; more: { afterModes, afterPublish } nodes of this tab only; history: is this the 역사 tab? */
	createTools(more = {}, history = false) {
		this.lockEl = WV.h('span', { class: 'wv2-tab-lock', hidden: true });
		this.modeButtons = {
			read: this.modeButton('read', '읽기'),
			source: this.modeButton('source', '원본 편집'),
			visual: this.modeButton('visual', '시각 편집')
		};
		this.modeButtons.visual.hidden = !WV.wiki.isHome(this.wiki) && !WV.CONST.WIKIS[this.wiki].visual;
		// Translation (design §7.2, §9): pages of any Wikipedia but the Korean one (59-translate.js)
		this.translateButton = WV.translate.supports(this.wiki) ? WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-action-translate',
			title: '한국어로 번역해 새 탭(제목 없음)에 넣기',
			disabled: true,
			onclick: () => this.translatePage()
		}, WV.icon('translate'), '번역') : '';
		// 번역 보강 (59-supplement.js): in the same place on articles of the Korean one that other
		// Wikipedias have, too (updateSupplementButton)
		this.supplementButton = WV.supplement.supports(this.wiki) ? WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-action-translate',
			'aria-haspopup': 'menu',
			hidden: true,
			onclick: () => WV.supplement.choose(this.supplementButton, this)
		}, WV.icon('translate'), '번역 보강') : '';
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
			onclick: () => this.publishPage()
		}, '일반 문서로 게시');
		// Delete dialog (design §7.2, 69-delete.js); shown once the page is known to exist
		this.deleteButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-action-rare',
			title: '삭제 / 빠른 삭제 요청',
			'aria-label': '삭제',
			hidden: true,
			onclick: () => WV.deletion.open(this)
		}, WV.icon('trash'));
		// Protect dialog (69-protect.js); shown only to users who may protect the page
		this.protectButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-action-rare',
			title: '보호 설정',
			'aria-label': '보호',
			hidden: true,
			onclick: async () => {
				await WV.protection.open(this);
				this.protectionChanged();
			}
		}, WV.icon('lock'));
		// 특수:기여/사용자 as a tab; shown only on user pages, their talk pages and subpages (updateTools)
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
		this.marks = new WV.PageMarks(this); // ☆ and the bookmark
		// Other-language count and (outside kowiki) the Korean page and the translation
		// priority, as in the explorer
		this.langsEl = WV.h('span', { class: 'wv2-explorer-meta wv2-tab-langs' });
		// The history as a tab (특수:역사/문서; 57-history.js); in that tab itself only marked
		const historyUrl = WV.wikiUrl(this.wiki, this.pageTitle, { action: 'history' });
		const historyLink = this.specialLink('History', '역사', '문서 역사', historyUrl, history ? () => {} : null);
		if (history) {
			historyLink.classList.add('wv2-selected');
			historyLink.setAttribute('aria-current', 'page');
		}
		return [
			this.lockEl,
			WV.h('div', { class: 'wv2-tab-modes', role: 'group', 'aria-label': '보기 방식' },
				this.modeButtons.read, this.modeButtons.source, this.modeButtons.visual),
			...(more.afterModes || []),
			this.translateButton,
			this.supplementButton,
			this.citeButton,
			this.publishButton,
			...(more.afterPublish || []),
			this.langsEl,
			this.contribsLink,
			this.talkLink,
			historyLink,
			// The pages linking here as a popup (56-links-here.js); Ctrl/Shift+click: a browser tab
			this.specialLink('Whatlinkshere', '가리키는 문서', '이 문서를 가리키는 문서',
				WV.wikiUrl(this.wiki, 'Special:WhatLinksHere/' + this.pageTitle),
				(link, title) => WV.linksHere.toggle(link, this.wiki, title)),
			this.marks.watchButton,
			this.marks.saveButton,
			this.protectButton,
			this.moveLink,
			this.deleteButton,
			// ☰, always the last one: 위키백과에서 열기, 위키데이터에서 보기, searches elsewhere (52-wiki-html.js)
			WV.wikiHtml.pageMenu(this.wiki, () => {
				const title = this.doc ? this.doc.title : this.pageTitle;
				return { title, text: this.shownTitle() || title };
			}, { enabled: () => !!(this.doc && this.doc.exists), run: () => this.purge() },
			[
				...(history ? [{ label: '위키백과에서 역사 보기', run: () => WV.openExternal(historyUrl) }] : []),
				'-',
				{ label: '이 문서의 기록', run: () => WV.special.openLog(this.wiki, this.doc ? this.doc.title : this.pageTitle) },
				{ label: '링크된 문서의 최근 바뀜', run: () => WV.special.openAbout(this.wiki, 'Recentchangeslinked', this.doc ? this.doc.title : this.pageTitle) },
				'-'
			])
		];
	}

	/** The title as the page shows it, if that is known */
	shownTitle() {
		return '';
	}

	protectionChanged() {}

	/** For dispose() of the tab */
	disposeTools() {
		if (this.marks) this.marks.dispose();
	}

	modeButton(mode, label) {
		return WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action wv2-tab-mode',
			'aria-pressed': 'false',
			disabled: true,
			onclick: () => this.pressMode(mode)
		}, label);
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
			class: 'wv2-tab-action wv2-tab-action-icon wv2-tab-action-rare',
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

	// --- What the page allows ---

	/** The tools for this.doc */
	updateTools() {
		const doc = this.doc;
		const { level, tips } = this.protectionInfo();
		this.lockEl.hidden = !level && this.canEdit();
		this.lockEl.textContent = '🔒 ' + (level || '읽기 전용');
		this.lockEl.title = tips.join('\n');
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
		this.marks.update();
		// The template, or (사용자:이름/WikiVault/…) v1's publish summary in the history
		this.publishButton.hidden = true;
		WV.publish.applies(this).then((shown) => {
			if (this.doc === doc) this.publishButton.hidden = !shown;
		}, () => {});
		if (this.translateButton) {
			this.translateButton.disabled = !doc.exists || doc.contentModel !== 'wikitext';
			this.translateButton.title = doc.exists ? '한국어로 번역해 새 탭(제목 없음)에 넣기' : '없는 문서는 번역할 수 없습니다';
		}
		this.updateSupplementButton();
		if (this.citeButton) {
			this.citeButton.hidden = !doc.exists || doc.ns !== 0 || doc.redirect || doc.contentModel !== 'wikitext';
			this.citeButton.disabled = !this.canEdit();
			this.citeButton.title = this.canEdit() ? '출처가 없는 문장의 출처를 ' + WV.cite.SOURCE_WIKIS.map((w) => WV.cite.language(w)).join('·') + ' 위키백과 문서의 각주에서 찾기'
				: '편집 권한이 없는 문서에는 출처를 넣을 수 없습니다';
		}
	}

	/** 번역 보강: there once the page is known to have other languages (drawLangs), also one linked just now */
	updateSupplementButton() {
		if (!this.supplementButton) return;
		const { doc } = this;
		const info = WV.explorer.langCache.get(this.wiki + '|' + doc.title);
		this.supplementButton.hidden = !doc.exists || doc.ns !== 0 || doc.redirect || doc.contentModel !== 'wikitext' || !(info && info.count);
		this.supplementButton.disabled = !this.canEdit();
		this.supplementButton.title = this.canEdit() ? '다른 언어 위키백과의 문서에서 이 문서에 없는 내용만 번역해 추가하기'
			: '편집 권한이 없는 문서는 보강할 수 없습니다';
	}

	/** @returns {{level: string|null, tips: string[]}} the edit protection, and what there is to know about the page */
	protectionInfo() {
		const doc = this.doc;
		const edit = (doc.protection || []).find((p) => p.type === 'edit');
		const level = edit ? (WV.PROTECTION_LABELS[edit.level] || edit.level) : null;
		const tips = [];
		if (!doc.exists) tips.push(doc.globalUser ? '이 위키에는 없는 문서 (메타위키의 전역 사용자 문서를 표시)' : '아직 없는 문서');
		if (edit) tips.push('편집 보호: ' + level + (edit.expiry && edit.expiry !== 'infinity' ? ' (' + edit.expiry + '까지)' : ''));
		if (!this.canEdit()) tips.push('편집 권한이 없어 읽기 전용입니다');
		return { level, tips };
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

	canEdit() {
		return !!(this.doc && this.doc.actions && this.doc.actions.edit);
	}

	/** Is the visual editor for pages of this namespace? (on kowiki its own frame tells) */
	inVisualNamespace() {
		return WV.wiki.isHome(this.wiki) || (WV.CONST.WIKIS[this.wiki].visual || []).includes(this.doc.ns);
	}

	/** Can the page (loaded) be opened in the visual editor? */
	allowsVisual() {
		return this.canEdit() && this.doc.contentModel === 'wikitext' && this.inVisualNamespace();
	}

	/** Why the page (loaded, hasVisual false) cannot be edited in the visual editor */
	noVisualReason() {
		if (!this.canEdit()) return '편집 권한이 없습니다';
		return this.doc.contentModel !== 'wikitext' ? '위키텍스트 문서가 아니어서 시각 편집기를 쓸 수 없습니다'
			: '이 위키에서는 이 이름공간의 문서에 시각 편집기를 쓰지 않습니다';
	}

	// --- Languages ---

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
		this.updateSupplementButton();
		const drawn = JSON.stringify([info.count, info.ko, info.langs]);
		if (drawn === this.drawnLangs) return;
		// A list open under the 🌐 would lose the button it belongs to
		if (WV.langLinks.popup && this.langsEl.contains(WV.langLinks.anchor)) return;
		this.drawnLangs = drawn;
		const options = WV.interwiki.applies(this) ? { link: (anchor) => WV.interwiki.toggle(anchor, this) } : {};
		this.langsEl.replaceChildren(...WV.explorer.langParts(info, this.wiki, title, options));
	}
};
