// Opt-in offscreen canvas worker render handoff contract: OffscreenCanvas
// transfer and DPR-scaled size descriptors, worker render-loop lease, main
// thread stats mirror, pause and resume messages, context-loss fallback to the
// main-thread canvas, tier worker, size and message budgets and a
// reduced-motion static first frame.
// Plain data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const MESSAGES = ['init', 'resize', 'pause', 'resume', 'contextlost', 'dispose'];
const REASONS = ['context-lost', 'no-webgl2', 'no-offscreen', 'worker-disabled', 'error'];
const PRIORITY = {
  init: 'high', resize: 'high', pause: 'normal', resume: 'normal', contextlost: 'urgent', dispose: 'normal',
};
const TIERS = {
  high: { maxPixels: 8000000, maxDimension: 4096, maxMessages: 64, maxQueue: 16 },
  medium: { maxPixels: 4000000, maxDimension: 3072, maxMessages: 32, maxQueue: 8 },
  low: { maxPixels: 2000000, maxDimension: 2048, maxMessages: 16, maxQueue: 4 },
};
const KEYS = ['dpr', 'maxDpr', 'pixelBudget', 'maxMessages', 'maxQueue', 'reducedMotion', 'reducedMotionMs'];

export const WORKERRENDER_MESSAGES = Object.freeze([...MESSAGES]);

export function resolveWorkerRenderTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality], enabled: true };
}

export function workerrenderSettings(options = {}) {
  const o = O(options);
  const budget = resolveWorkerRenderTier(o.tier === undefined ? 'high' : o.tier);
  const bool = (k, d) => (o[k] === undefined ? d : B(o[k]));
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  const maxDpr = num('maxDpr', 2, 0.5, 3);
  return {
    dpr: num('dpr', Math.min(1, maxDpr), 0.5, maxDpr),
    maxDpr,
    pixelBudget: Math.round(num('pixelBudget', budget.maxPixels, 1024, budget.maxPixels)),
    maxMessages: Math.round(num('maxMessages', budget.maxMessages, 1, budget.maxMessages)),
    maxQueue: Math.round(num('maxQueue', budget.maxQueue, 0, budget.maxQueue)),
    reducedMotion: bool('reducedMotion', false),
    reducedMotionMs: Math.round(num('reducedMotionMs', 120, 0, 1000)),
    tier: budget.quality,
  };
}

export function workerrenderSize(viewport, options = {}) {
  const v = O(viewport);
  const cssWidth = N(v.width);
  const cssHeight = N(v.height);
  if (cssWidth <= 0 || cssHeight <= 0) T('viewport');
  const s = workerrenderSettings(options);
  const wanted = v.dpr === undefined ? s.dpr : N(v.dpr);
  if (wanted <= 0) T('dpr');
  const budget = resolveWorkerRenderTier(s.tier);
  const dpr = Math.min(wanted, s.maxDpr);
  const fullWidth = cssWidth * dpr;
  const fullHeight = cssHeight * dpr;
  const dimScale = Math.min(1, budget.maxDimension / Math.max(fullWidth, fullHeight));
  const pxScale = Math.min(1, Math.sqrt(s.pixelBudget / (fullWidth * fullHeight)));
  const scale = Math.min(dimScale, pxScale);
  const width = Math.max(1, Math.floor(fullWidth * scale));
  const height = Math.max(1, Math.floor(fullHeight * scale));
  const pixels = width * height;
  return {
    width,
    height,
    dpr,
    scale: Number(scale.toFixed(4)),
    cssWidth,
    cssHeight,
    pixels,
    transferBytes: pixels * 4,
    capped: scale < 1,
  };
}

export function workerrenderPlan(capabilities = {}, options = {}) {
  const c = O(capabilities);
  const s = workerrenderSettings(options);
  const webgl2 = c.webgl2 === undefined ? true : B(c.webgl2);
  const offscreen = c.offscreenCanvas === undefined ? false : B(c.offscreenCanvas);
  const worker = c.worker === undefined ? false : B(c.worker);
  const lost = c.contextLost === undefined ? false : B(c.contextLost);
  let state;
  let mode;
  let reason;
  let canvas;
  if (lost) {
    state = 'fallback'; mode = 'main'; reason = 'context-lost'; canvas = 'main';
  } else if (!webgl2) {
    state = 'fallback'; mode = 'dom'; reason = 'no-webgl2'; canvas = 'removed';
  } else if (!offscreen || !worker) {
    state = 'main'; mode = 'main'; reason = !offscreen ? 'no-offscreen' : 'worker-disabled'; canvas = 'main';
  } else {
    state = 'worker'; mode = 'worker'; reason = 'transfer'; canvas = 'transfer';
  }
  const staticFrame = s.reducedMotion;
  return {
    state,
    mode,
    reason,
    canvas,
    transfer: state === 'worker',
    worker: state === 'worker',
    fallback: state === 'fallback',
    readableDom: true,
    static: staticFrame,
    loop: !staticFrame && canvas !== 'removed',
  };
}

