#!/usr/bin/env node
// Measure the two scroll rows of docs/site-parity.md in real Chrome.
//
// `--site showcase` reads `stage-pinned`: the pinned stage's top across a sweep of scroll
// offsets, and the page's own timeline progress at each. `--site counterform` reads
// `wheel-step`: the chapter a burst, a notch, a flick, a direction change and a held repeat
// produce, all delivered through CDP Input.dispatchMouseEvent with type mouseWheel.
//
// A software renderer is refused outright: the probe prints the renderer string beside every
// number, and a run on SwiftShader, llvmpipe or WARP is not a measurement of anything. The row
// is written into the site's measurements.json only when it passes, so the record the checker
// reads is evidence from a real-GPU run and never a claim this tool makes about itself.
//
// usage
//   node tools/measure-scroll.mjs --site showcase [--check]
//   node tools/measure-scroll.mjs --site counterform [--check]

import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const VIEWPORT = { width: 1440, height: 900, dpr: 1.75 };
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|warp/i;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
};

export const PAGES = {
  showcase: { page: '/showcase/index.html', row: 'stage-pinned', record: 'showcase/measurements.json' },
  counterform: { page: '/showcase/counterform/index.html', row: 'wheel-step', record: 'showcase/counterform/measurements.json' },
};

// The recorded shape of one trackpad flick from
// reports\2026-12-25-proscenium-research-16-scroll-wheel-input.md: 31 wheel events of 6 to 20 px,
// about 16 ms apart, 400 px in total. Rebuilt deterministically so the row is repeatable.
export const FLICK = Object.freeze((() => {
  const shape = [6, 20, 10, 16, 8, 18, 12, 14];
  const count = 31;
  const total = 400;
  const raw = Array.from({ length: count }, (_, index) => shape[index % shape.length]);
  const sum = raw.reduce((left, right) => left + right, 0);
  const scaled = raw.map((value) => Math.round((value * total) / sum));
  let drift = total - scaled.reduce((left, right) => left + right, 0);
  for (let index = 0; drift !== 0; index = (index + 1) % count) {
    const step = drift > 0 ? 1 : -1;
    scaled[index] += step;
    drift -= step;
  }
  return scaled;
})());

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
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return '';
}

function startServer() {
  const server = createServer((request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const file = path.resolve(ROOT, relative);
      if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
        response.writeHead(403);
        response.end('forbidden');
        return;
      }
      response.writeHead(200, {
        'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      response.end(readFileSync(file));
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
        }, 30000);
        pending.set(id, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    close() { try { ws.close(); } catch { /* closed */ } },
  };
}

async function launchBrowser() {
  const chrome = findChrome();
  if (chrome === '') throw new Error('no Chrome found; set CHROME_PATH');
  const userDir = mkdtempSync(path.join(tmpdir(), 'proscenium-scroll-'));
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
    '--mute-audio',
    '--ignore-gpu-blocklist',
    '--enable-gpu',
    '--use-angle=d3d11',
    '--use-gl=angle',
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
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
    await sleep(50);
  }
  throw new Error(`timeout waiting for ${label}`);
}

async function open(cdp, base, page, query = '') {
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    deviceScaleFactor: VIEWPORT.dpr,
    mobile: false,
    screenWidth: VIEWPORT.width,
    screenHeight: VIEWPORT.height,
  });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });
  await cdp.send('Page.navigate', { url: `${base}${page}${query}` });
}

/** The unmasked WebGL2 renderer, read from the page's own context factory, or refused. */
async function assertGpu(cdp, expression) {
  const renderer = await evaluate(cdp, expression, 'renderer');
  if (!renderer) throw new Error('the page reported no renderer');
  if (SOFTWARE.test(String(renderer))) {
    throw new Error(`a software renderer is never a measurement: ${renderer}`);
  }
  return String(renderer);
}

// ---- showcase: stage-pinned -------------------------------------------------------------

