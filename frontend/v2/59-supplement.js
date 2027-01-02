// 기존 한국어 문서 보강: what another Wikipedia's page says and its Korean counterpart does
// not is translated and added to the Korean page, which otherwise stays as it is. An option
// of the 번역 dialog (59-translate.js) when the page has a Korean counterpart. 번역 보강 of the
// Korean article's own tab (55-page-tools.js) lists its other languages and opens the same
// dialog for the one chosen, with the option checked (choose, startFrom).
//
//   1. start: the Korean page is read with its revision (target), cut into numbered blocks and
//      sent along with the source page (POST /api/translate, supplement.additions).
//   2. The model's answer, only the additions, streams into an untitled tab (58-untitled.js).
//      Then they are put into the Korean text (29-supplement-text.js), and the tab shows what
//      changed (비교) and what to check. The merged text can be edited there.
//   3. 기존 문서에서 열기, once the changes were shown: the text goes to the Korean page's own
//      tab as an unsaved edit of the revision read in step 1. Saving there is up to the user,
//      and an edit made by others since then is an edit conflict as always. The edit gets the
//      change tag 'wikivault' (originTags in 55-wiki-page.js).
// So a supplement may go straight into an article, unlike other translations (WV.isHomeArticle).
//
// view.meta.supplement of the untitled tab (kept in its draft, so a reload loses nothing):
//   { state: 'running' | 'ready', uri, title, base: { id, timestamp, startTimestamp }, baseText,
//     present: categories of the page, lang, sourceText, reviewTemplate, notes: [text] }

