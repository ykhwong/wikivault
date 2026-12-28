// 특수:이동/문서 as a tab, on every wiki (56-special.js picks it). The wiki's own page may not
// be framed; that of other wikis cannot be fetched from here either, and kowiki's would send
// its form to a browser tab. So WikiVault draws the form and moves the page through the API
// with the user's own session on that wiki.
//
// What the form offers depends on the page and the user's rights there (WikiSpace.moveInfo):
// the talk page, the subpages, leaving no redirect. Reasons: the presets of the wiki's own
// form (MediaWiki:Movepage-reason-dropdown), typed, or both. Whether the new
// title is free is left to the wiki, which also allows moving over a redirect back.
// Links may fill it in, as on the wiki: ?wpOldTitle=, ?wpNewTitle=, ?wpReason=.
// After the move the page under its new title takes this tab's place.

WV.specialMove = {
	/**
	 * What a 특수:이동 address asks for, or null when it names no page (the wiki's own
	 * form asks for one then). parts: WV.special.split's.
	 * @returns {{title: string, newTitle: string, reason: string}|null}
	 */
	request(parts, fullTitle) {
		if (parts.real !== 'Movepage') return null;
		const clean = (text) => String(text || '').replace(/_/g, ' ').trim();
		const q = parts.query;
		const title = clean(q.get('wpOldTitle')) || WV.special.wholeSub(fullTitle) || clean(q.get('target'));
		if (!title) return null;
		return { title, newTitle: clean(q.get('wpNewTitle')) || title, reason: (q.get('wpReason') || '').trim() };
	},

	/** The summary of the move, as the wiki's own form puts it together: 'preset: typed' */
	reason(preset, typed) {
		return [preset, typed].map((s) => String(s || '').trim()).filter(Boolean).join(': ');
	},

	/** What is wrong with a new title, or null. The rest is for the wiki to judge. */
	problem(title, newTitle) {
		if (!newTitle) return '새 제목을 적어 주세요.';
		if (newTitle === title) return '새 제목이 지금 제목과 같습니다.';
		// '#' too: the API would leave out the rest and move the page to what is before it
		const bad = /[#<>[\]|{}]/.exec(newTitle);
		return bad ? '제목에 쓸 수 없는 문자가 있습니다: ' + bad[0] : null;
	},

	/**
	 * Did some subpage stay behind? result: the API's move result, where a subpage that
	 * failed has no 'to', and the list is { errors } when none could be moved.
	 */
	subpagesFailed(result) {
		return ['subpages', 'subpages-talk'].some((key) => {
			const list = result[key];
			return !!list && (!Array.isArray(list) || list.some((s) => !s.to));
		});
	},

	errorText(e, wiki) {
		const code = e && e.code;
		const place = WV.CONST.WIKIS[wiki].label;
		if (code === 'articleexists' || code === 'redirectexists') return '그 제목의 문서가 이미 있습니다. 다른 제목을 적어 주세요.';
		if (code === 'invalidtitle') return '올바르지 않은 제목입니다.';
		if (code === 'missingtitle') return '옮길 문서가 없습니다. 그사이 지워졌거나 옮겨졌을 수 있습니다.';
		if (code === 'assertuserfailed') return '로그인이 풀렸습니다. ' + place + '에 로그인되어 있는지 확인한 뒤 다시 해 주세요.';
		if (code === 'protectedpage') return '이동이 보호된 문서입니다.';
		if (code === 'ratelimited') return '짧은 시간에 너무 많이 옮겼습니다. 잠시 후 다시 해 주세요.';
		return '문서를 옮기지 못했습니다: ' + ((e && e.message) || e) + (code ? ' (' + code + ')' : '');
	}
};

WV.SpecialMove = class {
	/** request: WV.specialMove.request's */
	constructor(view, request) {
		this.view = view;
		this.wiki = view.wiki;
		this.request = request;
		this.space = WV.spaces.wiki(view.wiki);
		this.moving = false;
		this.disposed = false;
		this.token = 0;
	}

	render(panel, toolbar) {
		// The title as a parameter: in the path it would end at a '?'
		const url = WV.wikiUrl(this.wiki, 'Special:MovePage', { wpOldTitle: this.request.title });
		this.view.setOpenUrl(url);
		this.reloadButton = WV.h('button', {
			type: 'button',
			class: 'wv2-tab-action',
			title: '다시 불러오기',
			onclick: () => this.load()
		}, '새로 고침');
		toolbar.prepend(this.reloadButton);
		this.body = WV.h('div');
		panel.append(WV.special.notice(url), WV.h('div', { class: 'wv2-special-body' },
			WV.h('div', { class: 'wv2-special-page' }, WV.h('h1', null, '문서 이동: ' + this.request.title), this.body)));
		this.load();
	}

	message(...content) {
		this.body.replaceChildren(WV.h('p', { class: 'wv2-search-info' }, ...content));
	}

	async load() {
		if (this.moving) return;
		const token = ++this.token;
		this.message(WV.loading.bar());
		const uri = WV.uri.wiki(this.wiki, this.request.title);
		let info;
		let reasons;
		try {
			[info, reasons] = await Promise.all([
				this.space.moveInfo(uri, this.request.title),
				this.space.moveReasons(uri).catch(() => []) // then only typed ones
			]);
		} catch (e) {
			if (token === this.token) this.message('문서 정보를 불러오지 못했습니다. (' + ((e && e.message) || e) + ')');
			return;
		}
		if (token !== this.token) return;
		if (!info.exists) {
			this.message('없는 문서입니다: ' + info.title);
		} else if (!info.canMove) {
			const place = WV.CONST.WIKIS[this.wiki].label;
			this.message(info.anon
				? place + '에 로그인하지 않았습니다. 문서 이동은 로그인한 뒤에 해 주세요.'
				: place + '에서 이 문서를 옮길 권한이 없습니다.');
		} else {
			this.showForm(info, reasons);
		}
	}

	/** The presets as a drop-down list in their groups, or null when the wiki has none */
	presetSelect(reasons) {
		if (!reasons.length) return null;
		const select = WV.h('select', { class: 'wv2-special-select' }, WV.h('option', { value: '' }, '직접 입력'));
		let group = null;
		reasons.forEach((r) => {
			if (!group || group.label !== r.group) {
				group = WV.h('optgroup', { label: r.group });
				select.append(group);
			}
			group.append(WV.h('option', { value: r.reason }, r.label));
		});
		return select;
	}

	showForm(info, reasons) {
		const { request } = this;
		const input = (value) => WV.h('input', { type: 'text', class: 'wv2-special-input', value, autocomplete: 'off' });
		const check = (label, checked = true) => {
			const box = WV.h('input', { type: 'checkbox', checked });
			return { box, el: WV.h('label', { class: 'wv2-special-check' }, box, label) };
		};
		const title = input(request.newTitle === request.title ? info.title : request.newTitle);
		const reason = input(request.reason);
		reason.maxLength = 500;
		const preset = this.presetSelect(reasons);
		const talk = info.talk ? check('토론 문서(' + info.talk + ')도 함께 옮기기') : null;
		const subpages = info.hasSubpages && info.rights.movesubpages ? check('하위 문서도 함께 옮기기') : null;
		const redirect = info.rights.suppressredirect ? check('원래 제목에 넘겨주기 남기기') : null;
		const notes = [];
		if (info.hasSubpages && !subpages) notes.push('하위 문서는 옮길 권한이 없어 그대로 둡니다.');
		if (!redirect) notes.push('원래 제목에는 넘겨주기가 남습니다.');
		if (info.anon) notes.push('⚡ 로그인하지 않았습니다. 옮기면 IP 주소가 기록에 공개됩니다.');
		const error = WV.h('p', { class: 'wv2-move-error', role: 'alert', hidden: true });
		const button = WV.h('button', { type: 'submit', class: 'wv2-button wv2-button-primary' }, '문서 이동');
		const fields = WV.h('fieldset', { class: 'wv2-move-fields' },
			WV.h('label', { class: 'wv2-move-field' }, '새 제목 (이름공간 포함)', title),
			preset && WV.h('label', { class: 'wv2-move-field' }, '이유', preset),
			WV.h('label', { class: 'wv2-move-field' }, preset ? '직접 쓰거나 덧붙일 이유' : '이유', reason),
			[talk, subpages, redirect].filter(Boolean).map((c) => c.el),
			WV.h('p', { class: 'wv2-move-note' },
				['옮기면 ' + WV.CONST.WIKIS[this.wiki].label + '에 바로 반영됩니다.', ...notes].join(' ')),
			error,
			WV.h('div', null, button));
		const showError = (text) => {
			error.textContent = text || '';
			error.hidden = !text;
		};
		const form = WV.h('form', {
			onsubmit: async (e) => {
				e.preventDefault();
				if (this.moving) return;
				const newTitle = title.value.replace(/_/g, ' ').trim();
				const problem = WV.specialMove.problem(info.title, newTitle);
				showError(problem);
				if (problem) {
					title.focus();
					return;
				}
				this.moving = true;
				fields.disabled = this.reloadButton.disabled = true;
				button.textContent = '옮기는 중…';
				let result;
				try {
					result = await this.space.move(WV.uri.wiki(this.wiki, info.title), WV.uri.wiki(this.wiki, newTitle), {
						reason: WV.specialMove.reason(preset && preset.value, reason.value),
						movetalk: !!talk && talk.box.checked,
						movesubpages: !!subpages && subpages.box.checked,
						noredirect: !!redirect && !redirect.box.checked,
						assertUser: !info.anon
					});
				} catch (err) {
					console.warn('WikiVault v2: move failed', this.wiki, info.title, err);
					showError(WV.specialMove.errorText(err, this.wiki));
					return;
				} finally {
					this.moving = false;
					fields.disabled = this.reloadButton.disabled = false;
					button.textContent = '문서 이동';
				}
				await this.done(result.from || info.title, result.to || newTitle, result);
			}
		}, fields);
		this.body.replaceChildren(form);
	}

	async done(from, to, result) {
		WV.notify('[' + this.wiki + '] ' + from + ' → ' + to + ' 문서를 옮겼습니다.', { type: 'success' });
		if (result['talkmove-errors']) WV.notify('토론 문서는 옮기지 못했습니다.', { type: 'error' });
		if (WV.specialMove.subpagesFailed(result)) WV.notify('옮기지 못한 하위 문서가 있습니다.', { type: 'error' });

		const uri = WV.uri.wiki(this.wiki, to);
		const old = WV.tabs.findByUri(WV.uri.wiki(this.wiki, from));
		if (old && old.dirty) WV.notify('"' + from + '" 탭에는 저장하지 않은 편집이 있어 그대로 두었습니다.', { type: 'warn' });
		// Open already, as a page that did not exist (or a redirect): load it again
		const open = WV.tabs.findByUri(uri);
		if (open && open.view.refresh) open.view.refresh();
		await WV.termCommands.retarget(WV.uri.wiki(this.wiki, from), uri);
		if (!this.disposed) this.view.replaceWith(uri);
	}

	dispose() {
		this.disposed = true;
		this.token++;
	}
};
