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
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    existing.hidden = !existing.hidden;
    return;
  }

  const STORE_KEY = 'nfsu2PanelState';
  const MIN_W = 360;
  const MIN_H = 240;
  const extensionOrigin = new URL(chrome.runtime.getURL('')).origin;
  const state = { x: null, y: 24, w: 560, h: 680, minimized: false };

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.dataset.ready = '0';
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
    button { all: unset; width: 26px; height: 26px; border-radius: 6px; text-align: center; line-height: 26px;
      font-size: 15px; color: #b9bcc4; cursor: pointer; }
    button:hover { background: #2a2f38; color: #fff; }
    button:focus-visible { outline: 2px solid #ff8a00; }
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
  title.append(Object.assign(document.createElement('b'), { textContent: '»' }), ' NFSU2 Save Editor');
  const button = (label, text, onClick) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', title: label, textContent: text });
    b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    b.addEventListener('pointerdown', (e) => e.stopPropagation()); // not a drag
    return b;
  };
  const minimizeButton = button('Minimize', '–', () => setMinimized(!state.minimized));
  const tabButton = button('Open in a tab', '↗', () => chrome.runtime.sendMessage({ type: 'nfsu2-open-tab' }));
  const closeButton = button('Hide (click the toolbar icon to show again)', '×', () => { host.hidden = true; });
  bar.append(title, minimizeButton, tabButton, closeButton);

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
    if (event.data?.type !== 'nfsu2-editor-ready') return;
    clearTimeout(readyTimer);
    host.dataset.ready = event.data.angular ? '1' : 'error';
    if (event.data.angular) notice.hidden = true;
    else notice.textContent = 'The editor did not start. Use ↗ to open it in a tab.';
  });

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
