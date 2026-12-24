import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { mountStage } from '../src/stage.js';
import {
  checkStageStats,
  createFakeCanvas,
  createFakeRenderer,
  createFixedClock,
  createSeededRandom,
} from '../src/testing/index.js';

test('createSeededRandom replays a deterministic sequence for numeric and string seeds', () => {
  const a = createSeededRandom(42);
  const b = createSeededRandom(42);
  const first = Array.from({ length: 8 }, () => a());
  const second = Array.from({ length: 8 }, () => b());
  assert.deepEqual(first, second);
  assert.equal(a.seed, 42);
  for (const value of first) assert.ok(value >= 0 && value < 1);
  const reset = a.reset();
  assert.equal(reset, a);
  assert.deepEqual(Array.from({ length: 8 }, () => a()), first);
  assert.notDeepEqual(Array.from({ length: 8 }, () => createSeededRandom('stage')()),
    Array.from({ length: 8 }, () => createSeededRandom('other')()));
  assert.equal(typeof createSeededRandom(), 'function');
  assert.equal(createSeededRandom().seed, 1);
});

test('createSeededRandom rejects invalid seeds', () => {
  for (const seed of [null, '', '   ', Number.NaN, Number.POSITIVE_INFINITY, {}, [], true]) {
    assert.throws(() => createSeededRandom(seed), TypeError);
  }
});

test('createFixedClock advances deterministically and resets', () => {
  const clock = createFixedClock();
  assert.equal(clock.now(), 0);
  assert.equal(clock.frames(), 0);
  clock.step();
  assert.ok(Math.abs(clock.now() - 1 / 60) < 1e-12);
  clock.tick(3);
  assert.ok(Math.abs(clock.now() - 4 / 60) < 1e-12);
  assert.equal(clock.frames(), 4);
  clock.step(0.25);
  assert.equal(clock.now(), 0.25 + 4 / 60);
  assert.equal(clock.frames(), 5);
  clock.reset();
  assert.equal(clock.now(), 0);
  assert.equal(clock.frames(), 0);
  const custom = createFixedClock({ start: 10, step: 0.5 });
  assert.equal(custom.now(), 10);
  assert.equal(custom.tick(2), 11);
  assert.equal(custom.frames(), 2);
});

test('createFixedClock rejects invalid options and amounts', () => {
  assert.throws(() => createFixedClock(null), TypeError);
  assert.throws(() => createFixedClock({ step: 0 }), TypeError);
  assert.throws(() => createFixedClock({ step: -1 }), TypeError);
  assert.throws(() => createFixedClock({ step: Number.NaN }), TypeError);
  assert.throws(() => createFixedClock({ start: Number.POSITIVE_INFINITY }), TypeError);
  const clock = createFixedClock();
  assert.throws(() => clock.step(-1), TypeError);
  assert.throws(() => clock.tick(-1), TypeError);
  assert.throws(() => clock.tick(1.5), TypeError);
});

test('createFakeCanvas records attributes, contexts and listener bookkeeping', () => {
  const context = { getParameter: () => 0 };
  const canvas = createFakeCanvas({ context });
  assert.equal(canvas.getContext('webgl2', { alpha: true }), context);
  assert.equal(canvas.calls.contexts.length, 1);
  assert.equal(canvas.calls.contexts[0].type, 'webgl2');
  assert.deepEqual(canvas.calls.contexts[0].attrs, { alpha: true });
  canvas.setAttribute('aria-hidden', 'true');
  assert.equal(canvas.getAttribute('aria-hidden'), 'true');
  assert.equal(canvas.getAttribute('missing'), null);
  const seen = [];
  const handler = (event) => seen.push(event.type);
  canvas.addEventListener('webglcontextlost', handler);
  assert.equal(canvas.listenerCount('webglcontextlost'), 1);
  assert.equal(canvas.calls.added, 1);
  canvas.emit('webglcontextlost', { type: 'lost', preventDefault() {} });
  assert.deepEqual(seen, ['lost']);
  canvas.removeEventListener('webglcontextlost', handler);
  assert.equal(canvas.listenerCount('webglcontextlost'), 0);
  assert.equal(canvas.listenerCount(), 0);
  assert.equal(canvas.calls.removed, 1);
  canvas.removeEventListener('webglcontextlost', handler);
  assert.equal(canvas.calls.removed, 1);
  const parent = { children: [], appendChild(child) { this.children.push(child); child.parentNode = this; },
    removeChild(child) { this.children = this.children.filter((item) => item !== child); child.parentNode = null; } };
  parent.appendChild(canvas);
  canvas.remove();
  assert.deepEqual(parent.children, []);
  assert.equal(canvas.parentNode, null);
  assert.throws(() => createFakeCanvas({ context: 'nope' }), TypeError);
});

