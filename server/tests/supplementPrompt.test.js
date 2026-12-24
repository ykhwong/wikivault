// node --test tests/supplementPrompt.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { supplementPrompt } = require('../src/utils/supplementPrompt');

test('both pages, the rules and the request are in the prompt; $ in a page stays as it is', () => {
  const prompt = supplementPrompt({
    langName: 'French', koreanTitle: '파리', page: '<<P1>>\n파리는 $& 도시이다.', notice: '<NOTICE>x</NOTICE>', request: '짧게', prompt: 'Paris $1'
  });
  assert.ok(prompt.includes('<Content 1>\n<<P1>>\n파리는 $& 도시이다.\n</Content 1>'));
  assert.ok(prompt.includes('<Content 2>\nParis $1\n</Content 2>'));
  for (const s of ['French Wikipedia', '(title: 파리)', '<NOTICE>x</NOTICE>', '짧게', '<addition after="P12">', '<conflict at="P5">', '<nothing/>']) {
    assert.ok(prompt.includes(s), s);
  }
});
