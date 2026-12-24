// Opt-in reflection probes and capture module: tier probe, mip and resolution
// budgets; validated and clamped intensity, roughness, resolution and clipping
// descriptors; deterministic cube-face capture coordinates for a direction;
// clamped roughness mip filtering and resolution selection; a six-face capture
// pass descriptor; and a capped-probe rig with eased intensity, reduced-motion
// static probe, visibility freeze and tier switching. Plain data only: no three
// import, no GL calls and no DOM listeners.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { probeCap: 6, mipLevels: 8, resolutionScale: 1 },
  medium: { probeCap: 3, mipLevels: 6, resolutionScale: 0.5 },
  low: { probeCap: 1, mipLevels: 4, resolutionScale: 0.25 },
};

const FACE_DIRECTIONS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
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

function positive(value, name) {
  if (!finite(value) || value <= 0) {
    throw TYPE(`${name} must be a finite number above 0`);
  }
  return value;
}

function nonNegative(value, name) {
  if (!finite(value) || value < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
  }
  return value;
}

function range(value, min, max, name) {
  number(value, name);
  return clamp(value, min, max);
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
  if (Array.isArray(value)) {
    if (value.length !== 3) throw TYPE(`${name} must be a three-number vector`);
    return value.map((entry, index) => number(entry, `${name}[${index}]`));
  }
  if (value !== null && typeof value === 'object') {
    return [
      number(value.x, `${name}.x`),
      number(value.y, `${name}.y`),
      number(value.z, `${name}.z`),
    ];
  }
  throw TYPE(`${name} must be a three-number vector`);
}

/** Resolve tier budgets for reflection probes; unknown tiers fall back to high. */
export function resolveProbeTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { probeCap, mipLevels, resolutionScale } = TIERS[quality];
  return { quality, probeCap, mipLevels, resolutionScale, enabled: true };
}

/**
 * Validated probe descriptor: intensity, roughness, resolution, near and far
 * clipping planes, and capture and update flags. Numeric fields clamp to a safe
 * range and boolean fields throw on non-boolean values.
 */
export function probeSettings(options = {}) {
  const opts = optionsOf(options, 'probeSettings');
  const intensity = opts.intensity === undefined
    ? 1
    : range(opts.intensity, 0, 4, 'probeSettings: intensity');
  const roughness = opts.roughness === undefined
    ? 0.5
    : range(opts.roughness, 0, 1, 'probeSettings: roughness');
  const resolution = opts.resolution === undefined
    ? 256
    : range(opts.resolution, 16, 1024, 'probeSettings: resolution');
  const near = opts.near === undefined ? 0.1 : range(opts.near, 0, 1000, 'probeSettings: near');
  const far = opts.far === undefined ? 100 : range(opts.far, 0, 10000, 'probeSettings: far');
  if (far <= near) {
    throw TYPE('probeSettings: far must be greater than near');
  }
  const capture = opts.capture === undefined ? true : booleanOf(opts.capture, 'probeSettings: capture');
  const update = opts.update === undefined ? true : booleanOf(opts.update, 'probeSettings: update');
  return { intensity, roughness, resolution, near, far, capture, update };
}

/**
 * Deterministic cube-face capture lookup: the major axis of the normalized
 * direction selects face 0..5 (+X, -X, +Y, -Y, +Z, -Z) and the two minor axes
 * map to u and v in [0, 1]. Ties favour x, then y, then z.
 */
export function cubeCaptureFace(direction) {
  const [x, y, z] = vector3(direction, 'cubeCaptureFace: direction');
  const length = Math.hypot(x, y, z);
  if (length === 0) {
    throw TYPE('cubeCaptureFace: direction must be non-zero');
  }
  const nx = x / length;
  const ny = y / length;
  const nz = z / length;
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  const az = Math.abs(nz);
  let face;
  let axis;
  let sign;
  let major;
  let sc;
  let tc;
  if (ax >= ay && ax >= az) {
    face = nx >= 0 ? 0 : 1;
    axis = 'x';
    sign = nx >= 0 ? 1 : -1;
    major = ax;
    sc = nx >= 0 ? -nz : nz;
    tc = -ny;
  } else if (ay >= ax && ay >= az) {
    face = ny >= 0 ? 2 : 3;
    axis = 'y';
    sign = ny >= 0 ? 1 : -1;
    major = ay;
    sc = nx;
    tc = ny >= 0 ? nz : -nz;
  } else {
    face = nz >= 0 ? 4 : 5;
    axis = 'z';
    sign = nz >= 0 ? 1 : -1;
    major = az;
    sc = nz >= 0 ? nx : -nx;
    tc = -ny;
  }
  const u = clamp((sc / major + 1) / 2, 0, 1);
  const v = clamp((tc / major + 1) / 2, 0, 1);
  return {
    face,
    axis,
    sign,
    u,
    v,
    direction: [nx + 0, ny + 0, nz + 0],
  };
}

