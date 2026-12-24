// Opt-in softparticles module: tier particle, softness, near-fade and resolution budgets;
// clamped depth-intersection fade against scene depth; clamped near-camera fade; an eased
// softness rig with a reduced-motion static softness and tier switching; and a hash-pinned
// MIT soft particle GLSL snippet.
// Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { particles: 4096, softness: 1.0, nearFade: 0.25, resolutionScale: 0.5 },
  medium: { particles: 2048, softness: 0.75, nearFade: 0.5, resolutionScale: 0.375 },
  low: { particles: 512, softness: 0.5, nearFade: 1.0, resolutionScale: 0.25 },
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

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function vector(value, name, length) {
  if (!Array.isArray(value) || value.length !== length) {
    throw TYPE(`${name} must be a ${length}-number array`);
  }
  return value;
}

function unitVector4(value, name) {
  return vector(value, name, 4).map((entry, index) => unit(entry, `${name}[${index}]`));
}

/** Resolve tier budgets for soft particles; unknown tiers fall back to high. */
export function resolveSoftTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { particles, softness, nearFade, resolutionScale } = TIERS[quality];
  return { quality, particles, softness, nearFade, resolutionScale, enabled: true };
}

/**
 * Depth-intersection fade in [0, 1] from a particle depth and the scene depth behind it:
 * 0 at or behind the scene surface, ramping to 1 once the particle is `softness` in front.
 */
export function softFade(particleDepth, sceneDepth, softness = 1) {
  const particle = nonNegative(particleDepth, 'softFade: particleDepth');
  const scene = nonNegative(sceneDepth, 'softFade: sceneDepth');
  const range = positive(softness, 'softFade: softness');
  return clamp01((scene - particle) / range);
}

/**
 * Near-camera fade in [0, 1]: 0 at or inside `near`, ramping to 1 by `near + range`.
 */
export function nearFade(particleDepth, near = 0.1, range = 0.5) {
  const depth = nonNegative(particleDepth, 'nearFade: particleDepth');
  const start = nonNegative(near, 'nearFade: near');
  const span = positive(range, 'nearFade: range');
  return clamp01((depth - start) / span);
}

export const SOFT_GLSL_SHA256 = 'e45a1eb583e063537ca3e7e7dd59278a76da1d5b61f21dad2b57ed45306aa37a';

export const SOFT_GLSL = String.raw`// Proscenium soft particle helper - MIT License
// Depth-intersection fade against linear scene depth, plus near-camera fade.
precision highp float;
uniform float uSceneDepth;
uniform float uSoftness;
uniform float uNear;
uniform float uNearRange;
uniform float uOpacity;
uniform vec4 uColor;
varying float vDepth;
varying vec4 vColor;
void main() {
  float intersection = clamp((uSceneDepth - vDepth) / max(uSoftness, 0.0001), 0.0, 1.0);
  float nearFadeFactor = clamp((vDepth - uNear) / max(uNearRange, 0.0001), 0.0, 1.0);
  float fade = intersection * nearFadeFactor;
  gl_FragColor = vec4(uColor.rgb * vColor.rgb, uColor.a * vColor.a * fade * uOpacity);
}`;

/**
 * Soft particle snippet descriptor: tier define MAX_PARTICLES, scene depth, softness,
 * near, near range, opacity and colour uniforms, and a pinned MIT shader hash. No three import.
 */
