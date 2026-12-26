const { OPAQUE_RE, parseTemplates, readTemplate, normalizeTemplateName, replaceStrForTranslation } = require('./textProcessor');
const { readRef, linkMap } = require('./refMarkers');

// Translates wikitext with a machine translator that knows nothing of wikitext (Google):
//   1. new MachineTranslation(text): cuts the text into strings to translate (.strings).
//      Only what a reader sees is in them: sentences, headings, list items, table cells,
//      captions, footnotes with sentences, values of templates. Markup stays here.
//   2. render(translations): puts the translated strings back into the markup.
//
// Inside a string, <a i=3>…</a> is a piece with markup (a link, bold), and <a i=4>[4]</a>
// stands for something that is not translated (a footnote, a template). The translator moves
// them with the words around them and keeps their numbers, but not without faults:
//   - it puts white space around them, also before Korean particles (joinRuns)
//   - a tag may end in the middle of a word (extendRuns) or hold a particle (renderLink)

const INLINE_TAGS = new Set([
  'abbr', 'b', 'bdi', 'big', 'cite', 'del', 'dfn', 'em', 'font', 'i', 'ins', 'kbd', 'mark', 'q', 's', 'samp', 'small',
  'span', 'strong', 'sub', 'sup', 'time', 'tt', 'u', 'var'
]);

// Section names with a customary Korean form
const HEADINGS = new Map(Object.entries({
  역사: ['History', 'Geschichte', 'Histoire', 'Historia', 'Storia', 'História', 'История', 'Geschiedenis', '歴史', '历史', '歷史'],
  '같이 보기': ['See also', 'Siehe auch', 'Voir aussi', 'Articles connexes', 'Véase también', 'Voci correlate', 'Ver também', 'См. также', 'Zie ook', 'Se även', 'Zobacz też', 'Xem thêm', '関連項目', '参见', '參見', '参看', '參看', '相关条目', '相關條目'],
  '외부 링크': ['External links', 'Weblinks', 'Liens externes', 'Lien externe', 'Enlaces externos', 'Collegamenti esterni', 'Ligações externas', 'Ссылки', 'Externe links', 'Externa länkar', 'Linki zewnętrzne', 'Liên kết ngoài', '外部リンク', '外部链接', '外部連結'],
  각주: ['References', 'Citations', 'Footnotes', 'Einzelnachweise', 'Références', 'Notes et références', 'Referencias', 'Note', 'Referências', 'Примечания', 'Referenties', 'Referenser', 'Przypisy', 'Tham khảo', '脚注', '出典', '参考资料', '參考資料', '注释', '註釋'],
  내용주: ['Notes', 'Explanatory notes', 'Anmerkungen', 'Notas', '注釈'],
  '참고 문헌': ['Bibliography', 'Sources', 'Works cited', 'General references', 'General and cited references', 'Cited sources', 'Literatur', 'Bibliographie', 'Bibliografía', 'Bibliografia', 'Литература', 'Literatuur', '参考文献', '參考文獻'],
  '더 읽어보기': ['Further reading', '関連文献', '延伸阅读', '延伸閱讀']
}).flatMap(([ko, names]) => names.map((name) => [name.toLowerCase(), ko])));
// Their lists name books and articles, which keep their titles
const SOURCE_HEADINGS = new Set(['각주', '참고 문헌', '더 읽어보기']);

// Templates by normalized name; the Korean ones because templates were renamed before.
// Their unnamed parameters are the titles of pages
const LINK_TEMPLATES = new Set(['main', 'main article', 'see also', 'further', 'further information', 'details', '본문', '참고', '추가 정보', '같이 보기', '관련 문서']);
// Their unnamed parameters are texts, however short
const TEXT_TEMPLATES = new Set(['quote', 'blockquote', 'quotation', 'quote box', 'cquote', 'pull quote', 'poem quote', '인용문', '인용문2', '따옴표', '큰따옴표', 'nowrap', 'small', 'nobold', 'center', 'plainlist', 'flatlist', 'ubl', 'unbulleted list', 'hlist', 'plain list']);
// The same, and a footnote themselves
const NOTE_TEMPLATES = new Set(['efn', 'efn-ua', 'efn-la', 'efn-lr', 'refn', 'note label', '내용주', '설명주']);
// Nothing in them is translated: foreign words, sources, measures, links to other sites, media
const FIXED_TEMPLATES = new RegExp('^(?:' + [
  'lang', 'langx', 'llang', 'lang-.*', 'langue', 'lien', '언어', 'transl', 'transliteration', 'translit', 'ipa', 'ipa-.*', 'ipac-.*', 'respell', 'zh', 'nihongo', 'ko-.*', 'audio',
  'cite', 'citation', 'vcite', 'cita', 'internetquelle', 'literatur', 'ouvrage', 'article', 'lien web', 'книга', 'статья', '.*인용', 'sfn', 'sfnp', 'harv.*', 'webarchive', '웹아카이브', 'isbn', 'issn', 'oclc', 'doi', 'reflist', '각주',
  'convert', 'cvt', '(?:단위 ?)?변환', 'val', 'math', 'mvar', 'chem', 'chem2', 'frac', 'coord', '좌표', 'birth', 'death', 'start date', 'end date', 'film date', 'age', 'as of', 'inflation', 'format price', 'us\\$', 'currency', 'flag', 'flagicon', 'flagcountry', 'country data', '국기', '국기그림', '나라자료',
  'url', 'official', 'official website', '공식 웹사이트', '공식', 'imdb', 'commons', 'commons-inline', '공용', '위키공용.*', '위키공용분류', 'wikiquote', 'wikisource', 'wiktionary', 'wikivoyage', 'wikidata', '위키인용집', '위키문헌', '위키낱말사전', 'sister', 'sister project', '자매', 'portal', '포털', 'authority control', '전거 통제',
  'gallery', '갤러리', 'defaultsort', '기본정렬', 'use', 'short description'
].join('|') + ')(?: |$)');
const MEDIA_TEMPLATES = /^(?:multiple image|여러 ?그림|다중 그림)$/;
const MEASURE_TEMPLATES = /^(?:convert|cvt|(?:단위 ?)?변환)$/;
// Scientific names: only captions and common names are translated
const TAXON_TEMPLATES = /taxobox|speciesbox|hybridbox|생물 분류/;

