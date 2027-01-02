// Tests for saved pages and watching: the marks in the page's bar (frontend/v2/55-page-marks.js) and
// the 저장된 항목 tab (57-saved-pages.js):
//   node --test "frontend/tests/v2/*.test.js"

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (name) => fs.readFileSync(path.join(__dirname, '../../v2', name), 'utf8');

/** answers: one for each get(), an Error is thrown. confirm: what the user says */
function setup({ answers = [], confirm = true, postError = null } = {}) {
	const asked = [];
	const posted = [];
	const notes = [];
	const handlers = {};
	const WV = {
		CONST: { WIKIS: { kowiki: { host: 'ko.wikipedia.org', label: '한국어' }, enwiki: { host: 'en.wikipedia.org', label: '영어' } } },
		SpecialList: class {
			constructor(view) {
				this.wiki = view.wiki;
				this.token = 0;
			}
		},
		ApiError: class extends Error {},
		h: () => {
			const el = { attributes: {}, children: [], setAttribute: (k, v) => { el.attributes[k] = v; }, replaceChildren: (...c) => { el.children = c; } };
			return el;
		},
		icon: (name) => name,
		notify: (text) => notes.push(text),
		dialog: { confirm: async (text) => { notes.push(text); return confirm; } },
		events: {
			on: (name, run) => {
				(handlers[name] = handlers[name] || []).push(run);
				return () => { handlers[name] = handlers[name].filter((r) => r !== run); };
			},
			emit: (name, ...args) => (handlers[name] || []).forEach((run) => run(...args))
		},
		wiki: {
			isHome: (w) => w === 'kowiki',
			exists: (w) => w === 'frwiki' || w === 'zh_min_nanwiki',
			host: (w) => w.replace(/wiki$/, '').replace(/_/g, '-') + '.wikipedia.org',
			call: (p) => p,
			api: () => ({
				get: async (params) => {
					asked.push(params);
					const answer = answers.shift() || {};
					if (answer instanceof Error) throw answer;
					return answer;
				},
				postWithToken: async (type, params) => {
					if (postError) throw postError;
					posted.push([type, params]);
					return {};
				}
			})
		}
	};
	const mw = { util: { isTemporaryUser: (name) => name.startsWith('~') }, user: { isNamed: () => true } };
	['55-page-marks.js', '57-saved-pages.js'].forEach((f) => new Function('WV', 'mw', read(f))(WV, mw));
	return { WV, asked, posted, notes };
}

const lists = (...names) => ({ query: { readinglists: names.map((name, i) => ({ id: i + 1, name, default: name === 'default' })) } });
const apiError = (code) => Object.assign(new Error(code), { code });

test('all lists are read, as far as there are more', async () => {
	const { WV, asked } = setup({ answers: [Object.assign(lists('default'), { continue: { rlcontinue: 'x' } }), lists('가')] });
	assert.equal((await WV.savedPages.lists('kowiki')).length, 2);
	assert.equal(asked[1].rlcontinue, 'x');
});

test('an account that never saved anything has no lists, other errors are errors', async () => {
	const { WV } = setup({ answers: [apiError('readinglists-db-error-not-set-up'), apiError('http')] });
	assert.deepEqual(await WV.savedPages.lists('kowiki'), []);
	await assert.rejects(WV.savedPages.lists('kowiki'));
});

test('which wiki a saved page is of', () => {
	const { wikiOf } = setup().WV.savedPages;
	const of = (project) => wikiOf.call(setup().WV.savedPages, project, 'kowiki');
	assert.equal(typeof wikiOf, 'function');
	assert.equal(of('@local'), 'kowiki');
	assert.equal(of('https://en.wikipedia.org'), 'enwiki');
	assert.equal(of('https://fr.wikipedia.org'), 'frwiki');
	assert.equal(of('https://zh-min-nan.wikipedia.org'), 'zh_min_nanwiki');
	assert.equal(of('https://xx.wikipedia.org'), null);
	assert.equal(of('https://ko.wiktionary.org'), null);
});

test('taking a page away asks first if it is in a 모음집', async () => {
	const page = { project: '@local', title: '가' };
	const no = setup({ confirm: false });
	assert.equal(await no.WV.savedPages.removeAsking('kowiki', page, [{ default: true }, { name: '읽을 것' }]), false);
	assert.equal(no.posted.length, 0);
	assert.match(no.notes[0], /읽을 것/);
	const plain = setup({ confirm: false });
	assert.equal(await plain.WV.savedPages.removeAsking('kowiki', page, [{ default: true }]), true);
	assert.equal(plain.posted[0][1].command, 'deleteentry');
});

