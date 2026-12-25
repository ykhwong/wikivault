// Tests for keeping the wiki's note of the editor used last out of WikiVault's frames
// (WV.editorChoice, frontend/v2/54-frame-editor.js):
//   node --test frontend/tests/v2/*.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

let loaded = [];
const WV = { backGuard: { loadFrame: (iframe, url) => loaded.push(url) } };
new Function('WV', fs.readFileSync(path.join(__dirname, '../../v2/54-frame-editor.js'), 'utf8'))(WV);
const choice = WV.editorChoice;

const makeWindow = (url) => {
	const win = new EventTarget();
	win.document = { URL: url };
	return win;
};
const makeFrame = (win) => {
	const listeners = new Set();
	return {
		isConnected: true,
		contentWindow: win,
		get contentDocument() { return this.contentWindow.document; },
		addEventListener: (name, fn) => listeners.add(fn),
		removeEventListener: (name, fn) => listeners.delete(fn),
		load() { [...listeners].forEach((fn) => fn()); },
		listeners
	};
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** What the wiki does once its module is there; returns what the editor's note came to */
const startEditor = (win) => {
	const noted = [];
	win.$ = { Deferred: () => ({ resolve: () => ({ promise: () => Promise.resolve() }) }) };
	win.mw = { libs: { ve: { setEditorPreference: (editor) => noted.push(editor) } } };
	(win.RLQ || []).forEach(([module, fn]) => {
		assert.equal(module, choice.MODULE);
		fn();
	});
	const result = win.mw.libs.ve.setEditorPreference('visualeditor');
	assert.equal(typeof (result && result.then), noted.length ? 'undefined' : 'function');
	return noted;
};

test('without the guard the editor is noted', () => {
	assert.deepEqual(startEditor(makeWindow('https://ko.wikipedia.org/')), ['visualeditor']);
});

test('a page is guarded as soon as the old one has gone', async () => {
	const old = makeWindow('about:blank');
	const frame = makeFrame(old);
	loaded = [];
	choice.loadFrame(frame, '/wiki/A?veaction=edit');
	assert.deepEqual(loaded, ['/wiki/A?veaction=edit']);
	const win = makeWindow('https://ko.wikipedia.org/wiki/A');
	old.dispatchEvent(new Event('pagehide'));
	frame.contentWindow = win;
	await new Promise((resolve) => { // the next message: no timer is needed
		const channel = new MessageChannel();
		channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
		channel.port2.postMessage(null);
	});
	assert.equal(old.RLQ, undefined);
	assert.equal(win.RLQ.length, 1);
	assert.equal(frame.listeners.size, 0);
	assert.deepEqual(startEditor(win), []);
	frame.load();
	assert.equal(win.RLQ.length, 1);
});

test('it is guarded without that event too, not waiting for load', async () => {
	const frame = makeFrame(makeWindow('https://ko.wikipedia.org/wiki/A'));
	choice.loadFrame(frame, '/wiki/B?veaction=edit');
	await wait(50);
	assert.equal(frame.contentWindow.RLQ, undefined); // still the old page
	frame.contentWindow = makeWindow('https://ko.wikipedia.org/wiki/B');
	await wait(100);
	assert.equal(frame.contentWindow.RLQ.length, 1);
	assert.equal(frame.listeners.size, 0);
	assert.deepEqual(startEditor(frame.contentWindow), []);
});

test('a frame that was removed is not waited for', async () => {
	const frame = makeFrame(makeWindow('about:blank'));
	choice.loadFrame(frame, '/wiki/A?veaction=edit');
	frame.isConnected = false;
	await wait(100);
	assert.equal(frame.listeners.size, 0);
});

test('the queue the page has already is kept', () => {
	const win = makeWindow('https://ko.wikipedia.org/');
	const queue = win.RLQ = ['own'];
	choice.guard(win);
	assert.equal(win.RLQ, queue);
	assert.equal(queue.length, 2);
});
