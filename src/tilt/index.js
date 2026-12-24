// Opt-in device tilt and gyro parallax module: tier sample, tilt and resolution
// budgets; validated and clamped range, strength, damping, dead-zone and depth
// descriptors; a calibrated beta/gamma offset with dead-zone and range
// clamping; a depth-scaled parallax resolver capped by the tier tilt budget; a
// smoothed tilt rig with reduced-motion static framing, visibility freeze,
// tier and settings switching, reset and snapshot; and a hash-pinned MIT tilt
// GLSL snippet. Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const EPSILON = 1e-6;

const TIERS = {
  high: { maxSamples: 64, maxTilt: 0.12, resolution: 2048 },
  medium: { maxSamples: 32, maxTilt: 0.08, resolution: 1024 },
  low: { maxSamples: 16, maxTilt: 0.04, resolution: 512 },
};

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

function settingsOf(options, name) {
  const raw = options.settings === undefined
    ? options
    : optionsOf(options.settings, `${name}: settings`);
  return tiltSettings(raw);
}

function orientationOf(value, name) {
  if (Array.isArray(value)) {
    if (value.length < 2) {
      throw TYPE(`${name} must have a beta and a gamma`);
    }
    return {
      beta: number(value[0], `${name}[0]`),
      gamma: number(value[1], `${name}[1]`),
      baselineBeta: 0,
      baselineGamma: 0,
    };
  }
  if (value === null || typeof value !== 'object') {
    throw TYPE(`${name} must be a [beta, gamma] pair or an object with beta and gamma`);
  }
  return {
    beta: number(value.beta, `${name}.beta`),
    gamma: number(value.gamma, `${name}.gamma`),
    baselineBeta: value.baselineBeta === undefined
      ? 0
      : number(value.baselineBeta, `${name}.baselineBeta`),
    baselineGamma: value.baselineGamma === undefined
      ? 0
      : number(value.baselineGamma, `${name}.baselineGamma`),
  };
}

function offsetOf(value, name) {
  if (Array.isArray(value)) {
    if (value.length < 2) {
      throw TYPE(`${name} must have an x and a y`);
    }
    return {
      x: number(value[0], `${name}[0]`),
      y: number(value[1], `${name}[1]`),
    };
  }
  if (value === null || typeof value !== 'object') {
    throw TYPE(`${name} must be an [x, y] pair or an object with x and y`);
  }
  return {
    x: number(value.x, `${name}.x`),
    y: number(value.y, `${name}.y`),
  };
}

function deadZoneValue(value, zone) {
  const size = Math.abs(value);
  if (size <= zone) return 0;
  const scaled = (size - zone) / Math.max(1 - zone, EPSILON);
  return Math.sign(value) * Math.min(1, scaled);
}