export function softSnippet(options = {}) {
  const opts = optionsOf(options, 'softSnippet');
  const settings = resolveSoftTier(opts.tier ?? 'high');
  const sceneDepth = opts.sceneDepth === undefined
    ? 10
    : nonNegative(opts.sceneDepth, 'softSnippet: sceneDepth');
  const softness = opts.softness === undefined
    ? settings.softness
    : positive(opts.softness, 'softSnippet: softness');
  const near = opts.near === undefined
    ? 0.1
    : nonNegative(opts.near, 'softSnippet: near');
  const nearRange = opts.nearRange === undefined
    ? settings.nearFade
    : positive(opts.nearRange, 'softSnippet: nearRange');
  const opacity = opts.opacity === undefined
    ? 1
    : unit(opts.opacity, 'softSnippet: opacity');
  const color = opts.color === undefined
    ? [1, 1, 1, 1]
    : unitVector4(opts.color, 'softSnippet: color');
  const uniforms = {
    uSceneDepth: { value: sceneDepth },
    uSoftness: { value: softness },
    uNear: { value: near },
    uNearRange: { value: nearRange },
    uOpacity: { value: opacity },
    uColor: { value: color },
  };
  return {
    name: 'softparticles',
    fragment: SOFT_GLSL,
    uniforms,
    defines: { MAX_PARTICLES: settings.particles },
    particles: settings.particles,
    softness,
    resolutionScale: settings.resolutionScale,
    license: 'MIT',
    sha256: SOFT_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('softSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'softSnippet.update');
      if (values.sceneDepth !== undefined) {
        uniforms.uSceneDepth.value = nonNegative(values.sceneDepth, 'softSnippet.update: sceneDepth');
      }
      if (values.softness !== undefined) {
        uniforms.uSoftness.value = positive(values.softness, 'softSnippet.update: softness');
      }
      if (values.near !== undefined) {
        uniforms.uNear.value = nonNegative(values.near, 'softSnippet.update: near');
      }
      if (values.nearRange !== undefined) {
        uniforms.uNearRange.value = positive(values.nearRange, 'softSnippet.update: nearRange');
      }
      if (values.opacity !== undefined) {
        uniforms.uOpacity.value = unit(values.opacity, 'softSnippet.update: opacity');
      }
      if (values.color !== undefined) {
        uniforms.uColor.value = unitVector4(values.color, 'softSnippet.update: color');
      }
    },
  };
}

/**
 * Soft particle rig: eased softness toward a target, fixed static softness under reduced
 * motion, tier switching, and tier-aware fade, near and snippet helpers.
 */
export function createSoftRig(options = {}) {
  const opts = optionsOf(options, 'createSoftRig');
  let settings = resolveSoftTier(opts.tier ?? 'high');
  const initial = opts.softness === undefined
    ? 0.5
    : positive(opts.softness, 'createSoftRig: softness');
  const staticSoftness = opts.staticSoftness === undefined || opts.staticSoftness === null
    ? initial
    : positive(opts.staticSoftness, 'createSoftRig: staticSoftness');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createSoftRig: speed');
  let near = opts.near === undefined ? 0.1 : nonNegative(opts.near, 'createSoftRig: near');
  let nearRange = opts.nearRange === undefined
    ? settings.nearFade
    : positive(opts.nearRange, 'createSoftRig: nearRange');
  let opacity = opts.opacity === undefined ? 1 : unit(opts.opacity, 'createSoftRig: opacity');
  let softness = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveSoftTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = positive(value, 'createSoftRig.setTarget: softness');
    return target;
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createSoftRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createSoftRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.near !== undefined) {
      near = nonNegative(state.near, 'createSoftRig.update: near');
    }
    if (state.nearRange !== undefined) {
      nearRange = positive(state.nearRange, 'createSoftRig.update: nearRange');
    }
    if (state.opacity !== undefined) {
      opacity = unit(state.opacity, 'createSoftRig.update: opacity');
    }
    if (state.reducedMotion) {
      softness = staticSoftness;
      return softness;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    softness += (target - softness) * alpha;
    return softness;
  }

  function fade(particleDepth, sceneDepth) {
    return softFade(particleDepth, sceneDepth, softness);
  }

  function nearAt(particleDepth) {
    return nearFade(particleDepth, near, nearRange);
  }

  function snippet(snippetOptions = {}) {
    const extra = optionsOf(snippetOptions, 'createSoftRig.snippet');
    return softSnippet({
      tier: settings.quality,
      softness,
      near,
      nearRange,
      opacity,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    fade,
    nearAt,
    snippet,
    get softness() { return softness; },
    get target() { return target; },
    get staticSoftness() { return staticSoftness; },
    get speed() { return speed; },
    get near() { return near; },
    get nearRange() { return nearRange; },
    get opacity() { return opacity; },
    get tier() { return settings.quality; },
    get particles() { return settings.particles; },
    get nearFade() { return settings.nearFade; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}
