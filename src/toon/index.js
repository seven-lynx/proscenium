// Opt-in toon module: tier band, rim power, rim strength and shadow-threshold budgets;
// clamped banded diffuse ramp; normalized fresnel rim highlight; an eased rim rig with a
// reduced-motion static tone and tier switching; and a hash-pinned MIT cel shading GLSL
// snippet. Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { bands: 5, rimPower: 3, rimStrength: 0.35, shadowThreshold: 0.2, resolutionScale: 0.5 },
  medium: { bands: 4, rimPower: 2.5, rimStrength: 0.25, shadowThreshold: 0.3, resolutionScale: 0.375 },
  low: { bands: 3, rimPower: 2, rimStrength: 0.15, shadowThreshold: 0.4, resolutionScale: 0.25 },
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

function thresholdValue(value, name) {
  if (!finite(value) || value < 0 || value >= 1) {
    throw TYPE(`${name} must be a finite number in [0, 1)`);
  }
  return value;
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

function unitVector3(value, name) {
  return vector(value, name, 3).map((entry, index) => unit(entry, `${name}[${index}]`));
}

function direction3(value, name) {
  const entries = vector(value, name, 3).map((entry, index) => number(entry, `${name}[${index}]`));
  const length = Math.hypot(...entries);
  if (length === 0) {
    throw TYPE(`${name} must be non-zero`);
  }
  return entries;
}

/** Resolve tier budgets for toon shading; unknown tiers fall back to high. */
export function resolveToonTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { bands, rimPower, rimStrength, shadowThreshold, resolutionScale } = TIERS[quality];
  return { quality, bands, rimPower, rimStrength, shadowThreshold, resolutionScale, enabled: true };
}

/**
 * Banded diffuse ramp in [0, 1]: values at or below `threshold` are shadow, the rest is
 * quantized into `bands` even steps.
 */
export function toonRamp(nDotL, bands = 4, options = {}) {
  const value = number(nDotL, 'toonRamp: nDotL');
  const count = integer(bands, 'toonRamp: bands');
  const opts = optionsOf(options, 'toonRamp');
  const threshold = opts.threshold === undefined
    ? 0
    : thresholdValue(opts.threshold, 'toonRamp: threshold');
  const lit = clamp01(value);
  if (lit <= threshold) return 0;
  const scaled = Math.ceil(((lit - threshold) / (1 - threshold)) * count);
  return clamp01(Math.min(count, scaled) / count);
}

/**
 * Fresnel rim highlight in [0, 1]: `strength * (1 - |n . v|)^power`, with both vectors
 * normalized first and zero-length vectors rejected.
 */
export function rimLight(normal, viewDir, options = {}) {
  const n = vector(normal, 'rimLight: normal', 3)
    .map((entry, index) => number(entry, `rimLight: normal[${index}]`));
  const v = vector(viewDir, 'rimLight: viewDir', 3)
    .map((entry, index) => number(entry, `rimLight: viewDir[${index}]`));
  const opts = optionsOf(options, 'rimLight');
  const power = opts.power === undefined ? 3 : positive(opts.power, 'rimLight: power');
  const strength = opts.strength === undefined ? 0.35 : unit(opts.strength, 'rimLight: strength');
  const nLength = Math.hypot(...n);
  const vLength = Math.hypot(...v);
  if (nLength === 0 || vLength === 0) {
    throw TYPE('rimLight: normal and viewDir must be non-zero');
  }
  let dot = 0;
  for (let index = 0; index < 3; index += 1) {
    dot += n[index] * v[index];
  }
  const cosine = Math.min(1, Math.abs(dot / (nLength * vLength)));
  return clamp01(Math.pow(1 - cosine, power) * strength);
}

export const TOON_GLSL_SHA256 = '8e3420ecaee073b1f08126f2e3d282873b4b9227daf76b0a1eea5b5111d7c40b';