function marks(env, more) {
	const tools = { wiki: 'kowiki', doc: Object.assign({ title: '가', ns: 0, exists: true, watched: false, user: { name: 'Me' } }, more) };
	const m = new env.WV.PageMarks(tools);
	m.update();
	return { m, doc: tools.doc };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test('the marks are for users with an account; only articles are saved', () => {
	const hidden = (more) => {
		const { m } = marks(setup(), more);
		return [m.watchButton.hidden, m.saveButton.hidden];
	};
	assert.deepEqual(hidden(), [false, false]);
	assert.deepEqual(hidden({ user: { name: '1.2.3.4', anon: true } }), [true, true]);
	assert.deepEqual(hidden({ user: { name: '~2027-1' } }), [true, true]);
	assert.deepEqual(hidden({ user: undefined }), [true, true]);
	assert.deepEqual(hidden({ ns: 1 }), [false, true]);
	assert.deepEqual(hidden({ exists: false }), [false, true]);
});

test('☆ becomes ★, here and where the talk page is open', async () => {
	const env = setup();
	const { m } = marks(env);
	const talk = marks(env, { title: '토론:가', ns: 1, associated: { title: '가' } });
	const other = marks(env, { title: '나' });
	assert.deepEqual(m.watchButton.children, ['star']);
	await m.toggleWatch();
	assert.deepEqual(m.watchButton.children, ['starOn']);
	assert.equal(m.watchButton.attributes['aria-pressed'], 'true');
	assert.deepEqual([talk.doc.watched, other.doc.watched], [true, false]);
	await m.toggleWatch();
	assert.deepEqual(env.posted.map(([token, p]) => [token, p.titles, p.unwatch]), [['watch', '가', undefined], ['watch', '가', 1]]);
});

test('nothing changes when watching fails', async () => {
	const env = setup({ postError: apiError('http') });
	const { m, doc } = marks(env);
	const { warn } = console;
	console.warn = () => {};
	await m.toggleWatch();
	console.warn = warn;
	assert.equal(doc.watched, false);
	assert.equal(m.watchButton.disabled, false);
	assert.match(env.notes[0], /못했습니다/);
});

test('the bookmark waits for what is saved, then saves', async () => {
	const env = setup({ answers: [lists(), lists('default')] });
	const { m } = marks(env);
	assert.equal(m.saveButton.disabled, true);
	await settle();
	assert.equal(m.saveButton.disabled, false);
	assert.deepEqual(m.saveButton.children, ['bookmark']);
	await m.toggleSaved();
	await settle();
	assert.deepEqual(m.saveButton.children, ['bookmarkOn']);
	assert.deepEqual([env.posted[0][1].command, env.posted[0][1].title, env.posted[0][1].project], ['createentry', '가', '@local']);
});

function saved(env, sub = '') {
	const view = new env.WV.SavedView({ wiki: 'kowiki' }, { sub });
	view.refreshLists = async () => {};
	return view;
}

test('특수:Saved/번호 is a 모음집', () => {
	const env = setup();
	assert.deepEqual(['', '42', 'collections'].map((sub) => saved(env, sub).collection), [null, 42, null]);
});

test('what is taken out of its only 모음집 stays saved', async () => {
	const env = setup();
	const view = saved(env);
	const row = { page: { project: '@local', title: '가' } };
	await view.takeOut(row, { id: 7, name: '읽을 것' }, [{ id: 7 }]);
	await view.takeOut(row, { id: 7, name: '읽을 것' }, [{ id: 7 }, { id: 1, default: true }]);
	assert.deepEqual(env.posted.map(([, p]) => [p.command, p.list]), [['createentry', undefined], ['deleteentry', 7], ['deleteentry', 7]]);
});

test('the list is loaded again after a change in another tab, not after its own', () => {
	const env = setup();
	const view = saved(env);
	view.changed();
	assert.equal(view.stale, false);
	env.WV.events.emit('saved');
	assert.equal(view.stale, true);
	view.dispose();
	view.stale = false;
	env.WV.events.emit('saved');
	assert.equal(view.stale, false);
});
