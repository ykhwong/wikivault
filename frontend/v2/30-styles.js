// CSS. Colors are CSS variables on #wv2-root: light by default, dark when the wiki
// is in night mode (Vector: html.skin-theme-clientpref-night, or -os + a dark OS).

/**
 * Wikipedia's dark-mode rules (ext.wikimediamessages.styles) that need the page
 * view's <body> classes: ns-0 (links in light-background tables of articles turn
 * dark) and page-Main_Page / ns-100 (every color reset). v2 runs on the blank page,
 * so the same rules go on the wrapper's data-ns / data-page (52-wiki-html.js).
 * theme: 'night', or 'os' (put inside a prefers-color-scheme: dark query).
 */
WV.wikiNightCss = (theme) => {
	const html = 'html.skin-theme-clientpref-' + theme;
	const table = html + ' .wv2-wiki-html[data-ns="0"]:not([data-page="Main_Page"]) .mw-parser-output table:not(.infobox):not(.navbox-inner):not(.navbox)';
	const bg = '[style*="background"]:not([style*="transparent"]):not([style*="inherit"])';
	const inBackground = (a) => [
		table + ' [bgcolor] ' + a,
		table + bg + ' ' + a,
		table + ' th' + bg + ' ' + a,
		table + ' td' + bg + ' ' + a,
		table + ' tr' + bg + ' td ' + a
	].join(',\n');
	return `
${inBackground('a:not(.mw-selflink)')} { color: var(--color-base-fixed, #202122); text-decoration: underline; }
${inBackground('a.new')} { text-decoration-style: wavy; }
${html} .wv2-wiki-html:is([data-ns="0"][data-page="Main_Page"], [data-ns="100"]) .mw-parser-output :not(.notheme):not(a) {
	background: inherit !important;
	color: inherit !important;
	border-color: var(--border-color-subtle, #c8ccd1) !important;
}
`;
};

/** Dark values of the color variables: for the wiki's night mode and for os + a dark OS */
WV.NIGHT_VARS = `
	--wv2-bg: #101418; /* the wiki's own night background, so framed pages blend in */
	--wv2-fg: #d5dae3;
	--wv2-fg-muted: #98a2b5;
	--wv2-border: #2a3242;
	--wv2-titlebar-bg: #17233f;
	--wv2-titlebar-fg: #e3eaf8;
	--wv2-titlebar-muted: #a9b7d3;
	--wv2-titlebar-input-bg: #263555;
	--wv2-sidebar-bg: #171d28;
	--wv2-tabbar-bg: #1d2635;
	--wv2-tabbar-fg: #a3adc0;
	--wv2-tabbar-line: #35425a;
	--wv2-hover-bg: rgba(255, 255, 255, 0.08);
	--wv2-menu-bg: #1b222e;
	--wv2-menu-shadow: 0 2px 8px rgba(0, 0, 0, 0.6);
	--wv2-accent: #7da4f5;
	--wv2-current-bg: #263a63;
	--wv2-current-fg: #dbe6ff;
	--wv2-selection-bg: #3a66c4;
	--wv2-statusbar-bg: #171d28;
	--wv2-statusbar-fg: #a3adc0;
	--wv2-link: #88a3e8;
	--wv2-input-bg: #222b3a;
	--wv2-danger: #f48771;
	--wv2-plus: #5fc7a6; --wv2-minus: #ff8f85;
	--wv2-banner-bg: #3d3014; --wv2-banner-fg: #f2d48a;
	--wv2-badge-high-bg: #4b2420; --wv2-badge-high-fg: #ff9e90;
	--wv2-badge-mid-bg: #1d3b31; --wv2-badge-mid-fg: #7fd3b3;
	--wv2-badge-low-bg: #2a2a45; --wv2-badge-low-fg: #b3abf0;
	--wv2-translate-bg: #238636; --wv2-translate-fg: #ffffff;
`;

/**
 * The icons beside section headings (54-section-icons.js), also put into the visual
 * editor's frame: there WikiVault's variables do not exist, the wiki's colors take over.
 */
WV.SECTION_ICON_CSS = `
.wv2-section-icons { display: inline-flex; gap: 2px; vertical-align: middle; -webkit-user-select: none; user-select: none; }
.wv2-section-icon {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	box-sizing: border-box;
	width: 20px;
	height: 20px;
	margin: 0;
	padding: 2px;
	border: 1px solid transparent;
	background: none;
	color: var(--wv2-fg-muted, var(--color-subtle, #54595d));
	opacity: 0.75;
	cursor: pointer;
}
.wv2-section-icon .wv2-icon { display: inline-flex; width: 14px; height: 14px; }
.wv2-section-icon .wv2-icon svg { width: 100%; height: 100%; }
.wv2-section-icon:hover, .wv2-section-icon:focus-visible {
	opacity: 1;
	border-color: var(--wv2-border, var(--border-color-base, #a2a9b1));
	background: var(--wv2-bg, var(--background-color-base, #fff));
	color: var(--wv2-link, var(--color-progressive, #36c));
}
/* Over an editor's text: only the icons take clicks */
.wv2-section-layer { position: absolute; top: 0; left: 0; z-index: 2; pointer-events: none; }
.wv2-section-layer-source { overflow: hidden; }
.wv2-section-layer .wv2-section-icons { position: absolute; transform: translateY(-50%); pointer-events: auto; }
`;

