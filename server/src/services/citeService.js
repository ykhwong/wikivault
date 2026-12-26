const axios = require('axios');
const CONFIG = require('../config');
const { serverLogger } = require('../config/logger');
const { APIError } = require('../utils/errors');
const { requestWithRateLimiting } = require('../utils/rateLimiter');
const { templateMap } = require('../utils/textProcessor');
const { linkMap, readRef } = require('../utils/refMarkers');
const { apiUrlForHost, postWikiApi, fetchKoTemplateLinks, fetchLangLinksForBatch2, fetchNamespaceNames } = require('./wikiService');
const {
  readSource, footnotesOf, readBibliography, expandShort, isIncomplete, describe,
  linkTargets, koreanRef, templateNames
} = require('../utils/citeSentences');
const { SOURCE_WIKIS, withoutVariants } = require('../utils/citeLanguages');
const { ANSWER_SCHEMA, buildPrompt, readAnswer, combine, missingNumbers } = require('../utils/citeMatch');

// 출처 찾기: footnotes of the English, Japanese or Chinese article (SOURCE_WIKIS) for sentences
// of the Korean one. The models only say which of its sentences state the same (citeMatch.js);
// the footnotes are read from the page (citeSentences.js). Nothing here is certain enough to be saved without a person
// having opened the source.

const { CITE } = CONFIG;
const WIKI_BATCH = CONFIG.REQUEST.MAX_BATCH_SIZE;

/** An error with a word for the frontend */
function citeError(message, status, code) {
  return Object.assign(new APIError(message, status), { code });
}

/**
 * The newest version of a page of another Wikipedia, as sentences with footnotes.
 * @param {string} host one of SOURCE_WIKIS
 * @throws {APIError} code source_missing, no_footnotes or source_unavailable
 */
async function readSourcePage(host, title) {
  const apiUrl = apiUrlForHost(host);
  const wiki = SOURCE_WIKIS.get(host);
  const isEnglish = wiki.lang === 'en';
  // Kept a day by wikiService; never fails
  const namespaces = isEnglish ? null : fetchNamespaceNames(apiUrl);
  let page;
  try {
    const data = await postWikiApi(apiUrl, {
      action: 'query', prop: 'revisions', rvprop: 'ids|content', rvslots: 'main', redirects: 1, titles: title
    });
    page = data.query?.pages?.[0];
    if (!page) throw new Error(data.error?.info || 'No page in the answer');
  } catch (err) {
    serverLogger.warn('Cite: source page could not be read', { host, title, message: err.message, code: err.code });
    throw citeError('The source article could not be read.', 502, 'source_unavailable');
  }
  const revision = page.revisions?.[0];
  if (page.missing || page.invalid || !revision) {
    throw citeError('The source article does not exist.', 404, 'source_missing');
  }
  const wikitext = withoutVariants(revision.slots.main.content, wiki.lang);
  const names = await namespaces;
  const { sentences, markers } = readSource(wikitext, wiki.lang, names ? [...names.file, ...names.category] : undefined);
  if (!sentences.some((s) => s.refs.length)) {
    throw citeError('The source article has no footnotes in its text.', 422, 'no_footnotes');
  }
  // Where each named footnote is defined
  const named = new Map();
  markers.flat().forEach((ref) => {
    if (ref.key && ref.inner !== null && ref.inner.trim() && !named.has(ref.key)) named.set(ref.key, ref);
  });
  return {
    host,
    wiki,
    apiUrl,
    title: page.title,
    revid: revision.revid,
    url: `https://${host}/w/index.php?${new URLSearchParams({ title: page.title, oldid: revision.revid })}`,
    sentences,
    markers,
    named,
    books: readBibliography(wikitext)
  };
}

/** One question to a model. Its parsed answer, or null when it failed: the others go on. */
async function ask({ limiter, model, thinkingLevel, timeout }, prompt, tokens) {
  try {
    const generationConfig = { responseMimeType: 'application/json', responseSchema: ANSWER_SCHEMA };
    if (thinkingLevel) generationConfig.thinkingConfig = { thinkingLevel };
    const { data } = await requestWithRateLimiting(limiter, (apiKey) =>
      axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig },
        { headers: { 'x-goog-api-key': apiKey }, timeout }
      )
    );
    const usage = data.usageMetadata || {};
    tokens.in += usage.promptTokenCount || 0;
    tokens.out += (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0);
    const parts = data.candidates?.[0]?.content?.parts || [];
    return JSON.parse(parts.filter((p) => !p.thought).map((p) => p.text || '').join(''));
  } catch (err) {
    serverLogger.warn('Cite: a check failed', { model, thinkingLevel, message: err.message, code: err.code });
    return null;
  }
}

