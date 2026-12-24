const { OPAQUE_RE, parseTemplates, readTemplate, normalizeTemplateName, renameTemplates } = require('./textProcessor');

// Footnotes are not sent to the model: they are long, and nothing in them is translated
// but template names and links, which need no model.
//   1. extractRefs: each run of <ref>…</ref>, <ref name="…"/> and {{sfn}} becomes one short
//      marker, <ref name="WV12"/>. Footnotes that explain something in sentences stay in the text.
//   2. convertRef: Korean names of the templates and links in a footnote.
//   3. RefStream: puts the footnotes back into the model's answer while it is streamed.

const HAS_GROUP_RE = /\sgroup\s*=/i;
// Longer than this without its templates, links and titles, a footnote is an explanation
const PROSE_LENGTH = 100;

// {{Sfn}}, {{Sfnp}}, {{Sfnm}}, {{Sfnmp}} and their redirects: templates that make a footnote.
// Not {{Harvnb}} or {{Sfnref}}, which make text or an anchor.
const SFN_TEMPLATES = new Set([
  'sfn', 'sfnp', 'sfnm', 'sfnmp', 'sfb', 'sfnb', 'sfnnb', 'sfnmnb', 'sfnpm', 'sfns', 'snf', 'sfn-1',
  'shortened footnote', 'shortened footnote template'
]);
// Names that mean this on some Wikipedias only
const SFN_TEMPLATES_OF = {
  en: new Set(['sf', 'hf']),
  es: new Set(['harvnp', 'harvref', 'harvnphp']),
  ru: new Set(['harvnp', 'odn', 'ыат'])
};

function attribute(openTag, name) {
  const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i')
    .exec(openTag.replace(/\/?>$/, ' >'));
  return m ? (m[1] ?? m[2] ?? m[3]).trim() : '';
}

// A footnote as the wiki reads it: { raw, open: its opening tag, inner: null when self-closing,
// key: its group and name, or null when it has no name }
function readRef(raw) {
  const open = raw.slice(0, raw.indexOf('>') + 1);
  const name = attribute(open, 'name');
  return {
    raw,
    open,
    inner: open.endsWith('/>') ? null : raw.slice(open.length).replace(/<\/ref\s*>$/i, ''),
    key: name ? attribute(open, 'group') + '\n' + name : null
  };
}

// Does a <ref> hold sentences to translate, not only the source of a statement?
// When in doubt the answer is yes: such a footnote is only sent to the model.
function isExplanation(ref) {
  return ref.inner !== null && (HAS_GROUP_RE.test(ref.open) || isProse(ref.inner));
}

function isProse(text) {
  parseTemplates(text).reverse().forEach((t) => {
    text = text.slice(0, t.start) + text.slice(t.end);
  });
  text = text
    .replace(/<!--[\s\S]*?-->|<[^>]*>/g, '')
    .replace(/\[(?:https?:)?\/\/[^\]]*\]|https?:\/\/\S+/gi, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/''+[^']+''+|"[^"]*"|“[^”]*”|„[^“”]*[“”]|«[^»]*»/g, '')
    .replace(/\s+/g, ' ').trim();
  // Chinese and Japanese say the same in about half as many characters
  const wide = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu) || []).length;
  return text.length + wide > PROSE_LENGTH;
}

// The {{sfn}} templates of a text, in order: [{ start, end, ref }], ref as from readRef
function findSfn(text, lang) {
  const local = SFN_TEMPLATES_OF[lang];
  const out = [];
  const visit = (nodes) => nodes.forEach((node) => {
    const name = normalizeTemplateName(readTemplate(text, node).name);
    if (!SFN_TEMPLATES.has(name) && !(local && local.has(name))) {
      visit(node.children);
      return;
    }
    const raw = text.slice(node.start, node.end);
    // Free text after the source: |ps=, |loc=
    const note = /\|\s*(?:ps|postscript|loc)\s*=([\s\S]*)\}\}$/.exec(raw);
    if (note && isProse(note[1])) return;
    out.push({ start: node.start, end: node.end, ref: { raw, open: '', inner: raw, key: null } });
  });
  visit(parseTemplates(text));
  return out;
}

