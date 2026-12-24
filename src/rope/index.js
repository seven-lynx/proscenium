// Opt-in rope and cable simulation module: tier segment, point, iteration and
// resolution budgets; validated and clamped segments, length, gravity, wind,
// damping, iterations, stiffness, thickness, pinStart and pinEnd descriptors;
// deterministic rest points with pinned endpoints capped by the tier segment
// budget; a deterministic verlet solver with gravity, wind, damping and
// distance-constraint relaxation capped by the tier point and iteration
// budgets; a rig with reduced-motion rest pose, visibility freeze, tier and
// settings switching, reset and snapshot; and a hash-pinned MIT rope GLSL
// snippet. Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { maxSegments: 64, maxPoints: 65, maxIterations: 8, resolution: 2048 },
  medium: { maxSegments: 32, maxPoints: 33, maxIterations: 5, resolution: 1024 },
  low: { maxSegments: 16, maxPoints: 17, maxIterations: 3, resolution: 512 },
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
  if (!finite(value) || value < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
  }
  return value;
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

function vector3(value, name) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw TYPE(`${name} must be a three-number array`);
  }
  return value.map((entry, index) => number(entry, `${name}[${index}]`));
}

function bounded(value, fallback, min, max, name) {
  return value === undefined ? fallback : clamp(number(value, name), min, max);
}

function boundedInteger(value, fallback, min, max, name) {
  return value === undefined ? fallback : Math.round(clamp(number(value, name), min, max));
}

function windOf(value, fallback, name) {
  if (value === undefined) return [...fallback];
  return vector3(value, name).map((entry) => clamp(entry, -100, 100));
}

/** Resolve tier budgets for a rope; unknown tiers fall back to high. */
export function resolveRopeTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxSegments, maxPoints, maxIterations, resolution } = TIERS[quality];
  return { quality, maxSegments, maxPoints, maxIterations, resolution, enabled: true };
}

/**
 * Validated and clamped rope descriptor: segment count, rope length, gravity,
 * wind vector, damping, solver iterations, constraint stiffness, thickness and
 * pinned endpoints. Numeric fields clamp to safe ranges, segment and iteration
 * counts round to whole values, and non-number values throw.
 */
export function ropeSettings(options = {}) {
  const opts = optionsOf(options, 'ropeSettings');
  return {
    segments: boundedInteger(opts.segments, 12, 2, 128, 'ropeSettings: segments'),
    length: bounded(opts.length, 4, 0.1, 100, 'ropeSettings: length'),
    gravity: bounded(opts.gravity, 9.8, 0, 100, 'ropeSettings: gravity'),
    wind: windOf(opts.wind, [0, 0, 0], 'ropeSettings: wind'),
    damping: bounded(opts.damping, 0.99, 0, 1, 'ropeSettings: damping'),
    iterations: boundedInteger(opts.iterations, 8, 1, 32, 'ropeSettings: iterations'),
    stiffness: bounded(opts.stiffness, 1, 0, 1, 'ropeSettings: stiffness'),
    thickness: bounded(opts.thickness, 0.04, 0, 1, 'ropeSettings: thickness'),
    pinStart: opts.pinStart === undefined
      ? true
      : booleanOf(opts.pinStart, 'ropeSettings: pinStart'),
    pinEnd: opts.pinEnd === undefined
      ? true
      : booleanOf(opts.pinEnd, 'ropeSettings: pinEnd'),
  };
}

/**
 * Deterministic rope rest pose: segments capped by the tier segment budget,
 * points spaced evenly along x from -length / 2 to length / 2, zero velocity
 * and pinned start and end points according to the settings. Returns the
 * points and the effective tier and settings fields.
 */
