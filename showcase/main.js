// The showcase page: one stage, two routes (hero and project), a PBR hero loaded through an
// app-side GLTFLoader, the environment helper, a procedural shader backdrop and the post
// chain through passesFor(tier). Teardown follows the stage lifecycle.

import {
  DataTexture,
  EquirectangularReflectionMapping,
  LinearFilter,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mountStage } from '../src/stage.js';
import { createEnvironment } from '../src/materials/index.js';
import { createPost, passesFor } from '../src/post/index.js';
import { createCrossFade } from '../src/scenes/crossfade.js';
import { createHeroScene, createProjectScene, ROUTES } from './scenes.js';

const win = window;
const doc = document;
const root = doc.querySelector('[data-stage-root]');
const statusEl = doc.querySelector('[data-showcase-status]');
const progressEl = doc.querySelector('[data-assets-progress]');
const fallbackEl = doc.querySelector('[data-showcase-fallback]');
const search = new URLSearchParams(location.search);
const forcedTier = ['high', 'medium', 'low'].includes(search.get('tier')) ? search.get('tier') : null;
const requestedCount = Number(search.get('count')) > 0 ? Math.floor(Number(search.get('count'))) : 4096;

const routeFromLocation = () => {
  const fromQuery = search.get('route');
  if (fromQuery && ROUTES.includes(fromQuery)) return fromQuery;
  const hash = String(location.hash || '').replace(/^#\/?/, '').split(/[/?]/)[0];
  return ROUTES.includes(hash) ? hash : 'hero';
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
  preloaded: { project: false },
  heroLoaded: false,
  envHelperCalled: false,
  envApplied: false,
  backdrop: false,
  loadError: null,
  particles: { count: 0, cap: 0, cpu: false },
};

let hero = createHeroScene();
let project = state.route === 'project' ? createProjectScene() : null;
let stageHandle = null;
let ctx = null;
let envRef = null;
let envTexture = null;

const currentRoute = () => (state.route === 'project' ? (project ?? (project = createProjectScene())) : hero);
const routeScenes = () => ({ hero, project });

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
  const label = doc.querySelector('[data-route-label]');
  if (label) label.textContent = state.route === 'hero' ? 'Hero' : 'Project';
  if (statusEl) {
    statusEl.textContent = `Showcase / ${state.route} / ${state.effectiveTier} / ${state.passNames.length} passes`;
  }
}

function syncSelectDom() {
  for (const button of doc.querySelectorAll('[data-pick-id]')) {
    const active = button.getAttribute('data-pick-id') === state.selectedId;
    button.setAttribute('aria-pressed', String(active));
  }
}

function ensureProject() {
  if (!project) project = createProjectScene();
  if (ctx) {
    if (envRef?.texture) project.scene.environment = envRef.texture;
    project.resize(ctx.width, ctx.height);
  }
  return project;
}

function preloadProject() {
  if (state.preloaded.project) return;
  const build = () => {
    if (state.preloaded.project) return;
    ensureProject();
    state.preloaded.project = true;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(build, { timeout: 600 });
  } else {
    win.setTimeout(build, 60);
  }
}

function applyRoute(id, { immediate = false } = {}) {
  const nextId = ROUTES.includes(id) ? id : 'hero';
  if (nextId === state.route && ctx) {
    syncRouteDom();
    return;
  }
  const previous = state.route;
  const previousScene = currentRoute();
  state.route = nextId;
  if (nextId === 'project') ensureProject();
  syncRouteDom();
  if (!ctx) return;
  const nextScene = currentRoute();
  if (ctx.isStatic || immediate || previous === nextId) {
    ctx.fade = null;
    ctx.crossFade?.reset?.();
    ctx.syncStageRoute();
    if (ctx.isStatic) root?.dispatchEvent(new CustomEvent('ns:select', { bubbles: true }));
    return;
  }
  ctx.fade = { from: previousScene, to: nextScene };
  ctx.crossFade?.reset?.();
}

function showFallback() {
  if (fallbackEl) fallbackEl.hidden = false;
  if (progressEl) progressEl.textContent = 'WebGL2 unavailable — DOM fallback shown';
  if (statusEl) statusEl.textContent = 'Showcase / WebGL2 unavailable';
  for (const canvas of doc.querySelectorAll('[data-stage-root] canvas')) {
    canvas.parentNode?.removeChild?.(canvas);
  }
  syncRouteDom();
}

