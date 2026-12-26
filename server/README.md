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
   | `GOOGLE_API_KEY` | Fast translation, descriptions of suggested pages |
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

## Missing templates

When the request asks for it (`remove_missing_templates`), templates that Korean Wikipedia does not have are taken out too (`src/services/missingTemplateService.js`). A template counts as there under its own name, its name after redirects, or its interlanguage link; in the last two cases it is renamed.

- Each one is rendered on the source Wikipedia first. If it shows a piece of a sentence, that text takes its place: `{{color|red|text}}` → `text`, `{{7e|arrondissement}}` → `7e arrondissement`.
- Boxes and tables go, except for longer unnamed parameters that they show. Templates with named parameters only, such as infoboxes, go without a look.
- In footnotes, a template stays if hardly any text would be left without it. Templates that make a footnote themselves stay too.
- Templates that could not be looked up stay.

## Missing media

With `remove_missing_media`, images, sounds and videos that neither Korean Wikipedia nor Commons has are taken out (`src/services/missingMediaService.js`): `[[File:…]]` links under any name of the namespace, lines of `<gallery>`, `<imagemap>`, and file names in template parameters.

- A parameter only loses its value (`image=`). Templates that are nothing without their files, such as `{{Multiple image}}`, go once all of them are missing. `{{Audio|file|text}}` and `[[Media:file|text]]` leave the text.
- A bare file name counts in parameters named like `image`, `logo` or `그림` (`MEDIA_KEY_RE`). In others, such as `title=Report.pdf`, only if the source Wikipedia has that file.
- Files that could not be looked up stay.

## Infobox parameters

With `match_infobox_params`, the parameters of infoboxes get the names that their Korean template has (`src/services/infoboxParamService.js`).

- The names come from the source of the Korean template (`{{{name|}}}`), because hardly any has complete TemplateData. The source is read for every translation, so an edit there counts at once.
- Where the template reads a Korean and a foreign name for the same parameter (`{{{이름|{{{name|}}}}}}`), it gets the Korean one. Names written differently (`honorific_prefix`, `honorific prefix`) get the spelling of the template.
- For the others Gemini picks a name from the template's list. A parameter goes, with its value, if there is none, or if the name is not in the list or already used. Empty parameters with an unknown name go too.
- A parameter that the template reads under its foreign name only, such as `background` of `{{음악가 정보}}`, stays as it is.
- Only names change. A value in another unit or format has no counterpart, so its parameter goes.
- Templates made by a Lua module do not list their names, so every word in the module counts as a name that the template reads.
- Answers are kept in memory until the Korean template changes. If the template cannot be read or Gemini fails, the infobox stays as it is.

Infoboxes are recognized by their name (`INFOBOX_RE`), on the source Wikipedia or the Korean one.

## Footnotes

Footnotes are not sent to the model (`src/utils/refMarkers.js`). Each run of `<ref>` tags and `{{sfn}}` templates becomes a marker such as `<ref name="WV12"/>`, and the server puts the footnotes back into the model's answer while it is streamed.

- Template names, links and `author-link`-like parameters in them get their Korean names from interlanguage links. Everything else stays as it is.
- Footnotes with a `group`, or with a long text besides templates, links and titles, are still sent: they usually explain something in sentences.
- If the model leaves markers out, their footnotes are listed in a comment at the end of the translation. A named footnote used again later moves to its next use instead.
- `{{sfn}}` includes `{{sfnp}}`, `{{sfnm}}`, `{{sfnmp}}` and their redirects (`SFN_TEMPLATES`). One with a long explanation in `ps=` is still sent. `{{efn}}` and `{{harvnb}}` always are: they hold text of their own.

## Finding sources

`/api/v2/cite` looks for sources of Korean sentences in the footnotes of the English, Japanese or Chinese article (`src/services/citeService.js`), one of them for each search. The result is a suggestion: the user has to open the source and check it.

- The article is split into sentences (`src/utils/citeSentences.js`). The models only name the sentences that say the same, with a verdict (`src/utils/citeMatch.js`); the footnotes are copied from the article, so a model cannot invent one.
- **Quick check**: two models at once. A sentence is a `match` only if both agree.
- **Deep check**: runs at the same time, with thinking, and corrects the quick one. It finds about twice as many contradictions. If it fails, the quick result stays.
- Shortened footnotes (`{{sfn}}`, `{{harvnb}}`) are written out with the book from the article's bibliography. Templates and links get their Korean names; links without a Korean page become text.
- What differs by language is in `src/utils/citeLanguages.js`: how sentences end, which sections are left out, which templates are part of a sentence, and how citations are written (dates, `和書`, `deadurl`).
- Japanese and Chinese footnotes are rendered on the Korean Wikipedia before they are offered (`problemsOnKowiki`). One that shows an error there, also a hidden one, cannot be adopted; neither can any while the Korean Wikipedia does not answer.
- Footnotes that are long plain text without a template are not found: they look like explanations (see [Footnotes](#footnotes)).

The models are set in `CONFIG.CITE`, or with `CITE_QUICK_MODEL`, `CITE_SECOND_MODEL` and `CITE_DEEP_MODEL`.

Searches are counted apart from translations, in `cite_usage.json`. A tier in CheckPageJSON can set `max_cite_calls_per_day`, and the settings `default_max_cite_calls_per_day`; without them, the number for translations applies.

## Suggested pages

The pages suggested for translation are linked from the English main page and current events, and have no Korean article (`fetchSuggestedPages` in `src/services/wikiService.js`). Every hour the lists are read again, and then what each page is about (`src/services/suggestDescriptionService.js`), for the cards of v2's welcome tab:

- Wikidata's Korean description is used if there is one. Few of these pages have one.
- Otherwise the English short description is translated by Google (`GOOGLE_API_KEY`), not Gemini. All new ones go in one request (up to 100 descriptions or 8,000 characters each); those translated before are kept in memory, so an hour without new pages needs none.
- If the translation fails, the English description is shown and it is tried again an hour later. The lists do not wait for any of this.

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
