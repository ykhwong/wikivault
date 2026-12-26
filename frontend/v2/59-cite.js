// 출처 찾기: for sentences of a Korean article without a footnote, the WikiVault server looks
// in the linked English, Japanese or Chinese article for sentences that say the same, and offers their footnotes
// (POST /api/v2/cite/find; the AI, needs the WikiVault login). A tab of its own,
// wv://cite/<title of the Korean page>, opened by 출처 찾기 of an article's tab.
//
//   1. 문장 고르기: the sentences without a source (29-cite-text.js), at most 30 for a search,
//      and which Wikipedia to look in: one for a search, the English one unless there is none
//   2. 결과: a quick check comes first and a deeper one replaces it some seconds later, so a
//      verdict can still change until then; who has adopted a footnote by then is told.
//      Sentences without a usable footnote can be looked for in another Wikipedia. They
//      keep what was found before when that finds less.
//   3. 원문 확인함, 채택: the user has read the source and takes the footnote.
//   4. 문서에 넣기: the footnotes go into the article's own tab as an unsaved edit, on top of
//      what is unsaved there, and the {{출처}} of their sentences go, unless the source covers
//      only a part (verdict other than match). Saving is up to the user.
//
// The draft gets an origin (55-wiki-page.js): { summary, source, notes, cite }. cite says which
// footnotes came from which search, [{ run, refs }]; after saving, how many of them are in the
// page is reported for the statistics (reportSaved). The edit gets the change tag 'wikivault'
// (originTags in 55-wiki-page.js). source stays null, unless the text was a translation before:
// nothing was translated, so the talk page gets no template.
//
// Results are kept in the tab only: closing or reloading it gives them up.

