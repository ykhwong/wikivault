// Translation (design §9), after v1's translation (core.js §08): a page of any Wikipedia
// but the Korean one (enwiki, frwiki, jawiki…), with or without a Korean counterpart, is
// translated into Korean by the WikiVault server (POST /api/translate with the source
// wiki's host, the AI; needs the WikiVault login) into a new untitled tab
// (58-untitled.js). Saving that tab asks where to put it; on a wiki the edit summary
// starts with the source page and revision ([[:fr:Paris]] (판 123) 번역).
//
// The server streams the model's answer (server-sent events of JSON chunks); the
// "text" fields are the translation. When it ends, the text is cleaned up as in v1,
// the review template {{WikiVault 번역 검토 필요}} is appended, and the Korean names of
// the page's categories are added after it (neither on templates).
//
// Partial translation (the 번역 button of a heading in the sidebar's 개요, 63-outline.js):
// only that section's wikitext (subsections included) is sent, from the editor's text
// while editing the source, else from the current revision. Its result is a piece to
// paste into a page, so no categories or review template are added; the edit summary
// names the section ([[:en:Page#Section]]). 처음 위치's button there and 도입부 번역 beside the
// title (52-wiki-html.js) do the same with the lead, the text before the first heading.
//
// 빠진 각주 채우기 (partial translation only): footnotes that the part only names
// (<ref name="x"/>) get their content from the rest of the page (29-ref-text.js). Off by
// default: parts that are put together into one page would each bring the same footnote.
// The dialog has many checkboxes, so this one is there only when such footnotes are.
//
// From v1's translation options (번역 dialog): 제목 번역하기 beside 한국어 제목 fills it with
// the title through the legacy model (POST /api/fast-translate), and 고속 번역: 레거시 모델
// 사용 (whole pages only) translates as v1's fast mode did: the page's extract
// (prop=extracts) through /api/fast-translate, with 한국어 제목 and 추가 요청 disabled.
//
// 한국어 위키백과에 없는 틀 제거 (checked by default): the server takes those templates out
// before translating, and leaves the text that a template shows within a sentence
// (missingTemplateService.js). 한국어 위키백과에 없는 미디어 제거 (checked too): the same for
// files that neither kowiki nor Commons has (missingMediaService.js). 정보상자 파라미터를 한국어
// 위키백과에 맞추기 (checked too): the parameters of infoboxes get the names that the Korean
// template has, and go when it has none (infoboxParamService.js). Not for 고속 번역, whose
// extract has none of these.
//
// 기존 한국어 문서 보강 (whole pages with a Korean counterpart): only what the Korean page
// does not say is translated and added to it (59-supplement.js).
//
// WikiVault login: only /api/translate (GEMINI_API_KEY) needs it, so it is asked for when
// 번역 시작 is chosen without 고속 번역. /api/fast-translate (GOOGLE_API_KEY) never needs it.

