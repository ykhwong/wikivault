// node --test tests/citeSentences.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { readSource, footnotesOf, readBibliography, expandShort, isIncomplete, describe, linkTargets, koreanRef } = require('../src/utils/citeSentences');
const { linkMap } = require('../src/utils/refMarkers');
const { templateMap } = require('../src/utils/textProcessor');
const { withoutVariants, plainCitations } = require('../src/utils/citeLanguages');

const texts = (wikitext) => readSource(wikitext).sentences.map((s) => s.text);
const refsIn = (wikitext) => {
  const { sentences, markers } = readSource(wikitext);
  return sentences.map((s) => s.refs.flatMap((n) => markers[n - 1].map((r) => r.raw)));
};

test('sentences without markup, with the footnotes after their full stop', () => {
  const page = "'''Ada''' was born in [[London|the city]].<ref>A</ref> She [[write|wrote]] in 1843.<ref>B</ref><ref name=c>C</ref>\n\nShe died.";
  assert.deepEqual(texts(page), ['Ada was born in the city.', 'She wrote in 1843.', 'She died.']);
  assert.deepEqual(refsIn(page), [['<ref>A</ref>'], ['<ref>B</ref>', '<ref name=c>C</ref>'], []]);
});

test('initials and abbreviations do not end a sentence', () => {
  assert.deepEqual(texts('Lyndon B. Johnson met Dr. King. No. 31 Squadron flew at St. Mawgan. It ended.'),
    ['Lyndon B. Johnson met Dr. King.', 'No. 31 Squadron flew at St. Mawgan.', 'It ended.']);
});

test('tables, files, boxes and lists of literature are left out; sections are named', () => {
  const page = '{{Infobox person|name=Ada}}\n[[File:A.jpg|thumb|A [[cat]].]]\nLead text.\n== Life ==\nShe lived.\n{| class="wikitable"\n| Cell.\n|}\n'
    + '=== Youth ===\n* Item one.\n== References ==\n{{reflist}}\n=== Books ===\nHarvey, A.\n== Legacy ==\nIt lasts.';
  assert.deepEqual(readSource(page).sentences.map((s) => [s.section, s.text]),
    [['', 'Lead text.'], ['Life', 'She lived.'], ['Youth', 'Item one.'], ['Legacy', 'It lasts.']]);
});

test('templates that are part of a sentence keep their text', () => {
  assert.deepEqual(texts('It is {{convert|5|km|mi}} long, {{lang|fr|la rue}}, {{nowrap|10 m}} wide{{citation needed|date=May 2020}}, a {{nihongo|card|札}}.'),
    ['It is 5 km long, la rue, 10 m wide, a card.']);
});

test('{{r}} and self-closing tags are footnotes too, before other footnotes with text', () => {
  assert.deepEqual(refsIn('One.{{r|a|b}} Two.<ref name="a"/> Three.<ref group="note">A long note.</ref>'),
    [['<ref name="a"/>', '<ref name="b"/>'], ['<ref name="a"/>'], []]);
});

test('the footnote of a sentence, else the next one in its paragraph', () => {
  const { sentences } = readSource('One. Two. Three.<ref>A</ref> Four.\n\nFive.<ref>B</ref>');
  assert.deepEqual(sentences.map((s, i) => footnotesOf(sentences, i)), [
    { place: 'paragraph', refs: [1] }, { place: 'paragraph', refs: [1] }, { place: 'sentence', refs: [1] },
    { place: null, refs: [] }, { place: 'sentence', refs: [2] }
  ]);
});