export const TOON_GLSL = String.raw`// Proscenium toon helper - MIT License
// Banded cel shading with a thresholded shadow and fresnel rim highlight.
precision highp float;
uniform float uShadowThreshold;
uniform float uRimStrength;
uniform float uRimPower;
uniform vec3 uBaseColor;
uniform vec3 uRimColor;
uniform vec3 uLightDir;
uniform vec3 uNormal;
uniform vec3 uViewDir;
varying vec2 vUv;
float toonRamp(float ndotl) {
  float lit = clamp(ndotl, 0.0, 1.0);
  if (lit <= uShadowThreshold) {
    return 0.0;
  }
  float scaled = ceil(((lit - uShadowThreshold) / (1.0 - uShadowThreshold)) * float(BANDS));
  return clamp(scaled / float(BANDS), 0.0, 1.0);
}
float rimLight(vec3 n, vec3 v) {
  float fresnel = pow(1.0 - clamp(abs(dot(normalize(n), normalize(v))), 0.0, 1.0), max(uRimPower, 1e-4));
  return clamp(fresnel * uRimStrength, 0.0, 1.0);
}
void main() {
  float ramp = toonRamp(dot(normalize(uNormal), normalize(uLightDir)));
  float rim = rimLight(uNormal, uViewDir);
  vec3 shade = uBaseColor * ramp + uRimColor * rim;
  gl_FragColor = vec4(shade, 1.0);
}`;

/**
 * Toon snippet descriptor: tier define BANDS, rim strength, rim power, shadow threshold,
 * base colour, rim colour, light direction, normal and view direction uniforms, and a
 * pinned MIT shader hash. No three import.
 */
export function toonSnippet(options = {}) {
  const opts = optionsOf(options, 'toonSnippet');
  const settings = resolveToonTier(opts.tier ?? 'high');
  const bands = opts.bands === undefined
    ? settings.bands
    : integer(opts.bands, 'toonSnippet: bands');
  const rimPower = opts.rimPower === undefined
    ? settings.rimPower
    : positive(opts.rimPower, 'toonSnippet: rimPower');
  const rimStrength = opts.rimStrength === undefined
    ? settings.rimStrength
    : unit(opts.rimStrength, 'toonSnippet: rimStrength');
  const shadowThreshold = opts.shadowThreshold === undefined
    ? settings.shadowThreshold
    : thresholdValue(opts.shadowThreshold, 'toonSnippet: shadowThreshold');
  const baseColor = opts.baseColor === undefined
    ? [1, 1, 1]
    : unitVector3(opts.baseColor, 'toonSnippet: baseColor');
  const rimColor = opts.rimColor === undefined
    ? [1, 1, 1]
    : unitVector3(opts.rimColor, 'toonSnippet: rimColor');
  const lightDir = opts.lightDir === undefined
    ? [0, 1, 0]
    : direction3(opts.lightDir, 'toonSnippet: lightDir');
  const normal = opts.normal === undefined
    ? [0, 1, 0]
    : direction3(opts.normal, 'toonSnippet: normal');
  const viewDir = opts.viewDir === undefined
    ? [0, 0, 1]
    : direction3(opts.viewDir, 'toonSnippet: viewDir');
  const uniforms = {
    uShadowThreshold: { value: shadowThreshold },
    uRimStrength: { value: rimStrength },
    uRimPower: { value: rimPower },
    uBaseColor: { value: baseColor },
    uRimColor: { value: rimColor },
    uLightDir: { value: lightDir },
    uNormal: { value: normal },
    uViewDir: { value: viewDir },
  };
  return {
    name: 'toon',
    fragment: TOON_GLSL,
    uniforms,
    defines: { BANDS: bands },
    bands,
    rimPower,
    rimStrength,
    shadowThreshold,
    resolutionScale: settings.resolutionScale,
    license: 'MIT',
    sha256: TOON_GLSL_SHA256,
    update(dt, params) {
      if (!params) return;
      const values = optionsOf(params, 'toonSnippet.update');
      if (values.rimStrength !== undefined) {
        uniforms.uRimStrength.value = unit(values.rimStrength, 'toonSnippet.update: rimStrength');
      }
      if (values.rimPower !== undefined) {
        uniforms.uRimPower.value = positive(values.rimPower, 'toonSnippet.update: rimPower');
      }
      if (values.shadowThreshold !== undefined) {
        uniforms.uShadowThreshold.value = thresholdValue(
          values.shadowThreshold,
          'toonSnippet.update: shadowThreshold',
        );
      }
      if (values.baseColor !== undefined) {
        uniforms.uBaseColor.value = unitVector3(values.baseColor, 'toonSnippet.update: baseColor');
      }
      if (values.rimColor !== undefined) {
        uniforms.uRimColor.value = unitVector3(values.rimColor, 'toonSnippet.update: rimColor');
      }
      if (values.lightDir !== undefined) {
        uniforms.uLightDir.value = direction3(values.lightDir, 'toonSnippet.update: lightDir');
      }
      if (values.normal !== undefined) {
        uniforms.uNormal.value = direction3(values.normal, 'toonSnippet.update: normal');
      }
      if (values.viewDir !== undefined) {
        uniforms.uViewDir.value = direction3(values.viewDir, 'toonSnippet.update: viewDir');
      }
    },
  };
}

