// Local and cloud spaces (design §4): folders of page files, no wiki language.
//
//   local:///일반/컴퓨터.wiki   a file in one folder of the user's computer, connected
//                              with showDirectoryPicker() (Chrome, Edge); the folder
//                              handle is kept in IndexedDB, per browser. The browser
//                              asks again for access in every session (a click:
//                              requestPermission).
//   cloud:///일반/컴퓨터.wiki   a file of the user's private WikiVault cloud folder,
//                              on the WikiVault server, behind the OAuth login
//                              (server/src/routes/cloud.js).
//
// Paths are the file paths of 25-title-path.js: escaped segments, page files end in
// '.wiki', and only page files can be created (design §5). Other files a connected
// local folder already has are listed, but are no wiki pages.
//
// Both spaces implement the space interface of 26-spaces.js, plus:
//   status()          -> Promise<{ state, name? }>
//                        local: 'unsupported' | 'none' | 'prompt' | 'granted'
//                        cloud: 'login' | 'granted'
//   list(dirPath)     -> Promise<{ path, entries: [{ name, kind: 'file'|'folder', page }], usage? }>
//   mkdir(dirPath)
//   move(fromUri, toUri, { base })  renames a page file (terminal mv); the target must
//                        not exist, the folders above it are created. Folders are not moved.
// A Document's revision is { id, timestamp }: the file's lastModified and size (local)
// or its save counter (cloud). Saving checks it, so a change made in another tab,
// program or computer is reported as an edit conflict instead of being overwritten.
// Errors are WV.ApiError; codes besides the conflicts: 'noroot' and 'needpermission'
// (local), 'auth_required' and 'network' (cloud).

/* global createWikiVaultAuth */
// shared/auth.js comes before this script: the WikiVault server login (OAuth)
WV.auth = createWikiVaultAuth(WV.CONST.MAIN_URI);

WV.spaceError = (code, info) => new WV.ApiError(code, { error: { code, info } });

WV.FileSpace = class {
	constructor(scheme) {
		this.scheme = scheme;
	}

	pathOf(uri) {
		const p = WV.uri.parse(uri);
		if (!p || p.scheme !== this.scheme) throw new Error('Not a file of the ' + this.scheme + ' space: ' + uri);
		return p.path;
	}

	uriOf(path) {
		return WV.uri[this.scheme](path);
	}

	async uriFor(path) {
		return WV.titlePath.isPageFile(WV.FileSpace.segments(path).pop()) ? this.uriOf(path) : null;
	}

	async pathFor(uri) {
		return this.pathOf(uri);
	}

	/**
	 * The kowiki title a file stands for, for previews: the title the path maps to
	 * (/사용자/이름/A.wiki -> 사용자:이름/A), or the file name outside namespace folders.
	 */
	async titleFor(path) {
		try {
			const result = WV.titlePath.fromPath(path, await WV.wiki.table(WV.CONST.HOME_WIKI));
			if (result) return result.title;
		} catch (e) {
			// no namespace table: fall back to the file name
		}
		return WV.titlePath.displayName(WV.FileSpace.segments(path).pop() || '') || '미리 보기';
	}

	/** Renders unsaved text with kowiki's parser, as the page it maps to */
	async preview(uri, text) {
		const title = await this.titleFor(this.pathOf(uri));
		return WV.spaces.wiki(WV.CONST.HOME_WIKI).preview(WV.uri.wiki(WV.CONST.HOME_WIKI, title), text);
	}

	static segments(path) {
		return String(path || '').split('/').filter(Boolean);
	}

	static join(segments) {
		return '/' + segments.join('/');
	}

	/**
	 * A name typed by the user as a path segment: escaped like titles are, so
	 * "AC/DC" stays one file name. Page files get '.wiki'.
	 * @param {'file'|'folder'} kind
	 * @returns {string} the segment
	 */
	static segmentFor(name, kind) {
		const text = String(name || '').replace(/\s+/g, ' ').trim();
		if (!text) throw WV.spaceError('invalidname', '이름을 입력해 주세요.');
		if (text === '.' || text === '..') throw WV.spaceError('invalidname', '"."과 ".."은 이름으로 쓸 수 없습니다.');
		if (kind === 'folder' && /\.wiki$/i.test(text)) throw WV.spaceError('invalidname', '폴더 이름은 .wiki로 끝날 수 없습니다.');
		const base = kind === 'file' && text.endsWith(WV.titlePath.EXT) ? text.slice(0, -WV.titlePath.EXT.length) : text;
		const segment = WV.titlePath.encodeSegment(base);
		return kind === 'file' ? segment + WV.titlePath.EXT : segment;
	}

	/** Base text of a Document for a file that is not there yet */
	missingDoc(uri) {
		return {
			uri,
			title: WV.uri.label(uri),
			exists: false,
			text: '',
			contentModel: 'wikitext',
			revision: null,
			actions: { edit: true },
			protection: [],
			user: null
		};
	}
};

