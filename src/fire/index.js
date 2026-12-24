// Opt-in fire and flame plumes module: tier particle, step and resolution
// budgets; validated and clamped speed, buoyancy, cooling, turbulence and seed
// descriptors; seeded flame-tongue emitters; buoyant advection with cooling;
// a colour ramp from ash through ember and flame to white-hot core; a fire rig
// with reduced-motion static ember sheet, visibility freeze, tier and settings
// switching, reset and snapshot; and a hash-pinned MIT fire GLSL snippet.
// Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const EMBER_THRESHOLD = 0.35;

const MIN_HEAT = 0.02;

const MAX_SEED = 4294967295;

const TIERS = {
  high: { maxParticles: 256, maxSteps: 32, resolution: 2048 },
  medium: { maxParticles: 128, maxSteps: 16, resolution: 1024 },
  low: { maxParticles: 64, maxSteps: 8, resolution: 512 },
};

const RAMP = [
  { at: 0, r: 0.05, g: 0.02, b: 0.01, a: 0 },
  { at: 0.25, r: 0.45, g: 0.05, b: 0.02, a: 0.55 },
  { at: 0.55, r: 1, g: 0.35, b: 0.05, a: 0.85 },
  { at: 0.8, r: 1, g: 0.72, b: 0.18, a: 1 },
  { at: 1, r: 1, g: 0.96, b: 0.82, a: 1 },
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
  return fireSettings(raw);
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

function pointOf(value, name) {
  if (Array.isArray(value)) {
    if (value.length < 3) {
      throw TYPE(`${name} must have an x, y and heat`);
    }
    return {
      x: number(value[0], `${name}[0]`),
      y: number(value[1], `${name}[1]`),
      heat: number(value[2], `${name}[2]`),
      phase: value[3] === undefined ? 0 : number(value[3], `${name}[3]`),
      age: value[4] === undefined ? 0 : number(value[4], `${name}[4]`),
    };
  }
  if (value === null || typeof value !== 'object') {
    throw TYPE(`${name} must be an [x, y, heat] triple or an object with x, y and heat`);
  }
  return {
    x: number(value.x, `${name}.x`),
    y: number(value.y, `${name}.y`),
    heat: number(value.heat, `${name}.heat`),
    phase: value.phase === undefined ? 0 : number(value.phase, `${name}.phase`),
    age: value.age === undefined ? 0 : number(value.age, `${name}.age`),
  };
}

/** Resolve tier budgets for the fire module; unknown tiers fall back to high. */
export function resolveFireTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxParticles, maxSteps, resolution } = TIERS[quality];
  return {
    quality,
    maxParticles,
    maxSteps,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped fire descriptor: plume speed, buoyancy, cooling rate,
 * turbulence amount and integer seed.
 */
export function fireSettings(options = {}) {
  const opts = optionsOf(options, 'fireSettings');
  return {
    speed: bounded(opts.speed, 1, 0, 4, 'fireSettings: speed'),
    buoyancy: bounded(opts.buoyancy, 1, 0, 4, 'fireSettings: buoyancy'),
    cooling: bounded(opts.cooling, 0.8, 0.05, 2, 'fireSettings: cooling'),
    turbulence: bounded(opts.turbulence, 0.4, 0, 2, 'fireSettings: turbulence'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'fireSettings: seed'),
  };
}

/**
 * Seeded flame-tongue emitters. Returns count capped at the tier particle
 * budget, each tongue carrying a seeded x in [-1, 1], starting rise offset,
 * heat in [0.35, 1], size in [0.2, 1] and sway phase.
 */
export function flameTongues(options = {}) {
  const opts = optionsOf(options, 'flameTongues');
  const tier = resolveFireTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'flameTongues');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxParticles, 32)
    : nonNegative(opts.count, 'flameTongues: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxParticles);
  const capped = requested > tier.maxParticles;
  const tongues = [];
  for (let index = 0; index < count; index += 1) {
    tongues.push({
      index,
      x: hash01(cfg.seed, index * 4) * 2 - 1,
      y: hash01(cfg.seed, index * 4 + 1) * 0.6,
      heat: 0.35 + hash01(cfg.seed, index * 4 + 2) * 0.65,
      size: 0.2 + hash01(cfg.seed, index * 4 + 3) * 0.8,
      phase: hash01(cfg.seed, index * 4 + 4) * Math.PI * 2,
    });
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    requested,
    count,
    capped,
    maxParticles: tier.maxParticles,
    maxSteps: tier.maxSteps,
    resolution: tier.resolution,
    tongues,
  };
}

