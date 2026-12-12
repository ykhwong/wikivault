const CONFIG = require('../config');
const { verifySessionToken } = require('../services/sessionService');
const { serverLogger } = require('../config/logger');

/**
 * Reads "Authorization: Bearer <token>" and, if valid, sets req.wikiUser.
 * Requests with an invalid/expired token are rejected with 401 so the gadget can log in again.
 */
function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match) return next();

  const user = verifySessionToken(match[1]);
  if (!user) {
    return res.status(401).json({ error: 'Session expired. Please log in again.', code: 'invalid_token' });
  }
  req.wikiUser = user;
  next();
}

/**
 * Requires a verified user. The verified username replaces whatever the client sent
 * in the body, so routes can keep reading req.body.username.
 * With OAUTH_ENFORCE=false, unauthenticated requests fall back to the body username (legacy).
 */
function requireUser(req, res, next) {
  if (req.wikiUser) {
    if (req.body && typeof req.body === 'object') {
      req.body.username = req.wikiUser.username;
    }
    return next();
  }
  if (!CONFIG.OAUTH.ENFORCE) return next();
  return res.status(401).json({ error: 'Login required.', code: 'auth_required' });
}

/**
 * Requires a verified user with at least the given statistics role, and sets req.statsRole.
 * Unlike requireUser there is no OAUTH_ENFORCE=false fallback: a token is always needed.
 * @param {'viewer'|'admin'} required
 */
function requireStatsAccess(required) {
  // Loaded here so the statistics modules stay out of the require graph of the other routes
  const { getRole, roleSatisfies } = require('../services/statsAccessStore');
  return async function statsAccess(req, res, next) {
    if (!req.wikiUser) {
      return res.status(401).json({ error: 'Login required.', code: 'auth_required' });
    }
    let role;
    try {
      role = await getRole(req.wikiUser);
    } catch (err) {
      serverLogger.warn('stats access check failed', { message: err.message, code: err.code });
      return res.status(503).json({ error: 'Access check is unavailable. Try again later.', code: 'access_unavailable' });
    }
    if (!roleSatisfies(role, required)) {
      return res.status(403).json({ error: 'You do not have access to the statistics.', code: 'stats_forbidden', role: role || null });
    }
    req.statsRole = role;
    next();
  };
}

module.exports = {
  authenticate,
  requireUser,
  requireStatsAccess
};
