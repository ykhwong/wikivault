// What the cards of the welcome tab show (60-welcome.js), as pure functions (tested in
// frontend/tests/v2/welcome-cards.test.js): which pages to offer for translation first, which
// sentence of an article to ask about, and the rows of 이어서 하기.

WV.welcomeCards = {
	// No page to start with: lists without a story, and pages that grow every day
	DULL_TITLE: /^(?:lists? of|timeline of|deaths in|index of|outline of|glossary of|bibliography of|\d{4} in )/i,
	// Bytes of wikitext. Longer pages are offered too, but later
	LONG_PAGE: 60000,

	// A sentence that can be understood by itself
	SENTENCE_MIN: 20,
	SENTENCE_MAX: 100,
	// Begins with a word that points at the sentence before it
	POINTS_BACK: new RegExp('^(?:' + [
		'이(?:는|에|를|와|로|후|때|것|런|러한|처럼|들|어|날|곳|\\s)',
		'그(?:는|의|를|가|녀|들|러|런|리고|래서|밖에|외|후|때|것|중|곳|\\s)',
		'저\\s', '또(?:한|는|\\s)', '하지만', '한편', '따라서', '반면', '특히', '다만', '즉', '여기', '당시', '때문에', '결국',
		'게다가', '더불어', '뿐만', '후에', '동\\s', '같은', '위의', '아래', '다음', '전자', '후자', '[^가-힣A-Za-z0-9\'"“‘《〈(]'
	].join('|') + ')'),
	// … or has one in it: "이 시장은", "이러한 종류의", "해당 프로그램에서도"
	POINTS_ELSEWHERE: /(?:^|\s)(?:이|그|저|이런|그런|이러한|그러한|이들|그들|해당|위|동)\s/,

	// Articles that are not put in front of everybody (they stay in 전체 목록): people of our
	// time, about whom an unsourced sentence can do harm, politics, crimes, and the like
	SENSITIVE: /살아있는 사람|(?:19|20)\d\d년 출생|정치인|대통령|정당|선거|시위|친일|학살|테러|살인|범죄|폭력|학대|자살|성행위|성교|성기|생식|음경|음핵|포르노|음란|영토 분쟁/,

	// A translation that should be going on in another window until then
	RUNNING_MS: 15 * 60 * 1000,

	/** Fisher-Yates, in place */
	shuffle(list, random = Math.random) {
		for (let i = list.length - 1; i > 0; i--) {
			const j = Math.floor(random() * (i + 1));
			[list[i], list[j]] = [list[j], list[i]];
		}
		return list;
	},

	/** The titles of /api/get-suggested-pages that can be offered on a card */
	titles(data) {
		return WV.CONST.SUGGEST_CATEGORIES.flatMap(({ key }) => data[key] || [])
			.filter((title) => !this.DULL_TITLE.test(title));
	},

	/** Those with a picture first, and among them those that are not too long; else in the order given */
	order(pages) {
		const rank = (p) => (p.thumb ? 0 : 2) + (p.length > this.LONG_PAGE ? 1 : 0);
		return pages.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map(({ p }) => p);
	},

	/**
	 * The translation priority of an English page (WV.explorer.priority) as a reason to translate
	 * it: the badge itself, "중요도 낮음" above all, would talk a visitor out of it.
	 * @param {Object|null} info WV.explorer.fetchLangs()
	 * @returns {string} '' when neither Japanese nor Chinese has it, or it is not known
	 */
	elsewhere(info) {
		const langs = (info && info.langs) || {};
		const names = [langs.ja && '일본어', langs.zh && '중국어'].filter(Boolean);
		return names.length ? names.join('·') + '판에는 있어요' : '';
	},

	/** By its title and the categories in its wikitext */
	sensitive(title, wikitext) {
		const categories = String(wikitext).match(/\[\[\s*(?:분류|category)\s*:[^\]|]*/gi) || [];
		return [title, ...categories].some((name) => this.SENSITIVE.test(name));
	},

	/**
	 * The sentence to ask about: marked with {{출처}}, and one that says something by itself.
	 * @param {Object[]} sentences WV.citeText.sentences()
	 * @returns {string|null}
	 */
	sentence(sentences) {
		const found = sentences.find(({ text, needed, cited }) => needed && !cited &&
			text.length >= this.SENTENCE_MIN && text.length <= this.SENTENCE_MAX &&
			/다[.。]?$/.test(text) && !this.POINTS_BACK.test(text) && !this.POINTS_ELSEWHERE.test(text) && !/[{}[\]|<>=]/.test(text));
		return found ? found.text : null;
	},

	/**
	 * 이어서 하기: the drafts (23-drafts.js), last one first.
	 * @param {Object[]} drafts
	 * @param {function(string): boolean} isOpen is this URI open in a tab here?
	 * @returns {{ uri: string, label: string, kind: string, savedAt: number }[]}
	 */
	draftRows(drafts, isOpen, now = Date.now()) {
		return drafts.filter((d) => {
			if (!d.text || !d.text.trim()) return false;
			// Maybe still being translated in another window: opening it here would stop it
			const t = d.untitled && d.meta && d.meta.translation;
			return !t || t.state !== 'running' || isOpen(d.uri) || now - d.savedAt > this.RUNNING_MS;
		}).sort((a, b) => b.savedAt - a.savedAt).map((d) => ({ uri: d.uri, savedAt: d.savedAt, ...this.draftName(d) }));
	},

	draftName(draft) {
		const parsed = WV.uri.parse(draft.uri) || {};
		if (draft.untitled) {
			const meta = draft.meta || {};
			const line = draft.text.trim().split('\n')[0].slice(0, 60);
			return { label: meta.label || line, kind: meta.supplement ? '보강하던 문서' : meta.translation ? '번역하던 문서' : '새 문서' };
		}
		if (parsed.scheme !== 'wiki') return { label: WV.uri.label(draft.uri), kind: '편집하던 파일' };
		const origin = draft.origin;
		return {
			label: WV.wiki.isHome(parsed.wiki) ? parsed.title : WV.uri.label(draft.uri),
			kind: !origin ? '편집하던 문서' : origin.source || !origin.cite ? '보강하던 문서' : '출처를 넣던 문서'
		};
	}
};
