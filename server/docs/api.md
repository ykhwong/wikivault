# API

## Access

**Origin.** `/api/*` answers only browser `fetch`/XHR requests from `https://ko.wikipedia.org` and `https://ko.m.wikipedia.org` (`CORS.ALLOWED_ORIGINS` in `src/config/index.js`). It checks the `Origin` and `Sec-Fetch-*` headers, so opening an endpoint in the address bar or calling it with plain `curl` gives 403.

**Login.** Endpoints marked *login* need `Authorization: Bearer <session token>`. The user name is taken from the token, not from the request body. A request with an invalid or expired token gets 401 on every `/api` endpoint, including public ones.

With `OAUTH_ENFORCE=false`, translate, create and get-source-info also accept requests without a token. Statistics and cloud files always need one.

## Login (OAuth)

| Endpoint | Description |
| --- | --- |
| `GET /oauth/login?origin&state` | Opened by the frontend in a popup; redirects to `Special:OAuth/authorize` |
| `GET /oauth/callback` | Identifies the user with `Special:OAuth/identify` and passes a signed session token to the opener via `postMessage` |

OAuth access tokens are not stored.

## Translation and Drafts

| Endpoint | Access | Description |
| --- | --- | --- |
| `POST /api/translate` | login | AI translation into Korean, streamed (Gemini) |
| `GET /api/translate/quota` | login | AI translations left today: `{ status, state, limit, used, remaining }` |
| `POST /api/fast-translate` | public | Machine translation (`GOOGLE_API_KEY`) |
| `POST /api/create` | login | Draft generation, streamed (Gemini) |
| `POST /api/get-source-info` | login | Page title and final address of an external URL |
| `GET /api/get-suggested-pages` | public | Suggested pages to translate, refreshed every hour |
| `GET /api/status` | public | Active requests and Gemini queues |

`source_host` in the body of `/api/translate` names the source Wikipedia, such as `fr.wikipedia.org`. Any Wikipedia except the Korean one works; the default is `en.wikipedia.org`.

`remove_missing_templates: true` takes out the templates that Korean Wikipedia does not have (see [Missing templates](../README.md#missing-templates)). `remove_missing_media: true` does the same for files (see [Missing media](../README.md#missing-media)). `match_infobox_params: true` gives the parameters of infoboxes the Korean names of the Korean template, and takes out those it does not have (see [Infobox parameters](../README.md#infobox-parameters)). v2 sends each unless the user unchecks its box; v1 never does.

`supplement` is for a page that Korean Wikipedia already has:

- `{ enabled: true, title }` (v1): the model writes both pages into one.
- `{ enabled: true, additions: true, title, page }` (v2): the model answers only with what to add. `page` is the Korean text cut into blocks, each below its number (`<<P1>>`). The answer holds `<addition after="P1">…</addition>` and `<conflict at="P1">…</conflict>`, or `<nothing/>`; the frontend puts the additions in (`frontend/v2/29-supplement-text.js`). Named footnotes that lost their content come at the end, in `<footnotes>…</footnotes>`.

The stream is Gemini's own answer with the footnotes put back into its `text` fields (see [Footnotes](../README.md#footnotes)). Text held back until the end comes as an extra `{"text": "…"}`, before `event: end`.

Each user can have three active requests at once. Daily translation limits and the blocklist are read from the wiki page `위키백과:도구/WikiVault/CheckPageJSON` on Korean Wikipedia (`API.CHECKPAGE_JSON_URL` in `src/config/index.js`); days are counted in KST. A request refused because of the three active ones is not counted; one that fails later is.

`state` of `/api/translate/quota` is `ok`, `used_up`, `not_allowed` (a limit of 0) or `blocked`; `limit` and `remaining` are `null` for unlimited users. When `/api/translate` refuses a request for one of the last three, the same word is the `code` of its answer. The quota needs a token even with `OAUTH_ENFORCE=false`.

## Frontend Scripts

All public. The files behind each script are listed in [`frontend/README.md`](../../frontend/README.md#how-scripts-are-served).

| Endpoint | Description |
| --- | --- |
| `GET /api/init` | Current version of the v1 script (`lastModified`) |
| `GET /api/get-js-content?v` | v1 script; cached by the browser for a year when `v` is the current version |
| `GET /api/v2/app.js` | v2 script (`no-cache` + ETag) |
| `GET /api/stats/app.js` | Statistics page script (`no-cache` + ETag) |

## v2

| Endpoint | Access | Description |
| --- | --- | --- |
| `GET /api/v2/info` | public | When the frontend and the backend were last updated |
| `GET /api/v2/article-count` | public | `{ status, total, nonRedirects, countedAt }`, kept for one minute |

`total` is every page in the main namespace of Korean Wikipedia; `nonRedirects` leaves out redirects. Both include pages without links. See [database.md](./database.md#article-counts-wiki-replicas) for where they are counted.

### Cloud Files

Each wiki user's private `.wiki` files. All are `POST` with a JSON body, and need a login.

| Endpoint | Body | Response |
| --- | --- | --- |
| `/api/v2/cloud/list` | `{ path }` | `{ path, entries, usage }` |
| `/api/v2/cloud/read` | `{ path }` | `{ path, exists, text, rev, updated }` |
| `/api/v2/cloud/write` | `{ path, text, baseRev, force }` | `{ path, rev, updated, nochange }` |
| `/api/v2/cloud/mkdir` | `{ path }` | `{ path, created }` |
| `/api/v2/cloud/move` | `{ from, to, baseRev }` | `{ from, path, rev, updated }` |
| `/api/v2/cloud/usage` | `{}` | `{ entries, bytes, limits }` |

`baseRev` is the `rev` the text was edited from, or `null` for a new file. Conflicts answer 409 with the code `editconflict`, `articleexists` or `pagedeleted`; `force: true` overwrites anyway. `move` renames files only, not folders.

## Statistics

Every endpoint below needs a login.

| Endpoint | Role | Description |
| --- | --- | --- |
| `GET /api/stats/me` | any | `{ username, role }`; `role` is `null` without access |
| `GET /api/stats/dashboard?from&to&tz&unit&user&title` | viewer | Summary, previous period, time series, heatmap, top 20 users and titles |
| `GET /api/stats/live?after_id&limit&user&window` | viewer | `{ events, hasMore, active }`, polled by the live tab |
| `GET /api/stats/events?before_id&limit&user` | viewer | Older events, newest first |
| `GET /api/stats/access` | admin | `{ users, log }` |
| `POST /api/stats/access` | admin | Body `{ username, role }`: grant or change a role |
| `POST /api/stats/access/revoke` | admin | Body `{ sub }`: remove access |

Roles:

- `viewer` can read statistics; `admin` can also manage access, but not their own.
- Users in `STATS_ADMINS` are always admins. They cannot be changed through the API, so access is never locked out.

Parameters:

- **dashboard**: `from` and `to` are local dates (`YYYY-MM-DD`, inclusive; omit both for all time). `tz` is `KST` (default) or `UTC`. `unit` is `day`, `week` or `month`. Results are cached for 30 seconds.
- **live**: without `after_id`, returns the newest `limit` events (10, 50 or 100); with it, up to 100 events with a larger id. `active` lists users with a request in the last `window` minutes (15, 60 or 1440).
- Events are followed by id, not time, so events stored late (see [database.md](./database.md#when-the-database-is-unreachable)) are not missed.