/**
 * Advance one flame point by one buoyant advection step. Heat rises along y at
 * speed + buoyancy * (0.5 + heat), sways by turbulence, and cools linearly.
 * The step is capped at 0.05 s and the substep count at the tier step budget.
 */
export function flameAdvect(pointInput, dt, options = {}) {
  const opts = optionsOf(options, 'flameAdvect');
  const seconds = nonNegative(dt, 'flameAdvect: dt');
  const tier = resolveFireTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'flameAdvect');
  const point = pointOf(pointInput, 'flameAdvect: point');
  const time = opts.time === undefined ? 0 : number(opts.time, 'flameAdvect: time');
  const step = Math.min(seconds, 0.05);
  const steps = Math.min(tier.maxSteps, Math.max(1, Math.ceil(seconds / 0.05)));
  const heat = clamp(point.heat, 0, 1);
  const rise = (cfg.speed + cfg.buoyancy * (0.5 + heat)) * step;
  const sway = Math.sin(point.phase + time * 2.5) * cfg.turbulence * step;
  const nextHeat = clamp(heat - cfg.cooling * step, 0, 1);
  const nextAge = point.age + step;
  return {
    tier: tier.quality,
    x: point.x + sway,
    y: point.y + rise,
    heat: nextHeat,
    rise,
    sway,
    step,
    steps,
    age: nextAge,
    alive: nextHeat > MIN_HEAT,
    ember: nextHeat > 0 && nextHeat <= EMBER_THRESHOLD,
    phase: point.phase,
    seed: cfg.seed,
    speed: cfg.speed,
    buoyancy: cfg.buoyancy,
    cooling: cfg.cooling,
    turbulence: cfg.turbulence,
    maxParticles: tier.maxParticles,
    maxSteps: tier.maxSteps,
    resolution: tier.resolution,
  };
}

/**
 * Cooling colour ramp: interpolates between ash, ember, flame, core and white
 * stops for a heat value clamped to [0, 1].
 */
