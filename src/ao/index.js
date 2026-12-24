// Opt-in ambient occlusion module: tier tap, blur and radius budgets; a deterministic
// cosine-weighted hemisphere kernel; normalized depth-aware blur weights; distance-faded
// contact shadows; an eased ao intensity rig with a reduced-motion static pose and tier
// switching; and a hash-pinned MIT depth-aware ambient-occlusion GLSL snippet. Plain data
// only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const TIERS = {
  high: { taps: 16, blurTaps: 8, radius: 0.75, resolutionScale: 0.5 },
  medium: { taps: 8, blurTaps: 4, radius: 0.6, resolutionScale: 0.375 },
  low: { taps: 4, blurTaps: 2, radius: 0.45, resolutionScale: 0.25 },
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

function vector2(value, name) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a two-number array`);
  }
  return value.map((entry, index) => positive(entry, `${name}[${index}]`));
}

function depths(value, name) {
  if (!Array.isArray(value) || value.length === 0) {
    throw TYPE(`${name} must be a non-empty array of finite depths`);
  }
  return value.map((entry, index) => nonNegative(entry, `${name}[${index}]`));
}

/** Resolve tier budgets for ambient occlusion; unknown tiers fall back to high. */
export function resolveAoTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { taps, blurTaps, radius, resolutionScale } = TIERS[quality];
  return { quality, taps, blurTaps, radius, resolutionScale, enabled: true };
}

/**
 * Deterministic cosine-weighted upper-hemisphere sample directions for the tier's tap count
 * (or `samples`): unit vectors on a golden-angle spiral, rotated by `rotation` radians.
 */
export function hemisphereKernel(tier = 'high', options = {}) {
  const settings = resolveAoTier(tier);
  const opts = optionsOf(options, 'hemisphereKernel');
  const samples = opts.samples === undefined
    ? settings.taps
    : integer(opts.samples, 'hemisphereKernel: samples');
  const rotation = opts.rotation === undefined
    ? 0
    : number(opts.rotation, 'hemisphereKernel: rotation');
  const kernel = [];
  for (let index = 0; index < samples; index += 1) {
    const t = (index + 0.5) / samples;
    const z = Math.sqrt(1 - t);
    const ring = Math.sqrt(Math.max(0, 1 - z * z));
    const angle = index * GOLDEN_ANGLE + rotation;
    kernel.push([ring * Math.cos(angle), ring * Math.sin(angle), z]);
  }
  return kernel;
}

/**
 * Normalized depth-aware blur weights for the neighbour depths around `centerDepth`:
 * each weight is exp(-|neighbour - center| * sharpness), falling back to uniform weights
 * when every weight underflows.
 */
export function depthAwareBlur(centerDepth, neighborDepths, options = {}) {
  const center = nonNegative(centerDepth, 'depthAwareBlur: centerDepth');
  const neighbors = depths(neighborDepths, 'depthAwareBlur: neighborDepths');
  const opts = optionsOf(options, 'depthAwareBlur');
  const sharpness = opts.sharpness === undefined
    ? 8
    : positive(opts.sharpness, 'depthAwareBlur: sharpness');
  const raw = neighbors.map((depth) => Math.exp(-Math.abs(depth - center) * sharpness));
  const total = raw.reduce((sum, weight) => sum + weight, 0);
  if (total === 0) return neighbors.map(() => 1 / neighbors.length);
  return raw.map((weight) => weight / total);
}

/**
 * Contact-shadow factor in [0, 1]: 0 when the occluder is within `bias` of the ray
 * distance, rising to 1 just past the bias and fading to 0 over `softness`.
 */
export function contactShadow(rayDistance, occluderDistance, options = {}) {
  const ray = nonNegative(rayDistance, 'contactShadow: rayDistance');
  const occluder = nonNegative(occluderDistance, 'contactShadow: occluderDistance');
  const opts = optionsOf(options, 'contactShadow');
  const bias = opts.bias === undefined ? 0.02 : nonNegative(opts.bias, 'contactShadow: bias');
  const softness = opts.softness === undefined
    ? 0.1
    : positive(opts.softness, 'contactShadow: softness');
  const delta = occluder - ray - bias;
  if (delta <= 1e-9) return 0;
  const shaded = 1 - delta / softness;
  return shaded <= 1e-9 ? 0 : clamp01(shaded);
}

export const AO_GLSL_SHA256 = '1a7c797941e105683d3174de66d7816abf18c4f74c616a411577cc70a8919dc1';

export const AO_GLSL = String.raw`// Proscenium ambient occlusion helper - MIT License
// Depth-aware ambient occlusion fragment: compares depth taps around the pixel.
precision highp float;
uniform sampler2D uDepth;
uniform vec2 uTexelSize;
uniform float uIntensity;
uniform float uRadius;
uniform float uSharpness;
uniform float uBias;
uniform float uSoftness;
varying vec2 vUv;
float depthAt(vec2 uv) {
  return texture2D(uDepth, uv).r;
}
float occlusion(vec2 uv) {
  float centre = depthAt(uv);
  float total = 0.0;
  float weight = 0.0;
  for (int i = 0; i < TAPS; i += 1) {
    float angle = float(i) * 2.39996323;
    vec2 offset = vec2(cos(angle), sin(angle)) * uTexelSize * uRadius;
    float sampleDepth = depthAt(uv + offset);
    float delta = max(sampleDepth - centre - uBias, 0.0);
    float w = exp(-delta * uSharpness);
    total += clamp(delta / max(uSoftness, 1e-4), 0.0, 1.0) * w;
    weight += w;
  }
  return clamp(total / max(weight, 1e-4) * uIntensity, 0.0, 1.0);
}
float blur(vec2 uv, float centre) {
  float total = 0.0;
  float weight = 0.0;
  for (int i = 0; i < BLUR_TAPS; i += 1) {
    float offset = (float(i) + 0.5) / float(BLUR_TAPS) - 0.5;
    float sampleDepth = depthAt(uv + vec2(offset, 0.0) * uTexelSize * uRadius);
    float w = exp(-abs(sampleDepth - centre) * uSharpness);
    total += sampleDepth * w;
    weight += w;
  }
  return total / max(weight, 1e-4);
}
float contactShadow(float rayDistance, float occluderDistance) {
  float delta = max(occluderDistance - rayDistance - uBias, 0.0);
  return clamp(1.0 - delta / max(uSoftness, 1e-4), 0.0, 1.0);
}
void main() {
  float ao = occlusion(vUv);
  gl_FragColor = vec4(vec3(1.0 - ao), 1.0);
}`;

/**
 * Ambient-occlusion snippet descriptor: tier defines TAPS and BLUR_TAPS, texel size,
 * intensity, radius, sharpness, bias and softness uniforms, and a pinned MIT shader hash.
 * No three import.
 */
export function aoSnippet(options = {}) {
  const opts = optionsOf(options, 'aoSnippet');
  const settings = resolveAoTier(opts.tier ?? 'high');
  const texelSize = opts.texelSize === undefined
    ? [1 / 1280, 1 / 720]
    : vector2(opts.texelSize, 'aoSnippet: texelSize');
  const intensity = unit(opts.intensity ?? 0.6, 'aoSnippet: intensity');
  const radius = opts.radius === undefined
    ? settings.radius
    : positive(opts.radius, 'aoSnippet: radius');
  const sharpness = opts.sharpness === undefined ? 8 : positive(opts.sharpness, 'aoSnippet: sharpness');
  const bias = opts.bias === undefined ? 0.02 : nonNegative(opts.bias, 'aoSnippet: bias');
  const softness = opts.softness === undefined ? 0.1 : positive(opts.softness, 'aoSnippet: softness');
  const uniforms = {
    uTexelSize: { value: texelSize },
    uIntensity: { value: intensity },
    uRadius: { value: radius },
    uSharpness: { value: sharpness },
    uBias: { value: bias },
    uSoftness: { value: softness },
  };
  return {
    name: 'ao',
    fragment: AO_GLSL,
    uniforms,
    defines: { TAPS: settings.taps, BLUR_TAPS: settings.blurTaps },
    taps: settings.taps,
    blurTaps: settings.blurTaps,
    radius,
    resolutionScale: settings.resolutionScale,
    license: 'MIT',
    sha256: AO_GLSL_SHA256,
    update(dt, params) {
      if (!params) return;
      const values = optionsOf(params, 'aoSnippet.update');
      if (values.texelSize !== undefined) {
        uniforms.uTexelSize.value = vector2(values.texelSize, 'aoSnippet.update: texelSize');
      }
      if (values.intensity !== undefined) {
        uniforms.uIntensity.value = unit(values.intensity, 'aoSnippet.update: intensity');
      }
      if (values.radius !== undefined) {
        uniforms.uRadius.value = positive(values.radius, 'aoSnippet.update: radius');
      }
      if (values.sharpness !== undefined) {
        uniforms.uSharpness.value = positive(values.sharpness, 'aoSnippet.update: sharpness');
      }
      if (values.bias !== undefined) {
        uniforms.uBias.value = nonNegative(values.bias, 'aoSnippet.update: bias');
      }
      if (values.softness !== undefined) {
        uniforms.uSoftness.value = positive(values.softness, 'aoSnippet.update: softness');
      }
    },
  };
}

/**
 * Ambient-occlusion rig: eased intensity toward a target, fixed static intensity under
 * reduced motion, tier switching, and tier-aware kernel, blur, contact and snippet helpers.
 */
export function createAoRig(options = {}) {
  const opts = optionsOf(options, 'createAoRig');
  let settings = resolveAoTier(opts.tier ?? 'high');
  const initial = unit(opts.intensity ?? 0, 'createAoRig: intensity');
  const staticIntensity = opts.staticIntensity === undefined || opts.staticIntensity === null
    ? initial
    : unit(opts.staticIntensity, 'createAoRig: staticIntensity');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createAoRig: speed');
  const radius = opts.radius === undefined
    ? settings.radius
    : positive(opts.radius, 'createAoRig: radius');
  const sharpness = opts.sharpness === undefined
    ? 8
    : positive(opts.sharpness, 'createAoRig: sharpness');
  const bias = opts.bias === undefined ? 0.02 : nonNegative(opts.bias, 'createAoRig: bias');
  const softness = opts.softness === undefined ? 0.1 : positive(opts.softness, 'createAoRig: softness');
  let intensity = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveAoTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createAoRig.setTarget: intensity');
    return target;
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createAoRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createAoRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.reducedMotion) {
      intensity = staticIntensity;
      return intensity;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    intensity += (target - intensity) * alpha;
    return intensity;
  }

  function kernel(kernelOptions = {}) {
    const extra = optionsOf(kernelOptions, 'createAoRig.kernel');
    return hemisphereKernel(settings.quality, extra);
  }

  function blur(centerDepth, neighborDepths, blurOptions = {}) {
    const extra = optionsOf(blurOptions, 'createAoRig.blur');
    return depthAwareBlur(centerDepth, neighborDepths, { sharpness, ...extra });
  }

  function contact(rayDistance, occluderDistance, contactOptions = {}) {
    const extra = optionsOf(contactOptions, 'createAoRig.contact');
    return contactShadow(rayDistance, occluderDistance, { bias, softness, ...extra });
  }

  function snippet(snippetOptions = {}) {
    const extra = optionsOf(snippetOptions, 'createAoRig.snippet');
    return aoSnippet({
      tier: settings.quality,
      intensity,
      radius,
      sharpness,
      bias,
      softness,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    kernel,
    blur,
    contact,
    snippet,
    get intensity() { return intensity; },
    get target() { return target; },
    get staticIntensity() { return staticIntensity; },
    get speed() { return speed; },
    get radius() { return radius; },
    get sharpness() { return sharpness; },
    get bias() { return bias; },
    get softness() { return softness; },
    get tier() { return settings.quality; },
    get taps() { return settings.taps; },
    get blurTaps() { return settings.blurTaps; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}
