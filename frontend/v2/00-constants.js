/**
 * WikiVault v2 frontend
 *
 * Runs on Special:BlankPage/WikiVault (특수:빈문서/WikiVault) only. v1 (core.js)
 * is untouched: the floating button keeps opening v1.
 *
 * The server (server/src/services/v2ScriptService.js) serves shared/auth.js
 * followed by every file of this folder in file-name order, joined into one
 * script; gadget.js runs it as new Function('WIKIVAULT_MAIN_URI', code)(MAIN_URI).
 * No build step: saving a file on the server is enough to deploy.
 * All files share one function scope; everything lives on the WV object.
 *
 * Files
 * 00-constants.js   Constants, wiki list, storage keys
 * 10-util.js        DOM builder, icons, storage, events
 * 20-uri.js         wiki:// local:// cloud:// wv:// identifiers
 * 21-wiki-list.js   Which Wikipedias are offered (pinned 4, recent, sitematrix list)
 * 22-wiki-api.js    mw.Api / mw.ForeignApi per wiki, siteinfo cache, API errors
 * 23-drafts.js      Drafts of unsaved tabs, local folder handle (IndexedDB)
 * 24-login.js       The WikiVault login (OAuth) and the event when it changes
 * 25-title-path.js  Title <-> file path mapping (pure; tested in frontend/tests/v2)
 * 26-spaces.js      Space interface, wiki space
 * 27-file-spaces.js Local space (a folder of this computer), cloud space (WikiVault server)
 * 29-category-sort.js  Category member groups (first letters) and count lines (pure; tested)
 * 29-category-text.js  Category links in wikitext: find, take out, change, add; edit summaries (pure; tested)
 * 29-changes-filter.js  Filters of the 최근 바뀜 tab: what is asked for, what is sorted out here (pure; tested)
 * 29-contribs-filter.js  Search of the 기여 tab and its links about the user, by rights (pure; tested)
 * 29-log-text.js    Search of the 기록 tab, what a log entry says and allows, by rights (pure; tested)
 * 29-abuse-log-text.js  Search of the 편집 필터 기록 tab, filters set off by one edit put together (pure; tested)
 * 29-cite-text.js   Sentences without a source in a Korean page, putting footnotes behind them (pure; tested)
 * 29-history-text.js  Days, years and months of a page's history, which revisions can be undone together (pure; tested)
 * 29-missing-page-text.js  Pages that do not exist: what their tab opens with, the same thing in other Wikipedias (pure; tested)
 * 29-page-info.js   Lines of 문서 정보, addresses of the XTools API (pure; tested)
 * 29-recent-changes.js  Rows of the 최근 바뀜 sidebar, most viewed articles (pure; tested)
 * 29-search-text.js  Words of a search: its namespace in the wiki's own name, results of sister projects (pure; tested)
 * 29-short-desc-text.js  {{Short description}} in wikitext, edit summaries (pure; tested)
 * 29-shortcuts-text.js  Links of 바로 가기 out of the wiki's own table (pure; tested)
 * 29-supplement-text.js  Putting translated additions into a Korean page: places, footnotes, categories (pure; tested)
 * 29-welcome-cards.js  What the cards of the welcome tab show: pages, sentences, drafts (pure; tested)
 * 30-styles.js      CSS
 * 31-narrow-styles.js  CSS for narrow windows and touch screens, after the rest
 * 40-dialogs.js     OOUI dialogs inside the full-screen UI
 * 41-menu.js        Menu bar, its ☰ on phones
 * 42-narrow.js      Narrow windows and touch screens: real width, sidebars as drawers, ⋯ of the page toolbar, keyboard
 * 45-browser-guards.js  No leaving by the browser's back button, no browser context menu, no dragging of the interface
 * 46-context-menu.js  WikiVault's own context menu: 잘라내기 / 복사 / 붙여넣기, and links; also draws those of the tabs and the explorer
 *   47-edit-bar.js    편집 in the menu bar: the same, 실행 취소, 찾기, 바꾸기, 모두 선택…
 * 50-tabs.js        Tabs and their context menu, URL hash, beforeunload
 * 51-tab-views.js   Tab contents (placeholder for types not built yet)
 * 52-category-edit.js  Editing the categories of a page in the category bar of its tab, after HotCat
 * 52-category-list.js  Members of category pages (하위 분류 / 문서 / 미디어) under their text
 * 52-file-media.js  File pages (파일:): the file itself above the text, Commons' description for shared files
 * 52-global-user.js  User pages a wiki has not itself: Meta's global one, as the wiki shows it
 * 52-missing-page.js  Pages that do not exist: a button that makes them, their log, pages of other Wikipedias to translate
 * 52-missing-user.js  User pages that do not exist: whether the account does, a button that makes the page
 * 52-short-desc.js  짧은 설명 under the title of a page tab: Wikidata's (enwiki: the page's), edited in place
 * 52-wiki-html.js   Rendered wiki HTML (action=parse), explorer preview tab
 * 53-source-editor.js  Wikitext editor (the wiki's CodeMirror, or a textarea)
 * 54-edit-notices.js   ⚠ in the source editor's toolbar: the page's edit notices, as the visual editor shows them
 * 54-frame-editor.js   kowiki's own editors in an iframe
 * 54-section-icons.js  ✎ / 번역 icons beside the section headings, also over the text of the editors
 * 54-visual-frame.js   The visual editor (veaction=edit), sharing its text with the source editor
 * 54-visual-hosted.js  The same for texts that are no page of kowiki (untitled tabs), on an empty page
 * 54-visual-other-wiki.js  … and for pages of another Wikipedia (enwiki): kowiki's editor, that wiki's content
 * 55-link-priority.js  링크 중요도: links without a Korean page marked in read mode of other Wikipedias' pages
 * 55-new-topic.js   New topic tab (새 주제 links of kowiki): the wiki's new topic tool in an iframe
 * 55-reply.js       [답변] after the comments of discussion pages: the wiki's reply tool in an iframe under the comment
 * 55-page-marks.js  ☆ (주시) and the bookmark (저장된 항목) in the bar of a page
 * 55-page-tools.js  The bar under the tabs for a wiki page: its own tab and its 역사 tab
 * 55-wiki-page.js   Wiki page tab: read / source / visual, saving, conflicts, 모두 저장
 * 56-search.js      Search tab (list=search): images, sister projects, making the page that is missing
 * 56-special-lists.js  Often used special pages drawn from the API (가리키는문서, 알림)
 * 56-special-move.js  특수:이동/문서: a form that moves the page through the API
 * 56-special-revisions.js  What the 역사, 최근 바뀜 and 기여 tabs have in common: users, summaries, tags, 감사 표현 / 편집 취소
 * 56-special-stream.js  What the 최근 바뀜 and the log tabs have in common: loading, 실시간 업데이트, rows grouped
 * 56-special.js     Special page tabs: framed, API lists, or the page's HTML (most send X-Frame-Options: DENY)
 * 56-title-list.js 제목 목록: the titles of search results, one per line, to copy
 * 56-top-viewed.js  많이 본 문서 tab: kowiki's most viewed articles of a day or month, by access method
 * 57-changes-tab.js  최근 바뀜 tab: filters, namespaces, 실시간 업데이트, changes unfolded under their row
 * 57-linked-changes.js  링크 최근 바뀜 tab: the same for the pages a page links to, or that link to it
 * 57-log-tab.js     기록 tab: logs by kind, user, page, period; what can be done from an entry
 * 57-abuse-log.js   편집 필터 기록 tab: edits that set off a filter, and what was in them
 * 57-contributions.js  기여 tab: edits of a user or an IP range, its search, links about the user, 새 기여
 * 57-file-page.js   Local / cloud file tab: CodeMirror + preview, saving without a summary, conflicts
 * 57-history.js     역사 tab: revisions of a page, moving through them, years and months in the 개요
 * 57-history-actions.js  … undo, rollback, thanks, change tags, hiding revisions, IP addresses of temporary accounts
 * 57-history-page.js  … the page's tools in the bar of the 역사 tab
 * 57-new-pages.js   새 문서 tab: pages just made, what they lack (분류, links to them …), how they begin
 * 57-saved-pages.js  저장된 항목 tab: the wiki's saved pages and their 모음집
 * 57-watchlist.js   주시문서에 대한 바뀜 목록 tab: 최근 바뀜 of the watched pages, what was seen, 주시 해제
 * 57-revision-view.js  Diffs from the API; 특수:차이 and 특수:고유링크 of other wikis
 * 58-untitled.js    Untitled tabs (새 페이지, translations), save as (place picker, attribution)
 * 59-cite.js        출처 찾기 tab: footnotes of the linked English article for sentences without a source
 * 59-suggestions.js What to do next: pages to translate, sentences without a source (welcome tab, 61-next-card.js)
 * 59-supplement.js  기존 한국어 문서 보강: only what a Korean page lacks is translated and added to it
 * 59-translate-quota.js  AI translations and searches for sources left today (status bar)
 * 59-translate.js   Translation of other Wikipedias' pages into Korean (server AI, streamed into an untitled tab)
 * 60-welcome.js     Welcome tab: 추천 카드 (one page to translate, one sentence without a source) or 전체 목록
 * 61-next-card.js   Bar over a page: another suggestion once an article was published, how a saved translation becomes one
 * 64-page-info.js   문서 정보 at the bottom of the right sidebar: XTools' statistics of the active tab's page
 * 64-recent-changes.js  최근 바뀜 sidebar (right): live recent changes of kowiki, most viewed articles
 * 65-explorer.js    Explorer (sidebar)
 * 66-term-fs.js     Terminal paths across spaces (kowiki:/일반/컴퓨터.wiki, local:/...)
 * 67-terminal.js    Terminal panel, line input, questions
 * 68-terminal-commands.js  Terminal commands: cd ls cat vi mv cp ... and Tab completion
 * 69-delete.js      Delete dialog of wiki page tabs: delete now, or request a speedy deletion
 * 69-protect.js     Protect dialog of wiki page tabs (and the terminal's pp)
 * 69-short-desc-langs.js  짧은 설명 from another language's on Wikidata, machine-translated into Korean
 * 70-shortcuts.js   바로 가기: kowiki's community links in a box of the status bar, and in the ☰
 * 70-status-popup.js  Boxes of the status bar: the box itself, and the one with numbers and a refresh icon
 * 70-statusbar.js   Status bar (article counts of kowiki, cursor Ln/Col, AI used today, notification counts)
 * 71-notifications.js Notification boxes of the status bar (Echo alerts / notices)
 * 72-preferences.js 파일 → 기본 설정 (AI / 일반 설정, shared with v1)
 * 73-publish.js     일반 문서로 게시 (move a reviewed translation to an article, interwiki)
 * 74-account.js     Account button in the title bar: WikiVault login, own user page, talk page, contributions, saved pages, watchlist
 * 75-searchbox.js   Search box in the title bar (autocomplete)
 * 80-shell.js       Full-screen layout, open/close, menu definitions, Ctrl+S
 * 99-bootstrap.js   Startup (must be last)
 */

