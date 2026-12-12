// Floating editor panel, injected into the current tab when the toolbar icon is clicked.
// Running it again toggles the panel. The editor itself runs in an extension iframe, so the
// page's scripts and styles never touch it. Notes for pages like nfsu2.xyz:
// - The iframe is `credentialless`, which cross-origin-isolated pages (COEP: require-corp)
//   allow without the framed page opting in.
// - Styles use constructable stylesheets and element.style (CSSOM), which a strict
//   page CSP (style-src 'self') does not block.
// - Input inside the panel is stopped at the panel so the game does not react to it.
(() => {
  const HOST_ID = 'nfsu2-editor-panel-host';
  // A panel left on the page by an older version of the extension (the page was not
  // reloaded after an update) is replaced; the current one is shown or hidden.
  const PANEL_BUILD = '__PANEL_BUILD__';
  const existing = document.getElementById(HOST_ID);
  if (existing && existing.dataset.build === PANEL_BUILD) {
    existing.hidden = !existing.hidden;
    return;
  }
  existing?.remove();

  const STORE_KEY = 'nfsu2PanelState';
  const MIN_W = 360;
  const MIN_H = 240;
  const extensionOrigin = new URL(chrome.runtime.getURL('')).origin;
  const state = { x: null, y: 24, w: 560, h: 680, minimized: false };

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.dataset.ready = '0';
  host.dataset.build = PANEL_BUILD;
  const shadow = host.attachShadow({ mode: 'closed' });

  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host { all: initial; position: fixed; z-index: 2147483647; display: block; }
    :host([hidden]) { display: none; }
    .panel { position: absolute; inset: 0; display: flex; flex-direction: column; overflow: hidden;
      background: #111317; border: 1px solid #2c313a; border-radius: 10px;
      box-shadow: 0 18px 50px rgba(0, 0, 0, .55); font: 13px/1.2 system-ui, sans-serif; color: #e8e8ea; }
    .bar { flex: none; display: flex; align-items: center; gap: 6px; height: 34px; padding: 0 6px 0 12px;
      background: #1a1d23; border-bottom: 1px solid #2c313a; cursor: grab; user-select: none; touch-action: none; }
    .bar.dragging { cursor: grabbing; }
    .title { flex: 1; font-weight: 600; letter-spacing: .02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .title b { color: #ff8a00; }
    .status { font-weight: 400; color: #9aa0ab; }
    button { all: unset; width: 26px; height: 26px; border-radius: 6px; text-align: center; line-height: 26px;
      font-size: 15px; color: #b9bcc4; cursor: pointer; }
    button:hover { background: #2a2f38; color: #fff; }
    button:focus-visible { outline: 2px solid #ff8a00; }
    button[hidden] { display: none; }
    button.gh { width: auto; padding: 0 6px; font-size: 11px; font-weight: 700; letter-spacing: .04em; }
    button.update { width: auto; padding: 0 8px; font-size: 11px; font-weight: 700; color: #fff;
      background: #e8263c; }
    button.update:hover { background: #ff3b52; }
    .body { position: relative; flex: 1; min-height: 0; }
    iframe { display: block; width: 100%; height: 100%; border: 0; background: #0d0d0d; }
    .dragging-any iframe { pointer-events: none; }
    .notice { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 24px;
      text-align: center; line-height: 1.5; color: #b9bcc4; background: #111317; }
    .notice[hidden] { display: none; }
    .grip { position: absolute; right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize; touch-action: none;
      background: linear-gradient(135deg, transparent 50%, #4a505c 50%, #4a505c 60%, transparent 60%,
        transparent 72%, #4a505c 72%, #4a505c 82%, transparent 82%); }
    .minimized .body, .minimized .grip { display: none; }
  `);
  shadow.adoptedStyleSheets = [sheet];

  const panel = document.createElement('div');
  panel.className = 'panel';
  const bar = document.createElement('div');
  bar.className = 'bar';
  const title = document.createElement('div');
  title.className = 'title';
  const status = Object.assign(document.createElement('span'), { className: 'status' });
  title.append(Object.assign(document.createElement('b'), { textContent: '»' }), ' NFSU2 Save Editor', status);
  const setStatus = (text, detail = '') => {
    status.textContent = text ? ` · ${text}` : '';
    status.title = detail;
  };
  const button = (label, text, onClick) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', title: label, textContent: text });
    b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    b.addEventListener('pointerdown', (e) => e.stopPropagation()); // not a drag
    return b;
  };
  const reloadButton = button('Read this site’s saves again', '⟳', () => {
    if (host.dataset.ready === '1') autoload();
  });
  const minimizeButton = button('Minimize', '–', () => setMinimized(!state.minimized));
  const tabButton = button('Open in a tab', '↗', () => chrome.runtime.sendMessage({ type: 'nfsu2-open-tab' }));
  const closeButton = button('Hide (click the toolbar icon to show again)', '×', () => { host.hidden = true; });
  // GitHub: the repository, and an Update button when a newer release is out.
  const repoUrl = chrome.runtime.getManifest().homepage_url || 'https://github.com/sodikinnaa/NFSU2-Savegame-Editor';
  const openUrl = (url) => chrome.runtime.sendMessage({ type: 'nfsu2-open-url', url });
  const updateButton = button('A newer version is on GitHub', '', () => openUrl(updateButton.dataset.url || `${repoUrl}/releases/latest`));
  updateButton.className = 'update';
  updateButton.hidden = true;
  const githubButton = button(`GitHub: ${repoUrl.replace('https://github.com/', '')}`, 'GH', () => openUrl(repoUrl));
  githubButton.className = 'gh';
  bar.append(title, updateButton, githubButton, reloadButton, minimizeButton, tabButton, closeButton);
  chrome.runtime.sendMessage({ type: 'nfsu2-check-update' }).then((info) => {
    if (!info?.available) return;
    updateButton.textContent = `Update ${info.latest}`;
    updateButton.title = `Version ${info.latest} is on GitHub (you have ${info.current}). Click to open the release.`;
    updateButton.dataset.url = info.releaseUrl;
    updateButton.hidden = false;
  }).catch(() => {});

  const body = document.createElement('div');
  body.className = 'body';
  const frame = document.createElement('iframe');
  frame.credentialless = true; // property for Chrome 110+; the attribute keeps it explicit
  frame.setAttribute('credentialless', '');
  frame.title = 'NFSU2 Savegame Editor';
  frame.src = chrome.runtime.getURL('index.html');
  const notice = document.createElement('div');
  notice.className = 'notice';
  notice.textContent = 'Loading the editor…';
  body.append(frame, notice);
  const grip = document.createElement('div');
  grip.className = 'grip';
  grip.title = 'Resize';
  panel.append(bar, body, grip);
  shadow.append(panel);

  // Keep the game from reacting to clicks, keys and scrolling inside the panel.
  for (const type of ['keydown', 'keyup', 'keypress', 'pointerdown', 'pointerup', 'mousedown', 'mouseup',
    'click', 'dblclick', 'contextmenu', 'wheel', 'touchstart', 'touchend']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  // The editor page reports when AngularJS has started (see panel-bridge.js).
  const readyTimer = setTimeout(() => {
    if (host.dataset.ready !== '1') {
      host.dataset.ready = 'timeout';
      notice.textContent = 'This page blocked the editor panel. Use ↗ to open the editor in a tab.';
    }
  }, 15000);
  window.addEventListener('message', (event) => {
    if (event.origin !== extensionOrigin || event.source !== frame.contentWindow) return;
    if (event.data?.type === 'nfsu2-editor-loaded') {
      host.dataset.autoload = event.data.loaded ? 'loaded' : 'failed';
      setStatus(event.data.loaded ? `${event.data.summary}` : 'could not open the saves', event.data.detail || '');
      return;
    }
    if (event.data?.type !== 'nfsu2-editor-ready') return;
    clearTimeout(readyTimer);
    host.dataset.ready = event.data.angular ? '1' : 'error';
    if (event.data.angular) {
      notice.hidden = true;
      autoload();
    } else {
      notice.textContent = 'The editor did not start. Use ↗ to open it in a tab.';
    }
  });

  // ---- Auto-load from an nfsu2-web site (read only) -------------------------------------
  // nfsu2-web keeps the saves in this site's origin-private file system (OPFS), folder
  // `save/`, laid out like the PC game's folder: `NFS Underground 2/<NAME>/<NAME>`,
  // GARAGE.DAT, settings.ini, registry.txt... The content script runs with the page's origin,
  // so it can read them. Nothing here writes to the site's storage.
  const TOP_FILES = new Set(['settings.ini', 'registry.txt', 'gamefile.bin', 'autosave-profiles.txt']);
  const MAX_FILE = 4 << 20;

  async function collectSaves() {
    const root = await navigator.storage.getDirectory();
    let saveDir;
    try {
      saveDir = await root.getDirectoryHandle('save');
    } catch {
      return null; // not an nfsu2-web site, or no saves yet
    }
    const files = [];
    let skipped = 0;
    const take = async (handle, path) => {
      try {
        const file = await handle.getFile();
        if (file.size <= MAX_FILE) files.push({ path, bytes: new Uint8Array(await file.arrayBuffer()), mtime: file.lastModified });
      } catch {
        skipped += 1; // e.g. held open by the running game
      }
    };
    const walk = async (dir, prefix, depth) => {
      for await (const [name, handle] of dir.entries()) {
        if (name.includes('~')) continue; // the site's own history and incoming copies
        const path = prefix + name;
        if (handle.kind === 'directory') {
          if (depth < 2 && (prefix || name === 'NFS Underground 2')) await walk(handle, `${path}/`, depth + 1);
        } else if (prefix || TOP_FILES.has(name)) {
          await take(handle, path);
        }
      }
    };
    await walk(saveDir, '', 0);
    return { files, skipped };
  }

  // GLOBALB.BUN: first from the game's own download cache (`cache/`, 1 MiB chunks with a
  // `.have` map), so the server is not asked again; else from the site's /data/ folder.
  async function loadGameDatabase() {
    try {
      const cache = await (await navigator.storage.getDirectory()).getDirectoryHandle('cache');
      for await (const [name, handle] of cache.entries()) {
        const m = /^GLOBAL_GLOBALB\.BUN\.(\d+)\.\d+$/i.exec(name);
        if (!m || handle.kind !== 'file') continue;
        const size = Number(m[1]);
        const have = new Uint8Array(await (await (await cache.getFileHandle(`${name}.have`)).getFile()).arrayBuffer());
        if (have.length !== Math.ceil(size / (1 << 20)) || have.some((b) => !b)) continue;
        const bytes = new Uint8Array(await (await handle.getFile()).slice(0, size).arrayBuffer());
        if (bytes.length === size) return { bytes, from: 'game cache' };
      }
    } catch {
      // no cache, or held by the game: fall back to the server
    }
    try {
      const response = await fetch('/data/GLOBAL/GLOBALB.BUN', { credentials: 'same-origin' });
      if (response.ok) return { bytes: new Uint8Array(await response.arrayBuffer()), from: 'server' };
    } catch {
      // offline or not an nfsu2-web site
    }
    return null;
  }

  async function autoload() {
    host.dataset.autoload = 'reading';
    setStatus('reading this site’s saves…');
    let saves = null;
    try {
      saves = await collectSaves();
    } catch (error) {
      host.dataset.autoload = 'error';
      setStatus('cannot read this site’s saves', String(error));
      return;
    }
    if (!saves || !saves.files.some((f) => f.path.startsWith('NFS Underground 2/'))) {
      host.dataset.autoload = 'none';
      setStatus('', '');
      return; // nothing to load: the editor stays as it is
    }
    const game = await loadGameDatabase();
    const zip = storedZip(saves.files);
    const message = { type: 'nfsu2-autoload', saves: zip.buffer, gameData: game ? game.bytes.buffer : null,
      origin: location.host, skipped: saves.skipped, gameFrom: game?.from ?? null };
    frame.contentWindow.postMessage(message, extensionOrigin, [message.saves, ...(game ? [message.gameData] : [])]);
    host.dataset.autoload = 'sent';
  }

  // Minimal ZIP writer (stored entries, UTF-8 names), the format of nfsu2-web's "Download backup".
  const CRC_TABLE = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (bytes) => {
    let c = 0xffffffff;
    for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  function storedZip(files) {
    const encoder = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const file of files) {
      const name = encoder.encode(file.path);
      const at = new Date(file.mtime || Date.now());
      const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
      const date = ((Math.max(1980, at.getFullYear()) - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
      const crc = crc32(file.bytes);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // UTF-8 names
      local.setUint16(10, time, true);
      local.setUint16(12, date, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, file.bytes.length, true);
      local.setUint32(22, file.bytes.length, true);
      local.setUint16(26, name.length, true);
      parts.push(new Uint8Array(local.buffer), name, file.bytes);
      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true);
      entry.setUint16(6, 20, true);
      entry.setUint16(8, 0x0800, true);
      entry.setUint16(12, time, true);
      entry.setUint16(14, date, true);
      entry.setUint32(16, crc, true);
      entry.setUint32(20, file.bytes.length, true);
      entry.setUint32(24, file.bytes.length, true);
      entry.setUint16(28, name.length, true);
      entry.setUint32(42, offset, true);
      central.push(new Uint8Array(entry.buffer), name);
      offset += 30 + name.length + file.bytes.length;
    }
    const centralSize = central.reduce((sum, part) => sum + part.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
    let p = 0;
    for (const part of all) {
      out.set(part, p);
      p += part.length;
    }
    return out;
  }

  // Position and size, kept inside the window.
  const clamp = () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    state.w = Math.max(MIN_W, Math.min(state.w, vw - 16));
    state.h = Math.max(MIN_H, Math.min(state.h, vh - 16));
    if (state.x === null) state.x = vw - state.w - 24;
    state.x = Math.max(0, Math.min(state.x, vw - Math.min(state.w, 120)));
    state.y = Math.max(0, Math.min(state.y, vh - 34));
  };
  const apply = () => {
    clamp();
    host.style.setProperty('left', `${state.x}px`);
    host.style.setProperty('top', `${state.y}px`);
    host.style.setProperty('width', `${state.w}px`);
    host.style.setProperty('height', state.minimized ? '36px' : `${state.h}px`);
    panel.classList.toggle('minimized', state.minimized);
    minimizeButton.textContent = state.minimized ? '▢' : '–';
  };
  const save = () => {
    const { x, y, w, h, minimized } = state;
    chrome.storage?.local.set({ [STORE_KEY]: { x, y, w, h, minimized } }).catch(() => {});
  };
  function setMinimized(value) {
    state.minimized = value;
    apply();
    save();
  }

  // Pointer drags for moving (title bar) and resizing (corner grip).
  const drag = (element, onMove) => {
    element.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      element.setPointerCapture(e.pointerId);
      const start = { px: e.clientX, py: e.clientY, x: state.x, y: state.y, w: state.w, h: state.h };
      panel.classList.add('dragging-any');
      element.classList.add('dragging');
      const move = (ev) => { onMove(start, ev.clientX - start.px, ev.clientY - start.py); apply(); };
      const end = () => {
        element.removeEventListener('pointermove', move);
        element.removeEventListener('pointerup', end);
        element.removeEventListener('pointercancel', end);
        panel.classList.remove('dragging-any');
        element.classList.remove('dragging');
        save();
      };
      element.addEventListener('pointermove', move);
      element.addEventListener('pointerup', end);
      element.addEventListener('pointercancel', end);
    });
  };
  drag(bar, (s, dx, dy) => { state.x = s.x + dx; state.y = s.y + dy; });
  drag(grip, (s, dx, dy) => { state.w = s.w + dx; state.h = s.h + dy; });
  bar.addEventListener('dblclick', () => setMinimized(!state.minimized));
  window.addEventListener('resize', apply);

  // In element full screen only that element is drawn, so move the panel inside it when it can
  // hold children. A full-screen <canvas> or <video> cannot, and the panel stays hidden there.
  const CANNOT_HOLD = ['CANVAS', 'VIDEO', 'IMG', 'IFRAME', 'EMBED', 'OBJECT'];
  document.addEventListener('fullscreenchange', () => {
    const target = document.fullscreenElement;
    const parent = target && !CANNOT_HOLD.includes(target.tagName) ? target : document.documentElement;
    if (host.parentNode !== parent) parent.appendChild(host);
    apply();
  });

  apply();
  document.documentElement.appendChild(host);
  chrome.storage?.local.get(STORE_KEY).then((stored) => {
    Object.assign(state, stored?.[STORE_KEY] || {});
    apply();
  }).catch(() => {});
})();
