const axios = require('axios');
const fs = require('fs').promises;
const CONFIG = require('../config');
const { serverLogger } = require('../config/logger');

const CHECKPAGE_TIMEOUT_MS = 10000;
const USER_API_TIMEOUT_MS = 10000;

/**
 * What is counted, each on its own: AI translations, and searches for sources (/api/v2/cite).
 * limit: its setting in CheckPageJSON, in a tier or with "default_" in front. Where 'cite'
 * has none, the number for translations is its limit too.
 */
const KINDS = {
  translate: { file: () => CONFIG.API.TRANSLATE_USAGE_FILE, limit: 'max_calls_per_day' },
  cite: { file: () => CONFIG.API.CITE_USAGE_FILE, limit: 'max_cite_calls_per_day' }
};

/** @type {Promise<void> | null} - mutex for serialize file writes */
let usageFileLock = Promise.resolve();

/**
 * Fetch and parse CheckPageJSON from Korean Wikipedia.
 * @returns {Promise<object>} Parsed config ({ settings: { tiers, default_max_calls_per_day }, blocklist })
 * @throws {Error} On network or parse failure
 */
async function fetchCheckPageJSON() {
  const url = CONFIG.API.CHECKPAGE_JSON_URL;
  const res = await axios.get(url, {
    timeout: CHECKPAGE_TIMEOUT_MS,
    responseType: 'text',
    headers: { 'User-Agent': 'WikiVault/1.0 (Translate limit check)' }
  });
  const raw = res.data;
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('CheckPageJSON empty response');
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error(`CheckPageJSON parse error: ${e.message}`);
  }
}

/**
 * Fetch user groups and rights from Korean Wikipedia API.
 * @param {string} username - MediaWiki username
 * @returns {Promise<string[]>} Combined list of group and right names (lowercase)
 * @throws {Error} On network failure or user not found
 */
async function fetchUserRights(username) {
  const apiUrl = CONFIG.API.KO_WIKI_URL;
  const params = {
    action: 'query',
    list: 'users',
    ususers: username,
    usprop: 'groups|rights',
    format: 'json',
    origin: '*'
  };
  const res = await axios.get(apiUrl, {
    params,
    timeout: USER_API_TIMEOUT_MS,
    headers: { 'User-Agent': 'WikiVault/1.0 (Translate limit check)' }
  });
  const data = res.data;
  const users = data?.query?.users;
  if (!Array.isArray(users) || users.length === 0) {
    throw new Error('User not found or API returned no users');
  }
  const u = users[0];
  if (u.userid === undefined || u.userid === null) {
    throw new Error('User does not exist');
  }
  const groups = Array.isArray(u.groups) ? u.groups : [];
  const rights = Array.isArray(u.rights) ? u.rights : [];
  return [...groups, ...rights].map((s) => String(s).toLowerCase());
}

/**
 * Get today's date in KST as YYYY-MM-DD.
 * @returns {string}
 */
function getTodayKSTDate() {
  return new Date().toLocaleString('en-CA', { timeZone: 'Asia/Seoul' }).slice(0, 10);
}

/**
 * Read usage file. Returns empty structure if file missing or invalid.
 * @param {'translate'|'cite'} [kind]
 * @returns {Promise<Record<string, Record<string, number>>>}
 */
