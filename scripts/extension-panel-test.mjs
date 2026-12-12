// CI test that loads the real extension (dist-extension/) in Chrome and checks:
// 1. the editor page works at its chrome-extension:// URL (real extension CSP), and
// 2. the floating panel opens and the editor boots inside it on a page that sends the same
//    isolation and security headers as nfsu2.xyz (COOP/COEP require-corp, strict CSP, XFO DENY).
//
// Usage: node scripts/extension-panel-test.mjs <chrome-binary>
// Needs a Chrome that honours --load-extension (Chrome for Testing). Meant for GitHub Actions only.
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const chrome = process.argv[2];
if (!chrome) {
  console.error('Usage: node scripts/extension-panel-test.mjs <chrome-binary>');
  process.exit(2);
}
const source = fileURLToPath(new URL('../dist-extension/', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'nfsu2-ext-'));
const ext = join(work, 'ext');
cpSync(source, ext, { recursive: true });

// Test-only manifest changes: a fixed key gives a known extension ID, and a content script
// opens the panel on the test page as a toolbar click would.
const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const der = publicKey.export({ type: 'spki', format: 'der' });
const id = [...createHash('sha256').update(der).digest('hex').slice(0, 32)]
  .map((d) => String.fromCharCode(97 + parseInt(d, 16))).join('');
const manifestPath = join(ext, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.key = der.toString('base64');
manifest.content_scripts = [{ matches: ['http://127.0.0.1/*'], js: ['panel.js'], run_at: 'document_idle' }];
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

// A stand-in for the game page with nfsu2.xyz's headers (Cloudflare host names kept as they are).
const GAME_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com; worker-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self'; font-src 'self'; media-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
};
// The stand-in also stores the repository's reference career save the way nfsu2-web does
// (OPFS `save/NFS Underground 2/<NAME>/<NAME>`), so the panel's auto-load can be checked.
const fixture = readFileSync(fileURLToPath(new URL('../testfile/treav0r', import.meta.url)));
const SETUP_JS = `(async () => {
  const root = await navigator.storage.getDirectory();
  const bytes = new Uint8Array(await (await fetch('/fixture')).arrayBuffer());
  let dir = await root.getDirectoryHandle('save', { create: true });
  for (const name of ['NFS Underground 2', 'TREAV0R']) dir = await dir.getDirectoryHandle(name, { create: true });
  const writable = await (await dir.getFileHandle('TREAV0R', { create: true })).createWritable();
  await writable.write(bytes);
  await writable.close();
})();`;
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/setup.js') {
    res.writeHead(200, { ...GAME_HEADERS, 'Content-Type': 'text/javascript' });
    res.end(SETUP_JS);
  } else if (path === '/fixture') {
    res.writeHead(200, { ...GAME_HEADERS, 'Content-Type': 'application/octet-stream' });
    res.end(fixture);
  } else if (path === '/') {
    res.writeHead(200, GAME_HEADERS);
    res.end('<!doctype html><html><head><title>Game stand-in</title><script src="/setup.js"></script></head><body><canvas width="640" height="360"></canvas></body></html>');
  } else {
    res.writeHead(404, GAME_HEADERS); // includes /data/GLOBAL/GLOBALB.BUN: not shipped here
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const gameUrl = `http://127.0.0.1:${server.address().port}/`;

let run = 0;
const dumpDom = (url) => new Promise((resolve) => {
  run += 1;
  const child = spawn(chrome, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
    `--user-data-dir=${join(work, `profile-${run}`)}`,
    `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    '--enable-logging=stderr', '--v=0', '--virtual-time-budget=12000', '--dump-dom', url,
  ]);
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (code) => resolve({ code, stdout, stderr }));
});
const consoleProblems = (stderr) => stderr.split('\n')
  .filter((line) => /Refused to|Content Security Policy|EvalError|Uncaught|ERR_BLOCKED|\[\$[a-z]+:[a-z]+\]/i.test(line));

const problems = [];

// 1. The editor page as a tab.
const page = await dumpDom(`chrome-extension://${id}/index.html`);
if (!/<body[^>]*class="[^"]*\bng-scope\b/.test(page.stdout)) {
  problems.push(`editor page: AngularJS did not bootstrap at chrome-extension://${id}/index.html (exit ${page.code}).`);
}
const pageErrors = consoleProblems(page.stderr);
if (pageErrors.length) problems.push(`editor page console:\n${pageErrors.join('\n')}`);

// 2. The floating panel on the game stand-in.
const game = await dumpDom(gameUrl);
const hostTag = game.stdout.match(/<div[^>]*id="nfsu2-editor-panel-host"[^>]*>/)?.[0] ?? null;
const attr = (name) => hostTag?.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? null;
if (!hostTag) problems.push('panel: the panel host was not added to the game page.');
else if (attr('data-ready') !== '1') problems.push(`panel: the editor did not report ready inside the panel (data-ready="${attr('data-ready')}").`);
else if (attr('data-autoload') !== 'loaded') problems.push(`panel: the site's saves were not auto-loaded into the editor (data-autoload="${attr('data-autoload')}").`);
const gameErrors = consoleProblems(game.stderr);
if (gameErrors.length) problems.push(`game page console:\n${gameErrors.join('\n')}`);

server.close();
if (problems.length) {
  console.error(`Extension panel test FAILED:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('Extension panel test passed: editor page boots, and the panel boots the editor and auto-loads the site\'s OPFS saves under nfsu2.xyz-style COEP/CSP headers.');
