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
if (!token || !user)          { window.location.href = '/index.html'; }
else if (user.role !== 'admin') { window.location.href = '/dashboard.html'; }

// ── State ─────────────────────────────────────────────────────────────────────
let allUsers          = [];
let _remarkTxId       = null;
let _remarkSourceList = null; // 'all' | 'modal'
let _modalUserId      = null;

// ── Init ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('header-username').textContent = user.username;
  loadStats();
  loadAllTransactions();
  loadUsers();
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

function logout() {
  localStorage.removeItem('ft_token');
  localStorage.removeItem('ft_user');
  window.location.href = '/index.html';
}

// ── Tab Switching ─────────────────────────────────────────────────────────────
function switchTab(tab) {
  document.getElementById('tab-transactions').classList.toggle('hidden', tab !== 'transactions');
  document.getElementById('tab-users').classList.toggle('hidden', tab !== 'users');
  document.getElementById('tab-btn-transactions').classList.toggle('active', tab === 'transactions');
  document.getElementById('tab-btn-users').classList.toggle('active', tab === 'users');
}

// ── Load Stats ────────────────────────────────────────────────────────────────
async function loadStats() {
  try {
    const res  = await apiFetch('/api/admin/stats');
    if (!res) return;
    const data = await res.json();
    document.getElementById('stat-users').textContent        = data.total_users        ?? 0;
    document.getElementById('stat-transactions').textContent = data.total_transactions ?? 0;
    document.getElementById('stat-income').textContent       = fmt(data.total_income   || 0);
    document.getElementById('stat-expenses').textContent     = fmt(data.total_expenses || 0);
  } catch { console.error('Failed to load stats'); }
}

// ── Load All Transactions ─────────────────────────────────────────────────────
async function loadAllTransactions() {
  const userId   = document.getElementById('tx-user-filter').value;
  const typeFilter = document.getElementById('tx-type-filter').value;

  document.getElementById('all-tx-loading').classList.remove('hidden');
  document.getElementById('all-tx-empty').classList.add('hidden');
  document.getElementById('all-tx-list').classList.add('hidden');

  try {
    const url  = '/api/admin/transactions' + (userId ? `?user_id=${userId}` : '');
    const res  = await apiFetch(url);
    if (!res) return;
    const data = await res.json();

    let txs = data.transactions || [];
    if (typeFilter) txs = txs.filter(t => t.type === typeFilter);

    // Update summary strip
    const inc = txs.reduce((s,t) => t.type==='income'  ? s+t.amount : s, 0);
    const exp = txs.reduce((s,t) => t.type==='expense' ? s+t.amount : s, 0);
    document.getElementById('strip-count').textContent    = txs.length;
    document.getElementById('strip-income').textContent   = fmt(inc);
    document.getElementById('strip-expenses').textContent = fmt(exp);
    document.getElementById('strip-balance').textContent  = fmt(inc - exp);

    document.getElementById('all-tx-loading').classList.add('hidden');

    if (txs.length === 0) {
      document.getElementById('all-tx-empty').classList.remove('hidden');
      return;
    }

    const list = document.getElementById('all-tx-list');
    list.innerHTML = txs.map(tx => renderAdminTx(tx)).join('');
    list.classList.remove('hidden');
  } catch (e) {
    document.getElementById('all-tx-loading').textContent = 'Failed to load transactions.';
  }
}

