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

function makeEnv({ reducedMotion = false, hidden = false } = {}) {
  const log = [];
  const raf = new Map();
  let rafSeq = 0;
  let io = null;
  const pauseButton = Object.assign(target(), {
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
  });
  const gl = {
    getParameter(p) {
      if (p === 0x0d33) return 8192;
      if (p === 0x8872) return 16;
      return 0;
    },
  };
  let canvas = null;
  gl.getExtension = () => null;
  canvas = Object.assign(target(), {
    attributes: {},
    parentNode: null,
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    getContext(type) {
      return type === 'webgl2' ? gl : null;
    },
  });
  const doc = Object.assign(target(), {
    hidden,
    documentElement: {},
    defaultView: null,
    createElement(tag) {
      log.push(`create:${tag}`);
      return canvas;
    },
    querySelector(selector) {
      return selector === '[data-stage-pause]' ? pauseButton : null;
    },
  });
  const mql = Object.assign(target(), { matches: reducedMotion });
  const win = Object.assign(target(), {
    devicePixelRatio: 1,
    performance: { now: () => 0 },
    matchMedia() {
      return mql;
    },
    requestAnimationFrame(callback) {
      const id = ++rafSeq;
      raf.set(id, callback);
      return id;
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
        this.disconnected = true;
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
      log.push('canvas.append');
    },
    removeChild(child) {
      this.children = this.children.filter((item) => item !== child);
      child.parentNode = null;
      log.push('canvas.remove');
    },
  });
  return {
    log,
    raf,
    gl,
    canvas,
    doc,
    win,
    root,
    pauseButton,
    mql,
    io: () => io,
    step(time) {
      const queued = [...raf.values()];
      raf.clear();
      for (const callback of queued) callback(time);
    },
  };
}

function rendererFor(env, log) {
  const renderer = {
    renderCount: 0,
    render() {
      renderer.renderCount += 1;
      log.push('render');
    },
    dispose() {
      log.push('renderer.dispose');
    },
    forceContextLoss() {
      log.push('renderer.forceContextLoss');
    },
    getContext() {
      return env.gl;
    },
  };
  return renderer;
}

function mount(env, options = {}) {
  const scene = { userData: {} };
  const camera = { name: 'camera' };
  const log = env.log;
  const renderer = rendererFor(env, log);
  const setupCalls = [];
  const handle = mountStage(env.root, {
    renderer,
    sceneFor(tier, initialParams) {
      log.push(`sceneFor:${tier}`);
      return { scene, camera, initialParams };
    },
    setup(args) {
      setupCalls.push(args);
      return {
        update() {
          log.push('update');
        },
        dispose() {
          log.push('setup.dispose');
        },
      };
    },
    selectEvent: 'stage-select',
    initialParams: { mood: 'calm' },
    ...options,
  });
  return { handle, renderer, scene, camera, setupCalls, log };
}

test('mountStage requires root, sceneFor and setup before creating a canvas', () => {
  const env = makeEnv();
  assert.throws(() => mountStage(undefined), TypeError);
  assert.throws(() => mountStage(null, {}), TypeError);
  assert.throws(() => mountStage(env.root, {}), /sceneFor/);
  assert.throws(() => mountStage(env.root, { sceneFor() {} }), /setup/);
  assert.throws(() => mountStage(env.root, { sceneFor: true, setup() {} }), /sceneFor/);
  assert.throws(() => mountStage(env.root, { sceneFor() {}, setup: false }), /setup/);
  assert.equal(env.root.children.length, 0);
  assert.equal(env.log.some((line) => line.startsWith('create:')), false);
  assert.equal(env.raf.size, 0);
});

