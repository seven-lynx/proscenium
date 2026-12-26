// The showcase mini-site: four hash routes (home, work, project, about) on one stage,
// a PBR hero loaded through an app-side GLTFLoader, the environment helper, a procedural
// shader backdrop and the post chain through passesFor(tier). Readable DOM panels sit over
// the stage and elements marked data-gl are tracked through ./bridge and drawn as planes
// behind them. Teardown follows the stage lifecycle.

import {
  CanvasTexture,
  DataTexture,
  EquirectangularReflectionMapping,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RGBAFormat,
  Raycaster,
  SRGBColorSpace,
  UnsignedByteType,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mountStage } from '../src/stage.js';
import { createEnvironment } from '../src/materials/index.js';
import { createPost, passesFor } from '../src/post/index.js';
import { createCrossFade } from '../src/scenes/crossfade.js';
import { createAssetRegistry } from '../src/assets/index.js';
import { createPointer } from '../src/input/index.js';
import { bindHoverSelect, pick } from '../src/input/pick.js';
import { createTimeline } from '../src/timeline/index.js';
import { createTimelineDriver } from '../src/timeline/driver.js';
import { createParticles } from '../src/particles/particles.js';
import { createBridge } from '../src/bridge/index.js';
import {
  createIntro,
  arcDescriptor,
  curtainDescriptor,
  domHandoff,
} from '../src/intro/index.js';
import {
  pollCompile,
  warmup,
  shaderManifest,
  createErrorRing,
  watchGlErrors,
} from '../src/precompile/index.js';
import {
  createTransitionMachine,
  runViewTransition,
  sharedElementPairs,
} from '../src/transitions/index.js';
import { createCursorRig } from '../src/cursor/index.js';
import {
  parseAtlas,
  mirrorText,
  msdfSnippet,
  textFallback,
} from '../src/text/index.js';
import {
  ROUTES,
  createAboutScene,
  createHeroScene,
  createProjectScene,
  createWorkScene,
} from './scenes.js';

const win = window;
const doc = document;
const root = doc.querySelector('[data-stage-root]');
const interactionRoot = doc.querySelector('[data-showcase-interactive]') ?? root;
const statusEl = doc.querySelector('[data-showcase-status]');
const progressEl = doc.querySelector('[data-assets-progress]');
const fallbackEl = doc.querySelector('[data-showcase-fallback]');
const search = new URLSearchParams(location.search);
const forcedTier = ['high', 'medium', 'low'].includes(search.get('tier')) ? search.get('tier') : null;
const requestedCount = Number(search.get('count')) > 0 ? Math.floor(Number(search.get('count'))) : 4096;
const prefersReducedMotion = () => {
  try {
    return win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  } catch {
    return false;
  }
};

