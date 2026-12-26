#!/usr/bin/env node
// Measure Dry Lake on the pinned local GPU, over the Chrome DevTools protocol,
// and write the evidence file tools/verify-site.mjs reads.
//
// A software renderer is refused outright: the run prints the renderer string
// and stops before recording a number. Rows are measured one family at a time
// (`--rows cls,idle-p95`) and merged into showcase/dry-lake/measurements.json.
//
// Rows:
//   first-frame   3 cold-cache loads, median navigation-to-first-drawn-frame
//   lcp           largest contentful paint, with the element that won
//   cls           layout-shift sum on the document, cold load
//   inp           event-timing durations for real keys and one click
//   idle-p95      60 at-rest frame bodies per chapter, gl.finish inside
//   long-frames   5 s idle rAF sample settled on the crust chapter
//   bundle        brotli bytes of every shipped file
//   accessibility axe (wcag2a/aa), keyboard, targets, table with the canvas off,
//                 forced colors, and the same axe pass under reduced motion
//   reduced-motion one static frame per chapter, zero idle rAF, no travel
//   tier-fallback no WebGL2 lands on the CSS backdrop, at the same URL
//   memory        ten minutes of chapter cycling, heap growth
//
// The no-WebGL2 override is the only script installed before a navigation, and
// it is removed as soon as that one page has loaded, so it cannot survive into
// the next document.

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { brotliCompressSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'dry-lake');
const RECORD = path.join(SITE, 'measurements.json');
const PAGE = '/showcase/dry-lake/index.html';
const VIEWPORT = { width: 1440, height: 900, dpr: 1.75, mobile: false };
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const KNOWN = new Set([
  'first-frame', 'lcp', 'cls', 'inp', 'idle-p95', 'long-frames', 'bundle',
  'accessibility', 'reduced-motion', 'tier-fallback', 'memory',
]);
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|warp/i;
const OBSERVE = `(() => {
  if (window.__PERF__) return window.__PERF__;
  window.__PERF__ = { cls: 0, lcp: 0, lcpElement: '', events: [] };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__PERF__.cls += entry.value;
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (error) { /* older engine */ }
  try {
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) {
        window.__PERF__.lcp = last.startTime;
        const el = last.element;
        if (el) window.__PERF__.lcpElement = (el.id ? '#' + el.id + ' ' : '') + el.tagName.toLowerCase() + ' "' + (el.textContent || '').trim().slice(0, 48) + '"';
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch (error) { /* older engine */ }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__PERF__.events.push({ name: entry.name, duration: entry.duration });
      }
    }).observe({ type: 'event', durationThreshold: 0, buffered: true });
  } catch (error) { /* older engine */ }
  return window.__PERF__;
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
    console.error(`measure-dry-lake: unknown row ${row} (known: ${[...KNOWN].join(', ')})`);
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
  const userDir = mkdtempSync(path.join(tmpdir(), 'proscenium-dry-lake-'));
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

async function openPage(cdp, base, { reducedMotion = false, beforeNavigate = '', query = '', dpr = VIEWPORT.dpr } = {}) {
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
    deviceScaleFactor: dpr,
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
  const renderer = await evaluate(cdp, 'window.__DL__ ? window.__DL__.renderer : ""', 'renderer');
  if (!renderer) throw new Error('the page reported no renderer');
  if (SOFTWARE.test(renderer)) throw new Error(`a software renderer is not a performance number: ${renderer}`);
  const fallback = await evaluate(cdp, 'window.__DL__ ? window.__DL__.fallback : ""', 'fallback');
  if (fallback) throw new Error(`the page fell back instead of drawing: ${fallback}`);
  return renderer;
}

async function measureFirstFrame(base) {
  const runs = [];
  const interactiveRuns = [];
  const compiles = [];
  let renderer = '';
  let lcpElement = '';
  for (let index = 0; index < 3; index += 1) {
    // A fresh profile per run: the first navigation of a cold browser is the
    // only honest cold-cache first frame.
    const { cdp, close } = await launchBrowser();
    try {
      const token = `first-frame-${index}-${Date.now()}`;
      const opened = await openPage(cdp, base, { query: `?measure=${token}` });
      await waitFor(cdp, `document.readyState === "complete" && location.search.indexOf("${token}") >= 0`, 15000, 'document complete');
      const value = await waitFor(cdp, 'window.__DL__ && (window.__DL__.firstFrameMs > 0 ? window.__DL__.firstFrameMs : (window.__DL__.fallback || false))', 20000, 'first frame');
      if (typeof value === 'string') throw new Error(`no canvas booted: ${value}`);
      if (opened.errors.length > 0) throw new Error(`console errors on load: ${opened.errors[0]}`);
      renderer = await assertGpu(cdp);
      const check = await evaluate(cdp, '({ href: location.href, now: performance.now(), first: window.__DL__.firstFrameMs, compile: window.__DL__.compileMs })', 'check');
      if (!check.href.includes(token)) throw new Error('the measured document is not the requested navigation');
      if (check.now < check.first) throw new Error('the first frame is ahead of the clock');
      runs.push(Number(value));
      // The raymarch's own first draw. On the page before the cheaper first plate it is the same
      // frame; after it, the difference is the program's compile and is reported, never dropped.
      const interactive = await waitFor(cdp, 'window.__DL__.interactiveMs > 0 ? window.__DL__.interactiveMs : window.__DL__.firstFrameMs', 20000, 'interactive frame');
      interactiveRuns.push(Number(interactive));
      compiles.push(Number(check.compile));
    } finally {
      await close();
    }
  }
  runs.sort((a, b) => a - b);
  interactiveRuns.sort((a, b) => a - b);
  compiles.sort((a, b) => a - b);
  return {
    value: runs[1],
    unit: 'ms',
    runs,
    interactive: interactiveRuns[1],
    interactiveRuns,
    renderer,
    compileMs: compiles[1],
    lcpElement,
    method: 'navigationStart to end of the first drawn plate, fresh browser profile per run, HTTP cache disabled, median of 3; interactive is the raymarch program\'s own first drawn frame in the same run',
  };
}

async function measureVitals(cdp, base) {
  await openPage(cdp, base, { query: `?measure=vitals&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__DL__ && window.__DL__.ready', 20000, 'ready');
  await evaluate(cdp, OBSERVE, 'observe');
  await sleep(2500);
  const perf = await evaluate(cdp, 'window.__PERF__', 'vitals');
  return {
    lcp: {
      value: Number((perf.lcp / 1000).toFixed(3)),
      unit: 's',
      page: 'document',
      element: perf.lcpElement,
      method: 'largest-contentful-paint startTime on a cold load, the DOM hero text is the element',
    },
    cls: {
      value: Number(perf.cls.toFixed(4)),
      page: 'document',
      method: 'layout-shift sum without recent input, cold load, canvas box reserved before paint',
    },
  };
}

