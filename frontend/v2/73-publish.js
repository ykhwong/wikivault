// 일반 문서로 게시: a translation kept outside the article namespace (초안:X,
// 사용자:Y/연습장/X…) that still has {{WikiVault 번역 검토 필요}} gets a toolbar link
// on its kowiki tab (55-wiki-page.js). It moves the page to an article title and, when
// the original (a page of any other Wikipedia) is known, links the two on Wikidata
// (wbsetsitelink, as v1 does). With 기본 설정's 토론 문서에 번역된 문서 틀 부착 on, the
// new talk page gets {{번역된 문서|<언어 코드>|원제}} too (72-preferences.js).
//
// The link shows when the page has the template, and also on 사용자:이름/WikiVault/…
// pages without it whose history has v1's publish summary (below).
//
// The original (language code + title) comes from
//   1. the template: {{WikiVault 번역 검토 필요|번역된 원문=:fr:XXX}}, else
//   2. an edit summary in the page's history (oldest first), as v1 writes it when
//      publishing: 'WikiVault의 도움을 받아 게시 - 번역된 원문: ' followed by
//      [[:en:XXX]], [[:en:Special:PermanentLink/123|XXX]] or [[:en:Special:PermanentLink/123]]
//      (the last one: the title of revision 123, asked of that wiki), or as v2 saves a
//      translation (WV.attribution, 58-untitled.js): '[[:fr:XXX]] (판 123) 번역'.
//      A section translation's '#섹션' is dropped: the original is the article.
// Either way the user can correct it in the dialog (language code and title), as well
// as the new title.