export function workerrenderMessage(type, payload = {}, options = {}) {
  const t = S(type).toLowerCase();
  if (!MESSAGES.includes(t)) T('message');
  const p = payload === undefined ? {} : O(payload);
  const o = options === undefined ? {} : O(options);
  const seq = o.seq === undefined ? 0 : N(o.seq);
  if (seq < 0) T('seq');
  const dim = (k) => { const v = N(p[k]); if (v <= 0) T(k); return Math.round(v); };
  let body = {};
  if (t === 'init') {
    const dpr = N(p.dpr);
    if (dpr <= 0) T('dpr');
    body = {
      width: dim('width'),
      height: dim('height'),
      dpr,
      static: p.static === undefined ? false : B(p.static),
    };
  } else if (t === 'resize') {
    const dpr = N(p.dpr);
    if (dpr <= 0) T('dpr');
    body = { width: dim('width'), height: dim('height'), dpr };
  } else if (t === 'contextlost') {
    body = { reason: p.reason === undefined ? 'context-lost' : S(p.reason) };
  }
  return { type: t, seq: Math.round(seq), priority: PRIORITY[t], payload: body };
}

export function workerrenderMirror(main = {}, worker = {}) {
  const m = main === undefined ? {} : O(main);
  const w = worker === undefined ? {} : O(worker);
  const num = (o, k, d) => (o[k] === undefined ? d : N(o[k]));
  const bool = (o, k, d) => (o[k] === undefined ? d : B(o[k]));
  const hasWorker = Object.keys(w).length > 0;
  const workerFrames = Math.max(0, Math.round(num(w, 'framesRendered', 0)));
  const mainFrames = Math.max(0, Math.round(num(m, 'framesRendered', 0)));
  return {
    tier: typeof w.tier === 'string' ? w.tier : (typeof m.tier === 'string' ? m.tier : 'high'),
    framesRendered: hasWorker ? workerFrames : mainFrames,
    frameMsP50: num(w, 'frameMsP50', num(m, 'frameMsP50', 0)),
    frameMsP95: num(w, 'frameMsP95', num(m, 'frameMsP95', 0)),
    drawCalls: Math.max(0, Math.round(num(w, 'drawCalls', num(m, 'drawCalls', 0)))),
    paused: bool(m, 'paused', false),
    hidden: bool(m, 'hidden', false),
    contextLost: bool(m, 'contextLost', false),
    workerFrames,
    mainFrames,
    source: hasWorker ? 'worker' : 'main',
    mirrored: true,
  };
}

export function workerrenderFallback(reason = 'context-lost', options = {}) {
  const r = S(reason).toLowerCase();
  if (!REASONS.includes(r)) T('reason');
  const s = workerrenderSettings(options);
  const dom = r === 'no-webgl2' || r === 'error';
  return {
    reason: r,
    state: 'fallback',
    mode: dom ? 'dom' : 'main',
    canvas: dom ? 'removed' : 'main',
    worker: false,
    readableDom: true,
    retry: r !== 'no-webgl2',
    static: s.reducedMotion,
    loop: !s.reducedMotion && !dom,
  };
}