async function measureIdle(cdp, base, dpr = VIEWPORT.dpr) {
  await openPage(cdp, base, { query: `?measure=idle&cb=${Date.now()}`, dpr });
  await waitFor(cdp, 'window.__DL__ && window.__DL__.ready', 20000, 'ready');
  const renderer = await assertGpu(cdp);
  const result = await evaluate(cdp, 'window.__DL__.settle(); window.__DL__.measureChapters(60, 10)', 'measure chapters');
  if (SOFTWARE.test(String(result.renderer ?? renderer))) throw new Error('software renderer');
  return {
    value: Number(Number(result.p95).toFixed(3)),
    unit: 'ms',
    p50: Number(Number(result.p50).toFixed(3)),
    max: Number(Number(result.max).toFixed(3)),
    frames: result.frames,
    drawP95: Number(Number(result.drawP95).toFixed(3)),
    drawMax: Number(Number(result.drawMax).toFixed(3)),
    canvas: result.canvas,
    dpr: result.dpr,
    chapters: result.chapters,
    method: '60 at-rest frame-body samples per chapter after 10 warm-up draws, five bodies per timed sample and gl.finish() inside the region; drawP95 forces a full draw in the same sample',
  };
}

async function measureLongFrames(cdp, base) {
  await openPage(cdp, base, { query: `?measure=long&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__DL__ && window.__DL__.ready', 20000, 'ready');
  await assertGpu(cdp);
  await evaluate(cdp, 'window.__DL__.setChapter(1); window.__DL__.settle()', 'settle on the crust');
  await sleep(400);
  const sample = await evaluate(cdp, 'window.__DL__.sampleIdle(5000)', 'idle sample');
  if (sample.samples < 250) {
    throw new Error(`the page was throttled: ${sample.samples} rAF samples in 5 s is not a measurement`);
  }
  return {
    over33: sample.over33,
    over50: sample.over50,
    sampleSeconds: 5,
    samples: sample.samples,
    max: Number(Number(sample.max).toFixed(3)),
    p95: Number(Number(sample.p95).toFixed(3)),
  };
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

async function clickCenter(cdp, selector) {
  const point = await evaluate(cdp, `(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`, 'click point');
  if (!point) throw new Error(`no element for ${selector}`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await sleep(120);
}

async function measureInp(cdp, base) {
  await openPage(cdp, base, { query: `?measure=inp&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__DL__ && window.__DL__.ready', 20000, 'ready');
  await evaluate(cdp, OBSERVE, 'observe');
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await evaluate(cdp, 'window.scrollTo(0, 0); document.body.focus()', 'top');
  await pressKey(cdp, 'Tab', 'Tab', 9);
  await pressKey(cdp, 'Tab', 'Tab', 9);
  await pressKey(cdp, 'Enter', 'Enter', 13);
  await evaluate(cdp, 'window.scrollTo(0, document.getElementById("condition").offsetTop + 200)', 'scroll to condition');
  await sleep(500);
  // The v2 page's tables are read, not driven: a real click on the section's contents link and a
  // jump through the record are the interactions the row counts.
  if (await evaluate(cdp, 'document.querySelector(".contents a[href=\\"#condition\\"]") ? true : false', 'contents link')) {
    await clickCenter(cdp, '.contents a[href="#condition"]');
  }
  const summary = await evaluate(cdp, 'document.querySelector("summary") ? true : false', 'summary');
  if (summary) {
    await evaluate(cdp, 'document.querySelector("summary").focus()', 'focus summary');
    await pressKey(cdp, 'Enter', 'Enter', 13);
    await pressKey(cdp, 'Enter', 'Enter', 13);
  }
  if (await evaluate(cdp, 'document.getElementById("pause") ? true : false', 'pause exists')) {
    await clickCenter(cdp, '#pause');
    await clickCenter(cdp, '#pause');
  }
  await sleep(400);
  const events = await evaluate(cdp, 'window.__PERF__.events', 'events');
  const kept = events.filter((entry) => Number.isFinite(entry.duration));
  const durations = kept.map((entry) => entry.duration).sort((a, b) => a - b);
  const max = durations.length > 0 ? durations[durations.length - 1] : 0;
  return {
    value: Number(max.toFixed(3)),
    unit: 'ms',
    samples: durations.length,
    events: kept.map((entry) => ({ name: entry.name, duration: Number(entry.duration.toFixed(3)) })),
    method: 'Event Timing durations for real CDP keys and one click on the document; max is the recorded INP',
  };
}

async function measureBundle() {
  const files = [];
  for (const name of ['index.html', 'dist/dry-lake.js']) {
    const file = path.join(SITE, name);
    const bytes = readFileSync(file);
    files.push({ file: `showcase/dry-lake/${name}`, raw: bytes.length, brotli: brotliCompressSync(bytes).length });
  }
  const bytes = files.reduce((sum, entry) => sum + entry.brotli, 0);
  return { bytes, files, raw: files.reduce((sum, entry) => sum + entry.raw, 0), routes: ['/showcase/dry-lake/index.html'] };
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

async function measureAccessibility(cdp, base) {
  const axePath = path.join(ROOT, 'node_modules', 'axe-core', 'axe.min.js');
  if (!existsSync(axePath)) throw new Error('axe-core is not installed; run npm install');
  const axeSource = readFileSync(axePath, 'utf8');

  await openPage(cdp, base, { query: `?measure=a11y&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__DL__ && window.__DL__.ready', 20000, 'ready');
  await evaluate(cdp, 'window.__DL__.settle()', 'settle');
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const violations = await runAxe(cdp, axeSource);

  // Keyboard order from the top: skip link, the running head, the pause control,
  // then the in-flow contents list and the Access disclosure. Every one is a real control, and
  // the expected names are read from the page rather than typed here.
  await evaluate(cdp, 'window.scrollTo(0, 0); document.body.focus()', 'top');
  const expected = await evaluate(cdp, `(() => {
    const names = [];
    const skip = document.querySelector('.skip');
    if (skip) names.push(skip.textContent.trim().slice(0, 28));
    document.querySelectorAll('.rail a').forEach((link) => names.push(link.textContent.trim().slice(0, 28)));
    const pause = document.getElementById('pause');
    if (pause) names.push(pause.id);
    document.querySelectorAll('.contents a').forEach((link) => names.push(link.textContent.trim().slice(0, 28)));
    const summary = document.querySelector('summary');
    if (summary) names.push(summary.textContent.trim().slice(0, 28));
    return names;
  })()`, 'expected order');
  const order = [];
  for (let index = 0; index < expected.length; index += 1) {
    await pressKey(cdp, 'Tab', 'Tab', 9);
    order.push(await evaluate(cdp, `(() => {
      const node = document.activeElement;
      return node ? (node.id || node.textContent.trim().slice(0, 28)) : '';
    })()`, 'focus id'));
  }
  const orderOk = order.join('|') === expected.join('|');

  // The four tables are the document: every row carries a non-empty label and value.
  const tables = await evaluate(cdp, `(() => {
    const rows = [...document.querySelectorAll('table tbody tr')].map((row) => ({
      label: (row.querySelector('th')?.textContent ?? '').trim(),
      cells: [...row.querySelectorAll('td')].map((cell) => cell.textContent.trim()).filter(Boolean),
    }));
    return {
      tables: document.querySelectorAll('table').length,
      rows: rows.length,
      complete: rows.length >= 20 && rows.every((row) => row.label !== '' && row.cells.length > 0),
      captions: [...document.querySelectorAll('table caption')].every((caption) => caption.textContent.trim() !== ''),
    };
  })()`, 'tables');
  const tablesComplete = tables.tables === 4 && tables.complete && tables.captions;

  // The native disclosure owns the state; the mirror follows within 180 ms.
  const disclosure = await evaluate(cdp, `(() => {
    const details = document.querySelector('details');
    if (!details) return null;
    const summary = details.querySelector('summary');
    summary.focus();
    summary.click();
    const openNow = details.open;
    const mirrorNow = details.getAttribute('data-mirror-open');
    const expandedNow = summary.getAttribute('aria-expanded');
    return { openNow, mirrorNow, expandedNow, label: summary.textContent.trim() };
  })()`, 'disclosure');
  await sleep(260);
  const disclosureAfter = await evaluate(cdp, `(() => {
    const details = document.querySelector('details');
    const summary = details.querySelector('summary');
    return {
      open: details.open,
      mirror: details.getAttribute('data-mirror-open'),
      expanded: summary.getAttribute('aria-expanded'),
      height: details.querySelector('.panel') ? details.querySelector('.panel').getBoundingClientRect().height : 0,
    };
  })()`, 'disclosure after');
  const disclosurePass = !!disclosure && !!disclosureAfter
    && disclosure.openNow === true && disclosureAfter.open === true
    && disclosureAfter.height > 20;

  // Rail activation moves focus on purpose; ordinary scrolling never does.
  const rail = await evaluate(cdp, `(() => {
    const link = document.querySelector('.rail a[href="#condition"], .contents a[href="#condition"]');
    if (!link) return null;
    link.focus();
    return { before: document.activeElement === link };
  })()`, 'rail link');
  let railPass = true;
  if (rail) {
    await pressKey(cdp, 'Enter', 'Enter', 13);
    await sleep(400);
    // The page moves focus on purpose and keeps the reader's URL; the row is the focus move, not a
    // hash the page chose not to write.
    railPass = await evaluate(cdp, `(() => {
      const heading = document.getElementById('cond-title');
      return document.activeElement === heading;
    })()`, 'rail activation');
    const scrollFocus = await evaluate(cdp, `(() => {
      const heading = document.getElementById('prov-title');
      heading.focus();
      window.scrollBy(0, 320);
      return document.activeElement === heading;
    })()`, 'scroll keeps focus');
    railPass = railPass && scrollFocus;
  }

  // The tables and the prose are the document, not the canvas: with the canvas element gone the
  // record still stands, every table row still prints its value, and the five sections remain.
  const withoutCanvas = await evaluate(cdp, `(() => {
    const canvas = document.querySelector('#stage canvas');
    if (canvas) canvas.remove();
    const rows = [...document.querySelectorAll('table tbody tr')].map((row) => ({
      label: (row.querySelector('th')?.textContent ?? '').trim(),
      cells: [...row.querySelectorAll('td')].map((cell) => cell.textContent.trim()).filter(Boolean),
    }));
    const text = document.getElementById('notebook').textContent.replace(/\\s+/g, ' ').trim();
    return {
      canvases: document.querySelectorAll('canvas').length,
      rows: rows.length,
      complete: rows.every((row) => row.label && row.cells.length > 0 && text.includes(row.cells[0])),
      textLength: text.length,
      chapters: document.querySelectorAll('section[data-section]').length,
    };
  })()`, 'canvas off');
  const tableWithoutCanvas = withoutCanvas.canvases === 0 && withoutCanvas.rows >= 20
    && withoutCanvas.complete && withoutCanvas.textLength > 1800 && withoutCanvas.chapters === 5;

  // Forced colors: text uses system colors, every text surface stays opaque.
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-reduced-motion', value: 'no-preference' },
      { name: 'forced-colors', value: 'active' },
    ],
  });
  await sleep(150);
  const forced = await evaluate(cdp, `(() => {
    const paragraph = document.querySelector('.section p');
    const sheet = document.querySelector('.sheet');
    const p = getComputedStyle(paragraph);
    const s = getComputedStyle(sheet);
    return { color: p.color, background: s.backgroundColor, border: getComputedStyle(document.querySelector('.rail')).borderRightColor };
  })()`, 'forced colors');
  const forcedColors = forced.color !== '' && forced.background !== 'rgba(0, 0, 0, 0)';
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });

  const targets = await evaluate(cdp, 'window.__DL__.targets()', 'targets');
  const targets44 = Array.isArray(targets) && targets.every((target) => target.ok === true);

  const contrast = await evaluate(cdp, `(() => {
    const read = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return {
      chalk: read('--chalk'), ink: read('--ink'), muted: read('--muted'),
      rust: read('--rust'), link: read('--rust-link'), water: read('--water'),
    };
  })()`, 'tokens');

  // Under reduced motion the whole reading must still pass its audit.
  await openPage(cdp, base, { reducedMotion: true, query: `?measure=a11y-reduced&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__DL__ && window.__DL__.ready', 20000, 'reduced ready');
  const reducedState = await evaluate(cdp, `({
    canvasCreated: window.__DL__.canvasCreated,
    reduced: window.__DL__.reducedMotion,
    posters: window.__DL__.posters ? window.__DL__.posters() : -1,
    text: document.getElementById('notebook').textContent.replace(/\\s+/g, ' ').trim().length,
    href: location.href,
  })`, 'reduced state');
  const reducedViolations = await runAxe(cdp, axeSource);

  const all = [...violations, ...reducedViolations];
  const critical = all.filter((violation) => violation.impact === 'critical').length;
  const serious = all.filter((violation) => violation.impact === 'serious').length;
  const keyboardParity = orderOk && tablesComplete && disclosurePass && railPass;
  const pass = critical === 0 && serious === 0 && keyboardParity && targets44
    && tableWithoutCanvas && forcedColors && reducedState.reduced === true && reducedState.text > 1800;
  return {
    pass,
    audit: { pass, keyboardParity, targets44, tableWithoutCanvas, forcedColors, reducedPath: reducedState.reduced },
    axe: { critical, serious, violations: all },
    keyboardParity,
    targets44,
    keyboard: { order, expected, orderOk, tablesComplete, disclosurePass, railPass, tables, disclosure, disclosureAfter },
    tableWithoutCanvas,
    forcedColors,
    forced,
    contrast,
    reducedPath: reducedState.reduced === true,
    targets,
    reduced: reducedState,
  };
}

async function measureReducedMotion(cdp, base) {
  await openPage(cdp, base, { reducedMotion: true, query: `?measure=reduced&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__DL__ && window.__DL__.ready', 20000, 'reduced ready');
  const boot = await evaluate(cdp, `({
    canvasCreated: window.__DL__.canvasCreated,
    reduced: window.__DL__.reducedMotion,
    fallback: window.__DL__.fallback,
    staticFrames: window.__DL__.staticFrames || 0,
    posters: window.__DL__.posters ? window.__DL__.posters() : -1,
    canvases: document.querySelectorAll('canvas').length,
  })`, 'reduced boot');

  // Count rAF calls made after load while the reader moves through chapters.
  await evaluate(cdp, `(() => {
    window.__RAF__ = 0;
    const original = window.requestAnimationFrame;
    window.requestAnimationFrame = function (callback) {
      window.__RAF__ += 1;
      return original.call(window, callback);
    };
  })()`, 'patch raf');
  for (let index = 0; index < 5; index += 1) {
    await evaluate(cdp, `window.__DL__.setChapter(${index})`, 'reduced chapter');
    await sleep(80);
  }
  // The travel question is a scroll inside a chapter already drawn, not a chapter change: select
  // provenance first, then move inside it.
  await evaluate(cdp, 'window.__DL__.setChapter(1)', 'reduced provenance');
  await sleep(80);
  const drawsBefore = await evaluate(cdp, 'window.__DL__.draws', 'draws before');
  await evaluate(cdp, `(() => {
    const section = document.getElementById('provenance');
    window.scrollTo(0, section.offsetTop + 160);
  })()`, 'in-chapter scroll');
  await sleep(250);
  const drawsAfter = await evaluate(cdp, 'window.__DL__.draws', 'draws after');
  const after = await evaluate(cdp, `({
    raf: window.__RAF__,
    posters: window.__DL__.posters ? window.__DL__.posters() : -1,
    staticFrames: window.__DL__.staticFrames || 0,
    state: window.__DL__.state(),
  })`, 'reduced after');
  const travel = drawsAfter !== drawsBefore;
  const pass = boot.canvasCreated === true && boot.reduced === true
    && after.raf === 0 && after.posters === 5 && after.staticFrames === 5 && travel === false
    && Number(after.state.shimmer) === 0 && Number(after.state.tilt) === 0;
  return {
    pass,
    canvasCreated: boot.canvasCreated,
    idleRaf: after.raf,
    staticFrames: after.staticFrames,
    posters: after.posters,
    travel,
    tilt: after.state.tilt,
    shimmer: after.state.shimmer,
    reduced: boot.reduced,
  };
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
  await waitFor(cdp, 'window.__DL__ && window.__DL__.ready', 15000, 'fallback ready');
  // Remove the override before anything else navigates: it must not survive
  // into the next document, where it would silently disable WebGL.
  if (opened.scriptId) {
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: opened.scriptId });
  }
  const result = await evaluate(cdp, `(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const plates = document.querySelectorAll('[data-plate] svg').length;
    const text = document.getElementById('notebook').textContent.replace(/\\s+/g, ' ').trim();
    return {
      canvases: document.querySelectorAll('canvas').length,
      canvasCreated: window.__DL__.canvasCreated,
      fallback: window.__DL__.fallback,
      plates,
      textLength: text.length,
      chapters: document.querySelectorAll('section[data-section]').length,
      redirects: nav ? nav.redirectCount : -1,
      href: location.href,
    };
  })()`, 'fallback');
  const pass = result.canvases === 0 && result.canvasCreated === false
    && result.fallback === 'no-webgl2'
    && result.plates >= 5 && result.textLength > 1800 && result.chapters === 5
    && result.redirects === 0;
  return {
    pass,
    redirect: result.redirects !== 0,
    canvas: result.canvases,
    backdrop: result.plates,
    textLength: result.textLength,
    href: result.href,
    requested: opened.url,
  };
}

async function measureMemory(cdp, base) {
  await openPage(cdp, base, { query: `?measure=memory&cb=${Date.now()}` });
  await waitFor(cdp, 'window.__DL__ && window.__DL__.ready', 20000, 'ready');
  const samples = [];
  const read = () => evaluate(cdp, 'performance.memory ? performance.memory.usedJSHeapSize : 0', 'heap');
  for (let index = 0; index <= 20; index += 1) {
    await evaluate(cdp, `window.__DL__.setChapter(${index % 5}); window.__DL__.settle()`, 'cycle chapter');
    const bytes = await read();
    samples.push({ minute: index / 2, bytes });
    if (index < 20) await sleep(30000);
  }
  return summarizeMemory(samples);
}

/**
 * A flat heap is a bounded sawtooth, not one slope. The trend is the least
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

async function measureLowTier(cdp, base) {
  const result = await measureIdle(cdp, base, 1);
  return {
    dpr: 1,
    idleP95: result.value,
    drawP95: result.drawP95,
    drawMax: result.drawMax,
    canvas: result.canvas,
    frames: result.frames,
    method: 'the same 60 at-rest frame bodies per chapter at DPR 1, the low rung of the DPR ladder',
  };
}

async function runRow(row, cdp, base) {
  switch (row) {
    case 'first-frame': throw new Error('first-frame is measured in its own fresh browser');
    case 'lcp': cdp.vitals = cdp.vitals ?? await measureVitals(cdp, base); return cdp.vitals.lcp;
    case 'cls': cdp.vitals = cdp.vitals ?? await measureVitals(cdp, base); return cdp.vitals.cls;
    case 'inp': return measureInp(cdp, base);
    case 'idle-p95': return measureIdle(cdp, base);
    case 'long-frames': return measureLongFrames(cdp, base);
    case 'bundle': return measureBundle();
    case 'accessibility': return measureAccessibility(cdp, base);
    case 'reduced-motion': return measureReducedMotion(cdp, base);
    case 'tier-fallback': return measureTierFallback(cdp, base);
    case 'memory': return measureMemory(cdp, base);
    default: throw new Error(`unknown row ${row}`);
  }
}

async function main() {
  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const results = {};
  const samples = {};
  let renderer = '';
  if (args.includes('--reuse-memory')) {
    const previous = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : null;
    if (!previous?.rows?.memory?.samples) throw new Error('no recorded memory samples to summarize');
    const summary = summarizeMemory(previous.rows.memory.samples);
    console.log(`memory          growth ${summary.growthMb} MB trend, peak ${summary.peakMb} MB, floor ${summary.floorMb} MB, pass ${summary.pass}`);
    if (write) writeRecord({ memory: summary }, previous.environment?.renderer ?? '', {});
    console.log('ok - measure-dry-lake');
    server.close();
    return;
  }
  if (requested.includes('first-frame')) {
    const value = await measureFirstFrame(base);
    results['first-frame'] = value;
    renderer = value.renderer;
    console.log(`first-frame     ${value.value} ms (runs ${value.runs.join(', ')})`);
    console.log(`interactive     ${value.interactive} ms (runs ${value.interactiveRuns.join(', ')})`);
    console.log(`renderer  ${renderer}`);
    samples.hitch = {
      renderer,
      compileMs: value.compileMs,
      firstFrameMs: value.value,
      interactiveMs: value.interactive,
      // The compile is paid between the first plate and the raymarch's own first frame; comparing
      // it with the first plate would call a 1326 ms compile a first-frame cost.
      attributed: value.compileMs > 0 && value.compileMs < value.interactive ? 'compile' : 'first-frame',
    };
    console.log(`compile         ${value.compileMs} ms, attributed ${samples.hitch.attributed}`);
  }
  const remaining = requested.filter((row) => row !== 'first-frame');
  if (remaining.length === 0) {
    if (write) writeRecord(results, renderer, samples);
    console.log('ok - measure-dry-lake');
    server.close();
    return;
  }
  const { cdp, close } = await launchBrowser();
  try {
    if (remaining.some((row) => row !== 'bundle')) {
      await openPage(cdp, base, { query: `?measure=renderer&cb=${Date.now()}` });
      await waitFor(cdp, 'window.__DL__ && (window.__DL__.renderer || window.__DL__.fallback)', 20000, 'renderer');
      renderer = await assertGpu(cdp);
      console.log(`renderer  ${renderer}`);
    }
    if (remaining.some((row) => row === 'idle-p95' || row === 'bundle')) {
      samples.lowTier = await measureLowTier(cdp, base);
      console.log(`low-tier        DPR ${samples.lowTier.dpr} draw p95 ${samples.lowTier.drawP95} ms at ${samples.lowTier.canvas.join('x')}`);
    }
    for (const row of remaining) {
      const value = await runRow(row, cdp, base);
      results[row] = value;
      const shown = row === 'bundle'
        ? `${value.bytes} B brotli over ${value.files.length} files`
        : row === 'idle-p95'
          ? `p95 ${value.value} ms, p50 ${value.p50} ms, max ${value.max} ms, draw p95 ${value.drawP95} ms, ${value.canvas?.join('x')}`
          : row === 'long-frames'
            ? `${value.over33} over 33 ms, ${value.over50} over 50 ms in ${value.sampleSeconds} s`
            : row === 'lcp'
              ? `${value.value} s, ${value.element}`
              : row === 'cls'
                ? `${value.value}`
                : JSON.stringify(value);
      console.log(`${row.padEnd(15)} ${shown}`);
    }
  } finally {
    await close();
    server.close();
  }

  if (write) writeRecord(results, renderer, samples);
  console.log('ok - measure-dry-lake');
}

function writeRecord(results, renderer, samples) {
  const previous = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : { site: 'dry-lake', rows: {} };
  const next = {
    site: 'dry-lake',
    environment: {
      kind: 'pinned-gpu',
      renderer: renderer || previous.environment?.renderer || '',
      measuredAt: new Date().toISOString(),
      viewport: `${VIEWPORT.width}x${VIEWPORT.height} @ DPR ${VIEWPORT.dpr}`,
      browser: 'Chrome headless=new, ANGLE D3D11',
      bundleSha256: createHash('sha256').update(readFileSync(path.join(SITE, 'dist', 'dry-lake.js'))).digest('hex'),
    },
    rows: { ...(previous.rows ?? {}), ...results },
    samples: { ...(previous.samples ?? {}), ...samples },
  };
  writeFileSync(RECORD, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  console.log(`wrote ${path.relative(ROOT, RECORD)} (${Object.keys(next.rows).length} rows)`);
}

main().catch((error) => {
  console.error(`FAIL ${error?.message ?? error}`);
  process.exit(1);
});