WV.publish = {
	TEMPLATE_RE: /\{\{\s*[Ww]ikiVault[ _]+번역[ _]+검토[ _]+필요\s*(\|[^{}]*)?\}\}/,
	// The first label after ':' is the language code: [[:en:Special:PermanentLink/1]] → en
	PARAM_RE: /번역된[ _]*원문\s*=\s*:?\s*([a-z][a-z0-9-]*)\s*:\s*([^|{}\n]+)/,
	SUMMARY_RE: /WikiVault의 도움을 받아 게시\s*-\s*번역된 원문\s*:\s*\[\[\s*:?\s*([a-z][a-z0-9-]*)\s*:\s*([^\]|]+)(?:\|([^\]]+))?\]\]/,
	// v2's own save summary of a translation: '[[:en:Poundland#History]] (판 1392519398) 번역 …'
	SUMMARY_V2_RE: /^\s*\[\[\s*:\s*([a-z][a-z0-9-]*)\s*:\s*([^\]|]+)\]\]\s*\(판\s*\d+\)\s*번역/,
	PERMALINK_RE: /^(?:special|특수)\s*:\s*permanent[ _]?link\/(\d+)\s*$/i,
	HISTORY_LIMIT: 50,
	DRAFT_NS: 118,
	USER_NS: 2,

	/**
	 * Does this page get the link? kowiki, not an article (nor a talk page), exists,
	 * and has the template, or is a 사용자:이름/WikiVault/… page with v1's publish
	 * summary in its history.
	 * @returns {Promise<boolean>}
	 */
	async applies(view) {
		const doc = view.doc;
		// A redirect (e.g. left behind by an earlier move) has nothing to publish
		if (!doc || !doc.exists || doc.redirect || !WV.wiki.isHome(view.wiki) || doc.contentModel !== 'wikitext') return false;
		let title;
		try {
			title = new mw.Title(view.pageTitle);
		} catch (e) {
			return false;
		}
		const ns = title.getNamespaceId();
		if (ns === 0 || ns % 2 !== 0) return false;
		if (this.TEMPLATE_RE.test(doc.text || '')) return true;
		return this.isWikiVaultSubpage(title) && !!await this.sourceFromHistory(view);
	},

	/** 사용자:이름/WikiVault/… (where v1 publishes translations) */
	isWikiVaultSubpage(title) {
		return title.getNamespaceId() === this.USER_NS && /^[^/]+\/WikiVault\/./.test(title.getMainText());
	},

	/** The suggested article title: 초안:X → X, 사용자:Y/연습장/X → X, else '' */
	suggestTitle(title) {
		let t;
		try {
			t = new mw.Title(title);
		} catch (e) {
			return '';
		}
		const ns = t.getNamespaceId();
		const main = t.getMainText();
		if (ns === this.DRAFT_NS) return main;
		if (ns === this.USER_NS && main.includes('/')) {
			const sandbox = main.match(/\/연습장\/(.+)$/);
			return sandbox ? sandbox[1] : main.slice(main.lastIndexOf('/') + 1);
		}
		return '';
	},

	/**
	 * The Wikipedia of a language code ('fr' → 'frwiki'), added to WV.CONST.WIKIS,
	 * or null when there is none or it is the Korean one (21-wiki-list.js).
	 */
	async wikiOfLang(lang) {
		const code = String(lang || '').trim().toLowerCase();
		if (!/^[a-z][a-z0-9-]*$/.test(code)) return null;
		let db = null;
		try {
			db = await WV.wikiList.find(code);
		} catch (e) {
			db = code === 'en' ? 'enwiki' : null;
		}
		return db && WV.wikiList.ensure(db) && WV.translate.supports(db) ? db : null;
	},

	/**
	 * The original from the template or the history: { wiki, title }, or null.
	 * @returns {Promise<{wiki: string, title: string}|null>}
	 */
	async findSource(view) {
		const m = (view.doc.text || '').match(this.TEMPLATE_RE);
		const param = m && m[1] ? m[1].match(this.PARAM_RE) : null;
		if (param && param[2].trim()) {
			const wiki = await this.wikiOfLang(param[1]);
			if (wiki) return { wiki, title: param[2].trim() };
		}
		return this.sourceFromHistory(view);
	},

	/**
	 * The original named by v1's publish summary (or v2's save summary) in the page's
	 * history (oldest revisions first, up to HISTORY_LIMIT): { wiki, title }, or null.
	 * Kept per revision of the page, so showing the link and opening the dialog ask
	 * only once.
	 * @returns {Promise<{wiki: string, title: string}|null>}
	 */
	sourceFromHistory(view) {
		const key = view.pageTitle + '|' + (view.doc.revision ? view.doc.revision.id : '');
		if (!this.historyCache || this.historyCache.key !== key) {
			this.historyCache = { key, promise: this.readHistory(view.wiki, view.pageTitle) };
		}
		return this.historyCache.promise;
	},

	async readHistory(wiki, pageTitle) {
		let revisions;
		try {
			const res = await WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query', prop: 'revisions', titles: pageTitle,
				rvdir: 'newer', rvlimit: this.HISTORY_LIMIT, rvprop: 'comment', formatversion: 2
			}));
			const page = res.query.pages[0];
			revisions = (page && page.revisions) || [];
		} catch (e) {
			console.warn('WikiVault v2: history of', pageTitle, 'could not be read', e);
			return null;
		}
		for (const rev of revisions) {
			const comment = rev.comment || '';
			const s = comment.match(this.SUMMARY_RE) || comment.match(this.SUMMARY_V2_RE);
			if (!s) continue;
			const wiki = await this.wikiOfLang(s[1]);
			if (!wiki) continue;
			const title = await this.summaryTitle(wiki, s[2].trim(), s[3] ? s[3].trim() : '');
			if (title) return { wiki, title };
		}
		return null;
	},

	/**
	 * The title a summary link names: [[:en:XXX]] → XXX;
	 * [[:en:Special:PermanentLink/123|XXX]] → XXX; [[:en:Special:PermanentLink/123]]
	 * → the title of revision 123 on that wiki ('' when it cannot be found).
	 */
	async summaryTitle(wiki, target, label) {
		const permalink = target.match(this.PERMALINK_RE);
		if (!permalink) return target.replace(/#.*$/, '').replace(/_/g, ' ').trim();
		if (label) return label;
		try {
			const res = await WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query', revids: permalink[1], formatversion: 2
			}));
			const page = res.query && res.query.pages && res.query.pages[0];
			return page && !page.missing && page.title ? page.title : '';
		} catch (e) {
			console.warn('WikiVault v2:', wiki, 'revision', permalink[1], 'could not be read', e);
			return '';
		}
	},

	// --- Dialog ---

	async open(view) {
		const source = await this.findSource(view);
		const space = WV.spaces.wiki(view.wiki);
		let info;
		try {
			info = await space.moveInfo(view.uri, view.pageTitle);
		} catch (e) {
			await WV.dialog.alert('문서 정보를 불러오지 못했습니다: ' + ((e && e.message) || e), { title: '일반 문서로 게시' });
			return;
		}
		if (!info.canMove) {
			await WV.dialog.alert('이 문서를 옮길 권한이 없습니다. (자동 인증된 사용자만 문서를 옮길 수 있습니다)', { title: '일반 문서로 게시' });
			return;
		}

		const titleInput = new OO.ui.TextInputWidget({ value: this.suggestTitle(view.pageTitle), placeholder: '게시할 일반 문서 제목' });
		const langInput = new OO.ui.TextInputWidget({ value: source ? WV.translate.langOf(source.wiki) : 'en', placeholder: '예: en, fr, ja' });
		const sourceInput = new OO.ui.TextInputWidget({ value: source ? source.title : '', placeholder: '예: Seoul (비우면 인터위키를 달지 않습니다)' });
		const interwiki = new OO.ui.CheckboxInputWidget({ selected: !!source });
		const movetalk = new OO.ui.CheckboxInputWidget({ selected: true });
		const leaveRedirect = new OO.ui.CheckboxInputWidget({ selected: true });
		sourceInput.on('change', (v) => interwiki.setSelected(!!v.trim()));
		const prefs = WV.preferences.get();
		const $content = $('<div>').addClass('wv2-save-dialog').append(
			$('<p>').text('"' + view.pageTitle + '" 문서를 일반 문서로 옮깁니다.'),
			new OO.ui.FieldLayout(titleInput, { label: '일반 문서 제목', align: 'top' }).$element,
			new OO.ui.FieldLayout(langInput, { label: '원문 언어 코드 (위키백과)', align: 'top' }).$element,
			new OO.ui.FieldLayout(sourceInput, {
				label: '번역된 원문 제목',
				align: 'top',
				help: source ? null : '틀과 최초 판 요약에서 원문을 찾지 못했습니다. 알고 있다면 적어 주세요.',
				helpInline: true
			}).$element,
			new OO.ui.FieldLayout(interwiki, { label: '인터위키 연결 (위키데이터에서 원문과 연결)', align: 'inline' }).$element,
			info.talk ? new OO.ui.FieldLayout(movetalk, { label: '토론 문서(' + info.talk + ')도 함께 옮기기', align: 'inline' }).$element : null,
			info.rights.suppressredirect ? new OO.ui.FieldLayout(leaveRedirect, { label: '원래 제목에 넘겨주기 남기기', align: 'inline' }).$element : null,
			prefs.attachTranslationTemplate
				? $('<p>').addClass('wv2-dialog-help').text('기본 설정에 따라 원문을 알면 토론 문서에 {{번역된 문서}} 틀을 붙입니다.')
				: null,
			info.anon ? $('<p>').addClass('wv2-dialog-help').text('⚡ 로그인하지 않았습니다. 옮기면 IP 주소가 기록에 공개됩니다.') : null
		);

		for (;;) {
			const win = WV.dialog.manager.openWindow(WV.dialog.messageDialog, {
				title: '일반 문서로 게시',
				message: $content,
				size: 'medium',
				actions: [
					{ action: 'cancel', label: '취소', flags: 'safe' },
					{ action: 'accept', label: '게시', flags: ['primary', 'progressive'] }
				]
			});
			const data = await Promise.resolve(win.closed);
			if (!data || data.action !== 'accept') return;
			const choice = {
				title: titleInput.getValue().trim(),
				source: sourceInput.getValue().trim(),
				lang: langInput.getValue().trim().toLowerCase(),
				sourceWiki: null, // set by check()
				interwiki: interwiki.isSelected(),
				movetalk: !!info.talk && movetalk.isSelected(),
				noredirect: info.rights.suppressredirect && !leaveRedirect.isSelected()
			};
			const problem = await this.check(view, choice);
			if (problem) {
				await WV.dialog.alert(problem, { title: '일반 문서로 게시' });
				continue;
			}
			await this.run(view, choice, info);
			return;
		}
	},

	/** What is wrong with the choice, or null */
	async check(view, choice) {
		if (!choice.title) return '일반 문서 제목을 적어 주세요.';
		let t;
		try {
			t = new mw.Title(choice.title);
		} catch (e) {
			return '올바르지 않은 제목입니다: ' + choice.title;
		}
		if (t.getNamespaceId() !== 0) return '"' + choice.title + '" 항목은 일반 문서 제목이 아닙니다. 이름공간 접두어 없이 적어 주세요.';
		choice.title = t.getPrefixedText();
		const target = await WV.spaces.wiki(view.wiki).moveInfo(view.uri, choice.title);
		if (target.target.exists) return '"' + choice.title + '" 문서가 이미 있습니다. 다른 제목을 적어 주세요.';
		if (choice.interwiki && !choice.source) return '인터위키를 달려면 번역된 원문 제목을 적어 주세요.';
		if (choice.source) {
			choice.sourceWiki = await this.wikiOfLang(choice.lang);
			if (!choice.sourceWiki) return '"' + choice.lang + '" 언어 코드의 위키백과를 찾지 못했습니다. (한국어 위키백과는 원문이 될 수 없습니다)';
		}
		return null;
	},

	async run(view, choice, info) {
		const lang = choice.sourceWiki ? WV.translate.langOf(choice.sourceWiki) : '';
		const reason = 'WikiVault의 도움을 받아 일반 문서로 게시' + (choice.source ? ' - 번역된 원문: [[:' + lang + ':' + choice.source + ']]' : '');
		let result;
		try {
			result = await WV.spaces.wiki(view.wiki).move(view.uri, WV.uri.wiki(view.wiki, choice.title), {
				reason, noredirect: choice.noredirect, movetalk: choice.movetalk, assertUser: !info.anon
			});
		} catch (e) {
			console.warn('WikiVault v2: publish move failed', e);
			await WV.dialog.alert('문서를 옮기지 못했습니다: ' + ((e && e.message) || e) + (e && e.code ? ' (' + e.code + ')' : ''), { title: '일반 문서로 게시' });
			return;
		}
		const newTitle = result.to || choice.title;
		const newUri = WV.uri.wiki(view.wiki, newTitle);
		WV.notify('"' + newTitle + '" 항목으로 게시했습니다.', { type: 'success' });
		if (result['talkmove-errors']) WV.notify('토론 문서는 옮기지 못했습니다.', { type: 'error' });
		await WV.termCommands.retarget(view.uri, newUri);
		if (choice.source) {
			if (choice.interwiki) await this.linkInterwiki(choice.sourceWiki, choice.source, newTitle);
			WV.preferences.attachTemplate(newUri, { wiki: choice.sourceWiki, title: choice.source });
			WV.suggestions.finish(choice.sourceWiki, choice.source);
		}
		// Last, behind the messages: something else to do (61-next-card.js)
		WV.nextCard.offerAt(newUri, '🎉 \'' + newTitle + '\' 문서를 게시했습니다.');
	},

	/**
	 * Links the original page's Wikidata item to the new kowiki page. Leaves an
	 * existing Korean link alone (it is reported instead of being replaced).
	 * @param {string} wiki the original's wiki, e.g. 'frwiki' (also its Wikidata site id)
	 */
	async linkInterwiki(wiki, srcTitle, koTitle) {
		const label = WV.CONST.WIKIS[wiki].label;
		let page;
		try {
			const res = await WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query', titles: srcTitle, redirects: 1, prop: 'langlinks|langlinkscount|pageprops', lllang: 'ko', ppprop: 'wikibase_item', formatversion: 2
			}));
			page = res.query.pages[0];
		} catch (e) {
			WV.notify(label + ' 문서를 확인하지 못해 인터위키를 달지 않았습니다.', { type: 'error' });
			return;
		}
		if (!page || page.missing || page.invalid) {
			WV.notify(label + '에 "' + srcTitle + '" 문서가 없어 인터위키를 달지 않았습니다.', { type: 'error' });
			return;
		}
		const ko = page.langlinks && page.langlinks[0] ? page.langlinks[0].title : null;
		if (ko && ko !== koTitle) {
			WV.notify('원문 "' + page.title + '" 항목은 이미 한국어 문서 "' + ko + '"와 연결되어 있어 인터위키를 바꾸지 않았습니다.', { type: 'warn' });
			return;
		}
		// The new page's tab is open already and has found no languages: tell it (69-interwiki.js)
		const linked = (count) => { WV.interwiki.linked({ wiki: 'kowiki', title: koTitle }, { wiki, title: page.title }, count); };
		if (ko === koTitle) {
			linked(page.langlinkscount || 0);
			return;
		}
		if (!page.pageprops || !page.pageprops.wikibase_item) {
			WV.notify('원문 "' + page.title + '"에 위키데이터 항목이 없어 인터위키를 달지 않았습니다.', { type: 'error' });
			return;
		}
		try {
			const wikidata = new mw.ForeignApi('https://www.wikidata.org/w/api.php');
			await wikidata.postWithToken('csrf', {
				action: 'wbsetsitelink', site: wiki, title: page.title, linksite: 'kowiki', linktitle: koTitle,
				summary: 'WikiVault의 도움을 받아 인터위키 연결'
			});
			WV.notify('인터위키가 성공적으로 설정되었습니다.', { type: 'success' });
		} catch (e) {
			console.error('WikiVault v2: wbsetsitelink failed', e);
			WV.notify('인터위키 설정에 실패했습니다: ' + ((e && e.message) || e), { type: 'error' });
			return;
		}
		linked((page.langlinkscount || 0) + 1);
	}
};
