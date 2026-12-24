// Opt-in origami module: tier fold, facet and resolution budgets; validated
// and clamped crease, fold, thickness, sheen and seed descriptors; seeded
// crease lines capped by the tier fold budget; fold poses with mountain and
// valley angles and lifted facets; a washi-paper shadow-to-gloss sheen ramp;
// an origami rig with reduced-motion static folded form, visibility freeze,
// tier and settings switching, reset and snapshot; and a hash-pinned MIT
// origami GLSL snippet.
// Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const HALF_PI = Math.PI / 2;

const TIERS = {
  high: { maxFolds: 24, maxFacets: 64, resolution: 1024 },
  medium: { maxFolds: 16, maxFacets: 32, resolution: 512 },
  low: { maxFolds: 8, maxFacets: 16, resolution: 256 },
};

const SHEEN = [
  { at: 0, r: 0.12, g: 0.1, b: 0.09, a: 0.85 },
  { at: 0.4, r: 0.86, g: 0.8, b: 0.68, a: 0.95 },
  { at: 0.75, r: 0.95, g: 0.9, b: 0.78, a: 1 },
  { at: 1, r: 1, g: 0.98, b: 0.93, a: 1 },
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
  return origamiSettings(raw);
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

/** Resolve tier budgets for the origami module; unknown tiers fall back to high. */
export function resolveOrigamiTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxFolds, maxFacets, resolution } = TIERS[quality];
  return {
    quality,
    maxFolds,
    maxFacets,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped origami descriptor: crease strength, fold amount,
 * paper thickness, sheen and integer seed.
 */
export function origamiSettings(options = {}) {
  const opts = optionsOf(options, 'origamiSettings');
  return {
    crease: bounded(opts.crease, 1, 0, 2, 'origamiSettings: crease'),
    fold: bounded(opts.fold, 0.5, 0, 1, 'origamiSettings: fold'),
    thickness: bounded(opts.thickness, 0.25, 0, 1, 'origamiSettings: thickness'),
    sheen: bounded(opts.sheen, 0.4, 0, 1, 'origamiSettings: sheen'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'origamiSettings: seed'),
  };
}

/**
 * Seeded crease lines in a unit square. Returns count capped at the tier fold
 * budget, each line carrying seeded position, orientation, length, mountain or
 * valley sign, weight, phase and speed.
 */
export function creasePattern(options = {}) {
  const opts = optionsOf(options, 'creasePattern');
  const tier = resolveOrigamiTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'creasePattern');
  const time = opts.time === undefined ? 0 : number(opts.time, 'creasePattern: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxFolds, 12)
    : nonNegative(opts.count, 'creasePattern: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxFolds);
  const capped = requested > tier.maxFolds;
  const folds = [];
  let weightSum = 0;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 7;
    const x = hash01(cfg.seed, offset) * 2 - 1;
    const y = hash01(cfg.seed, offset + 1) * 2 - 1;
    const angle = hash01(cfg.seed, offset + 2) * Math.PI;
    const length = 0.4 + hash01(cfg.seed, offset + 3);
    const sign = hash01(cfg.seed, offset + 4) < 0.5 ? 1 : -1;
    const weight = 0.2 + hash01(cfg.seed, offset + 5) * 0.8;
    const phase = hash01(cfg.seed, offset + 6) * Math.PI * 2;
    const speed = 0.8 + hash01(cfg.seed, offset + 5) * 0.8;
    weightSum += weight;
    folds.push({
      index,
      x,
      y,
      angle,
      length,
      sign,
      weight,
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
    maxFolds: tier.maxFolds,
    maxFacets: tier.maxFacets,
    resolution: tier.resolution,
    meanWeight: count === 0 ? 0 : weightSum / count,
    folds,
  };
}

/**
 * Fold pose over the seeded crease pattern: each crease swings between valley
 * and mountain by its fold angle, its lifted facet pair is capped by the tier
 * facet budget and angles stay inside [-pi/2, pi/2].
 */
export function foldPose(options = {}) {
  const opts = optionsOf(options, 'foldPose');
  const tier = resolveOrigamiTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'foldPose');
  const time = opts.time === undefined ? 0 : number(opts.time, 'foldPose: time');
  const patternOptions = { tier: tier.quality, settings: cfg, time };
  if (opts.count !== undefined) {
    patternOptions.count = nonNegative(opts.count, 'foldPose: count');
  }
  const pattern = creasePattern(patternOptions);
  const amplitude = 0.15 + 0.85 * cfg.fold;
  const creaseScale = 0.5 + 0.5 * cfg.crease;
  const facets = [];
  let angleSum = 0;
  let peakFold = 0;
  let opened = 0;
  for (const fold of pattern.folds) {
    const swing = 0.55 + 0.45 * Math.sin(time * fold.speed + fold.phase);
    const raw = fold.sign * amplitude * creaseScale * swing * fold.weight;
    const angle = clamp(raw, -HALF_PI, HALF_PI);
    const magnitude = Math.abs(angle);
    const lift = clamp(cfg.thickness * (0.4 + 0.6 * magnitude / HALF_PI), 0, 1);
    angleSum += magnitude;
    peakFold = Math.max(peakFold, magnitude);
    if (magnitude > 0.45) opened += 1;
    for (let side = 0; side < 2; side += 1) {
      if (facets.length >= tier.maxFacets) break;
      facets.push({
        index: fold.index * 2 + side,
        fold: fold.index,
        side,
        sign: fold.sign,
        angle,
        lift,
      });
    }
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    crease: cfg.crease,
    fold: cfg.fold,
    thickness: cfg.thickness,
    sheen: cfg.sheen,
    requested: pattern.requested,
    count: pattern.count,
    capped: pattern.capped,
    maxFolds: tier.maxFolds,
    maxFacets: tier.maxFacets,
    resolution: tier.resolution,
    meanFold: pattern.count === 0 ? 0 : angleSum / pattern.count,
    peakFold,
    opened,
    facets,
  };
}

/**
 * Washi-paper sheen ramp: interpolates between shadow, washi, fold and gloss
 * stops for a sheen value clamped to [0, 1].
 */
export function paperSheen(valueInput) {
  const value = clamp(number(valueInput, 'paperSheen: value'), 0, 1);
  let index = SHEEN.length - 2;
  for (let i = 0; i < SHEEN.length - 1; i += 1) {
    if (value <= SHEEN[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = SHEEN[index];
  const high = SHEEN[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (value - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = value <= 0
    ? 'shadow'
    : value <= 0.4
      ? 'washi'
      : value <= 0.75
        ? 'fold'
        : 'gloss';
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
 * Origami rig: derives the seeded crease pattern and fold pose at the current
 * time, holds a static folded form under reduced motion, freezes while hidden,
 * switches tier and settings, and exposes reset, pattern, pose, snapshot and
 * snippet.
 */
export function createOrigamiRig(options = {}) {
  const opts = optionsOf(options, 'createOrigamiRig');
  let tier = resolveOrigamiTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createOrigamiRig: settings',
  );
  cfg = origamiSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createOrigamiRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createOrigamiRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createOrigamiRig: time');
  let updates = 0;

  function pattern() {
    return creasePattern({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxFolds, 12),
      time,
    });
  }

  function pose(overrides = {}) {
    const extra = optionsOf(overrides, 'createOrigamiRig.pose');
    return foldPose({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxFolds, 12) : extra.count,
    });
  }

  function snapshot() {
    const folded = pose();
    return {
      tier: tier.quality,
      maxFolds: tier.maxFolds,
      maxFacets: tier.maxFacets,
      resolution: tier.resolution,
      crease: cfg.crease,
      fold: cfg.fold,
      thickness: cfg.thickness,
      sheen: cfg.sheen,
      seed: cfg.seed,
      time,
      updates,
      folds: folded.count,
      facets: folded.facets.length,
      meanFold: folded.meanFold,
      peakFold: folded.peakFold,
      opened: folded.opened,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveOrigamiTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = origamiSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createOrigamiRig.update: dt');
    const states = optionsOf(state, 'createOrigamiRig.update');
    if (states.tier !== undefined) {
      tier = resolveOrigamiTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = origamiSettings(
        optionsOf(states.settings, 'createOrigamiRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createOrigamiRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createOrigamiRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createOrigamiRig.update: time');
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
    const extra = optionsOf(overrides, 'createOrigamiRig.snippet');
    return origamiSnippet({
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
    pattern,
    pose,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxFolds() { return tier.maxFolds; },
    get maxFacets() { return tier.maxFacets; },
    get resolution() { return tier.resolution; },
    get crease() { return cfg.crease; },
    get fold() { return cfg.fold; },
    get thickness() { return cfg.thickness; },
    get sheen() { return cfg.sheen; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const ORIGAMI_GLSL_SHA256 = '5064c5da82176eb697959af4bd1be4429819318d0dcee7dcdf7db8a6787a3e82';

export const ORIGAMI_GLSL = String.raw`// Proscenium origami helper - MIT License
// Seeded crease lines, mountain and valley fold angles and a washi-paper sheen ramp.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uCrease;
uniform float uFold;
uniform float uThickness;
uniform float uSheen;
uniform float uReducedMotion;
varying vec2 vUv;
float origamiHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float folds = max(float(ORIGAMI_MAX_FOLDS), 1.0);
  float facets = max(float(ORIGAMI_MAX_FACETS), 1.0);
  float crease = clamp(uCrease, 0.0, 2.0);
  float fold = clamp(uFold, 0.0, 1.0);
  float thickness = clamp(uThickness, 0.0, 1.0);
  float sheen = clamp(uSheen, 0.0, 1.0);
  vec2 p = vUv * 2.0 - 1.0;
  float nearest = 8.0;
  float cell = 0.0;
  for (float i = 0.0; i < 24.0; i += 1.0) {
    if (i >= folds) break;
    vec2 site = vec2(origamiHash(i * 7.0 + 1.0), origamiHash(i * 7.0 + 2.0)) * 2.0 - 1.0;
    float d = length(p - site);
    if (d < nearest) {
      nearest = d;
      cell = i;
    }
  }
  float angle = origamiHash(cell * 7.0 + 3.0) * 6.2831853;
  float lengthScale = 0.4 + origamiHash(cell * 7.0 + 4.0);
  float sign = origamiHash(cell * 7.0 + 5.0) < 0.5 ? 1.0 : -1.0;
  float weight = 0.2 + origamiHash(cell * 7.0 + 6.0) * 0.8;
  float phase = origamiHash(cell * 7.0 + 2.0) * 6.2831853;
  float speed = 0.8 + origamiHash(cell * 7.0 + 6.0) * 0.8;
  float swing = 0.55 + 0.45 * sin(time * speed + phase);
  float raw = sign * (0.15 + 0.85 * fold) * (0.5 + 0.5 * crease) * swing * weight;
  float foldAngle = clamp(raw, -1.5707963, 1.5707963);
  float magnitude = abs(foldAngle);
  vec2 dir = vec2(cos(angle), sin(angle));
  float along = length(p - site) / max(lengthScale, 0.001);
  float ridge = smoothstep(0.02, 0.12, abs(dot(p - site, dir))) * (1.0 - smoothstep(0.7, 1.0, along));
  float lift = clamp(thickness * (0.4 + 0.6 * magnitude / 1.5707963), 0.0, 1.0);
  float foldNorm = clamp(folds / facets, 0.0, 1.0);
  float strip = smoothstep(0.0, 0.35, magnitude) * (1.0 - ridge);
  vec3 shadow = vec3(0.12, 0.10, 0.09);
  vec3 washi = vec3(0.86, 0.80, 0.68);
  vec3 foldTint = vec3(0.95, 0.90, 0.78);
  vec3 gloss = vec3(1.0, 0.98, 0.93);
  vec3 color = mix(shadow, washi, smoothstep(0.0, 0.4, magnitude));
  color = mix(color, foldTint, smoothstep(0.4, 0.75, magnitude));
  color = mix(color, gloss, smoothstep(0.75, 1.0, magnitude) * sheen);
  color = mix(color, shadow, strip * (1.0 - lift) * 0.35);
  color *= 0.96 + 0.04 * foldNorm;
  float resolution = max(float(ORIGAMI_RESOLUTION), 1.0);
  float grain = origamiHash(floor(vUv.x * resolution) + cell) * 0.02;
  float alpha = clamp(0.85 + 0.15 * magnitude, 0.0, 1.0);
  gl_FragColor = vec4(color + grain, alpha);
}`;

/**
 * Origami snippet descriptor: tier defines ORIGAMI_MAX_FOLDS,
 * ORIGAMI_MAX_FACETS and ORIGAMI_RESOLUTION plus the effective settings
 * defines ORIGAMI_CREASE, ORIGAMI_FOLD, ORIGAMI_THICKNESS, ORIGAMI_SHEEN and
 * ORIGAMI_SEED, matching uniforms and a pinned MIT shader hash.
 */
export function origamiSnippet(options = {}) {
  const opts = optionsOf(options, 'origamiSnippet');
  const tier = resolveOrigamiTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'origamiSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'origamiSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'origamiSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uCrease: { value: cfg.crease },
    uFold: { value: cfg.fold },
    uThickness: { value: cfg.thickness },
    uSheen: { value: cfg.sheen },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'origami',
    fragment: ORIGAMI_GLSL,
    uniforms,
    defines: {
      ORIGAMI_MAX_FOLDS: tier.maxFolds,
      ORIGAMI_MAX_FACETS: tier.maxFacets,
      ORIGAMI_RESOLUTION: tier.resolution,
      ORIGAMI_CREASE: cfg.crease,
      ORIGAMI_FOLD: cfg.fold,
      ORIGAMI_THICKNESS: cfg.thickness,
      ORIGAMI_SHEEN: cfg.sheen,
      ORIGAMI_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxFolds: tier.maxFolds,
    maxFacets: tier.maxFacets,
    resolution: tier.resolution,
    crease: cfg.crease,
    fold: cfg.fold,
    thickness: cfg.thickness,
    sheen: cfg.sheen,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: ORIGAMI_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('origamiSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'origamiSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'origamiSnippet.update: seed');
      }
      if (values.crease !== undefined) {
        uniforms.uCrease.value = clamp(number(values.crease, 'origamiSnippet.update: crease'), 0, 2);
      }
      if (values.fold !== undefined) {
        uniforms.uFold.value = clamp(number(values.fold, 'origamiSnippet.update: fold'), 0, 1);
      }
      if (values.thickness !== undefined) {
        uniforms.uThickness.value = clamp(
          number(values.thickness, 'origamiSnippet.update: thickness'),
          0,
          1,
        );
      }
      if (values.sheen !== undefined) {
        uniforms.uSheen.value = clamp(number(values.sheen, 'origamiSnippet.update: sheen'), 0, 1);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'origamiSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'origamiSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
