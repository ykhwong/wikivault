// node --test tests/refMarkers.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractRefs, convertRef, linkMap, RefRestorer, RefStream } = require('../src/utils/refMarkers');
const { templateMap } = require('../src/utils/textProcessor');

const M = (n) => `<ref name="WV${n}"/>`;

function restore(source, answer, convert, size = Infinity) {
  const r = new RefRestorer(extractRefs(source), convert);
  let out = '';
  for (let i = 0; i < answer.length; i += size) out += r.push(answer.slice(i, i + size));
  return { text: out + r.end(), missing: r.missing() };
}

test('footnotes become markers; a run of them becomes one', () => {
  const e = extractRefs('A<ref>{{cite web|url=x}}</ref><ref name="b" /> <ref name=c>C</ref> B<ref name=d/>\n\nC');
  assert.equal(e.text, `A${M(1)} B${M(2)}\n\nC`);
  assert.deepEqual(e.markers.map((m) => m.length), [3, 1]);
});

test('comments, nowiki, <references/> and unclosed footnotes are left alone', () => {
  for (const s of [
    '<!-- <ref>a</ref> -->', '<nowiki><ref>a</ref></nowiki>', '<references/>', '<references group="n" />', 'A<ref>never closed'
  ]) assert.equal(extractRefs(s).text, s);
});

test('names with an apostrophe or a slash', () => {
  const s = "A<ref name=O'Brien>x</ref> it's B<ref name=a/b/> C<ref name=\"it's\"/>";
  const e = extractRefs(s);
  assert.equal(e.text, `A${M(1)} it's B${M(2)} C${M(3)}`);
  assert.deepEqual(e.markers.flat().map((r) => r.key), ["\nO'Brien", '\na/b', "\nit's"]);
});

test('footnotes that explain something stay in the text, sources do not', () => {
  const note = '<ref>[[Hendrick Hamel]], a Dutch sailor who was shipwrecked on [[Jeju Island]], called the capital of the kingdom Sior in the journal he wrote.</ref>';
  const grouped = '<ref group="note">Not related.</ref>';
  const japanese = '<ref>市町村が行える消防・上水道事務は、東京23区内においては、それぞれ東京都が設置した東京消防庁や東京都水道局が行っている。</ref>';
  for (const s of [note, grouped, japanese]) assert.equal(extractRefs(s).text, s);

  const long = 'x'.repeat(200);
  for (const s of [
    `<ref>{{cite web|url=x|title=${long}|quote={{lang|fr|${long}}}}}</ref>`,
    `<ref>[https://example.com/${long} ${long}]</ref>`,
    `<ref>Smith, ''${long}'', p. 3</ref>`,
    '<ref group="note" name="a"/>'
  ]) assert.equal(extractRefs(s).text, M(1));
});

test('markers do not clash with the names in the page', () => {
  const e = extractRefs('A<ref name="WV1" group="n">note</ref> B<ref>b</ref>');
  assert.equal(e.text, 'A<ref name="WV1" group="n">note</ref> B<ref name="WVX1"/>');
});

test('names of templates and links in a footnote', () => {
  const templates = templateMap(['Cite magazine\t잡지 인용', 'cite web\t다른 이름', 'Lang\tLang'], [{ from: ['Cite web'], to: '웹 인용' }]);
  const links = linkMap(['The New York Times → 뉴욕 타임스', 'Book → 책', 'Ada Lovelace → 에이다 러브레이스']);
  const convert = (s) => convertRef(s, templates, links);
  assert.equal(
    convert('<ref>{{cite_web |url=https://a.b/Book |title=Book |work=[[The New York Times]] |author-link=Ada_Lovelace }}</ref>'),
    '<ref>{{웹 인용 |url=https://a.b/Book |title=Book |work=[[뉴욕 타임스]] |author-link=에이다 러브레이스 }}</ref>');
  assert.equal(convert('{{Template:Cite magazine\n| title = {{lang|fr|{{Cite web}}}}\n}}'), '{{잡지 인용\n| title = {{Lang|fr|{{웹 인용}}}}\n}}');
  assert.equal(convert('[[the New York Times|NYT]] [[book]]s [[Book#Parts|parts]] [[Unknown|u]]'), '[[뉴욕 타임스|NYT]] [[책|books]] [[책|parts]] [[Unknown|u]]');
  assert.equal(convert("''A Book'', <!-- {{cite web}} --> p. 3"), "''A Book'', <!-- {{cite web}} --> p. 3");
});

test('restored whatever way the answer is cut into pieces', () => {
  const source = "A<ref>{{cite web|url=x}}</ref> <ref name=\"b\">b</ref> 1 < 2 <br/> B<ref name=b /> <references />";
  const { text } = extractRefs(source);
  for (let size = 1; size <= text.length; size++) {
    const r = restore(source, text, undefined, size);
    assert.equal(r.text, source);
    assert.deepEqual(r.missing, []);
  }
});