const ROUTE_LABELS = {
  home: 'Home',
  work: 'Work',
  project: 'Project',
  about: 'About',
};
const normalizeRoute = (id) => {
  const value = String(id ?? '').trim();
  if (ROUTES.includes(value)) return value;
  if (value === 'hero') return 'home';
  return null;
};
const routeFromLocation = () => {
  const hash = String(location.hash || '').replace(/^#\/?/, '').split(/[/?]/)[0];
  const fromHash = normalizeRoute(hash);
  if (fromHash) return fromHash;
  const fromQuery = normalizeRoute(new URLSearchParams(location.search).get('route'));
  return fromQuery ?? 'home';
};

const factories = {
  home: createHeroScene,
  work: createWorkScene,
  project: createProjectScene,
  about: createAboutScene,
};

const state = {
  route: routeFromLocation(),
  effectiveTier: forcedTier ?? (root ? 'high' : 'unavailable'),
  passNames: [],
  frames: 0,
  drawCalls: 0,
  disposed: 0,
  hoverId: null,
  selectedId: null,
  progressEvents: [],
  assetDone: false,
  assetTier: null,
  preloaded: { home: false, work: false, project: false, about: false },
  heroLoaded: false,
  envHelperCalled: false,
  envApplied: false,
  backdrop: false,
  loadError: null,
  particles: { count: 0, cap: 0, cpu: false },
  selectionIndex: 0,
  timelineProgress: 0,
  pose: { cameraX: 0, cameraY: 0.18, cameraZ: 4.2, modelYaw: 0, backdropShift: 0 },
  intro: null,
  handoff: null,
  precompile: { manifest: [], warm: null, done: false, timedOut: false, ms: 0, programs: 0, error: null },
  glErrors: [],
  lastRouteTransition: null,
  cursor: null,
  pointer: { x: 0.5, y: 0.5 },
  textMirror: null,
  textSnippet: null,
};

const scenes = {};
let stageHandle = null;
let ctx = null;
let bridge = null;
let intro = null;
let errorRing = null;
let envRef = null;
let envTexture = null;
let transitionSequence = 0;
let pendingRoute = null;
const transitionMachine = createTransitionMachine({
  initialRoute: state.route,
  durations: { leaving: 140, loading: 40, entering: 180 },
});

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

const registry = createAssetRegistry({ loader: appLoader, tier: forcedTier ?? 'high' });
const assetEntry = {
  variants: {
    high: './assets/hero.gltf?tier=high',
    medium: './assets/hero.gltf?tier=medium',
    low: './assets/hero.gltf?tier=low',
  },
  parse(gltf) {
    return {
      gltf,
      dispose() {
        // The hero scene owns the loaded geometry and materials; the stage disposes both.
      },
    };
  },
};

function ensureScene(id) {
  const route = normalizeRoute(id) ?? 'home';
  if (scenes[route]) return scenes[route];
  const scene = factories[route]();
  scenes[route] = scene;
  if (envRef?.texture) scene.scene.environment = envRef.texture;
  if (ctx) scene.resize?.(ctx.width, ctx.height);
  state.preloaded[route] = true;
  return scene;
}

function currentRoute() {
  return ensureScene(state.route);
}

function preloadRoutes() {
  const build = () => {
    for (const id of ROUTES) {
      if (!scenes[id]) ensureScene(id);
    }
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(build, { timeout: 600 });
  } else {
    win.setTimeout(build, 60);
  }
}

ensureScene(state.route);

function createHeroTimeline() {
  return createTimeline({
    duration: 1,
    tracks: [
      {
        key: 'cameraX',
        keys: [
          { at: 0, value: 0, ease: 'inOutCubic' },
          { at: 1, value: 0.85, ease: 'inOutCubic' },
        ],
      },
      {
        key: 'cameraY',
        keys: [
          { at: 0, value: 0.18, ease: 'inOutCubic' },
          { at: 0.5, value: 0.58, ease: 'inOutCubic' },
          { at: 1, value: 0.34, ease: 'inOutCubic' },
        ],
      },
      {
        key: 'cameraZ',
        keys: [
          { at: 0, value: 4.2, ease: 'inOutCubic' },
          { at: 1, value: 3.15, ease: 'inOutCubic' },
        ],
      },
      {
        key: 'modelYaw',
        keys: [
          { at: 0, value: 0, ease: 'inOutCubic' },
          { at: 1, value: 1.35, ease: 'inOutCubic' },
        ],
      },
      {
        key: 'backdropShift',
        keys: [
          { at: 0, value: 0, ease: 'inOutCubic' },
          { at: 1, value: 1, ease: 'inOutCubic' },
        ],
      },
    ],
  });
}

function makeEnvironmentTexture() {
  const width = 64;
  const height = 32;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const v = y / (height - 1);
    const horizon = Math.exp(-Math.pow((v - 0.52) * 5.5, 2));
    for (let x = 0; x < width; x += 1) {
      const u = x / (width - 1);
      const spot = Math.exp(-Math.pow((u - 0.72) * 7, 2) - Math.pow((v - 0.36) * 7, 2));
      const sky = [58 + 80 * (1 - v), 78 + 96 * (1 - v), 122 + 110 * (1 - v)];
      const floor = [26, 22, 20];
      const mix = Math.min(1, Math.max(0, (v - 0.42) * 3.2));
      const r = Math.min(255, sky[0] * (1 - mix) + floor[0] * mix + horizon * 60 + spot * 150);
      const g = Math.min(255, sky[1] * (1 - mix) + floor[1] * mix + horizon * 42 + spot * 112);
      const b = Math.min(255, sky[2] * (1 - mix) + floor[2] * mix + horizon * 28 + spot * 70);
      const offset = (y * width + x) * 4;
      data[offset] = Math.round(r);
      data[offset + 1] = Math.round(g);
      data[offset + 2] = Math.round(b);
      data[offset + 3] = 255;
    }
  }
  const texture = new DataTexture(data, width, height, RGBAFormat, UnsignedByteType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function syncRouteDom() {
  for (const button of doc.querySelectorAll('[data-route]')) {
    const active = button.dataset?.route === state.route;
    button.setAttribute('aria-current', active ? 'page' : 'false');
    button.setAttribute('aria-pressed', String(active));
  }
  for (const panel of doc.querySelectorAll('[data-route-panel]')) {
    panel.hidden = panel.dataset.routePanel !== state.route;
  }
  for (const panel of doc.querySelectorAll('[data-route-deck-panel]')) {
    panel.hidden = panel.dataset.routeDeckPanel !== state.route;
  }
  const label = doc.querySelector('[data-route-label]');
  if (label) label.textContent = ROUTE_LABELS[state.route] ?? state.route;
  if (statusEl) {
    statusEl.textContent = state.effectiveTier === 'unavailable'
      ? 'Showcase / WebGL2 unavailable'
      : `Showcase / ${state.route} / ${state.effectiveTier} / ${state.passNames.length} passes`;
  }
  if (root) root.dataset.route = state.route;
}

function syncSelectDom() {
  for (const button of doc.querySelectorAll('[data-pick-id]')) {
    const active = button.getAttribute('data-pick-id') === state.selectedId;
    button.setAttribute('aria-pressed', String(active));
  }
}

function collectSharedRects() {
  const list = [];
  for (const element of doc.querySelectorAll('[data-shared]')) {
    if (element.closest?.('[hidden]')) continue;
    const rect = element.getBoundingClientRect?.();
    if (!rect) continue;
    list.push({
      id: element.dataset.shared,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    });
  }
  return list;
}

function syncIntroDom() {
  if (!intro) return;
  const snap = intro.snapshot();
  state.intro = snap;
  const curtain = doc.querySelector('[data-intro-curtain]');
  if (curtain) {
    const descriptor = curtainDescriptor(snap.reveal, { panels: 5, direction: 'up' });
    const panels = curtain.querySelectorAll('.intro-curtain-panel');
    for (let index = 0; index < panels.length; index += 1) {
      panels[index].style.transform = `translateY(${(descriptor.offsets[index] ?? 0) * 100}%)`;
    }
    curtain.hidden = snap.state === 'done';
    curtain.setAttribute('aria-hidden', 'true');
    curtain.dataset.state = snap.state;
  }
  const arc = doc.querySelector('[data-intro-arc]');
  if (arc) {
    const descriptor = arcDescriptor(snap.progress, { radius: 22 });
    arc.style.setProperty('--arc-dash', String(descriptor.dash));
    arc.style.setProperty('--arc-offset', String(descriptor.offset));
    arc.style.setProperty('--arc-progress', String(snap.progress));
    arc.dataset.progress = snap.progress.toFixed(3);
  }
  const skipButton = doc.querySelector('[data-intro-skip]');
  if (skipButton) {
    skipButton.disabled = snap.state === 'done';
    skipButton.hidden = snap.state === 'done';
  }
  if (snap.state === 'done') {
    if (!state.handoff) state.handoff = domHandoff();
    root?.setAttribute('aria-busy', String(state.handoff.ariaBusy));
    interactionRoot?.toggleAttribute?.('inert', state.handoff.inert);
  } else if (!state.handoff) {
    root?.setAttribute('aria-busy', 'true');
  }
}

function finishIntroTask(id) {
  if (!intro) return;
  try {
    intro.completeTask(id);
  } catch {
    // A task that already finished keeps the intro moving.
  }
  syncIntroDom();
}

function applyRouteCore(id, { immediate = false } = {}) {
  const nextId = normalizeRoute(id) ?? 'home';
  if (nextId === state.route && ctx) {
    syncRouteDom();
    return;
  }
  const previous = state.route;
  const previousScene = currentRoute();
  state.route = nextId;
  ensureScene(nextId);
  syncRouteDom();
  const nextScene = currentRoute();
  if (!ctx) {
    return;
  }
  if (ctx.isStatic || immediate || previous === nextId) {
    ctx.fade = null;
    ctx.crossFade?.reset?.();
    ctx.syncStageRoute();
    if (ctx.isStatic) root?.dispatchEvent(new CustomEvent('ns:select', { bubbles: true }));
  } else {
    ctx.fade = { from: previousScene, to: nextScene };
    ctx.crossFade?.reset?.();
  }
  ctx.syncBridge(nextScene);
  preloadRoutes();
}

function applyRoute(id, options = {}) {
  const nextId = normalizeRoute(id) ?? 'home';
  if (nextId === state.route && ctx) {
    syncRouteDom();
    return Promise.resolve(nextId);
  }
  if (!ctx || options.immediate) {
    applyRouteCore(nextId, options);
    return Promise.resolve(nextId);
  }
  const previousId = state.route;
  const previousRects = collectSharedRects();
  const sequence = ++transitionSequence;
  pendingRoute = nextId;
  transitionMachine.start(nextId);
  state.lastRouteTransition = {
    from: previousId,
    to: nextId,
    mode: null,
    state: transitionMachine.snapshot().state,
    pairs: [],
  };
  const update = () => {
    if (sequence !== transitionSequence) return 0;
    applyRouteCore(nextId, options);
    const nextRects = collectSharedRects();
    const pairs = sharedElementPairs(previousRects, nextRects);
    state.lastRouteTransition = {
      ...(state.lastRouteTransition ?? { from: previousId, to: nextId }),
      pairs: pairs.map((pair) => ({
        id: pair.id,
        from: { ...pair.from },
        to: { ...pair.to },
      })),
    };
    return pairs.length;
  };
  return runViewTransition(doc, update, { reducedMotion: prefersReducedMotion() })
    .then((result) => {
      if (sequence === transitionSequence) {
        pendingRoute = null;
        transitionMachine.loaded();
        transitionMachine.done();
        state.lastRouteTransition = {
          ...(state.lastRouteTransition ?? { from: previousId, to: nextId }),
          mode: result.mode,
          state: transitionMachine.snapshot().state,
        };
      }
      return nextId;
    })
    .catch((error) => {
      if (sequence === transitionSequence) {
        pendingRoute = null;
        transitionMachine.cancel();
        state.lastRouteTransition = {
          ...(state.lastRouteTransition ?? { from: previousId, to: nextId }),
          state: transitionMachine.snapshot().state,
        };
      }
      throw error;
    });
}

function showFallback() {
  state.effectiveTier = 'unavailable';
  if (!state.handoff) state.handoff = domHandoff();
  if (fallbackEl) fallbackEl.hidden = false;
  if (progressEl) progressEl.textContent = 'WebGL2 unavailable — DOM fallback shown';
  const skipButton = doc.querySelector('[data-intro-skip]');
  if (skipButton) {
    skipButton.hidden = true;
    skipButton.disabled = true;
  }
  const curtain = doc.querySelector('[data-intro-curtain]');
  if (curtain) curtain.hidden = true;
  for (const canvas of doc.querySelectorAll('[data-stage-root] canvas')) {
    canvas.parentNode?.removeChild?.(canvas);
  }
  syncRouteDom();
}

const api = {
  get route() { return state.route; },
  get routes() { return [...ROUTES]; },
  get tier() { return state.effectiveTier; },
  get passNames() { return [...state.passNames]; },
  get passCount() { return state.passNames.length; },
  get frames() { return state.frames; },
  get drawCalls() { return state.drawCalls; },
  get disposed() { return state.disposed; },
  get hoverId() { return state.hoverId; },
  get selectedId() { return state.selectedId; },
  get progressEvents() { return state.progressEvents.map((event) => ({ ...event })); },
  get assetDone() { return state.assetDone; },
  get assetTier() { return state.assetTier; },
  get preloaded() { return { ...state.preloaded }; },
  get heroLoaded() { return state.heroLoaded; },
  get envHelperCalled() { return state.envHelperCalled; },
  get envApplied() { return state.envApplied; },
  get backdrop() { return state.backdrop; },
  get loadError() { return state.loadError; },
  get particlesCount() { return state.particles.count; },
  get particlesCap() { return state.particles.cap; },
  get particlesCpu() { return state.particles.cpu; },
  get timelineProgress() { return state.timelineProgress; },
  get pose() { return { ...state.pose }; },
  get bridgeState() {
    const snap = bridge?.snapshot();
    if (!snap) return null;
    return { ...snap, planes: snap.planes.map((plane) => ({ ...plane })) };
  },
  get bridgePlanes() {
    return bridge?.snapshot().planes?.map((plane) => ({ ...plane })) ?? [];
  },
  get intro() { return state.intro ? { ...state.intro, tasks: state.intro.tasks.map((task) => ({ ...task })) } : null; },
  get handoff() { return state.handoff ? { ...state.handoff } : null; },
  get precompile() {
    return {
      ...state.precompile,
      manifest: state.precompile.manifest.map((row) => ({ ...row })),
      warm: state.precompile.warm ? { ...state.precompile.warm } : null,
    };
  },
  get glErrors() { return [...state.glErrors]; },
  get textMirror() {
    return state.textMirror
      ? {
        ...state.textMirror,
        glyphs: (state.textMirror.glyphs ?? []).map((glyph) => ({ ...glyph })),
      }
      : null;
  },
  get textSnippet() {
    return state.textSnippet
      ? { ...state.textSnippet, defines: { ...state.textSnippet.defines } }
      : null;
  },
  get cursor() {
    return state.cursor
      ? { ...state.cursor, snapshot: state.cursor.snapshot ? { ...state.cursor.snapshot } : null }
      : null;
  },
  get transitionState() { return transitionMachine.snapshot(); },
  get lastRouteTransition() {
    return state.lastRouteTransition
      ? {
        ...state.lastRouteTransition,
        pairs: state.lastRouteTransition.pairs.map((pair) => ({
          id: pair.id,
          from: { ...pair.from },
          to: { ...pair.to },
        })),
      }
      : null;
  },
  skipIntro() {
    intro?.skip();
    syncIntroDom();
    return api.intro;
  },
  stats,
  setRoute(id) {
    goRoute(id);
  },
  destroy() {
    stageHandle?.destroy?.();
  },
};

function baseStats() {
  return {
    tier: state.effectiveTier,
    quality: state.effectiveTier,
    dpr: 1,
    framesRendered: 0,
    drawCalls: 0,
    paused: false,
    hidden: false,
    offscreen: false,
    reducedMotion: state.effectiveTier === 'static',
    contextLost: false,
    destroyed: false,
    lastDelta: 0,
  };
}

function stats() {
  const base = stageHandle?.stats?.() ?? baseStats();
  return {
    ...base,
    mode: 'showcase',
    route: state.route,
    passCount: state.passNames.length,
    passNames: [...state.passNames],
    showcaseFrames: state.frames,
    drawCalls: base.drawCalls || state.drawCalls,
    heroLoaded: state.heroLoaded,
    particlesCount: state.particles.count,
    particlesCap: state.particles.cap,
    particleCpu: state.particles.cpu,
  };
}

win.__PROSCENIUM_SHOWCASE__ = api;
try {
  Object.defineProperty(win, '__PROSCENIUM_STATS__', { configurable: true, get: stats });
} catch {
  win.__PROSCENIUM_STATS__ = stats();
}
win.__SHOWCASE_MEASURE__ = (frames = 300, warmup = 30) => new Promise((resolve) => {
  if (typeof win.__SHOWCASE_MEASURE_INNER__ !== 'function') {
    resolve(null);
    return;
  }
  win.__SHOWCASE_MEASURE_INNER__(frames, warmup).then(resolve);
});

function goRoute(id) {
  const nextId = normalizeRoute(id);
  if (!nextId) return;
  try {
    if (location.hash !== `#/${nextId}`) location.hash = `#/${nextId}`;
  } catch {
    // The route still switches below.
  }
  applyRoute(nextId);
}

for (const button of doc.querySelectorAll('[data-route]')) {
  button.addEventListener('click', () => {
    goRoute(button.dataset?.route);
  });
}
win.addEventListener('hashchange', () => {
  const nextId = routeFromLocation();
  if (nextId === pendingRoute) return;
  applyRoute(nextId);
});
const skipIntroButton = doc.querySelector('[data-intro-skip]');
skipIntroButton?.addEventListener('click', () => {
  intro?.skip();
  syncIntroDom();
});
for (const button of doc.querySelectorAll('[data-select]')) {
  button.addEventListener('click', () => {
    root?.dispatchEvent(new CustomEvent('ns:select', { detail: { id: button.dataset?.select }, bubbles: true }));
  });
}
root?.addEventListener('ns:select', () => {
  state.selectionIndex += 1;
});

function summarize(samples) {
  const values = samples.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (values.length === 0) return { count: 0, p50: 0, p95: 0, mean: 0, max: 0 };
  const at = (ratio) => values[Math.min(values.length - 1, Math.floor((values.length - 1) * ratio))];
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return { count: values.length, p50: at(0.5), p95: at(0.95), mean, max: values[values.length - 1] };
}

if (root) {
  syncRouteDom();
  stageHandle = mountStage(root, {
    sceneFor: () => {
      const active = currentRoute();
      return { scene: active.scene, camera: active.camera };
    },
    selectEvent: 'ns:select',
    assets: registry,
    createRenderer: ({ canvas, gl }) => new WebGLRenderer({
      canvas,
      context: gl,
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    }),
    setup: ({ tier, renderer, gl }) => {
      const isStatic = tier === 'static';
      const quality = forcedTier ?? (isStatic ? 'low' : tier);
      state.effectiveTier = forcedTier ?? tier;
      intro = createIntro({
        minDuration: 700,
        timeout: 2000,
        reducedMotion: prefersReducedMotion(),
      });
      intro.addTask('hero-asset', 3);
      intro.addTask('shader-warmup', 2);
      syncIntroDom();
      errorRing = createErrorRing(16);
      const passes = passesFor(quality);
      state.passNames = passes.map((pass) => pass.name);
      renderer.setClearColor(0x07090b, 1);
      renderer.info.autoReset = false;
      const debugInfo = gl?.getExtension?.('WEBGL_debug_renderer_info');
      const gpu = debugInfo && gl ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : 'WebGL2';

      const initialRect = root.getBoundingClientRect?.() ?? { width: 800, height: 450 };
      let width = Math.max(1, Math.round(initialRect.width || 800));
      let height = Math.max(1, Math.round(initialRect.height || Math.round((width * 9) / 16)));
      const post = createPost({ renderer, tier: { quality, dpr: 1 }, passes, width: 1, height: 1 });
      const crossFade = createCrossFade({ renderer, duration: 0.55, tier: quality });
      envTexture = makeEnvironmentTexture();
      state.envHelperCalled = true;
      createEnvironment(renderer, { source: envTexture, format: 'equirect', size: 128 }).then((env) => {
        if (disposed) {
          env?.dispose?.();
          return;
        }
        if (!env) return;
        envRef = env;
        for (const scene of Object.values(scenes)) scene.scene.environment = env.texture;
        state.envApplied = true;
      }).catch((error) => {
        state.loadError = String(error?.message ?? error);
      });

      state.backdrop = Boolean(ensureScene('home').backdropMaterial);
      let pixelRatio = 1;
      let disposed = false;
      let time = 0;
      let lastDelta = 0;
      let measure = null;
      let fade = null;

      const bridgeGroup = new Group();
      const bridgeMeshes = new Map();
      const planeGeometry = new PlaneGeometry(1, 1);
      const bridgeColors = [0x4cc9f0, 0xe0b45c, 0xb23a48, 0xc8b6ff];
      let trackedIds = new Set();
      let bridgeScene = null;

      const windowViewport = () => ({
        width: Math.max(1, Number(win.innerWidth) || width),
        height: Math.max(1, Number(win.innerHeight) || height),
      });
      bridge = createBridge({
        viewport: windowViewport(),
        tier: quality,
        readRect: (el) => el.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 0, height: 0 },
      });

      function clearBridgeMeshes() {
        for (const mesh of bridgeMeshes.values()) {
          bridgeGroup.remove(mesh);
          mesh.material?.dispose?.();
        }
        bridgeMeshes.clear();
      }

      function syncBridgeTracks() {
        const elements = [...doc.querySelectorAll(`[data-gl-route="${state.route}"]`)];
        const nextIds = new Set();
        for (const element of elements) {
          const id = element.dataset?.gl;
          if (typeof id === 'string' && id !== '') nextIds.add(id);
        }
        for (const id of trackedIds) {
          if (!nextIds.has(id)) bridge.untrack(id);
        }
        for (const element of elements) {
          const id = element.dataset?.gl;
          if (typeof id === 'string' && id !== '' && !trackedIds.has(id)) {
            bridge.track(id, element);
          }
        }
        trackedIds = nextIds;
      }

      function applyBridgePlanes(sceneDesc, planes) {
        const camera = sceneDesc.camera;
        const zDistance = Math.max(0.1, Math.abs(camera?.position?.z ?? 4));
        const fov = ((camera?.fov ?? 45) * Math.PI) / 180;
        const worldPerPx = (2 * zDistance * Math.tan(fov / 2)) / Math.max(1, Number(win.innerHeight) || height);
        const visible = new Set();
        for (const [index, plane] of planes.entries()) {
          visible.add(plane.id);
          let mesh = bridgeMeshes.get(plane.id);
          if (!mesh) {
            mesh = new Mesh(planeGeometry, new MeshBasicMaterial({
              color: bridgeColors[index % bridgeColors.length],
              transparent: true,
              opacity: 0.42,
              depthWrite: false,
            }));
            bridgeMeshes.set(plane.id, mesh);
            bridgeGroup.add(mesh);
          }
          mesh.visible = true;
          mesh.position.set(plane.cx * worldPerPx, plane.cy * worldPerPx, -0.8);
          mesh.scale.set(Math.max(0.001, plane.w * worldPerPx), Math.max(0.001, plane.h * worldPerPx), 1);
        }
        for (const [id, mesh] of bridgeMeshes) {
          if (!visible.has(id)) mesh.visible = false;
        }
      }

      function syncBridge(sceneDesc = currentRoute()) {
        if (!bridge || disposed) return;
        if (bridgeScene !== sceneDesc) {
          if (bridgeGroup.parent) bridgeGroup.parent.remove(bridgeGroup);
          sceneDesc.scene.add(bridgeGroup);
          clearBridgeMeshes();
          bridgeScene = sceneDesc;
        }
        syncBridgeTracks();
        const planes = bridge.sync();
        applyBridgePlanes(sceneDesc, planes);
      }

      ctx = {
        get isStatic() { return isStatic; },
        get width() { return width; },
        get height() { return height; },
        crossFade,
        get fade() { return fade; },
        set fade(value) { fade = value; },
        syncStageRoute() {
          if (state.route === 'project') ensureScene('project');
        },
        syncBridge,
      };

      // The stage is pinned from the first pixel: the shell is sticky at the top of its own
      // track, so the document scroll drives the timeline over the track's range and not over
      // the document's. Measured on load and on resize, never per frame.
      const trackEl = doc.querySelector('[data-stage-track]');
      const shellEl = doc.querySelector('[data-stage-shell]');
      const scrollRange = { start: 0, length: 1 };
      function measureScrollRange() {
        if (!trackEl || !shellEl) return;
        const track = trackEl.getBoundingClientRect();
        const shell = shellEl.getBoundingClientRect();
        scrollRange.start = track.top + (Number(win.scrollY) || 0);
        scrollRange.length = Math.max(1, track.height - shell.height);
      }
      measureScrollRange();

      const timeline = createHeroTimeline();
      const timelineDriver = createTimelineDriver(timeline, {
        mode: 'scroll',
        root: doc,
        smoothing: 0.22,
        scrollRange,
      });

      const pointer = createPointer(root);
      const particles = createParticles({
        renderer,
        count: requestedCount,
        tier: quality,
        attractors: [
          { position: { x: 0, y: 0, z: 0 }, strength: 0.55 },
          { position: { x: -1.1, y: 0.6, z: 0.2 }, strength: 0.3 },
        ],
        pointer,
      });
      particles.uniforms.uSize.value = 0.036;
      particles.uniforms.uColor.value.set(0.78, 0.86, 1.0);
      const home = ensureScene('home');
      for (const id of ROUTES) ensureScene(id);
      home.scene.add(particles.points);
      state.particles = { count: particles.count, cap: particles.cap, cpu: particles.cpu };

      const cursorRig = createCursorRig({
        tier: quality,
        settings: { radius: 0.18, strength: 1.4, damping: 0.14, trail: 0.35, snap: 0.25 },
        pointer: { x: 0.5, y: 0.5 },
      });
      const workCards = () => [...doc.querySelectorAll('[data-route-panel="work"] .work-card')];
      const workMagnets = () => workCards().map((card) => {
        const rect = card.getBoundingClientRect();
        const w = Math.max(1, Number(win.innerWidth) || 1);
        const h = Math.max(1, Number(win.innerHeight) || 1);
        return {
          x: (rect.left + rect.width / 2) / w,
          y: (rect.top + rect.height / 2) / h,
          strength: 1,
          radius: 1.5,
        };
      });
      function updateCursor(step) {
        cursorRig.update(step, {
          pointer: { x: state.pointer.x, y: state.pointer.y },
          magnets: workMagnets(),
          tier: quality,
          reducedMotion: prefersReducedMotion(),
          visible: !doc.hidden,
        });
        const pull = cursorRig.pull({ x: state.pointer.x, y: state.pointer.y });
        const cards = workCards();
        const magnetCard = pull.active ? (cards[pull.magnet]?.dataset?.gl ?? null) : null;
        const active = state.route === 'work' && pull.active && magnetCard !== null;
        const spot = doc.querySelector('[data-cursor-spot]');
        if (spot) {
          const w = Math.max(1, Number(win.innerWidth) || 1);
          const h = Math.max(1, Number(win.innerHeight) || 1);
          spot.style.transform = `translate(${state.pointer.x * w}px, ${state.pointer.y * h}px)`;
          spot.style.opacity = active ? '1' : '0';
          spot.dataset.magnet = active ? magnetCard : '';
          spot.dataset.active = String(active);
        }
        state.cursor = {
          tier: cursorRig.snapshot().tier,
          x: state.pointer.x,
          y: state.pointer.y,
          active,
          magnet: active ? magnetCard : null,
          magnetIndex: active ? pull.magnet : -1,
          influence: pull.influence,
          distance: pull.distance,
          strength: pull.strength,
          pullX: pull.pullX,
          pullY: pull.pullY,
          snapshot: cursorRig.snapshot(),
        };
      }
      const onPointerMove = (event) => {
        const w = Math.max(1, Number(win.innerWidth) || 1);
        const h = Math.max(1, Number(win.innerHeight) || 1);
        state.pointer = {
          x: Math.min(1, Math.max(0, (Number(event.clientX) || 0) / w)),
          y: Math.min(1, Math.max(0, (Number(event.clientY) || 0) / h)),
        };
        const spot = doc.querySelector('[data-cursor-spot]');
        if (spot) {
          spot.style.transform = `translate(${Number(event.clientX) || 0}px, ${Number(event.clientY) || 0}px)`;
        }
      };
      doc.addEventListener?.('pointermove', onPointerMove, { passive: true });

      const homeHeadline = doc.querySelector('[data-home-headline]');
      const textGroup = new Group();
      home.scene.add(textGroup);
      const textGeometry = new PlaneGeometry(1, 1);
      let textMaterial = null;
      let textTexture = null;
      let textLayout = null;
      let textMeshes = [];
      function positionTextPlanes() {
        if (!textLayout || !homeHeadline) return;
        const rect = homeHeadline.getBoundingClientRect?.();
        if (!rect) return;
        const camera = home.camera;
        const fov = ((camera.fov ?? 45) * Math.PI) / 180;
        const wpp = (2 * Math.max(0.1, Math.abs(camera.position.z)) * Math.tan(fov / 2))
          / Math.max(1, Number(win.innerHeight) || 1);
        const centerX = Math.max(1, Number(win.innerWidth) || 1) / 2;
        const centerY = Math.max(1, Number(win.innerHeight) || 1) / 2;
        const baseline = rect.top + rect.height * 0.78;
        for (const mesh of textMeshes) {
          const glyph = mesh.userData.glyph;
          const cx = (rect.left + glyph.x + glyph.w / 2) - centerX;
          const cy = centerY - baseline + glyph.y + glyph.h / 2;
          mesh.position.set(cx * wpp, cy * wpp, 0.4);
          mesh.scale.set(Math.max(0.001, glyph.w * wpp), Math.max(0.001, glyph.h * wpp), 1);
        }
      }
      function buildTextMirror() {
        if (!homeHeadline) return;
        const headingText = String(homeHeadline.textContent ?? '').trim();
        const characters = [...new Set([...headingText].filter((char) => char.trim() !== ''))];
        if (characters.length === 0) return;
        const cell = 64;
        const columns = Math.ceil(Math.sqrt(characters.length));
        const rows = Math.ceil(characters.length / columns);
        const canvas = doc.createElement('canvas');
        canvas.width = columns * cell;
        canvas.height = rows * cell;
        const context = canvas.getContext?.('2d');
        if (!context) {
          state.textMirror = { text: headingText, fallback: 'dom', tier: quality };
          return;
        }
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.font = '600 46px "IBM Plex Sans", "Segoe UI", system-ui, sans-serif';
        context.textBaseline = 'alphabetic';
        context.fillStyle = '#fff4d6';
        const glyphs = characters.map((char, index) => {
          const col = index % columns;
          const row = Math.floor(index / columns);
          const x = col * cell;
          const y = row * cell;
          context.fillText(char, x + 6, y + 48);
          const advance = Math.max(8, Math.ceil(context.measureText(char).width) + 4);
          return {
            unicode: char.codePointAt(0),
            advance,
            planeBounds: { left: 0, top: 48, right: advance, bottom: -16 },
            atlasBounds: { left: x, top: y, right: x + cell, bottom: y + cell },
          };
        });
        const atlas = parseAtlas({
          atlas: {
            type: 'msdf',
            distanceRange: 4,
            size: 32,
            width: canvas.width,
            height: canvas.height,
            yOrigin: 'bottom',
          },
          metrics: {
            emSize: 64,
            lineHeight: 80,
            ascender: 48,
            descender: -16,
            underlineY: -4,
            underlineThickness: 2,
          },
          glyphs,
          kerning: [],
        });
        const layout = mirrorText(atlas, headingText, { size: 36, tier: quality });
        textLayout = layout;
        textTexture?.dispose?.();
        textMaterial?.dispose?.();
        textTexture = new CanvasTexture(canvas);
        textTexture.colorSpace = SRGBColorSpace;
        textTexture.minFilter = LinearFilter;
        textTexture.magFilter = LinearFilter;
        textTexture.needsUpdate = true;
        textMaterial = new MeshBasicMaterial({
          map: textTexture,
          transparent: true,
          depthWrite: false,
          depthTest: false,
        });
        while (textGroup.children.length > 0) textGroup.remove(textGroup.children[0]);
        textMeshes = layout.glyphs.map((glyph) => {
          const mesh = new Mesh(textGeometry, textMaterial);
          mesh.userData.glyph = glyph;
          mesh.renderOrder = 2;
          textGroup.add(mesh);
          return mesh;
        });
        const snippet = msdfSnippet({ tier: quality, size: 36, reducedMotion: prefersReducedMotion() });
        state.textSnippet = { name: snippet.name, sha256: snippet.sha256, defines: { ...snippet.defines } };
        state.textMirror = {
          text: headingText,
          tier: layout.tier,
          fallback: textFallback(quality, prefersReducedMotion()),
          ariaHidden: layout.ariaHidden,
          pointerEvents: layout.pointerEvents,
          domTextKept: layout.domTextKept,
          glyphCount: layout.count,
          planeCount: textMeshes.length,
          glyphs: layout.glyphs.slice(0, 4),
          truncated: layout.truncated,
          maxGlyphs: layout.maxGlyphs,
        };
        positionTextPlanes();
      }
      buildTextMirror();

      const raycaster = new Raycaster();
      const pickTargets = () => {
        const list = [home.backdrop.mesh];
        if (home.model) list.push(home.model);
        return list;
      };
      const picker = {
        pick(point) {
          if (state.route !== 'home') return null;
          return pick({
            raycaster,
            targets: pickTargets(),
            pointer: point,
            camera: home.camera,
          });
        },
      };
      const hoverSelect = bindHoverSelect({
        picker,
        root: interactionRoot,
        onHover(id) {
          state.hoverId = id;
        },
        onSelect(id) {
          state.selectedId = id;
          syncSelectDom();
        },
      });

      const assetTier = quality === 'static' ? 'low' : quality;
      state.assetTier = assetTier;
      registry.setTier(assetTier);
      const noteProgress = (phase) => {
        const progress = registry.progress();
        const event = { phase, ...progress };
        state.progressEvents.push(event);
        if (progressEl) {
          progressEl.setAttribute?.('data-assets-phase', phase);
          progressEl.textContent = progress.failed > 0
            ? `Hero assets unavailable (${progress.failed} failed) — DOM stays readable`
            : `Hero assets ${progress.loaded} / ${progress.total} loaded (${phase})`;
        }
        return event;
      };
      noteProgress('start');
      const loading = registry.loadAll({ hero: assetEntry });
      noteProgress('loading');
      loading.then((loaded) => {
        if (disposed) return;
        const handle = loaded.hero;
        if (handle?.gltf) {
          const model = home.setModel(handle.gltf.scene);
          model.scale?.setScalar?.(0.92);
          model.position?.set?.(0, 0.02, 0);
          state.heroLoaded = true;
        } else {
          state.loadError = state.loadError ?? 'hero asset unavailable';
        }
        noteProgress('done');
        state.assetDone = true;
        finishIntroTask('hero-asset');
      }).catch((error) => {
        state.loadError = String(error?.message ?? error);
        noteProgress('failed');
        state.assetDone = true;
        finishIntroTask('hero-asset');
      });

      const resize = () => {
        const rect = root.getBoundingClientRect?.() ?? { width: 800, height: 450 };
        width = Math.max(1, Math.round(rect.width || 800));
        height = Math.max(1, Math.round(rect.height || Math.round((width * 9) / 16)));
        const cap = width < 768 ? 1.25 : 1.75;
        const dpr = Math.min(Math.max(1, Number(win.devicePixelRatio) || 1), cap);
        pixelRatio = dpr;
        renderer.setPixelRatio(dpr);
        renderer.setSize(width, height, false);
        post.setTier({ quality, dpr });
        post.setSize(width, height);
        for (const scene of Object.values(scenes)) {
          if (scene) scene.resize(width, height);
        }
        particles.uniforms.uHeight.value = renderer.domElement?.height || Math.round(height * dpr);
        if (bridge) {
          bridge.resize(windowViewport());
          bridge.setTier(quality);
        }
        syncRouteDom();
        syncBridge();
        positionTextPlanes();
        updateCursor(0);
        measureScrollRange();
      };
      resize();
      win.addEventListener?.('resize', resize);

      const manifestSources = {};
      for (const id of ROUTES) {
        const scene = scenes[id];
        manifestSources[`${id}.backdrop.vertex`] = scene.backdropMaterial?.vertexShader ?? '';
        manifestSources[`${id}.backdrop.fragment`] = scene.backdropMaterial?.fragmentShader ?? '';
      }
      state.precompile = {
        ...state.precompile,
        manifest: shaderManifest(manifestSources),
      };
      const compilePrograms = {};
      warmup({
        compile: () => {
          for (const id of ROUTES) {
            const scene = scenes[id];
            renderer.compile(scene.scene, scene.camera);
          }
          const compiled = renderer.info?.programs ?? [];
          for (let index = 0; index < compiled.length; index += 1) {
            const entry = compiled[index];
            compilePrograms[`program-${index}`] = entry?.program ?? entry;
          }
          state.precompile = {
            ...state.precompile,
            programs: Object.keys(compilePrograms).length,
          };
        },
        poll: () => pollCompile(gl, compilePrograms),
        timeoutMs: 500,
        now: () => performance.now(),
      }).then((result) => {
        if (disposed) return;
        state.precompile = {
          ...state.precompile,
          warm: result,
          done: result.done,
          timedOut: result.timedOut,
          ms: result.ms,
        };
        finishIntroTask('shader-warmup');
      }).catch((error) => {
        if (disposed) return;
        state.precompile = {
          ...state.precompile,
          error: String(error?.message ?? error),
        };
        finishIntroTask('shader-warmup');
      });

      win.__SHOWCASE_MEASURE_INNER__ = (frames = 300, warmup = 30) => new Promise((resolve) => {
        const need = Math.max(1, Math.floor(Number(frames) || 300));
        const warm = Math.max(0, Math.floor(Number(warmup) || 0));
        measure = { samples: [], need, warmup: warm, resolve };
      });

      const update = (delta) => {
        const step = Math.min(0.05, Math.max(0, Number(delta) || 0));
        lastDelta = step;
        time += step;
        if (isStatic) {
          const times = timeline.keyTimes();
          const index = Math.min(state.selectionIndex, Math.max(0, times.length - 1));
          const at = times[index] ?? 0;
          timeline.seek(at);
          const pose = timeline.sample();
          state.timelineProgress = at;
          state.pose = { ...state.pose, ...pose };
          if (typeof home.applyPose === 'function') home.applyPose(pose);
        } else {
          const pose = timelineDriver.update(step);
          state.timelineProgress = timelineDriver.progress;
          state.pose = { ...state.pose, ...pose };
          if (typeof home.applyPose === 'function') home.applyPose(pose);
        }
        const active = currentRoute();
        active.update(step);
        if (state.route === 'home') particles.update(step);
        syncBridge(active);
        positionTextPlanes();
        updateCursor(step);
        if (intro) {
          intro.tick(step * 1000);
          syncIntroDom();
        }
      };

      const render = () => {
        if (disposed) return;
        const active = currentRoute();
        const started = measure ? performance.now() : 0;
        renderer.info.reset();
        if (fade) {
          const progress = crossFade.render(fade.from, fade.to, lastDelta);
          if (progress >= 1) fade = null;
        } else {
          post.render(active.scene, active.camera, lastDelta, {
            strength: 0.55 + Math.max(0, 0.15 - (home.pose?.backdropShift ?? 0) * 0.1),
            grain: 0.06,
            vignette: 0.3,
          });
        }
        state.frames += 1;
        state.drawCalls = Number(renderer.info.render.calls) || 0;
        if (gl && errorRing) {
          watchGlErrors(gl, errorRing);
          state.glErrors = errorRing.snapshot().entries;
        }
        if (measure) {
          gl?.finish?.();
          const elapsed = performance.now() - started;
          if (measure.warmup > 0) measure.warmup -= 1;
          else {
            measure.samples.push(elapsed);
            if (measure.samples.length >= measure.need) {
              const done = measure;
              measure = null;
              done.resolve({
                mode: 'showcase',
                route: state.route,
                tier: state.effectiveTier,
                frames: done.samples.length,
                workMs: summarize(done.samples),
                drawCalls: state.drawCalls,
                passes: state.passNames.length,
                passNames: [...state.passNames],
                renderer: gpu,
                canvas: [renderer.domElement?.width ?? 0, renderer.domElement?.height ?? 0],
                dpr: pixelRatio,
                reducedMotion: isStatic,
              });
            }
          }
        }
      };

      const dispose = () => {
        if (disposed) return;
        disposed = true;
        win.removeEventListener?.('resize', resize);
        doc.removeEventListener?.('pointermove', onPointerMove);
        timelineDriver.destroy();
        hoverSelect.destroy();
        pointer.destroy();
        particles.dispose();
        home.scene.remove(particles.points);
        clearBridgeMeshes();
        planeGeometry.dispose();
        if (bridgeGroup.parent) bridgeGroup.parent.remove(bridgeGroup);
        while (textGroup.children.length > 0) textGroup.remove(textGroup.children[0]);
        textGeometry.dispose();
        textMaterial?.dispose?.();
        textTexture?.dispose?.();
        if (textGroup.parent) textGroup.parent.remove(textGroup);
        bridge?.destroy();
        bridge = null;
        crossFade.dispose();
        post.dispose();
        for (const scene of Object.values(scenes)) scene.dispose?.();
        envRef?.dispose?.();
        if (!envRef) envTexture?.dispose?.();
        envRef = null;
        envTexture = null;
        intro = null;
        errorRing = null;
        state.disposed += 1;
      };

      return { update, render, dispose };
    },
  });
  if (!stageHandle?.canvas || stageHandle?.stats?.().tier === 'unavailable') {
    showFallback();
  } else {
    syncRouteDom();
    preloadRoutes();
  }
}
