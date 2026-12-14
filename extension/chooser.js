// The toolbar button's chooser when several Desks are set: pick one, and its quick-add window opens.
(async () => {
  const { desks = [] } = await chrome.storage.sync.get('desks');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let selection = '';
  if (tab && /^https?:/.test(tab.url || '')) {
    try {
      const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => String(getSelection() || '') });
      selection = r?.result || '';
    } catch {}
  }
  const list = document.getElementById('list');
  desks.forEach((d, index) => {
    const b = document.createElement('button');
    b.textContent = d.name || d.url;
    b.title = d.url;
    b.onclick = async () => {
      await chrome.runtime.sendMessage({ type: 'open', index, selection });
      window.close();
    };
    list.appendChild(b);
  });
  list.querySelector('button')?.focus();
})();
