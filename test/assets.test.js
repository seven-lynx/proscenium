import assert from 'node:assert/strict';
import test from 'node:test';
import { createAssetRegistry } from '../src/assets/index.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeLoader() {
  const calls = [];
  const loader = async (url, context) => {
    calls.push({ url, signal: context.signal, key: context.key, tier: context.tier });
    if (url.startsWith('fail:')) throw new Error(`failed ${url}`);
    return { url, dispose() { calls.push({ disposed: url }); } };
  };
  return { loader, calls };
}

test('loadAll picks the variant for the tier and falls back to the lowest missing one', async () => {
  const calls = [];
  const loader = async (url) => {
    calls.push(url);
    return { url, dispose() {} };
  };

  const high = createAssetRegistry({ loader, tier: 'high' });
  await high.loadAll([['scene', {
    variants: { high: 'scene-high.glb', medium: 'scene-medium.glb', low: 'scene-low.glb' },
  }]]);
  assert.deepEqual(calls, ['scene-high.glb']);

  const medium = createAssetRegistry({ loader, tier: 'medium' });
  await medium.loadAll([['scene', { variants: { high: 'h.glb', low: 'l.glb' } }]]);
  assert.equal(calls.at(-1), 'l.glb');

  const low = createAssetRegistry({ loader, tier: 'low' });
  await low.loadAll([['scene', { variants: { high: 'h.glb' } }]]);
  assert.equal(calls.at(-1), 'h.glb');

  const plain = createAssetRegistry({ loader, tier: 'high' });
  await plain.loadAll([['scene', { url: 'plain.gltf' }]]);
  assert.equal(calls.at(-1), 'plain.gltf');
});

test('loadAll counts loaded, failed and total and never throws at the stage', async () => {
  const { loader } = fakeLoader();
  const registry = createAssetRegistry({ loader, tier: 'high' });
  const results = await registry.loadAll({
    ok: { url: 'ok.gltf' },
    bad: { url: 'fail:bad.gltf' },
    thrown: {
      url: 'x.gltf',
      parse() {
        throw new Error('parse exploded');
      },
    },
  });
  assert.equal(results.ok.url, 'ok.gltf');
  assert.equal(results.bad, null);
  assert.equal(results.thrown, null);
  assert.deepEqual(registry.progress(), { loaded: 1, failed: 2, total: 3, pending: 0 });
  assert.deepEqual(registry.keys(), ['ok']);
});

test('parse transforms the loader result before it is stored', async () => {
  const registry = createAssetRegistry({
    loader: async (url) => ({ body: url }),
    tier: 'high',
  });
  const seen = [];
  const handle = await registry.load('one', {
    url: 'one.gltf',
    parse: async (raw, context) => {
      seen.push(context.key, context.url, context.tier);
      return { parsed: raw.body, dispose() {} };
    },
  });
  assert.equal(handle.parsed, 'one.gltf');
  assert.deepEqual(seen, ['one', 'one.gltf', 'high']);
});

test('evict and dispose call handle.dispose exactly once per registered handle', async () => {
  const disposed = [];
  const loader = async (url) => ({ url, dispose() { disposed.push(url); } });
  const registry = createAssetRegistry({ loader, tier: 'high' });
  await registry.loadAll({ a: { url: 'a.gltf' }, b: { url: 'b.gltf' } });
  assert.deepEqual(registry.keys(), ['a', 'b']);

  assert.equal(registry.evict('a'), true);
  assert.deepEqual(disposed, ['a.gltf']);
  assert.deepEqual(registry.keys(), ['b']);
  assert.equal(registry.evict('missing'), false);

  registry.dispose();
  assert.deepEqual(disposed, ['a.gltf', 'b.gltf']);
  assert.deepEqual(registry.keys(), []);
  assert.deepEqual(registry.progress(), { loaded: 0, failed: 0, total: 0, pending: 0 });
});

