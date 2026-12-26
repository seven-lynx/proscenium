// Opt-in gravitational lensing and accretion glow for phase 205: tier tap, ring and sample budgets,
// validated deflection, Einstein-ring, photon-ring, glow, tilt, speed and seed descriptors, a
// deterministic seeded deflection field that maps source points outward across an Einstein ring, a
// tier-bounded set of Einstein, photon and halo rings sampled from an injected centre, and a seeded
// rig whose accretion glow breathes and whose rings shimmer. Everything is plain numbers and
// strings so a caller can feed the field and rings to points, lines or a 2D canvas without importing
// three; the test injects its own centre and points. A point-mass lens maps a source at radius beta
// to an image at theta = (beta + sqrt(beta^2 + 4 thetaE^2)) / 2, so a central source images exactly
// on the Einstein ring and a distant source is barely displaced; the photon ring sits at 1.5 lens
// radii. Pure data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const I = (v) => { if (!Number.isInteger(v) || v < 1) T('integer'); return v; };
const I0 = (v) => { if (!Number.isInteger(v) || v < 0) T('integer'); return v; };
const A = (v) => { if (!Array.isArray(v)) T('array'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));
const W = (v) => ((v % 1) + 1) % 1;

const TIERS = {
  high: { taps: 2048, rings: 3, samples: 4096 },
  medium: { taps: 1024, rings: 2, samples: 2048 },
  low: { taps: 384, rings: 1, samples: 512 },
};

const KINDS = ['einstein', 'photon', 'halo'];
const RADII = [1, 1.5, 2.2];
const WIDTHS = [1, 0.4, 0.6];

export function resolveLensingTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  const budget = TIERS[quality];
  return {
    quality,
    taps: budget.taps,
    rings: budget.rings,
    samples: budget.samples,
  };
}

