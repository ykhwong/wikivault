// WikiVault v2 cloud space (design §4): a private folder per wiki user.
//
// Entries are keyed by the user's central id ("sub" of the OAuth identify token), so
// a renamed account keeps its files. Paths follow the title <-> path rules of the
// frontend (frontend/v2/25-title-path.js): segments are already escaped there, page
// files end in '.wiki', and only page files can be created (design §5).
//
// Entry: { path, parent, name, kind: 'file'|'folder', content, size, rev, updated }
//   rev counts the saves of a file (1 on creation): it is what edit conflicts are
//   checked against, so a save made from another tab or computer is never overwritten
//   silently.
// Folders are entries of their own (empty folders exist); saving a file creates the
// folders above it.
//
// The storage itself is a driver (MariaDB in production, memory for tests and local
// development), so the rules here are the same for both.

// No require of ../config here, so tests run without the server's dependencies:
// the quota comes in through the constructor (cloudService.js passes CONFIG.CLOUD).
const DEFAULT_QUOTA = Object.freeze({
  MAX_FILE_BYTES: 2 * 1024 * 1024,
  MAX_TOTAL_BYTES: 50 * 1024 * 1024,
  MAX_ENTRIES: 5000
});

const LIMITS = Object.freeze({
  MAX_PATH_LENGTH: 700,
  MAX_SEGMENT_LENGTH: 240,
  MAX_DEPTH: 30
});

const EXT = '.wiki';