WV.cite = {
	SOURCE_WIKIS: ['enwiki', 'jawiki', 'zhwiki'], // in the order offered; the server reads no other
	MAX_SENTENCES: 30,
	TIMEOUT_MS: 2 * 60 * 1000,
	TITLE: '출처 찾기',

	uri(title) {
		return WV.uri.internal('cite/' + title);
	},

	/** Is there something to look for in this page tab? Articles of kowiki only: others have no counterpart */
	supports(wiki) {
		return WV.wiki.isHome(wiki);
	},

	/** The 출처 찾기 button of a page tab */
	open(view) {
		const uri = this.uri(WV.uri.parse(view.uri).title);
		const existing = WV.tabs.findByUri(uri);
		const tab = WV.tabs.open(uri);
		if (existing) existing.view.reload(); // the page may have been edited since
		return tab;
	},

	async context() {
		return WV.categoryText.context(await WV.wiki.table(WV.CONST.HOME_WIKI));
	},

	/** '영어' of enwiki */
	language(wiki) {
		return WV.CONST.WIKIS[wiki].label.replace(/ 위키백과$/, '');
	},

	/** Titles of the linked pages by wiki, of those in SOURCE_WIKIS that there are */
	async counterparts(title) {
		const res = await WV.wiki.call(WV.wiki.api(WV.CONST.HOME_WIKI).get({
			action: 'query', titles: title, redirects: 1, prop: 'langlinks', lllimit: 'max', formatversion: 2
		}));
		const page = (res.query && res.query.pages && res.query.pages[0]) || {};
		const found = {};
		this.SOURCE_WIKIS.forEach((wiki) => {
			const link = (page.langlinks || []).find((l) => l.lang === WV.CONST.WIKIS[wiki].lang);
			if (link) found[wiki] = link.title.replace(/#.*$/, '');
		});
		return found;
	},

	/**
	 * The article's text as the user has it, unsaved edits included, with what they are based on
	 * (the fields of a draft, 23-drafts.js). Throws an Error with a message for the user.
	 */
	async current(uri) {
		const tab = WV.tabs.findByUri(uri);
		const view = tab && tab.view;
		if (view && view.doc && (view.dirty || view.textDirty())) {
			if (!await view.takeVisual()) throw new Error('시각 편집기의 내용을 가져오지 못했습니다.');
			const { revision, startTimestamp, exists } = view.base;
			return {
				uri, text: view.getText(), baseText: view.baseText,
				baseRevId: revision ? revision.id : null, baseTimestamp: revision ? revision.timestamp : null,
				startTimestamp, baseExists: exists, origin: view.origin || null
			};
		}
		const doc = await WV.spaces.wiki(WV.CONST.HOME_WIKI).read(uri);
		if (!doc.exists) throw new Error('한국어 위키백과에 "' + doc.title + '" 문서가 없습니다.');
		if (doc.redirect || doc.contentModel !== 'wikitext') throw new Error('"' + doc.title + '" 문서는 출처를 찾을 수 없는 형식입니다.');
		if (!doc.actions.edit) throw new Error('"' + doc.title + '" 문서를 편집할 권한이 없습니다.');
		const draft = view && view.doc ? null : await WV.drafts.get(uri);
		if (draft && draft.text !== doc.text) return { baseText: doc.text, ...draft };
		return {
			uri, text: doc.text, baseText: doc.text, baseRevId: doc.revision.id, baseTimestamp: doc.revision.timestamp,
			startTimestamp: doc.startTimestamp, baseExists: true, origin: null
		};
	},

	// --- The server ---

	/** In the tab: what is left, or why there is nothing (WV.citeQuota) */
	quotaLabel(quota) {
		if (!quota) return '';
		if (quota.state === 'blocked' || quota.state === 'not_allowed') return this.REASONS[quota.state];
		if (quota.limit === null) return '오늘 ' + quota.used + '회 사용 (제한 없음)';
		if (quota.state === 'used_up') return this.REASONS.used_up;
		return '오늘 ' + quota.remaining + '/' + quota.limit + '회 남음';
	},

	// By verdict: label, class of its badge
	VERDICTS: {
		match: ['내용 일치', 'wv2-badge-mid'],
		partial: ['일부만 일치', 'wv2-badge-low'],
		conflict: ['내용이 다름', 'wv2-badge-high'],
		none: ['찾지 못함', 'wv2-cite-plain'],
		unchecked: ['확인하지 못함', 'wv2-cite-plain']
	},

	// By code of a refused search or a failed check
	REASONS: {
		used_up: '오늘의 출처 찾기 횟수를 모두 사용했습니다. 내일 0시(한국 시간)에 초기화됩니다.',
		not_allowed: '출처 찾기를 사용할 권한이 없는 계정입니다.',
		blocked: '출처 찾기 사용이 차단된 계정입니다.',
		auth_required: 'WikiVault 로그인이 필요하거나 만료되었습니다.',
		too_many_requests: '요청이 너무 많습니다. 진행 중인 검색이 끝난 뒤 다시 해 주세요.',
		source_missing: '연결된 문서가 그 위키백과에 없습니다.',
		no_footnotes: '연결된 문서에 가져올 각주가 없습니다.',
		source_unavailable: '연결된 문서를 읽지 못했습니다. 잠시 후 다시 해 주세요.',
		quota_unavailable: '사용 횟수를 확인하지 못했습니다. 잠시 후 다시 해 주세요.',
		ai_failed: 'AI가 답하지 않았습니다. 잠시 후 다시 해 주세요.',
		server_error: '서버에서 오류가 났습니다.'
	},

	/** Complete events of a stream: { events: [{ event, data }], rest: what is left of the buffer } */
	parseEvents(buffer) {
		const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n');
		const rest = blocks.pop();
		const events = [];
		blocks.forEach((block) => {
			const event = /^event: *(.+)$/m.exec(block);
			const data = [...block.matchAll(/^data: ?(.*)$/gm)].map((m) => m[1]).join('\n');
			if (!event) return;
			try {
				events.push({ event: event[1].trim(), data: JSON.parse(data) });
			} catch (e) {
				console.warn('WikiVault v2: unreadable event of 출처 찾기', e);
			}
		});
		return { events, rest };
	},

	/**
	 * Sends a search; onEvent(event, data) for everything that comes before 'end'.
	 * Throws an Error with a message for the user when it was refused or broke off
	 * (error.refused: nothing was searched).
	 */
	async find(body, signal, onEvent) {
		const fail = (message, refused) => Object.assign(new Error(message), { refused });
		let res;
		try {
			res = await fetch(WV.CONST.MAIN_URI + WV.CONST.API.CITE + 'find', {
				method: 'POST',
				headers: WV.auth.headers({ 'Content-Type': 'application/json' }),
				body: JSON.stringify(body),
				signal
			});
		} catch (e) {
			if (signal.aborted) throw e;
			throw fail('WikiVault 서버에 연결하지 못했습니다.', true);
		}
		if (!res.ok) {
			let code = '';
			try {
				({ code = '' } = await res.json());
			} catch (e) {
				code = '';
			}
			if (res.status === 401) WV.auth.handleUnauthorized();
			throw fail(Object.hasOwn(this.REASONS, code) ? this.REASONS[code] : '서버 오류 (' + res.status + ')', true);
		}
		const reader = res.body.getReader();
		const decoder = new TextDecoder();
		let buffer = '';
		for (;;) {
			let part;
			try {
				part = await reader.read();
			} catch (e) {
				if (signal.aborted) throw e;
				throw fail('서버와의 연결이 끊겼습니다.', false);
			}
			if (part.done) break;
			const { events, rest } = this.parseEvents(buffer + decoder.decode(part.value, { stream: true }));
			buffer = rest;
			for (const { event, data } of events) {
				if (event === 'end') return;
				onEvent(event, data);
			}
		}
		throw fail('검색이 끝나지 않고 끊겼습니다.', false);
	},

	/** The page was saved: how many footnotes of each search are in it (text null: not known, all) */
	reportSaved(cite, text) {
		cite.forEach(({ run, refs }) => {
			const saved = text === null ? refs.length : refs.filter((r) => text.includes(r)).length;
			if (!saved) return;
			fetch(WV.CONST.MAIN_URI + WV.CONST.API.CITE + 'saved', {
				method: 'POST',
				headers: WV.auth.headers({ 'Content-Type': 'application/json' }),
				body: JSON.stringify({ run_id: run, saved })
			}).catch((e) => console.warn('WikiVault v2: saved footnotes were not reported', e));
		});
	},

	// --- Into the article ---

	/** The origin of a draft with footnotes added (see above); before: the one it had */
	origin(before, items, result, summaries) {
		const cite = (before && before.cite ? before.cite : []).map((c) => ({ run: c.run, refs: [...c.refs] }));
		const done = new Set(result.done);
		items.filter((i) => done.has(i)).forEach((item) => item.footnotes.forEach((f) => {
			let entry = cite.find((c) => c.run === item.run);
			if (!entry) cite.push(entry = { run: item.run, refs: [] });
			const inner = f.wikitext.replace(/^<ref>|<\/ref>$/g, '');
			if (!entry.refs.includes(inner)) entry.refs.push(inner);
		}));
		const notes = [];
		const languages = [...new Set(items.filter((i) => done.has(i)).map((i) => this.language(i.wiki)))].join('·');
		notes.push(languages + ' 위키백과에서 찾은 각주 ' + result.count + '개를 문장 ' + result.done.length + '개에 넣었습니다.');
		if (result.cleared) notes.push('각주를 넣은 문장의 {{출처}} 틀 ' + result.cleared + '개를 지웠습니다.');
		if (result.kept) notes.push('{{출처}} 틀 ' + result.kept + '개는 출처가 더 필요한 내용이 있어 남겼습니다.');
		if (result.reflist) notes.push('각주 목록이 없어 {{각주}}를 추가했습니다.');
		if (result.cited.length) notes.push('그사이 각주가 생긴 문장 ' + result.cited.length + '개에는 넣지 않았습니다.');
		if (result.lost.length) notes.push('그사이 바뀌어 찾을 수 없는 문장 ' + result.lost.length + '개에는 넣지 못했습니다.');
		const old = before ? before.summary : '';
		return {
			summary: [old, ...summaries.filter((s) => !old.includes(s))].filter(Boolean).join(', '),
			source: before ? before.source || null : null,
			notes: [...(before ? before.notes : []), ...notes],
			cite
		};
	},

	/**
	 * 문서에 넣기: puts adopted footnotes into the article's tab as an unsaved edit.
	 * @param {Object[]} items { raw, nth, run, wiki, summary, footnotes } (WV.citeText.insert)
	 * @param {Object[]} [keep] { raw, nth } of sentences whose {{출처}} stays
	 * @returns {Promise<Object|null>} what insert() did; null: nothing was changed (the user was told)
	 */
	async insert(uri, items, keep = []) {
		const options = { title: '문서에 넣기' };
		let draft;
		let result;
		try {
			draft = await this.current(uri);
			result = WV.citeText.insert(draft.text, await this.context(), items, keep);
		} catch (e) {
			await WV.dialog.alert('문서에 넣지 못했습니다: ' + ((e && e.message) || e), options);
			return null;
		}
		if (!result.done.length) {
			await WV.dialog.alert('채택한 각주를 넣을 문장이 문서에 없습니다. 그사이 문장이 바뀌었거나 각주가 생겼습니다.', options);
			return result;
		}
		const done = new Set(result.done);
		const summaries = [...new Set(items.filter((i) => done.has(i)).map((i) => i.summary))];
		const before = { ...draft };
		const next = { ...draft, text: result.text, origin: this.origin(draft.origin, items, result, summaries) };
		// First of all, can it be kept? Until then the tab stays as it is
		await WV.drafts.put(next);
		const kept = await WV.drafts.get(uri);
		if (!kept || kept.text !== result.text) {
			await WV.dialog.alert('이 브라우저에 임시 저장을 할 수 없어 문서 탭으로 옮기지 못했습니다.', options);
			return null;
		}
		const tab = WV.tabs.findByUri(uri);
		if (tab) {
			if (tab.view.doc && tab.view.textDirty() && tab.view.getText() !== before.text) { // typed meanwhile
				await WV.drafts.put(before);
				await WV.dialog.alert('그사이 문서 탭의 내용이 바뀌었습니다. 다시 눌러 주세요.', options);
				return null;
			}
			// Its editors hold the text from before; closing it also removes its draft
			WV.tabs.setDirty(tab.id, false);
			await WV.tabs.close(tab.id);
			await WV.drafts.put(next);
		}
		const opened = WV.tabs.open(uri);
		if (opened && opened.view.requestMode) opened.view.requestMode('source');
		return result;
	}
};

WV.CiteView = class {
	constructor(uri, title, ctx) {
		this.uri = uri;
		this.ctx = ctx;
		this.pageTitle = title;
		this.pageUri = WV.uri.wiki(WV.CONST.HOME_WIKI, title);
		this.title = '출처 찾기: ' + title;
		this.breadcrumb = '[' + WV.CONST.HOME_WIKI + '] ' + title + ' › 출처 찾기';
		this.sources = null;    // titles of the linked pages by wiki (WV.cite.counterparts)
		this.wiki = null;       // the one to look in
		// Of WV.citeText.sentences, with key, id, selected, tried (the wikis it was looked for in)
		// and once searched: run, result, picked, adopted, inserted
		this.sentences = [];
		this.mode = 'pick';
		this.running = null;    // { controller, phase: 'quick' | 'deep' }
		this.message = null;    // { text, error } above the results
		this.loadToken = 0;
		this.nextId = 1;
	}

	render(panel, toolbar) {
		const mode = (name, label) => WV.h('button', {
			type: 'button', class: 'wv2-tab-action', onclick: () => this.setMode(name)
		}, label);
		this.modeButtons = { pick: mode('pick', '문장 고르기'), results: mode('results', '결과') };
		this.insertButton = WV.h('button', {
			type: 'button', class: 'wv2-tab-action wv2-tab-action-primary', onclick: () => this.insert()
		});
		this.quotaEl = WV.h('span', { class: 'wv2-cite-quota' });
		toolbar.append(
			this.quotaEl,
			WV.h('div', { class: 'wv2-tab-modes', role: 'group', 'aria-label': '화면' }, this.modeButtons.pick, this.modeButtons.results),
			this.insertButton
		);
		this.introEl = WV.h('div', { class: 'wv2-cite-intro' });
		this.statusEl = WV.h('div', { class: 'wv2-cite-status', role: 'status' });
		this.bodyEl = WV.h('div');
		panel.appendChild(WV.h('div', { class: 'wv2-cite' },
			WV.h('h1', null, '출처 찾기: ', WV.tabLink(this.pageUri, WV.wikiUrl(WV.CONST.HOME_WIKI, this.pageTitle), null, this.pageTitle)),
			this.introEl, this.statusEl, this.bodyEl));
		this.draw();
		this.showQuota(WV.citeQuota.current);
		this.offQuota = WV.events.on(WV.citeQuota.EVENT, (quota) => this.showQuota(quota));
		WV.citeQuota.refresh();
		this.reload();
	}

	/** The same number as in the status bar */
	showQuota(quota) {
		this.quotaEl.textContent = WV.cite.quotaLabel(quota);
	}

	/** Reads the article again; what was found for sentences that are still in it stays */
	async reload() {
		if (this.running) return;
		const token = ++this.loadToken;
		const first = !this.loaded;
		if (first) this.bodyEl.replaceChildren(WV.loading.bar('문서를 읽는 중…'));
		let fresh;
		try {
			const [page, sources, ctx] = await Promise.all([
				WV.cite.current(this.pageUri), this.sources || WV.cite.counterparts(this.pageTitle), WV.cite.context()
			]);
			if (token !== this.loadToken) return;
			this.sources = sources;
			if (!this.wiki) this.wiki = this.wikis()[0] || null;
			fresh = WV.citeText.sentences(page.text, ctx);
		} catch (e) {
			if (token !== this.loadToken) return;
			console.warn('WikiVault v2: 출처 찾기 could not read the page', this.pageUri, e);
			this.message = { text: '문서를 읽지 못했습니다: ' + ((e && e.message) || e), error: true };
			if (first) this.bodyEl.replaceChildren();
			this.drawStatus();
			return;
		}
		if (first) this.message = null;
		this.loaded = true;
		const old = new Map(this.sentences.map((s) => [s.key, s]));
		const suggested = new Set(WV.citeText.suggest(fresh, WV.cite.MAX_SENTENCES));
		const keys = new Set();
		const now = fresh.filter((s) => !s.cited || old.has(s.nth + '\n' + s.raw)).map((s) => {
			const key = s.nth + '\n' + s.raw;
			keys.add(key);
			const known = old.get(key);
			if (known) return Object.assign(known, { cited: s.cited, later: s.later, needed: s.needed, section: s.section });
			return { ...s, key, id: 's' + this.nextId++, selected: suggested.has(s), tried: new Set() };
		});
		// Results of sentences that were changed since: still there to read
		const gone = this.sentences.filter((s) => s.result && !keys.has(s.key));
		this.sentences = [...now, ...gone.map((s) => Object.assign(s, { gone: true }))];
		this.limitSelection();
		this.draw();
	}

	/** The wikis with a linked page */
	wikis() {
		return WV.cite.SOURCE_WIKIS.filter((wiki) => this.sources && this.sources[wiki]);
	}

	/** Those to look for in a wiki: not looked for there yet, and nothing usable was found elsewhere */
	open(wiki = this.wiki) {
		return this.sentences.filter((s) => !s.cited && !s.gone && !s.adopted && !s.inserted && !s.tried.has(wiki) &&
			!(s.result && this.usable(s).length));
	}

	setWiki(wiki) {
		if (this.running) return;
		this.wiki = wiki;
		this.limitSelection();
		this.draw();
	}

	/** 출처를 못 찾은 문장을 …에서 찾기: chooses them; the search, which counts, is started by the user */
	searchAgain(wiki) {
		const again = new Set(this.open(wiki).filter((s) => s.result).slice(0, WV.cite.MAX_SENTENCES));
		this.sentences.forEach((s) => { s.selected = again.has(s); });
		this.mode = 'pick';
		this.setWiki(wiki);
	}

	/** At most 30 at once; when none is left chosen (after a search), the next ones are suggested */
	limitSelection() {
		const open = this.open();
		if (!open.some((s) => s.selected)) WV.citeText.suggest(open, WV.cite.MAX_SENTENCES).forEach((s) => { s.selected = true; });
		this.open().filter((s) => s.selected).slice(WV.cite.MAX_SENTENCES).forEach((s) => { s.selected = false; });
	}

	setMode(mode) {
		this.mode = mode;
		this.draw();
	}

	// --- Drawing ---

	draw() {
		this.drawToolbar();
		this.drawStatus();
		if (!this.loaded) return;
		if (!this.wiki) {
			this.introEl.replaceChildren();
			this.bodyEl.replaceChildren(WV.h('p', null, '이 문서와 연결된 ' + WV.cite.SOURCE_WIKIS.map((w) => WV.cite.language(w)).join('·') + ' 위키백과 문서가 없어 출처를 찾을 수 없습니다. ' +
				'해당하는 문서가 있다면 위키데이터에서 먼저 연결해 주세요.'));
			return;
		}
		const title = this.sources[this.wiki];
		this.introEl.replaceChildren('연결된 ' + WV.cite.language(this.wiki) + ' 위키백과 문서 ',
			WV.tabLink(WV.uri.wiki(this.wiki, title), WV.wikiUrl(this.wiki, title), null, title),
			'에서 같은 내용을 찾아 그 각주를 제안합니다. 결과는 AI가 고른 것이므로, 출처의 원문을 직접 확인한 뒤 채택해 주세요.');
		if (this.mode === 'pick') this.drawPick();
		else this.drawResults();
	}

	drawToolbar() {
		const found = this.sentences.filter((s) => s.result).length;
		Object.entries(this.modeButtons).forEach(([name, button]) => {
			button.classList.toggle('wv2-selected', this.mode === name);
			button.setAttribute('aria-pressed', String(this.mode === name));
		});
		this.modeButtons.results.textContent = '결과' + (found ? ' (' + found + ')' : '');
		this.modeButtons.results.disabled = !found && !this.running;
		const adopted = this.adopted().length;
		this.insertButton.replaceChildren('문서에 넣기' + (adopted ? ' (' + adopted + ')' : ''));
		this.insertButton.disabled = !adopted || !!this.inserting;
		this.insertButton.title = adopted ? '채택한 각주를 문서 탭에 넣습니다. 저장은 문서 탭에서 직접 합니다' : '먼저 결과에서 각주를 채택하세요';
	}

	drawStatus() {
		const parts = [];
		if (this.running) {
			const text = this.running.phase === 'deep' ? '정밀 확인 중… 아래는 빠른 확인 결과이며, 바뀔 수 있습니다.' : WV.cite.language(this.wiki) + ' 문서에서 찾는 중…';
			parts.push(WV.loading.bar(text), WV.h('span', null, text),
				WV.h('button', { type: 'button', class: 'wv2-button', onclick: () => this.stop() }, '중지'));
		}
		if (this.message) parts.push(WV.h('span', { class: this.message.error ? 'wv2-cite-error' : '' }, this.message.text));
		this.statusEl.replaceChildren(...parts);
	}

	/** Which Wikipedia to look in; null when there is only one */
	wikiChoice() {
		const wikis = this.wikis();
		if (wikis.length < 2) return null;
		return WV.h('div', { class: 'wv2-cite-actions', role: 'group', 'aria-label': '출처를 찾을 언어판' },
			WV.h('span', { class: 'wv2-cite-count' }, '찾을 언어판'),
			WV.h('div', { class: 'wv2-tab-modes' }, ...wikis.map((wiki) => WV.h('button', {
				type: 'button',
				class: 'wv2-tab-action' + (wiki === this.wiki ? ' wv2-selected' : ''),
				'aria-pressed': String(wiki === this.wiki),
				disabled: !!this.running,
				title: this.sources[wiki],
				onclick: () => this.setWiki(wiki)
			}, WV.cite.language(wiki)))));
	}

	drawPick() {
		const open = this.open();
		const choice = this.wikiChoice();
		if (!open.length) {
			this.bodyEl.replaceChildren(...[choice, WV.h('p', null, this.sentences.length
				? WV.cite.language(this.wiki) + ' 위키백과에서 더 찾아볼 문장이 없습니다.' : '본문에서 각주가 없는 문장을 찾지 못했습니다.')].filter(Boolean));
			return;
		}
		const max = WV.cite.MAX_SENTENCES;
		const boxes = new Map();
		const count = WV.h('span', { class: 'wv2-cite-count' });
		const start = WV.h('button', { type: 'button', class: 'wv2-button wv2-button-primary', onclick: () => this.start() }, '출처 찾기');
		const update = () => {
			const chosen = open.filter((s) => s.selected).length;
			count.textContent = chosen + '개 선택 (한 번에 최대 ' + max + '개, 1회로 셉니다)';
			start.disabled = !chosen || !!this.running;
			boxes.forEach((box, s) => {
				box.checked = !!s.selected;
				box.disabled = !s.selected && chosen >= max;
			});
		};
		const choose = (list) => {
			const wanted = new Set(list);
			open.forEach((s) => { s.selected = wanted.has(s); });
			update();
		};
		const list = [];
		let section = null;
		open.forEach((s) => {
			if (s.section !== section) {
				section = s.section;
				list.push(WV.h('h2', null, section || '도입부'));
			}
			const box = WV.h('input', { type: 'checkbox', onchange: () => { s.selected = box.checked; update(); } });
			boxes.set(s, box);
			list.push(WV.h('label', { class: 'wv2-cite-pick' }, box, WV.h('span', null, s.text,
				s.needed ? WV.h('span', { class: 'wv2-badge wv2-badge-high' }, '출처 필요') : null,
				s.tried.size ? WV.h('span', { class: 'wv2-badge wv2-cite-plain' }, this.triedLabel(s) + '판에 쓸 출처 없음') : null,
				s.later ? WV.h('span', { class: 'wv2-badge wv2-badge-low', title: '같은 문단의 뒤 문장에 각주가 있어, 이 문장의 출처를 겸할 수 있습니다' }, '뒤에 각주 있음') : null)));
		});
		this.bodyEl.replaceChildren(...(choice ? [choice] : []),
			WV.h('div', { class: 'wv2-cite-actions' }, start, count,
				WV.h('button', { type: 'button', class: 'wv2-link-button', onclick: () => choose(WV.citeText.suggest(open, max)) }, '추천 선택'),
				WV.h('button', { type: 'button', class: 'wv2-link-button', onclick: () => choose([]) }, '모두 해제'),
				WV.h('button', { type: 'button', class: 'wv2-link-button', title: '문서 탭에서 고친 내용을 반영합니다', onclick: () => this.reload() }, '문서 다시 읽기')),
			...list);
		update();
	}

	/** '영어·일본어' */
	triedLabel(s) {
		return WV.cite.SOURCE_WIKIS.filter((wiki) => s.tried.has(wiki)).map((wiki) => WV.cite.language(wiki)).join('·');
	}

	drawResults() {
		const found = this.sentences.filter((s) => s.result);
		const tally = Object.entries(WV.cite.VERDICTS)
			.map(([verdict, [label]]) => [label, found.filter((s) => s.result.verdict === verdict).length])
			.filter(([, n]) => n).map(([label, n]) => label + ' ' + n).join(' · ');
		const useful = found.filter((s) => s.adopted || s.inserted || this.usable(s).length);
		const again = this.running ? [] : this.wikis()
			.map((wiki) => [wiki, this.open(wiki).filter((s) => s.result).length]).filter(([, n]) => n);
		const only = WV.h('input', { type: 'checkbox', onchange: () => { this.usefulOnly = only.checked; this.drawResults(); } });
		only.checked = !!this.usefulOnly;
		this.bodyEl.replaceChildren(
			WV.h('div', { class: 'wv2-cite-actions wv2-cite-count' }, WV.h('span', null, tally),
				found.length ? WV.h('label', null, only, ' 채택할 수 있는 문장만 보기 (' + useful.length + ')') : null),
			...(again.length ? [WV.h('div', { class: 'wv2-cite-actions' }, ...again.map(([wiki, n]) => WV.h('button', {
				type: 'button', class: 'wv2-button', title: '문장 고르기로 가서 그 문장들을 고릅니다. 검색은 직접 시작합니다', onclick: () => this.searchAgain(wiki)
			}, '출처를 못 찾은 문장 ' + n + '개를 ' + WV.cite.language(wiki) + '판에서 찾기')))] : []),
			...(this.usefulOnly ? useful : found).map((s) => {
				s.el = this.card(s);
				return s.el;
			}));
	}

	redraw(s) {
		const el = this.card(s);
		if (s.el) s.el.replaceWith(el);
		s.el = el;
		this.drawToolbar();
	}

	card(s) {
		const { result } = s;
		const [label, badge] = WV.cite.VERDICTS[result.verdict] || WV.cite.VERDICTS.unchecked;
		const usable = this.usable(s);
		const warning = s.adopted && !usable.length
			? '채택한 뒤 정밀 확인에서 결과가 "' + label + '"(으)로 바뀌었습니다. 출처를 다시 확인해 주세요.' : null;
		const rows = [
			WV.h('div', { class: 'wv2-cite-head' },
				WV.h('span', { class: 'wv2-badge ' + badge }, label),
				result.unsure ? WV.h('span', { class: 'wv2-badge wv2-cite-plain', title: '두 번의 확인 중 한 번만 찾았습니다' }, '확실하지 않음') : null,
				WV.h('span', { class: 'wv2-cite-section' }, s.section || '도입부'),
				s.tried.size > 1 ? WV.h('span', { class: 'wv2-cite-section' }, '찾아본 언어판: ' + this.triedLabel(s)) : null,
				s.gone && !s.inserted ? WV.h('span', { class: 'wv2-cite-section' }, '(그사이 바뀐 문장)') : null),
			WV.h('p', { class: 'wv2-cite-sentence' }, s.text)
		];
		if (result.note) rows.push(WV.h('p', { class: 'wv2-cite-note' }, result.note));
		if (result.missing && result.missing.length) {
			rows.push(WV.h('p', { class: 'wv2-cite-note' }, WV.cite.language(s.run.wiki) + ' 문장에 없는 숫자: ' + result.missing.join(', ')));
		}
		(result.evidence || []).forEach((e) => rows.push(this.evidence(s, e, usable)));
		if (warning) rows.push(WV.h('p', { class: 'wv2-cite-error' }, warning));
		if (s.inserted) rows.push(WV.h('p', { class: 'wv2-cite-done' }, WV.icon('check'), '문서 탭에 넣었습니다'));
		else if (s.adopted) {
			rows.push(WV.h('div', { class: 'wv2-cite-actions' }, WV.h('span', { class: 'wv2-cite-done' }, WV.icon('check'), '채택함'),
				WV.h('button', { type: 'button', class: 'wv2-link-button', onclick: () => { s.adopted = null; this.redraw(s); } }, '채택 취소')));
		} else if (usable.length && !s.gone) {
			rows.push(WV.h('div', { class: 'wv2-cite-actions' }, WV.h('button', {
				type: 'button', class: 'wv2-button', disabled: !s.picked.size, onclick: () => this.adopt(s)
			}, '원문 확인함, 채택')));
		}
		return WV.h('article', { class: 'wv2-cite-card' + (s.adopted || s.inserted ? ' wv2-cite-adopted' : '') }, ...rows);
	}

	/** Footnotes that may be adopted for a sentence */
	usable(s) {
		if (!['match', 'partial'].includes(s.result.verdict)) return [];
		const ids = [...new Set((s.result.evidence || []).flatMap((e) => e.footnotes))];
		return ids.map((id) => s.run.footnotes.get(id)).filter((f) => f && f.wikitext);
	}

	evidence(s, e, usable) {
		const { run } = s;
		const language = WV.cite.language(run.wiki);
		// Leads to the sentence itself, in the version that was read (browsers without it: to the page)
		// (not what is in brackets: pronunciations and the like are not shown the same)
		// (Japanese and Chinese have no spaces: the longest piece between punctuation marks)
		const plain = e.text.split(/[()[\]（）、。，；：「」『』“”《》]/).sort((a, b) => b.length - a.length)[0];
		const words = plain.trim().split(/\s+/).slice(0, 8).join(' ').replace(/[,.;:]+$/, '');
		const href = run.url + '#:~:text=' + encodeURIComponent(words).replace(/-/g, '%2D');
		return WV.h('div', { class: 'wv2-cite-evidence' },
			WV.h('blockquote', { lang: WV.CONST.WIKIS[run.wiki].lang }, e.text),
			WV.h('div', { class: 'wv2-cite-section' }, language + '판 ' + (e.section || '도입부') + ' · ',
				WV.h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, '문장 위치 보기 ↗')),
			e.footnotes.length ? null : WV.h('p', { class: 'wv2-cite-note' }, language + '판의 이 문장에도 각주가 없습니다.'),
			e.place === 'paragraph' ? WV.h('p', { class: 'wv2-cite-note' }, '같은 문단의 뒤에 있는 각주입니다. 이 문장의 출처가 아닐 수 있습니다.') : null,
			...e.footnotes.map((id) => run.footnotes.get(id)).filter(Boolean).map((f) => this.footnote(s, f, usable)));
	}

	footnote(s, f, usable) {
		const about = [f.author, f.work, f.date, f.page ? (/^\d/.test(f.page) ? f.page + '쪽' : f.page) : ''].filter(Boolean).join(' · ');
		const safe = /^https?:\/\//i.test(f.url || '');
		const name = f.title || f.url || f.author || '제목 없는 출처';
		const problem = {
			short: '책 정보를 찾지 못해 가져올 수 없는 각주입니다.',
			template: '한국어 위키백과에 없는 틀을 쓴 각주라 가져올 수 없습니다.',
			params: '한국어 위키백과의 틀에서 오류가 나는 각주라 가져올 수 없습니다. 출처를 확인해 직접 넣어 주세요.',
			unchecked: '한국어 위키백과에서 오류가 나는지 확인하지 못해 가져올 수 없습니다.'
		}[f.problem];
		// (or which one was adopted)
		let box = usable.length > 1 && s.adopted && s.adopted.some((a) => a.key === f.wikitext) ? WV.icon('check', 'wv2-cite-done') : null;
		if (usable.length > 1 && usable.includes(f) && !s.adopted && !s.inserted) {
			box = WV.h('input', {
				type: 'checkbox',
				'aria-label': name + ' 각주 사용',
				onchange: () => {
					if (box.checked) s.picked.add(f.id);
					else s.picked.delete(f.id);
					s.pickedByUser = true;
					this.redraw(s);
				}
			});
			box.checked = s.picked.has(f.id);
		}
		return WV.h('div', { class: 'wv2-cite-footnote' }, box, WV.h('div', null,
			safe ? WV.h('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer' }, name + ' ↗') : WV.h('span', null, name),
			about ? WV.h('div', { class: 'wv2-cite-section' }, about) : null,
			problem ? WV.h('div', { class: 'wv2-cite-note' }, problem) : null));
	}

	// --- Searching ---

	stop() {
		if (this.running) this.running.controller.abort();
	}

	async start() {
		if (this.running || this.starting) return;
		this.starting = true;
		try {
			if (!await WV.translate.ensureLogin({ title: WV.cite.TITLE, use: '출처 찾기를', topic: '출처 찾기는' })) return;
		} finally {
			this.starting = false;
		}
		const chosen = this.open().filter((s) => s.selected).slice(0, WV.cite.MAX_SENTENCES);
		if (!chosen.length) return;
		const byId = new Map(chosen.map((s) => [s.id, s]));
		const controller = new AbortController();
		const running = { controller, phase: 'quick' };
		const timer = setTimeout(() => {
			running.timedOut = true;
			controller.abort();
		}, WV.cite.TIMEOUT_MS);
		this.running = running;
		this.message = null;
		this.setMode('results');
		const { wiki } = this;
		const run = { id: null, wiki, url: '', summary: '', footnotes: new Map() };
		// What was found in other wikis (receive)
		const before = new Map(chosen.map((s) => [s, s.result ? { run: s.run, result: s.result } : null]));
		let deep = null;
		let received = false;
		let failed = null;
		try {
			await WV.cite.find({
				title: this.pageTitle,
				source: { host: WV.CONST.WIKIS[wiki].host, title: this.sources[wiki] },
				sentences: chosen.map((s) => ({ id: s.id, text: s.text, section: s.section }))
			}, controller.signal, (event, data) => {
				if (this.disposed) return;
				if (event === 'source') {
					run.id = data.run_id;
					WV.citeQuota.refresh(); // counted now
					run.url = data.url;
					run.summary = WV.attribution(WV.uri.wiki(wiki, data.title),
						{ title: data.title, revision: { id: data.revid } }, WV.CONST.HOME_WIKI, '의 각주로 출처 추가');
				} else if (event === 'quick' || event === 'deep') {
					if (event === 'quick') running.phase = 'deep';
					else deep = data.status;
					received = true;
					this.receive(run, byId, data, before);
				} else if (event === 'error') {
					failed = WV.cite.REASONS[data.code] || WV.cite.REASONS.server_error;
				}
			});
		} catch (e) {
			failed = running.timedOut ? '서버가 답하지 않아 그만두었습니다.'
				: (e && e.message) || String(e);
			if (e && e.refused) running.refused = true;
		} finally {
			clearTimeout(timer);
			this.running = null;
			if (!run.id) WV.citeQuota.refresh(); // refused, or stopped before it was known
		}
		if (this.disposed) return;
		const any = received;
		if (failed && controller.signal.aborted && !running.timedOut) {
			this.message = { text: '중지했습니다.' + (any ? ' 아래는 빠른 확인 결과이므로 더 주의해서 확인해 주세요.' : ''), error: false };
		} else if (failed) {
			this.message = { text: any ? '정밀 확인을 마치지 못했습니다: ' + failed + ' 아래는 빠른 확인 결과이므로 더 주의해서 확인해 주세요.' : '출처를 찾지 못했습니다: ' + failed, error: true };
		} else if (deep !== 'ok') {
			this.message = { text: '일부 문장은 정밀 확인을 하지 못했습니다. 더 주의해서 확인해 주세요.', error: false };
		}
		if (!any && !this.sentences.some((s) => s.result)) this.mode = 'pick';
		else if (!any && running.refused) this.mode = 'pick';
		this.limitSelection();
		this.draw();
	}

	/** How much a result is worth: a footnote to adopt, else what it says about the sentence */
	worth(result, run) {
		if (this.usable({ result, run }).length) return 5;
		return ['unchecked', 'none', 'partial', 'match', 'conflict'].indexOf(result.verdict);
	}

	/**
	 * Results of the quick check, or of the deep one that replace them.
	 * before: Map of sentence → { run, result } of an earlier search in another wiki, or null.
	 *   That stays when it is worth more.
	 */
	receive(run, byId, data, before = new Map()) {
		(data.footnotes || []).forEach((f) => run.footnotes.set(f.id, f));
		const changed = [];
		(data.results || []).forEach((result) => {
			const s = byId.get(result.id);
			if (!s) return;
			if (result.verdict !== 'unchecked') s.tried.add(run.wiki); // else it can be tried again
			const old = before.get(s);
			const best = old && this.worth(old.result, old.run) > this.worth(result, run) ? old : { run, result };
			if (s.run !== best.run) s.pickedByUser = false; // the ids of footnotes are those of a run
			Object.assign(s, best, { selected: false });
			const usable = this.usable(s);
			const still = [...(s.picked || [])].filter((id) => usable.some((f) => f.id === id));
			s.picked = new Set(s.pickedByUser ? still : usable.slice(0, 1).map((f) => f.id));
			if (s.adopted && !usable.length) changed.push(s);
		});
		this.draw();
		if (changed.length) {
			WV.notify('정밀 확인에서 결과가 바뀌었습니다. 이미 채택한 문장 ' + changed.length + '개의 출처를 다시 확인해 주세요.', { type: 'warn' });
		}
	}

	// --- Adopting ---

	adopt(s) {
		const footnotes = this.usable(s).filter((f) => s.picked.has(f.id));
		if (!footnotes.length) return;
		// (the same footnote found by two searches is one: its text is the key)
		s.adopted = footnotes.map((f) => ({ key: f.wikitext, name: f.name, author: f.author, date: f.date, title: f.title, wikitext: f.wikitext }));
		this.redraw(s);
	}

	adopted() {
		return this.sentences.filter((s) => s.adopted && !s.inserted);
	}

	async insert() {
		const list = this.adopted();
		if (!list.length || this.inserting) return;
		this.inserting = true;
		this.drawToolbar();
		try {
			const items = list.map((s) => ({ raw: s.raw, nth: s.nth, run: s.run.id, wiki: s.run.wiki, lang: WV.CONST.WIKIS[s.run.wiki].lang, summary: s.run.summary, footnotes: s.adopted, sentence: s }));
			// Only a part of these has a source: also those put in before, which may share a template
			const keep = this.sentences.filter((s) => (s.inserted || list.includes(s)) && s.result.verdict !== 'match');
			const result = await WV.cite.insert(this.pageUri, items, keep);
			if (!result) return;
			result.done.forEach((item) => { item.sentence.inserted = true; });
			result.lost.forEach((item) => { item.sentence.gone = true; });
			[...result.lost, ...result.cited].forEach((item) => { item.sentence.adopted = null; });
		} finally {
			this.inserting = false;
			if (!this.disposed) this.draw();
		}
	}

	dispose() {
		this.disposed = true;
		if (this.offQuota) this.offQuota();
		this.stop();
	}
};

WV.citeTabType = {
	test: (parsed) => !!parsed && parsed.scheme === 'wv' && /^cite\/./s.test(parsed.name),
	create: (uri, parsed, ctx) => new WV.CiteView(uri, parsed.name.slice('cite/'.length), ctx)
};
