// Opt-in authoring overlay for phase 270: tier panel, field and swap dev budgets, validated
// and clamped panel, field, swap, scrub and reduced-motion settings, a tweak-panel descriptor,
// a shader hot-swap plan compared by source hash, a seek progress mapped to a clamped scrub
// time, and a controller that stays inert outside dev. The module never reaches the default
// entry, so its production bytes are zero whether dev is on or off. Pure data only: no three
// import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const A = (v) => { if (typeof v !== 'string') T('string'); return v; };
const I = (v) => { if (!Number.isInteger(v) || v < 1) T('integer'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const TIERS = {
  high: { maxPanels: 8, maxFields: 32, maxSwaps: 8 },
  medium: { maxPanels: 4, maxFields: 16, maxSwaps: 4 },
  low: { maxPanels: 2, maxFields: 8, maxSwaps: 2 },
};

const KINDS = ['number', 'boolean', 'color', 'enum'];
const BOUND = 1e6;
const STEP_MIN = 1e-6;
const FIELDS_MAX = 64;
const SCRUB_TIME = 5;
const SCRUB_MIN = 0.01;
const SCRUB_MAX = 60;

export function resolveAuthoringTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, dev: quality !== 'low', ...TIERS[quality] };
}

export function authoringSettings(options = {}) {
  const o = O(options);
  const budget = resolveAuthoringTier(o.tier === undefined ? 'high' : o.tier);
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    maxPanels: C(o.maxPanels === undefined ? budget.maxPanels : I(o.maxPanels), 1, budget.maxPanels),
    maxFields: C(o.maxFields === undefined ? budget.maxFields : I(o.maxFields), 1, budget.maxFields),
    maxSwaps: C(o.maxSwaps === undefined ? budget.maxSwaps : I(o.maxSwaps), 1, budget.maxSwaps),
    scrubTime: num('scrubTime', SCRUB_TIME, SCRUB_MIN, SCRUB_MAX),
    reducedMotion: o.reducedMotion === undefined ? false : B(o.reducedMotion),
    dev: o.dev === undefined ? budget.dev : B(o.dev),
    // The default entry imports nothing from this module, so its production cost is zero
    // with dev on or off. The row is kept so a caller can report the budget it costs.
    productionBytes: 0,
    tier: budget.quality,
  };
}

const enumOptions = (list) => {
  if (!Array.isArray(list) || list.length === 0) T('options');
  const out = list.map(S);
  if (new Set(out).size !== out.length) T('options');
  return out;
};

// A validated tweak-panel descriptor. Bounds are ordered and clamped, and step is clamped
// into the span so a control can never ask for more precision than its range. A boolean
// panel carries the fixed 0..1 bounds, a color panel the 0..255 channel range, and an enum
// panel the index range of its options. Fields is how many budgeted controls the panel owns.
export function panelDescriptor(spec) {
  const s = O(spec);
  const label = S(s.label);
  const kind = S(s.kind);
  if (!KINDS.includes(kind)) T('kind');
  for (const key of ['min', 'max', 'step']) if (s[key] !== undefined) N(s[key]);
  const get = S(s.get);
  const set = S(s.set);
  const fields = s.fields === undefined ? 1 : C(I(s.fields), 1, FIELDS_MAX);
  if (kind === 'boolean') return { label, kind, min: 0, max: 1, step: 1, get, set, fields };
  if (kind === 'enum') {
    const options = enumOptions(s.options);
    return { label, kind, min: 0, max: options.length - 1, step: 1, get, set, fields, options };
  }
  const lo = kind === 'color' ? 0 : -BOUND;
  const hi = kind === 'color' ? 255 : BOUND;
  let min = s.min === undefined ? 0 : C(N(s.min), lo, hi);
  let max = s.max === undefined ? (kind === 'color' ? 255 : 1) : C(N(s.max), lo, hi);
  if (max < min) [min, max] = [max, min];
  if (max === min) T('range');
  const step = s.step === undefined
    ? (kind === 'color' ? 1 : 0.01)
    : C(N(s.step), STEP_MIN, max - min);
  return { label, kind, min, max, step, get, set, fields };
}

// FNV-1a over the shader source gives a stable 32-bit plan key without a dependency, so a
// resubmitted source compares equal and the live program keeps its bytes.
const hashSource = (text) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
};

