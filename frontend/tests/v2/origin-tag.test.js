// Tests for the change tag of edits that add footnotes of 출처 찾기 or a supplement (문서 보강)
// (originTags and saveWith in frontend/v2/55-wiki-page.js, startSave in 54-visual-frame.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

let named = true;
const mw = { user: { isNamed: () => named } };
const WV = {
	FrameEditor: class { attach() {} },
	ApiError: class extends Error { constructor(code) { super(code); this.code = code; } }
};
new Function('WV', 'mw', ['54-visual-frame.js', '55-page-tools.js', '55-wiki-page.js']
	.map((f) => fs.readFileSync(path.join(__dirname, '../../v2', f), 'utf8')).join('\n;\n'))(WV, mw);

const CITE = { summary: '[[:en:Seoul]] (판 7)의 각주로 출처 추가', source: null, notes: [], cite: [{ run: 'r1', refs: ['x'] }] };
const SUPPLEMENT = { summary: '[[:en:Seoul]] (판 7) 번역으로 내용 보강', source: { wiki: 'enwiki', title: 'Seoul' }, notes: [] };

/** A page tab without its screen; write: what the space does with each save */
function page(origin, { user = { name: '가', anon: false }, write = async () => ({ revid: 8 }) } = {}) {
	const writes = [];
	const view = Object.assign(Object.create(WV.WikiPageView.prototype), {
		uri: 'wiki://kowiki/서울', title: '서울', mode: 'source', origin, frame: null, saveButton: {},
		doc: { user }, base: { revision: { id: 5 } },
		takeVisual: async () => true, getText: () => '본문', confirmOverwrite: async () => true, afterSave: async () => {},
		space: {
			read: async () => ({ revision: { id: 6 } }),
			write: async (uri, text, options) => {
				writes.push(options);
				return write(writes.length);
			}
		}
	});
	return { view, writes };
}

test('an edit with footnotes of 출처 찾기, a supplement or both is tagged', async () => {
	for (const origin of [CITE, SUPPLEMENT, { ...SUPPLEMENT, cite: CITE.cite }]) {
		const { view, writes } = page(origin);
		assert.equal(await view.saveWith({ summary: '', minor: false }), true);
		assert.deepEqual(writes.map((w) => w.tags), ['wikivault']);
	}
});

test('also when it is saved over an edit made in between', async () => {
	const { view, writes } = page(CITE, { write: async (n) => { if (n === 1) throw new WV.ApiError('editconflict'); return { revid: 9 }; } });
	assert.equal(await view.saveWith({ summary: '', minor: false }), true);
	assert.deepEqual(writes.map((w) => [w.base.revision.id, w.tags]), [[5, 'wikivault'], [6, 'wikivault']]);
});

test('other edits are not', async () => {
	const { view, writes } = page(null);
	await view.saveWith({ summary: '', minor: false });
	assert.equal(writes[0].tags, null);
});

test('nor are edits of those who may not add tags', () => {
	assert.equal(page(CITE, { user: { name: '192.0.2.1', anon: true } }).view.originTags(), null);
	assert.equal(page(CITE, { user: null }).view.originTags(), null);
	named = false; // a temporary account
	assert.equal(page(CITE).view.originTags(), null);
	named = true;
});

/** Saves in the visual editor: what its own startSave gets */
async function visualSave(tags, latest = true) {
	const log = { saved: [], conflicts: 0 };
	const target = {
		startSave(options) { log.saved.push([this === target, options]); },
		saveDialog: { popPending() {}, close() {} }
	};
	const frame = Object.assign(Object.create(WV.VisualFrame.prototype), {
		bound: new Set(),
		options: {
			isLatest: async () => latest, summary: (s) => '앞 ' + s, tags: () => tags,
			onConflict: () => { log.conflicts++; }
		}
	});
	frame.attach(target);
	await target.startSave({ summary: '요약', minor: 1 });
	return log;
}

test('the visual editor saves with the tag, and with no parameter for it otherwise', async () => {
	assert.deepEqual((await visualSave('wikivault')).saved, [[true, { summary: '앞 요약', minor: 1, tags: 'wikivault' }]]);
	assert.deepEqual((await visualSave(null)).saved, [[true, { summary: '앞 요약', minor: 1 }]]);
	assert.deepEqual(await visualSave('wikivault', false), { saved: [], conflicts: 1 });
});
