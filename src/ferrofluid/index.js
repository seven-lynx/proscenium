// Opt-in ferrofluid magnetic spike module: tier spike, ring and resolution
// budgets; validated and clamped strength, spike, falloff, sheen and seed
// descriptors; seeded radial spikes on concentric rings with taper falloff and
// wave height; per-ring contour counts and heights; a shadow-to-glint sheen
// ramp; a ferrofluid rig with reduced-motion static crown, visibility freeze,
// tier and settings switching, reset and snapshot; and a hash-pinned MIT
// ferrofluid GLSL snippet.
// Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const TIERS = {
  high: { maxSpikes: 96, maxRings: 8, resolution: 2048 },
  medium: { maxSpikes: 64, maxRings: 6, resolution: 1024 },
  low: { maxSpikes: 32, maxRings: 4, resolution: 512 },
};

const RAMP = [
  { at: 0, r: 0.02, g: 0.02, b: 0.04, a: 0.25 },
  { at: 0.35, r: 0.12, g: 0.16, b: 0.22, a: 0.55 },
  { at: 0.7, r: 0.35, g: 0.5, b: 0.62, a: 0.8 },
  { at: 1, r: 0.78, g: 0.9, b: 1, a: 1 },
];

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

function number(value, name) {
  if (!finite(value)) {
    throw TYPE(`${name} must be a finite number`);
  }
  return value;
}

function nonNegative(value, name) {
  const numeric = number(value, name);
  if (numeric < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
  }
  return numeric;
}

function booleanOf(value, name) {
  if (typeof value !== 'boolean') {
    throw TYPE(`${name} must be a boolean`);
  }
  return value;
}

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function bounded(value, fallback, min, max, name) {
  return value === undefined ? fallback : clamp(number(value, name), min, max);
}

function seedOf(value, name) {
  return Math.min(MAX_SEED, Math.max(0, Math.floor(number(value, name))));
}

function settingsOf(options, name) {
  const raw = options.settings === undefined
    ? options
    : optionsOf(options.settings, `${name}: settings`);
  return ferrofluidSettings(raw);
}