export async function probeShowcase(cdp, base) {
  await open(cdp, base, PAGES.showcase.page, `?measure=scroll&cb=${Date.now()}`);
  await waitFor(cdp, 'document.readyState === "complete"', 15000, 'showcase ready');
  await waitFor(cdp, '!!(window.__PROSCENIUM_SHOWCASE__ && window.__PROSCENIUM_STATS__)', 20000, 'showcase api');
  await waitFor(cdp, 'window.__PROSCENIUM_STATS__.framesRendered >= 2', 20000, 'showcase frames');
  const renderer = await assertGpu(cdp, `(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return '';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  })()`);

  const geometry = await evaluate(cdp, `(() => {
    const track = document.querySelector('[data-stage-track]');
    const shell = document.querySelector('[data-stage-shell]');
    if (!track || !shell) {
      return { missing: track ? 'data-stage-shell' : 'data-stage-track' };
    }
    const top = track.getBoundingClientRect().top + window.scrollY;
    return {
      start: top,
      length: track.getBoundingClientRect().height - shell.getBoundingClientRect().height,
      trackHeight: track.getBoundingClientRect().height,
      shellHeight: shell.getBoundingClientRect().height,
      docRange: document.documentElement.scrollHeight - window.innerHeight,
    };
  })()`, 'showcase geometry');
  if (geometry.missing) throw new Error(`showcase/index.html has no ${geometry.missing}`);

  const length = Math.floor(geometry.length);
  const offsets = Array.from(new Set([
    0,
    24,
    120,
    240,
    400,
    Math.round(length * 0.5),
    Math.round(length * 0.85),
    length,
  ].map((value) => Math.max(0, Math.min(length, Math.round(value)))))).sort((left, right) => left - right);

  const sample = async (scrollY) => {
    await evaluate(cdp, `window.scrollTo(0, ${scrollY})`, `scroll to ${scrollY}`);
    let previous = null;
    let steady = 0;
    for (let index = 0; index < 120; index += 1) {
      await sleep(40);
      const point = await evaluate(cdp, `(() => {
        const shell = document.querySelector('[data-stage-shell]');
        return {
          scrollY: window.scrollY,
          stageTop: shell ? shell.getBoundingClientRect().top : NaN,
          progress: window.__PROSCENIUM_SHOWCASE__.timelineProgress,
        };
      })()`, 'showcase sample');
      if (previous !== null && Math.abs(point.progress - previous) < 1e-6) {
        steady += 1;
        if (steady >= 4) return point;
      } else {
        steady = 0;
      }
      previous = point.progress;
    }
    throw new Error(`progress at scrollY ${scrollY} never settled`);
  };

  const samples = [];
  for (const offset of offsets) samples.push(await sample(offset));

  const tops = samples.map((point) => point.stageTop);
  const stageTopSpread = Math.max(...tops) - Math.min(...tops);
  const first = samples[0];
  const last = samples[samples.length - 1];
  const pass = stageTopSpread <= 0.5
    && Math.abs(first.progress) <= 1e-6
    && last.progress >= 0.999;
  return {
    row: 'stage-pinned',
    renderer,
    pass,
    stageTopSpread: Number(stageTopSpread.toFixed(3)),
    progressFirst: Number(first.progress.toFixed(6)),
    progressEnd: Number(last.progress.toFixed(6)),
    start: Number(geometry.start.toFixed(2)),
    length,
    trackHeight: Number(geometry.trackHeight.toFixed(2)),
    shellHeight: Number(geometry.shellHeight.toFixed(2)),
    docRange: geometry.docRange,
    samples: samples.map((point) => ({
      scrollY: point.scrollY,
      stageTop: Number(point.stageTop.toFixed(3)),
      progress: Number(point.progress.toFixed(4)),
    })),
    measuredAt: new Date().toISOString(),
    method: 'window.scrollTo over a sweep of offsets, progress read from the page timeline, stage top from getBoundingClientRect; Chrome headless=new on ANGLE D3D11',
  };
}

// ---- counterform: wheel-step ------------------------------------------------------------

const WHEEL = { lockMs: 500, quietMs: 120 };

async function counterformState(cdp) {
  return evaluate(cdp, '(() => { const s = window.__CF__.state(); return { chapter: s.chapter, progress: s.progress }; })()', 'counterform state');
}

