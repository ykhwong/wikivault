# WikiVault Server

The Express.js server behind WikiVault. It translates Wikipedia articles with AI, handles the WikiVault login, stores statistics and cloud files, and serves the frontend scripts.

## Installation

Keep `frontend/` next to `server/`: the server reads the frontend scripts from there.

1. Install dependencies, in `server/`:
   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```

3. Fill in `.env`. Every setting is explained in [`.env.example`](./.env.example).

   | Setting | Needed for |
   | --- | --- |
   | `GEMINI_API_KEY` | AI translation and drafts |
   | `GOOGLE_API_KEY` | Fast translation |
   | `OAUTH_CONSUMER_KEY`, `OAUTH_CONSUMER_SECRET`, `OAUTH_CALLBACK_URL` | Login, which AI translation, cloud files and statistics require |
   | `SESSION_SECRET` | Keeping users logged in when the server restarts |
   | `DB_NAME` | Translation history, statistics and cloud files; see [Database](./docs/database.md) |
   | `STATS_ADMINS` | The first statistics admin |

4. Start the server, in `server/`:
   ```bash
   npm start        # production
   npm run dev      # development: restarts when a file changes
   ```

5. Install the user script on Korean Wikipedia: see [`frontend/README.md`](../frontend/README.md).

The API accepts requests only from `ko.wikipedia.org` and `ko.m.wikipedia.org`, so opening it directly in a browser gives 403. Logs are written to `log/`.

## Project Structure

```
server/
├── src/
│   ├── server.js      # Entry point
│   ├── app.js         # Middleware and routes
│   ├── config/        # Settings (reads .env), loggers
│   ├── middleware/    # Allowed origins, login checks
│   ├── routes/        # API endpoints
│   ├── services/      # Wiki API, OAuth, database, statistics, cloud files
│   └── utils/         # Rate limits, wikitext processing, errors
├── tests/
└── docs/
```

## Maintenance templates

Cleanup boxes, hatnotes and tags such as `{{Citation needed}}` are taken out of a page before it is translated. Edit `src/config/maintenanceTemplates.js` to change which:

- `REMOVE`, `INLINE`: one English Wikipedia name per template. Redirects and other languages' templates are found through the API.
- `WIKIS`: templates of another Wikipedia that have no interlanguage link to one of those.

Tags that wrap a sentence (`{{clarify span|text}}`) leave the sentence in place. Lookups are kept in memory for a day; if the API fails, names are compared with the lists as they are.

## Footnotes

Footnotes are not sent to the model (`src/utils/refMarkers.js`). Each run of `<ref>` tags and `{{sfn}}` templates becomes a marker such as `<ref name="WV12"/>`, and the server puts the footnotes back into the model's answer while it is streamed.

- Template names, links and `author-link`-like parameters in them get their Korean names from interlanguage links. Everything else stays as it is.
- Footnotes with a `group`, or with a long text besides templates, links and titles, are still sent: they usually explain something in sentences.
- If the model leaves markers out, their footnotes are listed in a comment at the end of the translation. A named footnote used again later moves to its next use instead.
- `{{sfn}}` includes `{{sfnp}}`, `{{sfnm}}`, `{{sfnmp}}` and their redirects (`SFN_TEMPLATES`). One with a long explanation in `ps=` is still sent. `{{efn}}` and `{{harvnb}}` always are: they hold text of their own.

## Tests

No `npm install` needed; checked with Node.js 22:

```bash
node --test
```

## Documentation

- [API](./docs/api.md): endpoints, login and access rules
- [Database](./docs/database.md): ToolsDB or your own MariaDB, outages, article counts

## License

MIT
