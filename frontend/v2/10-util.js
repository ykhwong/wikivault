// DOM builder, icons, storage, events

/**
 * Creates an element.
 * props: class, style (object), dataset, on<event> (function), anything else as an
 * attribute (true = empty attribute, null/false = left out).
 * children: nodes or strings (strings become text, never HTML); arrays are flattened.
 */
WV.h = (tag, props, ...children) => {
	const el = document.createElement(tag);
	if (props) {
		Object.keys(props).forEach((key) => {
			const value = props[key];
			if (value === null || value === undefined || value === false) return;
			if (key === 'class') {
				el.className = value;
			} else if (key === 'style' && typeof value === 'object') {
				Object.assign(el.style, value);
			} else if (key === 'dataset') {
				Object.assign(el.dataset, value);
			} else if (key.startsWith('on') && typeof value === 'function') {
				el.addEventListener(key.slice(2).toLowerCase(), value);
			} else {
				el.setAttribute(key, value === true ? '' : String(value));
			}
		});
	}
	children.flat(Infinity).forEach((child) => {
		if (child === null || child === undefined || child === false) return;
		el.append(child instanceof Node ? child : String(child));
	});
	return el;
};

// Inline SVG icons (constant markup, 16x16, currentColor)
WV.ICONS = {
	logo: '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="1.5"/><rect x="11" y="9" width="2" height="10" transform="rotate(55 12 12)" fill="currentColor"/><path d="M11.5 4.5h1.5v1.5h-1.5zM14.5 6h1.5v1.5h-1.5zM12.5 7.5h1.5v1.5h-1.5zM9.5 6h1.5v1.5h-1.5z" fill="currentColor"/></svg>',
	close: '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>',
	plus: '<svg viewBox="0 0 16 16"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>',
	dot: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="4" fill="currentColor"/></svg>',
	check: '<svg viewBox="0 0 16 16"><path d="M3 8.5l3.2 3L13 4.5" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>',
	explorer: '<svg viewBox="0 0 16 16"><path d="M2 3.5h4l1.2 1.5H14v7.5H2z" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	bell: '<svg viewBox="0 0 16 16"><path d="M4 11V7a4 4 0 018 0v4l1 1.5H3zM6.5 13.5a1.5 1.5 0 003 0" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	tray: '<svg viewBox="0 0 16 16"><path d="M2 9l2-6h8l2 6v4H2zM2 9h3.5l1 1.5h3l1-1.5H14" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	page: '<svg viewBox="0 0 16 16"><path d="M4 1.5h5.5L12.5 4.5v10h-8.5zM9.5 1.5v3h3" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	newPage: '<svg viewBox="0 0 16 16"><path d="M4 1.5h5.5L12.5 4.5v10h-8.5zM9.5 1.5v3h3" stroke="currentColor" stroke-width="1.2" fill="none"/><path d="M8.25 7.5v5M5.75 10h5" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>',
	// Edit notices (54-edit-notices.js)
	warning: '<svg viewBox="0 0 20 20"><path fill-rule="evenodd" d="M10 1.5L19.5 18.5H.5zM9 7.5v5h2v-5zM9 14v2h2v-2z" fill="currentColor"/></svg>',
	trash: '<svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9M7 7v4.5M9 7v4.5" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	// The marks of a page (55-page-marks.js), as the wiki draws them: empty, and filled when it has them
	star: '<svg viewBox="0 0 20 20"><path d="M12.9 7H19v1.588l-4.593 3.589L16.5 19h-2L10 15.5 5.5 19h-2l2.092-6.823L1 8.587V7h6.1l1.945-5.995h1.91zM8.6 9H4.5l3.415 2.435-1.289 4.17L10 13l3.373 2.605-1.288-4.17L15.5 9h-4.05L10 4.687z" fill="currentColor"/></svg>',
	starOn: '<svg viewBox="0 0 20 20"><path d="M12.9 7H19v1.588l-4.593 3.589L16.5 19h-2L10 15.5 5.5 19h-2l2.092-6.823L1 8.587V7h6.1l1.945-5.995h1.91z" fill="currentColor"/></svg>',
	bookmark: '<svg viewBox="0 0 20 20"><path d="M17 19h-2l-5-5-5 5H3V1h14zM5 16l5-5 5 5V3H5z" fill="currentColor"/></svg>',
	bookmarkOn: '<svg viewBox="0 0 20 20"><path d="M17 19h-2l-5-5-5 5H3V1h14z" fill="currentColor"/></svg>',
	lock: '<svg viewBox="0 0 16 16"><rect x="3.5" y="7" width="9" height="7" rx="1" stroke="currentColor" stroke-width="1.2" fill="none"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	move: '<svg viewBox="0 0 16 16"><path d="M10.5 5V1.5H3v13h7.5V11M6 8h8M11.5 5.5L14 8l-2.5 2.5" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	chart: '<svg viewBox="0 0 16 16"><path d="M2.5 13.5h11M4 13.5V9M7 13.5V5M10 13.5V7.5M13 13.5V3" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>',
	moon: '<svg viewBox="0 0 16 16"><path d="M13 9.5A5.5 5.5 0 016.5 3a5.5 5.5 0 106.5 6.5z" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	sun: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.8" stroke="currentColor" stroke-width="1.2" fill="none"/><path d="M8 1.5v1.8M8 12.7v1.8M1.5 8h1.8M12.7 8h1.8M3.4 3.4l1.3 1.3M11.3 11.3l1.3 1.3M3.4 12.6l1.3-1.3M11.3 4.7l1.3-1.3" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	user: '<svg viewBox="0 0 16 16"><circle cx="8" cy="5.2" r="2.7" stroke="currentColor" stroke-width="1.2" fill="none"/><path d="M2.8 13.8c.4-2.8 2.4-4.3 5.2-4.3s4.8 1.5 5.2 4.3z" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	home: '<svg viewBox="0 0 16 16"><path d="M2.5 7.5L8 2.5l5.5 5M4 6.5v7h8v-7" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	search: '<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.3" fill="none"/><path d="M10.3 10.3l3.5 3.5" stroke="currentColor" stroke-width="1.4"/></svg>',
	image: '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="1" stroke="currentColor" stroke-width="1.2" fill="none"/><path d="M3 12l3.5-4.5 2.5 3 2-2.5L13.5 12z" fill="currentColor"/></svg>',
	globe: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.1" fill="none"/><path d="M2 8h12M8 2c-2 2-2 10 0 12M8 2c2 2 2 10 0 12" stroke="currentColor" stroke-width="1.1" fill="none"/></svg>',
	chevron: '<svg viewBox="0 0 16 16"><path d="M6 3.5l4.5 4.5L6 12.5" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>',
	copy: '<svg viewBox="0 0 16 16"><rect x="5.5" y="5.5" width="8" height="8.5" rx="1" stroke="currentColor" stroke-width="1.2" fill="none"/><path d="M3.5 10.5h-1V2.5h7.5v1" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	edit: '<svg viewBox="0 0 16 16"><path d="M3 13l.7-3L11 2.7l2.3 2.3L6 12.3zM9.4 4.3l2.3 2.3" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	menu: '<svg viewBox="0 0 16 16"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>',
	more: '<svg viewBox="0 0 16 16"><path d="M3.5 8h.01M8 8h.01M12.5 8h.01" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>',
	// 바로 가기 (70-shortcuts.js)
	signpost: '<svg viewBox="0 0 16 16"><path d="M8 1.5v1.5M8 7v1.5M8 12.5v2M3 3h7.5l2.5 2-2.5 2H3zM13 8.5H5.5l-2.5 2 2.5 2H13z" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	// A window with a sidebar (80-shell.js): filled while that sidebar is shown
	sidebarLeft: '<svg viewBox="0 0 16 16"><path d="M2 3h12v10H2zM6 3v10" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	sidebarLeftOn: '<svg viewBox="0 0 16 16"><path d="M2 3h4v10H2z" fill="currentColor"/><path d="M2 3h12v10H2zM6 3v10" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	sidebarRight: '<svg viewBox="0 0 16 16"><path d="M2 3h12v10H2zM10 3v10" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	sidebarRightOn: '<svg viewBox="0 0 16 16"><path d="M10 3h4v10h-4z" fill="currentColor"/><path d="M2 3h12v10H2zM10 3v10" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	outline: '<svg viewBox="0 0 16 16"><path d="M2.5 3.5h11M5 6.5h8.5M5 9.5h8.5M2.5 12.5h11" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>',
	changes: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.8" stroke="currentColor" stroke-width="1.2" fill="none"/><path d="M8 4.5V8l2.5 1.8" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>',
	// A clock turned back: the history of a page (56-search.js)
	history: '<svg viewBox="0 0 16 16"><path d="M3.2 5.2A5.6 5.6 0 112.4 8M2.8 2.2v3.2H6M8 5v3.2l2.2 1.4" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>',
	refresh: '<svg viewBox="0 0 16 16"><path d="M13 8a5 5 0 11-1.5-3.5L13 6M13 2.5V6H9.5" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>',
	translate: '<svg viewBox="0 0 16 16"><path d="M1.5 3.5h7M5 2v1.5M3 3.5c.6 2.4 2.2 4.3 4.5 5.3M7 3.5c-.6 2.6-2.4 4.7-5 5.8" stroke="currentColor" stroke-width="1.2" fill="none"/><path d="M8.5 14.5l3-7.5 3 7.5M9.6 12h3.8" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>',
	// An arrow out of a box: opens the whole list elsewhere (64-recent-changes.js)
	openOut: '<svg viewBox="0 0 16 16"><path d="M7 3.5H3v9.5h9.5V9M9.5 2.5h4v4M13.5 2.5L7.5 8.5" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>',
	// A link that leads to a section of another page (55-link-priority.js)
	sectionRedirect: '<svg viewBox="0 0 16 16"><path d="M3.5 3v5.5h8.5M9 5.5l3 3-3 3" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>',
	// Translation priority (00-constants.js SUGGEST_CATEGORIES): 3 / 2 / 1 bars
	priorityHigh: '<svg viewBox="0 0 16 16"><rect x="2.5" y="9.5" width="3" height="4" rx=".5" fill="currentColor"/><rect x="6.5" y="6.0" width="3" height="7.5" rx=".5" fill="currentColor"/><rect x="10.5" y="2.5" width="3" height="11" rx=".5" fill="currentColor"/></svg>',
	priorityMid: '<svg viewBox="0 0 16 16"><rect x="2.5" y="9.5" width="3" height="4" rx=".5" fill="currentColor"/><rect x="6.5" y="6.0" width="3" height="7.5" rx=".5" fill="currentColor"/><rect x="10.5" y="2.5" width="3" height="11" rx=".5" fill="currentColor" opacity=".25"/></svg>',
	priorityLow: '<svg viewBox="0 0 16 16"><rect x="2.5" y="9.5" width="3" height="4" rx=".5" fill="currentColor"/><rect x="6.5" y="6.0" width="3" height="7.5" rx=".5" fill="currentColor" opacity=".25"/><rect x="10.5" y="2.5" width="3" height="11" rx=".5" fill="currentColor" opacity=".25"/></svg>'
};

