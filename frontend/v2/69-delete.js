// Deleting a wiki page from its tab (design §7.2: the trash icon).
//
// Two choices in one dialog:
//   바로 삭제        only with the delete right on that wiki (intestactions=delete).
//                   Reasons: the wiki's own delete form presets
//                   (MediaWiki:Deletereason-dropdown, expanded for the page), or typed.
//                   Success: a message, and the tab closes.
//   빠른 삭제 요청    tags the page (WV.CONST.WIKIS[wiki].speedy): kowiki
//                   {{풀기:삭제 신청|G7}}, enwiki {{db-g7}} and a notice to the page's
//                   creator. Reasons: the criteria of the same presets, or typed. Not
//                   offered when a request is already on the page (prop=templates).
//                   Success: the tab is reloaded. Only on wikis with a speedy setup
//                   (kowiki, enwiki); elsewhere only 바로 삭제.
// Protection: 69-protect.js.

WV.deletion = {
	async open(view) {
		const space = view.space;
		const wiki = view.wiki;
		let info;
		let reasons;
		try {
			[info, reasons] = await Promise.all([space.deletionInfo(view.uri), space.deleteReasons(view.uri).catch(() => [])]);
		} catch (e) {
			await WV.dialog.alert('삭제 정보를 불러오지 못했습니다: ' + ((e && e.message) || e), { title: '삭제' });
			return;
		}
		if (!info.exists) {
			await WV.dialog.alert('없는 문서입니다.', { title: '삭제' });
			return;
		}
		if (info.anon) {
			await WV.dialog.alert(wiki + '에 로그인하지 않았습니다. 삭제나 삭제 신청은 로그인한 뒤에 해 주세요.', { title: '삭제' });
			return;
		}
		const canRequest = info.canRequestSpeedy && info.canEdit && !info.tagged;
		if (!info.canDelete && !canRequest) {
			await WV.dialog.alert(!info.canRequestSpeedy
				? wiki + '에서는 빠른 삭제 요청을 지원하지 않습니다. 이 위키에서 삭제 권한이 있을 때만 삭제할 수 있습니다.'
				: info.tagged
				? '이미 빠른 삭제가 신청된 문서이고, ' + wiki + '에서 이 문서를 삭제할 권한이 없습니다.'
				: wiki + '에서 이 문서를 삭제하거나 편집할 권한이 없습니다.', { title: '삭제' });
			return;
		}
		const choice = await this.dialog(view, info, reasons);
		if (!choice) return;
		try {
			if (choice.mode === 'delete') await this.deleteNow(view, info, choice);
			else await this.request(view, info, choice);
		} catch (e) {
			console.warn('WikiVault v2: deletion failed', view.uri, e);
			await WV.dialog.alert((choice.mode === 'delete' ? '삭제하지 못했습니다: ' : '삭제 신청을 하지 못했습니다: ') +
				((e && e.message) || e) + (e && e.code ? ' (' + e.code + ')' : ''), { title: '삭제' });
		}
	},

	/** @returns {Promise<Object|null>} { mode: 'delete'|'request', reason, label, code, detail, deletetalk, notify } */
	async dialog(view, info, reasons) {
		const wiki = view.wiki;
		const speedy = WV.CONST.WIKIS[wiki].speedy || { notify: false };
		const modes = [];
		if (info.canDelete) modes.push({ data: 'delete', label: '바로 삭제' });
		if (info.canRequestSpeedy && info.canEdit && !info.tagged) modes.push({ data: 'request', label: '빠른 삭제 요청 (문서 맨 위에 삭제 신청 틀을 붙입니다)' });
		const modeInput = new OO.ui.RadioSelectInputWidget({ options: modes, value: modes[0].data });
		const reasonInput = new OO.ui.ComboBoxInputWidget({ placeholder: '목록에서 고르거나 직접 입력', menu: { filterFromInput: true } });
		reasonInput.getMenu().$element.css('z-index', 1);
		const detailInput = new OO.ui.TextInputWidget({ placeholder: '선택: 자세한 설명 (|상세=)' });
		const talkCheck = new OO.ui.CheckboxInputWidget({ selected: false });
		const creatorIsMe = !info.creator || info.creator === info.me;
		const notifyCheck = new OO.ui.CheckboxInputWidget({ selected: !creatorIsMe });

		const detailField = new OO.ui.FieldLayout(detailInput, { label: '상세', align: 'top' });
		const talkField = new OO.ui.FieldLayout(talkCheck, { label: '토론 문서(' + info.talk + ')도 삭제', align: 'inline' });
		const notifyField = new OO.ui.FieldLayout(notifyCheck, {
			label: '문서 작성자(' + (info.creator || '?') + ')에게 알림' + (creatorIsMe ? ' (내가 만든 문서)' : ''),
			align: 'inline'
		});
		const noteEl = $('<p>').addClass('wv2-dialog-help');

		const itemsFor = (mode) => (mode === 'delete' ? reasons : reasons.filter((r) => r.code));
		const update = () => {
			const mode = modeInput.getValue();
			reasonInput.setOptions(itemsFor(mode).map((r) => ({ data: r.label, label: r.label })));
			detailField.toggle(mode === 'request' && !speedy.notify);
			talkField.toggle(mode === 'delete' && !!info.talk);
			notifyField.toggle(mode === 'request' && speedy.notify);
			noteEl.text(mode === 'delete'
				? '삭제하면 문서와 모든 판이 바로 지워집니다. (관리자는 되살릴 수 있습니다.)'
				: '틀을 붙이는 편집이 바로 공개되고, 관리자가 검토해 삭제합니다.');
		};
		modeInput.on('change', update);
		update();

		const $content = $('<div>').addClass('wv2-save-dialog').append(
			$('<p>').text('[' + wiki + '] ' + info.title + (info.redirect ? ' (넘겨주기 문서)' : '')),
			info.tagged ? $('<p>').addClass('wv2-dialog-help').text('이미 빠른 삭제가 신청되어 있어 빠른 삭제 요청은 하지 않습니다.') : null,
			new OO.ui.FieldLayout(modeInput, { label: '방법', align: 'top' }).$element,
			new OO.ui.FieldLayout(reasonInput, { label: '사유', align: 'top' }).$element,
			detailField.$element,
			talkField.$element,
			notifyField.$element,
			noteEl
		);
		for (;;) {
			const win = WV.dialog.manager.openWindow(WV.dialog.messageDialog, {
				title: '문서 삭제',
				message: $content,
				size: 'medium',
				actions: [
					{ action: 'cancel', label: '취소', flags: 'safe' },
					{ action: 'accept', label: '실행', flags: ['primary', 'destructive'] }
				]
			});
			const data = await Promise.resolve(win.closed);
			if (!data || data.action !== 'accept') return null;
			const mode = modeInput.getValue();
			const text = reasonInput.getValue().trim();
			const preset = itemsFor(mode).find((r) => r.label === text) || null;
			if (mode === 'request' && !text) {
				await WV.dialog.alert('빠른 삭제 기준을 고르거나 사유를 입력해 주세요.', { title: '문서 삭제' });
				continue;
			}
			return {
				mode,
				reason: preset ? preset.reason : text,
				label: text,
				code: preset ? preset.code : null,
				detail: detailInput.getValue().trim(),
				deletetalk: mode === 'delete' && !!info.talk && talkCheck.isSelected(),
				notify: mode === 'request' && speedy.notify && notifyCheck.isSelected() && !!info.creator
			};
		}
	},

	async deleteNow(view, info, choice) {
		const result = await view.space.remove(view.uri, { reason: choice.reason, deletetalk: choice.deletetalk });
		WV.notify('[' + view.wiki + '] ' + (result.title || info.title) + ' 문서를 삭제했습니다.' + (choice.deletetalk ? ' (토론 문서 포함)' : ''));
		const tab = WV.tabs.list.find((t) => t.view === view);
		if (tab) {
			WV.tabs.setDirty(tab.id, false); // the page is gone: nothing left to save there
			await WV.tabs.close(tab.id);
		} else if (view.onDeleted) await view.onDeleted(); // from the 역사 tab (57-history-page.js)
	},

	async request(view, info, choice) {
		const speedy = WV.CONST.WIKIS[view.wiki].speedy;
		const tag = choice.code ? speedy.tag(choice.code, choice.detail) : speedy.custom(choice.label, choice.detail);
		await view.space.requestDeletion(view.uri, tag, speedy.summary(choice.label));
		let notified = '';
		if (choice.notify) {
			notified = await this.notifyCreator(view, info, choice);
		}
		WV.notify('[' + view.wiki + '] ' + info.title + ' 문서에 빠른 삭제를 신청했습니다.' + notified);
		view.refresh();
	},

	// enwiki convention: {{subst:db-csd-notice-custom}} on the creator's talk page, when the
	// criterion has a notice template (db-<code>-notice)
	async notifyCreator(view, info, choice) {
		if (!choice.code) return ' (직접 쓴 사유라 작성자 알림은 하지 않았습니다.)';
		const code = choice.code.toLowerCase();
		const api = WV.wiki.api(view.wiki);
		const check = await WV.wiki.call(api.get({ action: 'query', titles: 'Template:Db-' + code + '-notice', formatversion: 2 }));
		if ((check.query.pages[0] || {}).missing) return ' (이 기준에는 알림 틀이 없어 작성자 알림은 하지 않았습니다.)';
		await view.space.appendTo('User talk:' + info.creator,
			'\n\n{{subst:db-csd-notice-custom|1=' + info.title + '|2=' + code + '}} ~~~~',
			'Notification: speedy deletion nomination of [[:' + info.title + ']]');
		return ' 작성자(' + info.creator + ')에게 알렸습니다.';
	}
};
