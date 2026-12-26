#!/usr/bin/env node
// Measure the three scroll rows of docs/site-parity.md in real Chrome.
//
// `--site showcase` reads `stage-pinned`: the pinned stage's top across a sweep of scroll
// offsets, and the page's own timeline progress at each. `--site counterform` reads
// `wheel-step`: the chapter a burst, a notch, a flick, a direction change and a held repeat
// produce through CDP Input.dispatchMouseEvent, and `touch-step`: the chapter a 160 px left drag,
// a 40 px left drag and a 240 px up drag produce through CDP Input.dispatchTouchEvent, with the
// page's scroll offset after each.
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
// The stage row is measured at the desktop proof viewport, on a phone-sized viewport with mobile
// and touch emulation, and again on desktop with the reader's reduced-motion preference. A pin
// that holds only in the first profile is not a pin.
export const PROFILES = Object.freeze([
  Object.freeze({ name: 'desktop', width: 1440, height: 900, dpr: 1.75, mobile: false, touch: false, reducedMotion: false, viewport: '1440x900 @ DPR 1.75' }),
  Object.freeze({ name: 'mobile', width: 390, height: 844, dpr: 3, mobile: true, touch: true, reducedMotion: false, viewport: '390x844 @ DPR 3, mobile, touch' }),
  Object.freeze({ name: 'reduced', width: 1440, height: 900, dpr: 1.75, mobile: false, touch: false, reducedMotion: true, viewport: '1440x900 @ DPR 1.75, prefers-reduced-motion reduce' }),
]);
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

async function open(cdp, base, page, query = '', profile = PROFILES[0]) {
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: profile.width,
    height: profile.height,
    deviceScaleFactor: profile.dpr,
    mobile: profile.mobile,
    screenWidth: profile.width,
    screenHeight: profile.height,
  });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: profile.touch === true, maxTouchPoints: profile.touch === true ? 5 : 1 });
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: profile.reducedMotion ? 'reduce' : 'no-preference' }],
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

async function measureStage(cdp, base, profile) {
  await open(cdp, base, PAGES.showcase.page, `?measure=scroll&profile=${profile.name}&cb=${Date.now()}`, profile);
  await waitFor(cdp, 'document.readyState === "complete"', 15000, `showcase ready (${profile.name})`);
  await waitFor(cdp, '!!(window.__PROSCENIUM_SHOWCASE__ && window.__PROSCENIUM_STATS__)', 20000, `showcase api (${profile.name})`);
  await waitFor(cdp, `window.__PROSCENIUM_STATS__.framesRendered >= ${profile.reducedMotion ? 1 : 2}`, 20000, `showcase frames (${profile.name})`);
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
          tier: window.__PROSCENIUM_STATS__.tier,
          reducedMotion: window.__PROSCENIUM_STATS__.reducedMotion === true,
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
  // The row asks for the pin's own range. Under reduced motion the showcase is a static poster
  // by design (tier static, one frame), so its timeline does not follow scroll; the geometric
  // progress of the pinned range is what still has to run 0 to 1 there, and the page's timeline
  // is recorded beside it rather than substituted for it.
  const scrollProgress = (point) => Math.min(1, Math.max(0, (Number(point.scrollY) - geometry.start) / length));
  const first = samples[0];
  const last = samples[samples.length - 1];
  const progressFirst = scrollProgress(first);
  const progressEnd = scrollProgress(last);
  const timelineDriven = first.tier !== 'static';
  const timelineOk = !timelineDriven
    || (Math.abs(first.progress) <= 1e-6 && last.progress >= 0.999);
  const pass = stageTopSpread <= 0.5
    && Math.abs(progressFirst) <= 1e-6
    && progressEnd >= 0.999
    && timelineOk;
  return {
    row: 'stage-pinned',
    renderer,
    pass,
    name: profile.name,
    mobile: profile.mobile,
    reducedMotion: profile.reducedMotion,
    viewport: profile.viewport,
    stageTopSpread: Number(stageTopSpread.toFixed(3)),
    progressFirst: Number(progressFirst.toFixed(6)),
    progressEnd: Number(progressEnd.toFixed(6)),
    timelineFirst: Number(first.progress.toFixed(6)),
    timelineEnd: Number(last.progress.toFixed(6)),
    timelineDriven,
    tier: first.tier,
    staticPage: first.reducedMotion === true || first.tier === 'static',
    start: Number(geometry.start.toFixed(2)),
    length,
    trackHeight: Number(geometry.trackHeight.toFixed(2)),
    shellHeight: Number(geometry.shellHeight.toFixed(2)),
    docRange: geometry.docRange,
    samples: samples.map((point) => ({
      scrollY: point.scrollY,
      stageTop: Number(point.stageTop.toFixed(3)),
      progress: Number(point.progress.toFixed(4)),
      scrollProgress: Number(scrollProgress(point).toFixed(4)),
    })),
    measuredAt: new Date().toISOString(),
    method: 'window.scrollTo over a sweep of offsets, progress read from the page timeline, stage top from getBoundingClientRect; Chrome headless=new on ANGLE D3D11',
  };
}