async function resetJourney(cdp) {
  // A quiet longer than the settle window and the lock, so the next shape starts a new gesture.
  await evaluate(cdp, 'window.__CF__.setChapter(0)', 'reset chapter');
  await sleep(WHEEL.lockMs + WHEEL.quietMs + 80);
  await waitFor(cdp, 'Math.abs(window.__CF__.state().progress) < 1e-6', 5000, 'chapter zero settled');
}

async function wheel(cdp, deltaY, { x = 720, y = 450, wait = 0 } = {}) {
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x,
    y,
    deltaX: 0,
    deltaY,
    modifiers: 0,
    pointerType: 'mouse',
  });
  if (wait > 0) await sleep(wait);
}

export async function probeCounterform(cdp, base) {
  await open(cdp, base, PAGES.counterform.page, `?measure=scroll&cb=${Date.now()}`);
  await waitFor(cdp, 'document.readyState === "complete"', 15000, 'counterform ready');
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 25000, 'counterform first frame');
  await waitFor(cdp, 'window.__CF__.ready && window.__CF__.ready()', 20000, 'counterform ready registry');
  const renderer = await assertGpu(cdp, 'window.__CF__.renderer');

  const shapes = [];

  // Four 8 px events: below the floor, so nothing moves.
  await resetJourney(cdp);
  for (let index = 0; index < 4; index += 1) await wheel(cdp, 8, { wait: 33 });
  await sleep(WHEEL.lockMs);
  const burst = await counterformState(cdp);
  shapes.push({ name: 'burst', events: 4, detail: '4 x 8 px, 33 ms apart', steps: burst.chapter, expected: '0' });

  // One 120 px notch: one chapter, immediately.
  await resetJourney(cdp);
  await wheel(cdp, 120);
  await sleep(80);
  const notch = await counterformState(cdp);
  shapes.push({ name: 'notch', events: 1, detail: '1 x 120 px', steps: notch.chapter, expected: '1' });

  // The recorded flick: 31 events, 6 to 20 px, about 16 ms apart, 400 px in total.
  await resetJourney(cdp);
  for (const delta of FLICK) await wheel(cdp, delta, { wait: 16 });
  await sleep(WHEEL.lockMs);
  const flick = await counterformState(cdp);
  shapes.push({
    name: 'flick',
    events: FLICK.length,
    detail: `${FLICK.length} events, ${Math.min(...FLICK)} to ${Math.max(...FLICK)} px, 16 ms apart, ${FLICK.reduce((l, r) => l + r, 0)} px`,
    steps: flick.chapter,
    expected: '<= 1',
  });

  // A direction change resets: 60 px down then 60 px up is no intent.
  await resetJourney(cdp);
  for (const delta of [60, 60, 60, -60, -60, -60]) await wheel(cdp, delta, { wait: 33 });
  await sleep(WHEEL.lockMs);
  const reverse = await counterformState(cdp);
  shapes.push({ name: 'reverse', events: 6, detail: '3 x 60 px down, 3 x 60 px up, 33 ms apart', steps: reverse.chapter, expected: '0' });

  // A held repeat: 30 px every 50 ms for 24 events. One step per lock at most, so at least one
  // and never more than the lock allows.
  await resetJourney(cdp);
  const heldEvents = 24;
  const heldSpan = 50 * (heldEvents - 1);
  for (let index = 0; index < heldEvents; index += 1) await wheel(cdp, 30, { wait: 50 });
  await sleep(WHEEL.quietMs + 60);
  const held = await counterformState(cdp);
  const heldCeiling = Math.ceil(heldSpan / WHEEL.lockMs) + 1;
  shapes.push({
    name: 'repeat',
    events: heldEvents,
    detail: `${heldEvents} x 30 px, 50 ms apart, ${heldSpan} ms`,
    steps: held.chapter,
    expected: `1..${heldCeiling}`,
  });

  const byName = Object.fromEntries(shapes.map((shape) => [shape.name, shape.steps]));
  const pass = byName.burst === 0
    && byName.notch === 1
    && byName.flick <= 1
    && byName.reverse === 0
    && byName.repeat >= 1
    && byName.repeat <= heldCeiling;
  return {
    row: 'wheel-step',
    renderer,
    pass,
    burst: byName.burst,
    notch: byName.notch,
    flick: byName.flick,
    reverse: byName.reverse,
    repeat: { steps: byName.repeat, events: heldEvents, spanMs: heldSpan, ceiling: heldCeiling },
    shapes,
    measuredAt: new Date().toISOString(),
    method: 'CDP Input.dispatchMouseEvent mouseWheel at the viewport center, one fresh gesture per shape after a 700 ms quiet, chapter read from the page journey',
  };
}

