// The WikiVault login (OAuth): one session for all of v2, and one event when it changes.
//
// WV.auth is the session of shared/auth.js, which v1 and the statistics page use too and
// which tells nobody when it changes. WV.watchLogin puts a layer around it that does:
//
//   WV.events 'login' (loggedIn)   after a login, a logout, a session the server refused or
//                                  that ran out, and the same in another browser tab.
//
// Finding out at the start whether a saved session is still good is no change: what shows the
// login asks WV.auth.whenVerified() for that. Shown by the account button (74-account.js),
// the quotas of the status bar (70-statusbar.js) and the cloud space (27-file-spaces.js).

/* global createWikiVaultAuth */

/**
 * @param {Object} auth of createWikiVaultAuth()
 * @returns {Object} the same with the event
 */
WV.watchLogin = (auth) => {
	const STORAGE_KEY = 'wikivault_auth_session'; // as in shared/auth.js
	let known = null; // null: not found out yet

	const check = (looking) => {
		const now = auth.hasSession();
		if (now === known) return;
		const first = known === null;
		known = now;
		if (!(first && looking)) WV.events.emit('login', now);
	};

	const watched = Object.assign({}, auth, {
		whenVerified: () => auth.whenVerified().then((valid) => {
			check(true);
			return valid;
		}),
		// Must reach window.open() within the click: nothing may be awaited before auth.login()
		login: () => auth.login().then((session) => {
			check();
			return session;
		}),
		ensureLogin: (callback) => auth.ensureLogin(() => {
			check();
			callback();
		}),
		logout: () => {
			auth.logout();
			check();
		},
		handleUnauthorized: () => {
			auth.handleUnauthorized();
			check();
		}
	});

	// Another browser tab, or the statistics in their frame (key null: everything was cleared)
	window.addEventListener('storage', (e) => {
		if (e.key !== STORAGE_KEY && e.key !== null) return;
		// Gone there: this tab's copy in memory goes too
		if (localStorage.getItem(STORAGE_KEY) === null) watched.logout();
		else watched.whenVerified();
	});

	return watched;
};

WV.auth = WV.watchLogin(createWikiVaultAuth(WV.CONST.MAIN_URI));
