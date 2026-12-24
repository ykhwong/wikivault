# WikiVault Server

A modular Express.js application that provides Wikipedia translation and content generation APIs.

## Project Structure

```
server/
├── src/
│   ├── config/           # Configuration files
│   │   ├── index.js      # Main configuration
│   │   └── logger.js     # Logger configuration
│   ├── middleware/       # Middleware
│   │   └── cors.js       # CORS-related middleware
│   ├── routes/           # Route handlers
│   │   ├── init.js       # Initialization route
│   │   ├── create.js     # Content creation route
│   │   ├── translate.js  # Translation route
│   │   └── other.js      # Other routes
│   ├── services/         # Business logic
│   │   ├── wikiService.js # Wiki API service
│   │   └── fileService.js # File caching service
│   ├── utils/            # Utility functions
│   │   ├── errors.js     # Error classes
│   │   ├── rateLimiter.js # Rate limiting
│   │   ├── requestTracker.js # Request tracking
│   │   └── textProcessor.js # Text processing
│   ├── app.js            # Main application
│   └── server.js         # Server entry point
├── package.json
└── README.md
```

## Installation & Execution

1. Install dependencies:
```bash
npm install
```

2. Set environment variables:
Create a `.env` file and set the following variables:
```
# Exactly one key (no commas)
GEMINI_API_KEY=your_api_key
# Optional Gemini request limits, applied per model; the defaults below suit a paid key.
# Gap between request starts:
# GEMINI_MIN_INTERVAL_MS=100
# Requests waiting for Gemini's first response at once (0 = no limit):
# GEMINI_MAX_CONCURRENT=10
# Retries after a 429/503 answer, and the first retry delay (doubles each time):
# GEMINI_MAX_RETRIES=3
# GEMINI_RETRY_BASE_DELAY_MS=1000
GOOGLE_API_KEY=your_google_api_key
PORT=3000
NODE_ENV=development

# OAuth 1.0a (consumer registered on Meta-Wiki for ko.wikipedia.org)
OAUTH_CONSUMER_KEY=your_consumer_key
OAUTH_CONSUMER_SECRET=your_consumer_secret
OAUTH_CALLBACK_URL=https://mytool.toolforge.org/oauth/callback
# Long random string used to sign WikiVault session tokens (e.g. `openssl rand -hex 32`)
SESSION_SECRET=change_me
SESSION_TTL_DAYS=30
# Set to false only during migration: unauthenticated requests then fall back to the body username
OAUTH_ENFORCE=true

# Translate request history (translate_events table, MariaDB)
# Leave DB_NAME empty to turn recording off.
DB_NAME=s12345__wikivault
# true (default): read user/password from replica.my.cnf (Toolforge ToolsDB)
# false: use DB_HOST / DB_USER / DB_PASSWORD below (your own MariaDB)
DB_USE_REPLICA_CNF=true

# Statistics page: wiki user names that are always statistics admins (comma-separated)
STATS_ADMINS=Your username
```

#### v2 cloud space

`POST /api/v2/cloud/{list,read,write,mkdir,move,usage}` stores each wiki user's private `.wiki` files (keyed by the central user id of the OAuth login) in the `cloud_entries` table, created on first use in the same database as above. A session token is always required.
```
# mariadb (default when DB_NAME is set) | memory (local testing only, lost on restart) | off
CLOUD_STORE=mariadb
# Per-user limits (defaults: 2 MiB per file, 50 MiB in all, 5000 files and folders)
# CLOUD_MAX_FILE_BYTES=2097152
# CLOUD_MAX_TOTAL_BYTES=52428800
# CLOUD_MAX_ENTRIES=5000
```
Tests (no `npm install` needed): `node --test tests/cloudStore.test.js`

#### Article counts (v2 status bar)

`GET /api/v2/article-count` returns `{ status, total, nonRedirects, countedAt }`: all pages of Korean Wikipedia's main namespace, and those that are not redirects (pages without links are included in both). They are counted in the Wiki Replicas (`kowiki_p`), with the user and password of `replica.my.cnf` (`DB_REPLICA_CNF_PATH`), whatever `DB_USE_REPLICA_CNF` says, and kept for one minute. The replicas are reachable from Wikimedia Cloud (Toolforge) only; elsewhere the endpoint answers 503 unless an SSH tunnel is set:
```
# WIKI_REPLICA_HOST=127.0.0.1
# WIKI_REPLICA_PORT=4711
```
Tests (no `npm install` needed): `node --test tests/articleCount.test.js`

#### Database (translate request history)

Each `/api/translate` request is stored as one row in the `translate_events` table. The server creates the table at startup if it does not exist (`utf8mb4`, timestamps in UTC).

**Option A: Toolforge ToolsDB (`DB_USE_REPLICA_CNF=true`, default)**

