// node --test tests/citeMatch.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPrompt, readAnswer, combine, missingNumbers } = require('../src/utils/citeMatch');

const r = (verdict, evidence = [0], note = '') => ({ verdict, evidence, note });

test('the question numbers the sentences and marks those with footnotes', () => {
  const p = buildPrompt({ title: '가', sourceTitle: 'A', korean: [{ text: '갑.', section: '생애' }], sentences: [{ text: 'X.', section: '', refs: [] }, { text: 'Y.', section: 'Life', refs: [1] }] });
  assert.match(p, /K1 \(생애\): 갑\./);
  assert.match(p, /E1: X\.\nE2\* \(Life\): Y\./);
});

test('only sentences that exist count, and a verdict without any is none', () => {
  assert.deepEqual(readAnswer([
    { k: 1, e: [2, 9, 2, 0], note: 'x', verdict: 'same' },
    { k: 2, e: [], note: '', verdict: 'same' },
    { k: 3, e: [1], note: ' partial:  날짜 ', verdict: 'partial' },
    { k: 3, e: [2], note: '', verdict: 'same' },
    { k: 7, e: [1], note: '', verdict: 'same' },
    { k: 4, e: [1], note: '', verdict: 'great' },
    null
  ], 5, 3), [r('same', [1]), r('none', []), r('partial', [0], '날짜'), null, null]);
  assert.deepEqual(readAnswer(null, 2, 3), [null, null]);
});

test('a match takes both models', () => {
  assert.deepEqual(combine(r('same', [1]), r('same', [2]), false), r('match', [1, 2]));
  assert.equal(combine(r('same'), r('partial', [0], '연도'), false).verdict, 'partial');
  assert.equal(combine(r('same'), r('partial', [0], '연도'), false).note, '연도');
  assert.deepEqual(combine(r('same'), null, false), { ...r('partial'), unsure: true });
  assert.deepEqual(combine(r('none', []), r('same'), false), { ...r('partial'), unsure: true });
});

test('a conflict of either counts at first; the deep check decides', () => {
  assert.equal(combine(r('same'), r('conflict', [0], '1년'), false).verdict, 'conflict');
  assert.equal(combine(r('same'), r('conflict', [0], '1년'), true).verdict, 'partial');
  assert.equal(combine(r('conflict', [0], '1년'), r('same'), true).verdict, 'conflict');
  assert.equal(combine(r('none', []), r('same'), true).verdict, 'none');
  assert.equal(combine(null, null, true), null);
});

test('numbers that the English sentences do not have', () => {
  assert.deepEqual(missingNumbers('1312년 9월 7일에 1,200명이 왔다.', ['On 7 September 1312, 1,200 people came.']), []);
  assert.deepEqual(missingNumbers('1312년 9월 8일에 1,300명이 왔다.', ['On 7 October 1312, 1200 people came.']), ['9월', '8일', '1,300']);
  assert.deepEqual(missingNumbers('인구 25만 명, 예산 1,300만 원, 형제 3명, 19세기.', ['About 250,000 people, three brothers, the 19th century.']), []);
});

test('numbers as Japanese and Chinese sentences write them', () => {
  assert.deepEqual(missingNumbers('1990년 10월 3일에 1,300명이 모였다.', ['1990年10月3日に1300人が集まった。']), []);
  assert.deepEqual(missingNumbers('1990년 1월 3일에 모였다.', ['1990年11月3日に集まった。']), ['1월']);
  assert.deepEqual(missingNumbers('1949년 10월 21일, 19세기, 13,000명, 53명.', ['一九四九年十月二十一日，十九世纪，1万3000人，五十三人。']), []);
  assert.deepEqual(missingNumbers('1990년 8월에 12,500명이 왔다.', ['１９９０年８月に1.25万人が来た。']), []);
});

test('the question names the language of the source page', () => {
  const p = buildPrompt({ title: '가', sourceTitle: 'A', korean: [{ text: '갑.' }], sentences: [{ text: '甲。', section: '', refs: [] }], wiki: { english: 'Japanese', korean: '일본어' } });
  assert.match(p, /Japanese sentences:\nE1: 甲。/);
  assert.match(p, /일본어 1967년/);
  assert.doesNotMatch(p, /English|영어/);
});
