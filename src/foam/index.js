// Opt-in foam module: tier cell, rim and resolution budgets; validated and
// clamped thickness, density, burst, sheen and seed descriptors; seeded packed
// bubble cells capped by the tier cell budget; film-thickness iridescent rims
// and rupture state capped by the tier rim budget; a deep-water-to-highlight
// foam colour ramp; a foam rig with reduced-motion static raft, visibility
// freeze, tier and settings switching, reset and snapshot; and a hash-pinned
// MIT foam GLSL snippet. Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const TIERS = {
  high: { maxCells: 28, maxRims: 56, resolution: 1024 },
  medium: { maxCells: 18, maxRims: 36, resolution: 512 },
  low: { maxCells: 9, maxRims: 18, resolution: 256 },
};

const FOAM = [
  { at: 0, r: 0.03, g: 0.15, b: 0.23, a: 0.85 },
  { at: 0.4, r: 0.36, g: 0.56, b: 0.6, a: 0.92 },
  { at: 0.75, r: 0.74, g: 0.86, b: 0.84, a: 0.97 },
  { at: 1, r: 0.97, g: 0.99, b: 0.97, a: 1 },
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
  return foamSettings(raw);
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

/** Resolve tier budgets for the foam module; unknown tiers fall back to high. */
export function resolveFoamTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxCells, maxRims, resolution } = TIERS[quality];
  return {
    quality,
    maxCells,
    maxRims,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped foam descriptor: thickness, density, burst, sheen and
 * integer seed.
 */
export function foamSettings(options = {}) {
  const opts = optionsOf(options, 'foamSettings');
  return {
    thickness: bounded(opts.thickness, 0.55, 0, 1, 'foamSettings: thickness'),
    density: bounded(opts.density, 0.6, 0, 1, 'foamSettings: density'),
    burst: bounded(opts.burst, 0.25, 0, 1, 'foamSettings: burst'),
    sheen: bounded(opts.sheen, 0.5, 0, 1, 'foamSettings: sheen'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'foamSettings: seed'),
  };
}

/**
 * Seeded packed bubble cells in a unit square. Returns count capped at the
 * tier cell budget, each cell carrying seeded position, radius, pressure, film,
 * phase and speed.
 */
export function bubbleCells(options = {}) {
  const opts = optionsOf(options, 'bubbleCells');
  const tier = resolveFoamTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'bubbleCells');
  const time = opts.time === undefined ? 0 : number(opts.time, 'bubbleCells: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxCells, 12)
    : nonNegative(opts.count, 'bubbleCells: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxCells);
  const capped = requested > tier.maxCells;
  const cells = [];
  let radiusSum = 0;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 7;
    const x = hash01(cfg.seed, offset) * 2 - 1;
    const y = hash01(cfg.seed, offset + 1) * 2 - 1;
    const radius = 0.09 + hash01(cfg.seed, offset + 2) * 0.21;
    const pressure = clamp(
      (0.25 + hash01(cfg.seed, offset + 3) * 0.75) * (0.5 + 0.5 * cfg.density),
      0,
      1,
    );
    const film = 0.15 + hash01(cfg.seed, offset + 4) * 0.85;
    const phase = hash01(cfg.seed, offset + 5) * Math.PI * 2;
    const speed = 0.5 + hash01(cfg.seed, offset + 6);
    radiusSum += radius;
    cells.push({
      index,
      x,
      y,
      radius,
      pressure,
      film,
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
    maxCells: tier.maxCells,
    maxRims: tier.maxRims,
    resolution: tier.resolution,
    meanRadius: count === 0 ? 0 : radiusSum / count,
    cells,
  };
}

/**
 * Film-thickness iridescent rims over the seeded bubble cells: each cell yields
 * two rim samples whose thickness, iridescence, rupture and sheen follow the
 * settings, capped by the tier rim budget.
 */
export function rimFilms(options = {}) {
  const opts = optionsOf(options, 'rimFilms');
  const tier = resolveFoamTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'rimFilms');
  const time = opts.time === undefined ? 0 : number(opts.time, 'rimFilms: time');
  const cellOptions = { tier: tier.quality, settings: cfg, time };
  if (opts.count !== undefined) {
    cellOptions.count = nonNegative(opts.count, 'rimFilms: count');
  }
  const raft = bubbleCells(cellOptions);
  const base = 0.3 + 0.7 * cfg.thickness;
  const rims = [];
  let thicknessSum = 0;
  let ruptured = 0;
  for (const cell of raft.cells) {
    for (let ring = 0; ring < 2; ring += 1) {
      if (rims.length >= tier.maxRims) break;
      const phase = 0.5 + 0.5 * Math.sin(time * cell.speed + cell.phase + ring * 1.1);
      const thickness = clamp(
        cell.film * base * (ring === 0 ? 1 : 0.8) * (0.6 + 0.4 * phase),
        0,
        1,
      );
      const iridescence = clamp(
        (0.25 + 0.75 * cell.film) * (0.5 + 0.5 * cfg.sheen),
        0,
        1,
      );
      const rupture = clamp(cfg.burst * cell.pressure * phase, 0, 1);
      const sheen = clamp(
        (0.35 + 0.65 * cell.pressure) * (0.4 + 0.6 * cfg.sheen),
        0,
        1,
      );
      thicknessSum += thickness;
      if (rupture > 0.4) ruptured += 1;
      rims.push({
        index: cell.index * 2 + ring,
        cell: cell.index,
        ring,
        thickness,
        iridescence,
        rupture,
        sheen,
      });
    }
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    thickness: cfg.thickness,
    density: cfg.density,
    burst: cfg.burst,
    sheen: cfg.sheen,
    requested: raft.requested,
    count: raft.count,
    capped: raft.capped,
    maxCells: tier.maxCells,
    maxRims: tier.maxRims,
    resolution: tier.resolution,
    meanRadius: raft.meanRadius,
    meanThickness: rims.length === 0 ? 0 : thicknessSum / rims.length,
    ruptured,
    rims,
  };
}

/**
 * Foam colour ramp: interpolates between deep-water, film, foam and highlight
 * stops for a value clamped to [0, 1].
 */
export function foamRamp(valueInput) {
  const value = clamp(number(valueInput, 'foamRamp: value'), 0, 1);
  let index = FOAM.length - 2;
  for (let i = 0; i < FOAM.length - 1; i += 1) {
    if (value <= FOAM[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = FOAM[index];
  const high = FOAM[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (value - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = value <= 0
    ? 'water'
    : value <= 0.4
      ? 'film'
      : value <= 0.75
        ? 'foam'
        : 'highlight';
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
 * Foam rig: derives the seeded bubble cells and rim films at the current time,
 * holds a static raft under reduced motion, freezes while hidden, switches tier
 * and settings, and exposes reset, raft, rims, snapshot and snippet.
 */
export function createFoamRig(options = {}) {
  const opts = optionsOf(options, 'createFoamRig');
  let tier = resolveFoamTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createFoamRig: settings',
  );
  cfg = foamSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createFoamRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createFoamRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createFoamRig: time');
  let updates = 0;

  function raft() {
    return bubbleCells({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxCells, 12),
      time,
    });
  }

  function rimField(overrides = {}) {
    const extra = optionsOf(overrides, 'createFoamRig.rimField');
    return rimFilms({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxCells, 12) : extra.count,
    });
  }

  function snapshot() {
    const grown = rimField();
    return {
      tier: tier.quality,
      maxCells: tier.maxCells,
      maxRims: tier.maxRims,
      resolution: tier.resolution,
      thickness: cfg.thickness,
      density: cfg.density,
      burst: cfg.burst,
      sheen: cfg.sheen,
      seed: cfg.seed,
      time,
      updates,
      cells: grown.count,
      rims: grown.rims.length,
      meanRadius: grown.meanRadius,
      meanThickness: grown.meanThickness,
      ruptured: grown.ruptured,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveFoamTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = foamSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createFoamRig.update: dt');
    const states = optionsOf(state, 'createFoamRig.update');
    if (states.tier !== undefined) {
      tier = resolveFoamTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = foamSettings(
        optionsOf(states.settings, 'createFoamRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createFoamRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createFoamRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createFoamRig.update: time');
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
    const extra = optionsOf(overrides, 'createFoamRig.snippet');
    return foamSnippet({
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
    raft,
    rimField,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxCells() { return tier.maxCells; },
    get maxRims() { return tier.maxRims; },
    get resolution() { return tier.resolution; },
    get thickness() { return cfg.thickness; },
    get density() { return cfg.density; },
    get burst() { return cfg.burst; },
    get sheen() { return cfg.sheen; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const FOAM_GLSL_SHA256 = 'c4ba716a379719f74a54716f13dda1afd57c61f3a723ba3d15aabb719377c807';

export const FOAM_GLSL = String.raw`// Proscenium foam helper - MIT License
// Seeded packed bubble cells, film-thickness iridescent rims and a deep-water-to-highlight foam ramp.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uThickness;
uniform float uDensity;
uniform float uBurst;
uniform float uSheen;
uniform float uReducedMotion;
varying vec2 vUv;
float foamHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float cells = max(float(FOAM_MAX_CELLS), 1.0);
  float rims = max(float(FOAM_MAX_RIMS), 1.0);
  float thicknessCfg = clamp(uThickness, 0.0, 1.0);
  float density = clamp(uDensity, 0.0, 1.0);
  float burst = clamp(uBurst, 0.0, 1.0);
  float sheenCfg = clamp(uSheen, 0.0, 1.0);
  vec2 p = vUv * 2.0 - 1.0;
  float nearest = 8.0;
  float cell = 0.0;
  for (float i = 0.0; i < 28.0; i += 1.0) {
    if (i >= cells) break;
    vec2 site = vec2(foamHash(i * 7.0 + 1.0), foamHash(i * 7.0 + 2.0)) * 2.0 - 1.0;
    float d = length(p - site);
    if (d < nearest) {
      nearest = d;
      cell = i;
    }
  }
  float radius = 0.09 + foamHash(cell * 7.0 + 3.0) * 0.21;
  float pressure = clamp((0.25 + foamHash(cell * 7.0 + 4.0) * 0.75) * (0.5 + 0.5 * density), 0.0, 1.0);
  float film = 0.15 + foamHash(cell * 7.0 + 5.0) * 0.85;
  float phase = foamHash(cell * 7.0 + 6.0) * 6.2831853;
  float speed = 0.5 + foamHash(cell * 7.0 + 7.0);
  float pulse = 0.5 + 0.5 * sin(time * speed + phase);
  float base = 0.3 + 0.7 * thicknessCfg;
  float thickness = clamp(film * base * (0.6 + 0.4 * pulse), 0.0, 1.0);
  float iridescence = clamp((0.25 + 0.75 * film) * (0.5 + 0.5 * sheenCfg), 0.0, 1.0);
  float rupture = clamp(burst * pressure * pulse, 0.0, 1.0);
  float sheen = clamp((0.35 + 0.65 * pressure) * (0.4 + 0.6 * sheenCfg), 0.0, 1.0);
  float value = clamp(thickness * 0.6 + iridescence * 0.35 + sheen * 0.25, 0.0, 1.0);
  vec3 deep = vec3(0.03, 0.15, 0.23);
  vec3 filmColor = vec3(0.36, 0.56, 0.60);
  vec3 foam = vec3(0.74, 0.86, 0.84);
  vec3 highlight = vec3(0.97, 0.99, 0.97);
  vec3 color = mix(deep, filmColor, smoothstep(0.0, 0.4, value));
  color = mix(color, foam, smoothstep(0.4, 0.75, value));
  color = mix(color, highlight, smoothstep(0.75, 1.0, value) * sheenCfg);
  float rimMask = smoothstep(radius * 0.55, radius, nearest) * (1.0 - smoothstep(radius, radius * 1.15, nearest));
  color += vec3(0.06, 0.09, 0.10) * rimMask * iridescence;
  color *= 1.0 - rupture * 0.35;
  float cellNorm = clamp(cells / rims, 0.0, 1.0);
  color *= 0.94 + 0.06 * cellNorm;
  float resolution = max(float(FOAM_RESOLUTION), 1.0);
  float grain = foamHash(floor(vUv.x * resolution) + cell) * 0.025;
  float alpha = clamp(0.85 + 0.15 * thickness, 0.0, 1.0);
  gl_FragColor = vec4(color + grain, alpha);
}`;

/**
 * Foam snippet descriptor: tier defines FOAM_MAX_CELLS, FOAM_MAX_RIMS and
 * FOAM_RESOLUTION plus the effective settings defines FOAM_THICKNESS,
 * FOAM_DENSITY, FOAM_BURST, FOAM_SHEEN and FOAM_SEED, matching uniforms and a
 * pinned MIT shader hash.
 */
export function foamSnippet(options = {}) {
  const opts = optionsOf(options, 'foamSnippet');
  const tier = resolveFoamTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'foamSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'foamSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'foamSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uThickness: { value: cfg.thickness },
    uDensity: { value: cfg.density },
    uBurst: { value: cfg.burst },
    uSheen: { value: cfg.sheen },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'foam',
    fragment: FOAM_GLSL,
    uniforms,
    defines: {
      FOAM_MAX_CELLS: tier.maxCells,
      FOAM_MAX_RIMS: tier.maxRims,
      FOAM_RESOLUTION: tier.resolution,
      FOAM_THICKNESS: cfg.thickness,
      FOAM_DENSITY: cfg.density,
      FOAM_BURST: cfg.burst,
      FOAM_SHEEN: cfg.sheen,
      FOAM_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxCells: tier.maxCells,
    maxRims: tier.maxRims,
    resolution: tier.resolution,
    thickness: cfg.thickness,
    density: cfg.density,
    burst: cfg.burst,
    sheen: cfg.sheen,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: FOAM_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('foamSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'foamSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'foamSnippet.update: seed');
      }
      if (values.thickness !== undefined) {
        uniforms.uThickness.value = clamp(
          number(values.thickness, 'foamSnippet.update: thickness'),
          0,
          1,
        );
      }
      if (values.density !== undefined) {
        uniforms.uDensity.value = clamp(
          number(values.density, 'foamSnippet.update: density'),
          0,
          1,
        );
      }
      if (values.burst !== undefined) {
        uniforms.uBurst.value = clamp(number(values.burst, 'foamSnippet.update: burst'), 0, 1);
      }
      if (values.sheen !== undefined) {
        uniforms.uSheen.value = clamp(number(values.sheen, 'foamSnippet.update: sheen'), 0, 1);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'foamSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'foamSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
