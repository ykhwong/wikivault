// Tests for frontend/v2/29-log-text.js (the 기록 tab):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const WV = {};
['29-changes-filter.js', '29-contribs-filter.js', '29-log-text.js'].forEach((name) =>
	new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8'))(WV));
const L = WV.logText;
const filter = (more) => Object.assign(L.defaults(), more);
const from = (query) => L.fromQuery(new URLSearchParams(query), { userSpace: '사용자' });
const knows = (name) => ['delete/delete', 'delete/restore', 'delete/delete_redir', 'delete/delete_redir2', 'newusers/create'].includes(name);
const isTemp = (name) => name.startsWith('~');
const names = { date: (iso) => iso.slice(0, 10), group: (g) => '<' + g + '>', tag: (t) => t, space: (n) => 'ns' + n };
const details = (entry) => L.details(entry, names);

test('nothing asked for: all logs, without thanks, patrols and tags', () => {
	assert.deepEqual(from(''), L.defaults());
	assert.equal(String(L.toQuery(L.defaults())), '');
	const p = L.params(L.defaults(), knows);
	assert.equal(p.ledir, 'older');
	['lestart', 'leend', 'letype', 'leaction', 'leuser', 'letitle', 'lenamespace', 'letag'].forEach((key) => assert.equal(p[key], undefined));
	const shown = (entry) => L.matches(entry, L.defaults(), isTemp);
	assert.ok(shown({ type: 'delete' }));
	assert.ok(shown({ type: 'newusers', user: 'A' }));
	assert.ok(!shown({ type: 'newusers', user: '~2027-1' }));
	['thanks', 'patrol', 'tag'].forEach((type) => assert.ok(!shown({ type })));
});

test('an address and the filter say the same', () => {
	['type=block&subtype=reblock&user=A', 'type=delete&subtype=delete_redir', 'page=%EA%B0%80&tagfilter=mw-undo&tagInvert=1&limit=100',
		'logid=12', 'wpFormIdentifier=logeventslist&wpfilters%5B%5D=thanks', 'wpdate=2026-12-31&dir=prev'].forEach((query) => {
		assert.deepEqual(L.fromQuery(L.toQuery(from(query))), from(query), query);
	});
	assert.deepEqual(from('wpfilters[]=thanks&wpfilters[]=patrol').extra, ['thanks', 'patrol']);
	assert.equal(from('type=renameuser&oldname=A').page, '사용자:A');
	assert.equal(from('type=delete&subtype=delete redir').action, 'delete_redir'); // a tab's identifier has no underscores
});

test('the subpage is a log, a user, or both', () => {
	const isType = (t) => t === 'block';
	assert.deepEqual(L.fromSub('Block', isType), { type: 'block' });
	assert.deepEqual(L.fromSub('block/A_B', isType), { type: 'block', user: 'A B' });
	assert.deepEqual(L.fromSub('A', isType), { user: 'A' });
	assert.deepEqual(L.fromSub('', isType), {});
});

test('kinds the API knows are asked for, others sorted out here', () => {
	assert.equal(L.params(filter({ type: 'delete', action: 'restore' }), knows).leaction, 'delete/restore');
	const redirects = filter({ type: 'delete', action: 'delete_redir' });
	assert.equal(L.params(redirects, knows).letype, 'delete');
	assert.ok(L.sifts(redirects, knows));
	assert.ok(L.matches({ type: 'delete', action: 'delete_redir2' }, redirects, isTemp));
	assert.ok(!L.matches({ type: 'delete', action: 'delete' }, redirects, isTemp));
	assert.equal(L.params(filter({ page: 'A', namespace: '0' }), knows).lenamespace, undefined);
	assert.equal(L.params(filter({ namespace: '0' }), knows).lenamespace, '0');
	assert.equal(L.params(filter({ from: '2026-12-31', to: '2026-12-01' }), knows), null);
	const inverted = filter({ type: 'delete', tag: 'x', tagInvert: true });
	assert.equal(L.params(inverted, knows).letag, undefined);
	assert.ok(!L.matches({ type: 'delete', tags: ['x'] }, inverted, isTemp));
});

test('what an entry says', () => {
	assert.deepEqual(details({ type: 'block', action: 'block', params: { expiry: '2027-01-05T00:00:00Z', sitewide: true, flags: ['nocreate', 'noautoblock'] } }),
		['2027-01-05까지', '계정 만들기 금지', '자동 차단 안 함']);
	assert.deepEqual(details({ type: 'block', action: 'block', params: { expiry: 'infinity', sitewide: false, restrictions: { pages: [{ page_title: 'A' }], namespaces: [4] } } }), ['무기한', '일부만 차단: A, ns4']);
	assert.deepEqual(details({ type: 'protect', action: 'protect', params: { details: [{ type: 'edit', level: 'sysop', expiry: 'infinite' }, { type: 'move', level: 'sysop', expiry: 'infinite' }] } }),
		['편집·이동: <sysop>만, 무기한']);
	assert.deepEqual(details({ type: 'rights', action: 'rights', params: { oldgroups: ['a', 'b'], newgroups: ['b', 'c'] } }), ['+ <c>', '− <a>']);
	assert.deepEqual(details({ type: 'delete', action: 'revision', params: { ids: [1, 2], old: { content: false, comment: true }, new: { content: true, comment: false } } }), ['판 2개', '내용 숨김', '요약 보임']);
	assert.deepEqual(details({ type: 'delete', action: 'restore', params: { count: { revisions: 3, files: 0 } } }), ['판 3개']);
	assert.deepEqual(details({ type: 'move', action: 'move' }), []);
	assert.equal(L.kind({ type: 'block', action: 'reblock' }), '차단 설정 바꿈');
	assert.equal(L.kind({ type: 'review', action: 'accept' }, { review: { accept: '수동 수락' } }), '수동 수락');
	assert.equal(L.kind({}), '(숨겨진 작업)');
	assert.equal(L.tone({ type: 'delete', action: 'delete' }), 'minus');
	assert.equal(L.tone({ type: 'block', action: 'unblock' }), 'plus');
	assert.equal(L.target({ type: 'renameuser', params: { newuser: 'B' } }, '사용자').title, '사용자:B');
});

test('what can be done from an entry is a matter of rights', () => {
	const all = () => true;
	const pages = (entry, can = all) => L.tools(entry, can).map((t) => t.page);
	const block = { type: 'block', action: 'block', title: '사용자:A' };
	assert.deepEqual(pages(block), ['Unblock', 'Block']);
	assert.deepEqual(pages(block, () => false), []);
	assert.equal(L.tools(block, all)[0].sub, 'A');
	assert.deepEqual(L.tools({ type: 'protect', action: 'protect', title: '누구?' }, all)[0].query, { page: '누구?' });
	assert.deepEqual(L.tools({ type: 'move', action: 'move', title: 'A', params: { target_title: 'B' } }, all)[0].query, { wpOldTitle: 'B', wpNewTitle: 'A', wpReason: '되돌림' });
	assert.deepEqual(pages({ type: 'delete', action: 'delete' }), []); // hidden
	assert.equal(L.hideTool({ logid: 5 }, () => false), null);
	assert.equal(L.hideTool({ logid: 5 }, all).query['ids[5]'], '1');
});

test('the same work done in a row is one run', () => {
	const e = (user, action) => ({ user, type: 'delete', action });
	assert.deepEqual(L.runs([e('A', 'delete'), e('A', 'delete'), e('A', 'restore'), e('B', 'restore'), e('', 'delete'), e('', 'delete')]).map((r) => r.length), [2, 1, 1, 1, 1]);
});
