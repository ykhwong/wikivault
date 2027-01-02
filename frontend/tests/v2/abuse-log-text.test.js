// Tests for frontend/v2/29-abuse-log-text.js (the 편집 필터 기록 tab):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
['29-changes-filter.js', '29-contribs-filter.js', '29-abuse-log-text.js'].forEach((name) =>
	new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8'))(WV));
const A = WV.abuseLogText;
const filter = (more) => Object.assign(A.defaults(), more);
const from = (query, sub) => A.fromQuery(new URLSearchParams(query), sub);
const hit = (id, more) => Object.assign({ id, timestamp: '2027-01-02T00:00:00Z', user: 'A', title: 'P', action: 'edit', result: '', filter: 'f' + id }, more);

test('an address and the search say the same', () => {
	assert.deepEqual(from(''), A.defaults());
	assert.equal(String(A.toQuery(A.defaults())), '');
	const query = 'wpSearchUser=A&wpSearchFilter=1|2&wpSearchAction=move&wpSearchActionTaken=disallow&wpSearchImpact=2&limit=100';
	const read = from(query);
	assert.deepEqual([read.filters, read.action, read.taken, read.impact], [['1', '2'], 'move', 'disallow', 'stopped']);
	assert.deepEqual(A.fromQuery(A.toQuery(read)), read);
	const days = filter({ from: '2026-12-30', to: '2026-12-31' });
	assert.deepEqual(A.fromQuery(A.toQuery(days)), days); // whatever the time zone
	assert.equal(from('wpSearchPeriodStart=2026-12-30').from, '2026-12-30');
	assert.equal(from('', '123').logid, '123');
	assert.equal(from('wpSearchAction=nonsense').action, '');
});

test('numbers of filters go in the request only for those who may see details', () => {
	const f = filter({ filters: ['1', '2'] });
	assert.equal(A.params(f, true).aflfilter, '1|2');
	assert.equal(A.params(f, false).aflfilter, undefined);
	assert.ok(A.sifts(f, false));
	assert.ok(!A.sifts(f, true));
	assert.ok(A.matches(hit(1), f, ['f1']));
	assert.ok(!A.matches(hit(3), f, ['f1']));
	assert.ok(A.matches(hit(3), f, null));
	assert.equal(A.params(filter({ from: '2026-12-31', to: '2026-12-01' }), true), null);
	assert.equal(A.params(filter({ logid: '7', user: 'A' }), true).afllogid, '7');
});

test('what the API cannot search by', () => {
	assert.ok(A.matches(hit(1, { result: 'warn,tag' }), filter({ taken: 'tag' }), null));
	assert.ok(A.matches(hit(1), filter({ taken: 'noactions' }), null));
	assert.ok(!A.matches(hit(1, { revid: 5 }), filter({ impact: 'stopped' }), null));
	assert.ok(A.matches(hit(1, { revid: 5 }), filter({ impact: 'saved' }), null));
	assert.ok(A.matches(hit(1, { action: 'strange' }), filter({ action: 'other' }), null));
	assert.ok(!A.matches(hit(1), filter({ action: 'other' }), null));
});

test('the filters set off by one edit are one row, also when they come in two answers', () => {
	const first = A.attempts([hit(4, { result: 'tag' }), hit(3, { result: 'disallow' }), hit(2, { user: 'B' })]);
	assert.deepEqual(first.map((a) => a.hits.map((h) => h.id)), [[4, 3], [2]]);
	assert.equal(A.verdict(first[0]).label, '불허');
	assert.equal(A.verdict(first[1]).label, '기록만');
	assert.deepEqual(A.attempts(first.concat(hit(1, { user: 'B', revid: 9 }))).map((a) => [a.hits.length, a.revid]), [[2, undefined], [2, 9]]);
	assert.equal(A.takenText(hit(1, { result: 'warn,tag' })), '경고, 태그');
});

test('facts of an edit', () => {
	assert.deepEqual(A.facts({ user_editcount: 1200, user_age: 90000, summary: '', edit_delta: -5 }), [['사용자의 편집 횟수', '1,200회'], ['계정을 만든 지', '1일'], ['크기 변화', '-5바이트']]);
	assert.deepEqual(A.facts({}), []);
	assert.equal(A.age(30), '1분 미만');
	assert.equal(A.age(400 * 86400), '1년');
});
