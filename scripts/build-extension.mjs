// Packages the built web editor (dist/) as a Chrome Manifest V3 extension in dist-extension/.
// Run after `npm run build` (see the `build:extension` script). The web build is not changed.
//
// MV3 forbids remote code and eval, so this script:
// - replaces the AngularJS CDN <script> with the copy in extension/vendor/,
// - turns on AngularJS's CSP mode (ng-csp) and adds angular-csp.css,
// - writes manifest.json with the package.json version, plus background.js and icons,
// - fails if the page still references anything outside the extension.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeIcons } from './extension-icons.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const ext = join(root, 'extension');
const out = join(root, 'dist-extension');

const fail = (message) => {
  console.error(`build-extension: ${message}`);
  process.exit(1);
};

if (!existsSync(join(dist, 'index.html'))) fail('dist/index.html is missing; run `npm run build` first.');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Web build output, without the compiled tests.
for (const entry of readdirSync(dist)) {
  if (entry === 'test') continue;
  cpSync(join(dist, entry), join(out, entry), { recursive: true });
}
cpSync(join(ext, 'vendor'), join(out, 'vendor'), { recursive: true });
for (const file of ['background.js', 'panel.js', 'panel-bridge.js']) {
  cpSync(join(ext, file), join(out, file));
}
// Each build stamps the panel so a panel left on a page by an older build is replaced.
const panelBuild = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
const panelPath = join(out, 'panel.js');
const panelSource = readFileSync(panelPath, 'utf8');
if (!panelSource.includes("'__PANEL_BUILD__'")) fail('panel.js has no __PANEL_BUILD__ placeholder.');
writeFileSync(panelPath, panelSource.replace("'__PANEL_BUILD__'", `'${panelBuild}'`));

// Page changes for MV3.
const CDN_SCRIPT = '<script src="https://ajax.googleapis.com/ajax/libs/angularjs/1.8.2/angular.min.js"></script>';
const HTML_TAG = '<html lang="en" ng-app="nfsu2Editor">';
const FIRST_CSS = '<link rel="stylesheet" href="./editor.css">';
const replaceOnce = (text, from, to) => {
  const count = text.split(from).length - 1;
  if (count !== 1) fail(`expected exactly one ${JSON.stringify(from)} in index.html, found ${count}. Did upstream change index.html?`);
  return text.replace(from, to);
};

let html = readFileSync(join(out, 'index.html'), 'utf8');
html = replaceOnce(html, CDN_SCRIPT, '<script src="./vendor/angular.min.js"></script>');
html = replaceOnce(html, HTML_TAG, '<html lang="en" ng-app="nfsu2Editor" ng-csp>');
html = replaceOnce(html, FIRST_CSS, `<link rel="stylesheet" href="./vendor/angular-csp.css">\n  ${FIRST_CSS}`);
const MAIN_SCRIPT = '<script type="module" src="./main.js"></script>';
html = replaceOnce(html, MAIN_SCRIPT, `${MAIN_SCRIPT}\n  <script src="./panel-bridge.js"></script>`);

// Nothing may load from outside the extension, and MV3's CSP blocks inline scripts and handlers.
const remote = html.match(/(?:src|href)\s*=\s*["'](?:https?:)?\/\/[^"']*/gi);
if (remote) fail(`index.html still loads remote resources: ${remote.join(', ')}`);
if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) fail('index.html contains an inline <script>, which MV3 blocks.');
if (/\son[a-z]+\s*=\s*["']/i.test(html)) fail('index.html contains an inline event handler, which MV3 blocks.');
writeFileSync(join(out, 'index.html'), html);

// Manifest with the package version.
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));
manifest.version = version;
writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

// Icons, then check that every file the manifest names exists.
mkdirSync(join(out, 'icons'), { recursive: true });
writeIcons(join(out, 'icons'));
const named = [
  manifest.background.service_worker,
  'panel.js',
  'panel-bridge.js',
  ...manifest.web_accessible_resources.flatMap((entry) => entry.resources),
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
];
for (const file of named) {
  if (!existsSync(join(out, file))) fail(`manifest names ${file}, which was not written.`);
}
// Chrome refuses to load an extension with top-level names starting with "_" (except _locales).
const reserved = readdirSync(out).filter((name) => name.startsWith('_') && name !== '_locales');
if (reserved.length) fail(`reserved file names in the package: ${reserved.join(', ')}`);

console.log(`Built extension v${version} in dist-extension/`);
