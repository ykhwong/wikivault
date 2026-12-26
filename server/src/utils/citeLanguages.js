const { parseTemplates, readTemplate, normalizeTemplateName } = require('./textProcessor');

// The Wikipedias that 출처 찾기 reads footnotes from, and what is different in each of them
// when its pages are split into sentences and its footnotes made Korean (citeSentences.js).
// Pure functions. Another language needs its entry here, and footnotes that the Korean
// citation templates understand: citeService only offers those that they show without an error.

/** By host. english: its name in the question to the models; korean: in their notes */
const SOURCE_WIKIS = new Map([
  ['en.wikipedia.org', { lang: 'en', english: 'English', korean: '영어' }],
  ['ja.wikipedia.org', { lang: 'ja', english: 'Japanese', korean: '일본어' }],
  ['zh.wikipedia.org', { lang: 'zh', english: 'Chinese', korean: '중국어' }]
]);

// Sections without sentences to compare
const titles = (list) => new RegExp(`^(?:${list})(?=$|[\\s・、，,/及和與与およびと（(])`);
const END_SECTIONS = {
  en: /^(?:see also|references|notes|footnotes|citations|sources|works cited|bibliography|further reading|external links|gallery)\b/i,
  ja: titles('脚注|脚註|注釈|注記|註釈|註|注|出典|参照|参考|参考文献|参考資料|引用文献|関連文献|関連書籍|関連図書|文献|関連項目|外部リンク|ギャラリー'),
  zh: titles('[註注][釋释解]|[腳脚][註注]|[備备][註注]|[參参][見见看閱阅照考]|[參参]考(?:文[獻献]|[資资]料|[來来]源|[書书]目|[書书]籍)|[資资]料[來来]源|[來来]源|引用|文[獻献]|相[關关](?:[條条]目|[連链][結接])|外部(?:[鏈链连連][接結结])|(?:延伸|[擴扩]展|[進进][階阶])[閱阅][讀读]|[圖图][庫库片集]|[畫画]廊')
};
const endSections = (lang) => END_SECTIONS[lang] || END_SECTIONS.en;

/** Do its sentences end with 。, without a space behind? */
const isWide = (lang) => lang === 'ja' || lang === 'zh';

// Templates whose text is part of the sentence they are in, beside those of English
// Wikipedia: which parameters show it. The first one that is there counts.
const TEXT_TEMPLATES = {
  ja: new Map([
    ...['仮リンク', '読み仮名', '読み仮名 ruby不使用', 'ruby', 'ルビ', '要出典範囲', '要検証範囲', '信頼性要検証範囲', '疑問点範囲', '補助漢字フォント',
      'jis2004フォント', 'jis90フォント', 'cp932フォント', 'larger', 'smaller'].map((name) => [name, ['1']]),
    ['fontsize', ['2']]
  ]),
  zh: new Map([
    ...['interlanguage link multi', 'ruby', 'larger', 'smaller', '僻字'].map((name) => [name, ['1']]),
    // {{le|local title|English title|shown text}}, {{tsl|en|English title|local title|shown text}}
    ['le', ['3', '1']],
    ...['tsl', 'translink'].map((name) => [name, ['4', '3', '2']])
  ])
};

/**
 * What a template of ja or zh Wikipedia shows inside a sentence, as for removeTemplates;
 * null when it is none of theirs.
 * @param {(key: string) => Object[]} at the parameter as a list, empty when it is missing
 */
function templateText(lang, name, at) {
  // {{link-en|local title|English title|shown text}}
  const keys = lang === 'zh' && /^link-(?!wd$)[a-z-]+$/.test(name) ? ['3', '1'] : TEXT_TEMPLATES[lang] && TEXT_TEMPLATES[lang].get(name);
  if (keys) return keys.map(at).find((part) => part.length) || [];
  // The dates of a life, in the first sentence: {{bd|1452年|4月15日|1519年|5月2日}}
  if (lang === 'zh' && name === 'bd') return [...at('1'), ...at('2'), '－', ...at('3'), ...at('4')];
  return null;
}

/**
 * Chinese pages hold texts for several regions: -{zh-hans:内存;zh-hant:記憶體;}-, -{A|…}-.
 * One of them stays. No other Wikipedia of SOURCE_WIKIS reads this markup.
 */
