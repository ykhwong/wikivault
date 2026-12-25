// Tests for frontend/v2/25-title-path.js (design §5). No dependencies:
//   node --test frontend/tests/v2/
// The fixtures are kowiki/enwiki siteinfo (namespaces, namespacealiases).
// Keep this folder outside frontend/v2/: the server serves every .js file there.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2/25-title-path.js'), 'utf8'))(WV);
const tp = WV.titlePath;

const load = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8')).query;
const ko = tp.tableFromSiteinfo(load('kowiki-siteinfo.json'));
const en = tp.tableFromSiteinfo(load('enwiki-siteinfo.json'));

// title -> path, then path -> the same title (canonical)
function roundTrip(table, title, expectedPath) {
	const result = tp.toPath(title, table);
	assert.equal(result.path, expectedPath, 'toPath(' + title + ')');
	const back = tp.fromPath(expectedPath, table);
	assert.ok(back, 'fromPath(' + expectedPath + ')');
	assert.equal(back.title, result.title, 'fromPath(' + expectedPath + ')');
	assert.equal(back.canonical, true, 'canonical ' + expectedPath);
}

test('main namespace goes to the 일반 folder', () => {
	roundTrip(ko, '컴퓨터', '/일반/컴퓨터.wiki');
});

test('subpage namespaces: / is a folder separator', () => {
	roundTrip(ko, '사용자:이름/연습장/A', '/사용자/이름/연습장/A.wiki');
	roundTrip(ko, '사용자토론:이름/보관', '/사용자토론/이름/보관.wiki');
	roundTrip(ko, '틀:정보상자/설명문서', '/틀/정보상자/설명문서.wiki');
});

test('main, talk, draft, draft talk: / is part of the file name', () => {
	roundTrip(ko, 'AC/DC', '/일반/AC%2FDC.wiki');
	roundTrip(ko, '토론:AC/DC', '/토론/AC%2FDC.wiki');
	roundTrip(ko, '초안:AC/DC', '/초안/AC%2FDC.wiki');
	roundTrip(ko, '초안토론:AC/DC', '/초안토론/AC%2FDC.wiki');
	// enwiki: same namespaces by id, English names
	roundTrip(en, 'Talk:AC/DC', '/Talk/AC%2FDC.wiki');
	roundTrip(en, 'Draft:AC/DC', '/Draft/AC%2FDC.wiki');
});

test('archive exception in talk/draft namespaces', () => {
	roundTrip(ko, '토론:A', '/토론/A.wiki');
	roundTrip(ko, '토론:A/보존1', '/토론/A/보존1.wiki');
	roundTrip(ko, '토론:AC/DC', '/토론/AC%2FDC.wiki');
	roundTrip(ko, '토론:AC/DC/Archive 2', '/토론/AC%2FDC/Archive 2.wiki');
	roundTrip(ko, '토론:A/보존/2020', '/토론/A/보존/2020.wiki');
	roundTrip(ko, '토론:A/보관 3', '/토론/A/보관 3.wiki');
	roundTrip(ko, '초안토론:A/archive1', '/초안토론/A/archive1.wiki');
	// only the first letter a is case-insensitive
	roundTrip(ko, '토론:A/ARCHIVE', '/토론/A%2FARCHIVE.wiki');
	// the first matching '/' splits; later ones are folders
	roundTrip(ko, '토론:A/보존1/보존2', '/토론/A/보존1/보존2.wiki');
	// main namespace titles matching the pattern follow the same rule
	roundTrip(ko, 'X/Archive', '/일반/X/Archive.wiki');
	roundTrip(en, 'Talk:Computer/Archive 1', '/Talk/Computer/Archive 1.wiki');
});

test('User:{name}/WikiVault/ keeps the rest as one file name', () => {
	roundTrip(ko, '사용자:이름/WikiVault/AC/DC', '/사용자/이름/WikiVault/AC%2FDC.wiki');
	roundTrip(ko, '사용자:이름/WikiVault/메모', '/사용자/이름/WikiVault/메모.wiki');
	roundTrip(ko, '사용자:이름/WikiVault', '/사용자/이름/WikiVault.wiki');
	// only directly under the user page
	roundTrip(ko, '사용자:이름/연습장/WikiVault/A', '/사용자/이름/연습장/WikiVault/A.wiki');
});

test('.wiki is always added, also after .js or .css', () => {
	roundTrip(ko, '사용자:이름/common.js', '/사용자/이름/common.js.wiki');
	roundTrip(ko, '사용자:이름/vector.css', '/사용자/이름/vector.css.wiki');
});

test('a page and a folder of the same name', () => {
	roundTrip(ko, '사용자:이름/A', '/사용자/이름/A.wiki');
	roundTrip(ko, '사용자:이름/A/B', '/사용자/이름/A/B.wiki');
	assert.deepEqual(tp.folderInfo('/사용자/이름/A', ko), { ns: 2, prefix: '이름/A/' });
});