export function lensingSettings(options = {}) {
  const o = O(options);
  const budget = resolveLensingTier(o.tier === undefined ? 'high' : o.tier);
  const cap = TIERS[budget.quality];
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    deflection: num('deflection', 1, 0, 2),
    einstein: num('einstein', 0.3, 0.05, 0.5),
    photonRing: num('photonRing', 0.06, 0.005, 0.25),
    glow: num('glow', 0.4, 0, 1),
    tilt: num('tilt', 0.3, 0, 1),
    speed: num('speed', 1, 0.1, 4),
    samples: C(o.samples === undefined ? cap.samples : I(o.samples), 1, cap.samples),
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

function centreOf(value) {
  if (value === undefined) return { x: 0.5, y: 0.5 };
  const o = O(value);
  return { x: C(N(o.x), 0, 1), y: C(N(o.y), 0, 1) };
}

export function lensField(options = {}) {
  const o = O(options);
  const budget = resolveLensingTier(o.tier === undefined ? 'high' : o.tier);
  const count = C(o.count === undefined ? budget.samples : I(o.count), 1, budget.samples);
  const deflection = o.deflection === undefined ? 1 : C(N(o.deflection), 0, 2);
  const einstein = o.einstein === undefined ? 0.3 : C(N(o.einstein), 0.05, 0.5);
  const centre = centreOf(o.centre);
  const thetaE = einstein * deflection;
  const seed = o.seed === undefined ? 1 : I0(o.seed);

  let points;
  if (o.points === undefined) {
    const rng = mulberry32(seed);
    points = [];
    for (let index = 0; index < count; index += 1) points.push({ x: rng(), y: rng() });
  } else {
    points = A(o.points).slice(0, count).map((point) => {
      const p = O(point);
      return { x: C(N(p.x), 0, 1), y: C(N(p.y), 0, 1) };
    });
  }

  // A source exactly at the centre has no direction of its own, so it is imaged along +x: its
  // radius is still the full Einstein radius, which is the one case the lens equation cannot tell
  // apart from any other direction.
  const sources = points.map((point) => {
    const dx = point.x - centre.x;
    const dy = point.y - centre.y;
    const distance = Math.hypot(dx, dy);
    const ux = distance < 1e-9 ? 1 : dx / distance;
    const uy = distance < 1e-9 ? 0 : dy / distance;
    const radius = (distance + Math.sqrt(distance * distance + 4 * thetaE * thetaE)) / 2;
    return {
      x: point.x,
      y: point.y,
      distance,
      radius,
      shift: radius - distance,
      magnification: radius / Math.max(distance, 1e-9),
      image: {
        x: C(centre.x + ux * radius, 0, 1),
        y: C(centre.y + uy * radius, 0, 1),
      },
    };
  });

  let maxShift = 0;
  for (const source of sources) maxShift = Math.max(maxShift, source.shift);
  return {
    seed,
    count: sources.length,
    deflection,
    einstein,
    thetaE,
    centre,
    maxShift,
    sources,
  };
}

export function ringGeometry(options = {}) {
  const o = O(options);
  const budget = resolveLensingTier(o.tier === undefined ? 'high' : o.tier);
  const deflection = o.deflection === undefined ? 1 : C(N(o.deflection), 0, 2);
  const einstein = o.einstein === undefined ? 0.3 : C(N(o.einstein), 0.05, 0.5);
  const photonRing = o.photonRing === undefined ? 0.06 : C(N(o.photonRing), 0.005, 0.25);
  const centre = centreOf(o.centre);
  const thetaE = einstein * deflection;
  const samples = C(o.samples === undefined ? budget.taps : I(o.samples), 1, budget.taps);
  const count = Math.min(budget.rings, KINDS.length);

  const rings = [];
  for (let index = 0; index < count; index += 1) {
    rings.push({
      index,
      kind: KINDS[index],
      radius: thetaE * RADII[index],
      width: photonRing * WIDTHS[index],
    });
  }

  const points = [];
  const base = Math.floor(samples / count);
  const extra = samples - base * count;
  for (const ring of rings) {
    const per = base + (ring.index < extra ? 1 : 0);
    for (let k = 0; k < per; k += 1) {
      const turn = W(k / per + ring.index * 0.05);
      const angle = turn * Math.PI * 2;
      points.push({
        x: centre.x + Math.cos(angle) * ring.radius,
        y: centre.y + Math.sin(angle) * ring.radius,
        radius: ring.radius,
        angle,
        ring: ring.index,
      });
    }
  }

  return {
    deflection,
    einstein,
    photonRing,
    thetaE,
    centre,
    rings,
    points,
    samples: points.length,
  };
}

export function createLensingRig(options = {}) {
  const o = O(options);
  let tier = o.tier === undefined ? 'high' : o.tier;
  const initial = o.settings === undefined ? {} : O(o.settings);
  let settings = lensingSettings({ ...initial, ...o, tier });
  let field;
  let rings;
  const rebuild = () => {
    field = lensField({
      seed: settings.seed,
      deflection: settings.deflection,
      einstein: settings.einstein,
      count: settings.samples,
      tier,
    });
    const budget = resolveLensingTier(tier);
    rings = ringGeometry({
      deflection: settings.deflection,
      einstein: settings.einstein,
      photonRing: settings.photonRing,
      samples: Math.min(settings.samples, budget.taps),
      tier,
    });
  };
  rebuild();
  let time = 0;
  let phase = 0;
  let visible = true;
  let disposed = false;

  const snapshot = () => {
    const budget = resolveLensingTier(tier);
    const still = settings.reducedMotion;
    const breathe = still ? 0 : Math.sin(phase);
    return {
      state: disposed ? 'disposed' : 'active',
      tier: budget,
      settings: { ...settings },
      static: still,
      visible,
      time,
      phase,
      seed: settings.seed,
      glow: C(settings.glow * (1 + 0.25 * breathe), 0, 1),
      tilt: settings.tilt,
      field,
      rings,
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
      settings = lensingSettings({ ...settings, tier });
      rebuild();
      return snapshot();
    },
    setSettings(next) {
      const patch = O(next);
      if (disposed) return snapshot();
      settings = lensingSettings({ ...settings, ...patch, tier });
      rebuild();
      return snapshot();
    },
    reset(seed) {
      if (disposed) return snapshot();
      if (seed !== undefined) settings = lensingSettings({ ...settings, seed: I0(seed), tier });
      rebuild();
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
