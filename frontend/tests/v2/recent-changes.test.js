// Tests for frontend/v2/29-recent-changes.js:
//   node --test frontend/tests/v2/

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2/29-recent-changes.js'), 'utf8'))(WV);
const rc = WV.recentChanges;
const siteinfo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/kowiki-siteinfo.json'), 'utf8'));

const edit = (rcid, title, minute, more) => Object.assign({
	type: 'edit', rcid, title, revid: rcid * 10, old_revid: rcid * 10 - 1, user: 'A',
	oldlen: 100, newlen: 110, timestamp: '2026-12-25T11:' + String(minute).padStart(2, '0') + ':00Z', comment: ''
}, more);

test('only the plain special page opens the sidebar', () => {
	['특수:최근바뀜', 'Special:RecentChanges', 'special:recentchanges', '특수:최근바뀜?'].forEach((t) => assert.equal(rc.isListTitle(t), true, t));
	['특수:최근바뀜?namespace=4', '특수:최근바뀜/50', '특수:새문서', '최근바뀜', '틀:최근바뀜', '특수:최근바뀜목록'].forEach((t) => assert.equal(rc.isListTitle(t), false, t));
});

test('merge: each change once, by time (rcid is not in time order), limited', () => {
	const known = [edit(5, 'B', 3), edit(3, 'A', 1)];
	const merged = rc.merge(known, [edit(4, 'C', 4), edit(5, 'B', 3)], 10);
	assert.deepEqual(merged.map((c) => c.rcid), [4, 5, 3]);
	assert.deepEqual(rc.merge(known, [edit(4, 'C', 4)], 2).map((c) => c.rcid), [4, 5]);
	assert.deepEqual(rc.merge([edit(1, 'A', 1)], [edit(2, 'B', 1)], 9).map((c) => c.rcid), [2, 1]);
});

test('group: edits of a page are one row, with one diff and one size over all of them', () => {
	const rows = rc.group([
		edit(3, 'A', 3, { newlen: 150, oldlen: 120, user: 'Y', comment: '/* 역사 */ 고침' }),
		edit(2, 'B', 2),
		edit(1, 'A', 1, { newlen: 120, oldlen: 100, user: 'X' })
	]);
	assert.deepEqual(rows.map((r) => r.title), ['A', 'B']);
	assert.equal(rows[0].delta, 50);
	assert.equal(rows[0].from, 9);
	assert.equal(rows[0].to, 30);
	assert.deepEqual(rows[0].users, ['Y', 'X']);
	assert.equal(rc.describe(rows[0], '20:03'), 'A\n20:03 · 편집 2회\n사용자: Y, X\n요약: →역사 고침');
});

test('group: a new page has nothing to compare until it is edited again', () => {
	const created = edit(1, 'A', 1, { type: 'new', old_revid: 0, oldlen: 0, newlen: 30 });
	const [alone] = rc.group([created]);
	assert.equal(alone.isNew, true);
	assert.equal(alone.from, 0);
	assert.equal(alone.delta, 30);
	const [edited] = rc.group([edit(2, 'A', 2, { oldlen: 30, newlen: 45 }), created]);
	assert.equal(edited.isNew, true);
	assert.equal(edited.from, 10);
	assert.equal(edited.to, 20);
	assert.equal(edited.delta, 45);
});

test('group: log entries stay apart; hidden titles are left out', () => {
	const log = (rcid) => ({ type: 'log', rcid, title: 'A', logtype: 'delete', logaction: 'delete', user: 'S', timestamp: '2026-12-25T11:05:00Z', oldlen: 0, newlen: 0 });
	const rows = rc.group([log(3), log(2), edit(1, 'A', 1), { type: 'log', rcid: 9, actionhidden: true, timestamp: '2026-12-25T11:00:00Z' }]);
	assert.equal(rows.length, 3);
	assert.equal(rows[0].from, 0);
	assert.equal(rows[0].delta, null);
	assert.equal(rc.describe(rows[0], '20:05'), 'A\n20:05 · 기록: 삭제\n사용자: S');
	assert.equal(rc.logLabel('unknown'), '기록');
});

