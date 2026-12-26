const fs = require('fs').promises;
const path = require('path');
const { listFiles } = require('./v2ScriptService');

// When WikiVault v2 was last updated, for its 정보 dialog (GET /api/v2/info):
//   frontend: newest modification time of the files of the v2 script (shared/auth.js
//             and frontend/v2/*.js), so it moves whenever app.js changes
//   backend:  newest modification time of the server code (server/src/**/*.js and
//             server/package.json). The server reads its code at start, so this is
//             when the code on disk was last changed.
const SERVER_DIR = path.join(__dirname, '../..');
const SRC_DIR = path.join(SERVER_DIR, 'src');
const BACKEND_TTL_MS = 60 * 1000;

let backendCache = null; // { at, value }

async function newestMtime(files) {
  const stats = await Promise.all(files.map((f) => fs.stat(f).catch(() => null)));
  const times = stats.filter(Boolean).map((s) => s.ctimeMs); // not mtime: upload tools can set that, even hours ahead
  return times.length ? Math.floor(Math.max(...times)) : null;
}

async function jsFilesUnder(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const lists = await Promise.all(entries.map((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return jsFilesUnder(full);
    return Promise.resolve(e.name.endsWith('.js') ? [full] : []);
  }));
  return lists.flat();
}

async function getFrontendUpdatedAt() {
  return newestMtime(await listFiles());
}

async function getBackendUpdatedAt() {
  if (backendCache && Date.now() - backendCache.at < BACKEND_TTL_MS) return backendCache.value;
  const files = await jsFilesUnder(SRC_DIR);
  files.push(path.join(SERVER_DIR, 'package.json'));
  const value = await newestMtime(files);
  backendCache = { at: Date.now(), value };
  return value;
}

/** @returns {Promise<{frontendUpdatedAt: number|null, backendUpdatedAt: number|null}>} ms since the epoch */
async function getUpdateTimes() {
  const [frontendUpdatedAt, backendUpdatedAt] = await Promise.all([getFrontendUpdatedAt(), getBackendUpdatedAt()]);
  return { frontendUpdatedAt, backendUpdatedAt };
}

module.exports = {
  getUpdateTimes
};