/* global WIKIVAULT_MAIN_URI */

const WV = {};

WV.CONST = {
	VERSION: '2.0.0',
	MAIN_URI: (typeof WIKIVAULT_MAIN_URI === 'string' && WIKIVAULT_MAIN_URI) || 'https://tedbot.toolforge.org',
	API: {
		SUGGESTED_PAGES: '/api/get-suggested-pages',
		CLOUD: '/api/v2/cloud/',
		INFO: '/api/v2/info',
		ARTICLE_COUNT: '/api/v2/article-count',
		TRANSLATE: '/api/translate',
		TRANSLATE_QUOTA: '/api/translate/quota',
		// v1's legacy machine translation (Google): 제목 번역하기 and 고속 번역 (59-translate.js)
		FAST_TRANSLATE: '/api/fast-translate',
		CITE: '/api/v2/cite/', // 출처 찾기 (59-cite.js)
		CITE_QUOTA: '/api/v2/cite/quota',
		STATS_SCRIPT: '/api/stats/app.js'
	},
	// kowiki's most viewed articles of last month: 환영합니다 → 유용한 링크 (as in v1), and
	// 위키미디어 통계 in the tab 많이 본 문서 (56-top-viewed.js)
	TOP_VIEWED_URL: 'https://stats.wikimedia.org/#/ko.wikipedia.org/reading/top-viewed-articles/normal|table|last-month|(access)~desktop*mobile-app*mobile-web|daily',
	// Texts to read: page text (read mode, both previews, fetched special pages), lists of
	// special pages, search results, a translation being written, 비교, 출처 찾기. They can be selected
	// (30-styles.js) and have 복사 in the context menu (46-context-menu.js).
	READABLE: '.wv2-wiki-page, .wv2-special-body, .wv2-search-page, .wv2-untitled-stream, .wv2-compare, .wv2-cite',
	// The tool runs on kowiki only; other wikis are opened in tabs.
	HOME_WIKI: 'kowiki',
	// Statistics page of WikiVault on the home wiki (drawn by gadget.js there). In v2 it
	// opens as a tab (WV.StatsFrame in 56-special.js): the page itself cannot be framed,
	// so its script runs in a frame of STATS_HOST_PAGE, which can.
	STATS_PAGE: '특수:빈문서/WikiVault/Statistics',
	WIKI_STATISTICS_PAGE: '특수:통계', // the wiki's own (status bar)
	STATS_SUBPAGE: 'WikiVault/Statistics',
	STATS_HOST_PAGE: '특수:검색',
	// Wikis that can be opened (explorer, search, terminal spaces, tabs). Every entry:
	//   host, lang (interwiki prefix and editor language), label.
	// speedy (optional): how a speedy deletion is requested on that wiki (69-delete.js, design §7.2).
	//   Wikis without it offer only direct deletion (to users with the delete right).
	//   tracking: template every request transcludes (prop=templates: already requested?)
	//   tag(code, detail) / custom(text, detail): wikitext put at the very top of the page
	//   summary(label): edit summary of the tagging edit
	//   notify: tell the page's creator (enwiki convention), with db-<code>-notice
	// Reason presets come from the wiki itself (MediaWiki:Deletereason-dropdown).
	// localShortDesc: pages have their own {{Short description|…}} (52-short-desc.js);
	//   elsewhere the short description is the Wikidata item's.
	// visual: namespaces whose pages can be edited in the visual editor too, as on the wiki
	//   itself (its wgVisualEditorConfig.namespaces); 54-visual-other-wiki.js. kowiki needs none.
	// searchMedia: false = no 멀티미디어 among the sister projects of a search (56-search.js),
	//   as the wiki itself asked for ($wgCirrusSearchCrossProjectShowMultimedia)
	// categories: the wiki's own HotCat settings (52-category-edit.js), from its
	//   MediaWiki:Gadget-HotCat.js and /local_defaults; all optional.
	//   redirect / disambig: the category that marks category redirects / disambiguation categories
	//   uncat: the template asking for categories; blocked: categories only templates put in
	//   minor: false = a single change is no minor edit; skip(title, ns): pages left out
	WIKIS: {
		kowiki: {
			host: 'ko.wikipedia.org',
			lang: 'ko',
			label: '한국어 위키백과',
			categories: {
				redirect: '위키백과 분류 넘겨주기',
				disambig: '동음이의어 분류',
				uncat: /\{\{\s*(?:분류[\s_]*(?:필요|없음)|[Uu]ncategorized)\s*(?:\|[^{}]*)?\}\}/,
				// 초안, and 사랑방: its categories are not to be touched, as its source says
				skip: (title, ns) => ns === 118 || /^위키백과:사랑방(?: \(기술\))?$/.test(title)
			},
			speedy: {
				tracking: '틀:삭제 신청',
				// 풀기: lets the template fill in 신청자 (틀:삭제 신청/설명문서)
				tag: (code, detail) => '{{풀기:삭제 신청|' + code + (detail ? '|상세=' + WV.escapeParam(detail) : '') + '}}',
				custom: (text, detail) => '{{풀기:삭제 신청|1=' + WV.escapeParam(text) + (detail ? '|상세=' + WV.escapeParam(detail) : '') + '}}',
				summary: (label) => '빠른 삭제 신청: ' + label,
				notify: false
			}
		},
		enwiki: {
			host: 'en.wikipedia.org',
			lang: 'en',
			label: '영어 위키백과',
			localShortDesc: true,
			searchMedia: false,
			categories: {
				redirect: 'Wikipedia soft redirected categories',
				disambig: 'Disambiguation categories',
				uncat: /\{\{\s*(?:[Uu]ncat(?:egori[sz]ed)?|[Nn]ocat|[Cc]ategori[sz]e)\s*(?:\|[^{}]*)?\}\}/,
				blocked: /\b[Ss]tubs?$|^[Ss]tubs?\b|\b[Dd]isambiguation pages$|^[Rr]edirect(?:s|ed)?\b/,
				minor: false
			},
			visual: [0, 2, 6, 12, 14, 100, 118, 1728],
			speedy: {
				tracking: 'Template:Db-meta',
				tag: (code) => '{{db-' + code.toLowerCase() + '}}',
				custom: (text) => '{{db|1=' + WV.escapeParam(text) + '}}',
				summary: (label) => 'Requesting speedy deletion: ' + label,
				notify: true
			}
		},
		// Other language editions: read, edit, move, delete, protect with the user's own
		// rights there, and translation into Korean (59-translate.js).
		zhwiki: { host: 'zh.wikipedia.org', lang: 'zh', label: '중국어 위키백과', categories: { redirect: '已重定向的分类' } },
		jawiki: { host: 'ja.wikipedia.org', lang: 'ja', label: '일본어 위키백과' }
		// Any other Wikipedia is added when first used (21-wiki-list.js)
	},
	STORAGE_KEYS: {
		WORD_WRAP: 'wikivault2_word_wrap',
		SEARCH_IMAGES: 'wikivault2_search_images',
		SYNTAX_HIGHLIGHT: 'wikivault2_syntax_highlight',
		EXPLORER_VISIBLE: 'wikivault2_explorer_visible', // the left sidebar
		EXPLORER_COLLAPSED: 'wikivault2_explorer_collapsed',
		SIDEBAR_WIDTH: 'wikivault2_sidebar_width',
		SOURCE_PREVIEW: 'wikivault2_source_preview',
		LINK_PRIORITY: 'wikivault2_link_priority',
		TERMINAL_HISTORY: 'wikivault2_terminal_history',
		TERMINAL_HEIGHT: 'wikivault2_terminal_height',
		UNTITLED_NEXT: 'wikivault2_untitled_next',
		SAVE_PLACE: 'wikivault2_save_place',
		OUTLINE_HEIGHT: 'wikivault2_outline_height',
		OUTLINE_COLLAPSED: 'wikivault2_outline_collapsed',
		RECENT_TABS: 'wikivault2_recent_tabs',
		CHANGES_VISIBLE: 'wikivault2_changes_visible', // the right sidebar
		CHANGES_COLLAPSED: 'wikivault2_changes_collapsed',
		CHANGES_WIDTH: 'wikivault2_changes_width',
		CHANGES_BOTS: 'wikivault2_changes_bots',
		CHANGES_WIKIDATA: 'wikivault2_changes_wikidata',
		CHANGES_TAB: 'wikivault2_changes_tab', // wiki -> filter, as the query of 특수:최근바뀜
		CHANGES_TAB_LIVE: 'wikivault2_changes_tab_live',
		WATCHLIST_TAB: 'wikivault2_watchlist_tab', // the same of 특수:주시문서목록
		WATCHLIST_TAB_LIVE: 'wikivault2_watchlist_tab_live',
		LINKED_TAB_LIVE: 'wikivault2_linked_tab_live',
		LOG_TAB_LIVE: 'wikivault2_log_tab_live',
		LOG_TAB_GROUPED: 'wikivault2_log_tab_grouped',
		ABUSE_LOG_LIVE: 'wikivault2_abuse_log_live',
		NEW_PAGES_LIVE: 'wikivault2_new_pages_live',
		NEW_PAGES_GROUPED: 'wikivault2_new_pages_grouped',
		WELCOME_VIEW: 'wikivault2_welcome_view', // 'cards' | 'list'
		TOP_ARTICLES: 'wikivault2_top_articles',
		TOP_ARTICLES_COLLAPSED: 'wikivault2_top_articles_collapsed',
		PAGE_INFO_COLLAPSED: 'wikivault2_page_info_collapsed',
		SHORTCUTS: 'wikivault2_shortcuts' // { time, sections } as last read
	},
	// 파일 → 최근 항목 열기: as many as VS Code's Open Recent menu shows (MAX_MENU_RECENT_ENTRIES)
	RECENT_TABS_MAX: 10,
	SIDEBAR: { MIN: 200, MAX: 600, DEFAULT: 300 },
	// 최근 바뀜 sidebar (64-recent-changes.js)
	CHANGES: {
		MIN: 240, MAX: 480, DEFAULT: 260,
		// Until the user shows or hides it: shown in windows at least this wide
		WIDE_WINDOW: '(min-width: 1280px)',
		REFRESH_MS: 10 * 1000,
		MAX_WAIT_MS: 5 * 60 * 1000,      // longest wait after errors
		FULL_REFRESH_MS: 5 * 60 * 1000,
		OVERLAP_MS: 60 * 1000,
		LIMIT: 50,
		// Wikidata edits come many times faster than the wiki's own: asked for apart, and fewer
		WIKIDATA_LIMIT: 20,
		TOP_LIMIT: 10,
		TOP_RETRY_MS: 60 * 60 * 1000
	},
	// 최근 바뀜 tab (57-changes-tab.js)
	CHANGES_TAB: {
		LIVE_MS: 5 * 1000,       // 실시간 업데이트 (the wiki's own page: every 3 s)
		CHECK_MS: 30 * 1000,     // without it: only to say how many new ones there are
		MAX_WAIT_MS: 5 * 60 * 1000,
		ROUNDS: 5,               // requests of 500 changes at a time when they are sorted out here
		MAX_ROWS: 1000           // rows a list left open grows to by itself
	},
	// 주시문서에 대한 바뀜 목록 tab (57-watchlist.js): far fewer changes than on the whole wiki
	WATCHLIST_TAB: { LIVE_MS: 15 * 1000, CHECK_MS: 60 * 1000 },
	// 링크 최근 바뀜 tab (57-linked-changes.js): the wiki makes the whole page for every request
	LINKED_TAB: { LIVE_MS: 30 * 1000, CHECK_MS: 60 * 1000, MAX_LIMIT: 5000 },
	// 기록 and 편집 필터 기록 tabs (57-log-tab.js, 57-abuse-log.js)
	LOG_TAB: { LIVE_MS: 10 * 1000, CHECK_MS: 60 * 1000 },
	// 새 문서 tab (57-new-pages.js; LOG_TAB's times): most parts an answer about 50 pages is read in, and such requests at once
	NEW_PAGES: { PARTS: 6, AT_ONCE: 3 },
	// Widest windows (px) in which the sidebars are drawers over the tabs, and which get the
	// layout of a phone (31-narrow-styles.js, 42-narrow.js). Half a full HD screen (960) is a wide window.
	NARROW: { DRAWERS: 900, PHONE: 600 },
	OUTLINE: { MIN: 60, DEFAULT: 240, EXPLORER_MIN: 140 },
	// Address parameters of every page of kowiki shown in a frame, whatever the user's own
	// skin and device are:
	//   useskin: the skin whose menus are hidden there (WV.special.hideFrameSkin)
	//   useformat: phones get MobileFrontend's pages, where the visual editor never starts.
	//     It is for the one page only (no cookie), the rest of the wiki stays as it was.
	FRAME_PARAMS: { useskin: 'vector-2022', useformat: 'desktop' },
	// Above the skin (Vector's sticky header etc.) and below mw.notify (z-index 10000),
	// so wiki notifications still show on top. OOUI dialogs get their own window
	// manager inside the UI (40-dialogs.js), so they are not hidden behind it.
	Z_INDEX: 1000,
	NOTIFICATION_REFRESH_MS: 2 * 60 * 1000,
	// Translation priority, as the server sorts the 번역 제안 (wikiService.js): no
	// Korean page, and en/ja/zh all there → high, two of them → mid, else low.
	// The explorer and the page tabs show the same mark (65-explorer.js, WV.explorer.priority).
	SUGGEST_CATEGORIES: [
		{ key: 'bothJaZh', label: '중요도 높음', className: 'wv2-badge-high', icon: 'priorityHigh' },
		{ key: 'eitherJaZh', label: '중요도 보통', className: 'wv2-badge-mid', icon: 'priorityMid' },
		{ key: 'multiLang', label: '중요도 낮음', className: 'wv2-badge-low', icon: 'priorityLow' }
	],
	PRIORITY_LANGS: ['en', 'ja', 'zh']
};
