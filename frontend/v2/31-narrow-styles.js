// CSS for narrow windows and touch screens, put after 30-styles.js. Everything is inside a media
// query (but for the parts that wide windows never show), so wide windows look the same with or
// without this file. The widths are WV.CONST.NARROW, as in 42-narrow.js.

WV.NARROW_CSS = `
/* Only narrow windows have these */
.wv2-shade, .wv2-status-pane, .wv2-status-short, .wv2-sheet-button { display: none; }
.wv2-in-menu { display: none !important; } /* listed by the ⋯ (WV.toolbarMore) */

/* A wide window shows and hides its sidebars with the buttons of the title bar */
@media (min-width: ${WV.CONST.NARROW.DRAWERS + 1}px) {
	.wv2-changes-close { display: none; }
	/* When the title bar gets full, the search box gives way before the buttons are too small to hit */
	.wv2-titlebar-button { min-width: 28px; }
}

/* The account button keeps its icon, so that the search box keeps its width */
@media (max-width: 1100px) {
	.wv2-account:not(.wv2-account-anon) > :is(.wv2-account-name, .wv2-account-arrow) { display: none; }
}

/* --- Up to ${WV.CONST.NARROW.DRAWERS}px: the sidebars are drawers over the tabs (WV.drawers) --- */
@media (max-width: ${WV.CONST.NARROW.DRAWERS}px) {
	.wv2-main { position: relative; }
	/* What lies high inside the tabs (toolbars, lists of suggestions) stays under the drawers */
	.wv2-editor-group { isolation: isolate; }
	.wv2-shade:not([hidden]) { display: block; position: absolute; inset: 0; z-index: 4; background: rgba(0, 0, 0, 0.4); }
	.wv2-main > .wv2-sidebar {
		position: absolute;
		top: 0;
		bottom: 0;
		left: 0;
		z-index: 5;
		width: min(340px, 86vw) !important; /* not the width of the sidebar (80-shell.js) */
		outline: none;
		box-shadow: var(--wv2-menu-shadow);
		animation: wv2-drawer-left 0.15s ease-out;
	}
	.wv2-main > .wv2-sidebar.wv2-changes { left: auto; right: 0; animation-name: wv2-drawer-right; }
	/* 탐색기 and 개요 each have a drawer of their own */
	.wv2-sidebar:not(.wv2-drawer-outline) > .wv2-outline { display: none; }
	.wv2-sidebar.wv2-drawer-outline > :is(.wv2-sidebar-header, .wv2-sidebar-body) { display: none; }
	.wv2-sidebar.wv2-drawer-outline > .wv2-outline { flex: 1; max-height: none; border-top: 0; }
	.wv2-drawer-outline .wv2-outline-header { padding: 0 12px 0 16px; cursor: default; }
	.wv2-drawer-outline .wv2-outline-chevron { display: none; }
	/* The titles of 탐색기 and 최근 바뀜 fold nothing here */
	.wv2-pane-toggle { display: none; }
	:is(.wv2-explorer-header, .wv2-changes-head) .wv2-outline-chevron { display: none; }
	.wv2-sidebar > .wv2-explorer-header { padding: 0 12px 0 16px; cursor: default; }
	.wv2-changes > .wv2-changes-head { padding: 0 6px 0 12px; }
	.wv2-changes-head, .wv2-changes-head > .wv2-outline-header { cursor: default; }
	/* The changes come first: what is under them scrolls in the rest */
	.wv2-changes-list { min-height: 45%; }
	.wv2-top:not(.wv2-collapsed) { flex-shrink: 1; min-height: 110px; }
	/* Room for the search box */
	.wv2-logo-text { display: none; }
	.wv2-search select { width: 88px; }
	/* Their buttons, at the left of the status bar */
	.wv2-status-pane { display: flex; }
}
/* The status bar has no room for everything: what stays is what is clicked or counted down */
@media (max-width: 767px) {
	.wv2-statusbar > :is(.wv2-article-count, .wv2-status-cursor) { display: none; }
	:is(.wv2-status-notif, .wv2-status-shortcuts) .wv2-status-long { display: none; }
}
@keyframes wv2-drawer-left { from { transform: translateX(-24px); } }
@keyframes wv2-drawer-right { from { transform: translateX(24px); } }
@media (prefers-reduced-motion: reduce) { .wv2-main > .wv2-sidebar { animation: none !important; } }

/* --- Up to ${WV.CONST.NARROW.PHONE}px: a phone --- */
@media (max-width: ${WV.CONST.NARROW.PHONE}px) {
	/* ☰, the search box, close */
	.wv2-titlebar { position: relative; height: 48px; padding: 0; }
	.wv2-titlebar > :is(.wv2-logo, .wv2-menubar, .wv2-switch-v1, .wv2-titlebar-button) { display: none; }
	.wv2-sheet-button { flex: none; display: flex; align-items: center; justify-content: center; width: 48px; height: 100%; padding: 0; border: 0; background: none; cursor: pointer; }
	.wv2-sheet-button .wv2-icon { width: 20px; height: 20px; }
	.wv2-sheet-button[aria-expanded="true"] { background: var(--wv2-titlebar-hover-bg); }
	.wv2-close { flex: none; width: 48px; }
	.wv2-close .wv2-icon { width: 20px; height: 20px; }
	.wv2-search { flex: 1; margin: 0; padding: 0; }
	.wv2-search :is(select, input) { height: 34px; }
	.wv2-search select { flex: none; width: 88px; }
	.wv2-search-field { position: static; flex: 1; width: auto; min-width: 0; }
	.wv2-search-dropdown { top: 100%; left: 0; right: 0; width: auto; max-height: 60vh; border-width: 0 0 1px; }

	/* The menus in one list */
	.wv2-sheet { top: 48px; left: 0; z-index: 40; width: min(320px, 100vw); max-height: calc(100% - 48px); overflow-y: auto; }
	.wv2-sheet .wv2-menu-entry { height: 42px; font-size: 14px; }
	.wv2-sheet .wv2-menu-shortcut { display: none; }
	.wv2-sheet .wv2-menu-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.wv2-sheet-title { font-weight: 600; }
	.wv2-sheet-title .wv2-icon { transition: transform 0.1s; }
	.wv2-sheet-title[aria-expanded="true"] .wv2-icon { transform: rotate(90deg); }
	.wv2-sheet-body { padding-left: 16px; }
	.wv2-sheet-body[hidden] { display: none; }
	.wv2-sheet-note { padding: 4px 14px 4px 28px; font-size: 12px; color: var(--wv2-fg-muted); }

	/* Page actions: the place of the title is theirs (개요 has the sections, the tab the title) */
	.wv2-tab-toolbar { height: 40px; padding: 0 8px; gap: 2px; justify-content: space-between; }
	.wv2-breadcrumb { display: none; }
	.wv2-tab-actions { min-width: 0; }
	.wv2-tab-action { height: 32px; padding: 0 8px; font-size: 13px; white-space: nowrap; }
	.wv2-tab-action.wv2-tab-action-translate { height: 32px; }
	.wv2-tab-modes { gap: 0; padding: 0; }
	.wv2-tab-more { flex: none; margin-left: auto; padding: 0 10px; }
	.wv2-tabbar { padding: 6px 0 0 6px; }

	/* The status bar becomes a row of buttons */
	.wv2-statusbar { height: 52px; padding: 0; align-items: stretch; justify-content: space-around; }
	.wv2-statusbar > :not(.wv2-status-pane, .wv2-status-notif) { display: none; }
	.wv2-statusbar > :is(.wv2-status-pane, .wv2-status-notif):not([hidden]) { position: relative; flex: 1 1 0; min-width: 0; flex-direction: column; justify-content: center; gap: 3px; padding: 0 2px; font-size: 11px; }
	.wv2-statusbar .wv2-status-item .wv2-icon { width: 20px; height: 20px; }
	.wv2-status-long { display: none; }
	.wv2-status-short { display: inline; }
	.wv2-status-count { position: absolute; top: 4px; left: calc(50% + 6px); min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; background: var(--wv2-selection-bg); color: var(--wv2-selection-fg); font-size: 10px; line-height: 16px; text-align: center; }
	.wv2-status-count.wv2-zero { display: none; }
}

/* --- A finger instead of a mouse, in windows of any width --- */
@media (pointer: coarse) {
	/* Safari zooms into text boxes with smaller letters, and stays there */
	#wv2-root :is(input:not([type="checkbox"], [type="radio"], [type="range"]), select, textarea) { font-size: 16px; }
	.wv2-source-editor :is(.cm-editor, .cm-scroller, .cm-content) { font-size: 16px !important; }

	/* What a mouse finds by pointing is always there */
	.wv2-outline-translate { display: inline-flex; align-items: center; height: 30px; padding: 0 10px; font-size: 12px; }
	.wv2-tab .wv2-tab-close { visibility: visible; }

	/* Lines of lists */
	.wv2-menu-entry { height: 42px; }
	.wv2-explorer-item { height: 42px; font-size: 14px; }
	.wv2-explorer-item.wv2-via-redirect { height: 50px; }
	.wv2-explorer-enter { padding: 0 12px 0 14px; }
	.wv2-explorer-ko { padding: 4px 6px; font-size: 11px; }
	button.wv2-explorer-langs { min-height: 34px; min-width: 40px; padding: 0 4px; }
	.wv2-outline-item { height: 40px; font-size: 14px; }
	.wv2-change, .wv2-top-list li { height: 36px; font-size: 14px; }
	.wv2-outline-header, .wv2-main .wv2-sidebar-header { height: 40px; font-size: 13px; }
	.wv2-outline-header { min-height: 40px; }
	.wv2-top, .wv2-pageinfo { min-height: 41px; }
	.wv2-pageinfo-body { flex-basis: 260px; }
	.wv2-pageinfo-list > div { height: 32px; }
	.wv2-pageinfo-foot { padding-bottom: 8px; }
	.wv2-changes-bar { height: 36px; }
	.wv2-changes-pending { height: 30px; padding: 0 12px; }
	.wv2-changes-close, .wv2-changes-out { width: 40px; height: 40px; }
	.wv2-suggest-item { min-height: 44px; }
	.wv2-welcome-links li { min-height: 36px; margin: 0; }
	.wv2-search-option { min-height: 44px; }
	.wv2-catedit-dropdown li { padding: 10px; }

	/* Tabs and the bar under them */
	.wv2-tabstrip { height: 46px; }
	.wv2-tab-new { width: 40px; height: 40px; margin: 6px 2px 0; padding: 12px; }
	.wv2-tab { padding-right: 2px; gap: 2px; }
	.wv2-tab-close { width: 36px; height: 36px; padding: 10px; }
	.wv2-tab-toolbar { height: 44px; }
	.wv2-tab-action, .wv2-tab-action.wv2-tab-action-translate { min-width: 34px; height: 36px; justify-content: center; }
	.wv2-crumb { height: 34px; }
	.wv2-tab-langs button { height: 34px; }

	/* Buttons and boxes */
	.wv2-input, .wv2-explorer .wv2-input, .wv2-special-input, .wv2-special-select { height: 36px; }
	.wv2-button, .wv2-shortdesc .wv2-button { height: 36px; padding: 0 12px; }
	.wv2-icon-button, .wv2-shortdesc .wv2-icon-button { width: 36px; height: 36px; }
	#wv2-root .wv2-wl-star, #wv2-root .wv2-saved-marks .wv2-wl-star { width: 36px; height: 32px; }
	.wv2-check, .wv2-special-check, .wv2-switch, .wv2-create-page { min-height: 36px; }
	.wv2-missing-others .wv2-link-button, .wv2-missing-uploads a { line-height: 32px; }
	.wv2-sister-links .wv2-link-button, .wv2-sister-title { line-height: 32px; }
	.wv2-sister-jump { line-height: 32px; }
	.wv2-sister-all { min-height: 32px; }
	.wv2-topviewed-table :is(th, td) { padding-top: 9px; padding-bottom: 9px; }
	.wv2-special-rows .wv2-hist-row { padding: 8px 0; }
	.wv2-rc-chip button { width: 36px; height: 34px; }
	.wv2-rc-chip { border-radius: 18px; }
	.wv2-rc-actions > * { line-height: 32px; }
	:is(.wv2-uc-links, .wv2-uc-ranges) a { line-height: 32px; }
	.wv2-hist-rows { --wv2-hist-pick: 32px; }
	:is(.wv2-hist-pick, .wv2-hist-toggle) { height: 32px; margin: -6px 0; }
	.wv2-hist-toggle .wv2-icon { width: 16px; height: 16px; }
	.wv2-hist-check { width: 18px; height: 18px; }
	.wv2-hist-links > *, .wv2-hist-tools :is(a, button, span:not(.wv2-hist-narrow)), .wv2-hist-who > a { line-height: 32px; }
	.wv2-hist-tag { line-height: 26px; border-radius: 14px; padding: 0 10px; }
	:is(.wv2-check, .wv2-special-check) input { width: 18px; height: 18px; }
	.wv2-seg-button { height: 40px; }
	.wv2-lead-box { height: 36px; }
	.wv2-lead-icon { width: 38px; }
	.wv2-lead-icon .wv2-icon { width: 16px; height: 16px; }
	.wv2-lang-edit { width: 34px; height: 34px; }
	.wv2-catbar { align-items: center; }
	.wv2-catbar-item { line-height: 26px; padding: 0 10px; border-radius: 14px; }
	.wv2-catbar-edit, .wv2-catbar-toggle { width: 34px; height: 34px; }
	.wv2-catedit-chip { min-height: 34px; }
	.wv2-catedit-x { width: 34px; height: 32px; }
	.wv2-cite-pick { padding: 10px 6px; }
	.wv2-notif-dot { width: 32px; height: 32px; margin: -4px -8px 0 0; }
	.wv2-notif-link { min-height: 32px; }
	.wv2-term-header { height: 40px; }
	.wv2-term-tab { height: 34px; }
	.wv2-term-tab-close { width: 30px; height: 30px; align-items: center; justify-content: center; }
	/* (not the icons over an editor's text: they would cover the line) */
	:is(.wv2-wiki-html, .wv2-search-actions) .wv2-section-icon { width: 32px; height: 32px; }

	/* Borders to drag: wider, and dragged instead of scrolled */
	.wv2-sash, .wv2-outline-sash, .wv2-term-sash { touch-action: none; }
	.wv2-sash { width: 12px; margin-left: -6px; margin-right: -6px; }
	.wv2-outline-sash { top: -6px; height: 12px; }
	.wv2-term-sash { height: 12px; margin: -6px 0; }
	.wv2-tab, .wv2-explorer-item { -webkit-touch-callout: none; }
}
@media (pointer: coarse) and (min-width: ${WV.CONST.NARROW.PHONE + 0.02}px) {
	.wv2-statusbar { height: 38px; }
}

/* --- A phone again: what is inside the tabs, and the popups --- */
@media (max-width: ${WV.CONST.NARROW.PHONE}px) {
	/* The preview takes the place of the editor (WV.sourcePreview) */
	.wv2-source-split:has(> .wv2-source-preview:not([hidden])) > .wv2-source-pane { display: none; }
	.wv2-source-preview { border-left: 0; }

	/* Narrower margins */
	.wv2-wiki-page { padding: 12px 16px 40px; }
	.wv2-catbar { padding-left: 16px; }
	:is(.wv2-special-page, .wv2-search-page, .wv2-cite) { padding: 16px 16px 40px; }
	.wv2-welcome { padding: 24px 16px; }
	.wv2-welcome h1 { font-size: 24px; }
	.wv2-placeholder { margin: 32px auto; padding: 0 16px; }
	.wv2-page-banner { flex-wrap: wrap; }
	.wv2-page-banner > span { flex: 1 1 200px; }
	.wv2-wiki-titlebar { flex-wrap: wrap; row-gap: 6px; padding-bottom: 6px; }
	.wv2-shortdesc { margin-top: -2px; }
	.wv2-shortdesc-line:has(> .wv2-shortdesc-input) { flex-wrap: wrap; }
	.wv2-shortdesc .wv2-shortdesc-input { flex: 1 1 100%; }
	.wv2-pref-item { grid-template-columns: 1fr; }

	/* Text of pages. (:where: styles of templates come first) A table wider than the window
	   scrolls by itself instead of moving the whole page */
	.wv2-wiki-html { overflow-wrap: break-word; }
	:where(.wv2-wiki-html) table:not(:where(.wv2-wiki-html table table)) { display: block; width: fit-content; max-width: 100%; overflow-x: auto; }
	.wv2-wiki-html .mw-parser-output > div:has(> table) { overflow-x: auto; } /* tables whose template insists on its own layout */
	.wv2-wiki-html :is(.infobox, .infobox_v2, .infobox_v3) { float: none !important; clear: both; width: auto !important; max-width: 100%; margin: 0 auto 1em !important; }
	.wv2-wiki-html img { max-width: 100%; height: auto; }
	.wv2-wiki-html table img { max-width: none; }
	.wv2-wiki-html pre { overflow-x: auto; }
	/* Pictures stand alone: the text beside one would be a word wide */
	.wv2-wiki-html :is(figure[typeof~="mw:File/Thumb"], figure[typeof~="mw:File/Frame"], .thumb.tright, .thumb.tleft) { float: none; clear: both; margin: 0.8em auto; }
	.wv2-wiki-html .thumbinner { max-width: 100%; box-sizing: border-box; margin: 0 auto; }
	.wv2-compare table.diff { min-width: 600px; }
	.wv2-hist-bar { padding: 8px 12px; }
	.wv2-hist-sides { grid-template-columns: 1fr; gap: 6px; }

	/* Popups come up from the bottom, in full width */
	.wv2-menu.wv2-lang-menu, .wv2-notif-popup {
		left: 0 !important;
		right: 0 !important;
		top: auto !important;
		bottom: var(--wv2-keyboard, 0px) !important;
		width: auto;
		max-width: none;
		max-height: min(70%, 560px);
		border-width: 1px 0 0;
		box-shadow: 0 -4px 24px rgba(0, 0, 0, 0.3);
	}
	.wv2-crumb-menu { max-width: calc(100vw - 8px); }
	.wv2-links-foot { flex-wrap: wrap; row-gap: 2px; }

	.wv2-term-help { flex-direction: column; gap: 0; }
	.wv2-term-help-usage { width: auto; }
	.wv2-term-heading { display: none; }
	/* While the keyboard takes half of the screen (WV.keyboard) */
	.wv2-typing > .wv2-statusbar { display: none; }
}
`;