test('group: Wikidata edits are rows of their own, without diff and size', () => {
	const data = (rcid, comment) => edit(rcid, 'A', rcid, { type: 'external', user: 'wikidata>Q', revid: 7, old_revid: 7, oldlen: 5, newlen: 5, comment });
	const rows = rc.group([data(4, '/* wbeditentity-update:0| */ QuickStatements [[:toollabs:x/1|batch #1]]'), data(3, ''), edit(2, 'A', 2)]);
	assert.deepEqual(rows.map((r) => [r.key, r.wikidata, r.changes.length]), [['wikidata:A', true, 2], ['page:A', false, 1]]);
	assert.deepEqual([rows[0].from, rows[0].to, rows[0].delta, rows[0].isNew], [0, 0, null, false]);
	assert.equal(rc.describe(rows[0], '20:04'), 'A\n20:04 · 위키데이터 편집, 2회\n사용자: Q\n요약: QuickStatements batch #1');
	assert.equal(rows[1].delta, 10);
});

test('summaries: links as their text', () => {
	assert.equal(rc.cleanComment('[[원지의하루]] 문서로 넘겨주기'), '원지의하루 문서로 넘겨주기');
	assert.equal(rc.cleanComment('언어 링크가 추가됨: [[:gpe:Gentamicin]]', true), '언어 링크가 추가됨: gpe:Gentamicin');
	assert.equal(rc.cleanComment('/* 역사 */ [[특:기여/A|A]]의 편집을 되돌림'), '→역사 A의 편집을 되돌림');
});

test('group: hidden users', () => {
	const [row] = rc.group([edit(1, 'A', 1, { user: undefined, userhidden: true })]);
	assert.deepEqual(row.users, ['(숨겨진 사용자)']);
});

test('topDates: the last two full days in UTC', () => {
	assert.deepEqual(rc.topDates(Date.parse('2026-12-25T11:00:00Z')), ['2026-12-24', '2026-12-23']);
	assert.deepEqual(rc.topDates(Date.parse('2027-01-01T00:10:00Z')), ['2026-12-31', '2026-12-30']);
});

test('topPeriod: a UTC day as Korean time, also over the end of a month', () => {
	assert.equal(rc.topPeriod('2026-12-28'), '12월 28일 9시~29일 9시 KST');
	assert.equal(rc.topPeriod('2026-12-31'), '12월 31일 9시~1월 1일 9시 KST');
	assert.equal(rc.topPeriod('2028-02-28'), '2월 28일 9시~29일 9시 KST');
});

test('topPeriod: a month', () => {
	assert.equal(rc.topPeriod('2026-11'), '11월 1일 9시~12월 1일 9시 KST');
	assert.equal(rc.topPeriod('2026-12'), '12월 1일 9시~1월 1일 9시 KST');
});

test('topMonths: the last two full months in UTC', () => {
	assert.deepEqual(rc.topMonths(Date.parse('2026-12-29T11:00:00Z')), ['2026-11', '2026-10']);
	assert.deepEqual(rc.topMonths(Date.parse('2027-01-31T23:00:00Z')), ['2026-12', '2026-11']);
});

test('shiftDate: days and months, over the end of a month and a year', () => {
	assert.equal(rc.shiftDate('2026-12-31', 1), '2027-01-01');
	assert.equal(rc.shiftDate('2028-03-01', -1), '2028-02-29');
	assert.equal(rc.shiftDate('2026-12', 1), '2027-01');
	assert.equal(rc.shiftDate('2026-01', -1), '2025-12');
});

test('mergeTop: views of the access methods added up, most viewed first', () => {
	const desktop = [{ article: '가', views: 10 }, { article: '나', views: 8 }];
	const app = [{ article: '나', views: 3 }, { article: '다', views: 1 }];
	assert.deepEqual(rc.mergeTop([desktop, app]), [
		{ article: '나', views: 11 }, { article: '가', views: 10 }, { article: '다', views: 1 }
	]);
	assert.deepEqual(rc.mergeTop([desktop]), desktop);
	assert.deepEqual(rc.mergeTop([]), []);
});

test('topArticles: no broken titles', () => {
	const articles = [{ article: '\uFFFD\uFFFD_\uFFFD', views: 9 }, { article: '가', views: 8 }];
	assert.deepEqual(rc.topArticles(articles, siteinfo.query || siteinfo, 10), [{ title: '가', views: 8 }]);
});

test('topArticles: no pages of other namespaces, also where the name has a space', () => {
	const articles = ['위키백과:대문', '문화방송', '특수:검색', 'Special:Search', 'User_talk:가', '파일:X.svg', '-', '5·18_광주_민주화_운동', '레:제로', '크리스마스']
		.map((article, i) => ({ article, views: 100 - i }));
	assert.deepEqual(rc.topArticles(articles, siteinfo.query || siteinfo, 3), [
		{ title: '문화방송', views: 99 },
		{ title: '5·18 광주 민주화 운동', views: 93 },
		{ title: '레:제로', views: 92 }
	]);
});
