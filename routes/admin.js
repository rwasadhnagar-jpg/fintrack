const express  = require('express');
const { getDb } = require('../database');
const { authenticateToken, requireAdmin } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireAdmin);

// ── GET /api/admin/stats ──────────────────────────────────────────────────────
router.get('/stats', (req, res) => {
  const db        = getDb();
  const userCount = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'user'").get();
  const txCount   = db.prepare('SELECT COUNT(*) AS cnt FROM transactions').get();
  const money     = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type='income'  THEN amount ELSE 0 END),0) AS total_income,
      COALESCE(SUM(CASE WHEN type='expense' THEN amount ELSE 0 END),0) AS total_expenses
    FROM transactions
  `).get();

  res.json({
    total_users:        userCount?.cnt        ?? 0,
    total_transactions: txCount?.cnt          ?? 0,
    total_income:       money?.total_income   ?? 0,
    total_expenses:     money?.total_expenses ?? 0,
    net_flow:           (money?.total_income ?? 0) - (money?.total_expenses ?? 0)
  });
});

// ── GET /api/admin/users ──────────────────────────────────────────────────────
router.get('/users', (req, res) => {
  const db    = getDb();
  const users = db.prepare(`
    SELECT
      u.id, u.username, u.email, u.created_at,
      COALESCE(SUM(CASE WHEN t.type='income'  THEN t.amount ELSE 0 END),0) AS total_income,
      COALESCE(SUM(CASE WHEN t.type='expense' THEN t.amount ELSE 0 END),0) AS total_expenses,
      COUNT(t.id) AS transaction_count
    FROM users u
    LEFT JOIN transactions t ON u.id = t.user_id
    WHERE u.role = 'user'
    GROUP BY u.id
    ORDER BY u.created_at DESC
  `).all();

  res.json(users.map(u => ({ ...u, balance: u.total_income - u.total_expenses })));
});

// ── GET /api/admin/transactions — all transactions, optionally filtered by user
router.get('/transactions', (req, res) => {
  const db      = getDb();
  const user_id = req.query.user_id ? parseInt(req.query.user_id) : null;

  let sql    = `
    SELECT t.*, u.username
    FROM transactions t
    JOIN users u ON t.user_id = u.id
  `;
  const params = [];

  if (user_id) {
    sql += ' WHERE t.user_id = ?';
    params.push(user_id);
  }
  sql += ' ORDER BY t.date DESC, t.created_at DESC';

  const transactions = db.prepare(sql).all(...params);

  const summary = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type='income'  THEN amount ELSE 0 END),0) AS total_income,
      COALESCE(SUM(CASE WHEN type='expense' THEN amount ELSE 0 END),0) AS total_expenses,
      COUNT(*) AS count
    FROM transactions
    ${user_id ? 'WHERE user_id = ?' : ''}
  `).get(...(user_id ? [user_id] : []));

  res.json({
    transactions,
    summary: {
      total_income:   summary?.total_income   ?? 0,
      total_expenses: summary?.total_expenses ?? 0,
      balance:        (summary?.total_income ?? 0) - (summary?.total_expenses ?? 0),
      count:          summary?.count          ?? 0
    }
  });
});

// ── GET /api/admin/users/:id/transactions ─────────────────────────────────────
router.get('/users/:id/transactions', (req, res) => {
  const db  = getDb();
  const uid = parseInt(req.params.id);

  const user = db.prepare(
    "SELECT id, username, email, created_at FROM users WHERE id = ? AND role = 'user'"
  ).get(uid);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const transactions = db.prepare(
    'SELECT * FROM transactions WHERE user_id = ? ORDER BY date DESC, created_at DESC'
  ).all(uid);

  const summary = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type='income'  THEN amount ELSE 0 END),0) AS total_income,
      COALESCE(SUM(CASE WHEN type='expense' THEN amount ELSE 0 END),0) AS total_expenses
    FROM transactions WHERE user_id = ?
  `).get(uid);

  res.json({
    user,
    transactions,
    summary: {
      total_income:   summary?.total_income   ?? 0,
      total_expenses: summary?.total_expenses ?? 0,
      balance:        (summary?.total_income ?? 0) - (summary?.total_expenses ?? 0)
    }
  });
});

// ── PUT /api/admin/transactions/:id/remark ────────────────────────────────────
router.put('/transactions/:id/remark', (req, res) => {
  const db   = getDb();
  const txId = parseInt(req.params.id);
  const { remark } = req.body;

  if (remark === undefined) {
    return res.status(400).json({ error: 'remark field required' });
  }

  const tx = db.prepare('SELECT id FROM transactions WHERE id = ?').get(txId);
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });

  db.prepare('UPDATE transactions SET remark = ? WHERE id = ?')
    .run((remark || '').trim(), txId);

  res.json({ message: 'Remark saved', txId, remark: (remark || '').trim() });
});

module.exports = router;
