// CI smoke test for dist-extension/: serves it with the Content-Security-Policy that Chrome
// applies to MV3 extension pages, opens it in headless Chrome, and checks that AngularJS
// bootstrapped and that nothing was refused by the CSP (no eval, no remote code).
//
// Usage: node scripts/extension-smoke.mjs [chrome-binary]   (default: google-chrome)
// Meant for GitHub Actions only.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist-extension/', import.meta.url));
const chrome = process.argv[2] || 'google-chrome';
const CSP = "script-src 'self'; object-src 'self'";
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png',
};

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  try {
    const body = await readFile(join(root, path || 'index.html'));
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream', 'Content-Security-Policy': CSP });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/index.html`;

const run = () => new Promise((resolve) => {
  const child = spawn(chrome, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--enable-logging=stderr', '--v=0',
    '--virtual-time-budget=8000', '--dump-dom', url,
  ]);
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (code) => resolve({ code, stdout, stderr }));
});
const { code, stdout, stderr } = await run();
server.close();

const problems = [];
if (code !== 0) problems.push(`chrome exited with code ${code}`);
if (!/<body[^>]*class="[^"]*\bng-scope\b/.test(stdout)) problems.push('AngularJS did not bootstrap (no ng-scope on <body>).');
const refused = stderr.split('\n').filter((line) => /Refused to|Content Security Policy|EvalError/i.test(line));
if (refused.length) problems.push(`CSP violations:\n${refused.join('\n')}`);
const errors = stderr.split('\n').filter((line) => /Uncaught|\[\$[a-z]+:[a-z]+\]/i.test(line));
if (errors.length) problems.push(`page errors:\n${errors.join('\n')}`);

if (problems.length) {
  console.error(`Extension smoke test FAILED:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('Extension smoke test passed: AngularJS bootstrapped under the MV3 CSP with no violations.');