const byKindThenName = (a, b) => (a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1) : a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

// --- Local space ---

WV.LocalSpace = class extends WV.FileSpace {
	constructor() {
		super('local');
		this.HANDLE_KEY = 'localRoot';
		this.root = undefined; // undefined: not loaded yet; null: no folder connected
	}

	supported() {
		return typeof window.showDirectoryPicker === 'function';
	}

	async loadRoot() {
		if (this.root === undefined) {
			const handle = await WV.drafts.run('readonly', (store) => store.get(this.HANDLE_KEY), 'handles');
			this.root = handle || null;
		}
		return this.root;
	}

	async status() {
		if (!this.supported()) return { state: 'unsupported' };
		const root = await this.loadRoot();
		if (!root) return { state: 'none' };
		let permission = 'prompt';
		try {
			permission = await root.queryPermission({ mode: 'readwrite' });
		} catch (e) {
			permission = 'prompt';
		}
		return { state: permission === 'granted' ? 'granted' : 'prompt', name: root.name };
	}

	/** Lets the user pick a folder. Call it from a click (the browser requires one). */
	async connect() {
		if (!this.supported()) throw WV.spaceError('unsupported', '이 브라우저는 폴더 연결을 지원하지 않습니다. 크롬을 권장합니다.');
		let handle;
		try {
			handle = await window.showDirectoryPicker({ id: 'wikivault', mode: 'readwrite' });
		} catch (e) {
			if (e && e.name === 'AbortError') return false; // the user closed the picker
			throw e;
		}
		await this.setRoot(handle);
		return true;
	}

	async setRoot(handle) {
		this.root = handle;
		await WV.drafts.run('readwrite', (store) => store.put(handle, this.HANDLE_KEY), 'handles');
		WV.events.emit('space', 'local');
	}

	/** Asks again for access to the connected folder. Call it from a click. */
	async allow() {
		const root = await this.loadRoot();
		if (!root) return false;
		const permission = await root.requestPermission({ mode: 'readwrite' });
		WV.events.emit('space', 'local');
		return permission === 'granted';
	}

	/** Forgets the folder (the files stay where they are) */
	async disconnect() {
		this.root = null;
		await WV.drafts.run('readwrite', (store) => store.delete(this.HANDLE_KEY), 'handles');
		WV.events.emit('space', 'local');
	}

	async access() {
		const s = await this.status();
		if (s.state === 'unsupported') throw WV.spaceError('unsupported', '이 브라우저는 로컬 스페이스를 지원하지 않습니다. 크롬을 권장합니다.');
		if (s.state === 'none') throw WV.spaceError('noroot', '연결한 로컬 폴더가 없습니다.');
		if (s.state !== 'granted') throw WV.spaceError('needpermission', '로컬 폴더 "' + s.name + '"에 접근하려면 권한을 다시 허용해야 합니다.');
		return this.root;
	}

	/** Folder handle of segments; null if missing (unless create) */
	async dir(segments, create = false) {
		let handle = await this.access();
		for (const name of segments) {
			try {
				handle = await handle.getDirectoryHandle(name, { create });
			} catch (e) {
				if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null;
				throw e;
			}
		}
		return handle;
	}

	/** { dir, name, fileHandle|null } of a file path */
	async locate(path, create = false) {
		const segments = WV.FileSpace.segments(path);
		const name = segments.pop();
		if (!name) throw WV.spaceError('invalidpath', '파일 경로가 아닙니다: ' + path);
		const dir = await this.dir(segments, create);
		let file = null;
		if (dir) {
			try {
				file = await dir.getFileHandle(name);
			} catch (e) {
				if (!e || (e.name !== 'NotFoundError' && e.name !== 'TypeMismatchError')) throw e;
			}
		}
		return { dir, name, file };
	}

	static revisionOf(file) {
		return { id: file.lastModified + ':' + file.size, timestamp: new Date(file.lastModified).toISOString() };
	}

	async list(dirPath) {
		const segments = WV.FileSpace.segments(dirPath);
		const dir = await this.dir(segments);
		if (!dir) throw WV.spaceError('notfound', '폴더가 없습니다: ' + WV.FileSpace.join(segments));
		const entries = [];
		for await (const [name, handle] of dir.entries()) {
			const kind = handle.kind === 'directory' ? 'folder' : 'file';
			entries.push({ name, kind, page: kind === 'file' && WV.titlePath.isPageFile(name) });
		}
		entries.sort(byKindThenName);
		return { path: WV.FileSpace.join(segments), entries };
	}

	async read(uri) {
		const path = this.pathOf(uri);
		const { file } = await this.locate(path);
		if (!file) return this.missingDoc(uri);
		const blob = await file.getFile();
		return Object.assign(this.missingDoc(uri), {
			exists: true,
			text: await blob.text(),
			revision: WV.LocalSpace.revisionOf(blob)
		});
	}

	async write(uri, text, options = {}) {
		const path = this.pathOf(uri);
		if (!WV.titlePath.isPageFile(WV.FileSpace.segments(path).pop())) {
			throw WV.spaceError('invalidpath', '.wiki 파일만 저장할 수 있습니다.');
		}
		const base = options.base || {};
		const found = await this.locate(path, true);
		let file = found.file;
		if (file) {
			const current = await file.getFile();
			if (!options.force) {
				if (!base.exists) throw WV.spaceError('articleexists', '그 사이에 같은 이름의 파일이 생겼습니다.');
				if (!base.revision || WV.LocalSpace.revisionOf(current).id !== base.revision.id) {
					throw WV.spaceError('editconflict', '그 사이에 다른 프로그램이나 탭에서 파일을 고쳤습니다.');
				}
			}
			if (await current.text() === text) {
				const revision = WV.LocalSpace.revisionOf(current);
				return { revid: revision.id, timestamp: revision.timestamp, nochange: true };
			}
		} else {
			if (base.exists && !options.force) throw WV.spaceError('pagedeleted', '그 사이에 파일이 지워졌거나 옮겨졌습니다.');
			file = await found.dir.getFileHandle(found.name, { create: true });
		}
		const writable = await file.createWritable();
		try {
			await writable.write(text);
			await writable.close();
		} catch (e) {
			await writable.abort().catch(() => {});
			throw e;
		}
		const revision = WV.LocalSpace.revisionOf(await file.getFile());
		WV.events.emit('space', 'local');
		return { revid: revision.id, timestamp: revision.timestamp, nochange: false };
	}

	async mkdir(dirPath) {
		await this.dir(WV.FileSpace.segments(dirPath), true);
		WV.events.emit('space', 'local');
	}

	async move(fromUri, toUri, options = {}) {
		const from = this.pathOf(fromUri);
		const to = this.pathOf(toUri);
		if (!WV.titlePath.isPageFile(WV.FileSpace.segments(to).pop())) throw WV.spaceError('invalidpath', '.wiki 파일로만 옮길 수 있습니다.');
		if (from === to) throw WV.spaceError('invalidpath', '원본과 대상이 같습니다.');
		const source = await this.locate(from);
		if (!source.file) throw WV.spaceError('notfound', '파일이 없습니다: ' + from);
		const blob = await source.file.getFile();
		const base = options.base;
		if (base && base.revision && WV.LocalSpace.revisionOf(blob).id !== base.revision.id) {
			throw WV.spaceError('editconflict', '그 사이에 파일이 바뀌었습니다.');
		}
		const target = await this.locate(to, true);
		if (target.file) throw WV.spaceError('articleexists', '대상 파일이 이미 있습니다: ' + to);
		try {
			await target.dir.getDirectoryHandle(target.name);
			throw WV.spaceError('articleexists', '대상과 같은 이름의 폴더가 있습니다: ' + to);
		} catch (e) {
			if (e instanceof WV.ApiError) throw e;
		}
		if (typeof source.file.move === 'function') {
			// Chrome: a real rename, in the same folder or into another one
			await source.file.move(target.dir, target.name);
		} else {
			// Without FileSystemHandle.move: write the copy, then remove the old name
			const created = await target.dir.getFileHandle(target.name, { create: true });
			const writable = await created.createWritable();
			await writable.write(await blob.text());
			await writable.close();
			await source.dir.removeEntry(source.name);
		}
		WV.events.emit('space', 'local');
		return { from, path: to };
	}
};

