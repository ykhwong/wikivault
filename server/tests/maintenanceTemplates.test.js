// node --test tests/maintenanceTemplates.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { findTemplates, removeTemplates } = require('../src/utils/textProcessor');
const { MaintenanceTemplates } = require('../src/services/maintenanceTemplateService');

const EN = 'https://en.wikipedia.org/w/api.php';
const FR = 'https://fr.wikipedia.org/w/api.php';

const actions = (map) => (name) => map[name.toLowerCase()] || null;
const act = actions({
  'citation needed': 'remove', 'multiple issues': 'remove', 'more citations needed': 'remove',
  'us-bio-stub': 'remove', 'clarify span': 'unwrap'
});
const strip = (text) => removeTemplates(text, act);

test('a name followed by a line break, underscores or a comment', () => {
  assert.equal(strip('{{Multiple issues\n| {{more citations needed}}\n}}\nBody'), '\nBody');
  assert.equal(strip('A{{citation_needed|date=May 2020}} B'), 'A B');
  assert.equal(strip('A{{citation needed<!-- x -->|date=May 2020}} B'), 'A B');
  assert.equal(strip('A{{Template:Citation needed}} B'), 'A B');
});

test('inside templates that stay', () => {
  assert.equal(
    strip('{{Infobox person|name=A|birth=1900{{citation needed|date=May 2020}}}} Body'),
    '{{Infobox person|name=A|birth=1900}} Body');
});

test('text on the same line as a stub template stays', () => {
  assert.equal(strip('{{Main|Foo}} Important text. {{US-bio-stub}}'), '{{Main|Foo}} Important text. ');
});

test('unwrap keeps the text, with its links and inner templates', () => {
  assert.equal(strip('He {{clarify span|won the 1998 title|date=May 2020}} twice.'), 'He won the 1998 title twice.');
  assert.equal(strip('{{clarify span|1=a = b|reason=x}}'), 'a = b');
  assert.equal(strip('{{clarify span|date=May 2020|[[A|B]] {{lang|fr|C}}{{citation needed}}}}'), '[[A|B]] {{lang|fr|C}}');
  assert.equal(strip('{{clarify span|a<ref name="r">{{cite web|url=x}} b|c</ref>|date=x}}'), 'a<ref name="r">{{cite web|url=x}} b|c</ref>');
  assert.equal(strip('a{{clarify span|date=May 2020}}b'), 'ab');
});

test('comments, nowiki, math and unbalanced braces are left alone', () => {
  for (const s of [
    '<!-- {{citation needed}} -->', '<nowiki>{{citation needed}}</nowiki>',
    '<math>\\frac{{a}}{{b}}</math>', 'a }} b', '{{{1}}}', '{{#if:x|y}}', '{{DEFAULTSORT:A}}'
  ]) assert.equal(strip(s), s);
  assert.equal(strip('{{Infobox|a {{citation needed}} text'), '{{Infobox|a  text');
  assert.equal(strip('{{Infobox|a=<!-- }} -->1}} b'), '{{Infobox|a=<!-- }} -->1}} b');
});

test('findTemplates lists nested templates and the first unnamed parameter', () => {
  assert.deepEqual(findTemplates('{{A|x=1|{{b_c}}}} {{D}}'), [
    { name: 'A', firstParam: '{{b_c}}' }, { name: 'b c', firstParam: '' }, { name: 'D', firstParam: '' }
  ]);
});

// A small pretend Wikipedia: redirects, interlanguage links and tags that show their text
const WIKI = {
  [EN]: { redirects: { Cn: 'Citation needed', Refimprove: 'More citations needed' }, shows: ['Clarify span'] },
  [FR]: {
    local: 'Modèle',
    redirects: { Refnec: 'Référence nécessaire' },
    en: { 'Référence nécessaire': 'Cn', 'Sources manquantes': 'Refimprove', Ouvrage: 'Cite book', Daté: 'Citation needed' },
    shows: ['Référence nécessaire']
  }
};