WV.translate = {
	/** Can pages of this wiki be translated? Every known Wikipedia but the Korean one. */
	supports(wiki) {
		const info = WV.CONST.WIKIS[wiki];
		return !!info && !WV.wiki.isHome(wiki) && /\.wikipedia\.org$/.test(info.host || '');
	},

	/** Language code of a wiki for interlanguage links ('fr' for frwiki) */
	langOf(wiki) {
		return WV.CONST.WIKIS[wiki] ? WV.CONST.WIKIS[wiki].lang : String(wiki).replace(/wiki$/, '');
	},

	/**
	 * Starts translating the page shown by a wiki page tab (any Wikipedia but kowiki).
	 * @param {Object} [section] only this part of the page: { heading, text, page: the whole
	 *   page's text, lead: true for what is before the first heading } (view.sectionSource(), view.translateLead())
	 */
	async start(view, section = null) {
		if (!this.supports(view.wiki)) { // the button is only on such tabs; the target is always Korean
			await WV.dialog.alert('번역은 한국어 위키백과가 아닌 위키백과 문서에서만 할 수 있습니다.', { title: '번역' });
			return;
		}
		const doc = view.doc;
		if (!doc || !doc.exists) {
			await WV.dialog.alert('번역할 문서를 아직 불러오지 못했거나, 없는 문서입니다.', { title: '번역' });
			return;
		}
		const filled = section ? WV.refText.fill(section.text, section.page) : null;
		if (section) section = { ...section, missingRefs: filled.count };
		let koTitle = null;
		try {
			koTitle = await this.koreanTitle(view.wiki, doc.title);
		} catch (e) {
			koTitle = null;
		}
		let options = null;
		do {
			// Again with the same input when the login was declined or failed: 고속 번역 works without it
			options = await this.optionsDialog(view.wiki, doc.title, koTitle, section, options);
			if (!options) return;
		} while (!options.fast && !await this.ensureLogin());
		let target = null;
		if (options.supplement) {
			try {
				target = await WV.supplement.target(koTitle);
			} catch (e) {
				await WV.dialog.alert('기존 한국어 문서를 보강할 수 없습니다: ' + ((e && e.message) || e), { title: '번역' });
				return;
			}
		}
		const source = {
			wiki: view.wiki,
			title: section && !section.lead ? doc.title + '#' + section.heading : doc.title,
			revid: doc.revision ? doc.revision.id : null
		};
		const base = { wiki: view.wiki, title: doc.title, categories: doc.categories || [] };
		const job = section
			? {
				...base,
				text: options.fillRefs ? filled.text : section.text,
				label: '"' + doc.title + '"의 ' + (section.lead ? '도입부' : '"' + section.heading + '" 섹션'),
				section: true
			}
			: { ...base, text: doc.text, label: '"' + doc.title + '"', section: false };
		if (target) {
			await WV.untitled.open({
				meta: {
					label: '보강: ' + target.title,
					name: target.title,
					source,
					translation: { state: 'running' },
					supplement: WV.supplement.meta(job, target)
				},
				job: (tab) => WV.supplement.run(tab, job, options)
			});
			return;
		}
		await WV.untitled.open({
			meta: {
				label: '번역: ' + (section ? doc.title + ' § ' + section.heading : doc.title),
				name: options.koTitle || koTitle || doc.title,
				source,
				translation: { state: 'running' }
			},
			job: (tab) => (options.fast ? this.runFast(tab, job) : this.run(tab, job, options))
		});
	},

	/** The WikiVault login, for the AI translation (/api/translate) only */
	async ensureLogin() {
		if (await WV.auth.whenVerified()) return true;
		if (!mw.config.get('wgUserName')) {
			await WV.dialog.alert('AI 번역을 쓰려면 먼저 위키백과에 로그인해야 합니다.', { title: '번역' });
			return false;
		}
		const ok = await WV.dialog.confirm('번역은 WikiVault 서버의 AI를 씁니다. 위키백과 계정으로 WikiVault에 로그인할까요?', {
			title: '번역', okLabel: '로그인'
		});
		if (!ok) return false;
		try {
			await WV.auth.login();
		} catch (e) {
			await WV.dialog.alert('로그인하지 못했습니다: ' + ((e && e.message) || e), { title: '번역' });
			return false;
		}
		return WV.auth.hasSession();
	},

	/** Title of the Korean counterpart (interlanguage link), or null */
	async koreanTitle(wiki, title) {
		const res = await WV.wiki.call(WV.wiki.api(wiki).get({
			action: 'query', titles: title, prop: 'langlinks', lllang: 'ko', formatversion: 2
		}));
		const page = (res.query.pages || [])[0] || {};
		return page.langlinks && page.langlinks[0] ? page.langlinks[0].title : null;
	},

	/**
	 * Options before translating:
	 *   한국어 제목 (+ 제목 번역하기: fills it with the legacy machine translation of the title, as v1's menu did)
	 *   추가 요청
	 *   한국어 위키백과에 없는 틀 제거, 한국어 위키백과에 없는 미디어 제거,
	 *   정보상자 파라미터를 한국어 위키백과에 맞추기 (checked by default)
	 *   빠진 각주 채우기 (parts of a page that name footnotes defined elsewhere; off by default)
	 *   기존 한국어 문서 보강 (whole pages with a Korean counterpart): 59-supplement.js
	 *   고속 번역: 레거시 모델 사용 (whole pages only): v1's fast translation; the fields above
	 *   are disabled then, because that model reads none of them
	 * @param {Object} [previous] what this returned before, to fill the fields with
	 * @returns {Promise<{koTitle: string, request: string, removeMissing: boolean, removeMedia: boolean, matchParams: boolean, fillRefs: boolean, supplement: boolean, fast: boolean}|null>}
	 */
	async optionsDialog(wiki, title, koTitle, section, previous = null) {
		const wikiLabel = WV.CONST.WIKIS[wiki].label;
		const koInput = new OO.ui.TextInputWidget({ value: previous ? previous.koTitle : koTitle || '', placeholder: '선택: 번역할 때 참고할 한국어 제목' });
		const requestInput = new OO.ui.MultilineTextInputWidget({ value: previous ? previous.request : '', rows: 3, placeholder: '선택: 번역할 때 추가로 요청할 사항' });
		const removeMissingInput = new OO.ui.CheckboxInputWidget({ selected: previous ? previous.removeMissing : true });
		const removeMediaInput = new OO.ui.CheckboxInputWidget({ selected: previous ? previous.removeMedia : true });
		const matchParamsInput = new OO.ui.CheckboxInputWidget({ selected: previous ? previous.matchParams : true });
		const fillRefsInput = section && section.missingRefs
			? new OO.ui.CheckboxInputWidget({ selected: !!(previous && previous.fillRefs) }) : null;
		const fastInput = section ? null : new OO.ui.CheckboxInputWidget({ selected: false });
		const supplementInput = section || !koTitle ? null
			: new OO.ui.CheckboxInputWidget({ selected: !!(previous && previous.supplement) });
		const supplementing = () => !!(supplementInput && supplementInput.isSelected());
		const titleStatus = $('<p>').addClass('wv2-dialog-help').hide();
		let titleBusy = false;
		const titleLink = $('<a>').attr({ href: '#', role: 'button' }).addClass('wv2-translate-title-link').text('제목 번역하기');
		const setLinkEnabled = (on) => titleLink.toggleClass('wv2-disabled', !on).attr('aria-disabled', on ? null : 'true');
		titleLink.on('click', async (e) => {
			e.preventDefault();
			e.stopPropagation(); // the link is inside the field's <label>
			if (titleBusy || titleLink.hasClass('wv2-disabled')) return;
			titleBusy = true;
			setLinkEnabled(false);
			titleLink.text('제목 번역 중…');
			titleStatus.hide();
			try {
				const translated = await this.translateTitle(title);
				if (translated) koInput.setValue(translated);
				else titleStatus.removeClass('wv2-dialog-error').text('번역된 제목을 받지 못했습니다.').show();
			} catch (err) {
				titleStatus.addClass('wv2-dialog-error').text('제목을 번역하지 못했습니다: ' + ((err && err.message) || err)).show();
			} finally {
				titleBusy = false;
				titleLink.text('제목 번역하기');
				setLinkEnabled(!(fastInput && fastInput.isSelected()) && !supplementing());
			}
		});
		const koLabel = $('<span>').append('한국어 제목', ' ', titleLink);
		// 고속 번역 reads none of the other fields; a supplemented page keeps its title
		const updateFields = () => {
			const fast = !!(fastInput && fastInput.isSelected());
			koInput.setDisabled(fast || supplementing());
			[requestInput, removeMissingInput, removeMediaInput, matchParamsInput].forEach((input) => input.setDisabled(fast));
			if (supplementInput) supplementInput.setDisabled(fast);
			if (fastInput) fastInput.setDisabled(supplementing());
			if (!titleBusy) setLinkEnabled(!fast && !supplementing());
		};
		if (fastInput) fastInput.on('change', updateFields);
		if (supplementInput) supplementInput.on('change', updateFields);
		updateFields();
		const $content = $('<div>').addClass('wv2-save-dialog').append(
			$('<p>').text(section
				? wikiLabel + ' "' + title + '" 문서의 ' + (section.lead ? '도입부(첫 섹션 제목 앞)' : '"' + section.heading + '" 섹션(하위 섹션 포함)') + '만 한국어로 번역해 새 탭(제목 없음)에 넣습니다. 저장할 때 저장할 곳을 고릅니다.'
				: wikiLabel + ' "' + title + '" 문서를 한국어로 번역해 새 탭(제목 없음)에 넣습니다. 저장할 때 저장할 곳을 고릅니다.'),
			koTitle ? $('<p>').addClass('wv2-dialog-help').text('한국어판 문서가 있습니다: ' + koTitle) : null,
			supplementInput ? new OO.ui.FieldLayout(supplementInput, {
				label: '기존 한국어 문서 보강',
				align: 'inline',
				help: '"' + koTitle + '" 문서는 그대로 두고, 거기에 없는 내용만 번역해 알맞은 위치에 추가합니다. 달라진 내용을 확인한 뒤 기존 문서의 편집 탭에서 저장합니다.',
				helpInline: true
			}).$element : null,
			new OO.ui.FieldLayout(koInput, { label: koLabel, align: 'top' }).$element,
			titleStatus,
			new OO.ui.FieldLayout(requestInput, { label: '추가 요청', align: 'top' }).$element,
			new OO.ui.FieldLayout(removeMissingInput, {
				label: '한국어 위키백과에 없는 틀 제거',
				align: 'inline',
				help: '문장 속에 글을 표시하는 틀은 틀만 지우고 글은 남깁니다. 각주의 출처로 쓰인 틀은 지우지 않습니다.',
				helpInline: true
			}).$element,
			new OO.ui.FieldLayout(removeMediaInput, {
				label: '한국어 위키백과에 없는 미디어 제거',
				align: 'inline',
				help: '한국어 위키백과와 위키미디어 공용에 모두 없는 그림·소리·동영상을 지웁니다.',
				helpInline: true
			}).$element,
			new OO.ui.FieldLayout(matchParamsInput, {
				label: '정보상자 파라미터를 한국어 위키백과에 맞추기',
				align: 'inline',
				help: '한국어 틀에 없는 파라미터는 AI가 찾은 같은 뜻의 이름으로 바꾸고, 알맞은 이름이 없으면 값과 함께 지웁니다.',
				helpInline: true
			}).$element,
			fillRefsInput ? new OO.ui.FieldLayout(fillRefsInput, {
				label: '빠진 각주 채우기 (' + section.missingRefs + '개)',
				align: 'inline',
				help: '다른 섹션에 정의된 각주를 가져옵니다. 섹션들을 합칠 때는 끄세요.',
				helpInline: true
			}).$element : null,
			fastInput ? new OO.ui.FieldLayout(fastInput, { label: '고속 번역: 레거시 모델 사용 (권장하지 않음)', align: 'inline' }).$element : null,
			$('<p>').addClass('wv2-dialog-help').text('⚡ 번역 결과는 반드시 직접 확인해 주세요. 하루 사용량 제한이 있습니다.')
		);
		const win = WV.dialog.manager.openWindow(WV.dialog.messageDialog, {
			title: '번역',
			message: $content,
			size: 'medium',
			actions: [
				{ action: 'cancel', label: '취소', flags: 'safe' },
				{ action: 'accept', label: '번역 시작', flags: ['primary', 'progressive'] }
			]
		});
		const data = await Promise.resolve(win.closed);
		if (!data || data.action !== 'accept') return null;
		if (fastInput && fastInput.isSelected()) return { koTitle: '', request: '', removeMissing: false, removeMedia: false, matchParams: false, fillRefs: false, supplement: false, fast: true };
		return {
			koTitle: koInput.getValue().trim(),
			request: requestInput.getValue().trim(),
			removeMissing: removeMissingInput.isSelected(),
			removeMedia: removeMediaInput.isSelected(),
			matchParams: matchParamsInput.isSelected(),
			fillRefs: !!(fillRefsInput && fillRefsInput.isSelected()),
			supplement: supplementing(),
			fast: false
		};
	},

	/**
	 * v1's legacy machine translation (POST /api/fast-translate, Google on the server):
	 * plain text or HTML in, Korean text out. source: its language code (guessed if left out).
	 * No WikiVault login: the session token is left out, because the server answers 401 to
	 * an expired one even here.
	 */
	async fastTranslate(prompt, signal, source) {
		let res;
		try {
			res = await fetch(WV.CONST.MAIN_URI + WV.CONST.API.FAST_TRANSLATE, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ username: mw.config.get('wgUserName'), prompt, source }),
				signal
			});
		} catch (e) {
			if (e && e.name === 'AbortError') throw e;
			throw new Error('WikiVault 서버에 연결하지 못했습니다.');
		}
		let data = {};
		try {
			data = await res.json();
		} catch (e) {
			data = {};
		}
		if (!res.ok || data.error) throw new Error(data.error || '서버 오류 (' + res.status + ')');
		return String(data.translatedText || '');
	},

	/** 제목 번역하기: the page title through the legacy model (v1's translateTitle) */
	async translateTitle(title) {
		return (await this.fastTranslate(title)).replace(/\s+/g, ' ').trim();
	},

	/**
	 * The page as HTML for the legacy model, as v1 sent it: the wiki's plain extract
	 * (prop=extracts), bold and headings turned into wikitext marks.
	 */
	async extractHtml(wiki, title) {
		const res = await WV.wiki.call(WV.wiki.api(wiki).get({
			action: 'query', prop: 'extracts', titles: title, formatversion: 2
		}));
		const page = ((res.query && res.query.pages) || [])[0] || {};
		return String(page.extract || '')
			.replace(/<b>(.*?)<\/b>/mg, "'''$1'''")
			.replace(/<h2[^>]*>(.*?)<\/h2>/mg, '<h2>== $1 ==</h2>')
			.replace(/<h3[^>]*>(.*?)<\/h3>/mg, '<h3>=== $1 ===</h3>')
			.replace(/<h4[^>]*>(.*?)<\/h4>/mg, '<h4>==== $1 ====</h4>')
			.replace(/<h5[^>]*>(.*?)<\/h5>/mg, '<h5>===== $1 =====</h5>')
			.replace(/<li>/mg, '<li>*&nbsp;')
			.replace(/<p>/mg, '<p>\n');
	},

	reviewTemplate(wiki, title) {
		return '{{WikiVault 번역 검토 필요|번역된 원문=:' + this.langOf(wiki) + ':' + title + '}}';
	},

	/**
	 * What both kinds of translation do at the end: cleanup, the review template and then
	 * the Korean categories (whole pages that are not templates), then the editor.
	 */
	finisher(view, job) {
		const categories = job.section ? Promise.resolve([]) : this.koreanCategories(job.wiki, job.text).catch(() => []);
		const isTemplate = this.isTemplate(job.wiki, job.title).catch(() => /^template:/i.test(job.title));
		return async (state, message) => {
			view.meta.translation = { state };
			let text = view.text;
			if (state === 'done') {
				text = this.cleanup(text);
				if (!job.section && !await isTemplate) {
					text += '\n' + this.reviewTemplate(job.wiki, job.title) + '\n';
					text = this.appendCategories(text, await categories);
				}
			}
			await view.endStream(text, message);
		};
	},

	/**
	 * 고속 번역 (legacy model), v1's fast translation: the page's extract through
	 * /api/fast-translate in one answer (no stream), then the same finish as run().
	 */
	async runFast(view, job) {
		const controller = new AbortController();
		let stopped = false;
		view.onDispose = () => controller.abort();
		view.beginStream(job.label + ' 고속 번역 중… (레거시 모델: 끝나면 한꺼번에 채워집니다)', () => {
			stopped = true;
			controller.abort();
		});
		const finish = this.finisher(view, job);
		try {
			const html = await this.extractHtml(job.wiki, job.title);
			if (stopped) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
			if (!html.trim()) {
				await finish('failed', '고속 번역할 원문 내용(요약문)을 가져오지 못했습니다.');
				return;
			}
			const translated = await this.fastTranslate(html, controller.signal);
			view.appendStream(translated);
		} catch (e) {
			await finish('failed', stopped || (e && e.name === 'AbortError') ? '번역을 중지했습니다.'
				: '고속 번역에 실패했습니다: ' + ((e && e.message) || e));
			return;
		}
		await finish('done', '고속 번역(레거시 모델)을 마쳤습니다. 내용을 확인한 뒤 저장해 주세요. 저장할 때 원본 문서와 판이 편집 요약에 들어갑니다.');
		WV.notify(job.label + ' 고속 번역을 마쳤습니다.');
	},

	/**
	 * Streams the translation into an untitled tab.
	 * @param {Object} job { title, text (wikitext to translate), label (for messages), section: bool }
	 */
	async run(view, job, options) {
		const finish = this.finisher(view, job);
		const { state, message, cut } = await this.stream(view, this.payload(job, options), job.label + ' 번역 중… (서버가 답을 보내는 대로 채워집니다)');
		if (state !== 'done') {
			await finish(state, message);
			return;
		}
		await finish('done', cut
			? '번역이 출력 한도 등으로 중간에 끊겨 뒷부분이 빠졌습니다. 빠진 부분은 섹션별로 번역해 주세요.'
			: '번역을 마쳤습니다. 내용을 확인한 뒤 저장해 주세요. 저장할 때 원본 문서와 판이 편집 요약에 들어갑니다.');
		WV.notify(job.label + (cut ? ' 번역이 중간에 끊겼습니다.' : ' 번역을 마쳤습니다.'));
	},

	/** Body of POST /api/translate */
	payload(job, options) {
		const payload = {
			prompt: job.text,
			username: mw.config.get('wgUserName'),
			title: job.title,
			// The Wikipedia the page is from (the server reads its links and templates there)
			source_host: WV.CONST.WIKIS[job.wiki].host,
			// AI 설정 of 기본 설정 (shared with v1, 72-preferences.js)
			...WV.preferences.translationParams(),
			remove_missing_templates: options.removeMissing,
			remove_missing_media: options.removeMedia,
			match_infobox_params: options.matchParams,
			supplement: { enabled: false }
		};
		if (options.koTitle) payload.korean_title = options.koTitle;
		if (options.request) payload.translation_request = options.request;
		return payload;
	},

	/**
	 * Sends a translation request and streams the text of the answer into an untitled tab.
	 * The tab stays in its streaming state: the caller ends it (view.endStream).
	 * @returns {Promise<{state: 'done'|'stopped'|'failed', message: string, cut: boolean}>}
	 *   stopped: only a part came; cut: the model itself ended before it was finished
	 */
	async stream(view, payload, label) {
		const controller = new AbortController();
		let stopped = false;
		view.onDispose = () => controller.abort();
		view.beginStream(label, () => {
			stopped = true;
			controller.abort();
		});
		const ended = (state, message) => ({ state, message, cut: false });

		let res;
		try {
			res = await fetch(WV.CONST.MAIN_URI + WV.CONST.API.TRANSLATE, {
				method: 'POST',
				headers: WV.auth.headers({ 'Content-Type': 'application/json' }),
				body: JSON.stringify(payload),
				signal: controller.signal
			});
		} catch (e) {
			return ended('failed', stopped ? '번역을 중지했습니다.' : 'WikiVault 서버에 연결하지 못했습니다.');
		}
		if (!res.ok) {
			let info = '';
			try {
				info = (await res.json()).error || '';
			} catch (e) {
				info = '';
			}
			if (res.status === 401) WV.auth.handleUnauthorized();
			const reason = res.status === 401 ? 'WikiVault 로그인이 필요하거나 만료되었습니다.'
				: res.status === 429 ? '요청이 너무 많습니다. 진행 중인 번역이 끝난 뒤 다시 해 주세요.'
					: '서버 오류 (' + res.status + ')';
			return ended('failed', '번역하지 못했습니다: ' + reason + (info ? ' — ' + info : ''));
		}

		const reader = res.body.getReader();
		const decoder = new TextDecoder();
		const textRe = /"text"\s*:\s*"((?:\\.|[^"\\])*)"/g;
		let buffer = '';
		let raw = '';
		try {
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				const chunk = decoder.decode(value, { stream: true });
				raw += chunk;
				buffer += chunk;
				textRe.lastIndex = 0;
				let consumed = 0;
				let m;
				while ((m = textRe.exec(buffer)) !== null) {
					try {
						view.appendStream(JSON.parse('"' + m[1] + '"'));
					} catch (e) {
						console.warn('WikiVault v2: unreadable translation chunk', e);
					}
					consumed = textRe.lastIndex;
				}
				if (consumed) buffer = buffer.slice(consumed);
			}
		} catch (e) {
			return ended('stopped', stopped ? '번역을 중지했습니다. 받은 부분까지 남겨 두었습니다.' : '번역이 중간에 끊겼습니다. 받은 부분까지 남겨 두었습니다.');
		}
		if (/event: error/.test(raw)) return ended('stopped', '서버에서 번역이 중간에 실패했습니다. 받은 부분까지 남겨 두었습니다.');
		if (!/event: end/.test(raw)) return ended('stopped', '번역이 끝나지 않고 끊겼습니다. 받은 부분까지 남겨 두었습니다.');
		// Why the model ended: anything but STOP (MAX_TOKENS, SAFETY…) is before its end
		const reasons = [...raw.matchAll(/"finishReason"\s*:\s*"(\w+)"/g)].map((m) => m[1]);
		return { state: 'done', message: '', cut: reasons.some((r) => r !== 'STOP') };
	},

	// v1's cleanupTranslation: leftovers of the prompt, redundant links, and templates
	// that do not fit a new Korean page
	cleanup(text) {
		let out = text;
		['</Content>', '</Content 1>', '</Content 2>', '</content>', '</content 1>', '</content 2>'].forEach((word) => {
			out = out.split(word).join('');
		});
		out = out.replace(/\[\[([^|[\]]+)\|\1\]\]/ig, '[[$1]]');
		out = out.replace(/\{\{\s*웨이백 머신\s*\|/mg, '{{웹아카이브|')
			.replace(/(및|그리고)\/또는/mg, '및')
			.replace(/\{\{(DEFAULTSORT|기본정렬)\s*:\s*[^{}]*\}\}/img, '');
		out = out.replace(/(\|\s*)(archiveurl|archive-url)(\s*=\s*https:\/\/archive\.today\/[^}|]+)/img, '<!--$1$2$3-->');
		out = out.replace(/\{\{\s*([^|}]+?)\s+(출처|필요|문단)\|date=\s*([^}|]+?)(?:\|\s*[^}]*)*\s*\}\}/img, '');
		out = out.replace(/\{\{\s*(출처|어조|문서 등재 기준|1차 자료)\|date=\s*([^}|]+?)(?:\|\s*[^}]*)*\s*\}\}/img, '');
		return out;
	},

	/**
	 * Names of a namespace on a wiki, local name, canonical name and aliases
	 * (siteinfo, 22-wiki-api.js), e.g. frwiki 14 → ['Catégorie', 'Category'].
	 */
	async namespaceNames(wiki, id) {
		const query = await WV.wiki.siteinfo(wiki);
		const names = [];
		const add = (name) => {
			if (name && !names.includes(name)) names.push(name);
		};
		Object.values(query.namespaces || {}).forEach((ns) => {
			if (ns.id === id) {
				add(ns.name);
				add(ns.canonical);
			}
		});
		(query.namespacealiases || []).forEach((a) => {
			if (a.id === id) add(a.alias);
		});
		return names;
	},

	/** Regular expression source for any of these namespace names ('_' = ' ') */
	namespacePattern(names) {
		return '(?:' + names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ _]+/g, '[ _]+')).join('|') + ')';
	},

	/** Is this title in the template namespace of its wiki? (Template:, Vorlage:, Modèle:…) */
	async isTemplate(wiki, title) {
		const names = await this.namespaceNames(wiki, 10);
		if (!names.includes('Template')) names.push('Template');
		return new RegExp('^' + this.namespacePattern(names) + '\\s*:', 'i').test(title);
	},

	/** Korean names of the source page's categories (their interlanguage links) */
	async koreanCategories(wiki, text) {
		let nsNames;
		try {
			nsNames = await this.namespaceNames(wiki, 14);
		} catch (e) {
			nsNames = [];
		}
		if (!nsNames.includes('Category')) nsNames.push('Category');
		const re = new RegExp('\\[\\[\\s*(' + this.namespacePattern(nsNames) + ')\\s*:\\s*([^|\\]]+)', 'gi');
		const names = [...String(text).matchAll(re)].map((m) => m[1] + ':' + m[2].trim());
		if (!names.length) return [];
		const result = [];
		for (let i = 0; i < names.length; i += 50) {
			const res = await WV.wiki.call(WV.wiki.api(wiki).get({
				action: 'query', titles: names.slice(i, i + 50).join('|'), prop: 'langlinks', lllang: 'ko', redirects: 1, formatversion: 2
			}));
			(res.query.pages || []).forEach((p) => {
				if (p.langlinks && p.langlinks[0]) result.push(p.langlinks[0].title);
			});
		}
		return [...new Set(result)]; // several categories can have the same Korean one
	},

	appendCategories(text, categories) {
		const fresh = categories.filter((c) => !text.includes('[[' + c + ']]'));
		return fresh.length ? text + '\n' + fresh.map((c) => '[[' + c + ']]').join('\n') : text;
	}
};