WV.supplement = {
	/** Is there a 번역 보강 button on this wiki's articles? Only the Korean one's are supplemented */
	supports(wiki) {
		return WV.wiki.isHome(wiki);
	},

	/** 번역 보강 of the tab of a Korean article: which language to take from? */
	choose(anchor, view) {
		WV.langLinks.toggle(anchor, view.wiki, view.doc.title, {
			head: '번역해 올 언어 고르기',
			pick: (link) => this.startFrom(view, link)
		});
	},

	/**
	 * The 번역 dialog for a page of another language, to supplement the Korean one of view.
	 * @param {Object} link { db, name, title } (WV.langLinks.load)
	 */
	async startFrom(view, link) {
		const options = { title: '번역 보강' };
		const koTitle = view.doc.title;
		if (!WV.wikiList.ensure(link.db) || !WV.translate.supports(link.db)) {
			await WV.dialog.alert(link.name + ' 위키백과의 문서는 번역할 수 없습니다.', options);
			return;
		}
		// The saved page is supplemented; better said now than after the translation (openInArticle)
		const tab = WV.tabs.findByUri(view.uri);
		if (tab && tab.dirty && !await WV.dialog.confirm('"' + koTitle + '" 문서에 저장하지 않은 편집이 있습니다. ' +
			'보강은 저장된 문서를 바탕으로 하므로 이 편집은 들어가지 않습니다. 계속할까요?', { ...options, okLabel: '계속' })) return;
		let doc;
		try {
			// (a link can name a section or a redirect)
			let uri = WV.uri.wiki(link.db, link.title.replace(/#.*$/, ''));
			const redirect = await WV.redirects.resolve(uri);
			if (redirect) uri = WV.uri.wiki(link.db, redirect.to);
			doc = await WV.spaces.wiki(link.db).read(uri);
		} catch (e) {
			await WV.dialog.alert(link.name + ' 위키백과의 문서를 불러오지 못했습니다: ' + ((e && e.message) || e), options);
			return;
		}
		await WV.translate.start({ wiki: link.db, doc }, null, null, koTitle);
	},

	/**
	 * The Korean page to supplement, following a redirect.
	 * @returns {Promise<Object>} Document (26-spaces.js); throws an Error with a message for the user
	 */
	async target(koTitle) {
		const home = WV.CONST.HOME_WIKI;
		// (a counterpart can be a section: 가#나)
		let uri = WV.uri.wiki(home, String(koTitle).replace(/#.*$/, ''));
		const redirect = await WV.redirects.resolve(uri);
		if (redirect) uri = WV.uri.wiki(home, redirect.to);
		const doc = await WV.spaces.wiki(home).read(uri);
		if (!doc.exists) throw new Error('한국어 위키백과에 "' + doc.title + '" 문서가 없습니다.');
		if (doc.redirect || doc.contentModel !== 'wikitext') throw new Error('"' + doc.title + '" 문서는 보강할 수 없는 형식입니다.');
		if (!doc.actions.edit) throw new Error('"' + doc.title + '" 문서를 편집할 권한이 없습니다.');
		if (!doc.text.trim()) throw new Error('"' + doc.title + '" 문서에 내용이 없습니다.');
		return doc;
	},

	/** meta.supplement for the tab */
	meta(job, doc) {
		return {
			state: 'running',
			uri: doc.uri,
			title: doc.title,
			base: { id: doc.revision.id, timestamp: doc.revision.timestamp, startTimestamp: doc.startTimestamp },
			baseText: doc.text,
			present: (doc.categories || []).map((c) => c.title),
			lang: WV.translate.langOf(job.wiki),
			sourceText: job.text,
			reviewTemplate: WV.publish.TEMPLATE_RE.test(doc.text) ? null : WV.translate.reviewTemplate(job.wiki, job.title),
			notes: []
		};
	},

	async context() {
		return WV.categoryText.context(await WV.wiki.table(WV.CONST.HOME_WIKI));
	},

	async run(view, job, options) {
		const s = view.meta.supplement;
		const categories = WV.translate.koreanCategories(job.wiki, job.text).catch(() => null);
		let page;
		try {
			page = WV.supplementText.numbered(s.baseText, await this.context());
		} catch (e) {
			await this.finish(view, 'failed', '보강을 시작하지 못했습니다: ' + ((e && e.message) || e), []);
			return;
		}
		const payload = WV.translate.payload(job, options);
		payload.korean_title = s.title;
		payload.supplement = { enabled: true, additions: true, title: s.title, page };
		const { state, message, cut } = await WV.translate.stream(view, payload,
			job.label + '에서 "' + s.title + '"에 없는 내용을 찾아 번역하는 중… (추가할 내용만 표시됩니다)');
		const names = state === 'done' ? await categories : [];
		await this.finish(view, state, state === 'done' && cut
			? '답이 출력 한도 등으로 중간에 끊겼습니다. 끝까지 받은 부분만 넣었습니다.'
			: state === 'done' ? '' : message, names);
		if (state === 'done') WV.notify('"' + s.title + '" 문서 보강 번역을 마쳤습니다.');
	},

	/**
	 * Puts what was received into the Korean text and shows the changes.
	 * @param {string} message why it is not complete, or ''
	 * @param {string[]|null} categories Korean names of the source page's categories, null: not known
	 */
	async finish(view, state, message, categories) {
		if (view.disposed) return; // the tab was closed
		const s = view.meta.supplement;
		const answer = WV.supplementText.parse(view.text);
		const received = view.text.trim();
		view.meta.translation = { state };
		const ends = async (text, info) => {
			// Nothing to put into the page: an ordinary untitled tab from here on
			delete view.meta.supplement;
			await view.endStream(text, info);
		};
		const readable = answer.additions.length || answer.conflicts.length || answer.none;
		if (state === 'failed' || (!readable && !(state === 'done' && !received))) {
			await ends(state === 'done' ? received : '', message && state !== 'done' ? message + (received ? ' 넣을 수 있는 내용은 없습니다.' : '')
				: '서버의 답을 보강할 내용으로 읽지 못했습니다. 기존 문서는 그대로입니다.');
			return;
		}
		let result;
		try {
			result = WV.supplementText.merge({
				base: s.baseText,
				answer,
				source: s.sourceText,
				lang: s.lang,
				categories: categories || [],
				present: s.present,
				template: s.reviewTemplate,
				cleanup: (t) => WV.translate.cleanup(t),
				ctx: await this.context()
			});
		} catch (e) {
			console.error('WikiVault v2: supplement could not be merged', e);
			await ends(received, '받은 내용을 기존 문서에 넣지 못했습니다: ' + ((e && e.message) || e) + ' 받은 내용만 표시합니다.');
			return;
		}
		const notes = this.notes(result, answer.conflicts, s.title);
		if (!categories) notes.push('원문의 분류를 확인하지 못해 분류는 추가하지 않았습니다.');
		if (message) notes.unshift(message);
		if (result.text === s.baseText) {
			await ends('', ['"' + s.title + '" 문서에 추가할 내용을 찾지 못했습니다.', ...notes].join(' '));
			return;
		}
		s.state = 'ready';
		s.notes = notes;
		delete s.sourceText;
		await view.endStream(result.text, '');
		await view.setComparing(true);
	},

	/** What the user should know about the merged text */
	notes(result, conflicts, title) {
		const notes = [];
		const parts = [result.added + '곳에 내용을 추가했습니다'];
		if (result.categories.length) parts.push('분류 ' + result.categories.length + '개를 추가했습니다');
		if (result.removedCategories) parts.push('중복된 분류 ' + result.removedCategories + '개를 정리했습니다');
		notes.push('"' + title + '" 문서: ' + parts.join(', ') + '.');
		const r = result.refs;
		const refs = [];
		if (r.unified) refs.push('기존 각주로 통일 ' + r.unified + '개');
		if (r.replaced) refs.push('기존 각주를 번역의 내용으로 바꿈 ' + r.replaced + '개');
		if (r.renamed) refs.push('출처가 달라 이름을 바꿈 ' + r.renamed + '개');
		if (refs.length) notes.push('각주: ' + refs.join(', ') + '.');
		if (r.untranslated) notes.push('원문 그대로 넣은 각주가 ' + r.untranslated + '개 있습니다. 틀 이름 등을 확인해 주세요.');
		if (r.dropped) notes.push('내용을 찾지 못해 뺀 각주가 ' + r.dropped + '개 있습니다. 출처를 확인해 주세요.');
		if (result.sfn) notes.push('{{sfn}} 방식의 각주를 추가했습니다. 가리키는 책이 참고 문헌에 있는지 확인해 주세요.');
		if (result.skipped) notes.push('이미 있거나 위치를 알 수 없어 넣지 않은 내용이 ' + result.skipped + '개 있습니다.');
		conflicts.forEach((c) => notes.push('⚠ 두 문서의 내용이 다릅니다 (기존 내용을 유지함): ' + c.text));
		return notes;
	},

	noteList(notes) {
		return WV.h('ul', { class: 'wv2-supplement-notes' }, notes.map((n) => WV.h('li', null, n)));
	},

	/** Edit summary: the source page and its revision come first, as with every translation */
	summary(view) {
		const source = view.meta.source;
		return WV.attribution(WV.uri.wiki(source.wiki, source.title), { title: source.title, revision: { id: source.revid } },
			WV.CONST.HOME_WIKI, ' 번역으로 내용 보강');
	},

	/** Attribution when the merged text is saved elsewhere: it holds the Korean page, too */
	copySummary(view, targetWiki) {
		const { source, supplement: s } = view.meta;
		return WV.attribution(WV.uri.wiki(source.wiki, source.title), { title: source.title, revision: { id: source.revid } }, targetWiki, ' 번역') +
			', ' + WV.attribution(s.uri, { title: s.title, revision: s.base }, targetWiki, ' 내용에 보강');
	},

	/** The changes as the wiki shows them (action=compare) */
	async diff(uri, before, after) {
		mw.loader.load('mediawiki.diff.styles');
		const title = WV.uri.parse(uri).title;
		const res = await WV.wiki.call(WV.wiki.api(WV.CONST.HOME_WIKI).post({
			action: 'compare', prop: 'diff', formatversion: 2,
			fromtitle: title, fromslots: 'main', 'fromtext-main': before, 'fromcontentmodel-main': 'wikitext',
			totitle: title, toslots: 'main', 'totext-main': after, 'tocontentmodel-main': 'wikitext'
		}));
		const body = res.compare && res.compare.body;
		if (!body) return WV.h('p', { class: 'wv2-wiki-status' }, '기존 문서와 다른 내용이 없습니다.');
		const table = WV.h('table', { class: 'diff diff-type-table diff-contentalign-left diff-editfont-monospace' });
		table.innerHTML = '<colgroup><col class="diff-marker"><col class="diff-content"><col class="diff-marker"><col class="diff-content"></colgroup>' +
			'<tbody><tr class="diff-title"><td colspan="2" class="diff-otitle">기존 문서</td><td colspan="2" class="diff-ntitle">보강한 문서</td></tr>' + body + '</tbody>';
		return table;
	},

	/** 기존 문서에서 열기: the merged text as an unsaved edit in the tab of the Korean page */
	async openInArticle(view) {
		const s = view.meta.supplement;
		const text = view.currentText();
		if (text === s.baseText) {
			WV.notify('기존 문서와 다른 내용이 없습니다.');
			return false;
		}
		if (view.comparedText !== text) {
			await view.setComparing(true);
			WV.notify('기존 문서와 달라진 내용을 먼저 확인해 주세요. 확인한 뒤 다시 누르면 편집 탭에서 엽니다.');
			return false;
		}
		const options = { title: '기존 문서에서 열기' };
		let doc;
		try {
			doc = await WV.spaces.wiki(WV.CONST.HOME_WIKI).read(s.uri);
		} catch (e) {
			await WV.dialog.alert('기존 문서를 불러오지 못했습니다: ' + ((e && e.message) || e), options);
			return false;
		}
		if (!doc.exists || !doc.actions.edit) {
			await WV.dialog.alert(doc.exists ? '"' + s.title + '" 문서를 편집할 권한이 없습니다.' : '"' + s.title + '" 문서가 그사이 삭제되었습니다.', options);
			return false;
		}
		const tab = WV.tabs.findByUri(s.uri);
		const draft = await WV.drafts.get(s.uri);
		if ((tab && tab.dirty) || (draft && draft.text !== doc.text)) {
			const ok = await WV.dialog.confirm('"' + s.title + '" 문서에 저장하지 않은 편집이 있습니다. 그 편집을 버리고 보강한 내용으로 바꿀까요?', {
				...options, okLabel: '버리고 열기', destructive: true
			});
			if (!ok) return false;
		}
		if (tab) {
			// Its editors hold the text from before; closing it also removes its draft
			WV.tabs.setDirty(tab.id, false);
			await WV.tabs.close(tab.id);
		}
		await WV.drafts.remove(s.uri);
		await WV.drafts.put({
			uri: s.uri,
			text,
			baseText: s.baseText,
			baseRevId: s.base.id,
			baseTimestamp: s.base.timestamp,
			startTimestamp: s.base.startTimestamp,
			baseExists: true,
			origin: { summary: this.summary(view), source: view.meta.source, notes: s.notes }
		});
		const kept = await WV.drafts.get(s.uri);
		if (!kept || kept.text !== text) {
			await WV.dialog.alert('이 브라우저에 임시 저장을 할 수 없어 편집 탭으로 옮기지 못했습니다. 내용을 복사해 직접 붙여 넣어 주세요.', options);
			return false;
		}
		const opened = WV.tabs.open(s.uri);
		if (opened && opened.view.requestMode) opened.view.requestMode('source');
		await view.discard();
		return true;
	}
};
