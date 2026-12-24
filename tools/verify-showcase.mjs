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

    // Hero route: PBR hero loaded through the app-side GLTFLoader, environment helper called,
    // procedural backdrop present and the high-tier post chain through passesFor.
    await load('?route=hero', false);
    await waitFor('window.__PROSCENIUM_SHOWCASE__.heroLoaded === true', 15000, 'hero gltf loaded');
    await waitFor('window.__PROSCENIUM_STATS__.framesRendered >= 2', 20000, 'hero frames');
    await sleep(300);
    const heroState = await showcase();
    assert.equal(heroState.route, 'hero', 'hero route');
    assert.equal(heroState.heroLoaded, true, 'hero PBR gltf loaded');
    assert.equal(heroState.envHelperCalled, true, 'environment helper called');
    assert.equal(heroState.backdrop, true, 'procedural shader backdrop');
    assert.deepEqual(heroState.passNames, ['bloom', 'grain', 'grade'], 'high tier passesFor order');
    assert.ok(heroState.frames >= 2, 'hero rendered frames');
    assert.ok(heroState.drawCalls >= 1, 'hero draw calls');
    assertNoErrors('hero');
    results.push(`hero route PBR gltf loaded, environment helper called (applied ${heroState.envApplied}), backdrop shader, passes ${heroState.passNames.join(' -> ')}`);

    // No console errors across a normal run (exceptions and console.error).
    results.push('console no uncaught exceptions or console errors on the hero route');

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
    assertNoErrors('reduced-motion');
    results.push('reduced-motion 1 idle frame (static tier, no idle rAF)');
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
