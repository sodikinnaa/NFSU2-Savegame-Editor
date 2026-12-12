// Opens the editor in a full browser tab when the toolbar icon is clicked.
// The editor's dyno and tuning screens are too large for a popup, and a tab
// needs no extra permissions.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
});
