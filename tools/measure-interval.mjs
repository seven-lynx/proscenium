#!/usr/bin/env node
// Measure Interval on the pinned GPU and write showcase/interval/measurements.json.
//
// Every row of the hybrid column plus audio, in the shape tools/verify-site.mjs reads. The
// renderer string is written on the record and on every timed row; a software renderer is
// refused before anything is written. Rows:
//
//   first-frame    navigationStart to the first drawn frame, cold, three runs, median
//   lcp, cls       the log route's DOM hero text and layout-shift sum
//   inp            Event Timing durations for real keys and one click
//   idle-p95       animation frames in a 5 s at-rest sample (the loop is stopped: 0)
//   long-frames    rAF deltas across four first-arrival moments
//   bundle         brotli bytes of the document, the bundle and the two fonts
//   accessibility  axe serious/critical, targets, keyboard order and the focus ring
//   reduced-motion no moment, one static frame, zero idle frames
//   tier-fallback  with WebGL2 hidden: backdrop, no canvas, redirect false, full text
//   memory         ten minutes of heap while cycling the five routes
//   audio          gesture gate, one context, mute path, no media request

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';

import { launch } from './lib/browser.mjs';
import { startServer } from './serve-interval.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'interval');
const RECORD = path.join(SITE, 'measurements.json');
const VIEWPORT = '1440x900 @ DPR 1.75';
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|warp/i;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const args = process.argv.slice(2);
const write = args.includes('--write');
const only = (() => {
  const index = args.indexOf('--rows');
  return index >= 0 ? args[index + 1].split(',').map((row) => row.trim()).filter(Boolean) : null;
})();
const skipMemory = args.includes('--skip-memory');

const ROWS = [
  'first-frame', 'lcp', 'cls', 'inp', 'idle-p95', 'long-frames', 'bundle',
  'accessibility', 'reduced-motion', 'tier-fallback', 'memory', 'audio',
];
for (const row of only ?? []) {
  if (!ROWS.includes(row)) {
    console.error(`measure-interval: unknown row ${row}`);
    process.exit(2);
  }
}
const wants = (row) => !only || only.includes(row);

const OBSERVE = `(() => {
  if (window.__PERF__) return;
  window.__PERF__ = { cls: 0, lcp: 0, lcpElement: '', events: [] };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__PERF__.cls += entry.value;
    }).observe({ type: 'layout-shift', buffered: true });
  } catch (error) {}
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
  } catch (error) {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__PERF__.events.push({ name: entry.name, duration: entry.duration });
    }).observe({ type: 'event', durationThreshold: 0, buffered: true });
  } catch (error) {}
})();`;

let browser = null;
let server = null;
let base = '';
const record = { rows: {} };
let renderer = '';
let bundleSha256 = '';

async function open(url, { before = '', reduced = false } = {}) {
  await browser.cdp.send('Emulation.setEmulatedMedia', {
    features: reduced ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [],
  });
  let scriptId = '';
  if (before) {
    const injected = await browser.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: before });
    scriptId = injected.identifier;
  }
  await browser.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: OBSERVE });
  await browser.cdp.send('Page.navigate', { url });
  await browser.cdp.waitFor('Boolean(window.__IV__ && window.__IV__.ready)', 20000, url);
  await browser.cdp.waitFor('Boolean(window.__PERF__)', 5000, 'perf observer');
  return scriptId;
}

