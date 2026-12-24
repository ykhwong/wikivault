// Tests for what is noted about the visual editor's unsaved changes (WV.visualSession,
// frontend/v2/54-visual-frame.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const kept = new Map();
const sessionStorage = {
	getItem: (key) => (kept.has(key) ? kept.get(key) : null),
	setItem: (key, value) => kept.set(key, String(value)),
	removeItem: (key) => kept.delete(key)
};
const WV = { FrameEditor: class {} };
new Function('WV', 'sessionStorage', fs.readFileSync(path.join(__dirname, '../../v2/54-visual-frame.js'), 'utf8'))(WV, sessionStorage);
const session = WV.visualSession;

const URI = 'wiki://kowiki/사용자:가 나/연습장';
const TITLE = '사용자:가 나/연습장';
// What VisualEditor keeps for a page
const keep = (pageName, changes) => {
	kept.clear();
	sessionStorage.setItem('ve-docstate', JSON.stringify({ request: { pageName, mode: 'visual' } }));
	sessionStorage.setItem('ve-dochtml', '<p>x</p>');
	if (changes) sessionStorage.setItem('ve-changes', JSON.stringify(changes));
};

test('changes made on the same text of the same page are waiting', () => {
	keep('사용자:가_나/연습장', [{ start: 1 }]);
	session.remember(URI, '본문', true);
	assert.equal(session.waiting(URI, TITLE, '본문'), true);
	assert.equal(session.waiting(URI, TITLE, '본문 '), false);
	assert.equal(session.waiting(URI + '2', TITLE, '본문'), false);
	assert.equal(session.waiting(URI, '다른 문서', '본문'), false);
});

test('nothing waits without changes, or once the user went on to the source', () => {
	keep('사용자:가_나/연습장', null);
	session.remember(URI, '본문', true);
	assert.equal(session.waiting(URI, TITLE, '본문'), false);
	keep('사용자:가_나/연습장', [{ start: 1 }]);
	session.remember(URI, '본문', false);
	assert.equal(session.waiting(URI, TITLE, '본문'), false);
	assert.equal(session.matches(URI, '본문'), true);
});

test('clear() forgets this page only', () => {
	keep('다른_문서', [{ start: 1 }]);
	session.clear(TITLE);
	assert.equal(kept.size, 3);
	session.clear('다른 문서');
	assert.equal(kept.size, 0);
});

test('unreadable storage counts as nothing kept', () => {
	kept.clear();
	assert.equal(session.waiting(URI, TITLE, ''), false);
	sessionStorage.setItem('ve-docstate', '{');
	assert.equal(session.holds(TITLE), false);
});

test('the fingerprint tells near texts apart', () => {
	const texts = ['', ' ', 'ab', 'ba', '가나', '나가', 'x'.repeat(1000), 'x'.repeat(999) + 'y'];
	assert.equal(new Set(texts.map((t) => session.hash(t))).size, texts.length);
});