/**
 * Roughness mip filtering: maps clamped roughness in [0, 1] to a fractional mip
 * level across the tier's mip chain, the integer mip level and blend factor,
 * and the matching filtered resolution for a base resolution.
 */
export function roughnessMip(roughness, options = {}) {
  const opts = optionsOf(options, 'roughnessMip');
  const r = range(roughness, 0, 1, 'roughnessMip: roughness');
  const tier = resolveProbeTier(opts.tier === undefined ? 'high' : opts.tier);
  const baseResolution = opts.resolution === undefined
    ? 256
    : range(opts.resolution, 16, 1024, 'roughnessMip: resolution');
  const maxMip = tier.mipLevels - 1;
  const mip = r * maxMip;
  const mipLevel = Math.min(Math.floor(mip), maxMip);
  const blend = mip - mipLevel;
  const resolution = Math.max(1, Math.round(baseResolution / 2 ** mipLevel));
  return {
    tier: tier.quality,
    roughness: r,
    mip,
    mipLevel,
    blend,
    mipLevels: tier.mipLevels,
    resolution,
    baseResolution,
  };
}

/**
 * Probe capture pass descriptor: the tier budgets, the six cube face capture
 * directions, the roughness-filtered mip and resolution, clipping planes,
 * intensity, capture and update flags, and a reduced-motion flag. No GL calls.
 */
export function probePass(options = {}) {
  const opts = optionsOf(options, 'probePass');
  const tier = resolveProbeTier(opts.tier === undefined ? 'high' : opts.tier);
  const settings = probeSettings({
    intensity: opts.intensity,
    roughness: opts.roughness,
    resolution: opts.resolution,
    near: opts.near,
    far: opts.far,
    capture: opts.capture,
    update: opts.update,
  });
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'probePass: reducedMotion');
  const mip = roughnessMip(settings.roughness, {
    tier: tier.quality,
    resolution: settings.resolution,
  });
  const faceSize = Math.max(1, Math.round(settings.resolution * tier.resolutionScale));
  const faces = FACE_DIRECTIONS.map((direction) => {
    const captured = cubeCaptureFace(direction);
    return {
      face: captured.face,
      axis: captured.axis,
      sign: captured.sign,
      direction: captured.direction,
    };
  });
  return {
    name: 'probe',
    kind: 'capture',
    tier: tier.quality,
    probeCap: tier.probeCap,
    mipLevels: tier.mipLevels,
    resolutionScale: tier.resolutionScale,
    faceSize,
    resolution: settings.resolution,
    roughness: settings.roughness,
    mip: mip.mip,
    mipLevel: mip.mipLevel,
    blend: mip.blend,
    intensity: settings.intensity,
    near: settings.near,
    far: settings.far,
    capture: settings.capture,
    update: settings.update,
    reducedMotion,
    enabled: tier.enabled && settings.capture,
    faces,
    faceCount: faces.length,
  };
}

/**
 * Reflection probe rig: a capped probe list per tier, capture direction and
 * roughness updates, eased intensity toward a target, a fixed static probe
 * intensity under reduced motion, visibility freeze, tier and settings
 * switching, reset, state snapshot and capture pass helper. DOM and GL calls
 * stay with the caller; the rig consumes plain directions and numbers.
 */