function renderAdminTx(tx) {
  const hasRemark = tx.remark && tx.remark.trim();
  return `
    <div class="tx-item" id="admin-tx-${tx.id}">
      <div class="tx-icon ${tx.type}">${tx.type === 'income' ? '&#x2191;' : '&#x2193;'}</div>
      <div class="tx-body">
        <div class="tx-top">
          <span class="tx-category">
            <span class="user-pill">${escHtml(tx.username || '')}</span>
            ${escHtml(tx.category)}
          </span>
          <span class="tx-amount ${tx.type}">
            ${tx.type === 'income' ? '+' : '-'}${fmt(tx.amount)}
          </span>
        </div>
        <div class="tx-desc">
          ${escHtml(tx.description || '')}
          <span class="tx-date">${fmtDate(tx.date)}</span>
        </div>
        ${hasRemark ? `<div class="remark-display">&#x1F4DD; <em>${escHtml(tx.remark)}</em></div>` : ''}
      </div>
      <div class="tx-actions" style="display:flex;flex-direction:column;gap:.35rem;">
        <button class="btn btn-remark" onclick="openRemarkModal(${tx.id}, '${escHtml(tx.category)}', '${escHtml(tx.remark || '')}', 'all')">
          ${hasRemark ? '&#x270E; Edit Remark' : '&#x1F4DD; Add Remark'}
        </button>
      </div>
    </div>
  `;
}

// ── Load Users ────────────────────────────────────────────────────────────────
async function loadUsers() {
  document.getElementById('users-loading').classList.remove('hidden');
  document.getElementById('users-empty').classList.add('hidden');
  document.getElementById('users-table-wrapper').classList.add('hidden');

  try {
    const res  = await apiFetch('/api/admin/users');
    if (!res) return;
    allUsers = await res.json();

    // Populate user filter dropdown in the transactions tab
    const sel = document.getElementById('tx-user-filter');
    const prev = sel.value;
    sel.innerHTML = '<option value="">All Users</option>';
    allUsers.forEach(u => {
      const opt = document.createElement('option');
      opt.value       = u.id;
      opt.textContent = u.username;
      if (String(u.id) === prev) opt.selected = true;
      sel.appendChild(opt);
    });

    renderUsers(allUsers);
  } catch {
    document.getElementById('users-loading').textContent = 'Failed to load users.';
  }
}

function renderUsers(users) {
  const loading = document.getElementById('users-loading');
  const empty   = document.getElementById('users-empty');
  const wrapper = document.getElementById('users-table-wrapper');
  const tbody   = document.getElementById('users-tbody');

  loading.classList.add('hidden');

  if (users.length === 0) {
    empty.classList.remove('hidden');
    wrapper.classList.add('hidden');
    return;
  }

  empty.classList.add('hidden');
  wrapper.classList.remove('hidden');

  tbody.innerHTML = users.map(u => {
    const cls = u.balance > 0 ? 'balance-positive' : u.balance < 0 ? 'balance-negative' : 'balance-zero';
    return `
      <tr>
        <td><strong>${escHtml(u.username)}</strong></td>
        <td style="color:var(--text-muted);font-size:.85rem">${escHtml(u.email)}</td>
        <td class="${cls}">${fmt(u.balance)}</td>
        <td style="color:var(--income)">${fmt(u.total_income)}</td>
        <td style="color:var(--expense)">${fmt(u.total_expenses)}</td>
        <td><span class="tx-count-badge">${u.transaction_count}</span></td>
        <td style="color:var(--text-muted);font-size:.82rem">${fmtDate(u.created_at)}</td>
        <td style="display:flex;gap:.4rem;flex-wrap:wrap;">
          <button class="btn btn-info" onclick="openUserModal(${u.id},'${escHtml(u.username)}','${escHtml(u.email)}')">
            View Transactions
          </button>
          <button class="btn btn-sm btn-outline" onclick="filterByUser(${u.id})">
            All Tx
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function filterByUser(userId) {
  document.getElementById('tx-user-filter').value = userId;
  switchTab('transactions');
  loadAllTransactions();
}

function filterUsers() {
  const q = document.getElementById('user-search').value.toLowerCase().trim();
  renderUsers(q ? allUsers.filter(u =>
    u.username.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
  ) : allUsers);
}

// ── User Transactions Modal ───────────────────────────────────────────────────
async function openUserModal(userId, username, email) {
  _modalUserId = userId;
  document.getElementById('modal-username').textContent = username + '\u2019s Transactions';
  document.getElementById('modal-email').textContent    = email;
  document.getElementById('modal-balance').textContent  = '\u2026';
  document.getElementById('modal-income').textContent   = '\u2026';
  document.getElementById('modal-expenses').textContent = '\u2026';
  document.getElementById('modal-loading').classList.remove('hidden');
  document.getElementById('modal-empty').classList.add('hidden');
  document.getElementById('modal-transactions').classList.add('hidden');
  document.getElementById('user-modal').classList.remove('hidden');
  await refreshUserModal();
}

async function refreshUserModal() {
  if (!_modalUserId) return;
  try {
    const res  = await apiFetch(`/api/admin/users/${_modalUserId}/transactions`);
    if (!res) return;
    const data = await res.json();

    document.getElementById('modal-balance').textContent  = fmt(data.summary.balance);
    document.getElementById('modal-income').textContent   = fmt(data.summary.total_income);
    document.getElementById('modal-expenses').textContent = fmt(data.summary.total_expenses);
    document.getElementById('modal-loading').classList.add('hidden');

    const container = document.getElementById('modal-transactions');
    if (data.transactions.length === 0) {
      document.getElementById('modal-empty').classList.remove('hidden');
      return;
    }

    container.innerHTML = data.transactions.map(tx => {
      const hasRemark = tx.remark && tx.remark.trim();
      return `
        <div class="tx-item" id="modal-tx-${tx.id}">
          <div class="tx-icon ${tx.type}">${tx.type === 'income' ? '&#x2191;' : '&#x2193;'}</div>
          <div class="tx-body">
            <div class="tx-top">
              <span class="tx-category">${escHtml(tx.category)}</span>
              <span class="tx-amount ${tx.type}">
                ${tx.type === 'income' ? '+' : '-'}${fmt(tx.amount)}
              </span>
            </div>
            <div class="tx-desc">
              ${escHtml(tx.description || '')}
              <span class="tx-date">${fmtDate(tx.date)}</span>
            </div>
            ${hasRemark ? `<div class="remark-display">&#x1F4DD; <em>${escHtml(tx.remark)}</em></div>` : ''}
          </div>
          <div class="tx-actions">
            <button class="btn btn-remark" onclick="openRemarkModal(${tx.id},'${escHtml(tx.category)}','${escHtml(tx.remark || '')}','modal')">
              ${hasRemark ? '&#x270E; Edit' : '&#x1F4DD; Remark'}
            </button>
          </div>
        </div>
      `;
    }).join('');

    container.classList.remove('hidden');
    document.getElementById('modal-empty').classList.add('hidden');
  } catch {
    document.getElementById('modal-loading').textContent = 'Failed to load transactions.';
  }
}

function closeModal() {
  document.getElementById('user-modal').classList.add('hidden');
  _modalUserId = null;
}
function closeModalOnOverlay(e) {
  if (e.target === document.getElementById('user-modal')) closeModal();
}

// ── Remark Modal ──────────────────────────────────────────────────────────────
function openRemarkModal(txId, category, currentRemark, source) {
  _remarkTxId       = txId;
  _remarkSourceList = source;
  document.getElementById('remark-tx-info').textContent  = `Transaction: ${category}`;
  document.getElementById('remark-text').value           = currentRemark || '';
  document.getElementById('remark-error').classList.add('hidden');
  document.getElementById('remark-success').classList.add('hidden');
  document.getElementById('remark-modal').classList.remove('hidden');
}

async function saveRemark() {
  const remark  = document.getElementById('remark-text').value;
  const errEl   = document.getElementById('remark-error');
  const okEl    = document.getElementById('remark-success');
  const btn     = document.getElementById('remark-save-btn');
  const text    = btn.querySelector('.btn-text');
  const loader  = btn.querySelector('.btn-loader');

  errEl.classList.add('hidden');
  okEl.classList.add('hidden');
  btn.disabled = true; text.classList.add('hidden'); loader.classList.remove('hidden');

  try {
    const res = await apiFetch(`/api/admin/transactions/${_remarkTxId}/remark`, {
      method: 'PUT',
      body:   JSON.stringify({ remark })
    });
    if (!res) return;
    const data = await res.json();

    if (!res.ok) {
      errEl.textContent = data.error || 'Failed to save remark';
      errEl.classList.remove('hidden');
      return;
    }

    okEl.textContent = 'Remark saved!';
    okEl.classList.remove('hidden');

    // Refresh the source list
    if (_remarkSourceList === 'modal') {
      await refreshUserModal();
    } else {
      await loadAllTransactions();
    }

    setTimeout(closeRemarkModal, 800);
  } catch {
    errEl.textContent = 'Network error. Please try again.';
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false; text.classList.remove('hidden'); loader.classList.add('hidden');
  }
}

function closeRemarkModal() {
  document.getElementById('remark-modal').classList.add('hidden');
  _remarkTxId = null;
}
function closeRemarkModalOnOverlay(e) {
  if (e.target === document.getElementById('remark-modal')) closeRemarkModal();
}

// ── Add User Modal ────────────────────────────────────────────────────────────
function openAddUserModal() {
  document.getElementById('add-user-form').reset();
  document.getElementById('add-user-error').classList.add('hidden');
  document.getElementById('add-user-success').classList.add('hidden');
  document.getElementById('add-user-modal').classList.remove('hidden');
}
function closeAddUserModal() {
  document.getElementById('add-user-modal').classList.add('hidden');
}
function closeAddUserModalOnOverlay(e) {
  if (e.target === document.getElementById('add-user-modal')) closeAddUserModal();
}

async function handleAddUser(e) {
  e.preventDefault();
  const errEl = document.getElementById('add-user-error');
  const okEl  = document.getElementById('add-user-success');
  const btn   = document.getElementById('add-user-btn');
  const text  = btn.querySelector('.btn-text');
  const loader= btn.querySelector('.btn-loader');
  errEl.classList.add('hidden'); okEl.classList.add('hidden');
  btn.disabled=true; text.classList.add('hidden'); loader.classList.remove('hidden');

  const body = {
    username: document.getElementById('new-username').value.trim(),
    email:    document.getElementById('new-email').value.trim(),
    password: document.getElementById('new-password').value
  };

  try {
    const res  = await apiFetch('/api/auth/register', { method: 'POST', body: JSON.stringify(body) });
    if (!res) return;
    const data = await res.json();

    if (!res.ok) {
      errEl.textContent = data.error || 'Failed to create user';
      errEl.classList.remove('hidden');
      return;
    }

    okEl.textContent = `User "${body.username}" created!`;
    okEl.classList.remove('hidden');
    document.getElementById('add-user-form').reset();
    await Promise.all([loadUsers(), loadStats()]);
    setTimeout(closeAddUserModal, 1200);
  } catch {
    errEl.textContent = 'Network error.';
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled=false; text.classList.remove('hidden'); loader.classList.add('hidden');
  }
}

// ── Escape closes all modals ──────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); closeAddUserModal(); closeRemarkModal(); }
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmt(amount) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amount || 0);
}
function fmtDate(str) {
  return new Date(str).toLocaleDateString('en-IN', { year:'numeric', month:'short', day:'numeric' });
}
function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
