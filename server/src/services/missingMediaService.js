const { KO_API_URL, upperFirst } = require('./maintenanceTemplateService');
const {
  OPAQUE_RE, parseTemplates, readTemplate, namespacePattern, normalizeTemplateName
} = require('../utils/textProcessor');
const { restoreLostRefs } = require('../utils/refMarkers');

// Takes the images, sounds and videos that neither the Korean Wikipedia nor Commons has out
// of a page before it is translated: mostly files uploaded to the source Wikipedia only
// (album covers, logos). Found in:
//   - [[File:A.jpg|thumb|caption]], and [[Media:A.ogg|text]], of which the text stays
//   - the lines of <gallery>, with or without "File:", and <imagemap>
//   - parameters of templates: image=A.jpg, image=File:A.jpg, {{Audio|A.ogg|text}}
// Whatever cannot be looked up stays.

const BATCH = 50;
const EXTENSION = '\\.(?:jpe?g|png|gif|svg|webp|tiff?|xcf|pdf|djvu|og[agvx]|opus|wav|mp3|flac|midi?|webm|mpe?g|stl)';

// Names of parameters that hold a file, in any language. A bare file name elsewhere
// (title=Report.pdf) counts only when the source Wikipedia has such a file.
const MEDIA_KEY_RE = new RegExp([
  'image', 'img', 'photo', 'picture', 'pic\\d*$', 'logo', 'flag', 'seal', 'shield', 'coat', 'emblem', 'map\\d*$', '^map',
  'file', 'audio', 'sound', 'video', 'cover', 'poster', 'signature', 'icon', 'portrait',
  'bild', 'foto', 'karte', 'wappen', 'datei', 'imagen', 'imagem', 'imagine', 'immagine', 'mapa', 'archivo', 'fichier',
  'blason', 'drapeau', 'carte', '画像', '写真', '地図', 'ファイル', 'ロゴ', '[图圖]', '照片', '文件',
  'изображение', 'фото', 'файл', 'карта', 'логотип', '그림', '이미지', '사진', '파일', '지도', '로고', '표지', '포스터', '서명'
].join('|'), 'i');

// Names on English Wikipedia (the others are found through interlanguage links)
// {{Gallery|file|caption|file|caption}}
const GALLERY_TEMPLATES = new Set(['gallery']);
// {{Audio|file|text}}: the text is part of the sentence
const AUDIO_TEMPLATES = new Set(['audio']);
// Nothing without their files, which are in named parameters
const MEDIA_TEMPLATES = new Set([
  'multiple image', 'listen', 'css image crop', 'annotated image', 'annotated image 4', 'superimpose', 'superimpose2',
  'photomontage', 'double image', 'auto images', 'wide image', 'tall image', 'panorama'
]);

class MissingMedia {
  // wiki: the MaintenanceTemplates whose requests and cache are used
  constructor({ wiki }) {
    this.wiki = wiki;
    this.files = new Map();   // apiUrl → Map(file → { time })
  }

  // Map of file → can this wiki show it? Not in the map: could not tell.
  async lookupFiles(apiUrl, files) {
    // Only files that are there are remembered: a missing one may be uploaded at any time
    const cache = this.wiki.cacheOf(this.files, apiUrl);
    if (cache.size > 20000) cache.clear();
    const result = new Map(files.filter((f) => this.wiki.isFresh(cache.get(f))).map((f) => [f, true]));
    const rest = files.filter((f) => !result.has(f));
    for (let i = 0; i < rest.length; i += BATCH) {
      const batch = rest.slice(i, i + BATCH);
      try {
        const { query } = await this.wiki.ask(apiUrl, {
          action: 'query', titles: batch.map((f) => 'File:' + f).join('|'), prop: 'imageinfo', iiprop: 'timestamp', redirects: 1
        });
        const next = new Map([...(query.normalized || []), ...(query.redirects || [])].map((r) => [r.from, r.to]));
        // '' when the file is neither here nor on Commons; left out for invalid titles
        const repository = new Map((query.pages || []).map((p) => [p.title, p.imagerepository]));
        batch.forEach((f) => {
          let title = 'File:' + f;
          for (let n = 0; n < 5 && next.has(title); n++) title = next.get(title);
          if (typeof repository.get(title) !== 'string') return;
          result.set(f, repository.get(title) !== '');
          if (result.get(f)) cache.set(f, { time: this.wiki.now() });
        });
      } catch (e) {
        this.wiki.onError('Error looking up files on ' + apiUrl, e);
      }
    }
    return result;
  }

