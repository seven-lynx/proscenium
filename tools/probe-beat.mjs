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
const wheel = async (delta) => browser.cdp.send('Input.dispatchMouseEvent', {
  type: 'mouseWheel', x: 720, y: 450, deltaX: 0, deltaY: Math.round(delta * 1.75), modifiers: 0, pointerType: 'mouse',
});
await browser.cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/showcase/counterform/index.html?probe=${Date.now()}` });
await new Promise((r) => setTimeout(r, 3500));
await wheel(120);
await new Promise((r) => setTimeout(r, 900));
await wheel(120);
await new Promise((r) => setTimeout(r, 600));
const shot = await browser.cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
const { writeFileSync } = await import('node:fs');
writeFileSync('C:/Users/Seito/AppData/Local/Temp/beat-600.png', Buffer.from(shot.data, 'base64'));
await new Promise((r) => setTimeout(r, 1200));
const beat = await browser.cdp.evaluate('window.__CF__.beat()');
const measured = await browser.cdp.evaluate('window.__CF__.measureBeat()');
const settle = await browser.cdp.evaluate('window.__CF__.settle(); window.__CF__.state().chapter');
console.log(JSON.stringify({ beat, measured, settle }, null, 1));
await browser.close();
server.close();