test('abort cancels in-flight loads, disposes late results and does not count a failure', async () => {
  const controller = new AbortController();
  const gate = deferred();
  let loaderSignal = null;
  const disposed = [];
  const registry = createAssetRegistry({
    tier: 'high',
    signal: controller.signal,
    loader: async (url, context) => {
      loaderSignal = context.signal;
      const raw = await gate.promise;
      return { url, raw, dispose() { disposed.push(url); } };
    },
  });
  const pending = registry.load('slow', { url: 'slow.gltf' });
  assert.equal(registry.progress().pending, 1);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(loaderSignal);
  controller.abort();
  assert.equal(loaderSignal.aborted, true);
  assert.equal(await pending, null);
  assert.deepEqual(registry.progress(), { loaded: 0, failed: 0, total: 1, pending: 0 });
  gate.resolve('late');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(disposed, ['slow.gltf']);
});

test('an already aborted signal performs no loader work', async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const registry = createAssetRegistry({
    tier: 'high',
    signal: controller.signal,
    loader: async () => {
      calls += 1;
      return { dispose() {} };
    },
  });
  assert.equal(await registry.load('a', { url: 'a.gltf' }), null);
  assert.equal(calls, 0);
  assert.deepEqual(registry.progress(), { loaded: 0, failed: 0, total: 1, pending: 0 });
});

test('reload re-runs registered loaders with the current tier variant', async () => {
  const calls = [];
  const registry = createAssetRegistry({
    tier: 'high',
    loader: async (url) => {
      calls.push(url);
      return { url, dispose() {} };
    },
  });
  await registry.loadAll({ scene: { variants: { high: 'high.glb', low: 'low.glb' } } });
  registry.setTier('low');
  await registry.reload();
  assert.deepEqual(calls, ['high.glb', 'low.glb']);
});

test('a hung load times out, frees its slot and reports progress', async () => {
  const events = [];
  const registry = createAssetRegistry({
    loader: () => new Promise(() => {}),
    timeout: 15,
    onProgress: (event) => events.push(event),
  });
  const pending = registry.load('slow', { url: 'slow.gltf' });
  assert.equal(registry.progress().pending, 1);
  assert.equal(await pending, null);
  assert.deepEqual(registry.progress(), { loaded: 0, failed: 1, total: 1, pending: 0 });
  assert.deepEqual(events.map((event) => event.phase), ['start', 'failed']);
  assert.equal(events[1].reason, 'timeout');
});

test('retries rerun the loader and clear failure on success', async () => {
  let calls = 0;
  const events = [];
  const registry = createAssetRegistry({
    loader: async (url) => {
      calls += 1;
      if (calls === 1) throw new Error('first failed');
      return { url, dispose() {} };
    },
    retries: 1,
    onProgress: (event) => events.push(event),
  });
  const handle = await registry.load('scene', { url: 'scene.gltf' });
  assert.equal(calls, 2);
  assert.equal(handle.url, 'scene.gltf');
  assert.deepEqual(registry.progress(), { loaded: 1, failed: 0, total: 1, pending: 0 });
  assert.deepEqual(events.map((event) => event.phase), ['start', 'retry', 'loaded']);
  assert.equal(events[1].attempt, 2);
});

test('late results after a timeout are disposed', async () => {
  const disposed = [];
  const gate = deferred();
  const registry = createAssetRegistry({
    timeout: 15,
    loader: async (url) => {
      const raw = await gate.promise;
      return { url, raw, dispose() { disposed.push(url); } };
    },
  });
  const pending = registry.load('late', { url: 'late.gltf' });
  assert.equal(await pending, null);
  gate.resolve('late');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(disposed, ['late.gltf']);
});

test('external abort cancels a retry loop without counting a failure', async () => {
  const controller = new AbortController();
  const gate = deferred();
  let calls = 0;
  const registry = createAssetRegistry({
    retries: 3,
    timeout: 1000,
    signal: controller.signal,
    loader: async () => {
      calls += 1;
      await gate.promise;
      return { dispose() {} };
    },
  });
  const pending = registry.load('slow', { url: 'slow.gltf' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.abort();
  assert.equal(await pending, null);
  assert.equal(calls, 1);
  assert.deepEqual(registry.progress(), { loaded: 0, failed: 0, total: 1, pending: 0 });
});
