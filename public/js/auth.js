// ── Helpers ───────────────────────────────────────────────────────────────────
function setLoading(btnId, loading) {
  const btn    = document.getElementById(btnId);
  const text   = btn.querySelector('.btn-text');
  const loader = btn.querySelector('.btn-loader');
  btn.disabled = loading;
  text.classList.toggle('hidden', loading);
  loader.classList.toggle('hidden', !loading);
}

function showAlert(id, message) {
  const el = document.getElementById(id);
  el.textContent = message;
  el.classList.remove('hidden');
}

function hideAlert(id) {
  document.getElementById(id).classList.add('hidden');
}

function togglePassword(inputId, btn) {
  const input = document.getElementById(inputId);
  if (input.type === 'password') {
    input.type = 'text';
    btn.textContent = 'Hide';
  } else {
    input.type = 'password';
    btn.textContent = 'Show';
  }
}

// ── Tab Switching ─────────────────────────────────────────────────────────────
function switchTab(tab) {
  const loginForm    = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const tabs         = document.querySelectorAll('.tab-btn');

  if (tab === 'login') {
    loginForm.classList.remove('hidden');
    registerForm.classList.add('hidden');
    tabs[0].classList.add('active');
    tabs[1].classList.remove('active');
  } else {
    loginForm.classList.add('hidden');
    registerForm.classList.remove('hidden');
    tabs[0].classList.remove('active');
    tabs[1].classList.add('active');
  }

  hideAlert('login-error');
  hideAlert('register-error');
  hideAlert('register-success');
}

// ── Login ─────────────────────────────────────────────────────────────────────
async function handleLogin(e) {
  e.preventDefault();
  hideAlert('login-error');

  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;

  setLoading('login-btn', true);

  try {
    const res  = await fetch('/api/auth/login', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ username, password })
    });
    const data = await res.json();

    if (!res.ok) {
      showAlert('login-error', data.error || 'Login failed');
      return;
    }

    // Persist token + user
    localStorage.setItem('ft_token', data.token);
    localStorage.setItem('ft_user',  JSON.stringify(data.user));

    // Redirect based on role
    if (data.user.role === 'admin') {
      window.location.href = '/admin.html';
    } else {
      window.location.href = '/dashboard.html';
    }
  } catch {
    showAlert('login-error', 'Network error. Please try again.');
  } finally {
    setLoading('login-btn', false);
  }
}

// ── Register ──────────────────────────────────────────────────────────────────
async function handleRegister(e) {
  e.preventDefault();
  hideAlert('register-error');
  hideAlert('register-success');

  const username = document.getElementById('reg-username').value.trim();
  const email    = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;

  setLoading('register-btn', true);

  try {
    const res  = await fetch('/api/auth/register', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ username, email, password })
    });
    const data = await res.json();

    if (!res.ok) {
      showAlert('register-error', data.error || 'Registration failed');
      return;
    }

    localStorage.setItem('ft_token', data.token);
    localStorage.setItem('ft_user',  JSON.stringify(data.user));

    showAlert('register-success', 'Account created! Redirecting…');
    setTimeout(() => { window.location.href = '/dashboard.html'; }, 800);
  } catch {
    showAlert('register-error', 'Network error. Please try again.');
  } finally {
    setLoading('register-btn', false);
  }
}

// ── Guard: redirect if already logged in ──────────────────────────────────────
(function () {
  const token = localStorage.getItem('ft_token');
  const user  = JSON.parse(localStorage.getItem('ft_user') || 'null');
  if (token && user) {
    window.location.href = user.role === 'admin' ? '/admin.html' : '/dashboard.html';
  }
})();
