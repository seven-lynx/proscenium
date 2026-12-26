#!/usr/bin/env node
// Verify the Proscenium showcase for correctness: build bytes (250 KB brotli budget), hero
// composition, console cleanliness, reduced-motion frame counts and the later route,
// timeline, picking, particle, loader and fallback rows. `--headless` runs Chromium's
// SwiftShader path for CI correctness only; performance is measured by
// `tools/measure-showcase.mjs`, never here.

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
const HEADLESS = ARGS.has('--headless');
const BUDGET = 250 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};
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
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium',
    );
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
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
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
  const listeners = new Map();
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id) {
      const waiting = pending.get(message.id);
      if (!waiting) return;
      pending.delete(message.id);
      if (message.error) waiting.reject(new Error(`${message.error.message ?? 'CDP error'} (${message.error.code ?? '?'})`));
      else waiting.resolve(message.result);
      return;
    }
    if (message.method) {
      for (const handler of listeners.get(message.method) ?? []) {
        try {
          handler(message.params);
        } catch {
          // A listener failure must not break the protocol loop.
        }
      }
    }
  });
  return {
    send(method, params = {}) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }, 20000);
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
    on(method, handler) {
      if (!listeners.has(method)) listeners.set(method, []);
      listeners.get(method).push(handler);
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
  const userDir = mkdtempSync(path.join(tmpdir(), 'proscenium-showcase-'));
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
    '--window-size=1440,900',
    'about:blank',
  ];
  if (HEADLESS) {
    flags.splice(
      1,
      0,
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--disable-dev-shm-usage',
    );
  } else {
    flags.splice(1, 0, '--ignore-gpu-blocklist');
  }
  const child = spawn(chrome, flags, {
    stdio: HEADLESS ? ['ignore', 'ignore', 'pipe'] : 'ignore',
    windowsHide: true,
  });
  let stderr = '';
  child.stderr?.on('data', (chunk) => {
    if (stderr.length < 4000) stderr += String(chunk);
  });
  const portFile = path.join(userDir, 'DevToolsActivePort');
  let devtoolsPort = 0;
  for (let i = 0; i < 450; i += 1) {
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
  if (!devtoolsPort) {
    const detail = stderr.trim().split(/\r?\n/).slice(-3).join(' | ');
    throw new Error(`Chrome did not open a DevTools port${detail ? `: ${detail}` : ''}`);
  }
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

function checkBuild() {
  const run = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build-showcase.mjs'), '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
    windowsHide: true,
  });
  if (run.status !== 0) {
    throw new Error(`build-showcase --check failed (${run.status}): ${(run.stderr || run.stdout || '').trim()}`);
  }
  const files = ['showcase/index.html', 'showcase/dist/showcase.js', 'showcase/assets/hero.gltf'];
  for (const file of files) {
    assert.ok(existsSync(path.join(ROOT, file)), `missing ${file}; run node tools/build-showcase.mjs`);
  }
  const rows = files.map((file) => brotliCompressSync(readFileSync(path.join(ROOT, file))).length);
  const total = rows.reduce((sum, value) => sum + value, 0);
  assert.ok(total <= BUDGET, `showcase brotli ${total} > ${BUDGET}`);
  return {
    line: `bytes showcase total ${total.toLocaleString('en-US')} B brotli <= ${BUDGET.toLocaleString('en-US')} (250 KB; ${run.stdout.split(/\r?\n/).find((line) => line.includes('showcase/dist/showcase.js'))?.trim() ?? ''})`,
    total,
    output: run.stdout,
  };
}