  /**
   * The text without those files. fileNames, mediaNames: the source wiki's names of the File
   * and Media namespaces (fetchNamespaceNames). Never rejects: when the API fails they stay.
   */
  async clean(text, apiUrl, { file = [], media = [] } = {}) {
    try {
      const found = findMedia(text, [...new Set(['File', 'Image', '파일', '그림', ...file])], [...new Set(['Media', '미디어', ...media])]);
      if (!found.length) return text;
      const onKo = await this.lookupFiles(KO_API_URL, [...new Set(found.map((m) => m.file))]);
      let missing = found.filter((m) => onKo.get(m.file) === false);
      const unsure = [...new Set(missing.filter((m) => m.unsure).map((m) => m.file))];
      if (unsure.length) {
        const onSource = await this.lookupFiles(apiUrl, unsure);
        missing = missing.filter((m) => !m.unsure || onSource.get(m.file));
      }
      if (!missing.length) return text;

      const names = [...new Set(missing.filter((m) => m.template && m.template.name).map((m) => upperFirst(m.template.name)))];
      const templates = await this.wiki.lookup(apiUrl, names, 'en');
      const englishName = (name) => {
        const page = templates.get(upperFirst(name));
        return normalizeTemplateName(page ? page.link || page.target : name);
      };
      const out = restoreLostRefs(text, applyEdits(text, editsFor(found, new Set(missing), englishName)));
      return out.trim() ? out : text;
    } catch (e) {
      this.wiki.onError('Error looking up files missing on the Korean Wikipedia', e);
      return text;
    }
  }
}

