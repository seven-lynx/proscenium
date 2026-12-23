import assert from 'node:assert/strict';
import test from 'node:test';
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

function makeLifecycleEnv({ webgl2 = true } = {}) {
  const log = [];
  const raf = new Map();
  const pauseButton = Object.assign(target(), {
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
  });
  let canvas = null;
  const gl = {
    getParameter(p) {
      if (p === 0x0d33) return 8192;
      if (p === 0x8872) return 16;
      return 0;
    },
    getExtension(name) {
      if (name === 'WEBGL_lose_context') {
        return {
          loseContext() {
            canvas.emit('webglcontextlost', { preventDefault() {} });
          },
        };
      }
      return null;
    },
  };
  canvas = Object.assign(target(), {
    attributes: {},
    parentNode: null,
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    getContext(type) {
      return webgl2 && type === 'webgl2' ? gl : null;
    },
  });
  const doc = Object.assign(target(), {
    hidden: false,
    documentElement: {},
    defaultView: null,
    createElement() {
      return canvas;
    },
    querySelector(selector) {
      return selector === '[data-stage-pause]' ? pauseButton : null;
    },
  });
  const mql = Object.assign(target(), { matches: true });
  let io = null;
  const win = Object.assign(target(), {
    devicePixelRatio: 1,
    performance: { now: () => 0 },
    matchMedia() {
      return mql;
    },
    requestAnimationFrame(callback) {
      raf.set(1, callback);
      return 1;
    },
    cancelAnimationFrame(id) {
      raf.delete(id);
    },
    IntersectionObserver: class {
      constructor(callback) {
        this.callback = callback;
        io = this;
      }
      observe(element) {
        this.element = element;
      }
      disconnect() {
        log.push('io.disconnect');
      }
    },
  });
  doc.defaultView = win;
  const root = Object.assign(target(), {
    ownerDocument: doc,
    children: [],
    querySelector(selector) {
      return selector === '[data-stage-pause]' ? pauseButton : null;
    },
    getBoundingClientRect() {
      return { width: 1200, height: 800 };
    },
    appendChild(child) {
      this.children.push(child);
      child.parentNode = this;
    },
    removeChild(child) {
      this.children = this.children.filter((item) => item !== child);
      child.parentNode = null;
      log.push('canvas.remove');
    },
  });
  const renderer = {
    dispose() {
      log.push('renderer.dispose');
    },
    forceContextLoss() {
      log.push('renderer.forceContextLoss');
    },
    render() {},
    getContext() {
      return gl;
    },
  };
  return { log, raf, gl, canvas, doc, win, root, pauseButton, mql, io: () => io, renderer };
}

function mount(env, options = {}) {
  return mountStage(env.root, {
    renderer: env.renderer,
    sceneFor() {
      return { scene: {}, camera: {} };
    },
    setup() {
      return {
        update() {},
        dispose() {
          env.log.push('setup.dispose');
        },
      };
    },
    ...options,
  });
}

function listenerTotal(env) {
  return env.root.listenerCount() + env.doc.listenerCount() + env.win.listenerCount()
    + env.canvas.listenerCount() + env.pauseButton.listenerCount() + env.mql.listenerCount();
}

test('destroy disposes in order and removes canvas, observers and listeners', () => {
  const env = makeLifecycleEnv();
  const handle = mount(env);
  assert.ok(listenerTotal(env) > 0);
  const start = env.log.length;

  handle.destroy();

  assert.deepEqual(env.log.slice(start), [
    'setup.dispose',
    'renderer.dispose',
    'renderer.forceContextLoss',
    'canvas.remove',
    'io.disconnect',
  ]);
  assert.equal(env.root.children.length, 0);
  assert.equal(env.io().disconnected, undefined);
  assert.equal(listenerTotal(env), 0);
  assert.equal(handle.stats().destroyed, true);
  handle.destroy();
  assert.equal(env.log.slice(start).length, 5);
});

test('forced WEBGL_lose_context creates no uncaught error and removes the canvas', () => {
  const env = makeLifecycleEnv();
  const handle = mount(env);
  const extension = env.gl.getExtension('WEBGL_lose_context');
  assert.doesNotThrow(() => extension.loseContext());
  const stats = handle.stats();
  assert.equal(stats.contextLost, true);
  assert.equal(stats.destroyed, true);
  assert.equal(env.root.children.length, 0);
  assert.equal(env.canvas.parentNode, null);
  assert.ok(env.log.includes('setup.dispose'));
  assert.ok(env.log.includes('renderer.dispose'));
  assert.ok(!env.log.includes('renderer.forceContextLoss'));
  assert.equal(listenerTotal(env), 0);
});

test('no WebGL2 returns an unavailable handle without throwing or appending a canvas', () => {
  const env = makeLifecycleEnv({ webgl2: false });
  let handle;
  assert.doesNotThrow(() => {
    handle = mount(env);
  });
  assert.equal(handle.canvas, null);
  assert.equal(env.root.children.length, 0);
  assert.equal(handle.stats().tier, 'unavailable');
  assert.equal(handle.stats().unavailable, true);
  assert.doesNotThrow(() => handle.destroy());
});