test('characters that cannot be in file names are escaped', () => {
	roundTrip(ko, '바보? 아니다', '/일반/바보%3F 아니다.wiki');
	roundTrip(ko, '"인용" *별*', '/일반/%22인용%22 %2A별%2A.wiki');
	roundTrip(ko, 'Re:Zero', '/일반/Re%3AZero.wiki');
	roundTrip(ko, '100%', '/일반/100%25.wiki');
	roundTrip(ko, 'A\\B', '/일반/A%5CB.wiki');
	// folder segments that would end in a dot
	roundTrip(ko, '사용자:A./B', '/사용자/A%2E/B.wiki');
	// Windows device names, also before an extension
	roundTrip(ko, 'CON', '/일반/%43ON.wiki');
	roundTrip(ko, '사용자:이름/nul.js', '/사용자/이름/%6Eul.js.wiki');
	// empty parts never become folders
	roundTrip(ko, '사용자:이름//A', '/사용자/이름%2F%2FA.wiki');
});

test('titles are normalized like MediaWiki', () => {
	assert.equal(tp.toPath('컴퓨터_과학', ko).title, '컴퓨터 과학');
	assert.equal(tp.toPath('user:이름/연습장', ko).title, '사용자:이름/연습장');
	assert.equal(tp.toPath('사:이름', ko).title, '사용자:이름');
	assert.equal(tp.toPath('WP:정책', ko).title, '위키백과:정책');
	assert.equal(tp.toPath('apple', en).title, 'Apple');
	// a leading ':' is dropped, and a namespace after it still counts
	assert.equal(tp.toPath(':컴퓨터', ko).title, '컴퓨터');
	assert.equal(tp.toPath(':분류:A', ko).title, '분류:A');
	// a prefix that is no namespace stays in the title
	assert.equal(tp.toPath('AC:DC', ko).path, '/일반/AC%3ADC.wiki');
	assert.throws(() => tp.toPath('사용자:', ko));
});

test('namespaces without subpages keep / in the name', () => {
	roundTrip(ko, '파일:A/B.png', '/파일/A%2FB.png.wiki');
	roundTrip(ko, '분류:A/B', '/분류/A%2FB.wiki');
	// enwiki has subpages in Category
	roundTrip(en, 'Category:A/B', '/Category/A/B.wiki');
});

test('fromPath: non-page files and non-canonical paths', () => {
	assert.equal(tp.fromPath('/일반/그림.png', ko), null);
	assert.equal(tp.fromPath('/일반/.wiki', ko), null);
	assert.equal(tp.fromPath('/없는이름공간/A.wiki', ko), null);
	assert.equal(tp.fromPath('/A.wiki', ko), null);
	// folders in the main namespace are not how titles map
	assert.deepEqual(tp.fromPath('/일반/A/B.wiki', ko), { title: 'A/B', ns: 0, canonical: false });
	// unescaped where an escape is needed
	assert.equal(tp.fromPath('/사용자/이름/%41.wiki', ko).canonical, false);
});

test('folderInfo and display names', () => {
	assert.deepEqual(tp.folderInfo('/일반', ko), { ns: 0, prefix: '' });
	assert.deepEqual(tp.folderInfo('/토론/A', ko), { ns: 1, prefix: 'A/' });
	assert.equal(tp.folderInfo('/', ko), null);
	assert.equal(tp.folderInfo('/없음', ko), null);
	assert.equal(tp.displayName('AC%2FDC.wiki'), 'AC/DC');
	assert.equal(tp.displayName('common.js.wiki'), 'common.js');
	assert.equal(tp.displayName('사진.png'), '사진.png');
	assert.equal(tp.nsFolder(0, ko), '일반');
	assert.equal(tp.nsFolder(118, ko), '초안');
	assert.equal(tp.isPageFile('A.wiki'), true);
	assert.equal(tp.isPageFile('A.txt'), false);
});

test('partsOf: folders and name under the namespace', () => {
	assert.deepEqual(tp.partsOf('사용자:이름/연습장/A', ko), ['이름', '연습장', 'A']);
	assert.deepEqual(tp.partsOf('AC/DC', ko), ['AC/DC']);
	assert.deepEqual(tp.partsOf('토론:컴퓨터/보존1', ko), ['컴퓨터', '보존1']);
});

test('splitFolder: typed text into folders and the start of a name', () => {
	assert.deepEqual(tp.splitFolder(2, '', ko), { dir: [], prefix: '' });
	assert.deepEqual(tp.splitFolder(2, '이름', ko), { dir: [], prefix: '이름' });
	assert.deepEqual(tp.splitFolder(2, '이름/', ko), { dir: ['이름'], prefix: '' });
	assert.deepEqual(tp.splitFolder(2, 'example/연습장/a', ko), { dir: ['Example', '연습장'], prefix: 'a' });
	assert.deepEqual(tp.splitFolder(2, '이름/WikiVault/AC/D', ko), { dir: ['이름', 'WikiVault'], prefix: 'AC/D' });
	assert.deepEqual(tp.splitFolder(0, 'AC/D', ko), { dir: [], prefix: 'AC/D' });
	assert.deepEqual(tp.splitFolder(1, '컴퓨터/보존', ko), { dir: ['컴퓨터'], prefix: '보존' });
});
