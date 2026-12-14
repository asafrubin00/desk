// Options: the Desks this extension adds to, as [{ name, url }], kept in Chrome's sync storage.
const rows = document.getElementById('rows');

function row(d = { name: '', url: '' }) {
  const r = document.createElement('div');
  r.className = 'row';
  r.innerHTML = '<input class="name" placeholder="Name" maxlength="30"><input class="url" placeholder="https://your-desk-address"><button title="Remove">×</button>';
  r.querySelector('.name').value = d.name || '';
  r.querySelector('.url').value = d.url || '';
  r.querySelector('button').onclick = () => r.remove();
  rows.appendChild(r);
}

document.getElementById('add').onclick = () => row();
document.getElementById('save').onclick = async () => {
  const msg = document.getElementById('msg');
  const list = [...rows.querySelectorAll('.row')]
    .map((r) => ({ name: r.querySelector('.name').value.trim(), url: r.querySelector('.url').value.trim().replace(/\/+$/, '') }))
    .filter((d) => d.url);
  const bad = list.find((d) => !/^https:\/\/[^\s/]+/.test(d.url));
  if (bad) {
    msg.style.color = '#c62828';
    msg.textContent = `“${bad.url}” isn’t an https:// address.`;
    return;
  }
  await chrome.storage.sync.set({ desks: list });
  msg.style.color = '#2e7d32';
  msg.textContent = 'Saved.';
};

chrome.storage.sync.get('desks').then(({ desks = [] }) => (desks.length ? desks.forEach(row) : row()));
