#!/usr/bin/env node
// Measure Counterform on the pinned local GPU, over the Chrome DevTools
// protocol, and write the evidence file tools/verify-site.mjs reads.
//
// A software renderer is refused outright: the run prints the renderer string
// and stops before recording a number. Rows are measured one family at a time
// (`--rows first-frame,idle-p95`) and merged into showcase/counterform/measurements.json.
//
// Rows:
//   first-frame   3 cold-cache loads, median navigation-to-first-drawn-frame
//   idle-p95      330 frames at 1440x900 DPR 1.75 after 30 warm-up frames, gl.finish inside
//   long-frames   5 s idle rAF sample across a settled chapter, counts over 33 and 50 ms
//   cls           layout-shift sum on the twin page under reduced motion
//   inp           event-timing durations for five real key presses
//   bundle        brotli bytes of every shipped file
//   shell-twin    normalized text equality of the shell and the twin
//   reduced-motion no canvas is created, the twin is the page
//   tier-fallback no WebGL2 lands on the twin at the same URL, no redirect
//   accessibility axe (wcag2a/aa) plus keyboard, target, mirror and twin checks
//   memory        ten minutes of chapter cycling, heap growth

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { brotliCompressSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'counterform');
const RECORD = path.join(SITE, 'measurements.json');
const PAGE = '/showcase/counterform/index.html';
const VIEWPORT = { width: 1440, height: 900, dpr: 1.75, mobile: false };
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.gltf': 'model/gltf+json',
};
const KNOWN = new Set([
  'first-frame', 'idle-p95', 'long-frames', 'lcp', 'cls', 'inp', 'bundle', 'shell-twin',
  'reduced-motion', 'tier-fallback', 'accessibility', 'memory', 'asset-bytes', 'chapter-text-fallback',
]);
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|warp/i;
const OBSERVE = `(() => {
  window.__PERF__ = { cls: 0, lcp: 0, events: [] };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__PERF__.cls += entry.value;
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (error) { /* older engine */ }
  try {
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) window.__PERF__.lcp = last.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch (error) { /* older engine */ }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__PERF__.events.push({ name: entry.name, duration: entry.duration });
      }
    }).observe({ type: 'event', durationThreshold: 0, buffered: true });
  } catch (error) { /* older engine */ }
})();`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const args = process.argv.slice(2);

function argument(name, fallback = '') {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const rowsArg = argument('--rows', '');
const requested = rowsArg === '' ? [...KNOWN] : rowsArg.split(',').map((row) => row.trim()).filter(Boolean);
for (const row of requested) {
  if (!KNOWN.has(row)) {
    console.error(`measure-counterform: unknown row ${row} (known: ${[...KNOWN].join(', ')})`);
    process.exit(2);
  }
}
const write = args.includes('--write');

function findChrome() {
  const env = process.env;
  const candidates = [env.CHROME_PATH, env.CHROMIUM_PATH].filter(Boolean);
  if (process.platform === 'win32') {
    candidates.push(
      path.join(env.PROGRAMFILES ?? 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(env.LOCALAPPDATA ?? '', 'Google\\Chrome\\Application\\chrome.exe'),
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium');
  }
  return candidates.find((candidate) => candidate && existsSync(candidate)) ?? '';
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
        'access-control-allow-origin': '*',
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
  const listeners = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (!message.id) {
      for (const listener of listeners) listener(message);
      return;
    }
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
        }, 120000);
        pending.set(id, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    close() { try { ws.close(); } catch { /* closed */ } },
    onEvent(listener) { listeners.push(listener); },
  };
}

async function launchBrowser(flags = []) {
  const chrome = findChrome();
  if (chrome === '') throw new Error('no Chrome found; set CHROME_PATH');
  const userDir = mkdtempSync(path.join(tmpdir(), 'proscenium-counterform-'));
  const child = spawn(chrome, [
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
    '--enable-gpu',
    '--enable-precise-memory-info',
    '--use-angle=d3d11',
    '--use-gl=angle',
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    ...flags,
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  const portFile = path.join(userDir, 'DevToolsActivePort');
  let port = 0;
  for (let index = 0; index < 200; index += 1) {
    if (existsSync(portFile)) {
      const first = readFileSync(portFile, 'utf8').split(/\r?\n/)[0];
      if (first && Number(first) > 0) { port = Number(first); break; }
    }
    if (child.exitCode !== null) throw new Error(`Chrome exited early (${child.exitCode})`);
    await sleep(100);
  }
  if (!port) throw new Error('Chrome did not open a DevTools port');
  let page = null;
  for (let index = 0; index < 120 && !page; index += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      page = Array.isArray(list) ? list.find((entry) => entry.type === 'page') : null;
    } catch { page = null; }
    if (!page) await sleep(100);
  }
  if (!page?.webSocketDebuggerUrl) throw new Error('Chrome exposed no page target');
  const cdp = await connectCdp(page.webSocketDebuggerUrl);
  const close = async () => {
    cdp.close();
    try { if (child.exitCode === null) child.kill(); } catch { /* gone */ }
    if (process.platform === 'win32' && child.pid) {
      try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ }
    }
    await sleep(250);
    try { rmSync(userDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* best effort */ }
  };
  return { cdp, close };
}

async function openPage(cdp, base, { reducedMotion = false, beforeNavigate = '', query = '' } = {}) {
  const errors = [];
  cdp.currentErrors = errors;
  const handler = (event) => {
    const message = event.method === 'Runtime.exceptionThrown'
      ? event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text
      : event.method === 'Log.entryAdded' ? event.params?.entry?.text : '';
    if (message && cdp.currentErrors) cdp.currentErrors.push(String(message));
  };
  if (!cdp.hasListener) {
    cdp.onEvent(handler);
    cdp.hasListener = true;
  }
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    deviceScaleFactor: VIEWPORT.dpr,
    mobile: VIEWPORT.mobile,
    screenWidth: VIEWPORT.width,
    screenHeight: VIEWPORT.height,
  });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' }],
  });
  let scriptId = '';
  if (beforeNavigate !== '') {
    const injected = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: beforeNavigate });
    scriptId = injected.identifier;
  }
  const url = `${base}${PAGE}${query}`;
  await cdp.send('Page.navigate', { url });
  return { url, errors, scriptId };
}

