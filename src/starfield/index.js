// Opt-in starfield and nebula depth for phase 204: tier star, layer and sample budgets, validated
// star count, depth, parallax, twinkle and exposure descriptors, a deterministic seeded star
// distribution, depth-banded parallax layers projected from an injected focus, and a seeded rig
// that drifts and twinkles the sky. Everything is plain numbers and strings so a caller can feed
// the projected stars to points, sprites or a 2D canvas without importing three; the test injects
// its own focus and strength. Stars live in a unit square with depth 1 at the far plane, so a
// nearer star travels further under the same parallax focus and a wrapped x always stays inside
// one screen width. Pure data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const I = (v) => { if (!Number.isInteger(v) || v < 1) T('integer'); return v; };
const I0 = (v) => { if (!Number.isInteger(v) || v < 0) T('integer'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));
const W = (v) => ((v % 1) + 1) % 1;

const TIERS = {
  high: { stars: 1200, layers: 4, samples: 4800 },
  medium: { stars: 640, layers: 3, samples: 1920 },
  low: { stars: 240, layers: 2, samples: 480 },
};

export function resolveStarfieldTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  const budget = TIERS[quality];
  return {
    quality,
    stars: budget.stars,
    layers: budget.layers,
    samples: budget.samples,
  };
}

export function starfieldSettings(options = {}) {
  const o = O(options);
  const budget = resolveStarfieldTier(o.tier === undefined ? 'high' : o.tier);
  const cap = TIERS[budget.quality];
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    stars: C(o.stars === undefined ? cap.stars : I(o.stars), 1, cap.stars),
    layers: C(o.layers === undefined ? cap.layers : I(o.layers), 1, cap.layers),
    depth: num('depth', 1, 0.1, 1),
    parallax: num('parallax', 1, 0, 2),
    twinkle: num('twinkle', 0.4, 0, 1),
    speed: num('speed', 1, 0.1, 4),
    exposure: num('exposure', 1, 0.2, 2),
    nebula: num('nebula', 0.3, 0, 1),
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

export function starDistribution(options = {}) {
  const o = O(options);
  const budget = resolveStarfieldTier(o.tier === undefined ? 'high' : o.tier);
  const count = C(o.count === undefined ? budget.stars : I(o.count), 1, budget.stars);
  const layers = C(o.layers === undefined ? budget.layers : I(o.layers), 1, budget.layers);
  const seed = o.seed === undefined ? 1 : I0(o.seed);
  const rng = mulberry32(seed);
  const stars = [];
  for (let index = 0; index < count; index += 1) {
    const x = rng();
    const y = rng();
    const depth = 0.05 + 0.95 * rng();
    const magnitude = 0.35 + 0.65 * rng();
    stars.push({
      x,
      y,
      depth,
      magnitude,
      phase: rng() * Math.PI * 2,
      band: Math.min(layers - 1, Math.floor(depth * layers)),
    });
  }
  return { seed, count, layers, stars };
}

// A band's representative depth is its midpoint, so the nearest band carries the largest share of
// the focus and the furthest band barely moves. Projected x wraps into the unit square, which keeps
// a drifting sky seamless without the caller repeating the field.
export function parallaxLayers(options = {}) {
  const o = O(options);
  const budget = resolveStarfieldTier(o.tier === undefined ? 'high' : o.tier);
  const count = C(o.count === undefined ? budget.stars : I(o.count), 1, budget.stars);
  const layers = C(o.layers === undefined ? budget.layers : I(o.layers), 1, budget.layers);
  const focus = o.focus === undefined ? 0 : N(o.focus);
  const strength = o.strength === undefined ? 1 : C(N(o.strength), 0, 2);
  const distribution = starDistribution({
    seed: o.seed, count, layers, tier: o.tier,
  });
  const bands = [];
  for (let index = 0; index < layers; index += 1) {
    const depth = (index + 0.5) / layers;
    const offset = focus === 0 ? 0 : -focus * strength * (1 - depth);
    bands.push({
      index,
      depth,
      offset,
      count: 0,
      stars: [],
    });
  }
  for (const star of distribution.stars) {
    const band = bands[star.band];
    band.count += 1;
    band.stars.push({
      ...star,
      x: W(star.x + band.offset),
    });
  }
  return {
    seed: distribution.seed,
    count,
    layers,
    focus,
    strength,
    bands,
  };
}

export function createStarfieldRig(options = {}) {
  const o = O(options);
  let tier = o.tier === undefined ? 'high' : o.tier;
  const initial = o.settings === undefined ? {} : O(o.settings);
  let settings = starfieldSettings({ ...initial, ...o, tier });
  let base = starDistribution({
    seed: settings.seed, count: settings.stars, layers: settings.layers, tier,
  });
  let time = 0;
  let phase = 0;
  let focus = 0;
  let visible = true;
  let disposed = false;

  const rebuild = () => {
    base = starDistribution({
      seed: settings.seed, count: settings.stars, layers: settings.layers, tier,
    });
  };

  const sky = () => {
    const still = settings.reducedMotion;
    const drift = still ? 0 : (time * settings.speed * 0.02) % 1;
    const travel = still ? 0 : settings.parallax;
    const stars = base.stars.map((star) => {
      const reach = (1 - star.depth) * settings.depth;
      const x = W(star.x + drift * reach + focus * travel * reach);
      const wave = Math.sin(phase * (0.5 + star.depth) + star.phase);
      const twinkle = still ? 1 : 1 - settings.twinkle * 0.5 * (1 + wave);
      return {
        x,
        y: star.y,
        depth: star.depth,
        magnitude: star.magnitude,
        phase: star.phase,
        band: star.band,
        alpha: C(star.magnitude * settings.exposure * twinkle, 0, 1),
      };
    });
    return {
      seed: base.seed,
      count: stars.length,
      layers: base.layers,
      drift,
      focus,
      stars,
    };
  };

  const snapshot = () => {
    const budget = resolveStarfieldTier(tier);
    return {
      state: disposed ? 'disposed' : 'active',
      tier: budget,
      settings: { ...settings },
      static: settings.reducedMotion,
      visible,
      time,
      phase,
      focus,
      seed: settings.seed,
      sky: sky(),
    };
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
    sky,
    snapshot,
    setFocus(next) {
      const value = N(next);
      if (disposed) return snapshot();
      focus = C(value, -1, 1);
      return snapshot();
    },
    setVisible(next) {
      visible = B(next);
      return snapshot();
    },
    setTier(next) {
      if (typeof next !== 'string'
        && (next === null || typeof next !== 'object' || Array.isArray(next))) T('tier');
      if (disposed) return snapshot();
      tier = next;
      settings = starfieldSettings({ ...settings, tier });
      rebuild();
      return snapshot();
    },
    setSettings(next) {
      const patch = O(next);
      if (disposed) return snapshot();
      settings = starfieldSettings({ ...settings, ...patch, tier });
      rebuild();
      return snapshot();
    },
    reset(seed) {
      if (disposed) return snapshot();
      if (seed !== undefined) settings = starfieldSettings({ ...settings, seed: I0(seed), tier });
      rebuild();
      time = 0;
      phase = 0;
      focus = 0;
      return snapshot();
    },
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      return snapshot();
    },
  };
}
