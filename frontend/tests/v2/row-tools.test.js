// Tests for 감사 표현 and 일괄 되돌리기 at the end of a row, in the 최근 바뀜 and 기여 tabs
// (frontend/v2/56-special-revisions.js, 57-changes-tab.js, 57-contributions.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

/** A list without its page; the wiki's latest revisions are those of `latest` (page -> revision) */
function list(name, { rights = ['rollback'], me = 'Me', latest = {} } = {}) {
	const asked = [];
	const WV = {
		SpecialList: class {},
		h: (tag, attrs, ...children) => ({ text: children.join(''), run: attrs && attrs.onclick }),
		historyActions: { hasThanked: () => false },
		wiki: {
			call: (p) => p,
			api: () => ({
				get: async (q) => {
					asked.push(q.pageids);
					return { query: { pages: q.pageids.split('|').map((id) => ({ pageid: Number(id), lastrevid: latest[id] })) } };
				}
			})
		}
	};
	const mw = { util: { isTemporaryUser: (user) => user.startsWith('~') } };
	['29-history-text.js', '56-special-revisions.js', '56-special-stream.js', '57-changes-tab.js', '57-contributions.js']
		.forEach((file) => new Function('WV', 'mw', 'console', read(file))(WV, mw, { warn() {} }));
	const view = Object.assign(Object.create(WV[name].prototype), { wiki: 'kowiki', me, rights: new Set(rights), latest: new Map(), entries: [] });
	const row = (rev) => {
		const e = { rev: Object.assign({ type: 'edit', user: 'A', parentid: 1, timestamp: '2026-12-01T00:00:00Z' }, rev), toolsEl: { replaceChildren(...nodes) { e.tools = nodes.map((n) => n.text).join(', '); } } };
		view.drawTools(e);
		return e;
	};
	return { view, row, asked };
}

test('최근 바뀜: thanks for every edit of others, rollback only on the latest revision of a page', async () => {
	const { view, row, asked } = list('ChangesView', { latest: { 7: 20, 8: 31 } });
	view.entries = [
		row({ pageid: 7, revid: 20 }), row({ pageid: 7, revid: 19 }), row({ pageid: 8, revid: 30 }),
		row({ pageid: 9, revid: 40 }), row({ type: 'log', pageid: 7, revid: 0 }), row({ pageid: 7, revid: 18, user: 'Me' })
	];
	assert.equal(view.entries[0].tools, '감사 표현'); // the latest one is not known yet
	await view.loadLatest();
	assert.deepEqual(view.entries.map((e) => e.tools), ['감사 표현, 일괄 되돌리기', '감사 표현', '감사 표현', '감사 표현', '', '']);
	assert.deepEqual(asked, ['7|8|9']);
	await view.loadLatest(); // nothing new: nothing asked
	assert.equal(asked.length, 1);
});

test('최근 바뀜: a newer edit takes rollback over, also one the filter keeps out', async () => {
	const latest = { 7: 20 };
	const { view, row, asked } = list('ChangesView', { latest });
	const old = row({ pageid: 7, revid: 20 });
	view.entries = [old];
	await view.loadLatest();
	latest[7] = 21;
	const fresh = row({ pageid: 7, revid: 21 });
	view.entries = [fresh, old];
	const loading = view.loadLatest();
	assert.equal(old.tools, '감사 표현'); // at once
	await loading;
	assert.equal(fresh.tools, '감사 표현, 일괄 되돌리기');
	latest[7] = 22;
	await view.loadLatest(7); // edited from here
	assert.equal(fresh.tools, '감사 표현');
	assert.equal(asked.length, 3);
});

test('최근 바뀜: nothing is asked for those who may not roll back, and nothing offered without an account', async () => {
	const user = list('ChangesView', { rights: ['edit'] });
	user.view.entries = [user.row({ pageid: 7, revid: 20 })];
	await user.view.loadLatest();
	assert.deepEqual(user.asked, []);
	assert.equal(user.view.entries[0].tools, '감사 표현');
	assert.equal(list('ChangesView', { rights: [], me: null }).row({ pageid: 7, revid: 20 }).tools, '');
	assert.equal(list('ChangesView', { rights: [], me: '~2026-1' }).row({ pageid: 7, revid: 20 }).tools, '');
});

test('기여: rollback on the latest revisions, not of a new page or a hidden user', () => {
	const { row } = list('ContribsView');
	assert.equal(row({ top: true }).tools, '일괄 되돌리기');
	assert.equal(row({ top: false }).tools, '');
	assert.equal(row({ top: true, parentid: 0 }).tools, '');
	assert.equal(row({ top: true, userhidden: true }).tools, '');
	assert.equal(list('ContribsView', { rights: [] }).row({ top: true }).tools, '');
});
