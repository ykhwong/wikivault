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
GEMINI_API_KEYS=your_api_key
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
```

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
The user needs `CREATE`, `INSERT` and `SELECT` on that database.

**When the database is unreachable**, the server still starts and translations still run. Events that could not be inserted are kept in `translate_events.pending.jsonl` (one JSON object per line, up to 100,000 lines) and inserted in one batch as soon as the database answers again: after the next successful insert, or by a retry every 60 seconds. Warnings go to `log/server.log`. Do not delete the `.pending.jsonl` or `.pending.jsonl.flushing` files while the server is running.

### Login (OAuth)
- `GET /oauth/login?origin=<wiki origin>&state=<random>` - Opened by the gadget in a popup; redirects to `Special:OAuth/authorize`
- `GET /oauth/callback` - OAuth callback; verifies the user with `Special:OAuth/identify` and passes a signed session token back to the gadget via `postMessage`

`/api/translate`, `/api/fast-translate`, `/api/create` and `/api/get-source-info` require `Authorization: Bearer <session token>`. The username is taken from the token, not from the request body. OAuth access tokens are not stored.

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
- `POST /api/translate` - Streaming translation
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