function withoutVariants(wikitext, lang) {
  if (lang !== 'zh') return wikitext;
  return wikitext.replace(/-\{(?!\{)((?:(?!-\{|\}-)[\s\S])*)\}-/g, (all, content) => {
    const flags = /^\s*([A-Za-z](?:\s*;\s*[A-Za-z-]+)*|zh(?:-[a-z]+)*(?:\s*;\s*zh-[a-z]+)*)?\s*\|/.exec(content);
    // Rules for the rest of the page (H, -) and for its title (T) show nothing
    if (flags && /^[HT]$/.test((flags[1] || '').trim())) return '';
    const text = flags ? content.slice(flags[0].length) : content;
    const variant = /(?:^|[;>])\s*zh(?:-[a-z]+)*\s*:\s*([^;]*)/i.exec(text);
    return variant ? variant[1].trim() : text;
  });
}

// --- Citation templates: they are those of English Wikipedia, with a few habits of their own ---

const CITATION_RE = /^(?:cite\b|citation$)/;
const DATE_KEYS = /^(?:date|year|access-?date|archive-?date|publication-?date|orig-?(?:date|year))$/;
// Parameters without a counterpart in the Korean templates: identifiers and marks of maintenance
const UNKNOWN = new Set(['ncid', 'ndljp', 'crid', 'kakenid', 'deadlink', 'dead-link', 'deadlinkdate', 'dead-link-date', 'brokendate', 'dead', 'dl',
  'url-status-date', 'deadurldate', 'dead-url-date', 'deadurl-date', 'month', 'df', 'ref']);
const DEAD_KEYS = new Set(['deadurl', 'dead-url', 'url-status']);
const DEAD = new Map([['yes', 'dead'], ['y', 'dead'], ['true', 'dead'], ['no', 'live'], ['n', 'live'], ['false', 'live']]);

/** 2018年4月14日 or 2018/4/14 → 2018-04-14, 2018年4月 → 2018-04, 1990年 → 1990; anything else stays */
function isoDate(value) {
  const plain = value.normalize('NFKC').trim().replace(/\s*(?:閲覧|閱覽|\([日月火水木金土一二三四五六]\)|星期[日一二三四五六])$/, '');
  const m = /^(\d{4})\s*年(?:\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*日)?)?$/.exec(plain) || /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?$/.exec(plain);
  if (!m) return value;
  return [m[1], m[2], m[3]].filter(Boolean).map((n) => n.padStart(2, '0')).join('-');
}

/**
 * The citation templates of a footnote as English Wikipedia would write them: dates, old
 * parameters, and the word 和書 ("Japanese book") that ja Wikipedia puts in front.
 */
function plainCitations(raw, lang) {
  if (!isWide(lang)) return raw;
  const edits = [];
  const visit = (nodes, inside) => nodes.forEach((node) => {
    visit(node.children, true);
    const { name, params, list } = readTemplate(raw, node);
    // {{en icon}}: the Korean Wikipedia has no such templates
    if (!inside && /^[a-z]{2,3} icon$/.test(normalizeTemplateName(name))) edits.push({ start: node.start, end: node.end, text: '' });
    if (!CITATION_RE.test(normalizeTemplateName(name))) return;
    const valueOf = (p) => raw.slice(p.value.start, p.value.end).replace(/<!--[\s\S]*?-->/g, '').trim();
    const has = (...keys) => keys.some((key) => params.has(key) && raw.slice(params.get(key).start, params.get(key).end).trim());
    const hasUrl = has('url', 'chapter-url', 'chapterurl', 'contribution-url', 'section-url');
    list.forEach((p) => {
      const value = valueOf(p);
      const drop = () => edits.push({ start: p.start, end: p.value.end, text: '' });
      const put = (text) => edits.push({ start: p.start, end: p.value.end, text });
      if (p.key === null || /^\d+$/.test(p.key)) {
        if (!value || /^(?:和書|洋書)$/.test(value)) drop();
        return;
      }
      const key = p.key.toLowerCase();
      if (UNKNOWN.has(key)) drop();
      else if (!value) return;
      else if (DEAD_KEYS.has(key)) {
        const status = DEAD.get(value.toLowerCase());
        // Says something about the archived copy only
        if (!has('archive-url', 'archiveurl')) drop();
        else if (status) put(`|url-status=${status}`);
      } else if (/^access-?date$/.test(key) && !hasUrl) drop();
      else if (DATE_KEYS.test(key) && isoDate(value) !== value) put(`|${p.key}=${isoDate(value)}`);
    });
  });
  visit(parseTemplates(raw), false);
  // Not what is inside a parameter that changes itself
  return edits.filter((e) => !edits.some((o) => o !== e && o.start <= e.start && o.end >= e.end)).sort((a, b) => b.start - a.start)
    .reduce((out, e) => out.slice(0, e.start) + e.text + out.slice(e.end), raw);
}

module.exports = { SOURCE_WIKIS, endSections, isWide, templateText, withoutVariants, plainCitations };
