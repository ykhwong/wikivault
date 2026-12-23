// 다른 언어 설명 번역하기: while a Korean 짧은 설명 is edited (52-short-desc.js), this link
// lists the Wikidata item's descriptions in other languages in the same popup as
// 다른 언어로 보기 (WV.langLinks.mount, 65-explorer.js): Korean name, description, code;
// the wikis offered elsewhere first. The chosen one goes through the legacy machine
// translation, like 제목 번역하기 (59-translate.js), into the text box. Nothing is saved
// until the user does.

WV.shortDescLangs = {
	/** Can descriptions be brought into this language? The translation is always into Korean */
	supports(lang) {
		return lang === 'ko';
	},

	/**
	 * Opens the popup under anchor, or closes it when it is open there.
	 * @param {function(): Promise<Object[]>} load the entries (see entries())
	 * @param {function(Object)} onPick the chosen entry
	 */
	async toggle(anchor, load, onPick) {
		if (WV.langLinks.popup && WV.langLinks.anchor === anchor) {
			WV.langLinks.close();
			return;
		}
		const status = (content) => WV.h('div', { class: 'wv2-lang-status' }, content);
		const list = WV.h('div', { class: 'wv2-lang-list', role: 'menu' }, status(WV.loading.bar()));
		const filter = WV.h('input', {
			type: 'search',
			class: 'wv2-input wv2-lang-filter',
			placeholder: '언어 찾기 (예: 프랑스, fr)',
			'aria-label': '언어 찾기',
			hidden: true,
			oninput: () => render(),
			onkeydown: (e) => {
				if (e.isComposing || e.keyCode === 229) return;
				const first = list.querySelector('.wv2-menu-entry');
				if (!first || (e.key !== 'ArrowDown' && e.key !== 'Enter')) return;
				e.preventDefault();
				if (e.key === 'Enter') first.click();
				else first.focus();
			}
		});
		const popup = WV.langLinks.mount(anchor, '다른 언어 설명을 한국어로 번역하기', [filter, list], { filterEl: filter, listEl: list });
		let entries;
		try {
			entries = await load();
		} catch (e) {
			console.warn('WikiVault v2: descriptions of other languages failed', e);
			list.replaceChildren(status('위키데이터에서 설명을 불러오지 못했습니다.'));
			return;
		}
		if (WV.langLinks.popup !== popup) return;
		const render = () => {
			const q = filter.value.trim().toLowerCase();
			const shown = this.search(entries, q);
			const top = q ? 0 : shown.filter((e) => e.offered).length;
			const rows = [];
			shown.forEach((e, i) => {
				if (i === top && top) rows.push(WV.h('div', { class: 'wv2-explorer-sep', role: 'separator' }));
				rows.push(WV.h('button', {
					type: 'button',
					class: 'wv2-menu-entry wv2-lang-entry',
					role: 'menuitem',
					title: e.text,
					onclick: () => {
						WV.langLinks.close();
						onPick(e);
					}
				},
				WV.h('span', { class: 'wv2-lang-name' }, e.name),
				WV.h('span', { class: 'wv2-lang-title', lang: e.lang }, e.text),
				WV.h('span', { class: 'wv2-lang-code' }, e.lang)));
			});
			list.replaceChildren(...(rows.length ? rows
				: [status(entries.length ? '맞는 언어가 없습니다.' : '다른 언어로 된 설명이 없습니다.')]));
		};
		filter.hidden = entries.length <= 10;
		render();
		WV.langLinks.place();
		const first = filter.hidden ? list.querySelector('.wv2-menu-entry') : filter;
		if (first) first.focus();
	},

	/** Entries matching q: the code itself, then names starting with it, then anywhere (Enter takes the first) */
	search(entries, q) {
		if (!q) return entries;
		const score = (e) => {
			const name = e.name.toLowerCase();
			const autonym = e.autonym.toLowerCase();
			if (e.lang === q) return 0;
			if (name.startsWith(q) || autonym.startsWith(q) || e.lang.startsWith(q)) return 1;
			if (name.includes(q) || autonym.includes(q)) return 2;
			return e.text.toLowerCase().includes(q) ? 3 : -1;
		};
		return entries.map((e, i) => ({ e, i, s: score(e) }))
			.filter((x) => x.s !== -1)
			.sort((a, b) => a.s - b.s || a.i - b.i)
			.map((x) => x.e);
	},

	/**
	 * The popup's rows, from wbgetentities descriptions: every language but `lang`, the
	 * offered wikis' (pinned, recent) first, then by Korean name.
	 * @returns {Promise<{lang: string, name: string, autonym: string, text: string, offered: boolean}[]>}
	 */
	async entries(descriptions, lang) {
		await WV.wikiList.load().catch(() => null); // names; a stale list is fine
		const offered = WV.wikiList.offered().map((db) => WV.CONST.WIKIS[db].lang);
		const rank = (e) => (e.offered ? offered.indexOf(e.lang) : offered.length);
		return Object.values(descriptions || {})
			.filter((d) => d.language !== lang && d.value)
			.map((d) => {
				const known = WV.wikiList.byLang(d.language);
				return {
					lang: d.language,
					name: (known && known.name) || this.languageName(d.language),
					autonym: (known && known.autonym) || '',
					text: d.value,
					offered: offered.includes(d.language)
				};
			})
			.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ko'));
	},

	/** Korean name of a language without a Wikipedia of its own (zh-hant, en-gb…) */
	languageName(code) {
		// MediaWiki's own codes for Serbian in Cyrillic and Latin letters
		const standard = { 'sr-ec': 'sr-Cyrl', 'sr-el': 'sr-Latn' }[code] || code;
		try {
			return new Intl.DisplayNames(['ko'], { type: 'language' }).of(standard) || code;
		} catch (e) {
			return code; // not a standard code
		}
	},

	// Languages named to the translator: a few words are often too short to guess from
	// (the rest is left to it)
	SOURCES: ['en', 'fr', 'de', 'es', 'it', 'pt', 'ru', 'ja', 'vi', 'nl', 'pl', 'sv', 'da', 'fi', 'cs', 'sk',
		'hu', 'ro', 'bg', 'uk', 'el', 'tr', 'ar', 'fa', 'hi', 'th', 'id', 'ms', 'ca', 'hr'],

	sourceCode(lang) {
		if (/^zh-(hant|tw|hk|mo)$/.test(lang)) return 'zh-TW';
		if (/^zh(-(hans|cn|sg|my))?$/.test(lang)) return 'zh-CN';
		if (lang === 'nb' || lang === 'nn') return 'no';
		const base = lang.split('-')[0];
		return this.SOURCES.includes(base) ? base : undefined;
	},

	/** An entry's description in Korean */
	async translate(entry, signal) {
		if (/^ko(-|$)/.test(entry.lang)) return entry.text;
		// The translator reads HTML
		const html = entry.text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
		let text = WV.shortDescText.clean(await WV.translate.fastTranslate(html, signal, this.sourceCode(entry.lang)));
		// Descriptions are phrases: no full stop the translator added
		if (!/[.。]$/.test(entry.text)) text = text.replace(/[.。]$/, '');
		return text;
	}
};
