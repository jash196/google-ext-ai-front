document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('login-form');
  const email = document.getElementById('email');
  const pass = document.getElementById('pass');
  const logout = document.getElementById('logout');
  const status = document.getElementById('status');

  const API_URL = 'http://localhost:3000';

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const res = await fetch(`${API_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.value, password: pass.value })
    });

    if (!res.ok) {
      status.textContent = 'Login failed';
      status.className = 'status error';
      status.style.display = 'block';
      return;
    }

    const data = await res.json();
    await chrome.storage.sync.set({ auth_token: data.accessToken });
    status.textContent = 'Logged in successfully!';
    status.className = 'status success';
    status.style.display = 'block';
    email.value = pass.value = '';
  });

  logout.addEventListener('click', async () => {
    await chrome.storage.sync.remove(['auth_token']);
    status.textContent = 'Logged out';
    status.className = 'status success';
    status.style.display = 'block';
  });

  // Auto-check login state
  chrome.storage.sync.get(['auth_token'], res => {
    if (res.auth_token) {
      status.textContent = 'You are logged in';
      status.className = 'status success';
      status.style.display = 'block';
    }
  });
});