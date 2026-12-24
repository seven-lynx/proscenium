// Opt-in depth-map displacement and parallax card module: tier layer, segment,
// step and resolution budgets; validated and clamped depth, strength, focus,
// offset, invert and parallax descriptors; deterministic depth displacement;
// clamped pointer-driven parallax layers; an eased strength rig with a
// reduced-motion static frame and tier switching; and a hash-pinned MIT depth
// GLSL snippet. Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { layers: 4, segments: 64, resolutionScale: 0.5, maxSteps: 24 },
  medium: { layers: 3, segments: 32, resolutionScale: 0.375, maxSteps: 12 },
  low: { layers: 1, segments: 16, resolutionScale: 0.25, maxSteps: 6 },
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
  return clamp(number(value, name), min, max);
}

function boolean(value, name) {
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

function vector2(value, name) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a two-number array`);
  }
  return value.map((entry, index) => number(entry, `${name}[${index}]`));
}

/** Resolve tier budgets for depth cards; unknown tiers fall back to high. */
export function resolveDepthTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { layers, segments, resolutionScale, maxSteps } = TIERS[quality];
  return { quality, layers, segments, maxSteps, resolutionScale, enabled: true };
}

/**
 * Validated depth descriptor: displacement depth, strength, focus plane, uv
 * offset, invert flag and card parallax. Numeric fields clamp to a safe range;
 * non-finite or non-number values throw.
 */
export function depthSettings(options = {}) {
  const opts = optionsOf(options, 'depthSettings');
  const depth = opts.depth === undefined ? 0.5 : range(opts.depth, 0, 1, 'depthSettings: depth');
  const strength = opts.strength === undefined ? 0.5 : range(opts.strength, 0, 1, 'depthSettings: strength');
  const focus = opts.focus === undefined ? 0.5 : range(opts.focus, 0, 1, 'depthSettings: focus');
  const offset = opts.offset === undefined
    ? [0, 0]
    : vector2(opts.offset, 'depthSettings: offset').map((entry, index) => range(entry, -1, 1, `depthSettings: offset[${index}]`));
  const parallax = opts.parallax === undefined ? 0.5 : range(opts.parallax, 0, 1, 'depthSettings: parallax');
  const invert = opts.invert === undefined ? false : boolean(opts.invert, 'depthSettings: invert');
  return { depth, strength, focus, offset, parallax, invert };
}

/**
 * Depth-map displacement at a uv and depth sample: focus-relative height along
 * depth, scaled by strength and tilted by the offset uv from the card centre.
 * Returns a clamped three-number offset.
 */
export function depthDisplace(settings = {}, uv = [0.5, 0.5], depthValue = 0.5) {
  const cfg = depthSettings(settings);
  const point = vector2(uv, 'depthDisplace: uv');
  const sample = unit(depthValue, 'depthDisplace: depth');
  const inverted = cfg.invert ? 1 - sample : sample;
  const height = clamp((inverted - cfg.focus) * 2, -1, 1) * cfg.depth;
  const x = clamp01(point[0] + cfg.offset[0]) - 0.5;
  const y = clamp01(point[1] + cfg.offset[1]) - 0.5;
  return [
    clamp(x * height * cfg.strength * 2, -1, 1),
    clamp(y * height * cfg.strength * 2, -1, 1),
    clamp(height, -1, 1),
  ];
}

/**
 * Pointer-driven parallax layer offset: deeper layers shift further, scaled by
 * card parallax and strength, clamped to the card uv bounds.
 */
export function parallaxLayer(settings = {}, layer = 0, pointer = [0, 0]) {
  const cfg = depthSettings(settings);
  const index = nonNegative(layer, 'parallaxLayer: layer');
  const point = vector2(pointer, 'parallaxLayer: pointer')
    .map((entry, i) => range(entry, -1, 1, `parallaxLayer: pointer[${i}]`));
  const scale = cfg.parallax * cfg.strength * (index + 1);
  return [
    clamp(-point[0] * scale + cfg.offset[0], -1, 1),
    clamp(-point[1] * scale + cfg.offset[1], -1, 1),
  ];
}

export const DEPTH_GLSL_SHA256 = 'b70717463b61a5adfbef1d6dc27438fd94dc32ca0cadb6d9af204890aa1c7042';

export const DEPTH_GLSL = String.raw`// Proscenium depth helper - MIT License
// Depth-map displacement and parallax cards: focus-relative depth, offset uv and pointer parallax.
precision highp float;
uniform sampler2D uDepth;
uniform float uDepthScale;
uniform float uStrength;
uniform float uFocus;
uniform vec2 uOffset;
uniform vec2 uPointer;
uniform float uParallax;
uniform float uInvert;
varying vec2 vUv;
void main() {
  vec2 uv = clamp(vUv + uOffset, 0.0, 1.0);
  float sampleDepth = texture2D(uDepth, uv).r;
  sampleDepth = mix(sampleDepth, 1.0 - sampleDepth, uInvert);
  vec2 pointer = clamp(uPointer, -1.0, 1.0);
  float cards = float(DEPTH_LAYERS);
  vec2 cardUv = clamp(uv - pointer * uParallax * uStrength * cards * 0.05, 0.0, 1.0);
  float height = 0.0;
  for (int i = 0; i < DEPTH_STEPS; i += 1) {
    float t = (float(i) + 0.5) / float(DEPTH_STEPS);
    height += clamp((sampleDepth - uFocus) * 2.0 * (1.0 + t), -1.0, 1.0);
  }
  height = height / float(DEPTH_STEPS) * uDepthScale * uStrength;
  vec3 displaced = vec3((cardUv - 0.5) * height * 2.0, height);
  gl_FragColor = vec4(clamp(displaced, -1.0, 1.0) * 0.5 + 0.5, 1.0);
}`;

/**
 * Depth snippet descriptor: tier defines DEPTH_LAYERS, DEPTH_SEGMENTS and
 * DEPTH_STEPS, uniforms for the depth map, depth scale, strength, focus,
 * offset, pointer, parallax and invert, and a pinned MIT shader hash. No three
 * import.
 */
export function depthSnippet(options = {}) {
  const opts = optionsOf(options, 'depthSnippet');
  const settings = resolveDepthTier(opts.tier === undefined ? 'high' : opts.tier);
  const config = depthSettings({
    depth: opts.depth,
    strength: opts.strength,
    focus: opts.focus,
    offset: opts.offset,
    parallax: opts.parallax,
    invert: opts.invert,
  });
  const depthMap = opts.depthMap === undefined ? null : opts.depthMap;
  if (depthMap !== null && typeof depthMap !== 'object' && typeof depthMap !== 'function') {
    throw TYPE('depthSnippet: depthMap must be a texture, null or undefined');
  }
  const pointer = opts.pointer === undefined
    ? [0, 0]
    : vector2(opts.pointer, 'depthSnippet: pointer').map((entry, index) => range(entry, -1, 1, `depthSnippet: pointer[${index}]`));
  const uniforms = {
    uDepth: { value: depthMap },
    uDepthScale: { value: config.depth },
    uStrength: { value: config.strength },
    uFocus: { value: config.focus },
    uOffset: { value: [...config.offset] },
    uPointer: { value: [...pointer] },
    uParallax: { value: config.parallax },
    uInvert: { value: config.invert ? 1 : 0 },
  };
  return {
    name: 'depth',
    fragment: DEPTH_GLSL,
    uniforms,
    defines: {
      DEPTH_LAYERS: settings.layers,
      DEPTH_SEGMENTS: settings.segments,
      DEPTH_STEPS: settings.maxSteps,
    },
    layers: settings.layers,
    segments: settings.segments,
    maxSteps: settings.maxSteps,
    resolutionScale: settings.resolutionScale,
    depth: config.depth,
    strength: config.strength,
    focus: config.focus,
    offset: config.offset,
    pointer,
    parallax: config.parallax,
    invert: config.invert,
    license: 'MIT',
    sha256: DEPTH_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('depthSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'depthSnippet.update');
      if (values.depthMap !== undefined) {
        if (values.depthMap !== null && typeof values.depthMap !== 'object' && typeof values.depthMap !== 'function') {
          throw TYPE('depthSnippet.update: depthMap must be a texture, null or undefined');
        }
        uniforms.uDepth.value = values.depthMap;
      }
      if (values.depth !== undefined) {
        uniforms.uDepthScale.value = unit(values.depth, 'depthSnippet.update: depth');
      }
      if (values.strength !== undefined) {
        uniforms.uStrength.value = unit(values.strength, 'depthSnippet.update: strength');
      }
      if (values.focus !== undefined) {
        uniforms.uFocus.value = unit(values.focus, 'depthSnippet.update: focus');
      }
      if (values.offset !== undefined) {
        uniforms.uOffset.value = vector2(values.offset, 'depthSnippet.update: offset')
          .map((entry, index) => range(entry, -1, 1, `depthSnippet.update: offset[${index}]`));
      }
      if (values.pointer !== undefined) {
        uniforms.uPointer.value = vector2(values.pointer, 'depthSnippet.update: pointer')
          .map((entry, index) => range(entry, -1, 1, `depthSnippet.update: pointer[${index}]`));
      }
      if (values.parallax !== undefined) {
        uniforms.uParallax.value = unit(values.parallax, 'depthSnippet.update: parallax');
      }
      if (values.invert !== undefined) {
        uniforms.uInvert.value = boolean(values.invert, 'depthSnippet.update: invert') ? 1 : 0;
      }
    },
  };
}

/**
 * Depth rig: eased strength toward a target, fixed static strength under
 * reduced motion, tier switching, mutable settings and tier-aware displace,
 * parallax and snippet helpers.
 */
export function createDepthRig(options = {}) {
  const opts = optionsOf(options, 'createDepthRig');
  let settings = resolveDepthTier(opts.tier === undefined ? 'high' : opts.tier);
  const initial = opts.strength === undefined ? 0.5 : unit(opts.strength, 'createDepthRig: strength');
  const staticStrength = opts.staticStrength === undefined || opts.staticStrength === null
    ? initial
    : unit(opts.staticStrength, 'createDepthRig: staticStrength');
  const ease = opts.ease === undefined ? 4 : positive(opts.ease, 'createDepthRig: ease');
  let currentSettings = depthSettings(opts.settings === undefined ? {} : opts.settings);
  let strength = initial;
  let target = initial;
  let pointer = [0, 0];

  function effectiveSettings() {
    return { ...currentSettings, strength };
  }

  function setTier(tier) {
    settings = resolveDepthTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createDepthRig.setTarget: strength');
    return target;
  }

  function setSettings(next) {
    currentSettings = depthSettings(next);
    return {
      ...currentSettings,
      offset: [...currentSettings.offset],
    };
  }

  function settingsView() {
    return {
      ...currentSettings,
      offset: [...currentSettings.offset],
    };
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createDepthRig.update: dt must be a finite number at least 0');
    }
    const states = optionsOf(state, 'createDepthRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (states.tier !== undefined) setTier(states.tier);
    if (states.settings !== undefined) setSettings(states.settings);
    if (states.pointer !== undefined) {
      pointer = vector2(states.pointer, 'createDepthRig.update: pointer')
        .map((entry, index) => range(entry, -1, 1, `createDepthRig.update: pointer[${index}]`));
    }
    if (states.reducedMotion) {
      strength = staticStrength;
      return strength;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-ease * step);
    strength += (target - strength) * alpha;
    return strength;
  }

  function displace(uv, depthValue = 0.5, overrides = {}) {
    const extra = optionsOf(overrides, 'createDepthRig.displace');
    const merged = depthSettings({
      ...effectiveSettings(),
      ...extra,
      strength: extra.strength === undefined ? strength : extra.strength,
    });
    return depthDisplace(merged, uv, depthValue);
  }

  function parallax(layer, pointerOverride = pointer, overrides = {}) {
    const extra = optionsOf(overrides, 'createDepthRig.parallax');
    const merged = depthSettings({
      ...effectiveSettings(),
      ...extra,
      strength: extra.strength === undefined ? strength : extra.strength,
    });
    return parallaxLayer(merged, layer, pointerOverride);
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createDepthRig.snippet');
    return depthSnippet({
      tier: settings.quality,
      ...currentSettings,
      offset: [...currentSettings.offset],
      pointer: [...pointer],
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
    displace,
    parallax,
    snippet,
    get strength() { return strength; },
    get target() { return target; },
    get staticStrength() { return staticStrength; },
    get ease() { return ease; },
    get pointer() { return [...pointer]; },
    get tier() { return settings.quality; },
    get layers() { return settings.layers; },
    get segments() { return settings.segments; },
    get maxSteps() { return settings.maxSteps; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}
