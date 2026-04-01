/**
 * database.js — sql.js (pure WASM SQLite, no native compilation needed)
 * Exposes a synchronous better-sqlite3-compatible API via getDb().
 * Emits 'saved' event on dbEvents after every write (used by backup module).
 */
const initSqlJs    = require('sql.js');
const bcrypt       = require('bcryptjs');
const fs           = require('fs');
const path         = require('path');
const EventEmitter = require('events');

const DB_PATH  = path.join(__dirname, 'finance.db');
const dbEvents = new EventEmitter();

let _sqlDb    = null;
let _initDone = false;

// ── Persist in-memory DB to disk + notify listeners ──────────────────────────
function saveDb() {
  const data = _sqlDb.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
  dbEvents.emit('saved');
}

// ── Statement wrapper (mimics better-sqlite3) ─────────────────────────────────
class Statement {
  constructor(sql) { this._sql = sql; }

  _norm(row) {
    if (!row) return row;
    const out = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = typeof v === 'bigint' ? Number(v) : v;
    }
    return out;
  }

  _params(args) {
    if (args.length === 0) return [];
    if (args.length === 1 && Array.isArray(args[0])) return args[0];
    return args;
  }

  run(...args) {
    const p = this._params(args);
    if (p.length) _sqlDb.run(this._sql, p);
    else          _sqlDb.run(this._sql);
    const res = _sqlDb.exec('SELECT last_insert_rowid()');
    const lastInsertRowid = Number(res[0]?.values[0][0] ?? 0);
    saveDb();
    return { lastInsertRowid, changes: _sqlDb.getRowsModified() };
  }

  get(...args) {
    const p    = this._params(args);
    const stmt = _sqlDb.prepare(this._sql);
    try {
      if (p.length) stmt.bind(p);
      if (stmt.step()) return this._norm(stmt.getAsObject());
      return undefined;
    } finally { stmt.free(); }
  }

  all(...args) {
    const p    = this._params(args);
    const stmt = _sqlDb.prepare(this._sql);
    const rows = [];
    try {
      if (p.length) stmt.bind(p);
      while (stmt.step()) rows.push(this._norm(stmt.getAsObject()));
    } finally { stmt.free(); }
    return rows;
  }
}

class DB {
  prepare(sql) { return new Statement(sql); }
  exec(sql)    { _sqlDb.exec(sql); saveDb(); return this; }
  pragma()     { return this; }
}

const _db = new DB();

// ── Public API ────────────────────────────────────────────────────────────────
let _initPromise = null;

async function init() {
  if (_initPromise) return _initPromise;

  _initPromise = (async () => {
    const SQL      = await initSqlJs();
    const fileData = fs.existsSync(DB_PATH) ? fs.readFileSync(DB_PATH) : null;
    _sqlDb         = fileData ? new SQL.Database(fileData) : new SQL.Database();

    // ── Schema ────────────────────────────────────────────────────────────────
    _sqlDb.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        username   TEXT    UNIQUE NOT NULL,
        email      TEXT    UNIQUE NOT NULL,
        password   TEXT           NOT NULL,
        role       TEXT    DEFAULT 'user',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS transactions (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id     INTEGER NOT NULL,
        type        TEXT    NOT NULL,
        amount      REAL    NOT NULL,
        category    TEXT    NOT NULL,
        description TEXT    DEFAULT '',
        remark      TEXT    DEFAULT '',
        date        TEXT    NOT NULL,
        created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
      );
    `);

    // ── Migration: add remark column if DB existed without it ─────────────────
    try { _sqlDb.exec("ALTER TABLE transactions ADD COLUMN remark TEXT DEFAULT ''"); }
    catch (_) { /* column already exists */ }

    saveDb();

    // ── Seed default admin ────────────────────────────────────────────────────
    const adminStmt = _sqlDb.prepare("SELECT id FROM users WHERE role = 'admin'");
    const hasAdmin  = adminStmt.step();
    adminStmt.free();

    if (!hasAdmin) {
      const hash = bcrypt.hashSync('admin123', 10);
      _sqlDb.run(
        "INSERT INTO users (username, email, password, role) VALUES (?, ?, ?, 'admin')",
        ['admin', 'admin@finance.com', hash]
      );
      saveDb();
      console.log('✔ Default admin created  →  username: admin  |  password: admin123');
    }

    _initDone = true;
    return _db;
  })();

  return _initPromise;
}

function getDb() {
  if (!_initDone) throw new Error('DB not ready — call await init() first');
  return _db;
}

module.exports = { init, getDb, dbEvents, DB_PATH };
