// Opt-in continuous seek contract: native scroll sampling, chapter ranges,
// anchor seeking, a critically damped spring progress, interruption and idle
// cancellation. Plain data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const R = (m) => { throw new RangeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const A = (v) => { const x = N(v); if (x < 0) T('nonnegative'); return x; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));
const Q = (v) => C(N(v), 0, 1);
const TIERS = {
  high: { maxSamples: 8, maxChapters: 16, maxAnchors: 64 },
  medium: { maxSamples: 4, maxChapters: 8, maxAnchors: 24 },
  low: { maxSamples: 2, maxChapters: 4, maxAnchors: 8 },
};

export const SEEK_SOURCES = Object.freeze(['native', 'anchor', 'keyboard', 'hash', 'route']);

export function resolveSeekTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality], enabled: true };
}

export function seekSettings(options = {}) {
  const o = O(options);
  const bool = (k, d) => (o[k] === undefined ? d : B(o[k]));
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  const stiffness = num('stiffness', 100, 1, 1000);
  return {
    stiffness,
    damping: o.damping === undefined ? 2 * Math.sqrt(stiffness) : num('damping', 0, 0, 400),
    settleEpsilon: num('settleEpsilon', 0.001, 0, 1),
    idleMs: num('idleMs', 240, 0, 5000),
    idleThreshold: num('idleThreshold', 0.002, 0, 1),
    maxDt: num('maxDt', 0.05, 0.001, 0.25),
    samples: Math.round(num('samples', 4, 1, 16)),
    reducedMotion: bool('reducedMotion', false),
    snapOnReducedMotion: bool('snapOnReducedMotion', true),
  };
}

export function chapterRanges(chapters = [], options = {}) {
  if (!Array.isArray(chapters)) T('chapters');
  const o = O(options);
  const cap = resolveSeekTier(o.tier === undefined ? 'high' : o.tier).maxChapters;
  const ranges = [];
  let last = -Infinity;
  for (const entry of chapters) {
    const e = O(entry);
    const id = S(e.id);
    const start = N(e.start);
    const end = N(e.end);
    if (start < 0 || end > 1 || start >= end) R('chapter range');
    if (start < last) R('chapter order');
    last = start;
    ranges.push({ id, start, end });
  }
  return ranges.slice(0, cap);
}

export function seekProgress(scroll = {}) {
  const s = O(scroll);
  const y = s.y === undefined ? 0 : A(s.y);
  const viewport = s.viewport === undefined ? 0 : A(s.viewport);
  const height = s.height === undefined ? viewport : A(s.height);
  const maxScroll = Math.max(0, height - viewport);
  return {
    progress: maxScroll > 0 ? C(y / maxScroll, 0, 1) : 0,
    maxScroll,
    clamped: y > maxScroll,
  };
}

export function seekChapters(progress, ranges = []) {
  const p = Q(progress);
  if (!Array.isArray(ranges)) T('ranges');
  if (ranges.length === 0) return { id: '', index: -1, local: 0, blend: null };
  let index = -1;
  for (let i = 0; i < ranges.length; i += 1) {
    if (p >= ranges[i].start && p < ranges[i].end) index = i;
  }
  if (index === -1) index = p < ranges[0].start ? 0 : ranges.length - 1;
  const range = ranges[index];
  const local = C((p - range.start) / (range.end - range.start), 0, 1);
  const next = ranges[index + 1];
  const blend = next === undefined ? null : { id: next.id, mix: C((local - 0.8) / 0.2, 0, 1) };
  return { id: range.id, index, local, blend };
}

function anchorList(anchors = [], options = {}) {
  if (!Array.isArray(anchors)) T('anchors');
  const cap = resolveSeekTier(options.tier === undefined ? 'high' : options.tier).maxAnchors;
  const list = [];
  const seen = new Set();
  for (const entry of anchors) {
    const e = O(entry);
    const id = S(e.id);
    if (seen.has(id)) continue;
    seen.add(id);
    list.push({ id, progress: Q(e.progress) });
  }
  return list.slice(0, cap);
}

export function seekAnchor(anchors = [], id = '') {
  const want = S(id);
  return anchorList(anchors).find((entry) => entry.id === want) ?? null;
}

