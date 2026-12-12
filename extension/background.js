// Toolbar icon (or its shortcut, Alt+Shift+E by default):
// - on a web page, such as the nfsu2.xyz game tab, show or hide the floating editor panel;
// - anywhere else (new tab, chrome:// pages, the Web Store) or if the page refuses scripts,
//   open the editor in its own tab.
// activeTab gives access only to the tab you clicked in, only at that moment.
//
// Updates: the extension checks the GitHub repository in its manifest (homepage_url) for a
// newer release (tags ext-v<version>), at most every 6 hours, and shows "NEW" on the icon and
// an Update button in the panel. Updating is a download from GitHub: unpacked extensions
// cannot replace their own files.
const editorUrl = () => chrome.runtime.getURL('index.html');
const isWebPage = (url) => /^https?:\/\//i.test(url || '');

const manifest = chrome.runtime.getManifest();
const repoUrl = manifest.homepage_url || 'https://github.com/sodikinnaa/NFSU2-Savegame-Editor';
const repoPath = new URL(repoUrl).pathname.replace(/^\/|\/$/g, '');
const UPDATE_KEY = 'nfsu2UpdateCheck';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

// Compares dotted versions: 2.2.0.14 < 2.2.0.15 < 2.3.0.1.
const newer = (a, b) => {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0;
  }
  return false;
};

async function checkForUpdate(force = false) {
  const current = manifest.version;
  const { [UPDATE_KEY]: cached } = await chrome.storage.local.get(UPDATE_KEY);
  let info = cached;
  if (force || !info || Date.now() - info.checkedAt > CHECK_EVERY_MS) {
    try {
      const response = await fetch(`https://api.github.com/repos/${repoPath}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
      const release = await response.json();
      const latest = String(release.tag_name || '').replace(/^ext-v/, '');
      const asset = (release.assets || []).find((a) => /\.zip$/i.test(a.name));
      info = {
        checkedAt: Date.now(),
        latest,
        releaseUrl: release.html_url || `${repoUrl}/releases/latest`,
        downloadUrl: asset?.browser_download_url || null,
        error: null,
      };
    } catch (error) {
      info = { ...(cached || {}), checkedAt: Date.now(), error: String(error?.message || error) };
    }
    await chrome.storage.local.set({ [UPDATE_KEY]: info });
  }
  const available = !!info.latest && newer(info.latest, current);
  await chrome.action.setBadgeText({ text: available ? 'NEW' : '' });
  if (available) await chrome.action.setBadgeBackgroundColor({ color: '#e8263c' });
  return { current, repoUrl, available, ...info };
}

chrome.runtime.onInstalled.addListener(() => { checkForUpdate(true).catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { checkForUpdate().catch(() => {}); });

chrome.action.onClicked.addListener(async (tab) => {
  checkForUpdate().catch(() => {});
  if (tab?.id !== undefined && isWebPage(tab.url)) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['panel.js'] });
      return;
    } catch (error) {
      console.warn('Could not show the panel on this page; opening a tab instead.', error);
    }
  }
  chrome.tabs.create({ url: editorUrl() });
});

// Messages from the panel: its ↗ button, the update check, and opening GitHub pages.
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'nfsu2-open-tab') {
    chrome.tabs.create({ url: editorUrl() });
  } else if (message?.type === 'nfsu2-check-update') {
    checkForUpdate(!!message.force).then(sendResponse, (error) => sendResponse({ error: String(error) }));
    return true; // answer asynchronously
  } else if (message?.type === 'nfsu2-open-url') {
    // Only pages of this extension's own GitHub repository.
    if (typeof message.url === 'string' && (message.url === repoUrl || message.url.startsWith(`${repoUrl}/`))) {
      chrome.tabs.create({ url: message.url });
    }
  }
  return false;
});
