// Opt-in gossamer module: tier strand, bead and resolution budgets; validated
// and clamped sag, tension, dew, sheen and seed descriptors; seeded radial and
// spiral web strands capped by the tier strand budget; sagging dew beads with
// glint and refraction capped by the tier bead budget; a shadow-to-glint silk
// colour ramp; a gossamer rig with reduced-motion static web, visibility
// freeze, tier and settings switching, reset and snapshot; and a hash-pinned
// MIT gossamer GLSL snippet. Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const TIERS = {
  high: { maxStrands: 24, maxBeads: 48, resolution: 1024 },
  medium: { maxStrands: 16, maxBeads: 32, resolution: 512 },
  low: { maxStrands: 8, maxBeads: 16, resolution: 256 },
};

const GOSSAMER = [
  { at: 0, r: 0.08, g: 0.09, b: 0.12, a: 0.7 },
  { at: 0.4, r: 0.38, g: 0.42, b: 0.48, a: 0.85 },
  { at: 0.75, r: 0.74, g: 0.82, b: 0.9, a: 0.95 },
  { at: 1, r: 0.98, g: 0.99, b: 1, a: 1 },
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
  return gossamerSettings(raw);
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

/** Resolve tier budgets for the gossamer module; unknown tiers fall back to high. */
export function resolveGossamerTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxStrands, maxBeads, resolution } = TIERS[quality];
  return {
    quality,
    maxStrands,
    maxBeads,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped gossamer descriptor: sag, tension, dew, sheen and
 * integer seed.
 */
export function gossamerSettings(options = {}) {
  const opts = optionsOf(options, 'gossamerSettings');
  return {
    sag: bounded(opts.sag, 0.45, 0, 1, 'gossamerSettings: sag'),
    tension: bounded(opts.tension, 0.6, 0, 1, 'gossamerSettings: tension'),
    dew: bounded(opts.dew, 0.5, 0, 1, 'gossamerSettings: dew'),
    sheen: bounded(opts.sheen, 0.5, 0, 1, 'gossamerSettings: sheen'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'gossamerSettings: seed'),
  };
}

/**
 * Seeded radial and spiral web strands in a unit circle. Returns count capped
 * at the tier strand budget, each strand carrying seeded angle, radius,
 * spiral turn, kind, sag, phase, speed and thickness.
 */
export function webStrands(options = {}) {
  const opts = optionsOf(options, 'webStrands');
  const tier = resolveGossamerTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'webStrands');
  const time = opts.time === undefined ? 0 : number(opts.time, 'webStrands: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxStrands, 12)
    : nonNegative(opts.count, 'webStrands: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxStrands);
  const capped = requested > tier.maxStrands;
  const strands = [];
  let radiusSum = 0;
  let sagSum = 0;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 7;
    const angle = hash01(cfg.seed, offset) * Math.PI * 2;
    const radius = 0.45 + hash01(cfg.seed, offset + 1) * 0.5;
    const spiral = hash01(cfg.seed, offset + 2);
    const kind = spiral < 0.5 ? 'radial' : 'spiral';
    const sag = clamp(
      (0.15 + hash01(cfg.seed, offset + 3) * 0.85) * (0.5 + 0.5 * cfg.sag),
      0,
      1,
    );
    const phase = hash01(cfg.seed, offset + 4) * Math.PI * 2;
    const speed = 0.5 + hash01(cfg.seed, offset + 5);
    const thickness = 0.04 + hash01(cfg.seed, offset + 6) * 0.08;
    radiusSum += radius;
    sagSum += sag;
    strands.push({
      index,
      angle,
      radius,
      spiral,
      kind,
      sag,
      phase,
      speed,
      thickness,
    });
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    requested,
    count,
    capped,
    maxStrands: tier.maxStrands,
    maxBeads: tier.maxBeads,
    resolution: tier.resolution,
    meanRadius: count === 0 ? 0 : radiusSum / count,
    meanSag: count === 0 ? 0 : sagSum / count,
    strands,
  };
}

/**
 * Sagging dew beads along the seeded web strands: each strand yields two bead
 * samples whose position, radius, glint, refraction and drop follow the
 * settings, capped by the tier bead budget.
 */
export function dewBeads(options = {}) {
  const opts = optionsOf(options, 'dewBeads');
  const tier = resolveGossamerTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'dewBeads');
  const time = opts.time === undefined ? 0 : number(opts.time, 'dewBeads: time');
  const strandOptions = { tier: tier.quality, settings: cfg, time };
  if (opts.count !== undefined) {
    strandOptions.count = nonNegative(opts.count, 'dewBeads: count');
  }
  const web = webStrands(strandOptions);
  const beads = [];
  let radiusSum = 0;
  let glints = 0;
  for (const strand of web.strands) {
    for (let slot = 0; slot < 2; slot += 1) {
      if (beads.length >= tier.maxBeads) break;
      const offset = 1000 + strand.index * 7 + slot * 3;
      const t = clamp(
        (slot === 0 ? 0.3 : 0.7) + (hash01(cfg.seed, offset) - 0.5) * 0.2,
        0.05,
        0.95,
      );
      const radius = clamp(
        (0.02 + hash01(cfg.seed, offset + 1) * 0.06) * (0.5 + 0.5 * cfg.dew),
        0.01,
        0.1,
      );
      const glintBase = 0.3 + hash01(cfg.seed, offset + 2) * 0.7;
      const wobble = clamp(
        0.5 + 0.5 * Math.sin(time * strand.speed + strand.phase + slot * 1.3),
        0,
        1,
      );
      const glint = clamp(
        glintBase * (0.5 + 0.5 * cfg.sheen) * (0.6 + 0.4 * wobble),
        0,
        1,
      );
      const refraction = clamp(
        (0.25 + hash01(cfg.seed, offset + 3) * 0.75) * (0.5 + 0.5 * cfg.tension),
        0,
        1,
      );
      const drop = clamp(
        strand.sag * cfg.sag * (0.4 + 0.6 * wobble),
        0,
        1,
      );
      radiusSum += radius;
      if (glint > 0.5) glints += 1;
      beads.push({
        index: strand.index * 2 + slot,
        strand: strand.index,
        slot,
        t,
        radius,
        glint,
        refraction,
        drop,
      });
    }
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    sag: cfg.sag,
    tension: cfg.tension,
    dew: cfg.dew,
    sheen: cfg.sheen,
    requested: web.requested,
    count: web.count,
    capped: web.capped,
    maxStrands: tier.maxStrands,
    maxBeads: tier.maxBeads,
    resolution: tier.resolution,
    meanRadius: web.meanRadius,
    meanSag: web.meanSag,
    meanBeadRadius: beads.length === 0 ? 0 : radiusSum / beads.length,
    glints,
    beads,
  };
}