WV.icon = (name, className) => {
	const span = WV.h('span', { class: 'wv2-icon' + (className ? ' ' + className : ''), 'aria-hidden': 'true' });
	span.innerHTML = WV.ICONS[name] || '';
	return span;
};

// Light / dark (design §1): v2 follows the wiki's own theme (Vector's skin-theme:
// day / night / os on <html>; 30-styles.js). The full-screen UI hides the wiki's
// appearance menu, so the title bar switches the theme the way that menu does:
// logged-in users get the 'vector-theme' option saved (it lasts, on every device),
// others mw.user.clientPrefs (a cookie of this browser). The class is switched at once
// here and in the kowiki editor frames.
WV.theme = {
	CLASSES: ['skin-theme-clientpref-day', 'skin-theme-clientpref-night', 'skin-theme-clientpref-os'],
	OPTION: 'vector-theme',
	listeners: [],

	isDark() {
		const list = document.documentElement.classList;
		return list.contains('skin-theme-clientpref-night') ||
			(list.contains('skin-theme-clientpref-os') && window.matchMedia('(prefers-color-scheme: dark)').matches);
	},

	/** Switches the class of one window (this page or a same-origin editor frame) */
	applyTo(win, value) {
		try {
			const list = win.document.documentElement.classList;
			this.CLASSES.forEach((c) => list.remove(c));
			list.add('skin-theme-clientpref-' + value);
		} catch (e) {
			// a frame of another site or one being unloaded: nothing to do
		}
	},

	/** Keeps the choice for the next visits, as the wiki's appearance menu does */
	save(value) {
		if (mw.user.isAnon()) {
			try {
				mw.user.clientPrefs.set('skin-theme', value);
			} catch (e) {
				console.warn('WikiVault v2: theme not kept', e);
			}
			return Promise.resolve();
		}
		mw.user.options.set(this.OPTION, value);
		return Promise.resolve(new mw.Api().saveOption(this.OPTION, value)).catch((e) => {
			console.warn('WikiVault v2: theme option not saved', e);
			WV.notify('다크 모드 설정을 위키에 저장하지 못했습니다. 이번 화면에만 적용됩니다.');
		});
	},

	set(dark) {
		const value = dark ? 'night' : 'day';
		this.applyTo(window, value);
		document.querySelectorAll('iframe').forEach((frame) => {
			if (frame.contentWindow) this.applyTo(frame.contentWindow, value);
		});
		this.listeners.forEach((fn) => fn(this.isDark()));
		return this.save(value);
	},

	toggle() {
		return this.set(!this.isDark());
	},

	onChange(fn) {
		this.listeners.push(fn);
		// 'os' follows the system: tell the button when that changes
		window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => fn(this.isDark()));
	}
};

