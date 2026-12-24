// Opt-in jellyfish bell and tentacle module: tier pulse, tentacle and
// resolution budgets; validated and clamped pulse, drift, tentacle, glow and
// seed descriptors; seeded bell-pulse contraction and radius; seeded tentacle
// segment sway and tip offsets; a deep-to-cyan glow ramp; a jelly rig with
// reduced-motion static pose, visibility freeze, tier and settings switching,
// reset and snapshot; and a hash-pinned MIT jelly GLSL snippet.
// Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const SEGMENTS = 6;

const TIERS = {
  high: { maxPulses: 96, maxTentacles: 12, resolution: 2048 },
  medium: { maxPulses: 64, maxTentacles: 8, resolution: 1024 },
  low: { maxPulses: 32, maxTentacles: 5, resolution: 512 },
};

const RAMP = [
  { at: 0, r: 0.01, g: 0.03, b: 0.12, a: 0.2 },
  { at: 0.35, r: 0.02, g: 0.28, b: 0.55, a: 0.5 },
  { at: 0.7, r: 0.1, g: 0.7, b: 0.85, a: 0.8 },
  { at: 1, r: 0.75, g: 0.95, b: 1, a: 1 },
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
  return jellySettings(raw);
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

/** Resolve tier budgets for the jelly module; unknown tiers fall back to high. */
export function resolveJellyTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxPulses, maxTentacles, resolution } = TIERS[quality];
  return {
    quality,
    maxPulses,
    maxTentacles,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped jelly descriptor: bell pulse strength, drift, tentacle
 * sway, glow intensity and integer seed.
 */
export function jellySettings(options = {}) {
  const opts = optionsOf(options, 'jellySettings');
  return {
    pulse: bounded(opts.pulse, 1, 0, 3, 'jellySettings: pulse'),
    drift: bounded(opts.drift, 0.6, 0, 3, 'jellySettings: drift'),
    tentacle: bounded(opts.tentacle, 0.8, 0, 2, 'jellySettings: tentacle'),
    glow: bounded(opts.glow, 0.9, 0, 2, 'jellySettings: glow'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'jellySettings: seed'),
  };
}

/**
 * Seeded bell pulses. Returns count capped at the tier pulse budget, each
 * pulse carrying a seeded phase in [0, 2pi], period in [1.2, 2.4], size in
 * [0.5, 1], a pulse-clamped contraction and the contracted bell radius.
 */
export function bellPulse(options = {}) {
  const opts = optionsOf(options, 'bellPulse');
  const tier = resolveJellyTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'bellPulse');
  const time = opts.time === undefined ? 0 : number(opts.time, 'bellPulse: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxPulses, 32)
    : nonNegative(opts.count, 'bellPulse: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxPulses);
  const capped = requested > tier.maxPulses;
  const pulses = [];
  for (let index = 0; index < count; index += 1) {
    const phase = hash01(cfg.seed, index * 4) * Math.PI * 2;
    const period = 1.2 + hash01(cfg.seed, index * 4 + 1) * 1.2;
    const size = 0.5 + hash01(cfg.seed, index * 4 + 2) * 0.5;
    const wave = 0.5 + 0.5 * Math.sin(time * (Math.PI * 2 / period) + phase);
    const contraction = clamp(wave * cfg.pulse, 0, 1);
    const radius = size * (1 - 0.22 * contraction);
    pulses.push({ index, phase, period, size, contraction, radius });
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    requested,
    count,
    capped,
    maxPulses: tier.maxPulses,
    maxTentacles: tier.maxTentacles,
    resolution: tier.resolution,
    pulses,
  };
}

/**
 * Seeded tentacle segments. Returns count capped at the tier tentacle budget,
 * each tentacle carrying a seeded base x in [-0.4, 0.4], length in [0.4, 1.2],
 * phase, speed and six hanging segments whose sway offsets widen toward the
 * tip; the tip x, y and offset are exposed separately.
 */
export function tentacleSway(options = {}) {
  const opts = optionsOf(options, 'tentacleSway');
  const tier = resolveJellyTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'tentacleSway');
  const time = opts.time === undefined ? 0 : number(opts.time, 'tentacleSway: time');
  const requestedRaw = opts.count === undefined
    ? tier.maxTentacles
    : nonNegative(opts.count, 'tentacleSway: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxTentacles);
  const capped = requested > tier.maxTentacles;
  const tentacles = [];
  for (let index = 0; index < count; index += 1) {
    const phase = hash01(cfg.seed, index * 5) * Math.PI * 2;
    const base = (hash01(cfg.seed, index * 5 + 1) * 2 - 1) * 0.4;
    const length = 0.4 + hash01(cfg.seed, index * 5 + 2) * 0.8;
    const speed = 1.2 + hash01(cfg.seed, index * 5 + 3) * 0.8;
    const driftX = Math.sin(phase + time * 0.6) * cfg.drift * 0.08;
    const originX = base + driftX;
    const segments = [];
    for (let k = 0; k < SEGMENTS; k += 1) {
      const t = (k + 1) / SEGMENTS;
      const offset = Math.sin(phase + time * speed * (0.5 + 0.5 * cfg.drift) - t * 2.2)
        * cfg.tentacle
        * t
        * 0.3;
      segments.push({ index: k, t, x: originX + offset, y: -length * t, offset });
    }
    const tip = segments[SEGMENTS - 1];
    tentacles.push({
      index,
      phase,
      baseX: originX,
      length,
      speed,
      segments,
      tipX: tip.x,
      tipY: tip.y,
      offset: tip.offset,
    });
  }
  return {
    tier: tier.quality,
    time,
    seed: cfg.seed,
    requested,
    count,
    capped,
    segments: SEGMENTS,
    maxPulses: tier.maxPulses,
    maxTentacles: tier.maxTentacles,
    resolution: tier.resolution,
    tentacles,
  };
}

/**
 * Glow colour ramp: interpolates between dark, deep, cyan and bioluminescent
 * stops for a glow value clamped to [0, 1].
 */
export function glowRamp(glowInput) {
  const glow = clamp(number(glowInput, 'glowRamp: glow'), 0, 1);
  let index = RAMP.length - 2;
  for (let i = 0; i < RAMP.length - 1; i += 1) {
    if (glow <= RAMP[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = RAMP[index];
  const high = RAMP[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (glow - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = glow <= 0
    ? 'dark'
    : glow <= 0.35
      ? 'deep'
      : glow <= 0.7
        ? 'cyan'
        : 'biolum';
  return {
    glow,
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
 * Jelly rig: derives seeded bell pulses and tentacle sway at the current time,
 * holds a static pose under reduced motion, freezes while hidden, switches
 * tier and settings, and exposes reset, tentacles, snapshot and snippet.
 */
export function createJellyRig(options = {}) {
  const opts = optionsOf(options, 'createJellyRig');
  let tier = resolveJellyTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(opts.settings === undefined ? {} : opts.settings, 'createJellyRig: settings');
  cfg = jellySettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createJellyRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createJellyRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createJellyRig: time');
  let updates = 0;

  function bells() {
    return bellPulse({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxPulses, 32),
      time,
    });
  }

  function sway() {
    return tentacleSway({
      tier: tier.quality,
      settings: cfg,
      count: tier.maxTentacles,
      time,
    });
  }

  function snapshot() {
    const pulseState = bells();
    const swayState = sway();
    const bellCount = pulseState.count;
    const contraction = bellCount === 0
      ? 0
      : pulseState.pulses.reduce((sum, pulse) => sum + pulse.contraction, 0) / bellCount;
    const radius = bellCount === 0
      ? 0
      : pulseState.pulses.reduce((sum, pulse) => sum + pulse.radius, 0) / bellCount;
    let segments = 0;
    let maxSway = 0;
    for (const tentacle of swayState.tentacles) {
      segments += tentacle.segments.length;
      for (const segment of tentacle.segments) {
        maxSway = Math.max(maxSway, Math.abs(segment.offset));
      }
    }
    return {
      tier: tier.quality,
      maxPulses: tier.maxPulses,
      maxTentacles: tier.maxTentacles,
      resolution: tier.resolution,
      pulse: cfg.pulse,
      drift: cfg.drift,
      tentacle: cfg.tentacle,
      glow: cfg.glow,
      seed: cfg.seed,
      time,
      updates,
      bells: bellCount,
      tentacles: swayState.count,
      segments,
      contraction,
      radius,
      maxSway,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveJellyTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = jellySettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createJellyRig.update: dt');
    const states = optionsOf(state, 'createJellyRig.update');
    if (states.tier !== undefined) {
      tier = resolveJellyTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = jellySettings(optionsOf(states.settings, 'createJellyRig.update: settings'));
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createJellyRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createJellyRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createJellyRig.update: time');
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

  function tentacles(overrides = {}) {
    const extra = optionsOf(overrides, 'createJellyRig.tentacles');
    return tentacleSway({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? tier.maxTentacles : extra.count,
    });
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createJellyRig.snippet');
    return jellySnippet({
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
    tentacles,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxPulses() { return tier.maxPulses; },
    get maxTentacles() { return tier.maxTentacles; },
    get resolution() { return tier.resolution; },
    get pulse() { return cfg.pulse; },
    get drift() { return cfg.drift; },
    get tentacle() { return cfg.tentacle; },
    get glow() { return cfg.glow; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const JELLY_GLSL_SHA256 = '07650432cfb944d73545e392f1f2fec4c6efc4cd33a49596b9be6d656d963e87';

export const JELLY_GLSL = String.raw`// Proscenium jelly helper - MIT License
// Seeded bell-pulse contraction, tentacle sway and deep-to-cyan glow ramp.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uPulse;
uniform float uDrift;
uniform float uTentacle;
uniform float uGlow;
uniform float uReducedMotion;
varying vec2 vUv;
float jellyHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float pulses = max(float(JELLY_MAX_PULSES), 1.0);
  float tentacles = max(float(JELLY_MAX_TENTACLES), 1.0);
  float pulse = clamp(uPulse, 0.0, 3.0);
  float drift = clamp(uDrift, 0.0, 3.0);
  float sway = clamp(uTentacle, 0.0, 2.0);
  float glow = clamp(uGlow, 0.0, 2.0);
  float column = floor(vUv.x * tentacles);
  float across = fract(vUv.x * tentacles) - 0.5;
  float seed = jellyHash(column + 1.0);
  float phase = jellyHash(column + 5.0) * 6.2831853;
  float length = mix(0.45, 1.15, jellyHash(column + 9.0));
  float baseX = (jellyHash(column + 3.0) * 2.0 - 1.0) * 0.4;
  float down = clamp((1.0 - vUv.y) / max(length, 0.1), 0.0, 1.0);
  float wave = sin(phase + time * 1.6 * (0.5 + 0.5 * drift) - down * 2.2) * sway * down * 0.3;
  float driftX = sin(phase + time * 0.6) * drift * 0.08;
  float centerX = baseX + driftX + wave;
  float width = mix(0.12, 0.03, down);
  float body = smoothstep(width, 0.0, abs(across - centerX));
  float mask = step(0.0, vUv.y) * step(vUv.y, length);
  float beat = clamp((0.5 + 0.5 * sin(time * 2.0 + phase)) * pulse, 0.0, 1.0);
  float bellY = 0.86 + beat * 0.06;
  float bellWidth = mix(0.18, 0.08, beat);
  float bell = smoothstep(bellWidth, 0.0, distance(vec2(across, vUv.y), vec2(0.0, bellY)));
  float pulseId = floor(vUv.y * pulses);
  float shimmer = jellyHash(pulseId + column * 13.0 + floor(time * 8.0)) * 0.05;
  vec3 dark = vec3(0.01, 0.03, 0.12);
  vec3 deep = vec3(0.02, 0.28, 0.55);
  vec3 cyan = vec3(0.10, 0.70, 0.85);
  vec3 biolum = vec3(0.75, 0.95, 1.0);
  float level = clamp(glow * 0.5 + beat * 0.35 + shimmer, 0.0, 1.0);
  vec3 color = mix(dark, deep, smoothstep(0.0, 0.35, level));
  color = mix(color, cyan, smoothstep(0.35, 0.7, level));
  color = mix(color, biolum, smoothstep(0.7, 1.0, level));
  float alpha = clamp(max(body * mask, bell) * (0.35 + 0.65 * level), 0.0, 1.0);
  float resolution = max(float(JELLY_RESOLUTION), 1.0);
  float grain = jellyHash(floor(vUv.x * resolution) + column) * 0.02;
  gl_FragColor = vec4(color + grain, alpha);
}`;

/**
 * Jelly snippet descriptor: tier defines JELLY_MAX_PULSES, JELLY_MAX_TENTACLES
 * and JELLY_RESOLUTION plus the effective settings defines JELLY_PULSE,
 * JELLY_DRIFT, JELLY_TENTACLE, JELLY_GLOW and JELLY_SEED, matching uniforms
 * and a pinned MIT shader hash.
 */
export function jellySnippet(options = {}) {
  const opts = optionsOf(options, 'jellySnippet');
  const tier = resolveJellyTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'jellySnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'jellySnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'jellySnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uPulse: { value: cfg.pulse },
    uDrift: { value: cfg.drift },
    uTentacle: { value: cfg.tentacle },
    uGlow: { value: cfg.glow },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'jelly',
    fragment: JELLY_GLSL,
    uniforms,
    defines: {
      JELLY_MAX_PULSES: tier.maxPulses,
      JELLY_MAX_TENTACLES: tier.maxTentacles,
      JELLY_RESOLUTION: tier.resolution,
      JELLY_PULSE: cfg.pulse,
      JELLY_DRIFT: cfg.drift,
      JELLY_TENTACLE: cfg.tentacle,
      JELLY_GLOW: cfg.glow,
      JELLY_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxPulses: tier.maxPulses,
    maxTentacles: tier.maxTentacles,
    resolution: tier.resolution,
    pulse: cfg.pulse,
    drift: cfg.drift,
    tentacle: cfg.tentacle,
    glow: cfg.glow,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: JELLY_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('jellySnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'jellySnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'jellySnippet.update: seed');
      }
      if (values.pulse !== undefined) {
        uniforms.uPulse.value = clamp(number(values.pulse, 'jellySnippet.update: pulse'), 0, 3);
      }
      if (values.drift !== undefined) {
        uniforms.uDrift.value = clamp(number(values.drift, 'jellySnippet.update: drift'), 0, 3);
      }
      if (values.tentacle !== undefined) {
        uniforms.uTentacle.value = clamp(
          number(values.tentacle, 'jellySnippet.update: tentacle'),
          0,
          2,
        );
      }
      if (values.glow !== undefined) {
        uniforms.uGlow.value = clamp(number(values.glow, 'jellySnippet.update: glow'), 0, 2);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'jellySnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'jellySnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