test('shortened footnotes are written out with the book and the page', () => {
  const books = readBibliography(`{{cite book|last=Harvey|first=L. P.|year=1990|title=Islamic Spain|pages=1–300|ref=none}}
{{Cite journal|last1=Lee|last2=[[Kim (name)|Kim]]|date=May 2001|title=Trade}}
{{cite book|author=Office|title=Report|date=1950|ref={{harvid|Navy|1950}}}}
{{Encyclopaedia Iranica|last=Toumanoff|title=Arsacids|pages=543–546}}`);
  assert.equal(expandShort('{{sfn|Harvey|1990|p=20}}', books), '<ref>{{cite book|last=Harvey|first=L. P.|year=1990|title=Islamic Spain|page=20}}</ref>');
  assert.match(expandShort('<ref>{{harvnb|Lee|Kim|2001|pp=3–4}}</ref>', books), /^<ref>\{\{Cite journal\|.*\|title=Trade\|pages=3–4\}\}<\/ref>$/);
  assert.equal(expandShort('{{sfn|Navy|1950}}', books), '<ref>{{cite book|author=Office|title=Report|date=1950}}</ref>');
  assert.match(expandShort('{{sfn|Toumanoff|1986|p=544}}', books), /Iranica\|last=Toumanoff\|title=Arsacids\|page=544\}\}/);
  assert.match(expandShort('{{sfnm|Harvey|1990|1p=5|Lee|Kim|2001|2p=6}}', books), /Islamic Spain\|page=5\}\}; \{\{Cite journal.*page=6\}\}<\/ref>$/);
  assert.match(expandShort('{{sfnm|1a1=Harvey|1y=1990|1p=5|2a1=Lee|2a2=Kim|2y=2001|2p=6}}', books), /page=5\}\}; \{\{Cite journal.*page=6\}\}<\/ref>$/);
  assert.equal(expandShort('{{sfn|Nobody|1990|p=1}}', books), null);
  assert.equal(expandShort('<ref>{{cite web|url=https://a.example}}</ref>', books), '<ref>{{cite web|url=https://a.example}}</ref>');
});

test('footnotes that name a book only in short', () => {
  assert.equal(isIncomplete('Harvey (1990), p. 281'), true);
  assert.equal(isIncomplete('[https://a.example A]'), false);
  assert.equal(isIncomplete("Harvey, ''Islamic Spain'', p. 3"), false);
});

test('what a footnote cites', () => {
  assert.deepEqual(describe('{{cite news|last=Doe|first=J.|title=[[Big]] news|newspaper=Times|date=2 May 2001|url=https://a.example/x|page=3}}'),
    { title: 'Big news', author: 'Doe, J.', work: 'Times', date: '2 May 2001', page: '3', url: 'https://a.example/x' });
  assert.equal(describe('{{cite web|title=T|url=javascript:alert(1)}}').url, '');
  assert.equal(describe('[https://a.example/y Some page]').title, 'Some page');
  assert.equal(describe('{{sfn|Harvey|1990|p=3}}').title, 'Harvey, 1990');
});

test('Korean names in a footnote; links without a Korean page become text', () => {
  const raw = '<ref>{{Cite book|author=[[Ada Lovelace]]|author-link=Nobody|publisher=[[Small Press|SP]]|title=T}}</ref>';
  assert.deepEqual(linkTargets(raw).sort(), ['Ada Lovelace', 'Nobody', 'Small Press']);
  assert.equal(koreanRef(raw, templateMap(['Cite book\t서적 인용']), linkMap(['Ada Lovelace → 에이다 러브레이스'])),
    '<ref>{{서적 인용|author=[[에이다 러브레이스]]|publisher=SP|title=T}}</ref>');
});

test('parameters that the Korean templates do not know are renamed or left out', () => {
  const korean = (raw) => koreanRef(raw, templateMap([]), linkMap([]));
  assert.equal(korean('<ref>{{cite book |title=T |orig-date=1868 |quote=Q |trans-quote=One [a] {{nowrap|b|c}} |author-given2=J |page=3}}</ref>'),
    '<ref>{{cite book |title=T |orig-year=1868 |quote=Q |given2=J |page=3}}</ref>');
  assert.equal(korean('<ref>{{cite book|title=T|quote-page=3}}, sbn=1 | medrxiv</ref>'), '<ref>{{cite book|title=T}}, sbn=1 | medrxiv</ref>');
});

// --- Japanese and Chinese ---

const textsIn = (lang, wikitext, hidden) => readSource(wikitext, lang, hidden).sentences.map((s) => s.text);

test('Japanese sentences end without a space, each with its own footnotes', () => {
  const { sentences, markers } = readSource('江戸は1603年に開府した。<ref>A</ref>1868年に東京と改称した<ref>B</ref>。人口は多い。<ref>C</ref><ref>D</ref>\n\n次の段落。', 'ja');
  assert.deepEqual(sentences.map((s) => [s.text, s.refs.flatMap((n) => markers[n - 1].map((r) => r.inner)).join('')]),
    [['江戸は1603年に開府した。', 'A'], ['1868年に東京と改称した。', 'B'], ['人口は多い。', 'CD'], ['次の段落。', '']]);
});