test('mountStage creates its canvas, WebGL2 renderer and setup contract', () => {
  const env = makeEnv({ reducedMotion: true });
  const { handle, renderer, scene, camera, setupCalls } = mount(env);
  assert.equal(handle.canvas, env.canvas);
  assert.equal(env.canvas.attributes['aria-hidden'], 'true');
  assert.equal(env.canvas.attributes.tabindex, '-1');
  assert.equal(env.root.children[0], env.canvas);
  assert.equal(setupCalls.length, 1);
  assert.equal(setupCalls[0].scene, scene);
  assert.equal(setupCalls[0].tier, 'static');
  assert.deepEqual(setupCalls[0].initialParams, { mood: 'calm' });
  assert.equal(setupCalls[0].renderer, renderer);
  assert.equal(setupCalls[0].gl, env.gl);
  assert.equal(handle.camera, camera);
  handle.destroy();
});

test('reduced motion paints one frame at mount and one per selection, with no idle rAF', () => {
  const env = makeEnv({ reducedMotion: true });
  const { handle, renderer } = mount(env);
  assert.equal(renderer.renderCount, 1);
  assert.equal(env.raf.size, 0);
  assert.equal(handle.stats().reducedMotion, true);
  assert.equal(handle.stats().tier, 'static');

  env.root.emit('stage-select');
  assert.equal(renderer.renderCount, 2);
  assert.equal(env.raf.size, 0);
  handle.render();
  assert.equal(renderer.renderCount, 3);
  assert.equal(env.raf.size, 0);
  handle.destroy();
});

test('pause button toggles aria-pressed and stops the loop', () => {
  const env = makeEnv();
  const { handle } = mount(env);
  assert.equal(env.pauseButton.attributes['aria-pressed'], 'false');
  assert.equal(env.raf.size, 1);

  env.pauseButton.emit('click');
  assert.equal(env.pauseButton.attributes['aria-pressed'], 'true');
  assert.equal(handle.stats().paused, true);
  assert.equal(handle.stats().tier, 'paused');
  assert.equal(env.raf.size, 0);

  env.pauseButton.emit('click');
  assert.equal(env.pauseButton.attributes['aria-pressed'], 'false');
  assert.equal(handle.stats().paused, false);
  assert.equal(env.raf.size, 1);
  handle.destroy();
});

test('visibility and IntersectionObserver pause rendering without resuming when hidden', () => {
  const env = makeEnv();
  const { handle } = mount(env);
  env.doc.hidden = true;
  env.doc.emit('visibilitychange');
  assert.equal(handle.stats().hidden, true);
  assert.equal(handle.stats().tier, 'paused');
  assert.equal(env.raf.size, 0);

  env.doc.hidden = false;
  env.doc.emit('visibilitychange');
  assert.equal(env.raf.size, 1);

  env.io().callback([{ isIntersecting: false }]);
  assert.equal(handle.stats().offscreen, true);
  assert.equal(handle.stats().tier, 'paused');
  assert.equal(env.raf.size, 0);

  env.io().callback([{ isIntersecting: true }]);
  assert.equal(env.raf.size, 1);
  handle.destroy();
});

test('active frames update and render, and pageshow persisted re-validates limits', () => {
  const env = makeEnv();
  const { handle, renderer } = mount(env);
  env.step(16);
  assert.equal(renderer.renderCount, 1);
  assert.equal(handle.stats().frames, 1);
  env.win.emit('pageshow', { persisted: true });
  assert.equal(handle.stats().tier, 'high');
  handle.destroy();
});

test('a failed asset reload is counted in stats', async () => {
  const env = makeEnv();
  let reloads = 0;
  const assets = {
    setTier() { throw new Error('tier change failed'); },
    reload() {
      reloads += 1;
      if (reloads === 1) throw new Error('reload failed');
      return Promise.reject(new Error('reload rejected'));
    },
  };
  const { handle } = mount(env, { assets });
  assert.equal(handle.stats().assetFailures, 0);
  assert.equal(handle.stats().assetError, '');

  env.win.emit('pageshow', { persisted: true });
  assert.equal(handle.stats().assetFailures, 2);
  assert.match(handle.stats().assetError, /reload failed/);

  env.win.emit('pageshow', { persisted: true });
  assert.equal(handle.stats().assetFailures, 3);
  await Promise.resolve();
  assert.equal(handle.stats().assetFailures, 4);
  assert.match(handle.stats().assetError, /reload rejected/);
  handle.destroy();
});