// Parameters that hold a setting, a name of a file or an address
const SETTING_KEY = new RegExp([
  '(?:^|[ _-])(?:image|img|photo|picture|logo|flag|seal|shield|coat|emblem|cover|map|pushpin|file|audio|sound|video|signature|icon|poster)\\d*$',
  'map(?:_?type|_?image|_?label|_?relief)', 'pushpin', 'size', 'width', 'height', 'scale', 'zoom', 'upright', 'colou?r$', '^background$', 'align', '(?:label|image|logo)_?position',
  '(?:^|title|body|header|label|data|above|below|list|group|even|odd|base|cell|text)style$', 'class$',
  '(?:^|_)(?:code|lang|url|website|homepage|web|domain|mode|status_?system|status_?ref|pref|ids?|isbn|issn|oclc|doi|imdb|link\\d*|lat|long|lon|coordinates|coords?|footnotes|iso|module|embed|child|df|mf)$',
  'collapsible', 'collapsed', 'utc_offset', 'native_name', 'original_name', '^ref', '^type$', '^(?:chart|definition|data)$'
].join('|'), 'i');
const SETTING_VALUE = /^(?:yes|no|y|n|on|off|true|false|none|auto|automatic|left|right|center|centre|top|bottom|metric|imperial|inline|dmy|mdy|collapsed|expanded|plain|n\/a)$/i;

const PARTICLES = '(?:으로부터|로부터|으로서|로서|으로써|로써|으로|로|에서|에게서|에게|에|까지|부터|보다|처럼|마다|밖에|과|와)(?:는|의|도|만)?|은|는|이|가|을|를|의|도|만|이나';
// What also belongs to the noun before it
const ENDINGS = PARTICLES + '|이다|이며|이자|이고|이지만|이었으며|였으며|이었다|였다|이었던|였던|이었고|였고|이라는|라는|이라고|라고|인|인데|들|들은|들이|들을|들의|들과|적인|하는|하여|했다|하였다|하고|하며|되는|된|되어|되었다|되고|되며';
const PARTICLE_RE = new RegExp('^(?:' + PARTICLES + ')$');
const ENDING_RE = new RegExp('^(?:' + ENDINGS + ')(?=[\\s.,;:!?)\\]”’"\']|$)');

// Particles at the end of a link's label that no noun ends with. After a verb they are part of it: 회전하는
const LABEL_PARTICLE_RE = /^(.*[^\s하되있없같많높깊넓작젊밝낮좋짧])(는|를|에서|에게|(?:으로)?부터|으로|까지|은|을)$/su;

const HTML_ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', hellip: '…', thinsp: ' ', minus: '−', times: '×', middot: '·', bull: '•' };

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decodeHtml = (html) => html.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  if (name) return HTML_ENTITIES[name.toLowerCase()] ?? all;
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
}).replace(/\u00a0/g, ' ').replace(/\u200b/g, '');

// Has it words of another language than Korean?
const isForeign = (text) => /\p{L}/u.test(text.replace(/\p{Script=Hangul}/gu, ''));

// Does the word end with a consonant? null when it does not end with Hangul
function endsClosed(word) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code < 11172 ? code % 28 > 0 : null;
}

/** The form of a particle that fits the word before it: 은/는, 이/가, 을/를, 과/와, 으로/로 */
function fitParticle(word, particle) {
  if (endsClosed(word) === null) return particle;
  const pairs = [
    [/^(?:으로|로)/, '으로', '로'], [/^[과와]/, '과', '와'],
    [/^[은는]$/, '은', '는'], [/^[이가]$/, '이', '가'], [/^[을를]$/, '을', '를']
  ];
  const pair = pairs.find(([re]) => re.test(particle));
  if (!pair) return particle;
  // ㄹ counts as a vowel before 로
  const closed = endsClosed(word) && !(pair[1] === '으로' && (word.charCodeAt(word.length - 1) - 0xac00) % 28 === 8);
  return particle.replace(pair[0], closed ? pair[1] : pair[2]);
}

// Options of [[File:…]] by the name of their magic word, as English Wikipedia writes them
const FILE_OPTIONS = {
  img_thumbnail: 'thumb', img_manualthumb: 'thumb=$1', img_framed: 'frame', img_frameless: 'frameless', img_border: 'border',
  img_right: 'right', img_left: 'left', img_center: 'center', img_none: 'none', img_width: '$1px', img_upright: 'upright=$1',
  img_baseline: 'baseline', img_sub: 'sub', img_super: 'super', img_top: 'top', img_text_top: 'text-top', img_middle: 'middle',
  img_bottom: 'bottom', img_text_bottom: 'text-bottom', img_link: 'link=$1', img_alt: 'alt=$1', img_page: 'page=$1',
  img_lang: 'lang=$1', img_class: 'class=$1'
};
const ENGLISH_FILE_WORDS = [
  { name: 'img_thumbnail', aliases: ['thumb', 'thumbnail'] },
  { name: 'img_framed', aliases: ['frame', 'framed', 'enframed'] },
  { name: 'img_center', aliases: ['center', 'centre'] },
  { name: 'img_upright', aliases: ['upright', 'upright=$1', 'upright $1'] }
];