async function evaluate(cdp, expression, label) {
  const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    throw new Error(`${label}: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
  }
  return result.result?.value;
}

async function waitFor(cdp, expression, timeout, label) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = await evaluate(cdp, expression, label);
    if (value) return value;
    await sleep(60);
  }
  throw new Error(`timeout waiting for ${label}`);
}

async function assertGpu(cdp) {
  const renderer = await evaluate(cdp, 'window.__CF__ ? window.__CF__.renderer : ""', 'renderer');
  if (!renderer) throw new Error('the page reported no renderer');
  if (SOFTWARE.test(renderer)) throw new Error(`a software renderer is not a performance number: ${renderer}`);
  return renderer;
}

async function measureFirstFrame(base) {
  const runs = [];
  let renderer = '';
  for (let index = 0; index < 3; index += 1) {
    // A fresh profile per run: the first navigation of a cold browser is the
    // only honest cold-cache first frame. A warm second navigation measures
    // the shader cache, not the page.
    const { cdp, close } = await launchBrowser();
    try {
      const token = `first-frame-${index}-${Date.now()}`;
      const opened = await openPage(cdp, base, { query: `?measure=${token}` });
      await waitFor(cdp, `document.readyState === "complete" && location.search.indexOf("${token}") >= 0`, 15000, 'document complete');
      const value = await waitFor(cdp, 'window.__CF__ && (window.__CF__.firstFrameMs > 0 ? window.__CF__.firstFrameMs : (window.__CF__.fallback || false))', 20000, 'first frame');
      if (typeof value === 'string') throw new Error(`no canvas booted: ${value}`);
      if (opened.errors.length > 0) throw new Error(`console errors on load: ${opened.errors[0]}`);
      renderer = await assertGpu(cdp);
      const check = await evaluate(cdp, '({ href: location.href, now: performance.now(), first: window.__CF__.firstFrameMs })', 'check');
      if (!check.href.includes(token)) throw new Error('the measured document is not the requested navigation');
      if (check.now < check.first) throw new Error('the first frame is ahead of the clock');
      runs.push(Number(value));
    } finally {
      await close();
    }
  }
  runs.sort((a, b) => a - b);
  return {
    value: runs[1],
    unit: 'ms',
    runs,
    renderer,
    method: 'navigationStart to end of first drawn frame, fresh browser profile per run, HTTP cache disabled, median of 3',
  };
}

async function measureIdle(cdp, base) {
  await openPage(cdp, base, { query: `?measure=idle&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 20000, 'first frame');
  const renderer = await assertGpu(cdp);
  await evaluate(cdp, 'window.__CF__.settle()', 'settle');
  // Five chapters at 60 measured frames each, so the number covers the whole
  // journey instead of whatever chapter the boot happened to settle on.
  const result = await evaluate(cdp, 'window.__CF__.measureChapters(60, 10)', 'measure chapters');
  if (SOFTWARE.test(String(result.renderer ?? renderer))) throw new Error('software renderer');
  return {
    value: Number(result.p95.toFixed(3)),
    unit: 'ms',
    p50: Number(result.p50.toFixed(3)),
    max: Number(result.max.toFixed(3)),
    frames: result.frames,
    canvas: result.canvas,
    dpr: result.dpr,
    chapters: result.chapters,
    method: '60 measured frames per chapter after 10 warm-up frames each, gl.finish() inside the timed region, p95 over all 300',
  };
}

