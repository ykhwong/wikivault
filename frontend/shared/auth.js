/**
 * WikiVault shared OAuth session (createWikiVaultAuth)
 *
 * Used by both front ends:
 * - core.js: the server puts this file in front of core.js when serving it
 * - stats/stats.js: the server puts this file in front of stats.js when serving it
 * Both use the same localStorage key, so a login in one is reused by the other.
 * Keep this file free of references to anything defined in core.js or stats.js.
 */

// WikiVault server login (OAuth 1.0a via the WikiVault server).
// The server verifies who the user is with Special:OAuth/identify and returns a
// signed session token, which is sent as "Authorization: Bearer <token>".
// mainUri: the WikiVault server origin, e.g. 'https://tedbot.toolforge.org'
const createWikiVaultAuth = (mainUri) => {
	const STORAGE_KEY = 'wikivault_auth_session';
	const MESSAGE_TYPE = 'wikivault-oauth';
	const EXPIRY_MARGIN_MS = 60 * 1000;
	let memorySession = null;
	let pendingLogin = null;

	// The token is shared by every tab through localStorage, so OAuth runs once per
	// wiki login and other tabs reuse it until it expires, the server rejects it (401),
	// the wiki account changes, or the user logs out of the wiki and back in.
	//
	// Detecting logout -> login: the CSRF token captured when OAuth finished (wikiCsrf)
	// is checked with action=checktoken. MediaWiki resets the token secret on every
	// login, so a token from a previous wiki login comes back "invalid".
	// (The CSRF string itself cannot be compared directly: it embeds a timestamp and
	// changes on every page load.)
	const verifyStatus = new Map();   // session.token -> 'pending' | 'valid' | 'invalid'
	const verifyPromises = new Map(); // session.token -> Promise<boolean>

	const dropToken = (token) => {
		if (memorySession && memorySession.token === token) memorySession = null;
		try {
			const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
			if (stored && stored.token === token) localStorage.removeItem(STORAGE_KEY);
		} catch (e) {
			// ignore
		}
	};

	const verifyWikiSession = (session) => {
		if (verifyPromises.has(session.token)) return verifyPromises.get(session.token);
		verifyStatus.set(session.token, 'pending');
		const check = !session.wikiCsrf
			? Promise.resolve(false) // saved by an older version: log in once more
			: Promise.resolve(mw.loader.using('mediawiki.api')).then(() => new mw.Api().get({
				action: 'checktoken',
				type: 'csrf',
				token: session.wikiCsrf,
				formatversion: 2
			})).then(
				(res) => !(res && res.checktoken && res.checktoken.result === 'invalid'),
				() => true // network/API trouble: don't force a login popup over it
			);
		const promise = check.then((valid) => {
			verifyStatus.set(session.token, valid ? 'valid' : 'invalid');
			if (!valid) dropToken(session.token);
			return valid;
		});
		verifyPromises.set(session.token, promise);
		return promise;
	};

	const isUsable = (session) => {
		if (!session || typeof session.token !== 'string' || typeof session.exp !== 'number') return false;
		if (session.exp - EXPIRY_MARGIN_MS <= Date.now()) return false;
		// Re-login if the wiki account changed since the token was issued
		const currentUser = mw.config.get('wgUserName');
		if (!currentUser || (session.username && session.username !== currentUser)) return false;
		const currentUserId = mw.config.get('wgUserId');
		if (session.userId && currentUserId && session.userId !== currentUserId) return false;
		return true;
	};

	// Usable session (wiki-login check may still be pending), or null.
	const readSession = () => {
		let session = null;
		if (isUsable(memorySession)) {
			session = memorySession;
		} else {
			try {
				const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
				if (isUsable(stored)) {
					memorySession = stored;
					session = stored;
				} else if (stored) {
					// Stale token (expired, other account, or logged out): drop it
					localStorage.removeItem(STORAGE_KEY);
				}
			} catch (e) {
				// localStorage unavailable or corrupted; fall through
			}
		}
		if (!session) return null;
		const status = verifyStatus.get(session.token);
		if (status === 'invalid') {
			dropToken(session.token);
			return null;
		}
		if (!status) verifyWikiSession(session);
		return session;
	};

	// Session confirmed to belong to the current wiki login, or null.
	const readVerifiedSession = () => {
		const session = readSession();
		return session && verifyStatus.get(session.token) === 'valid' ? session : null;
	};

	const saveSession = (session) => {
		memorySession = session;
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
		} catch (e) {
			// keep the in-memory copy only
		}
	};

	const clearSession = () => {
		memorySession = null;
		try {
			localStorage.removeItem(STORAGE_KEY);
		} catch (e) {
			// ignore
		}
	};

	const randomState = () => {
		const bytes = new Uint8Array(24);
		window.crypto.getRandomValues(bytes);
		return Array.prototype.map.call(bytes, (b) => ('0' + b.toString(16)).slice(-2)).join('');
	};

	// Must be called synchronously from a click handler, otherwise the popup is blocked.
	const login = () => {
		if (pendingLogin) {
			if (pendingLogin.popup && !pendingLogin.popup.closed) pendingLogin.popup.focus();
			return pendingLogin.promise;
		}

		const state = randomState();
		const url = mainUri + '/oauth/login' +
			'?origin=' + encodeURIComponent(window.location.origin) +
			'&state=' + state;
		const popup = window.open(url, 'wikivault-oauth', 'width=600,height=720');
		if (!popup) {
			return Promise.reject(new Error('로그인 팝업이 차단되었습니다. 이 사이트의 팝업을 허용한 뒤 다시 시도해 주세요.'));
		}

		let resolveLogin, rejectLogin;
		const promise = new Promise((resolve, reject) => {
			resolveLogin = resolve;
			rejectLogin = reject;
		});

		let closedTimer = null;
		const finish = () => {
			window.removeEventListener('message', onMessage);
			window.removeEventListener('storage', onStorage);
			clearInterval(closedTimer);
			pendingLogin = null;
		};

		// Another tab finished logging in while this one was waiting: reuse its token.
		// (Both tabs share the 'wikivault-oauth' popup, so this tab's own message may never arrive.)
		const onStorage = (event) => {
			if (event.key !== STORAGE_KEY) return;
			memorySession = null;
			const session = readSession();
			if (!session) return;
			verifyWikiSession(session).then((valid) => {
				if (!valid || !pendingLogin || pendingLogin.promise !== promise) return;
				finish();
				resolveLogin(session);
			});
		};
		window.addEventListener('storage', onStorage);

		const onMessage = (event) => {
			if (event.origin !== mainUri) return;
			const data = event.data;
			if (!data || data.type !== MESSAGE_TYPE || data.state !== state) return;
			finish();
			if (data.error || !data.token) {
				rejectLogin(new Error(data.error || '로그인에 실패했습니다.'));
				return;
			}
			const session = {
				token: data.token,
				exp: data.exp,
				username: data.username,
				userId: mw.config.get('wgUserId') || null,
				wikiCsrf: mw.user.tokens.get('csrfToken')
			};
			verifyStatus.set(session.token, 'valid');
			verifyPromises.set(session.token, Promise.resolve(true));
			saveSession(session);
			resolveLogin(session);
		};
		window.addEventListener('message', onMessage);

		closedTimer = setInterval(() => {
			if (!popup.closed) return;
			clearInterval(closedTimer);
			// Give a message posted right before closing a moment to arrive
			setTimeout(() => {
				if (pendingLogin && pendingLogin.promise === promise) {
					finish();
					rejectLogin(new Error('로그인 창이 닫혀 로그인이 완료되지 않았습니다.'));
				}
			}, 1000);
		}, 500);

		pendingLogin = { promise, popup };
		return promise;
	};

	const startLogin = (callback) => {
		mw.notify('WikiVault를 사용하려면 위키백과 계정으로 로그인해야 합니다. 열린 창에서 승인해 주세요.', { type: 'info' });
		login().then((session) => {
			mw.notify(session.username + ' 님으로 WikiVault에 로그인했습니다.', { type: 'success' });
			callback();
		}).catch((error) => {
			mw.notify(error.message, { type: 'error' });
		});
	};

	// Another tab or frame logged out or in: what it left in localStorage counts, not the copy
	// in memory, or this page would go on with the old token until it is loaded again.
	// (key null: everything was cleared)
	window.addEventListener('storage', (event) => {
		if (event.key === STORAGE_KEY || event.key === null) memorySession = null;
	});

	// Start the wiki-login check on page load so it is normally done before the first click
	readSession();

	return {
		hasSession: () => readVerifiedSession() !== null,
		// Resolves true once a saved session is confirmed to belong to the current
		// wiki login, false when there is none (or it is stale and was dropped).
		whenVerified: () => {
			const session = readSession();
			return session ? verifyWikiSession(session) : Promise.resolve(false);
		},
		login,
		logout: clearSession,
		// Run callback once logged in. Call it directly from a click handler.
		ensureLogin: (callback) => {
			const session = readSession();
			if (!session) {
				startLogin(callback);
				return;
			}
			if (verifyStatus.get(session.token) === 'valid') {
				callback();
				return;
			}
			// Check still running (rare: clicked right after page load). The popup opens
			// right after it, still within the click's user-activation window.
			verifyWikiSession(session).then((valid) => {
				if (valid) callback();
				else startLogin(callback);
			});
		},
		headers: (extra) => {
			const session = readSession();
			const headers = Object.assign({}, extra || {});
			if (session) headers.Authorization = 'Bearer ' + session.token;
			return headers;
		},
		applyToXhr: (xhr) => {
			const session = readSession();
			if (session) xhr.setRequestHeader('Authorization', 'Bearer ' + session.token);
		},
		// Call when the server answers 401: forget the token so the next action logs in again
		handleUnauthorized: () => {
			clearSession();
			mw.notify('WikiVault 로그인이 필요하거나 만료되었습니다. 다시 시도하면 로그인 창이 열립니다.', { type: 'warning' });
		}
	};
};