// localStorage that never throws (it is shared with the wiki and may be full)
WV.storage = {
	get(key, fallback) {
		try {
			const raw = localStorage.getItem(key);
			return raw === null ? fallback : JSON.parse(raw);
		} catch (e) {
			return fallback;
		}
	},
	set(key, value) {
		try {
			localStorage.setItem(key, JSON.stringify(value));
		} catch (e) {
			console.warn('WikiVault v2: failed to write localStorage key ' + key, e);
		}
	}
};

// Minimal event emitter
WV.Emitter = class {
	constructor() {
		this.listeners = {};
	}
	on(name, fn) {
		(this.listeners[name] = this.listeners[name] || []).push(fn);
		return () => this.off(name, fn);
	}
	off(name, fn) {
		this.listeners[name] = (this.listeners[name] || []).filter((f) => f !== fn);
	}
	emit(name, ...args) {
		(this.listeners[name] || []).slice().forEach((fn) => {
			try {
				fn(...args);
			} catch (e) {
				console.error('WikiVault v2: listener for "' + name + '" failed', e);
			}
		});
	}
};

// App-wide events: 'settings' (key, value), 'tabs' (), 'doc' (page tab's view: it has the page, or a new revision),
// 'login' (loggedIn: the WikiVault login changed, 24-login.js), 
// 'watched' (wiki, title, watched) and 'saved' (): the marks of a page changed (55-page-marks.js)
WV.events = new WV.Emitter();