export function createWorkerRender(options = {}) {
  const o = O(options);
  const rawSettings = o.settings === undefined ? {} : O(o.settings);
  const top = {};
  for (const key of KEYS) if (o[key] !== undefined) top[key] = o[key];
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = workerrenderSettings({ ...rawSettings, ...top, tier });
  let caps = { webgl2: true, offscreenCanvas: true, worker: true, contextLost: false };
  if (o.capabilities !== undefined) {
    const c = O(o.capabilities);
    caps = {
      webgl2: c.webgl2 === undefined ? true : B(c.webgl2),
      offscreenCanvas: c.offscreenCanvas === undefined ? true : B(c.offscreenCanvas),
      worker: c.worker === undefined ? true : B(c.worker),
      contextLost: c.contextLost === undefined ? false : B(c.contextLost),
    };
  }
  const vpOf = (raw) => {
    const v = O(raw);
    const out = { width: N(v.width), height: N(v.height) };
    if (v.dpr !== undefined) out.dpr = N(v.dpr);
    return out;
  };
  let viewport = o.viewport === undefined ? null : vpOf(o.viewport);
  let size = null;
  let plan = workerrenderPlan(caps, settings);
  let messages = [];
  let queue = [];
  let seq = 0;
  let frames = 0;
  let paused = false;
  let overflow = 0;
  let disposed = false;
  let revision = 0;
  let workerStats = {};

  const loop = () => !disposed && plan.loop && !paused;
  const mirror = () => workerrenderMirror({
    tier: settings.tier,
    framesRendered: frames,
    paused,
    hidden: false,
    contextLost: caps.contextLost,
  }, workerStats);
  const snapshot = () => ({
    state: disposed ? 'disposed' : plan.state,
    mode: plan.mode,
    reason: plan.reason,
    canvas: plan.canvas,
    worker: plan.worker,
    fallback: plan.fallback,
    readableDom: plan.readableDom,
    retry: plan.retry === true,
    static: settings.reducedMotion || plan.static,
    loop: loop(),
    paused,
    frames,
    tier: resolveWorkerRenderTier(tier),
    size: size === null ? null : { ...size },
    settings: { ...settings },
    messages: messages.map((m) => ({ ...m, payload: { ...m.payload } })),
    queue: queue.map((m) => ({ ...m, payload: { ...m.payload } })),
    mirror: mirror(),
    overflow,
    seq,
    revision,
    disposed,
  });
  const bump = () => { revision += 1; return snapshot(); };
  const enqueue = (type, payload = {}) => {
    if (disposed || plan.state !== 'worker') return null;
    if (messages.length >= settings.maxMessages || queue.length >= settings.maxQueue) {
      overflow += 1;
      return null;
    }
    const msg = workerrenderMessage(type, payload, { seq });
    seq += 1;
    messages.push(msg);
    queue.push(msg);
    return msg;
  };
  const recompute = () => {
    plan = workerrenderPlan(caps, settings);
    if (viewport !== null) size = workerrenderSize(viewport, settings);
  };

  return {
    start(nextViewport) {
      if (disposed) return snapshot();
      if (nextViewport !== undefined) viewport = vpOf(nextViewport);
      if (viewport === null) T('viewport');
      recompute();
      frames = settings.reducedMotion || plan.canvas === 'removed' ? 1 : 0;
      if (plan.state === 'worker') {
        enqueue('init', {
          width: size.width, height: size.height, dpr: size.dpr, static: settings.reducedMotion,
        });
      }
      return bump();
    },
    resize(nextViewport) {
      if (disposed) return snapshot();
      viewport = vpOf(nextViewport);
      size = workerrenderSize(viewport, settings);
      if (plan.state === 'worker') enqueue('resize', { width: size.width, height: size.height, dpr: size.dpr });
      return bump();
    },
    pause() {
      if (disposed) return snapshot();
      paused = true;
      enqueue('pause');
      return bump();
    },
    resume() {
      if (disposed) return snapshot();
      paused = false;
      enqueue('resume');
      return bump();
    },
    tick(stats) {
      if (disposed) return snapshot();
      if (stats !== undefined) workerStats = O(stats);
      if (loop()) frames += 1;
      return bump();
    },
    contextLost(reason = 'context-lost') {
      if (disposed) return snapshot();
      caps = { ...caps, contextLost: true };
      plan = workerrenderFallback(reason, settings);
      paused = false;
      queue = [];
      return bump();
    },
    setTier(next) {
      if (disposed) return snapshot();
      tier = next;
      settings = workerrenderSettings({ ...settings, tier });
      recompute();
      return bump();
    },
    setSettings(next) {
      if (disposed) return snapshot();
      const n = O(next);
      settings = workerrenderSettings({ ...settings, ...n, tier });
      recompute();
      return bump();
    },
    snapshot,
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      paused = true;
      queue = [];
      return bump();
    },
  };
}
