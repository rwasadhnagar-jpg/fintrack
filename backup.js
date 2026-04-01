/**
 * backup.js — Real-time Google Sheets backup + cloud restore
 * ─────────────────────────────────────────────────────────────────────────────
 * Credentials can be supplied two ways:
 *   1. credentials.json file (local dev)
 *   2. GOOGLE_CREDENTIALS env var containing the JSON string (Railway / cloud)
 *
 * The Sheet has two tabs:
 *   • Transactions  — every transaction (all users)
 *   • Users         — every registered user + balances + password hash
 * ─────────────────────────────────────────────────────────────────────────────
 */

const fs   = require('fs');
const path = require('path');

const CREDENTIALS_PATH = path.join(__dirname, 'credentials.json');
const DB_PATH          = path.join(__dirname, 'finance.db');

// Load .env
try {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    fs.readFileSync(envPath, 'utf8').split('\n').forEach(line => {
      const [k, ...v] = line.split('=');
      if (k && v.length) process.env[k.trim()] = v.join('=').trim();
    });
  }
} catch (_) {}

let _sheets      = null;
let _sheetId     = null;
let _backupTimer = null;
let _enabled     = false;

// ── Load credentials (file or env var) ───────────────────────────────────────
function loadCredentials() {
  if (process.env.GOOGLE_CREDENTIALS) {
    try { return JSON.parse(process.env.GOOGLE_CREDENTIALS); }
    catch (e) { console.error('✗  GOOGLE_CREDENTIALS env var is not valid JSON:', e.message); }
  }
  if (fs.existsSync(CREDENTIALS_PATH)) {
    try { return JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf8')); }
    catch (e) { console.error('✗  credentials.json is invalid:', e.message); }
  }
  return null;
}

// ── Initialize ────────────────────────────────────────────────────────────────
async function init() {
  const credentials = loadCredentials();
  if (!credentials) {
    console.log('ℹ  Backup: no credentials found — backup disabled.');
    return false;
  }

  _sheetId = process.env.GOOGLE_SHEETS_ID;
  if (!_sheetId) {
    console.log('ℹ  Backup: GOOGLE_SHEETS_ID not set — backup disabled.');
    return false;
  }

  try {
    const { google } = require('googleapis');
    const auth = new google.auth.GoogleAuth({
      credentials,
      scopes: [
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/drive.file'
      ]
    });
    _sheets  = google.sheets({ version: 'v4', auth });
    _enabled = true;
    console.log('✔  Google Sheets backup enabled. Sheet ID:', _sheetId);
    return true;
  } catch (err) {
    console.error('✗  Backup init failed:', err.message);
    return false;
  }
}

// ── Write data to Google Sheet ────────────────────────────────────────────────
async function performBackup() {
  if (!_enabled) return;

  try {
    const { getDb } = require('./database');
    const db = getDb();

    const transactions = db.prepare(`
      SELECT t.*, u.username FROM transactions t
      JOIN users u ON t.user_id = u.id
      ORDER BY t.date DESC, t.created_at DESC
    `).all();

    const users = db.prepare(`
      SELECT u.id, u.username, u.email, u.password, u.role, u.created_at,
        COALESCE(SUM(CASE WHEN t.type='income'  THEN t.amount ELSE 0 END),0) AS total_income,
        COALESCE(SUM(CASE WHEN t.type='expense' THEN t.amount ELSE 0 END),0) AS total_expenses,
        COUNT(t.id) AS transaction_count
      FROM users u
      LEFT JOIN transactions t ON u.id = t.user_id
      GROUP BY u.id
    `).all();

    // ── Sheet: Transactions ───────────────────────────────────────────────────
    const txRows = [
      ['ID', 'UserID', 'User', 'Type', 'Amount', 'Category', 'Description', 'Remark', 'Date', 'Created At']
    ];
    transactions.forEach(t => {
      txRows.push([
        t.id, t.user_id, t.username, t.type, t.amount,
        t.category, t.description || '', t.remark || '',
        t.date, t.created_at
      ]);
    });

    // ── Sheet: Users (includes password hash for restore) ─────────────────────
    const userRows = [
      ['ID', 'Username', 'Email', 'PasswordHash', 'Role', 'Total Income', 'Total Expenses', 'Balance', 'Transactions', 'Joined']
    ];
    users.forEach(u => {
      userRows.push([
        u.id, u.username, u.email, u.password, u.role,
        u.total_income, u.total_expenses,
        u.total_income - u.total_expenses,
        u.transaction_count, u.created_at
      ]);
    });

    // ── Ensure sheets exist ───────────────────────────────────────────────────
    const meta           = await _sheets.spreadsheets.get({ spreadsheetId: _sheetId });
    const existingSheets = meta.data.sheets.map(s => s.properties.title);

    const requests = [];
    for (const name of ['Transactions', 'Users']) {
      if (!existingSheets.includes(name)) {
        requests.push({ addSheet: { properties: { title: name } } });
      }
    }
    if (requests.length > 0) {
      await _sheets.spreadsheets.batchUpdate({
        spreadsheetId: _sheetId,
        requestBody: { requests }
      });
    }

    // ── Write Transactions ────────────────────────────────────────────────────
    await _sheets.spreadsheets.values.clear({ spreadsheetId: _sheetId, range: 'Transactions' });
    await _sheets.spreadsheets.values.update({
      spreadsheetId: _sheetId,
      range: 'Transactions!A1',
      valueInputOption: 'RAW',
      requestBody: { values: txRows }
    });

    // ── Write Users ───────────────────────────────────────────────────────────
    await _sheets.spreadsheets.values.clear({ spreadsheetId: _sheetId, range: 'Users' });
    await _sheets.spreadsheets.values.update({
      spreadsheetId: _sheetId,
      range: 'Users!A1',
      valueInputOption: 'RAW',
      requestBody: { values: userRows }
    });

    console.log(`☁  Synced to Google Sheets at ${new Date().toLocaleTimeString()} — ${transactions.length} transactions, ${users.length} users`);
  } catch (err) {
    console.error('✗  Sheets backup failed:', err.message);
  }
}

// ── Debounced backup ──────────────────────────────────────────────────────────
function scheduleBackup() {
  if (!_enabled) return;
  if (_backupTimer) clearTimeout(_backupTimer);
  _backupTimer = setTimeout(performBackup, 30_000);
}

// ── Restore from Google Sheets if DB is missing / empty ──────────────────────
async function restoreIfNeeded() {
  if (!_enabled) return;

  // Skip if local DB already has data (> 8KB means real data, not just schema)
  if (fs.existsSync(DB_PATH) && fs.statSync(DB_PATH).size > 8192) {
    console.log('✔  Local database found — skipping restore.');
    return;
  }

  console.log('🔄  No local database — attempting restore from Google Sheets...');

  try {
    const usersRes = await _sheets.spreadsheets.values.get({
      spreadsheetId: _sheetId,
      range: 'Users!A2:J10000'
    });
    const txRes = await _sheets.spreadsheets.values.get({
      spreadsheetId: _sheetId,
      range: 'Transactions!A2:J100000'
    });

    const userRows = usersRes.data.values || [];
    const txRows   = txRes.data.values   || [];

    if (userRows.length === 0) {
      console.log('ℹ  No backup data in Google Sheets — starting fresh.');
      return;
    }

    // Build DB from Sheets data using sql.js directly
    const initSqlJs = require('sql.js');
    const SQL       = await initSqlJs();
    const sqlDb     = new SQL.Database();

    sqlDb.exec(`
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

    // Restore users
    // Columns: ID, Username, Email, PasswordHash, Role, TotalIncome, TotalExpenses, Balance, Transactions, Joined
    for (const row of userRows) {
      const [id, username, email, password, role, , , , , created_at] = row;
      if (!username || !email || !password) continue;
      try {
        sqlDb.run(
          'INSERT OR IGNORE INTO users (id, username, email, password, role, created_at) VALUES (?,?,?,?,?,?)',
          [Number(id), username, email, password, role || 'user', created_at || new Date().toISOString()]
        );
      } catch (_) {}
    }

    // Restore transactions
    // Columns: ID, UserID, User, Type, Amount, Category, Description, Remark, Date, Created At
    for (const row of txRows) {
      const [id, user_id, , type, amount, category, description, remark, date, created_at] = row;
      if (!user_id || !type || !amount) continue;
      try {
        sqlDb.run(
          'INSERT OR IGNORE INTO transactions (id, user_id, type, amount, category, description, remark, date, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
          [Number(id), Number(user_id), type, Number(amount), category, description || '', remark || '', date, created_at || new Date().toISOString()]
        );
      } catch (_) {}
    }

    fs.writeFileSync(DB_PATH, Buffer.from(sqlDb.export()));
    sqlDb.close();

    console.log(`✅  Restored from Google Sheets — ${userRows.length} users, ${txRows.length} transactions`);
  } catch (err) {
    console.error('✗  Restore from Sheets failed:', err.message);
    console.log('   Starting with fresh database.');
  }
}

module.exports = { init, scheduleBackup, performBackup, restoreIfNeeded };
