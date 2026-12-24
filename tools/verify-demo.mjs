#!/usr/bin/env node
// Verify the Proscenium demo bench for correctness only: bundle bytes, reduced-motion frames,
// pause, visibility, forced context loss and network requests. `--headless` runs Chromium's
// SwiftShader path for CI; the same checks pass on a local GPU. Performance is measured by
// `tools/measure-demo.mjs`, never here.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { brotliCompressSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const ARGS = new Set(process.argv.slice(2));
const HEADLESS = ARGS.has('--headless');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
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
  const userDir = mkdtempSync(path.join(tmpdir(), 'proscenium-verify-'));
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

function checkBytes() {
  const names = ['bench.js', 'bench-2d.js', 'proscenium.js', 'assets.js', 'post.js', 'particles.js'];
  const missing = names.filter((name) => !existsSync(path.join(ROOT, 'demo', 'dist', name)));
  if (missing.length > 0) {
    throw new Error(`missing demo/dist/${missing.join(', demo/dist/')}; run node tools/build-demo.mjs first`);
  }
  const size = (name) => {
    const bytes = readFileSync(path.join(ROOT, 'demo', 'dist', name));
    return { raw: bytes.length, brotli: brotliCompressSync(bytes).length };
  };
  const bench = size('bench.js');
  const control = size('bench-2d.js');
  const glue = size('proscenium.js');
  const post = size('post.js');
  const particles = size('particles.js');
  const totalLimit = 150 * 1024;
  const glueLimit = 4.5 * 1024;
  const total = bench.brotli + control.brotli;
  assert.ok(total <= totalLimit, `total demo brotli ${total} > ${totalLimit}`);
  assert.ok(glue.brotli <= glueLimit, `glue brotli ${glue.brotli} > ${glueLimit}`);
  assert.ok(post.brotli <= totalLimit, `post arm brotli ${post.brotli} > ${totalLimit}`);
  assert.ok(particles.brotli <= totalLimit, `particles arm brotli ${particles.brotli} > ${totalLimit}`);
  return {
    total: `bytes total ${total.toLocaleString('en-US')} B brotli <= ${totalLimit.toLocaleString('en-US')} (bench.js ${bench.brotli.toLocaleString('en-US')} + bench-2d.js ${control.brotli.toLocaleString('en-US')})`,
    glue: `bytes glue ${glue.brotli.toLocaleString('en-US')} B brotli <= ${glueLimit.toLocaleString('en-US')} (proscenium.js)`,
    post: `bytes post ${post.brotli.toLocaleString('en-US')} B brotli <= ${totalLimit.toLocaleString('en-US')} (post.js)`,
    particles: `bytes particles ${particles.brotli.toLocaleString('en-US')} B brotli <= ${totalLimit.toLocaleString('en-US')} (particles.js)`,
    glueBytes: glue.brotli,
    postBytes: post.brotli,
    particlesBytes: particles.brotli,
  };
}

function jsFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...jsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) found.push(full);
  }
  return found;
}

