const { extractRefs, convertRef } = require('./refMarkers');
const { parseTemplates, readTemplate, removeTemplates, normalizeTemplateName } = require('./textProcessor');
const { endSections, isWide, templateText: ownTemplateText, plainCitations } = require('./citeLanguages');

// The source page of 출처 찾기 (citeService) as numbered sentences with their footnotes.
// Pure functions. The model only ever gets the sentences; which footnotes belong to one is
// decided here, and their wikitext is copied from the page. What differs by language is in
// citeLanguages.js.

// A full stop after these does not end a sentence: initials ("Lyndon B. Johnson"), titles,
// "No. 31". Not Jr., Inc. or U.S., which often do end one.
const ABBREVIATION_RE = /(?:^|[\s("“'‘[])(?:[A-Z]|No|Nos|St|Dr|Mr|Mrs|Ms|Prof|Gen|Col|Lt|Capt|Sgt|Maj|Adm|Rev|Hon|Fr|Sen|Rep|Gov|vs|approx|ca|c|cf|Vol|pp|p|fig|e\.g|i\.e)\.$/;

// Templates whose text is part of the sentence they are in: which unnamed parameters show it
const FIRST = new Set(['nowrap', 'nobr', 'small', 'abbr', 'as of', 'circa', 'c.', 'blockquote', 'quote', 'quotation', 'em', 'strong', 'sic', 'interlanguage link', 'ill', 'illm', 'nihongo']);
const SECOND = new Set(['lang', 'color', 'convert between']);

function templateText(name, text, params, lang) {
  const n = normalizeTemplateName(name);
  const at = (key) => (params.has(key) ? [{ start: params.get(key).start, end: params.get(key).end }] : []);
  const own = ownTemplateText(lang, n, at);
  if (own) return own;
  if (n === 'convert' || n === 'cvt') return [...at('1'), ' ', ...at('2')];
  if (SECOND.has(n)) return at('2');
  if (n === 'langx' || n === 'transliteration' || n === 'transl') return params.has('3') ? at('3') : at('2');
  if (FIRST.has(n) || n.startsWith('lang-')) return params.has('1') ? at('1') : at('text');
  if (n === 'snd' || n === 'spaced ndash' || n === 'ndash' || n === 'spnd') return [' – '];
  return 'remove';
}

/** {{r|name|name2}} as the <ref> tags it stands for: extractRefs knows only those */
function expandNamedRefs(text) {
  return removeTemplates(text, (name, node, params) => {
    if (normalizeTemplateName(name) !== 'r') return null;
    return [...params].filter(([key]) => /^\d+$/.test(key))
      .map(([, p]) => text.slice(p.start, p.end).trim()).filter((v) => v && !/["<>]/.test(v))
      .map((v) => `<ref name="${v}"/>`);
  });
}

/**
 * Wikitext without tables, files, templates and markup; the markers of footnotes stay.
 * hidden: names of the namespaces whose links show no text there (files, categories)
 */
function plainText(text, markerRe, lang, hidden) {
  let out = text.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(gallery|math|chem|timeline|syntaxhighlight|imagemap|score)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    // Notes in sentences (extractRefs leaves them) are no part of the text around them
    .replace(/<ref\b[^>]*\/>|<ref\b[^>]*>[\s\S]*?<\/ref\s*>/gi, (tag) => (tag.search(markerRe) === 0 ? tag : ''));
  out = removeTemplates(out, (name, node, params) => templateText(name, out, params, lang));
  const untilStable = (re) => {
    for (let before = null; before !== out;) {
      before = out;
      out = out.replace(re, '');
    }
  };
  untilStable(/^[ \t:]*\{\|(?:(?!^[ \t:]*\{\|)[\s\S])*?^[ \t]*\|\}/gm);
  untilStable(/\{\{[^{}]*\}\}/g);   // what has no name, such as {{{1|}}} or parser functions
  const names = hidden.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ _]+/g, '[ _]+')).join('|');
  untilStable(new RegExp(`\\[\\[\\s*(?:${names})\\s*:(?:[^[\\]]|\\[\\[[^[\\]]*\\]\\]|\\[[^[\\]]*\\])*\\]\\]`, 'gi'));
  return out.replace(/\[\[(?:[^[\]|]*\|)?([^[\]]*)\]\]/g, '$1')
    .replace(/\[(?:https?:)?\/\/\S+\s*([^\]]*)\]/gi, '$1')
    .replace(/'{2,}/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?!ref\b)[a-z][^<>]*>/gi, '')
    .replace(/&nbsp;|&thinsp;/g, ' ').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&amp;/g, '&')
    .replace(/\(\s*[,;]*\s*\)/g, '');
}

const OPENING = '「『（(【〔［《〈“‘';
const CLOSING = '」』）)】〕］》〉”’';

/**
 * The sentences of a Japanese or Chinese paragraph: they end with 。 and no space. One inside
 * quotation marks or brackets does not end the sentence around it, unless a footnote follows.
 */
function splitWide(paragraph, marker) {
  const markers = new RegExp(`(?:\\s*${marker})*`, 'y');
  const isStop = (i) => {
    const next = paragraph[i + 1] || '';
    if (paragraph[i] === '。' || paragraph[i] === '｡') return true;
    if (paragraph[i] === '．') return !/[\d０-９]/.test(next);
    // Names have these too: 「けいおん！」, モーニング娘！は
    return /[！？]/.test(paragraph[i]) && !/[！？はがのをにとでもやへ、，,]/.test(next);
  };
  const split = (nested) => {
    const out = [];
    let from = 0;
    let depth = 0;
    for (let i = 0; i < paragraph.length; i++) {
      const c = paragraph[i];
      if (nested && OPENING.includes(c)) depth++;
      const closes = CLOSING.includes(c);
      if (closes && depth) depth--;
      const quoted = closes && i > 0 && isStop(i - 1);
      if (depth || !(quoted || isStop(i))) continue;
      markers.lastIndex = i + 1;
      const found = markers.exec(paragraph)[0];
      if (quoted && !found.trim()) continue;
      const end = i + 1 + found.length;
      out.push(paragraph.slice(from, end));
      from = end;
      i = end - 1;
    }
    if (from < paragraph.length) out.push(paragraph.slice(from));
    // A bracket that is never closed: as if there were none
    return depth ? split(false) : out;
  };
  return split(true);
}

/** The sentences of a paragraph, the markers after a full stop included */
function splitSentences(paragraph, marker) {
  const parts = paragraph.split(new RegExp(`(?<=[.!?]["”’')\\]]*(?:\\s*${marker})*)\\s+(?=["“‘'(\\[]?[\\p{Lu}\\d])`, 'u'));
  return parts.reduce((out, part) => {
    if (out.length && ABBREVIATION_RE.test(out[out.length - 1])) out[out.length - 1] += ' ' + part;
    else out.push(part);
    return out;
  }, []);
}

const HIDDEN_NAMESPACES = ['File', 'Image', 'Category'];

/**
 * @param {string} wikitext of a page of a Wikipedia (Chinese: after withoutVariants)
 * @param {string} [lang] of that Wikipedia: 'en', 'ja' or 'zh'
 * @param {string[]} [hidden] its names of the namespaces of files and categories
 * @returns {{ sentences: { text: string, section: string, paragraph: number, refs: number[] }[],
 *   markers: object[][] }} refs: numbers of markers (extractRefs), from 1
 */
function readSource(wikitext, lang = 'en', hidden = HIDDEN_NAMESPACES) {
  const refs = extractRefs(expandNamedRefs(wikitext), lang);
  const marker = `<ref name="${refs.prefix}\\d+"/>`;
  const number = new RegExp(`<ref name="${refs.prefix}(\\d+)"/>`, 'g');
  const endSection = endSections(lang);
  const split = isWide(lang) ? (text) => splitWide(text, marker).flatMap((s) => splitSentences(s, marker)) : (text) => splitSentences(text, marker);
  const sentences = [];
  let section = '';
  let paragraph = 0;
  let skipped = 0;   // level of the heading whose section is left out
  for (const line of plainText(refs.text, new RegExp(marker), lang, hidden).split('\n')) {
    const heading = /^(={1,6})\s*(.+?)\s*\1\s*$/.exec(line.trim());
    if (heading) {
      const level = heading[1].length;
      const title = heading[2].replace(number, '').trim();
      if (!skipped || level <= skipped) skipped = endSection.test(title) ? level : 0;
      section = title;
      continue;
    }
    const text = line.replace(/^[*#:;\s]+/, '').replace(/\s+/g, ' ').trim();
    if (skipped || !text) continue;
    paragraph++;
    for (const part of split(text)) {
      const found = [...new Set([...part.matchAll(number)].map((m) => Number(m[1])))];
      const plain = part.replace(number, '').replace(/\s+([,.;:)])/g, '$1').replace(/\s+/g, ' ').trim();
      const previous = sentences[sentences.length - 1];
      if (/[\p{L}\d]/u.test(plain)) sentences.push({ text: plain, section, paragraph, refs: found });
      else if (previous && previous.paragraph === paragraph) previous.refs = [...new Set([...previous.refs, ...found])];
    }
  }
  return { sentences, markers: refs.markers };
}

/**
 * The footnotes for a sentence: its own ('sentence'), else the next ones in its paragraph
 * ('paragraph'), which by custom may stand for the sentences before them too.
 * @param {number} index of sentences
 * @returns {{ place: 'sentence'|'paragraph'|null, refs: number[] }}
 */
function footnotesOf(sentences, index) {
  const { paragraph, refs } = sentences[index];
  if (refs.length) return { place: 'sentence', refs };
  for (let i = index + 1; i < sentences.length && sentences[i].paragraph === paragraph; i++) {
    if (sentences[i].refs.length) return { place: 'paragraph', refs: sentences[i].refs };
  }
  return { place: null, refs: [] };
}

//#region Shortened footnotes ({{sfn|Harvey|1990|p=3}})

const SHORT_RE = /^(?:sfn(?:p|m|mp|b|nb|s)?|snf|sfb|shortened footnote(?: template)?|harv(?:nb|p|np|txt|col|colnb|coltxt|ard citation(?: no brackets| text)?)?)$/;
const isShort = (name) => SHORT_RE.test(normalizeTemplateName(name));

/** Name and parameters (trimmed text) of every template of a text, nested ones too: [{ name, get, node }] */
function readAll(text) {
  const out = [];
  const visit = (nodes) => nodes.forEach((node) => {
    const { name, params } = readTemplate(text, node);
    const get = (...keys) => {
      for (const key of keys) {
        const p = params.get(key);
        const value = p && text.slice(p.start, p.end).replace(/<!--[\s\S]*?-->/g, '').trim();
        if (value) return value;
      }
      return '';
    };
    if (name) out.push({ name, get, params, node });
    visit(node.children);
  });
  visit(parseTemplates(text));
  return out;
}

const unlink = (text) => text.replace(/\[\[(?:[^[\]|]*\|)?([^[\]]*)\]\]/g, '$1').replace(/''+/g, '').trim();
const anchor = (names, year) => names.map((n) => unlink(n).replace(/\s+/g, ' ').toLowerCase()).concat(String(year).toLowerCase()).join('|');
const YEAR_RE = /\b(\d{3,4}[a-z]?)\b(?!.*\b\d{3,4}[a-z]?\b)/;

/**
 * The books and papers of a page by what a shortened footnote names: Map of anchor → template.
 * Templates for one work ({{Encyclopaedia Iranica|last=…}}) may set the year themselves: those
 * are kept by their authors only, with an empty year.
 */
function readBibliography(wikitext) {
  const books = new Map();
  for (const { name, get, node } of readAll(wikitext)) {
    if (isShort(name)) continue;
    const isCite = /^(?:cite |citation$)/.test(normalizeTemplateName(name));
    const raw = wikitext.slice(node.start, node.end);
    const add = (key) => { if (key && !books.has(key)) books.set(key, raw); };
    // |ref={{harvid|Name|Year}} says it outright
    const own = readAll(get('ref')).find((t) => /^(?:harvid|sfnref)$/.test(normalizeTemplateName(t.name)));
    if (own) {
      const values = [...own.params.keys()].filter((k) => /^\d+$/.test(k)).map((k) => own.get(k)).filter(Boolean);
      if (values.length) add(anchor(values.slice(0, -1), values[values.length - 1]));
    }
    const people = (kind) => {
      const names = [];
      for (let i = 1; i <= 4; i++) {
        const n = kind === 'editor'
          ? get(`editor-last${i}`, `editor${i}-last`, ...(i === 1 ? ['editor-last', 'editor-surname', 'editor', 'editor1'] : [`editor${i}`]))
          : get(`last${i}`, `author${i}-last`, `author-last${i}`, `surname${i}`, ...(i === 1 ? ['last', 'author-last', 'surname', 'author', 'author1', 'authors'] : [`author${i}`]));
        if (!n) break;
        names.push(n);
      }
      return names;
    };
    if (!isCite && !get('last', 'last1')) continue;   // not about a source
    const authors = people('author');
    const names = authors.length ? authors : people('editor');
    const year = (YEAR_RE.exec(get('year')) || YEAR_RE.exec(get('date')) || [])[1];
    if (year) add(anchor(names, year));
    if (get('year')) add(anchor(names, get('year')));   // "1951–1954"
    if (!year && !isCite) add(anchor(names, ''));
  }
  return books;
}

const findBook = (books, { names, year }) => books.get(anchor(names, year)) || books.get(anchor(names, ''));

/** What a shortened footnote names: [{ names, year, page: { name, value } or null }] */
function shortTargets({ name, get, params }) {
  const several = /^sfnmp?$/.test(normalizeTemplateName(name));
  const targets = [];
  const unnamed = [...params.keys()].filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b).map((k) => get(k)).filter(Boolean);
  // {{sfnm|Barton|2004|1p=103|Kennedy|1996|2p=300}}: a year ends each of them
  const groups = [[]];
  if (several) unnamed.forEach((v) => {
    groups[groups.length - 1].push(v);
    if (/^\d{3,4}[a-z]?$/.test(v)) groups.push([]);
  });
  for (let n = 1; n <= (several ? 9 : 1); n++) {
    const pre = several ? String(n) : '';
    let names;
    let year;
    if (several) {
      names = ['a1', 'a2', 'a3', 'a4'].map((a) => get(pre + a)).filter(Boolean);
      year = get(pre + 'y');
      const group = groups[n - 1] || [];
      if (!names.length && group.length) {
        names = group.slice(0, -1);
        year = group[group.length - 1];
      }
      if (!names.length) break;
    } else {
      names = unnamed.slice(0, -1);
      year = unnamed[unnamed.length - 1] || '';
    }
    const pages = [['page', get(pre + 'p', pre + 'page')], ['pages', get(pre + 'pp', pre + 'pages')], ['at', get(pre + 'loc', pre + 'at')]];
    const page = pages.find(([, value]) => value);
    targets.push({ names, year, page: page ? { name: page[0], value: page[1] } : null });
  }
  return targets;
}

/** The template of a book for one footnote: with the page cited, and without its own anchor */
function citeWithPage(raw, page) {
  const node = parseTemplates(raw)[0];
  const drop = page ? /^(?:p|pp|page|pages|at|ref)$/i : /^ref$/i;
  const { list } = readTemplate(raw, node);
  let out = raw;
  [...list].reverse().forEach((p) => {
    if (p.key && drop.test(p.key)) out = out.slice(0, p.start) + out.slice(p.value.end);
  });
  return page ? out.replace(/\s*\}\}$/, `|${page.name}=${page.value}}}`) : out;
}

