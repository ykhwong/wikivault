// 파일 → 기본 설정: v1's 설정 (AI 설정, 일반 설정), shared with v1.
//
// The values live where v1 keeps them, in localStorage 'wikivaultSettings', in v1's
// own format (the slider values as strings), so a change on either side shows on the
// other. Like v1, a change is saved at once; 기본값으로 초기화 restores v1's defaults.
//   thinkingEnabled / thinkingAmount (0 = 자동), temperatureAuto / temperature:
//       sent with document translations (59-translate.js)
//   attachTranslationTemplate: a translation saved as a kowiki article gets
//       {{번역된 문서|en|원제}} on its talk page (WV.preferences.attachTemplate)
// v2 only, in its own key (v1 rewrites 'wikivaultSettings' with its own values only):
//   링크 열기 (LINK_TARGET_KEY): 'new' (default) = a link clicked in a tab opens a new
//       tab; 'same' = the linked page replaces that tab (WV.tabs.openLink, 50-tabs.js)

WV.preferences = {
	KEY: 'wikivaultSettings',
	DEFAULTS: {
		thinkingEnabled: false,
		thinkingAmount: '1024',
		temperature: '0.7',
		temperatureAuto: true,
		attachTranslationTemplate: false
	},
	LINK_TARGET_KEY: 'wikivault2_link_target',
	LINK_TARGET_DEFAULT: 'new',

	/** 'new' (a new tab for every link, the default) or 'same' (the link's own tab) */
	linkTarget() {
		return localStorage.getItem(this.LINK_TARGET_KEY) === 'same' ? 'same' : this.LINK_TARGET_DEFAULT;
	},

	setLinkTarget(value) {
		if (value === 'same') localStorage.setItem(this.LINK_TARGET_KEY, 'same');
		else localStorage.removeItem(this.LINK_TARGET_KEY);
	},

	/** The settings, defaults filled in (v1 may have saved only some of them) */
	get() {
		let saved = null;
		try {
			saved = JSON.parse(localStorage.getItem(this.KEY));
		} catch (e) {
			saved = null;
		}
		const s = Object.assign({}, this.DEFAULTS, saved && typeof saved === 'object' ? saved : {});
		s.thinkingEnabled = !!s.thinkingEnabled;
		s.temperatureAuto = s.temperatureAuto !== false;
		s.attachTranslationTemplate = !!s.attachTranslationTemplate;
		s.thinkingAmount = String(s.thinkingAmount === undefined || s.thinkingAmount === null ? this.DEFAULTS.thinkingAmount : s.thinkingAmount);
		s.temperature = String(s.temperature === undefined || s.temperature === null ? this.DEFAULTS.temperature : s.temperature);
		return s;
	},

	set(values) {
		const s = Object.assign(this.get(), values);
		localStorage.setItem(this.KEY, JSON.stringify({
			thinkingEnabled: s.thinkingEnabled,
			thinkingAmount: String(s.thinkingAmount),
			temperature: String(s.temperature),
			temperatureAuto: s.temperatureAuto,
			attachTranslationTemplate: s.attachTranslationTemplate
		}));
	},

	/** The AI part of a translation request, as v1 sends it */
	translationParams() {
		const s = this.get();
		return {
			thinking: s.thinkingEnabled,
			thinking_amount: s.thinkingAmount,
			temperature: s.temperatureAuto ? 'auto' : s.temperature
		};
	},

	// --- Dialog ---

	open() {
		const s = this.get();
		const check = (id, checked) => {
			const input = WV.h('input', { type: 'checkbox', id, class: 'wv2-pref-check' });
			input.checked = checked;
			return input;
		};
		const slider = (id, min, max, step, value) => WV.h('input', {
			type: 'range', id, class: 'wv2-pref-slider', min, max, step, value
		});

		// Thinking
		const thinkingEnabled = check('wv2-pref-thinking-enabled', s.thinkingEnabled);
		const thinkingSlider = slider('wv2-pref-thinking-slider', '0', '24576', '1', s.thinkingAmount);
		const thinkingValue = WV.h('span', { class: 'wv2-pref-value' });
		// Temperature
		const temperatureAuto = check('wv2-pref-temperature-auto', s.temperatureAuto);
		const temperatureSlider = slider('wv2-pref-temperature-slider', '0.0', '2.0', '0.1', s.temperature);
		const temperatureValue = WV.h('span', { class: 'wv2-pref-value' });
		// 일반
		const attachTemplate = check('wv2-pref-attach-template', s.attachTranslationTemplate);
		const linkRadio = (id, value) => {
			const input = WV.h('input', { type: 'radio', id, name: 'wv2-pref-link-target', value, class: 'wv2-pref-check' });
			input.checked = this.linkTarget() === value;
			input.addEventListener('change', () => {
				if (input.checked) this.setLinkTarget(value);
			});
			return input;
		};
		const linkNew = linkRadio('wv2-pref-link-new', 'new');
		const linkSame = linkRadio('wv2-pref-link-same', 'same');

		const show = () => {
			thinkingSlider.disabled = !thinkingEnabled.checked;
			temperatureSlider.disabled = temperatureAuto.checked;
			thinkingValue.textContent = Number(thinkingSlider.value) === 0 ? '자동' : thinkingSlider.value;
			temperatureValue.textContent = temperatureSlider.value;
		};
		const save = () => {
			this.set({
				thinkingEnabled: thinkingEnabled.checked,
				thinkingAmount: thinkingSlider.value,
				temperature: temperatureSlider.value,
				temperatureAuto: temperatureAuto.checked,
				attachTranslationTemplate: attachTemplate.checked
			});
		};
		const changed = () => {
			show();
			save();
		};
		// As in v1: turning Thinking off puts its amount back to 1024; turning
		// Temperature 자동 on or off puts it back to 0.7
		thinkingEnabled.addEventListener('change', () => {
			if (!thinkingEnabled.checked) thinkingSlider.value = this.DEFAULTS.thinkingAmount;
			changed();
		});
		temperatureAuto.addEventListener('change', () => {
			temperatureSlider.value = this.DEFAULTS.temperature;
			changed();
		});
		[thinkingSlider, temperatureSlider].forEach((el) => el.addEventListener('input', changed));
		attachTemplate.addEventListener('change', changed);
		show();

		const resetButton = WV.h('button', {
			type: 'button',
			class: 'wv2-pref-reset',
			onclick: () => {
				thinkingEnabled.checked = this.DEFAULTS.thinkingEnabled;
				thinkingSlider.value = this.DEFAULTS.thinkingAmount;
				temperatureAuto.checked = this.DEFAULTS.temperatureAuto;
				temperatureSlider.value = this.DEFAULTS.temperature;
				attachTemplate.checked = this.DEFAULTS.attachTranslationTemplate;
				changed();
				this.setLinkTarget(this.LINK_TARGET_DEFAULT);
				linkNew.checked = true;
				WV.notify('설정이 기본값으로 초기화되었습니다.', { type: 'success' });
			}
		}, '기본값으로 초기화');

		const warning = (text) => WV.h('p', { class: 'wv2-pref-warning' }, '⚡', text);
		const item = (label, ...controls) => WV.h('div', { class: 'wv2-pref-item' },
			WV.h('div', { class: 'wv2-pref-label' }, label),
			WV.h('div', { class: 'wv2-pref-controls' }, ...controls));
		const option = (input, label, description) => WV.h('div', { class: 'wv2-pref-option' },
			input, WV.h('label', { for: input.id }, label),
			description ? WV.h('p', { class: 'wv2-pref-description' }, description) : null);

		const content = WV.h('div', { class: 'wv2-prefs' },
			WV.h('section', { class: 'wv2-pref-section' },
				WV.h('h3', { class: 'wv2-pref-title' }, 'AI 설정'),
				item('Thinking',
					option(thinkingEnabled, '사용', '문맥 파악 능력을 개선합니다 (0으로 설정 시 자동)'),
					WV.h('div', { class: 'wv2-pref-range' }, thinkingSlider, thinkingValue),
					warning('이 옵션을 켜면 성능이 느려집니다')),
				item('Temperature',
					option(temperatureAuto, '자동', '의역의 정도를 설정합니다'),
					WV.h('div', { class: 'wv2-pref-range' }, temperatureSlider, temperatureValue),
					warning('값이 높으면(1 초과 시) 오역 위험이 있습니다'))
			),
			WV.h('section', { class: 'wv2-pref-section' },
				WV.h('h3', { class: 'wv2-pref-title' }, '일반 설정'),
				WV.h('div', { class: 'wv2-pref-option' },
					attachTemplate, WV.h('label', { for: attachTemplate.id }, '토론 문서에 번역된 문서 틀 부착')),
				item('링크 열기',
					option(linkNew, '링크를 클릭할 때마다 새 탭으로 열기'),
					option(linkSame, '현재 탭에서 열기', '링크가 있던 탭이 링크한 문서의 제목과 내용으로 바뀝니다. 저장하지 않은 변경 사항이 있는 탭에서는 새 탭으로 엽니다.'))
			),
			WV.h('div', { class: 'wv2-pref-foot' },
				resetButton,
				WV.h('p', { class: 'wv2-pref-note' }, '위 설정은 현재의 웹 브라우저에 저장됩니다.'))
		);
		return WV.dialog.alert($(content), { title: '기본 설정', size: 'medium' });
	},

	// --- 토론 문서에 번역된 문서 틀 부착 (v1: handleTalkPageCreation) ---

	/**
	 * After a translation was saved as a kowiki article: when the setting is on,
	 * puts {{번역된 문서|<lang>|<source title>}} on top of its talk page (creating
	 * the talk page if needed), as v1 does. Other namespaces and wikis: nothing.
	 * @param {string} uri where the translation was saved
	 * @param {{wiki: string, title: string}} source the translated page
	 */
	async attachTemplate(uri, source) {
		// Whole articles only (a section translation's source title has '#섹션')
		if (!this.get().attachTranslationTemplate || !source || source.title.includes('#')) return;
		const p = WV.uri.parse(uri);
		if (!p || p.scheme !== 'wiki' || !WV.wiki.isHome(p.wiki)) return;
		let title;
		try {
			title = new mw.Title(p.title);
		} catch (e) {
			return;
		}
		if (title.getNamespaceId() !== 0) return;
		const talk = title.getTalkPage().getPrefixedText();
		const lang = WV.CONST.WIKIS[source.wiki] ? WV.CONST.WIKIS[source.wiki].lang : source.wiki.replace(/wiki$/, '');
		const template = '{{번역된 문서|' + lang + '|' + source.title + '}}';
		const api = WV.wiki.api(p.wiki);
		const summary = 'WikiVault의 도움을 받아 번역된 문서 틀 부착';
		try {
			const res = await api.get({
				action: 'query', prop: 'revisions', rvprop: 'content|timestamp', rvslots: 'main', titles: talk, formatversion: 2
			});
			const page = res.query.pages[0];
			if (page && !page.missing) {
				const current = page.revisions[0].slots.main.content;
				if (current.includes('{{번역된 문서|')) {
					WV.notify('토론 문서에 이미 번역된 문서 틀이 있습니다.', { type: 'info' });
					return;
				}
				await api.postWithToken('csrf', {
					action: 'edit', title: talk, text: template + '\n' + current, summary,
					basetimestamp: page.revisions[0].timestamp, nocreate: 1, formatversion: 2
				});
				WV.notify('기존 토론 문서에 번역된 문서 틀이 성공적으로 추가되었습니다.', { type: 'success' });
			} else {
				await api.postWithToken('csrf', { action: 'edit', title: talk, text: template, summary, createonly: 1, formatversion: 2 });
				WV.notify('새 토론 문서에 번역된 문서 틀이 성공적으로 부착되었습니다.', { type: 'success' });
			}
		} catch (e) {
			console.error('WikiVault v2: translation template on the talk page failed', e);
			WV.notify('토론 문서 존재 확인 또는 편집 중 오류가 발생했습니다: ' + ((e && e.message) || e), { type: 'error' });
		}
	}
};
