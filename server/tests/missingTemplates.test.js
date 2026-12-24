// node --test tests/missingTemplates.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { MaintenanceTemplates } = require('../src/services/maintenanceTemplateService');
const { MissingTemplates } = require('../src/services/missingTemplateService');
const { templateMap } = require('../src/utils/textProcessor');

const EN = 'https://en.wikipedia.org/w/api.php';
const KO = 'https://ko.wikipedia.org/w/api.php';

// Pretend Wikipedias. shows: how a template with parameters is rendered
const ko = new Set(['Infobox person', 'Cite web', 'Target', 'Lang']);
const en = {
  redirects: { Old: 'Target', Lx: 'Langx', Nw: 'Wrap' },
  ko: { Linked: '연결된 틀', 'Infobox thing': '사물 정보' },
  shows: {
    Wrap: (p) => `<span class="nowrap">${p[0]}</span>`,
    Paint: (p) => (p.length > 1 ? `<span style="color:${p[0]}">${p[1]}</span>` : ''),
    Ship: (p) => `<a title="x">HMS&#160;<i>${p[0]}</i></a> (${p[1]})`,
    Ordinal: (p) => '7<sup>e</sup>' + (p[0] ? ' ' + p[0] : ''),
    Time: (p) => (p[0] ? p[0] + ' h ' : '') + p[1] + ' min',
    Box: (p) => `<div class="box">Quote ${p.join(' ')}</div>`,
    Broken: (p) => `<strong class="error">Error: ${p[0]}</strong>`,
    Note: (p) => '<sup id="cite_ref-1" class="reference">[1]</sup>',
    Quiet: (p) => `<b title="${p[0]}">x</b><div class="preview-warning">unknown parameter "1 = ${p[0]}"</div>`,
    Weather: () => '<table><tr><td>10<sup id="cite_ref-2" class="reference">[2]</sup></td></tr></table>',
    Account: () => 'WikiVault - Account'
  }
};

function setup({ down = () => false } = {}) {
  const errors = [];
  const request = async (url, params) => {
    if (down(url, params)) throw new Error('down');
    if (params.meta === 'siteinfo') {
      return { query: { variables: ['!', 'pagename'], magicwords: [
        { name: '!', aliases: ['!'] }, { name: 'pagename', aliases: ['PAGENAME'] }, { name: 'toc', aliases: ['__TOC__'] }] } };
    }
    if (params.action === 'parse') {
      return { parse: { text: params.text.replace(/\{\{([^|}]+)\|?([^}]*)\}\}/g, (m, name, p) =>
        (en.shows[name] ? en.shows[name](p.split('|').map((v) => v.replace(/^\d+=/, ''))) : '')) } };
    }
    const q = { redirects: [], pages: [] };
    for (const title of params.titles.split('|')) {
      let name = title.replace('Template:', '');
      if (url === KO) {
        q.pages.push({ title, ...(!ko.has(name) && { missing: true }) });
        continue;
      }
      if (en.redirects[name]) {
        q.redirects.push({ from: title, to: 'Template:' + en.redirects[name] });
        name = en.redirects[name];
      }
      q.pages.push({ title: 'Template:' + name, ...(en.ko[name] && { langlinks: [{ title: '틀:' + en.ko[name] }] }) });
    }
    return { query: q };
  };
  const wiki = new MaintenanceTemplates({ request, onError: (m) => errors.push(m) });
  const service = new MissingTemplates({ wiki });
  const known = templateMap([], [{ from: ['Langx'], to: 'llang' }]);
  return { clean: (text) => service.clean(text, EN, known), errors };
}

test('templates missing on kowiki go, the others stay', async () => {
  const { clean } = setup();
  assert.equal(await clean('{{infobox person|name=A|x={{Gone|y=1}}}}\nA{{Gone}} b {{cite_web|url=x}}'),
    '{{infobox person|name=A|x=}}\nA b {{cite_web|url=x}}');
});

