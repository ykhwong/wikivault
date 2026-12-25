const express = require('express');
const crypto = require('crypto');
const CONFIG = require('../config');
const { serverLogger } = require('../config/logger');
const { hasActiveRequest, startRequest, endRequest, MAX_ACTIVE_REQUESTS_PER_USER } = require('../utils/requestTracker');
const { citeError, readSourcePage, findSources } = require('../services/citeService');
const { getCiteSuggestions } = require('../services/citeSuggestService');
const { recordCiteEvent } = require('../services/citeEventStore');
const {
  fetchCheckPageJSON,
  fetchUserRights,
  getQuota,
  checkLimit,
  getTodayKSTDate,
  incrementAndSaveUsage
} = require('../services/translateLimitService');

// Mounted at /api/v2/cite. 출처 찾기: sources for sentences of a Korean article, from the
// footnotes of the English one. All but suggestions need a WikiVault session token (no
// OAUTH_ENFORCE=false fallback).
//   GET  suggestions                              -> { pages: [{ title, source }] }
//   GET  quota                                    -> as /api/translate/quota
//   POST find  { title, source: { host, title }, sentences: [{ id, text, section }] }
//        -> events: source, quick, deep (or error), end
//   POST saved { run_id, saved }                  -> { status }
const router = express.Router();

// The trial covered the English Wikipedia only
const SOURCE_HOSTS = new Set(['en.wikipedia.org']);
const MAX_TEXT = 2000;

// Searches of late, so that a footnote can only be reported saved by who searched:
// run_id → { username, title, reports }. Lost on restart, along with those reports.
const runs = new Map();
const MAX_RUNS = 5000;
const MAX_REPORTS = 20;
const MAX_SAVED = 100;

function requireLogin(req, res, next) {
  res.set('Cache-Control', 'no-store');
  if (!req.wikiUser) return res.status(401).json({ error: 'Login required.', code: 'auth_required' });
  next();
}

const isTitle = (title) => typeof title === 'string' && title.trim() !== '' && Buffer.byteLength(title) <= 255 && !/[<>[\]{}|#\n]/.test(title);

/** The checked body of find. @throws {APIError} code bad_request or unsupported_source */
function readRequest(body) {
  const { title, source, sentences } = body || {};
  const bad = (what) => citeError(`Invalid ${what}`, 400, 'bad_request');
  if (!isTitle(title)) throw bad('title');
  if (!source || !isTitle(source.title)) throw bad('source title');
  if (!SOURCE_HOSTS.has(source.host)) throw citeError('This source wiki is not supported.', 400, 'unsupported_source');
  if (!Array.isArray(sentences) || !sentences.length || sentences.length > CONFIG.CITE.MAX_SENTENCES) {
    throw bad(`sentences (1 to ${CONFIG.CITE.MAX_SENTENCES})`);
  }
  const ids = new Set();
  const list = sentences.map((s) => {
    const { id, text, section = '' } = s || {};
    if (typeof id !== 'string' || !id || id.length > 64 || ids.has(id)) throw bad('sentence id');
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) throw bad('sentence text');
    if (typeof section !== 'string' || section.length > MAX_TEXT) throw bad('sentence section');
    ids.add(id);
    // One line each, as the prompt lists them
    return { id, text: text.replace(/\s+/g, ' ').trim(), section: section.replace(/\s+/g, ' ').trim() };
  });
  return { title: title.trim(), source: { host: source.host, title: source.title.trim() }, sentences: list };
}

async function readLimit(username, read) {
  try {
    const [checkPageConfig, userRights] = await Promise.all([fetchCheckPageJSON(), fetchUserRights(username)]);
    return await read(checkPageConfig, username, userRights, 'cite');
  } catch (err) {
    serverLogger.warn('Cite quota could not be read', { username, message: err.message, code: err.code });
    throw citeError('The daily limit is unavailable.', 503, 'quota_unavailable');
  }
}

