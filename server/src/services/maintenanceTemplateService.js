const LISTS = require('../config/maintenanceTemplates');
const { findTemplates, normalizeTemplateName } = require('../utils/textProcessor');

// Decides which templates of a page are maintenance templates (config/maintenanceTemplates.js)
// without knowing their redirects or their names in other languages:
//   1. the API follows the redirects of the names used in the page ({{Cn}} → Citation needed)
//   2. on another Wikipedia, the interlanguage link gives the English name
//      ({{Refnec}} → Référence nécessaire → Citation needed), whose redirects are followed too
//   3. a tag used with an unnamed parameter is rendered once, to see whether it shows that
//      parameter: if so it wraps article text, which must stay
// The answers are kept in memory, per wiki. missingTemplateService.js uses the same lookups.

const EN_API_URL = 'https://en.wikipedia.org/w/api.php';
const KO_API_URL = 'https://ko.wikipedia.org/w/api.php';
const BATCH = 50;
// Stands for a parameter when a template is rendered
const mark = (n) => `WikiVaultMark${n}W`;
const MARK_RE = /WikiVaultMark(\d+)W/g;
// The page templates are rendered on; it need not exist
const PAGE_NAME = 'WikiVault';
// Templates rendered in one request (boxes at the foot of articles are large), requests at once
const RENDER_BATCH = 20;
const RENDER_PARALLEL = 3;
// Rendered templates kept in memory for one wiki
const MAX_SHOWN = 5000;
// More text than this, without the marks, is a message or a box and not part of a sentence
const MAX_INLINE_LENGTH = 100;
const BLOCK_RE = /<(?:table|t[rdh]|div|[uod]l|li|dd|dt|p|h[1-6]|figure|blockquote|pre|hr|center|section|nav)\b/i;

function chunks(list, size = BATCH) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// Name without its namespace, whatever the wiki calls it (Template:, Vorlage:, Modèle:…)
const withoutNamespace = (title) => title.replace(/^[^:]+:/, '');

// Wikipedia ignores the case of a name's first letter: {{cn}} is {{Cn}}
const upperFirst = (name) => name.charAt(0).toUpperCase() + name.slice(1);

const nameSet = (names) => new Set((names || []).map(normalizeTemplateName));

const REFERENCE_RE = /<sup\b[^>]*class="[^"]*\breference\b[\s\S]*?<\/sup>/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };

// What the HTML of a template shows (see lookupShown)
function readShown(html) {
  const visible = html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    // Warnings quote unknown parameters: Page using … with unknown parameter "1 = …"
    .replace(/<div class="preview-warning"[\s\S]*?<\/div>/g, '')
    .replace(/\d+\s*=\s*WikiVaultMark\d+W/g, '')
    // Not part of the text: tags such as [clarification needed], hidden sort keys
    .replace(/<sup\b[^>]*class="[^"]*(?:noprint|Inline-Template)[\s\S]*?<\/sup>/gi, '')
    .replace(/<span\b[^>]*display:\s*none[^>]*>[^<]*<\/span>/gi, '')
    .replace(REFERENCE_RE, '');
  const text = visible.replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) =>
      (name ? ENTITIES[name] || all : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))))
    .replace(/[\u200b\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  // PAGE_NAME: the template shows the name of the page it is on
  const inline = !BLOCK_RE.test(visible) && !text.replace(MARK_RE, '').includes(PAGE_NAME) && !/class="[^"]*\berror\b/.test(visible) &&
    !/[{}|<>]/.test(text) && text.replace(MARK_RE, '').length <= MAX_INLINE_LENGTH;
  return {
    text: inline ? text : null,
    marks: [...new Set([...text.matchAll(MARK_RE)].map((m) => Number(m[1])))],
    footnote: inline && !text && html.search(REFERENCE_RE) >= 0
  };
}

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
    this.names = new Map();   // apiUrl + language of the links → Map(name → { time, target, link, exists })
    this.shown = new Map();   // apiUrl → Map(call → { time, text, marks, footnote })
    this.wikis = {};
    for (const [lang, w] of Object.entries(lists.WIKIS || {})) {
      this.wikis[lang] = { remove: nameSet(w.REMOVE), inline: nameSet(w.INLINE), patterns: w.PATTERNS || [] };
    }
  }

  cacheOf(store, key) {
    if (!store.has(key)) store.set(key, new Map());
    return store.get(key);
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

  // name → { target: name after redirects, link: name of the template linked to it on the
  // Wikipedia of linkLang or null, exists }.
  // Names that could not be looked up come from an expired answer, or are left out.
  async lookup(apiUrl, names, linkLang = 'en') {
    const cache = this.cacheOf(this.names, apiUrl + ' ' + linkLang);
    // A template the Korean Wikipedia did not have may have been made since
    const missing = names.filter((n) => !this.isFresh(cache.get(n)) || (apiUrl === KO_API_URL && !cache.get(n).exists));
    try {
      for (const batch of chunks(missing)) {
        const found = await this.fetchNames(apiUrl, batch, linkLang);
        found.forEach((entry, name) => cache.set(name, { time: this.now(), ...entry }));
      }
    } catch (e) {
      this.onError('Error looking up templates of ' + apiUrl, e);
    }
    return new Map(names.filter((n) => cache.has(n)).map((n) => [n, cache.get(n)]));
  }

  async fetchNames(apiUrl, batch, linkLang) {
    const next = new Map();   // title → title it is normalized or redirected to
    const links = new Map();
    const missing = new Set();
    const ownLang = new URL(apiUrl).hostname.split('.')[0];
    const titleOf = (name) => 'Template:' + name;
    let cont = {};
    do {
      const data = await this.ask(apiUrl, {
        action: 'query',
        titles: batch.map(titleOf).join('|'),
        redirects: 1,
        ...(ownLang !== linkLang && { prop: 'langlinks', lllang: linkLang, lllimit: 'max' }),
        ...cont
      });
      [...(data.query.normalized || []), ...(data.query.redirects || [])].forEach((r) => next.set(r.from, r.to));
      (data.query.pages || []).forEach((p) => {
        if (p.missing) missing.add(p.title);
        if (p.langlinks && p.langlinks[0]) links.set(p.title, withoutNamespace(p.langlinks[0].title));
      });
      cont = data.continue;
    } while (cont);

    return new Map(batch.map((name) => {
      let title = titleOf(name);
      for (let i = 0; i < 5 && next.has(title); i++) title = next.get(title);
      return [name, { target: withoutNamespace(title), link: links.get(title) || null, exists: !missing.has(title) }];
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

  // Renders templates on their wiki. calls: '{{Name|…}}', with mark(n) for text to look for.
  // Map of call → {
  //   text: what it shows, when that is a short piece of a sentence, or null (boxes, tables,
  //     errors, long messages);
  //   marks: numbers of the marks that it shows;
  //   footnote: does it make a footnote and nothing else?
  // }. Not in the map: could not tell.
  async lookupShown(apiUrl, calls) {
    const cache = this.cacheOf(this.shown, apiUrl);
    const unique = [...new Set(calls)];
    const missing = unique.filter((c) => !this.isFresh(cache.get(c)));
    if (cache.size + missing.length > MAX_SHOWN) {
      for (const [call, entry] of cache) if (!this.isFresh(entry) || cache.size > MAX_SHOWN / 2) cache.delete(call);
    }
    const found = new Map(unique.filter((c) => cache.has(c)).map((c) => [c, cache.get(c)]));
    const batches = chunks(missing, RENDER_BATCH);
    const work = async () => {
      for (let batch = batches.shift(); batch; batch = batches.shift()) {
        try {
          const data = await this.ask(apiUrl, {
            action: 'parse',
            title: PAGE_NAME,
            contentmodel: 'wikitext',
            prop: 'text',
            disablelimitreport: 1,
            text: batch.map((call, i) => `<div>WvStart${i}W ${call} WvEnd${i}W</div>`).join('\n')
          });
          batch.forEach((call, i) => {
            const start = data.parse.text.indexOf(`WvStart${i}W`);
            const end = data.parse.text.indexOf(`WvEnd${i}W`);
            if (start < 0 || end < start) return;
            const entry = { time: this.now(), ...readShown(data.parse.text.slice(data.parse.text.indexOf('W', start + 7) + 1, end)) };
            cache.set(call, entry);
            found.set(call, entry);
          });
        } catch (e) {
          this.onError('Error rendering templates of ' + apiUrl, e);
        }
      }
    };
    await Promise.all(Array.from({ length: RENDER_PARALLEL }, work));
    return found;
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
    const linked = [...new Set([...found.values()].map((f) => f.link).filter(Boolean))];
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
      else if (f.link) en = enFound.has(f.link) ? enFound.get(f.link).target : f.link;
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
      const callOf = (target) => `{{${target}|${mark(1)}}}`;
      const shown = await this.lookupShown(apiUrl, [...inlineTargets.values()].map(callOf));
      // Unknown counts as wrapping: a stray note is better than a lost sentence
      inlineTargets.forEach((target, name) => {
        const answer = shown.get(callOf(target));
        if (!answer || answer.marks.length) actions.set(name, 'unwrap');
      });
    }
    return (name) => actions.get(upperFirst(name)) || null;
  }
}

module.exports = { MaintenanceTemplates, KO_API_URL, MARK_RE, mark, upperFirst };
