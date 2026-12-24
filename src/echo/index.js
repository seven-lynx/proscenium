// Opt-in feedback echo and trail post module: tier buffer, resolution and tap
// budgets; validated and clamped decay, tint, offset, threshold and strength
// descriptors; a decay-weighted ping-pong feedback blend; an eased echo rig
// with a reduced-motion static echo and tier switching; and a hash-pinned MIT
// feedback echo GLSL snippet. Plain data only: no three import and no scene
// objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { buffers: 2, resolutionScale: 1, maxTaps: 8, trailLength: 16 },
  medium: { buffers: 2, resolutionScale: 0.75, maxTaps: 4, trailLength: 10 },
  low: { buffers: 1, resolutionScale: 0.5, maxTaps: 2, trailLength: 6 },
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

function unit(value, name) {
  return clamp01(nonNegative(value, name));
}

function range(value, min, max, name) {
  return Math.min(max, Math.max(min, number(value, name)));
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

function color3(value, name) {
  return vector3(value, name).map(clamp01);
}

function vector2(value, name) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a two-number array`);
  }
  return value.map((entry, index) => number(entry, `${name}[${index}]`));
}

/** Resolve tier budgets for feedback echo; unknown tiers fall back to high. */
export function resolveEchoTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { buffers, maxTaps, trailLength } = TIERS[quality];
  const { resolutionScale } = TIERS[quality];
  return { quality, buffers, resolutionScale, maxTaps, trailLength, enabled: true };
}

/**
 * Validated echo descriptor: decay, tint, offset, threshold and strength.
 * Numeric fields clamp to a safe range; non-finite or non-number values throw.
 */
export function echoSettings(options = {}) {
  const opts = optionsOf(options, 'echoSettings');
  const decay = opts.decay === undefined ? 0.85 : range(opts.decay, 0, 0.99, 'echoSettings: decay');
  const tint = opts.tint === undefined
    ? [1, 1, 1]
    : vector3(opts.tint, 'echoSettings: tint').map((entry, index) => range(entry, 0, 1, `echoSettings: tint[${index}]`));
  const offset = opts.offset === undefined
    ? [0, 0]
    : vector2(opts.offset, 'echoSettings: offset').map((entry, index) => range(entry, -1, 1, `echoSettings: offset[${index}]`));
  const threshold = opts.threshold === undefined ? 0 : range(opts.threshold, 0, 1, 'echoSettings: threshold');
  const strength = opts.strength === undefined ? 0.5 : range(opts.strength, 0, 1, 'echoSettings: strength');
  return { decay, tint, offset, threshold, strength };
}

/**
 * Decay-weighted ping-pong feedback blend: previous color below the threshold
 * is dropped, the rest is decayed and tinted, and the current color is mixed
 * in by strength, clamped to [0, 1].
 */
export function feedbackBlend(settings = {}, previous = [0, 0, 0], current = [0, 0, 0]) {
  const cfg = echoSettings(settings);
  const prev = color3(previous, 'feedbackBlend: previous').map((value) => (value < cfg.threshold ? 0 : value));
  const cur = color3(current, 'feedbackBlend: current');
  const out = [0, 0, 0];
  for (let channel = 0; channel < 3; channel += 1) {
    out[channel] = clamp01(cfg.decay * prev[channel] * cfg.tint[channel] + cfg.strength * cur[channel]);
  }
  return out;
}

export const ECHO_GLSL_SHA256 = '4ae2566b90f70c03d06a08c354a390eebbd2d660ccc8957aad6410fce9fc8517';

export const ECHO_GLSL = String.raw`// Proscenium feedback echo helper - MIT License
// Ping-pong feedback blend of the previous frame and the current frame.
precision highp float;
uniform sampler2D uPrevious;
uniform sampler2D uCurrent;
uniform float uDecay;
uniform vec3 uTint;
uniform vec2 uOffset;
uniform float uThreshold;
uniform float uStrength;
varying vec2 vUv;
void main() {
  vec2 uv = clamp(vUv + uOffset, 0.0, 1.0);
  vec3 previous = texture2D(uPrevious, uv).rgb;
  vec3 current = texture2D(uCurrent, vUv).rgb;
  float luma = dot(previous, vec3(0.2126, 0.7152, 0.0722));
  previous = luma < uThreshold ? vec3(0.0) : previous;
  vec3 echoed = uDecay * previous * uTint + uStrength * current;
  gl_FragColor = vec4(clamp(echoed, 0.0, 1.0), 1.0);
}`;

/**
 * Echo snippet descriptor: tier defines ECHO_BUFFERS, ECHO_MAX_TAPS and
 * ECHO_TRAIL_LENGTH, uniforms for the previous and current textures plus the
 * decay, tint, offset, threshold and strength settings, and a pinned MIT
 * shader hash. No three import.
 */
export function echoSnippet(options = {}) {
  const opts = optionsOf(options, 'echoSnippet');
  const settings = resolveEchoTier(opts.tier === undefined ? 'high' : opts.tier);
  if (opts.previous !== undefined && opts.previous !== null && typeof opts.previous !== 'object') {
    throw TYPE('echoSnippet: previous must be an object or null');
  }
  if (opts.current !== undefined && opts.current !== null && typeof opts.current !== 'object') {
    throw TYPE('echoSnippet: current must be an object or null');
  }
  const config = echoSettings({
    decay: opts.decay,
    tint: opts.tint,
    offset: opts.offset,
    threshold: opts.threshold,
    strength: opts.strength,
  });
  const uniforms = {
    uPrevious: { value: opts.previous === undefined ? null : opts.previous },
    uCurrent: { value: opts.current === undefined ? null : opts.current },
    uDecay: { value: config.decay },
    uTint: { value: [...config.tint] },
    uOffset: { value: [...config.offset] },
    uThreshold: { value: config.threshold },
    uStrength: { value: config.strength },
  };
  return {
    name: 'echo',
    fragment: ECHO_GLSL,
    uniforms,
    defines: {
      ECHO_BUFFERS: settings.buffers,
      ECHO_MAX_TAPS: settings.maxTaps,
      ECHO_TRAIL_LENGTH: settings.trailLength,
    },
    buffers: settings.buffers,
    resolutionScale: settings.resolutionScale,
    maxTaps: settings.maxTaps,
    trailLength: settings.trailLength,
    decay: config.decay,
    tint: config.tint,
    offset: config.offset,
    threshold: config.threshold,
    strength: config.strength,
    license: 'MIT',
    sha256: ECHO_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('echoSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'echoSnippet.update');
      if (values.decay !== undefined) {
        uniforms.uDecay.value = range(values.decay, 0, 0.99, 'echoSnippet.update: decay');
      }
      if (values.tint !== undefined) {
        uniforms.uTint.value = vector3(values.tint, 'echoSnippet.update: tint').map((entry, index) => range(entry, 0, 1, `echoSnippet.update: tint[${index}]`));
      }
      if (values.offset !== undefined) {
        uniforms.uOffset.value = vector2(values.offset, 'echoSnippet.update: offset').map((entry, index) => range(entry, -1, 1, `echoSnippet.update: offset[${index}]`));
      }
      if (values.threshold !== undefined) {
        uniforms.uThreshold.value = unit(values.threshold, 'echoSnippet.update: threshold');
      }
      if (values.strength !== undefined) {
        uniforms.uStrength.value = unit(values.strength, 'echoSnippet.update: strength');
      }
      if (values.previous !== undefined) {
        if (values.previous !== null && typeof values.previous !== 'object') {
          throw TYPE('echoSnippet.update: previous must be an object or null');
        }
        uniforms.uPrevious.value = values.previous;
      }
      if (values.current !== undefined) {
        if (values.current !== null && typeof values.current !== 'object') {
          throw TYPE('echoSnippet.update: current must be an object or null');
        }
        uniforms.uCurrent.value = values.current;
      }
    },
  };
}

/**
 * Echo rig: eased strength toward a target, fixed static strength under
 * reduced motion, tier switching, mutable settings and tier-aware blend and
 * snippet helpers.
 */
export function createEchoRig(options = {}) {
  const opts = optionsOf(options, 'createEchoRig');
  let settings = resolveEchoTier(opts.tier === undefined ? 'high' : opts.tier);
  const initial = opts.strength === undefined ? 0.5 : unit(opts.strength, 'createEchoRig: strength');
  const staticStrength = opts.staticStrength === undefined || opts.staticStrength === null
    ? initial
    : unit(opts.staticStrength, 'createEchoRig: staticStrength');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createEchoRig: speed');
  let currentSettings = echoSettings(opts.settings === undefined ? {} : opts.settings);
  let strength = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveEchoTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createEchoRig.setTarget: strength');
    return target;
  }

  function setSettings(next) {
    currentSettings = echoSettings(next);
    return { ...currentSettings, tint: [...currentSettings.tint], offset: [...currentSettings.offset] };
  }

  function settingsView() {
    return { ...currentSettings, tint: [...currentSettings.tint], offset: [...currentSettings.offset] };
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createEchoRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createEchoRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.settings !== undefined) setSettings(state.settings);
    if (state.reducedMotion) {
      strength = staticStrength;
      return strength;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    strength += (target - strength) * alpha;
    return strength;
  }

  function blend(previous, current, overrides = {}) {
    const extra = optionsOf(overrides, 'createEchoRig.blend');
    const mixed = echoSettings({
      decay: extra.decay === undefined ? currentSettings.decay : extra.decay,
      tint: extra.tint === undefined ? currentSettings.tint : extra.tint,
      offset: extra.offset === undefined ? currentSettings.offset : extra.offset,
      threshold: extra.threshold === undefined ? currentSettings.threshold : extra.threshold,
      strength: extra.strength === undefined ? strength : extra.strength,
    });
    return feedbackBlend(mixed, previous, current);
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createEchoRig.snippet');
    return echoSnippet({
      tier: settings.quality,
      ...currentSettings,
      strength,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    setSettings,
    settings: settingsView,
    update,
    blend,
    snippet,
    get strength() { return strength; },
    get target() { return target; },
    get staticStrength() { return staticStrength; },
    get speed() { return speed; },
    get tier() { return settings.quality; },
    get buffers() { return settings.buffers; },
    get resolutionScale() { return settings.resolutionScale; },
    get maxTaps() { return settings.maxTaps; },
    get trailLength() { return settings.trailLength; },
    get enabled() { return settings.enabled; },
  };
}
