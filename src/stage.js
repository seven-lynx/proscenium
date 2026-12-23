// Proscenium stage glue: one canvas, one renderer, WebGL2 only, lifecycle rules.
// Never wraps THREE.Scene, Mesh or Material.
import { clampDelta } from './director.js';

const RANK = { low: 0, medium: 1, high: 2 };
const HYSTERESIS = 30, FRAME_MEDIUM_MS = 12, FRAME_LOW_MS = 22, PIXEL_BUDGET = 4_000_000;
const MAX_TEXTURE_SIZE = 0x0d33, MAX_TEXTURE_UNITS = 0x8872, MAX_COMBINED_TEXTURE_UNITS = 0x8b4d;
const lower = (a, b) => (RANK[a] <= RANK[b] ? a : b);
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const pos = (v, fallback) => (num(v, 0) > 0 ? num(v, 0) : fallback);

function summarize(samples) {
  if (samples.length === 0) return { p50: 0, p95: 0 };
  const sorted = samples.slice().sort((a, b) => a - b);
  const at = (ratio) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))];
  return { p50: at(0.5), p95: at(0.95) };
}

/** Read context limits; a missing context yields conservative defaults. */
export function contextLimits(gl) {
  const read = (c) => { try { return pos(gl?.getParameter?.(c), 0); } catch { return 0; } };
  return {
    maxTextureSize: read(MAX_TEXTURE_SIZE) || 2048,
    maxTextureUnits: read(MAX_TEXTURE_UNITS) || read(MAX_COMBINED_TEXTURE_UNITS) || 8,
  };
}

/** Downgrade-only tier resolution with frame-cost hysteresis. */
export function resolveTier(signals = {}) {
  const previous = signals.previous ?? {};
  const prevQuality = RANK[previous.quality] !== undefined ? previous.quality : 'high';
  const requestedDpr = Math.max(1, num(signals.dpr, 1));
  const prevDpr = Math.max(1, num(previous.dpr, requestedDpr));
  const maxTextureSize = pos(signals.maxTextureSize, 8192);
  const maxTextureUnits = pos(signals.maxTextureUnits, 16);
  let cap = 'high';
  if (maxTextureSize < 2048 || maxTextureUnits < 8) cap = 'low';
  else if (maxTextureSize < 4096 || maxTextureUnits < 16) cap = 'medium';
  const width = Math.max(1, num(signals.width, 1280));
  const height = Math.max(1, num(signals.height, 720));
  if (width < 480 || height < 320) cap = lower(cap, 'low');
  else if (width <= 1024 || height <= 640) cap = lower(cap, 'medium');
  const area = width * height;
  let dprCap = requestedDpr;
  if (area * requestedDpr * requestedDpr > PIXEL_BUDGET) {
    dprCap = Math.max(1, Math.floor(Math.sqrt(PIXEL_BUDGET / area) * 10) / 10);
  }
  if (Math.max(0, num(signals.frameSamples, 0)) >= HYSTERESIS) {
    const ms = num(signals.avgFrameMs, 0);
    if (ms > FRAME_LOW_MS) cap = lower(cap, 'low');
    else if (ms > FRAME_MEDIUM_MS) cap = lower(cap, 'medium');
  }
  const quality = lower(prevQuality, cap);
  const dpr = Math.min(prevDpr, dprCap);
  const tier = signals.reducedMotion ? 'static'
    : signals.hidden || signals.offscreen || signals.paused ? 'paused' : quality;
  return { tier, quality, dpr };
}

function unavailable(reason) {
  const state = { tier: 'unavailable', quality: 'low', dpr: 1, reason };
  return {
    canvas: null, renderer: null, gl: null, scene: null, camera: null,
    stats: () => ({
      ...state, frames: 0, framesRendered: 0, frameMsP50: 0, frameMsP95: 0, drawCalls: 0,
      lastDelta: 0, contextLost: true, destroyed: true, unavailable: true,
    }),
    render: () => {}, destroy: () => {},
  };
}

