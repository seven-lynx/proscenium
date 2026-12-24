import assert from 'node:assert/strict';
import test from 'node:test';
import { createRouter } from '../src/scenes/index.js';

function fakeWindow() {
  let next = 1;
  const pending = new Map();
  const win = {
    pending,
    performance: { now: () => now },
    requestAnimationFrame(callback) {
      const id = next;
      next += 1;
      pending.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      pending.delete(id);
    },
    step(ms) {
      now = ms;
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(ms);
    },
  };
  let now = 0;
  return win;
}

function fakeStage() {
  return {
    renderer: { name: 'renderer' },
    canvas: { name: 'canvas' },
    assets: { name: 'assets' },
  };
}

function fakeScenes(log) {
  const make = (name) => ({
    mount(context) {
      log.push(`mount:${name}`);
      assert.equal(context.stage.renderer.name, 'renderer');
      assert.equal(context.renderer.name, 'renderer');
      assert.equal(context.assets.name, 'assets');
    },
    update(dt) {
      log.push(`update:${name}:${dt.toFixed(3)}`);
    },
    dispose() {
      log.push(`dispose:${name}`);
    },
  });
  return { a: make('a'), b: make('b') };
}

test('go disposes the outgoing scene before mounting the incoming one', async () => {
  const log = [];
  const router = createRouter({ stage: fakeStage(), scenes: fakeScenes(log), window: fakeWindow(), initial: 'a' });
  assert.deepEqual(log, ['mount:a']);

  await router.go('b');
  assert.equal(router.current, 'b');
  assert.deepEqual(log, ['mount:a', 'dispose:a', 'mount:b']);

  await router.go('a');
  assert.deepEqual(log.slice(3), ['dispose:b', 'mount:a']);
  assert.equal(router.current, 'a');
  router.destroy();
  assert.equal(router.current, null);
  assert.ok(log.at(-1) === 'dispose:a');
});

test('one rAF loop survives route changes, advances updates, and stop on destroy', async () => {
  const log = [];
  const win = fakeWindow();
  const router = createRouter({ stage: fakeStage(), scenes: fakeScenes(log), window: win, initial: 'a' });
  assert.equal(win.pending.size, 1, 'a single frame is pending after initial mount');

  win.step(16);
  assert.ok(log.includes('update:a:0.016'));
  assert.equal(win.pending.size, 1, 'one loop reschedules itself once');

  await router.go('b');
  await router.go('a');
  await router.go('b');
  assert.equal(win.pending.size, 1, 'route changes never add a second loop');
  const before = log.length;
  win.step(32);
  const updates = log.slice(before).filter((line) => line.startsWith('update:'));
  assert.equal(updates.length, 1);
  assert.equal(updates[0], 'update:b:0.016');

  win.step(1000);
  assert.ok(log.includes('update:b:0.050'), 'large frame deltas clamp to 0.05 s');
  assert.equal(win.pending.size, 1);

  router.destroy();
  assert.equal(win.pending.size, 0, 'destroy cancels the pending frame');
  win.step(2000);
  assert.equal(log.filter((line) => line.startsWith('update:')).length, 3);
});

test('unknown route ids reject and leave the active scene in place', async () => {
  const log = [];
  const router = createRouter({ stage: fakeStage(), scenes: fakeScenes(log), window: fakeWindow(), initial: 'a' });
  await assert.rejects(router.go('missing'), /unknown scene: missing/);
  await assert.rejects(router.preload('missing'), /unknown scene: missing/);
  assert.equal(router.current, 'a');
  assert.deepEqual(log, ['mount:a']);
  router.destroy();
});

test('preload warms the next route during idle once', async () => {
  const log = [];
  const win = fakeWindow();
  const idle = [];
  win.requestIdleCallback = (callback) => {
    idle.push(callback);
    return idle.length;
  };
  const scenes = fakeScenes(log);
  scenes.b.preload = (context) => {
    log.push(`preload:b:${context.renderer.name}`);
    return 'warm';
  };
  const router = createRouter({ stage: fakeStage(), scenes, window: win, initial: 'a' });

  const pending = router.preload('b');
  const again = router.preload('b');
  assert.equal(again, pending);
  assert.deepEqual(log, ['mount:a'], 'preload waits for the idle callback');
  assert.equal(idle.length, 1);

  idle.shift()();
  assert.equal(await pending, 'warm');
  assert.deepEqual(log, ['mount:a', 'preload:b:renderer']);
  await router.preload('b');
  assert.equal(log.filter((line) => line.startsWith('preload:')).length, 1);
  router.destroy();
});

test('onChange reports route changes and destroy rejects later navigation', async () => {
  const log = [];
  const router = createRouter({ stage: fakeStage(), scenes: fakeScenes(log), window: fakeWindow(), initial: 'a' });
  const seen = [];
  const stop = router.onChange((id, info) => seen.push({ id, previous: info.previous }));
  await router.go('b');
  await router.go('b');
  stop();
  await router.go('a');
  assert.deepEqual(seen, [{ id: 'b', previous: 'a' }]);
  router.destroy();
  await assert.rejects(router.go('a'), /router destroyed/);
});