/** Resolve tier budgets for the tilt module; unknown tiers fall back to high. */
export function resolveTiltTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxSamples, maxTilt, resolution } = TIERS[quality];
  return {
    quality,
    maxSamples,
    maxTilt,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped tilt descriptor: full-scale range in degrees, parallax
 * strength, damping time constant, normalized dead zone and parallax depth.
 * Numeric fields clamp to safe ranges and non-number values throw.
 */
export function tiltSettings(options = {}) {
  const opts = optionsOf(options, 'tiltSettings');
  return {
    range: bounded(opts.range, 30, 5, 90, 'tiltSettings: range'),
    strength: bounded(opts.strength, 1, 0, 4, 'tiltSettings: strength'),
    damping: bounded(opts.damping, 0.18, 0.02, 2, 'tiltSettings: damping'),
    deadZone: bounded(opts.deadZone, 0.05, 0, 0.5, 'tiltSettings: deadZone'),
    depth: bounded(opts.depth, 0.5, 0, 4, 'tiltSettings: depth'),
  };
}

/**
 * Resolve a calibrated normalized tilt offset. The input is a [beta, gamma]
 * pair or an object with beta and gamma in degrees plus optional baselines;
 * gamma drives x and beta drives y, both divided by the full-scale range and
 * clamped to [-1, 1]. Values inside the dead zone become 0 and the remaining
 * band rescales to [-1, 1].
 */
export function tiltOffset(tiltInput, options = {}) {
  const opts = optionsOf(options, 'tiltOffset');
  const tier = resolveTiltTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'tiltOffset');
  const raw = orientationOf(tiltInput, 'tiltOffset: tilt');
  const baselineBeta = opts.baselineBeta === undefined
    ? raw.baselineBeta
    : number(opts.baselineBeta, 'tiltOffset: baselineBeta');
  const baselineGamma = opts.baselineGamma === undefined
    ? raw.baselineGamma
    : number(opts.baselineGamma, 'tiltOffset: baselineGamma');
  const rawX = clamp((raw.gamma - baselineGamma) / cfg.range, -1, 1);
  const rawY = clamp((raw.beta - baselineBeta) / cfg.range, -1, 1);
  const x = deadZoneValue(rawX, cfg.deadZone);
  const y = deadZoneValue(rawY, cfg.deadZone);
  const magnitude = Math.min(1, Math.sqrt(x * x + y * y));
  return {
    tier: tier.quality,
    x,
    y,
    rawX,
    rawY,
    magnitude,
    active: magnitude > EPSILON,
    beta: raw.beta,
    gamma: raw.gamma,
    baselineBeta,
    baselineGamma,
    deadZone: cfg.deadZone,
    range: cfg.range,
    maxSamples: tier.maxSamples,
    maxTilt: tier.maxTilt,
    resolution: tier.resolution,
  };
}

/**
 * Scale a normalized tilt offset to a parallax vector. The offset is clamped
 * to [-1, 1] per axis, multiplied by depth and strength, and the vector length
 * is capped at the tier tilt budget.
 */
export function tiltParallax(offsetInput, options = {}) {
  const opts = optionsOf(options, 'tiltParallax');
  const tier = resolveTiltTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'tiltParallax');
  const offset = offsetOf(offsetInput, 'tiltParallax: offset');
  const depth = opts.depth === undefined
    ? cfg.depth
    : nonNegative(opts.depth, 'tiltParallax: depth');
  const rawX = clamp(offset.x, -1, 1) * depth * cfg.strength;
  const rawY = clamp(offset.y, -1, 1) * depth * cfg.strength;
  const rawMagnitude = Math.sqrt(rawX * rawX + rawY * rawY);
  const capped = rawMagnitude > tier.maxTilt;
  const scale = capped ? tier.maxTilt / rawMagnitude : 1;
  return {
    tier: tier.quality,
    x: rawX * scale,
    y: rawY * scale,
    rawX,
    rawY,
    magnitude: Math.min(rawMagnitude, tier.maxTilt),
    depth,
    strength: cfg.strength,
    maxTilt: tier.maxTilt,
    capped,
    maxSamples: tier.maxSamples,
    resolution: tier.resolution,
  };
}

/**
 * Tilt rig: eases a calibrated device tilt offset toward its target, keeps a
 * capped history of smoothed samples, holds the neutral pose under reduced
 * motion, freezes while hidden, switches tier and settings, and exposes reset,
 * parallax, historySamples, snapshot and a tilt snippet.
 */
