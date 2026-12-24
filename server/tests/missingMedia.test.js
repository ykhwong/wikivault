// node --test tests/missingMedia.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { MaintenanceTemplates } = require('../src/services/maintenanceTemplateService');
const { MissingMedia } = require('../src/services/missingMediaService');

const DE = 'https://de.wikipedia.org/w/api.php';
const KO = 'https://ko.wikipedia.org/w/api.php';
const NAMES = { file: ['File', 'Image', 'Datei', 'Bild'], media: ['Media', 'Medium'] };
// Files whose name begins with "ok" are on Commons, the others on dewiki only; "nowhere" on neither
const LINKS = { 'Mehrere Bilder': 'Multiple image', Galerie: 'Gallery' };

function setup({ down = () => false } = {}) {
  const errors = [];
  const request = async (url, params) => {
    if (down(url)) throw new Error('down');
    const own = url === KO ? '파일:' : 'Datei:';
    const q = { normalized: [], pages: [] };
    for (const title of params.titles.split('|')) {
      if (title.startsWith('File:')) {
        const name = title.slice(5);
        q.normalized.push({ from: title, to: own + name });
        const repository = /^ok/i.test(name) ? 'shared' : url === DE && !/^nowhere/i.test(name) ? 'local' : '';
        q.pages.push({ title: own + name, imagerepository: repository });
      } else {
        const en = LINKS[title.slice(9)];
        q.pages.push({ title, ...(en && { langlinks: [{ title: 'Template:' + en }] }) });
      }
    }
    return { query: q };
  };
  const wiki = new MaintenanceTemplates({ request, onError: (m) => errors.push(m) });
  const service = new MissingMedia({ wiki });
  return { clean: (text) => service.clean(text, DE, NAMES), errors };
}

const cases = (list) => async () => {
  const { clean } = setup();
  for (const [before, after] of list) assert.equal(await clean(before), after, before);
};

test('file links, whatever the namespace is called', cases([
  ['a [[파일:22.jpg]]b', 'a b'],
  ['a [[그림:22.jpg|200px]]b', 'a b'],
  ['a [[image: 22.jpg |200px|thumb]]b', 'a b'],
  ['a [[ Datei:My_file.PNG|mini]]b', 'a b'],
  ['a [[File:A%20b.svg]]b', 'a b'],
  ['a [[File:ok.jpg|thumb|x]]b', 'a [[File:ok.jpg|thumb|x]]b'],
  ['a [[:File:22.jpg]] [[22.jpg]]b', 'a [[:File:22.jpg]] [[22.jpg]]b']
]));

test('captions with links, templates and nested files', cases([
  ['x\n[[File:22.jpg|thumb|A [[B|C]] {{lang|fr|d}} [https://e.example f]]]\ny', 'x\ny'],
  ['[[File:22.jpg|thumb|A [[B]]]] c', ' c'],
  ['[[File:ok.jpg|thumb|A [[File:22.jpg|10px]] b]]', '[[File:ok.jpg|thumb|A  b]]'],
  ['* a\n* [[File:22.jpg]] [[File:23.jpg]]\n* b', '* a\n* b']
]));

test('Media links leave their text', cases([
  ['a [[Medium:x.ogg|listen]] [[Media:x.ogg]] b', 'a listen x.ogg b']
]));

test('galleries: lines with and without a namespace', cases([
  ['<gallery mode="packed">\nFile:22.jpg|A [[B|C]]\nok.jpg|D\n그림:23.jpg\n24.jpg|E\nBild:ok2.jpg\n</gallery>',
    '<gallery mode="packed">\nok.jpg|D\nBild:ok2.jpg\n</gallery>'],
  ['a\n<gallery>\n22.jpg|A\nImage:23.jpg\n</gallery>\nb', 'a\nb'],
  ['a\n<imagemap>\nFile:22.jpg|100px\nrect 1 2 3 4 [[X]]\n</imagemap>\nb', 'a\nb']
]));

test('parameters: only the value goes', cases([
  ['{{Infobox|name=N\n| image = 22.jpg\n| 그림=23.jpg|Bild1 = Datei:24.jpg <!-- c -->|logo=ok.svg}}',
    '{{Infobox|name=N\n| image = \n| 그림=|Bild1 =  <!-- c -->|logo=ok.svg}}'],
  ['{{Infobox|image=[[File:22.jpg|200px]]|a={{Sub|image=23.jpg}}}}', '{{Infobox|image=|a={{Sub|image=}}}}'],
  ['{{#if:x|File:22.jpg|y}}', '{{#if:x||y}}'],
  ['{{IPA|de|abc|22.ogg}}', '{{IPA|de|abc|}}']
]));

test('a bare name in another parameter: only if the source wiki has the file', cases([
  ['{{Cite web|title=Nowhere report.pdf|url=https://a.example/image.jpg}}', '{{Cite web|title=Nowhere report.pdf|url=https://a.example/image.jpg}}'],
  ['{{Box|content=22.jpg|image=Nowhere.jpg}}', '{{Box|content=|image=}}']
]));

test('templates that are nothing without their files', cases([
  ['a\n{{Mehrere Bilder|image1=22.jpg|caption1=A|image2=23.jpg}}\nb', 'a\nb'],
  ['{{Mehrere Bilder|image1=22.jpg|caption1=A|image2=ok.jpg}}', '{{Mehrere Bilder|image1=|caption1=A|image2=ok.jpg}}'],
  ['a {{Audio|22.ogg|the [[word]]}} b {{Audio|22.ogg}}c', 'a the [[word]] b c'],
  ['{{Galerie|title=T|File:22.jpg|A|ok.jpg|B|Datei:23.jpg|C}}', '{{Galerie|title=T|ok.jpg|B}}'],
  ['a {{Galerie|File:22.jpg|A|Datei:23.jpg}}b', 'a b']
]));

test('comments and nowiki are left alone', cases([
  ['<!-- [[File:22.jpg]] --> <nowiki>[[File:22.jpg]]</nowiki> x', '<!-- [[File:22.jpg]] --> <nowiki>[[File:22.jpg]]</nowiki> x']
]));

test('a named footnote defined in a caption moves to its next use', cases([
  ['[[File:22.jpg|thumb|A<ref name="r">Book, 1999</ref>]]B<ref name="r" />', 'B<ref name="r">Book, 1999</ref>']
]));

test('files that cannot be looked up stay', async () => {
  const text = '[[File:22.jpg]] {{Box|content=22.jpg}}';
  const all = setup({ down: () => true });
  assert.equal(await all.clean(text), text);
  assert.ok(all.errors.length);
  assert.equal(await setup({ down: (url) => url === DE }).clean('a' + text), 'a {{Box|content=22.jpg}}');
});
