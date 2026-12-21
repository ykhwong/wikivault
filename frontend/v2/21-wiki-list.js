// Which Wikipedias WikiVault offers (explorer, search box, terminal, 🌐 language list).
//
//   PINNED   kowiki, enwiki, zhwiki, jawiki: always offered, in this order
//   recent   other wikis the user picked by typing their name (up to MAX_RECENT),
//            offered after the pinned ones
//   all      every open Wikipedia (action=sitematrix), cached in localStorage for a
//            week: what a typed name is looked up in ("fr", "frwiki", "프랑스어"…)
//
// WV.CONST.WIKIS holds the configuration of each wiki in use. The pinned ones are
// there from the start; any other is added (host, lang, label) when it is first used,
// so the rest of the code can keep reading WV.CONST.WIKIS. A wiki in a saved tab or
// in the explorer's state is added at start from the cache (or, before the list was
// ever loaded, from LEGACY: the wikis that used to be offered by default).

WV.wikiList = {
	PINNED: ['kowiki', 'enwiki', 'zhwiki', 'jawiki'],
	MAX_RECENT: 5,
	TTL_MS: 7 * 24 * 60 * 60 * 1000,
	CACHE_KEY: 'wikivault2_sitematrix',
	RECENT_KEY: 'wikivault2_recent_wikis',
	LEGACY: { de: '독일어', fr: '프랑스어', es: '스페인어', ru: '러시아어', it: '이탈리아어', pt: '포르투갈어', vi: '베트남어' },

	entries: null,  // [{ db, host, lang, name (in Korean), autonym }] once known
	loading: null,

	init() {
		const cached = WV.storage.get(this.CACHE_KEY, null);
		if (cached && Array.isArray(cached.list)) {
			this.entries = cached.list;
			this.cacheTime = cached.time || 0;
		}
		this.recentIds().forEach((id) => this.ensure(id));
	},

	/** Every open Wikipedia, from the cache or the API (refreshed after a week) */
	load() {
		if (this.entries && Date.now() - (this.cacheTime || 0) < this.TTL_MS) return Promise.resolve(this.entries);
		if (!this.loading) {
			this.loading = Promise.resolve(new mw.Api().get({
				action: 'sitematrix',
				smtype: 'language',
				smlangprop: 'code|name|localname|site',
				smsiteprop: 'dbname|url|code',
				formatversion: 2
			})).then((res) => {
				const list = [];
				Object.values(res.sitematrix || {}).forEach((lang) => {
					if (!lang || !Array.isArray(lang.site)) return;
					lang.site.forEach((site) => {
						if (site.code !== 'wiki' || site.closed || !site.url) return;
						list.push({
							db: site.dbname,
							host: site.url.replace(/^https?:\/\//, '').replace(/\/.*$/, ''),
							lang: lang.code,
							name: lang.localname || lang.name || lang.code,
							autonym: lang.name || ''
						});
					});
				});
				this.entries = list;
				this.cacheTime = Date.now();
				WV.storage.set(this.CACHE_KEY, { time: this.cacheTime, list });
				this.loading = null;
				return list;
			}, (err) => {
				this.loading = null;
				if (this.entries) return this.entries; // a stale list beats none
				throw err;
			});
		}
		return this.loading;
	},

	entry(db) {
		return (this.entries || []).find((e) => e.db === db) || null;
	},

	/** The Wikipedia of a language code ('zh-yue' → zh_yuewiki), or null */
	byLang(code) {
		const c = String(code || '').toLowerCase();
		return (this.entries || []).find((e) => e.lang === c) || null;
	},

	/**
	 * Makes a wiki usable (adds it to WV.CONST.WIKIS) when it is a known Wikipedia.
	 * Synchronous: uses the cached list, or LEGACY before it was ever loaded.
	 * @returns {boolean}
	 */
	ensure(db) {
		if (Object.prototype.hasOwnProperty.call(WV.CONST.WIKIS, db)) return true;
		if (typeof db !== 'string' || !/^[a-z_]+wiki$/.test(db)) return false;
		let e = this.entry(db);
		if (!e) {
			const stored = this.recentStored().find((r) => r.db === db);
			const legacyLang = db.slice(0, -4);
			if (stored) e = stored;
			else if (!this.entries && this.LEGACY[legacyLang]) e = { db, host: legacyLang + '.wikipedia.org', lang: legacyLang, name: this.LEGACY[legacyLang] };
		}
		if (!e) return false;
		WV.CONST.WIKIS[db] = { host: e.host, lang: e.lang, label: this.label(e) };
		return true;
	},

	label(e) {
		return e.name + ' 위키백과';
	},

	/**
	 * The Wikipedia a typed name means: 'fr', 'frwiki', 'fr:', 'fr.wikipedia.org',
	 * '프랑스어', '프랑스', '프랑스어 위키백과', 'Français'. Loads the list if needed.
	 * @returns {Promise<string|null>} its database name
	 */
	async find(text) {
		let t = String(text || '').trim().toLowerCase().replace(/:$/, '');
		if (!t) return null;
		if (this.PINNED.includes(t) || (WV.CONST.WIKIS[t] && /wiki$/.test(t))) return t;
		const list = await this.load();
		t = t.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.wikipedia\.org$/, '').replace(/ 위키백과$/, '');
		const exact = list.find((e) => e.db === t || e.db === t + 'wiki' || e.lang === t || e.lang === t.replace(/_/g, '-') ||
			e.host === t + '.wikipedia.org');
		if (exact) return exact.db;
		const named = list.find((e) => {
			const name = e.name.toLowerCase();
			return name === t || name === t + '어' || (e.autonym && e.autonym.toLowerCase() === t);
		});
		return named ? named.db : null;
	},

	// --- Recently used ---

	recentStored() {
		const list = WV.storage.get(this.RECENT_KEY, []);
		return Array.isArray(list) ? list.filter((e) => e && typeof e.db === 'string') : [];
	},

	recentIds() {
		return this.recentStored().map((e) => e.db).filter((db) => !this.PINNED.includes(db));
	},

	/** A wiki picked by the user: usable now, and offered among the recent ones */
	use(db) {
		if (!this.ensure(db)) return false;
		if (!this.PINNED.includes(db)) {
			const info = WV.CONST.WIKIS[db];
			const e = this.entry(db) || { db, host: info.host, lang: info.lang, name: info.label.replace(/ 위키백과$/, '') };
			const list = [e].concat(this.recentStored().filter((r) => r.db !== db)).slice(0, this.MAX_RECENT);
			WV.storage.set(this.RECENT_KEY, list);
			WV.events.emit('wikis');
		}
		return true;
	},

	/** What the pickers offer: the pinned wikis, then the recent ones */
	offered() {
		return this.PINNED.concat(this.recentIds().filter((db) => this.ensure(db)));
	},

	/**
	 * Asks for a wiki by name (dialog). @returns {Promise<string|null>} its database name
	 */
	async ask() {
		for (;;) {
			const text = await WV.dialog.prompt('위키 이름이나 언어를 입력하세요.', {
				title: '다른 위키',
				placeholder: '예: fr, frwiki, 프랑스어',
				help: '위키백과 ' + ((this.entries && this.entries.length) || '300여') + '개 언어판 중에서 찾습니다. 고른 위키는 목록에 남습니다.',
				okLabel: '열기'
			});
			if (!text) return null;
			let db = null;
			try {
				db = await this.find(text);
			} catch (e) {
				await WV.dialog.alert('위키 목록을 불러오지 못했습니다: ' + ((e && e.message) || e), { title: '다른 위키' });
				return null;
			}
			if (db && this.use(db)) return db;
			await WV.dialog.alert('"' + text + '"에 맞는 위키백과를 찾지 못했습니다.', { title: '다른 위키' });
		}
	},

	/**
	 * Fills a <select> with the offered wikis (plus `current` if it is another one)
	 * and a last '다른 위키…' entry that asks for a name. onPick(db) runs when the
	 * user picks one; the select follows WV.events 'wikis'.
	 * @returns {Function} refills the select (after `current` changed elsewhere)
	 */
	bindSelect(select, getCurrent, onPick) {
		const OTHER = '__other';
		const fill = () => {
			const current = getCurrent();
			const ids = this.offered();
			if (current && !ids.includes(current) && this.ensure(current)) ids.push(current);
			select.replaceChildren(...ids.map((id) => WV.h('option', { value: id, title: WV.CONST.WIKIS[id].label }, id)),
				WV.h('option', { value: OTHER, title: '위키 이름을 직접 입력합니다' }, '다른 위키…'));
			select.value = current;
		};
		select.addEventListener('change', async () => {
			if (select.value !== OTHER) {
				onPick(select.value);
				return;
			}
			const previous = getCurrent();
			select.value = previous;
			const db = await this.ask();
			fill();
			if (db) {
				select.value = db;
				onPick(db);
			}
		});
		WV.events.on('wikis', fill);
		fill();
		return fill;
	}
};

WV.wikiList.init();
