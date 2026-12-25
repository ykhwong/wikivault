const CONFIG = require('../config');
const { parseCnf } = require('./dbConfig');
const { createEventStore } = require('./eventStore');

const store = createEventStore({
  table: 'translate_events',
  createSql: `
CREATE TABLE IF NOT EXISTS translate_events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  ts DATETIME NOT NULL,
  username VARCHAR(255) NOT NULL,
  title VARCHAR(512),
  status VARCHAR(32),
  INDEX (ts),
  INDEX (username, ts)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  columns: ['ts', 'username', 'title', 'status'],
  spoolFile: CONFIG.DB.SPOOL_FILE
});

/**
 * Called once at server start. Never throws and never blocks startup on the DB.
 * @returns {Promise<void>}
 */
const initTranslateEventStore = store.init;

/**
 * Record one translate request. Never throws; callers do not need to await it.
 * @param {{ username: string, title?: string }} params
 * @returns {Promise<void>}
 */
function recordTranslateEvent({ username, title }) {
  return store.record({
    username: String(username),
    title: title == null ? null : String(title),
    status: 'requested'
  });
}

module.exports = {
  initTranslateEventStore,
  recordTranslateEvent,
  parseCnf
};