export function coolingRamp(temperature) {
  const heat = clamp(number(temperature, 'coolingRamp: temperature'), 0, 1);
  let index = RAMP.length - 2;
  for (let i = 0; i < RAMP.length - 1; i += 1) {
    if (heat <= RAMP[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = RAMP[index];
  const high = RAMP[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (heat - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = heat <= 0
    ? 'ash'
    : heat <= 0.25
      ? 'ember'
      : heat <= 0.55
        ? 'flame'
        : heat <= 0.8
          ? 'core'
          : 'white';
  return {
    heat,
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
 * Build the seeded static sheet used at rest and under reduced motion.
 */
function sheetFor(tier, cfg) {
  const field = flameTongues({ tier: tier.quality, settings: cfg, count: tier.maxParticles });
  return field.tongues.map((tongue) => ({
    index: tongue.index,
    x: tongue.x,
    y: tongue.y,
    heat: tongue.heat,
    size: tongue.size,
    phase: tongue.phase,
    age: 0,
  }));
}

/**
 * Fire rig: advances a seeded sheet of flame tongues with buoyant advection,
 * respawns cooled tongues at the base, holds a static ember sheet under
 * reduced motion, freezes while hidden, switches tier and settings, and
 * exposes reset, embers, snapshot and snippet.
 */
export function createFireRig(options = {}) {
  const opts = optionsOf(options, 'createFireRig');
  let tier = resolveFireTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(opts.settings === undefined ? {} : opts.settings, 'createFireRig: settings');
  cfg = fireSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createFireRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createFireRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createFireRig: time');
  let updates = 0;
  let spawns = 0;
  let particles = sheetFor(tier, cfg);

  function respawn(index) {
    spawns += 1;
    const seed = cfg.seed + spawns * 31;
    return {
      index,
      x: hash01(seed, index * 4) * 2 - 1,
      y: 0,
      heat: 0.55 + hash01(seed, index * 4 + 2) * 0.45,
      size: 0.2 + hash01(seed, index * 4 + 3) * 0.8,
      phase: hash01(seed, index * 4 + 4) * Math.PI * 2,
      age: 0,
    };
  }

  function trim() {
    if (particles.length > tier.maxParticles) {
      particles = particles.slice(0, tier.maxParticles);
    }
  }

  function snapshot() {
    const count = particles.length;
    const totalHeat = particles.reduce((sum, particle) => sum + particle.heat, 0);
    const meanHeat = count === 0 ? 0 : totalHeat / count;
    return {
      tier: tier.quality,
      maxParticles: tier.maxParticles,
      maxSteps: tier.maxSteps,
      resolution: tier.resolution,
      speed: cfg.speed,
      buoyancy: cfg.buoyancy,
      cooling: cfg.cooling,
      turbulence: cfg.turbulence,
      seed: cfg.seed,
      time,
      updates,
      count,
      alive: particles.filter((particle) => particle.heat > MIN_HEAT).length,
      embers: particles.filter(
        (particle) => particle.heat > 0 && particle.heat <= EMBER_THRESHOLD,
      ).length,
      meanHeat,
      meanRise: cfg.speed + cfg.buoyancy * (0.5 + meanHeat),
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      spawns,
    };
  }

  function setTier(nextTier) {
    tier = resolveFireTier(nextTier);
    trim();
    return { ...tier };
  }

  function setSettings(next) {
    cfg = fireSettings(next);
    particles = sheetFor(tier, cfg);
    spawns = 0;
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    spawns = 0;
    particles = sheetFor(tier, cfg);
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createFireRig.update: dt');
    const states = optionsOf(state, 'createFireRig.update');
    if (states.tier !== undefined) {
      tier = resolveFireTier(states.tier);
      trim();
    }
    if (states.settings !== undefined) {
      cfg = fireSettings(optionsOf(states.settings, 'createFireRig.update: settings'));
      particles = sheetFor(tier, cfg);
      spawns = 0;
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createFireRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createFireRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createFireRig.update: time');
    }
    if (reducedMotion) {
      time = 0;
      updates = 0;
      particles = sheetFor(tier, cfg);
      return snapshot();
    }
    if (!visible) {
      return snapshot();
    }
    const step = Math.min(seconds, 0.05);
    particles = particles.map((particle) => {
      const next = flameAdvect(particle, step, {
        tier: tier.quality,
        settings: cfg,
        time,
      });
      if (!next.alive) {
        return respawn(particle.index);
      }
      return {
        index: particle.index,
        x: next.x,
        y: next.y,
        heat: next.heat,
        size: particle.size,
        phase: particle.phase,
        age: next.age,
      };
    });
    time += step;
    updates += 1;
    return snapshot();
  }

  function embers(overrides = {}) {
    const extra = optionsOf(overrides, 'createFireRig.embers');
    const source = extra.points === undefined ? particles : extra.points;
    if (!Array.isArray(source)) {
      throw TYPE('createFireRig.embers: points must be an array');
    }
    const parsed = source.map((point, index) => {
      const p = pointOf(point, `createFireRig.embers: points[${index}]`);
      return {
        x: clamp(p.x, -1.5, 1.5),
        y: p.y,
        heat: clamp(p.heat, 0, 1),
        phase: p.phase,
        age: p.age,
        alive: p.heat > MIN_HEAT,
        ember: p.heat > 0 && p.heat <= EMBER_THRESHOLD,
      };
    });
    const capped = parsed.length > tier.maxParticles;
    const kept = capped ? parsed.slice(0, tier.maxParticles) : parsed;
    return {
      tier: tier.quality,
      maxParticles: tier.maxParticles,
      requested: parsed.length,
      count: kept.length,
      capped,
      samples: kept,
    };
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createFireRig.snippet');
    return fireSnippet({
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
    embers,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxParticles() { return tier.maxParticles; },
    get maxSteps() { return tier.maxSteps; },
    get resolution() { return tier.resolution; },
    get speed() { return cfg.speed; },
    get buoyancy() { return cfg.buoyancy; },
    get cooling() { return cfg.cooling; },
    get turbulence() { return cfg.turbulence; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get count() { return particles.length; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const FIRE_GLSL_SHA256 = 'a4a3a9c421b61fb3dcbe86a5df75935eeb15f670ce4ffd2efec8967fee0c9d68';

export const FIRE_GLSL = String.raw`// Proscenium fire helper - MIT License
// Seeded flame-tongue advection with buoyancy, cooling ramp and reduced-motion ember sheet.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uSpeed;
uniform float uBuoyancy;
uniform float uCooling;
uniform float uTurbulence;
uniform float uReducedMotion;
varying vec2 vUv;
float fireHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float particles = max(float(FIRE_MAX_PARTICLES), 1.0);
  float index = floor(vUv.y * particles);
  float along = fract(vUv.y * particles);
  float seed = fireHash(index + 1.0);
  float x0 = (fireHash(index + 3.0) * 2.0 - 1.0) * 0.7;
  float phase = fireHash(index + 7.0) * 6.2831853;
  float speed = clamp(uSpeed, 0.0, 4.0);
  float buoyancy = clamp(uBuoyancy, 0.0, 4.0);
  float cooling = clamp(uCooling, 0.05, 2.0);
  float turbulence = clamp(uTurbulence, 0.0, 2.0);
  float rise = fract(seed * 0.31 + time * (speed + buoyancy * 0.5 + 0.05));
  float heat = clamp(1.0 - rise * cooling, 0.0, 1.0);
  float sway = sin(phase + time * 2.5) * turbulence * rise * 0.35;
  vec2 center = vec2(x0 + sway, rise);
  float radius = mix(0.18, 0.04, rise) * (1.0 - staticFrame * 0.6);
  float core = smoothstep(radius, 0.0, distance(vUv, center));
  vec3 ash = vec3(0.05, 0.02, 0.01);
  vec3 ember = vec3(0.45, 0.05, 0.02);
  vec3 flame = vec3(1.0, 0.35, 0.05);
  vec3 hot = vec3(1.0, 0.96, 0.82);
  vec3 color = mix(ash, ember, smoothstep(0.0, 0.25, heat));
  color = mix(color, flame, smoothstep(0.25, 0.55, heat));
  color = mix(color, hot, smoothstep(0.55, 1.0, heat));
  float alpha = core * heat * mix(0.25, 1.0, step(along, 1.0 - staticFrame * 0.0));
  float steps = max(float(FIRE_MAX_STEPS), 1.0);
  float resolution = max(float(FIRE_RESOLUTION), 1.0);
  float grain = fireHash(floor(vUv.x * resolution) + index * steps) * 0.02;
  gl_FragColor = vec4(color + grain, clamp(alpha, 0.0, 1.0));
}`;

/**
 * Fire snippet descriptor: tier defines FIRE_MAX_PARTICLES, FIRE_MAX_STEPS and
 * FIRE_RESOLUTION plus the effective settings defines FIRE_SPEED,
 * FIRE_BUOYANCY, FIRE_COOLING, FIRE_TURBULENCE and FIRE_SEED, matching
 * uniforms and a pinned MIT shader hash.
 */
export function fireSnippet(options = {}) {
  const opts = optionsOf(options, 'fireSnippet');
  const tier = resolveFireTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'fireSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'fireSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'fireSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uSpeed: { value: cfg.speed },
    uBuoyancy: { value: cfg.buoyancy },
    uCooling: { value: cfg.cooling },
    uTurbulence: { value: cfg.turbulence },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'fire',
    fragment: FIRE_GLSL,
    uniforms,
    defines: {
      FIRE_MAX_PARTICLES: tier.maxParticles,
      FIRE_MAX_STEPS: tier.maxSteps,
      FIRE_RESOLUTION: tier.resolution,
      FIRE_SPEED: cfg.speed,
      FIRE_BUOYANCY: cfg.buoyancy,
      FIRE_COOLING: cfg.cooling,
      FIRE_TURBULENCE: cfg.turbulence,
      FIRE_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxParticles: tier.maxParticles,
    maxSteps: tier.maxSteps,
    resolution: tier.resolution,
    speed: cfg.speed,
    buoyancy: cfg.buoyancy,
    cooling: cfg.cooling,
    turbulence: cfg.turbulence,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: FIRE_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('fireSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'fireSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'fireSnippet.update: seed');
      }
      if (values.speed !== undefined) {
        uniforms.uSpeed.value = clamp(number(values.speed, 'fireSnippet.update: speed'), 0, 4);
      }
      if (values.buoyancy !== undefined) {
        uniforms.uBuoyancy.value = clamp(
          number(values.buoyancy, 'fireSnippet.update: buoyancy'),
          0,
          4,
        );
      }
      if (values.cooling !== undefined) {
        uniforms.uCooling.value = clamp(
          number(values.cooling, 'fireSnippet.update: cooling'),
          0.05,
          2,
        );
      }
      if (values.turbulence !== undefined) {
        uniforms.uTurbulence.value = clamp(
          number(values.turbulence, 'fireSnippet.update: turbulence'),
          0,
          2,
        );
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'fireSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'fireSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
