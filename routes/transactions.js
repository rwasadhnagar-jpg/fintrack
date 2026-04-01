const express  = require('express');
const { getDb } = require('../database');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

const INCOME_CATEGORIES  = ['Salary', 'Freelance', 'Investment', 'Business', 'Gift', 'Other'];
const EXPENSE_CATEGORIES = ['Food', 'Transport', 'Housing', 'Healthcare', 'Entertainment', 'Shopping', 'Education', 'Bills', 'Other'];
const ALL_CATEGORIES     = [...new Set([...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES])];

// ── GET /api/transactions ─────────────────────────────────────────────────────
router.get('/', authenticateToken, (req, res) => {
  const db = getDb();
  const { type, category, limit = 100, offset = 0 } = req.query;

  let query  = 'SELECT * FROM transactions WHERE user_id = ?';
  const params = [req.user.id];

  if (type && ['income', 'expense'].includes(type)) {
    query += ' AND type = ?';
    params.push(type);
  }
  if (category && ALL_CATEGORIES.includes(category)) {
    query += ' AND category = ?';
    params.push(category);
  }

  query += ' ORDER BY date DESC, created_at DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit), parseInt(offset));

  const transactions = db.prepare(query).all(...params);

  const summary = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type = 'income'  THEN amount ELSE 0 END), 0) AS total_income,
      COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS total_expenses
    FROM transactions WHERE user_id = ?
  `).get(req.user.id);

  res.json({
    transactions,
    summary: {
      total_income:   summary ? summary.total_income   : 0,
      total_expenses: summary ? summary.total_expenses : 0,
      balance:        summary ? summary.total_income - summary.total_expenses : 0
    }
  });
});

// ── POST /api/transactions ────────────────────────────────────────────────────
router.post('/', authenticateToken, (req, res) => {
  const db = getDb();
  const { type, amount, category, description, date } = req.body;

  if (!type || !amount || !category || !date) {
    return res.status(400).json({ error: 'Type, amount, category, and date are required' });
  }
  if (!['income', 'expense'].includes(type)) {
    return res.status(400).json({ error: 'Type must be "income" or "expense"' });
  }
  const parsed = parseFloat(amount);
  if (isNaN(parsed) || parsed <= 0) {
    return res.status(400).json({ error: 'Amount must be a positive number' });
  }
  if (!ALL_CATEGORIES.includes(category)) {
    return res.status(400).json({ error: 'Invalid category' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Date must be in YYYY-MM-DD format' });
  }

  try {
    const result = db.prepare(
      'INSERT INTO transactions (user_id, type, amount, category, description, date) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(req.user.id, type, parsed, category, (description || '').trim(), date);

    const transaction = db.prepare('SELECT * FROM transactions WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(transaction);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to save transaction' });
  }
});

// ── DELETE /api/transactions/:id ──────────────────────────────────────────────
router.delete('/:id', authenticateToken, (req, res) => {
  const db = getDb();
  const transaction = db.prepare(
    'SELECT * FROM transactions WHERE id = ? AND user_id = ?'
  ).get(parseInt(req.params.id), req.user.id);

  if (!transaction) {
    return res.status(404).json({ error: 'Transaction not found or access denied' });
  }

  db.prepare('DELETE FROM transactions WHERE id = ?').run(parseInt(req.params.id));
  res.json({ message: 'Transaction deleted successfully' });
});

module.exports = router;
