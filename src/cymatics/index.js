// Opt-in Chladni cymatics for phase 203: tier grid and mode budgets, validated frequency,
// amplitude and threshold descriptors, a deterministic normalized plate displacement from two
// modes, tier-bounded nodal-line contours and a seeded rig that sweeps a drive frequency around
// a mode pair. Everything is plain numbers and strings so a caller can feed the contours to a
// line pass or a 2D canvas without importing three; the test injects its own grid and threshold.
// A Chladni plate is cos(n*pi*x)*cos(m*pi*y) - cos(m*pi*x)*cos(n*pi*y) scaled by one half, so the
// field is bounded to [-1, 1], zero at the centre and the origin, and antisymmetric across the
// diagonal. Pure data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const I = (v) => { if (!Number.isInteger(v) || v < 1) T('integer'); return v; };
const I0 = (v) => { if (!Number.isInteger(v) || v < 0) T('integer'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const GRID_MIN = 8;
const MODES_MIN = 2;

const TIERS = {
  high: { grid: 48, modes: 12, maxSegments: 512 },
  medium: { grid: 32, modes: 8, maxSegments: 256 },
  low: { grid: 16, modes: 4, maxSegments: 128 },
};

export function resolveCymaticsTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  const budget = TIERS[quality];
  return {
    quality,
    grid: budget.grid,
    modes: budget.modes,
    maxSegments: budget.maxSegments,
    maxSamples: (budget.grid + 1) * (budget.grid + 1),
  };
}

export function cymaticsSettings(options = {}) {
  const o = O(options);
  const budget = resolveCymaticsTier(o.tier === undefined ? 'high' : o.tier);
  const cap = TIERS[budget.quality];
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  const grid = C(o.grid === undefined ? cap.grid : I(o.grid), GRID_MIN, cap.grid);
  const modes = C(o.modes === undefined ? cap.modes : I(o.modes), MODES_MIN, cap.modes);
  return {
    grid,
    modes,
    threshold: num('threshold', 0.02, 0, 0.5),
    frequency: num('frequency', 220, 20, 2000),
    amplitude: num('amplitude', 0.8, 0, 1),
    damping: num('damping', 0.2, 0, 1),
    speed: num('speed', 1, 0.1, 4),
    seed: o.seed === undefined ? 1 : I0(o.seed),
    reducedMotion: o.reducedMotion === undefined ? false : B(o.reducedMotion),
    tier: budget.quality,
  };
}

function modesOf(n, m) {
  const a = I(n);
  const b = I(m);
  if (a === b) throw new RangeError('modes');
  return [a, b];
}

export function chladniField({
  n = 1, m = 2, x = 0.5, y = 0.5, drive = 1,
} = {}) {
  const [a, b] = modesOf(n, m);
  const px = C(N(x), 0, 1);
  const py = C(N(y), 0, 1);
  const gain = N(drive);
  const first = Math.cos(a * Math.PI * px) * Math.cos(b * Math.PI * py);
  const second = Math.cos(b * Math.PI * px) * Math.cos(a * Math.PI * py);
  return 0.5 * (first - second) * gain;
}

// One contour segment per cell edge crossing, interpolated at the zero of the field; a saddle
// with four crossings yields two segments in a fixed edge order. Coordinates are plate space.
function crossing(a, b, band) {
  if (!((a > band && b < -band) || (a < -band && b > band))) return -1;
  return -a / (b - a);
}

export function nodalContours(options = {}) {
  const o = O(options);
  const budget = resolveCymaticsTier(o.tier === undefined ? 'high' : o.tier);
  const [n, m] = modesOf(o.n, o.m);
  const grid = C(o.grid === undefined ? budget.grid : I(o.grid), GRID_MIN, budget.grid);
  const threshold = o.threshold === undefined ? 0.02 : C(N(o.threshold), 0, 0.5);
  const maxSegments = C(
    o.maxSegments === undefined ? budget.maxSegments : I(o.maxSegments),
    1,
    budget.maxSegments,
  );
  const values = new Float64Array((grid + 1) * (grid + 1));
  for (let j = 0; j <= grid; j += 1) {
    for (let i = 0; i <= grid; i += 1) {
      values[j * (grid + 1) + i] = chladniField({ n, m, x: i / grid, y: j / grid });
    }
  }
  const at = (i, j) => values[j * (grid + 1) + i];
  const segments = [];
  let truncated = false;
  for (let j = 0; j < grid && !truncated; j += 1) {
    for (let i = 0; i < grid; i += 1) {
      const v00 = at(i, j);
      const v10 = at(i + 1, j);
      const v01 = at(i, j + 1);
      const v11 = at(i + 1, j + 1);
      const corners = [v00, v10, v01, v11];
      const points = [];
      const edge = (a, b, x1, y1, x2, y2) => {
        const t = crossing(a, b, threshold);
        if (t >= 0) points.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t });
      };
      edge(corners[0], corners[1], i / grid, j / grid, (i + 1) / grid, j / grid);
      edge(corners[1], corners[3], (i + 1) / grid, j / grid, (i + 1) / grid, (j + 1) / grid);
      edge(corners[0], corners[2], i / grid, j / grid, i / grid, (j + 1) / grid);
      edge(corners[2], corners[3], i / grid, (j + 1) / grid, (i + 1) / grid, (j + 1) / grid);
      const pairs = points.length === 2 ? [[0, 1]] : points.length === 4 ? [[0, 1], [2, 3]] : [];
      for (const [p, q] of pairs) {
        if (segments.length >= maxSegments) {
          truncated = true;
          break;
        }
        segments.push({
          x1: points[p].x, y1: points[p].y, x2: points[q].x, y2: points[q].y,
        });
      }
      if (truncated) break;
    }
  }
  return { n, m, grid, threshold, segments, count: segments.length, truncated };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickPair(seed, modes) {
  const rng = mulberry32(seed);
  const n = 1 + Math.floor(rng() * modes);
  const m = 1 + Math.floor(rng() * modes);
  return n === m ? [n, 1 + (m % modes)] : [n, m];
}