// User settings kept in localStorage (per browser)
WV.settings = {
	get wordWrap() {
		return WV.storage.get(WV.CONST.STORAGE_KEYS.WORD_WRAP, true);
	},
	set wordWrap(value) {
		WV.storage.set(WV.CONST.STORAGE_KEYS.WORD_WRAP, !!value);
		WV.events.emit('settings', 'wordWrap', !!value);
	},
	// 그림 표시 in search tabs (56-search.js)
	get searchImages() {
		return WV.storage.get(WV.CONST.STORAGE_KEYS.SEARCH_IMAGES, true);
	},
	set searchImages(value) {
		WV.storage.set(WV.CONST.STORAGE_KEYS.SEARCH_IMAGES, !!value);
		WV.events.emit('settings', 'searchImages', !!value);
	},
	// 구문 강조 (CodeMirror) in source editors: off unless turned on (53-source-editor.js)
	get syntaxHighlight() {
		return WV.storage.get(WV.CONST.STORAGE_KEYS.SYNTAX_HIGHLIGHT, false);
	},
	set syntaxHighlight(value) {
		WV.storage.set(WV.CONST.STORAGE_KEYS.SYNTAX_HIGHLIGHT, !!value);
		WV.events.emit('settings', 'syntaxHighlight', !!value);
	},
	get explorerVisible() {
		return WV.storage.get(WV.CONST.STORAGE_KEYS.EXPLORER_VISIBLE, true);
	},
	set explorerVisible(value) {
		WV.storage.set(WV.CONST.STORAGE_KEYS.EXPLORER_VISIBLE, !!value);
		WV.events.emit('settings', 'explorerVisible', !!value);
	},
	// 최근 바뀜 sidebar: as the user left it; before that, shown where there is room
	get recentChangesVisible() {
		const chosen = WV.storage.get(WV.CONST.STORAGE_KEYS.CHANGES_VISIBLE, null);
		return chosen === null ? window.matchMedia(WV.CONST.CHANGES.WIDE_WINDOW).matches : !!chosen;
	},
	set recentChangesVisible(value) {
		WV.storage.set(WV.CONST.STORAGE_KEYS.CHANGES_VISIBLE, !!value);
		WV.events.emit('settings', 'recentChangesVisible', !!value);
	}
};

