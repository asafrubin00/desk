// Desk Watchlist: opens a Desk's quick-add window with what you're reading.
// The Desks it adds to are set on the extension's Options page (one or more). With more than
// one, the right-click menu and the toolbar button ask which Desk first.
const W = 460, H = 660;

/** [{ name, url }] from Options. */
async function desks() {
  const { desks: list } = await chrome.storage.sync.get('desks');
  return Array.isArray(list) ? list.filter((d) => d && /^https:\/\//.test(d.url || '')) : [];
}

async function selectionIn(tab) {
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => String(getSelection() || '') });
    return r?.result || '';
  } catch {
    return ''; // Chrome's own pages and the like can't be read
  }
}

async function open(tab, selection, desk) {
  const web = !!tab?.url && /^https?:/.test(tab.url);
  const s = selection ?? (web ? await selectionIn(tab) : '');
  const q = new URLSearchParams({ q: s.trim().slice(0, 300), t: web ? (tab.title || '').slice(0, 300) : '', u: web ? tab.url.slice(0, 600) : '', x: '1' });
  const win = await chrome.windows.getCurrent().catch(() => null);
  const where = win && win.left != null ? { left: Math.max(0, win.left + win.width - W - 40), top: win.top + 90 } : {};
  const opts = { url: `${desk.url.replace(/\/+$/, '')}/quick?${q}`, type: 'popup', width: W, height: H };
  // Near the top right of the current window; if that's off-screen (e.g. a second monitor), let Chrome place it.
  return chrome.windows.create({ ...opts, ...where }).catch(() => chrome.windows.create(opts));
}

/** Menus and the toolbar button follow the Desks set on the Options page. One at a time, so menus aren't made twice. */
let pending = Promise.resolve();
const setUp = () => (pending = pending.then(build, build));
async function build() {
  const list = await desks();
  // Several Desks: the toolbar button shows a small chooser instead of opening one straight away.
  await chrome.action.setPopup({ popup: list.length > 1 ? 'chooser.html' : '' });
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: 'sel', title: 'Add “%s” to watchlist', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'page', title: 'Add a company from this page to watchlist', contexts: ['page'] });
  if (list.length <= 1) return;
  list.forEach((d, i) => {
    chrome.contextMenus.create({ id: `sel:${i}`, parentId: 'sel', title: `on ${d.name || d.url}`, contexts: ['selection'] });
    chrome.contextMenus.create({ id: `page:${i}`, parentId: 'page', title: `on ${d.name || d.url}`, contexts: ['page'] });
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  await setUp();
  if (!(await desks()).length) chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(setUp);
chrome.storage.onChanged.addListener((c) => c.desks && setUp());

chrome.action.onClicked.addListener(async (tab) => {
  const [d] = await desks();
  if (!d) return chrome.runtime.openOptionsPage();
  open(tab, undefined, d);
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const list = await desks();
  if (!list.length) return chrome.runtime.openOptionsPage();
  const [kind, i] = String(info.menuItemId).split(':');
  const d = list[Number(i ?? 0)] ?? list[0];
  open(tab, kind === 'sel' ? info.selectionText || '' : undefined, d);
});

// From the chooser: open the chosen Desk for the active tab.
chrome.runtime.onMessage.addListener((m) => {
  if (m?.type !== 'open') return;
  (async () => {
    const d = (await desks())[m.index];
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (d) open(tab, m.selection, d);
  })();
});