export function shaderHotSwap(plan) {
  const p = O(plan);
  const program = S(p.program);
  const previous = p.previous === undefined ? '' : A(p.previous);
  const source = S(p.source);
  const previousHash = hashSource(previous);
  const hash = hashSource(source);
  const swapped = hash !== previousHash;
  return { program, previousHash, hash, changed: swapped, swapped, source: swapped ? source : previous };
}

// Seek progress is one normalized sample over a duration the tier's scrub cap bounds, so the
// scrub time never outruns the cap. Reduced motion pauses the scrub at zero.
export function scrubOverSeek(progress, duration, settings = {}) {
  const set = authoringSettings(settings);
  const p = C(N(progress), 0, 1);
  const span = N(duration);
  if (span < 0) T('duration');
  const capped = C(span, 0, Math.min(set.scrubTime, SCRUB_MAX));
  const paused = set.reducedMotion;
  return {
    progress: p,
    duration: capped,
    time: paused ? 0 : p * capped,
    paused,
  };
}

export function createAuthoring(options = {}) {
  const o = O(options);
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = authoringSettings({
    ...(o.settings === undefined ? {} : O(o.settings)),
    ...o,
    tier,
  });
  const panels = new Map();
  const swaps = new Map();
  let scrub = { progress: 0, time: 0, paused: settings.reducedMotion };
  let disposed = false;

  const fieldCount = () => {
    let n = 0;
    for (const panel of panels.values()) n += panel.fields;
    return n;
  };
  // Panels keep insertion order, and the oldest goes first when either the panel count or
  // the total field count runs past its budget.
  const trim = () => {
    while (panels.size > settings.maxPanels) panels.delete(panels.keys().next().value);
    while (panels.size > 0 && fieldCount() > settings.maxFields) {
      panels.delete(panels.keys().next().value);
    }
    while (swaps.size > settings.maxSwaps) swaps.delete(swaps.keys().next().value);
  };
  const syncScrub = () => {
    scrub = {
      ...scrub,
      paused: settings.reducedMotion,
      time: settings.reducedMotion ? 0 : C(scrub.time, 0, settings.scrubTime),
    };
  };
  const snapshot = () => ({
    state: disposed ? 'disposed' : settings.dev ? 'active' : 'inert',
    dev: settings.dev,
    tier: resolveAuthoringTier(tier),
    settings: { ...settings },
    panels: Object.fromEntries([...panels].map(([id, panel]) => [id, { ...panel }])),
    swaps: Object.fromEntries([...swaps].map(([id, swap]) => [id, { ...swap }])),
    scrub: { ...scrub },
    static: settings.reducedMotion,
  });

  return {
    snapshot,
    panel(spec) {
      const panel = panelDescriptor(spec);
      if (disposed || !settings.dev) return snapshot();
      panels.set(panel.get, { ...panel, fields: C(panel.fields, 1, settings.maxFields) });
      trim();
      return snapshot();
    },
    swap(plan) {
      const swap = shaderHotSwap(plan);
      if (disposed || !settings.dev) return snapshot();
      swaps.set(swap.program, swap);
      trim();
      return snapshot();
    },
    scrub(progress, duration) {
      const next = scrubOverSeek(progress, duration, settings);
      if (disposed || !settings.dev) return snapshot();
      scrub = { progress: next.progress, time: next.time, paused: next.paused };
      return snapshot();
    },
    setTier(next) {
      if (typeof next !== 'string'
        && (next === null || typeof next !== 'object' || Array.isArray(next))) T('tier');
      if (disposed) return snapshot();
      tier = next;
      // A tier switch restores that tier's panel, field and swap budgets and keeps the
      // scrub, reduced-motion and dev knobs as they are.
      settings = authoringSettings({
        dev: settings.dev,
        scrubTime: settings.scrubTime,
        reducedMotion: settings.reducedMotion,
        tier,
      });
      trim();
      syncScrub();
      return snapshot();
    },
    setSettings(patch) {
      const next = O(patch);
      if (disposed) return snapshot();
      settings = authoringSettings({ ...settings, ...next, tier });
      trim();
      syncScrub();
      return snapshot();
    },
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      panels.clear();
      swaps.clear();
      scrub = { progress: 0, time: 0, paused: false };
      return snapshot();
    },
  };
}
