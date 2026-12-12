# NFSU2 Savegame Editor: browser extension

This fork packages the [NFSU2 Savegame Editor](../README.md) as a Chrome Manifest V3 extension. All features are identical to the web version. Everything runs locally in the browser. Nothing is uploaded.

The editor is written by Christopher Hack ([hackch/NFSU2-Savegame-Editor](https://github.com/hackch/NFSU2-Savegame-Editor)) and released under the [MIT license](../LICENSE). `car-donors.json` originates from GabriLex's `nfsu2profilemaster`.

## Install

1. Download the zip, either:
   - the `nfsu2-savegame-editor-extension-<version>` artifact of a [Build browser extension](../.github/workflows/extension.yml) Actions run, or
   - `nfsu2-savegame-editor-extension-<version>.zip` from a Release tagged `ext-v<version>`.
2. Unzip it into a folder you will keep. The folder must contain `manifest.json` directly.
3. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and pick the unzipped folder.

Works in Chrome, Edge (`edge://extensions`) and Brave (`brave://extensions`).

To update, replace the folder's contents with the new version and click the reload button on the extension's card.

## Usage

On a web page, such as the nfsu2.xyz game tab, click the extension's toolbar icon (or press **Alt+Shift+E**) to show or hide a floating editor panel. Drag it by its title bar, resize it from the corner, double-click the title bar to minimize it, and use ↗ to open the editor in a tab. Its position and size are remembered. On pages where scripts cannot run (a new tab, `chrome://` pages, the Web Store), the icon opens the editor in a tab instead. From there, follow the same steps as the [main README](../README.md#usage).

The panel stays visible in browser full screen (F11) and in a page's own full screen when that is a container element; when a page puts a bare `<canvas>` into full screen, only the canvas is drawn and the panel cannot show.

## What changed compared with the web version

- **AngularJS is bundled locally** (`vendor/angular.min.js`). Manifest V3 forbids remotely hosted code, so the CDN script is not used.
- **CSP mode**: the page uses AngularJS `ng-csp` mode with `angular-csp.css`, because Manifest V3 forbids `eval`.
- **Floating panel or tab instead of a popup**: the editor runs in a `credentialless` extension iframe inside a shadow-DOM panel, so cross-origin-isolated pages (COEP `require-corp`, like nfsu2.xyz) can host it and the page's styles and scripts do not touch it. Input inside the panel is not passed to the page.
- **Permissions: `activeTab`, `scripting`, `storage`.** The panel is injected only into the tab where you click the icon, only then; there are no host permissions. `storage` keeps the panel's position. Files are opened through the normal file picker and downloaded through the browser.

## Build from source

Requirements: Node.js 24 or newer.

```
npm ci && npm run build:extension
```

The unpacked extension is written to `dist-extension/`. Load that folder with **Load unpacked**. The build fails if the page references a remote URL.

## Keeping in sync with upstream

```
git fetch upstream && git merge upstream/main
```

Extension-only files live in `extension/`, `scripts/build-extension.mjs`, `scripts/extension-icons.mjs` and `.github/workflows/extension.yml`, so upstream merges rarely conflict.

## Releasing

The extension version is the `version` in `package.json`. Push a tag `ext-v<version>` (for example `ext-v2.2.0`). The workflow builds the zip, checks that the tag matches `package.json`, and creates a GitHub Release with the zip attached.