/**
 * The stage row across the three profiles. Every run carries its own renderer string, and one
 * profile that slides or never reaches progress 1 fails the whole row.
 */
export async function probeShowcase(cdp, base) {
  const measured = [];
  for (const profile of PROFILES) measured.push(await measureStage(cdp, base, profile));
  const desktop = measured[0];
  return {
    row: 'stage-pinned',
    renderer: desktop.renderer,
    pass: measured.every((run) => run.pass),
    name: desktop.name,
    mobile: desktop.mobile,
    reducedMotion: desktop.reducedMotion,
    viewport: desktop.viewport,
    stageTopSpread: desktop.stageTopSpread,
    progressFirst: desktop.progressFirst,
    progressEnd: desktop.progressEnd,
    timelineFirst: desktop.timelineFirst,
    timelineEnd: desktop.timelineEnd,
    timelineDriven: desktop.timelineDriven,
    tier: desktop.tier,
    staticPage: desktop.staticPage,
    start: desktop.start,
    length: desktop.length,
    trackHeight: desktop.trackHeight,
    shellHeight: desktop.shellHeight,
    docRange: desktop.docRange,
    samples: desktop.samples,
    runs: measured.map((run) => ({
      name: run.name,
      mobile: run.mobile,
      reducedMotion: run.reducedMotion,
      viewport: run.viewport,
      renderer: run.renderer,
      pass: run.pass,
      stageTopSpread: run.stageTopSpread,
      progressFirst: run.progressFirst,
      progressEnd: run.progressEnd,
      timelineFirst: run.timelineFirst,
      timelineEnd: run.timelineEnd,
      timelineDriven: run.timelineDriven,
      tier: run.tier,
      staticPage: run.staticPage,
      start: run.start,
      length: run.length,
      trackHeight: run.trackHeight,
      shellHeight: run.shellHeight,
      docRange: run.docRange,
      samples: run.samples,
    })),
    measuredAt: new Date().toISOString(),
    method: 'window.scrollTo over a sweep of offsets at three profiles (desktop 1440x900, mobile 390x844 with mobile and touch emulation, desktop with prefers-reduced-motion reduce), progress read from the page timeline, stage top from getBoundingClientRect; Chrome headless=new on ANGLE D3D11',
  };
}

// ---- counterform: wheel-step ------------------------------------------------------------

const WHEEL = { lockMs: 500, quietMs: 120 };
// Read a shape only after its tween has landed: chapter follows progress, and progress needs the full
// 520 ms tween before it rounds onto the next whole chapter.
const SETTLE_READ_MS = 700;

async function counterformState(cdp) {
  return evaluate(cdp, '(() => { const s = window.__CF__.state(); return { chapter: s.chapter, progress: s.progress, steps: s.steps, scrollY: Number(window.scrollY) || 0 }; })()', 'counterform state');
}

async function resetJourney(cdp, from = 0) {
  // A quiet longer than the settle window and the lock, so the next shape starts a new gesture.
  await evaluate(cdp, `window.__CF__.setChapter(${from})`, 'reset chapter');
  await sleep(WHEEL.lockMs + WHEEL.quietMs + 80);
  await waitFor(cdp, `window.__CF__.state().chapter === ${from}`, 5000, 'chapter settled');
  await evaluate(cdp, 'window.__WHEEL_LOG__ = []; true', 'clear wheel log');
}

/**
 * What the page's own listener saw, so a shape that did not move the journey says whether the
 * input arrived at all: a run whose events never reached the page is a broken probe, not a pass.
 */
