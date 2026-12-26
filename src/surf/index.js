// Opt-in phosphorescent surf and shoreline foam for phase 206: tier wave, foam and resolution
// budgets, validated swell, wavelength, speed, foam threshold, wet-sand sheen, tide, sample and
// seed descriptors, a deterministic seeded swell field that advects across a shoreline grid with a
// height, slope, velocity and crest flag per sample, the foam runs where that shoreline crosses the
// threshold with their peak, width, foam strength and sheen band, and a seeded rig whose surf
// advects until a hidden visibility or a reduced-motion preference holds it still. Everything is
// plain numbers and booleans so a caller can feed the field, crests and sheen to points, lines or a
// 2D canvas without importing three; the test injects its own grid. The swell is a sum of seeded
// travelling sines normalized to the swell height, so a flat sea sits exactly at the tide and a
// sample is a crest only when the clamped height passes the foam threshold. Pure data only: no
// three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const I = (v) => { if (!Number.isInteger(v) || v < 1) T('integer'); return v; };
const I0 = (v) => { if (!Number.isInteger(v) || v < 0) T('integer'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const TIERS = {
  high: { waves: 6, foam: 256, resolution: 1024 },
  medium: { waves: 4, foam: 128, resolution: 512 },
  low: { waves: 2, foam: 32, resolution: 128 },
};

export function resolveSurfTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  const budget = TIERS[quality];
  return {
    quality,
    waves: budget.waves,
    foam: budget.foam,
    resolution: budget.resolution,
  };
}

export function surfSettings(options = {}) {
  const o = O(options);
  const budget = resolveSurfTier(o.tier === undefined ? 'high' : o.tier);
  const cap = TIERS[budget.quality];
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    swell: num('swell', 0.35, 0, 1),
    length: num('length', 0.5, 0.05, 1),
    speed: num('speed', 1, 0.1, 4),
    foam: num('foam', 0.55, 0.05, 1),
    sheen: num('sheen', 0.4, 0, 1),
    tide: num('tide', 0.5, 0, 1),
    waves: C(o.waves === undefined ? cap.waves : I(o.waves), 1, cap.waves),
    samples: C(o.samples === undefined ? cap.resolution : I(o.samples), 8, cap.resolution),
    seed: o.seed === undefined ? 1 : I0(o.seed),
    reducedMotion: o.reducedMotion === undefined ? false : B(o.reducedMotion),
    tier: budget.quality,
  };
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

function swellTable(seed, waves) {
  const rng = mulberry32(seed);
  const table = [];
  for (let k = 0; k < waves; k += 1) {
    table.push({ amplitude: 0.5 + rng() * 0.5, phase: rng() });
  }
  return table;
}

export function waveField(options = {}) {
  const o = O(options);
  const budget = resolveSurfTier(o.tier === undefined ? 'high' : o.tier);
  const count = C(o.samples === undefined ? budget.resolution : I(o.samples), 8, budget.resolution);
  const waves = C(o.waves === undefined ? budget.waves : I(o.waves), 1, budget.waves);
  const swell = o.swell === undefined ? 0.35 : C(N(o.swell), 0, 1);
  const length = o.length === undefined ? 0.5 : C(N(o.length), 0.05, 1);
  const tide = o.tide === undefined ? 0.5 : C(N(o.tide), 0, 1);
  const foam = o.foam === undefined ? 0.55 : C(N(o.foam), 0.05, 1);
  const phase = o.phase === undefined ? 0 : N(o.phase);
  const seed = o.seed === undefined ? 1 : I0(o.seed);
  const table = swellTable(seed, waves);
  let norm = 0;
  for (const wave of table) norm += wave.amplitude;

  const points = [];
  let minHeight = Infinity;
  let maxHeight = -Infinity;
  for (let index = 0; index < count; index += 1) {
    const x = index / (count - 1);
    let height = 0;
    let slope = 0;
    let velocity = 0;
    for (let k = 0; k < waves; k += 1) {
      const wave = table[k];
      const angle = 2 * Math.PI * (((k + 1) * x) / length + wave.phase + phase);
      height += wave.amplitude * Math.sin(angle);
      slope += wave.amplitude * (k + 1) * Math.cos(angle);
      velocity += wave.amplitude * Math.cos(angle);
    }
    const y = C(tide + (swell * height) / norm, 0, 1);
    minHeight = Math.min(minHeight, y);
    maxHeight = Math.max(maxHeight, y);
    points.push({
      x,
      height: y,
      slope: (swell * 2 * Math.PI * slope) / (length * norm),
      velocity: (swell * 2 * Math.PI * velocity) / norm,
      crest: y > foam,
    });
  }

  return {
    seed,
    phase,
    count,
    waves,
    length,
    swell,
    tide,
    foam,
    minHeight,
    maxHeight,
    points,
  };
}

export function foamCrest(options = {}) {
  const o = O(options);
  const budget = resolveSurfTier(o.tier === undefined ? 'high' : o.tier);
  const samples = C(o.samples === undefined ? budget.foam : I(o.samples), 8, budget.foam);
  const threshold = o.foam === undefined ? 0.55 : C(N(o.foam), 0.05, 1);
  const sheen = o.sheen === undefined ? 0.4 : C(N(o.sheen), 0, 1);
  const depth = sheen * 0.12;
  const field = waveField({
    seed: o.seed,
    phase: o.phase,
    swell: o.swell,
    length: o.length,
    tide: o.tide,
    waves: o.waves,
    foam: threshold,
    samples,
    tier: budget.quality,
  });
  const step = 1 / (field.count - 1);

  const finish = (run) => {
    const foam = C((run.peak - threshold) / Math.max(1e-9, 1 - threshold), 0, 1);
    return {
      index: run.index,
      start: run.start,
      end: run.end,
      width: run.end - run.start + step,
      peak: run.peak,
      foam,
      sheen: { depth, strength: foam },
    };
  };

  const crests = [];
  let run = null;
  let crestPoints = 0;
  for (const point of field.points) {
    if (point.crest) {
      crestPoints += 1;
      if (run === null) {
        run = { index: crests.length, start: point.x, end: point.x, peak: point.height };
      } else {
        run.end = point.x;
        run.peak = Math.max(run.peak, point.height);
      }
    } else if (run !== null) {
      crests.push(finish(run));
      run = null;
    }
  }
  if (run !== null) crests.push(finish(run));

  return {
    threshold,
    samples: field.count,
    sheen,
    depth,
    coverage: crestPoints / field.count,
    crests,
  };
}

export function createSurfRig(options = {}) {
  const o = O(options);
  let tier = o.tier === undefined ? 'high' : o.tier;
  const initial = o.settings === undefined ? {} : O(o.settings);
  let settings = surfSettings({ ...initial, ...o, tier });
  let phase = 0;
  let time = 0;
  let visible = true;
  let disposed = false;
  let field;
  let foam;

  const rebuild = () => {
    const budget = resolveSurfTier(tier);
    field = waveField({
      seed: settings.seed,
      phase,
      swell: settings.swell,
      length: settings.length,
      tide: settings.tide,
      foam: settings.foam,
      waves: settings.waves,
      samples: settings.samples,
      tier,
    });
    foam = foamCrest({
      seed: settings.seed,
      phase,
      swell: settings.swell,
      length: settings.length,
      tide: settings.tide,
      foam: settings.foam,
      sheen: settings.sheen,
      waves: settings.waves,
      samples: Math.min(settings.samples, budget.foam),
      tier,
    });
  };
  rebuild();

  const snapshot = () => ({
    state: disposed ? 'disposed' : 'active',
    tier: resolveSurfTier(tier),
    settings: { ...settings },
    static: settings.reducedMotion,
    visible,
    time,
    phase,
    seed: settings.seed,
    field,
    foam,
    shore: { tide: settings.tide, sheen: settings.sheen },
  });

  return {
    step(dt) {
      const delta = N(dt);
      if (delta < 0) throw new RangeError('dt');
      if (disposed || !visible || settings.reducedMotion) return snapshot();
      time += delta;
      phase += settings.speed * delta;
      rebuild();
      return snapshot();
    },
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
      settings = surfSettings({ ...settings, tier });
      rebuild();
      return snapshot();
    },
    setSettings(next) {
      const patch = O(next);
      if (disposed) return snapshot();
      settings = surfSettings({ ...settings, ...patch, tier });
      rebuild();
      return snapshot();
    },
    reset(seed) {
      if (disposed) return snapshot();
      if (seed !== undefined) settings = surfSettings({ ...settings, seed: I0(seed), tier });
      phase = 0;
      time = 0;
      rebuild();
      return snapshot();
    },
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      return snapshot();
    },
  };
}
