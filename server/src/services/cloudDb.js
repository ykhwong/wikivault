const db = require('./statsDb');

// MariaDB (ToolsDB) driver of the cloud store (cloudStore.js).
// It shares the statistics read pool: ToolsDB limits connections per tool account,
// and cloud requests are small and short.
//
// utf8mb4_bin: paths are compared byte for byte (A.wiki and a.wiki are two files,
// as titles are). Key length: user_sub 32 + path 700 characters, at most 2928 bytes,
// under InnoDB's 3072-byte limit. `updated` is an ISO 8601 UTC string, so no time
// zone conversion can shift it.

const CREATE_SQL = `
CREATE TABLE IF NOT EXISTS cloud_entries (
  user_sub VARCHAR(32) NOT NULL,
  path VARCHAR(700) NOT NULL,
  parent VARCHAR(700) NOT NULL,
  name VARCHAR(255) NOT NULL,
  kind ENUM('file', 'folder') NOT NULL,
  content MEDIUMTEXT NULL,
  size INT UNSIGNED NOT NULL DEFAULT 0,
  rev INT UNSIGNED NULL,
  updated CHAR(20) CHARACTER SET ascii NOT NULL,
  PRIMARY KEY (user_sub, path),
  INDEX by_parent (user_sub, parent(255))
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`;

let ready = null;
function ensureTable() {
  if (!ready) {
    ready = db.query(CREATE_SQL).catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

const toEntry = (row) => (row ? {
  path: row.path,
  parent: row.parent,
  name: row.name,
  kind: row.kind,
  content: row.content,
  size: Number(row.size),
  rev: row.rev === null ? null : Number(row.rev),
  updated: row.updated
} : null);

async function q(sql, params) {
  await ensureTable();
  return db.query(sql, params);
}

function mariadbDriver() {
  return {
    async get(sub, path) {
      const rows = await q('SELECT * FROM cloud_entries WHERE user_sub = ? AND path = ?', [sub, path]);
      return toEntry(rows[0]);
    },

    async children(sub, parent) {
      const rows = await q(
        'SELECT path, parent, name, kind, NULL AS content, size, rev, updated FROM cloud_entries WHERE user_sub = ? AND parent = ?',
        [sub, parent]
      );
      return rows.map(toEntry);
    },

    async usage(sub) {
      const rows = await q('SELECT COUNT(*) AS entries, COALESCE(SUM(size), 0) AS bytes FROM cloud_entries WHERE user_sub = ?', [sub]);
      return { entries: Number(rows[0].entries), bytes: Number(rows[0].bytes) };
    },

    async putFolder(sub, e) {
      await q(
        "INSERT IGNORE INTO cloud_entries (user_sub, path, parent, name, kind, content, size, rev, updated) VALUES (?, ?, ?, ?, 'folder', NULL, 0, NULL, ?)",
        [sub, e.path, e.parent, e.name, e.updated]
      );
    },

    async putFile(sub, e, expected) {
      if (expected === null) {
        try {
          await q(
            "INSERT INTO cloud_entries (user_sub, path, parent, name, kind, content, size, rev, updated) VALUES (?, ?, ?, ?, 'file', ?, ?, 1, ?)",
            [sub, e.path, e.parent, e.name, e.content, e.size, e.updated]
          );
          return 1;
        } catch (err) {
          if (err.errno === 1062 || err.code === 'ER_DUP_ENTRY') return false;
          throw err;
        }
      }
      if (expected !== undefined) {
        const res = await q(
          "UPDATE cloud_entries SET content = ?, size = ?, rev = rev + 1, updated = ? WHERE user_sub = ? AND path = ? AND kind = 'file' AND rev = ?",
          [e.content, e.size, e.updated, sub, e.path, expected]
        );
        return Number(res.affectedRows) === 1 ? expected + 1 : false;
      }
      // Overwrite confirmed by the user: no rev check
      await q(
        "INSERT INTO cloud_entries (user_sub, path, parent, name, kind, content, size, rev, updated) VALUES (?, ?, ?, ?, 'file', ?, ?, 1, ?) " +
        'ON DUPLICATE KEY UPDATE content = VALUES(content), size = VALUES(size), rev = rev + 1, updated = VALUES(updated)',
        [sub, e.path, e.parent, e.name, e.content, e.size, e.updated]
      );
      const rows = await q('SELECT rev FROM cloud_entries WHERE user_sub = ? AND path = ?', [sub, e.path]);
      return Number(rows[0].rev);
    },

    // One UPDATE of the primary key: an existing target is a duplicate key, a file
    // saved or moved in between matches no row. Either way nothing changes.
    async moveFile(sub, from, e, expected) {
      try {
        const res = await q(
          "UPDATE cloud_entries SET path = ?, parent = ?, name = ?, updated = ? WHERE user_sub = ? AND path = ? AND kind = 'file' AND rev = ?",
          [e.path, e.parent, e.name, e.updated, sub, from, expected]
        );
        return Number(res.affectedRows) === 1;
      } catch (err) {
        if (err.errno === 1062 || err.code === 'ER_DUP_ENTRY') return false;
        throw err;
      }
    }
  };
}

module.exports = { mariadbDriver, CREATE_SQL };
