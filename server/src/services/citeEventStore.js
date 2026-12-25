const CONFIG = require('../config');
const { createEventStore } = require('./eventStore');

// Searches for sources (/api/v2/cite), and the footnotes saved from them. kind:
//   'find': one search. status: 'ok', 'partial' or 'quick_only' (how many sentences had the
//     deep check), or 'failed'. The counts are of Korean sentences.
//   'save': footnotes that the user saved from a search (same run_id), as the frontend says.
const store = createEventStore({
  table: 'cite_events',
  createSql: `
CREATE TABLE IF NOT EXISTS cite_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  ts DATETIME NOT NULL,
  username VARCHAR(255) NOT NULL,
  title VARCHAR(512),
  kind VARCHAR(16) NOT NULL,
  run_id CHAR(36),
  source_lang VARCHAR(32),
  status VARCHAR(32),
  sentence_count SMALLINT UNSIGNED,
  match_count SMALLINT UNSIGNED,
  partial_count SMALLINT UNSIGNED,
  conflict_count SMALLINT UNSIGNED,
  saved_refs SMALLINT UNSIGNED,
  tokens_in INT UNSIGNED,
  tokens_out INT UNSIGNED,
  duration_ms INT UNSIGNED,
  INDEX (ts),
  INDEX (username, ts),
  INDEX (run_id)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  columns: ['ts', 'username', 'title', 'kind', 'run_id', 'source_lang', 'status', 'sentence_count', 'match_count',
    'partial_count', 'conflict_count', 'saved_refs', 'tokens_in', 'tokens_out', 'duration_ms'],
  spoolFile: CONFIG.DB.CITE_SPOOL_FILE,
  poolSize: 1
});

module.exports = {
  initCiteEventStore: store.init,
  recordCiteEvent: store.record
};