// Colors that belong together: accent = thin marks (underlines, bars, focus, sashes);
// current = the selected row of a list; selection = solid fills under white text
// (primary buttons, menu entries). The title bar is navy in both themes and has its own colors.
WV.CSS = `
#wv2-root {
	--wv2-radius: 0;
	--wv2-bg: #ffffff; /* templates and framed pages expect white */
	--wv2-fg: #202633;
	--wv2-fg-muted: #556079;
	--wv2-border: #d5deee;
	--wv2-titlebar-bg: #1f2f57;
	--wv2-titlebar-fg: #e8eefb;
	--wv2-titlebar-muted: #b4c1dc;
	--wv2-titlebar-input-bg: #2e4170;
	--wv2-titlebar-hover-bg: rgba(255, 255, 255, 0.12);
	--wv2-titlebar-accent: #9dbbff;
	--wv2-sidebar-bg: #e9eff9;
	--wv2-tabbar-bg: #dde6f6;
	--wv2-tabbar-fg: #4d5a75;
	--wv2-tabbar-line: #b9c8e4;
	--wv2-hover-bg: rgba(51, 102, 204, 0.09);
	--wv2-menu-bg: #ffffff;
	--wv2-menu-shadow: 0 4px 16px rgba(32, 48, 90, 0.18);
	--wv2-accent: #3366cc;
	--wv2-current-bg: #dbe5f8;
	--wv2-current-fg: #1b3a7a;
	--wv2-selection-bg: #3366cc;
	--wv2-selection-fg: #ffffff;
	--wv2-statusbar-bg: #e9eff9;
	--wv2-statusbar-fg: #45506a;
	--wv2-link: #3366cc;
	--wv2-input-bg: #ffffff;
	--wv2-danger: #c42b1c;
	--wv2-plus: #14866d; --wv2-minus: #d73333; /* size changes */
	--wv2-banner-bg: #fef6e7; --wv2-banner-fg: #5c3c00;
	--wv2-badge-high-bg: #ffe9e5; --wv2-badge-high-fg: #bf3c2c;
	--wv2-badge-mid-bg: #dff2eb; --wv2-badge-mid-fg: #177860;
	--wv2-badge-low-bg: #f1f4fd; --wv2-badge-low-fg: #6a60b0;
	--wv2-translate-bg: #1a7f37; --wv2-translate-fg: #ffffff;
}
html.skin-theme-clientpref-night #wv2-root {${WV.NIGHT_VARS}}
@media (prefers-color-scheme: dark) {
	html.skin-theme-clientpref-os #wv2-root {${WV.NIGHT_VARS}}
}

html.wv2-open, html.wv2-open body { overflow: hidden !important; }

#wv2-root {
	position: fixed;
	inset: 0;
	z-index: ${WV.CONST.Z_INDEX};
	display: flex;
	flex-direction: column;
	background: var(--wv2-bg);
	color: var(--wv2-fg);
	font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
	font-size: 13px;
	line-height: 1.4;
}
#wv2-root[hidden] { display: none; }

/* Selecting by mouse: off for the interface, on where there is text to read or write.
   The value is inherited, so new parts of the interface need nothing of their own.
   (-webkit-: Safari knows only that one, and text boxes there cannot be typed in without "text") */
#wv2-root { -webkit-user-select: none; user-select: none; }
#wv2-root :is(${WV.CONST.READABLE}),
#wv2-root :is(.wv2-term, .wv2-page-banner > span, .wv2-placeholder, .oo-ui-messageDialog-message) { -webkit-user-select: text; user-select: text; }
/* Controls that lie in such a text */
#wv2-root :is(button, select, label:not(.oo-ui-messageDialog-message), .oo-ui-fieldLayout-header, .oo-ui-buttonElement, .wv2-prefs, .wv2-lead-box, .wv2-special-controls, .wv2-term-prompt) { -webkit-user-select: none; user-select: none; }
#wv2-root :is(input, textarea, [contenteditable="true"], .cm-content) { -webkit-user-select: text; user-select: text; }
/* Rendered wiki HTML (.wv2-wiki-html) and CodeMirror keep their own styles */
#wv2-root :is(*, *::before, *::after):not(.wv2-wiki-html *, .cm-editor *) { box-sizing: border-box; }
/* OOUI buttons are <a> elements: they keep OOUI's own colors (e.g. white text on a primary button) */
#wv2-root a:not(.wv2-wiki-html a, .oo-ui-buttonElement-button) { color: var(--wv2-link); }
/* :where() keeps this reset at element specificity, so class rules (selected, hover) can set color */
:where(#wv2-root) button { font: inherit; color: inherit; }

.wv2-icon { display: inline-flex; width: 16px; height: 16px; flex: none; }
.wv2-icon svg { width: 100%; height: 100%; }

/* Title bar: logo, menus, search, close */
.wv2-titlebar {
	flex: none;
	display: flex;
	align-items: center;
	height: 42px;
	padding: 0 0 0 12px;
	background: var(--wv2-titlebar-bg);
	color: var(--wv2-titlebar-fg);
}
.wv2-logo { display: flex; align-items: center; gap: 6px; padding: 0 8px 0 2px; color: var(--wv2-titlebar-accent); font-weight: 600; }
.wv2-logo .wv2-icon { width: 20px; height: 20px; }
.wv2-logo-text { color: var(--wv2-titlebar-fg); }
/* Pushes what follows to the right (the terminal's header) */
.wv2-titlebar-spacer { flex: 1; }
/* v1으로 전환 (80-shell.js) */
.wv2-switch-v1 {
	flex: none;
	height: 28px;
	margin-right: 6px;
	padding: 0 10px;
	border: 0;
	background: var(--wv2-titlebar-hover-bg);
	color: inherit;
	font: inherit;
	font-size: 12px;
	white-space: nowrap;
	cursor: pointer;
}
.wv2-switch-v1:hover { background: var(--wv2-titlebar-input-bg); }
/* In the middle of the room between the menus and the buttons; in a narrow window the field gives way */
.wv2-search { flex: 0 1 auto; min-width: 0; display: flex; align-items: center; gap: 4px; margin: 0 auto; padding: 0 8px; }
.wv2-search select, .wv2-search input {
	height: 28px;
	border: 1px solid transparent;
	border-radius: var(--wv2-radius);
	background: var(--wv2-titlebar-input-bg);
	color: var(--wv2-titlebar-fg);
	color-scheme: dark; /* the browser's own parts: arrow, clear button, option list */
	font: inherit;
	padding: 0 8px;
}
.wv2-search input { width: 100%; }
.wv2-search input::placeholder { color: var(--wv2-titlebar-muted); opacity: 1; }
.wv2-search :is(select, input):focus { outline: 1px solid var(--wv2-titlebar-accent); outline-offset: -1px; }
.wv2-search-field { position: relative; flex: 0 1 340px; width: 340px; min-width: 80px; }
.wv2-search-dropdown {
	position: absolute;
	top: calc(100% + 2px);
	right: 0;
	width: 360px;
	max-height: 70vh;
	overflow-y: auto;
	margin: 0;
	padding: 4px 0;
	list-style: none;
	background: var(--wv2-menu-bg);
	color: var(--wv2-fg); /* not the title bar's */
	border: 1px solid var(--wv2-border);
	border-radius: var(--wv2-radius);
	box-shadow: var(--wv2-menu-shadow);
	z-index: 10;
}
.wv2-search-dropdown[hidden] { display: none; }
.wv2-search-dropdown { width: 400px; }
/* Suggestions like Wikipedia's search box: image, title (+ redirect), short description */
.wv2-search-option { display: flex; align-items: center; gap: 10px; margin: 0; padding: 6px 10px; cursor: pointer; }
.wv2-search-option:hover { background: var(--wv2-hover-bg); }
.wv2-search-option.wv2-selected { background: var(--wv2-selection-bg); color: var(--wv2-selection-fg); }
.wv2-search-fulltext { border-top: 1px solid var(--wv2-border); color: var(--wv2-fg-muted); }
.wv2-search-thumb { flex: none; width: 40px; height: 40px; border-radius: var(--wv2-radius); object-fit: cover; background: var(--wv2-hover-bg); }
.wv2-search-thumb-icon { display: inline-flex; align-items: center; justify-content: center; color: var(--wv2-fg-muted); }
.wv2-search-thumb-icon .wv2-icon { width: 20px; height: 20px; }
.wv2-search-fulltext .wv2-search-thumb { height: 24px; background: none; }
.wv2-search-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.wv2-search-title, .wv2-search-desc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-search-option:not(.wv2-search-fulltext) .wv2-search-title { font-weight: 600; }
.wv2-search-from { font-weight: normal; color: var(--wv2-fg-muted); }
.wv2-search-desc { font-size: 12px; color: var(--wv2-fg-muted); }
.wv2-search-option.wv2-selected .wv2-search-from, .wv2-search-option.wv2-selected .wv2-search-desc { color: inherit; opacity: 0.85; }
.wv2-search-option.wv2-selected .wv2-explorer-meta, .wv2-search-option.wv2-selected .wv2-explorer-ko,
.wv2-search-option.wv2-selected .wv2-priority { color: inherit; }
.wv2-search :disabled { opacity: 0.6; cursor: not-allowed; }
/* "X 문서 만들기": the typed title has no page yet */
.wv2-search-create .wv2-search-thumb { height: 24px; background: none; }
.wv2-search-option.wv2-search-create .wv2-search-title { font-weight: normal; }
.wv2-search-create.wv2-disabled { opacity: 0.6; }
.wv2-close {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 46px;
	height: 100%;
	border: 0;
	background: none;
	cursor: pointer;
}
.wv2-close:hover { background: #e81123; color: #fff; }
.wv2-titlebar-button {
	display: flex;
	padding: 0;
	border: 0;
	background: none;
	cursor: pointer;
	align-items: center;
	justify-content: center;
	width: 36px;
	height: 100%;
	color: inherit;
	text-decoration: none;
}
.wv2-titlebar-button:hover { background: var(--wv2-titlebar-hover-bg); color: inherit; text-decoration: none; }
/* links in it: the title bar's color, not the link color (#wv2-root a:not(...)) */
#wv2-root .wv2-titlebar a.wv2-titlebar-button,
#wv2-root .wv2-titlebar a.wv2-titlebar-button:visited { color: inherit; }
/* Account (74-account.js) */
.wv2-titlebar-button.wv2-account { flex: none; gap: 6px; width: auto; padding: 0 10px; white-space: nowrap; }
.wv2-account.wv2-open { background: var(--wv2-titlebar-hover-bg); }
.wv2-account-icon { position: relative; display: inline-flex; }
/* Not logged in to WikiVault */
.wv2-account-dot { position: absolute; top: -2px; right: -3px; width: 7px; height: 7px; border-radius: 50%; background: #ffb84d; }
.wv2-account-name { max-width: 130px; overflow: hidden; text-overflow: ellipsis; }
.wv2-account-arrow { width: 10px; height: 10px; transform: rotate(90deg); }

/* Menu bar */
.wv2-menubar { flex: none; display: flex; height: 100%; align-items: center; }
.wv2-menubar-item {
	height: 26px;
	padding: 0 8px;
	border: 0;
	border-radius: var(--wv2-radius);
	background: none;
	cursor: default;
}
.wv2-menubar-item:hover, .wv2-menubar-item.wv2-open { background: var(--wv2-titlebar-hover-bg); }
.wv2-menu {
	position: fixed;
	z-index: 10;
	min-width: 220px;
	padding: 4px 0;
	background: var(--wv2-menu-bg);
	border: 1px solid var(--wv2-border);
	border-radius: var(--wv2-radius);
	box-shadow: var(--wv2-menu-shadow);
}
.wv2-menu-entry {
	display: flex;
	align-items: center;
	width: calc(100% - 8px);
	margin: 0 4px;
	height: 26px;
	padding: 0 10px 0 4px;
	border: 0;
	border-radius: var(--wv2-radius);
	background: none;
	text-align: left;
	cursor: default;
}
/* An entry that is a link looks like the others (the link color has an id in its selector) */
#wv2-root .wv2-menu a.wv2-menu-link { box-sizing: border-box; color: inherit; text-decoration: none; }
#wv2-root .wv2-menu a.wv2-menu-link:is(:hover, :focus-visible) { color: var(--wv2-selection-fg); }
.wv2-menu-entry .wv2-menu-check { width: 20px; display: inline-flex; justify-content: center; }
.wv2-menu-entry .wv2-menu-label { flex: 1; }
.wv2-menu-indent .wv2-menu-check { margin-left: 18px; }
.wv2-menu-entry .wv2-menu-shortcut { color: var(--wv2-fg-muted); margin-left: 24px; }
.wv2-menu-entry:not(:disabled):hover, .wv2-menu-entry:not(:disabled):focus-visible, .wv2-menu-entry.wv2-current {
	background: var(--wv2-selection-bg);
	color: var(--wv2-selection-fg);
	outline: none;
}
.wv2-menu-entry:not(:disabled):hover .wv2-menu-shortcut,
.wv2-menu-entry:not(:disabled):focus-visible .wv2-menu-shortcut, .wv2-menu-entry.wv2-current .wv2-menu-shortcut { color: inherit; }
.wv2-menu-entry:disabled { opacity: 0.45; }
.wv2-menu-parent.wv2-open:not(:hover):not(:focus-visible) { background: var(--wv2-hover-bg); }
.wv2-menu-arrow { display: inline-flex; }
.wv2-submenu { min-width: 260px; max-width: 480px; }
.wv2-submenu .wv2-menu-shortcut { white-space: nowrap; }
.wv2-submenu .wv2-menu-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 잘라내기 / 복사 / 붙여넣기 (46-context-menu.js), above popups and dialogs; taller entries for a finger, which has no Ctrl key */
.wv2-context-menu { z-index: 200; min-width: 180px; }
@media (pointer: coarse) {
	.wv2-context-menu { min-width: 140px; }
	.wv2-context-menu .wv2-menu-entry { height: 42px; }
	.wv2-context-menu .wv2-menu-shortcut { display: none; }
}
.wv2-menu-separator { height: 1px; margin: 4px 0; background: var(--wv2-border); }

/* Main area: sidebar + editor group */
.wv2-main { flex: 1; display: flex; min-height: 0; }
.wv2-sidebar {
	flex: none;
	display: flex;
	flex-direction: column;
	background: var(--wv2-sidebar-bg);
	border-right: 1px solid var(--wv2-border);
	min-width: 0;
}
.wv2-sidebar[hidden] { display: none; }
.wv2-sidebar-header {
	flex: none;
	height: 35px;
	display: flex;
	align-items: center;
	padding: 0 12px 0 16px;
	font-size: 12px;
	font-weight: 600;
	color: var(--wv2-fg-muted);
}
.wv2-sidebar-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.wv2-sidebar-body[hidden] { display: none; }
/* 개요 (63-outline.js): bottom section of the sidebar, foldable and resizable */
.wv2-outline { flex: none; position: relative; display: flex; flex-direction: column; min-height: 0; max-height: calc(100% - 175px); border-top: 1px solid var(--wv2-border); }
.wv2-outline.wv2-collapsed { height: auto; }
.wv2-outline.wv2-outline-fill { flex: 1; max-height: none; } /* 탐색기 is folded */
.wv2-outline-header {
	width: 100%;
	height: 32px;
	padding: 0 8px 0 0; /* the 16px chevron, then the label right under 탐색기 */
	border: 0;
	background: none;
	font: inherit;
	font-size: 12px;
	font-weight: 600;
	text-align: left;
	cursor: pointer;
}
.wv2-outline-header:not(:disabled):hover { color: var(--wv2-fg); }
.wv2-explorer-header { height: 35px; }
.wv2-outline-chevron { transform: rotate(90deg); transition: transform 0.1s; }
.wv2-outline.wv2-collapsed .wv2-outline-chevron, .wv2-explorer-header.wv2-collapsed .wv2-outline-chevron { transform: none; }
.wv2-outline-body { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: 6px; }
.wv2-outline-body[hidden] { display: none; }
.wv2-outline-empty { padding: 6px 20px; color: var(--wv2-fg-muted); font-size: 12px; }
.wv2-outline-item {
	display: flex;
	align-items: center;
	width: 100%;
	height: 25px;
	padding-right: 8px;
	border: 0;
	background: none;
	color: var(--wv2-fg);
	font: inherit;
	font-size: 13px;
	text-align: left;
	cursor: pointer;
}
.wv2-outline-row { position: relative; display: flex; align-items: center; }
.wv2-outline-row:hover { background: var(--wv2-hover-bg); }
.wv2-outline-row.wv2-current { background: var(--wv2-current-bg); box-shadow: inset 3px 0 0 var(--wv2-accent); }
.wv2-outline-row.wv2-current .wv2-outline-item { font-weight: 600; color: var(--wv2-current-fg); }
.wv2-outline-item { flex: 1; min-width: 0; }
/* 번역 (other Wikipedias' pages): shown while the line is hovered or focused */
.wv2-outline-translate {
	flex: none;
	display: none;
	height: 18px;
	margin-right: 6px;
	padding: 0 6px;
	border: 1px solid var(--wv2-border);
	border-radius: var(--wv2-radius);
	background: var(--wv2-input-bg);
	color: var(--wv2-fg);
	font: inherit;
	font-size: 11px;
	cursor: pointer;
}
.wv2-outline-row:hover .wv2-outline-translate, .wv2-outline-row:focus-within .wv2-outline-translate { display: inline-flex; align-items: center; }
.wv2-outline-translate:hover { background: var(--wv2-selection-bg); border-color: var(--wv2-selection-bg); color: var(--wv2-selection-fg); }
.wv2-outline-number { flex: none; margin-right: 6px; color: var(--wv2-fg-muted); font-size: 11px; font-weight: normal; font-variant-numeric: tabular-nums; }
.wv2-outline-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-outline-count { flex: none; margin-left: 6px; color: var(--wv2-fg-muted); font-size: 11px; font-weight: normal; font-variant-numeric: tabular-nums; }
.wv2-outline-sash { position: absolute; top: -3px; left: 0; right: 0; height: 5px; z-index: 1; cursor: ns-resize; }
.wv2-outline-sash:hover, .wv2-outline-sash.wv2-dragging { background: var(--wv2-accent); }
.wv2-outline-sash[hidden] { display: none; }
.wv2-sash { flex: none; width: 4px; margin-left: -2px; margin-right: -2px; z-index: 1; cursor: ew-resize; }
.wv2-sash:hover, .wv2-sash.wv2-dragging { background: var(--wv2-accent); }
.wv2-sash[hidden] { display: none; }

.wv2-editor-group { flex: 1; display: flex; flex-direction: column; min-width: 0; }

/* 최근 바뀜 (64-recent-changes.js): sidebar right of the tabs */
.wv2-changes { border-right: 0; border-left: 1px solid var(--wv2-border); }
.wv2-changes > .wv2-changes-head { padding: 0 6px 0 0; }
.wv2-changes-folded > :is(.wv2-changes-bar, .wv2-changes-list, .wv2-changes-status) { display: none; }
.wv2-changes-folded > .wv2-changes-head .wv2-outline-chevron { transform: none; }
.wv2-changes-folded > .wv2-top { max-height: none; } /* the room of the changes is free */
.wv2-changes-close { margin-left: auto; }
.wv2-changes-close, .wv2-changes-out { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; background: none; color: var(--wv2-fg-muted); cursor: pointer; }
.wv2-changes-close:hover, .wv2-changes-out:hover { background: var(--wv2-hover-bg); color: var(--wv2-fg); }
/* Beside a title: opens the whole list */
.wv2-changes-out { margin-left: 2px; }
.wv2-changes-out .wv2-icon { width: 14px; height: 14px; }
.wv2-changes-out[hidden] { display: none; }
#wv2-root a.wv2-changes-out:not(:hover) { color: var(--wv2-fg-muted); } /* 문서 정보: a link that looks like the buttons */
#wv2-root a.wv2-changes-out:hover { color: var(--wv2-fg); }
.wv2-changes-bar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 26px; padding: 0 12px; font-size: 12px; white-space: nowrap; overflow: hidden; }
.wv2-changes-bar .wv2-check { flex: none; cursor: pointer; }
.wv2-changes-spacer { flex: 1; }
.wv2-changes-pending { flex: none; height: 20px; padding: 0 8px; border: 0; background: var(--wv2-selection-bg); color: var(--wv2-selection-fg); font-size: 11px; cursor: pointer; }
.wv2-changes-pending[hidden], .wv2-changes-status[hidden], .wv2-top-body[hidden] { display: none; }
.wv2-changes-list { flex: 1; min-height: 125px; margin: 4px 0 0; padding: 0; overflow-y: auto; overflow-anchor: none; list-style: none; border-top: 1px solid var(--wv2-border); }
.wv2-change { display: flex; align-items: center; gap: 5px; height: 25px; margin: 0; padding: 0 12px; font-size: 13px; white-space: nowrap; }
.wv2-change:hover, .wv2-top-list li:hover { background: var(--wv2-hover-bg); }
.wv2-change .wv2-sp-flag { flex: none; margin: 0; }
.wv2-change-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.wv2-change-count { flex: none; font-size: 11px; color: var(--wv2-fg-muted); }
.wv2-change-size { flex: none; margin-left: auto; font-size: 11px; }
#wv2-root .wv2-change .wv2-change-time { flex: none; font-size: 11px; font-variant-numeric: tabular-nums; color: var(--wv2-fg-muted); }
#wv2-root .wv2-change a.wv2-change-time { text-decoration: underline; text-decoration-color: var(--wv2-border); text-underline-offset: 2px; }
#wv2-root .wv2-change a.wv2-change-time:hover { color: var(--wv2-link); text-decoration-color: currentColor; }
.wv2-change-fresh { animation: wv2-mark 3s ease-out; }
.wv2-flash > .wv2-sidebar-header { animation: wv2-mark 1.5s ease-out; }
@keyframes wv2-mark { from { background-color: var(--wv2-current-bg); box-shadow: inset 3px 0 0 var(--wv2-accent); } to { background-color: transparent; box-shadow: inset 3px 0 0 transparent; } }
.wv2-changes-status { flex: none; padding: 6px 12px; font-size: 12px; color: var(--wv2-fg-muted); }
/* 많이 본 문서: foldable like 개요. In a low window it gives way first, then 문서 정보, so that some changes stay in view */
.wv2-top { flex: 0 1000 auto; min-height: 33px; display: flex; flex-direction: column; max-height: 45%; border-top: 1px solid var(--wv2-border); }
/* Title line with an icon beside the title: 문서 정보 too */
.wv2-top-head { flex: none; display: flex; align-items: center; cursor: pointer; }
.wv2-top-head > .wv2-outline-header { width: auto; padding-right: 0; white-space: nowrap; }
.wv2-top-head:hover > .wv2-outline-header:not(:disabled) { color: var(--wv2-fg); }
.wv2-top.wv2-collapsed .wv2-outline-chevron { transform: none; }
.wv2-top-body { flex: 1; min-height: 0; overflow-y: auto; }
.wv2-top-list { margin: 0; padding: 0; list-style: none; counter-reset: wv2-top; }
.wv2-top-list li { display: flex; align-items: center; height: 24px; margin: 0; padding: 0 12px; font-size: 13px; counter-increment: wv2-top; }
.wv2-top-list li:not(.wv2-top-empty)::before { content: counter(wv2-top); flex: none; width: 22px; font-size: 11px; font-variant-numeric: tabular-nums; color: var(--wv2-fg-muted); }
.wv2-top-list a { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-top-empty { color: var(--wv2-fg-muted); }
.wv2-top-period { padding: 4px 12px 6px; overflow: hidden; text-overflow: ellipsis; font-size: 11px; text-align: right; white-space: nowrap; color: var(--wv2-fg-muted); }
.wv2-top-period:empty { display: none; }
/* 문서 정보 (64-page-info.js). Fixed height: what is above it keeps its place */
.wv2-pageinfo { flex: 0 1 auto; min-height: 33px; display: flex; flex-direction: column; border-top: 1px solid var(--wv2-border); }
.wv2-pageinfo.wv2-collapsed .wv2-outline-chevron { transform: none; }
.wv2-pageinfo-body { flex: 0 1 190px; min-height: 0; overflow-y: auto; font-size: 12px; }
.wv2-pageinfo-body[hidden] { display: none; }
.wv2-pageinfo-message { padding: 4px 12px; color: var(--wv2-fg-muted); }
.wv2-pageinfo-list { margin: 0; }
.wv2-pageinfo-list > div { display: flex; align-items: center; gap: 8px; height: 22px; padding: 0 12px; white-space: nowrap; }
.wv2-pageinfo-list > div:hover { background: var(--wv2-hover-bg); }
.wv2-pageinfo-list dt { flex: none; width: 76px; margin: 0; font-weight: normal; color: var(--wv2-fg-muted); }
.wv2-pageinfo-list dd { flex: 1; min-width: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.wv2-pageinfo-foot { padding: 4px 12px 0; white-space: nowrap; color: var(--wv2-fg-muted); }
.wv2-pageinfo-foot .wv2-link-button { font-size: 12px; }

/* Tab bar. Its bottom line is an inset shadow, so the active tab (the content's own
   background) covers it: the tab, the bar under it and the content are one plane. */
.wv2-tabstrip {
	flex: none;
	display: flex;
	height: 42px;
	background: var(--wv2-tabbar-bg);
	box-shadow: inset 0 -1px 0 var(--wv2-tabbar-line);
}
.wv2-tabbar {
	flex: 0 1 auto;
	min-width: 0;
	display: flex;
	padding: 6px 0 0 12px;
	overflow-x: auto;
	overflow-y: hidden;
	scrollbar-width: none; /* it would cut the tab off from the content; the wheel scrolls (50-tabs.js) */
}
.wv2-tab-new {
	flex: none;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 28px;
	height: 28px;
	margin: 10px 8px 0 4px;
	padding: 6px;
	border: 0;
	border-radius: var(--wv2-radius);
	background: none;
	color: var(--wv2-tabbar-fg);
	cursor: pointer;
}
.wv2-tab-new:hover { background: var(--wv2-hover-bg); color: var(--wv2-fg); }
.wv2-tab {
	flex: none;
	display: flex;
	align-items: center;
	gap: 6px;
	max-width: 260px;
	position: relative;
	height: 100%;
	padding: 0 8px 0 14px;
	border: 1px solid transparent;
	border-bottom: 0;
	color: var(--wv2-tabbar-fg);
	cursor: pointer;
}
.wv2-tab:not(.wv2-active):hover { color: var(--wv2-fg); }
/* Short line between two inactive tabs */
.wv2-tab:not(.wv2-active)::after { content: ''; position: absolute; top: 10px; right: 0; bottom: 10px; width: 1px; background: var(--wv2-tabbar-line); }
.wv2-tab:has(+ .wv2-tab.wv2-active)::after { display: none; }
.wv2-tab.wv2-active { background: var(--wv2-bg); color: var(--wv2-current-fg); font-weight: 600; border-color: var(--wv2-tabbar-line); box-shadow: inset 0 3px 0 var(--wv2-accent); }
.wv2-tabbar-dragging, .wv2-tabbar-dragging .wv2-tab { cursor: grabbing; }
.wv2-tab.wv2-dragging { opacity: 0.75; }
.wv2-tab-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-tab-badge { flex: none; font-size: 11px; color: var(--wv2-fg-muted); white-space: nowrap; }
.wv2-tab-badge[hidden] { display: none; }
.wv2-tab-close {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 20px;
	height: 20px;
	padding: 2px;
	border: 0;
	border-radius: var(--wv2-radius);
	background: none;
	visibility: hidden;
	cursor: pointer;
}
.wv2-tab:hover .wv2-tab-close, .wv2-tab.wv2-active .wv2-tab-close, .wv2-tab.wv2-dirty .wv2-tab-close { visibility: visible; }
.wv2-tab-close:hover { background: var(--wv2-hover-bg); }
.wv2-tab-close .wv2-icon-dot { display: none; }
.wv2-tab.wv2-dirty .wv2-tab-close .wv2-icon-x { display: none; }
.wv2-tab.wv2-dirty .wv2-tab-close .wv2-icon-dot { display: inline-flex; }
.wv2-tab.wv2-dirty .wv2-tab-close:hover .wv2-icon-x { display: inline-flex; }
.wv2-tab.wv2-dirty .wv2-tab-close:hover .wv2-icon-dot { display: none; }

/* Toolbar under the tabs (right-aligned page actions) */
.wv2-tab-toolbar {
	flex: none;
	display: flex;
	align-items: center;
	gap: 8px;
	height: 32px;
	padding: 0 8px 0 32px; /* in line with the page text */
	background: var(--wv2-bg);
}
.wv2-breadcrumb { flex: 1; min-width: 0; display: flex; align-items: center; overflow: hidden; white-space: nowrap; color: var(--wv2-fg-muted); font-size: 12px; }
/* Breadcrumb: page label, then the headings down to the current one (63-outline.js) */
.wv2-breadcrumb-label { flex: 0 1 auto; min-width: 40px; overflow: hidden; text-overflow: ellipsis; }
.wv2-crumb-sep { width: 14px; height: 14px; opacity: 0.7; }
.wv2-crumb {
	flex: 0 1 auto;
	min-width: 24px;
	max-width: 240px;
	height: 22px;
	padding: 0 4px;
	border: 0;
	border-radius: var(--wv2-radius);
	background: none;
	color: inherit;
	font: inherit;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	cursor: pointer;
}
.wv2-crumb:last-child { color: var(--wv2-fg); }
.wv2-crumb:hover, .wv2-crumb.wv2-open { background: var(--wv2-hover-bg); color: var(--wv2-fg); }
.wv2-crumb-more { flex: none; min-width: 0; display: inline-flex; align-items: center; margin-left: 2px; padding: 0 2px; }
.wv2-crumb-menu { max-width: 420px; max-height: 60vh; overflow-y: auto; }
.wv2-crumb-menu .wv2-menu-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-crumb-menu .wv2-outline-number { margin-right: 6px; }
.wv2-crumb-menu .wv2-crumb-selected .wv2-menu-label { font-weight: 600; }
.wv2-tab-actions { flex: none; display: flex; align-items: center; gap: 2px; }
.wv2-tab-action {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	height: 22px;
	padding: 0 6px;
	border: 0;
	border-radius: var(--wv2-radius);
	background: none;
	color: var(--wv2-fg);
	text-decoration: none !important;
	cursor: pointer;
	font-size: 12px;
}
.wv2-tab-action:not(:disabled):hover { background: var(--wv2-hover-bg); }
.wv2-tab-action[hidden] { display: none; }
#wv2-root a.wv2-tab-action.wv2-tab-action-icon { color: var(--wv2-fg); } /* an icon link looks like the icon buttons beside it */
#wv2-root a.wv2-tab-action.wv2-tab-action-none { color: var(--wv2-fg-muted); } /* 토론 of a page that has none yet */
.wv2-tab-action:disabled { opacity: 0.45; cursor: default; }
.wv2-tab-action.wv2-selected { color: var(--wv2-current-fg); font-weight: 600; box-shadow: inset 0 -2px 0 var(--wv2-accent); }
.wv2-tab-mark[aria-pressed="true"] { color: var(--wv2-accent); } /* ★ and the filled bookmark (55-page-marks.js) */
.wv2-tab-action.wv2-open { background: var(--wv2-hover-bg); } /* ☰ of a page tab while its menu is open */
.wv2-tab-action-primary { background: var(--wv2-selection-bg) !important; color: var(--wv2-selection-fg) !important; }
.wv2-tab-action-primary:not(:disabled):hover { filter: brightness(1.1); }
/* 번역: the main action of other Wikipedias' pages, in its own color so it stands out; 번역 보강 of Korean articles */
.wv2-tab-action.wv2-tab-action-translate {
	height: 24px;
	margin: 0 4px;
	padding: 0 12px 0 9px;
	gap: 5px;
	background: var(--wv2-translate-bg);
	color: var(--wv2-translate-fg);
	font-size: 13px;
	font-weight: 600;
	box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
}
.wv2-tab-action.wv2-tab-action-translate:not(:disabled):hover { background: var(--wv2-translate-bg); filter: brightness(1.12); }
.wv2-tab-action.wv2-tab-action-translate:disabled { box-shadow: none; }
.wv2-tab-modes { display: flex; gap: 4px; padding: 0 4px; }
/* A wide window whose toolbar has no room for all actions: closer together (WV.toolbarMore, 42-narrow.js) */
.wv2-tab-toolbar.wv2-tight { padding-left: 8px; }
.wv2-tight .wv2-tab-action { padding: 0 4px; }
.wv2-tight .wv2-tab-action.wv2-tab-action-translate { margin: 0 2px; padding: 0 8px 0 6px; }
.wv2-tight .wv2-tab-modes { gap: 0; padding: 0; }
.wv2-tight .wv2-tab-langs { padding: 0; }
.wv2-tab-lock { font-size: 12px; color: var(--wv2-fg-muted); white-space: nowrap; }
.wv2-tab-lock[hidden] { display: none; }

.wv2-tab-panels { flex: 1; position: relative; min-height: 0; }
.wv2-tab-panel { position: absolute; inset: 0; overflow: auto; background: var(--wv2-bg); }
.wv2-tab-panels:has(.wv2-tab-panel) > .wv2-empty { display: none; }
.wv2-tab-panel[hidden] { display: none; }
.wv2-tab-panel.wv2-page-panel:not([hidden]) { display: flex; flex-direction: column; overflow: hidden; }
.wv2-empty { height: 100%; display: flex; align-items: center; justify-content: center; color: var(--wv2-fg-muted); }

/* Status bar */
.wv2-statusbar {
	flex: none;
	display: flex;
	align-items: center;
	height: 26px;
	padding: 0 10px;
	border-top: 1px solid var(--wv2-border);
	background: var(--wv2-statusbar-bg);
	color: var(--wv2-statusbar-fg);
	font-size: 12px;
}
.wv2-statusbar-spacer { flex: 1; }
.wv2-status-item {
	display: flex;
	align-items: center;
	gap: 4px;
	height: 100%;
	padding: 0 6px;
	border: 0;
	background: none;
	color: inherit;
	cursor: pointer;
}
.wv2-status-item:hover { background: var(--wv2-hover-bg); }
.wv2-status-item[hidden] { display: none; }
.wv2-status-item .wv2-icon { width: 14px; height: 14px; }
/* AI: one of them is used up */
.wv2-status-item.wv2-status-warning { background: var(--wv2-banner-bg); color: var(--wv2-banner-fg); }
/* What does not fit of the article count is cut: the other items keep their one line */
.wv2-statusbar .wv2-status-item { flex: none; white-space: nowrap; }
.wv2-statusbar .wv2-article-count { flex: 0 1 auto; min-width: 0; overflow: hidden; }
/* 파일 → 기본 설정 (72-preferences.js) */
.wv2-prefs { text-align: left; font-size: 13px; }
.wv2-pref-section + .wv2-pref-section { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--wv2-border); }
.wv2-pref-title { margin: 0 0 8px; font-size: 14px; font-weight: 600; }
.wv2-pref-item { display: grid; grid-template-columns: 96px 1fr; gap: 8px; padding: 6px 0; }
.wv2-pref-label { font-weight: 600; padding-top: 2px; }
.wv2-pref-controls { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.wv2-pref-option { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.wv2-pref-option label { cursor: pointer; }
.wv2-pref-description { flex-basis: 100%; margin: 0; color: var(--wv2-fg-muted); font-size: 12px; }
.wv2-pref-range { display: flex; align-items: center; gap: 8px; }
.wv2-pref-slider { flex: 1; min-width: 0; }
.wv2-pref-value { min-width: 44px; text-align: right; font-variant-numeric: tabular-nums; }
.wv2-pref-warning { margin: 0; color: var(--wv2-fg-muted); font-size: 12px; }
.wv2-pref-foot { margin-top: 16px; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.wv2-pref-reset { padding: 4px 12px; border: 1px solid var(--wv2-border); border-radius: var(--wv2-radius); background: var(--wv2-hover-bg); color: var(--wv2-fg); cursor: pointer; font: inherit; }
.wv2-pref-reset:hover { border-color: var(--wv2-link); }
.wv2-pref-note { margin: 0; color: var(--wv2-fg-muted); font-size: 12px; }
.wv2-dialog-help.wv2-dialog-error { color: var(--wv2-danger, #c0392b); }
.wv2-about-update { margin: 4px 0; color: var(--wv2-fg-muted); font-size: 13px; }
.wv2-status-item.wv2-selected { background: var(--wv2-current-bg); color: var(--wv2-current-fg); }

/* Boxes above the status bar (70-status-popup.js): notifications (71-notifications.js) */
.wv2-notif-popup {
	position: fixed;
	z-index: 30;
	width: min(420px, calc(100vw - 16px));
	max-height: min(70vh, 560px);
	display: flex;
	flex-direction: column;
	background: var(--wv2-menu-bg);
	color: var(--wv2-fg);
	border: 1px solid var(--wv2-border);
	border-radius: var(--wv2-radius);
	box-shadow: var(--wv2-menu-shadow);
	font-size: 13px;
}
.wv2-notif-head, .wv2-notif-foot { flex: none; display: flex; align-items: center; gap: 8px; padding: 8px 12px; }
.wv2-notif-head { justify-content: space-between; border-bottom: 1px solid var(--wv2-border); }
.wv2-notif-foot { border-top: 1px solid var(--wv2-border); padding: 0; }
.wv2-notif-link { border: 0; background: none; padding: 0; color: var(--wv2-link); cursor: pointer; font: inherit; }
.wv2-notif-link:hover { text-decoration: underline; }
.wv2-notif-link[hidden] { display: none; }
.wv2-notif-list { flex: 1; min-height: 0; overflow: auto; }
.wv2-notif-status { padding: 24px 12px; text-align: center; color: var(--wv2-fg-muted); }
.wv2-notif-item { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-bottom: 1px solid var(--wv2-border); }
.wv2-notif-item:last-child { border-bottom: 0; }
.wv2-notif-clickable { cursor: pointer; }
.wv2-notif-item:hover { background: var(--wv2-hover-bg); }
.wv2-notif-unread { background: var(--wv2-badge-low-bg); }
.wv2-notif-icon { flex: none; width: 24px; height: 24px; margin-top: 1px; }
.wv2-notif-main { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.wv2-notif-header { line-height: 1.4; }
.wv2-notif-item:not(.wv2-notif-unread) .wv2-notif-header { color: var(--wv2-fg-muted); }
.wv2-notif-body { margin-top: 2px; color: var(--wv2-fg-muted); font-size: 12px; line-height: 1.4; }
.wv2-notif-meta { margin-top: 4px; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-size: 12px; color: var(--wv2-fg-muted); }
.wv2-notif-secondary { color: var(--wv2-link); }
.wv2-notif-time { margin-left: auto; }
.wv2-notif-dot { flex: none; width: 16px; height: 16px; margin-top: 4px; padding: 0; border: 0; background: none; cursor: pointer; display: flex; align-items: center; justify-content: center; }
.wv2-notif-dot::after { content: ''; width: 8px; height: 8px; border-radius: 50%; border: 1px solid var(--wv2-fg-muted); }
.wv2-notif-dot-unread::after { background: var(--wv2-link); border-color: var(--wv2-link); }
.wv2-notif-foot-button { flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 10px; border: 0; background: none; color: var(--wv2-link); cursor: pointer; font: inherit; text-decoration: none; }
.wv2-notif-foot-button + .wv2-notif-foot-button { border-left: 1px solid var(--wv2-border); }
.wv2-notif-foot-button:hover { background: var(--wv2-hover-bg); }
.wv2-notif-foot-button .wv2-icon { width: 14px; height: 14px; }
/* and numbers (WV.infoPopup) */
.wv2-info-popup { width: min(340px, calc(100vw - 16px)); }
.wv2-info-time { margin-left: auto; color: var(--wv2-fg-muted); font-size: 12px; }
.wv2-info-refresh[aria-busy="true"] .wv2-icon { animation: wv2-spin 0.8s linear infinite; }
.wv2-info-body { flex: 1; min-height: 0; overflow: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
.wv2-info-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.wv2-info-value { font-weight: 600; font-variant-numeric: tabular-nums; }
.wv2-info-value.wv2-info-none { color: var(--wv2-danger, #c0392b); }
.wv2-info-note { margin: 0; color: var(--wv2-fg-muted); font-size: 12px; line-height: 1.4; }
.wv2-info-quota { display: flex; flex-direction: column; gap: 4px; padding-bottom: 8px; border-bottom: 1px solid var(--wv2-border); }
.wv2-info-quota:last-child { padding-bottom: 0; border-bottom: 0; }
.wv2-info-meter { height: 6px; border-radius: 3px; overflow: hidden; background: var(--wv2-border); }
.wv2-info-meter > div { height: 100%; background: var(--wv2-accent); }
.wv2-info-meter.wv2-info-none > div { background: var(--wv2-danger, #c0392b); }
.wv2-info-error { padding: 0 12px 10px; color: var(--wv2-danger, #c0392b); font-size: 12px; }
.wv2-info-error:empty { display: none; }

/* 바로 가기 (70-shortcuts.js): a heading and its links in each row; no line begins with a dot (no-break space) */
.wv2-shortcuts-popup { width: min(600px, calc(100vw - 16px)); }
.wv2-shortcuts-body { flex: 1; min-height: 0; overflow: auto; padding: 4px 12px; }
.wv2-shortcuts-row { display: grid; grid-template-columns: 84px 1fr; gap: 12px; padding: 8px 0; line-height: 1.7; }
.wv2-shortcuts-row + .wv2-shortcuts-row { border-top: 1px solid var(--wv2-border); }
.wv2-shortcuts-row h3 { margin: 0; padding: 0; font: inherit; font-weight: 600; color: var(--wv2-fg); }
.wv2-shortcuts-row :is(ul, li) { display: inline; margin: 0; padding: 0; list-style: none; }
.wv2-shortcuts-item { white-space: nowrap; }
.wv2-shortcuts-row li:not(:last-child)::after { content: ' · '; color: var(--wv2-fg-muted); }
.wv2-shortcuts-row li > ul::before { content: ' ('; }
.wv2-shortcuts-row li > ul::after { content: ')'; }
.wv2-shortcuts-body a { color: var(--wv2-link); text-decoration: none; }
.wv2-shortcuts-body a:hover { text-decoration: underline; }
.wv2-shortcuts-failed { margin: 0; padding: 12px 0; }

/* Shared controls */
.wv2-input {
	height: 24px;
	border: 1px solid var(--wv2-border);
	border-radius: var(--wv2-radius);
	background: var(--wv2-input-bg);
	color: var(--wv2-fg);
	font: inherit;
	padding: 0 6px;
	min-width: 0;
}
.wv2-input:focus { outline: 1px solid var(--wv2-accent); outline-offset: -1px; }
.wv2-button, .wv2-icon-button {
	white-space: nowrap;
	height: 24px;
	padding: 0 8px;
	border: 1px solid var(--wv2-border);
	border-radius: var(--wv2-radius);
	background: var(--wv2-input-bg);
	cursor: pointer;
}
.wv2-icon-button { width: 24px; padding: 0; }
.wv2-button:disabled, .wv2-icon-button:disabled { opacity: 0.45; cursor: default; }
.wv2-button:not(:disabled):hover, .wv2-icon-button:not(:disabled):hover { background: var(--wv2-hover-bg); }
#wv2-root .wv2-link-button { padding: 0; border: 0; background: none; color: var(--wv2-link); cursor: pointer; }
.wv2-link-button:hover { text-decoration: underline; }
.wv2-check { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.wv2-seg { display: flex; border-bottom: 1px solid var(--wv2-border); }
.wv2-seg-button { flex: 1; height: 28px; padding: 0; border: 0; background: none; color: var(--wv2-fg-muted); cursor: pointer; }
.wv2-seg-button:not(:disabled):hover { color: var(--wv2-fg); }
.wv2-seg-button.wv2-selected, .wv2-seg-button.wv2-selected:not(:disabled):hover { color: var(--wv2-current-fg); font-weight: 600; box-shadow: inset 0 -2px 0 var(--wv2-accent); }
.wv2-seg-button:disabled { opacity: 0.45; cursor: not-allowed; }

/* Explorer */
.wv2-explorer .wv2-input { height: 28px; padding: 0 8px; }
.wv2-explorer { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 0 12px 8px 16px; }
.wv2-explorer-row { display: flex; align-items: center; gap: 8px; }
.wv2-explorer-row select { flex: 1 1 0; }
.wv2-explorer-shortcuts { color: var(--wv2-fg-muted); font-size: 12px; }
.wv2-explorer-shortcuts:empty { display: none; }
.wv2-explorer-pathbar { gap: 6px; }
.wv2-explorer-path { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
/* Wiki folders: 사용자 / 이름 / 연습장; the folder shown gives way last */
.wv2-explorer-crumbs { display: flex; align-items: baseline; min-width: 0; }
.wv2-explorer-crumbs > * { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-explorer-crumbs > .wv2-explorer-crumb-current { flex-shrink: 0.2; }
.wv2-explorer-crumbs > .wv2-explorer-crumb-sep { flex: none; padding: 0 4px; font-weight: normal; color: var(--wv2-fg-muted); }
.wv2-explorer-search[hidden] { display: none; }
.wv2-explorer-list {
	flex: 1;
	min-height: 0;
	overflow-y: auto;
	margin: 0 -12px 0 -16px;
	outline: none;
}
.wv2-explorer-list:focus-visible { box-shadow: inset 0 0 0 1px var(--wv2-accent); }
.wv2-explorer-item {
	display: flex;
	align-items: center;
	gap: 8px;
	height: 26px;
	padding: 0 12px 0 16px;
	cursor: pointer;
	white-space: nowrap;
}
.wv2-explorer-item:hover { background: var(--wv2-hover-bg); }
.wv2-explorer-item > .wv2-icon:first-child { opacity: 0.65; }
.wv2-explorer-item.wv2-selected { background: var(--wv2-current-bg); color: var(--wv2-current-fg); font-weight: 600; box-shadow: inset 3px 0 0 var(--wv2-accent); }
.wv2-explorer-item.wv2-redirect:not(.wv2-selected) { color: var(--wv2-fg-muted); }
.wv2-explorer-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.wv2-explorer-tag { flex: none; }
/* Found through a redirect (first, above the separator): title, then "X에서 넘어옴" */
.wv2-explorer-item.wv2-via-redirect { height: 36px; }
.wv2-explorer-label2 { display: flex; flex-direction: column; line-height: 1.25; }
.wv2-explorer-name, .wv2-explorer-from { overflow: hidden; text-overflow: ellipsis; }
.wv2-explorer-from { font-size: 11px; color: var(--wv2-fg-muted); }
.wv2-explorer-item.wv2-selected .wv2-explorer-from { color: inherit; opacity: 0.85; }
.wv2-explorer-sep { height: 1px; margin: 4px 8px; background: var(--wv2-border); }
/* "X 문서 만들기" (no page/file has the searched name yet) */
.wv2-explorer-item.wv2-explorer-create:not(.wv2-selected) { color: var(--wv2-link); }
.wv2-explorer-item.wv2-explorer-create.wv2-disabled { opacity: 0.6; }
/* Right side of a wiki page: kowiki has it (ko, struck through when not), other languages */
.wv2-explorer-meta { flex: none; display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--wv2-fg-muted); font-style: normal; }
.wv2-explorer-meta:empty { display: none; }
.wv2-explorer-langs { display: inline-flex; align-items: center; gap: 2px; min-width: 30px; justify-content: flex-end; font-variant-numeric: tabular-nums; }
.wv2-explorer-langs .wv2-icon { width: 12px; height: 12px; }
.wv2-explorer-langs.wv2-zero { opacity: 0.6; }
button.wv2-explorer-langs { border: 0; background: none; padding: 0 2px; border-radius: var(--wv2-radius); color: inherit; font: inherit; cursor: pointer; }
button.wv2-explorer-langs:hover, button.wv2-explorer-langs.wv2-open { background: var(--wv2-hover-bg); color: var(--wv2-link); }
/* 🌐 → other languages of a page (WV.langLinks, 65-explorer.js) */
.wv2-lang-menu { width: 340px; max-width: calc(100vw - 16px); max-height: min(60vh, 480px); display: flex; flex-direction: column; z-index: 30; }
.wv2-lang-head { flex: none; display: flex; align-items: center; gap: 4px; padding: 4px 12px 6px; font-size: 12px; font-weight: 600; color: var(--wv2-fg-muted); }
.wv2-lang-edit { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: var(--wv2-radius); background: none; color: inherit; cursor: pointer; }
.wv2-lang-edit .wv2-icon { width: 14px; height: 14px; }
.wv2-lang-edit:hover, .wv2-lang-edit:focus-visible { background: var(--wv2-hover-bg); color: var(--wv2-link); }
.wv2-lang-filter { flex: none; margin: 0 8px 6px; width: auto; }
.wv2-lang-filter[hidden] { display: none; }
.wv2-lang-list { flex: 1; min-height: 0; overflow-y: auto; }
.wv2-lang-status { padding: 8px 12px; color: var(--wv2-fg-muted); }
.wv2-lang-entry { gap: 8px; padding-left: 10px; }
.wv2-lang-name { flex: none; min-width: 72px; }
.wv2-lang-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wv2-fg-muted); }
.wv2-lang-code { flex: none; font-size: 11px; color: var(--wv2-fg-muted); font-variant-numeric: tabular-nums; }
.wv2-menu-entry:hover .wv2-lang-title, .wv2-menu-entry:focus-visible .wv2-lang-title,
.wv2-menu-entry:hover .wv2-lang-code, .wv2-menu-entry:focus-visible .wv2-lang-code { color: inherit; }
/* 가리키는 문서 (WV.linksHere, 56-links-here.js): the same popup, wider and always as high */
.wv2-links-popup { width: 460px; height: min(60vh, 480px); }
.wv2-links-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-links-views { flex: none; }
.wv2-links-views .wv2-seg-button { flex: 1 1 auto; padding: 0 6px; white-space: nowrap; }
.wv2-links-count { font-size: 11px; font-weight: normal; font-variant-numeric: tabular-nums; }
.wv2-links-list { padding: 4px 0; }
#wv2-root a.wv2-links-row { box-sizing: border-box; gap: 8px; padding-left: 10px; color: var(--wv2-fg); text-decoration: none; cursor: pointer; }
#wv2-root a.wv2-links-row:hover, #wv2-root a.wv2-links-row:focus-visible { color: var(--wv2-selection-fg); }
.wv2-links-name { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-links-note { flex: 1 1 0; min-width: 60px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--wv2-fg-muted); }
.wv2-links-row:hover .wv2-links-note, .wv2-links-row:focus-visible .wv2-links-note { color: inherit; }
.wv2-links-foot { flex: none; display: flex; align-items: center; gap: 10px; padding: 6px 8px 2px; border-top: 1px solid var(--wv2-border); font-size: 12px; }
.wv2-links-foot .wv2-link-button { font-size: 12px; white-space: nowrap; }
.wv2-links-status { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; color: var(--wv2-fg-muted); }
/* 🌐 0 → 인터위키 연결 (WV.interwiki, 69-interwiki.js): the same popup, in two steps */
.wv2-interwiki-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.wv2-interwiki-chosen { flex: none; margin-bottom: 6px; }
.wv2-interwiki-chosen .wv2-lang-name { font-weight: 600; }
.wv2-interwiki-back { flex: none; width: 12px; color: var(--wv2-fg-muted); }
.wv2-menu-entry:hover .wv2-interwiki-back, .wv2-menu-entry:focus-visible .wv2-interwiki-back { color: inherit; }
.wv2-interwiki-page .wv2-interwiki-name { flex: none; max-width: 60%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-interwiki-foot { flex: none; display: flex; align-items: flex-start; justify-content: flex-end; gap: 8px; padding: 6px 8px 2px; border-top: 1px solid var(--wv2-border); margin-top: 4px; }
.wv2-interwiki-message { flex: 1; min-width: 0; align-self: center; font-size: 12px; color: var(--wv2-fg-muted); white-space: pre-line; }
.wv2-interwiki-message[hidden] { display: none; }
.wv2-interwiki-error { color: var(--wv2-danger, #c0392b); }
.wv2-explorer-ko {
	padding: 0 3px;
	border: 1px solid currentColor;
	border-radius: var(--wv2-radius);
	background: none;
	color: var(--wv2-link);
	font: inherit;
	font-size: 10px;
	line-height: 13px;
	cursor: pointer;
}
.wv2-explorer-ko.wv2-missing { color: var(--wv2-danger, #c0392b); text-decoration: line-through; cursor: default; opacity: 0.85; }
.wv2-tab-langs { padding: 0 4px; }
/* Translation priority (65-explorer.js priorityPart): bars in the badge colour */
.wv2-priority { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; }
.wv2-priority .wv2-icon { width: 13px; height: 13px; }
.wv2-priority.wv2-badge-high, .wv2-priority.wv2-badge-mid, .wv2-priority.wv2-badge-low { background: none; }
.wv2-priority.wv2-badge-high { color: var(--wv2-badge-high-fg); }
.wv2-priority.wv2-badge-mid { color: var(--wv2-badge-mid-fg); }
.wv2-priority.wv2-badge-low { color: var(--wv2-badge-low-fg); }
.wv2-explorer-item.wv2-selected .wv2-priority { color: inherit; }
/* 링크 중요도 (55-link-priority.js): the same bars behind the links of a page; not copied with the text */
.wv2-link-mark { display: inline-flex; width: 11px; height: 11px; margin-left: 2px; vertical-align: baseline; -webkit-user-select: none; user-select: none; }
.wv2-link-mark .wv2-icon { width: 11px; height: 11px; }
.wv2-link-mark-section { color: var(--wv2-fg-muted); }
.wv2-link-priority-button.wv2-busy { animation: wv2-pulse 1.8s ease-in-out infinite; }
.wv2-explorer-item.wv2-selected .wv2-explorer-meta, .wv2-explorer-item.wv2-selected .wv2-explorer-ko { color: inherit; }
.wv2-explorer-status { padding: 8px 16px; color: var(--wv2-fg-muted); white-space: normal; }
.wv2-explorer-pager { display: flex; align-items: center; gap: 6px; }
.wv2-explorer-pager[hidden] { display: none; }
.wv2-explorer-page { flex: 1; text-align: center; color: var(--wv2-fg-muted); white-space: nowrap; }
.wv2-explorer-row[hidden], .wv2-explorer-shortcuts[hidden], .wv2-explorer-filebar[hidden] { display: none; }
.wv2-explorer-filebar { display: flex; flex-direction: column; gap: 2px; font-size: 12px; }
.wv2-explorer-spaceinfo { color: var(--wv2-fg-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-explorer-item.wv2-other:not(.wv2-selected) { color: var(--wv2-fg-muted); }
/* A page with subpages: into its folder, up to the edge of the row */
.wv2-explorer-enter {
	flex: none;
	align-self: stretch;
	display: inline-flex;
	align-items: center;
	margin-right: -12px;
	padding: 0 6px 0 8px;
	border: 0;
	border-left: 1px solid var(--wv2-border);
	background: none;
	color: var(--wv2-link);
	cursor: pointer;
}
.wv2-explorer-enter:hover, .wv2-explorer-enter:focus-visible { background: var(--wv2-selection-bg); color: var(--wv2-selection-fg); }
.wv2-explorer-enter .wv2-icon + .wv2-icon { width: 12px; height: 12px; }
.wv2-explorer-item.wv2-self .wv2-explorer-label { font-weight: 600; }
.wv2-explorer-gate { padding: 8px 16px; white-space: normal; }
.wv2-explorer-gate p { margin: 0 0 8px; color: var(--wv2-fg-muted); line-height: 1.5; }
.wv2-explorer-gate-actions { display: flex; flex-wrap: wrap; gap: 6px; }
#wv2-root .wv2-button-primary { background: var(--wv2-selection-bg); border-color: var(--wv2-selection-bg); color: var(--wv2-selection-fg); }
#wv2-root .wv2-button-primary:not(:disabled):hover { background: var(--wv2-selection-bg); filter: brightness(1.1); }
.wv2-dialog-help { color: #54595d; font-size: 0.9em; }

/* Loading indicators (WV.loading, 10-util.js): hidden for the first 300 ms, slow, calm */
.wv2-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@keyframes wv2-appear { from { opacity: 0; } to { opacity: 1; } }
@keyframes wv2-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
@keyframes wv2-spin { to { transform: rotate(360deg); } }
@keyframes wv2-slide { from { left: -30%; } to { left: 100%; } }
.wv2-skeleton { padding: 4px 0; max-width: 960px; animation: wv2-appear 0.2s ease-out 0.3s both; }
.wv2-skeleton-line { height: 12px; margin: 0 0 10px; border-radius: 2px; background: color-mix(in srgb, var(--wv2-fg) 12%, transparent); animation: wv2-pulse 1.8s ease-in-out infinite; }
.wv2-skeleton-gap { height: 16px; }
.wv2-loadbar { display: block; position: relative; height: 2px; overflow: hidden; animation: wv2-appear 0.2s ease-out 0.3s both; }
.wv2-loadbar-inline { display: inline-block; width: 80px; vertical-align: middle; }
.wv2-loadbar-run { position: absolute; top: 0; left: -30%; width: 30%; height: 100%; background: var(--wv2-accent); animation: wv2-slide 1.6s ease-in-out infinite; }
.wv2-fade-in { animation: wv2-appear 0.2s ease-out; }
@media (prefers-reduced-motion: reduce) {
	.wv2-skeleton-line { animation: none; }
	.wv2-loadbar-run { animation: none; left: 0; width: 100%; opacity: 0.5; }
	.wv2-fade-in { animation: none; }
	.wv2-link-priority-button.wv2-busy { animation: none; opacity: 0.5; }
	.wv2-info-refresh[aria-busy="true"] .wv2-icon { animation: none; opacity: 0.4; }
}

/* Read-only wiki pages and the preview tab */
.wv2-wiki-page { padding: 16px 32px 48px; }
.wv2-wiki-status { padding: 24px 0; color: var(--wv2-fg-muted); }
/* The table of contents is in the sidebar's 개요 instead (action=parse also gets disabletoc) */
.wv2-wiki-html #toc, .wv2-wiki-html .toc, .wv2-wiki-html .mw-toc, .wv2-wiki-html meta[property="mw:PageProp/toc"] { display: none !important; }
.wv2-wiki-html { max-width: 960px; font-size: 14px; line-height: 1.6; color: var(--color-base, var(--wv2-fg)); }
/* Dark mode of templates: Wikipedia's rules that need <body> classes, on the wrapper instead */
${WV.wikiNightCss('night')}
@media screen and (prefers-color-scheme: dark) {
${WV.wikiNightCss('os')}
}
/* kowiki's heading font (MediaWiki:Gadget-SectionFont.css, on for everyone). Its rules
   are mostly for #content, and #wv2-root is outside it: only the spans in displaytitle
   match there, so the same font is set here, for the placeholder's title too */
.wv2-wiki-html :is(h1, h2, h3, h4, h5, h6, blockquote, .mw-headline) { font-family: sans-serif !important; }
.wv2-wiki-html .wv2-wiki-title { margin: 0 0 12px; font-size: 1.8em; font-weight: normal; border-bottom: 1px solid var(--wv2-border); }
/* Title line of a page: title, copy icon right after it (52-wiki-html.js; the ☰ is in the tab toolbar) */
.wv2-wiki-titlebar { display: flex; align-items: center; gap: 4px; margin: 0 0 12px; border-bottom: 1px solid var(--wv2-border); }
.wv2-wiki-titlebar .wv2-wiki-title { flex: 0 1 auto; min-width: 0; margin: 0; border-bottom: 0; overflow-wrap: anywhere; }
.wv2-wiki-titlebar .wv2-icon-button { flex: none; display: inline-flex; align-items: center; justify-content: center; border-color: transparent; background: none; color: var(--wv2-fg-muted); }
.wv2-wiki-titlebar .wv2-icon-button:not(:disabled):hover { background: var(--wv2-hover-bg); color: var(--wv2-fg); }
/* The 도입부 box beside the title: its name, ✎ and 번역 (other Wikipedias' pages) */
.wv2-lead-box {
	box-sizing: border-box;
	flex: none;
	display: inline-flex;
	align-items: stretch;
	height: 24px;
	margin-left: 4px;
	border: 1px solid var(--wv2-border);
	border-radius: var(--wv2-radius);
	background: var(--wv2-input-bg);
	font-size: 12px;
	white-space: nowrap;
	overflow: hidden;
}
.wv2-lead-label { display: inline-flex; align-items: center; padding: 0 6px 0 8px; color: var(--wv2-fg-muted); }
.wv2-lead-icon {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 26px;
	padding: 0;
	border: 0;
	background: none;
	color: var(--wv2-fg-muted);
	cursor: pointer;
}
.wv2-lead-icon .wv2-icon { display: inline-flex; width: 14px; height: 14px; }
.wv2-lead-icon .wv2-icon svg { width: 100%; height: 100%; }
.wv2-lead-icon:hover, .wv2-lead-icon:focus-visible { background: var(--wv2-hover-bg); color: var(--wv2-fg); }
.wv2-lead-translate, .wv2-lead-translate:hover, .wv2-lead-translate:focus-visible { color: var(--wv2-translate-bg); }
/* 짧은 설명 under the title line (52-short-desc.js) */
.wv2-shortdesc { min-height: 24px; margin: -6px 0 12px; font-size: 13px; line-height: 1.5; color: var(--wv2-fg-muted); }
.wv2-shortdesc[hidden] { display: none; }
.wv2-shortdesc-line { display: flex; align-items: center; gap: 4px; min-height: 24px; }
.wv2-shortdesc-text { min-width: 0; overflow-wrap: anywhere; }
.wv2-shortdesc-source { flex: none; margin-left: 4px; padding: 0 5px; border: 1px solid var(--wv2-border); font-size: 11px; }
.wv2-shortdesc .wv2-button, .wv2-shortdesc .wv2-icon-button, .wv2-shortdesc-input { box-sizing: border-box; flex: none; }
.wv2-shortdesc-edit { display: inline-flex; align-items: center; justify-content: center; border-color: transparent; background: none; color: var(--wv2-fg-muted); }
.wv2-shortdesc-edit:not(:disabled):hover { background: var(--wv2-hover-bg); color: var(--wv2-fg); }
.wv2-shortdesc-locked { opacity: 0.45; }
.wv2-shortdesc .wv2-shortdesc-input { flex: 0 1 480px; }
.wv2-shortdesc-count { flex: none; min-width: 24px; text-align: right; font-size: 12px; font-variant-numeric: tabular-nums; }
.wv2-shortdesc-long { color: var(--wv2-banner-fg); font-weight: 600; }
.wv2-shortdesc-foot { display: flex; flex-wrap: wrap; column-gap: 10px; min-height: 18px; margin-top: 2px; font-size: 12px; }
.wv2-shortdesc-note { min-width: 80px; white-space: pre-line; }
#wv2-root .wv2-shortdesc-langs { align-self: flex-start; font-size: 12px; }
#wv2-root .wv2-shortdesc-langs:disabled { color: var(--wv2-fg-muted); opacity: 0.6; cursor: default; text-decoration: none; }
.wv2-shortdesc-too-long, .wv2-shortdesc-error { color: var(--wv2-danger); }
/* File pages (52-file-media.js): the file above the text, like the wiki's ImagePage */
.wv2-file-media { margin: 0 0 1em; }
.wv2-file-media .fullImageLink { margin: 0 0 0.5em; }
.wv2-file-media img, .wv2-file-media video { max-width: 100%; height: auto; }
.wv2-file-media audio { width: min(100%, 400px); }
/* Transparent parts show as a checkerboard on hover, as on the wiki */
.wv2-file-media .wv2-file-link img:hover { background: repeating-conic-gradient(#c8ccd1 0 25%, #fff 0 50%) 0 0 / 16px 16px; }
.wv2-file-media .mw-filepage-resolutioninfo, .wv2-file-media .fileInfo { color: var(--color-subtle, var(--wv2-fg-muted)); font-size: 0.94em; }
.wv2-file-media.wv2-file-missing { color: var(--wv2-fg-muted); }
.wv2-file-shared { clear: both; margin-top: 1em; }
.wv2-file-shared-notice { display: flex; align-items: center; gap: 12px; margin: 0 0 1em; padding: 6px 12px; border: 1px solid var(--border-color-base, var(--wv2-border)); background: var(--background-color-neutral-subtle, transparent); }
.wv2-file-shared-notice img { flex: none; }
/* Where a global user page comes from (52-global-user.js) */
.wv2-global-user-note { margin: 0 0 1em; padding: 6px 12px; border: 1px solid var(--border-color-base, var(--wv2-border)); background: var(--background-color-neutral-subtle, transparent); font-size: 13px; }
/* Members of a category page (52-category-list.js), laid out like the wiki's CategoryViewer */
.wv2-category-list { margin-top: 16px; clear: both; }
.wv2-category-list .wv2-category-status { color: var(--wv2-fg-muted); }
.wv2-category-section h2 { margin: 1em 0 0.25em; font-size: 1.5em; font-weight: normal; border-bottom: 1px solid var(--wv2-border); }
.wv2-category-section > p { margin: 0.4em 0; }
.wv2-category-loading { opacity: 0.5; pointer-events: none; }
.wv2-category-nav { margin: 0.4em 0; }
.wv2-category-navlink { padding: 0; border: 0; background: none; color: var(--color-progressive, var(--wv2-link)); font: inherit; cursor: pointer; }
.wv2-category-navlink:hover { text-decoration: underline; }
.wv2-category-columns { column-width: 24em; column-gap: 1.5em; }
.wv2-category-group { break-inside: avoid-column; }
.wv2-category-group h3 { margin: 0.4em 0 0; padding: 0; font-size: 1em; font-weight: bold; border: 0; }
.wv2-category-group ul { margin: 0.2em 0 0.6em 1.6em; padding: 0; list-style: square; }
.wv2-category-group li { margin: 0 0 0.1em; break-inside: avoid; }
.wv2-category-group li.wv2-cattree-item { list-style: none; margin-left: -1.2em; }
.wv2-cattree-children ul { margin: 0 0 0 1.4em; padding: 0; }
.wv2-cattree-children .wv2-category-status { margin-left: 1.4em; }
.wv2-cattree-toggle { display: inline-block; width: 1.1em; padding: 0; border: 0; background: none; color: var(--color-progressive, var(--wv2-link)); font: inherit; text-align: center; cursor: pointer; }
.wv2-cattree-leaf { color: var(--wv2-fg-muted); cursor: default; }
.wv2-cattree-count { color: var(--wv2-fg-muted); font-size: 0.9em; }
.wv2-category-gallery { display: flex; flex-wrap: wrap; gap: 8px; margin: 0.5em 0; }
.wv2-category-file { width: 150px; font-size: 0.85em; text-align: center; }
.wv2-category-thumb { display: flex; align-items: center; justify-content: center; height: 150px; border: 1px solid var(--wv2-border); background: var(--wv2-sidebar-bg); overflow: hidden; }
.wv2-category-thumb img { max-width: 120px; max-height: 120px; }
.wv2-category-nothumb { padding: 4px; word-break: break-all; }
.wv2-category-filename { margin-top: 2px; word-break: break-all; }

/* Wiki page tab: read / source / visual surfaces */
.wv2-page-surface { flex: 1; min-height: 0; }
.wv2-page-surface[hidden] { display: none !important; }
.wv2-page-panel .wv2-wiki-page.wv2-page-surface { overflow: auto; }
.wv2-page-banner {
	flex: none;
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 6px 12px;
	background: var(--wv2-banner-bg);
	color: var(--wv2-banner-fg);
	border-bottom: 1px solid var(--wv2-border);
}
.wv2-page-banner > span { flex: 1; }
/* What to do next, after something was finished on the page (61-next-card.js) */
.wv2-next-card { flex-wrap: wrap; padding: 10px 12px; background: var(--wv2-current-bg); color: var(--wv2-fg); }
.wv2-next-card > span { flex: 1 1 260px; min-width: 0; word-break: keep-all; overflow-wrap: anywhere; }
.wv2-next-text { margin-top: 2px; font-size: 14px; }
.wv2-next-small { color: var(--wv2-fg-muted); font-size: 12px; }
.wv2-next-picture { flex: none; width: 64px; height: 48px; object-fit: cover; }
/* "X에서 넘어왔습니다" (a followed redirect) */
.wv2-redirect-note a { color: inherit; font-weight: 600; text-decoration: underline; }
.wv2-catbar {
	flex: none;
	display: flex;
	align-items: flex-start;
	gap: 6px;
	padding: 3px 6px 5px 32px;
	border-bottom: 1px solid var(--wv2-border);
	background: var(--wv2-bg);
	font-size: 12px;
}
.wv2-catbar[hidden] { display: none; }
.wv2-catbar-label { flex: none; line-height: 20px; color: var(--wv2-fg-muted); }
.wv2-catbar-list { flex: 1; min-width: 0; display: flex; gap: 4px; flex-wrap: nowrap; overflow: hidden; }
.wv2-catbar-expanded .wv2-catbar-list { flex-wrap: wrap; }
.wv2-catbar-break { display: none; }
.wv2-catbar:not(.wv2-catbar-expanded) .wv2-catbar-hidden { display: none; }
.wv2-catbar-expanded .wv2-catbar-break { display: block; flex-basis: 100%; height: 0; }
.wv2-catbar-item {
	flex: none;
	line-height: 18px;
	padding: 0 7px;
	border: 1px solid var(--wv2-border);
	border-radius: 10px;
	background: var(--wv2-hover-bg);
	color: var(--wv2-link);
	text-decoration: none;
	white-space: nowrap;
}
.wv2-catbar-item:hover { text-decoration: underline; }
/* beats "#wv2-root a:not(...)" (link color) */
#wv2-root .wv2-catbar a.wv2-catbar-item.wv2-catbar-hidden {
	background: transparent;
	border-style: dashed;
	border-color: var(--wv2-fg-muted);
	color: var(--wv2-fg-muted);
}
.wv2-catbar-toggle { flex: none; width: 20px; height: 20px; font-size: 10px; }
.wv2-catbar-toggle[hidden] { display: none; }
.wv2-catbar-none { line-height: 20px; color: var(--wv2-fg-muted); }
.wv2-catbar-expanded .wv2-catbar-hidden ~ .wv2-catbar-none { display: none; }
.wv2-catbar-edit { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-color: transparent; background: none; color: var(--wv2-fg-muted); }
.wv2-catbar-edit:not(:disabled):hover { color: var(--wv2-fg); }
.wv2-catbar-edit[hidden] { display: none; }
.wv2-catbar-edit .wv2-icon { width: 14px; height: 14px; }
/* The ✎ of the bar: chips to change, take out, put in (52-category-edit.js) */
.wv2-catbar-editing > :is(.wv2-catbar-list, .wv2-catbar-edit, .wv2-catbar-toggle) { display: none; }
.wv2-catbar-editing > .wv2-catbar-label { line-height: 24px; }
.wv2-catedit { flex: 1; min-width: 0; }
.wv2-catedit-list { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.wv2-catedit-list .wv2-catbar-break { display: block; flex-basis: 100%; height: 0; }
.wv2-catedit-chip { display: inline-flex; align-items: center; max-width: 100%; min-height: 24px; border: 1px solid var(--wv2-border); background: var(--wv2-hover-bg); }
.wv2-catedit-name { min-width: 0; padding: 0 2px 0 7px; border: 0; background: none; line-height: 18px; text-align: left; overflow-wrap: anywhere; }
button.wv2-catedit-name { cursor: pointer; }
button.wv2-catedit-name:hover { text-decoration: underline; }
.wv2-catedit-key { color: var(--wv2-fg-muted); }
.wv2-catedit-x { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 22px; padding: 0; border: 0; background: none; color: var(--wv2-fg-muted); cursor: pointer; }
.wv2-catedit-x:hover { background: var(--wv2-hover-bg); color: var(--wv2-fg); }
.wv2-catedit-x .wv2-icon { width: 12px; height: 12px; }
.wv2-catedit-changed { border-color: var(--wv2-accent); background: var(--wv2-current-bg); color: var(--wv2-current-fg); }
.wv2-catedit-removed { background: none; border-style: dashed; color: var(--wv2-fg-muted); }
.wv2-catedit-removed .wv2-catedit-name { text-decoration: line-through; }
.wv2-catedit-missing .wv2-catedit-name { color: var(--wv2-danger); }
.wv2-catedit-locked { padding: 0 7px; border-style: dashed; background: none; color: var(--wv2-fg-muted); cursor: default; }
.wv2-catedit-add { font-size: 12px; }
.wv2-catedit-field { position: relative; display: inline-flex; flex: 0 1 460px; gap: 2px; min-width: 0; }
.wv2-catedit-input { flex: 1; }
.wv2-catedit-field .wv2-icon-button { flex: none; display: inline-flex; align-items: center; justify-content: center; }
.wv2-catedit-field .wv2-icon { width: 14px; height: 14px; }
.wv2-catedit-dropdown {
	position: absolute;
	top: calc(100% + 2px);
	left: 0;
	right: 0;
	max-height: 260px;
	overflow-y: auto;
	margin: 0;
	padding: 4px 0;
	list-style: none;
	background: var(--wv2-menu-bg);
	border: 1px solid var(--wv2-border);
	box-shadow: var(--wv2-menu-shadow);
	z-index: 50; /* over the editors under the bar */
}
.wv2-catedit-dropdown[hidden] { display: none; }
.wv2-catedit-dropdown li { margin: 0; padding: 4px 10px; }
.wv2-catedit-head { color: var(--wv2-fg-muted); }
.wv2-catedit-option { cursor: pointer; }
.wv2-catedit-option:hover { background: var(--wv2-hover-bg); }
.wv2-catedit-option.wv2-selected { background: var(--wv2-selection-bg); color: var(--wv2-selection-fg); }
.wv2-catedit-from { color: var(--wv2-fg-muted); }
.wv2-catedit-option.wv2-selected .wv2-catedit-from { color: inherit; opacity: 0.85; }
.wv2-catedit-foot { display: flex; align-items: center; gap: 6px; margin: 6px 0 2px; }
.wv2-catedit-foot .wv2-button { flex: none; font-size: 12px; }
.wv2-catedit-note { flex: 1; min-width: 0; color: var(--wv2-fg-muted); overflow-wrap: anywhere; }
.wv2-catedit-error { color: var(--wv2-danger); }
.wv2-page-banner[hidden] { display: none; }
.wv2-source-split { display: flex; }
.wv2-source-pane { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.wv2-source-preview { flex: 1; min-width: 0; overflow: auto; border-left: 1px solid var(--wv2-border); }
.wv2-source-preview[hidden] { display: none; }
.wv2-source-editor { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.wv2-source-editor .ext-codemirror-wrapper { flex: 1; min-height: 0; display: flex; flex-direction: column; }
/* The wiki's WikiEditor toolbar above the text: the text area fills the rest */
.wv2-source-editor .wikiEditor-ui { flex: 1; min-height: 0; display: flex; flex-direction: column; margin: 0; border: 0; border-bottom: 1px solid var(--wv2-border); }
.wv2-source-editor .wikiEditor-ui-view,
.wv2-source-editor .wikiEditor-ui-left,
.wv2-source-editor .wikiEditor-ui-bottom,
.wv2-source-editor .wikiEditor-ui-text { flex: 1; min-height: 0; display: flex; flex-direction: column; float: none; width: 100%; }
.wv2-source-editor .wikiEditor-ui-top { flex: none; }
.wv2-source-editor .wikiEditor-ui-clear { display: none; }
.wv2-source-editor .cm-editor { flex: 1; min-height: 0; height: 100% !important; }
.wv2-source-editor .cm-scroller { overflow: auto; }
.wv2-wrap .cm-content { white-space: pre-wrap !important; word-break: break-word; overflow-wrap: anywhere; flex-shrink: 1 !important; }
.wv2-nowrap .cm-content { white-space: pre !important; word-break: normal; overflow-wrap: normal; }
.wv2-source-textarea {
	flex: 1;
	width: 100%;
	min-height: 0;
	margin: 0;
	padding: 8px 12px;
	border: 0;
	resize: none;
	outline: none;
	background: var(--wv2-bg);
	color: var(--wv2-fg);
	font-family: Menlo, Consolas, "D2Coding", monospace;
	font-size: 13px;
	line-height: 1.5;
}
.wv2-nowrap .wv2-source-textarea { white-space: pre; overflow-wrap: normal; overflow-x: auto; }
/* Edit notices (54-edit-notices.js): ⚠ in the toolbar, and its box */
.wv2-edit-notices-button {
	float: left;
	width: 32px;
	height: 32px;
	padding: 6px;
	border: 0;
	background: none;
	color: var(--color-base, var(--wv2-fg));
	cursor: pointer;
}
.wikiEditor-ui-toolbar > .wv2-edit-notices-button { float: right; }
.wv2-edit-notices-button:hover { background: var(--wv2-hover-bg); }
.wv2-edit-notices-button.wv2-selected { background: var(--wv2-current-bg); color: var(--wv2-current-fg); }
.wv2-edit-notices-button .wv2-icon, .wv2-edit-notices-button svg { display: block; width: 20px; height: 20px; }
.wv2-source-tools { flex: none; display: flex; justify-content: flex-end; border-bottom: 1px solid var(--wv2-border); }
.wv2-source-tools:empty { display: none; }
.wv2-edit-notices { flex: 1; min-height: 0; overflow: auto; padding: 8px 12px 12px; font-size: 13px; overflow-wrap: anywhere; }
.wv2-edit-notice + .wv2-edit-notice { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--wv2-border); }
/* (the visual editor leaves these out too: the box is narrow) */
.wv2-edit-notice :is(.editnotice-redlink, .mbox-image, .mbox-imageright) { display: none !important; }
/* Icons beside the headings (54-section-icons.js) */
${WV.SECTION_ICON_CSS}
.wv2-source-editor { position: relative; }
.wv2-section-measure { position: absolute; top: 0; left: 0; z-index: -1; box-sizing: border-box; visibility: hidden; pointer-events: none; }
.wv2-wiki-html .wv2-section-icons { margin-left: 8px; font-size: 13px; line-height: 1; }
.wv2-wiki-html .wv2-section-icon-translate, .wv2-section-layer .wv2-section-icon-translate { color: var(--wv2-translate-bg); }
.wv2-source-pane[hidden] { display: none; }
.wv2-frame-host { position: relative; flex: 1; min-width: 0; }
.wv2-frame { display: block; width: 100%; height: 100%; border: 0; background: var(--wv2-bg); }
.wv2-frame-status { position: absolute; top: 16px; left: 24px; color: var(--wv2-fg-muted); }
.wv2-frame-status[hidden] { display: none; }
/* While loading: the progress line across the top of the frame */
.wv2-frame-status:has(> .wv2-loadbar) { top: 0; left: 0; right: 0; }

/* [답변] of comments and the reply box under them (55-reply.js) */
.wv2-wiki-html .ext-discussiontools-init-replylink-reply { color: var(--color-progressive, var(--wv2-link)); }
.wv2-wiki-html .ext-discussiontools-init-replylink-reply:hover { text-decoration: underline; }
.wv2-reply { position: relative; min-height: 48px; margin: 8px 0 12px; }
.wv2-reply-nested { margin-left: 1.6em; }
/* opacity: the tool puts the cursor in its text box before the frame is shown */
.wv2-reply .wv2-frame { height: 48px; opacity: 0; }
.wv2-reply-ready { min-height: 0; }
.wv2-reply-ready .wv2-frame { opacity: 1; }
.wv2-reply-message { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; border: 1px solid var(--wv2-border); }
.wv2-new-comment { animation: wv2-new-comment 4s ease-out; }
@keyframes wv2-new-comment { from { background-color: var(--background-color-progressive-subtle, #eaf3ff); } to { background-color: transparent; } }

/* Special page tabs (56-special.js, 56-special-lists.js) */
.wv2-special-body { flex: 1; min-height: 0; overflow: auto; }
.wv2-special-notice a { font-weight: 600; white-space: nowrap; }
.wv2-special-html { max-width: none; }
.wv2-special-subtitle { margin: -6px 0 12px; font-size: 13px; color: var(--wv2-fg-muted); }
.wv2-special-page { max-width: 1100px; padding: 20px 32px 48px; }
.wv2-special-page h1 { margin: 0 0 12px; font-size: 20px; font-weight: 400; border: 0; font-family: inherit; color: var(--wv2-fg); }
.wv2-special-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin: 0 0 12px; padding: 8px 10px; border: 1px solid var(--wv2-border); border-radius: var(--wv2-radius); }
.wv2-special-controls[hidden] { display: none; }
.wv2-special-input, .wv2-special-select { height: 26px; padding: 0 6px; border: 1px solid var(--wv2-border); border-radius: var(--wv2-radius); background: var(--wv2-input-bg); color: var(--wv2-fg); font: inherit; font-size: 13px; }
.wv2-special-check { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; cursor: pointer; }
/* 특수:이동/문서 (56-special-move.js) */
.wv2-move-fields { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; max-width: 640px; min-width: 0; margin: 0; padding: 0; border: 0; }
.wv2-move-field { display: flex; flex-direction: column; gap: 4px; width: 100%; font-size: 13px; }
.wv2-move-field :is(.wv2-special-input, .wv2-special-select) { box-sizing: border-box; width: 100%; min-height: 32px; }
.wv2-move-note { margin: 0; font-size: 13px; color: var(--wv2-fg-muted); }
.wv2-move-error { margin: 0; font-size: 13px; color: var(--wv2-danger); }
.wv2-move-error[hidden] { display: none; }
.wv2-special-day { margin: 16px 0 4px; font-size: 13px; font-weight: 600; border: 0; font-family: inherit; color: var(--wv2-fg-muted); }
.wv2-special-rows ul { margin: 0; padding: 0 0 0 4px; list-style: none; }
.wv2-special-rows li { padding: 2px 0; font-size: 13px; line-height: 1.55; }
.wv2-special-rows li li { padding-left: 20px; }
.wv2-sp-time { margin-right: 2px; color: var(--wv2-fg-muted); font-variant-numeric: tabular-nums; }
.wv2-sp-flag { margin-right: 2px; font-size: 11px; font-weight: 700; text-decoration: none; cursor: help; }
.wv2-sp-sep { margin: 0 5px; color: var(--wv2-fg-muted); }
.wv2-sp-muted { color: var(--wv2-fg-muted); font-weight: normal; }
.wv2-sp-plus { color: var(--wv2-plus); }
.wv2-sp-minus { color: var(--wv2-minus); }
.wv2-sp-size { font-variant-numeric: tabular-nums; }
.wv2-sp-comment { color: var(--wv2-fg-muted); }
.wv2-sp-log { padding: 0 5px; border-radius: var(--wv2-radius); background: var(--wv2-hover-bg); font-size: 12px; }
.wv2-sp-body { margin: 0 0 2px 44px; font-size: 12px; }
.wv2-sp-unread { font-weight: 600; }
.wv2-sp-weekday { font-weight: 400; }
.wv2-sp-saturday { color: var(--wv2-link); }
.wv2-sp-sunday { color: var(--wv2-minus); }

/* 역사 tab (57-history.js) */
.wv2-hist-body { overflow-anchor: none; } /* it keeps its place itself when rows come on top */
.wv2-hist-total { margin-left: 10px; font-size: 13px; color: var(--wv2-fg-muted); }
.wv2-hist-group { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.wv2-hist-group .wv2-special-input[type="text"] { width: 130px; }
.wv2-hist-group .wv2-special-select { max-width: 190px; }
.wv2-hist-date { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
.wv2-hist-filter { margin: 0 0 8px; font-size: 13px; }
.wv2-hist-filter[hidden] { display: none; }
.wv2-hist-rows { margin: 4px 0; container: wv2-hist / inline-size; }
.wv2-hist-count { margin-left: 8px; font-size: 12px; font-weight: 400; }
/* The columns are as wide in every row: arrow, 최신 이전, box, time, user, bytes, change, summary;
   what 감사 표현 and 편집 취소 need at the end is taken from the summary */
.wv2-special-rows .wv2-hist-row {
	display: grid;
	grid-template-columns: var(--wv2-hist-pick, 18px) 52px var(--wv2-hist-pick, 20px) 36px 178px 52px 56px minmax(0, 1fr) auto;
	column-gap: 7px;
	align-items: baseline;
}
.wv2-hist-row:hover { background: var(--wv2-hover-bg); }
.wv2-hist-row:has(> .wv2-hist-pick > :checked) { background: var(--wv2-current-bg); }
.wv2-hist-pick, .wv2-hist-toggle { display: inline-flex; align-self: start; align-items: center; justify-content: center; width: 100%; height: 20px; cursor: pointer; }
.wv2-hist-toggle { padding: 0; border: 0; border-radius: var(--wv2-radius); background: none; color: var(--wv2-fg-muted); }
.wv2-hist-toggle:hover { background: var(--wv2-hover-bg); color: var(--wv2-fg); }
.wv2-hist-toggle .wv2-icon { width: 12px; height: 12px; transition: transform 0.1s; }
.wv2-hist-toggle[aria-expanded="true"] .wv2-icon { transform: rotate(90deg); }
.wv2-hist-links { font-size: 12px; white-space: nowrap; }
.wv2-hist-links > :first-child { margin-right: 6px; }
.wv2-hist-check { margin: 0; }
.wv2-hist-time { font-variant-numeric: tabular-nums; }
.wv2-hist-user { display: flex; align-items: baseline; min-width: 0; white-space: nowrap; }
.wv2-hist-user > :not(.wv2-icon, .wv2-hist-talk) { overflow: hidden; text-overflow: ellipsis; }
:is(.wv2-hist-user, .wv2-hist-who) .wv2-icon { flex: none; align-self: center; width: 13px; height: 13px; margin-right: 3px; color: var(--wv2-fg-muted); }
.wv2-hist-user .wv2-hist-talk { flex: none; margin-left: 6px; font-size: 12px; }
.wv2-hist-size, .wv2-hist-delta { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.wv2-hist-size { color: var(--wv2-fg-muted); }
.wv2-hist-text { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.wv2-hist-text > :empty { display: none; }
.wv2-hist-about { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-hist-about .wv2-sp-flag { margin-right: 4px; }
.wv2-hist-ip, .wv2-hist-tags { flex: none; white-space: nowrap; }
.wv2-hist-tags { align-self: center; line-height: 18px; }
.wv2-hist-tools { font-size: 12px; white-space: nowrap; }
.wv2-hist-tools .wv2-link-button { font-size: 12px; }
.wv2-hist-tools > :is(.wv2-link-button, .wv2-hist-thanked) + .wv2-link-button { margin-left: 8px; }
.wv2-hist-thanked { color: var(--wv2-fg-muted); }
.wv2-hist-narrow { display: none; }
.wv2-hist-hidden { text-decoration: line-through; }
.wv2-hist-tag {
	box-sizing: border-box;
	max-width: 100%;
	margin: 0 4px 0 0;
	padding: 0 6px;
	overflow: hidden;
	border: 1px solid var(--wv2-border);
	border-radius: 9px;
	background: none;
	color: var(--wv2-fg-muted);
	font: inherit;
	font-size: 11px;
	line-height: 16px;
	text-overflow: ellipsis;
	white-space: nowrap;
	vertical-align: middle;
	cursor: pointer;
}
.wv2-hist-tags .wv2-hist-tag { max-width: 110px; }
.wv2-hist-tags .wv2-hist-tag:last-child { margin-right: 0; }
.wv2-hist-tag:hover { background: var(--wv2-hover-bg); color: var(--wv2-fg); }
.wv2-hist-changes { grid-column: 1 / -1; box-sizing: border-box; min-width: 0; margin: 4px 0 8px; padding: 8px 8px 8px 24px; border-left: 3px solid var(--wv2-accent); background: var(--wv2-bg); }
.wv2-hist-changes[hidden] { display: none; }
.wv2-hist-diff { max-height: 60vh; overflow: auto; }
.wv2-hist-diff table.diff { width: 100%; margin: 0; }
.wv2-hist-note { margin: 4px 0; font-size: 13px; color: var(--wv2-fg-muted); }
.wv2-hist-bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 32px; border-top: 1px solid var(--wv2-border); background: var(--wv2-sidebar-bg); }
.wv2-hist-bar[hidden] { display: none; }
.wv2-hist-chosen { margin-right: 6px; font-size: 13px; font-weight: 600; }
.wv2-hist-preview { margin: 0 0 12px; padding: 6px; border: 1px solid var(--wv2-border); text-align: left; }
.wv2-hist-preview .wv2-hist-diff { max-height: 40vh; }
.wv2-hist-info p { margin: 0 0 6px; overflow-wrap: anywhere; }
.wv2-hist-info p:empty { display: none; }
.wv2-hist-who > :not(.wv2-icon) { margin-right: 10px; }
@container wv2-hist (min-width: 900px) {
	.wv2-special-rows .wv2-hist-row { grid-template-columns: var(--wv2-hist-pick, 18px) 52px var(--wv2-hist-pick, 20px) 36px 214px 52px 56px minmax(0, 1fr) auto; }
	.wv2-hist-tags .wv2-hist-tag { max-width: 180px; }
}
/* Just wide enough for one line: a shorter tag leaves the summary some room */
@container wv2-hist (min-width: 720px) and (max-width: 759.98px) {
	.wv2-hist-tags .wv2-hist-tag { max-width: 70px; }
}
/* A narrow list: who and how much; the summary (two lines) and a tag; what can be done, and the bytes */
@container wv2-hist (max-width: 719.98px) {
	.wv2-special-rows .wv2-hist-row { grid-template-columns: var(--wv2-hist-pick, 20px) auto minmax(0, 1fr) auto var(--wv2-hist-pick, 24px); padding: 6px 0; }
	.wv2-hist-pick { grid-area: 1 / 1; }
	.wv2-hist-time { grid-area: 1 / 2; }
	.wv2-hist-user { grid-area: 1 / 3; }
	.wv2-hist-delta { grid-area: 1 / 4; }
	.wv2-hist-toggle { grid-area: 1 / 5; }
	.wv2-hist-toggle .wv2-icon { transform: rotate(90deg); }
	.wv2-hist-toggle[aria-expanded="true"] .wv2-icon { transform: rotate(-90deg); }
	.wv2-hist-text { grid-area: 2 / 2 / auto / -1; align-items: center; margin: 3px 0; }
	.wv2-hist-about { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; white-space: normal; overflow-wrap: anywhere; }
	.wv2-hist-tools { grid-area: 3 / 2 / auto / 4; margin-right: -10px; white-space: normal; } /* (the space after the last one needs no room) */
	.wv2-hist-tools > :is(.wv2-link-button, .wv2-hist-thanked), .wv2-hist-narrow > * { display: inline-block; margin: 0 10px 0 0 !important; }
	#wv2-root .wv2-hist-tools > .wv2-wl-star { margin: 0 8px 0 0; }
	.wv2-hist-size { grid-area: 3 / 4 / auto / -1; font-size: 12px; }
	.wv2-hist-changes { grid-row: 4; padding-left: 8px; }
	.wv2-hist-links, .wv2-hist-user .wv2-hist-talk { display: none; }
	.wv2-hist-narrow { display: inline; }
}
/* 최근 바뀜 tab (57-changes-tab.js): the pieces of a row are those of the 역사 tab */
.wv2-rc-opener { display: inline-flex; align-items: center; gap: 4px; }
.wv2-rc-opener .wv2-icon { width: 11px; height: 11px; transform: rotate(90deg); }
.wv2-rc-opener[aria-expanded="true"] { background: var(--wv2-hover-bg); }
.wv2-rc-opener[aria-expanded="true"] .wv2-icon { transform: rotate(-90deg); }
.wv2-rc-live { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }
.wv2-rc-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--wv2-fg-muted); opacity: 0.5; }
.wv2-rc-live[aria-pressed="true"] { border-color: var(--wv2-accent); font-weight: 600; }
.wv2-rc-live[aria-pressed="true"] .wv2-rc-dot { background: var(--wv2-plus); opacity: 1; animation: wv2-rc-pulse 2s ease-in-out infinite; }
@keyframes wv2-rc-pulse { 50% { opacity: 0.35; } }
@media (prefers-reduced-motion: reduce) { .wv2-rc-live[aria-pressed="true"] .wv2-rc-dot { animation: none; } }
.wv2-rc-panel { margin: -4px 0 12px; padding: 10px 12px; border: 1px solid var(--wv2-border); border-radius: var(--wv2-radius); background: var(--wv2-sidebar-bg); }
.wv2-rc-panel[hidden] { display: none; }
.wv2-rc-help { margin: 0 0 8px; font-size: 12px; color: var(--wv2-fg-muted); }
.wv2-rc-groups { columns: 230px; column-gap: 20px; }
.wv2-rc-group { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; break-inside: avoid; min-width: 0; margin: 0 0 12px; padding: 0; border: 0; }
.wv2-rc-group legend { padding: 0 0 3px; font-size: 13px; font-weight: 600; color: var(--wv2-fg); }
.wv2-rc-options { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 0 0 8px; padding: 0 0 8px; border-bottom: 1px solid var(--wv2-border); }
.wv2-rc-spaces { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 3px 12px; }
.wv2-rc-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 8px; font-size: 12px; }
:is(.wv2-rc-summary, .wv2-rc-summary + .wv2-search-info):empty { display: none; }
.wv2-rc-chip { display: inline-flex; align-items: center; min-width: 0; max-width: 100%; border: 1px solid var(--wv2-border); border-radius: 11px; color: var(--wv2-fg); }
.wv2-rc-chip > span { padding: 1px 0 1px 9px; overflow-wrap: anywhere; }
.wv2-rc-chip button { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 20px; padding: 0; border: 0; background: none; color: var(--wv2-fg-muted); cursor: pointer; }
.wv2-rc-chip button:hover { color: var(--wv2-fg); }
.wv2-rc-chip .wv2-icon { width: 11px; height: 11px; }
.wv2-rc-pending-line { position: sticky; top: 8px; z-index: 1; height: 0; text-align: center; }
#wv2-root .wv2-rc-pending { border-color: var(--wv2-selection-bg); border-radius: 13px; background: var(--wv2-selection-bg); color: var(--wv2-selection-fg); box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25); }
.wv2-rc-pending[hidden] { display: none; }
/* arrow, 차이 역사, time, page, change, user, summary */
.wv2-special-rows .wv2-rc-row {
	display: grid;
	grid-template-columns: 18px 52px 36px minmax(0, 1fr) 52px 150px minmax(0, 1.2fr);
	column-gap: 7px;
	align-items: baseline;
}
.wv2-rc-row:hover { background: var(--wv2-hover-bg); }
.wv2-rc-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-rc-title .wv2-sp-flag { margin-right: 4px; }
.wv2-rc-kind { flex: none; }
.wv2-rc-count { font-size: 12px; color: var(--wv2-fg-muted); white-space: nowrap; }
.wv2-special-rows .wv2-rc-pages { padding: 0; }
.wv2-rc-head { padding: 2px 0; font-size: 13px; line-height: 1.55; }
.wv2-rc-head .wv2-rc-title { font-weight: 600; }
.wv2-rc-pages > ul { margin: 0 0 6px 8px; padding: 0 0 0 9px; border-left: 2px solid var(--wv2-border); }
.wv2-rc-pages > ul[hidden] { display: none; }
.wv2-special-rows .wv2-rc-pages li { padding-left: 0; }
.wv2-rc-guess { font-size: 12px; color: var(--wv2-fg-muted); }
.wv2-rc-actions { margin: 0 0 8px; }
.wv2-rc-actions:empty { display: none; }
.wv2-rc-actions > * { margin-right: 12px; font-size: 12px; }
/* What can be done stands at the right end; it is within the summary's column, which so is as wide in every row */
.wv2-rc-row .wv2-hist-tools { flex: none; margin-left: auto; }
.wv2-rc-tooled .wv2-rc-row { grid-template-columns: 18px 52px 36px minmax(0, 1fr) 52px 150px minmax(0, 2fr); }
@container wv2-hist (min-width: 720px) and (max-width: 899.98px) {
	.wv2-rc-row > .wv2-hist-user .wv2-rc-edits { display: none; } /* (it is in the unfolded part) */
}
@container wv2-hist (min-width: 720px) and (max-width: 1099.98px) {
	.wv2-rc-row .wv2-hist-text:has(> .wv2-hist-tools:not(:empty)) .wv2-hist-tag { max-width: 70px; }
}
/* Just wide enough for one line: a summary gets the room of the title and of the other tags (they are in the unfolded part) */
@container wv2-hist (min-width: 720px) and (max-width: 819.98px) {
	.wv2-rc-tooled .wv2-rc-row { grid-template-columns: 18px 52px 36px minmax(0, 1fr) 52px 150px minmax(0, 2.4fr); }
	.wv2-rc-tooled .wv2-hist-text:has(> .wv2-hist-tools:not(:empty)) > .wv2-hist-about ~ .wv2-hist-tags .wv2-hist-tag { max-width: 50px; margin-right: 0; }
	.wv2-rc-tooled .wv2-hist-text:has(> .wv2-hist-tools:not(:empty)) > .wv2-hist-about ~ .wv2-hist-tags .wv2-hist-more { display: none; }
}
@container wv2-hist (min-width: 900px) {
	.wv2-special-rows .wv2-rc-row { grid-template-columns: 18px 52px 36px minmax(0, 1fr) 56px 206px minmax(0, 1.2fr); }
	.wv2-rc-tooled .wv2-rc-row { grid-template-columns: 18px 52px 36px minmax(0, 1fr) 56px 206px minmax(0, 1.8fr); }
}
/* A narrow list: what and how much; the summary (two lines) and a tag; who, and the links */
@container wv2-hist (max-width: 719.98px) {
	.wv2-special-rows .wv2-rc-row { grid-template-columns: auto minmax(0, 1fr) auto var(--wv2-hist-pick, 24px); padding: 6px 0; }
	.wv2-rc-row > .wv2-hist-time { grid-area: 1 / 1; }
	.wv2-rc-title { grid-area: 1 / 2; }
	.wv2-rc-row > .wv2-hist-delta { grid-area: 1 / 3; }
	.wv2-rc-row > .wv2-hist-toggle { grid-area: 1 / 4; }
	.wv2-rc-row > .wv2-hist-toggle .wv2-icon { transform: rotate(90deg); }
	.wv2-rc-row > .wv2-hist-toggle[aria-expanded="true"] .wv2-icon { transform: rotate(-90deg); }
	.wv2-rc-row > .wv2-hist-text { grid-area: 2 / 2 / auto / -1; align-items: center; margin: 2px 0; }
	.wv2-rc-row > .wv2-hist-text .wv2-hist-about { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; white-space: normal; overflow-wrap: anywhere; }
	.wv2-rc-row > .wv2-hist-text:has(> .wv2-hist-tools:not(:empty)) { flex-wrap: wrap; } /* under a long summary, beside a short one */
	.wv2-rc-row .wv2-hist-tools { text-align: right; }
	.wv2-rc-row > :is(.wv2-hist-user, .wv2-rc-count) { grid-area: 3 / 2; }
	.wv2-rc-row > .wv2-hist-user .wv2-hist-talk { display: inline; }
	.wv2-rc-row > .wv2-hist-links { display: inline; grid-area: 3 / 3 / auto / -1; text-align: right; }
	.wv2-rc-row > .wv2-hist-changes { grid-row: 4; padding-left: 8px; }
}
.wv2-uc-head ~ .wv2-search-info:empty { display: none; }
/* 주시문서에 대한 바뀜 목록 (57-watchlist.js): a dot before what was not seen, ★ at the end of the row */
.wv2-wl-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin: 0 0 12px; font-size: 13px; }
.wv2-wl-dot { display: inline-block; width: 7px; height: 7px; margin-right: 5px; border-radius: 50%; background: var(--wv2-accent); vertical-align: 1px; }
.wv2-wl-dot[hidden] { display: none; }
.wv2-wl-unseen > .wv2-rc-title a { font-weight: 600; }
#wv2-root .wv2-wl-star { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 18px; margin-left: 6px; padding: 0; border: 0; background: none; color: var(--wv2-fg-muted); vertical-align: -4px; cursor: pointer; }
#wv2-root .wv2-wl-star[aria-pressed="true"] { color: var(--wv2-accent); }
#wv2-root .wv2-wl-star:not(:disabled):hover { color: var(--wv2-fg); }
.wv2-wl-star:disabled { opacity: 0.45; cursor: default; }
.wv2-wl-star .wv2-icon { width: 14px; height: 14px; }
/* 저장된 항목 (57-saved-pages.js): picture, title and what it is, 모음집 and bookmark */
.wv2-log-quick[hidden] { display: none; }
.wv2-saved { margin: 0 0 16px; padding: 0; list-style: none; }
.wv2-saved li { display: flex; align-items: center; gap: 12px; margin: 0; padding: 8px 4px; border-bottom: 1px solid var(--wv2-border); }
.wv2-saved li:hover { background: var(--wv2-hover-bg); }
.wv2-saved-picture { flex: none; display: flex; align-items: center; justify-content: center; width: 52px; height: 52px; border-radius: var(--wv2-radius); overflow: hidden; background: var(--wv2-hover-bg); color: var(--wv2-fg-muted); }
.wv2-saved-picture img { width: 100%; height: 100%; object-fit: cover; }
.wv2-saved-text { flex: 1; min-width: 0; }
.wv2-saved-title { font-size: 15px; overflow-wrap: anywhere; }
.wv2-saved-title .wv2-sp-muted { font-size: 13px; }
.wv2-saved-about { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-saved-marks { flex: none; display: inline-flex; align-items: center; }
#wv2-root .wv2-saved-marks .wv2-wl-star { width: 28px; height: 28px; }
.wv2-saved-marks .wv2-icon { width: 16px; height: 16px; }
.wv2-saved-gone > :not(.wv2-saved-marks) { opacity: 0.5; }
/* 기여 tab (57-contributions.js): arrow, 차이 역사, time, page, change, (address,) summary */
.wv2-uc-head { display: flex; align-items: flex-start; gap: 12px; }
.wv2-uc-head h1 { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.wv2-uc-head .wv2-hist-total { white-space: nowrap; }
.wv2-uc-new { flex: none; }
.wv2-uc-links { display: flex; flex-wrap: wrap; gap: 4px 14px; min-height: 20px; margin: 0 0 10px; font-size: 13px; }
.wv2-uc-links[hidden], .wv2-uc-new[hidden], .wv2-uc-ranges[hidden] { display: none; }
.wv2-uc-links .wv2-icon { width: 11px; height: 11px; margin-left: 3px; vertical-align: -1px; opacity: 0.7; }
.wv2-uc-ranges { margin: 0 0 10px; font-size: 13px; }
.wv2-uc-ranges a { margin-right: 8px; }
.wv2-uc-status p { margin: 0 0 10px; padding: 7px 10px; border-left: 3px solid var(--wv2-minus); background: var(--wv2-sidebar-bg); font-size: 13px; overflow-wrap: anywhere; }
#wv2-root .wv2-uc-user { width: 200px; }
.wv2-uc-checks { display: inline-flex; flex-wrap: wrap; gap: 6px 14px; }
.wv2-special-check[hidden] { display: none; }
.wv2-hist-group > .wv2-button[aria-pressed="true"] { border-color: var(--wv2-accent); font-weight: 600; }
.wv2-special-rows .wv2-uc-row { grid-template-columns: 18px 52px 36px minmax(0, 1fr) 56px minmax(0, 1.2fr); }
.wv2-special-rows .wv2-uc-range { grid-template-columns: 18px 52px 36px minmax(0, 1fr) 56px 178px minmax(0, 1.2fr); }
.wv2-uc-row > .wv2-rc-title { display: flex; align-items: baseline; }
.wv2-uc-row > .wv2-rc-title > * { flex: none; }
.wv2-uc-row > .wv2-rc-title > a { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.wv2-uc-top { white-space: nowrap; font-size: 12px; }
.wv2-uc-top > * { margin-left: 6px; font-size: 12px; }
.wv2-uc-latest { color: var(--wv2-fg-muted); }
@container wv2-hist (max-width: 719.98px) {
	.wv2-special-rows .wv2-uc-row { grid-template-columns: auto minmax(0, 1fr) auto var(--wv2-hist-pick, 24px); }
}
/* 기록 and 편집 필터 기록 tabs (57-log-tab.js, 57-abuse-log.js): arrow, time, what was done, to what, user, particulars */
.wv2-log-quick { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 10px; }
#wv2-root .wv2-log-type { padding: 2px 11px; border: 1px solid var(--wv2-border); border-radius: 13px; background: none; color: var(--wv2-fg); font: inherit; font-size: 13px; line-height: 20px; cursor: pointer; }
#wv2-root .wv2-log-type:hover { background: var(--wv2-hover-bg); }
#wv2-root .wv2-log-type[aria-pressed="true"] { border-color: var(--wv2-selection-bg); background: var(--wv2-selection-bg); color: var(--wv2-selection-fg); }
.wv2-log-field { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 4px 0; font-size: 13px; }
.wv2-log-field > span:first-child { flex: none; width: 140px; color: var(--wv2-fg-muted); }
.wv2-special-rows .wv2-log-row, .wv2-rc-tooled .wv2-log-row { grid-template-columns: 18px 36px 104px minmax(0, 1fr) 150px minmax(0, 1.4fr); }
#wv2-root .wv2-log-kind {
	justify-self: start;
	box-sizing: border-box;
	max-width: 100%;
	padding: 0 6px;
	overflow: hidden;
	border: 0;
	border-radius: var(--wv2-radius);
	background: var(--wv2-hover-bg);
	color: var(--wv2-fg);
	font: inherit;
	font-size: 12px;
	line-height: 18px;
	text-overflow: ellipsis;
	white-space: nowrap;
	cursor: pointer;
}
#wv2-root .wv2-log-kind:hover { text-decoration: underline; }
#wv2-root .wv2-log-kind.wv2-tone-minus { background: var(--wv2-badge-high-bg); color: var(--wv2-badge-high-fg); }
#wv2-root .wv2-log-kind.wv2-tone-plus { background: var(--wv2-badge-mid-bg); color: var(--wv2-badge-mid-fg); }
#wv2-root .wv2-log-kind.wv2-tone-warn { background: var(--wv2-banner-bg); color: var(--wv2-banner-fg); }
.wv2-log-row .wv2-hist-tools > a { margin-left: 8px; }
.wv2-log-row .wv2-hist-tools > a:first-child { margin-left: 0; }
.wv2-out .wv2-icon { width: 11px; height: 11px; margin-left: 2px; vertical-align: -1px; opacity: 0.7; }
.wv2-special-rows :is(.wv2-log-details, .wv2-al-hits) { margin: 0 0 6px; padding: 0 0 0 18px; list-style: disc; }
.wv2-special-rows :is(.wv2-log-details, .wv2-al-hits) li { padding: 0; }
.wv2-log-file { margin: 0; }
.wv2-log-file img { max-width: 100%; height: auto; border: 1px solid var(--wv2-border); }
.wv2-log-file figcaption { font-size: 12px; color: var(--wv2-fg-muted); }
.wv2-al-action { margin-right: 6px; }
.wv2-al-filters { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 3px 16px; max-height: 320px; overflow: auto; }
.wv2-al-facts dl { display: flex; flex-wrap: wrap; gap: 2px 20px; margin: 0 0 8px; font-size: 13px; }
.wv2-al-facts dl > div { display: flex; gap: 6px; min-width: 0; }
.wv2-al-facts dt { flex: none; margin: 0; font-weight: normal; color: var(--wv2-fg-muted); }
.wv2-al-facts dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
.wv2-al-vars { margin: 0 0 8px; font-size: 12px; }
.wv2-al-vars summary { cursor: pointer; color: var(--wv2-link); }
.wv2-al-vars table { width: 100%; margin: 6px 0 0; border-collapse: collapse; table-layout: fixed; }
.wv2-al-vars :is(th, td) { padding: 3px 6px; border: 1px solid var(--wv2-border); text-align: left; vertical-align: top; }
.wv2-al-vars th { width: 210px; font-weight: normal; overflow-wrap: anywhere; }
.wv2-al-vars pre { max-height: 160px; margin: 0; padding: 0; overflow: auto; border: 0; background: none; color: inherit; font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
@container wv2-hist (min-width: 900px) {
	.wv2-special-rows .wv2-log-row, .wv2-rc-tooled .wv2-log-row { grid-template-columns: 18px 36px 116px minmax(0, 1fr) 206px minmax(0, 1.4fr); }
}
/* A narrow list: to what and what; the particulars; who */
@container wv2-hist (max-width: 719.98px) {
	.wv2-special-rows .wv2-log-row, .wv2-rc-tooled .wv2-log-row { grid-template-columns: auto minmax(0, 1fr) auto var(--wv2-hist-pick, 24px); }
	.wv2-log-row > .wv2-log-kind { grid-area: 1 / 3; }
	.wv2-log-row > .wv2-hist-user { grid-area: 3 / 2 / auto / -1; }
	.wv2-al-vars th { width: 120px; }
}
/* 새 문서 tab (57-new-pages.js): arrow, time, page, size, user, what it lacks and the summary */
.wv2-special-rows .wv2-np-row, .wv2-rc-tooled .wv2-np-row { grid-template-columns: 18px 36px minmax(0, 1fr) 56px 150px minmax(0, 1.8fr); }
.wv2-np-label { align-self: center; margin-right: 4px; font-size: 13px; color: var(--wv2-fg-muted); }
#wv2-root .wv2-np-size { width: 110px; }
.wv2-np-bytes { color: var(--wv2-fg-muted); font-weight: normal; }
.wv2-np-first { margin-left: 6px; font-size: 12px; color: var(--wv2-fg-muted); }
.wv2-np-lacks { display: inline-flex; flex: none; gap: 4px; }
.wv2-np-lacks:empty { display: none; }
.wv2-np-row > .wv2-hist-text { overflow: hidden; }
.wv2-np-row > .wv2-hist-text > .wv2-hist-about { flex: 0 1000 auto; min-width: 40px; } /* (gives way before the tag) */
.wv2-np-row > .wv2-hist-text > .wv2-hist-tags:not(:empty) { display: inline-flex; flex: 0 1 auto; min-width: 24px; }
.wv2-np-row > .wv2-hist-text .wv2-hist-tag { flex: 0 1 auto; min-width: 0; }
.wv2-np-row > .wv2-hist-text .wv2-hist-more { flex: none; }
.wv2-np-page { display: flex; align-items: flex-start; gap: 14px; max-width: 760px; }
.wv2-np-page img { flex: none; max-width: 120px; max-height: 160px; border: 1px solid var(--wv2-border); }
.wv2-np-page > div { min-width: 0; }
.wv2-np-page p { margin: 0 0 6px; font-size: 13px; }
.wv2-np-text { line-height: 1.6; white-space: pre-line; overflow-wrap: anywhere; }
@container wv2-hist (min-width: 900px) {
	.wv2-special-rows .wv2-np-row, .wv2-rc-tooled .wv2-np-row { grid-template-columns: 18px 36px minmax(0, 1fr) 62px 206px minmax(0, 1.9fr); }
}
@container wv2-hist (max-width: 719.98px) {
	.wv2-special-rows .wv2-np-row, .wv2-rc-tooled .wv2-np-row { grid-template-columns: auto minmax(0, 1fr) auto var(--wv2-hist-pick, 24px); }
	.wv2-np-row > .wv2-hist-text { flex-wrap: wrap; }
	.wv2-np-row > .wv2-hist-user { grid-area: 3 / 2 / auto / -1; }
	.wv2-np-lacks { flex-wrap: wrap; }
}
/* 링크 최근 바뀜 tab (57-linked-changes.js) */
.wv2-lc-controls { margin-bottom: 8px; }
#wv2-root .wv2-lc-target { width: 260px; max-width: 100%; }
.wv2-lc-page { font-size: 13px; }
/* Revisions and diffs of other wikis (57-revision-view.js) */
.wv2-hist-title { margin: 0 0 12px; font-size: 20px; font-weight: 400; border: 0; font-family: inherit; }
.wv2-hist-sides { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 0 0 12px; font-size: 13px; }
.wv2-hist-old { margin: 0 0 12px; }

/* Dialogs (40-dialogs.js) over everything in the tabs and the popups, under the context menu (200).
   OOUI gives them only 4 outside <body>, less than the WikiEditor toolbar's 7. */
#wv2-root > .oo-ui-windowManager > .oo-ui-dialog { z-index: 100; }

/* Save dialog */
.wv2-save-dialog p { margin: 0 0 8px; }
.wv2-save-dialog-pages { max-height: 160px; overflow-y: auto; margin: 0 0 12px; text-align: left; }
.wv2-save-dialog-warning { color: var(--wv2-danger); }
.wv2-save-dialog .oo-ui-fieldLayout { text-align: left; }
/* 번역 dialog: 제목 번역하기 beside the 한국어 제목 label (59-translate.js) */
#wv2-root .wv2-translate-title-link { margin-left: 6px; font-size: 0.9em; font-weight: normal; color: var(--wv2-link); cursor: pointer; }
#wv2-root .wv2-translate-title-link:hover { text-decoration: underline; }
#wv2-root .wv2-translate-title-link.wv2-disabled { color: var(--wv2-fg-muted); opacity: 0.6; cursor: default; text-decoration: none; }
#wv2-root .wv2-translate-check { margin: 0 0 12px; padding: 8px 10px; border-left: 3px solid var(--wv2-accent); background: var(--wv2-hover-bg); overflow-wrap: anywhere; }

/* A page that does not exist (52-missing-page.js) */
.wv2-missing-page { max-width: 860px; }
.wv2-missing-page p { margin: 0 0 12px; }
.wv2-missing-page :is(.wv2-missing-note, p.wv2-missing-note) { margin: 0; font-size: 12px; }
.wv2-missing-uploads { display: flex; flex-wrap: wrap; gap: 4px 16px; }
.wv2-missing-log { margin: 16px 0 0; padding: 8px 12px; border-left: 3px solid var(--wv2-danger); background: var(--wv2-hover-bg); color: var(--wv2-fg); }
.wv2-missing-log[hidden] { display: none; }
.wv2-missing-log p { margin: 0 0 4px; }
.wv2-missing-log ul { margin: 0; padding: 0 0 0 18px; list-style: disc; overflow-wrap: anywhere; }
.wv2-missing-languages { margin: 28px 0 0; }
.wv2-missing-languages h2 { margin: 0 0 4px; padding: 0; border: 0; font-size: 15px; font-weight: 600; font-family: inherit; color: var(--wv2-fg); }
.wv2-missing-found { position: relative; min-height: 24px; margin: 12px 0; }
.wv2-missing-list { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--wv2-border); }
.wv2-missing-list li { display: flex; align-items: flex-start; gap: 12px; margin: 0; padding: 10px 0; border-bottom: 1px solid var(--wv2-border); color: var(--wv2-fg); }
.wv2-missing-thumb { flex: none; display: flex; align-items: center; justify-content: center; width: 64px; height: 64px; overflow: hidden; background: var(--wv2-hover-bg); color: var(--wv2-fg-muted); }
.wv2-missing-thumb img { width: 100%; height: 100%; object-fit: cover; }
.wv2-missing-about { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.wv2-missing-about .wv2-missing-title { font-size: 15px; text-align: left; white-space: normal; }
.wv2-missing-lang { font-size: 12px; color: var(--wv2-fg-muted); }
.wv2-missing-note { color: var(--wv2-fg-muted); }
.wv2-missing-others { display: flex; flex-wrap: wrap; gap: 0 10px; }
.wv2-missing-others .wv2-link-button { font-size: 12px; }
.wv2-missing-exists { margin-top: 4px; font-weight: 600; }
.wv2-missing-list li > .wv2-button { flex: none; display: inline-flex; align-items: center; gap: 6px; }
.wv2-missing-search { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; }
.wv2-missing-search .wv2-input { flex: 1 1 220px; min-width: 0; }

/* 많이 본 문서 tab (56-top-viewed.js) */
.wv2-topviewed .wv2-special-controls { gap: 8px 20px; }
.wv2-topviewed-group { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.wv2-topviewed-group .wv2-special-check { margin-right: 8px; }
.wv2-topviewed-group .wv2-icon-button { display: inline-flex; align-items: center; justify-content: center; }
.wv2-topviewed .wv2-search-info { margin-bottom: 4px; }
.wv2-topviewed-note { margin: 0 0 12px; font-size: 12px; color: var(--wv2-fg-muted); }
.wv2-topviewed-table { width: 100%; max-width: 720px; border-collapse: collapse; font-size: 13px; color: var(--wv2-fg); }
.wv2-topviewed-table[hidden] { display: none; }
.wv2-topviewed-table[aria-busy="true"] { opacity: 0.5; }
.wv2-topviewed-table :is(th, td) { padding: 4px 8px; border-bottom: 1px solid var(--wv2-border); text-align: left; overflow-wrap: anywhere; }
.wv2-topviewed-table th { font-weight: 600; color: var(--wv2-fg-muted); }
.wv2-topviewed-table :is(th, td):not(:nth-child(2)) { width: 1%; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.wv2-topviewed-table td:first-child { color: var(--wv2-fg-muted); }
.wv2-topviewed-table tbody tr:hover { background: var(--wv2-hover-bg); }

/* Search tab */
.wv2-search-page { max-width: 860px; padding: 24px 32px 48px; }
.wv2-search-page h1 { margin: 0 0 4px; font-size: 20px; font-weight: 400; border: 0; font-family: inherit; color: var(--wv2-fg); }
.wv2-search-info { margin: 0 0 16px; color: var(--wv2-fg-muted); }
.wv2-search-head { display: flex; align-items: flex-start; gap: 16px; margin: 0 0 12px; }
.wv2-search-head .wv2-search-info { flex: 1; min-width: 0; margin: 0; overflow-wrap: anywhere; }
.wv2-switch { flex: none; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--wv2-fg-muted); cursor: pointer; }
#wv2-root .wv2-switch input {
	appearance: none;
	position: relative;
	flex: none;
	width: 28px;
	height: 16px;
	margin: 0;
	border: 1px solid var(--wv2-fg-muted);
	border-radius: 8px;
	background: var(--wv2-input-bg);
	cursor: pointer;
}
#wv2-root .wv2-switch input::before {
	content: "";
	position: absolute;
	top: 2px;
	left: 2px;
	width: 10px;
	height: 10px;
	border-radius: 50%;
	background: var(--wv2-fg-muted);
}
#wv2-root .wv2-switch input:checked { border-color: var(--wv2-selection-bg); background: var(--wv2-selection-bg); }
#wv2-root .wv2-switch input:checked::before { left: 14px; background: var(--wv2-selection-fg); }
#wv2-root .wv2-switch input:focus-visible { outline: 2px solid var(--wv2-accent); outline-offset: 1px; }
.wv2-create-page { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; height: auto; min-height: 28px; padding: 3px 10px; white-space: normal; overflow-wrap: anywhere; text-align: left; }
.wv2-create-page .wv2-icon { flex: none; }
.wv2-create-page.wv2-disabled { opacity: 0.6; }
.wv2-missing-user p { margin: 0 0 12px; }
.wv2-search-create-row { margin: 0 0 12px; }
.wv2-search-create-row[hidden], .wv2-search-sisters[hidden] { display: none; }
/* Other projects: a line over the results, the cards under them */
.wv2-sister-jump { display: flex; gap: 6px; min-height: 20px; margin: 0 0 16px; font-size: 12px; line-height: 20px; color: var(--wv2-fg-muted); }
.wv2-sister-jump[hidden] { display: none; }
.wv2-sister-jump.wv2-pending { visibility: hidden; }
.wv2-sister-links { display: flex; flex-wrap: wrap; gap: 0 12px; min-width: 0; }
.wv2-sister-links .wv2-link-button { font-size: 12px; line-height: 20px; white-space: nowrap; }
.wv2-search-sisters { margin: 28px 0 0; padding: 16px 0 0; border-top: 1px solid var(--wv2-border); }
.wv2-search-sisters h2 { margin: 0 0 12px; padding: 0; border: 0; font-family: inherit; font-size: 15px; font-weight: 600; color: var(--wv2-fg); }
.wv2-sister-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(250px, 100%), 1fr)); gap: 12px; }
.wv2-sister { display: flex; flex-direction: column; min-width: 0; padding: 12px 14px; border: 1px solid var(--wv2-border); border-radius: var(--wv2-radius); background: var(--wv2-bg); }
.wv2-sister-head { display: flex; align-items: center; gap: 6px; margin: 0 0 6px; font-size: 12px; color: var(--wv2-fg-muted); }
/* OOUI places its icons absolutely */
#wv2-root .wv2-sister-logo { position: static; flex: none; width: 16px; min-width: 16px; height: 16px; min-height: 16px; margin: 0; background-position: center; background-repeat: no-repeat; background-size: contain; }
.wv2-sister-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; line-height: 20px; }
.wv2-sister-text { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; margin: 2px 0 0; padding: 0; line-height: 18px; overflow-wrap: anywhere; }
.wv2-sister-all { display: inline-flex; align-items: center; align-self: flex-start; gap: 4px; margin-top: auto; padding-top: 8px; font-size: 12px; }
.wv2-sister-all .wv2-icon { width: 12px; height: 12px; }
.wv2-sister-media { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.wv2-sister-media a { display: block; height: 72px; }
.wv2-sister-media img { display: block; width: 100%; height: 100%; object-fit: cover; background: var(--wv2-hover-bg); }
.wv2-sister-shown { animation: wv2-sister-shown 1.6s ease-out; }
@keyframes wv2-sister-shown { from { border-color: var(--wv2-accent); background: var(--wv2-hover-bg); } }
.wv2-search-results { margin: 0 0 16px; padding: 0; list-style: none; }
.wv2-search-results li { display: flex; align-items: flex-start; gap: 12px; margin: 0 0 14px; }
.wv2-search-result { flex: 1; min-width: 0; }
.wv2-search-line { display: flex; align-items: center; gap: 8px; }
.wv2-search-line .wv2-search-title { min-width: 0; }
.wv2-search-actions { flex: none; display: inline-flex; gap: 2px; }
#wv2-root .wv2-search-actions a:not(:hover, :focus-visible) { color: var(--wv2-fg-muted); } /* links that look like the icons beside headings */
#wv2-root .wv2-search-image {
	flex: none;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 64px;
	height: 64px;
	margin: 2px 0 0;
	padding: 0;
	border: 0;
	background: var(--wv2-hover-bg);
	color: var(--wv2-fg-muted);
	opacity: 1;
	overflow: hidden;
	cursor: pointer;
}
.wv2-search-image img { display: block; width: 100%; height: 100%; object-fit: cover; }
.wv2-search-image .wv2-icon { width: 22px; height: 22px; opacity: 0.5; }
#wv2-root .wv2-search-no-images .wv2-search-image { display: none; }
.wv2-search-title { font-size: 15px; }
.wv2-search-snippet { margin: 2px 0; font-size: 13px; }
.wv2-search-snippet .searchmatch { font-weight: 600; }
.wv2-search-meta { color: var(--wv2-fg-muted); font-size: 12px; }

/* 제목 목록 of search results (56-title-list.js) */
.wv2-title-list { text-align: left; }
#wv2-root .wv2-title-list-text { display: block; width: 100%; box-sizing: border-box; padding: 8px; resize: vertical; border: 1px solid var(--wv2-border); border-radius: var(--wv2-radius); background: var(--wv2-bg); color: var(--wv2-fg); font: inherit; font-size: 13px; line-height: 1.5; white-space: pre; overflow: auto; }
.wv2-title-list-foot { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.wv2-title-list-status { flex: 1; min-width: 0; font-size: 13px; color: var(--wv2-fg-muted); }

/* Placeholder tab */
.wv2-placeholder { max-width: 640px; margin: 64px auto; padding: 0 24px; }
.wv2-placeholder h2 { font-size: 18px; font-weight: 600; margin: 0 0 8px; border: 0; font-family: inherit; color: var(--wv2-fg); }
.wv2-placeholder code { font-size: 12px; }

/* Welcome tab */
.wv2-welcome { container-type: inline-size; max-width: 1240px; margin: 0 auto; padding: 48px 40px; }
.wv2-welcome h1 { word-break: keep-all; margin: 0 0 4px; font-size: 28px; font-weight: 400; border: 0; font-family: inherit; color: var(--wv2-fg); }
.wv2-welcome-sub { margin: 0; color: var(--wv2-fg-muted); font-size: 15px; }
.wv2-welcome-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px 32px; margin: 0 0 28px; }
.wv2-welcome-views { flex: none; }
.wv2-welcome-views .wv2-seg-button { flex: none; padding: 0 14px; }
.wv2-welcome [hidden] { display: none; }
/* 추천 카드. The start of a card is the button in color; its body keeps a height, so that the
   buttons stay under the pointer when the next one comes */
.wv2-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr)); gap: 20px; }
.wv2-card { display: flex; flex-direction: column; gap: 14px; min-width: 0; padding: 18px 20px; border: 1px solid var(--wv2-border); border-radius: var(--wv2-radius); }
.wv2-welcome .wv2-card-label { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--wv2-fg-muted); font-size: 13px; }
.wv2-card .wv2-link-button { flex: none; font-size: 12px; }
.wv2-card-body { position: relative; flex: 1; min-height: 300px; }
.wv2-card-turning { opacity: 0.5; }
.wv2-card-picture { display: flex; align-items: center; justify-content: center; height: 180px; margin: 0 0 12px; background: var(--wv2-sidebar-bg); color: var(--wv2-fg-muted); overflow: hidden; }
.wv2-card-picture img { width: 100%; height: 100%; object-fit: cover; object-position: center 30%; }
#wv2-root .wv2-card-quote { display: flex; align-items: center; box-sizing: border-box; min-height: 180px; margin: 0 0 12px; padding: 8px 0 8px 16px; border: 0; border-left: 3px solid var(--wv2-accent); color: var(--wv2-fg); font-size: 18px; line-height: 1.6; word-break: keep-all; overflow-wrap: anywhere; }
.wv2-card-body p { margin: 0 0 4px; }
.wv2-card-body .wv2-card-title { font-size: 18px; font-weight: 600; }
.wv2-card-text { font-size: 14px; }
.wv2-card-facts { color: var(--wv2-fg-muted); font-size: 12px; word-break: keep-all; }
.wv2-card-machine { margin-left: 6px; color: var(--wv2-fg-muted); font-size: 11px; white-space: nowrap; }
.wv2-card-status { color: var(--wv2-fg-muted); }
.wv2-card-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.wv2-card-actions .wv2-button { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px; }
#wv2-root .wv2-card-start { border-color: var(--wv2-selection-bg); background: var(--wv2-selection-bg); color: var(--wv2-selection-fg); font-weight: 600; }
#wv2-root .wv2-card-start:not(:disabled):hover { background: var(--wv2-selection-bg); filter: brightness(1.1); }
.wv2-welcome-drafts { margin-top: 28px; }
#wv2-root .wv2-draft-link { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-welcome-drafts .wv2-welcome-note { flex: none; }
.wv2-welcome .wv2-welcome-footer { display: flex; flex-wrap: wrap; gap: 4px 24px; margin-top: 28px; padding-top: 14px; border-top: 1px solid var(--wv2-border); }
/* The links beside 번역 제안 and 출처 제안, or above them, so that those two stay side by side */
.wv2-welcome-columns { display: grid; gap: 32px; }
.wv2-welcome-columns > section { columns: 240px 2; }
.wv2-welcome-columns > section h2 { break-after: avoid; }
.wv2-welcome-links { break-inside: avoid; }
.wv2-suggest-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr)); gap: 32px; align-items: start; }
@container (min-width: 900px) {
	.wv2-welcome-columns { grid-template-columns: minmax(200px, 1fr) minmax(0, 3.4fr); gap: 40px; }
	.wv2-welcome-columns > section { columns: auto; }
}
.wv2-suggest-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.wv2-welcome h2 { margin: 0 0 8px; font-size: 15px; font-weight: 600; border: 0; font-family: inherit; color: var(--wv2-fg); }
.wv2-welcome-links { list-style: none; margin: 0; padding: 0; }
.wv2-welcome-links li { margin: 0 0 6px; display: flex; align-items: center; gap: 6px; }
.wv2-welcome .wv2-welcome-subheading { margin-top: 24px; }
.wv2-welcome-note { color: var(--wv2-fg-muted); font-size: 12px; }
.wv2-suggest-list {
	list-style: none;
	margin: 0;
	padding: 0;
	max-height: 420px;
	overflow-y: auto;
	border: 1px solid var(--wv2-border);
	border-radius: var(--wv2-radius);
}
.wv2-suggest-row { display: flex; align-items: center; padding-right: 10px; border-bottom: 1px solid var(--wv2-border); }
.wv2-suggest-item {
	display: flex;
	align-items: center;
	gap: 8px;
	flex: 1;
	min-width: 0;
	padding: 6px 6px 6px 10px;
	border: 0;
	background: none;
	text-align: left;
	cursor: pointer;
}
.wv2-suggest-row:last-child { border-bottom: 0; }
.wv2-suggest-row:hover, .wv2-suggest-row:focus-within { background: var(--wv2-hover-bg); }
.wv2-suggest-item:focus { outline: none; }
/* The 🌐 count (65-explorer.js langCount); its room is kept while it loads, so the badges line up */
.wv2-suggest-langs, .wv2-suggest-langs:empty { display: inline-flex; justify-content: flex-end; min-width: 42px; }
.wv2-suggest-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* The English title beside a source suggestion: it gives way first */
.wv2-suggest-cite .wv2-suggest-title { flex: 1 1 auto; }
.wv2-suggest-source { flex: 0 1000 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wv2-fg-muted); font-size: 12px; }
.wv2-badge { flex: none; padding: 1px 6px; border-radius: 10px; font-size: 11px; }
.wv2-badge-high { background: var(--wv2-badge-high-bg); color: var(--wv2-badge-high-fg); }
.wv2-badge-mid { background: var(--wv2-badge-mid-bg); color: var(--wv2-badge-mid-fg); }
.wv2-badge-low { background: var(--wv2-badge-low-bg); color: var(--wv2-badge-low-fg); }
.wv2-suggest-status { padding: 12px 10px; color: var(--wv2-fg-muted); }
.wv2-suggest-hint { margin: 6px 0 0; color: var(--wv2-fg-muted); font-size: 12px; }

/* Terminal panel (67-terminal.js) */
.wv2-term-sash { flex: none; height: 4px; margin: -2px 0; z-index: 1; cursor: ns-resize; }
.wv2-term-sash:hover, .wv2-term-sash.wv2-dragging { background: var(--wv2-accent); }
.wv2-term-sash[hidden], .wv2-term-panel[hidden] { display: none; }
.wv2-term-panel { flex: none; display: flex; flex-direction: column; min-height: 100px; border-top: 1px solid var(--wv2-border); background: var(--wv2-bg); }
.wv2-term-header { flex: none; display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 8px; font-size: 12px; }
.wv2-term-heading { font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--wv2-fg-muted); margin-right: 6px; }
.wv2-term-tabs { display: flex; gap: 2px; overflow-x: auto; }
.wv2-term-tab { display: flex; align-items: center; gap: 2px; padding: 2px 4px 2px 8px; border-radius: var(--wv2-radius); cursor: pointer; white-space: nowrap; color: var(--wv2-fg-muted); }
.wv2-term-tab.wv2-active { background: var(--wv2-hover-bg); color: var(--wv2-fg); }
.wv2-term-tab-close { display: inline-flex; width: 18px; height: 18px; padding: 0; border: 0; background: none; color: inherit; cursor: pointer; border-radius: var(--wv2-radius); }
.wv2-term-tab-close:hover { background: var(--wv2-hover-bg); }
.wv2-term-body { flex: 1; min-height: 0; position: relative; }
.wv2-term { position: absolute; inset: 0; overflow-x: hidden; overflow-y: auto; padding: 4px 10px 10px; font-family: Consolas, 'D2Coding', 'Courier New', monospace; font-size: 13px; line-height: 1.45; cursor: text; }
.wv2-term[hidden] { display: none; }
.wv2-term-text { white-space: pre-wrap; word-break: break-all; }
.wv2-term-error { color: var(--wv2-danger); }
.wv2-term-dim { color: var(--wv2-fg-muted); }
.wv2-term-prompt { color: var(--wv2-link); white-space: pre; }
.wv2-term-line { display: flex; align-items: baseline; }
.wv2-term-line[hidden] { display: none; }
.wv2-term-input { flex: 1; min-width: 40px; padding: 0; border: 0; outline: none; background: none; color: inherit; font: inherit; }
.wv2-term-columns { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); column-gap: 16px; }
.wv2-term-entry { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wv2-term-folder { color: var(--wv2-link); font-weight: 600; }
.wv2-term-other { color: var(--wv2-fg-muted); }
.wv2-term-pre { margin: 2px 0; padding: 0; border: 0; background: none; white-space: pre-wrap; word-break: break-word; font: inherit; }
.wv2-term-help { display: flex; gap: 12px; }
.wv2-term-help-usage { flex: none; width: 260px; color: var(--wv2-link); }

/* Untitled tab while a translation streams in (58-untitled.js) */
.wv2-untitled-stream { flex: 1; min-height: 0; overflow: auto; margin: 0; padding: 12px 16px; white-space: pre-wrap; word-break: break-word; font-family: Consolas, 'D2Coding', 'Courier New', monospace; font-size: 13px; background: var(--wv2-bg); color: var(--wv2-fg); }
.wv2-untitled-stream[hidden] { display: none; }
/* 비교 of a supplemented page (59-supplement.js): what to check, then the wiki's own diff */
.wv2-compare { overflow: auto; padding: 12px 16px; background: var(--wv2-bg); color: var(--wv2-fg); }
.wv2-supplement-notes { margin: 0 0 12px; padding: 0 0 0 20px; list-style: disc; }
.wv2-compare table.diff { width: 100%; }
/* 출처 찾기 (59-cite.js) */
.wv2-cite { max-width: 860px; padding: 24px 32px 48px; line-height: 1.6; }
.wv2-cite h1 { margin: 0 0 4px; font-size: 20px; font-weight: 400; border: 0; font-family: inherit; color: var(--wv2-fg); }
.wv2-cite h2 { margin: 20px 0 4px; font-size: 14px; font-weight: 600; border: 0; font-family: inherit; color: var(--wv2-fg); }
.wv2-cite p { margin: 4px 0; }
.wv2-cite a { color: var(--wv2-link); }
.wv2-cite-intro, .wv2-cite-count, .wv2-cite-section, .wv2-cite-note { color: var(--wv2-fg-muted); }
.wv2-cite-section { font-size: 12px; }
.wv2-cite-note { font-size: 13px; }
.wv2-cite-error { color: var(--wv2-danger); }
.wv2-cite-quota { padding: 0 6px; font-size: 12px; color: var(--wv2-fg-muted); white-space: nowrap; }
.wv2-cite-status { position: relative; display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; margin: 12px 0; }
/* (the bar above the text it belongs to) */
.wv2-cite-status .wv2-loadbar { flex: 1 0 100%; }
.wv2-cite-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; margin: 8px 0; }
.wv2-cite-pick { display: flex; align-items: flex-start; gap: 8px; padding: 4px 6px; border-radius: var(--wv2-radius); cursor: pointer; }
.wv2-cite-pick:hover { background: var(--wv2-hover-bg); }
.wv2-cite-pick input, .wv2-cite-footnote input { flex: none; margin: 5px 0 0; }
.wv2-cite-pick .wv2-badge { margin-left: 6px; }
.wv2-cite-plain { background: var(--wv2-hover-bg); color: var(--wv2-fg-muted); }
.wv2-cite-card { margin: 0 0 12px; padding: 10px 14px; border: 1px solid var(--wv2-border); border-radius: var(--wv2-radius); }
.wv2-cite-card.wv2-cite-adopted { border-color: var(--wv2-accent); }
.wv2-cite-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.wv2-cite .wv2-cite-sentence { margin: 6px 0; font-size: 15px; }
.wv2-cite-evidence { margin: 8px 0; padding: 0 0 0 12px; border-left: 2px solid var(--wv2-border); }
.wv2-cite-evidence blockquote { margin: 0; padding: 0; border: 0; font-size: 13px; }
.wv2-cite-footnote { display: flex; align-items: flex-start; gap: 8px; margin: 6px 0; overflow-wrap: anywhere; }
.wv2-cite-done { display: inline-flex; align-items: center; gap: 4px; color: var(--wv2-plus); }

.wv2-page-banner .wv2-supplement-notes { margin: 4px 0 0; max-height: 9em; overflow: auto; }

/* Shown on the blank page after the UI is closed */
.wv2-reopen { margin: 1em 0; }
`;

WV.installStyles = () => {
	if (document.getElementById('wv2-styles')) return;
	const style = document.createElement('style');
	style.id = 'wv2-styles';
	style.textContent = WV.CSS + WV.NARROW_CSS;
	document.head.appendChild(style);
};
