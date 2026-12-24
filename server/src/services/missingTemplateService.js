const { KO_API_URL, MARK_RE, mark, upperFirst } = require('./maintenanceTemplateService');
const {
  parseTemplates, readTemplate, removeTemplates, renameTemplates, normalizeTemplateName
} = require('../utils/textProcessor');
const { readRef, findRefTags, restoreLostRefs } = require('../utils/refMarkers');

// Takes the templates that the Korean Wikipedia does not have out of a page before it is
// translated. A template is there when it exists under the name used in the page, under its
// name after redirects, or as the Korean page of its interlanguage link; in the last two
// cases it gets that name.
//
// Of the others, each is rendered on the source Wikipedia, to keep the text of the article:
//   - one that shows a piece of a sentence is replaced with it: {{color|red|text}} → text,
//     {{7e|arrondissement}} → 7e arrondissement
//   - of a box or a table only its longer unnamed parameters stay, if it shows them
//   - one with named parameters only is an infobox or the like: removed without a look
// Whatever cannot be looked up stays.

// A parameter up to this long and without markup is rendered as it is (numbers, settings);
// a mark stands for the others, whose wikitext takes its place afterwards
const MAX_PLAIN_LENGTH = 40;
// A footnote with fewer letters and digits than this has lost its source
const MIN_FOOTNOTE_LENGTH = 10;

class MissingTemplates {
  // wiki: the MaintenanceTemplates whose lookups (and their cache) are used
  constructor({ wiki }) {
    this.wiki = wiki;
    this.words = new Map();   // apiUrl → { time, words }
  }

  // Names in braces that are not templates: {{!}}, {{PAGENAME}}, {{CURRENTYEAR}}…
  async magicWords(apiUrl) {
    const cached = this.words.get(apiUrl);
    if (this.wiki.isFresh(cached)) return cached.words;
    const { query } = await this.wiki.ask(apiUrl, { action: 'query', meta: 'siteinfo', siprop: 'magicwords|variables' });
    const variables = new Set(query.variables);
    const words = new Set(query.magicwords.filter((w) => variables.has(w.name))
      .flatMap((w) => w.aliases).map(normalizeTemplateName));
    this.words.set(apiUrl, { time: this.wiki.now(), words });
    return words;
  }

  /**
   * What to do with the templates of a page.
   * known: Map of normalized name → Korean name of templates that are renamed anyway (templateMap)
   * Returns { actionOf: for removeTemplates, renames: for renameTemplates }.
   */
  async decide(text, apiUrl, known) {
    const words = await this.magicWords(apiUrl);
    const used = new Map();   // name → its uses: [params]
    const visit = (nodes) => nodes.forEach((node) => {
      const { name, params } = readTemplate(text, node);
      const key = normalizeTemplateName(name);
      if (key && !words.has(key) && !known.has(key)) {
        const title = upperFirst(name);
        used.set(title, [...(used.get(title) || []), params]);
      }
      visit(node.children);
    });
    visit(parseTemplates(text));

    const names = [...used.keys()];
    const found = await this.wiki.lookup(KO_API_URL, names, 'ko');
    const absent = names.filter((n) => found.has(n) && !found.get(n).exists);
    const source = await this.wiki.lookup(apiUrl, absent, 'ko');
    const renames = new Map();
    const unlinked = new Map();   // name → name after redirects
    for (const name of absent) {
      const page = source.get(name);
      if (!page) continue;
      const ko = page.link || known.get(normalizeTemplateName(page.target));
      if (ko) renames.set(normalizeTemplateName(name), ko);
      else unlinked.set(name, page.target);
    }

    const redirected = [...unlinked].filter(([name, target]) => name !== target);
    const targets = [...new Set(redirected.map(([, target]) => target))];
    const onKo = await this.wiki.lookup(KO_API_URL, targets, 'ko');
    for (const [name, target] of redirected) {
      if (onKo.has(target) && !onKo.get(target).exists) continue;
      unlinked.delete(name);
      if (onKo.has(target)) renames.set(normalizeTemplateName(name), target);
    }

    const callOf = (target, params) => (isNamedOnly(text, params) ? null : templateCall(text, target, params));
    const calls = [...unlinked].flatMap(([name, target]) => used.get(name).map((params) => callOf(target, params)));
    const shown = await this.wiki.lookupShown(apiUrl, calls.filter(Boolean).map((c) => c.call));

    // For the same text as decide(), or a part of it (a footnote): params are read from it
    const actionOf = (name, params, source) => {
      const target = unlinked.get(upperFirst(name));
      if (!target) return null;
      if (isNamedOnly(source, params)) return 'remove';
      const { call, marked } = templateCall(source, target, params);
      const answer = shown.get(call);
      // Its text would be lost, or land in the middle of a sentence
      if (!answer || answer.footnote) return null;
      if (answer.text !== null) {
        // Odd items are the numbers of marks
        return answer.text.split(MARK_RE).map((part, i) => (i % 2 ? params.get(marked[part - 1]) : part));
      }
      return answer.marks.map((n) => marked[n - 1]).filter((key) => /^\d+$/.test(key))
        .flatMap((key, i) => (i ? ['\n', params.get(key)] : [params.get(key)]));
    };
    return { actionOf, renames };
  }

  /** The text without those templates. Never rejects: when the API fails they stay. */
  async clean(text, apiUrl, known = new Map()) {
    try {
      const { actionOf, renames } = await this.decide(text, apiUrl, known);
      const cleaned = renameTemplates(removeOutsideSources(text, actionOf), renames);
      return cleaned.trim() ? cleaned : text;
    } catch (e) {
      this.wiki.onError('Error looking up templates missing on the Korean Wikipedia', e);
      return text;
    }
  }
}

// Has a template parameters, but no unnamed ones?
function isNamedOnly(text, params) {
  return params.size > 0 &&
    ![...params].some(([key, p]) => /^\d+$/.test(key) && text.slice(p.start, p.end).trim());
}

// A use of a template to render: { call: '{{Name|1=…}}', marked: the parameters that got a
// mark; mark(n) stands for marked[n - 1] }
function templateCall(text, target, params) {
  const marked = [];
  let call = '{{' + target;
  for (const [key, { start, end }] of params) {
    if (/[<>[\]{}|]/.test(key)) continue;
    let value = text.slice(start, end).trim();
    if (value.length > MAX_PLAIN_LENGTH || /[<>[\]{}|~\n]|''/.test(value)) value = mark(marked.push(key));
    call += '|' + key + '=' + value;
  }
  return { call: call + '}}', marked };
}

// removeTemplates, but footnotes keep their sources: a template that is all there is in a
// footnote stays, and a named footnote defined in a removed template moves to its next use
function removeOutsideSources(text, actionOf) {
  const cleanRef = (raw) => {
    const cleaned = removeTemplates(raw, (name, node, params) => actionOf(name, params, raw));
    const left = (readRef(cleaned).inner || '').match(/[\p{L}\p{N}]/gu) || [];
    return left.length < MIN_FOOTNOTE_LENGTH ? raw : cleaned;
  };
  const definitions = findRefTags(text).filter(({ ref }) => ref.inner !== null);
  const kept = definitions.filter(({ ref }) => cleanRef(ref.raw) === ref.raw);
  const out = removeTemplates(text, (name, node, params) =>
    (kept.some((r) => node.start >= r.start && node.end <= r.end) ? null : actionOf(name, params, text)),
  { dropEmptyItems: true });
  return restoreLostRefs(text, out, cleanRef);
}

module.exports = { MissingTemplates };