// The <ref> tags of a text, in order: [{ start, end, ref }]
function findRefTags(text) {
  // As in MediaWiki, the tag ends at the first ">" and the footnote at the first "</ref>"
  const re = new RegExp(OPAQUE_RE.source + '|<ref(?=[\\s/>])(?:[^>]*\\/>|[^>]*>[\\s\\S]*?<\\/ref\\s*>)', 'gi');
  return [...text.matchAll(re)].filter((m) => /^<ref/i.test(m[0]))
    .map((m) => ({ start: m.index, end: m.index + m[0].length, ref: readRef(m[0]) }));
}

/**
 * After templates or files were taken out of text, which left out: named footnotes that were
 * defined in one of them move to their next use. clean(raw): such a footnote as it goes there.
 */
function restoreLostRefs(text, out, clean = (raw) => raw) {
  const refs = findRefTags(out);
  const lost = new Map();   // key → the footnote
  findRefTags(text).forEach(({ ref }) => { if (ref.key && ref.inner !== null) lost.set(ref.key, ref.raw); });
  refs.forEach(({ ref }) => { if (ref.inner !== null) lost.delete(ref.key); });
  let result = '';
  let pos = 0;
  for (const { start, end, ref } of refs) {
    if (!lost.has(ref.key)) continue;
    result += out.slice(pos, start) + clean(lost.get(ref.key));
    pos = end;
    lost.delete(ref.key);
  }
  return result + out.slice(pos);
}

// Where footnotes are defined for use elsewhere in the page: <references>…</references> and
// the refs parameter of {{Reflist}}, whatever a wiki calls them. [{ start, end }]
function listRanges(text) {
  const ranges = [...text.matchAll(/<references(?:\s[^>]*)?(?<!\/)>[\s\S]*?<\/references\s*>/gi)]
    .map((m) => ({ start: m.index, end: m.index + m[0].length }));
  const visit = (nodes) => nodes.forEach((node) => {
    const m = /\|\s*(?:refs|references|références)\s*=\s*(?=<ref[\s>]|<!--)/i.exec(text.slice(node.start, node.end));
    if (m) ranges.push({ start: node.start + m.index, end: node.end });
    visit(node.children);
  });
  visit(parseTemplates(text));
  return ranges;
}

/**
 * Takes the footnotes out of a text. lang: first label of the wiki's host ('fr').
 * Returns { text, prefix, markers }: marker number n (<ref name="{prefix}n"/>) stands for
 * markers[n - 1], a list of { raw, open, inner, key, before: white space before it,
 * listed: is it in a list of definitions? }.
 */
function extractRefs(text, lang = 'en') {
  let prefix = 'WV';
  while (new RegExp('name\\s*=\\s*["\']?' + prefix + '\\d', 'i').test(text)) prefix += 'X';

  const lists = listRanges(text);
  const markers = [];
  const footnotes = [...findRefTags(text), ...findSfn(text, lang)].sort((a, b) => a.start - b.start);
  let out = '';
  let pos = 0;
  let runEnd = -1;   // end of the last footnote taken out
  let seenEnd = 0;   // end of the last footnote, taken out or not: those inside it go with it
  for (const { start, end, ref: found } of footnotes) {
    if (start < seenEnd) continue;
    seenEnd = end;
    if (isExplanation(found)) continue;
    const ref = { ...found, listed: lists.some((r) => start >= r.start && start < r.end) };
    const between = text.slice(pos, start);
    if (pos === runEnd && !between.trim()) {
      markers[markers.length - 1].push({ ...ref, before: between });
    } else {
      markers.push([{ ...ref, before: '' }]);
      out += between + `<ref name="${prefix}${markers.length}"/>`;
    }
    pos = runEnd = end;
  }
  return { text: out + text.slice(pos), prefix, markers };
}

