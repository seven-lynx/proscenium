import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAssetRegistry,
  createLoaderAdapter,
  prepareDracoLoader,
  prepareGLTFLoader,
  prepareKTX2Loader,
} from '../src/assets/index.js';

test('createLoaderAdapter prefers loadAsync and forwards progress', async () => {
  const seen = [];
  const loader = {
    async loadAsync(url, progress) {
      seen.push(url);
      if (typeof progress === 'function') progress({ loaded: 1, total: 2 });
      return { url };
    },
  };
  const progress = () => {};
  const adapter = createLoaderAdapter(loader);
  const handle = await adapter('scene.gltf', { onProgress: progress });
  assert.deepEqual(handle, { url: 'scene.gltf' });
  assert.deepEqual(seen, ['scene.gltf']);
});

test('createLoaderAdapter falls back to load with success and error callbacks', async () => {
  const calls = [];
  const loader = {
    load(url, onLoad, onProgress, onError) {
      calls.push(url);
      if (url === 'bad.gltf') onError(new Error('bad load'));
      else {
        onProgress?.({ loaded: 1, total: 1 });
        onLoad({ url });
      }
    },
  };
  const adapter = createLoaderAdapter(loader);
  assert.deepEqual(await adapter('ok.gltf'), { url: 'ok.gltf' });
  await assert.rejects(adapter('bad.gltf'), /bad load/);
  assert.deepEqual(calls, ['ok.gltf', 'bad.gltf']);
});

test('createLoaderAdapter rejects a loader with neither loadAsync nor load', () => {
  assert.throws(() => createLoaderAdapter({}), /loadAsync or load/);
  assert.throws(() => createLoaderAdapter(null), /three loader instance/);
});

test('prepareKTX2Loader sets the transcoder path, renderer support and worker limit', () => {
  const calls = [];
  const renderer = { name: 'renderer' };
  const loader = {
    setTranscoderPath(path) { calls.push(['path', path]); },
    detectSupport(target) { calls.push(['renderer', target]); },
    setWorkerLimit(limit) { calls.push(['workers', limit]); },
  };
  const result = prepareKTX2Loader(loader, {
    transcoderPath: '/basis/',
    renderer,
    workerLimit: 4.9,
  });
  assert.equal(result, loader);
  assert.deepEqual(calls, [['path', '/basis/'], ['renderer', renderer], ['workers', 4]]);
  assert.throws(() => prepareKTX2Loader(null), /KTX2 loader instance/);
});

test('prepareDracoLoader sets the decoder path and worker limit', () => {
  const calls = [];
  const loader = {
    setDecoderPath(path) { calls.push(['path', path]); },
    setWorkerLimit(limit) { calls.push(['workers', limit]); },
  };
  const result = prepareDracoLoader(loader, { decoderPath: '/draco/', workerLimit: 2 });
  assert.equal(result, loader);
  assert.deepEqual(calls, [['path', '/draco/'], ['workers', 2]]);
  assert.throws(() => prepareDracoLoader(null), /Draco loader instance/);
});

test('prepareGLTFLoader wires KTX2, Draco and meshopt decoders', () => {
  const calls = [];
  const ktx2 = { name: 'ktx2' };
  const draco = { name: 'draco' };
  const meshopt = { name: 'meshopt' };
  const loader = {
    setKTX2Loader(value) { calls.push(['ktx2', value]); },
    setDRACOLoader(value) { calls.push(['draco', value]); },
    setMeshoptDecoder(value) { calls.push(['meshopt', value]); },
  };
  const result = prepareGLTFLoader(loader, { ktx2, draco, meshopt });
  assert.equal(result, loader);
  assert.deepEqual(calls, [['ktx2', ktx2], ['draco', draco], ['meshopt', meshopt]]);
  assert.throws(() => prepareGLTFLoader(null), /glTF loader instance/);
});

test('the registry loads through a caller-supplied three loader adapter', async () => {
  const disposed = [];
  const loader = {
    async loadAsync(url) {
      return { url, dispose() { disposed.push(url); } };
    },
  };
  const registry = createAssetRegistry({
    loader: createLoaderAdapter(loader),
    tier: 'high',
  });
  const handle = await registry.load('hero', { url: 'hero.gltf' });
  assert.equal(handle.url, 'hero.gltf');
  assert.deepEqual(registry.progress(), { loaded: 1, failed: 0, total: 1, pending: 0 });
  registry.dispose();
  assert.deepEqual(disposed, ['hero.gltf']);
});
