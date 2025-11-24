document.getElementById('open-options').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

chrome.storage.sync.get(['auth_token'], res => {
  const status = document.getElementById('status');
  if (res.auth_token) {
    status.textContent = 'Authenticated & Ready';
    status.className = 'status success';
  } else {
    status.textContent = 'Not logged in';
    status.className = 'status error';
  }
  status.style.display = 'block';
});