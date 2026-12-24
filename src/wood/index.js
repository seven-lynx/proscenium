// Opt-in wood module: tier ring, pore and resolution budgets; validated and
// clamped ring, knot, pore, sheen and seed descriptors; seeded growth-ring
// fields capped by the tier ring budget; knot-warped pore samples capped by the
// tier pore budget; a sapwood-to-heartwood colour ramp; a wood rig with
// reduced-motion static grain, visibility freeze, tier and settings switching,
// reset and snapshot; and a hash-pinned MIT wood GLSL snippet. Plain data only:
// no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const TIERS = {
  high: { maxRings: 24, maxPores: 96, resolution: 1024 },
  medium: { maxRings: 16, maxPores: 64, resolution: 512 },
  low: { maxRings: 8, maxPores: 32, resolution: 256 },
};

const WOOD = [
  { at: 0, r: 0.86, g: 0.72, b: 0.52, a: 0.9 },
  { at: 0.4, r: 0.62, g: 0.45, b: 0.29, a: 0.94 },
  { at: 0.75, r: 0.36, g: 0.24, b: 0.16, a: 0.98 },
  { at: 1, r: 0.16, g: 0.1, b: 0.07, a: 1 },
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
  return woodSettings(raw);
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

/** Resolve tier budgets for the wood module; unknown tiers fall back to high. */
export function resolveWoodTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxRings, maxPores, resolution } = TIERS[quality];
  return {
    quality,
    maxRings,
    maxPores,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped wood descriptor: ring density, knot warp, pore
 * density, sheen and integer seed.
 */
export function woodSettings(options = {}) {
  const opts = optionsOf(options, 'woodSettings');
  return {
    ring: bounded(opts.ring, 0.5, 0, 1, 'woodSettings: ring'),
    knot: bounded(opts.knot, 0.4, 0, 1, 'woodSettings: knot'),
    pore: bounded(opts.pore, 0.5, 0, 1, 'woodSettings: pore'),
    sheen: bounded(opts.sheen, 0.45, 0, 1, 'woodSettings: sheen'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'woodSettings: seed'),
  };
}

/**
 * Seeded growth-ring field in a unit circle. Returns count capped at the tier
 * ring budget, each ring carrying seeded radius, width, warp, tone, phase and
 * speed.
 */
export function growthRings(options = {}) {
  const opts = optionsOf(options, 'growthRings');
  const tier = resolveWoodTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'growthRings');
  const time = opts.time === undefined ? 0 : number(opts.time, 'growthRings: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxRings, 12)
    : nonNegative(opts.count, 'growthRings: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxRings);
  const capped = requested > tier.maxRings;
  const rings = [];
  let radiusSum = 0;
  let widthSum = 0;
  let warpSum = 0;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 7;
    const radius = 0.2 + hash01(cfg.seed, offset) * 0.7;
    const width = clamp(
      (0.02 + hash01(cfg.seed, offset + 1) * 0.06) * (0.5 + 0.5 * cfg.ring),
      0.01,
      0.1,
    );
    const warp = clamp(
      (0.15 + hash01(cfg.seed, offset + 2) * 0.85) * (0.5 + 0.5 * cfg.knot),
      0,
      1,
    );
    const tone = clamp(0.25 + hash01(cfg.seed, offset + 3) * 0.75, 0, 1);
    const phase = hash01(cfg.seed, offset + 4) * Math.PI * 2;
    const speed = 0.5 + hash01(cfg.seed, offset + 5);
    radiusSum += radius;
    widthSum += width;
    warpSum += warp;
    rings.push({
      index,
      radius,
      width,
      warp,
      tone,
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
    maxRings: tier.maxRings,
    maxPores: tier.maxPores,
    resolution: tier.resolution,
    meanRadius: count === 0 ? 0 : radiusSum / count,
    meanWidth: count === 0 ? 0 : widthSum / count,
    meanWarp: count === 0 ? 0 : warpSum / count,
    rings,
  };
}

/**
 * Knot-warped pore samples along the seeded growth rings: each ring yields two
 * pore samples whose angle, distance, radius, depth and warp follow the
 * settings, capped by the tier pore budget.
 */
export function knotPores(options = {}) {
  const opts = optionsOf(options, 'knotPores');
  const field = growthRings(opts);
  const tier = resolveWoodTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'knotPores');
  const time = opts.time === undefined ? 0 : number(opts.time, 'knotPores: time');
  const pores = [];
  let poreRadiusSum = 0;
  let depthSum = 0;
  for (const ring of field.rings) {
    for (let slot = 0; slot < 2; slot += 1) {
      if (pores.length >= tier.maxPores) break;
      const offset = 1000 + ring.index * 7 + slot * 3;
      const t = clamp(
        (slot === 0 ? 0.3 : 0.7) + (hash01(cfg.seed, offset) - 0.5) * 0.2,
        0.05,
        0.95,
      );
      const angle = hash01(cfg.seed, offset + 1) * Math.PI * 2;
      const distance = clamp(ring.radius * (0.35 + 0.55 * t), 0, 1);
      const poreRadius = clamp(
        (0.01 + hash01(cfg.seed, offset + 2) * 0.035) * (0.5 + 0.5 * cfg.pore),
        0.005,
        0.05,
      );
      const lift = clamp(
        0.5 + 0.5 * Math.sin(time * ring.speed + ring.phase + slot * 1.1),
        0,
        1,
      );
      const depth = clamp(
        hash01(cfg.seed, offset + 3) * (0.5 + 0.5 * cfg.knot) * (0.6 + 0.4 * lift),
        0,
        1,
      );
      poreRadiusSum += poreRadius;
      depthSum += depth;
      pores.push({
        index: ring.index * 2 + slot,
        ring: ring.index,
        slot,
        t,
        angle,
        distance,
        radius: poreRadius,
        depth,
        warp: ring.warp,
      });
    }
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    ring: cfg.ring,
    knot: cfg.knot,
    pore: cfg.pore,
    sheen: cfg.sheen,
    requested: field.requested,
    count: field.count,
    capped: field.capped,
    maxRings: tier.maxRings,
    maxPores: tier.maxPores,
    resolution: tier.resolution,
    meanRadius: field.meanRadius,
    meanWidth: field.meanWidth,
    meanWarp: field.meanWarp,
    meanPoreRadius: pores.length === 0 ? 0 : poreRadiusSum / pores.length,
    meanDepth: pores.length === 0 ? 0 : depthSum / pores.length,
    pores,
  };
}

/**
 * Wood colour ramp: interpolates between sapwood, growth, heartwood and char
 * stops for a value clamped to [0, 1].
 */
export function woodRamp(valueInput) {
  const value = clamp(number(valueInput, 'woodRamp: value'), 0, 1);
  let index = WOOD.length - 2;
  for (let i = 0; i < WOOD.length - 1; i += 1) {
    if (value <= WOOD[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = WOOD[index];
  const high = WOOD[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (value - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = value <= 0
    ? 'sapwood'
    : value <= 0.4
      ? 'growth'
      : value <= 0.75
        ? 'heartwood'
        : 'char';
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
 * Wood rig: derives the seeded growth rings and knot pores at the current
 * time, holds a static grain under reduced motion, freezes while hidden,
 * switches tier and settings, and exposes reset, rings, pores, snapshot and
 * snippet.
 */
export function createWoodRig(options = {}) {
  const opts = optionsOf(options, 'createWoodRig');
  let tier = resolveWoodTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createWoodRig: settings',
  );
  cfg = woodSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createWoodRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createWoodRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createWoodRig: time');
  let updates = 0;

  function rings() {
    return growthRings({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxRings, 12),
      time,
    });
  }

  function poreField(overrides = {}) {
    const extra = optionsOf(overrides, 'createWoodRig.poreField');
    return knotPores({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxRings, 12) : extra.count,
    });
  }

  function snapshot() {
    const grown = poreField();
    return {
      tier: tier.quality,
      maxRings: tier.maxRings,
      maxPores: tier.maxPores,
      resolution: tier.resolution,
      ring: cfg.ring,
      knot: cfg.knot,
      pore: cfg.pore,
      sheen: cfg.sheen,
      seed: cfg.seed,
      time,
      updates,
      rings: grown.count,
      pores: grown.pores.length,
      meanRadius: grown.meanRadius,
      meanWidth: grown.meanWidth,
      meanWarp: grown.meanWarp,
      meanPoreRadius: grown.meanPoreRadius,
      meanDepth: grown.meanDepth,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveWoodTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = woodSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createWoodRig.update: dt');
    const states = optionsOf(state, 'createWoodRig.update');
    if (states.tier !== undefined) {
      tier = resolveWoodTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = woodSettings(
        optionsOf(states.settings, 'createWoodRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createWoodRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createWoodRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createWoodRig.update: time');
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
    const extra = optionsOf(overrides, 'createWoodRig.snippet');
    return woodSnippet({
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
    rings,
    poreField,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxRings() { return tier.maxRings; },
    get maxPores() { return tier.maxPores; },
    get resolution() { return tier.resolution; },
    get ring() { return cfg.ring; },
    get knot() { return cfg.knot; },
    get pore() { return cfg.pore; },
    get sheen() { return cfg.sheen; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const WOOD_GLSL_SHA256 = 'c1df9af260f8ef1f66c8530e3baa846e343b255a1b37c6516542a6dc703f4904';

export const WOOD_GLSL = String.raw`// Proscenium wood helper - MIT License
// Seeded growth-ring field, knot-warped pores and a sapwood-to-heartwood ramp.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uRing;
uniform float uKnot;
uniform float uPore;
uniform float uSheen;
uniform float uReducedMotion;
varying vec2 vUv;
float woodHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float ringCap = max(float(WOOD_MAX_RINGS), 1.0);
  float poreCap = max(float(WOOD_MAX_PORES), 1.0);
  float ringCfg = clamp(uRing, 0.0, 1.0);
  float knotCfg = clamp(uKnot, 0.0, 1.0);
  float poreCfg = clamp(uPore, 0.0, 1.0);
  float sheenCfg = clamp(uSheen, 0.0, 1.0);
  vec2 p = vUv * 2.0 - 1.0;
  p.x *= 1.0 + dot(p, p) * 0.04;
  float r = length(p);
  float theta = atan(p.y, p.x);
  if (theta < 0.0) theta += 6.2831853;
  float nearest = 8.0;
  float ringIndex = 0.0;
  for (float i = 0.0; i < 24.0; i += 1.0) {
    if (i >= ringCap) break;
    float radius = 0.2 + woodHash(i * 7.0 + 1.0) * 0.7;
    float width = clamp((0.02 + woodHash(i * 7.0 + 2.0) * 0.06) * (0.5 + 0.5 * ringCfg), 0.01, 0.1);
    float warp = clamp((0.15 + woodHash(i * 7.0 + 3.0) * 0.85) * (0.5 + 0.5 * knotCfg), 0.0, 1.0);
    float wobble = sin(theta * 3.0 + woodHash(i * 7.0 + 4.0) * 6.2831853 + time * 0.05) * warp * 0.08;
    float d = abs(r - (radius + wobble));
    if (d < width && d < nearest) {
      nearest = d;
      ringIndex = i;
    }
  }
  float radius = 0.2 + woodHash(ringIndex * 7.0 + 1.0) * 0.7;
  float width = clamp((0.02 + woodHash(ringIndex * 7.0 + 2.0) * 0.06) * (0.5 + 0.5 * ringCfg), 0.01, 0.1);
  float warp = clamp((0.15 + woodHash(ringIndex * 7.0 + 3.0) * 0.85) * (0.5 + 0.5 * knotCfg), 0.0, 1.0);
  float tone = clamp(0.25 + woodHash(ringIndex * 7.0 + 5.0) * 0.75, 0.0, 1.0);
  float grain = 1.0 - smoothstep(width * 0.6, width * 1.4, nearest);
  float pore = 0.0;
  float poreDepth = 0.0;
  for (float slot = 0.0; slot < 2.0; slot += 1.0) {
    if (ringIndex * 2.0 + slot >= poreCap) break;
    float offset = 1000.0 + ringIndex * 7.0 + slot * 3.0;
    float t = clamp((slot < 0.5 ? 0.3 : 0.7) + (woodHash(offset) - 0.5) * 0.2, 0.05, 0.95);
    float angle = woodHash(offset + 1.0) * 6.2831853;
    float distance = radius * (0.35 + 0.55 * t);
    vec2 poreCenter = vec2(cos(angle), sin(angle)) * distance;
    float poreRadius = clamp((0.01 + woodHash(offset + 2.0) * 0.035) * (0.5 + 0.5 * poreCfg), 0.005, 0.05);
    float mask = 1.0 - smoothstep(poreRadius * 0.5, poreRadius, length(p - poreCenter));
    float depth = clamp(woodHash(offset + 3.0) * (0.5 + 0.5 * knotCfg), 0.0, 1.0);
    pore = max(pore, mask);
    poreDepth = max(poreDepth, mask * depth);
  }
  float sheen = clamp(width * 8.0 * (0.5 + 0.5 * sheenCfg) + (1.0 - tone) * 0.1 * sheenCfg, 0.0, 1.0);
  vec3 sapwood = vec3(0.86, 0.72, 0.52);
  vec3 growth = vec3(0.62, 0.45, 0.29);
  vec3 heartwood = vec3(0.36, 0.24, 0.16);
  vec3 charcolor = vec3(0.16, 0.10, 0.07);
  vec3 color = sapwood;
  color = mix(color, growth, smoothstep(0.0, 0.4, grain * tone));
  color = mix(color, heartwood, smoothstep(0.4, 0.75, grain * warp));
  color = mix(color, charcolor, smoothstep(0.75, 1.0, poreDepth));
  color += vec3(1.0, 0.92, 0.78) * grain * sheen * 0.18;
  float resolution = max(float(WOOD_RESOLUTION), 1.0);
  float fleck = woodHash(floor(vUv.x * resolution) + ringIndex) * 0.02;
  float alpha = clamp(0.9 + 0.08 * grain - 0.12 * pore, 0.0, 1.0);
  gl_FragColor = vec4(color + fleck, alpha);
}`;

/**
 * Wood snippet descriptor: tier defines WOOD_MAX_RINGS, WOOD_MAX_PORES and
 * WOOD_RESOLUTION plus the effective settings defines WOOD_RING, WOOD_KNOT,
 * WOOD_PORE, WOOD_SHEEN and WOOD_SEED, matching uniforms and a pinned MIT
 * shader hash.
 */
export function woodSnippet(options = {}) {
  const opts = optionsOf(options, 'woodSnippet');
  const tier = resolveWoodTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'woodSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'woodSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'woodSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uRing: { value: cfg.ring },
    uKnot: { value: cfg.knot },
    uPore: { value: cfg.pore },
    uSheen: { value: cfg.sheen },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'wood',
    fragment: WOOD_GLSL,
    uniforms,
    defines: {
      WOOD_MAX_RINGS: tier.maxRings,
      WOOD_MAX_PORES: tier.maxPores,
      WOOD_RESOLUTION: tier.resolution,
      WOOD_RING: cfg.ring,
      WOOD_KNOT: cfg.knot,
      WOOD_PORE: cfg.pore,
      WOOD_SHEEN: cfg.sheen,
      WOOD_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxRings: tier.maxRings,
    maxPores: tier.maxPores,
    resolution: tier.resolution,
    ring: cfg.ring,
    knot: cfg.knot,
    pore: cfg.pore,
    sheen: cfg.sheen,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: WOOD_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('woodSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'woodSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'woodSnippet.update: seed');
      }
      if (values.ring !== undefined) {
        uniforms.uRing.value = clamp(number(values.ring, 'woodSnippet.update: ring'), 0, 1);
      }
      if (values.knot !== undefined) {
        uniforms.uKnot.value = clamp(number(values.knot, 'woodSnippet.update: knot'), 0, 1);
      }
      if (values.pore !== undefined) {
        uniforms.uPore.value = clamp(number(values.pore, 'woodSnippet.update: pore'), 0, 1);
      }
      if (values.sheen !== undefined) {
        uniforms.uSheen.value = clamp(number(values.sheen, 'woodSnippet.update: sheen'), 0, 1);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'woodSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'woodSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
