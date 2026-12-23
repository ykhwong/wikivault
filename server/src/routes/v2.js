const express = require('express');
const { getV2Script } = require('../services/v2ScriptService');
const { getUpdateTimes } = require('../services/updateTimeService');
const { getArticleCounts } = require('../services/articleCountService');
const { serverLogger } = require('../config/logger');

// Mounted at /api/v2.
const router = express.Router();

// The WikiVault v2 script, loaded by gadget.js on Special:BlankPage/WikiVault.
// Public on purpose, like the statistics script: wiki actions go through the user's
// own wiki session, and server data is protected by the API.
// no-cache + ETag: the browser asks every time, and gets a 304 while nothing changed.
router.get('/app.js', async (req, res) => {
  try {
    const script = await getV2Script();
    res.set('Cache-Control', 'no-cache');
    res.type('text/plain; charset=utf-8');
    res.send(script);
  } catch (err) {
    serverLogger.error('v2 script could not be read', { message: err.message });
    res.status(500).json({ error: 'WikiVault v2 script is unavailable.', code: 'script_unavailable' });
  }
});

// When the v2 frontend and the backend were last updated (정보 dialog). Public like
// app.js: it only tells file modification times.
router.get('/info', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-cache');
    res.json(Object.assign({ status: 'ok' }, await getUpdateTimes()));
  } catch (err) {
    serverLogger.error('v2 update times could not be read', { message: err.message });
    res.status(500).json({ error: 'Update times are unavailable.', code: 'info_unavailable' });
  }
});

// Article counts of Korean Wikipedia (status bar). Public: they are public numbers, and
// the one-minute cache keeps repeated requests away from the replica.
router.get('/article-count', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.json(Object.assign({ status: 'ok' }, await getArticleCounts()));
  } catch (err) {
    serverLogger.error('article counts could not be read', { message: err.message, code: err.code });
    res.status(503).json({ error: 'Article counts are unavailable.', code: 'article_count_unavailable' });
  }
});

module.exports = router;