// Article URL on a wiki, e.g. wikiUrl('enwiki', 'Computer')
WV.wikiUrl = (wiki, title, query) => {
	const info = WV.CONST.WIKIS[wiki];
	const host = info ? info.host : location.host;
	let url = 'https://' + host + '/wiki/' + mw.util.wikiUrlencode(title);
	if (query) url += '?' + new URLSearchParams(query).toString();
	return url;
};

// Short message over the UI (mw.notify sits above #wv2-root)
WV.notify = (message, options) => {
	mw.notify(message, Object.assign({ tag: null }, options || {}));
};

// A template parameter value typed by the user: '|' would start the next parameter
WV.escapeParam = (text) => String(text).replace(/\|/g, '{{!}}').replace(/\}\}/g, '}<nowiki />}');

WV.openExternal = (url) => {
	window.open(url, '_blank', 'noopener');
};

/**
 * Opens a browser tab at once (while the click still allows pop-ups) and sends it to
 * the URL that getUrl() resolves to; closes it again when that gives no URL.
 * @param {function(): Promise<string|null>} getUrl
 * @returns {Promise<boolean>} whether a URL was opened
 */
WV.openExternalLater = async (getUrl) => {
	const win = window.open('about:blank', '_blank');
	if (win) win.opener = null;
	let url = null;
	try {
		url = await getUrl();
	} catch (e) {
		url = null;
	}
	if (!url) {
		if (win) win.close();
		return false;
	}
	if (win) win.location.href = url;
	else WV.openExternal(url);
	return true;
};

/** Copies text to the clipboard and says so (v1's copyTextToClipboard) */
WV.copyText = async (text) => {
	try {
		await navigator.clipboard.writeText(text);
		WV.notify('클립보드에 복사되었습니다.', { type: 'success', tag: 'wv2-copy' });
		return true;
	} catch (e) {
		console.warn('WikiVault v2: copy failed', e);
		WV.notify('클립보드 복사에 실패했습니다.', { type: 'error', tag: 'wv2-copy' });
		return false;
	}
};

// A link that opens uri as a tab of WikiVault; its href (the page on the wiki) is
// still there for Ctrl/Shift/middle click and "open in a new tab". A redirect is
// followed to its target, like any link in a page (WV.redirects, 55-wiki-page.js).
// Inside a tab it follows 기본 설정 → 링크 열기 (WV.tabs.openLink, 50-tabs.js).
WV.tabLink = (uri, href, attrs, ...children) => WV.h('a', Object.assign({
	href,
	onclick: (e) => {
		if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		WV.tabs.openLink(uri, e.currentTarget);
	}
}, attrs || {}), ...children);

// Loading indicators instead of "불러오는 중…" text (CSS in 30-styles.js). Both stay
// invisible for the first 300 ms, so quick loads show nothing at all, and both keep
// still when the OS asks for reduced motion.
//   WV.loading.skeleton()  grey lines where a page's text will be (page tabs, previews)
//   WV.loading.bar()       a thin line sliding across the top, VS Code style (lists,
//                          popups, frames, small spots); inline: true for inside a text line
// WV.loading.TEXT is still what a status that is a plain string says while loading
// (the outline, the explorer…); their renderers draw a bar for it (WV.loading.status).
WV.loading = {
	TEXT: '불러오는 중…',

	/** Grey placeholder lines of a page's text */
	skeleton(label) {
		const widths = [96, 90, 94, 62, 0, 92, 97, 85, 70];
		return WV.h('div', { class: 'wv2-skeleton', role: 'status', 'aria-live': 'polite' },
			WV.h('span', { class: 'wv2-sr-only' }, label || this.TEXT),
			widths.map((w) => WV.h('div', w
				? { class: 'wv2-skeleton-line', style: { width: w + '%' } }
				: { class: 'wv2-skeleton-gap' })));
	},

	/** The sliding progress line */
	bar(label, options = {}) {
		return WV.h(options.inline ? 'span' : 'div', {
			class: 'wv2-loadbar' + (options.inline ? ' wv2-loadbar-inline' : ''),
			role: 'progressbar',
			'aria-label': label || this.TEXT
		}, WV.h('span', { class: 'wv2-loadbar-run' }));
	},

	/** A status line's content: the bar for TEXT, else the text itself */
	status(text) {
		return text === this.TEXT ? this.bar() : text;
	}
};