/**
 * Reads options of [[File:…]] in the language of a wiki. words: its magic words (siteinfo).
 * Returns option(text) → { text: the English option, alt: its text to translate or null },
 * or null for a caption.
 */
function fileOptionReader(words = []) {
  const plain = new Map();
  const patterns = [];
  const add = (alias, english) => {
    if (!alias.includes('$1')) {
      plain.set(alias.toLowerCase(), english.replace('=$1', ''));
      return;
    }
    const [before, after] = alias.split('$1').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const value = english === '$1px' ? '((?:\\d+)?(?:x?\\d+))' : '([\\s\\S]*)';
    patterns.push({ re: new RegExp('^' + before + '\\s*' + value + '\\s*' + after + '$', 'i'), english });
  };
  Object.values(FILE_OPTIONS).forEach((english) => add(english, english));
  [...ENGLISH_FILE_WORDS, ...words].forEach(({ name, aliases }) => {
    if (FILE_OPTIONS[name]) (aliases || []).forEach((alias) => add(alias, FILE_OPTIONS[name]));
  });
  return (text) => {
    const option = text.trim();
    if (plain.has(option.toLowerCase())) return { text: plain.get(option.toLowerCase()), alt: null };
    if (/^(?:thumbtime|start|end)\s*=|^(?:loop|muted|noicon)$/i.test(option)) return { text: option, alt: null };
    for (const { re, english } of patterns) {
      const m = re.exec(option);
      if (m) return english === 'alt=$1' ? { text: 'alt=', alt: m[1] } : { text: english.replace('$1', () => m[1]), alt: null };
    }
    return null;
  };
}

// Everything in wikitext that is not plain text. OPAQUE_RE comes first: it refers to its group by number.
const TOKEN_SOURCE = [
  OPAQUE_RE.source,
  '<ref(?=[\\s/>])(?:[^>]*\\/>|[^>]*>[\\s\\S]*?<\\/ref\\s*>)',
  '<gallery\\b[^>]*(?<!\\/)>[\\s\\S]*?<\\/gallery\\s*>', '<imagemap\\b[^>]*(?<!\\/)>[\\s\\S]*?<\\/imagemap\\s*>',
  '<(mapframe|maplink|graph|ce|hiero|code|inputbox|templatedata|categorytree)\\b[^>]*?(?:\\/>|>[\\s\\S]*?<\\/\\2\\s*>)',
  '\\{\\{\\{[^{}]*\\}\\}\\}', '\\{\\{', '\\[\\[',
  '\\[(?:https?:)?\\/\\/[^\\s\\]<>"]+[^\\]\\n]*\\]', 'https?:\\/\\/[^\\s[\\]<>"{}|]+',
  '<\\/?[a-z][a-z\\d]*(?:\\s[^<>]*)?\\/?>', '__[A-Z]+__', '&(?:#\\d+|#x[\\da-f]+|\\w+);', "'''''|'''"
].join('|');

// Pieces of text between "|", outside links and templates
function splitBars(text) {
  const parts = [''];
  let depth = 0;
  for (const m of text.matchAll(/\[\[|\]\]|\{\{|\}\}|\||[^[\]{}|]+|[\s\S]/g)) {
    if (m[0] === '[[' || m[0] === '{{') depth++;
    else if (m[0] === ']]' || m[0] === '}}') depth--;
    if (m[0] === '|' && depth <= 0) parts.push('');
    else parts[parts.length - 1] += m[0];
  }
  return parts;
}

// Index after the "]]" of the "[[" at start, or -1
function linkEnd(text, start) {
  const re = /\[\[|\]\]/g;
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    depth += m[0] === '[[' ? 1 : -1;
    if (!depth) return re.lastIndex;
  }
  return -1;
}

/*
 * Items of a text (tokenize):
 *   { text }                      plain text
 *   { mark: parts, kind, hint }   not translated in its sentence: 'note' (a footnote or comment),
 *                                 'float' (an image) or 'inline' (a template, an address);
 *                                 hint: what the translator reads in its place (500 m)
 *   { wrap, items, raw }          a link: its label is items; wrap(label) → wikitext.
 *                                 wrap.names(): what the label may be in Korean
 *   { tag, close, raw }           an HTML tag, or "'''" (tag 'bold'); a self-closing one breaks the text
 * Parts of the result: strings, and functions that give one after the translation.
 */
class MachineTranslation {
  // links: Lines of fetchKoLinks ("Paris → 파리"); fileOption: fileOptionReader() of the wiki
  constructor(text, { links = [], fileOption = fileOptionReader() } = {}) {
    this.links = linkMap(links);
    this.fileOption = fileOption;
    this.strings = [];
    this.numbers = new Map();    // string → its index
    this.headings = new Map();   // section name → parts of its translation
    this.sourceLevel = 0;        // level of the section of sources that the text is in, or 0
    this.parts = this.blocks(this.tokenize(text), true);
  }

  add(html) {
    if (!this.numbers.has(html)) this.numbers.set(html, this.strings.push(html) - 1);
    return this.numbers.get(html);
  }

  /** translations: those of .strings, in the same order */
  render(translations) {
    this.translations = translations.map((html) => String(html ?? ''));
    return this.join(this.parts);
  }

  join(parts) {
    return parts.map((p) => (typeof p === 'function' ? p() : p)).join('');
  }

