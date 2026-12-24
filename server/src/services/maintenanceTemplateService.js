const LISTS = require('../config/maintenanceTemplates');
const { findTemplates, normalizeTemplateName } = require('../utils/textProcessor');

// Decides which templates of a page are maintenance templates (config/maintenanceTemplates.js)
// without knowing their redirects or their names in other languages:
//   1. the API follows the redirects of the names used in the page ({{Cn}} → Citation needed)
//   2. on another Wikipedia, the interlanguage link gives the English name
//      ({{Refnec}} → Référence nécessaire → Citation needed), whose redirects are followed too
//   3. a tag used with an unnamed parameter is rendered once, to see whether it shows that
//      parameter: if so it wraps article text, which must stay
// The answers are kept in memory, per wiki.

const EN_API_URL = 'https://en.wikipedia.org/w/api.php';
const BATCH = 50;
const MARK = 'WikiVaultMark';

function chunks(list) {
  const out = [];
  for (let i = 0; i < list.length; i += BATCH) out.push(list.slice(i, i + BATCH));
  return out;
}

// Name without its namespace, whatever the wiki calls it (Template:, Vorlage:, Modèle:…)
const withoutNamespace = (title) => title.replace(/^[^:]+:/, '');

// Wikipedia ignores the case of a name's first letter: {{cn}} is {{Cn}}
const upperFirst = (name) => name.charAt(0).toUpperCase() + name.slice(1);

const nameSet = (names) => new Set((names || []).map(normalizeTemplateName));

class MaintenanceTemplates {
  // request(apiUrl, params) → the API's JSON answer (formatversion 2)
  constructor({ request, lists = LISTS, cacheMs = 24 * 60 * 60 * 1000, now = Date.now, onError = () => {},
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
    this.request = request;
    this.sleep = sleep;
    this.lists = lists;
    this.cacheMs = cacheMs;
    this.now = now;
    this.onError = onError;
    this.names = new Map();   // apiUrl → Map(name → { time, target, en })
    this.wraps = new Map();   // apiUrl → Map(target → { time, wraps })
    this.wikis = {};
    for (const [lang, w] of Object.entries(lists.WIKIS || {})) {
      this.wikis[lang] = { remove: nameSet(w.REMOVE), inline: nameSet(w.INLINE), patterns: w.PATTERNS || [] };
    }
  }

  cacheOf(store, apiUrl) {
    if (!store.has(apiUrl)) store.set(apiUrl, new Map());
    return store.get(apiUrl);
  }

  isFresh(entry) {
    return !!entry && this.now() - entry.time < this.cacheMs;
  }

  // One request, sent again once if the wiki says there were too many (429)
  async ask(apiUrl, params) {
    let data;
    try {
      data = await this.request(apiUrl, params);
    } catch (e) {
      if (!e.response || e.response.status !== 429) throw e;
      const seconds = parseInt(e.response.headers && e.response.headers['retry-after'], 10);
      await this.sleep(Math.min(seconds > 0 ? seconds : 2, 10) * 1000);
      data = await this.request(apiUrl, params);
    }
    if (!data || !data[params.action]) throw new Error((data && data.error && data.error.info) || 'no answer');
    return data;
  }

  // name → { target: name after redirects, en: name of the linked English template or null }.
  // Names that could not be looked up come from an expired answer, or are left out.
  async lookup(apiUrl, names) {
    const cache = this.cacheOf(this.names, apiUrl);
    const missing = names.filter((n) => !this.isFresh(cache.get(n)));
    try {
      for (const batch of chunks(missing)) {
        const found = await this.fetchNames(apiUrl, batch);
        found.forEach((entry, name) => cache.set(name, { time: this.now(), ...entry }));
      }
    } catch (e) {
      this.onError('Error looking up templates of ' + apiUrl, e);
    }
    return new Map(names.filter((n) => cache.has(n)).map((n) => [n, cache.get(n)]));
  }

  async fetchNames(apiUrl, batch) {
    const next = new Map();   // title → title it is normalized or redirected to
    const enNames = new Map();
    const titleOf = (name) => 'Template:' + name;
    let cont = {};
    do {
      const data = await this.ask(apiUrl, {
        action: 'query',
        titles: batch.map(titleOf).join('|'),
        redirects: 1,
        ...(apiUrl !== EN_API_URL && { prop: 'langlinks', lllang: 'en', lllimit: 'max' }),
        ...cont
      });
      [...(data.query.normalized || []), ...(data.query.redirects || [])].forEach((r) => next.set(r.from, r.to));
      (data.query.pages || []).forEach((p) => {
        if (p.langlinks && p.langlinks[0]) enNames.set(p.title, withoutNamespace(p.langlinks[0].title));
      });
      cont = data.continue;
    } while (cont);

    return new Map(batch.map((name) => {
      let title = titleOf(name);
      for (let i = 0; i < 5 && next.has(title); i++) title = next.get(title);
      return [name, { target: withoutNamespace(title), en: enNames.get(title) || null }];
    }));
  }

  // The English lists, with the current name of each template (enwiki renames them at times)
  async englishLists() {
    const { REMOVE, INLINE } = this.lists;
    const found = await this.lookup(EN_API_URL, [...REMOVE, ...INLINE]);
    const resolved = (names) => names.map((n) => (found.has(n) ? found.get(n).target : n));
    return {
      remove: nameSet([...REMOVE, ...resolved(REMOVE)]),
      inline: nameSet([...INLINE, ...resolved(INLINE)])
    };
  }

  // Map of target → whether {{target|text}} shows the text. Not in the map: could not tell.
  async lookupWraps(apiUrl, targets) {
    const cache = this.cacheOf(this.wraps, apiUrl);
    const missing = targets.filter((t) => !this.isFresh(cache.get(t)));
    try {
      for (const batch of chunks(missing)) {
        const data = await this.ask(apiUrl, {
          action: 'parse',
          title: 'WikiVault',
          contentmodel: 'wikitext',
          prop: 'text',
          disablelimitreport: 1,
          text: batch.map((t, i) => `<div>WvStart${i}W {{${t}|${MARK}}} WvEnd${i}W</div>`).join('\n')
        });
        const text = data.parse.text.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, '');
        batch.forEach((t, i) => {
          const start = text.indexOf(`WvStart${i}W`);
          const end = text.indexOf(`WvEnd${i}W`);
          if (start < 0 || end < start) return;
          // Preview warnings quote unknown parameters: Page using … with unknown parameter "1 = …"
          const shown = text.slice(start, end).replace(new RegExp('1\\s*=\\s*' + MARK, 'g'), '');
          cache.set(t, { time: this.now(), wraps: shown.includes(MARK) });
        });
      }
    } catch (e) {
      this.onError('Error rendering templates of ' + apiUrl, e);
    }
    return new Map(targets.filter((t) => cache.has(t)).map((t) => [t, cache.get(t).wraps]));
  }

