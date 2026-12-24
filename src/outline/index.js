// Opt-in outline module: tier tap, thickness and threshold budgets; clamped depth-edge
// strength; normalized inverted-hull extrusion; an eased thickness rig with a reduced-motion
// static pose and tier switching; and a hash-pinned MIT depth-edge outline GLSL snippet.
// Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { taps: 8, thickness: 1.5, threshold: 0.12, resolutionScale: 0.5 },
  medium: { taps: 4, thickness: 1.0, threshold: 0.18, resolutionScale: 0.375 },
  low: { taps: 2, thickness: 0.75, threshold: 0.24, resolutionScale: 0.25 },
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

function integer(value, name, minimum = 1) {
  if (!Number.isInteger(value) || value < minimum) {
    throw TYPE(`${name} must be an integer at least ${minimum}`);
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

function vector2(value, name) {
  return vector(value, name, 2).map((entry, index) => positive(entry, `${name}[${index}]`));
}

function unitVector3(value, name) {
  return vector(value, name, 3).map((entry, index) => unit(entry, `${name}[${index}]`));
}

function depths(value, name) {
  if (!Array.isArray(value) || value.length === 0) {
    throw TYPE(`${name} must be a non-empty array of finite depths`);
  }
  return value.map((entry, index) => nonNegative(entry, `${name}[${index}]`));
}

/** Resolve tier budgets for outlines; unknown tiers fall back to high. */
export function resolveOutlineTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { taps, thickness, threshold, resolutionScale } = TIERS[quality];
  return { quality, taps, thickness, threshold, resolutionScale, enabled: true };
}

/**
 * Clamped depth-edge strength in [0, 1]: `(max |neighbour - centre| - threshold) / scale`,
 * zero while the largest neighbour difference stays within `threshold`.
 */
export function edgeStrength(centerDepth, neighborDepths, options = {}) {
  const center = nonNegative(centerDepth, 'edgeStrength: centerDepth');
  const neighbors = depths(neighborDepths, 'edgeStrength: neighborDepths');
  const opts = optionsOf(options, 'edgeStrength');
  const threshold = opts.threshold === undefined
    ? 0.1
    : nonNegative(opts.threshold, 'edgeStrength: threshold');
  const scale = opts.scale === undefined ? 0.5 : positive(opts.scale, 'edgeStrength: scale');
  let largest = 0;
  for (const neighbor of neighbors) {
    largest = Math.max(largest, Math.abs(neighbor - center));
  }
  return clamp01((largest - threshold) / scale);
}

/**
 * Inverted-hull offset: the unit normal extruded by `thickness`, throwing when the normal
 * has zero length.
 */
export function invertedHullOffset(normal, thickness = 1) {
  const components = vector(normal, 'invertedHullOffset: normal', 3)
    .map((entry, index) => number(entry, `invertedHullOffset: normal[${index}]`));
  const amount = thickness === undefined ? 1 : positive(thickness, 'invertedHullOffset: thickness');
  const length = Math.hypot(...components);
  if (length === 0) {
    throw TYPE('invertedHullOffset: normal must be non-zero');
  }
  return components.map((entry) => (entry / length) * amount);
}

export const OUTLINE_GLSL_SHA256 = '90ec157e534c45f82cb2c3794f2b19b3ac1da5a29e6f4350aa32d88e704cd967';

export const OUTLINE_GLSL = String.raw`// Proscenium outline helper - MIT License
// Depth-edge outline post pass: samples neighbour depth around each pixel.
precision highp float;
uniform sampler2D uDepth;
uniform vec2 uTexelSize;
uniform float uThickness;
uniform float uThreshold;
uniform float uScale;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
float depthAt(vec2 uv) {
  return texture2D(uDepth, uv).r;
}
float edgeStrength(float centre, float neighbour) {
  return clamp((abs(neighbour - centre) - uThreshold) / max(uScale, 1e-4), 0.0, 1.0);
}
float outlineMask(vec2 uv) {
  float centre = depthAt(uv);
  float edge = 0.0;
  for (int i = 0; i < TAPS; i += 1) {
    float angle = float(i) * 6.2831853 / float(TAPS);
    vec2 offset = vec2(cos(angle), sin(angle)) * uTexelSize * uThickness;
    edge = max(edge, edgeStrength(centre, depthAt(uv + offset)));
  }
  return edge;
}
void main() {
  float edge = outlineMask(vUv);
  gl_FragColor = vec4(uColor, edge * uOpacity);
}`;

/**
 * Outline snippet descriptor: tier define TAPS, texel size, thickness, threshold, scale,
 * colour and opacity uniforms, and a pinned MIT shader hash. No three import.
 */
export function outlineSnippet(options = {}) {
  const opts = optionsOf(options, 'outlineSnippet');
  const settings = resolveOutlineTier(opts.tier ?? 'high');
  const texelSize = opts.texelSize === undefined
    ? [1 / 1280, 1 / 720]
    : vector2(opts.texelSize, 'outlineSnippet: texelSize');
  const thickness = opts.thickness === undefined
    ? settings.thickness
    : positive(opts.thickness, 'outlineSnippet: thickness');
  const threshold = opts.threshold === undefined
    ? settings.threshold
    : unit(opts.threshold, 'outlineSnippet: threshold');
  const scale = opts.scale === undefined
    ? 0.5
    : positive(opts.scale, 'outlineSnippet: scale');
  const color = opts.color === undefined
    ? [0, 0, 0]
    : unitVector3(opts.color, 'outlineSnippet: color');
  const opacity = opts.opacity === undefined ? 1 : unit(opts.opacity, 'outlineSnippet: opacity');
  const uniforms = {
    uTexelSize: { value: texelSize },
    uThickness: { value: thickness },
    uThreshold: { value: threshold },
    uScale: { value: scale },
    uColor: { value: color },
    uOpacity: { value: opacity },
  };
  return {
    name: 'outline',
    fragment: OUTLINE_GLSL,
    uniforms,
    defines: { TAPS: settings.taps },
    taps: settings.taps,
    thickness,
    threshold,
    resolutionScale: settings.resolutionScale,
    license: 'MIT',
    sha256: OUTLINE_GLSL_SHA256,
    update(dt, params) {
      if (!params) return;
      const values = optionsOf(params, 'outlineSnippet.update');
      if (values.texelSize !== undefined) {
        uniforms.uTexelSize.value = vector2(values.texelSize, 'outlineSnippet.update: texelSize');
      }
      if (values.thickness !== undefined) {
        uniforms.uThickness.value = positive(values.thickness, 'outlineSnippet.update: thickness');
      }
      if (values.threshold !== undefined) {
        uniforms.uThreshold.value = unit(values.threshold, 'outlineSnippet.update: threshold');
      }
      if (values.scale !== undefined) {
        uniforms.uScale.value = positive(values.scale, 'outlineSnippet.update: scale');
      }
      if (values.color !== undefined) {
        uniforms.uColor.value = unitVector3(values.color, 'outlineSnippet.update: color');
      }
      if (values.opacity !== undefined) {
        uniforms.uOpacity.value = unit(values.opacity, 'outlineSnippet.update: opacity');
      }
    },
  };
}

/**
 * Outline rig: eased thickness toward a target, fixed static thickness under reduced motion,
 * tier switching, and tier-aware edge, hull and snippet helpers.
 */
export function createOutlineRig(options = {}) {
  const opts = optionsOf(options, 'createOutlineRig');
  let settings = resolveOutlineTier(opts.tier ?? 'high');
  const initial = opts.thickness === undefined
    ? settings.thickness
    : positive(opts.thickness, 'createOutlineRig: thickness');
  const staticThickness = opts.staticThickness === undefined || opts.staticThickness === null
    ? initial
    : positive(opts.staticThickness, 'createOutlineRig: staticThickness');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createOutlineRig: speed');
  const threshold = opts.threshold === undefined
    ? settings.threshold
    : unit(opts.threshold, 'createOutlineRig: threshold');
  const scale = opts.scale === undefined ? 0.5 : positive(opts.scale, 'createOutlineRig: scale');
  let thickness = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveOutlineTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = positive(value, 'createOutlineRig.setTarget: thickness');
    return target;
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createOutlineRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createOutlineRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.reducedMotion) {
      thickness = staticThickness;
      return thickness;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    thickness += (target - thickness) * alpha;
    return thickness;
  }

  function edge(centerDepth, neighborDepths, edgeOptions = {}) {
    const extra = optionsOf(edgeOptions, 'createOutlineRig.edge');
    return edgeStrength(centerDepth, neighborDepths, { threshold, scale, ...extra });
  }

  function hull(normal, hullThickness) {
    const value = hullThickness === undefined
      ? thickness
      : positive(hullThickness, 'createOutlineRig.hull: thickness');
    return invertedHullOffset(normal, value);
  }

  function snippet(snippetOptions = {}) {
    const extra = optionsOf(snippetOptions, 'createOutlineRig.snippet');
    return outlineSnippet({
      tier: settings.quality,
      thickness,
      threshold,
      scale,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    edge,
    hull,
    snippet,
    get thickness() { return thickness; },
    get target() { return target; },
    get staticThickness() { return staticThickness; },
    get speed() { return speed; },
    get threshold() { return threshold; },
    get scale() { return scale; },
    get tier() { return settings.quality; },
    get taps() { return settings.taps; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}
