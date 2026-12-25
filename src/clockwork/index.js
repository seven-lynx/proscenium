// Opt-in clockwork module: tier gear, tooth and resolution budgets; validated and
// clamped gear, tooth, escapement, sheen and seed descriptors; seeded gear-train
// ratios capped by the tier gear budget; tooth phases and escapement ticks capped
// by the tier tooth budget; a brass-to-steel colour ramp; a clockwork rig with
// reduced-motion static train, visibility freeze, tier and settings switching,
// reset and snapshot; and a hash-pinned MIT clockwork GLSL snippet. Plain data
// only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const TAU = Math.PI * 2;

const TIERS = {
  high: { maxGears: 8, maxTeeth: 160, resolution: 1024 },
  medium: { maxGears: 6, maxTeeth: 96, resolution: 512 },
  low: { maxGears: 4, maxTeeth: 48, resolution: 256 },
};

const CLOCKWORK = [
  { at: 0, r: 0.94, g: 0.78, b: 0.4, a: 1 },
  { at: 0.35, r: 0.78, g: 0.6, b: 0.26, a: 0.95 },
  { at: 0.7, r: 0.52, g: 0.55, b: 0.58, a: 0.85 },
  { at: 1, r: 0.25, g: 0.28, b: 0.32, a: 0 },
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
  return clockworkSettings(raw);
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

function wrapAngle(value) {
  return ((value % TAU) + TAU) % TAU;
}

function perGearTeeth(tier) {
  return Math.max(8, Math.floor(tier.maxTeeth / tier.maxGears));
}

/** Resolve tier budgets for the clockwork module; unknown tiers fall back to high. */
export function resolveClockworkTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxGears, maxTeeth, resolution } = TIERS[quality];
  return {
    quality,
    maxGears,
    maxTeeth,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped clockwork descriptor: gear spacing, tooth depth,
 * escapement rate, sheen and integer seed.
 */
export function clockworkSettings(options = {}) {
  const opts = optionsOf(options, 'clockworkSettings');
  return {
    gear: bounded(opts.gear, 0.6, 0, 1, 'clockworkSettings: gear'),
    tooth: bounded(opts.tooth, 0.55, 0, 1, 'clockworkSettings: tooth'),
    escapement: bounded(opts.escapement, 0.5, 0, 1, 'clockworkSettings: escapement'),
    sheen: bounded(opts.sheen, 0.45, 0, 1, 'clockworkSettings: sheen'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'clockworkSettings: seed'),
  };
}

/**
 * Seeded gear-train ratios: returns count capped at the tier gear budget, each
 * gear carrying seeded teeth, ratio, radius, tooth depth, phase, angle and
 * signed speed, with total teeth inside the tier tooth budget.
 */
export function gearTrain(options = {}) {
  const opts = optionsOf(options, 'gearTrain');
  const tier = resolveClockworkTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'gearTrain');
  const time = opts.time === undefined ? 0 : number(opts.time, 'gearTrain: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxGears, 5)
    : nonNegative(opts.count, 'gearTrain: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxGears);
  const capped = requested > tier.maxGears;
  const perGear = perGearTeeth(tier);
  const gears = [];
  let totalTeeth = 0;
  let radiusSum = 0;
  let ratioSum = 0;
  let speedSum = 0;
  let rootTeeth = 8;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 7;
    const teeth = clamp(
      8 + Math.floor(hash01(cfg.seed, offset) * (perGear - 8 + 1)),
      8,
      perGear,
    );
    if (index === 0) rootTeeth = teeth;
    const ratio = clamp(rootTeeth / teeth, 0.25, 4);
    const radius = clamp(0.15 + teeth * 0.012 * (0.6 + 0.4 * cfg.gear), 0.15, 0.45);
    const depth = clamp(
      (0.02 + hash01(cfg.seed, offset + 1) * 0.03) * (0.5 + 0.5 * cfg.tooth),
      0.01,
      0.05,
    );
    const phase = hash01(cfg.seed, offset + 2) * TAU;
    const direction = index % 2 === 0 ? 1 : -1;
    const speed = direction
      * (0.5 + hash01(cfg.seed, offset + 3) * 0.5)
      * (0.25 + 0.75 * cfg.escapement);
    const angle = wrapAngle(phase + time * speed);
    totalTeeth += teeth;
    radiusSum += radius;
    ratioSum += ratio;
    speedSum += Math.abs(speed);
    gears.push({
      index,
      teeth,
      ratio,
      radius,
      depth,
      phase,
      angle,
      direction,
      speed,
      x: 0,
    });
  }
  for (const gear of gears) {
    gear.x = count <= 1 ? 0 : -0.4 + (0.8 * gear.index) / (count - 1);
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    gear: cfg.gear,
    tooth: cfg.tooth,
    escapement: cfg.escapement,
    sheen: cfg.sheen,
    requested,
    count,
    capped,
    maxGears: tier.maxGears,
    maxTeeth: tier.maxTeeth,
    resolution: tier.resolution,
    totalTeeth,
    meanTeeth: count === 0 ? 0 : totalTeeth / count,
    meanRadius: count === 0 ? 0 : radiusSum / count,
    meanRatio: count === 0 ? 0 : ratioSum / count,
    meanSpeed: count === 0 ? 0 : speedSum / count,
    gears,
  };
}

/**
 * Escapement ticks along the seeded gear train: each gear yields two pallet
 * ticks with tooth index, tooth phase, lift and energy, capped by the tier
 * tooth budget.
 */
export function escapementTicks(options = {}) {
  const opts = optionsOf(options, 'escapementTicks');
  const field = gearTrain(opts);
  const tier = resolveClockworkTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'escapementTicks');
  const time = opts.time === undefined ? 0 : number(opts.time, 'escapementTicks: time');
  const ticks = [];
  let phaseSum = 0;
  let liftSum = 0;
  let energySum = 0;
  for (const gear of field.gears) {
    for (let slot = 0; slot < 2; slot += 1) {
      if (ticks.length >= tier.maxTeeth) break;
      const offset = 2000 + gear.index * 5 + slot * 2;
      const turns = (gear.angle / TAU) * gear.teeth + slot * 0.5;
      const phase = turns - Math.floor(turns);
      const tooth = clamp(Math.floor(turns) % gear.teeth, 0, gear.teeth - 1);
      const lift = clamp(
        0.5 + 0.5 * Math.sin(turns * TAU * 0.5 + gear.phase),
        0,
        1,
      );
      const energy = clamp(
        (0.4 + hash01(cfg.seed, offset) * 0.6)
          * (0.5 + 0.5 * cfg.escapement)
          * (0.5 + 0.5 * lift),
        0,
        1,
      );
      phaseSum += phase;
      liftSum += lift;
      energySum += energy;
      ticks.push({
        index: gear.index * 2 + slot,
        gear: gear.index,
        slot,
        tooth,
        phase,
        angle: gear.angle,
        lift,
        energy,
      });
    }
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    gear: cfg.gear,
    tooth: cfg.tooth,
    escapement: cfg.escapement,
    sheen: cfg.sheen,
    requested: field.requested,
    count: field.count,
    capped: field.capped,
    maxGears: tier.maxGears,
    maxTeeth: tier.maxTeeth,
    resolution: tier.resolution,
    totalTeeth: field.totalTeeth,
    meanTeeth: field.meanTeeth,
    meanRadius: field.meanRadius,
    meanRatio: field.meanRatio,
    meanSpeed: field.meanSpeed,
    meanTickPhase: ticks.length === 0 ? 0 : phaseSum / ticks.length,
    meanLift: ticks.length === 0 ? 0 : liftSum / ticks.length,
    meanEnergy: ticks.length === 0 ? 0 : energySum / ticks.length,
    ticks,
  };
}

