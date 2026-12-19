const CONFIG = require('../config');
const { serverLogger } = require('../config/logger');
const { CloudStore, CloudError, memoryDriver } = require('./cloudStore');

// Cloud space API without the web framework, so routes/cloud.js (Express) and a
// plain http server for local testing answer the same way.
//   handle(action, user, body) -> { status, body }
// user: req.wikiUser ({ username, sub }) of a verified WikiVault session, or null.

let store = null;

function getStore() {
  if (store) return store;
  if (CONFIG.CLOUD.STORE === 'memory') {
    serverLogger.warn('Cloud space uses the in-memory store: files are lost on restart.');
    store = new CloudStore(memoryDriver(), CONFIG.CLOUD);
  } else if (CONFIG.CLOUD.STORE === 'mariadb') {
    const { mariadbDriver } = require('./cloudDb');
    store = new CloudStore(mariadbDriver(), CONFIG.CLOUD);
  }
  return store;
}

/** For tests: use this store instead of the configured one */
function setStore(s) {
  store = s;
}

const ACTIONS = {
  list: (s, sub, b) => s.list(sub, b.path),
  read: (s, sub, b) => s.read(sub, b.path),
  write: (s, sub, b) => s.write(sub, b.path, b.text, b.baseRev === undefined ? null : b.baseRev, b.force === true),
  mkdir: (s, sub, b) => s.mkdir(sub, b.path),
  move: (s, sub, b) => s.move(sub, b.from, b.to, b.baseRev === undefined ? null : b.baseRev),
  usage: (s, sub) => s.usage(sub)
};

async function handle(action, user, body) {
  if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) {
    return { status: 404, body: { error: 'Unknown action.', code: 'unknownaction' } };
  }
  if (!user || !user.sub) {
    return { status: 401, body: { error: 'Login required.', code: 'auth_required' } };
  }
  const s = getStore();
  if (!s) {
    return { status: 503, body: { error: 'The cloud space is not available on this server.', code: 'cloud_unavailable' } };
  }
  try {
    const result = await ACTIONS[action](s, String(user.sub), body && typeof body === 'object' ? body : {});
    return { status: 200, body: result };
  } catch (err) {
    if (err instanceof CloudError) {
      return { status: err.statusCode, body: { error: err.message, code: err.code } };
    }
    serverLogger.error('cloud ' + action + ' failed', { message: err.message, code: err.code });
    return { status: 503, body: { error: 'The cloud space is unavailable. Try again later.', code: 'cloud_unavailable' } };
  }
}

module.exports = { handle, getStore, setStore };