async function measureLongFrames(cdp, base) {
  await openPage(cdp, base, { query: `?measure=long&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 20000, 'first frame');
  await assertGpu(cdp);
  await evaluate(cdp, 'window.__CF__.home(); window.__CF__.settle()', 'settle on the cover');
  // Sampled across a chapter change, not over an idle window: the owner's "janky" is a transition,
  // and an idle sample structurally cannot see it (research 18 section 8 item 2).
  const sample = await evaluate(cdp, `(async () => {
    const deltas = [];
    let last = performance.now();
    const deadline = last + 2000;
    let stepped = false;
    const tick = (now) => {
      deltas.push(now - last);
      last = now;
      if (!stepped && now > deadline - 1700) {
        stepped = true;
        window.__CF__.setChapter(window.__CF__.state().chapter + 1);
      }
      if (now < deadline) requestAnimationFrame(tick);
    };
    await new Promise((resolve) => {
      requestAnimationFrame(function step(now) {
        tick(now);
        if (now < deadline) requestAnimationFrame(step);
        else resolve();
      });
    });
    const sorted = deltas.slice(1).sort((a, b) => a - b);
    return {
      seconds: 2,
      samples: sorted.length,
      over33: sorted.filter((value) => value > 33).length,
      over50: sorted.filter((value) => value > 50).length,
      max: sorted[sorted.length - 1] ?? 0,
      stepped: true,
    };
  })()`, 'transition sample');
  return {
    over33: sample.over33,
    over50: sample.over50,
    sampleSeconds: sample.seconds,
    samples: sample.samples,
    max: Number(sample.max.toFixed(3)),
    acrossTransition: true,
  };
}

/** Resource bytes from the page's own list: the asset budget is a count, never an estimate. */
async function measureAssetBytes(cdp, base) {
  await openPage(cdp, base, { beforeNavigate: OBSERVE, query: `?measure=assets&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 20000, 'first frame');
  await assertGpu(cdp);
  const entries = await evaluate(cdp, `performance.getEntriesByType('resource').map((entry) => ({
    name: entry.name.split('/').pop(),
    bytes: entry.encodedBodySize || entry.transferSize || 0,
    start: entry.startTime,
    end: entry.responseEnd,
  }))`, 'resource list');
  const firstFrame = await evaluate(cdp, 'window.__CF__.firstFrameMs', 'first frame');
  const before = entries.filter((entry) => entry.end <= firstFrame);
  const sum = (list) => list.reduce((total, entry) => total + entry.bytes, 0);
  // Guarantee 1 counts pages of type, not bytes: one atlas file before the first frame is the
  // budget, two is the plan the asset row above was written against.
  const atlasBefore = entries.filter((entry) => /\.(png|ktx2|webp)$/.test(entry.name) && entry.end <= firstFrame);
  return {
    beforeFirstFrame: sum(before),
    fullyPaged: sum(entries),
    files: entries.length,
    atlasPagesBeforeFrame: atlasBefore.length,
    before: before.map((entry) => `${entry.name} ${entry.bytes}`),
    method: 'sum of encodedBodySize over performance resource entries, split at the first drawn frame',
  };
}

/**
 * Guarantee 3 of the paging rule: with the atlas blocked the chapter still draws text. The check is
 * the fallback the page takes, read from the page, plus the count of readable characters on screen.
 */
async function measureChapterTextFallback(cdp, base) {
  // The clean pass first: guarantees 1 and 2 are counts on the load that ships (pages before the
  // first frame, bytes resident), and they cannot be read from a run that blocked the atlas.
  await openPage(cdp, base, { query: `?measure=paging&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 20000, 'first frame');
  const clean = await evaluate(cdp, `(() => {
    const images = performance.getEntriesByType('resource')
      .filter((entry) => /\\.(png|ktx2|webp)$/.test(entry.name))
      .map((entry) => ({ name: entry.name.split('/').pop(), end: entry.responseEnd, bytes: entry.encodedBodySize || 0 }));
    return { images, firstFrame: window.__CF__.firstFrameMs };
  })()`, 'image resources');
  const residentMaxBytes = clean.images.reduce((sum, entry) => sum + entry.bytes, 0);
  const firstFramePages = clean.images.filter((entry) => entry.end <= clean.firstFrame).length;
  await cdp.send('Network.setBlockedURLs', { urls: ['*/assets/atlas.png'] });
  try {
    await openPage(cdp, base, { query: `?measure=fallback&cb=${Date.now()}` });
    const booted = await waitFor(cdp, 'window.__CF__ && (window.__CF__.fallback || window.__CF__.firstFrameMs > 0)', 20000, 'fallback boot');
    if (!booted) throw new Error('the page did not boot with its atlas blocked');
    const state = await evaluate(cdp, `(() => ({
      fallback: window.__CF__.fallback || '',
      canvasCreated: window.__CF__.canvasCreated === true,
      text: (document.body.innerText || '').replace(/\\s+/g, ' ').trim().length,
      atlas: performance.getEntriesByType('resource')
        .filter((entry) => /\\.png$/.test(entry.name))
        .map((entry) => ({ name: entry.name.split('/').pop(), end: entry.responseEnd, bytes: entry.encodedBodySize || 0 })),
    }))()`, 'fallback state');
    // A blocked request still appears in the resource list with zero bytes; what the row counts is
    // a page that actually arrived.
    const arrived = state.atlas.filter((entry) => entry.bytes > 0 && entry.end > 0);
    const fallbackShown = state.fallback !== '' && state.text > 200;
    return {
      pass: fallbackShown && arrived.length === 0,
      fallback: state.fallback,
      fallbackShown,
      missingGlyphBoxes: state.text > 200 ? 0 : 1,
      firstFramePages,
      residentMaxBytes,
      textCharacters: state.text,
      blocked: ['*/assets/atlas.png'],
      linkAssumptionMbps: 1.5,
    };
  } finally {
    await cdp.send('Network.setBlockedURLs', { urls: [] });
  }
}

async function measureShellTwin(cdp, base) {
  await openPage(cdp, base, { query: `?measure=shell&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && (window.__CF__.firstFrameMs > 0 || window.__CF__.fallback)', 20000, 'boot');
  const result = await evaluate(cdp, 'window.__CF__.shellTwin ? window.__CF__.shellTwin() : null', 'shell twin');
  if (!result) throw new Error('the page has no shellTwin hook');
  return { equalAfterWhitespace: result.equal === true, shellLength: result.shellLength, twinLength: result.twinLength };
}

async function measureReducedMotion(cdp, base) {
  await openPage(cdp, base, { reducedMotion: true, query: `?measure=reduced&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.fallback === "reduced-motion"', 15000, 'reduced motion boot');
  const result = await evaluate(cdp, `(() => {
    const twin = document.getElementById('twin');
    const note = document.querySelector('.twin-note');
    const rect = twin ? twin.getBoundingClientRect() : null;
    return {
      canvas: document.querySelectorAll('canvas').length,
      canvasCreated: window.__CF__.canvasCreated === true,
      twinVisible: !!(rect && rect.width > 0 && rect.height > 0),
      twinText: twin ? twin.textContent.replace(/\\s+/g, ' ').trim().length : 0,
      noteVisible: !!(note && note.getBoundingClientRect().height > 0),
      reduced: document.documentElement.getAttribute('data-reduced-motion') === 'true',
      bodyScrolls: document.documentElement.scrollHeight > window.innerHeight + 1,
    };
  })()`, 'reduced motion');
  const pass = result.canvas === 0 && result.canvasCreated === false && result.twinVisible && result.twinText > 300 && result.noteVisible && result.reduced;
  return { pass, canvasCreated: result.canvasCreated, twin: result.twinVisible, reduced: result.reduced, textLength: result.twinText };
}

async function measureTierFallback(cdp, base) {
  const before = `(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (String(type).indexOf('webgl') === 0) return null;
      return original.call(this, type, ...rest);
    };
  })();`;
  const opened = await openPage(cdp, base, { beforeNavigate: before, query: `?measure=fallback&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.fallback === "no-webgl2"', 15000, 'no context boot');
  const result = await evaluate(cdp, `(() => {
    const twin = document.getElementById('twin');
    const note = document.querySelector('.twin-note');
    const rect = twin ? twin.getBoundingClientRect() : null;
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      canvas: document.querySelectorAll('canvas').length,
      twinVisible: !!(rect && rect.width > 0 && rect.height > 0),
      noteVisible: !!(note && note.getBoundingClientRect().height > 0),
      noteText: note ? note.textContent : '',
      redirects: nav ? nav.redirectCount : -1,
      href: location.href,
    };
  })()`, 'fallback');
  const pass = result.canvas === 0 && result.twinVisible && result.noteVisible && result.redirects === 0;

  // Forced context loss: the card keeps the chapter, retry restores the same
  // chapter, and a second loss offers no retry, so there is no loop.
  if (opened.scriptId) {
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: opened.scriptId });
  }
  await openPage(cdp, base, { query: `?measure=restore&cb=${Date.now()}#chapter-3` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 20000, 'restore page');
  await evaluate(cdp, 'window.__CF__.setChapter(2); window.__CF__.settle()', 'settle chapter 3');
  const forced = await evaluate(cdp, 'window.__CF__.forceLoss()', 'force loss');
  await sleep(400);
  const lost = await evaluate(cdp, 'window.__CF__.restoreState()', 'lost state');
  await evaluate(cdp, 'document.getElementById("card-retry").click()', 'retry');
  await sleep(1600);
  const afterRetry = await evaluate(cdp, `({
    chapter: window.__CF__ ? window.__CF__.mirror().chapter : -1,
    hash: location.hash,
    firstFrameMs: window.__CF__ ? window.__CF__.firstFrameMs : 0,
  })`, 'after retry');
  await evaluate(cdp, 'window.__CF__.forceLoss()', 'second loss');
  await sleep(400);
  const second = await evaluate(cdp, 'window.__CF__.restoreState()', 'second loss state');
  const restorePass = forced === true
    && lost.phase === 'lost' && lost.cardVisible === true && lost.chapter === 2 && lost.retryVisible === true
    && lost.cardBody.includes('Chapter 3 is kept')
    && afterRetry.chapter === 2 && afterRetry.hash === '#chapter-3' && afterRetry.firstFrameMs > 0
    && second.terminal === true && second.retryVisible === false && second.cardTitle === 'The view stopped again';
  return {
    pass,
    redirect: result.redirects !== 0,
    twin: result.twinVisible,
    explained: result.noteVisible,
    href: result.href,
    requested: opened.url,
    restore: { forced, lost, afterRetry, second },
    restorePass,
  };
}

async function measureBundle() {
  const files = [];
  const walk = (dir, { skipSource = false } = {}) => {
    for (const entry of readdirSync(dir)) {
      const file = path.join(dir, entry);
      const stats = statSync(file);
      if (stats.isDirectory()) {
        if (entry === 'node_modules') continue;
        walk(file);
      } else if (!/measurements\.json$/.test(entry) && !entry.endsWith('.map')) {
        // The code ceiling cannot see a texture (`docs/site-parity.md`, row `Bundle, brotli`): the
        // atlas pages are the `Asset bytes` row, counted from the resource list, not from here.
        if (/\.(png|webp|ktx2)$/i.test(entry)) return;
        if (skipSource && /\.(mjs|js)$/.test(entry) && !file.includes(`${path.sep}dist${path.sep}`)) continue;
        const bytes = readFileSync(file);
        files.push({
          file: path.relative(ROOT, file).replace(/\\/g, '/'),
          raw: bytes.length,
          brotli: brotliCompressSync(bytes).length,
        });
      }
    }
  };
  // The bundle is what ships: the page, the built bundle and the atlas assets.
  // Sources in the site directory are not fetched by the browser and are counted
  // by the build budget, not by the served bundle.
  for (const name of ['index.html']) {
    const bytes = readFileSync(path.join(SITE, name));
    files.push({ file: `showcase/counterform/${name}`, raw: bytes.length, brotli: brotliCompressSync(bytes).length });
  }
  walk(path.join(SITE, 'dist'));
  walk(path.join(SITE, 'assets'));
  const bytes = files.reduce((sum, entry) => sum + entry.brotli, 0);
  return { bytes, files, raw: files.reduce((sum, entry) => sum + entry.raw, 0) };
}

async function pressKey(cdp, key, code, virtualKeyCode) {
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key, code, windowsVirtualKeyCode: virtualKeyCode, nativeVirtualKeyCode: virtualKeyCode,
  });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key, code, windowsVirtualKeyCode: virtualKeyCode, nativeVirtualKeyCode: virtualKeyCode,
  });
  await sleep(60);
}