// ---- record ----------------------------------------------------------------------------

function writeRow(site, result) {
  const file = path.join(ROOT, ...PAGES[site].record.split('/'));
  const previous = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { site, rows: {} };
  const bundle = site === 'counterform' ? 'showcase/counterform/dist/counterform.js' : 'showcase/dist/showcase.js';
  const bundlePath = path.join(ROOT, ...bundle.split('/'));
  const next = {
    site,
    environment: {
      ...(previous.environment ?? {}),
      kind: 'pinned-gpu',
      renderer: result.renderer || previous.environment?.renderer || '',
      measuredAt: result.measuredAt,
      viewport: `${VIEWPORT.width}x${VIEWPORT.height} @ DPR ${VIEWPORT.dpr}`,
      browser: 'Chrome headless=new, ANGLE D3D11',
      ...(existsSync(bundlePath)
        ? { bundleSha256: createHash('sha256').update(readFileSync(bundlePath)).digest('hex') }
        : {}),
    },
    rows: { ...(previous.rows ?? {}), [result.row]: result },
  };
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return file;
}

function print(site, result) {
  const width = 17;
  const lines = [`measure-scroll  ${site}  ${result.row}  pinned-gpu  ${result.renderer}`];
  if (result.row === 'stage-pinned') {
    lines.push(`${'scrollY'.padEnd(10)}${'stageTop'.padEnd(12)}progress`);
    for (const point of result.samples) {
      lines.push(`${String(point.scrollY).padEnd(10)}${String(point.stageTop).padEnd(12)}${point.progress}`);
    }
    lines.push(`stage-pinned  spread ${result.stageTopSpread} px over ${result.samples.length} offsets, range ${result.start} + ${result.length}, progress first ${result.progressFirst} last ${result.progressEnd}  ${result.pass ? 'ok' : 'FAIL'}`);
  } else {
    for (const shape of result.shapes) {
      lines.push(`  ${shape.name.padEnd(10)}${shape.detail.padEnd(46)}${String(shape.steps).padStart(2)} steps  expected ${shape.expected}`);
    }
    lines.push(`wheel-step  burst ${result.burst} notch ${result.notch} flick ${result.flick} reverse ${result.reverse} repeat ${result.repeat.steps} of ${result.repeat.ceiling}  ${result.pass ? 'ok' : 'FAIL'}`);
  }
  lines.push(`${''.padEnd(width)}exit ${result.pass ? 0 : 1}`);
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  let site = '';
  let check = false;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--site') { site = args[index + 1] ?? ''; index += 1; }
    else if (args[index] === '--check') check = true;    else {
      console.error(`unknown argument: ${args[index]}\nusage: node tools/measure-scroll.mjs --site <showcase|counterform> [--check]`);
      process.exitCode = 2;
      return;
    }
  }
  if (!PAGES[site]) {
    console.error('usage: node tools/measure-scroll.mjs --site <showcase|counterform> [--check]');
    process.exitCode = 2;
    return;
  }
  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const { cdp, close } = await launchBrowser();
  try {
    const result = site === 'showcase'
      ? await probeShowcase(cdp, base)
      : await probeCounterform(cdp, base);
    console.log(print(site, result));
    if (result.pass) {
      const file = writeRow(site, result);
      console.log(`wrote ${path.relative(ROOT, file)} (${result.row})`);
    } else if (check) {
      console.log(`${result.row} failed; no record written`);
    }
    process.exitCode = result.pass ? 0 : 1;
  } finally {
    await close();
    server.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`FAIL ${error?.message ?? error}`);
    process.exit(1);
  });
}
