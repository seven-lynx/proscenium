import assert from 'node:assert/strict';
import test from 'node:test';
import { createAssetRegistry } from '../src/assets/index.js';
import { mountStage } from '../src/stage.js';

function target() {
  const map = new Map();
  return {
    addEventListener(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      map.get(type)?.delete(fn);
    },
    emit(type, event = {}) {
      for (const fn of [...(map.get(type) ?? [])]) fn(event);
    },
    listenerCount() {
      let count = 0;
      for (const set of map.values()) count += set.size;
      return count;
    },
  };
}

function makeEnv() {
  const log = [];
  const raf = new Map();
  let rafSeq = 0;
  let io = null;
  let limits = { maxTextureSize: 8192, maxTextureUnits: 16 };
  const pauseButton = Object.assign(target(), {
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = String(value); },
  });
  const gl = {
    getParameter(p) {
      if (p === 0x0d33) return limits.maxTextureSize;
      if (p === 0x8872) return limits.maxTextureUnits;
      return 0;
    },
    getExtension() { return null; },
  };
  let canvas = null;
  canvas = Object.assign(target(), {
    attributes: {},
    parentNode: null,
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getContext(type) { return type === 'webgl2' ? gl : null; },
  });
  const heading = { textContent: 'One DOM' };
  const doc = Object.assign(target(), {
    hidden: false,
    documentElement: {},
    defaultView: null,
    createElement() { return canvas; },
    querySelector(selector) { return selector === '[data-stage-pause]' ? pauseButton : null; },
  });
  const mql = Object.assign(target(), { matches: false });
  const win = Object.assign(target(), {
    devicePixelRatio: 1,
    performance: { now: () => 0 },
    matchMedia() { return mql; },
    requestAnimationFrame(callback) { const id = ++rafSeq; raf.set(id, callback); return id; },
    cancelAnimationFrame(id) { raf.delete(id); },
    IntersectionObserver: class {
      constructor(callback) { this.callback = callback; io = this; }
      observe() {}
      disconnect() { log.push('io.disconnect'); }
    },
  });
  doc.defaultView = win;
  const root = Object.assign(target(), {
    ownerDocument: doc,
    children: [heading],
    querySelector(selector) { return selector === '[data-stage-pause]' ? pauseButton : null; },
    getBoundingClientRect() { return { width: 1200, height: 800 }; },
    appendChild(child) { this.children.push(child); child.parentNode = this; log.push('canvas.append'); },
    removeChild(child) {
      this.children = this.children.filter((item) => item !== child);
      child.parentNode = null;
      log.push('canvas.remove');
    },
  });
  const renderer = {
    dispose() { log.push('renderer.dispose'); },
    forceContextLoss() { log.push('renderer.forceContextLoss'); },
    render() {},
    getContext() { return gl; },
  };
  return {
    log, raf, gl, canvas, doc, win, root, pauseButton, heading,
    io: () => io,
    renderer,
    setLimits(next) { limits = next; },
    async tick() { await new Promise((resolve) => setTimeout(resolve, 0)); },
  };
}

function fakeAssets(log) {
  const loader = async (url) => {
    log.push(`load:${url}`);
    return { url, dispose() { log.push(`dispose:${url}`); } };
  };
  return createAssetRegistry({ loader, tier: 'high' });
}

function mount(env, options = {}) {
  const log = env.log;
  const setupCalls = [];
  const handle = mountStage(env.root, {
    renderer: env.renderer,
    sceneFor() { return { scene: {}, camera: {} }; },
    setup(args) {
      setupCalls.push(args);
      return {
        update() { log.push('update'); },
        dispose() { log.push('setup.dispose'); },
      };
    },
    ...options,
  });
  return { handle, setupCalls };
}

test('mountStage passes the caller assets registry to setup and disposes it on destroy', async () => {
  const env = makeEnv();
  const assets = fakeAssets(env.log);
  await assets.load('hero', { url: 'hero.glb' });
  env.log.length = 0;

  const { handle, setupCalls } = mount(env, { assets });
  assert.equal(setupCalls.length, 1);
  assert.equal(setupCalls[0].assets, assets);

  env.log.length = 0;
  handle.destroy();
  assert.deepEqual(env.log, [
    'setup.dispose',
    'dispose:hero.glb',
    'renderer.dispose',
    'renderer.forceContextLoss',
    'canvas.remove',
    'io.disconnect',
  ]);
  assert.deepEqual(assets.keys(), []);
  assert.equal(assets.progress().loaded, 0);
});

test('forced context loss disposes GPU handles and restore re-runs loaders with the new tier variant', async () => {
  const env = makeEnv();
  const assets = fakeAssets(env.log);
  await assets.load('hero', { variants: { high: 'hero-high.glb', low: 'hero-low.glb' } });
  env.log.length = 0;

  const { handle } = mount(env, { assets });
  env.canvas.emit('webglcontextlost', { preventDefault() { env.prevented = true; } });
  assert.equal(env.prevented, true);
  assert.equal(handle.stats().contextLost, true);
  assert.equal(handle.stats().tier, 'unavailable');
  assert.deepEqual(assets.keys(), []);
  assert.ok(env.log.includes('dispose:hero-high.glb'));
  assert.ok(env.root.children.includes(env.canvas), 'canvas stays mounted across context loss');

  env.setLimits({ maxTextureSize: 1024, maxTextureUnits: 4 });
  env.canvas.emit('webglcontextrestored');
  await env.tick();
  assert.ok(env.log.includes('load:hero-low.glb'), 'restore reloads the tier variant');
  assert.deepEqual(assets.keys(), ['hero']);
  assert.equal(handle.stats().contextLost, false);
  assert.equal(handle.stats().tier, 'low');
  assert.equal(handle.stats().quality, 'low');
  handle.destroy();
});

test('pageshow persisted re-validates tier and reloads the selected variant', async () => {
  const env = makeEnv();
  const assets = fakeAssets(env.log);
  await assets.load('hero', { variants: { high: 'hero-high.glb', low: 'hero-low.glb' } });
  const { handle } = mount(env, { assets });
  env.log.length = 0;

  env.setLimits({ maxTextureSize: 1024, maxTextureUnits: 4 });
  env.win.emit('pageshow', { persisted: true });
  await env.tick();
  assert.equal(handle.stats().tier, 'low');
  assert.ok(env.log.includes('load:hero-low.glb'));
  assert.deepEqual(assets.keys(), ['hero']);
  handle.destroy();
});

test('a failed load leaves the DOM readable and the stage rendering', async () => {
  const env = makeEnv();
  const assets = createAssetRegistry({
    tier: 'high',
    loader: async () => { throw new Error('missing asset'); },
  });
  const { handle } = mount(env, { assets });
  const result = await assets.load('missing', { url: 'missing.glb' });
  assert.equal(result, null);
  assert.deepEqual(assets.progress(), { loaded: 0, failed: 1, total: 1, pending: 0 });
  assert.equal(env.root.children[0], env.heading);
  assert.equal(env.heading.textContent, 'One DOM');
  assert.ok(env.root.children.includes(env.canvas));
  const queued = [...env.raf.values()];
  for (const callback of queued) callback(16);
  assert.ok(handle.stats().frames >= 1);
  assert.notEqual(handle.stats().reason, 'missing asset');
  handle.destroy();
  assert.equal(env.heading.textContent, 'One DOM');
});