test('a sentence in quotation marks does not end the one around it, unless a footnote follows', () => {
  assert.deepEqual(textsIn('ja', '彼は「行く。すぐ行く。」と言った。「けいおん！」とモーニング娘！は別である。終わり！次。'),
    ['彼は「行く。すぐ行く。」と言った。', '「けいおん！」とモーニング娘！は別である。', '終わり！', '次。']);
  assert.deepEqual(textsIn('zh', '他说：“我来了。”<ref>A</ref>然后走了。'), ['他说：“我来了。”', '然后走了。']);
  assert.deepEqual(textsIn('ja', '閉じない「括弧。次の文。'), ['閉じない「括弧。', '次の文。']);
});

test('sections, files and templates as Japanese and Chinese pages name them', () => {
  const ja = "[[ファイル:A.jpg|thumb|説明。]]{{仮リンク|都庁|en|X}}は{{読み仮名|新宿|しんじゅく}}にある{{要出典|date=2020年}}。\n== 歴史 ==\n古い。\n== 脚注・参考文献 ==\n本。\n=== 注釈 ===\n注。\n== 注目点 ==\n残る。\n== 外部リンク ==\n無い。";
  assert.deepEqual(readSource(ja, 'ja', ['File', 'ファイル']).sentences.map((s) => [s.section, s.text]),
    [['', '都庁は新宿にある。'], ['歴史', '古い。'], ['注目点', '残る。']]);
  const zh = '[[檔案:A.jpg|thumb|說明。]]他{{bd|1452年|4月15日|1519年|5月2日}}住在{{link-en|芬奇城|Vinci|芬奇}}與{{tsl|en|Milan|米蘭}}。\n== 參考文獻 ==\n書。\n== 参考资料 ==\n书。\n== 評價 ==\n好。\n== 外部链接 ==\n无。';
  assert.deepEqual(readSource(zh, 'zh', ['File', '檔案']).sentences.map((s) => [s.section, s.text]),
    [['', '他1452年4月15日－1519年5月2日住在芬奇與米蘭。'], ['評價', '好。']]);
});

test('one text stays of the variants on a Chinese page', () => {
  assert.equal(withoutVariants('用-{zh-hans:内存; zh-hant:記憶體;}-和-{A|zh-cn:软件;zh-tw:軟體}-。-{H|zh-cn:甲;zh-tw:乙}--{T|zh-cn:题}-叫-{里}-。1452年-{{x}}-', 'zh'),
    '用内存和软件。叫里。1452年-{{x}}-');
  assert.equal(withoutVariants('-{a}-', 'ja'), '-{a}-');
});

test('citations of Japanese and Chinese pages lose what the Korean templates do not read', () => {
  assert.equal(plainCitations('<ref>{{Cite book|和書|author=山田|title=東京史（2018年4月版）|date=1990年|year=1990年|month=4|ncid=BN1|accessdate=2020年1月2日}}</ref>', 'ja'),
    '<ref>{{Cite book|author=山田|title=東京史（2018年4月版）|date=1990|year=1990}}</ref>');
  assert.equal(plainCitations('{{cite web |url=https://a.example |title=A |date=2018年4月14日 |accessdate=2022/6/4 |deadurl=yes |archiveurl=https://b.example |archivedate=2019年1月 |url-status-date=2020-01}}', 'zh'),
    '{{cite web |url=https://a.example |title=A |date=2018-04-14|accessdate=2022-06-04|url-status=dead|archiveurl=https://b.example |archivedate=2019-01}}');
  assert.equal(plainCitations('{{cite web|url=https://a.example|title=A|deadurl=no}}', 'zh'), '{{cite web|url=https://a.example|title=A}}');
  assert.equal(plainCitations('<ref>{{de icon}} {{cite web|title=A|url=https://a.example|month={{cite web|title=B|month=5}}|page=2}}</ref>', 'ja'),
    '<ref> {{cite web|title=A|url=https://a.example|page=2}}</ref>');
  const other = '{{仮リンク|和書|en|A|date=2018年4月}} {{cite web|url=https://a.example|title=A|date=平成2年}}';
  assert.equal(plainCitations(other, 'ja'), other);
  const english = '<ref>{{cite web|url=https://a.example|title=A|deadurl=yes|month=May}}</ref>';
  assert.equal(plainCitations(english, 'en'), english);
});

test('a title in Japanese or Chinese marks makes a footnote complete', () => {
  assert.equal(isIncomplete('山田太郎『東京史』岩波書店、12頁。'), false);
  assert.equal(isIncomplete('山田 (1990)、12頁'), true);
});
