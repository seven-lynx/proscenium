// The assets demo arm: load a small committed glTF through an app-side GLTFLoader passed
// into createAssetRegistry, show a progress line, pick the tier variant and dispose after
// destroy. The DOM line carries progress and the failure fallback; the canvas stays decorative.

import { WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createAssetRegistry } from '../src/assets/index.js';
import { mountStage } from '../src/stage.js';

const params = new URLSearchParams(location.search);
const root = document.querySelector('[data-stage-root]');
const line = document.querySelector('[data-assets-progress]');
const status = document.querySelector('[data-bench-status]');
const win = window;

const tier = ['high', 'medium', 'low'].includes(params.get('tier')) ? params.get('tier') : 'high';
const baseAsset = params.get('asset') || './assets/triangle.gltf';
const progressEvents = [];
const disposed = [];
let done = false;
let stageHandle = null;

function appLoader(url, { signal } = {}) {
  const gltfLoader = new GLTFLoader();
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener?.('abort', onAbort, { once: true });
    gltfLoader.load(
      url,
      (gltf) => {
        signal?.removeEventListener?.('abort', onAbort);
        resolve(gltf);
      },
      undefined,
      (error) => {
        signal?.removeEventListener?.('abort', onAbort);
        reject(error);
      },
    );
  });
}

const registry = createAssetRegistry({ loader: appLoader, tier });

const entry = {
  variants: {
    high: `${baseAsset}?tier=high`,
    medium: `${baseAsset}?tier=medium`,
    low: `${baseAsset}?tier=low`,
  },
  parse(gltf) {
    return {
      gltf,
      dispose() {
        disposed.push(baseAsset);
        gltf.scene?.traverse?.((node) => {
          node.geometry?.dispose?.();
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          for (const material of materials) material?.dispose?.();
        });
      },
    };
  },
};

function note(phase) {
  const event = { phase, ...registry.progress() };
  progressEvents.push(event);
  if (line) {
    line.setAttribute?.('data-assets-phase', phase);
    line.textContent = event.failed > 0
      ? `Assets unavailable (${event.failed} failed): DOM stays readable`
      : `Assets ${event.loaded} / ${event.total} loaded (${phase})`;
  }
  return event;
}

function destroy() {
  stageHandle?.destroy?.();
  registry.dispose();
  if (line) line.textContent = 'Assets disposed';
}

const api = {
  tier,
  registry,
  progressEvents,
  get done() { return done; },
  get disposed() { return disposed.length; },
  destroy,
  stats: () => (stageHandle?.stats?.() ?? { mode: 'assets', destroyed: false, tier }),
};
win.__PROSCENIUM_ASSETS__ = api;
try {
  Object.defineProperty(win, '__PROSCENIUM_STATS__', { configurable: true, get: () => api.stats() });
} catch {
  win.__PROSCENIUM_STATS__ = api.stats();
}

if (root) {
  stageHandle = mountStage(root, {
    assets: registry,
    sceneFor() { return { scene: {}, camera: {} }; },
    createRenderer: ({ canvas, gl }) => new WebGLRenderer({ canvas, context: gl, alpha: true }),
    setup: () => ({ update() {}, render() {}, dispose() { if (status) status.textContent = 'Assets arm disposed'; } }),
  });
}

note('start');
const loading = registry.loadAll({ hero: entry });
note('loading');
loading.then(() => {
  const final = note('done');
  done = true;
  if (status) {
    status.textContent = final.failed > 0
      ? 'Assets unavailable; DOM stays readable'
      : `Assets arm / ${tier} / ${final.loaded} loaded`;
  }
});
