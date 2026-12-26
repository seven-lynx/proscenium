import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { launch } from './lib/browser.mjs';

const ROOT = process.cwd();
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.txt': 'text/plain' };
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const file = path.join(ROOT, decodeURIComponent(url.pathname));
  try {
    const body = readFileSync(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404); res.end('no');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const browser = await launch({ width: 1440, height: 900, dpr: 1.75 });
const logs = [];
browser.cdp.on('Runtime.exceptionThrown', (p) => logs.push(`exception: ${p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text}`));
browser.cdp.on('Runtime.consoleAPICalled', (p) => logs.push(`console: ${p.args.map((a) => a.value ?? a.description ?? '').join(' ')}`));
await browser.cdp.send('Runtime.enable');
await browser.cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/showcase/counterform/index.html?probe=${Date.now()}` });
await new Promise((r) => setTimeout(r, 3000));
await browser.cdp.evaluate('window.__CF__.home(); window.__CF__.settle()');
await new Promise((r) => setTimeout(r, 500));
const before = await browser.cdp.evaluate('window.__CF__.state().chapter');
const bound = await browser.cdp.evaluate('({ bound: window.__CF__.wheelBound ?? null, type: typeof window.onwheel })');
await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 720, y: 450, deltaX: 0, deltaY: 210, modifiers: 0, pointerType: 'mouse' });
const immediate = await browser.cdp.evaluate('window.__CF__.wheelEvents ?? 0');
await new Promise((r) => setTimeout(r, 1000));
const after = await browser.cdp.evaluate('({ wheelEvents: window.__CF__.wheelEvents, chapter: window.__CF__.state().chapter, target: window.__CF__.state().target, progress: window.__CF__.state().progress, ready: window.__CF__.ready(), steps: window.__CF__.state().steps })');
console.log(JSON.stringify({ before, bound, immediate, after, logs }));
await browser.close();
server.close();