async function wheelLog(cdp) {
  const log = await evaluate(cdp, 'window.__WHEEL_LOG__ || []', 'wheel log');
  const gaps = [];
  for (let index = 1; index < log.length; index += 1) gaps.push(log[index].t - log[index - 1].t);
  gaps.sort((left, right) => left - right);
  return {
    events: log.length,
    px: Number(log.reduce((sum, entry) => sum + (Number(entry.y) || 0), 0).toFixed(2)),
    modes: [...new Set(log.map((entry) => entry.mode))],
    // Every event a passive listener receives is non-cancelable (research 16 section 5). A
    // cancelable event is evidence that some listener still waits to cancel the wheel.
    cancelable: log.some((entry) => entry.cancelable === true),
    medianGapMs: gaps.length === 0 ? 0 : Number(gaps[Math.floor(gaps.length / 2)].toFixed(2)),
  };
}

async function wheel(cdp, deltaY, { x = 720, y = 450, wait = 0 } = {}) {
  // CDP carries a wheel delta in device pixels and the page sees it divided by the device scale
  // factor: at DPR 1.75 a dispatched 120 arrives as 68.57 without this, and as 120 with it. The
  // probe scales up so the page sees the CSS pixels a real wheel reports.
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x,
    y,
    deltaX: 0,
    deltaY: Math.round(deltaY * VIEWPORT.dpr),
    modifiers: 0,
    pointerType: 'mouse',
  });
  if (wait > 0) await sleep(wait);
}

/**
 * Send a sequence at a fixed cadence without waiting for each acknowledgement: the CDP round
 * trip is 10 to 20 ms, and awaiting it would stretch a 16 ms flick to 40 ms an event and make the
 * recorded shape a fiction. Messages are ordered on the socket, so the page sees the cadence.
 */
async function dispatchSequence(cdp, deltas, gapMs) {
  const started = Date.now();
  const sent = [];
  for (let index = 0; index < deltas.length; index += 1) {
    const due = started + index * gapMs;
    const pause = due - Date.now();
    if (pause > 0) await sleep(pause);
    sent.push(wheel(cdp, deltas[index]));
  }
  await Promise.all(sent);
}

/**
 * One finger, delivered as trusted touch events through CDP. Chrome synthesizes the pointer
 * events the page listens for. This is not a physical finger: there is no OS fling, no palm
 * rejection and no contact geometry, so the row states that and asserts only the step contract.
 */
async function touchDrag(cdp, { fromX, fromY, toX, toY, steps = 12, gapMs = 16 }) {
  const point = (x, y) => ({ x: Math.round(x), y: Math.round(y), radiusX: 2, radiusY: 2, force: 1, id: 1 });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(fromX, fromY)] });
  for (let index = 1; index <= steps; index += 1) {
    const at = index / steps;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [point(fromX + (toX - fromX) * at, fromY + (toY - fromY) * at)],
    });
    await sleep(gapMs);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(WHEEL.quietMs);
}

function touchCounts(log) {
  return {
    down: log.filter((entry) => entry.type === 'pointerdown').length,
    move: log.filter((entry) => entry.type === 'pointermove').length,
    up: log.filter((entry) => entry.type === 'pointerup').length,
    cancel: log.filter((entry) => entry.type === 'pointercancel').length,
  };
}