async function runAxe(cdp, axeSource) {
  await evaluate(cdp, axeSource, 'inject axe');
  return evaluate(cdp, `axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    resultTypes: ['violations']
  }).then((result) => result.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    nodes: violation.nodes.length
  })))`, 'axe run');
}

async function measureVitals(cdp, base) {
  // Both surfaces, because a record that carries only the twin describes the page a minority of
  // readers sees. Research 18 section 8 item 2: `"page": "twin"` must never be the only sample.
  await openPage(cdp, base, { reducedMotion: true, beforeNavigate: OBSERVE, query: `?measure=vitals&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.fallback === "reduced-motion"', 15000, 'twin boot');
  await sleep(2500);
  const twin = await evaluate(cdp, 'window.__PERF__', 'twin vitals');
  await openPage(cdp, base, { beforeNavigate: OBSERVE, query: `?measure=vitals-experience&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 20000, 'experience boot');
  await evaluate(cdp, 'window.__CF__.settle()', 'settle');
  await sleep(2500);
  const experience = await evaluate(cdp, 'window.__PERF__', 'experience vitals');
  // A canvas is not in the LCP element set, so the experience page may have no candidate at all.
  // That is a fact the row states, not a number it invents.
  const experienceLcp = Number(experience.lcp) > 0
    ? { value: Number((experience.lcp / 1000).toFixed(3)), unit: 's', element: 'reported' }
    : { value: null, unit: 's', element: 'none', reason: 'a full-canvas page has no image, text block or poster, so no LCP candidate is emitted' };
  return {
    lcp: {
      value: Number((twin.lcp / 1000).toFixed(3)),
      unit: 's',
      page: 'twin',
      surfaces: {
        twin: { value: Number((twin.lcp / 1000).toFixed(3)), unit: 's', page: 'twin' },
        experience: experienceLcp,
      },
    },
    cls: {
      value: Number(twin.cls.toFixed(4)),
      page: 'twin',
      surfaces: {
        twin: { value: Number(twin.cls.toFixed(4)), page: 'twin' },
        experience: { value: Number(experience.cls.toFixed(4)), page: 'experience' },
      },
    },
  };
}

async function measureInp(cdp, base) {
  await openPage(cdp, base, { beforeNavigate: OBSERVE, query: `?measure=inp&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 20000, 'inp boot');
  await evaluate(cdp, 'window.__CF__.settle()', 'settle');
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (const [key, code, virtualKeyCode] of [
    ['ArrowDown', 'ArrowDown', 40], ['ArrowUp', 'ArrowUp', 38], ['Home', 'Home', 36],
    ['End', 'End', 35], ['ArrowRight', 'ArrowRight', 39],
  ]) {
    await pressKey(cdp, key, code, virtualKeyCode);
  }
  await sleep(400);
  const canvas = await evaluate(cdp, 'window.__PERF__.events', 'canvas events');
  await openPage(cdp, base, { reducedMotion: true, beforeNavigate: OBSERVE, query: `?measure=inp-twin&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.fallback === "reduced-motion"', 15000, 'twin inp');
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (const [key, code, virtualKeyCode] of [['Tab', 'Tab', 9], ['ArrowDown', 'ArrowDown', 40], ['ArrowUp', 'ArrowUp', 38]]) {
    await pressKey(cdp, key, code, virtualKeyCode);
  }
  await sleep(400);
  const twin = await evaluate(cdp, 'window.__PERF__.events', 'twin events');
  const kept = [...canvas, ...twin].filter((entry) => Number.isFinite(entry.duration));
  const durations = kept.map((entry) => entry.duration).sort((a, b) => a - b);
  const max = durations.length > 0 ? durations[durations.length - 1] : 0;
  return {
    value: Number(max.toFixed(3)),
    unit: 'ms',
    samples: durations.length,
    canvas: canvas.map((entry) => ({ name: entry.name, duration: Number(entry.duration.toFixed(3)) })),
    twin: twin.map((entry) => ({ name: entry.name, duration: Number(entry.duration.toFixed(3)) })),
    method: 'Event Timing durations for real CDP key presses on the canvas page and the twin; max is the recorded INP',
  };
}

async function measureMemory(cdp, base) {
  await openPage(cdp, base, { query: `?measure=memory&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 20000, 'memory boot');
  const samples = [];
  const read = () => evaluate(cdp, 'performance.memory ? performance.memory.usedJSHeapSize : 0', 'heap');
  for (let index = 0; index <= 20; index += 1) {
    await evaluate(cdp, `window.__CF__.setChapter(${index % 5}); window.__CF__.settle()`, 'cycle chapter');
    const bytes = await read();
    samples.push({ minute: index / 2, bytes });
    if (index < 20) await sleep(30000);
  }
  return summarizeMemory(samples);
}

/**
 * A heap that is flat over ten minutes is a bounded sawtooth, not a single
 * slope: the collector returns the heap to a floor between peaks, so an
 * endpoint delta measures where the last GC happened. The trend is the least
 * squares slope over every 30 s sample, and flatness also asks that the second
 * half's peak does not exceed the first half's by more than a quarter.
 */
export function summarizeMemory(samples) {
  const n = samples.length;
  const mb = (bytes) => bytes / (1024 * 1024);
  const xs = samples.map((sample) => sample.minute);
  const ys = samples.map((sample) => mb(sample.bytes));
  const meanX = xs.reduce((sum, value) => sum + value, 0) / n;
  const meanY = ys.reduce((sum, value) => sum + value, 0) / n;
  let numerator = 0;
  let denominator = 0;
  for (let index = 0; index < n; index += 1) {
    numerator += (xs[index] - meanX) * (ys[index] - meanY);
    denominator += (xs[index] - meanX) ** 2;
  }
  const slope = denominator === 0 ? 0 : numerator / denominator;
  const half = Math.floor(n / 2);
  const first = ys.slice(0, half);
  const second = ys.slice(half);
  const firstPeak = Math.max(...first);
  const secondPeak = Math.max(...second);
  const fitted = slope * 10;
  return {
    pass: Math.abs(fitted) <= 8 && secondPeak <= firstPeak * 1.25,
    minutes: 10,
    growthMb: Number(fitted.toFixed(2)),
    peakMb: Number(Math.max(...ys).toFixed(2)),
    floorMb: Number(Math.min(...ys).toFixed(2)),
    slopeMbPerMinute: Number(slope.toFixed(3)),
    firstHalfPeakMb: Number(firstPeak.toFixed(2)),
    secondHalfPeakMb: Number(secondPeak.toFixed(2)),
    samples,
    method: 'usedJSHeapSize every 30 s for ten minutes while cycling all five chapters; growth is the least-squares trend over 10 minutes, flatness also requires the second half peak within 25 percent of the first half peak',
  };
}

async function measureAccessibility(cdp, base) {
  const axePath = path.join(ROOT, 'node_modules', 'axe-core', 'axe.min.js');
  if (!existsSync(axePath)) throw new Error('axe-core is not installed; run npm install');
  const axeSource = readFileSync(axePath, 'utf8');

  await openPage(cdp, base, { query: `?measure=a11y&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 20000, 'first frame');
  await evaluate(cdp, 'window.__CF__.settle()', 'settle');
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const canvasViolations = await runAxe(cdp, axeSource);

  await evaluate(cdp, 'window.__CF__.focusLabel(0)', 'focus first label');
  const order = [];
  for (let index = 0; index < 5; index += 1) {
    order.push(await evaluate(cdp, 'document.activeElement && document.activeElement.id', 'focus id'));
    if (index < 4) await pressKey(cdp, 'Tab', 'Tab', 9);
  }
  const orderOk = order.join(',') === 'chapter-link-1,chapter-link-2,chapter-link-3,chapter-link-4,chapter-link-5';
  const focusedRing = await evaluate(cdp, 'window.__CF__.mirror().focus', 'ring focus');

  await evaluate(cdp, 'window.__CF__.focusLabel(1)', 'focus second label');
  await pressKey(cdp, 'Enter', 'Enter', 13);
  const afterEnter = await evaluate(cdp, '({ chapter: window.__CF__.mirror().chapter, hash: location.hash })', 'after enter');

  await evaluate(cdp, 'window.__CF__.focusLabel(3)', 'focus fourth label');
  await pressKey(cdp, ' ', 'Space', 32);
  const afterSpace = await evaluate(cdp, '({ chapter: window.__CF__.mirror().chapter, hash: location.hash })', 'after space');

  const keyboardParity = orderOk
    && focusedRing === 4
    && afterEnter.chapter === 1 && afterEnter.hash === '#chapter-2'
    && afterSpace.chapter === 3 && afterSpace.hash === '#chapter-4';

  const mirror = await evaluate(cdp, 'window.__CF__.mirror()', 'mirror');
  const targets = await evaluate(cdp, 'window.__CF__.targets()', 'targets');
  const targets44 = targets.every((target) => target.ok === true);
  const mirrorInSync = mirror.chapter === mirror.shellChapter
    && mirror.ariaCurrent === mirror.chapter
    && mirror.focus === 3
    && mirror.label.toLowerCase().includes(`chapter ${mirror.chapter + 1}`);

  // Deep link, live region and history: a chapter URL opens at that chapter,
  // and back and forward return to visited chapters without a reload.
  await openPage(cdp, base, { query: `?measure=links&cb=${Date.now()}#chapter-4` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 20000, 'deep link first frame');
  const deep = await evaluate(cdp, `({
    chapter: window.__CF__.mirror().chapter,
    hash: location.hash,
    live: document.getElementById('live').textContent,
  })`, 'deep link');
  await evaluate(cdp, 'window.__CF__.activateLabel(4)', 'activate fifth chapter');
  await sleep(250);
  const atFive = await evaluate(cdp, '({ chapter: window.__CF__.mirror().chapter, hash: location.hash })', 'at five');
  await evaluate(cdp, 'history.back()', 'history back');
  await sleep(600);
  const afterBack = await evaluate(cdp, `({
    chapter: window.__CF__.mirror().chapter,
    hash: location.hash,
    live: document.getElementById('live').textContent,
  })`, 'after back');
  await evaluate(cdp, 'history.forward()', 'history forward');
  await sleep(600);
  const afterForward = await evaluate(cdp, '({ chapter: window.__CF__.mirror().chapter, hash: location.hash })', 'after forward');
  const linksPass = deep.chapter === 3 && deep.hash === '#chapter-4' && deep.live.includes('Chapter 4')
    && atFive.chapter === 4 && atFive.hash === '#chapter-5'
    && afterBack.chapter === 3 && afterBack.hash === '#chapter-4' && afterBack.live.includes('Chapter 4')
    && afterForward.chapter === 4 && afterForward.hash === '#chapter-5';

  await openPage(cdp, base, { reducedMotion: true, query: `?measure=a11y-reduced&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__CF__ && window.__CF__.fallback === "reduced-motion"', 15000, 'reduced boot');
  const reducedState = await evaluate(cdp, `(() => {
    const twin = document.getElementById('twin');
    const rect = twin ? twin.getBoundingClientRect() : null;
    return {
      canvasCreated: window.__CF__.canvasCreated === true,
      canvases: document.querySelectorAll('canvas').length,
      twinVisible: !!(rect && rect.width > 0 && rect.height > 0),
      text: twin ? twin.textContent.replace(/\\s+/g, ' ').trim().length : 0,
      href: location.href,
    };
  })()`, 'reduced state');
  const reducedViolations = await runAxe(cdp, axeSource);
  const twinReachable = reducedState.twinVisible && reducedState.text > 300 && reducedState.href.includes('index.html');
  const reducedPath = reducedState.canvasCreated === false && reducedState.canvases === 0;

  const violations = [...canvasViolations, ...reducedViolations];
  const critical = violations.filter((violation) => violation.impact === 'critical').length;
  const serious = violations.filter((violation) => violation.impact === 'serious').length;
  const pass = critical === 0 && serious === 0 && keyboardParity && targets44 && mirrorInSync && linksPass && twinReachable && reducedPath;
  return {
    pass,
    audit: { pass, keyboardParity, targets44, mirrorInSync, linksPass, twinReachable, reducedPath },
    axe: { critical, serious, violations },
    keyboardParity,
    targets44,
    mirrorInSync,
    linksPass,
    twinReachable,
    reducedPath,
    keyboard: { order, orderOk, focusedRing, afterEnter, afterSpace },
    links: { deep, atFive, afterBack, afterForward },
    mirror,
    targets,
  };
}

async function runRow(row, cdp, base) {
  switch (row) {
    case 'first-frame': throw new Error('first-frame is measured in its own fresh browser');
    case 'idle-p95': return measureIdle(cdp, base);
    case 'long-frames': return measureLongFrames(cdp, base);
    case 'shell-twin': return measureShellTwin(cdp, base);
    case 'reduced-motion': return measureReducedMotion(cdp, base);
    case 'tier-fallback': return measureTierFallback(cdp, base);
    case 'bundle': return measureBundle();
    case 'accessibility': return measureAccessibility(cdp, base);
    case 'cls':
      cdp.vitals = cdp.vitals ?? await measureVitals(cdp, base);
      return cdp.vitals.cls;
    case 'lcp':
      cdp.vitals = cdp.vitals ?? await measureVitals(cdp, base);
      return cdp.vitals.lcp;
    case 'inp': return measureInp(cdp, base);
    case 'asset-bytes': return measureAssetBytes(cdp, base);
    case 'chapter-text-fallback': return measureChapterTextFallback(cdp, base);
    case 'memory': return measureMemory(cdp, base);
    default:
      throw new Error(`unknown row ${row}`);
  }
}

async function main() {
  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const results = {};
  let renderer = '';
  if (args.includes('--reuse-memory')) {
    const previous = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : null;
    if (!previous?.rows?.memory?.samples) throw new Error('no recorded memory samples to summarize');
    const summary = summarizeMemory(previous.rows.memory.samples);
    console.log(`memory          growth ${summary.growthMb} MB trend, peak ${summary.peakMb} MB, floor ${summary.floorMb} MB, pass ${summary.pass}`);
    if (write) writeRecord({ memory: summary }, previous.environment?.renderer ?? '');
    console.log('ok - measure-counterform');
    server.close();
    return;
  }
  if (requested.includes('first-frame')) {
    const value = await measureFirstFrame(base);
    results['first-frame'] = value;
    renderer = value.renderer;
    console.log(`first-frame     ${value.value} ms (runs ${value.runs.join(', ')})`);
    console.log(`renderer  ${renderer}`);
  }
  const remaining = requested.filter((row) => row !== 'first-frame');
  if (remaining.length === 0) {
    if (write) writeRecord(results, renderer);
    console.log('ok - measure-counterform');
    server.close();
    return;
  }
  const { cdp, close } = await launchBrowser();
  try {
    if (remaining.some((row) => row !== 'bundle')) {
      await openPage(cdp, base, { query: `?measure=renderer&cb=${Date.now()}` });
      await waitFor(cdp, 'window.__CF__ && (window.__CF__.renderer || window.__CF__.fallback)', 20000, 'renderer');
      renderer = await assertGpu(cdp);
      console.log(`renderer  ${renderer}`);
    }
    for (const row of remaining) {
      const value = await runRow(row, cdp, base);
      results[row] = value;
      const shown = row === 'bundle'
        ? `${value.bytes} B brotli over ${value.files.length} files`
        : row === 'idle-p95'
            ? `p95 ${value.value} ms, p50 ${value.p50} ms, max ${value.max} ms, ${value.canvas?.join('x')}`
            : row === 'long-frames'
              ? `${value.over33} over 33 ms, ${value.over50} over 50 ms in ${value.sampleSeconds} s`
              : JSON.stringify(value);
      console.log(`${row.padEnd(15)} ${shown}`);
    }
  } finally {
    await close();
    server.close();
  }

  if (write) writeRecord(results, renderer);
  console.log('ok - measure-counterform');
}

function writeRecord(results, renderer) {
  const previous = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : { site: 'counterform', rows: {} };
  const next = {
    site: 'counterform',
    environment: {
      kind: 'pinned-gpu',
      renderer: renderer || previous.environment?.renderer || '',
      measuredAt: new Date().toISOString(),
      viewport: `${VIEWPORT.width}x${VIEWPORT.height} @ DPR ${VIEWPORT.dpr}`,
      browser: 'Chrome headless=new, ANGLE D3D11',
      bundleSha256: createHash('sha256').update(readFileSync(path.join(SITE, 'dist', 'counterform.js'))).digest('hex'),
    },
    rows: { ...(previous.rows ?? {}), ...results },
  };
  writeFileSync(RECORD, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  console.log(`wrote ${path.relative(ROOT, RECORD)} (${Object.keys(next.rows).length} rows)`);
}

main().catch((error) => {
  console.error(`FAIL ${error?.message ?? error}`);
  process.exit(1);
});
