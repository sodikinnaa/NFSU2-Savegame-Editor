// Toolbar icon (or its shortcut, Alt+Shift+E by default):
// - on a web page, such as the nfsu2.xyz game tab, show or hide the floating editor panel;
// - anywhere else (new tab, chrome:// pages, the Web Store) or if the page refuses scripts,
//   open the editor in its own tab.
// activeTab gives access only to the tab you clicked in, only at that moment.
const editorUrl = () => chrome.runtime.getURL('index.html');
const isWebPage = (url) => /^https?:\/\//i.test(url || '');

chrome.action.onClicked.addListener(async (tab) => {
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

// The panel's ↗ button.
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'nfsu2-open-tab') chrome.tabs.create({ url: editorUrl() });
});