const api = {
  get route() { return state.route; },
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
  get timelineProgress() { return 0; },
  get pose() { return { ...hero.pose }; },
  stats,
  setRoute(id) {
    if (ROUTES.includes(id)) {
      try {
        if (location.hash !== `#/${id}`) location.hash = `#/${id}`;
      } catch {
        // A history write failing still switches the route in memory.
      }
      applyRoute(id);
    }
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

for (const button of doc.querySelectorAll('[data-route]')) {
  button.addEventListener('click', () => {
    const id = button.dataset?.route;
    if (ROUTES.includes(id)) {
      try {
        if (location.hash !== `#/${id}`) location.hash = `#/${id}`;
      } catch {
        // The route still switches below.
      }
      applyRoute(id);
    }
  });
}
win.addEventListener('hashchange', () => {
  const id = routeFromLocation();
  applyRoute(id);
});
for (const button of doc.querySelectorAll('[data-select]')) {
  button.addEventListener('click', () => {
    root?.dispatchEvent(new CustomEvent('ns:select', { detail: { id: button.dataset?.select }, bubbles: true }));
  });
}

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
      const passes = passesFor(quality);
      state.passNames = passes.map((pass) => pass.name);
      renderer.setClearColor(0x07090b, 1);
      renderer.info.autoReset = false;
      const debugInfo = gl?.getExtension?.('WEBGL_debug_renderer_info');
      const gpu = debugInfo && gl ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : 'WebGL2';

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
        hero.scene.environment = env.texture;
        if (project) project.scene.environment = env.texture;
        state.envApplied = true;
      }).catch((error) => {
        state.loadError = String(error?.message ?? error);
      });

      state.backdrop = Boolean(hero.backdropMaterial);
      let width = 1;
      let height = 1;
      let pixelRatio = 1;
      let disposed = false;
      let time = 0;
      let lastDelta = 0;
      let measure = null;
      let fade = null;

      ctx = {
        get isStatic() { return isStatic; },
        get width() { return width; },
        get height() { return height; },
        crossFade,
        get fade() { return fade; },
        set fade(value) { fade = value; },
        syncStageRoute() {
          if (state.route === 'project') ensureProject();
        },
      };

      const loader = new GLTFLoader();
      loader.load('./assets/hero.gltf', (gltf) => {
        if (disposed) return;
        const model = hero.setModel(gltf.scene);
        model.scale?.setScalar?.(0.92);
        model.position?.set?.(0, 0.02, 0);
        state.heroLoaded = true;
        state.assetDone = true;
        if (progressEl) progressEl.textContent = 'Hero assets 1 / 1 loaded';
      }, undefined, (error) => {
        state.loadError = String(error?.message ?? error);
        if (progressEl) progressEl.textContent = 'Hero assets unavailable — DOM stays readable';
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
        for (const scene of Object.values(routeScenes())) {
          if (scene) scene.resize(width, height);
        }
        syncRouteDom();
      };
      resize();
      win.addEventListener?.('resize', resize);

      win.__SHOWCASE_MEASURE_INNER__ = (frames = 300, warmup = 30) => new Promise((resolve) => {
        const need = Math.max(1, Math.floor(Number(frames) || 300));
        const warm = Math.max(0, Math.floor(Number(warmup) || 0));
        measure = { samples: [], need, warmup: warm, resolve };
      });

      const update = (delta) => {
        const step = Math.min(0.05, Math.max(0, Number(delta) || 0));
        lastDelta = step;
        time += step;
        const active = currentRoute();
        active.update(step);
        if (state.route === 'hero') {
          lastPose = { ...hero.pose };
          hero.applyPose(lastPose);
        }
      };
      let lastPose = { ...hero.pose };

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
            strength: 0.55 + Math.max(0, 0.15 - hero.pose.backdropShift * 0.1),
            grain: 0.06,
            vignette: 0.3,
          });
        }
        state.frames += 1;
        state.drawCalls = Number(renderer.info.render.calls) || 0;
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
        crossFade.dispose();
        post.dispose();
        hero.dispose();
        project?.dispose?.();
        envRef?.dispose?.();
        if (!envRef) envTexture?.dispose?.();
        envRef = null;
        envTexture = null;
        state.disposed += 1;
      };

      return { update, render, dispose };
    },
  });
  if (!stageHandle?.canvas || stageHandle?.stats?.().tier === 'unavailable') {
    showFallback();
  } else {
    syncRouteDom();
    preloadProject();
  }
}