  /**
   * What to do with each template of a page. lang: first label of the wiki's host ('fr').
   * Returns a function for removeTemplates: name → 'remove', 'unwrap' or null (keep).
   * Never rejects: when the API fails, names are compared with the lists as they are.
   */
  async decide(text, apiUrl, lang) {
    const used = new Map();   // name → used with a first unnamed parameter?
    for (const t of findTemplates(text)) {
      const name = upperFirst(t.name);
      used.set(name, used.get(name) || t.firstParam !== '');
    }
    const names = [...used.keys()];
    if (!names.length) return () => null;

    const found = await this.lookup(apiUrl, names);
    const english = await this.englishLists();
    // The interlanguage link may point to a redirect on English Wikipedia (zhwiki's Refimprove)
    const linked = [...new Set([...found.values()].map((f) => f.en).filter(Boolean))];
    const enFound = await this.lookup(EN_API_URL, linked);

    const local = this.wikis[lang] || { remove: new Set(), inline: new Set(), patterns: [] };
    const localPatterns = [...(this.lists.LOCAL_PATTERNS || []), ...local.patterns];
    const actions = new Map();
    const inlineTargets = new Map();   // name → target
    for (const name of names) {
      const f = found.get(name);
      const target = f ? f.target : name;
      // English name; the name itself when the lookup failed
      let en = null;
      if (!f || apiUrl === EN_API_URL) en = target;
      else if (f.en) en = enFound.has(f.en) ? enFound.get(f.en).target : f.en;
      const key = normalizeTemplateName(target);
      const enKey = en && normalizeTemplateName(en);

      if (local.inline.has(key) || (en && english.inline.has(enKey))) {
        actions.set(name, 'remove');
        if (used.get(name)) inlineTargets.set(name, target);
      } else if (local.remove.has(key) || localPatterns.some((p) => p.test(target) || p.test(name)) ||
          (en && (english.remove.has(enKey) || this.lists.REMOVE_PATTERNS.some((p) => p.test(en))))) {
        actions.set(name, 'remove');
      }
    }

    if (inlineTargets.size) {
      const wraps = await this.lookupWraps(apiUrl, [...new Set(inlineTargets.values())]);
      // Unknown counts as wrapping: a stray note is better than a lost sentence
      inlineTargets.forEach((target, name) => {
        if (wraps.get(target) !== false) actions.set(name, 'unwrap');
      });
    }
    return (name) => actions.get(upperFirst(name)) || null;
  }
}

module.exports = { MaintenanceTemplates };
