// Opt-in scroll-velocity transition warp contract: a two-scene chapter
// render-target cross-fade driven by transition progress with a clamped
// velocity magnitude, direction angle, source-to-destination aspect ratio and
// normal-map distortion strength, tier pass, resolution and velocity budgets
// and an instant reduced-motion cut.
// Plain data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));
const R = (v) => Number(v.toFixed(4));
const CHAPTERS = ['signal', 'drift', 'fracture', 'return'];
const TIERS = {
  high: { maxPasses: 2, maxResolution: 1.5, maxDistortion: 0.08, maxVelocity: 2400 },
  medium: { maxPasses: 2, maxResolution: 1, maxDistortion: 0.05, maxVelocity: 1600 },
  low: { maxPasses: 1, maxResolution: 0.75, maxDistortion: 0.02, maxVelocity: 800 },
};
const KEYS = [
  'from', 'to', 'progress', 'velocity', 'angle', 'ratio', 'distortion',
  'resolution', 'reducedMotion', 'reducedMotionMs', 'durationMs',
];

export const WARP_CHAPTERS = Object.freeze([...CHAPTERS]);

export function resolveWarpTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality], enabled: true };
}

function chapterOf(v) {
  const c = S(v);
  if (!CHAPTERS.includes(c)) T('chapter');
  return c;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t ** 3 : 1 - ((-2 * t + 2) ** 3) / 2;
}

export function warpSettings(options = {}) {
  const o = O(options);
  const budget = resolveWarpTier(o.tier === undefined ? 'high' : o.tier);
  const bool = (k, d) => (o[k] === undefined ? d : B(o[k]));
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    from: o.from === undefined ? 'signal' : chapterOf(o.from),
    to: o.to === undefined ? 'drift' : chapterOf(o.to),
    progress: num('progress', 0, 0, 1),
    velocity: num('velocity', Math.min(1200, budget.maxVelocity), 0, budget.maxVelocity),
    angle: num('angle', 0, -Math.PI, Math.PI),
    ratio: num('ratio', 1.6, 0.5, 2.5),
    distortion: num('distortion', Math.min(0.04, budget.maxDistortion), 0, budget.maxDistortion),
    resolution: num('resolution', Math.min(1, budget.maxResolution), 0.5, budget.maxResolution),
    reducedMotion: bool('reducedMotion', false),
    reducedMotionMs: Math.round(num('reducedMotionMs', 120, 0, 1000)),
    durationMs: Math.round(num('durationMs', 520, 0, 5000)),
    tier: budget.quality,
  };
}

export function warpProgress(progress, options = {}) {
  const o = O(options);
  const raw = progress === undefined ? (o.progress === undefined ? 0 : o.progress) : progress;
  const s = warpSettings({ ...o, progress: raw });
  const cut = s.reducedMotion;
  const eased = cut ? (s.progress >= 0.5 ? 1 : 0) : easeInOutCubic(s.progress);
  const mode = cut ? 'cut' : (s.velocity <= 0 || s.distortion <= 0 ? 'dissolve' : 'warp');
  return {
    from: s.from,
    to: s.to,
    progress: s.progress,
    eased: R(eased),
    mix: R(eased),
    mode,
    static: cut,
    tier: s.tier,
  };
}

export function warpOffset(options = {}) {
  const s = warpSettings(options);
  const budget = resolveWarpTier(s.tier);
  const speed = budget.maxVelocity > 0 ? s.velocity / budget.maxVelocity : 0;
  const envelope = s.reducedMotion ? 0 : Math.sin(Math.PI * s.progress);
  const amount = s.reducedMotion ? 0 : s.distortion * envelope * speed;
  return {
    x: R(Math.cos(s.angle) * amount * s.ratio),
    y: R(Math.sin(s.angle) * amount),
    amount: R(amount),
    angle: s.angle,
    ratio: s.ratio,
    max: R(s.distortion),
    static: s.reducedMotion,
    tier: s.tier,
  };
}

export function warpTransition(options = {}) {
  const s = warpSettings(options);
  const budget = resolveWarpTier(s.tier);
  const p = warpProgress(s.progress, s);
  const off = warpOffset(s);
  return {
    from: s.from,
    to: s.to,
    progress: s.progress,
    eased: p.eased,
    mode: p.mode,
    fromWeight: R(1 - p.eased),
    toWeight: R(p.eased),
    textures: { from: 'tMap1', to: 'tMap2' },
    offset: { x: off.x, y: off.y },
    angle: s.angle,
    ratio: s.ratio,
    distortion: off.amount,
    passes: s.reducedMotion ? 1 : budget.maxPasses,
    resolution: s.resolution,
    static: s.reducedMotion,
    tier: s.tier,
  };
}

export function createWarp(options = {}) {
  const o = O(options);
  const rawSettings = o.settings === undefined ? {} : O(o.settings);
  const top = {};
  for (const key of KEYS) if (o[key] !== undefined) top[key] = o[key];
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = warpSettings({ ...rawSettings, ...top, tier });
  let elapsedMs = settings.reducedMotion ? 0 : Math.round(settings.durationMs * settings.progress);
  let revision = 0;
  let destroyed = false;

  const snapshot = () => ({
    from: settings.from,
    to: settings.to,
    progress: settings.progress,
    state: warpProgress(settings.progress, settings),
    offset: warpOffset(settings),
    transition: warpTransition(settings),
    elapsedMs,
    tier: resolveWarpTier(tier),
    settings: { ...settings },
    revision,
    destroyed,
  });
  const bump = () => { revision += 1; return snapshot(); };

  return {
    setTransition(from, to) {
      if (destroyed) return snapshot();
      const nextFrom = chapterOf(from);
      const nextTo = chapterOf(to);
      settings = warpSettings({ ...settings, from: nextFrom, to: nextTo, progress: 0 });
      elapsedMs = 0;
      return bump();
    },
    setProgress(progress) {
      if (destroyed) return snapshot();
      settings = warpSettings({ ...settings, progress });
      elapsedMs = settings.reducedMotion ? 0 : Math.round(settings.durationMs * settings.progress);
      return bump();
    },
    setVelocity(velocity, angle = settings.angle) {
      if (destroyed) return snapshot();
      settings = warpSettings({ ...settings, velocity, angle });
      return bump();
    },
    tick(dt) {
      const d = N(dt);
      if (d < 0) T('nonnegative');
      if (destroyed) return snapshot();
      elapsedMs += d;
      if (settings.reducedMotion) {
        settings = warpSettings({ ...settings, progress: 1 });
      } else {
        const progress = settings.durationMs <= 0 ? 1 : C(elapsedMs / settings.durationMs, 0, 1);
        settings = warpSettings({ ...settings, progress });
      }
      return bump();
    },
    setTier(next) {
      if (destroyed) return snapshot();
      tier = next;
      settings = warpSettings({ ...settings, tier });
      return bump();
    },
    setSettings(next) {
      if (destroyed) return snapshot();
      const n = O(next);
      settings = warpSettings({ ...settings, ...n, tier });
      return bump();
    },
    snapshot,
    destroy() {
      if (destroyed) return snapshot();
      destroyed = true;
      return bump();
    },
  };
}
