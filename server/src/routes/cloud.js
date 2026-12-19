const express = require('express');
const { handle } = require('../services/cloudService');

// Mounted at /api/v2/cloud. WikiVault v2 cloud space (design §4), one private folder
// per wiki user. Every action is a POST with a JSON body and needs a WikiVault session
// token (no OAUTH_ENFORCE=false fallback: files are private).
//   POST list  { path }                        -> { path, entries, usage }
//   POST read  { path }                        -> { path, exists, text, rev, updated }
//   POST write { path, text, baseRev, force }  -> { path, rev, updated, nochange }
//   POST mkdir { path }                        -> { path, created }
//   POST usage {}                              -> { entries, bytes, limits }
// Conflicts answer 409 with code editconflict / articleexists / pagedeleted.
const router = express.Router();

router.post('/:action', async (req, res) => {
  const result = await handle(req.params.action, req.wikiUser || null, req.body);
  res.set('Cache-Control', 'no-store');
  res.status(result.status).json(result.body);
});

module.exports = router;
