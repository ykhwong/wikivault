const fs = require('fs').promises;
const path = require('path');

// The WikiVault v2 script is served as plain source (no build step), like stats.js:
// shared/auth.js followed by every frontend/v2/*.js file in file-name order
// (00-..., 10-..., 99-bootstrap.js), joined into one script. Adding a file to
// frontend/v2/ needs no change here. The files are read again whenever one of them
// changes (or a file is added or removed), so editing them on the server is enough
// to deploy.
const FRONTEND_DIR = path.join(__dirname, '../../../frontend');
const AUTH_FILE = path.join(FRONTEND_DIR, 'shared/auth.js');
const V2_DIR = path.join(FRONTEND_DIR, 'v2');

let cached = null; // { key, content }

async function listFiles() {
  const names = (await fs.readdir(V2_DIR))
    .filter((name) => name.endsWith('.js'))
    .sort();
  return [AUTH_FILE, ...names.map((name) => path.join(V2_DIR, name))];
}

/**
 * @returns {Promise<string>} The combined script
 */
async function getV2Script() {
  const files = await listFiles();
  const stats = await Promise.all(files.map((f) => fs.stat(f)));
  const key = files.map((f, i) => `${f}:${stats[i].mtimeMs}:${stats[i].size}`).join('|');
  if (cached && cached.key === key) return cached.content;

  const parts = await Promise.all(files.map((f) => fs.readFile(f, 'utf8')));
  const content = parts.join('\n;\n');
  cached = { key, content };
  return content;
}

module.exports = {
  getV2Script,
  listFiles
};