async function readUsageFile(kind = 'translate') {
  const filePath = KINDS[kind].file();
  try {
    const data = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(data);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch (e) {
    if (e.code !== 'ENOENT') {
      serverLogger.warn('Usage file read error:', { path: filePath, message: e.message });
    }
  }
  return {};
}

/**
 * Get the day before a YYYY-MM-DD date string.
 * @param {string} date - YYYY-MM-DD
 * @returns {string} YYYY-MM-DD
 */
function getPreviousDate(date) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Write usage atomically: write to a temp file, then rename over the target,
 * so a crash mid-write never leaves a truncated file.
 * @param {object} usage
 * @param {'translate'|'cite'} kind
 * @returns {Promise<void>}
 */
async function writeUsageFileAtomic(usage, kind) {
  const filePath = KINDS[kind].file();
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(usage, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

/**
 * Increment usage for date/username and save. Serialized with a simple lock.
 * Only the given date and the day before it are kept; older dates are dropped.
 * @param {string} date - YYYY-MM-DD (KST)
 * @param {string} username
 * @param {'translate'|'cite'} [kind]
 * @returns {Promise<void>}
 */
async function incrementAndSaveUsage(date, username, kind = 'translate') {
  const task = usageFileLock.then(async () => {
    const usage = await readUsageFile(kind);
    const keep = new Set([date, getPreviousDate(date)]);
    for (const key of Object.keys(usage)) {
      if (!keep.has(key)) delete usage[key];
    }
    if (!usage[date]) usage[date] = {};
    usage[date][username] = (usage[date][username] || 0) + 1;
    await writeUsageFileAtomic(usage, kind);
  });
  // Keep the chain alive if this write fails, so later writes still run.
  usageFileLock = task.catch(() => {});
  await task;
}

/**
 * Normalize a max_calls_per_day value.
 * null / -1 => Infinity (unlimited). Non-negative number => floored integer.
 * Anything else (missing, invalid) => 0 (deny), logged as a warning.
 * @param {*} raw
 * @param {string} label - For logging
 * @returns {number}
 */
function normalizeLimit(raw, label) {
  if (raw === null || raw === -1 || raw === '-1') return Infinity;
  const n = Number(raw);
  if (raw !== undefined && raw !== '' && Number.isFinite(n) && n >= 0) {
    return Math.floor(n);
  }
  serverLogger.warn('CheckPageJSON invalid max_calls_per_day; treating as 0', { label, value: raw });
  return 0;
}

/**
 * The setting of a kind in a tier, or in the settings (prefix 'default_'); that of
 * translations when it has none of its own.
 * @returns {string} name of the setting
 */
function limitKey(from, kind, prefix = '') {
  const own = prefix + KINDS[kind].limit;
  return Object.prototype.hasOwnProperty.call(from, own) ? own : prefix + KINDS.translate.limit;
}

/**
 * Normalize CheckPageJSON settings.tiers into a predictable shape.
 * @param {object} settings
 * @param {'translate'|'cite'} kind
 * @returns {{ name: string, limit: number, groups: string[], users: string[] }[]}
 */
function normalizeTiers(settings, kind) {
  const tiers = Array.isArray(settings.tiers) ? settings.tiers : [];
  return tiers
    .filter((t) => t && typeof t === 'object')
    .map((t, i) => {
      const name = t.name ? String(t.name) : `tier_${i}`;
      return {
        name,
        limit: normalizeLimit(t[limitKey(t, kind)], name),
        groups: Array.isArray(t.groups) ? t.groups.map((g) => String(g).trim().toLowerCase()) : [],
        users: Array.isArray(t.users) ? t.users.map((u) => String(u).trim()) : []
      };
    });
}

/**
 * Resolve the tier for a user.
 * 1) A tier that lists the user explicitly in `users` wins (first such tier in array order).
 * 2) Otherwise, the first tier (array order) whose `groups` intersect the user's groups/rights.
 * 3) Otherwise, settings.default_max_calls_per_day (missing => 0).
 * @param {object} settings
 * @param {string} username
 * @param {string[]} userRights - Lowercase groups/rights
 * @param {'translate'|'cite'} kind
 * @returns {{ name: string, limit: number }}
 */
function resolveTier(settings, username, userRights, kind) {
  const tiers = normalizeTiers(settings, kind);
  const name = username.trim();

  const byUser = tiers.find((t) => t.users.includes(name));
  if (byUser) return byUser;

  const byGroup = tiers.find((t) => t.groups.some((g) => userRights.includes(g)));
  if (byGroup) return byGroup;

  const defaultKey = limitKey(settings, kind, 'default_');
  const hasDefault = Object.prototype.hasOwnProperty.call(settings, defaultKey);
  return {
    name: 'default',
    limit: hasDefault ? normalizeLimit(settings[defaultKey], 'default') : 0
  };
}

/**
 * What a user has left today (KST).
 * state: 'ok', 'used_up' (the day's calls are gone), 'not_allowed' (a limit of 0: no tier
 * and no default) or 'blocked' (blocklist).
 * limit and remaining: null for unlimited users, and when blocked.
 * @param {object} config - Parsed CheckPageJSON
 * @param {string} username
 * @param {string[]} userRights - Lowercase groups/rights
 * @param {'translate'|'cite'} [kind]
 * @returns {Promise<{ state: string, limit: number|null, used: number, remaining: number|null }>}
 */
async function getQuota(config, username, userRights, kind = 'translate') {
  const usage = await readUsageFile(kind);
  const used = (usage[getTodayKSTDate()] || {})[username] || 0;

  const blocklist = config.blocklist || {};
  const blockUsers = Array.isArray(blocklist.users) ? blocklist.users : [];
  if (blockUsers.map((u) => String(u).trim()).includes(username.trim())) {
    return { state: 'blocked', limit: null, used, remaining: null };
  }

  const settings = config.settings && typeof config.settings === 'object' ? config.settings : {};
  const { limit } = resolveTier(settings, username, userRights, kind);
  if (limit === Infinity) return { state: 'ok', limit: null, used, remaining: null };
  const remaining = Math.max(0, limit - used);
  return { state: limit === 0 ? 'not_allowed' : remaining ? 'ok' : 'used_up', limit, used, remaining };
}

/**
 * Determine if user is allowed and why not if blocked.
 * code: the state of getQuota(), for the frontend
 * @param {object} config - Parsed CheckPageJSON
 * @param {string} username
 * @param {string[]} userRights - Lowercase groups/rights
 * @param {'translate'|'cite'} [kind]
 * @returns {Promise<{ allowed: boolean, statusCode?: number, code?: string, message?: string }>}
 */
async function checkLimit(config, username, userRights, kind = 'translate') {
  const { state, limit } = await getQuota(config, username, userRights, kind);
  if (state === 'ok') return { allowed: true };
  if (state === 'blocked') {
    return { allowed: false, statusCode: 403, code: state, message: 'Access denied (blocklist).' };
  }
  return {
    allowed: false,
    statusCode: 429,
    code: state,
    message: `Daily limit reached (${limit} calls per day in KST).`
  };
}

module.exports = {
  fetchCheckPageJSON,
  fetchUserRights,
  getTodayKSTDate,
  readUsageFile,
  incrementAndSaveUsage,
  getQuota,
  checkLimit
};