export async function probeCounterform(cdp, base) {
  await open(cdp, base, PAGES.counterform.page, `?measure=scroll&cb=${Date.now()}`);
  await waitFor(cdp, 'document.readyState === "complete"', 15000, 'counterform ready');
  await waitFor(cdp, 'window.__CF__ && window.__CF__.firstFrameMs > 0', 25000, 'counterform first frame');
  await waitFor(cdp, 'window.__CF__.ready && window.__CF__.ready()', 20000, 'counterform ready registry');
  const renderer = await assertGpu(cdp, 'window.__CF__.renderer');
  // The journey's own clock, so a step count can be read against the time the page had.
  const clockBefore = await counterformState(cdp);
  const wallBefore = Date.now();
  await sleep(1000);
  const clockAfter = await counterformState(cdp);
  const clockMs = (clockAfter.steps - clockBefore.steps) * 4;
  const wallMs = Date.now() - wallBefore;
  const clockRate = Number((clockMs / wallMs).toFixed(3));
  await evaluate(cdp, `(() => {
    window.__WHEEL_LOG__ = [];
    window.addEventListener('wheel', (event) => {
      window.__WHEEL_LOG__.push({ t: event.timeStamp, y: event.deltaY, x: event.deltaX, mode: event.deltaMode, ctrl: event.ctrlKey, cancelable: event.cancelable });
    }, { passive: true, capture: true });
    return true;
  })()`, 'wheel log listener');

  const shapes = [];

  // Four 8 px events: below the floor, so nothing moves.
  await resetJourney(cdp);
  await dispatchSequence(cdp, [8, 8, 8, 8], 33);
  await sleep(SETTLE_READ_MS);
  const burst = await counterformState(cdp);
  shapes.push({ name: 'burst', events: 4, detail: '4 x 8 px, 33 ms apart', steps: burst.chapter, progress: burst.progress, saw: await wheelLog(cdp), expected: '0' });

  // One 120 px notch: one chapter, immediately.
  await resetJourney(cdp);
  await wheel(cdp, 120);
  await sleep(SETTLE_READ_MS);
  const notch = await counterformState(cdp);
  shapes.push({ name: 'notch', events: 1, detail: '1 x 120 px', steps: notch.chapter, progress: notch.progress, saw: await wheelLog(cdp), expected: '1' });

  // The recorded flick: 31 events, 5 to 20 px, about 16 ms apart, 400 px in total.
  await resetJourney(cdp);
  await dispatchSequence(cdp, FLICK, 16);
  await sleep(SETTLE_READ_MS);
  const flick = await counterformState(cdp);
  shapes.push({
    name: 'flick',
    events: FLICK.length,
    detail: `${FLICK.length} events, ${Math.min(...FLICK)} to ${Math.max(...FLICK)} px, 16 ms apart`,
    steps: flick.chapter,
    progress: flick.progress,
    saw: await wheelLog(cdp),
    expected: '1',
  });

  // A direction change resets the travel: 80 px down, then 30, 30 and 80 px up. The signed sum is
  // -60 px and would move nothing; the reset makes the reverse gesture start at zero, reach the
  // 120 px floor and take exactly one chapter back. The sizes leave a margin over the floor,
  // because a CDP delta at DPR 1.75 loses up to half a pixel to rounding.
  await resetJourney(cdp, 2);
  await dispatchSequence(cdp, [80, -30, -30, -80], 33);
  await sleep(SETTLE_READ_MS);
  const reverse = await counterformState(cdp);
  shapes.push({ name: 'reverse', events: 4, detail: '80 px down, then 30, 30, 80 px up from chapter 3', steps: 2 - reverse.chapter, progress: reverse.progress, saw: await wheelLog(cdp), expected: '1 back' });

  // A held repeat: 30 px every 50 ms for 24 events. One step per lock at most, so at least one
  // and never more than the lock allows.
  await resetJourney(cdp);
  const heldEvents = 24;
  const heldSpan = 50 * (heldEvents - 1);
  await dispatchSequence(cdp, Array.from({ length: heldEvents }, () => 30), 50);
  await sleep(SETTLE_READ_MS);
  const held = await counterformState(cdp);
  const heldCeiling = Math.ceil(heldSpan / WHEEL.lockMs) + 1;
  shapes.push({
    name: 'repeat',
    events: heldEvents,
    detail: `${heldEvents} x 30 px, 50 ms apart, ${heldSpan} ms`,
    steps: held.chapter,
    progress: held.progress,
    saw: await wheelLog(cdp),
    expected: `1..${heldCeiling}`,
  });

  // Touch drags: touch emulation is on only for these three shapes, so the wheel shapes above
  // keep the pointer type they were written for. Each shape starts from a quiet journey and an
  // empty pointer log; the page sees trusted touch events and synthesizes the pointer events
  // its drag path listens for.
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await evaluate(cdp, `(() => {
    window.__TOUCH_LOG__ = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      window.addEventListener(type, (event) => {
        window.__TOUCH_LOG__.push({ type, pointerType: event.pointerType, x: Math.round(event.clientX), y: Math.round(event.clientY) });
      }, { passive: true, capture: true });
    }
    return true;
  })()`, 'touch log listener');

  await resetJourney(cdp);
  await evaluate(cdp, 'window.__TOUCH_LOG__ = []; true', 'clear touch log');
  await touchDrag(cdp, { fromX: 820, fromY: 450, toX: 660, toY: 450 });
  await sleep(SETTLE_READ_MS);
  const horizontalTouch = await counterformState(cdp);
  const horizontalLog = await evaluate(cdp, 'window.__TOUCH_LOG__ || []', 'horizontal touch log');

  await resetJourney(cdp);
  await evaluate(cdp, 'window.__TOUCH_LOG__ = []; true', 'clear touch log');
  await touchDrag(cdp, { fromX: 820, fromY: 450, toX: 780, toY: 450 });
  await sleep(SETTLE_READ_MS);
  const shortTouch = await counterformState(cdp);
  const shortLog = await evaluate(cdp, 'window.__TOUCH_LOG__ || []', 'short touch log');

  await resetJourney(cdp);
  await evaluate(cdp, 'window.__TOUCH_LOG__ = []; true', 'clear touch log');
  await touchDrag(cdp, { fromX: 720, fromY: 620, toX: 720, toY: 380 });
  await sleep(SETTLE_READ_MS);
  const verticalTouch = await counterformState(cdp);
  const verticalLog = await evaluate(cdp, 'window.__TOUCH_LOG__ || []', 'vertical touch log');

  const touchShapes = [
    { name: 'horizontal', detail: '160 px left', steps: horizontalTouch.chapter, scrollY: horizontalTouch.scrollY, counts: touchCounts(horizontalLog), pointerTypes: [...new Set(horizontalLog.map((entry) => entry.pointerType))], expected: '1' },
    { name: 'short', detail: '40 px left', steps: shortTouch.chapter, scrollY: shortTouch.scrollY, counts: touchCounts(shortLog), pointerTypes: [...new Set(shortLog.map((entry) => entry.pointerType))], expected: '0' },
    { name: 'vertical', detail: '240 px up', steps: verticalTouch.chapter, scrollY: verticalTouch.scrollY, counts: touchCounts(verticalLog), pointerTypes: [...new Set(verticalLog.map((entry) => entry.pointerType))], expected: '0' },
  ];
  const touchPass = horizontalTouch.chapter === 1
    && shortTouch.chapter === 0
    && verticalTouch.chapter === 0
    && verticalTouch.scrollY === 0
    && touchShapes.every((shape) => shape.counts.down > 0 && shape.counts.up > 0 && shape.counts.cancel === 0);

  const byName = Object.fromEntries(shapes.map((shape) => [shape.name, shape.steps]));
  const cancelable = shapes.some((shape) => shape.saw.cancelable === true);
  const pageScrollY = notch.scrollY;
  const pass = byName.burst === 0
    && byName.notch === 1
    && byName.flick === 1
    && byName.reverse === 1
    && byName.repeat >= 1
    && byName.repeat <= heldCeiling
    && cancelable === false
    && pageScrollY === 0
    && touchPass;
  const touchRow = {
    row: 'touch-step',
    renderer,
    pass: touchPass,
    horizontal: horizontalTouch.chapter,
    short: shortTouch.chapter,
    vertical: verticalTouch.chapter,
    pageScrollY: verticalTouch.scrollY,
    events: horizontalLog.length + shortLog.length + verticalLog.length,
    shapes: touchShapes,
    measuredAt: new Date().toISOString(),
    method: 'CDP Input.dispatchTouchEvent touchStart/touchMove/touchEnd at the viewport center with touch emulation on; 160 px left, 40 px left and 240 px up; chapter read from the page journey and page scroll read after the vertical drag. A synthesized finger has no OS fling, palm rejection or contact geometry.',
  };
  return {
    row: 'wheel-step',
    renderer,
    pass,
    clockRate,
    cancelable,
    pageScrollY,
    burst: byName.burst,
    notch: byName.notch,
    flick: byName.flick,
    reverse: byName.reverse,
    repeat: { steps: byName.repeat, events: heldEvents, spanMs: heldSpan, ceiling: heldCeiling },
    shapes,
    touch: {
      horizontal: touchRow.horizontal,
      short: touchRow.short,
      vertical: touchRow.vertical,
      pageScrollY: touchRow.pageScrollY,
      events: touchRow.events,
      shapes: touchShapes,
    },
    touchRow,
    measuredAt: new Date().toISOString(),
    method: 'CDP Input.dispatchMouseEvent mouseWheel at the viewport center, one fresh gesture per shape after a 700 ms quiet, chapter read from the page journey; every event checked for a cancelable flag and the page scroll offset read after the notch',
  };
}