export function createCymaticsRig(options = {}) {
  const o = O(options);
  let tier = o.tier === undefined ? 'high' : o.tier;
  const initial = o.settings === undefined ? {} : O(o.settings);
  let settings = cymaticsSettings({ ...initial, ...o, tier });
  let [n, m] = pickPair(settings.seed, settings.modes);
  let time = 0;
  let phase = 0;
  let visible = true;
  let disposed = false;

  const base = () => settings.frequency * (n + m) / 2;
  const patternFor = () => nodalContours({
    n,
    m,
    grid: settings.grid,
    threshold: settings.threshold,
    tier,
    maxSegments: resolveCymaticsTier(tier).maxSegments,
  });

  const snapshot = () => {
    const budget = resolveCymaticsTier(tier);
    const still = settings.reducedMotion;
    const frequency = still ? base() : base() * (1 + 0.06 * Math.sin(phase));
    const amplitude = still
      ? settings.amplitude
      : settings.amplitude * (0.75 + 0.25 * Math.cos(phase * 2)) * Math.exp(-settings.damping * time * 0.25);
    return {
      state: disposed ? 'disposed' : 'active',
      tier: budget,
      settings: { ...settings },
      static: still,
      visible,
      time,
      phase,
      n,
      m,
      frequency,
      amplitude,
      seed: settings.seed,
      pattern: patternFor(),
    };
  };

  const reclamp = () => {
    if (n <= settings.modes && m <= settings.modes && n !== m) return;
    [n, m] = pickPair(settings.seed, settings.modes);
  };

  return {
    step(dt) {
      const delta = N(dt);
      if (delta < 0) throw new RangeError('dt');
      if (disposed || !visible || settings.reducedMotion) return snapshot();
      time += delta;
      phase += settings.speed * delta;
      return snapshot();
    },
    pattern: patternFor,
    snapshot,
    setVisible(next) {
      visible = B(next);
      return snapshot();
    },
    setTier(next) {
      if (typeof next !== 'string'
        && (next === null || typeof next !== 'object' || Array.isArray(next))) T('tier');
      if (disposed) return snapshot();
      tier = next;
      settings = cymaticsSettings({ ...settings, tier });
      reclamp();
      return snapshot();
    },
    setSettings(next) {
      const patch = O(next);
      if (disposed) return snapshot();
      settings = cymaticsSettings({ ...settings, ...patch, tier });
      reclamp();
      return snapshot();
    },
    reset(seed) {
      if (disposed) return snapshot();
      if (seed !== undefined) settings = cymaticsSettings({ ...settings, seed: I0(seed), tier });
      [n, m] = pickPair(settings.seed, settings.modes);
      time = 0;
      phase = 0;
      return snapshot();
    },
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      return snapshot();
    },
  };
}
