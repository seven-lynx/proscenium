#!/usr/bin/env node
// Measure the WebGL demo bench on the local GPU: 300 frames per viewport with gl.finish()
// inside the timed region, printing work p50/p95, draw calls and the 118,050 B brotli
// caustic-bench reference. This is never a CI gate; a software renderer is refused.
//
// Viewports: 1440x900 @ DPR 1.75 (p50 <= 2.0 ms, p95 <= 3.0 ms) and
// 390x844 @ DPR 1.25 (p50/p95 <= 3.5 ms).

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { brotliCompressSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const ARGS = new Set(process.argv.slice(2));
const REFERENCE_BROTLI = 118050;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900, dpr: 1.75, mobile: false, p50: 2.0, p95: 3.0 },
  { name: 'mobile', width: 390, height: 844, dpr: 1.25, mobile: true, p50: 3.5, p95: 3.5 },
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findChrome() {
  const env = process.env;
  const candidates = [env.CHROME_PATH, env.CHROMIUM_PATH].filter(Boolean);
  if (process.platform === 'win32') {
    candidates.push(
      path.join(env.PROGRAMFILES ?? 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(env.LOCALAPPDATA ?? '', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(env.PROGRAMFILES ?? 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
      path.join(env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
    );
  }
  for (const candidate of candidates) if (candidate && existsSync(candidate)) return candidate;
  return '';
}

function startServer() {
  const server = createServer((request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      const file = path.resolve(ROOT, decodeURIComponent(url.pathname).replace(/^\/+/, ''));
      if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
        response.writeHead(403);
        response.end('forbidden');
        return;
      }
      const body = readFileSync(file);
      response.writeHead(200, {
        'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end('not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('Chrome DevTools websocket failed')), { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (!message.id) return;
    const waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    if (message.error) waiting.reject(new Error(message.error.message ?? 'CDP error'));
    else waiting.resolve(message.result);
  });
  return {
    send(method, params = {}) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }, 90000);
        pending.set(id, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    close() {
      try {
        ws.close();
      } catch {
        // Already closed.
      }
    },
  };
}

async function launchBrowser() {
  const chrome = findChrome();
  if (chrome === '') throw new Error('no Chrome/Chromium found; set CHROME_PATH');
  const userDir = mkdtempSync(path.join(tmpdir(), 'proscenium-measure-'));
  const flags = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--metrics-recording-only',
    '--hide-scrollbars',
    '--mute-audio',
    '--ignore-gpu-blocklist',
    '--window-size=1440,900',
    'about:blank',
  ];
  const child = spawn(chrome, flags, { stdio: 'ignore', windowsHide: true });
  const portFile = path.join(userDir, 'DevToolsActivePort');
  let devtoolsPort = 0;
  for (let i = 0; i < 150; i += 1) {
    if (existsSync(portFile)) {
      const lines = readFileSync(portFile, 'utf8').split(/\r?\n/);
      if (lines[0] && Number(lines[0]) > 0) {
        devtoolsPort = Number(lines[0]);
        break;
      }
    }
    if (child.exitCode !== null) throw new Error(`Chrome exited early (${child.exitCode})`);
    await sleep(100);
  }
  if (!devtoolsPort) throw new Error('Chrome did not open a DevTools port');
  let page = null;
  for (let i = 0; i < 100 && !page; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json();
      page = Array.isArray(list) ? list.find((entry) => entry.type === 'page') : null;
    } catch {
      page = null;
    }
    if (!page) await sleep(100);
  }
  if (!page?.webSocketDebuggerUrl) throw new Error('Chrome exposed no page target');
  const cdp = await connectCdp(page.webSocketDebuggerUrl);
  const close = async () => {
    cdp.close();
    try {
      if (child.exitCode === null) child.kill();
    } catch {
      // already gone
    }
    if (process.platform === 'win32' && child.pid) {
      try {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {
        // already gone
      }
    }
    await sleep(250);
    try {
      rmSync(userDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // best-effort temp cleanup
    }
  };
  return { cdp, close };
}

async function main() {
  const benchFile = path.join(ROOT, 'demo', 'dist', 'bench.js');
  if (!existsSync(benchFile)) throw new Error('missing demo/dist/bench.js; run node tools/build-demo.mjs first');
  const benchBrotli = brotliCompressSync(readFileSync(benchFile)).length;

  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const { cdp, close } = await launchBrowser();
  const evaluate = async (expression, label = 'evaluate') => {
    const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
      throw new Error(`${label}: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
    }
    return result.result?.value;
  };
  const waitFor = async (expression, timeout, label) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      const value = await evaluate(expression, label);
      if (value) return value;
      await sleep(60);
    }
    throw new Error(`timeout waiting for ${label}`);
  };

  const rows = [];
  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    for (const viewport of VIEWPORTS) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: viewport.dpr,
        mobile: viewport.mobile,
        screenWidth: viewport.width,
        screenHeight: viewport.height,
      });
      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
      });
      await cdp.send('Page.navigate', { url: `${base}/demo/index.html?arm=webgl&measure=${viewport.name}` });
      await waitFor('document.readyState === "complete"', 10000, `${viewport.name} document`);
      await waitFor('(() => { const s = window.__PROSCENIUM_STATS__; return !!(s && s.framesRendered >= 2); })()', 15000, `${viewport.name} frames`);
      await waitFor('typeof window.__PROSCENIUM_MEASURE__ === "function"', 5000, `${viewport.name} measure hook`);
      const result = await evaluate('window.__PROSCENIUM_MEASURE__(300, 30)', `${viewport.name} measure`);
      assert.ok(result && typeof result === 'object', `${viewport.name}: measure result`);
      const renderer = String(result.renderer ?? '');
      assert.ok(!/swiftshader|llvmpipe|software/i.test(renderer), `measure-demo needs the local GPU, got: ${renderer}`);
      assert.equal(result.passes, 3, `${viewport.name}: 3 full-screen passes`);
      assert.equal(result.drawCalls, 3, `${viewport.name}: 3 draw calls per frame`);
      assert.ok(result.workMs.p50 <= viewport.p50, `${viewport.name} p50 ${result.workMs.p50} > ${viewport.p50} ms`);
      assert.ok(result.workMs.p95 <= viewport.p95, `${viewport.name} p95 ${result.workMs.p95} > ${viewport.p95} ms`);
      rows.push({ viewport, result });
    }
  } finally {
    await close();
    server.close();
  }

  console.log(`measure-demo  local GPU  ${rows[0]?.result.renderer ?? 'unknown'}`);
  for (const { viewport, result } of rows) {
    const p50 = result.workMs.p50.toFixed(3);
    const p95 = result.workMs.p95.toFixed(3);
    const max = result.workMs.max.toFixed(3);
    console.log(
      `ok   ${viewport.name.padEnd(7)} ${viewport.width}x${viewport.height} DPR ${viewport.dpr}`
      + `  canvas ${result.canvas?.[0]}x${result.canvas?.[1]}  work p50 ${p50} ms / p95 ${p95} ms / max ${max} ms`
      + `  <= ${viewport.p50}/${viewport.p95} ms  drawCalls ${result.drawCalls}  passes ${result.passes}`,
    );
  }
  console.log(`reference caustic bench ${REFERENCE_BROTLI.toLocaleString('en-US')} B brotli; this bench ${benchBrotli.toLocaleString('en-US')} B brotli`);
  console.log(`ok - measure-demo${ARGS.has('--check') ? ' --check' : ''} (local GPU only; not a CI gate)`);
}

function finish(code) {
  process.stdout.write('', () => {
    process.stderr.write('', () => process.exit(code));
  });
}

main().then(() => finish(0), (error) => {
  console.error(`FAIL ${error?.message ?? error}`);
  finish(1);
});