// The quick and the deep check have limiters of their own though they may use the same model:
// deep ones take many seconds, and would keep the quick ones waiting.
const QUICK = { limiter: 'cite-quick', model: CITE.QUICK_MODEL, thinkingLevel: 'minimal', timeout: CITE.QUICK_TIMEOUT_MS };
const SECOND = { limiter: 'cite-second', model: CITE.SECOND_MODEL, timeout: CITE.QUICK_TIMEOUT_MS };
const DEEP = { limiter: 'cite-deep', model: CITE.DEEP_MODEL, timeout: CITE.DEEP_TIMEOUT_MS };

/**
 * The footnotes of one source page, ready for the Korean Wikipedia. Looked up as they are
 * needed, each once; the same source has the same id throughout.
 */
class Footnotes {
  constructor(page) {
    this.page = page;
    this.byRaw = new Map();   // wikitext in the source page → footnote
    this.links = new Map();
    this.lookedUp = new Set();
    this.templates = fetchKoTemplateLinks(page.title, page.apiUrl)
      .then((lines) => templateMap(lines, CONFIG.TEMPLATES_TO_CLEANUP));
  }

  /** Ids of the footnotes of a marker */
  idsOf(marker) {
    const ids = this.page.markers[marker - 1].map((ref) => {
      const source = ref.inner === null || !ref.inner.trim() ? this.page.named.get(ref.key) : ref;
      if (!source) return null;
      if (!this.byRaw.has(source.raw)) {
        this.byRaw.set(source.raw, { id: `f${this.byRaw.size + 1}`, source, done: null });
      }
      return this.byRaw.get(source.raw).id;
    });
    return [...new Set(ids.filter(Boolean))];
  }

  /**
   * problem: why there is no wikitext to add. 'short': it names a book in short, and the
   * book was not found in the page; 'template': the Korean Wikipedia lacks a template of it.
   * Only for other wikis than the English one, whose templates the Korean ones are made after:
   * 'params': the Korean templates show an error for it; 'unchecked': whether they do could
   * not be found out, which is tried again when the footnote is asked for the next time.
   */
  async describe(ids) {
    const wanted = [...this.byRaw.values()].filter((f) => ids.has(f.id));
    const fresh = wanted.filter((f) => !f.done || f.done.problem === 'unchecked');
    if (fresh.length) {
      const templates = await this.templates;
      fresh.forEach((f) => { f.full = expandShort(f.source.raw, this.page.books); });
      await this.lookUpLinks(fresh.flatMap((f) => (f.full ? linkTargets(f.full) : [])));
      fresh.forEach((f) => { f.korean = f.full && koreanRef(f.full, templates, this.links, this.page.wiki.lang); });
      const missing = await missingOnKowiki(fresh.flatMap((f) => (f.korean ? templateNames(f.korean) : [])));
      fresh.forEach((f) => {
        f.inner = f.korean && readRef(f.korean).inner.trim();
        f.problem = !f.full || isIncomplete(readRef(f.full).inner) ? 'short'
          : templateNames(f.korean).some((name) => missing.has(name)) ? 'template' : null;
      });
      const open = fresh.filter((f) => !f.problem);
      if (open.length && this.page.wiki.lang !== 'en') {
        const problems = await problemsOnKowiki(open.map((f) => f.inner));
        open.forEach((f, i) => { f.problem = problems[i]; });
      }
      fresh.forEach((f) => {
        const { inner, problem } = f;
        f.done = {
          id: f.id,
          name: f.source.key ? f.source.key.split('\n')[1] : '',
          wikitext: problem ? null : `<ref>${inner}</ref>`,
          problem,
          ...describe(f.full ? readRef(f.full).inner : f.source.inner)
        };
      });
    }
    return wanted.map((f) => f.done);
  }

  async lookUpLinks(titles) {
    const batch = [...new Set(titles)].filter((t) => !this.lookedUp.has(t));
    batch.forEach((t) => this.lookedUp.add(t));
    for (let i = 0; i < batch.length; i += WIKI_BATCH) {
      const found = await fetchLangLinksForBatch2(batch.slice(i, i + WIKI_BATCH), true, 'ko', this.page.apiUrl);
      linkMap(Object.entries(found).map(([from, { ko }]) => `${from} → ${ko}`)).forEach((to, from) => this.links.set(from, to));
    }
  }
}

/** Those of the templates that the Korean Wikipedia does not have. None when it cannot be asked. */
async function missingOnKowiki(names) {
  const list = [...new Set(names)];
  const missing = new Set();
  try {
    for (let i = 0; i < list.length; i += WIKI_BATCH) {
      const batch = list.slice(i, i + WIKI_BATCH);
      const { query } = await postWikiApi(CONFIG.API.KO_WIKI_URL, { action: 'query', titles: batch.map((n) => '틀:' + n).join('|') });
      const normalized = new Map((query?.normalized || []).map((n) => [n.from, n.to]));
      const gone = new Set((query?.pages || []).filter((p) => p.missing).map((p) => p.title));
      batch.forEach((name) => { if (gone.has(normalized.get('틀:' + name) || '틀:' + name)) missing.add(name); });
    }
  } catch (err) {
    serverLogger.warn('Cite: Korean templates could not be looked up', { message: err.message, code: err.code });
  }
  return missing;
}