/**
 * A footnote with its shortened references written out, so it needs no entry in a list of
 * books. Returns null when a book is not found.
 * @param {string} raw <ref>…</ref> with content, or a template such as {{sfn}}
 * @param {Map<string, string>} books readBibliography()
 */
function expandShort(raw, books) {
  const short = readAll(raw).filter((t) => isShort(t.name));
  if (!short.length) return raw;
  let out = raw;
  for (const t of short.reverse()) {
    const cites = shortTargets(t).map((target) => {
      const book = target.names.length && findBook(books, target);
      return book ? citeWithPage(book, target.page) : false;
    });
    if (!cites.length || cites.includes(false)) return null;
    out = out.slice(0, t.node.start) + cites.join('; ') + out.slice(t.node.end);
  }
  return /^<ref\b/i.test(out) ? out : `<ref>${out}</ref>`;
}

//#endregion

/** A footnote that names a book only in short ("Harvey (1990), p. 3"), which no one can look up without its list of books */
function isIncomplete(inner) {
  const text = inner.trim();
  if (/\{\{|https?:\/\/|\bisbn\b|\bdoi\b|''|["“«『「《]/i.test(text)) return false;
  return unlink(text).length < 80;
}

/** What a footnote cites, for showing it: plain texts, '' when unknown */
function describe(inner) {
  const cite = readAll(inner).find(({ get }) => get('title', 'url', 'chapter', '제목', 'wstitle'));
  const text = (value) => unlink(value).replace(/<[^>]*>/g, '').replace(/\{\{[^{}]*\}\}/g, ' ').replace(/\s+/g, ' ').trim();
  const link = (/https?:\/\/[^\s|}\]<>"]+/i.exec(inner) || [''])[0];
  if (!cite) {
    const short = readAll(inner).filter((t) => isShort(t.name)).flatMap(shortTargets);
    if (short.length) {
      return { title: short.map((s) => [...s.names, s.year].map(text).filter(Boolean).join(', ')).join('; '), author: '', work: '', date: '', page: short.map((s) => (s.page ? text(s.page.value) : '')).filter(Boolean).join('; '), url: '' };
    }
    return { title: text(inner.replace(/\[(?:https?:)?\/\/\S+\s*([^\]]*)\]/gi, '$1').replace(/https?:\/\/\S+/gi, '')), author: '', work: '', date: '', page: '', url: link };
  }
  const { get } = cite;
  const url = get('url', 'chapter-url');
  return {
    title: text(get('title', 'script-title', 'chapter', 'wstitle')),
    author: text(get('author', 'author1', 'authors') || [get('last', 'last1', 'author1-last'), get('first', 'first1', 'author1-first')].filter(Boolean).join(', ')),
    work: text(get('work', 'website', 'newspaper', 'journal', 'magazine', 'publisher')),
    date: text(get('date', 'year')),
    page: text(get('page', 'pages', 'at')),
    url: /^https?:\/\//i.test(url) ? url : link || (get('doi') ? 'https://doi.org/' + get('doi') : '')
  };
}

const LINK_RE = /\[\[([^[\]|]+)(?:\|([^[\]]*))?\]\]/g;
const LINK_PARAM_RE = /\|\s*[a-z]+\d*-?link\d*\s*=\s*([^|{}[\]<>\n]*[^|{}[\]<>\s])/gi;
const pageOf = (target) => target.replace(/#.*$/s, '').replace(/[\s_]+/g, ' ').trim();

/** Pages that a footnote links to, also by |author-link=: the titles to look up for koreanRef */
function linkTargets(raw) {
  return [...raw.matchAll(LINK_RE), ...raw.matchAll(LINK_PARAM_RE)].map((m) => pageOf(m[1])).filter(Boolean);
}

// Parameters of the English citation templates that the Korean module
// (모듈:Citation/CS1/Whitelist, 2026-12) reports as unknown: another name, or null to leave them out
const UNKNOWN_PARAMS = new Map([
  ['orig-date', 'orig-year'], ['author-given', 'given'], ['author-surname', 'surname'],
  ...['quote-page', 'quote-pages', 'trans-quote', 'script-quote', 'title-note', 'article-number', 'medrxiv', 'sbn',
    'pmc-embargo-date', 'ssrn-access', 'chapter-url-access', 'section-url-access', 'script-map', 'script-encyclopedia',
    'script-encyclopaedia', 'trans-encyclopedia', 'trans-encyclopaedia', 'display-subjects'].map((name) => [name, null])
]);
const PARAM_RE = /\|(\s*)([a-z-]+?)(\d*)(\s*=)((?:[^|{}[\]]|\{\{[^{}]*\}\}|\[\[[^[\]]*\]\]|\[[^[\]]*\])*)(?=\||\}\})/gi;

function koreanParams(text) {
  return text.replace(PARAM_RE, (all, space, name, number, equals, value) => {
    const key = name.toLowerCase();
    if (!UNKNOWN_PARAMS.has(key)) return all;
    const other = UNKNOWN_PARAMS.get(key);
    return other ? `|${space}${other}${number}${equals}${value}` : '';
  });
}

/**
 * A footnote for the Korean Wikipedia: convertRef, but without the links that have no
 * Korean page (a translation keeps those; here they would only be red links), and without
 * parameters that the Korean templates do not know.
 * @param {Map<string, string>} templates templateMap()
 * @param {Map<string, string>} links linkMap()
 * @param {string} [lang] of the Wikipedia it is from
 */
function koreanRef(raw, templates, links, lang = 'en') {
  const has = (target) => {
    const page = pageOf(target);
    return links.has(page.charAt(0).toUpperCase() + page.slice(1));
  };
  const known = plainCitations(raw, lang)
    .replace(LINK_RE, (all, target, label) => (has(target) ? all : label || target))
    .replace(LINK_PARAM_RE, (all, target) => (has(target) ? all : ''));
  return koreanParams(convertRef(known, templates, links));
}

/** Names of the templates of a text, nested ones too */
const templateNames = (text) => [...new Set(readAll(text).map((t) => t.name))];

module.exports = {
  readSource, footnotesOf, readBibliography, expandShort, isIncomplete, describe,
  linkTargets, koreanRef, templateNames
};