function sendError(res, err) {
  const status = err.statusCode || 500;
  if (!err.statusCode) serverLogger.error('Error in cite endpoint:', { message: err.message, stack: err.stack });
  res.status(status).json({ error: err.statusCode ? err.message : 'Internal server error', code: err.code || 'server_error' });
}

// 출처 제안 of the welcome tab: public, like the suggested pages to translate
router.get('/suggestions', async (req, res) => {
  const pages = await getCiteSuggestions();
  if (!pages) return res.status(503).json({ error: 'The suggestions are unavailable.', code: 'suggestions_unavailable' });
  res.json({ pages });
});

router.get('/quota', requireLogin, async (req, res) => {
  try {
    res.json({ status: 'ok', ...await readLimit(req.wikiUser.username, getQuota) });
  } catch (err) {
    sendError(res, err);
  }
});

// Refused with an HTTP status and { error, code } until the search starts, which is when it
// counts; events after that. It goes on, and is recorded, when the browser leaves.
router.post('/find', requireLogin, async (req, res) => {
  const { username } = req.wikiUser;
  const begin = Date.now();
  let started = false;
  let streaming = false;
  const send = (event, data) => {
    if (!res.writableEnded && !res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  try {
    const { title, source, sentences } = readRequest(req.body);
    // The limit first when both fail: it says more
    const reading = readSourcePage(source.host, source.title);
    reading.catch(() => {});
    const limit = await readLimit(username, checkLimit);
    if (!limit.allowed) throw citeError(limit.message, limit.statusCode, limit.code);
    const page = await reading;
    if (hasActiveRequest(username)) {
      throw citeError(`You have reached the maximum number of active requests (${MAX_ACTIVE_REQUESTS_PER_USER}). Please wait for one to complete.`, 429, 'too_many_requests');
    }
    startRequest(username, '/api/v2/cite/find');
    started = true;
    await incrementAndSaveUsage(getTodayKSTDate(), username, 'cite');

    const runId = crypto.randomUUID();
    if (runs.size >= MAX_RUNS) runs.delete(runs.keys().next().value);
    runs.set(runId, { username, title, lang: source.host.split('.')[0], reports: 0 });

    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    streaming = true;
    send('source', { run_id: runId, host: page.host, title: page.title, revid: page.revid, url: page.url });

    let outcome = { status: 'failed', counts: {}, tokens: { in: 0, out: 0 } };
    try {
      outcome = await findSources(page, { title, sentences }, send);
      if (outcome.status === 'failed') send('error', { code: 'ai_failed' });
    } catch (err) {
      serverLogger.error('Cite: a search broke off', { username, title, message: err.message, stack: err.stack });
      send('error', { code: 'server_error' });
    }
    recordCiteEvent({
      username,
      title,
      kind: 'find',
      run_id: runId,
      source_lang: source.host.split('.')[0],
      status: outcome.status,
      sentence_count: sentences.length,
      ...outcome.counts,
      tokens_in: outcome.tokens.in,
      tokens_out: outcome.tokens.out,
      duration_ms: Date.now() - begin
    });
    send('end', {});
    res.end();
  } catch (err) {
    if (streaming) {
      serverLogger.error('Error in cite endpoint:', { username, message: err.message, stack: err.stack });
      res.end();
    } else {
      sendError(res, err);
    }
  } finally {
    if (started) endRequest(username);
  }
});

// For the statistics only
router.post('/saved', requireLogin, (req, res) => {
  const { run_id: runId, saved } = req.body || {};
  const run = runs.get(runId);
  if (!Number.isInteger(saved) || saved < 1) return res.status(400).json({ error: 'Invalid number', code: 'bad_request' });
  if (!run || run.username !== req.wikiUser.username || run.reports >= MAX_REPORTS) {
    return res.status(404).json({ error: 'Unknown search', code: 'unknown_run' });
  }
  run.reports++;
  recordCiteEvent({
    username: run.username,
    title: run.title,
    kind: 'save',
    run_id: runId,
    source_lang: run.lang,
    saved_refs: Math.min(saved, MAX_SAVED)
  });
  res.json({ status: 'ok' });
});

module.exports = router;