User and password are read from the `[client]` section of `$HOME/replica.my.cnf`; the host defaults to `tools.db.svc.wikimedia.cloud`. Create the database once (its name must start with your credential user and `__`):
```bash
sql tools
MariaDB [(none)]> CREATE DATABASE s12345__wikivault;
```
```
DB_USE_REPLICA_CNF=true
DB_NAME=s12345__wikivault
# Optional: another location for the file, or another host
# DB_REPLICA_CNF_PATH=/path/to/replica.my.cnf
# DB_HOST=tools.db.svc.wikimedia.cloud
```

**Option B: your own MariaDB (`DB_USE_REPLICA_CNF=false`)**
```
DB_USE_REPLICA_CNF=false
DB_HOST=db.example.org
DB_PORT=3306
DB_USER=wikivault
DB_PASSWORD=change_me
DB_NAME=wikivault
```
The user needs `CREATE`, `INSERT`, `SELECT`, `UPDATE` and `DELETE` on that database (`UPDATE`/`DELETE` are used by the statistics access tables).

**When the database is unreachable**, the server still starts and translations still run. Events that could not be inserted are kept in `translate_events.pending.jsonl` (one JSON object per line, up to 100,000 lines) and inserted in one batch as soon as the database answers again: after the next successful insert, or by a retry every 60 seconds. Warnings go to `log/server.log`. Do not delete the `.pending.jsonl` or `.pending.jsonl.flushing` files while the server is running.

#### Statistics access

Only allowed users can use the statistics API (`/api/stats/*`). It always needs a session token, even with `OAUTH_ENFORCE=false`.

- Users in `STATS_ADMINS` are always admins. They are not stored in the database and cannot be changed through the API, so access can never be locked out.
- Other users are stored in the `stats_access` table (created on first use), keyed by their central user id, so a renamed account keeps its access. Every grant, change and revoke is recorded in `stats_access_log`.
- Roles: `viewer` (can read statistics) and `admin` (can also manage access). Admins cannot change their own access.

Endpoints:
- `GET /api/stats/app.js` - the statistics page script (public; `no-cache` + ETag)
- `GET /api/stats/me` - `{ username, role }`; `role` is `null` when the user has no access (401 when not logged in)
- `GET /api/stats/dashboard?from&to&tz&unit&user&title` - (viewer) summary, previous period, time series, weekday × hour heatmap, top 20 users/titles. `from`/`to` are local dates (`YYYY-MM-DD`, inclusive; omit both for all time), `tz` is `KST` (default) or `UTC`, `unit` is `day`, `week` or `month`. Responses are cached for 30 seconds.
- `GET /api/stats/live?after_id&limit&user&window` - (viewer) polled by the live tab: `{ events, hasMore, active }`. Without `after_id`, the newest `limit` (10, 50 or 100) events; with it, up to 100 events with a larger id. Events are followed by id, not time, so events inserted late from the spool are not missed. `active` lists users with a request in the last `window` minutes (15, 60 or 1440).
- `GET /api/stats/events?before_id&limit&user` - (viewer) older events, newest first
- `GET /api/stats/access` - (admin) `{ users, log }`
- `POST /api/stats/access` - (admin) body `{ username, role }`: grant or change a role
- `POST /api/stats/access/revoke` - (admin) body `{ sub }`: remove access

### Login (OAuth)
- `GET /oauth/login?origin=<wiki origin>&state=<random>` - Opened by the gadget in a popup; redirects to `Special:OAuth/authorize`
- `GET /oauth/callback` - OAuth callback; verifies the user with `Special:OAuth/identify` and passes a signed session token back to the gadget via `postMessage`

`/api/translate`, `/api/create` and `/api/get-source-info` require `Authorization: Bearer <session token>`. The username is taken from the token, not from the request body. OAuth access tokens are not stored.

`/api/fast-translate` uses `GOOGLE_API_KEY`, not `GEMINI_API_KEY`, and does not require a login. A request that does send a token still gets 401 if the token is invalid or expired.

3. Start the server:
```bash
# Development mode
npm run dev

# Production mode
npm start
```

## API Endpoints

### Initialization
- `GET /api/init` - Responds with file timestamp

### Content Creation
- `POST /api/create` - Streaming content generation

### Translation
- `POST /api/translate` - Streaming translation into Korean. `source_host` in the body names the source Wikipedia (e.g. `fr.wikipedia.org`; any Wikipedia except `ko.wikipedia.org`); when omitted, `en.wikipedia.org` is used
- `POST /api/fast-translate` - Fast translation

### Others
- `GET /api/get-suggested-pages` - Suggested pages
- `GET /api/get-js-content` - JS bundle content
- `POST /api/get-source-info` - External URL information
- `GET /api/status` - Server status check

## Development

### Adding a New Route
1. Create a new route file in `src/routes/`
2. Register the route in `src/app.js`
3. Add any required services or utility functions

### Adding a New Service
1. Create a new service file in `src/services/`
2. Inject necessary dependencies
3. Use the service in routes

## License

MIT
