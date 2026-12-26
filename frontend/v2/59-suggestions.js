// What to do next: a page to translate, or a sentence without a source. Shown on the cards of
// the welcome tab (60-welcome.js) and after a page was published (61-next-card.js), which take
// turns through the same suggestions, so that neither repeats what the other has just shown.
//
// The server lists the pages (번역 제안, 출처 제안); what is shown of them comes from the wikis:
// picture, length, languages, the text of the articles (29-welcome-cards.js chooses). Nothing
// is read before somebody asks.

WV.suggestions = {
	/** The server renews its lists every hour */
	KEEP_MS: 60 * 60 * 1000,
	/** Articles read at a time to find a sentence; about one in three has one */
	CITE_BATCH: 10,
	/** … and how many times before giving up */
	CITE_TRIES: 4,
	VIEWS_API: 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia.org/all-access/user/',

	kept: {},           // by name: { at, promise } (once())
	citeRead: [],       // articles read, but not looked at yet
	finished: new Set(), // '<wiki>|<title>': worked on by the user since, not to be offered again

	/** Runs load() once an hour; again when it failed */
	once(name, load) {
		const kept = this.kept[name];
		if (kept && Date.now() - kept.at < this.KEEP_MS) return kept.promise;
		const entry = { at: Date.now() };
		entry.promise = load().catch((e) => {
			if (this.kept[name] === entry) delete this.kept[name];
			throw e;
		});
		this.kept[name] = entry;
		return entry.promise;
	},

	async getJson(path) {
		const res = await fetch(WV.CONST.MAIN_URI + path);
		if (!res.ok) throw new Error('HTTP ' + res.status);
		return res.json();
	},

	/** { bothJaZh, eitherJaZh, multiLang: [title], descriptions: { title: { en, ko, machine } } } */
	pages() {
		return this.once('pages', () => this.getJson(WV.CONST.API.SUGGESTED_PAGES));
	},

	/** [{ title, source }] */
	citePages() {
		return this.once('cite', async () => (await this.getJson(WV.CONST.API.CITE + 'suggestions')).pages);
	},

	finish(wiki, title) {
		this.finished.add(wiki + '|' + title);
	},

	isFinished(wiki, title) {
		return this.finished.has(wiki + '|' + title);
	},

	// --- To translate ---

	/** The next page to translate, null when there is none */
	async nextTranslate() {
		const queue = await this.once('translateQueue', () => this.translateQueue());
		for (let i = queue.length; i > 0; i--) {
			const page = queue.shift();
			if (this.isFinished('enwiki', page.title)) continue;
			queue.push(page); // comes back after all the others
			return page;
		}
		return null;
	},

	/** Up to 50 of the suggested pages: { title, thumb, length, en, ko, machine, info } */
	async translateQueue() {
		const data = await this.pages();
		const titles = WV.welcomeCards.shuffle(WV.welcomeCards.titles(data)).slice(0, 50);
		if (!titles.length) return [];
		const [res] = await Promise.all([
			WV.wiki.call(WV.wiki.api('enwiki').get({
				action: 'query', titles: titles.join('|'), prop: 'pageimages|description|info',
				piprop: 'thumbnail', pithumbsize: 640, pilimit: 'max', formatversion: 2
			})),
			this.fillLangs(titles)
		]);
		const pages = new Map(((res.query && res.query.pages) || []).map((p) => [p.title, p]));
		return WV.welcomeCards.order(titles.filter((title) => pages.has(title) && !pages.get(title).missing).map((title) => {
			const p = pages.get(title);
			const said = (data.descriptions && data.descriptions[title]) || {};
			return {
				title, length: p.length, thumb: p.thumbnail ? p.thumbnail.source : null,
				en: said.en || p.description || '', ko: said.ko || '', machine: !!said.machine,
				info: WV.explorer.langCache.get('enwiki|' + title) || null
			};
			// The server's list may be an hour old: translated since
		}).filter((page) => !(page.info && page.info.ko)));
	},

	/**
	 * Looks up the 🌐 counts of English pages, into the explorer's cache (65-explorer.js), 50
	 * titles per request. show(titles): those looked up; without counts all stays as it is.
	 * stopped(): no longer wanted?
	 */
	async fillLangs(titles, show = () => {}, stopped = () => false) {
		const cache = WV.explorer.langCache;
		show(titles);
		const missing = titles.filter((title) => !cache.has('enwiki|' + title));
		for (let i = 0; i < missing.length && !stopped(); i += 50) {
			const batch = missing.slice(i, i + 50);
			try {
				const infos = await WV.explorer.fetchLangs('enwiki', batch);
				infos.forEach((info, title) => cache.set('enwiki|' + title, info));
			} catch (e) {
				console.warn('WikiVault v2: language counts failed', e);
				return;
			}
			if (!stopped()) show(batch);
		}
	},

	/** Views of an English article in the last 30 days, null when not known */
	async pageViews(title) {
		const day = (ago) => new Date(Date.now() - ago * 24 * 60 * 60 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
		try {
			const res = await fetch(this.VIEWS_API + encodeURIComponent(title.replace(/ /g, '_')) + '/daily/' + day(30) + '/' + day(1),
				{ credentials: 'omit' });
			if (!res.ok) return null; // 404: no views, or a page of today
			return (await res.json()).items.reduce((sum, item) => sum + item.views, 0);
		} catch (e) {
			return null; // it does without
		}
	},

	/** The English page in a tab, and the 번역 dialog over it. from: the button pressed */
	async startTranslate(title, from) {
		const { tab } = await WV.tabs.openLink(WV.uri.wiki('enwiki', title), from, false);
		if (tab && tab.view.requestTranslate) tab.view.requestTranslate();
	},

	// --- To find a source for ---

	/**
	 * The next sentence, null when none is found. Reads suggested articles, some at a time,
	 * until one has a sentence to show.
	 * @returns {Promise<{ title: string, source: string, description: string, sentence: string }|null>}
	 */
	async nextCite() {
		const titles = await this.once('citeQueue', async () => WV.welcomeCards.shuffle([...await this.citePages()]));
		const ctx = await WV.cite.context();
		for (let tries = 0; ; tries++) {
			while (this.citeRead.length) {
				const { text, ...page } = this.citeRead.shift();
				if (this.isFinished('kowiki', page.title) || WV.welcomeCards.sensitive(page.title, text)) continue;
				const sentence = WV.welcomeCards.sentence(WV.citeText.sentences(text, ctx));
				if (sentence) return { ...page, sentence };
			}
			if (!titles.length || tries === this.CITE_TRIES) return null;
			const batch = titles.splice(0, this.CITE_BATCH);
			titles.push(...batch); // they come back after all the others
			const res = await WV.wiki.call(WV.wiki.api('kowiki').get({
				action: 'query', titles: batch.map((p) => p.title).join('|'), prop: 'revisions|description',
				rvprop: 'content', rvslots: 'main', formatversion: 2
			}));
			const pages = new Map(((res.query && res.query.pages) || []).map((p) => [p.title, p]));
			batch.forEach(({ title, source }) => {
				const page = pages.get(title);
				const revision = page && page.revisions && page.revisions[0];
				if (revision) this.citeRead.push({ title, source, description: page.description || '', text: revision.slots.main.content || '' });
			});
		}
	},

	/** 출처 찾기 of the article */
	startCite(title, from) {
		return WV.tabs.openLink(WV.cite.uri(title), from, false);
	}
};
