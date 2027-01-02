# WikiVault Frontend

The browser side of WikiVault: a user script for Korean Wikipedia (https://ko.wikipedia.org).

Only `gadget.js`, a small loader, is installed on the wiki. It downloads everything else from the WikiVault server when a page needs it. There is no build step.

## Features

| Screen | Where | What it does |
| --- | --- | --- |
| **v2** (default) | `Special:BlankPage/WikiVault` | Full-screen workspace in the style of VS Code |
| **v1** | A window over the current page | The original interface; translates from English Wikipedia only |
| **Statistics** | `Special:BlankPage/WikiVault/Statistics` | Statistics of translations and of finding sources, for users who were given access |

The floating button on every wiki page opens v2. Use "v1으로 전환" in v2 and "v2로 전환" in v1 to change which one it opens; the choice is kept per browser.

Main features of v2:

- **Pages in tabs**: read, edit (source or visual), move, protect and delete pages, with your own wiki account and rights
- **Translation**: any other Wikipedia into Korean, as a whole page or one section, opened as an unsaved tab to review. When a Korean page exists, it can be supplemented instead: only what it lacks is translated and added, and the changes are shown before they go to its edit tab; the edit that saves them gets the change tag `wikivault`. 번역 보강 in the tab of a Korean article that other Wikipedias have, too, starts this from the Korean side: choose the language, and the same dialog opens. The status bar shows how often you used the AI today; a click opens a box with how many translations and how many searches for sources are left, counted apart; the fast (machine) translation is not counted
- **Pages that do not exist**: an article that is not there yet offers a button that makes it, its earlier deletions and moves, and, on Korean Wikipedia, pages of other Wikipedias to translate (다른 언어에서 찾기): the original named by `{{임시링크}}`, items of Wikidata with that Korean name, or a search with the title translated by machine. When one of them has a Korean page already, a redirect is offered instead. A missing category has the button over its members; a missing file says where to upload it. Missing pages of the other namespaces open in the source editor at once, for those who may make them
- **Finding sources** (출처 찾기, in the toolbar of a Korean article): for sentences without a footnote, an AI looks for the same statement in the linked English, Japanese or Chinese article and offers its footnotes. You choose the language; sentences without a usable source can then be looked for in another one, which counts as another search. Sentences marked with `{{출처}}` are chosen first, also those written inside the template. You check the source and adopt it; the footnotes then go to the article's edit tab, unsaved, and the `{{출처}}` of those sentences is taken out unless the source covers only a part. It has its own daily limit, shown in its tab and in the AI box of the status bar. The edit that saves them gets the change tag `wikivault`. The welcome tab suggests articles tagged as needing sources (출처 제안)
- **Welcome tab** (환영합니다): 추천 카드 shows one page to translate and one real sentence without a source, each with a button that starts right away. The page to translate says whether Japanese or Chinese has it, and in how many languages it can be read (click for the list); 전체 목록 shows all suggestions. The one chosen last is remembered. Unsaved drafts are listed under 이어서 하기. Articles on living people, politics, crimes and the like are left out of the cards, but not of the list
- **What next**: when a translation is moved to an article with 일반 문서로 게시, or a supplement or footnotes of 출처 찾기 are saved in one, a bar over the page offers one more page to translate or sentence without a source, at random. It does not matter how you came to the page; ordinary edits and moves offer nothing. After a new translation is saved for review, the bar says how to publish it instead
- **Spaces**: wiki pages, a folder on your computer (Chrome or Edge), and private cloud files on the WikiVault server
- **Link priorities** (링크 중요도, in the toolbar of pages of other Wikipedias): marks the links to articles without a Korean page with their translation priority, all at once. A link to a section of a page that Korean Wikipedia has gets its own mark. The button is remembered
- **What links here** (가리키는 문서, in the toolbar of a page and the explorer's menu): the pages linking to a page in a popup: all, those with the link in their own text, redirects, and those that have it only from a template. 제목 복사 copies the titles of the list shown, one per line
- **Sidebars**: the two buttons in the title bar (or 보기) show and hide the left sidebar (탐색기, 개요) and the right one (최근 바뀜, 많이 본 문서, 문서 정보) as a whole; a click on a section's title folds only that section. Both are remembered. In windows up to 900px wide the sidebars are drawers, opened from the status bar
- **Recent changes** (최근 바뀜): live in the right sidebar; the icon beside its title opens them as a tab with the filters of `Special:RecentChanges` (quality and intent predictions, experience of the user, bots, latest revisions, kinds of changes, tags, period), its namespaces, and live updates (실시간 업데이트). Changes can be grouped by page (문서별로 묶기) and unfolded under their row, where an edit can also be undone; 감사 표현 (thanks) and, for those who may, 일괄 되돌리기 (rollback) are at the right end of the row. The filters are remembered for each wiki
- **New pages** (`Special:NewPages`): a tab with the search of the wiki's own page (namespace, user, tags, size, what is hidden, patrol marks for those who may see them) and live updates. 손볼 곳 finds new articles without a category, without links to them, without a Wikidata item, marked as lacking sources or up for deletion; every row says which of these it is. Unfolded, a row shows how the article begins. 사용자별로 묶기 folds what one user made on a day into one line. 옮겨 온 문서도 (off at first) adds articles written as a user page or a draft and then moved, as WikiVault publishes translations
- **Related changes** (`Special:RecentChangesLinked`): the same tab for the pages a page links to, those that link to it, or the members of a category. Also in the ☰ of a page
- **Logs** (`Special:Log`): a tab with the search of the wiki's own page (kind of log and of action, user, target, tags, what is left out of all logs) plus a period, namespaces and live updates. Every entry says in words how long a block or protection is for, which groups changed, and so on; what can be done from there (move back, unblock, restore …) is shown to those who may. 이어진 작업 묶기 folds the same work done many times in a row into one line. Also in the ☰ of a page
- **Edit filter log** (`Special:AbuseLog`): a tab where an edit that set off several filters is one row. Filters are picked by description, and results by what the filter did and whether the edit was saved. Unfolded, a row shows the edit itself, for an unsaved one the text that was meant to be saved (to users who may see details)
- **Watchlist and saved pages**: ☆/★ and a bookmark over every page watch it and save it on the wiki. The account menu opens the changes of watched pages (`특수:주시문서목록`, with the filters of Recent changes and what was not seen yet) and the saved pages of all Wikipedias with their collections (`특수:Saved`) as tabs
- **Contributions** (`특수:기여`) of a user, an IP address or an IP range on every wiki: the search of `Special:Contributions` (namespaces, tag, period, latest revisions, new pages, minor edits, predictions), rows that unfold with the changes as in the history, and the wiki's links about the user (talk, block, logs, uploads, deleted and global contributions, rights, mass deletion, global account, edit filter log), each only for those who may use it. Blocks and global locks are shown on top; one's own page has `+ 새 기여` (new page, translation, file).
- **Most viewed articles** (많이 본 문서, the icon beside that title in the right sidebar): up to about 1,000 articles of Korean Wikipedia for a day or a month, with the views from the desktop site, the mobile app and the mobile site, each of which can be left out
- **Search**: works as Wikipedia's own. Namespaces may be typed by any of their names (`사:`, `User:`), a missing page can be made from the results, and the best result of each sister project is in a card under them, with a link to all its results. The icons beside each title open the page in the source editor (편집) or its history (역사). The images beside the results can be turned off (그림 표시, kept in the browser)
- **Titles of search results** (제목 목록, in the toolbar of a search tab): the titles one per line, to copy; 모두 가져오기 gets up to 10,000 of them
- **Shortcuts** (바로 가기, at the left of the status bar; on phones in the ☰ menu): Korean Wikipedia's own links to help, community, discussion and request pages, as `Special:RecentChanges` lists them under 다른 검토 도구. They are read from `MediaWiki:Recentchangestext` once a day
- **Explorer, outline, search and terminal**: type `help` in the terminal to list its commands

## Installation

You need a running WikiVault server, reachable over HTTPS. See [`server/README.md`](../server/README.md).

1. Set your server address (no trailing slash) in **both** files:
   - `gadget.js`: `MAIN_URI` (used by the loader, v2 and the statistics page)
   - `core.js`: `CONSTANTS.API.MAIN_URI` (used by v1), in the copy on your server

2. In `gadget.js`, set `IS_DEMO` to `false`. While it is `true`, no script is loaded from the server.

3. Log in to Korean Wikipedia and save the contents of `gadget.js` as `Special:MyPage/gadget.js`.

4. Add this line to `Special:MyPage/common.js`:
   ```js
   importScript('User:' + mw.config.get('wgUserName') + '/gadget.js');
   ```

5. Reload any page. The floating button appears at the right edge; drag it to move it.

AI translation, finding sources, cloud files and statistics also need a WikiVault login, which opens a Wikimedia OAuth popup. Allow popups for `ko.wikipedia.org`. Wiki edits use your normal wiki session instead.

## Project Structure

```
frontend/
├── gadget.js      # Loader, the only file installed on the wiki
├── core.js        # v1
├── v2/            # v2, one file per feature
├── stats/         # Statistics page
├── shared/        # OAuth login, used by all three
└── tests/v2/      # Tests of the v2 files
```

For a guide to the code, see the header comments of [`v2/00-constants.js`](./v2/00-constants.js) (list of v2 files) and [`core.js`](./core.js) (list of v1 sections).

## How Scripts Are Served

The server reads these files directly and joins them, so `frontend/` must stay next to `server/`.

| Screen | Endpoint | Files, in order |
| --- | --- | --- |
| v1 | `/api/get-js-content` | `shared/auth.js`, `core.js` |
| v2 | `/api/v2/app.js` | `shared/auth.js`, `v2/*.js` in file name order |
| Statistics | `/api/stats/app.js` | `shared/auth.js`, `stats/stats.js` |

To deploy a change, replace the file on the server and reload the wiki page; no server restart is needed. The exception is `gadget.js`, which must be saved to your wiki user page again.

## Development

- All v2 files share one scope and put what they define on the `WV` object.
- The number at the start of a v2 file name sets its load order. A new `.js` file in `v2/` is picked up automatically; `99-bootstrap.js` must stay last.
- Keep tests out of `v2/`, because every `.js` file there is sent to users.
- In the browser console, v2 is available as `window.wikiVault2`.

Run the tests from `frontend/` (no `npm install` needed; checked with Node.js 22):

```bash
node --test
```

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The page says `IS_DEMO가 true라서 …` | Set `IS_DEMO` to `false` in the `gadget.js` on your user page |
| v2 works, but v1 calls the wrong server | Change `MAIN_URI` in `core.js` too |
| Requests fail with `403 Forbidden` | The server accepts only `ko.wikipedia.org` and `ko.m.wikipedia.org` (`CORS.ALLOWED_ORIGINS` in `server/src/config/index.js`) |
| The login window does not open | Allow popups for `ko.wikipedia.org` |

## License

MIT
