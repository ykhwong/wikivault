// node --test tests/cloudStore.test.js   (from server/; needs no npm install)
const test = require('node:test');
const assert = require('node:assert/strict');
const { CloudStore, memoryDriver, parsePath } = require('../src/services/cloudStore');

const newStore = (quota) => new CloudStore(memoryDriver(), quota);
const code = (fn) => fn().then(() => null, (e) => e.code);

test('paths: escaped segments only, no traversal', () => {
  assert.deepEqual(parsePath('/'), []);
  assert.deepEqual(parsePath('/토론/AC%2FDC.wiki'), ['토론', 'AC%2FDC.wiki']);
  for (const bad of ['', 'a', '/a//b', '/..', '/a/./b', '/a:b.wiki', '/a\\b', '/a?.wiki', '/a /b', '/a.', '/x\u0000']) {
    assert.throws(() => parsePath(bad), { code: 'invalidpath' }, bad);
  }
});

test('new file, folders above it are created, listing', async () => {
  const s = newStore();
  const r = await s.write('1', '/사용자/이름/연습장.wiki', '안녕', null);
  assert.equal(r.rev, 1);
  assert.equal(r.nochange, false);
  assert.deepEqual((await s.list('1', '/')).entries.map((e) => e.name + ':' + e.kind), ['사용자:folder']);
  const l = await s.list('1', '/사용자/이름');
  assert.deepEqual(l.entries.map((e) => [e.name, e.kind, e.size, e.rev]), [['연습장.wiki', 'file', 6, 1]]);
  assert.equal(l.usage.entries, 3);
  assert.equal(l.usage.bytes, 6);
  const doc = await s.read('1', '/사용자/이름/연습장.wiki');
  assert.equal(doc.exists, true);
  assert.equal(doc.text, '안녕');
  assert.equal((await s.read('1', '/없음.wiki')).exists, false);
});

test('users do not see each other', async () => {
  const s = newStore();
  await s.write('1', '/a.wiki', 'x', null);
  assert.equal((await s.read('2', '/a.wiki')).exists, false);
  assert.deepEqual((await s.list('2', '/')).entries, []);
});

test('only page files; folder names must not end in .wiki', async () => {
  const s = newStore();
  assert.equal(await code(() => s.write('1', '/a.txt', 'x', null)), 'invalidpath');
  assert.equal(await code(() => s.write('1', '/.wiki', 'x', null)), 'invalidpath');
  assert.equal(await code(() => s.mkdir('1', '/a.wiki')), 'invalidpath');
  assert.equal(await code(() => s.list('1', '/a.wiki')), 'invalidpath');
  assert.equal(await code(() => s.list('1', '/nofolder')), 'notfound');
});

test('A.wiki and folder A live side by side', async () => {
  const s = newStore();
  await s.write('1', '/A.wiki', 'page', null);
  await s.write('1', '/A/B.wiki', 'sub', null);
  assert.deepEqual((await s.list('1', '/')).entries.map((e) => e.name), ['A', 'A.wiki']);
});

test('conflicts: rev check, created and deleted in between, force', async () => {
  const s = newStore();
  await s.write('1', '/a.wiki', 'v1', null);
  assert.equal(await code(() => s.write('1', '/a.wiki', 'again', null)), 'articleexists');
  const r2 = await s.write('1', '/a.wiki', 'v2', 1);
  assert.equal(r2.rev, 2);
  // a second tab still on rev 1 (same user: no "same user" exception here)
  assert.equal(await code(() => s.write('1', '/a.wiki', 'stale', 1)), 'editconflict');
  assert.equal((await s.read('1', '/a.wiki')).text, 'v2');
  assert.equal(await code(() => s.write('1', '/gone.wiki', 'x', 3)), 'pagedeleted');
  const forced = await s.write('1', '/a.wiki', 'mine', 1, true);
  assert.equal(forced.rev, 3);
  assert.equal((await s.read('1', '/a.wiki')).text, 'mine');
});

test('the same text makes no new rev', async () => {
  const s = newStore();
  await s.write('1', '/a.wiki', 'same', null);
  const r = await s.write('1', '/a.wiki', 'same', 1);
  assert.equal(r.nochange, true);
  assert.equal(r.rev, 1);
});

test('compare-and-set in the driver: two saves from the same base', async () => {
  const s = newStore();
  await s.write('1', '/a.wiki', 'base', null);
  const results = await Promise.allSettled([s.write('1', '/a.wiki', 'one', 1), s.write('1', '/a.wiki', 'two', 1)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'editconflict');
});

test('quota: file size, total size, entries', async () => {
  const s = newStore({ MAX_FILE_BYTES: 10, MAX_TOTAL_BYTES: 15, MAX_ENTRIES: 3 });
  assert.equal(await code(() => s.write('1', '/big.wiki', '12345678901', null)), 'toolarge');
  await s.write('1', '/a.wiki', '1234567890', null);
  assert.equal(await code(() => s.write('1', '/b.wiki', '123456', null)), 'quota');
  await s.write('1', '/b.wiki', '12345', null);
  assert.equal(await code(() => s.write('1', '/c/d.wiki', '', null)), 'quota'); // folder c + file d: 4 entries
});

test('mkdir: nested, idempotent, not over a file', async () => {
  const s = newStore();
  assert.equal((await s.mkdir('1', '/x/y')).created, true);
  assert.equal((await s.mkdir('1', '/x/y')).created, false);
  assert.deepEqual((await s.list('1', '/x')).entries.map((e) => e.name), ['y']);
  assert.equal(await code(() => s.mkdir('1', '/')), 'invalidpath');
});

test('move: renames a file, keeps its rev, creates folders, checks conflicts', async () => {
  const s = newStore();
  await s.write('1', '/a.wiki', 'one', null);
  await s.write('1', '/a.wiki', 'two', 1);
  const r = await s.move('1', '/a.wiki', '/x/y/b.wiki', 2);
  assert.equal(r.path, '/x/y/b.wiki');
  assert.equal(r.rev, 2);
  assert.equal((await s.read('1', '/a.wiki')).exists, false);
  assert.equal((await s.read('1', '/x/y/b.wiki')).text, 'two');
  assert.deepEqual((await s.list('1', '/x')).entries.map((e) => e.name), ['y']);
  await s.write('1', '/c.wiki', 'c', null);
  assert.equal(await code(() => s.move('1', '/c.wiki', '/x/y/b.wiki')), 'articleexists');
  assert.equal(await code(() => s.move('1', '/c.wiki', '/d.wiki', 5)), 'editconflict');
  assert.equal(await code(() => s.move('1', '/nope.wiki', '/d.wiki')), 'notfound');
  assert.equal(await code(() => s.move('1', '/c.wiki', '/c.wiki')), 'invalidpath');
  assert.equal(await code(() => s.move('1', '/c.wiki', '/d.txt')), 'invalidpath');
  assert.equal(await code(() => s.move('2', '/c.wiki', '/d.wiki')), 'notfound'); // another user
});