test('magic words, parser functions and templates renamed later stay', async () => {
  const { clean } = setup();
  const text = '{{!}} {{PAGENAME}} {{#if:x|y}} {{{1|}}} {{Langx|fr|a}} <nowiki>{{Gone}}</nowiki>';
  assert.equal(await clean(text), text);
});

test('found on kowiki under another name: renamed, nested ones and infoboxes too', async () => {
  const { clean } = setup();
  assert.equal(await clean('{{Infobox thing|a={{linked|1}}|b={{Old}}}} {{lx|fr|b}}'),
    '{{사물 정보|a={{연결된 틀|1}}|b={{Target}}}} {{llang|fr|b}}');
});

test('the text a template shows stays, whichever parameter it is', async () => {
  const { clean } = setup();
  assert.equal(await clean('He {{wrap|won [[A{{!}}B]] {{lang|fr|c}}{{Gone}}}} twice.'), 'He won [[A{{!}}B]] {{lang|fr|c}} twice.');
  assert.equal(await clean('a {{nw|1=b = c}} d'), 'a b = c d');
  assert.equal(await clean('a {{Paint|red|kept text}} b'), 'a kept text b');
  assert.equal(await clean('a {{Paint|red}}b'), 'a b', 'a setting is not text');
  assert.equal(await clean('{{Ship|[[Hood]]|51}}'), 'HMS [[Hood]] (51)');
  assert.equal(await clean('a{{Quiet|[[x]]}} b'), 'ax b', 'a parameter only quoted in a warning is not text');
});

test('text that the template itself makes stays', async () => {
  const { clean } = setup();
  assert.equal(await clean('le {{ordinal}} et le {{ordinal|[[arrondissement]]}}'), 'le 7e et le 7e [[arrondissement]]');
  assert.equal(await clean('{{Time||3}}, {{Time|2|3}}'), '3 min, 2 h 3 min', 'empty parameters stay empty');
});

test('boxes go, with only their longer parameters left', async () => {
  const { clean } = setup();
  assert.equal(await clean('a {{Box|Topic}}b'), 'a b');
  assert.equal(await clean('{{Box|Topic|A [[quoted]] sentence.|[[Author]]|note=x}}'), 'A [[quoted]] sentence.\n[[Author]]');
  assert.equal(await clean('a {{Broken|x}}b'), 'a b');
  assert.equal(await clean('a {{Weather}}b'), 'a b', 'a box with footnotes is no footnote');
  assert.equal(await clean('a {{Account|x}}b'), 'a b', 'the page it was rendered on is not text');
});

test('empty list items go with their templates', async () => {
  const { clean } = setup();
  assert.equal(await clean('* a\n* {{Gone|id=1}} {{Gone}}\n* b {{Gone}}\n** {{Gone}}'), '* a\n* b \n');
});

test('footnotes keep their sources', async () => {
  const { clean } = setup();
  const only = 'A<ref>{{Gone|title=T}}, p. 5</ref> {{Note|x}}';
  assert.equal(await clean(only), only);
  assert.equal(await clean('A<ref>{{cite web|url=https://a.example/x}} {{Gone}}</ref>'), 'A<ref>{{cite web|url=https://a.example/x}} </ref>');
});

test('a named footnote defined in a removed template moves to its next use', async () => {
  const { clean } = setup();
  const def = '<ref name="r">{{cite web|url=https://a.example/x}}</ref>';
  assert.equal(await clean(`{{Gone|a=1${def}}}A<ref name=r /> B<ref name="r"/>`), `A${def} B<ref name="r"/>`);
});

test('templates that cannot be looked up stay', async () => {
  const text = 'a {{Wrap|b}} {{Gone}}';
  let s = setup({ down: () => true });
  assert.equal(await s.clean(text), text);
  assert.ok(s.errors.length);
  s = setup({ down: (url, p) => url === EN && !!p.titles });
  assert.equal(await s.clean(text), text);
  s = setup({ down: (url, p) => p.action === 'parse' });
  assert.equal(await s.clean(text + '{{Gone|x=1}}'), text);
});

test('nothing left: the text stays as it is', async () => {
  assert.equal(await setup().clean('{{Gone}}'), '{{Gone}}');
});
