// Protecting a wiki page (design §7.2): the lock icon of its tab, or pp in the terminal.
//
// Only with the protect right on that wiki (intestactions=protect). Protection requests
// are not made inside the page, so there is a single choice: set the protection.
//   One row per restriction type the page has (edit / move, upload for files, create
//   for missing pages): level (the wiki's own levels, '' = 모두 허용) and expiry
//   (the wiki's MediaWiki:Protect-expiry-options, or typed: '2 weeks', a timestamp).
//   Cascading protection, when the edit level allows it (siteinfo cascadinglevels).
//   Reasons: the wiki's protect form presets (MediaWiki:Protect-dropdown), or typed.
// Lifting every level lifts the protection. Success: a message, and an open tab of
// the page is reloaded (its protection badge changes).

WV.protection = {
	TYPE_LABELS: { edit: '편집', move: '이동', create: '생성', upload: '파일 올리기' },
	LEVEL_LABELS: {
		'': '모두 허용',
		autoconfirmed: '자동 인증된 사용자만',
		extendedconfirmed: '확장 인증된 사용자만',
		templateeditor: '틀 편집자만',
		sysop: '관리자만'
	},
	INFINITE: ['infinite', 'indefinite', 'infinity', 'never'],

	/** From a page tab: messages instead of exceptions */
	async open(view) {
		try {
			const message = await this.run({ uri: view.uri, wiki: view.wiki, space: view.space });
			if (message) WV.notify(message);
		} catch (e) {
			console.warn('WikiVault v2: protection failed', view.uri, e);
			await WV.dialog.alert((e && e.message) || String(e), { title: '보호' });
		}
	},

	/**
	 * Loads the page's protection, asks, protects.
	 * @param {{uri: string, wiki: string, space: Object}} target
	 * @returns {Promise<string|null>} what was done, or null when cancelled
	 */
	async run(target) {
		const { uri, wiki, space } = target;
		let info;
		let reasons;
		try {
			[info, reasons] = await Promise.all([space.protectionInfo(uri), space.protectReasons(uri).catch(() => [])]);
		} catch (e) {
			throw new Error('보호 정보를 불러오지 못했습니다: ' + ((e && e.message) || e));
		}
		if (info.invalid) throw new Error('보호할 수 없는 제목입니다.');
		if (info.anon) throw new Error(wiki + '에 로그인하지 않았습니다. 보호는 로그인한 뒤에 해 주세요.');
		if (!info.canProtect) {
			throw new Error(wiki + '에서 이 문서를 보호할 권한이 없습니다. 보호가 필요하면 그 위키의 보호 요청 문서에 요청해 주세요.');
		}
		if (!info.types.length) throw new Error('이 문서에는 걸 수 있는 보호가 없습니다.');
		const choice = await this.dialog(wiki, info, reasons);
		if (!choice) return null;
		let result;
		try {
			result = await space.protect(uri, choice);
		} catch (e) {
			throw new Error('보호하지 못했습니다: ' + ((e && e.message) || e) + (e && e.code ? ' (' + e.code + ')' : ''));
		}
		const tab = WV.tabs.list.find((t) => t.uri === uri);
		if (tab && tab.view && typeof tab.view.refresh === 'function') tab.view.refresh();
		const set = info.types.filter((t) => choice.protections[t].level);
		const title = result.title || info.title;
		if (!set.length) return '[' + wiki + '] ' + title + ' 문서의 보호를 풀었습니다.';
		return '[' + wiki + '] ' + title + ' 문서를 보호했습니다: ' +
			set.map((t) => this.TYPE_LABELS[t] + ' ' + this.levelLabel(choice.protections[t].level) +
				' (' + this.expiryLabel(info, choice.protections[t].expiry) + ')').join(', ') +
			(choice.cascade ? ', 연쇄 보호' : '');
	},

	levelLabel(level) {
		return Object.prototype.hasOwnProperty.call(this.LEVEL_LABELS, level) ? this.LEVEL_LABELS[level] : level;
	},

	isInfinite(value) {
		return this.INFINITE.includes(String(value || '').trim().toLowerCase());
	},

	/** Expiry as the dialog shows it: a preset's label, 무기한, or the timestamp */
	expiryLabel(info, value) {
		const preset = info.expiries.find((e) => e.value === value) ||
			(this.isInfinite(value) ? info.expiries.find((e) => this.isInfinite(e.value)) : null);
		if (preset) return preset.label;
		return this.isInfinite(value) ? '무기한' : String(value);
	},

	/** What the user typed or picked -> the API's expiry */
	expiryValue(info, text) {
		const preset = info.expiries.find((e) => e.label === text);
		if (preset) return preset.value;
		return text === '무기한' || !text ? 'infinite' : text;
	},

	describeCurrent(info) {
		const parts = info.types.filter((t) => info.current[t]).map((t) =>
			this.TYPE_LABELS[t] + ' ' + this.levelLabel(info.current[t].level) + ' (' + this.expiryLabel(info, info.current[t].expiry) + ')');
		let text = parts.length ? '현재: ' + parts.join(', ') + (info.cascade ? ', 연쇄 보호' : '') : '현재 보호되어 있지 않습니다.';
		if (info.inherited.length) {
			text += ' 다른 문서의 연쇄 보호를 받고 있습니다: ' + [...new Set(info.inherited.map((p) => p.source))].join(', ');
		}
		return text;
	},

	/** @returns {Promise<Object|null>} { protections: { type: { level, expiry } }, reason, cascade } */
	async dialog(wiki, info, reasons) {
		const levels = info.levels.includes('') ? info.levels : [''].concat(info.levels);
		const expiryOptions = info.expiries.length
			? info.expiries.map((e) => ({ data: e.label, label: e.label }))
			: ['1 day', '1 week', '1 month', '무기한'].map((v) => ({ data: v, label: v }));
		const rows = {};
		const initial = {};
		const $rows = $('<div>').addClass('wv2-protect-rows');
		info.types.forEach((type) => {
			const cur = info.current[type];
			initial[type] = {
				level: cur ? cur.level : '',
				expiry: cur ? this.expiryLabel(info, cur.expiry) : this.expiryLabel(info, 'infinite')
			};
			const levelInput = new OO.ui.DropdownInputWidget({
				options: levels.map((l) => ({ data: l, label: this.levelLabel(l) })),
				value: initial[type].level
			});
			const expiryInput = new OO.ui.ComboBoxInputWidget({
				value: initial[type].expiry,
				options: expiryOptions,
				placeholder: '기한 (예: 1 week, 무기한)'
			});
			expiryInput.getMenu().$element.css('z-index', 1);
			rows[type] = { levelInput, expiryInput };
			$rows.append(new OO.ui.FieldLayout(new OO.ui.Widget({
				content: [new OO.ui.HorizontalLayout({ items: [levelInput, expiryInput] })]
			}), { label: this.TYPE_LABELS[type] || type, align: 'top' }).$element);
		});

		const canCascade = () => info.exists && rows.edit && info.cascadingLevels.includes(rows.edit.levelInput.getValue());
		const cascadeCheck = new OO.ui.CheckboxInputWidget({ selected: info.cascade });
		const cascadeField = new OO.ui.FieldLayout(cascadeCheck, {
			label: '연쇄 보호 (이 문서에 끼워 넣은 문서도 보호)',
			align: 'inline'
		});
		const update = () => {
			info.types.forEach((type) => rows[type].expiryInput.setDisabled(!rows[type].levelInput.getValue()));
			cascadeField.toggle(!!canCascade());
		};
		// Moving usually follows editing (as on the wiki's own form): a move level that
		// matched the edit level keeps matching it
		if (rows.edit && rows.move) {
			let lastEdit = rows.edit.levelInput.getValue();
			rows.edit.levelInput.on('change', (value) => {
				if (rows.move.levelInput.getValue() === lastEdit) rows.move.levelInput.setValue(value);
				lastEdit = value;
			});
			rows.edit.expiryInput.on('change', (value) => {
				if (rows.move.levelInput.getValue() === rows.edit.levelInput.getValue()) rows.move.expiryInput.setValue(value);
			});
		}
		info.types.forEach((type) => rows[type].levelInput.on('change', update));
		update();

		const reasonInput = new OO.ui.ComboBoxInputWidget({
			placeholder: '목록에서 고르거나 직접 입력',
			options: reasons.map((r) => ({ data: r.label, label: r.label })),
			menu: { filterFromInput: true }
		});
		reasonInput.getMenu().$element.css('z-index', 1);

		const $content = $('<div>').addClass('wv2-save-dialog').append(
			$('<p>').text('[' + wiki + '] ' + info.title + (info.exists ? '' : ' (없는 문서: 생성 보호)')),
			$('<p>').addClass('wv2-dialog-help').text(this.describeCurrent(info)),
			$rows,
			cascadeField.$element,
			new OO.ui.FieldLayout(reasonInput, { label: '사유', align: 'top' }).$element,
			$('<p>').addClass('wv2-dialog-help').text('모든 항목을 "모두 허용"으로 두면 보호가 풀립니다.')
		);
		for (;;) {
			const win = WV.dialog.manager.openWindow(WV.dialog.messageDialog, {
				title: '문서 보호',
				message: $content,
				size: 'medium',
				actions: [
					{ action: 'cancel', label: '취소', flags: 'safe' },
					{ action: 'accept', label: '보호', flags: ['primary', 'progressive'] }
				]
			});
			const data = await Promise.resolve(win.closed);
			if (!data || data.action !== 'accept') return null;
			const protections = {};
			let changed = false;
			info.types.forEach((type) => {
				const level = rows[type].levelInput.getValue();
				const expiryText = rows[type].expiryInput.getValue().trim();
				protections[type] = { level, expiry: this.expiryValue(info, expiryText) };
				if (level !== initial[type].level || (level && expiryText !== initial[type].expiry)) changed = true;
			});
			const cascade = !!canCascade() && cascadeCheck.isSelected();
			if (cascade !== info.cascade && (cascade || info.types.some((t) => protections[t].level))) changed = true;
			if (!changed) {
				await WV.dialog.alert('바뀐 보호 설정이 없습니다.', { title: '문서 보호' });
				continue;
			}
			const text = reasonInput.getValue().trim();
			const preset = reasons.find((r) => r.label === text);
			return { protections, reason: preset ? preset.reason : text, cascade };
		}
	}
};