// Page title for comparison: "_" is a space, the case of the first letter does not matter
function normalizeTitle(title) {
  const t = title.replace(/[\s_]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Map for convertRef from the lines of fetchKoLinks ("Paris → 파리") */
function linkMap(lines) {
  return new Map(lines.map((line) => line.split(' → ')).map(([from, to]) => [normalizeTitle(from), to]));
}

/**
 * Korean names in a footnote; everything else stays as it is.
 * templates: Map of normalized template name → Korean name (templateMap in textProcessor)
 * links: linkMap()
 */
function convertRef(raw, templates, links) {
  const korean = (target) => links.get(normalizeTitle(target.replace(/#.*$/s, '')));
  return renameTemplates(raw, templates)
    // [[A]] → [[가]], [[A|B]] → [[가|B]], [[book]]s → [[책|books]]
    .replace(/\[\[([^[\]|]+)(\|[^[\]]*)?\]\](\p{Ll}*)/gu, (all, target, label, trail) => {
      const ko = korean(target);
      if (!ko) return all;
      if (label !== undefined) return `[[${ko}${label}]]${trail}`;
      return trail ? `[[${ko}|${target}${trail}]]` : `[[${ko}]]`;
    })
    // |author-link=Ada Lovelace
    .replace(/(\|\s*[a-z]+\d*-?link\d*\s*=\s*)([^|{}[\]<>\n]*[^|{}[\]<>\s])/gi, (all, name, target) => {
      const ko = korean(target);
      return ko ? name + ko : all;
    });
}

/** Puts the footnotes of extractRefs back into a text that arrives in pieces */
class RefRestorer {
  // convert(raw): the footnote as it goes into the translation
  constructor({ prefix, markers }, convert = (raw) => raw) {
    this.markers = markers;
    this.convert = convert;
    this.seen = new Set();      // markers met in the answer
    this.defined = new Map();   // key → the footnote (of markers) that was written with its content
    this.definitions = new Map();   // key → { ref, n: number of its marker }
    this.used = new Set();      // keys of the footnotes that were written
    markers.forEach((refs, i) => refs.forEach((ref) => {
      if (ref.key && ref.inner !== null && !this.definitions.has(ref.key)) {
        this.definitions.set(ref.key, { ref, n: i + 1 });
      }
    }));
    this.pending = '';
    this.markerRe = new RegExp(`<ref\\s+name\\s*=\\s*["']?${prefix}(\\d+)["']?\\s*(?:/\\s*>|>\\s*</ref\\s*>)`, 'gi');
    // The end of a piece that may be the beginning of a marker
    this.partialRe = new RegExp(
      `<(?:r|re|ref|ref\\s[^<>]{0,60}|ref\\s+name\\s*=\\s*["']?${prefix}\\d+["']?\\s*>\\s*(?:<(?:/(?:r(?:e(?:f\\s*)?)?)?)?)?)?$`, 'i');
  }

  render(n) {
    const refs = this.markers[n - 1];
    if (!refs) return '';   // a marker the model made up
    this.seen.add(n);
    return refs.map((ref) => ref.before + this.renderRef(ref, n)).join('');
  }

  renderRef(ref, n) {
    if (!ref.key) return this.convert(ref.raw);
    this.used.add(ref.key);
    const written = this.defined.get(ref.key);
    if (ref.inner === null) {
      // The model lost or moved the marker with the content: the content goes here instead
      const def = this.definitions.get(ref.key);
      if (written || !def || def.n >= n) return ref.raw;
      this.defined.set(ref.key, ref);
      return this.convert(def.ref.raw);
    }
    // The content is already there, put at another marker or because the model repeated this one
    if (written && (written === ref || written.inner === null)) {
      // A list of definitions must not hold a footnote without content
      return ref.listed ? '' : ref.open.replace(/\s*>$/, ' />');
    }
    if (!written) this.defined.set(ref.key, ref);
    return this.convert(ref.raw);
  }

  /** The text that is certain so far */
  push(piece) {
    const text = this.pending + piece;
    const partial = this.partialRe.exec(text);
    const end = partial ? partial.index : text.length;
    this.pending = text.slice(end);
    return this.restore(text.slice(0, end));
  }

  restore(text) {
    return text.replace(this.markerRe, (all, n) => this.render(Number(n)));
  }

  /** What push() held back */
  end() {
    const text = this.restore(this.pending);
    this.pending = '';
    return text;
  }

  /** Named footnotes that the answer uses but does not hold the content of, converted */
  undefinedRefs() {
    return [...this.used].filter((key) => !this.defined.has(key) && this.definitions.has(key))
      .map((key) => this.convert(this.definitions.get(key).ref.raw));
  }

  /** Footnotes whose marker is not in the answer, converted */
  missing() {
    const out = [];
    this.markers.forEach((refs, i) => {
      if (this.seen.has(i + 1)) return;
      refs.forEach((ref) => {
        const moved = ref.inner !== null && ref.key && this.defined.has(ref.key);
        if (moved && ref.listed) return;   // nothing in the text is without its footnote
        out.push(ref.inner === null || moved ? ref.open.replace(/\s*\/?>$/, ' />') : this.convert(ref.raw));
      });
    });
    return out;
  }
}

// Missing footnotes for the end of the translation, in a comment: only a person can tell
// where they belong
function missingComment(refs) {
  const list = refs.map((raw) => raw
    .replace(/<!--[\s\S]*?-->/g, '')
    // The frontend puts these parameters in comments, which would end this one early
    .replace(/\|\s*archive-?url\s*=\s*https:\/\/archive\.today\/[^}|]+/gi, ''));
  return `\n<!-- WikiVault: 번역 중에 위치를 잃은 각주 ${refs.length}개입니다. 알맞은 곳에 넣은 뒤 이 주석을 지워 주세요.\n` +
    list.join('\n') + '\n-->\n';
}

/**
 * The model's streamed answer (JSON chunks as text) with the footnotes put back into its
 * "text" fields, the only part the frontend reads. The rest passes through unchanged.
 */
class RefStream {
  constructor(restorer) {
    this.restorer = restorer;
    this.buffer = '';
    this.finishReason = null;
  }

  push(chunk) {
    this.buffer += chunk;
    const re = /("text"\s*:\s*)("(?:\\.|[^"\\])*")/g;
    let out = '';
    let pos = 0;
    let m;
    while ((m = re.exec(this.buffer))) {
      let value = m[2];
      try {
        value = JSON.stringify(this.restorer.push(JSON.parse(m[2])));
      } catch (e) {
        // not JSON: as it is
      }
      out += this.pass(this.buffer.slice(pos, m.index)) + m[1] + value;
      pos = re.lastIndex;
    }
    // The rest may hold the beginning of a "text" field
    this.buffer = this.buffer.slice(pos);
    return out;
  }

  pass(json) {
    const m = /"finishReason"\s*:\s*"(\w+)"/.exec(json);
    if (m) this.finishReason = m[1];
    return json;
  }

  /**
   * What is left at the end of the answer. complete: the stream did not break off.
   * reportMissing: add the footnotes the model left out, as a comment. Not for an answer that
   * was cut off (finishReason MAX_TOKENS), where the text of those footnotes is missing too.
   * listUndefined: add those of undefinedRefs() between <footnotes> tags, for an answer that
   * holds only parts of the page (supplementPrompt.js).
   * Returns { output, missing: how many footnotes the model left out }.
   */
  end({ complete = true, reportMissing = true, listUndefined = false } = {}) {
    let output = this.pass(this.buffer);
    this.buffer = '';
    let text = this.restorer.end();
    const missing = complete && this.finishReason === 'STOP' ? this.restorer.missing() : [];
    if (missing.length && reportMissing) text += missingComment(missing);
    if (listUndefined) {
      const refs = this.restorer.undefinedRefs();
      if (refs.length) text += `\n<footnotes>\n${refs.join('\n')}\n</footnotes>\n`;
    }
    if (text) output += `\n{"text": ${JSON.stringify(text)}}\n`;
    return { output, missing: missing.length };
  }
}

module.exports = { readRef, findRefTags, restoreLostRefs, extractRefs, convertRef, linkMap, RefRestorer, RefStream };