function api(log = []) {
  return async (url, params) => {
    log.push(params.action + ' ' + new URL(url).host);
    const w = WIKI[url];
    if (params.action === 'parse') {
      return { parse: { text: params.text.replace(/\{\{([^|]+)\|([^}]*)\}\}/g, (m, name, value) =>
        (w.shows.includes(name) ? `<span>${value}</span><sup>?</sup>` : `<b title="${value}">tag</b> unknown parameter "1 = ${value}"`)) } };
    }
    const ns = w.local || 'Template';
    const q = { normalized: [], redirects: [], pages: [] };
    for (const title of params.titles.split('|')) {
      let name = title.replace('Template:', '');
      name = name[0].toUpperCase() + name.slice(1);
      if (title !== ns + ':' + name) q.normalized.push({ from: title, to: ns + ':' + name });
      if (w.redirects[name]) {
        q.redirects.push({ from: ns + ':' + name, to: ns + ':' + w.redirects[name] });
        name = w.redirects[name];
      }
      const en = w.en && w.en[name];
      q.pages.push({ title: ns + ':' + name, ...(en && { langlinks: [{ lang: 'en', title: 'Template:' + en }] }) });
    }
    return { query: q };
  };
}

async function clean(service, text, url, lang) {
  return removeTemplates(text, await service.decide(text, url, lang));
}

test('enwiki: redirects, families of templates, content kept', async () => {
  const s = new MaintenanceTemplates({ request: api() });
  assert.equal(await clean(s,
    '{{refimprove}}{{Use Kenyan English}}{{Main|M}}A{{cn|date=May 2020}} {{clarify span|B}} {{As of|2020}}{{US-bio-stub}}', EN, 'en'),
  '{{Main|M}}A B {{As of|2020}}');
  assert.equal(await clean(s, 'A{{cn|a note}}', EN, 'en'), 'A', 'a parameter only quoted in a warning is not text');
});

test('other wikis: interlanguage links, also to English redirects; wrapped text stays', async () => {
  const s = new MaintenanceTemplates({ request: api() });
  assert.equal(await clean(s,
    '{{Sources manquantes}}{{Ouvrage|t}} {{refnec|le texte|date=mai 2020}}{{daté|9|10|2015}}{{À sourcer}}{{Film-stub}}', FR, 'fr'),
  '{{Ouvrage|t}} le texte');
});

test('answers are cached, and asked again when they expire', async () => {
  const log = [];
  let now = 0;
  const s = new MaintenanceTemplates({ request: api(log), cacheMs: 100, now: () => now });
  await clean(s, '{{refnec|x}}', FR, 'fr');
  const first = log.length;
  await clean(s, '{{refnec|x}}', FR, 'fr');
  assert.equal(log.length, first);
  now = 100;
  await clean(s, '{{refnec|x}}', FR, 'fr');
  assert.ok(log.length > first);
});

test('too many requests (429): waits as told and asks once more', async () => {
  const waits = [];
  const ok = api();
  let refuse = true;
  const s = new MaintenanceTemplates({
    request: async (...a) => {
      if (refuse) {
        refuse = false;
        throw Object.assign(new Error('429'), { response: { status: 429, headers: { 'retry-after': '3' } } });
      }
      return ok(...a);
    },
    sleep: async (ms) => { waits.push(ms); }
  });
  assert.equal(await clean(s, 'A{{refnec}}', FR, 'fr'), 'A');
  assert.deepEqual(waits, [3000]);
});

test('when the API fails: expired answers first, then plain names; nothing is thrown', async () => {
  let down = false;
  let now = 0;
  const errors = [];
  const ok = api();
  const s = new MaintenanceTemplates({
    request: async (...a) => { if (down) throw new Error('down'); return ok(...a); },
    cacheMs: 100, now: () => now, onError: (m) => errors.push(m)
  });
  await clean(s, '{{cn}}', EN, 'en');
  down = true;
  now = 200;
  assert.equal(await clean(s, 'A{{cn}}{{Citation needed}}{{Refimprove}}{{Main|M}}', EN, 'en'), 'A{{Refimprove}}{{Main|M}}');
  assert.equal(await clean(s, '{{À sourcer}}{{Référence souhaitée|texte}}{{Ouvrage}}', FR, 'fr'), 'texte{{Ouvrage}}');
  assert.ok(errors.length > 0);
});

test('lists hold no duplicates and none of the templates the translation keeps', () => {
  const { REMOVE, INLINE } = require('../src/config/maintenanceTemplates');
  const all = [...REMOVE, ...INLINE];
  assert.equal(new Set(all).size, all.length);
  for (const n of ['Main', 'See also', 'Further', 'As of', 'Interlanguage link', 'Cite web', 'Citation', 'Webarchive', 'Langx'])
    assert.ok(!all.includes(n), n);
});
