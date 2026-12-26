const express = require("express");
const CONFIG = require('./config');
const { serverLogger } = require('./config/logger');
const { corsMiddleware, originCheckMiddleware, securityHeadersMiddleware } = require('./middleware/cors');
const { authenticate, requireUser } = require('./middleware/auth');
const { fetchSuggestedPages, getCachedSuggestedPages } = require('./services/wikiService');
const { describeSuggestedPages } = require('./services/suggestDescriptionService');
const { getCiteSuggestions } = require('./services/citeSuggestService');

// Routes
const initRoutes = require('./routes/init');
const createRoutes = require('./routes/create');
const translateRoutes = require('./routes/translate');
const otherRoutes = require('./routes/other');
const oauthRoutes = require('./routes/oauth');
const statsRoutes = require('./routes/stats');
const v2Routes = require('./routes/v2');
const cloudRoutes = require('./routes/cloud');
const citeRoutes = require('./routes/cite');

const app = express();

// OAuth login pages are opened as top-level navigations in a popup (no CORS Origin,
// Sec-Fetch-Mode: navigate), so they are mounted before the API security middleware.
app.use('/oauth', oauthRoutes);

// This server only serves the API: tell crawlers to stay away instead of answering 403.
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send('User-agent: *\nDisallow: /\n');
});

// Middleware setup
app.use(corsMiddleware);
app.use(originCheckMiddleware);
app.use(securityHeadersMiddleware);
app.use(express.json({ limit: CONFIG.REQUEST.FILE_SIZE_LIMIT }));
app.use('/api', authenticate);
// WikiVault login required: what uses GEMINI_API_KEY (translate, create), and
// get-source-info, which fetches any URL. /api/fast-translate (GOOGLE_API_KEY) is open.
app.use(['/api/translate', '/api/create', '/api/get-source-info'], requireUser);

// Route setup
app.use('/api', initRoutes);
app.use('/api', createRoutes);
app.use('/api', translateRoutes);
app.use('/api', otherRoutes);
// Statistics: every route checks the session itself (no OAUTH_ENFORCE=false fallback)
app.use('/api/stats', statsRoutes);
// WikiVault v2 (full-screen UI on Special:BlankPage/WikiVault)
app.use('/api/v2', v2Routes);
// v2 cloud space: private files per wiki user (needs a session token)
app.use('/api/v2/cloud', cloudRoutes);
// v2 출처 찾기: uses GEMINI_API_KEY, so every route needs a session token
app.use('/api/v2/cite', citeRoutes);

// Global error handler
app.use((err, req, res, next) => {
  const status = err.statusCode || 500;
  const message = status === 403 ? 'Forbidden' : err.message || 'Internal server error';
  serverLogger.error(`Error ${status}: ${err.message}`);
  res.status(status).json({ error: message });
});

// The lists first: they can be shown while the descriptions are looked up
async function updateSuggestedPages() {
  await fetchSuggestedPages();
  await describeSuggestedPages(getCachedSuggestedPages());
}

// Initial data load
updateSuggestedPages().then(() =>
  serverLogger.info('Initial suggested pages fetch completed')
).catch(e =>
  serverLogger.error('Initial suggested pages fetch failed:', e)
);

// Takes about ten seconds the first time; brought up to date when somebody asks
getCiteSuggestions();

// Periodic update
setInterval(updateSuggestedPages, CONFIG.UPDATE_INTERVAL);

module.exports = app; 