/**
 * How the Korean Wikipedia shows footnotes, before anyone puts them there. Its citation
 * templates mark what they cannot read with the class "error", mostly hidden from readers.
 * @param {string[]} inners contents of <ref> tags
 * @returns {Promise<(string|null)[]>} for each: null when all is well, or the problem
 */
async function problemsOnKowiki(inners) {
  try {
    const text = inners.map((inner, i) => `WVBEGIN${i}WV ${inner} WVEND${i}WV`).join('\n\n');
    const data = await postWikiApi(CONFIG.API.KO_WIKI_URL, {
      action: 'parse', title: '연습장', contentmodel: 'wikitext', prop: 'text', disablelimitreport: 1, disableeditsection: 1, text
    });
    if (!data.parse) throw new Error(data.error?.info || 'No text in the answer');
    return inners.map((inner, i) => {
      const from = data.parse.text.indexOf(`WVBEGIN${i}WV`);
      const to = data.parse.text.indexOf(`WVEND${i}WV`);
      // Swallowed by something left open
      if (from < 0 || to < from) return 'params';
      const html = data.parse.text.slice(from, to);
      if (/class="(?:[^"]* )?error[ "]/.test(html)) return 'params';
      return /class="new" title="틀:/.test(html) ? 'template' : null;
    });
  } catch (err) {
    serverLogger.warn('Cite: footnotes could not be tried on the Korean Wikipedia', { message: err.message, code: err.code });
    return inners.map(() => 'unchecked');
  }
}

/**
 * Compares the sentences in two steps, and sends each as soon as it is there.
 * @param {object} page readSourcePage()
 * @param {{ title: string, sentences: { id: string, text: string, section: string }[] }} korean
 * @param {(event: string, data: object) => void} send 'quick' { results, footnotes }, then
 *   'deep' { status, results, footnotes }. status: 'ok', 'partial' or 'failed', by how many
 *   sentences had the deep check. A quick check that failed altogether is not sent.
 * @returns {Promise<{ status: string, counts: object, tokens: { in: number, out: number } }>}
 *   status 'failed' when no model answered: nothing was sent then
 */
async function findSources(page, korean, send) {
  const tokens = { in: 0, out: 0 };
  const footnotes = new Footnotes(page);
  const batches = [];
  for (let i = 0; i < korean.sentences.length; i += CITE.BATCH_SIZE) {
    const sentences = korean.sentences.slice(i, i + CITE.BATCH_SIZE);
    const prompt = buildPrompt({ title: korean.title, sourceTitle: page.title, korean: sentences, sentences: page.sentences, wiki: page.wiki });
    const answer = (settings) => ask(settings, prompt, tokens)
      .then((json) => readAnswer(json, sentences.length, page.sentences.length));
    batches.push({ quick: answer(QUICK), second: answer(SECOND), deep: answer(DEEP) });
  }
  const answers = async (step) => (await Promise.all(batches.map((b) => b[step]))).flat();

  const payload = async (verdicts, checked) => {
    const used = new Set();
    const results = korean.sentences.map(({ id, text }, i) => {
      const found = verdicts[i];
      if (!found) return { id, verdict: 'unchecked', checked: false, note: '', missing: [], evidence: [] };
      const evidence = found.evidence.map((n) => {
        const { place, refs } = footnotesOf(page.sentences, n);
        const ids = [...new Set(refs.flatMap((marker) => footnotes.idsOf(marker)))];
        ids.forEach((f) => used.add(f));
        const { text: sentence, section } = page.sentences[n];
        return { text: sentence, section, place: ids.length ? place : null, footnotes: ids };
      });
      return {
        id,
        verdict: found.verdict,
        ...(found.unsure && { unsure: true }),
        checked: checked[i],
        note: found.note,
        missing: found.verdict === 'match' || found.verdict === 'partial' ? missingNumbers(text, evidence.map((e) => e.text)) : [],
        evidence
      };
    });
    return { results, footnotes: await footnotes.describe(used) };
  };

  const [quick, second] = await Promise.all([answers('quick'), answers('second')]);
  const first = quick.map((q, i) => combine(q, second[i], false));
  if (first.some(Boolean)) send('quick', await payload(first, first.map(() => false)));

  const deep = await answers('deep');
  const done = deep.filter(Boolean).length;
  const last = deep.map((d, i) => (d ? combine(d, second[i], true) : first[i]));
  if (!last.some(Boolean)) return { status: 'failed', counts: {}, tokens };
  const status = done === deep.length ? 'ok' : done ? 'partial' : 'failed';
  send('deep', { status, ...await payload(last, deep.map(Boolean)) });
  const count = (verdict) => last.filter((r) => r && r.verdict === verdict).length;
  return {
    status: status === 'failed' ? 'quick_only' : status,
    counts: { match_count: count('match'), partial_count: count('partial'), conflict_count: count('conflict') },
    tokens
  };
}

module.exports = { citeError, readSourcePage, findSources };
