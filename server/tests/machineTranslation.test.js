// node --test tests/machineTranslation.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { MachineTranslation, fileOptionReader, fitParticle } = require('../src/utils/machineTranslation');

const LINKS = ['Paris → 파리', 'Turkey → 튀르키예', 'Arequipa → 아레키파', 'Mercury (planet) → 수성 (행성)'];

// dictionary: string → its translation; a string that is not in it stays as it is
function translate(text, dictionary = {}, options = {}) {
  const page = new MachineTranslation(text, { links: LINKS, ...options });
  return { strings: page.strings, text: page.render(page.strings.map((s) => dictionary[s] ?? s)) };
}

test('markup survives when nothing is changed', () => {
  const text = [
    "'''Foo''' is <small>a thing</small>,<ref name=\"WV1\"/> see {{lang|fr|la chose}} there.<ref name=\"WV2\"/> It is.",
    '', '* one<br />two', '{| class="wikitable"', '|+ Caption', '! A !! style="x" | B', '|-', '| c || d', '|}',
    '<!-- note -->', 'an open <gallery> and <imagemap> and <ref> tag', '<nowiki>[[x]]</nowiki> and <math>a_b</math> here', '{{unclosed and [[unclosed'
  ].join('\n');
  assert.equal(translate(text).text, text);
});

test('pieces move with their words; spaces and particles are repaired', () => {
  const { strings, text } = translate("'''Foo''' is a city in [[Paris]],<ref name=\"WV1\"/> near [[Turkey]].<ref name=\"WV2\"/> Next one.", {
    '<a i=0>Foo</a> is a city in <a i=1>Paris</a>,<a i=2>[2]</a> near <a i=3>Turkey</a>.':
      '<a i=0>푸</a> 는 <a i=3>터키</a> 와 가까운 <a i=1>파리의</a> 도시 <a i=2>[2]</a> 입니다 .',
    Turkey: '터키', Paris: '파리', 'Next one.': '다음 것입니다.'
  });
  assert.equal(text, "'''푸'''는 [[튀르키예]]와 가까운 [[파리]]의 도시<ref name=\"WV1\"/>이다.<ref name=\"WV2\"/> 다음 것이다.");
  // The footnote after the sentence is not in the string
  assert.ok(strings.includes('Next one.'));
});

test('a tag that ends in the middle of a word', () => {
  assert.equal(translate('A bridge of [[Arequipa]] here', {
    'A bridge of <a i=0>Arequipa</a> here': '여기 아레 <a i=0>키파</a> 의 다리', Arequipa: '아레키파'
  }).text, '여기 [[아레키파]]의 다리');
});

test('what the translator loses or repeats', () => {
  assert.equal(translate('It has {{foo}} and,<ref name="WV1"/> more', {
    'It has <a i=0>[0]</a> and,<a i=1>[1]</a> more': '그것은 <a i=1>[1]</a> 더 <a i=1>[1]</a> 있다'
  }).text, '그것은<ref name="WV1"/> 더 있다 {{foo}}');
});

test('links', () => {
  const one = (wikitext, sent, answer, more = {}) => translate(`See ${wikitext} x`, { [`See <a i=0>${sent}</a> x`]: `<a i=0>${answer}</a> x`, ...more }).text;
  assert.equal(one('[[Paris|the city]]', 'the city', '그 도시를'), '[[파리|그 도시]]를 x');
  assert.equal(one('[[Paris|the village]]', 'the village', '마을'), '[[파리|마을]] x');
  assert.equal(one('[[Mercury (planet)|Mercury]]', 'Mercury', '수성은'), '[[수성 (행성)|수성]]은 x');
  assert.equal(one('[[Gary Barber]]', 'Gary Barber', '게리 바버가', { 'Gary Barber': '게리 바버' }), '[[게리 바버]]가 x');
  assert.equal(one('[[Foo (film)|Foo]]', 'Foo', '푸', { 'Foo (film)': '푸(영화)' }), '[[푸 (영화)|푸]] x');
  assert.equal(one('[[:fr:Paris|Paris]]', 'Paris', '파리'), '[[:fr:Paris|파리]] x');
  assert.equal(one('[https://a.org the site]', 'the site', '사이트'), '[https://a.org 사이트] x');
  // Only links to pages with a Korean title: nothing to translate
  assert.deepEqual(translate('* [[Paris]], [[Turkey]]').text, '* [[파리]], [[튀르키예]]');
});