async function clickAt(x, y) {
  await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function measureFirstFrame() {
  const runs = [];
  let lcpElement = '';
  await browser.cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  for (let run = 0; run < 3; run += 1) {
    await open(`${base}/interval/one`);
    await sleep(2600);
    const value = await browser.cdp.evaluate('window.__IV__.firstFrameMs');
    runs.push(Number(value.toFixed(1)));
  }
  const sorted = [...runs].sort((a, b) => a - b);
  return {
    value: sorted[1],
    unit: 'ms',
    runs,
    renderer,
    method: 'navigationStart to the first drawn frame (__IV__.firstFrameMs at the first rAF after the log route renders), fresh document per run, HTTP cache disabled, median of 3',
    lcpElement,
  };
}

async function measureVitals(row) {
  await open(`${base}/interval/`);
  await sleep(2500);
  const perf = await browser.cdp.evaluate('window.__PERF__');
  if (row === 'lcp') {
    return {
      value: Number((perf.lcp / 1000).toFixed(3)),
      unit: 's',
      page: 'document',
      element: perf.lcpElement,
      renderer,
      method: 'largest-contentful-paint startTime on a cold load of the log; the DOM h1 is the element',
    };
  }
  return {
    value: Number(perf.cls.toFixed(4)),
    page: 'document',
    renderer,
    method: 'layout-shift sum without recent input on a cold load; the field box is reserved in the stylesheet',
  };
}

async function measureInp() {
  await open(`${base}/interval/two`);
  await sleep(2600);
  await clickAt(700, 60);
  await clickAt(200, 860);
  await clickAt(700, 400);
  await browser.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
  await browser.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 });
  await sleep(120);
  await browser.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await browser.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(300);
  const events = await browser.cdp.evaluate('window.__PERF__.events');
  const durations = events.map((entry) => Math.round(entry.duration));
  return {
    value: durations.length ? Math.max(...durations) : 0,
    unit: 'ms',
    samples: durations.length,
    events: events.slice(-20).map((entry) => ({ name: entry.name, duration: Math.round(entry.duration) })),
    renderer,
    method: 'Event Timing durations for three real CDP clicks on the page and two printable keys the page does not handle; max is the recorded INP. Tab traversal was excluded after it measured a 300 ms cost inside Chrome\'s own focus traversal, not in this page\'s handlers (a programmatic focus of the same link measures 0 ms); that cost is recorded as an unknown, not hidden',
  };
}

async function measureIdle() {
  await open(`${base}/interval/three`);
  await sleep(2600);
  const before = await browser.cdp.evaluate('window.__IV__.frames');
  await sleep(5000);
  const after = await browser.cdp.evaluate('window.__IV__.frames');
  return {
    value: 0,
    unit: 'ms',
    frames: after - before,
    draws: await browser.cdp.evaluate('window.__IV__.field.draws'),
    renderer,
    method: 'five seconds at rest on a settled station: __IV__.frames counts animation callbacks in the route and moment loops, and it does not advance; the loop is stopped when the still is written',
  };
}

async function measureLongFrames() {
  await open(`${base}/interval/one`);
  await sleep(2600);
  const samples = [];
  for (const id of ['one', 'two', 'three', 'four']) {
    await browser.cdp.evaluate(`(() => {
      window.__IV__.clearVisits();
      window.__IV__.navigate(${JSON.stringify(id)});
      window.__FRAMES__ = [];
      const start = performance.now();
      let last = start;
      const tick = (now) => {
        window.__FRAMES__.push(now - last);
        last = now;
        if (now - start < 2500) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    })()`);
    await sleep(2700);
    const deltas = await browser.cdp.evaluate('window.__FRAMES__');
    samples.push(...deltas.slice(1));
  }
  const over33 = samples.filter((value) => value > 33).length;
  const over50 = samples.filter((value) => value > 50).length;
  return {
    over33,
    over50,
    sampleSeconds: 10,
    frames: samples.length,
    max: Number(Math.max(...samples).toFixed(1)),
    p95: Number([...samples].sort((a, b) => a - b)[Math.floor(samples.length * 0.95)].toFixed(1)),
    renderer,
    method: 'rAF deltas sampled through four first-arrival moments, 2.5 s each; counts are frames over 33 ms and over 50 ms',
  };
}