export function ropeRest(options = {}) {
  const opts = optionsOf(options, 'ropeRest');
  const tier = resolveRopeTier(opts.tier === undefined ? 'high' : opts.tier);
  const raw = opts.settings === undefined
    ? opts
    : optionsOf(opts.settings, 'ropeRest: settings');
  const cfg = ropeSettings(raw);
  const segments = Math.min(cfg.segments, tier.maxSegments);
  const segmentLength = cfg.length / segments;
  const half = cfg.length / 2;
  const points = [];
  for (let index = 0; index <= segments; index += 1) {
    const x = -half + index * segmentLength;
    const pinned = (index === 0 && cfg.pinStart) || (index === segments && cfg.pinEnd);
    points.push({ index, x, y: 0, z: 0, px: x, py: 0, pz: 0, pinned });
  }
  return {
    tier: tier.quality,
    maxSegments: tier.maxSegments,
    maxPoints: tier.maxPoints,
    maxIterations: tier.maxIterations,
    resolution: tier.resolution,
    segments,
    count: points.length,
    length: cfg.length,
    segmentLength,
    gravity: cfg.gravity,
    wind: [...cfg.wind],
    damping: cfg.damping,
    iterations: Math.min(cfg.iterations, tier.maxIterations),
    stiffness: cfg.stiffness,
    thickness: cfg.thickness,
    pinStart: cfg.pinStart,
    pinEnd: cfg.pinEnd,
    points,
  };
}

function pointList(points, name) {
  if (!Array.isArray(points) || points.length < 2) {
    throw TYPE(`${name}: points must be an array of at least 2 points`);
  }
  return points.map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw TYPE(`${name}: points[${index}] must be an object`);
    }
    const x = number(entry.x, `${name}: points[${index}].x`);
    const y = number(entry.y, `${name}: points[${index}].y`);
    const z = number(entry.z, `${name}: points[${index}].z`);
    const px = entry.px === undefined ? x : number(entry.px, `${name}: points[${index}].px`);
    const py = entry.py === undefined ? y : number(entry.py, `${name}: points[${index}].py`);
    const pz = entry.pz === undefined ? z : number(entry.pz, `${name}: points[${index}].pz`);
    const pinned = entry.pinned === undefined
      ? false
      : booleanOf(entry.pinned, `${name}: points[${index}].pinned`);
    return { index, x, y, z, px, py, pz, pinned };
  });
}

/**
 * One deterministic verlet step: non-pinned points integrate velocity from
 * position minus previous position, damped and accelerated by wind minus
 * gravity, then distance constraints relax each segment toward its rest length
 * for up to the tier iteration budget while pinned points stay fixed. dt is
 * clamped at 0.05 s, points are capped by the tier point budget, and the input
 * is never mutated.
 */
export function stepRope(points, dt = 0, options = {}) {
  const list = pointList(points, 'stepRope');
  const opts = optionsOf(options, 'stepRope');
  const tier = resolveRopeTier(opts.tier === undefined ? 'high' : opts.tier);
  const raw = opts.settings === undefined
    ? opts
    : optionsOf(opts.settings, 'stepRope: settings');
  const cfg = ropeSettings(raw);
  const seconds = nonNegative(dt, 'stepRope: dt');
  const step = Math.min(seconds, 0.05);
  const capped = list.length > tier.maxPoints;
  const nodes = list.slice(0, tier.maxPoints).map((node) => ({ ...node }));
  const segments = nodes.length - 1;
  const restLength = cfg.length / segments;
  const iterations = Math.min(cfg.iterations, tier.maxIterations);
  const ax = cfg.wind[0];
  const ay = cfg.wind[1] - cfg.gravity;
  const az = cfg.wind[2];
  const dt2 = step * step;

  for (const node of nodes) {
    if (node.pinned) {
      node.px = node.x;
      node.py = node.y;
      node.pz = node.z;
      continue;
    }
    const vx = (node.x - node.px) * cfg.damping;
    const vy = (node.y - node.py) * cfg.damping;
    const vz = (node.z - node.pz) * cfg.damping;
    node.px = node.x;
    node.py = node.y;
    node.pz = node.z;
    node.x += vx + ax * dt2;
    node.y += vy + ay * dt2;
    node.z += vz + az * dt2;
  }

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    for (let index = 0; index < nodes.length - 1; index += 1) {
      const a = nodes[index];
      const b = nodes[index + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance < 1e-9) continue;
      const diff = ((distance - restLength) / distance) * cfg.stiffness;
      const wa = a.pinned ? 0 : (b.pinned ? 1 : 0.5);
      const wb = b.pinned ? 0 : (a.pinned ? 1 : 0.5);
      a.x += dx * diff * wa;
      a.y += dy * diff * wa;
      a.z += dz * diff * wa;
      b.x -= dx * diff * wb;
      b.y -= dy * diff * wb;
      b.z -= dz * diff * wb;
    }
  }

  return {
    tier: tier.quality,
    maxSegments: tier.maxSegments,
    maxPoints: tier.maxPoints,
    maxIterations: tier.maxIterations,
    resolution: tier.resolution,
    segments,
    count: nodes.length,
    length: cfg.length,
    segmentLength: restLength,
    gravity: cfg.gravity,
    wind: [...cfg.wind],
    damping: cfg.damping,
    iterations,
    stiffness: cfg.stiffness,
    thickness: cfg.thickness,
    pinStart: cfg.pinStart,
    pinEnd: cfg.pinEnd,
    dt: step,
    capped,
    points: nodes.map((node) => ({ ...node })),
  };
}