function hash01(seed, index) {
  let x = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Resolve tier budgets for the ferrofluid module; unknown tiers fall back to high. */
export function resolveFerrofluidTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxSpikes, maxRings, resolution } = TIERS[quality];
  return {
    quality,
    maxSpikes,
    maxRings,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped ferrofluid descriptor: field strength, spike height,
 * taper falloff, sheen intensity and integer seed.
 */
export function ferrofluidSettings(options = {}) {
  const opts = optionsOf(options, 'ferrofluidSettings');
  return {
    strength: bounded(opts.strength, 1, 0, 3, 'ferrofluidSettings: strength'),
    spike: bounded(opts.spike, 0.8, 0, 2, 'ferrofluidSettings: spike'),
    falloff: bounded(opts.falloff, 0.6, 0, 2, 'ferrofluidSettings: falloff'),
    sheen: bounded(opts.sheen, 0.9, 0, 2, 'ferrofluidSettings: sheen'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'ferrofluidSettings: seed'),
  };
}

/**
 * Seeded radial spikes on concentric rings. Returns count capped at the tier
 * spike budget, each spike carrying a ring index, seeded angle and phase,
 * radial distance, taper, wave, height clamped to [0, 2] and x/y coordinates.
 */
export function spikeField(options = {}) {
  const opts = optionsOf(options, 'spikeField');
  const tier = resolveFerrofluidTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'spikeField');
  const time = opts.time === undefined ? 0 : number(opts.time, 'spikeField: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxSpikes, 32)
    : nonNegative(opts.count, 'spikeField: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxSpikes);
  const capped = requested > tier.maxSpikes;
  const spikes = [];
  for (let index = 0; index < count; index += 1) {
    const phase = hash01(cfg.seed, index * 6) * Math.PI * 2;
    const angle = hash01(cfg.seed, index * 6 + 1) * Math.PI * 2;
    const ring = index % tier.maxRings;
    const ringHash = hash01(cfg.seed, index * 6 + 2);
    const radial = ((ring + 1) / tier.maxRings) * (0.85 + 0.15 * ringHash);
    const taper = clamp(1 - radial / 1.1, 0, 1);
    const base = 0.35 + hash01(cfg.seed, index * 6 + 3) * 0.65;
    const speed = 1.5 + hash01(cfg.seed, index * 6 + 4) * 0.5;
    const wave = 0.5 + 0.5 * Math.sin(time * speed + phase);
    const height = clamp(
      cfg.strength * cfg.spike * Math.pow(taper, 1 + cfg.falloff) * base * (0.75 + 0.25 * wave),
      0,
      2,
    );
    spikes.push({
      index,
      ring,
      phase,
      angle,
      radial,
      base,
      speed,
      taper,
      wave,
      height,
      x: Math.cos(angle) * radial,
      y: Math.sin(angle) * radial,
    });
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    requested,
    count,
    capped,
    maxSpikes: tier.maxSpikes,
    maxRings: tier.maxRings,
    resolution: tier.resolution,
    spikes,
  };
}

/**
 * Per-ring contour over the seeded spike field: one entry per tier ring with
 * its spike count, mean radius, mean height and peak height, plus the overall
 * spike count, mean height and peak height.
 */
export function ringContour(options = {}) {
  const opts = optionsOf(options, 'ringContour');
  const tier = resolveFerrofluidTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'ringContour');
  const time = opts.time === undefined ? 0 : number(opts.time, 'ringContour: time');
  const fieldOptions = { tier: tier.quality, settings: cfg, time };
  if (opts.count !== undefined) {
    fieldOptions.count = nonNegative(opts.count, 'ringContour: count');
  }
  const field = spikeField(fieldOptions);
  const rings = [];
  let total = 0;
  let peak = 0;
  for (let ring = 0; ring < tier.maxRings; ring += 1) {
    const members = field.spikes.filter((spike) => spike.ring === ring);
    let sum = 0;
    let sumRadius = 0;
    let peakHeight = 0;
    for (const spike of members) {
      sum += spike.height;
      sumRadius += spike.radial;
      peakHeight = Math.max(peakHeight, spike.height);
      total += spike.height;
      peak = Math.max(peak, spike.height);
    }
    rings.push({
      index: ring,
      spikes: members.length,
      radius: members.length === 0 ? (ring + 1) / tier.maxRings : sumRadius / members.length,
      meanHeight: members.length === 0 ? 0 : sum / members.length,
      peakHeight,
    });
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    requested: field.requested,
    count: field.count,
    capped: field.capped,
    maxSpikes: tier.maxSpikes,
    maxRings: tier.maxRings,
    resolution: tier.resolution,
    spikes: field.count,
    meanHeight: field.count === 0 ? 0 : total / field.count,
    peakHeight: peak,
    rings,
  };
}

/**
 * Sheen colour ramp: interpolates between shadow, steel, sheen and glint stops
 * for a sheen value clamped to [0, 1].
 */
export function sheenRamp(sheenInput) {
  const sheen = clamp(number(sheenInput, 'sheenRamp: sheen'), 0, 1);
  let index = RAMP.length - 2;
  for (let i = 0; i < RAMP.length - 1; i += 1) {
    if (sheen <= RAMP[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = RAMP[index];
  const high = RAMP[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (sheen - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = sheen <= 0
    ? 'shadow'
    : sheen <= 0.35
      ? 'steel'
      : sheen <= 0.7
        ? 'sheen'
        : 'glint';
  return {
    sheen,
    r,
    g,
    b,
    a,
    color: [r, g, b],
    stage,
    stop: index,
    next: high.at,
  };
}

/**
 * Ferrofluid rig: derives the seeded spike field and ring contour at the
 * current time, holds a static crown under reduced motion, freezes while
 * hidden, switches tier and settings, and exposes reset, contour, snapshot and
 * snippet.
 */
export function createFerrofluidRig(options = {}) {
  const opts = optionsOf(options, 'createFerrofluidRig');
  let tier = resolveFerrofluidTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createFerrofluidRig: settings',
  );
  cfg = ferrofluidSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createFerrofluidRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createFerrofluidRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createFerrofluidRig: time');
  let updates = 0;

  function field() {
    return spikeField({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxSpikes, 32),
      time,
    });
  }

  function contourOf(overrides = {}) {
    const extra = optionsOf(overrides, 'createFerrofluidRig.contour');
    return ringContour({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxSpikes, 32) : extra.count,
    });
  }

  function snapshot() {
    const fieldState = field();
    const contourState = contourOf({ count: fieldState.count });
    return {
      tier: tier.quality,
      maxSpikes: tier.maxSpikes,
      maxRings: tier.maxRings,
      resolution: tier.resolution,
      strength: cfg.strength,
      spike: cfg.spike,
      falloff: cfg.falloff,
      sheen: cfg.sheen,
      seed: cfg.seed,
      time,
      updates,
      spikes: fieldState.count,
      rings: contourState.rings.length,
      meanHeight: contourState.meanHeight,
      peakHeight: contourState.peakHeight,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveFerrofluidTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = ferrofluidSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createFerrofluidRig.update: dt');
    const states = optionsOf(state, 'createFerrofluidRig.update');
    if (states.tier !== undefined) {
      tier = resolveFerrofluidTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = ferrofluidSettings(
        optionsOf(states.settings, 'createFerrofluidRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createFerrofluidRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createFerrofluidRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createFerrofluidRig.update: time');
    }
    if (reducedMotion) {
      time = 0;
      updates = 0;
      return snapshot();
    }
    if (!visible) {
      return snapshot();
    }
    const step = Math.min(seconds, 0.05);
    time += step;
    updates += 1;
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createFerrofluidRig.snippet');
    return ferrofluidSnippet({
      tier: tier.quality,
      ...cfg,
      reducedMotion,
      time,
      ...extra,
    });
  }

  return {
    setTier,
    setSettings,
    reset,
    update,
    contour: contourOf,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxSpikes() { return tier.maxSpikes; },
    get maxRings() { return tier.maxRings; },
    get resolution() { return tier.resolution; },
    get strength() { return cfg.strength; },
    get spike() { return cfg.spike; },
    get falloff() { return cfg.falloff; },
    get sheen() { return cfg.sheen; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const FERROFLUID_GLSL_SHA256 = 'a48b034ef945c46d6d1f4f2a85c2afe6b7692c6294b63155cc8ea17fbc5037fc';

export const FERROFLUID_GLSL = String.raw`// Proscenium ferrofluid helper - MIT License
// Seeded radial magnetic spikes, taper falloff and shadow-to-glint sheen.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uStrength;
uniform float uSpike;
uniform float uFalloff;
uniform float uSheen;
uniform float uReducedMotion;
varying vec2 vUv;
float ferroHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float rings = max(float(FERROFLUID_MAX_RINGS), 1.0);
  float spikes = max(float(FERROFLUID_MAX_SPIKES), 1.0);
  float strength = clamp(uStrength, 0.0, 3.0);
  float spikeScale = clamp(uSpike, 0.0, 2.0);
  float falloff = clamp(uFalloff, 0.0, 2.0);
  float sheen = clamp(uSheen, 0.0, 2.0);
  vec2 p = vUv * 2.0 - 1.0;
  float radial = length(p);
  float angle = atan(p.y, p.x);
  float ring = clamp(floor(radial * rings), 0.0, rings - 1.0);
  float cell = floor((angle / 6.2831853 + 1.0) * 0.5 * spikes);
  float phase = ferroHash(cell + ring * 17.0 + 3.0) * 6.2831853;
  float speed = 1.5 + ferroHash(cell + ring * 17.0 + 7.0) * 0.5;
  float wave = 0.5 + 0.5 * sin(time * speed + phase);
  float base = 0.35 + 0.65 * ferroHash(cell + ring * 17.0 + 11.0);
  float taper = clamp(1.0 - radial / 1.1, 0.0, 1.0);
  float height = strength * spikeScale * pow(taper, 1.0 + falloff) * base * (0.75 + 0.25 * wave);
  float tower = smoothstep(0.0, 0.06, height * 0.25 - abs(radial - (ring + 0.5) / rings));
  float glint = clamp(sheen * 0.5 + height * 0.35, 0.0, 1.0);
  vec3 shadow = vec3(0.02, 0.02, 0.04);
  vec3 steel = vec3(0.12, 0.16, 0.22);
  vec3 sheenColor = vec3(0.35, 0.50, 0.62);
  vec3 glintColor = vec3(0.78, 0.90, 1.0);
  vec3 color = mix(shadow, steel, smoothstep(0.0, 0.35, glint));
  color = mix(color, sheenColor, smoothstep(0.35, 0.7, glint));
  color = mix(color, glintColor, smoothstep(0.7, 1.0, glint));
  float resolution = max(float(FERROFLUID_RESOLUTION), 1.0);
  float grain = ferroHash(floor(vUv.x * resolution) + cell) * 0.02;
  float alpha = clamp(tower * (0.35 + 0.65 * glint), 0.0, 1.0);
  gl_FragColor = vec4(color + grain, alpha);
}`;

/**
 * Ferrofluid snippet descriptor: tier defines FERROFLUID_MAX_SPIKES,
 * FERROFLUID_MAX_RINGS and FERROFLUID_RESOLUTION plus the effective settings
 * defines FERROFLUID_STRENGTH, FERROFLUID_SPIKE, FERROFLUID_FALLOFF,
 * FERROFLUID_SHEEN and FERROFLUID_SEED, matching uniforms and a pinned MIT
 * shader hash.
 */
export function ferrofluidSnippet(options = {}) {
  const opts = optionsOf(options, 'ferrofluidSnippet');
  const tier = resolveFerrofluidTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'ferrofluidSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'ferrofluidSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'ferrofluidSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uStrength: { value: cfg.strength },
    uSpike: { value: cfg.spike },
    uFalloff: { value: cfg.falloff },
    uSheen: { value: cfg.sheen },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'ferrofluid',
    fragment: FERROFLUID_GLSL,
    uniforms,
    defines: {
      FERROFLUID_MAX_SPIKES: tier.maxSpikes,
      FERROFLUID_MAX_RINGS: tier.maxRings,
      FERROFLUID_RESOLUTION: tier.resolution,
      FERROFLUID_STRENGTH: cfg.strength,
      FERROFLUID_SPIKE: cfg.spike,
      FERROFLUID_FALLOFF: cfg.falloff,
      FERROFLUID_SHEEN: cfg.sheen,
      FERROFLUID_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxSpikes: tier.maxSpikes,
    maxRings: tier.maxRings,
    resolution: tier.resolution,
    strength: cfg.strength,
    spike: cfg.spike,
    falloff: cfg.falloff,
    sheen: cfg.sheen,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: FERROFLUID_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('ferrofluidSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'ferrofluidSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'ferrofluidSnippet.update: seed');
      }
      if (values.strength !== undefined) {
        uniforms.uStrength.value = clamp(
          number(values.strength, 'ferrofluidSnippet.update: strength'),
          0,
          3,
        );
      }
      if (values.spike !== undefined) {
        uniforms.uSpike.value = clamp(number(values.spike, 'ferrofluidSnippet.update: spike'), 0, 2);
      }
      if (values.falloff !== undefined) {
        uniforms.uFalloff.value = clamp(
          number(values.falloff, 'ferrofluidSnippet.update: falloff'),
          0,
          2,
        );
      }
      if (values.sheen !== undefined) {
        uniforms.uSheen.value = clamp(number(values.sheen, 'ferrofluidSnippet.update: sheen'), 0, 2);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'ferrofluidSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'ferrofluidSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
