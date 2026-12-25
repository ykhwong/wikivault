// node --test tests/eventStore.test.js   (from server/; needs no npm install)
// Recording of events, with a stand-in for the database
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const db = { up: true, created: [], sql: '', rows: [] };
const pool = () => ({
  query: async (sql) => { if (!db.up) throw new Error('down'); db.created.push(sql); },
  end: async () => {},
  getConnection: async () => {
    if (!db.up) throw new Error('down');
    return { beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
      batch: async (sql, rows) => { db.sql = sql; db.rows.push(...rows); } };
  }
});
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'dotenv') return { config() {} };
  if (request === 'mariadb') return { createPool: pool };
  if (/config\/logger$/.test(request)) return { serverLogger: { info() {}, warn() {}, error() {} } };
  if (/dbConfig$/.test(request)) return { buildConnectionOptions: async () => ({}), parseCnf() {} };
  return load.call(this, request, ...rest);
};
const CONFIG = require('../src/config');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wikivault-'));
CONFIG.DB.NAME = 'test';
CONFIG.DB.SPOOL_FILE = path.join(dir, 't.jsonl');
CONFIG.DB.CITE_SPOOL_FILE = path.join(dir, 'c.jsonl');
const { recordTranslateEvent, parseCnf } = require('../src/services/translateEventStore');
const { recordCiteEvent } = require('../src/services/citeEventStore');
test.after(() => { Module._load = load; fs.rmSync(dir, { recursive: true, force: true }); });

test('translate events are stored as before', async () => {
  await recordTranslateEvent({ username: 'Ted', title: 'Paris' });
  assert.equal(db.sql, 'INSERT INTO translate_events (ts, username, title, status) VALUES (?, ?, ?, ?)');
  assert.match(db.rows[0][0], /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  assert.deepEqual(db.rows[0].slice(1), ['Ted', 'Paris', 'requested']);
  assert.equal(typeof parseCnf, 'function');
});

test('every column of cite_events is in the table, and fields that are not given are NULL', async () => {
  db.rows = [];
  await recordCiteEvent({ username: 'Ted', title: '파리', kind: 'save', run_id: 'r', saved_refs: 2 });
  const columns = /\(([^)]*)\) VALUES/.exec(db.sql)[1].split(', ');
  const sql = db.created.find((s) => s.includes('cite_events'));
  columns.forEach((c) => assert.match(sql, new RegExp(`\\n  ${c} [A-Z]`)));
  const row = Object.fromEntries(columns.map((c, i) => [c, db.rows[0][i]]));
  assert.equal(row.saved_refs, 2);
  assert.equal(row.tokens_in, null);
});

test('events wait in the file of their own table while the database is down', async () => {
  db.up = false;
  db.rows = [];
  await recordCiteEvent({ username: 'Ted', title: 'A', kind: 'find' });
  await recordCiteEvent({ username: 'Ted', title: 'B', kind: 'find' });
  assert.equal(fs.readFileSync(CONFIG.DB.CITE_SPOOL_FILE, 'utf8').trim().split('\n').length, 2);
  assert.equal(fs.existsSync(CONFIG.DB.SPOOL_FILE), false);
  db.up = true;
  await recordCiteEvent({ username: 'Ted', title: 'C', kind: 'find' });
  assert.deepEqual(db.rows.map((row) => row[2]).sort(), ['A', 'B', 'C']);
  assert.equal(fs.existsSync(CONFIG.DB.CITE_SPOOL_FILE), false);
});