/**
 * Clockwork colour ramp: interpolates between brass, bronze, patina and steel
 * stops for a value clamped to [0, 1].
 */
export function clockworkRamp(valueInput) {
  const value = clamp(number(valueInput, 'clockworkRamp: value'), 0, 1);
  let index = CLOCKWORK.length - 2;
  for (let i = 0; i < CLOCKWORK.length - 1; i += 1) {
    if (value <= CLOCKWORK[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = CLOCKWORK[index];
  const high = CLOCKWORK[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (value - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = value <= 0
    ? 'brass'
    : value <= 0.35
      ? 'bronze'
      : value <= 0.7
        ? 'patina'
        : 'steel';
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
 * Clockwork rig: derives the seeded gear train and escapement ticks at the
 * current time, holds a static train under reduced motion, freezes while
 * hidden, switches tier and settings, and exposes reset, gears, ticks,
 * snapshot and snippet.
 */
export function createClockworkRig(options = {}) {
  const opts = optionsOf(options, 'createClockworkRig');
  let tier = resolveClockworkTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createClockworkRig: settings',
  );
  cfg = clockworkSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createClockworkRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createClockworkRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createClockworkRig: time');
  let updates = 0;

  function gears() {
    return gearTrain({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxGears, 5),
      time,
    });
  }

  function tickField(overrides = {}) {
    const extra = optionsOf(overrides, 'createClockworkRig.tickField');
    return escapementTicks({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxGears, 5) : extra.count,
    });
  }

  function snapshot() {
    const train = gears();
    const ticks = tickField();
    return {
      tier: tier.quality,
      maxGears: tier.maxGears,
      maxTeeth: tier.maxTeeth,
      resolution: tier.resolution,
      gear: cfg.gear,
      tooth: cfg.tooth,
      escapement: cfg.escapement,
      sheen: cfg.sheen,
      seed: cfg.seed,
      time,
      updates,
      gears: train.count,
      totalTeeth: train.totalTeeth,
      meanTeeth: train.meanTeeth,
      meanRadius: train.meanRadius,
      meanRatio: train.meanRatio,
      meanSpeed: train.meanSpeed,
      ticks: ticks.ticks.length,
      meanTickPhase: ticks.meanTickPhase,
      meanLift: ticks.meanLift,
      meanEnergy: ticks.meanEnergy,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveClockworkTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = clockworkSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createClockworkRig.update: dt');
    const states = optionsOf(state, 'createClockworkRig.update');
    if (states.tier !== undefined) {
      tier = resolveClockworkTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = clockworkSettings(
        optionsOf(states.settings, 'createClockworkRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createClockworkRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createClockworkRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createClockworkRig.update: time');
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
    const extra = optionsOf(overrides, 'createClockworkRig.snippet');
    return clockworkSnippet({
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
    gears,
    tickField,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxGears() { return tier.maxGears; },
    get maxTeeth() { return tier.maxTeeth; },
    get resolution() { return tier.resolution; },
    get gear() { return cfg.gear; },
    get tooth() { return cfg.tooth; },
    get escapement() { return cfg.escapement; },
    get sheen() { return cfg.sheen; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const CLOCKWORK_GLSL_SHA256 = 'b83fa8a876ea03bc04ce250680660c9bb0232e97ae9d68abca445f8397e78a63';

export const CLOCKWORK_GLSL = String.raw`// Proscenium clockwork helper - MIT License
// Seeded gear-train ratios, tooth phases and a brass-to-steel escapement ramp.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uGear;
uniform float uTooth;
uniform float uEscapement;
uniform float uSheen;
uniform float uReducedMotion;
varying vec2 vUv;
float clockworkHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float gearCap = max(float(CLOCKWORK_MAX_GEARS), 1.0);
  float toothCap = max(float(CLOCKWORK_MAX_TEETH), 1.0);
  float gearCfg = clamp(uGear, 0.0, 1.0);
  float toothCfg = clamp(uTooth, 0.0, 1.0);
  float escapeCfg = clamp(uEscapement, 0.0, 1.0);
  float sheenCfg = clamp(uSheen, 0.0, 1.0);
  vec2 p = vUv * 2.0 - 1.0;
  float level = 0.0;
  float rim = 0.0;
  float toothDetail = 0.0;
  for (float i = 0.0; i < 8.0; i += 1.0) {
    if (i >= gearCap) break;
    float offset = i * 7.0;
    float perGear = max(floor(toothCap / gearCap), 8.0);
    float teeth = clamp(8.0 + floor(clockworkHash(offset) * (perGear - 7.0)), 8.0, perGear);
    float radius = clamp(0.15 + teeth * 0.012 * (0.6 + 0.4 * gearCfg), 0.15, 0.45);
    float x = gearCap <= 1.0 ? 0.0 : -0.75 + (1.5 * i) / (gearCap - 1.0);
    float phase = clockworkHash(offset + 2.0) * 6.2831853;
    float direction = mod(i, 2.0) < 0.5 ? 1.0 : -1.0;
    float speed = direction * (0.5 + clockworkHash(offset + 3.0) * 0.5) * (0.25 + 0.75 * escapeCfg);
    float angle = phase + time * speed;
    float depth = clamp((0.02 + clockworkHash(offset + 1.0) * 0.03) * (0.5 + 0.5 * toothCfg), 0.01, 0.05);
    vec2 q = p - vec2(x, 0.0);
    float r = length(q);
    float theta = atan(q.y, q.x);
    float toothWave = cos((theta + angle) * teeth);
    float edge = radius + depth * toothWave;
    float inside = 1.0 - smoothstep(edge - 0.02, edge + 0.02, r);
    float hub = 1.0 - smoothstep(0.0, radius * 0.28, r);
    float spoke = abs(sin((theta + angle) * 3.0)) * inside;
    float wheel = clamp(inside - hub * 0.8 - spoke * 0.15 * toothCfg, 0.0, 1.0);
    float glint = pow(clamp(toothWave * 0.5 + 0.5, 0.0, 1.0), 6.0) * sheenCfg;
    if (wheel * (0.65 + 0.35 * glint) > level) {
      level = wheel * (0.65 + 0.35 * glint);
      rim = clamp(inside * (1.0 - smoothstep(edge - depth * 1.6, edge, r)), 0.0, 1.0);
      toothDetail = glint;
    }
  }
  float escapement = 0.5 + 0.5 * sin(time * (0.5 + 0.5 * escapeCfg) * 6.2831853);
  vec3 brass = vec3(0.94, 0.78, 0.4);
  vec3 bronze = vec3(0.78, 0.6, 0.26);
  vec3 patina = vec3(0.52, 0.55, 0.58);
  vec3 steel = vec3(0.25, 0.28, 0.32);
  float shade = clamp(level * (0.75 + 0.25 * escapement), 0.0, 1.0);
  vec3 color = brass;
  color = mix(color, bronze, smoothstep(0.0, 0.35, shade));
  color = mix(color, patina, smoothstep(0.35, 0.7, shade));
  color = mix(color, steel, smoothstep(0.7, 1.0, shade));
  color += vec3(1.0, 0.92, 0.72) * (rim * sheenCfg + toothDetail) * 0.3;
  color += vec3(0.9, 0.95, 1.0) * escapement * 0.06 * escapeCfg;
  float resolution = max(float(CLOCKWORK_RESOLUTION), 1.0);
  float fleck = clockworkHash(floor(vUv.x * resolution) + floor(vUv.y * resolution) * 7.0) * 0.012;
  float alpha = clamp(level + rim * 0.35, 0.0, 1.0);
  gl_FragColor = vec4(color + fleck, alpha);
}`;

/**
 * Clockwork snippet descriptor: tier defines CLOCKWORK_MAX_GEARS,
 * CLOCKWORK_MAX_TEETH and CLOCKWORK_RESOLUTION plus the effective settings
 * defines CLOCKWORK_GEAR, CLOCKWORK_TOOTH, CLOCKWORK_ESCAPEMENT, CLOCKWORK_SHEEN
 * and CLOCKWORK_SEED, matching uniforms and a pinned MIT shader hash.
 */
export function clockworkSnippet(options = {}) {
  const opts = optionsOf(options, 'clockworkSnippet');
  const tier = resolveClockworkTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'clockworkSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'clockworkSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'clockworkSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uGear: { value: cfg.gear },
    uTooth: { value: cfg.tooth },
    uEscapement: { value: cfg.escapement },
    uSheen: { value: cfg.sheen },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'clockwork',
    fragment: CLOCKWORK_GLSL,
    uniforms,
    defines: {
      CLOCKWORK_MAX_GEARS: tier.maxGears,
      CLOCKWORK_MAX_TEETH: tier.maxTeeth,
      CLOCKWORK_RESOLUTION: tier.resolution,
      CLOCKWORK_GEAR: cfg.gear,
      CLOCKWORK_TOOTH: cfg.tooth,
      CLOCKWORK_ESCAPEMENT: cfg.escapement,
      CLOCKWORK_SHEEN: cfg.sheen,
      CLOCKWORK_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxGears: tier.maxGears,
    maxTeeth: tier.maxTeeth,
    resolution: tier.resolution,
    gear: cfg.gear,
    tooth: cfg.tooth,
    escapement: cfg.escapement,
    sheen: cfg.sheen,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: CLOCKWORK_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('clockworkSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'clockworkSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'clockworkSnippet.update: seed');
      }
      if (values.gear !== undefined) {
        uniforms.uGear.value = clamp(number(values.gear, 'clockworkSnippet.update: gear'), 0, 1);
      }
      if (values.tooth !== undefined) {
        uniforms.uTooth.value = clamp(number(values.tooth, 'clockworkSnippet.update: tooth'), 0, 1);
      }
      if (values.escapement !== undefined) {
        uniforms.uEscapement.value = clamp(number(values.escapement, 'clockworkSnippet.update: escapement'), 0, 1);
      }
      if (values.sheen !== undefined) {
        uniforms.uSheen.value = clamp(number(values.sheen, 'clockworkSnippet.update: sheen'), 0, 1);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'clockworkSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'clockworkSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
