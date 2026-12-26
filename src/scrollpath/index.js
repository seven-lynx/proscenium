// Opt-in scrollpath module for phase 269: tier segment, sample and wheel budgets, validated
// and clamped edge easing, per-section lerp speed, wheel multiplier, inertia decay and epsilon
// settings, ordered camera target segments, one normalized scroll progress eased through a
// smoothstep edge curve into a section index and local progress, wheel deltas normalized per
// delta mode into an inertia descriptor whose step decays to rest, and a controller that eases
// progress and wheel inertia into a camera framing. Pure numbers only: no three import and no
// DOM access.

import { WHEEL_LINE_PX } from "../input/wheel.js";

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const I = (v) => { if (!Number.isInteger(v) || v < 1) T('integer'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const TIERS = {
  high: { maxSegments: 16, maxSamples: 240, maxWheel: 3 },
  medium: { maxSegments: 8, maxSamples: 120, maxWheel: 2 },
  low: { maxSegments: 4, maxSamples: 60, maxWheel: 1 },
};

// Pixel travel per wheel notch mode, and the travel one path crosses: a pixel delta is 1,
// a line is 40 px (the shared convention in ../input/wheel.js), a page is the whole path, and
// 1000 px is the span that maps to progress 1.
const MODES = { pixel: 1, line: WHEEL_LINE_PX, page: 1000 };
const SPAN = 1000;
const LERP_MIN = 0.01;
const LERP_MAX = 240;
const DECAY_MIN = 0.5;
const DECAY_MAX = 0.999;
const EPS_MIN = 1e-9;
const EPS_MAX = 1;
const MULT_MIN = 0.01;
const MULT_MAX = 4;
const SAMPLE_DT = 1 / 120;

export function resolveScrollpathTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality] };
}

export function scrollpathSettings(options = {}) {
  const o = O(options);
  const budget = resolveScrollpathTier(o.tier === undefined ? 'high' : o.tier);
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    edgeEasing: num('edgeEasing', 1, 0, 1),
    lerpSpeed: num('lerpSpeed', 12, LERP_MIN, LERP_MAX),
    wheelMultiplier: num('wheelMultiplier', 1, MULT_MIN, Math.min(MULT_MAX, budget.maxWheel)),
    inertiaDecay: num('inertiaDecay', 0.9, DECAY_MIN, DECAY_MAX),
    epsilon: num('epsilon', 1e-3, EPS_MIN, EPS_MAX),
    maxSegments: C(o.maxSegments === undefined ? budget.maxSegments : I(o.maxSegments), 1, budget.maxSegments),
    maxSamples: C(o.maxSamples === undefined ? budget.maxSamples : I(o.maxSamples), 1, budget.maxSamples),
    reducedMotion: o.reducedMotion === undefined ? false : B(o.reducedMotion),
    tier: budget.quality,
  };
}

// Ordered, clamped and budget-capped camera target segments. A segment is start and end
// progress with its own lerp speed, so a long section can ease slower than a fast one.
export function scrollSegments(segments, options = {}) {
  const set = scrollpathSettings(options);
  const list = segments === undefined ? [{ start: 0, end: 1 }] : segments;
  if (!Array.isArray(list)) T('segments');
  const out = list.map((item) => {
    const o = O(item);
    const start = C(N(o.start), 0, 1);
    const end = C(N(o.end), 0, 1);
    if (end <= start) T('segment');
    return {
      start,
      end,
      lerp: o.lerp === undefined ? set.lerpSpeed : C(N(o.lerp), LERP_MIN, LERP_MAX),
    };
  });
  if (out.length === 0) T('segments');
  out.sort((a, b) => a.start - b.start);
  return out.slice(0, set.maxSegments);
}

// One progress sample: the section it falls in, its local progress, and that local progress
// eased through a smoothstep whose strength is the edge easing (1 is the full curve, 0 linear).
export function scrollProgress(progress, segments, settings = {}) {
  const p = C(N(progress), 0, 1);
  const set = scrollpathSettings(settings);
  const list = scrollSegments(segments, settings);
  let index = 0;
  for (let i = 0; i < list.length; i += 1) if (p >= list[i].start) index = i;
  const seg = list[index];
  const local = C((p - seg.start) / (seg.end - seg.start), 0, 1);
  const eased = local + (local * local * (3 - 2 * local) - local) * set.edgeEasing;
  return { progress: p, index, start: seg.start, end: seg.end, local, eased, lerp: seg.lerp };
}