// File name as in its title, or '' when it is made by a template or cannot be one
function normalizeFile(name) {
  let file = name.replace(/&(amp|quot|#0?39);/g, (all, e) => ({ amp: '&', quot: '"' }[e] || "'"));
  if (/%[\da-f]{2}/i.test(file)) {
    try {
      file = decodeURIComponent(file);
    } catch (e) {
      // a "%" of its own
    }
  }
  file = file.replace(/[\u200e\u200f\u200b\ufeff]/g, '').replace(/[\s_]+/g, ' ').trim();
  return /[[\]{}<>|#/:]/.test(file) ? '' : upperFirst(file);
}

/**
 * Every use of a file: [{ kind, file, start, end, … }], start and end of what goes with it:
 *   'link'    [[File:…]]; label: { start, end } of the text of a [[Media:…]] link
 *   'line'    a line of a gallery; gallery: { start, end, lines: how many }
 *   'block'   an <imagemap>
 *   'param'   the value of a template's parameter; template: { name, params, start, end }, key;
 *             unsure: may be something else than a file
 */
function findMedia(text, fileNames, mediaNames) {
  // Comments, nowiki and the like hold no files; everything else keeps its place
  const masked = text.replace(new RegExp(OPAQUE_RE.source, 'gi'), (m) => m.replace(/[^\n]/g, ' '));
  const ns = namespacePattern(fileNames);
  const out = [];
  const add = (use, name) => {
    const file = normalizeFile(name);
    if (file) out.push({ ...use, file });
  };

  const linkRe = new RegExp('^\\[\\[\\s*(?:(' + ns + ')|' + namespacePattern(mediaNames) + ')\\s*:([^|\\]]*)', 'i');
  const open = [];
  for (const m of masked.matchAll(/\[\[|\]+/g)) {
    if (m[0] === '[[') {
      open.push(m.index);
      continue;
    }
    // Of an odd number of brackets the first one ends an external link in a caption
    for (let i = m.index + m[0].length % 2; i < m.index + m[0].length && open.length; i += 2) {
      const start = open.pop();
      const end = i + 2;
      const link = linkRe.exec(masked.slice(start, end));
      if (!link) continue;
      const bar = start + link[0].length;
      add({
        kind: 'link', start, end,
        label: link[1] ? null : masked[bar] === '|' ? { start: bar + 1, end: end - 2 } : { start: bar - link[2].length, end: end - 2 }
      }, link[2]);
    }
  }

  const lineRe = new RegExp('^([ \\t]*)(?:' + ns + '\\s*:)?([^|\\n]*' + EXTENSION + ')[ \\t]*(?:\\|.*)?$', 'gim');
  for (const m of masked.matchAll(/<(gallery|imagemap)\b[^>]*(?<!\/)>([\s\S]*?)<\/\1\s*>/gi)) {
    const block = { start: m.index, end: m.index + m[0].length, lines: 0 };
    const bodyStart = m.index + m[0].indexOf('>') + 1;
    for (const line of m[2].matchAll(lineRe)) {
      if (m[1].toLowerCase() === 'imagemap') {
        add({ kind: 'block', start: block.start, end: block.end }, line[2]);
        break;
      }
      block.lines++;
      const start = bodyStart + line.index;
      add({ kind: 'line', start, end: start + line[0].length, gallery: block }, line[2]);
    }
  }

  const valueRe = new RegExp('^(' + ns + '\\s*:)?([^\\n|]+' + EXTENSION + ')$', 'i');
  const visit = (nodes) => nodes.forEach((node) => {
    const template = { ...readTemplate(masked, node), start: node.start, end: node.end };
    template.params.forEach((p, key) => {
      const raw = masked.slice(p.start, p.end);
      const value = valueRe.exec(raw.trim());
      if (!value) return;
      const start = p.start + raw.length - raw.trimStart().length;
      add({
        kind: 'param', start, end: start + raw.trim().length, template, key,
        unsure: !value[1] && !MEDIA_KEY_RE.test(key)
      }, value[2]);
    });
    visit(node.children);
  });
  visit(parseTemplates(masked));
  return out;
}

// The ranges to cut out of the text for the missing files: [{ start, end }]
function editsFor(found, missing, englishName) {
  const edits = [];
  const cut = (start, end) => edits.push({ start, end });
  const cutAround = (whole, kept) => {
    cut(whole.start, kept.start);
    cut(kept.end, whole.end);
  };
  const galleries = new Map();
  const templates = new Map();
  const group = (map, key, use) => map.set(key, [...(map.get(key) || []), use]);
  for (const use of missing) {
    if (use.kind === 'line') group(galleries, use.gallery, use);
    else if (use.kind === 'param') group(templates, use.template, use);
    else if (use.label) cutAround(use, use.label);
    else cut(use.start, use.end);
  }

  galleries.forEach((lines, gallery) => {
    if (lines.length === gallery.lines) cut(gallery.start, gallery.end);
    else lines.forEach((l) => cut(l.start, l.end));
  });

  templates.forEach((uses, template) => {
    const { name, params } = template;
    const files = found.filter((u) => u.template === template);
    const english = name && englishName(name);
    const allMissing = files.every((u) => missing.has(u));
    const text = params.get('2');
    if (AUDIO_TEMPLATES.has(english) && allMissing && text && text.start < text.end) {
      cutAround(template, text);
    } else if (name && allMissing && (MEDIA_TEMPLATES.has(english) || files.some((u) => u.key === '1'))) {
      cut(template.start, template.end);
    } else {
      uses.forEach((u) => {
        const p = params.get(u.key);
        const caption = params.get(String(Number(u.key) + 1));
        if (GALLERY_TEMPLATES.has(english) && caption && caption.start === p.end + 1) cut(p.start - 1, caption.end);
        else cut(u.start, u.end);
      });
    }
  });
  return edits;
}

// Cuts ranges out of a text, with the lines and list items that have nothing else in them
function applyEdits(text, edits) {
  let out = '';
  let pos = 0;
  for (const { start, end } of edits.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (start < pos) continue;   // inside something that went already
    out += text.slice(pos, start);
    pos = end;
    const lineStart = out.lastIndexOf('\n') + 1;
    const newline = text.indexOf('\n', pos);
    const lineEnd = newline < 0 ? text.length : newline + 1;
    if (/^[*#:;]*[ \t]*$/.test(out.slice(lineStart)) && !text.slice(pos, lineEnd).trim()) {
      out = out.slice(0, lineStart);
      pos = lineEnd;
    }
  }
  return out + text.slice(pos);
}

module.exports = { MissingMedia };
