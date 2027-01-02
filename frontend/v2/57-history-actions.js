// What can be done with revisions in the 역사 tab (57-history.js): undo and rollback, thanks,
// change tags, hiding parts of revisions, the IP addresses of temporary accounts.
// The wiki decides in the end: what the buttons offer goes by the user's rights there, and
// every refusal of the API is shown as it is.

WV.historyActions = {
	TAGS_TTL_MS: 24 * 60 * 60 * 1000,
	BATCH: 50, // revisions in one request
	THANKED_MAX: 100, // revisions remembered as thanked for, as many as the wiki does

	ERRORS: {
		undofailure: '그 뒤의 편집과 겹쳐서 취소할 수 없습니다. 문서를 직접 고쳐 주세요.',
		onlyauthor: '다른 사용자가 편집한 판이 없어 되돌릴 수 없습니다.',
		alreadyrolled: '그사이 다른 편집이 있었거나 이미 되돌려졌습니다. 새로 고친 뒤 확인해 주세요.',
		protectedpage: '보호된 문서라 편집할 수 없습니다.',
		permissiondenied: '이 작업을 할 권한이 없습니다.',
		blocked: '차단되어 있어 이 작업을 할 수 없습니다.',
		ratelimited: '짧은 시간에 너무 많이 요청했습니다. 잠시 뒤에 다시 해 주세요.',
		revdeleted: '숨겨진 판이라 감사를 표할 수 없습니다.',
		invalidrecipient: '감사를 받을 수 없는 사용자입니다.',
		assertuserfailed: '로그인이 풀렸습니다. 다시 로그인한 뒤 해 주세요.'
	},

	explain(e) {
		return this.ERRORS[e && e.code] || ((e && e.message) || e) + (e && e.code ? ' (' + e.code + ')' : '');
	},

	failed(title, e) {
		console.warn('WikiVault v2: ' + title + ' failed', e);
		return WV.dialog.alert(this.explain(e), { title: title + ' 실패' });
	},

	/** A request that changes something; never as an IP when the list was loaded logged in */
	post(view, token, params) {
		return WV.wiki.call(WV.wiki.api(view.wiki).postWithToken(token, Object.assign({
			formatversion: 2
		}, view.anon ? null : { assert: 'user' }, params)));
	},

	/** The message dialog with more than a text in it. @returns {Promise<boolean>} */
	async ask(title, okLabel, $content, { size = 'medium', destructive = false, focus } = {}) {
		const dialog = WV.dialog.messageDialog;
		const win = WV.dialog.manager.openWindow(dialog, {
			title,
			message: $content,
			size,
			actions: [
				{ action: 'cancel', label: '닫기', flags: 'safe' },
				{ action: 'accept', label: okLabel, flags: ['primary', destructive ? 'destructive' : 'progressive'] }
			]
		});
		if (focus) {
			focus.on('enter', () => dialog.executeAction('accept'));
			Promise.resolve(win.opened).then(() => focus.focus());
		}
		const data = await Promise.resolve(win.closed);
		return !!data && data.action === 'accept';
	},

	help(text) {
		return $('<p>').addClass('wv2-dialog-help').text(text);
	},

	// --- 편집 취소, 일괄 되돌리기 ---

	/** The wiki's own summary for an undo, in its language ('' when it cannot be had) */
	async undoSummary(view, range) {
		const lang = WV.CONST.WIKIS[view.wiki].lang;
		if (range.count > 1) return WV.historyText.rangeSummary(range, lang === 'ko');
		if (!range.newest.user) return '';
		try {
			const res = await WV.wiki.call(WV.wiki.api(view.wiki).get({
				action: 'query', meta: 'allmessages', ammessages: 'undo-summary',
				amargs: range.to + '|' + range.newest.user, amlang: lang, formatversion: 2
			}));
			const message = res.query.allmessages[0];
			return message.missing ? '' : message.content;
		} catch (e) {
			return ''; // the wiki writes it itself when there is none
		}
	},

	/** Undoes revisions that follow each other, after showing what that changes */
	async undo(view, revs) {
		const range = WV.historyText.undoRange(revs);
		if (!range) return;
		const [summary, diff] = await Promise.all([
			this.undoSummary(view, range),
			WV.revisionDiff.load(view.wiki, { fromrev: range.to, torev: range.from }).then((d) => d.element, (e) => WV.revisionDiff.error(e))
		]);
		const input = new OO.ui.TextInputWidget({ value: summary, maxLength: 500 });
		const $content = $('<div>').addClass('wv2-save-dialog').append(
			$('<p>').text('"' + view.title + '" 문서에서 ' + (range.count > 1
				? '이어진 편집 ' + range.count + '개를 취소합니다.'
				: (range.newest.user || '숨겨진 사용자') + '의 편집을 취소합니다.') + ' 저장하면 바로 공개됩니다.'),
			view.anon ? $('<p>').addClass('wv2-save-dialog-warning').text('로그인하지 않았습니다. 임시 계정이나 IP 주소로 저장됩니다.') : '',
			range.to !== view.latestId ? this.help('그 뒤에 한 편집은 그대로 남습니다.') : '',
			$('<div>').addClass('wv2-hist-preview').append(diff),
			new OO.ui.FieldLayout(input, { label: '편집 요약', align: 'top', help: '왜 취소하는지 덧붙이면 좋습니다.', helpInline: true }).$element
		);
		if (!await this.ask('편집 취소', '편집 취소하고 저장', $content, { size: 'larger', focus: input })) return;
		try {
			const res = await this.post(view, 'csrf', {
				action: 'edit', title: view.title, undo: range.to, undoafter: range.from, summary: input.getValue().trim(), nocreate: 1
			});
			const edit = res.edit || {};
			if (edit.result !== 'Success') {
				throw new Error(edit.captcha ? '보안 문자(CAPTCHA)를 입력해야 합니다. 위키백과에서 직접 취소해 주세요.' : '위키가 편집을 받아들이지 않았습니다.');
			}
			WV.notify(edit.nochange ? '이미 취소되어 있어 바뀐 것이 없습니다.' : '편집을 취소했습니다.', { type: 'success' });
			view.edited();
		} catch (e) {
			await this.failed('편집 취소', e);
		}
	},

	/** All edits in a row of the last editor */
	async rollback(view, rev) {
		const input = new OO.ui.TextInputWidget({ placeholder: '비워 두면 위키의 기본 요약을 씁니다', maxLength: 500 });
		const $content = $('<div>').addClass('wv2-save-dialog').append(
			$('<p>').text('"' + view.title + '" 문서에서 ' + rev.user + '의 잇따른 편집을 모두 되돌려 그 앞 사용자의 마지막 판으로 바꿉니다. 바로 공개됩니다.'),
			new OO.ui.FieldLayout(input, { label: '편집 요약', align: 'top' }).$element
		);
		if (!await this.ask('일괄 되돌리기', '일괄 되돌리기', $content, { focus: input })) return;
		try {
			await this.post(view, 'rollback', {
				action: 'rollback', title: view.title, user: rev.user, summary: input.getValue().trim() || undefined
			});
			WV.notify(rev.user + '의 편집을 되돌렸습니다.', { type: 'success' });
			view.edited();
		} catch (e) {
			await this.failed('일괄 되돌리기', e);
		}
	},

	// --- 감사 표현 (the Thanks extension) ---

	/**
	 * Revisions the user has thanked for. The wiki tells nobody which ones those were; its
	 * own pages keep them in this cookie, so on kowiki both show the same.
	 * @returns {string[]} revision IDs
	 */
	thanked(wiki) {
		if (!WV.wiki.isHome(wiki)) return WV.storage.get('wikivault2_thanked_' + wiki, []);
		return decodeURIComponent(mw.cookie.get('thanks-thanked') || '').split(',').filter(Boolean);
	},

	hasThanked(wiki, revid) {
		return this.thanked(wiki).includes(String(revid));
	},

	rememberThanked(wiki, revid) {
		const ids = this.thanked(wiki).concat(String(revid)).slice(-this.THANKED_MAX);
		if (WV.wiki.isHome(wiki)) mw.cookie.set('thanks-thanked', encodeURIComponent(ids.join(',')));
		else WV.storage.set('wikivault2_thanked_' + wiki, ids);
	},

	/** Asks first, as the wiki does: thanks are public and cannot be taken back */
	async thank(view, rev) {
		if (!await WV.dialog.confirm(rev.user + '의 편집에 감사를 표합니다. 상대에게 알림이 가고, 누가 누구에게 감사했는지 공개 기록에 남습니다. 보낸 뒤에는 취소할 수 없습니다.',
			{ title: '감사 표현', okLabel: '감사 표현' })) return;
		try {
			// (the wiki takes a second one for the same revision without sending it again)
			await this.post(view, 'csrf', { action: 'thank', rev: rev.revid, source: 'history' });
		} catch (e) {
			await this.failed('감사 표현', e);
			return;
		}
		this.rememberThanked(view.wiki, rev.revid);
		WV.notify(rev.user + '의 편집에 감사를 표했습니다.', { type: 'success' });
		view.redrawRevision(rev.revid);
	},

	// --- Change tags ---

	/**
	 * The change tags of a wiki, kept for a day.
	 * @returns {Promise<Object>} name -> { text ('' for tags kept out of sight), manual, software, active }
	 */
	async tags(wiki) {
		const key = 'wikivault2_change_tags_' + wiki;
		const cached = WV.storage.get(key, null);
		if (cached && cached.tags && Date.now() - cached.time < this.TAGS_TTL_MS) return cached.tags;
		const tags = {};
		let next = {};
		for (let i = 0; next && i < 10; i++) {
			const res = await WV.wiki.call(WV.wiki.api(wiki).get(Object.assign({
				action: 'query', list: 'tags', tgprop: 'displayname|source|active', tglimit: 'max', formatversion: 2
			}, next)));
			((res.query && res.query.tags) || []).forEach((t) => {
				const source = t.source || [];
				tags[t.name] = {
					text: this.plainText(t.displayname),
					manual: source.includes('manual'),
					software: source.includes('software') || source.includes('extension'),
					active: !!t.active
				};
			});
			next = res.continue || null;
		}
		WV.storage.set(key, { time: Date.now(), tags });
		return tags;
	},

	/** The text of HTML from the wiki; nothing in it is loaded or run */
	plainText(html) {
		return html ? new DOMParser().parseFromString(String(html), 'text/html').body.textContent.trim() : '';
	},

	/** Sends revisions in parts. @returns {Promise<Object[]>} the answers */
	async inBatches(revs, send) {
		const answers = [];
		for (let i = 0; i < revs.length; i += this.BATCH) {
			answers.push(await send(revs.slice(i, i + this.BATCH).map((r) => r.revid)));
		}
		return answers;
	},

	async editTags(view, revs) {
		let tags;
		try {
			tags = await this.tags(view.wiki);
		} catch (e) {
			await this.failed('태그 편집', e);
			return;
		}
		const choices = WV.historyText.tagChoices(revs, tags);
		if (!choices.add.length && !choices.remove.length) {
			await WV.dialog.alert('선택한 판에 직접 붙이거나 뗄 수 있는 태그가 없습니다. 소프트웨어가 붙인 태그는 바꿀 수 없습니다.', { title: '태그 편집' });
			return;
		}
		const boxes = (names) => names.map((name) => ({ name, box: new OO.ui.CheckboxInputWidget() }));
		const add = boxes(choices.add);
		const remove = boxes(choices.remove);
		const group = (label, list) => (list.length ? [$('<p>').append($('<strong>').text(label))].concat(list.map(({ name, box }) =>
			new OO.ui.FieldLayout(box, { label: tags[name].text && tags[name].text !== name ? tags[name].text + ' (' + name + ')' : name, align: 'inline' }).$element)) : []);
		const reason = new OO.ui.TextInputWidget({ maxLength: 500 });
		const $content = $('<div>').addClass('wv2-save-dialog').append(
			$('<p>').text('선택한 판 ' + revs.length + '개의 태그를 바꿉니다. 바꾼 내용은 태그 기록에 남습니다.'),
			...group('붙이기', add), ...group('떼기', remove),
			new OO.ui.FieldLayout(reason, { label: '이유', align: 'top' }).$element
		);
		if (!await this.ask('태그 편집', '적용', $content)) return;
		const picked = (list) => list.filter(({ box }) => box.isSelected()).map(({ name }) => name);
		const change = { add: picked(add).join('|') || undefined, remove: picked(remove).join('|') || undefined };
		if (!change.add && !change.remove) return;
		try {
			const answers = await this.inBatches(revs, (ids) => this.post(view, 'csrf', Object.assign({
				action: 'tag', revid: ids.join('|'), reason: reason.getValue().trim()
			}, change)));
			const bad = answers.flatMap((a) => a.tag || []).filter((r) => r.status !== 'success');
			if (bad.length) await WV.dialog.alert('판 ' + bad.length + '개의 태그는 바꾸지 못했습니다: ' + bad.map((r) => r.revid).join(', '), { title: '태그 편집' });
			else WV.notify('태그를 바꿨습니다.', { type: 'success' });
		} catch (e) {
			await this.failed('태그 편집', e);
		}
		await this.redraw(view, revs);
	},

	/** Also after an error: a part may have been done */
	redraw(view, revs) {
		return view.refreshRevisions(revs.map((r) => r.revid)).catch((e) => {
			console.warn('WikiVault v2: revisions not refreshed', e);
			WV.notify('바뀐 판을 다시 불러오지 못했습니다. 새로 고침을 눌러 주세요.');
		});
	},

	// --- 보이기/숨기기 (RevisionDelete) ---

	PARTS: [['content', '판의 내용', 'texthidden'], ['comment', '편집 요약', 'commenthidden'], ['user', '사용자 이름', 'userhidden']],

	async setVisibility(view, revs) {
		const reasons = await WV.spaces.wiki(view.wiki)
			.reasonPresets(WV.uri.wiki(view.wiki, view.title), 'Revdelete-reason-dropdown').catch(() => []);
		const inputs = {};
		const $parts = this.PARTS.map(([part, label, flag]) => {
			inputs[part] = new OO.ui.DropdownInputWidget({
				options: [{ data: '', label: '그대로 두기' }, { data: 'hide', label: '숨기기' }, { data: 'show', label: '보이기' }]
			});
			const hidden = revs.filter((r) => r[flag]).length;
			return new OO.ui.FieldLayout(inputs[part], {
				label: label + (hidden ? ' (지금 ' + hidden + '개 숨김)' : ''), align: 'top'
			}).$element;
		});
		const reason = new OO.ui.ComboBoxInputWidget({
			placeholder: '목록에서 고르거나 직접 입력',
			options: reasons.map((r) => ({ data: r.label, label: r.label })),
			menu: { filterFromInput: true }
		});
		reason.getMenu().$element.css('z-index', 1);
		const $content = $('<div>').addClass('wv2-save-dialog').append(
			$('<p>').text('"' + view.title + '" 문서의 선택한 판 ' + revs.length + '개에 적용합니다. 숨긴 것은 관리자만 볼 수 있고, 삭제 기록에 남습니다.'),
			...$parts,
			new OO.ui.FieldLayout(reason, { label: '이유', align: 'top' }).$element
		);
		let choice;
		for (;;) { // the same dialog again until it can be sent
			if (!await this.ask('보이기/숨기기', '적용', $content, { destructive: true })) return;
			choice = { hide: [], show: [] };
			this.PARTS.forEach(([part]) => {
				const value = inputs[part].getValue();
				if (value) choice[value].push(part);
			});
			const problem = !choice.hide.length && !choice.show.length ? '숨기거나 보일 것을 골라 주세요.'
				: choice.hide.includes('content') && revs.some((r) => r.revid === view.latestId) ? '최신 판의 내용은 숨길 수 없습니다. 먼저 편집을 취소하거나 최신 판의 선택을 해제해 주세요.'
					: null;
			if (!problem) break;
			await WV.dialog.alert(problem, { title: '보이기/숨기기' });
		}
		const text = reason.getValue().trim();
		const preset = reasons.find((r) => r.label === text);
		try {
			const answers = await this.inBatches(revs, (ids) => this.post(view, 'csrf', {
				action: 'revisiondelete', type: 'revision', target: view.title, ids: ids.join('|'),
				hide: choice.hide.join('|') || undefined, show: choice.show.join('|') || undefined,
				reason: preset ? preset.reason : text
			}));
			const items = answers.flatMap((a) => (a.revisiondelete && a.revisiondelete.items) || []);
			const bad = items.filter((i) => i.status !== 'Success');
			if (bad.length) await WV.dialog.alert('판 ' + bad.length + '개는 바꾸지 못했습니다: ' + bad.map((i) => i.id).join(', '), { title: '보이기/숨기기' });
			else if (answers.some((a) => !a.revisiondelete || a.revisiondelete.status !== 'Success')) throw new Error('위키가 요청을 받아들이지 않았습니다.');
			else WV.notify('판의 표시를 바꿨습니다.', { type: 'success' });
		} catch (e) {
			await this.failed('보이기/숨기기', e);
		}
		await this.redraw(view, revs);
	},

	// --- IP 표시 (CheckUser's temporary accounts) ---

	canSeeIps(view) {
		return view.can('checkuser-temporary-account') || view.can('checkuser-temporary-account-no-preference');
	},

	/**
	 * Asks the wiki for the IP addresses of these edits, as its own IP 표시 does. Only on
	 * a click: the wiki may log who looked. They are kept in the open tab only.
	 */
	async revealIps(view, revs) {
		if (!revs.length) return;
		const path = '/checkuser/v0/batch-temporaryaccount';
		const api = WV.wiki.api(view.wiki);
		const rest = WV.wiki.isHome(view.wiki) ? new mw.Rest() : new mw.ForeignRest('https://' + WV.wiki.host(view.wiki) + '/w/rest.php', api);
		const send = async () => {
			const token = await WV.wiki.call(api.getToken('csrf'));
			return WV.wiki.call(rest.post(path, { token, users: WV.historyText.ipRequest(revs) }));
		};
		const answerOf = (e) => (e && e.result && e.result.xhr && e.result.xhr.responseJSON) || {};
		try {
			let answer;
			try {
				answer = await send();
			} catch (e) {
				if (answerOf(e).errorKey !== 'rest-badtoken') throw e;
				api.badToken('csrf'); // too old: once more with a new one
				answer = await send();
			}
			view.showIps(WV.historyText.ipAnswer(revs, answer));
		} catch (e) {
			console.warn('WikiVault v2: IP addresses not shown', e);
			const texts = answerOf(e).messageTranslations || {};
			await WV.dialog.alert((texts.ko || texts.en || this.explain(e)) +
				' 권한이 있는데도 보이지 않으면 위키백과의 환경 설정에서 임시 계정 IP 열람에 동의했는지 확인해 주세요.', { title: 'IP 표시' });
		}
	}
};