test('headings: customary names, links to sections, lists of sources', () => {
  const { strings, text } = translate('== Early life ==\nSee [[#Early life|above]]\n== References ==\n* Smith, A book\n=== Web ===\n* Another\n== See also ==\n* A thing', {
    'Early life': '생애', 'See <a i=0>above</a>': '<a i=0>위</a> 참고', Web: '웹', 'A thing': '어떤 것'
  });
  assert.equal(text, '== 생애 ==\n[[#생애|위]] 참고\n== 각주 ==\n* Smith, A book\n=== 웹 ===\n* Another\n== 같이 보기 ==\n* 어떤 것');
  assert.ok(!strings.includes('Another'));
});

test('templates: texts are translated, names and settings are not', () => {
  const { strings } = translate(`{{Infobox person
| name = Foo Bar
| image = Foo Bar.jpg
| caption = Foo in 1900
| occupation = actor
| nationality = French
| image_size = Large one
| status = yes
| website = {{URL|foo.org}}
}}
{{main|Paris|History of foo}} {{cite web|title=A long title of some page}} {{lang|fr|une longue phrase en langue française}}
{{Taxobox|genus=Panthera leo|image_caption=A lion}} {{efn|name=Note|Short text}} {{chart|chart=My chart}}`);
  assert.deepEqual(strings, ['Foo Bar', 'Foo in 1900', 'actor', 'French', 'History of foo', 'A lion', 'Short text']);
  assert.equal(translate('{{main|Paris}}').text, '{{main|파리}}');
});

test('measures: the translator reads them, the template stays', () => {
  assert.equal(translate('A {{convert|500|m|ft}} bridge', {
    'A <a i=0>500 m</a> bridge': '<a i=0>500m의</a> 다리'
  }).text, '{{convert|500|m|ft}}의 다리');
});

test('images, galleries and image maps', () => {
  const options = { fileOption: fileOptionReader([{ name: 'img_thumbnail', aliases: ['mini'] }, { name: 'img_upright', aliases: ['hochkant=$1'] }]) };
  assert.equal(translate('[[File:A b.jpg|mini|hochkant=1.2|200px|alt=Old view|A view of [[Paris]]]]', {
    'Old view': '옛 모습', 'A view of <a i=0>Paris</a>': '<a i=0>파리</a> 의 모습', Paris: '파리'
  }, options).text, '[[File:A b.jpg|thumb|upright=1.2|200px|alt=옛 모습|[[파리]]의 모습]]');
  assert.equal(translate('<gallery mode="packed">\nFile:A b.jpg|One\nC d.png\n</gallery>', { One: '하나' }).text,
    '<gallery mode="packed">\nFile:A b.jpg|하나\nC d.png\n</gallery>');
  assert.equal(translate('<imagemap>\nImage:A b.jpg|thumb|One\nrect 1 2 3 4 [[Paris]]\ndesc none\n</imagemap>', { One: '하나' }).text,
    '<imagemap>\nImage:A b.jpg|thumb|하나\nrect 1 2 3 4 [[파리]]\ndesc none\n</imagemap>');
});

test('footnotes with sentences: the sentences only', () => {
  assert.equal(translate('Foo.<ref group="n">It was so. [https://a.org A source]</ref>', {
    'Foo.': '푸.', 'It was so.': '그랬습니다.'
  }).text, '푸.<ref group="n">그랬다. [https://a.org A source]</ref>');
});

test('numbers in brackets, entities and signs of the text itself', () => {
  assert.equal(translate('He said [1] &amp; a &lt; b &ndash; {{foo}} then', {}).text, 'He said [1] &amp; a &lt; b – {{foo}} then');
});

test('particles that fit another word', () => {
  assert.equal(fitParticle('제국', '로부터'), '으로부터');
  assert.equal(fitParticle('서울', '으로'), '로');
  assert.equal(fitParticle('튀르키예', '은'), '는');
  assert.equal(fitParticle('Foo', '은'), '은');
});
