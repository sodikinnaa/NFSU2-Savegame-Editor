// Loaded by the editor page in the extension build only, for the floating panel's iframe:
// - tells the panel whether AngularJS started, so a blocked panel can show a fallback;
// - accepts the saves (as an nfsu2-web backup ZIP) and GLOBALB.BUN that the panel read from
//   the game site, and opens them through the editor's normal file handlers;
// - reports back whether the saves opened.
// Nothing leaves the browser.
if (window.parent !== window) {
  window.addEventListener('load', () => {
    const angularStarted = document.body.classList.contains('ng-scope');
    window.parent.postMessage({ type: 'nfsu2-editor-ready', angular: angularStarted }, '*');
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.data?.type !== 'nfsu2-autoload') return;
    const scope = window.angular?.element(document.body).scope();
    if (!scope || typeof scope.loadFile !== 'function') return;
    const { saves, gameData, origin, skipped, gameFrom } = event.data;
    const zipName = `${origin || 'site'} saves.zip`;
    scope.$apply(() => {
      scope.loadFile(new File([saves], zipName, { type: 'application/zip' }));
      if (gameData) scope.loadGameData(new File([gameData], 'GLOBALB.BUN'));
    });

    // Report once the editor has opened the ZIP (or given up).
    const started = Date.now();
    const poll = setInterval(() => {
      const opened = scope.loaded && scope.fileName === zipName;
      if (!opened && Date.now() - started < 15000) return;
      clearInterval(poll);
      const profiles = (scope.backup?.profiles || []).map((p) => p.label ?? p.name).filter(Boolean);
      const parts = [profiles.length ? profiles.join(', ') : 'saves loaded'];
      parts.push(gameData ? `GLOBALB.BUN from ${gameFrom}` : 'no GLOBALB.BUN');
      window.parent.postMessage({
        type: 'nfsu2-editor-loaded',
        loaded: opened,
        summary: opened ? parts.join(' · ') : 'could not open the saves',
        detail: [
          opened ? `Opened ${zipName}.` : (scope.status?.text || 'The editor did not open the saves.'),
          skipped ? `${skipped} file(s) were in use by the game and left out.` : '',
          'Read only: edit, then Download edited ZIP and use Saves > Restore on the site.',
        ].filter(Boolean).join(' '),
      }, '*');
    }, 250);
  });
}
