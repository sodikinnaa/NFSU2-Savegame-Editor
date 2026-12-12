// Loaded by the editor page in the extension build only. When the page runs inside the
// floating panel's iframe, it tells the panel whether AngularJS started, so the panel can
// show a fallback message if the host page blocked it. Nothing else is sent.
if (window.parent !== window) {
  window.addEventListener('load', () => {
    const angularStarted = document.body.classList.contains('ng-scope');
    window.parent.postMessage({ type: 'nfsu2-editor-ready', angular: angularStarted }, '*');
  });
}