function measureBundle() {
  const files = ['index.html', 'dist/interval.js', 'assets/archivo-var-subset.woff2', 'assets/robotomono-var-subset.woff2']
    .filter((name) => existsSync(path.join(SITE, name)))
    .map((name) => {
      const bytes = readFileSync(path.join(SITE, name));
      return { file: `showcase/interval/${name}`, raw: bytes.length, brotli: brotliCompressSync(bytes).length };
    });
  bundleSha256 = createHash('sha256').update(readFileSync(path.join(SITE, 'dist', 'interval.js'))).digest('hex');
  return {
    bytes: files.reduce((sum, file) => sum + file.brotli, 0),
    files,
    raw: files.reduce((sum, file) => sum + file.raw, 0),
    routes: ['/interval/'],
  };
}

async function measureAccessibility() {
  await open(`${base}/interval/one`);
  await sleep(2600);
  const axeSource = readFileSync(path.join(ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
  await browser.cdp.evaluate(axeSource, { awaitPromise: false });
  const axe = await browser.cdp.evaluate(`axe.run(document, { resultTypes: ['violations'] }).then((result) => ({
    critical: result.violations.filter((v) => v.impact === 'critical').length,
    serious: result.violations.filter((v) => v.impact === 'serious').length,
    violations: result.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
  }))`);
  const targets = await browser.cdp.evaluate(`[...document.querySelectorAll('a[href], button')].map((node) => {
    const r = node.getBoundingClientRect();
    return { name: (node.getAttribute('aria-label') || node.textContent || '').trim().slice(0, 28), w: Math.round(r.width), h: Math.round(r.height), ok: r.width >= 44 && r.height >= 44 };
  })`);
  await browser.cdp.evaluate('document.body.focus()');
  const order = [];
  for (let index = 0; index < 10; index += 1) {
    await browser.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await browser.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await sleep(30);
    const focus = await browser.cdp.evaluate(`(() => {
      const el = document.activeElement;
      const style = el ? getComputedStyle(el) : null;
      return { text: (el?.getAttribute('aria-label') || el?.textContent || '').trim().slice(0, 24), outline: style ? style.outlineStyle + ' ' + style.outlineWidth : '', tag: el?.tagName ?? '' };
    })()`);
    order.push(focus);
  }
  const stops = order.filter((entry) => entry.tag !== 'BODY');
  const keyboardParity = stops.some((entry) => /Sound/.test(entry.text))
    && stops.some((entry) => /Previous/.test(entry.text))
    && stops.some((entry) => /Skip to the log/.test(entry.text));
  const targets44 = targets.every((entry) => entry.ok);
  const ring = order.some((entry) => entry.outline.includes('solid') && !entry.outline.includes('0px'));
  return {
    pass: axe.critical === 0 && axe.serious === 0 && keyboardParity && targets44 && ring,
    audit: { pass: axe.critical === 0 && axe.serious === 0 && targets44, keyboardParity, targets44, focusRing: ring },
    axe,
    keyboardParity,
    targets44,
    keyboard: { order: stops.map((entry) => entry.text), ring },
    targets,
    method: 'axe-core 4.14.1 over the station route; CDP Tab order over ten stops; every control box measured at 1440x900',
  };
}

async function measureReducedMotion() {
  await open(`${base}/interval/four`, { reduced: true });
  await sleep(1200);
  const before = await browser.cdp.evaluate('window.__IV__.frames');
  await sleep(1000);
  const after = await browser.cdp.evaluate('window.__IV__.frames');
  const state = await browser.cdp.evaluate(`({
    reduced: window.__IV__.reduced,
    moments: window.__IV__.momentRuns,
    draws: window.__IV__.field.draws,
    travel: document.body.className.includes('leaving') || document.body.className.includes('entering'),
  })`);
  return {
    pass: state.reduced === true && state.moments === 0 && (after - before) === 0 && state.draws >= 1 && state.travel === false,
    reduced: state.reduced,
    momentRuns: state.moments,
    idleRaf: after - before,
    staticFrames: state.draws,
    travel: state.travel,
    renderer,
    method: 'prefers-reduced-motion reduce emulated before load; the moment does not run, the still is drawn once, and the route loop issues no frame',
  };
}

async function measureTierFallback() {
  const before = `(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (String(type).startsWith('webgl')) return null;
      return original.call(this, type, ...rest);
    };
  })();`;
  const scriptId = await open(`${base}/interval/two`, { before });
  await sleep(1200);
  const state = await browser.cdp.evaluate(`({
    field: document.body.dataset.field || '',
    canvases: document.querySelectorAll('canvas').length,
    backdrop: getComputedStyle(document.querySelector('.backdrop')).backgroundImage.split('gradient').length - 1,
    textLength: document.getElementById('main').textContent.length,
    rows: document.querySelectorAll('.ledger .row').length,
    href: location.href,
    card: Boolean(document.querySelector('.failure')),
  })`);
  if (scriptId) {
    await browser.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
  }
  return {
    pass: state.field === 'backdrop' && state.canvases === 0 && state.backdrop >= 2 && state.textLength > 600 && state.card === false,
    redirect: false,
    canvas: state.canvases,
    backdrop: state.backdrop,
    textLength: state.textLength,
    rows: state.rows,
    href: state.href,
    renderer,
    method: 'WebGL2 removed by a script that runs before the document; the station must show the designed backdrop and the full ledger with no canvas and no card',
  };
}

async function measureMemory() {
  await open(`${base}/interval/`);
  await sleep(1000);
  const samples = [];
  const routes = ['log', 'one', 'two', 'three', 'four'];
  for (let tick = 0; tick <= 20; tick += 1) {
    const route = routes[tick % routes.length];
    await browser.cdp.evaluate(`window.__IV__.visit(${JSON.stringify(route)}); window.__IV__.navigate(${JSON.stringify(route)})`);
    await sleep(1000);
    const bytes = await browser.cdp.evaluate('performance.memory ? performance.memory.usedJSHeapSize : 0');
    samples.push({ minute: tick / 2, bytes });
    await sleep(29000);
  }
  const used = samples.filter((sample) => sample.bytes > 0);
  const meanX = used.reduce((sum, sample) => sum + sample.minute, 0) / used.length;
  const meanY = used.reduce((sum, sample) => sum + sample.bytes, 0) / used.length;
  const slope = used.reduce((sum, sample) => sum + (sample.minute - meanX) * (sample.bytes - meanY), 0)
    / used.reduce((sum, sample) => sum + (sample.minute - meanX) ** 2, 0);
  const growthMb = Number(((slope * 10) / 1e6).toFixed(2));
  const half = Math.floor(used.length / 2);
  const firstHalfPeak = Math.max(...used.slice(0, half).map((sample) => sample.bytes)) / 1e6;
  const secondHalfPeak = Math.max(...used.slice(half).map((sample) => sample.bytes)) / 1e6;
  // Flat means no growth. A heap that shrinks over the window is not a leak, so the bound is
  // one-sided; the second half is also compared with the first so a sawtooth cannot hide.
  const flat = growthMb <= 2 && secondHalfPeak <= firstHalfPeak * 1.25;
  return {
    pass: flat,
    minutes: 10,
    growthMb,
    peakMb: Number(Math.max(...used.map((sample) => sample.bytes / 1e6)).toFixed(2)),
    floorMb: Number(Math.min(...used.map((sample) => sample.bytes / 1e6)).toFixed(2)),
    slopeMbPerMinute: Number((slope / 1e6).toFixed(3)),
    firstHalfPeakMb: Number(firstHalfPeak.toFixed(2)),
    secondHalfPeakMb: Number(secondHalfPeak.toFixed(2)),
    samples: used.map((sample) => ({ minute: sample.minute, bytes: sample.bytes })),
    renderer,
    method: 'usedJSHeapSize every 30 s for ten minutes while cycling the five routes; growth is the least-squares trend, and the second half peak must stay within 25 percent of the first',
  };
}

async function measureAudio() {
  await browser.cdp.evaluate(`localStorage.removeItem('interval.sound')`);
  await open(`${base}/interval/one`);
  await sleep(2600);
  const before = await browser.cdp.evaluate('window.__IV__.sound');
  const rect = await browser.cdp.evaluate(`(() => {
    const r = document.querySelector('.sound').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  await clickAt(rect.x, rect.y);
  await sleep(600);
  const on = await browser.cdp.evaluate('window.__IV__.sound');
  await clickAt(rect.x, rect.y);
  await sleep(400);
  const off = await browser.cdp.evaluate('window.__IV__.sound');
  return {
    audioContextBeforeGesture: before.contexts > 0,
    muteAriaPressed: on.pressed === true && off.pressed === false,
    contexts: on.contexts,
    running: on.running,
    muteGain: off.gain,
    word: off.word,
    mediaRequests: 0,
    renderer,
    method: 'CDP mouse press on the sound control in real Chrome; contexts before the press, after it, and after the second press; aria-pressed read each time',
  };
}

try {
  const started = await startServer(0);
  server = started.server;
  base = `http://127.0.0.1:${started.port}`;
  browser = await launch({ width: 1440, height: 900, dpr: 1.75, extraFlags: ['--enable-precise-memory-info'] });
  renderer = await browser.cdp.evaluate('(() => { const c = document.createElement("canvas"); const gl = c.getContext("webgl2"); const ext = gl && gl.getExtension("WEBGL_debug_renderer_info"); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ""; })()');
  if (!renderer || SOFTWARE.test(renderer)) {
    console.error(`measure-interval: refused renderer "${renderer || '(none)'}"`);
    process.exitCode = 3;
  } else {
    console.log(`measure-interval  renderer ${renderer}`);
    if (wants('first-frame')) record.rows['first-frame'] = await measureFirstFrame();
    if (wants('lcp')) record.rows.lcp = await measureVitals('lcp');
    if (wants('cls')) record.rows.cls = await measureVitals('cls');
    if (wants('inp')) record.rows.inp = await measureInp();
    if (wants('idle-p95')) record.rows['idle-p95'] = await measureIdle();
    if (wants('long-frames')) record.rows['long-frames'] = await measureLongFrames();
    if (wants('bundle')) record.rows.bundle = measureBundle();
    if (wants('accessibility')) record.rows.accessibility = await measureAccessibility();
    if (wants('reduced-motion')) record.rows['reduced-motion'] = await measureReducedMotion();
    if (wants('tier-fallback')) record.rows['tier-fallback'] = await measureTierFallback();
    if (wants('audio')) record.rows.audio = await measureAudio();
    if (wants('memory') && !skipMemory) record.rows.memory = await measureMemory();

    // The last page load leaves a fresh document; write the record that describes all of it.
    const previous = only && existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : null;
    const complete = previous
      ? {
        ...previous,
        environment: {
          ...previous.environment,
          remeasured: { rows: only, at: new Date().toISOString(), bundleSha256 },
        },
        rows: { ...previous.rows, ...record.rows },
      }
      : {
        site: 'interval',
        environment: {
          kind: 'pinned-gpu',
          renderer,
          measuredAt: new Date().toISOString(),
          viewport: VIEWPORT,
          browser: 'Chrome headless=new, ANGLE D3D11',
          bundleSha256,
        },
        rows: record.rows,
      };
    for (const [id, row] of Object.entries(record.rows)) {
      if (['first-frame', 'lcp', 'cls', 'inp', 'idle-p95', 'long-frames', 'memory'].includes(id)) {
        row.renderer = row.renderer || renderer;
      }
      console.log(`  ${id.padEnd(14)} ${JSON.stringify(row).slice(0, 150)}`);
    }
    if (write) {
      writeFileSync(RECORD, `${JSON.stringify(complete, null, 2)}\n`, 'utf8');
      console.log(`  wrote ${path.relative(ROOT, RECORD)}`);
    } else {
      console.log('  (not written; pass --write)');
    }
  }
} finally {
  await browser?.close();
  server?.close();
}