test('markers written a little differently, and made up ones', () => {
  const source = 'A<ref>a</ref> B<ref>b</ref> C<ref>c</ref>';
  assert.equal(restore(source, '가<ref name=WV1 /> 나<ref name="WV2"></ref> 다<ref  name=\'WV3\'/> 라<ref name="WV9"/>', undefined, 5).text,
    '가<ref>a</ref> 나<ref>b</ref> 다<ref>c</ref> 라');
});

test('a lost definition goes to the next use of its name', () => {
  const source = 'A<ref name="x">X</ref> B<ref name="x"/> C<ref name="x"/>';
  const r = restore(source, `가 나${M(2)} 다${M(3)}`);
  assert.equal(r.text, '가 나<ref name="x">X</ref> 다<ref name="x"/>');
  assert.deepEqual(r.missing, ['<ref name="x" />'], 'only the lost place is reported');
  assert.equal(restore(source, `나${M(2)} 가${M(1)} 다${M(3)}`).text,
    '나<ref name="x">X</ref> 가<ref name="x" /> 다<ref name="x"/>', 'the model changed the order');
});

test('names are told apart by group; a repeated marker defines its name once', () => {
  const r = restore('A<ref name="x">1</ref> B<ref name="x" group="n"/>', `나${M(2)} 가${M(1)} 또${M(1)}`);
  assert.equal(r.text, '나<ref name="x" group="n"/> 가<ref name="x">1</ref> 또<ref name="x" />');
});

test('footnotes defined at the end of the page stay there', () => {
  const source = 'A<ref name="x"/>\n<references>\n<ref name="x">X</ref>\n<ref name="y">Y</ref>\n</references>';
  assert.equal(restore(source, extractRefs(source).text).text, source);
});

test('lists of definitions: never defined twice, never without content', () => {
  for (const [open, close] of [['<references>', '</references>'], ['<references group="">', '</references>'],
    ['{{각주|refs=', '}}'], ['{{Reflist|30em\n| refs = <!-- list -->', '}}']]) {
    const list = `${open}\n<ref name="x">X</ref>\n<ref name="y">Y</ref>\n${close}`;
    for (const source of [`A<ref name="x"/> B<ref name="x"/>\n${list}`, `${list}\nA<ref name="x"/>`]) {
      assert.equal(restore(source, extractRefs(source).text).text, source);
    }

    // The list comes first, but not in the answer
    const first = `${list}\nA<ref name="x"/>`;
    const moved = restore(first, `가${M(2)}\n${open}\n${M(1)}\n${close}`);
    assert.equal(moved.text, `가<ref name="x">X</ref>\n${open}\n\n<ref name="y">Y</ref>\n${close}`);
    assert.deepEqual(moved.missing, []);

    // The model lost the list
    assert.deepEqual(restore(first, `가${M(2)}`), { text: '가<ref name="x">X</ref>', missing: ['<ref name="y">Y</ref>'] });
    assert.deepEqual(restore(`A<ref name="x"/>\n${list}`, `가${M(1)}`),
      { text: '가<ref name="x"/>', missing: ['<ref name="x">X</ref>', '<ref name="y">Y</ref>'] });
  }
});

test('{{sfn}} and its variants are footnotes too, in one run with <ref> tags', () => {
  const source = 'A{{sfn|Smith|2000|p=5}}{{Sfnm|1a1=A|1y=1|2a1=B|2y=2}}<ref>x</ref> B{{shortened_footnote|C|1999}}.';
  const e = extractRefs(source);
  assert.equal(e.text, `A${M(1)} B${M(2)}.`);
  assert.equal(e.markers[0].length, 3);
  assert.equal(restore(source, e.text, undefined, 3).text, source);
  assert.equal(extractRefs('{{efn|Not related.{{sfn|A|1}}}}').text, `{{efn|Not related.${M(1)}}}`);
});

test('templates that make text or an anchor, and {{sfn}} that is not one, stay', () => {
  for (const s of [
    'See {{harvnb|Smith|2000}} and {{harvtxt|Smith|2000}}', '{{cite book|last=A|ref={{sfnref|A|2000}}}}',
    '<!-- {{sfn|A|1}} -->', '<nowiki>{{sfn|A|1}}</nowiki>',
    '<ref group="n">A note{{sfn|A|1}}</ref>'
  ]) assert.equal(extractRefs(s).text, s);
  assert.deepEqual(extractRefs('A<ref>See{{sfn|A|1}}</ref>').markers.map((m) => m.length), [1], 'inside a footnote: part of it');
});

test('{{sfn}} with an explanation in sentences stays, one with a quotation does not', () => {
  const words = 'The author later withdrew this claim, after the letters of both families had been found in the archive of the town.';
  assert.equal(extractRefs(`A{{sfn|Smith|2000|p=5|ps=. ${words}}}`).text, `A{{sfn|Smith|2000|p=5|ps=. ${words}}}`);
  assert.equal(extractRefs(`A{{sfn|Smith|2000|p=5|ps=: "${words}"}}`).text, `A${M(1)}`);
});