  // Translation as plain text, for titles
  plain(number) {
    return decodeHtml(this.translations[number].replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
  }

  koreanTitle(title) {
    const t = title.replace(/#.*$/s, '').replace(/[\s_]+/g, ' ').trim();
    return this.links.get(t.charAt(0).toUpperCase() + t.slice(1)) || null;
  }

  // The Korean title of a page: () → title. Pages without one get a translated name, as a red link.
  titleOf(title) {
    const ko = this.koreanTitle(title);
    if (ko) return () => ko;
    const name = title.replace(/#.*$/s, '').replace(/[\s_]+/g, ' ').trim();
    if (!isForeign(name)) return () => name;
    const number = this.add(escapeHtml(name));
    // "대부(영화)" → "대부 (영화)"
    return () => this.plain(number).replace(/[[\]{}|<>#]/g, '').replace(/(\S)\(([^()]*)\)$/, '$1 ($2)') || name;
  }

  tokenize(text) {
    const items = [];
    const nodes = new Map();
    const visit = (list) => list.forEach((node) => { nodes.set(node.start, node); visit(node.children); });
    visit(parseTemplates(text));
    const re = new RegExp(TOKEN_SOURCE, 'gi');
    let pos = 0;
    const plain = (s) => {
      const last = items[items.length - 1];
      if (!s) return;
      if (last && last.text !== undefined) last.text += s;
      else items.push({ text: s });
    };
    for (let m = re.exec(text); m; m = re.exec(text)) {
      let raw = m[0];
      let item = null;
      if (raw === '{{') {
        const node = nodes.get(m.index);
        if (!node) continue;
        raw = text.slice(node.start, node.end);
        item = this.template(text, node);
      } else if (raw === '[[') {
        const end = linkEnd(text, m.index);
        if (end < 0) continue;
        const trail = /^\p{Ll}*/u.exec(text.slice(end))[0];
        raw = text.slice(m.index, end + trail.length);
        item = this.link(text.slice(m.index + 2, end - 2), trail, raw);
      } else {
        item = this.token(raw);
      }
      plain(text.slice(pos, m.index));
      if (typeof item === 'string') plain(item);
      else items.push(item);
      pos = re.lastIndex = m.index + raw.length;
    }
    plain(text.slice(pos));
    return items;
  }

  token(raw) {
    if (raw.startsWith("'''")) return { tag: 'bold', raw: "'''" };
    if (raw.startsWith('<!--')) return { mark: [raw], kind: 'note' };
    // Only whole ones: an opening tag without its end is a tag like others, below
    if (/^<ref[\s/>][\s\S]*(?:\/>|<\/ref\s*>)$|^<ref\/>$/i.test(raw)) {
      const { open, inner } = readRef(raw);
      // The others were taken out before (extractRefs): this one explains something in sentences
      return { mark: inner === null ? [raw] : [open, ...this.note(inner), '</ref>'], kind: 'note' };
    }
    if (/^<gallery\b[\s\S]*<\/gallery\s*>$/i.test(raw)) return { mark: this.gallery(raw), kind: 'float' };
    if (/^<imagemap\b[\s\S]*<\/imagemap\s*>$/i.test(raw)) return { mark: this.imagemap(raw), kind: 'float' };
    if (raw.startsWith('[')) {
      const m = /^\[(\S+?)(?:\s+([\s\S]*))?\]$/.exec(raw);
      if (!m || !m[2]) return { mark: [raw], kind: 'inline' };
      return { wrap: (label) => `[${m[1]} ${label}]`, items: this.tokenize(m[2]), raw };
    }
    if (raw.startsWith('&')) {
      const char = decodeHtml(raw);
      return char === raw || /[&<>[\]{}|='"*#:;]/.test(char) ? { mark: [raw], kind: 'inline' } : char;
    }
    const tag = /^<(\/?)([a-z][a-z\d]*)[^>]*?(\/?)>$/i.exec(raw);
    if (tag && !/^(?:nowiki|pre|math|chem|syntaxhighlight|source|score|timeline)$/i.test(tag[2]) && !raw.slice(1).includes('<')) {
      const name = tag[2].toLowerCase();
      return { tag: INLINE_TAGS.has(name) && !tag[3] ? name : '', close: !!tag[1], raw };
    }
    return { mark: [raw], kind: 'inline' };
  }

  // A footnote with sentences: its sources stay as they are
  note(text) {
    return this.blocks(this.tokenize(text).map((item) =>
      (item.wrap && /^\[(?!\[)/.test(item.raw) ? { mark: [item.raw], kind: 'inline' } : item)));
  }

  link(inner, trail, raw) {
    const bar = inner.indexOf('|');
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
    if (/^(?:File|Image|파일|그림)\s*:/i.test(target)) {
      return { mark: [...this.file(inner), trail], kind: 'float' };
    }
    const label = bar < 0 ? null : inner.slice(bar + 1).trim();
    const fixed = (wrap) => (label ? { wrap, items: this.tokenize(label + trail), raw } : { mark: [raw], kind: 'inline' });
    // Made by a template, or in another namespace or wiki: [[:en:Paris|…]], [[wikt:word|…]]
    if (!target || /[{}<>[\]]/.test(target) || /^:|^[\p{L} _-]+:(?=\S)/u.test(target)) {
      return fixed((text) => `[[${target}|${text}]]`);
    }
    if (target.startsWith('#')) {
      return fixed((text) => {
        const heading = this.headings.get(target.slice(1).replace(/_/g, ' ').trim());
        return `[[#${heading ? this.join(heading).replace(/'''|<[^>]*>/g, '') : target.slice(1)}|${text}]]`;
      });
    }
    const title = this.titleOf(target);
    const isPlain = !label && !trail;
    // How the title alone is translated, to recognize it in the sentence
    const own = isPlain && isForeign(target) ? this.add(escapeHtml(target.replace(/_/g, ' '))) : null;
    const ownName = () => (own === null ? null : this.plain(own));
    return {
      wrap: Object.assign((text) => renderLink(title(), text, ownName()), {
        names: () => [title(), withoutQualifier(title()), ownName()]
      }),
      items: label ? this.tokenize(label + trail) : [{ text: target.replace(/_/g, ' ') + trail }],
      raw,
      // As it is where nothing is translated
      keep: () => {
        const ko = this.koreanTitle(target);
        if (!ko) return raw;
        if (isPlain) return `[[${ko}]]`;
        return label ? `[[${ko}|${label}]]${trail}` : `[[${ko}|${target}${trail}]]`;
      },
      known: isPlain && this.koreanTitle(target)
    };
  }

  // The inside of [[File:…]]
  file(inner) {
    const [name, ...params] = splitBars(inner);
    const options = params.map((p) => this.fileOption(p));
    const caption = options.lastIndexOf(null);
    return ['[[', name, ...params.flatMap((p, i) => {
      if (!options[i]) return ['|', ...(i === caption ? this.blocks(this.tokenize(p)) : [p])];
      return ['|', options[i].text, ...(options[i].alt === null ? [] : this.blocks(this.tokenize(options[i].alt)))];
    }), ']]'];
  }

  gallery(raw) {
    const m = /^(<gallery\b[^>]*>)([\s\S]*?)(<\/gallery\s*>)$/i.exec(raw);
    const open = /^([\s\S]*\scaption\s*=\s*")([^"]*)("[\s\S]*)$/i.exec(m[1]);
    const head = open ? [open[1], ...this.blocks(this.tokenize(open[2])), open[3]] : [m[1]];
    const lines = m[2].split('\n').flatMap((line, i) => {
      const [file, ...params] = splitBars(line);
      return [i ? '\n' : '', file, ...params.flatMap((p) => {
        const option = this.fileOption(p);
        if (!option) return ['|', ...this.blocks(this.tokenize(p))];
        return ['|', option.text, ...(option.alt === null ? [] : this.blocks(this.tokenize(option.alt)))];
      })];
    });
    return [...head, ...lines, m[3]];
  }

  // The image is on a line of its own, without brackets; the other lines are areas with links
  imagemap(raw) {
    return raw.split('\n').flatMap((line, i) => {
      const isImage = /^\s*(?:File|Image|파일|그림)\s*:/i.test(line);
      return [i ? '\n' : '', ...(isImage ? this.file(line).slice(1, -1) : this.keep(this.tokenize(line)))];
    });
  }

  template(text, node) {
    const { name, list } = readTemplate(text, node);
    const key = normalizeTemplateName(name);
    const parts = [];
    let pos = node.start;
    for (const p of list) {
      const value = text.slice(p.value.start, p.value.end);
      const unnamed = p.key === null || /^\d+$/.test(p.key);
      parts.push(text.slice(pos, p.value.start));
      if (name && unnamed && LINK_TEMPLATES.has(key) && isForeign(value) && !/[<>[\]{}|]/.test(value)) {
        parts.push(this.titleOf(value.trim()));
      } else {
        const items = this.tokenize(value);
        const linked = p.key && /link\d*$/i.test(p.key) && this.koreanTitle(value);
        if (linked) parts.push(value.replace(value.trim(), () => linked));
        else if (name && this.isText(key, unnamed ? null : p.key, items)) parts.push(...this.blocks(items));
        else parts.push(...this.keep(items));
      }
      pos = p.value.end;
    }
    parts.push(text.slice(pos, node.end));
    // Without the measure, "a [5] bridge" loses the place of the template
    const measure = MEASURE_TEMPLATES.test(key) &&
      /^[\d.,]+ (?:(?:to|and|by|x|-|–) [\d.,]+ )?[^\d\s=]+/i.exec(list.filter((p) => p.key === null)
        .map((p) => text.slice(p.value.start, p.value.end).trim()).join(' '));
    return { mark: parts, kind: NOTE_TEMPLATES.has(key) ? 'note' : 'inline', hint: measure ? measure[0] : null };
  }

  // Is this value of a template a text for readers? param: its name, or null when it has none
  isText(template, param, items) {
    if (FIXED_TEMPLATES.test(template)) return false;
    const text = items.map((i) => i.text || (i.wrap ? i.items.map((l) => l.text || '').join('') : ' ')).join('').trim();
    if (!isForeign(text)) return false;
    if (param === null && (TEXT_TEMPLATES.has(template) || NOTE_TEMPLATES.has(template))) return true;
    if (NOTE_TEMPLATES.has(template)) return param === 'text';   // name= and group= identify the footnote
    if (MEDIA_TEMPLATES.test(template)) return param !== null && /^(?:caption\d*|header|footer|title|alt\d*)$/i.test(param);
    if (TAXON_TEMPLATES.test(template)) return param !== null && /caption|^name$/i.test(param);
    const caption = param !== null && /caption|_alt$|^alt$/i.test(param);
    if (param !== null && !caption && SETTING_KEY.test(param)) return false;
    if (SETTING_VALUE.test(text)) return false;
    // Names of files and settings, colours, style sheets
    if (/^\S*[_#\\/@]\S*$|\.(?:jpe?g|png|gif|svg|webp|tiff?|pdf|djvu|og[agv]|wav|mp3|flac|midi?|webm)$|^[\w-]+\s*:\s*[^;]+;/i.test(text)) return false;
    const hasLink = items.some((i) => i.wrap);
    if (caption) return true;
    const words = text.split(/\s+/).filter((w) => /\p{L}/u.test(w));
    const wide = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
    if (param === null) return hasLink || words.length >= 5 || (wide && text.length >= 15);
    if (hasLink || wide || words.length > 1) return true;
    // One word: a name, but not a setting or an abbreviation
    return /^\p{Lu}.*\p{Ll}/u.test(text) || (/infobox|정보/.test(template) && /^\p{Ll}+$/u.test(text));
  }

  // Items without translation, but with what is translated inside footnotes and templates
  keep(items) {
    return items.flatMap((item) => {
      if (item.text !== undefined) return [item.text];
      if (item.mark) return item.mark;
      return [item.keep || item.raw];
    });
  }

  // Text of several lines. isPage: section names count
  blocks(items, isPage = false) {
    const lines = [[]];
    items.forEach((item) => {
      if (item.text === undefined) {
        lines[lines.length - 1].push(item);
        return;
      }
      item.text.split('\n').forEach((text, i) => {
        if (i) lines.push([]);
        if (text) lines[lines.length - 1].push({ text });
      });
    });
    let tables = 0;
    return lines.flatMap((line, i) => {
      const newline = i ? ['\n'] : [];
      const start = line.length && line[0].text !== undefined ? line[0].text : '';
      if (/^[\s:]*\{\|/.test(start)) {
        tables++;
        return [...newline, ...this.keep(line)];
      }
      if (tables && /^\s*\|[}-]/.test(start)) {
        if (/^\s*\|\}/.test(start)) tables--;
        return [...newline, ...this.keep(line)];
      }
      if (tables && /^\s*[|!]/.test(start)) return [...newline, ...this.cells(line)];
      return [...newline, ...this.line(line, isPage)];
    });
  }

  // A line of a table: "| a || b", "! a !! b", "|+ caption"
  cells(items) {
    const lead = /^\s*(?:\|\+|[|!])/.exec(items[0].text)[0];
    const separator = lead.trim() === '!' ? /(\|\||!!)/ : /(\|\|)/;
    const cells = [{ before: lead, items: [] }];
    items.forEach((item, i) => {
      if (item.text === undefined) {
        cells[cells.length - 1].items.push(item);
        return;
      }
      (i ? item.text : item.text.slice(lead.length)).split(separator).forEach((text, n) => {
        if (n % 2) cells.push({ before: text, items: [] });
        else if (text) cells[cells.length - 1].items.push({ text });
      });
    });
    return cells.flatMap((cell) => {
      // Attributes: style="…" | text
      const at = cell.items.findIndex((item) => item.text !== undefined && item.text.includes('|'));
      let attributes = [];
      let content = cell.items;
      if (at >= 0) {
        const bar = cell.items[at].text.indexOf('|') + 1;
        attributes = [...cell.items.slice(0, at), { text: cell.items[at].text.slice(0, bar) }];
        content = [{ text: cell.items[at].text.slice(bar) }, ...cell.items.slice(at + 1)];
      }
      return [cell.before, ...this.keep(attributes), ...(this.sourceLevel ? this.keep(content) : this.flow(content))];
    });
  }

  line(items, isPage) {
    if (!items.length) return [];
    const first = items[0];
    // A section name, maybe with a comment after it
    let end = items.length - 1;
    while (end > 0 && (items[end].kind === 'note' || (items[end].text !== undefined && !items[end].text.trim()))) end--;
    const open = first.text !== undefined && /^(={1,6})\s*/.exec(first.text);
    const close = open && items[end].text !== undefined && /\s*(={1,6})\s*$/.exec(items[end].text);
    if (open && close && (end > 0 || first.text.trim().length > open[1].length + close[1].length)) {
      const level = Math.min(open[1].length, close[1].length);
      const inner = items.slice(0, end + 1).map((item) => ({ ...item }));
      inner[end].text = inner[end].text.slice(0, close.index);
      inner[0].text = inner[0].text.slice(open[0].length);
      const name = inner.map((item) => item.text || (item.wrap ? item.items.map((l) => l.text || '').join('') : '')).join('').trim();
      const usual = HEADINGS.get(name.toLowerCase());
      if (isPage && (!this.sourceLevel || level <= this.sourceLevel)) {
        this.sourceLevel = SOURCE_HEADINGS.has(usual) ? level : 0;
      }
      const title = usual ? [usual] : this.flow(inner);
      if (!this.headings.has(name)) this.headings.set(name, title);
      const marks = '='.repeat(level);
      return [marks + ' ', ...title, ' ' + marks, ...this.keep(items.slice(end + 1))];
    }
    if (isPage && this.sourceLevel) return this.keep(items);
    const bullet = first.text === undefined ? null : /^[*#:;]+\s*/.exec(first.text);
    if (!bullet) return this.flow(items);
    return [bullet[0], ...this.flow([{ text: first.text.slice(bullet[0].length) }, ...items.slice(1)])];
  }

  // Text of one line: cut where a string for the translator can end
  flow(items) {
    // Tags without their other half, and those of blocks (<br>, <div>), end a string
    const stack = [];
    const partner = new Map();
    items.forEach((item, i) => {
      if (item.tag === undefined) return;
      let at = -1;
      if (item.tag === 'bold') at = stack.findIndex((n) => items[n].tag === 'bold');
      else if (item.tag && item.close) at = stack.map((n) => items[n].tag).lastIndexOf(item.tag);
      if (at >= 0) {
        partner.set(stack[at], i).set(i, stack[at]);
        stack.length = at;
      } else if (item.tag && !item.close) {
        stack.push(i);
      }
    });
    const cut = items.findIndex((item, i) => item.tag !== undefined && !partner.has(i));
    if (cut >= 0) return [...this.flow(items.slice(0, cut)), items[cut].raw, ...this.flow(items.slice(cut + 1))];

    // Footnotes after the end of a sentence stay there
    let depth = 0;
    for (let i = 0; i < items.length; i++) {
      if (partner.has(i)) depth += partner.get(i) > i ? 1 : -1;
      if (depth || items[i].kind !== 'note' || !i || !/[.!?。！？]["'”’»」』)]*\s*$/.test(items[i - 1].text || '')) continue;
      let end = i + 1;
      while (end < items.length && (items[end].kind === 'note' || (items[end].text !== undefined && !items[end].text.trim()))) end++;
      if (end < items.length) return [...this.sentence(items.slice(0, end), partner), ...this.flow(items.slice(end))];
      break;
    }
    return this.sentence(items, partner);
  }

  sentence(items, partner) {
    // What need not move with the words goes out of the string
    let from = 0;
    let to = items.length;
    const isBlank = (item) => item.text !== undefined && !item.text.trim();
    for (; from < to; from++) {
      const item = items[from];
      if (isBlank(item) || item.kind === 'note' || item.kind === 'float') continue;
      if (item.kind !== 'inline') break;
      // {{lang|fr|Le Monde}} is a newspaper: part of the sentence. {{flagicon|FRA}} Paris: not
      const next = items.slice(from + 1).find((n) => !isBlank(n));
      if (next && next.text !== undefined && /^[\s,]*[\p{Ll}\p{Lo}]/u.test(next.text)) break;
    }
    while (to > from && (isBlank(items[to - 1]) || items[to - 1].mark)) to--;
    const inner = items.slice(from, to);
    const words = (list) => list.some((i) => (i.text !== undefined && isForeign(i.text)) || (i.wrap && words(i.items)));
    const outside = [this.keep(items.slice(0, from)), this.keep(items.slice(to))];
    const isDone = !words(inner.filter((i) => !i.known));   // only links to pages with a Korean title
    const middle = !words(inner) || isDone ? this.keep(inner) : this.string(inner, from, partner);
    return [...outside[0], ...middle, ...outside[1]];
  }

  // One string for the translator. offset: index of its first item in partner
  string(items, offset, partner) {
    const runs = [];   // number in <a i=…> → { path: the wraps around it, mark, kind }
    let html = '';
    // Numbers in brackets that are in the text itself are not taken for marks
    const text = JSON.stringify(items.map((i) => [i.text, i.items]));
    const base = Math.max(-1, ...[...text.matchAll(/\[(\d{1,6})\]/g)].map((m) => Number(m[1]))) + 1;
    const put = (list, path) => {
      const open = [];
      list.forEach((item, i) => {
        const inside = [...path, ...open];
        const number = base + runs.length;
        if (item.text !== undefined) {
          if (!inside.length || !item.text.trim()) {
            html += escapeHtml(item.text);
            return;
          }
          runs.push({ path: inside });
          html += `<a i=${number}>${escapeHtml(item.text)}</a>`;
        } else if (item.mark) {
          runs.push({ path: inside, mark: item.mark, kind: item.kind });
          html += `<a i=${number}>${item.hint ? escapeHtml(item.hint) : `[${number}]`}</a>`;
        } else if (item.wrap) {
          put(item.items.filter((l) => l.tag === undefined), [...inside, item.wrap]);
        } else if (!path.length && partner.get(offset + i) > offset + i) {
          const other = list[partner.get(offset + i) - offset];
          const content = list[i + 1].text;
          // A short name in bold, such as the subject of the page
          const own = item.tag === 'bold' && list[i + 2] === other && isForeign(content || '') && content.length < 60
            ? this.add(escapeHtml(content.trim())) : null;
          if (other) {
            open.push(Object.assign((s) => item.raw + s + other.raw, {
              end: other,
              names: () => (own === null ? [] : [this.plain(own)])
            }));
          }
        } else {
          const at = open.findIndex((o) => o.end === item);
          if (at >= 0) open.length = at;
        }
      });
    };
    put(items, []);
    const number = this.add(html.replace(/\s+/g, ' ').trim());
    const before = /^\s*/.exec(html)[0];
    const after = /\s*$/.exec(html)[0];
    return [before, () => this.restore(this.translations[number], runs, base), after];
  }

  // Wikitext of a translated string
  restore(html, runs, base) {
    const seen = new Set();
    const out = [];   // { text, path, kind }
    const plain = (s, path) => { if (s) out.push({ text: s, path }); };
    const mark = (n, path) => {
      if (seen.has(n)) return;
      seen.add(n);
      out.push({ text: this.join(runs[n].mark), path, kind: runs[n].kind });
    };
    const isMark = (n) => runs[n] && runs[n].mark;
    // Text in which "[4]" may stand for a mark
    const marks = (s, path) => {
      let pos = 0;
      for (const m of s.matchAll(/\[\s*(\d+)\s*\]/g)) {
        if (!isMark(Number(m[1]) - base)) continue;
        plain(s.slice(pos, m.index), path);
        mark(Number(m[1]) - base, path);
        pos = m.index + m[0].length;
      }
      plain(s.slice(pos), path);
    };
    // The end of a string is the end of a sentence too: 있습니다 → 있다
    const text = replaceStrForTranslation(html.replace(/니다\s+(?=[.<])/g, '니다') + '<').trim().replace(/<$/, '');
    for (const m of text.matchAll(/<a\s+i=["']?(\d+)["']?[^>]*>([\s\S]*?)<\/a\s*>|<[^>]*>|[^<]+|</g)) {
      if (m[1] === undefined) {
        if (!m[0].startsWith('<')) marks(decodeHtml(m[0]), []);
        continue;
      }
      const n = Number(m[1]) - base;
      const content = decodeHtml(m[2].replace(/<[^>]*>/g, ''));
      if (isMark(n) && !new RegExp('\\[\\s*' + m[1] + '\\s*\\]').test(content)) {
        mark(n, runs[n].path);
        // 500m의
        const particle = /^\d/.test(content) && new RegExp('(?:' + PARTICLES + ')$').exec(content.trim());
        if (particle) plain(particle[0], runs[n].path);
      } else {
        marks(content, runs[n] ? runs[n].path : []);
      }
    }
    // Lost by the translator: at the end
    runs.forEach((run, n) => {
      if (!run.mark || seen.has(n)) return;
      if (run.kind !== 'note') out.push({ text: ' ', path: [] });
      mark(n, []);
    });
    return this.group(joinRuns(extendRuns(out)), 0).replace(/ {2,}/g, ' ').trim();
  }

  // Puts the wraps back around runs that follow each other
  group(runs, depth) {
    let out = '';
    for (let i = 0; i < runs.length;) {
      const wrap = runs[i].path[depth];
      if (!wrap) {
        out += runs[i++].text;
        continue;
      }
      let end = i + 1;
      for (let j = end; j < runs.length; j++) {
        if (runs[j].path[depth] === wrap) end = j + 1;
        else if (runs[j].text.trim()) break;
      }
      const content = this.group(runs.slice(i, end), depth + 1);
      const inner = content.trim();
      out += /^\s*/.exec(content)[0] + (inner ? wrap(inner) + /\s*$/.exec(content)[0] : '');
      i = end;
    }
    return out;
  }
}

/**
 * [[title|text]]. text may be the title with a particle: 파리의 → [[파리]]의.
 * own: how the source title alone was translated (links without a label), or null: such a
 * link shows the title of the Korean page (Turkey: 튀르키예, not 터키 or 칠면조).
 */
function renderLink(title, text, own) {
  // What the translator took into the tag: "은 파리", "7구,"
  const lead = new RegExp('^(?:' + PARTICLES + ')\\s+(?=\\S)').exec(text);
  if (lead) return lead[0] + renderLink(title, text.slice(lead[0].length), own);
  const stop = /[^,;:\s]([,;:]+)$/.exec(text);
  if (stop) return renderLink(title, text.slice(0, -stop[1].length), own) + stop[1];

  const base = withoutQualifier(title);
  for (const name of [title, base, own]) {
    if (!name || !text.startsWith(name)) continue;
    const particle = text.slice(name.length).trim();
    if (particle && !PARTICLE_RE.test(particle)) continue;
    const shown = own === null ? name : base;
    return (shown === title ? `[[${title}]]` : `[[${title}|${shown}]]`) + (shown === name ? particle : fitParticle(shown, particle));
  }
  const m = LABEL_PARTICLE_RE.exec(text);
  // 은 and 을 only after a consonant: not 마을, 가을
  if (m && !(/^[은을]$/.test(m[2]) && !endsClosed(m[1]))) return `[[${title}|${m[1]}]]${m[2]}`;
  return `[[${title}|${text}]]`;
}

// "파리 (도시)" → "파리"
function withoutQualifier(title) {
  return title.replace(/\s*\([^()]*\)$/, '') || title;
}

// Length of the end of text that is word, white space aside; -1 when text does not end so
function tailLength(text, word) {
  let at = text.length;
  for (let i = word.length - 1; i >= 0; i--) {
    while (at > 0 && /\s/.test(text[at - 1])) at--;
    if (at === 0 || text[at - 1] !== word[i]) return -1;
    at--;
  }
  return text.length - at;
}

function headLength(text, word) {
  let at = 0;
  for (const c of word) {
    while (at < text.length && /\s/.test(text[at])) at++;
    if (text[at] !== c) return -1;
    at++;
  }
  return at;
}

// 아레 [키파]의 → [아레키파]의, when the name of the piece is known
function extendRuns(runs) {
  const out = runs.map((r) => ({ ...r }));
  out.forEach((run, i) => {
    const wrap = run.path[run.path.length - 1];
    const text = run.text.replace(/\s+/g, '');
    if (!wrap || !wrap.names || run.kind || !text) return;
    const outer = run.path.length - 1;
    const neighbour = (r) => (r && !r.kind && r.path.length === outer && r.path.every((w, n) => w === run.path[n]) ? r : { text: '' });
    const before = neighbour(out[i - 1]);
    const after = neighbour(out[i + 1]);
    for (const name of wrap.names()) {
      const word = (name || '').replace(/\s+/g, '');
      const at = word.indexOf(text);
      if (at < 0 || word === text) continue;
      const left = tailLength(before.text, word.slice(0, at));
      const right = headLength(after.text, word.slice(at + text.length));
      if (left < 0 || right < 0) continue;
      run.text = name;
      before.text = before.text.slice(0, before.text.length - left);
      after.text = after.text.slice(right);
      return;
    }
  });
  return out;
}

// Takes away the white space that the translator puts between a piece with markup and what
// belongs to it: particles, punctuation, footnotes
function joinRuns(runs) {
  const out = runs.map((r) => (r.kind ? { ...r } : {
    ...r, text: r.text.replace(/(\S)\s+(?=[.,;:!?)](?:\s|$))/g, '$1').replace(/([(“‘])\s+(?=\S)/g, '$1')
  }));
  for (let i = 1; i < out.length; i++) {
    const before = out[i - 1];
    const next = out[i];
    if (!/\s$/.test(before.text) && !/^\s/.test(next.text)) continue;
    if (!before.text.trim()) {
      // White space of its own between two pieces: it goes with the first
      if (i < 2) continue;
      if (!joins(out[i - 2], next)) continue;
      before.text = '';
      next.text = next.text.trimStart();
      continue;
    }
    if (joins(before, next)) {
      before.text = before.text.trimEnd();
      next.text = next.text.trimStart();
    }
  }
  return out.filter((r) => r.text);
}

function joins(before, next) {
  if (next.kind === 'note') return true;
  if (next.kind) return /[([“‘「『]\s*$/.test(before.text);
  const text = next.text.trimStart();
  if (!text) return false;
  if (/^[.,;:!?)\]”’」』%]/.test(text) || /[([“‘「『]\s*$/.test(before.text)) return true;
  // "이" after a footnote rather begins a new phrase ("이 탑은")
  if (before.kind === 'note' && /^이(?:\s|$)/.test(text)) return false;
  return ENDING_RE.test(text);
}

module.exports = { MachineTranslation, fileOptionReader, fitParticle, escapeHtml, decodeHtml };