test('createFakeRenderer records calls in order and exposes info.render.calls', () => {
  const renderer = createFakeRenderer({ calls: 3 });
  assert.equal(renderer.info.render.calls, 3);
  assert.equal(renderer.disposed(), false);
  renderer.setPixelRatio(1.5);
  renderer.setSize(100, 50);
  renderer.render();
  renderer.dispose();
  renderer.forceContextLoss();
  assert.deepEqual(renderer.log, ['pixelRatio:1.5', 'size:100x50', 'render', 'dispose', 'forceContextLoss']);
  assert.equal(renderer.frames, 1);
  assert.equal(renderer.disposed(), true);
  assert.equal(renderer.contextLost(), true);
  assert.throws(() => createFakeRenderer({ calls: -1 }), TypeError);
  assert.throws(() => createFakeRenderer({ calls: 1.5 }), TypeError);
});

test('checkStageStats returns pass rows and failure rows without throwing', () => {
  const stats = {
    tier: 'static', paused: false, hidden: false, contextLost: false, destroyed: false,
    framesRendered: 1, drawCalls: 1, frameMsP95: 0.4,
  };
  const pass = checkStageStats(stats, {
    tier: 'static', paused: false, hidden: false, contextLost: false, destroyed: false,
    framesRendered: 1, drawCalls: { min: 1, max: 2 }, frameMsP95: { max: 3 },
  });
  assert.equal(pass.ok, true);
  assert.equal(pass.failures.length, 0);
  assert.equal(pass.rows.length, 8);
  const fail = checkStageStats(stats, {
    tier: 'high', hidden: true, framesRendered: { min: 2, max: 4 }, drawCalls: 2,
  });
  assert.equal(fail.ok, false);
  assert.equal(fail.failures.length, 4);
  assert.ok(fail.rows.some((row) => row.name === 'tier' && row.ok === false));
  assert.ok(fail.failures[0].includes('tier'));
  const bad = checkStageStats({ ...stats, framesRendered: 'nope' }, { framesRendered: 1 });
  assert.equal(bad.ok, false);
  assert.throws(() => checkStageStats(stats, { mystery: 1 }), TypeError);
  assert.throws(() => checkStageStats(null, {}), TypeError);
  assert.throws(() => checkStageStats(stats, null), TypeError);
});

test('the fake seams mount and destroy a real stage headlessly', () => {
  const gl = { getParameter: (param) => (param === 0x0d33 ? 8192 : 16) };
  const canvas = createFakeCanvas({ context: gl });
  const renderer = createFakeRenderer({ calls: 1 });
  const disposals = [];
  const root = {
    children: [],
    getBoundingClientRect: () => ({ width: 1200, height: 800 }),
    querySelector: () => null,
    appendChild(child) {
      this.children.push(child);
      child.parentNode = this;
    },
    removeChild(child) {
      this.children = this.children.filter((item) => item !== child);
      child.parentNode = null;
    },
  };
  const doc = {
    hidden: false,
    querySelector: () => null,
    createElement: (tag) => (tag === 'canvas' ? canvas : null),
  };
  root.ownerDocument = doc;
  const clock = createFixedClock();
  const win = {
    devicePixelRatio: 1,
    performance: { now: () => clock.now() },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
  };
  doc.defaultView = win;
  const handle = mountStage(root, {
    document: doc, window: win, renderer, reducedMotion: true,
    sceneFor: () => ({ scene: { id: 'fake' }, camera: { id: 'cam' } }),
    setup: () => ({
      update() { clock.step(); },
      dispose() { disposals.push('setup'); },
    }),
  });
  const mounted = handle.stats();
  const check = checkStageStats(mounted, {
    tier: 'static', framesRendered: 1, drawCalls: 1, contextLost: false, destroyed: false,
  });
  assert.equal(check.ok, true, check.failures.join('; '));
  assert.equal(root.children.length, 1);
  assert.equal(canvas.listenerCount() > 0, true);
  handle.destroy();
  const after = handle.stats();
  assert.equal(checkStageStats(after, { destroyed: true, contextLost: false }).ok, true);
  assert.deepEqual(disposals, ['setup']);
  assert.deepEqual(root.children, []);
  assert.equal(canvas.listenerCount(), 0);
  assert.ok(renderer.log.includes('dispose'));
  assert.ok(renderer.log.includes('forceContextLoss'));
  assert.ok(renderer.log.indexOf('dispose') < renderer.log.indexOf('forceContextLoss'));
});

test('the testing module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/testing/index.js', import.meta.url), 'utf8');
  assert.ok(!/\bfrom\s+['"]three/.test(source));
  assert.ok(!/three\/addons/.test(source));
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|WebGLRenderer)\b/.test(source));
});