class CloudError extends Error {
  /**
   * @param {string} code machine-readable, e.g. 'editconflict', 'invalidpath'
   * @param {string} message
   * @param {number} statusCode
   */
  constructor(code, message, statusCode) {
    super(message);
    this.name = 'CloudError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const invalid = (message) => new CloudError('invalidpath', message, 400);

/**
 * Checks a path and splits it. '/' is the root (no segments).
 * Segments are file names as the frontend escapes them: no '/', '\', ':' etc.
 * @param {unknown} path
 * @returns {string[]} segments
 */
function parsePath(path) {
  if (typeof path !== 'string' || !path.startsWith('/')) throw invalid('Path must start with "/".');
  if (path.length > LIMITS.MAX_PATH_LENGTH) throw invalid('Path is too long.');
  if (path === '/') return [];
  const segments = path.slice(1).split('/');
  if (segments.length > LIMITS.MAX_DEPTH) throw invalid('Path is too deep.');
  for (const s of segments) {
    if (!s) throw invalid('Path has an empty segment.');
    if (s === '.' || s === '..') throw invalid('"." and ".." are not allowed.');
    if (s.length > LIMITS.MAX_SEGMENT_LENGTH) throw invalid('A name is too long.');
    // eslint-disable-next-line no-control-regex
    if (/[\\:?"*<>|\x00-\x1f\x7f]/.test(s)) throw invalid('Name has a character that must be escaped: ' + s);
    if (/[. ]$/.test(s)) throw invalid('Name must not end in a dot or a space: ' + s);
  }
  return segments;
}

const joinPath = (segments) => '/' + segments.join('/');
const parentOf = (segments) => joinPath(segments.slice(0, -1));
const isPageName = (name) => name.length > EXT.length && name.endsWith(EXT);

function filePath(path) {
  const segments = parsePath(path);
  if (!segments.length || !isPageName(segments[segments.length - 1])) {
    throw invalid('Only page files ending in ".wiki" can be stored.');
  }
  return segments;
}

function folderPath(path) {
  const segments = parsePath(path);
  if (segments.length && segments[segments.length - 1].endsWith(EXT)) {
    throw invalid('A folder name must not end in ".wiki".');
  }
  return segments;
}

const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

class CloudStore {
  /**
   * @param {Object} driver see memoryDriver for the methods
   * @param {Object} [quota] MAX_FILE_BYTES, MAX_TOTAL_BYTES, MAX_ENTRIES
   */
  constructor(driver, quota) {
    this.driver = driver;
    this.quota = Object.assign({}, DEFAULT_QUOTA, quota || {});
  }

  /**
   * Entries of a folder, folders first, then by name (code point order).
   * @returns {Promise<{path: string, entries: Object[], usage: Object}>}
   */
  async list(sub, path) {
    const segments = folderPath(path);
    const dir = joinPath(segments);
    if (segments.length) {
      const folder = await this.driver.get(sub, dir);
      if (!folder || folder.kind !== 'folder') throw new CloudError('notfound', 'No such folder: ' + dir, 404);
    }
    const rows = await this.driver.children(sub, dir);
    const entries = rows
      .map((r) => ({ name: r.name, kind: r.kind, size: r.size, rev: r.rev, updated: r.updated }))
      .sort((a, b) => (a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1) : a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return { path: dir, entries, usage: await this.usage(sub) };
  }

  /** @returns {Promise<{path, exists, text, rev, updated}>} */
  async read(sub, path) {
    const p = joinPath(filePath(path));
    const row = await this.driver.get(sub, p);
    if (!row || row.kind !== 'file') return { path: p, exists: false, text: '', rev: null, updated: null };
    return { path: p, exists: true, text: row.content, rev: row.rev, updated: row.updated };
  }

  /**
   * Saves a file. baseRev is the rev the text was edited from: null for a new file
   * (fails with 'articleexists' if one was created in between); a number for an
   * existing one (fails with 'editconflict' if it was saved since, 'pagedeleted' if
   * it is gone). force skips the check (overwrite after the user confirmed it).
   * @returns {Promise<{path, rev, updated, nochange}>}
   */
  async write(sub, path, text, baseRev, force = false) {
    const segments = filePath(path);
    const p = joinPath(segments);
    if (typeof text !== 'string') throw new CloudError('invalidtext', 'Text must be a string.', 400);
    const size = Buffer.byteLength(text, 'utf8');
    if (size > this.quota.MAX_FILE_BYTES) {
      throw new CloudError('toolarge', 'A file can be at most ' + this.quota.MAX_FILE_BYTES + ' bytes.', 413);
    }
    if (baseRev !== null && baseRev !== undefined && !Number.isInteger(baseRev)) {
      throw new CloudError('invalidbase', 'baseRev must be an integer or null.', 400);
    }

    const current = await this.driver.get(sub, p);
    if (current && current.kind !== 'file') throw invalid('A folder has that name.');
    if (!force) {
      if (baseRev === null || baseRev === undefined) {
        if (current) throw new CloudError('articleexists', 'The file was created in the meantime.', 409);
      } else if (!current) {
        throw new CloudError('pagedeleted', 'The file was deleted in the meantime.', 409);
      } else if (current.rev !== baseRev) {
        throw new CloudError('editconflict', 'The file was saved in the meantime (rev ' + current.rev + ').', 409);
      }
    }
    if (current && current.content === text) {
      return { path: p, rev: current.rev, updated: current.updated, nochange: true };
    }

    const usage = await this.usage(sub);
    const folders = [];
    for (let i = 1; i < segments.length; i++) folders.push(segments.slice(0, i));
    const missing = [];
    for (const f of folders) {
      if (!(await this.driver.get(sub, joinPath(f)))) missing.push(f);
    }
    const newEntries = missing.length + (current ? 0 : 1);
    if (usage.entries + newEntries > this.quota.MAX_ENTRIES) {
      throw new CloudError('quota', 'The cloud space can hold at most ' + this.quota.MAX_ENTRIES + ' files and folders.', 413);
    }
    if (usage.bytes - (current ? current.size : 0) + size > this.quota.MAX_TOTAL_BYTES) {
      throw new CloudError('quota', 'The cloud space is full (' + this.quota.MAX_TOTAL_BYTES + ' bytes).', 413);
    }

    const updated = nowIso();
    for (const f of missing) {
      await this.driver.putFolder(sub, { path: joinPath(f), parent: parentOf(f), name: f[f.length - 1], updated });
    }
    const entry = { path: p, parent: parentOf(segments), name: segments[segments.length - 1], content: text, size, updated };
    // The driver checks the expected rev again (compare-and-set), so two saves at the
    // same moment cannot both win.
    const expected = force ? undefined : current ? current.rev : null;
    const rev = await this.driver.putFile(sub, entry, expected);
    if (rev === false) throw new CloudError('editconflict', 'The file was saved in the meantime.', 409);
    return { path: p, rev, updated, nochange: false };
  }

  /**
   * Renames or moves a file (terminal mv, design §8). Folders are not moved.
   * baseRev, if given, must still be the file's rev ('editconflict' otherwise); the
   * target must not exist ('articleexists'). The folders above the target are created.
   * The file keeps its rev counter.
   * @returns {Promise<{from, path, rev, updated}>}
   */
  async move(sub, from, to, baseRev) {
    const fromSegments = filePath(from);
    const toSegments = filePath(to);
    const f = joinPath(fromSegments);
    const t = joinPath(toSegments);
    if (f === t) throw invalid('The source and the target are the same file.');
    if (baseRev !== null && baseRev !== undefined && !Number.isInteger(baseRev)) {
      throw new CloudError('invalidbase', 'baseRev must be an integer or null.', 400);
    }
    const current = await this.driver.get(sub, f);
    if (!current || current.kind !== 'file') throw new CloudError('notfound', 'No such file: ' + f, 404);
    if (baseRev !== null && baseRev !== undefined && current.rev !== baseRev) {
      throw new CloudError('editconflict', 'The file was saved in the meantime (rev ' + current.rev + ').', 409);
    }
    if (await this.driver.get(sub, t)) throw new CloudError('articleexists', 'The target already exists: ' + t, 409);

    const missing = [];
    for (let i = 1; i < toSegments.length; i++) {
      const folder = toSegments.slice(0, i);
      const existing = await this.driver.get(sub, joinPath(folder));
      if (existing && existing.kind !== 'folder') throw invalid('A file has the name of a folder in the target path.');
      if (!existing) missing.push(folder);
    }
    const usage = await this.usage(sub);
    if (usage.entries + missing.length > this.quota.MAX_ENTRIES) {
      throw new CloudError('quota', 'The cloud space can hold at most ' + this.quota.MAX_ENTRIES + ' files and folders.', 413);
    }
    const updated = nowIso();
    for (const folder of missing) {
      await this.driver.putFolder(sub, { path: joinPath(folder), parent: parentOf(folder), name: folder[folder.length - 1], updated });
    }
    const entry = { path: t, parent: parentOf(toSegments), name: toSegments[toSegments.length - 1], updated };
    // Compare-and-set again in the driver: saved or moved in between, or target created
    const moved = await this.driver.moveFile(sub, f, entry, current.rev);
    if (!moved) throw new CloudError('editconflict', 'The file or the target changed in the meantime.', 409);
    return { from: f, path: t, rev: current.rev, updated };
  }

  /** Creates a folder and the folders above it. Existing folders are fine. */
  async mkdir(sub, path) {
    const segments = folderPath(path);
    if (!segments.length) throw invalid('The root folder always exists.');
    const usage = await this.usage(sub);
    const updated = nowIso();
    let created = 0;
    for (let i = 1; i <= segments.length; i++) {
      const f = segments.slice(0, i);
      const existing = await this.driver.get(sub, joinPath(f));
      if (existing) {
        if (existing.kind !== 'folder') throw invalid('A file has that name.');
        continue;
      }
      if (usage.entries + created + 1 > this.quota.MAX_ENTRIES) {
        throw new CloudError('quota', 'The cloud space can hold at most ' + this.quota.MAX_ENTRIES + ' files and folders.', 413);
      }
      await this.driver.putFolder(sub, { path: joinPath(f), parent: parentOf(f), name: f[f.length - 1], updated });
      created++;
    }
    return { path: joinPath(segments), created: created > 0 };
  }

  /** @returns {Promise<{entries: number, bytes: number, limits: Object}>} */
  async usage(sub) {
    const u = await this.driver.usage(sub);
    return {
      entries: u.entries,
      bytes: u.bytes,
      limits: { fileBytes: this.quota.MAX_FILE_BYTES, totalBytes: this.quota.MAX_TOTAL_BYTES, entries: this.quota.MAX_ENTRIES }
    };
  }
}

/**
 * In-memory driver: tests and local development (CLOUD_STORE=memory).
 * Driver methods:
 *   get(sub, path)               -> entry | null
 *   children(sub, parent)        -> entries
 *   usage(sub)                   -> { entries, bytes }
 *   putFolder(sub, entry)        folder entry; no-op if it exists
 *   putFile(sub, entry, expected) -> new rev, or false when the current rev is not
 *                                  `expected` (null: must not exist; undefined: no check)
 *   moveFile(sub, from, entry, expected) -> true, or false when the file at `from` is
 *                                  not at rev `expected` or entry.path exists already.
 *                                  entry: { path, parent, name, updated }
 */
function memoryDriver() {
  const users = new Map(); // sub -> Map(path -> entry)
  const of = (sub) => {
    if (!users.has(sub)) users.set(sub, new Map());
    return users.get(sub);
  };
  const copy = (e) => (e ? Object.assign({}, e) : null);
  return {
    async get(sub, path) {
      return copy(of(sub).get(path));
    },
    async children(sub, parent) {
      return [...of(sub).values()].filter((e) => e.parent === parent).map(copy);
    },
    async usage(sub) {
      const all = [...of(sub).values()];
      return { entries: all.length, bytes: all.reduce((n, e) => n + (e.size || 0), 0) };
    },
    async putFolder(sub, entry) {
      const map = of(sub);
      if (!map.has(entry.path)) map.set(entry.path, Object.assign({ kind: 'folder', content: null, size: 0, rev: null }, entry));
    },
    async putFile(sub, entry, expected) {
      const map = of(sub);
      const current = map.get(entry.path);
      if (expected !== undefined) {
        if (expected === null ? !!current : !current || current.rev !== expected) return false;
      }
      const rev = current ? current.rev + 1 : 1;
      map.set(entry.path, Object.assign({}, entry, { kind: 'file', rev }));
      return rev;
    },
    async moveFile(sub, from, entry, expected) {
      const map = of(sub);
      const current = map.get(from);
      if (!current || current.kind !== 'file' || current.rev !== expected || map.has(entry.path)) return false;
      map.delete(from);
      map.set(entry.path, Object.assign({}, current, entry));
      return true;
    }
  };
}

module.exports = {
  CloudStore,
  CloudError,
  LIMITS,
  DEFAULT_QUOTA,
  parsePath,
  memoryDriver
};
