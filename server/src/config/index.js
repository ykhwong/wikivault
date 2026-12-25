require('dotenv').config();
const path = require('path');
const os = require('os');

// Reads a non-negative integer environment variable, or the fallback when unset or invalid
function envInt(name, fallback) {
  const n = parseInt(process.env[name], 10);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

const CONFIG = {
  REQUEST: {
    MAX_BATCH_SIZE: 50,      // Size of wiki request batch
    FILE_SIZE_LIMIT: '50mb'
  },
  API: {
    // A single Gemini API key. GEMINI_API_KEYS is still read as a fallback for old .env files,
    // but it must hold exactly one key (no commas).
    KEY: (process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEYS || '').trim(),
    GEMINI_URL:
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      "gemini-3.1-flash-lite:streamGenerateContent",
    // The same model, answering at once (JSON)
    GEMINI_JSON_URL:
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      "gemini-3.1-flash-lite:generateContent",
    GEMINI_OLD_URL:
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      "gemini-2.5-flash:streamGenerateContent",
    WIKI_URL: "https://en.wikipedia.org/w/api.php",
    KO_WIKI_URL: "https://ko.wikipedia.org/w/api.php",
    // Wikimedia asks every client for a descriptive User-Agent and may refuse generic ones (e.g. axios/x.y)
    WIKI_USER_AGENT: 'WikiVault/1.0 (https://tedbot.toolforge.org)',
    CHECKPAGE_JSON_URL: "https://ko.wikipedia.org/w/index.php?title=위키백과:도구/WikiVault/CheckPageJSON&action=raw",
    TRANSLATE_USAGE_FILE: path.join(__dirname, '../../translate_usage.json'),
    CITE_USAGE_FILE: path.join(__dirname, '../../cite_usage.json')
  },
  GEMINI: {
    // Each Gemini model gets its own limiter with these settings (Gemini quotas are per model).
    // Defaults suit a paid key; lower them if the key's quota is small.
    // Minimum gap between the starts of two requests to the same model
    MIN_INTERVAL_MS: envInt('GEMINI_MIN_INTERVAL_MS', 100),
    // Requests to the same model waiting for Gemini's first response at once
    // (a slot is freed as soon as the response starts streaming)
    MAX_CONCURRENT: envInt('GEMINI_MAX_CONCURRENT', 10),
    // Retries after a 429 (quota) or 503 (overloaded) answer, before giving up
    MAX_RETRIES: envInt('GEMINI_MAX_RETRIES', 3),
    // First retry waits about this long, doubling each time (plus jitter); Retry-After wins if sent
    RETRY_BASE_DELAY_MS: envInt('GEMINI_RETRY_BASE_DELAY_MS', 1000),
    RETRY_MAX_DELAY_MS: 30 * 1000
  },
  // Finding sources (/api/v2/cite). The quick check asks QUICK_MODEL without much thinking,
  // and SECOND_MODEL, which has to agree; the deep check asks DEEP_MODEL.
  CITE: {
    QUICK_MODEL: process.env.CITE_QUICK_MODEL || 'gemini-3-flash-preview',
    SECOND_MODEL: process.env.CITE_SECOND_MODEL || 'gemini-3.1-flash-lite',
    DEEP_MODEL: process.env.CITE_DEEP_MODEL || 'gemini-3-flash-preview',
    MAX_SENTENCES: 30,       // Korean sentences per request
    BATCH_SIZE: 15,          // of those, how many go into one question
    QUICK_TIMEOUT_MS: 30 * 1000,
    DEEP_TIMEOUT_MS: 45 * 1000    // usually 10 to 25 s; now and then an answer never comes
  },
  CORS: {
    ALLOWED_ORIGINS: ["https://ko.wikipedia.org", "https://ko.m.wikipedia.org"]
  },
  // Maintenance templates to remove are listed in ./maintenanceTemplates.js
  TEMPLATES_TO_CLEANUP: [
    { "from": ["Citation"], "to": "인용" },
    { "from": ["Cite web"], "to": "웹 인용" },
    { "from": ["Cite news"], "to": "뉴스 인용" },
    { "from": ["Cite book"], "to": "서적 인용" },
    { "from": ["Cite journal"], "to": "저널 인용" },
    { "from": ["Webarchive"], "to": "웹아카이브" },
    { "from": ["Main"], "to": "본문" },
    { "from": ["See also"], "to": "참고" },
    { "from": ["Further"], "to": "추가 정보" },
    { "from": ["Langx"], "to": "llang" },
  ],
  UPDATE_INTERVAL: 3600000,  // 1 hour
  OAUTH: {
    // OAuth 1.0a consumer (registered on Meta-Wiki, applicable to ko.wikipedia.org)
    CONSUMER_KEY: process.env.OAUTH_CONSUMER_KEY || '',
    CONSUMER_SECRET: process.env.OAUTH_CONSUMER_SECRET || '',
    // Must start with the callback URL registered for the consumer
    CALLBACK_URL: process.env.OAUTH_CALLBACK_URL || 'https://tedbot.toolforge.org/oauth/callback',
    // Special:OAuth/initiate, /token, /identify are called through this index.php
    INDEX_URL: process.env.OAUTH_INDEX_URL || 'https://ko.wikipedia.org/w/index.php',
    // Users are sent here to approve the request (central wiki)
    AUTHORIZE_URL: process.env.OAUTH_AUTHORIZE_URL || 'https://meta.wikimedia.org/wiki/Special:OAuth/authorize',
    // Expected "iss" of the identify JWT (canonical server of the wiki that served /identify)
    IDENTIFY_ISSUER: process.env.OAUTH_IDENTIFY_ISSUER || '',
    // Secret used to sign WikiVault session tokens handed to the gadget
    SESSION_SECRET: process.env.SESSION_SECRET || '',
    SESSION_TTL_MS: (parseInt(process.env.SESSION_TTL_DAYS, 10) || 30) * 24 * 60 * 60 * 1000,
    // Pending login (request token) lifetime
    PENDING_TTL_MS: 10 * 60 * 1000,
    MAX_PENDING: 1000,
    // When true, /api/translate, /api/fast-translate, /api/create and /api/get-source-info
    // require a valid session token and ignore the username sent in the request body.
    ENFORCE: process.env.OAUTH_ENFORCE !== 'false',
    USER_AGENT: 'WikiVault/1.0 (https://tedbot.toolforge.org; OAuth login)'
  },
  DB: {
    // true (default): read user/password from replica.my.cnf (Toolforge ToolsDB)
    // false: use DB_USER / DB_PASSWORD (your own MariaDB)
    USE_REPLICA_CNF: process.env.DB_USE_REPLICA_CNF !== 'false',
    REPLICA_CNF_PATH: process.env.DB_REPLICA_CNF_PATH || path.join(os.homedir(), 'replica.my.cnf'),
    // Empty host falls back to ToolsDB when USE_REPLICA_CNF is true
    HOST: process.env.DB_HOST || '',
    PORT: parseInt(process.env.DB_PORT, 10) || 3306,
    USER: process.env.DB_USER || '',
    PASSWORD: process.env.DB_PASSWORD || '',
    // Empty name disables DB recording of events
    NAME: process.env.DB_NAME || '',
    TOOLSDB_HOST: 'tools.db.svc.wikimedia.cloud',
    // Events of each table that could not be inserted wait here (JSON Lines) until the DB is reachable
    SPOOL_FILE: path.join(__dirname, '../../translate_events.pending.jsonl'),
    CITE_SPOOL_FILE: path.join(__dirname, '../../cite_events.pending.jsonl'),
    SPOOL_MAX_LINES: 100000,
    RETRY_INTERVAL_MS: 60 * 1000
  },
  WIKI_REPLICA: {
    // Korean Wikipedia's database copy (Wiki Replicas), read with the user and password of
    // DB.REPLICA_CNF_PATH. Reachable from Wikimedia Cloud only; elsewhere point HOST and
    // PORT to an SSH tunnel.
    HOST: process.env.WIKI_REPLICA_HOST || 'kowiki.web.db.svc.wikimedia.cloud',
    PORT: parseInt(process.env.WIKI_REPLICA_PORT, 10) || 3306,
    NAME: 'kowiki_p',
    QUERY_TIMEOUT_S: 30
  },
  CLOUD: {
    // Where the v2 cloud space keeps files: 'mariadb' (ToolsDB, the default when DB_NAME
    // is set), 'memory' (local testing only: lost on restart) or 'off'
    STORE: process.env.CLOUD_STORE || (process.env.DB_NAME ? 'mariadb' : 'off'),
    MAX_FILE_BYTES: parseInt(process.env.CLOUD_MAX_FILE_BYTES, 10) || 2 * 1024 * 1024,     // kowiki's page size limit
    MAX_TOTAL_BYTES: parseInt(process.env.CLOUD_MAX_TOTAL_BYTES, 10) || 50 * 1024 * 1024,  // per user
    MAX_ENTRIES: parseInt(process.env.CLOUD_MAX_ENTRIES, 10) || 5000                       // files and folders per user
  },
  STATS: {
    // Comma-separated wiki user names that are always statistics admins (e.g. "Ted,Other user").
    // They cannot be changed or removed through the admin UI, so access is never locked out.
    ADMINS: (process.env.STATS_ADMINS || '').split(',').map((s) => s.trim()).filter(Boolean),
    // How long a stats_access lookup is reused before asking the DB again
    ACCESS_CACHE_MS: 60 * 1000
  },
  LOGS: {
    DIR: 'log',
    SERVER: 'server.log',
    API_TRANSLATE: 'api_translate.log',
    API_CREATE: 'api_create.log'
  }
};

module.exports = CONFIG;