export const ROPE_GLSL_SHA256 = '576190172e4d1de76298794f0acd638cf8be2cfd5765a111dce50fcd21bc9721';

export const ROPE_GLSL = String.raw`// Proscenium rope helper - MIT License
// Deterministic verlet rope sag with pinned-endpoint falloff and thickness shading.
precision highp float;
uniform float uLength;
uniform float uGravity;
uniform vec3 uWind;
uniform float uDamping;
uniform float uStiffness;
uniform float uThickness;
uniform float uReducedMotion;
varying vec2 vUv;
float ropePinFalloff(float along) {
  return sin(clamp(along, 0.0, 1.0) * 3.14159265);
}
void main() {
  float maxSegments = max(float(ROPE_MAX_SEGMENTS), 2.0);
  float maxPoints = max(float(ROPE_MAX_POINTS), 3.0);
  float maxIterations = max(float(ROPE_MAX_ITERATIONS), 1.0);
  float resolution = max(float(ROPE_RESOLUTION), 1.0);
  float segments = clamp(float(ROPE_SEGMENTS), 2.0, maxSegments);
  float length = clamp(mix(float(ROPE_LENGTH), uLength, step(0.0, uLength)), 0.1, 100.0);
  float gravity = clamp(mix(float(ROPE_GRAVITY), uGravity, step(0.0, uGravity)), 0.0, 100.0);
  float damping = clamp(mix(float(ROPE_DAMPING), uDamping, step(0.0, uDamping)), 0.0, 1.0);
  float iterations = clamp(float(ROPE_ITERATIONS), 1.0, maxIterations);
  float stiffness = clamp(mix(float(ROPE_STIFFNESS), uStiffness, step(0.0, uStiffness)), 0.0, 1.0);
  float thickness = clamp(mix(float(ROPE_THICKNESS), uThickness, step(0.0, uThickness)), 0.0, 1.0);
  float staticMode = clamp(step(0.5, uReducedMotion), 0.0, 1.0);
  vec3 wind = clamp(uWind, vec3(-100.0), vec3(100.0));
  float along = clamp(vUv.x, 0.0, 1.0);
  float falloff = ropePinFalloff(along);
  float segmentLength = max(length / max(segments, 1.0), 0.0001);
  float sag = gravity * falloff * falloff * segmentLength / max(damping * stiffness * maxIterations, 0.0001);
  sag *= 1.0 - staticMode;
  float lean = wind.x * falloff * falloff * (1.0 - staticMode) * 0.001;
  vec2 uv = vec2(clamp(along + lean, 0.0, 1.0), clamp(vUv.y + sag * 0.01, 0.0, 1.0));
  float halfWidth = max(thickness * falloff / max(resolution * 0.001, 1.0), 0.0001);
  float edge = smoothstep(0.0, halfWidth, abs(vUv.y - 0.5));
  float pointShare = clamp(maxPoints / max(maxSegments + 1.0, 1.0), 0.0, 1.0);
  gl_FragColor = vec4(vec3(along, pointShare, iterations / max(maxIterations, 1.0)), 1.0 - edge, clamp(1.0 - edge, 0.0, 1.0));
}`;

