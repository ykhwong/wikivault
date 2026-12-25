const express = require('express');
const { serverLogger } = require('../config/logger');
const { requireStatsAccess } = require('../middleware/auth');
const access = require('../services/statsAccessStore');
const { getStatsScript } = require('../services/statsScriptService');
const { getDashboard, StatsQueryError } = require('../services/statsQueryService');
const { getCiteReport } = require('../services/statsCiteService');
const { getLive, getOlderEvents, StatsLiveError } = require('../services/statsLiveService');

// Mounted at /api/stats. CORS allows only GET and POST, so removal is a POST too.
const router = express.Router();

/**
 * Send AccessError/DB errors as JSON with a code; anything else goes to the global handler.
 */
function handleError(res, next, err) {
  if (err instanceof access.AccessError || err instanceof StatsQueryError || err instanceof StatsLiveError) {
    return res.status(err.statusCode).json({ error: err.message, code: err.code });
  }
  if (err && err.statusCode === 503) {
    return res.status(503).json({ error: 'Database is unavailable.', code: 'db_unavailable' });
  }
  serverLogger.error('stats route failed', { message: err && err.message, code: err && err.code });
  return res.status(500).json({ error: 'Internal server error', code: 'internal' });
}

// The statistics page script, loaded by gadget.js on Special:BlankPage/WikiVault/Statistics.
// Public on purpose: the data is protected by the API, not by hiding the page code.
// no-cache + ETag: the browser asks every time, and gets a 304 while nothing changed.
router.get('/app.js', async (req, res) => {
  try {
    const script = await getStatsScript();
    res.set('Cache-Control', 'no-cache');
    res.type('text/plain; charset=utf-8');
    res.send(script);
  } catch (err) {
    serverLogger.error('stats script could not be read', { message: err.message });
    res.status(500).json({ error: 'Statistics script is unavailable.', code: 'script_unavailable' });
  }
});

// Who am I on the statistics page? Needs a login but no role, so the page can
// tell "log in" (401) apart from "no access" (role: null).
router.get('/me', async (req, res, next) => {
  if (!req.wikiUser) {
    return res.status(401).json({ error: 'Login required.', code: 'auth_required' });
  }
  try {
    const role = await access.getRole(req.wikiUser);
    res.json({ username: req.wikiUser.username, role: role || null });
  } catch (err) {
    serverLogger.warn('stats /me: access check failed', { message: err.message, code: err.code });
    res.status(503).json({ error: 'Access check is unavailable. Try again later.', code: 'access_unavailable' });
  }
});

// Dashboard: summary, previous period, time series, heatmap, top users/titles.
// Query: from, to (YYYY-MM-DD, local dates, inclusive; none = all time),
//        tz (KST|UTC), unit (day|week|month), user, title
router.get('/dashboard', requireStatsAccess('viewer'), async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await getDashboard(req.query));
  } catch (err) {
    handleError(res, next, err);
  }
});

// 출처 찾기 (finding sources): summary, previous period, time series, top users/titles.
// Query: as /dashboard
router.get('/cite', requireStatsAccess('viewer'), async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await getCiteReport(req.query));
  } catch (err) {
    handleError(res, next, err);
  }
});

// Live tab, polled every few seconds.
// Query: after_id (newest id the page has; omit on the first call), limit (10|50|100, first call),
//        user, window (active-user window in minutes: 15|60|1440)
router.get('/live', requireStatsAccess('viewer'), async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await getLive(req.query));
  } catch (err) {
    handleError(res, next, err);
  }
});

// Older events for "load older". Query: before_id (required), limit (10|50|100), user
router.get('/events', requireStatsAccess('viewer'), async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await getOlderEvents(req.query));
  } catch (err) {
    handleError(res, next, err);
  }
});

// Access management (admin only)
router.get('/access', requireStatsAccess('admin'), async (req, res, next) => {
  try {
    const [users, log] = await Promise.all([
      access.listAccess(),
      access.listAccessLog(req.query.logLimit)
    ]);
    res.json({ users, log });
  } catch (err) {
    handleError(res, next, err);
  }
});

// Body: { username, role: 'viewer' | 'admin' }. Grants or changes a role.
router.post('/access', requireStatsAccess('admin'), async (req, res, next) => {
  const { username, role } = req.body || {};
  try {
    const result = await access.grantAccess(req.wikiUser, String(username || ''), String(role || ''));
    res.json(result);
  } catch (err) {
    handleError(res, next, err);
  }
});

// Body: { sub }. Removes a user's access.
router.post('/access/revoke', requireStatsAccess('admin'), async (req, res, next) => {
  const { sub } = req.body || {};
  try {
    const result = await access.revokeAccess(req.wikiUser, sub);
    res.json(result);
  } catch (err) {
    handleError(res, next, err);
  }
});

module.exports = router;