export function createTiltRig(options = {}) {
  const opts = optionsOf(options, 'createTiltRig');
  let tier = resolveTiltTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = tiltSettings(opts.settings === undefined
    ? {}
    : optionsOf(opts.settings, 'createTiltRig: settings'));
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createTiltRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createTiltRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createTiltRig: time');
  let beta = opts.beta === undefined ? 0 : number(opts.beta, 'createTiltRig: beta');
  let gamma = opts.gamma === undefined ? 0 : number(opts.gamma, 'createTiltRig: gamma');
  let baselineBeta = opts.baselineBeta === undefined
    ? 0
    : number(opts.baselineBeta, 'createTiltRig: baselineBeta');
  let baselineGamma = opts.baselineGamma === undefined
    ? 0
    : number(opts.baselineGamma, 'createTiltRig: baselineGamma');
  let targetX = 0;
  let targetY = 0;
  let updates = 0;

  function refreshTarget() {
    const offset = tiltOffset({ beta, gamma }, {
      tier: tier.quality,
      settings: cfg,
      baselineBeta,
      baselineGamma,
    });
    targetX = offset.x;
    targetY = offset.y;
  }

  refreshTarget();

  let x = reducedMotion ? 0 : targetX;
  let y = reducedMotion ? 0 : targetY;
  let history = [{ x, y }];

  function pushHistory() {
    history.push({ x, y });
    if (history.length > tier.maxSamples) {
      history = history.slice(history.length - tier.maxSamples);
    }
  }

  function snapshot() {
    return {
      tier: tier.quality,
      maxSamples: tier.maxSamples,
      maxTilt: tier.maxTilt,
      resolution: tier.resolution,
      range: cfg.range,
      strength: cfg.strength,
      damping: cfg.damping,
      deadZone: cfg.deadZone,
      depth: cfg.depth,
      beta,
      gamma,
      baselineBeta,
      baselineGamma,
      x,
      y,
      targetX,
      targetY,
      offset: Math.sqrt((targetX - x) * (targetX - x) + (targetY - y) * (targetY - y)),
      time,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      updates,
      history: history.length,
    };
  }

  function setTier(nextTier) {
    tier = resolveTiltTier(nextTier);
    if (history.length > tier.maxSamples) {
      history = history.slice(history.length - tier.maxSamples);
    }
    return { ...tier };
  }

  function setSettings(next) {
    cfg = tiltSettings(next);
    refreshTarget();
    if (reducedMotion) {
      x = 0;
      y = 0;
      history = [{ x, y }];
    }
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    refreshTarget();
    x = reducedMotion ? 0 : targetX;
    y = reducedMotion ? 0 : targetY;
    history = [{ x, y }];
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createTiltRig.update: dt');
    const states = optionsOf(state, 'createTiltRig.update');
    if (states.tier !== undefined) {
      tier = resolveTiltTier(states.tier);
      if (history.length > tier.maxSamples) {
        history = history.slice(history.length - tier.maxSamples);
      }
    }
    if (states.settings !== undefined) {
      cfg = tiltSettings(optionsOf(states.settings, 'createTiltRig.update: settings'));
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createTiltRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createTiltRig.update: visible');
    }
    if (states.beta !== undefined) {
      beta = number(states.beta, 'createTiltRig.update: beta');
    }
    if (states.gamma !== undefined) {
      gamma = number(states.gamma, 'createTiltRig.update: gamma');
    }
    if (states.baselineBeta !== undefined) {
      baselineBeta = number(states.baselineBeta, 'createTiltRig.update: baselineBeta');
    }
    if (states.baselineGamma !== undefined) {
      baselineGamma = number(states.baselineGamma, 'createTiltRig.update: baselineGamma');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createTiltRig.update: time');
    }
    refreshTarget();
    if (reducedMotion) {
      time = 0;
      x = 0;
      y = 0;
      history = [{ x, y }];
    } else if (visible) {
      const step = Math.min(seconds, 0.05);
      const blend = 1 - Math.exp(-step / cfg.damping);
      x += (targetX - x) * blend;
      y += (targetY - y) * blend;
      time += step;
      updates += 1;
      pushHistory();
    }
    return snapshot();
  }

  function parallax(overrides = {}) {
    const extra = optionsOf(overrides, 'createTiltRig.parallax');
    return tiltParallax([x, y], {
      tier: tier.quality,
      settings: cfg,
      ...extra,
    });
  }

  function historySamples(overrides = {}) {
    const extra = optionsOf(overrides, 'createTiltRig.historySamples');
    const source = extra.points === undefined ? history : extra.points;
    if (!Array.isArray(source)) {
      throw TYPE('createTiltRig.historySamples: points must be an array');
    }
    const parsed = source.map((point, index) => offsetOf(
      point,
      `createTiltRig.historySamples: points[${index}]`,
    ));
    const capped = parsed.length > tier.maxSamples;
    const kept = capped ? parsed.slice(parsed.length - tier.maxSamples) : parsed;
    return {
      tier: tier.quality,
      maxSamples: tier.maxSamples,
      requested: parsed.length,
      count: kept.length,
      capped,
      samples: kept,
    };
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createTiltRig.snippet');
    return tiltSnippet({
      tier: tier.quality,
      ...cfg,
      x,
      y,
      beta,
      gamma,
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
    parallax,
    historySamples,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxSamples() { return tier.maxSamples; },
    get maxTilt() { return tier.maxTilt; },
    get resolution() { return tier.resolution; },
    get range() { return cfg.range; },
    get strength() { return cfg.strength; },
    get damping() { return cfg.damping; },
    get deadZone() { return cfg.deadZone; },
    get depth() { return cfg.depth; },
    get beta() { return beta; },
    get gamma() { return gamma; },
    get baselineBeta() { return baselineBeta; },
    get baselineGamma() { return baselineGamma; },
    get x() { return x; },
    get y() { return y; },
    get targetX() { return targetX; },
    get targetY() { return targetY; },
    get time() { return time; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
    get updates() { return updates; },
  };
}

export const TILT_GLSL_SHA256 = '2c89aa7cc71ecd285ca982e3890fd1c191715fd59d5450325008e70c3722fa3d';

export const TILT_GLSL = String.raw`// Proscenium tilt helper - MIT License
// Device-tilt parallax offset with dead zone, depth scaling and reduced-motion rest pose.
precision highp float;
uniform vec2 uTilt;
uniform float uRange;
uniform float uStrength;
uniform float uDamping;
uniform float uDeadZone;
uniform float uDepth;
uniform float uTime;
uniform float uReducedMotion;
varying vec2 vUv;
float tiltHash(float n) {
  return fract(sin(n * 127.1) * 43758.5453123);
}
float tiltDeadZone(float value, float zone) {
  float a = abs(value);
  if (a <= zone) return 0.0;
  return sign(value) * clamp((a - zone) / max(1.0 - zone, 0.0001), 0.0, 1.0);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  vec2 tilt = vec2(
    tiltDeadZone(clamp(uTilt.x, -1.0, 1.0), clamp(uDeadZone, 0.0, 0.5)),
    tiltDeadZone(clamp(uTilt.y, -1.0, 1.0), clamp(uDeadZone, 0.0, 0.5))
  );
  float depth = clamp(uDepth, 0.0, 4.0) * clamp(uRange, 5.0, 90.0) / 90.0;
  float strength = clamp(uStrength, 0.0, 4.0);
  vec2 parallax = tilt * depth * strength * (1.0 - staticFrame);
  float maxTilt = float(TILT_MAX_TILT);
  float mag = length(parallax);
  parallax *= mag > maxTilt ? maxTilt / max(mag, 0.0001) : 1.0;
  float samples = max(float(TILT_MAX_SAMPLES), 1.0);
  float index = floor(vUv.x * samples);
  float along = fract(vUv.x * samples);
  float angle = index * 0.37 + time * 0.6 * (1.0 - staticFrame);
  vec2 orbit = vec2(cos(angle), sin(angle)) * 0.05 * (1.0 - along);
  float ring = smoothstep(0.03, 0.0, distance(vUv, 0.5 + parallax * 0.5 + orbit));
  float damping = clamp(uDamping, 0.02, 2.0);
  float grain = tiltHash(floor(vUv.y * max(float(TILT_RESOLUTION), 1.0))) * 0.004;
  float response = clamp(1.0 / (1.0 + damping * samples), 0.0, 1.0);
  float alpha = clamp(max(ring, length(parallax) * 0.5), 0.0, 1.0) * (1.0 - staticFrame * 0.75);
  gl_FragColor = vec4(alpha, response, length(parallax) + grain, 1.0);
}`;

/**
 * Tilt snippet descriptor: tier defines TILT_MAX_SAMPLES, TILT_MAX_TILT and
 * TILT_RESOLUTION plus the effective settings defines TILT_RANGE,
 * TILT_STRENGTH, TILT_DAMPING, TILT_DEADZONE and TILT_DEPTH, matching
 * uniforms and a pinned MIT shader hash.
 */
export function tiltSnippet(options = {}) {
  const opts = optionsOf(options, 'tiltSnippet');
  const tier = resolveTiltTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'tiltSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'tiltSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'tiltSnippet: time');
  let px = 0;
  let py = 0;
  if (opts.tilt !== undefined) {
    const tilt = offsetOf(opts.tilt, 'tiltSnippet: tilt');
    px = tilt.x;
    py = tilt.y;
  }
  if (opts.x !== undefined) px = number(opts.x, 'tiltSnippet: x');
  if (opts.y !== undefined) py = number(opts.y, 'tiltSnippet: y');
  const uniforms = {
    uTilt: { value: [px, py] },
    uRange: { value: cfg.range },
    uStrength: { value: cfg.strength },
    uDamping: { value: cfg.damping },
    uDeadZone: { value: cfg.deadZone },
    uDepth: { value: cfg.depth },
    uTime: { value: time },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'tilt',
    fragment: TILT_GLSL,
    uniforms,
    defines: {
      TILT_MAX_SAMPLES: tier.maxSamples,
      TILT_MAX_TILT: tier.maxTilt,
      TILT_RESOLUTION: tier.resolution,
      TILT_RANGE: cfg.range,
      TILT_STRENGTH: cfg.strength,
      TILT_DAMPING: cfg.damping,
      TILT_DEADZONE: cfg.deadZone,
      TILT_DEPTH: cfg.depth,
    },
    tier: tier.quality,
    maxSamples: tier.maxSamples,
    maxTilt: tier.maxTilt,
    resolution: tier.resolution,
    range: cfg.range,
    strength: cfg.strength,
    damping: cfg.damping,
    deadZone: cfg.deadZone,
    depth: cfg.depth,
    tilt: [px, py],
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: TILT_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('tiltSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'tiltSnippet.update');
      if (values.tilt !== undefined) {
        const tilt = offsetOf(values.tilt, 'tiltSnippet.update: tilt');
        uniforms.uTilt.value = [tilt.x, tilt.y];
      }
      if (values.x !== undefined) {
        uniforms.uTilt.value = [
          number(values.x, 'tiltSnippet.update: x'),
          uniforms.uTilt.value[1],
        ];
      }
      if (values.y !== undefined) {
        uniforms.uTilt.value = [
          uniforms.uTilt.value[0],
          number(values.y, 'tiltSnippet.update: y'),
        ];
      }
      if (values.range !== undefined) {
        uniforms.uRange.value = clamp(
          number(values.range, 'tiltSnippet.update: range'),
          5,
          90,
        );
      }
      if (values.strength !== undefined) {
        uniforms.uStrength.value = clamp(
          number(values.strength, 'tiltSnippet.update: strength'),
          0,
          4,
        );
      }
      if (values.damping !== undefined) {
        uniforms.uDamping.value = clamp(
          number(values.damping, 'tiltSnippet.update: damping'),
          0.02,
          2,
        );
      }
      if (values.deadZone !== undefined) {
        uniforms.uDeadZone.value = clamp(
          number(values.deadZone, 'tiltSnippet.update: deadZone'),
          0,
          0.5,
        );
      }
      if (values.depth !== undefined) {
        uniforms.uDepth.value = clamp(
          number(values.depth, 'tiltSnippet.update: depth'),
          0,
          4,
        );
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'tiltSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'tiltSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
