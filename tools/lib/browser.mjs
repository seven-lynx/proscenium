// A small Chrome DevTools Protocol client for the site checks: launch with the real GPU, one
// fresh profile per run, a spare debugging port, and just enough of the protocol for a page
// probe, a screenshot and a console error. No dependency.

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
  ].filter(Boolean);
  for (const candidate of candidates) if (existsSync(candidate)) return candidate;
  throw new Error('Chrome not found: set CHROME_PATH');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.next = 1;
    this.pending = new Map();
    this.listeners = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      } else if (message.method) {
        for (const handler of this.listeners.get(message.method) ?? []) handler(message.params);
      }
    });
  }

  send(method, params = {}) {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, handler) {
    const list = this.listeners.get(method) ?? [];
    list.push(handler);
    this.listeners.set(method, list);
  }

  async evaluate(expression, { awaitPromise = true } = {}) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description
        ?? result.exceptionDetails.text
        ?? 'evaluate threw';
      throw new Error(detail);
    }
    return result.result?.value;
  }

  async waitFor(expression, timeout = 15000, label = expression) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const value = await this.evaluate(expression);
      if (value) return value;
      await sleep(50);
    }
    throw new Error(`timed out waiting for ${label}`);
  }
}

export async function launch({
  port = 0,
  width = 1440,
  height = 900,
  dpr = 1.75,
  headless = true,
  extraFlags = [],
} = {}) {
  const chrome = findChrome();
  const userDir = mkdtempSync(path.join(tmpdir(), 'interval-chrome-'));
  const args = [
    headless ? '--headless=new' : '',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--use-angle=d3d11',
    '--use-gl=angle',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    `--window-size=${width},${height}`,
    ...extraFlags,
  ].filter(Boolean);
  const proc = spawn(chrome, args, { stdio: 'ignore' });
  const portFile = path.join(userDir, 'DevToolsActivePort');
  let debugPort = 0;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (existsSync(portFile)) {
      const first = readFileSync(portFile, 'utf8').split(/\r?\n/)[0];
      if (first && Number(first) > 0) {
        debugPort = Number(first);
        break;
      }
    }
    await sleep(50);
  }
  if (!debugPort) {
    proc.kill();
    throw new Error('Chrome did not open a DevTools port');
  }
  let target = null;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      target = list.find((entry) => entry.type === 'page');
      if (target) break;
    } catch {
      // The endpoint is not up yet; the loop is the wait.
    }
    await sleep(50);
  }
  if (!target) {
    proc.kill();
    throw new Error('Chrome opened no page target');
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('DevTools socket failed')), { once: true });
  });
  const cdp = new Cdp(socket);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');
  // Headless pages are not the focused window, so `:focus` never matches even when an element
  // is document.activeElement. Focus emulation makes the ring a real measurement.
  try {
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  } catch {
    // An engine without the command still runs; the review will say the ring was not seen.
  }
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile: width < 700,
    screenWidth: width,
    screenHeight: height,
  });
  const consoleErrors = [];
  cdp.on('Log.entryAdded', ({ entry }) => {
    if (entry.level === 'error') consoleErrors.push(entry.text);
  });
  cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    consoleErrors.push(exceptionDetails.exception?.description
      ?? exceptionDetails.text
      ?? 'exception');
  });

  return {
    cdp,
    port: debugPort,
    consoleErrors,
    async navigate(url, { waitFor = 'document.readyState === "complete"' } = {}) {
      await cdp.send('Page.navigate', { url });
      await cdp.waitFor(waitFor, 20000, url);
    },
    async screenshot(file) {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      const { writeFileSync, mkdirSync } = await import('node:fs');
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(data, 'base64'));
      return file;
    },
    async close() {
      try { socket.close(); } catch { /* already closed */ }
      proc.kill();
      await sleep(150);
      try { rmSync(userDir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows may hold a file */ }
    },
  };
}
