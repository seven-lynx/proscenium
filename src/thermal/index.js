// Opt-in thermal imaging module: tier sample, hotspot and resolution budgets;
// validated and clamped gain, bias, range, contrast, noise and seed
// descriptors; seeded temperature samples capped by the tier sample budget;
// hotspot peaks capped by the tier hotspot budget; a cold-to-white false
// colour ramp; a thermal rig with reduced-motion static thermograph, visibility
// freeze, tier and settings switching, reset and snapshot; and a hash-pinned
// MIT thermal GLSL snippet.
// Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const TIERS = {
  high: { maxSamples: 64, maxHotspots: 8, resolution: 1024 },
  medium: { maxSamples: 32, maxHotspots: 6, resolution: 512 },
  low: { maxSamples: 16, maxHotspots: 4, resolution: 256 },
};

const RAMP = [
  { at: 0, r: 0.02, g: 0.02, b: 0.1, a: 0.6 },
  { at: 0.35, r: 0.35, g: 0.05, b: 0.38, a: 0.75 },
  { at: 0.7, r: 0.95, g: 0.32, b: 0.08, a: 0.9 },
  { at: 1, r: 1, g: 0.96, b: 0.72, a: 1 },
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
  return thermalSettings(raw);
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

/** Resolve tier budgets for the thermal module; unknown tiers fall back to high. */
export function resolveThermalTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxSamples, maxHotspots, resolution } = TIERS[quality];
  return {
    quality,
    maxSamples,
    maxHotspots,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped thermal descriptor: gain, bias, range, contrast,
 * noise and integer seed.
 */
export function thermalSettings(options = {}) {
  const opts = optionsOf(options, 'thermalSettings');
  return {
    gain: bounded(opts.gain, 1, 0, 3, 'thermalSettings: gain'),
    bias: bounded(opts.bias, 0, -1, 1, 'thermalSettings: bias'),
    range: bounded(opts.range, 1, 0, 2, 'thermalSettings: range'),
    contrast: bounded(opts.contrast, 1, 0, 2, 'thermalSettings: contrast'),
    noise: bounded(opts.noise, 0.3, 0, 1, 'thermalSettings: noise'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'thermalSettings: seed'),
  };
}

/**
 * Seeded temperature samples in a unit square. Returns count capped at the
 * tier sample budget, each sample carrying seeded position, phase, speed,
 * ambient base, pulse wave, raw level and temperature clamped to [0, 1].
 */
export function temperatureField(options = {}) {
  const opts = optionsOf(options, 'temperatureField');
  const tier = resolveThermalTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'temperatureField');
  const time = opts.time === undefined ? 0 : number(opts.time, 'temperatureField: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxSamples, 32)
    : nonNegative(opts.count, 'temperatureField: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxSamples);
  const capped = requested > tier.maxSamples;
  const samples = [];
  let sum = 0;
  let peak = 0;
  for (let index = 0; index < count; index += 1) {
    const x = hash01(cfg.seed, index * 6) * 2 - 1;
    const y = hash01(cfg.seed, index * 6 + 1) * 2 - 1;
    const phase = hash01(cfg.seed, index * 6 + 2) * Math.PI * 2;
    const speed = 0.8 + hash01(cfg.seed, index * 6 + 3) * 0.8;
    const base = 0.15 + 0.45 * hash01(cfg.seed, index * 6 + 4);
    const jitter = hash01(cfg.seed, index * 6 + 5) * 2 - 1;
    const wave = 0.5 + 0.5 * Math.sin(time * speed + phase);
    const level = cfg.bias
      + (base + 0.35 * wave + cfg.noise * 0.1 * jitter) * cfg.gain * cfg.range;
    const temperature = clamp(0.5 + (level - 0.5) * cfg.contrast, 0, 1);
    sum += temperature;
    peak = Math.max(peak, temperature);
    samples.push({
      index,
      x,
      y,
      phase,
      speed,
      base,
      jitter,
      wave,
      level,
      temperature,
    });
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    requested,
    count,
    capped,
    maxSamples: tier.maxSamples,
    maxHotspots: tier.maxHotspots,
    resolution: tier.resolution,
    meanTemperature: count === 0 ? 0 : sum / count,
    peakTemperature: peak,
    samples,
  };
}

/**
 * Ranked hotspot peaks over the seeded temperature field: the hottest samples
 * capped by the tier hotspot budget, each with its rank, index, position and
 * temperature, plus the overall count, mean and peak temperature.
 */
export function hotspotPeaks(options = {}) {
  const opts = optionsOf(options, 'hotspotPeaks');
  const tier = resolveThermalTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'hotspotPeaks');
  const time = opts.time === undefined ? 0 : number(opts.time, 'hotspotPeaks: time');
  const fieldOptions = { tier: tier.quality, settings: cfg, time };
  if (opts.count !== undefined) {
    fieldOptions.count = nonNegative(opts.count, 'hotspotPeaks: count');
  }
  const field = temperatureField(fieldOptions);
  const ranked = [...field.samples].sort(
    (a, b) => b.temperature - a.temperature || a.index - b.index,
  );
  const limit = Math.min(tier.maxHotspots, ranked.length);
  const hotspots = [];
  for (let rank = 0; rank < limit; rank += 1) {
    const sample = ranked[rank];
    hotspots.push({
      rank,
      index: sample.index,
      x: sample.x,
      y: sample.y,
      temperature: sample.temperature,
    });
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    requested: field.requested,
    count: field.count,
    capped: field.capped,
    maxSamples: tier.maxSamples,
    maxHotspots: tier.maxHotspots,
    resolution: tier.resolution,
    meanTemperature: field.meanTemperature,
    peakTemperature: field.peakTemperature,
    hotspots,
  };
}

/**
 * False-colour thermal ramp: interpolates between cold, plasma, ember and
 * white-hot stops for a temperature value clamped to [0, 1].
 */
export function thermalRamp(valueInput) {
  const value = clamp(number(valueInput, 'thermalRamp: value'), 0, 1);
  let index = RAMP.length - 2;
  for (let i = 0; i < RAMP.length - 1; i += 1) {
    if (value <= RAMP[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = RAMP[index];
  const high = RAMP[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (value - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = value <= 0
    ? 'cold'
    : value <= 0.35
      ? 'plasma'
      : value <= 0.7
        ? 'ember'
        : 'white-hot';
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
 * Thermal rig: derives the seeded temperature field and hotspot peaks at the
 * current time, holds a static thermograph under reduced motion, freezes while
 * hidden, switches tier and settings, and exposes reset, field, hotspots,
 * snapshot and snippet.
 */
export function createThermalRig(options = {}) {
  const opts = optionsOf(options, 'createThermalRig');
  let tier = resolveThermalTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createThermalRig: settings',
  );
  cfg = thermalSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createThermalRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createThermalRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createThermalRig: time');
  let updates = 0;

  function field() {
    return temperatureField({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxSamples, 32),
      time,
    });
  }

  function hotspotsOf(overrides = {}) {
    const extra = optionsOf(overrides, 'createThermalRig.hotspots');
    return hotspotPeaks({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxSamples, 32) : extra.count,
    });
  }

  function snapshot() {
    const fieldState = field();
    const peakState = hotspotsOf({ count: fieldState.count });
    return {
      tier: tier.quality,
      maxSamples: tier.maxSamples,
      maxHotspots: tier.maxHotspots,
      resolution: tier.resolution,
      gain: cfg.gain,
      bias: cfg.bias,
      range: cfg.range,
      contrast: cfg.contrast,
      noise: cfg.noise,
      seed: cfg.seed,
      time,
      updates,
      samples: fieldState.count,
      hotspots: peakState.hotspots.length,
      meanTemperature: fieldState.meanTemperature,
      peakTemperature: fieldState.peakTemperature,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveThermalTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = thermalSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createThermalRig.update: dt');
    const states = optionsOf(state, 'createThermalRig.update');
    if (states.tier !== undefined) {
      tier = resolveThermalTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = thermalSettings(
        optionsOf(states.settings, 'createThermalRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createThermalRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createThermalRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createThermalRig.update: time');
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
    const extra = optionsOf(overrides, 'createThermalRig.snippet');
    return thermalSnippet({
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
    field,
    hotspots: hotspotsOf,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxSamples() { return tier.maxSamples; },
    get maxHotspots() { return tier.maxHotspots; },
    get resolution() { return tier.resolution; },
    get gain() { return cfg.gain; },
    get bias() { return cfg.bias; },
    get range() { return cfg.range; },
    get contrast() { return cfg.contrast; },
    get noise() { return cfg.noise; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const THERMAL_GLSL_SHA256 = '0a1564c0ed5591f310cf0bfea7cb178a01e9a83eae7bf448b6a88b82f755bc24';

export const THERMAL_GLSL = String.raw`// Proscenium thermal helper - MIT License
// Seeded temperature samples, hotspot peaks and a cold-to-white false-colour ramp.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uGain;
uniform float uBias;
uniform float uRange;
uniform float uContrast;
uniform float uNoise;
uniform float uReducedMotion;
varying vec2 vUv;
float thermalHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float samples = max(float(THERMAL_MAX_SAMPLES), 1.0);
  float hotspots = max(float(THERMAL_MAX_HOTSPOTS), 1.0);
  float gain = clamp(uGain, 0.0, 3.0);
  float bias = clamp(uBias, -1.0, 1.0);
  float heatRange = clamp(uRange, 0.0, 2.0);
  float contrast = clamp(uContrast, 0.0, 2.0);
  float noise = clamp(uNoise, 0.0, 1.0);
  vec2 p = vUv * 2.0 - 1.0;
  float nearest = 8.0;
  float cell = 0.0;
  for (float i = 0.0; i < 64.0; i += 1.0) {
    if (i >= samples) break;
    vec2 site = vec2(thermalHash(i * 6.0 + 1.0), thermalHash(i * 6.0 + 2.0)) * 2.0 - 1.0;
    float d = length(p - site);
    if (d < nearest) {
      nearest = d;
      cell = i;
    }
  }
  float phase = thermalHash(cell * 6.0 + 3.0) * 6.2831853;
  float speed = 0.8 + thermalHash(cell * 6.0 + 4.0) * 0.8;
  float base = 0.15 + 0.45 * thermalHash(cell * 6.0 + 5.0);
  float jitter = thermalHash(cell * 6.0 + 6.0) * 2.0 - 1.0;
  float wave = 0.5 + 0.5 * sin(time * speed + phase);
  float level = bias + (base + 0.35 * wave + noise * 0.1 * jitter) * gain * heatRange;
  float temperature = clamp(0.5 + (level - 0.5) * contrast, 0.0, 1.0);
  float peak = smoothstep(0.62, 0.92, temperature) * (0.65 + 0.35 * thermalHash(floor(hotspots)));
  float glow = clamp(1.0 - nearest * 0.7, 0.0, 1.0) * peak;
  temperature = clamp(temperature + glow * 0.15, 0.0, 1.0);
  vec3 cold = vec3(0.02, 0.02, 0.10);
  vec3 plasma = vec3(0.35, 0.05, 0.38);
  vec3 ember = vec3(0.95, 0.32, 0.08);
  vec3 whiteHot = vec3(1.0, 0.96, 0.72);
  vec3 color = mix(cold, plasma, smoothstep(0.0, 0.35, temperature));
  color = mix(color, ember, smoothstep(0.35, 0.7, temperature));
  color = mix(color, whiteHot, smoothstep(0.7, 1.0, temperature));
  float resolution = max(float(THERMAL_RESOLUTION), 1.0);
  float grain = thermalHash(floor(vUv.x * resolution) + cell) * 0.015;
  float alpha = clamp(0.6 + 0.4 * temperature, 0.0, 1.0);
  gl_FragColor = vec4(color + grain, alpha);
}`;

/**
 * Thermal snippet descriptor: tier defines THERMAL_MAX_SAMPLES,
 * THERMAL_MAX_HOTSPOTS and THERMAL_RESOLUTION plus the effective settings
 * defines THERMAL_GAIN, THERMAL_BIAS, THERMAL_RANGE, THERMAL_CONTRAST,
 * THERMAL_NOISE and THERMAL_SEED, matching uniforms and a pinned MIT shader
 * hash.
 */
export function thermalSnippet(options = {}) {
  const opts = optionsOf(options, 'thermalSnippet');
  const tier = resolveThermalTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'thermalSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'thermalSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'thermalSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uGain: { value: cfg.gain },
    uBias: { value: cfg.bias },
    uRange: { value: cfg.range },
    uContrast: { value: cfg.contrast },
    uNoise: { value: cfg.noise },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'thermal',
    fragment: THERMAL_GLSL,
    uniforms,
    defines: {
      THERMAL_MAX_SAMPLES: tier.maxSamples,
      THERMAL_MAX_HOTSPOTS: tier.maxHotspots,
      THERMAL_RESOLUTION: tier.resolution,
      THERMAL_GAIN: cfg.gain,
      THERMAL_BIAS: cfg.bias,
      THERMAL_RANGE: cfg.range,
      THERMAL_CONTRAST: cfg.contrast,
      THERMAL_NOISE: cfg.noise,
      THERMAL_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxSamples: tier.maxSamples,
    maxHotspots: tier.maxHotspots,
    resolution: tier.resolution,
    gain: cfg.gain,
    bias: cfg.bias,
    range: cfg.range,
    contrast: cfg.contrast,
    noise: cfg.noise,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: THERMAL_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('thermalSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'thermalSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'thermalSnippet.update: seed');
      }
      if (values.gain !== undefined) {
        uniforms.uGain.value = clamp(number(values.gain, 'thermalSnippet.update: gain'), 0, 3);
      }
      if (values.bias !== undefined) {
        uniforms.uBias.value = clamp(number(values.bias, 'thermalSnippet.update: bias'), -1, 1);
      }
      if (values.range !== undefined) {
        uniforms.uRange.value = clamp(number(values.range, 'thermalSnippet.update: range'), 0, 2);
      }
      if (values.contrast !== undefined) {
        uniforms.uContrast.value = clamp(
          number(values.contrast, 'thermalSnippet.update: contrast'),
          0,
          2,
        );
      }
      if (values.noise !== undefined) {
        uniforms.uNoise.value = clamp(number(values.noise, 'thermalSnippet.update: noise'), 0, 1);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'thermalSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'thermalSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
