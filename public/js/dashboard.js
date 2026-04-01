// ── Change Password ───────────────────────────────────────────────────────────
function openChangePw() {
  document.getElementById('cp-current').value = '';
  document.getElementById('cp-new').value = '';
  document.getElementById('cp-confirm').value = '';
  document.getElementById('cp-error').classList.add('hidden');
  document.getElementById('cp-success').classList.add('hidden');
  document.getElementById('changepw-modal').classList.remove('hidden');
}
function closeChangePw() {
  document.getElementById('changepw-modal').classList.add('hidden');
}
async function submitChangePw() {
  const current = document.getElementById('cp-current').value.trim();
  const newPw   = document.getElementById('cp-new').value.trim();
  const confirm = document.getElementById('cp-confirm').value.trim();
  const errEl   = document.getElementById('cp-error');
  const okEl    = document.getElementById('cp-success');
  errEl.classList.add('hidden');
  okEl.classList.add('hidden');
  if (!current || !newPw || !confirm) { errEl.textContent = 'All fields are required.'; errEl.classList.remove('hidden'); return; }
  if (newPw !== confirm) { errEl.textContent = 'New passwords do not match.'; errEl.classList.remove('hidden'); return; }
  if (newPw.length < 6)  { errEl.textContent = 'New password must be at least 6 characters.'; errEl.classList.remove('hidden'); return; }
  const base = window.API_BASE || '';
  const res  = await fetch(`${base}/api/auth/change-password`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('ft_token')}` },
    body: JSON.stringify({ currentPassword: current, newPassword: newPw })
  });
  const data = await res.json();
  if (!res.ok) { errEl.textContent = data.error || 'Failed to change password.'; errEl.classList.remove('hidden'); }
  else { okEl.textContent = 'Password changed successfully!'; okEl.classList.remove('hidden'); setTimeout(closeChangePw, 1500); }
}

// ── Auth Guard ────────────────────────────────────────────────────────────────
const token = localStorage.getItem('ft_token');
const user  = JSON.parse(localStorage.getItem('ft_user') || 'null');

if (!token || !user) {
  window.location.href = '/index.html';
} else if (user.role === 'admin') {
  window.location.href = '/admin.html';
}

// ── Constants ─────────────────────────────────────────────────────────────────
const INCOME_CATEGORIES  = ['Salary', 'Freelance', 'Investment', 'Business', 'Gift', 'Other'];
const EXPENSE_CATEGORIES = ['Food', 'Transport', 'Housing', 'Healthcare', 'Entertainment', 'Shopping', 'Education', 'Bills', 'Other'];

let allTransactions = [];
let currentType     = 'income';

// ── Init ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('header-username').textContent = user.username;

  // Set today's date as default
  document.getElementById('tx-date').value = new Date().toISOString().split('T')[0];

  buildCategoryOptions('income');
  buildFilterCategories();
  loadTransactions();
});

// ── API Helper ────────────────────────────────────────────────────────────────
async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...(options.headers || {})
    }
  });
  if (res.status === 401 || res.status === 403) { logout(); return null; }
  return res;
}

// ── Logout ────────────────────────────────────────────────────────────────────
function logout() {
  localStorage.removeItem('ft_token');
  localStorage.removeItem('ft_user');
  window.location.href = '/index.html';
}

// ── Category Dropdowns ────────────────────────────────────────────────────────
function buildCategoryOptions(type) {
  const cats   = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const select = document.getElementById('tx-category');
  select.innerHTML = '<option value="" disabled selected>Select category…</option>';
  cats.forEach(c => {
    const opt = document.createElement('option');
    opt.value = opt.textContent = c;
    select.appendChild(opt);
  });
}

function buildFilterCategories() {
  const all    = [...new Set([...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES])].sort();
  const select = document.getElementById('filter-category');
  all.forEach(c => {
    const opt = document.createElement('option');
    opt.value = opt.textContent = c;
    select.appendChild(opt);
  });
}

// ── Type Selection ────────────────────────────────────────────────────────────
function selectType(type) {
  currentType = type;
  document.getElementById('tx-type').value = type;

  document.getElementById('btn-income').classList.toggle('active', type === 'income');
  document.getElementById('btn-expense').classList.toggle('active', type === 'expense');

  buildCategoryOptions(type);
}

// ── Load Transactions ─────────────────────────────────────────────────────────
async function loadTransactions() {
  try {
    const res  = await apiFetch('/api/transactions');
    if (!res) return;
    const data = await res.json();

    allTransactions = data.transactions || [];
    renderSummary(data.summary);
    renderTransactions(allTransactions);
  } catch {
    showTxError('Failed to load transactions.');
  }
}

// ── Render Summary ────────────────────────────────────────────────────────────
function renderSummary(summary) {
  const balance = summary.balance;
  document.getElementById('balance').textContent       = formatCurrency(balance);
  document.getElementById('total-income').textContent  = formatCurrency(summary.total_income);
  document.getElementById('total-expenses').textContent= formatCurrency(summary.total_expenses);

  const balanceEl = document.getElementById('balance');
  balanceEl.style.color = balance >= 0 ? 'var(--balance)' : 'var(--expense)';
}

// ── Render Transactions ───────────────────────────────────────────────────────
function renderTransactions(transactions) {
  const loading = document.getElementById('tx-loading');
  const empty   = document.getElementById('tx-empty');
  const list    = document.getElementById('transactions-list');

  loading.classList.add('hidden');

  if (transactions.length === 0) {
    empty.classList.remove('hidden');
    list.classList.add('hidden');
    return;
  }

  empty.classList.add('hidden');
  list.classList.remove('hidden');

  list.innerHTML = transactions.map(tx => `
    <div class="tx-item" id="tx-${tx.id}">
      <div class="tx-icon ${tx.type}">${tx.type === 'income' ? '&#x2191;' : '&#x2193;'}</div>
      <div class="tx-body">
        <div class="tx-top">
          <span class="tx-category">${escHtml(tx.category)}</span>
          <span class="tx-amount ${tx.type}">
            ${tx.type === 'income' ? '+' : '-'}${formatCurrency(tx.amount)}
          </span>
        </div>
        <div class="tx-desc">
          ${escHtml(tx.description || '')}
          <span class="tx-date">${formatDate(tx.date)}</span>
        </div>
        ${tx.remark && tx.remark.trim()
          ? `<div class="remark-display">&#x1F4DD; <em>${escHtml(tx.remark)}</em></div>`
          : ''}
      </div>
      <div class="tx-actions">
        <button class="btn btn-danger" onclick="deleteTransaction(${tx.id})">Delete</button>
      </div>
    </div>
  `).join('');
}

// ── Filters ───────────────────────────────────────────────────────────────────
function applyFilters() {
  const type     = document.getElementById('filter-type').value;
  const category = document.getElementById('filter-category').value;

  let filtered = allTransactions;
  if (type)     filtered = filtered.filter(t => t.type === type);
  if (category) filtered = filtered.filter(t => t.category === category);

  renderTransactions(filtered);
}

// ── Add Transaction ───────────────────────────────────────────────────────────
async function handleAddTransaction(e) {
  e.preventDefault();
  hideAlerts();

  const body = {
    type:        document.getElementById('tx-type').value,
    amount:      document.getElementById('tx-amount').value,
    category:    document.getElementById('tx-category').value,
    description: document.getElementById('tx-description').value,
    date:        document.getElementById('tx-date').value
  };

  setLoading(true);

  try {
    const res  = await apiFetch('/api/transactions', { method: 'POST', body: JSON.stringify(body) });
    if (!res) return;
    const data = await res.json();

    if (!res.ok) {
      showTxError(data.error || 'Failed to add transaction');
      return;
    }

    showTxSuccess('Transaction added successfully!');
    document.getElementById('transaction-form').reset();
    document.getElementById('tx-date').value = new Date().toISOString().split('T')[0];
    selectType('income');

    await loadTransactions();
    setTimeout(hideAlerts, 3000);
  } catch {
    showTxError('Network error. Please try again.');
  } finally {
    setLoading(false);
  }
}

// ── Delete Transaction ────────────────────────────────────────────────────────
async function deleteTransaction(id) {
  if (!confirm('Delete this transaction?')) return;

  try {
    const res = await apiFetch(`/api/transactions/${id}`, { method: 'DELETE' });
    if (!res) return;

    if (res.ok) {
      document.getElementById(`tx-${id}`)?.remove();
      allTransactions = allTransactions.filter(t => t.id !== id);
      await loadTransactions();
    } else {
      const data = await res.json();
      alert(data.error || 'Failed to delete');
    }
  } catch {
    alert('Network error. Please try again.');
  }
}

// ── UI Helpers ────────────────────────────────────────────────────────────────
function setLoading(loading) {
  const btn    = document.getElementById('tx-btn');
  const text   = btn.querySelector('.btn-text');
  const loader = btn.querySelector('.btn-loader');
  btn.disabled = loading;
  text.classList.toggle('hidden', loading);
  loader.classList.toggle('hidden', !loading);
}

function showTxError(msg) {
  const el = document.getElementById('tx-error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

function showTxSuccess(msg) {
  const el = document.getElementById('tx-success');
  el.textContent = msg;
  el.classList.remove('hidden');
}

function hideAlerts() {
  document.getElementById('tx-error').classList.add('hidden');
  document.getElementById('tx-success').classList.add('hidden');
}

function formatCurrency(amount) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount);
}

function formatDate(dateStr) {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
}

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