/**
 * Rope snippet descriptor: tier defines ROPE_MAX_SEGMENTS, ROPE_MAX_POINTS,
 * ROPE_MAX_ITERATIONS and ROPE_RESOLUTION plus the effective settings defines
 * ROPE_SEGMENTS, ROPE_LENGTH, ROPE_GRAVITY, ROPE_DAMPING, ROPE_ITERATIONS,
 * ROPE_STIFFNESS and ROPE_THICKNESS, matching uniforms and a pinned MIT shader
 * hash.
 */
export function ropeSnippet(options = {}) {
  const opts = optionsOf(options, 'ropeSnippet');
  const tier = resolveRopeTier(opts.tier === undefined ? 'high' : opts.tier);
  const raw = opts.settings === undefined
    ? opts
    : optionsOf(opts.settings, 'ropeSnippet: settings');
  const cfg = ropeSettings(raw);
  const segments = Math.min(cfg.segments, tier.maxSegments);
  const iterations = Math.min(cfg.iterations, tier.maxIterations);
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'ropeSnippet: reducedMotion');
  const uniforms = {
    uLength: { value: cfg.length },
    uGravity: { value: cfg.gravity },
    uWind: { value: [...cfg.wind] },
    uDamping: { value: cfg.damping },
    uStiffness: { value: cfg.stiffness },
    uThickness: { value: cfg.thickness },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'rope',
    fragment: ROPE_GLSL,
    uniforms,
    defines: {
      ROPE_MAX_SEGMENTS: tier.maxSegments,
      ROPE_MAX_POINTS: tier.maxPoints,
      ROPE_MAX_ITERATIONS: tier.maxIterations,
      ROPE_RESOLUTION: tier.resolution,
      ROPE_SEGMENTS: segments,
      ROPE_LENGTH: cfg.length,
      ROPE_GRAVITY: cfg.gravity,
      ROPE_DAMPING: cfg.damping,
      ROPE_ITERATIONS: iterations,
      ROPE_STIFFNESS: cfg.stiffness,
      ROPE_THICKNESS: cfg.thickness,
    },
    tier: tier.quality,
    maxSegments: tier.maxSegments,
    maxPoints: tier.maxPoints,
    maxIterations: tier.maxIterations,
    resolution: tier.resolution,
    segments,
    length: cfg.length,
    gravity: cfg.gravity,
    wind: [...cfg.wind],
    damping: cfg.damping,
    iterations,
    stiffness: cfg.stiffness,
    thickness: cfg.thickness,
    pinStart: cfg.pinStart,
    pinEnd: cfg.pinEnd,
    reducedMotion,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: ROPE_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('ropeSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'ropeSnippet.update');
      if (values.length !== undefined) {
        uniforms.uLength.value = clamp(
          number(values.length, 'ropeSnippet.update: length'),
          0.1,
          100,
        );
      }
      if (values.gravity !== undefined) {
        uniforms.uGravity.value = clamp(
          number(values.gravity, 'ropeSnippet.update: gravity'),
          0,
          100,
        );
      }
      if (values.wind !== undefined) {
        uniforms.uWind.value = vector3(values.wind, 'ropeSnippet.update: wind')
          .map((entry) => clamp(entry, -100, 100));
      }
      if (values.damping !== undefined) {
        uniforms.uDamping.value = clamp(
          number(values.damping, 'ropeSnippet.update: damping'),
          0,
          1,
        );
      }
      if (values.stiffness !== undefined) {
        uniforms.uStiffness.value = clamp(
          number(values.stiffness, 'ropeSnippet.update: stiffness'),
          0,
          1,
        );
      }
      if (values.thickness !== undefined) {
        uniforms.uThickness.value = clamp(
          number(values.thickness, 'ropeSnippet.update: thickness'),
          0,
          1,
        );
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'ropeSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}

/**
 * Rope rig: holds a verlet rope at the tier-capped rest pose, steps it toward
 * gravity and wind while visible and not under reduced motion, resolves back
 * to the static rest pose under reduced motion, freezes while hidden, switches
 * tier and settings on update or through setters, and exposes reset, snapshot
 * and a rope snippet.
 */
export function createRopeRig(options = {}) {
  const opts = optionsOf(options, 'createRopeRig');
  let tier = resolveRopeTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = ropeSettings(opts.settings === undefined
    ? {}
    : optionsOf(opts.settings, 'createRopeRig: settings'));
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createRopeRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createRopeRig: visible');
  let elapsed = 0;

  function restPoints() {
    return ropeRest({ tier: tier.quality, settings: cfg }).points;
  }

  let points = restPoints();

  function snapshot() {
    const segments = points.length - 1;
    return {
      tier: tier.quality,
      maxSegments: tier.maxSegments,
      maxPoints: tier.maxPoints,
      maxIterations: tier.maxIterations,
      resolution: tier.resolution,
      segments,
      count: points.length,
      length: cfg.length,
      segmentLength: cfg.length / segments,
      gravity: cfg.gravity,
      wind: [...cfg.wind],
      damping: cfg.damping,
      iterations: Math.min(cfg.iterations, tier.maxIterations),
      stiffness: cfg.stiffness,
      thickness: cfg.thickness,
      pinStart: cfg.pinStart,
      pinEnd: cfg.pinEnd,
      elapsed,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      rest: reducedMotion,
      points: points.map((point) => ({ ...point })),
    };
  }

  function setTier(nextTier) {
    tier = resolveRopeTier(nextTier);
    points = restPoints();
    return { ...tier };
  }

  function setSettings(next) {
    cfg = ropeSettings(next);
    points = restPoints();
    return { ...cfg, wind: [...cfg.wind] };
  }

  function reset() {
    elapsed = 0;
    points = restPoints();
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createRopeRig.update: dt');
    const states = optionsOf(state, 'createRopeRig.update');
    let rebuild = false;
    if (states.tier !== undefined) {
      tier = resolveRopeTier(states.tier);
      rebuild = true;
    }
    if (states.settings !== undefined) {
      cfg = ropeSettings(optionsOf(states.settings, 'createRopeRig.update: settings'));
      rebuild = true;
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createRopeRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createRopeRig.update: visible');
    }
    if (rebuild) points = restPoints();
    if (reducedMotion) {
      points = restPoints();
      return snapshot();
    }
    if (!visible) return snapshot();
    elapsed += Math.min(seconds, 0.05);
    points = stepRope(points, seconds, { tier: tier.quality, settings: cfg }).points;
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createRopeRig.snippet');
    return ropeSnippet({
      tier: tier.quality,
      ...cfg,
      wind: [...cfg.wind],
      reducedMotion,
      ...extra,
    });
  }

  return {
    setTier,
    setSettings,
    reset,
    update,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxSegments() { return tier.maxSegments; },
    get maxPoints() { return tier.maxPoints; },
    get maxIterations() { return tier.maxIterations; },
    get resolution() { return tier.resolution; },
    get segments() { return points.length - 1; },
    get count() { return points.length; },
    get length() { return cfg.length; },
    get gravity() { return cfg.gravity; },
    get wind() { return [...cfg.wind]; },
    get damping() { return cfg.damping; },
    get iterations() { return Math.min(cfg.iterations, tier.maxIterations); },
    get stiffness() { return cfg.stiffness; },
    get thickness() { return cfg.thickness; },
    get pinStart() { return cfg.pinStart; },
    get pinEnd() { return cfg.pinEnd; },
    get elapsed() { return elapsed; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
    get points() { return points.map((point) => ({ ...point })); },
  };
}
