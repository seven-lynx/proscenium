// Opt-in procedural cloud deck module: tier octave, layer, step and resolution
// budgets; validated and clamped coverage, density, scale, speed, offset, sun
// and brightness descriptors; a deterministic layered cloud density field; a
// clamped forward sun-scatter term; an eased coverage rig with a reduced-motion
// static sky and tier switching; and a hash-pinned MIT cloud deck GLSL snippet.
// Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { octaves: 5, layers: 3, maxSteps: 48, resolutionScale: 0.5 },
  medium: { octaves: 3, layers: 2, maxSteps: 24, resolutionScale: 0.375 },
  low: { octaves: 1, layers: 1, maxSteps: 12, resolutionScale: 0.25 },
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

function vector2(value, name) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a two-number array`);
  }
  return value.map((entry, index) => number(entry, `${name}[${index}]`));
}

function vector3(value, name) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw TYPE(`${name} must be a three-number array`);
  }
  return value.map((entry, index) => number(entry, `${name}[${index}]`));
}

function smoothstep(edge0, edge1, value) {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash2(x, y) {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function valueNoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y, octaves) {
  let total = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let norm = 0;
  for (let octave = 0; octave < octaves; octave += 1) {
    total += amplitude * valueNoise(x * frequency, y * frequency);
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return norm > 0 ? total / norm : 0;
}

/** Resolve tier budgets for clouds; unknown tiers fall back to high. */
export function resolveCloudsTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { octaves, layers, maxSteps, resolutionScale } = TIERS[quality];
  return { quality, octaves, layers, maxSteps, resolutionScale, enabled: true };
}

/**
 * Validated cloud descriptor: coverage, density, scale, speed, offset, sun and
 * brightness. Numeric fields clamp to a safe range; non-finite or non-number
 * values throw.
 */
export function cloudSettings(options = {}) {
  const opts = optionsOf(options, 'cloudSettings');
  const coverage = opts.coverage === undefined ? 0.5 : range(opts.coverage, 0, 1, 'cloudSettings: coverage');
  const density = opts.density === undefined ? 0.6 : range(opts.density, 0, 1, 'cloudSettings: density');
  const scale = opts.scale === undefined ? 4 : range(opts.scale, 0.01, 100, 'cloudSettings: scale');
  const speed = opts.speed === undefined ? 0.15 : range(opts.speed, 0, 100, 'cloudSettings: speed');
  const offset = opts.offset === undefined
    ? [0, 0]
    : vector2(opts.offset, 'cloudSettings: offset').map((entry, index) => range(entry, -100, 100, `cloudSettings: offset[${index}]`));
  const sun = opts.sun === undefined
    ? [0.4, 0.6, 0.2]
    : vector3(opts.sun, 'cloudSettings: sun').map((entry, index) => range(entry, -1, 1, `cloudSettings: sun[${index}]`));
  const brightness = opts.brightness === undefined ? 0.8 : range(opts.brightness, 0, 1, 'cloudSettings: brightness');
  return { coverage, density, scale, speed, offset, sun, brightness };
}

/**
 * Deterministic layered cloud density in [0, 1] at a dome coordinate and time.
 * Coverage thresholds the fbm field, density scales the shaped result and the
 * deck drifts with speed and offset.
 */
export function cloudDensity(settings = {}, coord = [0, 0], time = 0) {
  const cfg = cloudSettings(settings);
  const point = vector2(coord, 'cloudDensity: coord');
  const t = number(time, 'cloudDensity: time');
  const x = (point[0] + cfg.offset[0] + t * cfg.speed) * cfg.scale;
  const y = (point[1] + cfg.offset[1]) * cfg.scale;
  if (cfg.coverage <= 0 || cfg.density <= 0) return 0;
  const noise = fbm(x, y, 4);
  const threshold = 1 - cfg.coverage;
  const shaped = smoothstep(threshold, threshold + 0.25, noise);
  return clamp01(shaped * cfg.density);
}

/**
 * Forward sun scatter for the cloud deck: Henyey-Greenstein phase normalized
 * to its forward peak, scaled by sun elevation and brightness, clamped to
 * [0, 1].
 */
export function sunScatter(settings = {}, alignment = 1) {
  const cfg = cloudSettings(settings);
  const forward = range(alignment, -1, 1, 'sunScatter: alignment');
  const elevation = clamp01(cfg.sun[1]);
  const g = 0.6;
  const phase = (1 - g * g) / Math.pow(1 + g * g - 2 * g * forward, 1.5);
  const peak = (1 - g * g) / Math.pow(1 + g * g - 2 * g, 1.5);
  return clamp01((phase / peak) * elevation * cfg.brightness);
}

export const CLOUDS_GLSL_SHA256 = '69f000bcb0dcc529f305be1ceb71e587d32f00a4f5ba80faffb7c1c90f82af8d';

export const CLOUDS_GLSL = String.raw`// Proscenium clouds helper - MIT License
// Procedural cloud deck: layered fbm cover, coverage threshold and forward sun scatter.
precision highp float;
uniform float uTime;
uniform float uCoverage;
uniform float uDensity;
uniform float uScale;
uniform float uSpeed;
uniform vec2 uOffset;
uniform vec3 uSun;
uniform float uBrightness;
varying vec2 vUv;
float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float total = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < CLOUD_OCTAVES; i += 1) {
    total += amplitude * noise2(p);
    p *= 2.0;
    amplitude *= 0.5;
  }
  return total;
}
void main() {
  vec2 point = vec2(vUv.x + uOffset.x + uTime * uSpeed, vUv.y + uOffset.y) * uScale;
  float field = fbm(point);
  float cover = smoothstep(1.0 - uCoverage, 1.25 - uCoverage, field) * uDensity;
  if (cover <= 0.001) discard;
  float forward = clamp(dot(normalize(uSun), normalize(vec3(vUv - 0.5, 0.35))), -1.0, 1.0);
  float phase = (1.0 - 0.36) / pow(1.0 + 0.36 - 1.2 * forward, 1.5);
  float sun = clamp(phase * max(uSun.y, 0.0) * uBrightness * 0.1, 0.0, 1.0);
  vec3 lit = mix(vec3(0.55, 0.62, 0.72), vec3(1.0, 0.95, 0.86), sun);
  gl_FragColor = vec4(lit, cover);
}`;

/**
 * Clouds snippet descriptor: tier defines CLOUD_OCTAVES, CLOUD_LAYERS and
 * CLOUD_STEPS, uniforms for time, coverage, density, scale, speed, offset, sun
 * and brightness, and a pinned MIT shader hash. No three import.
 */
export function cloudsSnippet(options = {}) {
  const opts = optionsOf(options, 'cloudsSnippet');
  const settings = resolveCloudsTier(opts.tier === undefined ? 'high' : opts.tier);
  const time = opts.time === undefined ? 0 : number(opts.time, 'cloudsSnippet: time');
  const config = cloudSettings({
    coverage: opts.coverage,
    density: opts.density,
    scale: opts.scale,
    speed: opts.speed,
    offset: opts.offset,
    sun: opts.sun,
    brightness: opts.brightness,
  });
  const uniforms = {
    uTime: { value: time },
    uCoverage: { value: config.coverage },
    uDensity: { value: config.density },
    uScale: { value: config.scale },
    uSpeed: { value: config.speed },
    uOffset: { value: [...config.offset] },
    uSun: { value: [...config.sun] },
    uBrightness: { value: config.brightness },
  };
  return {
    name: 'clouds',
    fragment: CLOUDS_GLSL,
    uniforms,
    defines: {
      CLOUD_OCTAVES: settings.octaves,
      CLOUD_LAYERS: settings.layers,
      CLOUD_STEPS: settings.maxSteps,
    },
    octaves: settings.octaves,
    layers: settings.layers,
    maxSteps: settings.maxSteps,
    resolutionScale: settings.resolutionScale,
    coverage: config.coverage,
    density: config.density,
    scale: config.scale,
    speed: config.speed,
    offset: config.offset,
    sun: config.sun,
    brightness: config.brightness,
    license: 'MIT',
    sha256: CLOUDS_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('cloudsSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'cloudsSnippet.update');
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'cloudsSnippet.update: time');
      }
      if (values.coverage !== undefined) {
        uniforms.uCoverage.value = unit(values.coverage, 'cloudsSnippet.update: coverage');
      }
      if (values.density !== undefined) {
        uniforms.uDensity.value = unit(values.density, 'cloudsSnippet.update: density');
      }
      if (values.scale !== undefined) {
        uniforms.uScale.value = range(values.scale, 0.01, 100, 'cloudsSnippet.update: scale');
      }
      if (values.speed !== undefined) {
        uniforms.uSpeed.value = range(values.speed, 0, 100, 'cloudsSnippet.update: speed');
      }
      if (values.offset !== undefined) {
        uniforms.uOffset.value = vector2(values.offset, 'cloudsSnippet.update: offset')
          .map((entry, index) => range(entry, -100, 100, `cloudsSnippet.update: offset[${index}]`));
      }
      if (values.sun !== undefined) {
        uniforms.uSun.value = vector3(values.sun, 'cloudsSnippet.update: sun')
          .map((entry, index) => range(entry, -1, 1, `cloudsSnippet.update: sun[${index}]`));
      }
      if (values.brightness !== undefined) {
        uniforms.uBrightness.value = unit(values.brightness, 'cloudsSnippet.update: brightness');
      }
    },
  };
}

/**
 * Cloud rig: eased coverage toward a target, fixed static coverage under
 * reduced motion, tier switching, mutable settings and tier-aware density,
 * sun scatter and snippet helpers.
 */
export function createCloudRig(options = {}) {
  const opts = optionsOf(options, 'createCloudRig');
  let settings = resolveCloudsTier(opts.tier === undefined ? 'high' : opts.tier);
  const initial = opts.coverage === undefined ? 0.5 : unit(opts.coverage, 'createCloudRig: coverage');
  const staticCoverage = opts.staticCoverage === undefined || opts.staticCoverage === null
    ? initial
    : unit(opts.staticCoverage, 'createCloudRig: staticCoverage');
  const ease = opts.ease === undefined ? 4 : positive(opts.ease, 'createCloudRig: ease');
  let currentSettings = cloudSettings(opts.settings === undefined ? {} : opts.settings);
  let coverage = initial;
  let target = initial;

  function effectiveSettings() {
    return { ...currentSettings, coverage };
  }

  function setTier(tier) {
    settings = resolveCloudsTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createCloudRig.setTarget: coverage');
    return target;
  }

  function setSettings(next) {
    currentSettings = cloudSettings(next);
    return {
      ...currentSettings,
      offset: [...currentSettings.offset],
      sun: [...currentSettings.sun],
    };
  }

  function settingsView() {
    return {
      ...currentSettings,
      offset: [...currentSettings.offset],
      sun: [...currentSettings.sun],
    };
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createCloudRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createCloudRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.settings !== undefined) setSettings(state.settings);
    if (state.reducedMotion) {
      coverage = staticCoverage;
      return coverage;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-ease * step);
    coverage += (target - coverage) * alpha;
    return coverage;
  }

  function density(coord, time = 0, overrides = {}) {
    const extra = optionsOf(overrides, 'createCloudRig.density');
    const merged = cloudSettings({
      ...effectiveSettings(),
      ...extra,
      coverage: extra.coverage === undefined ? coverage : extra.coverage,
    });
    return cloudDensity(merged, coord, time);
  }

  function scatter(alignment = 1, overrides = {}) {
    const extra = optionsOf(overrides, 'createCloudRig.scatter');
    const merged = cloudSettings({
      ...effectiveSettings(),
      ...extra,
      coverage: extra.coverage === undefined ? coverage : extra.coverage,
    });
    return sunScatter(merged, alignment);
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createCloudRig.snippet');
    return cloudsSnippet({
      tier: settings.quality,
      ...currentSettings,
      coverage,
      offset: [...currentSettings.offset],
      sun: [...currentSettings.sun],
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    setSettings,
    settings: settingsView,
    update,
    density,
    scatter,
    snippet,
    get coverage() { return coverage; },
    get target() { return target; },
    get staticCoverage() { return staticCoverage; },
    get ease() { return ease; },
    get tier() { return settings.quality; },
    get octaves() { return settings.octaves; },
    get layers() { return settings.layers; },
    get maxSteps() { return settings.maxSteps; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}