/** Mount the stage: sceneFor(tier, initialParams), setup(...) -> { update, dispose }. */
export function mountStage(root, options = {}) {
  if (!root) throw new TypeError('mountStage(root, options): root is required');
  if (typeof options?.sceneFor !== 'function') {
    throw new TypeError('mountStage(root, options): options.sceneFor must be a function');
  }
  if (typeof options?.setup !== 'function') {
    throw new TypeError('mountStage(root, options): options.setup must be a function');
  }
  const doc = options.document ?? root.ownerDocument ?? globalThis.document;
  const win = options.window ?? doc?.defaultView ?? globalThis;
  const initialParams = options.initialParams ?? {};
  const listeners = [];
  const observers = [];
  const state = {
    destroyed: false, contextLost: false, paused: false, hidden: !!doc?.hidden, offscreen: false,
    reducedMotion: false, frames: 0, tier: 'high', quality: 'high', dpr: 1,
    lastFrameMs: 0, lastDelta: 0, frameSamples: 0, avgFrameMs: 0, drawCalls: 0, reason: '',
  };
  const workSamples = [];
  const recordWork = (ms) => {
    if (!Number.isFinite(ms) || ms < 0) return;
    workSamples.push(ms);
    if (workSamples.length > 600) workSamples.shift();
  };
  let rafId = null, instance = null, renderer = null, gl = null, geometry = null;
  let canvas = null, lastTime = 0;
  const on = (target, type, handler, opts) => {
    if (typeof target?.addEventListener !== 'function') return;
    target.addEventListener(type, handler, opts);
    listeners.push(() => target.removeEventListener(type, handler, opts));
  };
  const now = () => { try { return win?.performance?.now?.() ?? Date.now(); } catch { return Date.now(); } };
  const cancelFrame = () => {
    if (rafId == null) return;
    try { (win?.cancelAnimationFrame ?? globalThis.cancelAnimationFrame)?.(rafId); } catch {}
    rafId = null;
  };
  const requestFrame = (cb) => {
    const raf = win?.requestAnimationFrame ?? globalThis.requestAnimationFrame;
    return typeof raf === 'function' ? raf.call(win ?? globalThis, cb) : null;
  };
  try {
    canvas = doc?.createElement?.('canvas') ?? null;
    if (!canvas) return unavailable('no-document');
    canvas.setAttribute?.('aria-hidden', 'true');
    canvas.setAttribute?.('tabindex', '-1');
    gl = options.gl ?? canvas.getContext?.('webgl2', {
      alpha: true, antialias: true, powerPreference: 'high-performance',
    }) ?? null;
    if (!gl) return unavailable('webgl2-unavailable');
    if (options.renderer) renderer = options.renderer;
    else if (typeof options.createRenderer === 'function') renderer = options.createRenderer({ canvas, gl, context: gl });
    else {
      const THREE = options.THREE ?? win?.THREE ?? globalThis.THREE;
      if (!THREE?.WebGLRenderer) return unavailable('three-unavailable');
      renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
    }
    if (!renderer) return unavailable('renderer-unavailable');
    gl = gl ?? renderer.getContext?.() ?? null;
    geometry = {
      width: pos(options.width ?? root.getBoundingClientRect?.().width, 1280),
      height: pos(options.height ?? root.getBoundingClientRect?.().height, 720),
      deviceDpr: Math.min(2, Math.max(1, num(win?.devicePixelRatio, 1))),
      limits: contextLimits(gl),
    };
    const mql = win?.matchMedia?.('(prefers-reduced-motion: reduce)');
    state.reducedMotion = options.reducedMotion ?? !!mql?.matches;
    state.dpr = geometry.deviceDpr;
    const applyTier = () => {
      const next = resolveTier({
        previous: { quality: state.quality, dpr: state.dpr },
        reducedMotion: state.reducedMotion, hidden: state.hidden, offscreen: state.offscreen,
        paused: state.paused, width: geometry.width, height: geometry.height,
        dpr: geometry.deviceDpr, maxTextureSize: geometry.limits.maxTextureSize,
        maxTextureUnits: geometry.limits.maxTextureUnits,
        avgFrameMs: state.avgFrameMs, frameSamples: state.frameSamples,
      });
      state.tier = next.tier; state.quality = next.quality; state.dpr = next.dpr;
      state.reason = state.reducedMotion ? 'reduced-motion'
        : state.hidden ? 'hidden' : state.offscreen ? 'offscreen' : state.paused ? 'paused' : '';
      return next;
    };
    applyTier();
    const built = typeof options.sceneFor === 'function'
      ? options.sceneFor(state.tier, initialParams) : options.scene;
    const scene = built?.scene ?? built ?? null;
    const camera = built?.camera ?? options.camera ?? scene?.userData?.camera ?? null;
    instance = options.setup?.({ scene, tier: state.tier, initialParams, renderer, gl }) ?? {};
    // A setup may own a multi-pass draw (its `render`); otherwise the stage draws once.
    const draw = () => {
      if (typeof instance?.render === 'function') instance.render({ renderer, scene, camera });
      else renderer.render(scene, camera);
    };
    const readDrawCalls = () => {
      const calls = Number(renderer.info?.render?.calls);
      if (Number.isFinite(calls)) state.drawCalls = calls;
    };
    const active = () => !state.destroyed && !state.contextLost && !state.hidden
      && !state.offscreen && !state.paused && !state.reducedMotion;
    const paint = () => {
      if (state.destroyed || state.contextLost) return;
      const started = now();
      try {
        instance.update?.(0); draw(); state.frames += 1; readDrawCalls();
      } catch (error) { state.reason = error?.message ?? String(error); }
      recordWork(now() - started);
    };
    const tick = (time) => {
      rafId = null;
      if (!active()) return;
      const at = Number.isFinite(time) ? time : now();
      const rawDelta = lastTime === 0 ? 0 : Math.max(0, at - lastTime);
      lastTime = at;
      if (rawDelta > 0) {
        state.lastFrameMs = rawDelta;
        state.frameSamples += 1;
        state.avgFrameMs += (rawDelta - state.avgFrameMs) / Math.min(state.frameSamples, HYSTERESIS);
        if (state.frameSamples >= HYSTERESIS && state.frameSamples % HYSTERESIS === 0) applyTier();
      }
      const delta = clampDelta(rawDelta / 1000);
      state.lastDelta = delta;
      const started = now();
      try {
        instance.update?.(delta); draw(); state.frames += 1; readDrawCalls();
      } catch (error) { state.reason = error?.message ?? String(error); }
      recordWork(now() - started);
      if (active()) { rafId = requestFrame(tick); if (rafId == null) state.reason = 'no-raf'; }
    };
    const schedule = () => {
      if (state.destroyed || state.contextLost) return;
      if (state.reducedMotion) {
        lastTime = 0;
        if (!state.paused && !state.hidden && !state.offscreen) paint();
        return;
      }
      if (!active()) { lastTime = 0; cancelFrame(); return; }
      if (rafId == null) rafId = requestFrame(tick);
    };
    const teardown = ({ destroyContext = false } = {}) => {
      if (state.destroyed) return;
      state.destroyed = true;
      cancelFrame();
      try { instance?.dispose?.(); } catch {}
      try { renderer?.dispose?.(); } catch {}
      if (destroyContext) { try { renderer?.forceContextLoss?.(); } catch {} }
      try { canvas?.parentNode?.removeChild?.(canvas); } catch {}
      for (const observer of observers) { try { observer.disconnect?.(); } catch {} }
      for (const off of listeners) { try { off(); } catch {} }
      observers.length = 0; listeners.length = 0;
    };
    const loseContext = (reason, event) => {
      try { event?.preventDefault?.(); } catch {}
      if (state.contextLost || state.destroyed) return;
      state.contextLost = true; state.reason = reason; state.tier = 'unavailable';
      teardown({ destroyContext: false });
    };
    on(canvas, 'webglcontextlost', (event) => loseContext('context-lost', event));
    on(canvas, 'webglcontextcreationerror', (event) => loseContext('context-unavailable', event));
    on(doc, 'visibilitychange', () => {
      const nextHidden = !!doc.hidden;
      if (nextHidden === state.hidden) return;
      state.hidden = nextHidden; applyTier(); schedule();
    });
    on(win, 'pageshow', (event) => {
      if (!event?.persisted) return;
      geometry.limits = contextLimits(gl); applyTier(); schedule();
    });
    if (typeof mql?.addEventListener === 'function') {
      on(mql, 'change', (event) => { state.reducedMotion = !!event?.matches; applyTier(); schedule(); });
    }
    const pauseButton = root.querySelector?.('[data-stage-pause]')
      ?? doc?.querySelector?.('[data-stage-pause]') ?? null;
    if (pauseButton) {
      const syncPause = () => pauseButton.setAttribute?.('aria-pressed', String(state.paused));
      syncPause();
      on(pauseButton, 'click', () => { state.paused = !state.paused; syncPause(); applyTier(); schedule(); });
    }
    let intersection = options.intersectionObserver ?? null;
    if (intersection) {
      if (typeof intersection.observe === 'function') intersection.observe(root);
      observers.push(intersection);
    } else {
      const IO = win?.IntersectionObserver ?? globalThis.IntersectionObserver;
      if (typeof IO === 'function') {
        intersection = new IO((entries) => {
          const entry = entries?.[entries.length - 1];
          if (!entry) return;
          const nextOffscreen = entry.isIntersecting === false;
          if (nextOffscreen === state.offscreen) return;
          state.offscreen = nextOffscreen;
          applyTier(); schedule();
        }, { threshold: 0 });
        observers.push(intersection);
        intersection.observe?.(root);
      }
    }
    const selectEvents = options.selectEvent == null ? []
      : Array.isArray(options.selectEvent) ? options.selectEvent : [options.selectEvent];
    for (const type of selectEvents) {
      if (typeof type !== 'string' || type === '') continue;
      on(root, type, () => { if (state.reducedMotion) paint(); else schedule(); });
    }
    root.appendChild?.(canvas);
    schedule();
    return {
      canvas, renderer, gl, scene, camera,
      stats: () => {
        const work = summarize(workSamples);
        return {
          tier: state.tier, quality: state.quality, dpr: state.dpr, paused: state.paused,
          hidden: state.hidden, offscreen: state.offscreen, reducedMotion: state.reducedMotion,
          frames: state.frames, framesRendered: state.frames,
          frameMsP50: work.p50, frameMsP95: work.p95, drawCalls: state.drawCalls,
          lastFrameMs: state.lastFrameMs, lastDelta: state.lastDelta,
          avgFrameMs: state.avgFrameMs, contextLost: state.contextLost,
          destroyed: state.destroyed, reason: state.reason,
        };
      },
      render: () => paint(),
      destroy: () => teardown({ destroyContext: true }),
    };
  } catch (error) {
    try { instance?.dispose?.(); } catch {}
    try { renderer?.dispose?.(); } catch {}
    try { canvas?.parentNode?.removeChild?.(canvas); } catch {}
    return unavailable(error?.message ?? String(error));
  }
}