// A wheel notch as an inertia descriptor: the mode's pixel multiplier times the settings
// wheel multiplier over the path span gives a progress velocity, and step(dt) decays it with
// the exact integral of the decay so the travel sums to velocity / k and the tail rests.
export function wheelInertia(delta, mode = 'pixel', settings = {}) {
  const raw = N(delta);
  const name = typeof mode === 'string' ? mode : T('mode');
  if (!Object.hasOwn(MODES, name)) T('mode');
  const set = scrollpathSettings(settings);
  const multiplier = MODES[name] * set.wheelMultiplier;
  const travel = raw * multiplier;
  const decay = set.inertiaDecay;
  const epsilon = set.epsilon;
  const k = -60 * Math.log(decay);
  let velocity = travel / SPAN;
  const step = (dt) => {
    const h = N(dt);
    if (h < 0) T('dt');
    if (h === 0 || velocity === 0) return { velocity, delta: 0, rested: velocity === 0 };
    const next = velocity * Math.exp(-k * h);
    const moved = (velocity - next) / k;
    velocity = Math.abs(next) < epsilon ? 0 : next;
    return { velocity, delta: moved, rested: velocity === 0 };
  };
  return { mode: name, multiplier, delta: travel, velocity, decay, epsilon, step };
}

export function createScrollpath(options = {}) {
  const o = O(options);
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = scrollpathSettings({ ...(o.settings === undefined ? {} : O(o.settings)), ...o, tier });
  let segments = scrollSegments(o.segments, { ...settings, tier });
  let current = 0;
  let target = 0;
  let velocity = 0;
  let disposed = false;

  const k = () => -60 * Math.log(settings.inertiaDecay);
  const framingAt = (p) => (segments.length === 0
    ? { progress: p, index: 0, start: 0, end: 1, local: 0, eased: 0, lerp: settings.lerpSpeed }
    : scrollProgress(p, segments, settings));
  const snapshot = () => {
    const at = settings.reducedMotion ? target : current;
    return {
      state: disposed ? 'disposed' : 'active',
      tier: resolveScrollpathTier(tier),
      settings: { ...settings },
      segments: segments.map((seg) => ({ ...seg })),
      progress: at,
      target,
      velocity,
      framing: framingAt(at),
      static: settings.reducedMotion,
    };
  };
  // One substep of the frame: the wheel travel for h, then the section's exponential lerp of
  // the remaining gap. Exponential rather than a raw lerp factor, so n slices of dt/n agree
  // with one slice of dt.
  const advance = (h) => {
    if (velocity !== 0) {
      const rate = k();
      const next = velocity * Math.exp(-rate * h);
      current = C(current + (velocity - next) / rate, 0, 1);
      velocity = Math.abs(next) < settings.epsilon ? 0 : next;
    }
    const gap = target - current;
    if (gap !== 0) current = C(current + gap * (1 - Math.exp(-framingAt(current).lerp * h)), 0, 1);
  };

  return {
    snapshot,
    setSegments(list) {
      const next = scrollSegments(list === undefined ? undefined : list, settings);
      if (disposed) return snapshot();
      segments = next;
      return snapshot();
    },
    progress(value) {
      const p = C(N(value), 0, 1);
      if (disposed) return snapshot();
      target = p;
      if (settings.reducedMotion) {
        current = p;
        velocity = 0;
      }
      return snapshot();
    },
    wheel(delta, mode) {
      const inertia = wheelInertia(delta, mode === undefined ? 'pixel' : mode, settings);
      if (disposed) return snapshot();
      if (!settings.reducedMotion) velocity += inertia.velocity;
      return snapshot();
    },
    step(dt) {
      const h = N(dt);
      if (h < 0) T('dt');
      if (disposed) return snapshot();
      if (!settings.reducedMotion && velocity !== 0 && h > 0) {
        const rate = k();
        const next = velocity * Math.exp(-rate * h);
        current = C(current + (velocity - next) / rate, 0, 1);
        velocity = Math.abs(next) < settings.epsilon ? 0 : next;
      }
      return snapshot();
    },
    frame(dt) {
      const span = N(dt);
      if (span < 0) T('dt');
      if (disposed) return snapshot();
      if (settings.reducedMotion) {
        current = target;
        velocity = 0;
        return snapshot();
      }
      if (span > 0) {
        const count = Math.min(settings.maxSamples, Math.max(1, Math.ceil(span / SAMPLE_DT - 1e-9)));
        for (let i = 0; i < count; i += 1) advance(span / count);
      }
      return snapshot();
    },
    setTier(next) {
      if (typeof next !== 'string'
        && (next === null || typeof next !== 'object' || Array.isArray(next))) T('tier');
      if (disposed) return snapshot();
      tier = next;
      // A tier switch restores that tier's segment and sample budgets and keeps the easing
      // and wheel knobs as they are.
      settings = scrollpathSettings({
        edgeEasing: settings.edgeEasing,
        lerpSpeed: settings.lerpSpeed,
        wheelMultiplier: settings.wheelMultiplier,
        inertiaDecay: settings.inertiaDecay,
        epsilon: settings.epsilon,
        reducedMotion: settings.reducedMotion,
        tier,
      });
      segments = scrollSegments(segments, settings);
      return snapshot();
    },
    setSettings(patch) {
      const next = O(patch);
      if (disposed) return snapshot();
      settings = scrollpathSettings({ ...settings, ...next, tier });
      segments = scrollSegments(segments, settings);
      return snapshot();
    },
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      segments = [];
      velocity = 0;
      return snapshot();
    },
  };
}