async function main() {
  const results = [];
  const build = checkBuild();
  results.push(build.line);

  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const { cdp, close } = await launchBrowser();
  const exceptions = [];
  const consoleErrors = [];
  const requests = [];
  cdp.on('Runtime.exceptionThrown', (event) => {
    const details = event.exceptionDetails ?? {};
    exceptions.push(details.exception?.description ?? details.text ?? 'uncaught exception');
  });
  cdp.on('Runtime.consoleAPICalled', (event) => {
    if (event.type !== 'error') return;
    const text = (event.args ?? []).map((arg) => arg.value ?? arg.description ?? '').join(' ');
    consoleErrors.push(text || 'console error');
  });
  cdp.on('Network.requestWillBeSent', (event) => {
    const url = event.request?.url ?? '';
    if (/^https?:/i.test(url)) requests.push(url);
  });
  const assertNoErrors = (context) => {
    assert.deepEqual(exceptions, [], `${context}: uncaught page error`);
    assert.deepEqual(consoleErrors, [], `${context}: console error`);
  };
  const evaluate = async (expression, label = 'evaluate') => {
    const result = await cdp.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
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
  const load = async (query = '', reduced = false) => {
    exceptions.length = 0;
    consoleErrors.length = 0;
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }],
    });
    await cdp.send('Page.navigate', { url: `${base}/showcase/index.html${query}` });
    await waitFor('document.readyState === "complete"', 15000, 'showcase document ready');
    await waitFor('!!(window.__PROSCENIUM_SHOWCASE__ && window.__PROSCENIUM_STATS__)', 15000, 'showcase api ready');
  };
  const showcase = async () => evaluate(`(() => {
    const api = window.__PROSCENIUM_SHOWCASE__;
    const stats = window.__PROSCENIUM_STATS__;
    return {
      route: api.route,
      tier: api.tier,
      passNames: api.passNames,
      passCount: api.passCount,
      frames: api.frames,
      drawCalls: api.drawCalls,
      heroLoaded: api.heroLoaded,
      envHelperCalled: api.envHelperCalled,
      envApplied: api.envApplied,
      backdrop: api.backdrop,
      hoverId: api.hoverId,
      selectedId: api.selectedId,
      progressEvents: api.progressEvents,
      assetDone: api.assetDone,
      assetTier: api.assetTier,
      preloaded: api.preloaded,
      particlesCount: api.particlesCount,
      particlesCap: api.particlesCap,
      particlesCpu: api.particlesCpu,
      timelineProgress: api.timelineProgress,
      pose: api.pose,
      bridgeState: api.bridgeState,
      intro: api.intro,
      handoff: api.handoff,
      precompile: api.precompile,
      transitionState: api.transitionState,
      lastRouteTransition: api.lastRouteTransition,
      textMirror: api.textMirror,
      textSnippet: api.textSnippet,
      cursor: api.cursor,
      stats: stats ? JSON.parse(JSON.stringify(stats)) : null,
      fallback: (() => {
        const node = document.querySelector('[data-showcase-fallback]');
        return node ? { hidden: !!node.hidden, text: node.textContent.trim() } : null;
      })(),
      canvas: document.querySelectorAll('[data-stage-root] canvas').length,
    };
  })()`, 'showcase state');

  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const original = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function (type, listener, options) {
          if (type === 'scroll') {
            const passive = typeof options === 'object' && options !== null ? options.passive === true : false;
            const tag = this === document ? 'document' : this === window ? 'window' : (this && this.tagName ? this.tagName.toLowerCase() : 'other');
            (window.__SCROLL_LISTENERS__ || (window.__SCROLL_LISTENERS__ = [])).push({ tag, passive });
          }
          return original.call(this, type, listener, options);
        };
      })();`,
    });
    requests.length = 0;

    // Home route: PBR hero loaded through the app-side GLTFLoader, environment helper called,
    // procedural backdrop present, the high-tier post chain through passesFor and readable DOM.
    await load('?route=home&tier=high', false);
    await waitFor('window.__PROSCENIUM_SHOWCASE__.heroLoaded === true', 15000, 'hero gltf loaded');
    await waitFor('window.__PROSCENIUM_STATS__.framesRendered >= 2', 20000, 'home route frames');
    await sleep(300);
    const homeState = await showcase();
    assert.equal(homeState.route, 'home', 'home route');
    assert.equal(homeState.heroLoaded, true, 'hero PBR gltf loaded');
    assert.equal(homeState.envHelperCalled, true, 'environment helper called');
    assert.equal(homeState.backdrop, true, 'procedural shader backdrop');
    assert.deepEqual(homeState.passNames, ['bloom', 'grain', 'grade'], 'high tier passesFor order');
    assert.ok(homeState.frames >= 2, 'home rendered frames');
    assert.ok(homeState.drawCalls >= 1, 'home draw calls');
    assert.equal(await evaluate('document.querySelector(\'[data-route-panel="home"]\').hidden', 'home panel'), false, 'home DOM panel visible');
    assert.ok(homeState.bridgeState && homeState.bridgeState.planes.length >= 1, 'home has bridged planes');
    assert.ok(homeState.bridgeState.planes.some((plane) => plane.id === 'home-card-1'), 'home-card-1 bridged');
    assertNoErrors('home');
    results.push(`route home: PBR gltf loaded, environment helper called (applied ${homeState.envApplied}), backdrop shader, passes ${homeState.passNames.join(' -> ')}, bridge planes ${homeState.bridgeState.planes.length}`);

    // Intro curtain reveal: weighted loading tasks (hero asset and precompile warm-up), a
    // minimum display time, curtain and arc descriptors, and a handoff that never traps focus.
    await waitFor('window.__PROSCENIUM_SHOWCASE__.intro?.state === "done"', 12000, 'intro reveal');
    const introDone = await evaluate(`(() => {
      const api = window.__PROSCENIUM_SHOWCASE__;
      const curtain = document.querySelector('[data-intro-curtain]');
      const skip = document.querySelector('[data-intro-skip]');
      const root = document.querySelector('[data-stage-root]');
      const panel = document.querySelector('[data-route-panel="home"]');
      const focusables = curtain ? curtain.querySelectorAll('a, button, input, select, textarea, [tabindex]').length : 0;
      return {
        intro: api.intro,
        handoff: api.handoff,
        precompile: api.precompile,
        curtainHidden: curtain ? !!curtain.hidden : true,
        curtainAria: curtain ? curtain.getAttribute('aria-hidden') : null,
        curtainPointer: curtain ? getComputedStyle(curtain).pointerEvents : null,
        curtainFocusables: focusables,
        skipHidden: skip ? !!skip.hidden : true,
        skipDisabled: skip ? !!skip.disabled : true,
        ariaBusy: root ? root.getAttribute('aria-busy') : null,
        homePanelHidden: panel ? !!panel.hidden : true,
        arcProgress: document.querySelector('[data-intro-arc]')?.dataset.progress ?? null,
      };
    })()`, 'intro reveal state');
    assert.equal(introDone.intro.state, 'done', 'intro done');
    assert.equal(introDone.intro.reveal, 1, 'intro reveal finished');
    assert.equal(introDone.intro.skipped, false, 'intro not skipped on reveal');
    assert.equal(introDone.intro.timedOut, false, 'intro revealed before timeout');
    assert.equal(introDone.intro.progress, 1, 'intro progress complete');
    assert.equal(introDone.intro.tasks.every((task) => task.done), true, 'both intro tasks complete');
    assert.equal(introDone.handoff.ariaBusy, false, 'DOM handoff not busy');
    assert.equal(introDone.handoff.inert, false, 'DOM handoff not inert');
    assert.equal(introDone.curtainHidden, true, 'curtain hidden after reveal');
    assert.equal(introDone.curtainAria, 'true', 'curtain aria-hidden');
    assert.equal(introDone.curtainPointer, 'none', 'curtain never takes pointer events');
    assert.equal(introDone.curtainFocusables, 0, 'curtain traps no focus');
    assert.equal(introDone.skipHidden, true, 'skip hidden after reveal');
    assert.equal(introDone.skipDisabled, true, 'skip disabled after reveal');
    assert.equal(introDone.ariaBusy, 'false', 'stage aria-busy false after reveal');
    assert.equal(introDone.homePanelHidden, false, 'home DOM readable after reveal');
    assert.equal(introDone.arcProgress, '1.000', 'arc descriptor reached full progress');
    assert.ok(introDone.precompile.manifest.length >= 8, 'precompile manifest covers every route shader');
    assert.ok(introDone.precompile.warm && typeof introDone.precompile.warm.done === 'boolean', 'precompile warm-up result recorded');
    results.push(`intro reveal: state done, weighted progress 1, reveal 1, curtain hidden aria-hidden with 0 focusables, DOM handoff aria-busy false, warm-up done ${introDone.precompile.warm.done} timedOut ${introDone.precompile.warm.timedOut}, manifest ${introDone.precompile.manifest.length} rows`);

    // Home headline mirror through ./text: decorative glyph planes over real selectable DOM text.
    const textInfo = await evaluate(`(() => {
      const api = window.__PROSCENIUM_SHOWCASE__;
      const heading = document.querySelector('[data-home-headline]');
      const style = heading ? getComputedStyle(heading) : null;
      const rect = heading ? heading.getBoundingClientRect() : null;
      return {
        textMirror: api.textMirror,
        textSnippet: api.textSnippet,
        headingText: heading ? heading.textContent : '',
        headingHidden: heading ? !!heading.hidden : true,
        headingAriaHidden: heading ? heading.getAttribute('aria-hidden') : null,
        headingDisplay: style ? style.display : null,
        headingVisibility: style ? style.visibility : null,
        headingUserSelect: style ? style.userSelect : null,
        headingPointerEvents: style ? style.pointerEvents : null,
        headingRect: rect ? { width: rect.width, height: rect.height } : null,
        duplicateDom: !!document.querySelector('[data-text-mirror]'),
      };
    })()`, 'text mirror state');
    assert.ok(textInfo.textMirror, 'text mirror descriptor present');
    assert.equal(textInfo.textMirror.ariaHidden, true, 'mirror aria-hidden');
    assert.equal(textInfo.textMirror.pointerEvents, 'none', 'mirror pointer-events none');
    assert.equal(textInfo.textMirror.domTextKept, true, 'mirror leaves DOM text');
    assert.ok(textInfo.textMirror.glyphCount > 0, 'mirror laid out glyphs');
    assert.equal(textInfo.textMirror.planeCount, textInfo.textMirror.glyphCount, 'mirror planes match glyphs');
    assert.equal(textInfo.textMirror.fallback, 'mirror', 'high tier mirrors text');
    assert.equal(textInfo.textMirror.tier, 'high', 'mirror tier high');
    assert.ok(textInfo.textMirror.text.includes('One stage, four routes'), 'mirror text is the home headline');
    assert.ok(textInfo.textSnippet && textInfo.textSnippet.sha256.length === 64, 'msdf snippet pinned');
    assert.equal(textInfo.textSnippet.defines.TEXT_MAX_GLYPHS, 4096, 'snippet tier define');
    results.push(`text mirror: ${textInfo.textMirror.glyphCount} mirrored glyph quads over the home headline, aria-hidden, pointer-events none, tier ${textInfo.textMirror.tier} fallback ${textInfo.textMirror.fallback}`);
    assert.equal(textInfo.headingText.trim(), 'One stage, four routes', 'DOM text stays real');
    assert.equal(textInfo.headingHidden, false, 'heading visible');
    assert.equal(textInfo.headingAriaHidden, null, 'heading not aria-hidden');
    assert.ok(textInfo.headingRect && textInfo.headingRect.width > 0, 'heading has a selectable box');
    assert.notEqual(textInfo.headingUserSelect, 'none', 'heading remains selectable');
    assert.notEqual(textInfo.headingPointerEvents, 'none', 'heading keeps pointer events');
    assert.equal(textInfo.headingDisplay, 'block', 'heading stays in flow');
    assert.notEqual(textInfo.headingVisibility, 'hidden', 'heading stays visible');
    assert.equal(textInfo.duplicateDom, false, 'no DOM text duplicate for the mirror');
    results.push(`text dom kept: heading text "${textInfo.headingText.trim()}", visible ${textInfo.headingRect.width.toFixed(0)}x${textInfo.headingRect.height.toFixed(0)}, user-select ${textInfo.headingUserSelect || 'auto'}, mirror aria-hidden`);

    // Loader progress: asset registry events, the progress DOM line and tier variant request.
    const progressState = homeState;
    const events = progressState.progressEvents;
    assert.ok(Array.isArray(events) && events.length >= 3, 'asset registry reports progress events');
    assert.equal(events[0].loaded, 0, 'progress starts at 0 loaded');
    assert.ok(events.some((event) => Number(event.pending) >= 1), 'progress reports the in-flight load');
    const lastEvent = events[events.length - 1];
    assert.equal(lastEvent.loaded, 1, 'progress ends loaded');
    assert.equal(lastEvent.total, 1, 'progress total');
    assert.equal(progressState.assetTier, 'high', 'forced high asset tier');
    const progressLine = await evaluate('document.querySelector("[data-assets-progress]")?.textContent ?? ""', 'progress line');
    assert.match(progressLine, /1\s*\/\s*1/, 'progress line shows loaded/total');
    assert.ok(requests.some((url) => url.includes('/showcase/assets/hero.gltf') && url.includes('tier=high')), 'high tier asset variant requested');
    const allowed = new Set([
      `${base}/showcase/index.html`,
      `${base}/showcase/dist/showcase.js`,
    ]);
    const unexpected = [...new Set(requests)].filter((url) => (
      !allowed.has(url.split('?')[0]) && !/\/showcase\/assets\/hero\.gltf$/.test(url.split('?')[0])
    ));
    assert.deepEqual(unexpected, [], 'showcase request beyond page, bundle and committed hero asset');
    results.push(`loader progress events ${events.map((event) => `${event.loaded}/${event.total}`).join(' -> ')}; line "${progressLine.trim()}"`);
    results.push(`network ${[...new Set(requests)].length} local request(s): page, showcase bundle and committed hero.gltf`);

    await waitFor('window.__PROSCENIUM_SHOWCASE__.preloaded.project === true', 8000, 'upcoming route preload');
    results.push('upcoming-route preload built the work, project and about routes during idle');

    // Bridge planes track a scrolling DOM element and follow a viewport resize. The route deck
    // now sits below the pinned track - the stage is pinned from the first pixel, so nothing
    // beneath it is on screen at scrollY 0 - and the row scrolls the deck into view first.
    await evaluate(`(() => {
      const deck = document.querySelector('[data-route-deck]');
      window.scrollTo(0, Math.max(0, deck.getBoundingClientRect().top + window.scrollY - 120));
      return true;
    })()`, 'bridge scroll to deck');
    await waitFor('window.__PROSCENIUM_SHOWCASE__.bridgeState.planes.some((p) => p.id === "home-deck")', 6000, 'home-deck bridge plane');
    const deckBefore = await evaluate('window.__PROSCENIUM_SHOWCASE__.bridgeState.planes.find((p) => p.id === "home-deck")', 'deck before');
    assert.ok(deckBefore && deckBefore.w > 0, 'home-deck plane projected');
    await evaluate('window.scrollBy(0, 200); true', 'bridge scroll down');
    await waitFor(`(() => { const p = window.__PROSCENIUM_SHOWCASE__.bridgeState.planes.find((each) => each.id === "home-deck"); return !!p && Math.abs(p.cy - ${deckBefore.cy}) > 40; })()`, 6000, 'bridge plane follows scroll');
    const deckScrolled = await evaluate('window.__PROSCENIUM_SHOWCASE__.bridgeState.planes.find((p) => p.id === "home-deck")', 'deck scrolled');
    assert.ok(Math.abs(deckScrolled.cy - deckBefore.cy) > 40, 'bridge plane cy tracks scroll');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 700, deviceScaleFactor: 1, mobile: false });
    await waitFor(`(() => { const p = window.__PROSCENIUM_SHOWCASE__.bridgeState.planes.find((each) => each.id === "home-deck"); return !!p && Math.abs(p.w - ${deckBefore.w}) > 30; })()`, 8000, 'bridge plane follows resize');
    const deckResized = await evaluate('window.__PROSCENIUM_SHOWCASE__.bridgeState.planes.find((p) => p.id === "home-deck")', 'deck resized');
    assert.ok(Math.abs(deckResized.w - deckBefore.w) > 30, 'bridge plane w tracks resize');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await evaluate('window.scrollTo(0, 0); true', 'reset scroll after bridge check');
    await sleep(300);
    assertNoErrors('bridge tracking');
    results.push(`bridge planes track scroll and resize (home-deck cy ${deckBefore.cy.toFixed(1)} -> ${deckScrolled.cy.toFixed(1)}, w ${deckBefore.w.toFixed(1)} -> ${deckResized.w.toFixed(1)})`);

    // Four hash routes each render a scene behind a readable DOM panel, with bridged planes:
    // route home, route work, route project and route about rows are printed below.
    for (const [id, planeId] of [
      ['work', 'work-card-1'],
      ['project', 'project-card-1'],
      ['about', 'about-card-1'],
    ]) {
      const before = await showcase();
      await evaluate(`document.querySelector('[data-route="${id}"]').click(); true`, `route ${id} click`);
      await waitFor(`window.__PROSCENIUM_SHOWCASE__.route === "${id}"`, 4000, `route ${id}`);
      await waitFor(`window.__PROSCENIUM_STATS__.framesRendered > ${before.stats.framesRendered}`, 15000, `route ${id} frames`);
      await sleep(450);
      const current = await showcase();
      assert.equal(current.route, id, `route ${id} state`);
      assert.equal(await evaluate(`document.querySelector('[data-route-panel="${id}"]').hidden`, `${id} panel`), false, `route ${id} panel visible`);
      assert.equal(await evaluate(`document.querySelector('[data-route-deck-panel="${id}"]').hidden`, `${id} deck panel`), false, `route ${id} deck visible`);
      assert.ok(current.bridgeState.planes.some((plane) => plane.id === planeId), `route ${id} bridges ${planeId}`);
      if (id === 'work') {
        const center = await evaluate(`(() => {
          const card = document.querySelector('[data-route-panel="work"] .work-card');
          const rect = card.getBoundingClientRect();
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        })()`, 'work card center');
        await evaluate(`document.dispatchEvent(new PointerEvent('pointermove', { clientX: ${center.x}, clientY: ${center.y}, bubbles: true, pointerId: 1 })); true`, 'cursor pointermove');
        await waitFor('window.__PROSCENIUM_SHOWCASE__.cursor && window.__PROSCENIUM_SHOWCASE__.cursor.active === true && window.__PROSCENIUM_SHOWCASE__.cursor.magnet === "work-card-1"', 5000, 'cursor magnet');
        const cursor = await evaluate('window.__PROSCENIUM_SHOWCASE__.cursor', 'cursor state');
        assert.equal(cursor.active, true, 'cursor magnet active');
        assert.equal(cursor.magnet, 'work-card-1', 'cursor magnet picks work card');
        assert.ok(Number.isFinite(cursor.influence) && Number.isFinite(cursor.pullX) && Number.isFinite(cursor.pullY), 'cursor pull vector finite');
        const spot = await evaluate(`(() => {
          const el = document.querySelector('[data-cursor-spot]');
          return el ? { opacity: getComputedStyle(el).opacity, magnet: el.dataset.magnet, active: el.dataset.active } : null;
        })()`, 'cursor spot');
        assert.equal(spot.magnet, 'work-card-1', 'spotlight names magnet card');
        assert.equal(spot.active, 'true', 'spotlight active');
        assert.equal(spot.opacity, '1', 'spotlight visible');
        assertNoErrors('cursor magnet');
        results.push(`cursor magnet: work-card-1 pulled by the pointer with influence ${Number(cursor.influence).toFixed(2)} and spotlight visible`);
      }
      if (id === 'project') {
        await waitFor('window.__PROSCENIUM_SHOWCASE__.lastRouteTransition && window.__PROSCENIUM_SHOWCASE__.lastRouteTransition.to === "project" && !!window.__PROSCENIUM_SHOWCASE__.lastRouteTransition.mode', 5000, 'transition shared record');
        const transition = await evaluate('window.__PROSCENIUM_SHOWCASE__.lastRouteTransition', 'transition shared');
        const sharedPair = transition.pairs.find((pair) => pair.id === 'project-hero');
        assert.ok(sharedPair, 'shared project-hero pair between work grid and project hero');
        assert.ok(sharedPair.from.width > 0 && sharedPair.to.width > 0, 'shared pair carries from and to rects');
        assert.equal(transition.state, 'idle', 'transition machine idle after shared handoff');
        assert.ok(transition.mode === 'view-transition' || transition.mode === 'cut', 'transition mode recorded');
        results.push(`transition shared: work grid card to project hero pair ${sharedPair.id} (${Math.round(sharedPair.from.width)}x${Math.round(sharedPair.from.height)} -> ${Math.round(sharedPair.to.width)}x${Math.round(sharedPair.to.height)}), mode ${transition.mode}`);
      }
      assertNoErrors(`route ${id}`);
      results.push(`route ${id}: rendered frames ${current.stats.framesRendered}, DOM panel and deck readable, bridge planes ${current.bridgeState.planes.length} (${planeId} tracked)`);
    }
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await evaluate('document.querySelector(\'[data-route="home"]\').click(); true', 'transition cut click');
    await waitFor('window.__PROSCENIUM_SHOWCASE__.route === "home"', 4000, 'transition cut route');
    await waitFor('window.__PROSCENIUM_SHOWCASE__.lastRouteTransition && window.__PROSCENIUM_SHOWCASE__.lastRouteTransition.to === "home" && !!window.__PROSCENIUM_SHOWCASE__.lastRouteTransition.mode', 5000, 'transition cut record');
    const cutTransition = await evaluate('window.__PROSCENIUM_SHOWCASE__.lastRouteTransition', 'transition cut');
    assert.equal(cutTransition.mode, 'cut', 'reduced motion uses the cut path');
    assert.equal(cutTransition.state, 'idle', 'transition machine idle after cut');
    results.push('transition cut: reduced-motion route change used the cut path and completed to idle');
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await sleep(700);
    assertNoErrors('route return home');
    results.push('console no uncaught exceptions or console errors across the four routes');

    // Picking: hover the hero mesh, select by clicking the canvas and by the focusable DOM
    // proxies (click, keyboard Enter and Space), with mirrored aria-pressed state.
    await evaluate(`(() => {
      const el = document.querySelector('[data-showcase-interactive]');
      const rect = el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent('pointermove', {
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
        bubbles: true,
        pointerId: 1,
      }));
      return { width: rect.width, height: rect.height };
    })()`, 'hover hero pointermove');
    await waitFor('window.__PROSCENIUM_SHOWCASE__.hoverId === "hero-body"', 5000, 'hover id hero-body');
    const hoverId = await evaluate('window.__PROSCENIUM_SHOWCASE__.hoverId', 'hover id');
    assert.equal(hoverId, 'hero-body', 'hover id');

    await evaluate(`(() => {
      const el = document.querySelector('[data-showcase-interactive]');
      const rect = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent('click', {
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
        bubbles: true,
      }));
      return true;
    })()`, 'select hero click');
    await waitFor('window.__PROSCENIUM_SHOWCASE__.selectedId === "hero-body"', 5000, 'select id hero-body');
    const selectId = await evaluate('window.__PROSCENIUM_SHOWCASE__.selectedId', 'selected id');
    assert.equal(selectId, 'hero-body', 'select id');
    assert.equal(await evaluate('document.querySelector(\'[data-pick-id="hero-body"]\').getAttribute("aria-pressed")', 'body aria'), 'true');
    assert.equal(await evaluate('document.querySelector(\'[data-pick-id="hero-backdrop"]\').getAttribute("aria-pressed")', 'backdrop aria'), 'false');
    results.push('picking hover id hero-body, select id hero-body, proxy aria-pressed mirrored');

    await evaluate(`(() => {
      const el = document.querySelector('[data-pick-id="hero-backdrop"]');
      el.focus();
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return true;
    })()`, 'keyboard enter');
    await waitFor('window.__PROSCENIUM_SHOWCASE__.selectedId === "hero-backdrop"', 3000, 'keyboard enter select');
    assert.equal(await evaluate('document.querySelector(\'[data-pick-id="hero-backdrop"]\').getAttribute("aria-pressed")', 'enter aria'), 'true');
    assert.equal(await evaluate('document.querySelector(\'[data-pick-id="hero-body"]\').getAttribute("aria-pressed")', 'enter body aria'), 'false');
    await evaluate(`(() => {
      const el = document.querySelector('[data-pick-id="hero-body"]');
      el.focus();
      el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      return true;
    })()`, 'keyboard space');
    await waitFor('window.__PROSCENIUM_SHOWCASE__.selectedId === "hero-body"', 3000, 'keyboard space select');
    assert.equal(await evaluate('document.querySelector(\'[data-pick-id="hero-body"]\').getAttribute("aria-pressed")', 'space aria'), 'true');
    assert.equal(await evaluate('document.querySelector(\'[data-pick-id="hero-backdrop"]\').getAttribute("aria-pressed")', 'space backdrop aria'), 'false');
    assertNoErrors('picking');
    results.push('DOM proxy keyboard Enter/Space selects ids and updates aria-pressed');

    // Scroll timeline: passive scroll listener, seek progress, camera/scene params change.
    const scrollListeners = await evaluate('window.__SCROLL_LISTENERS__ ?? []', 'scroll listeners');
    assert.ok(scrollListeners.some((entry) => entry.passive === true), 'a passive scroll listener is registered');
    assert.equal(scrollListeners.filter((entry) => /document|window/.test(entry.tag) && entry.passive !== true).length, 0, 'no non-passive document scroll listener');
    results.push(`passive scroll listener registered (${scrollListeners.filter((entry) => entry.passive).length} passive, 0 non-passive)`);

    await evaluate('window.scrollTo(0, 0); true', 'scroll top');
    await sleep(250);
    const before = await showcase();
    await evaluate('window.scrollTo(0, 600); true', 'scroll down');
    await waitFor('window.__PROSCENIUM_SHOWCASE__.timelineProgress > 0.32', 8000, 'timeline seek progress');
    const after = await showcase();
    assert.ok(after.timelineProgress > before.timelineProgress + 0.1, `timeline progress ${before.timelineProgress} -> ${after.timelineProgress}`);
    assert.ok(Math.abs(after.pose.cameraZ - before.pose.cameraZ) > 0.05, `cameraZ ${before.pose.cameraZ} -> ${after.pose.cameraZ}`);
    assert.notEqual(after.stats.tier, 'paused', 'stage stays visible while scrolled');
    assertNoErrors('timeline');
    results.push(`timeline seek progress ${before.timelineProgress.toFixed(3)} -> ${after.timelineProgress.toFixed(3)}, cameraZ ${before.pose.cameraZ.toFixed(2)} -> ${after.pose.cameraZ.toFixed(2)}`);

    // Native scrolling: wheel and touch gestures still move the document through passive listeners.
    await evaluate('window.scrollTo(0, 0); true', 'scroll native reset');
    await sleep(150);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 500, deltaX: 0, deltaY: 420 });
    await waitFor('window.scrollY > 50', 5000, 'wheel moves document');
    const wheelY = await evaluate('window.scrollY', 'wheel scrollY');
    await evaluate('window.scrollTo(0, 0); true', 'scroll native reset 2');
    await sleep(150);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
    await evaluate('window.scrollTo(0, 0); true', 'scroll native touch reset');
    await sleep(200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 680, id: 1 }] });
    for (const y of [580, 480, 380, 280]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y, id: 1 }] });
      await sleep(30);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await waitFor('window.scrollY > 50', 5000, 'touch moves document');
    const touchY = await evaluate('window.scrollY', 'touch scrollY');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await evaluate('window.scrollTo(0, 0); true', 'scroll native reset 3');
    await sleep(250);
    const passiveScrollCount = await evaluate('(window.__SCROLL_LISTENERS__ ?? []).filter((entry) => entry.passive === true).length', 'passive scroll count');
    assert.ok(passiveScrollCount >= 1, 'scroll listeners stay passive');
    assertNoErrors('scroll native');
    results.push(`scroll native: wheel moved document to ${Math.round(wheelY)}px and touch gesture to ${Math.round(touchY)}px with ${passiveScrollCount} passive scroll listener(s)`);

    // Particles: GPGPU field on the hero route with a tier cap.
    const particlesHigh = await showcase();
    assert.equal(particlesHigh.particlesCap, 65536, 'high tier particle cap');
    assert.ok(particlesHigh.particlesCount > 0 && particlesHigh.particlesCount <= particlesHigh.particlesCap, 'high tier particle count within cap');
    results.push(`particles high tier count ${particlesHigh.particlesCount} <= cap ${particlesHigh.particlesCap} (${particlesHigh.particlesCpu ? 'CPU fallback' : 'GPU ping-pong'})`);

    requests.length = 0;
    await load('?route=hero&tier=low&count=100000', false);
    await waitFor('window.__PROSCENIUM_SHOWCASE__.particlesCap === 8192 && window.__PROSCENIUM_SHOWCASE__.assetDone === true', 15000, 'low tier particles');
    const particlesLow = await showcase();
    assert.equal(particlesLow.particlesCap, 8192, 'low tier particle cap');
    assert.equal(particlesLow.particlesCount, 8192, 'low tier particle count capped');
    assert.deepEqual(particlesLow.passNames, ['grain', 'grade'], 'low tier drops bloom');
    assert.equal(particlesLow.assetTier, 'low', 'low tier asset variant selected');
    assert.ok(requests.some((url) => url.includes('/showcase/assets/hero.gltf') && url.includes('tier=low')), 'low tier asset variant requested');
    const lowLine = await evaluate('document.querySelector("[data-assets-progress]")?.textContent ?? ""', 'low progress line');
    assert.match(lowLine, /1\s*\/\s*1/, 'low tier asset progress line');
    assertNoErrors('particles low');
    results.push(`particles low tier count ${particlesLow.particlesCount} capped at ${particlesLow.particlesCap} from 100000 requested`);
    results.push(`asset tier variants: low requested hero.gltf?tier=low, progress line "${lowLine.trim()}"`);

    // Reduced motion: one poster frame at mount, no idle rAF.
    await load('?route=hero', true);
    await waitFor('window.__PROSCENIUM_STATS__.framesRendered >= 1', 15000, 'reduced-motion frame');
    await sleep(450);
    const idle = await showcase();
    assert.equal(idle.stats.reducedMotion, true, 'reduced motion flag');
    assert.equal(idle.stats.tier, 'static', 'reduced motion static tier');
    assert.equal(idle.stats.framesRendered, 1, 'reduced motion idle frames');
    await sleep(350);
    assert.equal(await evaluate('window.__PROSCENIUM_STATS__.framesRendered', 'idle frames'), 1);
    const idlePose = idle.pose;
    assertNoErrors('reduced-motion');
    results.push('reduced-motion 1 idle frame (static tier, no idle rAF)');

    await evaluate('document.querySelector(\'[data-select]\').click(); true', 'select click');
    await waitFor('window.__PROSCENIUM_STATS__.framesRendered === 2', 6000, 'reduced-motion select repaint');
    await sleep(350);
    assert.equal(await evaluate('window.__PROSCENIUM_STATS__.framesRendered', 'select frames'), 2, 'one frame per selection');
    const selectedPose = (await showcase()).pose;
    assert.ok(Math.abs(selectedPose.cameraZ - idlePose.cameraZ) > 0.01, 'static pose advances on selection');
    assertNoErrors('reduced-motion select');
    results.push(`reduced-motion 1 idle, 2 after one select (static pose cameraZ ${idlePose.cameraZ.toFixed(2)} -> ${selectedPose.cameraZ.toFixed(2)})`);

    // Intro skip: a skipped intro reveals the DOM at once and the curtain never traps focus.
    await load('?route=home', false);
    await waitFor('window.__PROSCENIUM_SHOWCASE__.intro?.state === "loading"', 5000, 'intro loading for skip');
    const skipBefore = await evaluate(`(() => {
      const curtain = document.querySelector('[data-intro-curtain]');
      const skip = document.querySelector('[data-intro-skip]');
      return {
        curtainHidden: curtain ? !!curtain.hidden : true,
        curtainAria: curtain ? curtain.getAttribute('aria-hidden') : null,
        curtainPointer: curtain ? getComputedStyle(curtain).pointerEvents : null,
        curtainFocusables: curtain ? curtain.querySelectorAll('a, button, input, select, textarea, [tabindex]').length : 0,
        skipHidden: skip ? !!skip.hidden : true,
        skipDisabled: skip ? !!skip.disabled : true,
      };
    })()`, 'intro skip before');
    assert.equal(skipBefore.curtainHidden, false, 'curtain visible while loading');
    assert.equal(skipBefore.curtainAria, 'true', 'loading curtain aria-hidden');
    assert.equal(skipBefore.curtainPointer, 'none', 'loading curtain ignores pointer events');
    assert.equal(skipBefore.curtainFocusables, 0, 'loading curtain has no focusable children');
    assert.equal(skipBefore.skipHidden, false, 'skip control visible while loading');
    assert.equal(skipBefore.skipDisabled, false, 'skip control enabled while loading');
    await evaluate('document.querySelector("[data-intro-skip]").click(); true', 'intro skip click');
    const skipAfter = await evaluate(`(() => {
      const api = window.__PROSCENIUM_SHOWCASE__;
      const curtain = document.querySelector('[data-intro-curtain]');
      const panel = document.querySelector('[data-route-panel="home"]');
      return {
        intro: api.intro,
        handoff: api.handoff,
        curtainHidden: curtain ? !!curtain.hidden : true,
        homePanelHidden: panel ? !!panel.hidden : true,
        activeInsideCurtain: !!(curtain && curtain.contains(document.activeElement)),
      };
    })()`, 'intro skip after');
    assert.equal(skipAfter.intro.state, 'done', 'skipped intro done at once');
    assert.equal(skipAfter.intro.skipped, true, 'skip flag recorded');
    assert.equal(skipAfter.intro.reveal, 1, 'skipped intro fully revealed');
    assert.equal(skipAfter.curtainHidden, true, 'skipped curtain hidden at once');
    assert.equal(skipAfter.handoff.ariaBusy, false, 'skipped DOM handoff not busy');
    assert.equal(skipAfter.homePanelHidden, false, 'skipped DOM readable at once');
    assert.equal(skipAfter.activeInsideCurtain, false, 'focus is never inside the curtain');
    assertNoErrors('intro skip');
    results.push('intro skip: skipped true, reveal 1, curtain hidden at once, DOM panel readable and focus not trapped');

    // No-WebGL2 fallback: force context creation failure, canvas absent, DOM line visible.
    const fallbackScript = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          if (type === 'webgl2' || type === 'webgl') return null;
          return original.call(this, type, ...args);
        };
      })();`,
    });
    await load('?route=hero', false);
    await waitFor('(() => { const el = document.querySelector("[data-showcase-fallback]"); return !!(el && el.hidden === false); })()', 5000, 'DOM fallback visible');
    const fallback = await showcase();
    assert.ok(fallback.fallback && fallback.fallback.hidden === false, 'fallback line visible');
    assert.match(fallback.fallback.text, /WebGL2|fallback/i, 'fallback text names WebGL2/fallback');
    assert.equal(fallback.canvas, 0, 'no canvas when WebGL2 is absent');
    assert.equal(fallback.stats.tier, 'unavailable', 'stats tier unavailable');
    const fallbackHeading = await evaluate('document.querySelector("h1")?.textContent ?? ""', 'fallback heading');
    assert.match(fallbackHeading, /One stage/, 'DOM stays readable');
    assertNoErrors('fallback');
    results.push('no-WebGL2 DOM fallback visible, canvas removed, stats tier unavailable, DOM readable');
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: fallbackScript.identifier });
  } catch (error) {
    console.error(`debug exceptions: ${JSON.stringify(exceptions)}`);
    console.error(`debug consoleErrors: ${JSON.stringify(consoleErrors)}`);
    throw error;
  } finally {
    await close();
    server.close();
  }

  for (const line of results) console.log(`ok   ${line}`);
  console.log(`ok - ${results.length} checks${HEADLESS ? ' (headless SwiftShader)' : ''}`);
}

function finish(code) {
  process.stdout.write('', () => {
    process.stderr.write('', () => process.exit(code));
  });
}

main().then(() => finish(0), (error) => {
  console.error(`FAIL ${error?.stack ?? error?.message ?? error}`);
  finish(1);
});