// ---- record ----------------------------------------------------------------------------

function writeRow(site, result) {
  const file = path.join(ROOT, ...PAGES[site].record.split('/'));
  const previous = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { site, rows: {} };
  const bundle = site === 'counterform' ? 'showcase/counterform/dist/counterform.js' : 'showcase/dist/showcase.js';
  const bundlePath = path.join(ROOT, ...bundle.split('/'));
  const stored = { ...result };
  delete stored.touchRow;
  const next = {
    site,
    environment: {
      ...(previous.environment ?? {}),
      kind: 'pinned-gpu',
      renderer: result.renderer || previous.environment?.renderer || '',
      measuredAt: result.measuredAt,
      viewport: Array.isArray(result.runs)
        ? result.runs.map((run) => `${run.name} ${run.viewport}`).join(' / ')
        : `${VIEWPORT.width}x${VIEWPORT.height} @ DPR ${VIEWPORT.dpr}`,
      profiles: Array.isArray(result.runs) ? result.runs.map((run) => run.name) : undefined,
      browser: 'Chrome headless=new, ANGLE D3D11',
      ...(existsSync(bundlePath)
        ? { bundleSha256: createHash('sha256').update(readFileSync(bundlePath)).digest('hex') }
        : {}),
    },
    rows: { ...(previous.rows ?? {}), [result.row]: stored },
  };
  if (result.touchRow) next.rows[result.touchRow.row] = result.touchRow;
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return file;
}

