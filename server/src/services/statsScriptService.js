const fs = require('fs').promises;
const path = require('path');

// The statistics page script is served as plain source (no build step, no deploy.dat):
// shared/auth.js followed by stats/stats.js, joined into one script. It is re-read
// whenever either file changes, so editing the files on the server is enough to deploy.
const FRONTEND_DIR = path.join(__dirname, '../../../frontend');
const FILES = [
  path.join(FRONTEND_DIR, 'shared/auth.js'),
  path.join(FRONTEND_DIR, 'stats/stats.js')
];

let cached = null; // { key, content }

/**
 * @returns {Promise<string>} The combined script
 */
async function getStatsScript() {
  const stats = await Promise.all(FILES.map((f) => fs.stat(f)));
  const key = stats.map((s) => `${s.mtimeMs}:${s.size}`).join('|');
  if (cached && cached.key === key) return cached.content;

  const parts = await Promise.all(FILES.map((f) => fs.readFile(f, 'utf8')));
  const content = parts.join('\n;\n');
  cached = { key, content };
  return content;
}

module.exports = {
  getStatsScript
};
