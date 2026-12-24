// Opt-in volumetric module: height-fog density and light-shaft phase math, an eased density
// rig with reduced-motion static density, and a tiered raymarch post pass descriptor. Plain
// data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { steps: 48, maxDistance: 64, resolutionScale: 1 },
  medium: { steps: 24, maxDistance: 48, resolutionScale: 0.75 },
  low: { steps: 12, maxDistance: 32, resolutionScale: 0.5 },
};

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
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

function number(value, name) {
  if (!finite(value)) {
    throw TYPE(`${name} must be a finite number`);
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

/** Resolve tier budgets for the volumetric pass; unknown tiers fall back to high. */
export function resolveVolumetricTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { steps, maxDistance, resolutionScale } = TIERS[quality];
  return { quality, steps, maxDistance, resolutionScale, enabled: true };
}

/**
 * Clamped exponential height fog density in [0, 1] for a height sample, ground level, falloff
 * and base density.
 */
export function fogDensity(height, ground = 0, falloff = 1, density = 1) {
  number(height, 'fogDensity: height');
  number(ground, 'fogDensity: ground');
  positive(falloff, 'fogDensity: falloff');
  nonNegative(density, 'fogDensity: density');
  return clamp01(density * Math.exp(-Math.max(0, height - ground) / falloff));
}

/**
 * Henyey-Greenstein phase factor for the angle cosine between the view and light directions.
 * `g` in (-1, 1) biases forward (positive) or backward (negative) scattering; 0 is uniform.
 */
export function phaseFactor(cosTheta, g = 0.6) {
  number(cosTheta, 'phaseFactor: cosTheta');
  if (cosTheta < -1 || cosTheta > 1) {
    throw TYPE('phaseFactor: cosTheta must be between -1 and 1');
  }
  number(g, 'phaseFactor: g');
  if (g <= -1 || g >= 1) {
    throw TYPE('phaseFactor: g must be between -1 and 1');
  }
  const denominator = Math.pow(1 + g * g - 2 * g * cosTheta, 1.5);
  return (1 - g * g) / (4 * Math.PI * denominator);
}

export const VOLUMETRIC_FRAGMENT_SHA256 = '56e5a1e14e9f024a1ec1c2ea87656832052e121c31db9b7f5e3ccbc01c5d556e';

export const VOLUMETRIC_FRAGMENT = String.raw`precision highp float;
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform vec3 uColor;
uniform vec3 uLightDir;
uniform float uDensity;
uniform float uGround;
uniform float uFalloff;
uniform float uMaxDistance;
uniform float uPhase;
varying vec2 vUv;
void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  float depth = texture2D(tDepth, vUv).x;
  float span = min(max(depth, 0.0), uMaxDistance) / float(STEPS);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + 0.5) * span;
    float height = max(0.0, t * uLightDir.y - uGround);
    float density = uDensity * exp(-height / max(uFalloff, 0.0001));
    sum += density * uColor;
  }
  float fog = 1.0 - exp(-sum.g * span * uPhase);
  gl_FragColor = vec4(mix(base.rgb, uColor, clamp(fog, 0.0, 1.0)), base.a);
}`;

/**
 * Volumetric post pass descriptor: tier defines STEPS, density/ground/falloff/color/light
 * uniforms and a caller-supplied depth texture uniform. MIT, hash-pinned and no three import.
 */
export function volumetricPass({
  tier = 'high',
  color = [0.8, 0.86, 1],
  lightDir = [0, 1, 0],
  density = 1,
  ground = 0,
  falloff = 1,
  scattering = 0.6,
  maxDistance,
  depthTexture = null,
} = {}) {
  const settings = resolveVolumetricTier(tier);
  const baseColor = vector3(color, 'volumetricPass: color');
  const light = vector3(lightDir, 'volumetricPass: lightDir');
  nonNegative(density, 'volumetricPass: density');
  number(ground, 'volumetricPass: ground');
  positive(falloff, 'volumetricPass: falloff');
  const phase = phaseFactor(1, scattering);
  const distance = maxDistance === undefined
    ? settings.maxDistance
    : positive(maxDistance, 'volumetricPass: maxDistance');
  const uniforms = {
    tDiffuse: { value: null },
    tDepth: { value: depthTexture },
    uResolution: { value: [1, 1] },
    uColor: { value: baseColor },
    uLightDir: { value: light },
    uDensity: { value: density },
    uGround: { value: ground },
    uFalloff: { value: falloff },
    uMaxDistance: { value: distance },
    uPhase: { value: phase },
  };
  return {
    name: 'volumetric',
    fragment: VOLUMETRIC_FRAGMENT,
    uniforms,
    defines: { STEPS: settings.steps },
    steps: settings.steps,
    maxDistance: distance,
    resolutionScale: settings.resolutionScale,
    requiresDepth: true,
    license: 'MIT',
    sha256: VOLUMETRIC_FRAGMENT_SHA256,
    update(dt, params) {
      if (!params) return;
      if (params.density !== undefined) {
        uniforms.uDensity.value = nonNegative(params.density, 'volumetricPass.update: density');
      }
      if (params.ground !== undefined) {
        uniforms.uGround.value = number(params.ground, 'volumetricPass.update: ground');
      }
      if (params.falloff !== undefined) {
        uniforms.uFalloff.value = positive(params.falloff, 'volumetricPass.update: falloff');
      }
      if (params.color !== undefined) {
        uniforms.uColor.value = vector3(params.color, 'volumetricPass.update: color');
      }
      if (params.lightDir !== undefined) {
        uniforms.uLightDir.value = vector3(params.lightDir, 'volumetricPass.update: lightDir');
      }
      if (params.maxDistance !== undefined) {
        uniforms.uMaxDistance.value = positive(params.maxDistance, 'volumetricPass.update: maxDistance');
      }
      if (params.scattering !== undefined) {
        uniforms.uPhase.value = phaseFactor(1, params.scattering);
      }
    },
  };
}

/**
 * Volumetric rig: eased density toward a target, tier budgets, a fixed density for reduced
 * motion and a matching pass builder. `update(dt, target, { reducedMotion, tier })` returns
 * the density; `densityAt(height)` samples the height fog; `pass(options)` builds the pass.
 */
export function createVolumetricRig(options = {}) {
  const opts = optionsOf(options, 'createVolumetricRig');
  const densityStart = nonNegative(opts.density ?? 1, 'createVolumetricRig: density');
  number(opts.ground ?? 0, 'createVolumetricRig: ground');
  positive(opts.falloff ?? 1, 'createVolumetricRig: falloff');
  const scattering = number(opts.scattering ?? 0.6, 'createVolumetricRig: scattering');
  phaseFactor(1, scattering);
  positive(opts.speed ?? 3, 'createVolumetricRig: speed');
  let settings = resolveVolumetricTier(opts.tier ?? 'high');
  let density = densityStart;
  let targetDensity = densityStart;
  const ground = opts.ground ?? 0;
  const falloff = opts.falloff ?? 1;
  const speed = opts.speed ?? 3;
  const staticDensity = opts.staticDensity === undefined || opts.staticDensity === null
    ? densityStart
    : nonNegative(opts.staticDensity, 'createVolumetricRig: staticDensity');

  function setTier(tier) {
    settings = resolveVolumetricTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    targetDensity = nonNegative(value, 'createVolumetricRig.setTarget: density');
    return targetDensity;
  }

  function update(dt, target, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createVolumetricRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createVolumetricRig.update');
    if (target !== undefined && target !== null) setTarget(target);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.reducedMotion) {
      density = staticDensity;
      return density;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    density += (targetDensity - density) * alpha;
    return density;
  }

  function densityAt(height) {
    return fogDensity(height, ground, falloff, density);
  }

  function pass(passOptions = {}) {
    return volumetricPass({
      tier: settings.quality,
      density,
      ground,
      falloff,
      scattering,
      ...passOptions,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    densityAt,
    pass,
    get density() { return density; },
    get targetDensity() { return targetDensity; },
    get ground() { return ground; },
    get falloff() { return falloff; },
    get scattering() { return scattering; },
    get tier() { return settings.quality; },
    get steps() { return settings.steps; },
    get maxDistance() { return settings.maxDistance; },
    get staticDensity() { return staticDensity; },
  };
}