/**
 * Gossamer colour ramp: interpolates between shadow, silk, dew and glint stops
 * for a value clamped to [0, 1].
 */
export function gossamerRamp(valueInput) {
  const value = clamp(number(valueInput, 'gossamerRamp: value'), 0, 1);
  let index = GOSSAMER.length - 2;
  for (let i = 0; i < GOSSAMER.length - 1; i += 1) {
    if (value <= GOSSAMER[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = GOSSAMER[index];
  const high = GOSSAMER[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (value - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = value <= 0
    ? 'shadow'
    : value <= 0.4
      ? 'silk'
      : value <= 0.75
        ? 'dew'
        : 'glint';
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
 * Gossamer rig: derives the seeded web strands and dew beads at the current
 * time, holds a static web under reduced motion, freezes while hidden, switches
 * tier and settings, and exposes reset, web, beads, snapshot and snippet.
 */
export function createGossamerRig(options = {}) {
  const opts = optionsOf(options, 'createGossamerRig');
  let tier = resolveGossamerTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createGossamerRig: settings',
  );
  cfg = gossamerSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createGossamerRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createGossamerRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createGossamerRig: time');
  let updates = 0;

  function web() {
    return webStrands({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxStrands, 12),
      time,
    });
  }

  function beadField(overrides = {}) {
    const extra = optionsOf(overrides, 'createGossamerRig.beadField');
    return dewBeads({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxStrands, 12) : extra.count,
    });
  }

  function snapshot() {
    const grown = beadField();
    return {
      tier: tier.quality,
      maxStrands: tier.maxStrands,
      maxBeads: tier.maxBeads,
      resolution: tier.resolution,
      sag: cfg.sag,
      tension: cfg.tension,
      dew: cfg.dew,
      sheen: cfg.sheen,
      seed: cfg.seed,
      time,
      updates,
      strands: grown.count,
      beads: grown.beads.length,
      meanRadius: grown.meanRadius,
      meanSag: grown.meanSag,
      meanBeadRadius: grown.meanBeadRadius,
      glints: grown.glints,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveGossamerTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = gossamerSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createGossamerRig.update: dt');
    const states = optionsOf(state, 'createGossamerRig.update');
    if (states.tier !== undefined) {
      tier = resolveGossamerTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = gossamerSettings(
        optionsOf(states.settings, 'createGossamerRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createGossamerRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createGossamerRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createGossamerRig.update: time');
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
    const extra = optionsOf(overrides, 'createGossamerRig.snippet');
    return gossamerSnippet({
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
    web,
    beadField,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxStrands() { return tier.maxStrands; },
    get maxBeads() { return tier.maxBeads; },
    get resolution() { return tier.resolution; },
    get sag() { return cfg.sag; },
    get tension() { return cfg.tension; },
    get dew() { return cfg.dew; },
    get sheen() { return cfg.sheen; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const GOSSAMER_GLSL_SHA256 = '18f402b26cdeb59b7159cdf88501925bec75c7b53243920bfa3961352833421c';

export const GOSSAMER_GLSL = String.raw`// Proscenium gossamer helper - MIT License
// Seeded radial and spiral web strands, sagging dew beads and a shadow-to-glint silk ramp.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uSag;
uniform float uTension;
uniform float uDew;
uniform float uSheen;
uniform float uReducedMotion;
varying vec2 vUv;
float gossamerHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float strands = max(float(GOSSAMER_MAX_STRANDS), 1.0);
  float beadCap = max(float(GOSSAMER_MAX_BEADS), 1.0);
  float sagCfg = clamp(uSag, 0.0, 1.0);
  float tensionCfg = clamp(uTension, 0.0, 1.0);
  float dewCfg = clamp(uDew, 0.0, 1.0);
  float sheenCfg = clamp(uSheen, 0.0, 1.0);
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float theta = atan(p.y, p.x);
  if (theta < 0.0) theta += 6.2831853;
  float nearest = 8.0;
  float strand = 0.0;
  for (float i = 0.0; i < 24.0; i += 1.0) {
    if (i >= strands) break;
    float angle = gossamerHash(i * 7.0 + 1.0) * 6.2831853;
    float radius = 0.45 + gossamerHash(i * 7.0 + 2.0) * 0.5;
    float spiral = gossamerHash(i * 7.0 + 3.0);
    float sag = clamp((0.15 + gossamerHash(i * 7.0 + 4.0) * 0.85) * (0.5 + 0.5 * sagCfg), 0.0, 1.0);
    float da = abs(theta - angle);
    da = min(da, 6.2831853 - da);
    float radialLine = da * r;
    float spiralLine = abs(fract(da * 1.5 + r * (0.8 + spiral) - time * 0.05) - 0.5) * 0.35;
    float d = spiral < 0.5 ? radialLine : spiralLine;
    d *= mix(1.0, 0.6, sag);
    if (r <= radius && d < nearest) {
      nearest = d;
      strand = i;
    }
  }
  float angle = gossamerHash(strand * 7.0 + 1.0) * 6.2831853;
  float radius = 0.45 + gossamerHash(strand * 7.0 + 2.0) * 0.5;
  float sag = clamp((0.15 + gossamerHash(strand * 7.0 + 4.0) * 0.85) * (0.5 + 0.5 * sagCfg), 0.0, 1.0);
  float phase = gossamerHash(strand * 7.0 + 5.0) * 6.2831853;
  float speed = 0.5 + gossamerHash(strand * 7.0 + 6.0);
  float thickness = 0.04 + gossamerHash(strand * 7.0 + 7.0) * 0.08;
  float wobble = 0.5 + 0.5 * sin(time * speed + phase);
  float strandMask = 1.0 - smoothstep(thickness * 0.5, thickness * 1.5, nearest);
  float bead = 0.0;
  float beadGlint = 0.0;
  for (float slot = 0.0; slot < 2.0; slot += 1.0) {
    if (strand * 2.0 + slot >= beadCap) break;
    float offset = 1000.0 + strand * 7.0 + slot * 3.0;
    float t = clamp((slot < 0.5 ? 0.3 : 0.7) + (gossamerHash(offset) - 0.5) * 0.2, 0.05, 0.95);
    vec2 beadCenter = vec2(cos(angle), sin(angle)) * radius * t;
    float beadRadius = clamp((0.02 + gossamerHash(offset + 1.0) * 0.06) * (0.5 + 0.5 * dewCfg), 0.01, 0.1);
    float bd = length(p - beadCenter);
    float mask = 1.0 - smoothstep(beadRadius * 0.6, beadRadius, bd);
    float glint = clamp((0.3 + gossamerHash(offset + 2.0) * 0.7) * (0.5 + 0.5 * sheenCfg) * (0.6 + 0.4 * wobble), 0.0, 1.0);
    bead = max(bead, mask);
    beadGlint = max(beadGlint, mask * glint);
  }
  float refraction = clamp((0.25 + gossamerHash(strand * 7.0 + 8.0) * 0.75) * (0.5 + 0.5 * tensionCfg), 0.0, 1.0);
  float drop = clamp(sag * sagCfg * (0.4 + 0.6 * wobble), 0.0, 1.0);
  vec3 shadow = vec3(0.08, 0.09, 0.12);
  vec3 silk = vec3(0.38, 0.42, 0.48);
  vec3 dewColor = vec3(0.74, 0.82, 0.90);
  vec3 glintColor = vec3(0.98, 0.99, 1.0);
  vec3 color = shadow;
  color = mix(color, silk, smoothstep(0.0, 0.4, strandMask * (1.0 - drop * 0.5)));
  color = mix(color, dewColor, smoothstep(0.4, 0.75, bead * refraction));
  color = mix(color, glintColor, smoothstep(0.75, 1.0, beadGlint));
  color += vec3(0.05, 0.07, 0.09) * strandMask * sag;
  float resolution = max(float(GOSSAMER_RESOLUTION), 1.0);
  float grain = gossamerHash(floor(vUv.x * resolution) + strand) * 0.025;
  float alpha = clamp(0.7 + 0.25 * strandMask + 0.25 * bead, 0.0, 1.0);
  gl_FragColor = vec4(color + grain, alpha);
}`;

/**
 * Gossamer snippet descriptor: tier defines GOSSAMER_MAX_STRANDS,
 * GOSSAMER_MAX_BEADS and GOSSAMER_RESOLUTION plus the effective settings
 * defines GOSSAMER_SAG, GOSSAMER_TENSION, GOSSAMER_DEW, GOSSAMER_SHEEN and
 * GOSSAMER_SEED, matching uniforms and a pinned MIT shader hash.
 */
export function gossamerSnippet(options = {}) {
  const opts = optionsOf(options, 'gossamerSnippet');
  const tier = resolveGossamerTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'gossamerSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'gossamerSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'gossamerSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uSag: { value: cfg.sag },
    uTension: { value: cfg.tension },
    uDew: { value: cfg.dew },
    uSheen: { value: cfg.sheen },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'gossamer',
    fragment: GOSSAMER_GLSL,
    uniforms,
    defines: {
      GOSSAMER_MAX_STRANDS: tier.maxStrands,
      GOSSAMER_MAX_BEADS: tier.maxBeads,
      GOSSAMER_RESOLUTION: tier.resolution,
      GOSSAMER_SAG: cfg.sag,
      GOSSAMER_TENSION: cfg.tension,
      GOSSAMER_DEW: cfg.dew,
      GOSSAMER_SHEEN: cfg.sheen,
      GOSSAMER_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxStrands: tier.maxStrands,
    maxBeads: tier.maxBeads,
    resolution: tier.resolution,
    sag: cfg.sag,
    tension: cfg.tension,
    dew: cfg.dew,
    sheen: cfg.sheen,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: GOSSAMER_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('gossamerSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'gossamerSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'gossamerSnippet.update: seed');
      }
      if (values.sag !== undefined) {
        uniforms.uSag.value = clamp(number(values.sag, 'gossamerSnippet.update: sag'), 0, 1);
      }
      if (values.tension !== undefined) {
        uniforms.uTension.value = clamp(
          number(values.tension, 'gossamerSnippet.update: tension'),
          0,
          1,
        );
      }
      if (values.dew !== undefined) {
        uniforms.uDew.value = clamp(number(values.dew, 'gossamerSnippet.update: dew'), 0, 1);
      }
      if (values.sheen !== undefined) {
        uniforms.uSheen.value = clamp(number(values.sheen, 'gossamerSnippet.update: sheen'), 0, 1);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'gossamerSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'gossamerSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
