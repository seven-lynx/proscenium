// Opt-in moss module: tier tuft, cell and resolution budgets; validated and
// clamped moisture, growth, cushion, tone and seed descriptors; seeded spore
// sites capped by the tier tuft budget; humid cushion growth with coverage and
// height capped by the tier cell budget; a shadow-to-lichen-tip moss colour
// ramp; a moss rig with reduced-motion static patch, visibility freeze, tier
// and settings switching, reset and snapshot; and a hash-pinned MIT moss GLSL
// snippet. Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const TIERS = {
  high: { maxTufts: 32, maxCells: 64, resolution: 1024 },
  medium: { maxTufts: 20, maxCells: 40, resolution: 512 },
  low: { maxTufts: 10, maxCells: 20, resolution: 256 },
};

const MOSS = [
  { at: 0, r: 0.04, g: 0.07, b: 0.03, a: 0.9 },
  { at: 0.4, r: 0.16, g: 0.3, b: 0.1, a: 0.95 },
  { at: 0.75, r: 0.42, g: 0.55, b: 0.16, a: 1 },
  { at: 1, r: 0.72, g: 0.78, b: 0.34, a: 1 },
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
  return mossSettings(raw);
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

/** Resolve tier budgets for the moss module; unknown tiers fall back to high. */
export function resolveMossTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxTufts, maxCells, resolution } = TIERS[quality];
  return {
    quality,
    maxTufts,
    maxCells,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped moss descriptor: moisture, growth, cushion, tone and
 * integer seed.
 */
export function mossSettings(options = {}) {
  const opts = optionsOf(options, 'mossSettings');
  return {
    moisture: bounded(opts.moisture, 0.5, 0, 1, 'mossSettings: moisture'),
    growth: bounded(opts.growth, 0.5, 0, 1, 'mossSettings: growth'),
    cushion: bounded(opts.cushion, 0.5, 0, 1, 'mossSettings: cushion'),
    tone: bounded(opts.tone, 0.4, 0, 1, 'mossSettings: tone'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'mossSettings: seed'),
  };
}

/**
 * Seeded spore sites in a unit square. Returns count capped at the tier tuft
 * budget, each site carrying seeded position, radius, height, shade, phase and
 * speed.
 */
export function sporeSites(options = {}) {
  const opts = optionsOf(options, 'sporeSites');
  const tier = resolveMossTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'sporeSites');
  const time = opts.time === undefined ? 0 : number(opts.time, 'sporeSites: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxTufts, 12)
    : nonNegative(opts.count, 'sporeSites: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxTufts);
  const capped = requested > tier.maxTufts;
  const sites = [];
  let radiusSum = 0;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 7;
    const x = hash01(cfg.seed, offset) * 2 - 1;
    const y = hash01(cfg.seed, offset + 1) * 2 - 1;
    const radius = 0.08 + hash01(cfg.seed, offset + 2) * 0.22;
    const height = 0.2 + hash01(cfg.seed, offset + 3) * 0.8;
    const shade = hash01(cfg.seed, offset + 4);
    const phase = hash01(cfg.seed, offset + 5) * Math.PI * 2;
    const speed = 0.6 + hash01(cfg.seed, offset + 6) * 0.8;
    radiusSum += radius;
    sites.push({
      index,
      x,
      y,
      radius,
      height,
      shade,
      phase,
      speed,
    });
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    requested,
    count,
    capped,
    maxTufts: tier.maxTufts,
    maxCells: tier.maxCells,
    resolution: tier.resolution,
    meanRadius: count === 0 ? 0 : radiusSum / count,
    sites,
  };
}

/**
 * Humid cushion growth over the seeded spore sites: each site grows three ring
 * cells whose height and coverage follow moisture, growth, cushion and time,
 * capped by the tier cell budget.
 */
export function cushionGrowth(options = {}) {
  const opts = optionsOf(options, 'cushionGrowth');
  const tier = resolveMossTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'cushionGrowth');
  const time = opts.time === undefined ? 0 : number(opts.time, 'cushionGrowth: time');
  const colonyOptions = { tier: tier.quality, settings: cfg, time };
  if (opts.count !== undefined) {
    colonyOptions.count = nonNegative(opts.count, 'cushionGrowth: count');
  }
  const colony = sporeSites(colonyOptions);
  const vigor = 0.35 + 0.65 * cfg.growth;
  const damp = 0.55 + 0.45 * cfg.moisture;
  const canopy = 0.6 + 0.4 * cfg.cushion;
  const cells = [];
  let heightSum = 0;
  let peakHeight = 0;
  let covered = 0;
  for (const site of colony.sites) {
    for (let ring = 0; ring < 3; ring += 1) {
      if (cells.length >= tier.maxCells) break;
      const pulse = 0.6 + 0.4 * Math.sin(time * site.speed + site.phase + ring * 0.8);
      const height = clamp(site.height * vigor * damp * canopy * pulse, 0, 1);
      const coverage = clamp(
        (0.35 + 0.65 * cfg.growth) * (0.4 + 0.6 * cfg.moisture) * (0.7 + 0.3 * pulse),
        0,
        1,
      );
      const shade = clamp((0.2 + 0.8 * site.shade) * (0.5 + 0.5 * cfg.tone), 0, 1);
      heightSum += height;
      peakHeight = Math.max(peakHeight, height);
      if (coverage > 0.45) covered += 1;
      cells.push({
        index: site.index * 3 + ring,
        site: site.index,
        ring,
        height,
        coverage,
        shade,
      });
    }
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    moisture: cfg.moisture,
    growth: cfg.growth,
    cushion: cfg.cushion,
    tone: cfg.tone,
    requested: colony.requested,
    count: colony.count,
    capped: colony.capped,
    maxTufts: tier.maxTufts,
    maxCells: tier.maxCells,
    resolution: tier.resolution,
    meanRadius: colony.meanRadius,
    meanHeight: cells.length === 0 ? 0 : heightSum / cells.length,
    peakHeight,
    covered,
    cells,
  };
}

