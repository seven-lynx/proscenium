// Opt-in plasma module: tier filament, tap and resolution budgets; validated and
// clamped filament, wander, flicker, glow and seed descriptors; seeded discharge
// filaments capped by the tier filament budget; globe contact taps capped by the
// tier tap budget; a core-to-halo colour ramp; a plasma rig with reduced-motion
// static globe, visibility freeze, tier and settings switching, reset and
// snapshot; and a hash-pinned MIT plasma GLSL snippet. Plain data only: no three
// import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const TIERS = {
  high: { maxFilaments: 20, maxTaps: 80, resolution: 1024 },
  medium: { maxFilaments: 14, maxTaps: 56, resolution: 512 },
  low: { maxFilaments: 8, maxTaps: 32, resolution: 256 },
};

const PLASMA = [
  { at: 0, r: 0.95, g: 0.98, b: 1, a: 1 },
  { at: 0.35, r: 0.72, g: 0.55, b: 1, a: 0.95 },
  { at: 0.7, r: 0.45, g: 0.22, b: 0.95, a: 0.85 },
  { at: 1, r: 0.12, g: 0.06, b: 0.35, a: 0 },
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
  return plasmaSettings(raw);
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

/** Resolve tier budgets for the plasma module; unknown tiers fall back to high. */
export function resolvePlasmaTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxFilaments, maxTaps, resolution } = TIERS[quality];
  return {
    quality,
    maxFilaments,
    maxTaps,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped plasma descriptor: filament density, arc wander, flicker
 * strength, glow falloff and integer seed.
 */
export function plasmaSettings(options = {}) {
  const opts = optionsOf(options, 'plasmaSettings');
  return {
    filament: bounded(opts.filament, 0.55, 0, 1, 'plasmaSettings: filament'),
    wander: bounded(opts.wander, 0.5, 0, 1, 'plasmaSettings: wander'),
    flicker: bounded(opts.flicker, 0.45, 0, 1, 'plasmaSettings: flicker'),
    glow: bounded(opts.glow, 0.6, 0, 1, 'plasmaSettings: glow'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'plasmaSettings: seed'),
  };
}

/**
 * Seeded discharge filaments around the globe. Returns count capped at the tier
 * filament budget, each filament carrying seeded angle, reach, width, wander,
 * energy, phase and speed.
 */
export function dischargeFilaments(options = {}) {
  const opts = optionsOf(options, 'dischargeFilaments');
  const tier = resolvePlasmaTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'dischargeFilaments');
  const time = opts.time === undefined ? 0 : number(opts.time, 'dischargeFilaments: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxFilaments, 12)
    : nonNegative(opts.count, 'dischargeFilaments: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxFilaments);
  const capped = requested > tier.maxFilaments;
  const filaments = [];
  let reachSum = 0;
  let widthSum = 0;
  let wanderSum = 0;
  let energySum = 0;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 7;
    const angle = clamp(
      ((index + 0.2 + hash01(cfg.seed, offset) * 0.6) / count) * Math.PI * 2,
      0,
      Math.PI * 2,
    );
    const reach = 0.35 + hash01(cfg.seed, offset + 1) * 0.55;
    const width = clamp(
      (0.02 + hash01(cfg.seed, offset + 2) * 0.05) * (0.5 + 0.5 * cfg.filament),
      0.01,
      0.08,
    );
    const wander = clamp(
      (0.1 + hash01(cfg.seed, offset + 3) * 0.9) * (0.5 + 0.5 * cfg.wander),
      0,
      1,
    );
    const energy = clamp(
      (0.3 + hash01(cfg.seed, offset + 4) * 0.7) * (0.5 + 0.5 * cfg.flicker),
      0,
      1,
    );
    const phase = hash01(cfg.seed, offset + 5) * Math.PI * 2;
    const speed = 0.5 + hash01(cfg.seed, offset + 6);
    reachSum += reach;
    widthSum += width;
    wanderSum += wander;
    energySum += energy;
    filaments.push({
      index,
      angle,
      reach,
      width,
      wander,
      energy,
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
    maxFilaments: tier.maxFilaments,
    maxTaps: tier.maxTaps,
    resolution: tier.resolution,
    meanReach: count === 0 ? 0 : reachSum / count,
    meanWidth: count === 0 ? 0 : widthSum / count,
    meanWander: count === 0 ? 0 : wanderSum / count,
    meanEnergy: count === 0 ? 0 : energySum / count,
    filaments,
  };
}

/**
 * Globe contact taps along the seeded discharge filaments: each filament yields
 * four taps whose position, radius, intensity and flicker follow the settings,
 * capped by the tier tap budget.
 */
export function globeTaps(options = {}) {
  const opts = optionsOf(options, 'globeTaps');
  const field = dischargeFilaments(opts);
  const tier = resolvePlasmaTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'globeTaps');
  const time = opts.time === undefined ? 0 : number(opts.time, 'globeTaps: time');
  const taps = [];
  let radiusSum = 0;
  let intensitySum = 0;
  for (const filament of field.filaments) {
    for (let slot = 0; slot < 4; slot += 1) {
      if (taps.length >= tier.maxTaps) break;
      const offset = 1000 + filament.index * 7 + slot * 3;
      const u = clamp(
        (slot + 0.5) / 4 + (hash01(cfg.seed, offset) - 0.5) * 0.2,
        0.02,
        0.98,
      );
      const angle = filament.angle + (hash01(cfg.seed, offset + 1) - 0.5) * 0.4 * filament.wander;
      const distance = clamp(filament.reach * u, 0, 1);
      const radius = clamp(
        (0.008 + hash01(cfg.seed, offset + 2) * 0.02) * (0.5 + 0.5 * cfg.glow),
        0.004,
        0.03,
      );
      const lift = clamp(
        0.5 + 0.5 * Math.sin(time * filament.speed + filament.phase + slot * 1.3),
        0,
        1,
      );
      const intensity = clamp(
        filament.energy * (0.5 + 0.5 * lift) * (0.5 + 0.5 * cfg.glow),
        0,
        1,
      );
      radiusSum += radius;
      intensitySum += intensity;
      taps.push({
        index: filament.index * 4 + slot,
        filament: filament.index,
        slot,
        u,
        angle,
        distance,
        radius,
        intensity,
        flicker: lift,
      });
    }
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    filament: cfg.filament,
    wander: cfg.wander,
    flicker: cfg.flicker,
    glow: cfg.glow,
    requested: field.requested,
    count: field.count,
    capped: field.capped,
    maxFilaments: tier.maxFilaments,
    maxTaps: tier.maxTaps,
    resolution: tier.resolution,
    meanReach: field.meanReach,
    meanWidth: field.meanWidth,
    meanWander: field.meanWander,
    meanEnergy: field.meanEnergy,
    meanTapRadius: taps.length === 0 ? 0 : radiusSum / taps.length,
    meanIntensity: taps.length === 0 ? 0 : intensitySum / taps.length,
    taps,
  };
}

/**
 * Plasma colour ramp: interpolates between core, arc, glow and halo stops for a
 * value clamped to [0, 1].
 */
export function plasmaRamp(valueInput) {
  const value = clamp(number(valueInput, 'plasmaRamp: value'), 0, 1);
  let index = PLASMA.length - 2;
  for (let i = 0; i < PLASMA.length - 1; i += 1) {
    if (value <= PLASMA[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = PLASMA[index];
  const high = PLASMA[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (value - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = value <= 0
    ? 'core'
    : value <= 0.35
      ? 'arc'
      : value <= 0.7
        ? 'glow'
        : 'halo';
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
 * Plasma rig: derives the seeded discharge filaments and globe taps at the
 * current time, holds a static globe under reduced motion, freezes while hidden,
 * switches tier and settings, and exposes reset, filaments, taps, snapshot and
 * snippet.
 */
export function createPlasmaRig(options = {}) {
  const opts = optionsOf(options, 'createPlasmaRig');
  let tier = resolvePlasmaTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createPlasmaRig: settings',
  );
  cfg = plasmaSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createPlasmaRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createPlasmaRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createPlasmaRig: time');
  let updates = 0;

  function filaments() {
    return dischargeFilaments({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxFilaments, 12),
      time,
    });
  }

  function tapField(overrides = {}) {
    const extra = optionsOf(overrides, 'createPlasmaRig.tapField');
    return globeTaps({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxFilaments, 12) : extra.count,
    });
  }

  function snapshot() {
    const discharged = tapField();
    return {
      tier: tier.quality,
      maxFilaments: tier.maxFilaments,
      maxTaps: tier.maxTaps,
      resolution: tier.resolution,
      filament: cfg.filament,
      wander: cfg.wander,
      flicker: cfg.flicker,
      glow: cfg.glow,
      seed: cfg.seed,
      time,
      updates,
      filaments: discharged.count,
      taps: discharged.taps.length,
      meanReach: discharged.meanReach,
      meanWidth: discharged.meanWidth,
      meanWander: discharged.meanWander,
      meanEnergy: discharged.meanEnergy,
      meanTapRadius: discharged.meanTapRadius,
      meanIntensity: discharged.meanIntensity,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolvePlasmaTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = plasmaSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createPlasmaRig.update: dt');
    const states = optionsOf(state, 'createPlasmaRig.update');
    if (states.tier !== undefined) {
      tier = resolvePlasmaTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = plasmaSettings(
        optionsOf(states.settings, 'createPlasmaRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createPlasmaRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createPlasmaRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createPlasmaRig.update: time');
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
    const extra = optionsOf(overrides, 'createPlasmaRig.snippet');
    return plasmaSnippet({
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
    filaments,
    tapField,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxFilaments() { return tier.maxFilaments; },
    get maxTaps() { return tier.maxTaps; },
    get resolution() { return tier.resolution; },
    get filament() { return cfg.filament; },
    get wander() { return cfg.wander; },
    get flicker() { return cfg.flicker; },
    get glow() { return cfg.glow; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const PLASMA_GLSL_SHA256 = '18d412abf9ca50b7fc29b9a10ce2e8330483cc9c675d002727b4ebbe3f4dd670';

export const PLASMA_GLSL = String.raw`// Proscenium plasma helper - MIT License
// Seeded discharge filaments, globe contact taps and a core-to-halo ramp.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uFilament;
uniform float uWander;
uniform float uFlicker;
uniform float uGlow;
uniform float uReducedMotion;
varying vec2 vUv;
float plasmaHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float filamentCap = max(float(PLASMA_MAX_FILAMENTS), 1.0);
  float tapCap = max(float(PLASMA_MAX_TAPS), 1.0);
  float filamentCfg = clamp(uFilament, 0.0, 1.0);
  float wanderCfg = clamp(uWander, 0.0, 1.0);
  float flickerCfg = clamp(uFlicker, 0.0, 1.0);
  float glowCfg = clamp(uGlow, 0.0, 1.0);
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float theta = atan(p.y, p.x);
  if (theta < 0.0) theta += 6.2831853;
  float energy = 0.0;
  float nearest = 8.0;
  float tapRadius = 0.0;
  float tapIntensity = 0.0;
  for (float i = 0.0; i < 20.0; i += 1.0) {
    if (i >= filamentCap) break;
    float angle = ((i + 0.2 + plasmaHash(i * 7.0) * 0.6) / filamentCap) * 6.2831853;
    float reach = 0.35 + plasmaHash(i * 7.0 + 1.0) * 0.55;
    float width = clamp((0.02 + plasmaHash(i * 7.0 + 2.0) * 0.05) * (0.5 + 0.5 * filamentCfg), 0.01, 0.08);
    float wander = clamp((0.1 + plasmaHash(i * 7.0 + 3.0) * 0.9) * (0.5 + 0.5 * wanderCfg), 0.0, 1.0);
    float arcEnergy = clamp((0.3 + plasmaHash(i * 7.0 + 4.0) * 0.7) * (0.5 + 0.5 * flickerCfg), 0.0, 1.0);
    float phase = plasmaHash(i * 7.0 + 5.0) * 6.2831853;
    float speed = 0.5 + plasmaHash(i * 7.0 + 6.0);
    float sway = sin(time * speed + phase) * wander * 0.35;
    float delta = atan(sin(theta - (angle + sway)), cos(theta - (angle + sway)));
    float d = abs(delta) * mix(1.0, 0.35, r / max(reach, 0.001));
    float line = 1.0 - smoothstep(width * 0.5, width * 1.5, d);
    float fade = 1.0 - smoothstep(reach * 0.75, reach, r);
    float flicker = 0.6 + 0.4 * sin(time * speed * 6.0 + phase);
    float contribution = line * fade * arcEnergy * mix(1.0, flicker, flickerCfg);
    if (contribution > energy) {
      energy = contribution;
      nearest = d;
      tapRadius = width;
    }
    for (float slot = 0.0; slot < 4.0; slot += 1.0) {
      if (i * 4.0 + slot >= tapCap) break;
      float offset = 1000.0 + i * 7.0 + slot * 3.0;
      float u = clamp((slot + 0.5) / 4.0 + (plasmaHash(offset) - 0.5) * 0.2, 0.02, 0.98);
      float tapAngle = angle + (plasmaHash(offset + 1.0) - 0.5) * 0.4 * wander;
      float distance = clamp(reach * u, 0.0, 1.0);
      vec2 tapCenter = vec2(cos(tapAngle), sin(tapAngle)) * distance;
      float radius = clamp((0.008 + plasmaHash(offset + 2.0) * 0.02) * (0.5 + 0.5 * glowCfg), 0.004, 0.03);
      float lift = clamp(0.5 + 0.5 * sin(time * speed + phase + slot * 1.3), 0.0, 1.0);
      float mask = 1.0 - smoothstep(radius * 0.5, radius, length(p - tapCenter));
      float intensity = arcEnergy * (0.5 + 0.5 * lift) * (0.5 + 0.5 * glowCfg);
      if (mask * intensity > tapIntensity) {
        tapIntensity = mask * intensity;
        tapRadius = max(tapRadius, radius);
      }
    }
  }
  float halo = (1.0 - smoothstep(0.0, 1.15, r)) * 0.35 * (0.5 + 0.5 * glowCfg);
  vec3 core = vec3(0.95, 0.98, 1.0);
  vec3 arc = vec3(0.72, 0.55, 1.0);
  vec3 glow = vec3(0.45, 0.22, 0.95);
  vec3 haloColor = vec3(0.12, 0.06, 0.35);
  float level = clamp(max(energy, tapIntensity), 0.0, 1.0);
  vec3 color = core;
  color = mix(color, arc, smoothstep(0.0, 0.35, level));
  color = mix(color, glow, smoothstep(0.35, 0.7, level + halo * 0.4));
  color = mix(color, haloColor, smoothstep(0.7, 1.0, halo + 0.25 * (1.0 - level)));
  color += vec3(0.9, 0.85, 1.0) * max(energy, tapIntensity) * 0.35;
  float resolution = max(float(PLASMA_RESOLUTION), 1.0);
  float fleck = plasmaHash(floor(vUv.x * resolution) + nearest * 13.0) * 0.015;
  float alpha = clamp(max(energy, tapIntensity) + halo * 0.45, 0.0, 1.0);
  gl_FragColor = vec4(color + fleck, alpha);
}`;

/**
 * Plasma snippet descriptor: tier defines PLASMA_MAX_FILAMENTS,
 * PLASMA_MAX_TAPS and PLASMA_RESOLUTION plus the effective settings defines
 * PLASMA_FILAMENT, PLASMA_WANDER, PLASMA_FLICKER, PLASMA_GLOW and PLASMA_SEED,
 * matching uniforms and a pinned MIT shader hash.
 */
export function plasmaSnippet(options = {}) {
  const opts = optionsOf(options, 'plasmaSnippet');
  const tier = resolvePlasmaTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'plasmaSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'plasmaSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'plasmaSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uFilament: { value: cfg.filament },
    uWander: { value: cfg.wander },
    uFlicker: { value: cfg.flicker },
    uGlow: { value: cfg.glow },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'plasma',
    fragment: PLASMA_GLSL,
    uniforms,
    defines: {
      PLASMA_MAX_FILAMENTS: tier.maxFilaments,
      PLASMA_MAX_TAPS: tier.maxTaps,
      PLASMA_RESOLUTION: tier.resolution,
      PLASMA_FILAMENT: cfg.filament,
      PLASMA_WANDER: cfg.wander,
      PLASMA_FLICKER: cfg.flicker,
      PLASMA_GLOW: cfg.glow,
      PLASMA_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxFilaments: tier.maxFilaments,
    maxTaps: tier.maxTaps,
    resolution: tier.resolution,
    filament: cfg.filament,
    wander: cfg.wander,
    flicker: cfg.flicker,
    glow: cfg.glow,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: PLASMA_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('plasmaSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'plasmaSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'plasmaSnippet.update: seed');
      }
      if (values.filament !== undefined) {
        uniforms.uFilament.value = clamp(number(values.filament, 'plasmaSnippet.update: filament'), 0, 1);
      }
      if (values.wander !== undefined) {
        uniforms.uWander.value = clamp(number(values.wander, 'plasmaSnippet.update: wander'), 0, 1);
      }
      if (values.flicker !== undefined) {
        uniforms.uFlicker.value = clamp(number(values.flicker, 'plasmaSnippet.update: flicker'), 0, 1);
      }
      if (values.glow !== undefined) {
        uniforms.uGlow.value = clamp(number(values.glow, 'plasmaSnippet.update: glow'), 0, 1);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'plasmaSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'plasmaSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