export function seekStep(state = {}, target = 0, dt = 0, options = {}) {
  const st = O(state);
  const from = N(st.progress);
  const velocity = st.velocity === undefined ? 0 : N(st.velocity);
  const goal = Q(target);
  const step = A(dt);
  const settings = seekSettings(options);
  if (settings.reducedMotion && settings.snapOnReducedMotion) {
    return { progress: goal, velocity: 0, settled: true };
  }
  const d = Math.min(step, settings.maxDt);
  const x = from - goal;
  const k = settings.stiffness;
  const c = settings.damping;
  let px = x;
  let pv = velocity;
  if (d > 0) {
    const disc = c * c - 4 * k;
    if (Math.abs(disc) < 1e-9) {
      const w = Math.sqrt(k);
      const e = Math.exp(-w * d);
      const b = velocity + w * x;
      px = (x + b * d) * e;
      pv = (velocity - w * b * d) * e;
    } else if (disc > 0) {
      const r = Math.sqrt(disc);
      const r1 = (-c + r) / 2;
      const r2 = (-c - r) / 2;
      const c1 = (velocity - r2 * x) / (r1 - r2);
      const c2 = x - c1;
      const e1 = Math.exp(r1 * d);
      const e2 = Math.exp(r2 * d);
      px = c1 * e1 + c2 * e2;
      pv = c1 * r1 * e1 + c2 * r2 * e2;
    } else {
      const w = Math.sqrt(k);
      const z = c / (2 * w);
      const wd = w * Math.sqrt(1 - z * z);
      const e = Math.exp(-z * w * d);
      const b = (velocity + z * w * x) / wd;
      const cs = Math.cos(wd * d);
      const sn = Math.sin(wd * d);
      px = e * (x * cs + b * sn);
      pv = e * (velocity * cs - ((x * k + z * w * velocity) / wd) * sn);
    }
  }
  const progress = C(goal + px, 0, 1);
  return {
    progress,
    velocity: pv,
    settled: Math.abs(progress - goal) <= settings.settleEpsilon && Math.abs(pv) <= settings.settleEpsilon,
  };
}

export function createSeek(options = {}) {
  const o = O(options);
  let tier = o.tier === undefined ? 'high' : o.tier;
  const rawChapters = o.chapters === undefined ? [] : o.chapters;
  const rawAnchors = o.anchors === undefined ? [] : o.anchors;
  let settings = seekSettings(o.settings === undefined ? {} : o.settings);
  let chapters = chapterRanges(rawChapters, { tier });
  let anchors = anchorList(rawAnchors, { tier });
  let native = o.progress === undefined ? 0 : Q(o.progress);
  let target = native;
  let spring = { progress: native, velocity: 0 };
  let anchorId = '';
  let interrupted = '';
  let idle = false;
  let idleTime = 0;
  let revision = 0;
  let destroyed = false;

  const snapshot = () => ({
    progress: spring.progress,
    native,
    target,
    velocity: spring.velocity,
    settled: Math.abs(spring.progress - target) <= settings.settleEpsilon
      && Math.abs(spring.velocity) <= settings.settleEpsilon,
    idle,
    interrupted,
    anchor: anchorId,
    chapter: seekChapters(spring.progress, chapters),
    tier: resolveSeekTier(tier),
    settings: { ...settings },
    revision,
    destroyed,
  });
  const bump = () => { revision += 1; return snapshot(); };
  const wake = () => { idle = false; idleTime = 0; };

  return {
    sample(scroll) {
      if (destroyed) return snapshot();
      native = seekProgress(scroll).progress;
      if (anchorId !== '' || target !== native) interrupted = 'native';
      anchorId = '';
      target = native;
      wake();
      return bump();
    },
    step(dt) {
      const d = A(dt);
      if (destroyed) return snapshot();
      const next = seekStep(spring, target, d, settings);
      spring = { progress: next.progress, velocity: next.velocity };
      const moving = Math.abs(spring.velocity) > settings.idleThreshold
        || Math.abs(target - spring.progress) > settings.idleThreshold;
      if (moving) idleTime = 0;
      else idleTime += Math.min(d, settings.maxDt);
      idle = idleTime * 1000 >= settings.idleMs;
      return bump();
    },
    seekAnchor(id) {
      if (destroyed) return null;
      const found = seekAnchor(anchors, id);
      if (found === null) return null;
      target = found.progress;
      anchorId = found.id;
      interrupted = '';
      wake();
      return bump();
    },
    interrupt(reason = 'manual') {
      if (destroyed) return snapshot();
      interrupted = S(reason);
      anchorId = '';
      target = native;
      wake();
      return bump();
    },
    setTier(next) {
      tier = next;
      chapters = chapterRanges(rawChapters, { tier });
      anchors = anchorList(rawAnchors, { tier });
      return bump();
    },
    setSettings(next) {
      const n = O(next);
      const merged = { ...settings, ...n };
      if (n.damping === undefined) delete merged.damping;
      settings = seekSettings(merged);
      return bump();
    },
    reset(progress) {
      const p = progress === undefined ? native : Q(progress);
      native = p;
      target = p;
      spring = { progress: p, velocity: 0 };
      anchorId = '';
      interrupted = '';
      wake();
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
