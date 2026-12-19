const fs = require('fs');
const path = require('path');
const { serverLogger } = require('../config/logger');

// --- Frontend script file caching ---
// The script is read straight from the frontend source (no deploy.dat, no build step):
// shared/auth.js followed by core.js, joined into one script in the same order that
// util/deploy.js used (core.js uses createWikiVaultAuth from shared/auth.js).
// Whenever a file's timestamp (or size) changes, the files are read again, so editing
// core.js on the server is enough to deploy.
const FRONTEND_DIR = path.join(__dirname, '../../../frontend');
const FILES = [
  path.join(FRONTEND_DIR, 'shared/auth.js'),
  path.join(FRONTEND_DIR, 'core.js')
];

let cachedData = null, lastModified = null;
let cacheKey = null;
let pendingLoad = null;

// Same encoding that util/deploy.js applied to deploy.dat; gadget.js decodes it.
function encode(text) {
  return text.split("").map(char =>
    String.fromCharCode(char.charCodeAt(0) + 3)
  ).join("");
}

async function statFiles() {
  return Promise.all(FILES.map((f) => fs.promises.stat(f)));
}

function keyOf(stats) {
  return stats.map((s) => `${s.mtimeMs}:${s.size}`).join('|');
}

async function loadFile(stats) {
  try {
    const fileStats = stats || await statFiles();
    const parts = await Promise.all(FILES.map((f) => fs.promises.readFile(f, 'utf8')));

    // Version = newest timestamp of the files. It must change whenever the content
    // changes, because the gadget caches ?v=<lastModified> as immutable: if a file
    // was replaced by one with an older timestamp, move the version forward anyway.
    let version = Math.floor(Math.max(...fileStats.map((s) => s.mtimeMs)));
    if (lastModified && cacheKey !== null && version <= lastModified) {
      version = lastModified + 1;
    }

    cachedData = encode(parts.join('\n;\n'));
    lastModified = version;
    cacheKey = keyOf(fileStats);
  } catch (e) {
    serverLogger.error(`File load error: ${e.message}`);
  }
}

async function getFileData() {
  try {
    const stats = await statFiles();
    if (!cachedData || keyOf(stats) !== cacheKey) {
      // Concurrent requests share one reload
      if (!pendingLoad) {
        pendingLoad = loadFile(stats).finally(() => { pendingLoad = null; });
      }
      await pendingLoad;
    }
    return { cachedData, lastModified };
  } catch (e) {
    throw new Error("File not found or inaccessible");
  }
}

// initial load
loadFile().then(() =>
  serverLogger.info('Initial file load completed')
).catch(e =>
  serverLogger.error('Initial file load failed:', e)
);

module.exports = {
  getFileData,
  cachedData,
  lastModified
};