function print(site, result) {
  const width = 17;
  const lines = [`measure-scroll  ${site}  ${result.row}  pinned-gpu  ${result.renderer}`];
  if (result.row === 'stage-pinned') {
    const runs = result.runs ?? [result];
    for (const run of runs) {
      lines.push(`stage-pinned ${run.name}  ${run.viewport}  renderer ${run.renderer}`);
      lines.push(`${'scrollY'.padEnd(10)}${'stageTop'.padEnd(12)}${'scroll'.padEnd(9)}timeline`);
      for (const point of run.samples) {
        lines.push(`${String(point.scrollY).padEnd(10)}${String(point.stageTop).padEnd(12)}${String(point.scrollProgress).padEnd(9)}${point.progress}`);
      }
      lines.push(`stage-pinned ${run.name}  spread ${run.stageTopSpread} px over ${run.samples.length} offsets, range ${run.start} + ${run.length}, scroll progress first ${run.progressFirst} last ${run.progressEnd}, timeline first ${run.timelineFirst} last ${run.timelineEnd} (${run.timelineDriven ? 'scroll-driven' : 'static poster'})  ${run.pass ? 'ok' : 'FAIL'}`);
    }
    lines.push(`stage-pinned  runs ${runs.map((run) => `${run.name} ${run.pass ? 'ok' : 'FAIL'}`).join(', ')}  ${result.pass ? 'ok' : 'FAIL'}`);
  } else {
    for (const shape of result.shapes) {
      lines.push(`  ${shape.name.padEnd(10)}${shape.detail.padEnd(46)}${String(shape.steps).padStart(2)} chapter(s)  saw ${shape.saw.events} events / ${shape.saw.px} px / ${shape.saw.medianGapMs} ms median  progress ${Number(shape.progress).toFixed(3)}`);
    }
    lines.push(`wheel-step  burst ${result.burst} notch ${result.notch} flick ${result.flick} reverse ${result.reverse} repeat ${result.repeat.steps} of ${result.repeat.ceiling}  ${result.pass ? 'ok' : 'FAIL'}`);
    lines.push(`interception  cancelable ${result.cancelable}, page scroll ${result.pageScrollY} px after the notch`);
    for (const shape of result.touch.shapes) {
      lines.push(`  touch-${shape.name.padEnd(10)}${shape.detail.padEnd(16)}${String(shape.steps).padStart(2)} chapter(s)  ${shape.counts.down}/${shape.counts.move}/${shape.counts.up}/${shape.counts.cancel} down/move/up/cancel / ${shape.pointerTypes.join(',')}  page scroll ${shape.scrollY}`);
    }
    lines.push(`touch-step  horizontal ${result.touch.horizontal} short ${result.touch.short} vertical ${result.touch.vertical}, page scroll ${result.touch.pageScrollY}  ${result.touchRow.pass ? 'ok' : 'FAIL'}`);
    lines.push(`journey clock ${result.clockRate} ms per wall ms (1.000 is a clock that tracks the wall)`);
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