test('{{Harvnp}} is {{sfn}} on some Wikipedias only', () => {
  const s = 'A{{Harvnp|Smith|2000|p=5}}';
  assert.equal(extractRefs(s, 'es').text, `A${M(1)}`);
  assert.equal(extractRefs(s, 'en').text, s);
  assert.equal(convertRef('{{Harvnp|Smith|2000|p=5}}', templateMap(['Harvnp\tSfn']), new Map()), '{{Sfn|Smith|2000|p=5}}');
});

test('{{sfn}} the model left out is listed, too', () => {
  assert.deepEqual(restore('A{{sfn|A|1}} B{{sfn|B|2}}', `가${M(2)}`), { text: '가{{sfn|B|2}}', missing: ['{{sfn|A|1}}'] });
});

// Gemini's answer: a JSON array, cut anywhere by the network
const chunk = (text, finishReason) => JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, ...(finishReason && { finishReason }) }] }, null, 2);

function stream(source, pieces, size, options) {
  const s = new RefStream(new RefRestorer(extractRefs(source)));
  const raw = '[' + pieces.join('\n,\n') + ']\n';
  let out = '';
  for (let i = 0; i < raw.length; i += size) out += s.push(raw.slice(i, i + size));
  const end = s.end(options);
  out += end.output;
  // As the frontend reads it (59-translate.js)
  const text = [...out.matchAll(/"text"\s*:\s*"((?:\\.|[^"\\])*)"/g)].map((m) => JSON.parse('"' + m[1] + '"')).join('');
  return { out, text, missing: end.missing };
}

test('the stream: footnotes in "text", the rest unchanged', () => {
  const source = 'A<ref>{{cite web|title="Q" \\ é}}</ref> B<ref>b</ref>';
  const pieces = [chunk('가<ref na'), chunk('me="WV1"/> "나"\n<ref name="W'), chunk('V2"/>', 'STOP')];
  for (const size of [1, 7, 50, 10000]) {
    const r = stream(source, pieces, size);
    assert.equal(r.text, '가<ref>{{cite web|title="Q" \\ é}}</ref> "나"\n<ref>b</ref>');
    assert.equal(r.missing, 0);
    assert.equal(JSON.parse(r.out).length, 3);
  }
});

test('the stream: footnotes the model left out are listed in a comment', () => {
  const source = 'A<ref>a<!-- x --></ref> B<ref>{{cite web|url=u|archive-url=https://archive.today/1|title=t}}</ref> C<ref>c</ref>';
  const pieces = [chunk(`가 다${M(3)}`, 'STOP')];
  const r = stream(source, pieces, 9);
  assert.equal(r.missing, 2);
  const comment = /<!--[\s\S]*?-->/.exec(r.text)[0];
  assert.ok(comment.includes('각주 2개'));
  assert.ok(comment.includes('<ref>a</ref>\n<ref>{{cite web|url=u|title=t}}</ref>\n-->'));
  assert.ok(r.text.startsWith('가 다<ref>c</ref>\n<!--'));

  assert.equal(stream(source, pieces, 9, { reportMissing: false }).text, '가 다<ref>c</ref>');
});

test('the stream: no list when the answer was cut off; what was held back is not lost', () => {
  const source = 'A<ref>a</ref> B<ref>b</ref>';
  assert.equal(stream(source, [chunk('가 <re', 'MAX_TOKENS')], 9).text, '가 <re');
  assert.equal(stream(source, [chunk('가 <re')], 9, { complete: false }).text, '가 <re');
});

test('the stream: contents of footnotes that an answer in parts only names', () => {
  const source = 'A<ref name="a">{{cite web|url=a}}</ref> B<ref name="a"/> C<ref name="b">b</ref> D<ref name="b"/> E<ref name="c">c</ref>';
  // Only what stood behind the second use of "a", and both of "b"
  const pieces = [chunk(`<addition after="P1">나${M(2)} 다${M(3)} 라${M(4)}</addition>`, 'STOP')];
  const read = (options) => stream(source, pieces, 9, { reportMissing: false, ...options }).text;
  assert.equal(read({ listUndefined: true }), read());   // restored in place already
  assert.ok(read().includes('나<ref name="a">{{cite web|url=a}}</ref> 다<ref name="b">b</ref> 라<ref name="b"/>'));

  // Defined behind its use, in a part that is not in the answer
  const late = 'A<ref name="a"/> B<ref name="a">{{cite web|url=a}}</ref>';
  const answer = [chunk(`<addition after="P1">가${M(1)}</addition>`, 'STOP')];
  assert.equal(stream(late, answer, 9, { reportMissing: false, listUndefined: true }).text,
    '<addition after="P1">가<ref name="a"/></addition>\n<footnotes>\n<ref name="a">{{cite web|url=a}}</ref>\n</footnotes>\n');
  assert.equal(stream(late, answer, 9, { reportMissing: false }).text, '<addition after="P1">가<ref name="a"/></addition>');
});
