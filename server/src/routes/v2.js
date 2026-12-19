const express = require('express');
const { getV2Script } = require('../services/v2ScriptService');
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

module.exports = router;