export function createProbeRig(options = {}) {
  const opts = optionsOf(options, 'createProbeRig');
  let tier = resolveProbeTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = probeSettings(opts.settings === undefined ? {} : opts.settings);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createProbeRig: reducedMotion');
  let visible = opts.visible === undefined ? true : booleanOf(opts.visible, 'createProbeRig: visible');
  const initialIntensity = range(
    opts.intensity === undefined ? cfg.intensity : opts.intensity,
    0,
    4,
    'createProbeRig: intensity',
  );
  const staticIntensity = opts.staticIntensity === undefined || opts.staticIntensity === null
    ? initialIntensity
    : range(opts.staticIntensity, 0, 4, 'createProbeRig: staticIntensity');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createProbeRig: speed');
  let direction = opts.direction === undefined
    ? cubeCaptureFace([0, 0, 1]).direction
    : cubeCaptureFace(opts.direction).direction;
  const initialDirection = [...direction];
  let intensity = reducedMotion ? staticIntensity : initialIntensity;
  let target = initialIntensity;
  let roughness = opts.roughness === undefined
    ? cfg.roughness
    : range(opts.roughness, 0, 1, 'createProbeRig: roughness');
  let resolution = opts.resolution === undefined
    ? cfg.resolution
    : range(opts.resolution, 16, 1024, 'createProbeRig: resolution');
  let probes = [];
  let captures = 0;

  function trimProbes() {
    if (probes.length > tier.probeCap) {
      probes = probes.slice(-tier.probeCap);
    }
  }

  function setTier(nextTier) {
    tier = resolveProbeTier(nextTier);
    trimProbes();
    return { ...tier };
  }

  function setSettings(next) {
    cfg = probeSettings(next);
    roughness = cfg.roughness;
    resolution = cfg.resolution;
    target = cfg.intensity;
    return { ...cfg };
  }

  function setTarget(value) {
    target = range(value, 0, 4, 'createProbeRig.setTarget: intensity');
    return target;
  }

  function recordProbe() {
    if (!cfg.capture) return null;
    const captured = cubeCaptureFace(direction);
    const mip = roughnessMip(roughness, { tier: tier.quality, resolution });
    const probe = {
      face: captured.face,
      axis: captured.axis,
      sign: captured.sign,
      u: captured.u,
      v: captured.v,
      direction: captured.direction,
      roughness,
      resolution,
      mip: mip.mip,
      mipLevel: mip.mipLevel,
      blend: mip.blend,
    };
    probes.push(probe);
    trimProbes();
    captures += 1;
    return probe;
  }

  function capture(nextDirection) {
    const next = nextDirection === undefined || nextDirection === null
      ? null
      : cubeCaptureFace(nextDirection).direction;
    if (reducedMotion || !visible) return null;
    if (next !== null) direction = next;
    return recordProbe();
  }

  function snapshot(captured = false) {
    const mip = roughnessMip(roughness, { tier: tier.quality, resolution });
    const face = cubeCaptureFace(direction);
    const reason = reducedMotion
      ? 'reduced-motion'
      : !visible
        ? 'hidden'
        : captured
          ? 'capture'
          : Math.abs(target - intensity) > 1e-9
            ? 'easing'
            : 'idle';
    const last = probes.length > 0 ? probes[probes.length - 1] : null;
    return {
      tier: tier.quality,
      probeCap: tier.probeCap,
      mipLevels: tier.mipLevels,
      resolutionScale: tier.resolutionScale,
      intensity,
      target,
      staticIntensity,
      speed,
      roughness,
      resolution,
      direction: [...direction],
      face: face.face,
      axis: face.axis,
      sign: face.sign,
      u: face.u,
      v: face.v,
      mip: mip.mip,
      mipLevel: mip.mipLevel,
      blend: mip.blend,
      near: cfg.near,
      far: cfg.far,
      capture: cfg.capture,
      update: cfg.update,
      probes: probes.length,
      captures,
      lastProbe: last === null ? null : { ...last, direction: [...last.direction] },
      reducedMotion,
      visible,
      reason,
      enabled: tier.enabled,
    };
  }

  function update(dt, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createProbeRig.update: dt must be a finite number at least 0');
    }
    const states = optionsOf(state, 'createProbeRig.update');
    if (states.tier !== undefined) setTier(states.tier);
    if (states.settings !== undefined) setSettings(states.settings);
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createProbeRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createProbeRig.update: visible');
    }
    if (reducedMotion) {
      intensity = staticIntensity;
      return snapshot();
    }
    if (!visible) {
      return snapshot();
    }
    if (states.target !== undefined) setTarget(states.target);
    if (states.intensity !== undefined) setTarget(states.intensity);
    if (states.roughness !== undefined) {
      roughness = range(states.roughness, 0, 1, 'createProbeRig.update: roughness');
    }
    if (states.resolution !== undefined) {
      resolution = range(states.resolution, 16, 1024, 'createProbeRig.update: resolution');
    }
    if (states.direction !== undefined) {
      direction = cubeCaptureFace(states.direction).direction;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    intensity += (target - intensity) * alpha;
    let captured = false;
    if (states.capture !== undefined && states.capture !== null && states.capture !== false) {
      if (states.capture !== true) {
        direction = cubeCaptureFace(states.capture).direction;
      }
      if (recordProbe() !== null) captured = true;
    }
    return snapshot(captured);
  }

  function reset() {
    intensity = cfg.intensity;
    target = cfg.intensity;
    roughness = cfg.roughness;
    resolution = cfg.resolution;
    direction = [...initialDirection];
    probes = [];
    captures = 0;
    return snapshot();
  }

  function pass(overrides = {}) {
    const extra = optionsOf(overrides, 'createProbeRig.pass');
    return probePass({
      tier: tier.quality,
      intensity,
      roughness,
      resolution,
      near: cfg.near,
      far: cfg.far,
      capture: cfg.capture,
      update: cfg.update,
      reducedMotion,
      ...extra,
    });
  }

  return {
    setTier,
    setSettings,
    setTarget,
    capture,
    reset,
    update,
    state: snapshot,
    pass,
    get tier() { return tier.quality; },
    get probeCap() { return tier.probeCap; },
    get mipLevels() { return tier.mipLevels; },
    get resolutionScale() { return tier.resolutionScale; },
    get intensity() { return intensity; },
    get target() { return target; },
    get staticIntensity() { return staticIntensity; },
    get speed() { return speed; },
    get roughness() { return roughness; },
    get resolution() { return resolution; },
    get direction() { return [...direction]; },
    get probes() { return probes.length; },
    get captures() { return captures; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get enabled() { return tier.enabled; },
  };
}
