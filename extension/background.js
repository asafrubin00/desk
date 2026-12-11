// Desk Watchlist: opens the Desk's quick-add window with what you're reading.
// Set this to your own Desk's address before loading the extension.
const DESK = 'https://YOUR-DESK-ADDRESS';
const W = 460, H = 660;

async function selectionIn(tab) {
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => String(getSelection() || '') });
    return r?.result || '';
  } catch {
    return ''; // Chrome's own pages and the like can't be read
  }
}

async function open(tab, selection) {
  const web = !!tab?.url && /^https?:/.test(tab.url);
  const s = selection ?? (web ? await selectionIn(tab) : '');
  const q = new URLSearchParams({ q: s.trim().slice(0, 300), t: web ? (tab.title || '').slice(0, 300) : '', u: web ? tab.url.slice(0, 600) : '', x: '1' });
  const win = await chrome.windows.getCurrent().catch(() => null);
  const where = win && win.left != null ? { left: Math.max(0, win.left + win.width - W - 40), top: win.top + 90 } : {};
  const opts = { url: `${DESK}/quick?${q}`, type: 'popup', width: W, height: H };
  // Near the top right of the current window; if that's off-screen (e.g. a second monitor), let Chrome place it.
  return chrome.windows.create({ ...opts, ...where }).catch(() => chrome.windows.create(opts));
}

chrome.action.onClicked.addListener((tab) => open(tab));

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'sel', title: 'Add “%s” to watchlist', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'page', title: 'Add a company from this page to watchlist', contexts: ['page'] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => open(tab, info.menuItemId === 'sel' ? info.selectionText || '' : undefined));
