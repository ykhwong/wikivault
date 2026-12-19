// Drafts of unsaved tabs in IndexedDB (design §1), so a closed window or a crash
// does not lose the text. One record per URI:
//   { uri, text, baseRevId, baseTimestamp, startTimestamp, savedAt }
// baseTimestamp/startTimestamp are those of the revision the draft was written on:
// saving a restored draft still detects an edit made in between (edit conflict).
// Every call resolves (null / false on failure): drafts are a safety net, and a
// browser without IndexedDB (or with it blocked) simply has none.
// The same database keeps the local space's folder handle (store 'handles',
// 27-file-spaces.js): run(mode, fn, store) works on any store.

WV.drafts = {
	DB_NAME: 'wikivault2',
	DB_VERSION: 2,
	STORE: 'drafts',
	dbPromise: null,

	open() {
		if (!this.dbPromise) {
			this.dbPromise = new Promise((resolve, reject) => {
				if (!window.indexedDB) {
					reject(new Error('IndexedDB is not available'));
					return;
				}
				const req = indexedDB.open(this.DB_NAME, this.DB_VERSION);
				req.onupgradeneeded = () => {
					const db = req.result;
					if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'uri' });
					if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
				};
				req.onsuccess = () => {
					// A newer version opened in another tab: let it upgrade, open again next time
					req.result.onversionchange = () => {
						req.result.close();
						this.dbPromise = null;
					};
					resolve(req.result);
				};
				req.onerror = () => reject(req.error);
				req.onblocked = () => reject(new Error('IndexedDB open is blocked'));
			});
			this.dbPromise.catch((e) => {
				console.warn('WikiVault v2: drafts are unavailable', e);
				this.dbPromise = null;
			});
		}
		return this.dbPromise;
	},

	async run(mode, fn, storeName = this.STORE) {
		try {
			const db = await this.open();
			return await new Promise((resolve, reject) => {
				const tx = db.transaction(storeName, mode);
				const req = fn(tx.objectStore(storeName));
				tx.oncomplete = () => resolve(req ? req.result : undefined);
				tx.onerror = () => reject(tx.error);
				tx.onabort = () => reject(tx.error);
			});
		} catch (e) {
			console.warn('WikiVault v2: draft ' + mode + ' failed', e);
			return undefined;
		}
	},

	/** @returns {Promise<Object|null>} */
	async get(uri) {
		return (await this.run('readonly', (store) => store.get(uri))) || null;
	},

	/** @returns {Promise<Object[]>} */
	async list() {
		return (await this.run('readonly', (store) => store.getAll())) || [];
	},

	put(draft) {
		return this.run('readwrite', (store) => store.put(Object.assign({}, draft, { savedAt: Date.now() })));
	},

	remove(uri) {
		return this.run('readwrite', (store) => store.delete(uri));
	}
};