function checkShaderPath() {
  const bench = readFileSync(path.join(ROOT, 'demo', 'bench.js'), 'utf8');
  assert.match(bench, /RawShaderMaterial/);
  assert.ok(!/ShaderMaterial/.test(bench.replace(/RawShaderMaterial/g, '')), 'demo/bench.js must use RawShaderMaterial only');
  assert.ok(!/three\/addons/.test(bench), 'demo/bench.js must not import three/addons');
  assert.match(bench, /PASS_COUNT\s*=\s*3/);
  for (const file of jsFiles(path.join(ROOT, 'src'))) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!/three\/addons\//.test(text), `${path.relative(ROOT, file)} must not import three/addons`);
  }
  const assetsDemo = readFileSync(path.join(ROOT, 'demo', 'assets.js'), 'utf8');
  assert.match(assetsDemo, /three\/addons\/loaders\/GLTFLoader\.js/, 'the assets demo keeps GLTFLoader app-side');
  const postDemo = readFileSync(path.join(ROOT, 'demo', 'post.js'), 'utf8');
  assert.match(postDemo, /passesFor\(/, 'the post demo arm selects passes through passesFor(tier)');
  assert.ok(!/three\/addons/.test(postDemo), 'demo/post.js must not import three/addons');
  const particlesDemo = readFileSync(path.join(ROOT, 'demo', 'particles.js'), 'utf8');
  assert.match(particlesDemo, /createParticles\(/, 'the particles demo arm uses createParticles');
  assert.ok(!/three\/addons/.test(particlesDemo), 'demo/particles.js must not import three/addons');
  return 'shader path RawShaderMaterial only (3 full-screen passes), src has no three/addons; demo assets GLTFLoader app-side; post demo uses passesFor; particles demo uses createParticles';
}

async function main() {
  const results = [];
  const bytes = checkBytes();
  results.push(bytes.total);
  results.push(bytes.glue);
  results.push(bytes.post);
  results.push(bytes.particles);
  results.push(checkShaderPath());

  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const { cdp, close } = await launchBrowser();
  const exceptions = [];
  const requests = [];
  cdp.on('Runtime.exceptionThrown', (event) => {
    const details = event.exceptionDetails ?? {};
    exceptions.push(details.exception?.description ?? details.text ?? 'uncaught exception');
  });
  cdp.on('Network.requestWillBeSent', (event) => {
    const url = event.request?.url ?? '';
    if (/^https?:/i.test(url)) requests.push(url);
  });
  const assertNoExceptions = (context) => {
    assert.deepEqual(exceptions, [], `${context}: uncaught page error`);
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
  const stats = async () => evaluate(`(() => {
    const current = window.__PROSCENIUM_STATS__;
    return current ? JSON.parse(JSON.stringify(current)) : null;
  })()`, 'stats');
  const waitFor = async (expression, timeout, label) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      const value = await evaluate(expression, label);
      if (value) return value;
      await sleep(60);
    }
    throw new Error(`timeout waiting for ${label}`);
  };
  const load = async (arm, reduced, extra = '') => {
    exceptions.length = 0;
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }],
    });
    await cdp.send('Page.navigate', { url: `${base}/demo/index.html?arm=${arm}${extra}` });
    await waitFor('document.readyState === "complete"', 10000, `${arm} document ready`);
    await waitFor('(() => { const s = window.__PROSCENIUM_STATS__; return !!(s && typeof s === "object"); })()', 10000, `${arm} stats ready`);
  };

  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    // Network: both arms must load only the page and their own local bundle.
    requests.length = 0;
    await load('webgl', false);
    await waitFor('window.__PROSCENIUM_STATS__.framesRendered >= 1', 20000, 'webgl network frame');
    await load('2d', false);
    await waitFor('window.__PROSCENIUM_STATS__.framesRendered >= 1', 20000, '2d network frame');
    const allowed = new Set([
      `${base}/demo/index.html`,
      `${base}/demo/dist/bench.js`,
      `${base}/demo/dist/bench-2d.js`,
    ]);
    const unexpected = [...new Set(requests)].filter((url) => !allowed.has(url.split('?')[0]));
    assert.deepEqual(unexpected, [], 'asset or external network request');
    assert.ok(requests.length >= 4, `expected page + bundle requests, got ${requests.length}`);
    assertNoExceptions('network');
    results.push(`network ${requests.length} request(s), local page and bundles only, no external or asset requests`);

    // Reduced motion: one poster frame at mount, one more per selection, no idle rAF.
    for (const arm of ['webgl', '2d']) {
      await load(arm, true);
      await sleep(450);
      const idle = await stats();
      assert.equal(idle.reducedMotion, true, `${arm} reducedMotion`);
      assert.equal(idle.tier, 'static', `${arm} static tier`);
      assert.equal(idle.framesRendered, 1, `${arm} reduced motion idle frames`);
      await sleep(350);
      assert.equal((await stats()).framesRendered, 1, `${arm} idle rAF stayed off`);
      await evaluate(`document.querySelector('[data-select]').click(); true`, 'select click');
      await waitFor('window.__PROSCENIUM_STATS__.framesRendered === 2', 6000, `${arm} select repaint`);
      await sleep(350);
      assert.equal((await stats()).framesRendered, 2, `${arm} still 2 after one select`);
      assertNoExceptions(`${arm} reduced-motion`);
      results.push(`reduced-motion ${arm} 1 idle, 2 after one select`);
    }

    // Pause: aria-pressed and frame counting stop within one frame; release resumes.
    for (const arm of ['webgl', '2d']) {
      await load(arm, false);
      await waitFor('window.__PROSCENIUM_STATS__.framesRendered >= 3', 20000, `${arm} running frames`);
      await evaluate(`document.querySelector('[data-stage-pause]').click(); true`, 'pause click');
      await waitFor('window.__PROSCENIUM_STATS__.paused === true', 3000, `${arm} paused state`);
      const paused = await stats();
      assert.equal(paused.tier, 'paused', `${arm} paused tier`);
      assert.equal(await evaluate(`document.querySelector('[data-stage-pause]').getAttribute('aria-pressed')`), 'true');
      await sleep(120);
      const frozen = (await stats()).framesRendered;
      await sleep(450);
      assert.equal((await stats()).framesRendered, frozen, `${arm} frames stopped while paused`);
      await evaluate(`document.querySelector('[data-stage-pause]').click(); true`, 'resume click');
      await waitFor('window.__PROSCENIUM_STATS__.paused === false', 3000, `${arm} resumed state`);
      assert.equal(await evaluate(`document.querySelector('[data-stage-pause]').getAttribute('aria-pressed')`), 'false');
      await waitFor(`window.__PROSCENIUM_STATS__.framesRendered > ${frozen}`, 15000, `${arm} frames resumed`);
      assertNoExceptions(`${arm} pause`);
      results.push(`pause ${arm} aria-pressed toggles, frames ${frozen} -> stop -> resume`);
    }

    // Visibility: hidden stops the loop; visible resumes with a clamped delta.
    for (const arm of ['webgl', '2d']) {
      await load(arm, false);
      await waitFor('window.__PROSCENIUM_STATS__.framesRendered >= 3', 20000, `${arm} visibility frames`);
      await evaluate(`(() => {
        window.__TEST_HIDDEN__ = false;
        Object.defineProperty(document, 'hidden', { configurable: true, get() { return window.__TEST_HIDDEN__; } });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get() { return window.__TEST_HIDDEN__ ? 'hidden' : 'visible'; } });
        return true;
      })()`, 'override hidden');
      await evaluate(`(() => { window.__TEST_HIDDEN__ = true; document.dispatchEvent(new Event('visibilitychange')); return true; })()`, 'hide');
      await waitFor('window.__PROSCENIUM_STATS__.hidden === true', 3000, `${arm} hidden state`);
      assert.equal((await stats()).tier, 'paused', `${arm} hidden tier`);
      await sleep(120);
      const frozen = (await stats()).framesRendered;
      await sleep(450);
      assert.equal((await stats()).framesRendered, frozen, `${arm} frames stopped while hidden`);
      await evaluate(`(() => { window.__TEST_HIDDEN__ = false; document.dispatchEvent(new Event('visibilitychange')); return true; })()`, 'show');
      await waitFor('window.__PROSCENIUM_STATS__.hidden === false', 3000, `${arm} visible state`);
      await waitFor(`window.__PROSCENIUM_STATS__.framesRendered >= ${frozen + 2}`, 20000, `${arm} visible frames`);
      const resumed = await stats();
      assert.ok(resumed.lastDelta <= 0.05 + 1e-9, `${arm} lastDelta ${resumed.lastDelta} <= 0.05`);
      assertNoExceptions(`${arm} visibility`);
      results.push(`visibility ${arm} frames ${frozen} -> stop -> resume, lastDelta ${resumed.lastDelta.toFixed(4)} <= 0.05`);
    }

    // Forced context loss: canvas removed, DOM stays readable, no uncaught error.
    await load('webgl', false);
    await waitFor('window.__PROSCENIUM_STATS__.framesRendered >= 3', 20000, 'context-loss frames');
    assert.equal((await stats()).drawCalls, 3, 'webgl frames draw 3 passes');
    exceptions.length = 0;
    const lost = await evaluate(`(() => {
      const canvas = document.querySelector('#stage canvas');
      if (!canvas) return 'no-canvas';
      const gl = canvas.getContext('webgl2');
      const extension = gl && gl.getExtension('WEBGL_lose_context');
      if (!extension) return 'no-extension';
      window.__LOSE_ERROR__ = null;
      try { extension.loseContext(); } catch (error) { window.__LOSE_ERROR__ = String(error); }
      return 'lost';
    })()`, 'lose context');
    assert.equal(lost, 'lost', 'WEBGL_lose_context extension available');
    await waitFor('!document.querySelector("#stage canvas")', 5000, 'canvas removed after context loss');
    const afterLoss = await stats();
    assert.equal(afterLoss.contextLost, true, 'contextLost');
    assert.equal(afterLoss.destroyed, true, 'destroyed after loss');
    assert.equal(afterLoss.tier, 'unavailable', 'tier unavailable after loss');
    const dom = await evaluate(`(() => ({
      heading: document.querySelector('h1')?.textContent ?? '',
      selects: document.querySelectorAll('[data-select]').length,
      stageChildren: document.querySelector('#stage')?.children.length ?? -1,
      loseError: window.__LOSE_ERROR__ ?? null,
    }))()`, 'dom state');
    assert.match(dom.heading, /One DOM/, 'DOM stays readable');
    assert.equal(dom.selects, 4, 'controls stay in the DOM');
    assert.equal(dom.stageChildren, 0, 'canvas removed from the root');
    assert.equal(dom.loseError, null, 'loseContext threw nothing');
    assertNoExceptions('context-loss');
    results.push('context-loss webgl canvas removed, tier unavailable, DOM readable, no uncaught error');

    // Assets arm: committed glTF through the app-side GLTFLoader, progress line, local-only
    // requests and disposal after destroy().
    requests.length = 0;
    await load('assets', false);
    await waitFor('window.__PROSCENIUM_ASSETS__ && window.__PROSCENIUM_ASSETS__.done === true', 20000, 'assets arm loaded');
    const assetState = await evaluate(`(() => {
      const a = window.__PROSCENIUM_ASSETS__;
      return {
        tier: a.tier,
        events: a.progressEvents.map((event) => ({ ...event })),
        line: document.querySelector('[data-assets-progress]')?.textContent ?? '',
        progress: a.registry.progress(),
        keys: a.registry.keys(),
        disposed: a.disposed,
      };
    })()`, 'assets state');
    assert.ok(Array.isArray(assetState.events) && assetState.events.length >= 3, 'assets arm reports progress events');
    assert.equal(assetState.events[0].loaded, 0, 'progress starts before loaded');
    assert.equal(assetState.events[1].pending, 1, 'progress reports the in-flight load');
    const lastEvent = assetState.events[assetState.events.length - 1];
    assert.equal(lastEvent.loaded, 1, 'progress ends loaded');
    assert.equal(lastEvent.total, 1, 'progress total');
    assert.equal(assetState.progress.loaded, 1, 'registry loaded count');
    assert.deepEqual(assetState.keys, ['hero'], 'registry keys');
    assert.match(assetState.line, /1\s*\/\s*1/, 'progress line shows loaded/total');
    assert.equal(assetState.tier, 'high', 'assets arm tier');
    assertNoExceptions('assets progress');
    results.push(`assets progress events ${assetState.events.map((event) => `${event.loaded}/${event.total}`).join(' -> ')}; line "${assetState.line.trim()}"`);

    const assetRequests = [...new Set(requests)];
    const assetAllowed = new Set([
      `${base}/demo/index.html`,
      `${base}/demo/dist/assets.js`,
      `${base}/demo/assets/triangle.gltf`,
    ]);
    const unexpectedAsset = assetRequests.filter((url) => !assetAllowed.has(url.split('?')[0]));
    assert.deepEqual(unexpectedAsset, [], 'assets arm network request beyond the committed asset');
    assert.ok(
      assetRequests.some((url) => url.split('?')[0] === `${base}/demo/assets/triangle.gltf` && url.includes('tier=high')),
      'assets arm requested the selected tier variant of the committed glTF',
    );
    results.push(`assets network ${assetRequests.length} request(s): page, bundled arm and committed glTF only`);

    const afterDestroy = await evaluate(`(() => {
      const a = window.__PROSCENIUM_ASSETS__;
      a.destroy();
      return { disposed: a.disposed, keys: a.registry.keys(), loaded: a.registry.progress().loaded };
    })()`, 'assets destroy');
    assert.ok(afterDestroy.disposed >= 1, 'assets destroy calls handle.dispose');
    assert.deepEqual(afterDestroy.keys, [], 'registry keys cleared after destroy');
    assert.equal(afterDestroy.loaded, 0, 'registry loaded cleared after destroy');
    assertNoExceptions('assets destroy');
    results.push(`assets destroy disposed ${afterDestroy.disposed} handle(s), registry keys empty`);

    // Post arm: high tier runs bloom/grain/grade over the point field; low tier drops bloom;
    // reduced-motion static paints exactly one post frame and stays idle.
    requests.length = 0;
    await load('post', false);
    await waitFor('(() => { const s = window.__PROSCENIUM_STATS__; const p = window.__PROSCENIUM_POST__; return !!(p && s && s.framesRendered >= 1); })()', 20000, 'post high frame');
    const postHigh = await evaluate(`(() => {
      const p = window.__PROSCENIUM_POST__;
      const s = window.__PROSCENIUM_STATS__;
      return { tier: p.tier, passes: p.passes, passCount: p.passCount, postFrames: p.postFrames, drawCalls: p.drawCalls, statTier: s.tier, frames: s.framesRendered };
    })()`, 'post high state');
    assert.equal(postHigh.tier, 'high', 'post arm high tier');
    assert.equal(postHigh.statTier, 'high', 'post arm stage tier on high');
    assert.equal(postHigh.passCount, 3, 'post arm high tier pass count');
    assert.deepEqual(postHigh.passes, ['bloom', 'grain', 'grade'], 'post arm high pass order');
    assert.ok(postHigh.postFrames >= 1, 'post arm rendered a post frame');
    assert.equal(postHigh.drawCalls, 4, 'post arm draws the scene plus three passes');
    assertNoExceptions('post high');
    results.push(`post high tier pass count ${postHigh.passCount} (${postHigh.passes.join(' -> ')}), drawCalls ${postHigh.drawCalls}`);

    const postRequests = [...new Set(requests)];
    const postAllowed = new Set([
      `${base}/demo/index.html`,
      `${base}/demo/dist/post.js`,
    ]);
    const unexpectedPost = postRequests.filter((url) => !postAllowed.has(url.split('?')[0]));
    assert.deepEqual(unexpectedPost, [], 'post arm network request beyond the page and its bundle');
    results.push(`post network ${postRequests.length} request(s): page and bundled post arm only`);

    await load('post', false, '&tier=low');
    await waitFor('(() => { const s = window.__PROSCENIUM_STATS__; const p = window.__PROSCENIUM_POST__; return !!(p && s && s.framesRendered >= 1); })()', 20000, 'post low frame');
    const postLow = await evaluate(`(() => {
      const p = window.__PROSCENIUM_POST__;
      return { tier: p.tier, passes: p.passes, passCount: p.passCount, postFrames: p.postFrames };
    })()`, 'post low state');
    assert.equal(postLow.tier, 'low', 'post arm low tier');
    assert.equal(postLow.passCount, 2, 'post arm low tier reduced pass count');
    assert.deepEqual(postLow.passes, ['grain', 'grade'], 'post arm low tier drops bloom');
    assertNoExceptions('post low');
    results.push(`post low tier reduced pass count ${postLow.passCount} (${postLow.passes.join(' -> ')}), bloom dropped`);

    await load('post', true);
    await waitFor('(() => { const s = window.__PROSCENIUM_STATS__; const p = window.__PROSCENIUM_POST__; return !!(p && s && s.framesRendered >= 1); })()', 20000, 'post static frame');
    await sleep(400);
    const postStatic = await evaluate(`(() => {
      const p = window.__PROSCENIUM_POST__;
      const s = window.__PROSCENIUM_STATS__;
      return { tier: p.tier, passes: p.passes, passCount: p.passCount, postFrames: p.postFrames, frames: s.framesRendered, reducedMotion: s.reducedMotion };
    })()`, 'post static state');
    assert.equal(postStatic.reducedMotion, true, 'post arm reduced motion');
    assert.equal(postStatic.tier, 'static', 'post arm static tier');
    assert.equal(postStatic.frames, 1, 'post arm reduced-motion idle frames');
    assert.equal(postStatic.postFrames, 1, 'post arm reduced-motion renders one post frame');
    assert.equal(postStatic.passCount, 2, 'post arm static drops bloom');
    await sleep(350);
    assert.equal(await evaluate('window.__PROSCENIUM_STATS__.framesRendered', 'post static frames'), 1);
    assert.equal(await evaluate('window.__PROSCENIUM_POST__.postFrames', 'post static post frames'), 1);
    assertNoExceptions('post static');
    results.push(`post reduced-motion static 1 post frame, ${postStatic.passCount} passes (${postStatic.passes.join(' -> ')})`);

    // Particles arm: high tier advects with curl noise (or the CPU fallback), low tier caps the
    // requested count at 8192, and destroy disposes the system and removes the canvas.
    requests.length = 0;
    await load('particles', false);
    await waitFor('(() => { const s = window.__PROSCENIUM_STATS__; const p = window.__PROSCENIUM_PARTICLES__; return !!(p && s && s.framesRendered >= 1); })()', 20000, 'particles high frame');
    const particlesHigh = await evaluate(`(() => {
      const p = window.__PROSCENIUM_PARTICLES__;
      const s = window.__PROSCENIUM_STATS__;
      return { tier: p.tier, cpu: p.cpu, count: p.count, cap: p.cap, frames: p.frames, mode: s.mode, statTier: s.tier, particlesCpu: s.particlesCpu };
    })()`, 'particles high state');
    assert.equal(particlesHigh.tier, 'high', 'particles arm high tier');
    assert.equal(particlesHigh.mode, 'particles', 'particles arm stats mode');
    assert.equal(particlesHigh.count, 4096, 'particles arm requested count');
    assert.equal(particlesHigh.cap, 65536, 'particles arm high cap');
    assert.equal(particlesHigh.cpu, particlesHigh.particlesCpu, 'particles stats mirror cpu fallback');
    assert.ok(particlesHigh.frames >= 1, 'particles arm rendered a frame');
    assertNoExceptions('particles high');
    results.push(`particles high tier count ${particlesHigh.count} <= cap ${particlesHigh.cap} (${particlesHigh.cpu ? 'CPU fallback' : 'GPU ping-pong'})`);

    const particleRequests = [...new Set(requests)];
    const particleAllowed = new Set([
      `${base}/demo/index.html`,
      `${base}/demo/dist/particles.js`,
    ]);
    const unexpectedParticles = particleRequests.filter((url) => !particleAllowed.has(url.split('?')[0]));
    assert.deepEqual(unexpectedParticles, [], 'particles arm network request beyond the page and its bundle');
    results.push(`particles network ${particleRequests.length} request(s): page and bundled particles arm only`);

    const particleDestroy = await evaluate(`(() => {
      const p = window.__PROSCENIUM_PARTICLES__;
      p.destroy();
      return { disposed: p.disposed, canvas: document.querySelectorAll('[data-stage-root] canvas').length };
    })()`, 'particles destroy');
    assert.ok(particleDestroy.disposed >= 1, 'particles destroy calls handle.dispose');
    assert.equal(particleDestroy.canvas, 0, 'particles destroy removes the canvas');
    assertNoExceptions('particles destroy');
    results.push(`particles destroy disposed ${particleDestroy.disposed} system(s), canvas removed`);

    await load('particles', false, '&tier=low&count=100000');
    await waitFor('(() => { const s = window.__PROSCENIUM_STATS__; const p = window.__PROSCENIUM_PARTICLES__; return !!(p && s && s.framesRendered >= 1); })()', 20000, 'particles low frame');
    const particlesLow = await evaluate(`(() => {
      const p = window.__PROSCENIUM_PARTICLES__;
      return { tier: p.tier, count: p.count, cap: p.cap, cpu: p.cpu };
    })()`, 'particles low state');
    assert.equal(particlesLow.tier, 'low', 'particles arm low tier');
    assert.equal(particlesLow.cap, 8192, 'particles arm low cap');
    assert.equal(particlesLow.count, 8192, 'particles arm caps a large request at 8192');
    assertNoExceptions('particles low');
    results.push(`particles low tier count ${particlesLow.count} capped at ${particlesLow.cap} from 100000 requested`);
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
  console.error(`FAIL ${error?.message ?? error}`);
  finish(1);
});