/**
 * Moss colour ramp: interpolates between shadow, damp, moss and lichen-tip
 * stops for a tone value clamped to [0, 1].
 */
export function mossRamp(valueInput) {
  const value = clamp(number(valueInput, 'mossRamp: value'), 0, 1);
  let index = MOSS.length - 2;
  for (let i = 0; i < MOSS.length - 1; i += 1) {
    if (value <= MOSS[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = MOSS[index];
  const high = MOSS[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (value - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = value <= 0
    ? 'shadow'
    : value <= 0.4
      ? 'damp'
      : value <= 0.75
        ? 'moss'
        : 'tip';
  return {
    value,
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
 * Moss rig: derives the seeded spore sites and cushion growth at the current
 * time, holds a static patch under reduced motion, freezes while hidden,
 * switches tier and settings, and exposes reset, colony, cushion, snapshot and
 * snippet.
 */
export function createMossRig(options = {}) {
  const opts = optionsOf(options, 'createMossRig');
  let tier = resolveMossTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createMossRig: settings',
  );
  cfg = mossSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createMossRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createMossRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createMossRig: time');
  let updates = 0;

  function colony() {
    return sporeSites({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxTufts, 12),
      time,
    });
  }

  function cushionField(overrides = {}) {
    const extra = optionsOf(overrides, 'createMossRig.cushionField');
    return cushionGrowth({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxTufts, 12) : extra.count,
    });
  }

  function snapshot() {
    const grown = cushionField();
    return {
      tier: tier.quality,
      maxTufts: tier.maxTufts,
      maxCells: tier.maxCells,
      resolution: tier.resolution,
      moisture: cfg.moisture,
      growth: cfg.growth,
      cushion: cfg.cushion,
      tone: cfg.tone,
      seed: cfg.seed,
      time,
      updates,
      tufts: grown.count,
      cells: grown.cells.length,
      meanRadius: grown.meanRadius,
      meanHeight: grown.meanHeight,
      peakHeight: grown.peakHeight,
      covered: grown.covered,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveMossTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = mossSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createMossRig.update: dt');
    const states = optionsOf(state, 'createMossRig.update');
    if (states.tier !== undefined) {
      tier = resolveMossTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = mossSettings(
        optionsOf(states.settings, 'createMossRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createMossRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createMossRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createMossRig.update: time');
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
    const extra = optionsOf(overrides, 'createMossRig.snippet');
    return mossSnippet({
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
    colony,
    cushionField,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxTufts() { return tier.maxTufts; },
    get maxCells() { return tier.maxCells; },
    get resolution() { return tier.resolution; },
    get moisture() { return cfg.moisture; },
    get growth() { return cfg.growth; },
    get cushion() { return cfg.cushion; },
    get tone() { return cfg.tone; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const MOSS_GLSL_SHA256 = '720c51e9d3a98e45d4ba10a4d1ffb1e69ab011fdf5c69c7e783cce95777f4dbc';

export const MOSS_GLSL = String.raw`// Proscenium moss helper - MIT License
// Seeded spore sites, humid cushion growth and a shadow-to-tip moss ramp.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uMoisture;
uniform float uGrowth;
uniform float uCushion;
uniform float uTone;
uniform float uReducedMotion;
varying vec2 vUv;
float mossHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float tufts = max(float(MOSS_MAX_TUFTS), 1.0);
  float cells = max(float(MOSS_MAX_CELLS), 1.0);
  float moisture = clamp(uMoisture, 0.0, 1.0);
  float growth = clamp(uGrowth, 0.0, 1.0);
  float cushion = clamp(uCushion, 0.0, 1.0);
  float tone = clamp(uTone, 0.0, 1.0);
  vec2 p = vUv * 2.0 - 1.0;
  float nearest = 8.0;
  float cell = 0.0;
  for (float i = 0.0; i < 32.0; i += 1.0) {
    if (i >= tufts) break;
    vec2 site = vec2(mossHash(i * 7.0 + 1.0), mossHash(i * 7.0 + 2.0)) * 2.0 - 1.0;
    float d = length(p - site);
    if (d < nearest) {
      nearest = d;
      cell = i;
    }
  }
  float radius = 0.08 + mossHash(cell * 7.0 + 3.0) * 0.22;
  float baseHeight = 0.2 + mossHash(cell * 7.0 + 4.0) * 0.8;
  float shade = mossHash(cell * 7.0 + 5.0);
  float phase = mossHash(cell * 7.0 + 6.0) * 6.2831853;
  float speed = 0.6 + mossHash(cell * 7.0 + 7.0) * 0.8;
  float pulse = 0.6 + 0.4 * sin(time * speed + phase);
  float vigor = 0.35 + 0.65 * growth;
  float damp = 0.55 + 0.45 * moisture;
  float canopy = 0.6 + 0.4 * cushion;
  float height = clamp(baseHeight * vigor * damp * canopy * pulse, 0.0, 1.0);
  float coverage = clamp((0.35 + 0.65 * growth) * (0.4 + 0.6 * moisture) * (0.7 + 0.3 * pulse), 0.0, 1.0);
  float toneValue = clamp((0.2 + 0.8 * shade) * (0.5 + 0.5 * tone), 0.0, 1.0);
  vec3 shadow = vec3(0.04, 0.07, 0.03);
  vec3 dampMoss = vec3(0.16, 0.30, 0.10);
  vec3 moss = vec3(0.42, 0.55, 0.16);
  vec3 tip = vec3(0.72, 0.78, 0.34);
  vec3 color = mix(shadow, dampMoss, smoothstep(0.0, 0.4, toneValue));
  color = mix(color, moss, smoothstep(0.4, 0.75, toneValue));
  color = mix(color, tip, smoothstep(0.75, 1.0, toneValue) * tone);
  float cushionMask = 1.0 - smoothstep(radius * 0.7, radius, nearest);
  float cellNorm = clamp(tufts / cells, 0.0, 1.0);
  color *= 0.92 + 0.08 * cushionMask * height * cellNorm;
  color *= 0.94 + 0.06 * coverage;
  float resolution = max(float(MOSS_RESOLUTION), 1.0);
  float grain = mossHash(floor(vUv.x * resolution) + cell) * 0.03;
  float alpha = clamp(0.85 + 0.15 * coverage, 0.0, 1.0);
  gl_FragColor = vec4(color + grain, alpha);
}`;

/**
 * Moss snippet descriptor: tier defines MOSS_MAX_TUFTS, MOSS_MAX_CELLS and
 * MOSS_RESOLUTION plus the effective settings defines MOSS_MOISTURE,
 * MOSS_GROWTH, MOSS_CUSHION, MOSS_TONE and MOSS_SEED, matching uniforms and a
 * pinned MIT shader hash.
 */
export function mossSnippet(options = {}) {
  const opts = optionsOf(options, 'mossSnippet');
  const tier = resolveMossTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'mossSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'mossSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'mossSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uMoisture: { value: cfg.moisture },
    uGrowth: { value: cfg.growth },
    uCushion: { value: cfg.cushion },
    uTone: { value: cfg.tone },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'moss',
    fragment: MOSS_GLSL,
    uniforms,
    defines: {
      MOSS_MAX_TUFTS: tier.maxTufts,
      MOSS_MAX_CELLS: tier.maxCells,
      MOSS_RESOLUTION: tier.resolution,
      MOSS_MOISTURE: cfg.moisture,
      MOSS_GROWTH: cfg.growth,
      MOSS_CUSHION: cfg.cushion,
      MOSS_TONE: cfg.tone,
      MOSS_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxTufts: tier.maxTufts,
    maxCells: tier.maxCells,
    resolution: tier.resolution,
    moisture: cfg.moisture,
    growth: cfg.growth,
    cushion: cfg.cushion,
    tone: cfg.tone,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: MOSS_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('mossSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'mossSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'mossSnippet.update: seed');
      }
      if (values.moisture !== undefined) {
        uniforms.uMoisture.value = clamp(
          number(values.moisture, 'mossSnippet.update: moisture'),
          0,
          1,
        );
      }
      if (values.growth !== undefined) {
        uniforms.uGrowth.value = clamp(number(values.growth, 'mossSnippet.update: growth'), 0, 1);
      }
      if (values.cushion !== undefined) {
        uniforms.uCushion.value = clamp(
          number(values.cushion, 'mossSnippet.update: cushion'),
          0,
          1,
        );
      }
      if (values.tone !== undefined) {
        uniforms.uTone.value = clamp(number(values.tone, 'mossSnippet.update: tone'), 0, 1);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'mossSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'mossSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