/**
 * Toon rig: eased rim strength toward a target, fixed static rim strength under reduced
 * motion, tier switching, and tier-aware ramp, rim and snippet helpers.
 */
export function createToonRig(options = {}) {
  const opts = optionsOf(options, 'createToonRig');
  let settings = resolveToonTier(opts.tier ?? 'high');
  const initial = opts.rimStrength === undefined
    ? settings.rimStrength
    : unit(opts.rimStrength, 'createToonRig: rimStrength');
  const staticStrength = opts.staticRimStrength === undefined || opts.staticRimStrength === null
    ? initial
    : unit(opts.staticRimStrength, 'createToonRig: staticRimStrength');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createToonRig: speed');
  const rimPower = opts.rimPower === undefined
    ? settings.rimPower
    : positive(opts.rimPower, 'createToonRig: rimPower');
  const shadowThreshold = opts.shadowThreshold === undefined
    ? settings.shadowThreshold
    : thresholdValue(opts.shadowThreshold, 'createToonRig: shadowThreshold');
  let strength = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveToonTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createToonRig.setTarget: rimStrength');
    return target;
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createToonRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createToonRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.reducedMotion) {
      strength = staticStrength;
      return strength;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    strength += (target - strength) * alpha;
    return strength;
  }

  function ramp(nDotL, rampOptions = {}) {
    const extra = optionsOf(rampOptions, 'createToonRig.ramp');
    const bands = extra.bands === undefined ? settings.bands : extra.bands;
    const threshold = extra.threshold === undefined ? shadowThreshold : extra.threshold;
    return toonRamp(nDotL, bands, { threshold });
  }

  function rim(normal, viewDir, rimOptions = {}) {
    const extra = optionsOf(rimOptions, 'createToonRig.rim');
    return rimLight(normal, viewDir, {
      power: rimPower,
      strength,
      ...extra,
    });
  }

  function snippet(snippetOptions = {}) {
    const extra = optionsOf(snippetOptions, 'createToonRig.snippet');
    return toonSnippet({
      tier: settings.quality,
      rimPower,
      rimStrength: strength,
      shadowThreshold,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    ramp,
    rim,
    snippet,
    get rimStrength() { return strength; },
    get target() { return target; },
    get staticRimStrength() { return staticStrength; },
    get speed() { return speed; },
    get rimPower() { return rimPower; },
    get shadowThreshold() { return shadowThreshold; },
    get tier() { return settings.quality; },
    get bands() { return settings.bands; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}