// --- Cloud space ---

WV.CloudSpace = class extends WV.FileSpace {
	constructor() {
		super('cloud');
	}

	async status() {
		// A saved token is first checked against the current wiki login (shared/auth.js)
		const verified = await WV.auth.whenVerified();
		return { state: verified ? 'granted' : 'login' };
	}

	/** WikiVault login popup. Call it from a click. */
	async login() {
		await WV.auth.login();
		WV.events.emit('space', 'cloud');
	}

	async call(action, body) {
		if (!WV.auth.hasSession()) throw WV.spaceError('auth_required', '클라우드 스페이스를 쓰려면 WikiVault에 로그인해야 합니다.');
		let res;
		try {
			res = await fetch(WV.CONST.MAIN_URI + WV.CONST.API.CLOUD + action, {
				method: 'POST',
				headers: WV.auth.headers({ 'Content-Type': 'application/json' }),
				body: JSON.stringify(body || {})
			});
		} catch (e) {
			throw WV.spaceError('network', 'WikiVault 서버에 연결하지 못했습니다.');
		}
		let data = null;
		try {
			data = await res.json();
		} catch (e) {
			data = null;
		}
		if (res.status === 401) {
			WV.auth.logout();
			WV.events.emit('space', 'cloud');
			throw WV.spaceError('auth_required', 'WikiVault 로그인이 만료되었습니다. 다시 로그인해 주세요.');
		}
		if (!res.ok) {
			throw WV.spaceError((data && data.code) || 'http' + res.status, (data && data.error) || '클라우드 요청이 실패했습니다. (' + res.status + ')');
		}
		return data;
	}

	async list(dirPath) {
		const result = await this.call('list', { path: WV.uri.normalizePath(dirPath) });
		result.entries.forEach((e) => {
			e.page = e.kind === 'file' && WV.titlePath.isPageFile(e.name);
		});
		return result;
	}

	async read(uri) {
		const r = await this.call('read', { path: this.pathOf(uri) });
		if (!r.exists) return this.missingDoc(uri);
		return Object.assign(this.missingDoc(uri), {
			exists: true,
			text: r.text,
			revision: { id: r.rev, timestamp: r.updated }
		});
	}

	async write(uri, text, options = {}) {
		const base = options.base || {};
		const r = await this.call('write', {
			path: this.pathOf(uri),
			text,
			baseRev: base.exists && base.revision ? base.revision.id : null,
			force: !!options.force
		});
		WV.events.emit('space', 'cloud');
		return { revid: r.rev, timestamp: r.updated, nochange: !!r.nochange };
	}

	async mkdir(dirPath) {
		await this.call('mkdir', { path: WV.uri.normalizePath(dirPath) });
		WV.events.emit('space', 'cloud');
	}

	async move(fromUri, toUri, options = {}) {
		const base = options.base;
		const r = await this.call('move', {
			from: this.pathOf(fromUri),
			to: this.pathOf(toUri),
			baseRev: base && base.revision ? base.revision.id : null
		});
		WV.events.emit('space', 'cloud');
		return r;
	}
};
