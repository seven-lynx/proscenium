// Opt-in LUT color grading and film emulation module: tier cube, entry and
// resolution budgets; validated and clamped grade descriptors; named film stock
// presets; deterministic RGB cube build; trilinear 3D LUT sampling; an eased
// grade rig with a reduced-motion static grade and tier switching; and a
// hash-pinned MIT LUT GLSL snippet. Plain data only: no three import and no
// scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { cubeSize: 33, maxEntries: 35937, resolutionScale: 1 },
  medium: { cubeSize: 17, maxEntries: 4913, resolutionScale: 0.75 },
  low: { cubeSize: 9, maxEntries: 729, resolutionScale: 0.5 },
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

function cubeSize(value, name) {
  if (!Number.isInteger(value) || value < 2) {
    throw TYPE(`${name} must be an integer at least 2`);
  }
  return value;
}

/** Resolve tier budgets for LUT color grading; unknown tiers fall back to high. */
export function resolveLutTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { cubeSize: size, maxEntries, resolutionScale } = TIERS[quality];
  return { quality, cubeSize: size, maxEntries, resolutionScale, enabled: true };
}

/**
 * Validated grade descriptor: exposure, contrast and saturation, white-balance
 * temperature and tint, lift, gamma and gain. Numeric fields clamp to a safe
 * range; non-finite or non-number values throw.
 */
export function filmGrade(options = {}) {
  const opts = optionsOf(options, 'filmGrade');
  const exposure = opts.exposure === undefined ? 0 : range(opts.exposure, -4, 4, 'filmGrade: exposure');
  const contrast = opts.contrast === undefined ? 1 : range(opts.contrast, 0, 4, 'filmGrade: contrast');
  const saturation = opts.saturation === undefined ? 1 : range(opts.saturation, 0, 4, 'filmGrade: saturation');
  const temperature = opts.temperature === undefined ? 0 : range(opts.temperature, -1, 1, 'filmGrade: temperature');
  const tint = opts.tint === undefined ? 0 : range(opts.tint, -1, 1, 'filmGrade: tint');
  const lift = opts.lift === undefined
    ? [0, 0, 0]
    : vector3(opts.lift, 'filmGrade: lift').map((entry, index) => range(entry, -1, 1, `filmGrade: lift[${index}]`));
  const gamma = opts.gamma === undefined ? 1 : range(opts.gamma, 0.1, 4, 'filmGrade: gamma');
  const gain = opts.gain === undefined ? 1 : range(opts.gain, 0.01, 4, 'filmGrade: gain');
  return { exposure, contrast, saturation, temperature, tint, lift, gamma, gain };
}

const PRESETS = {
  neutral: {},
  warm: {
    exposure: 0.15,
    contrast: 1.1,
    saturation: 1.05,
    temperature: 0.4,
    tint: 0.05,
    lift: [0.02, 0.01, 0],
    gamma: 0.95,
    gain: 1.05,
  },
  cool: {
    exposure: 0.05,
    contrast: 1.05,
    saturation: 0.95,
    temperature: -0.35,
    tint: -0.05,
    lift: [0, 0.01, 0.02],
    gamma: 1.05,
    gain: 1,
  },
  vintage: {
    exposure: -0.1,
    contrast: 0.9,
    saturation: 0.8,
    temperature: 0.2,
    tint: 0.1,
    lift: [0.05, 0.04, 0.03],
    gamma: 1.1,
    gain: 0.95,
  },
  mono: { contrast: 1.15, saturation: 0, gamma: 1.05 },
};

/** Named film emulation preset: neutral, warm, cool, vintage or mono. */
export function filmPreset(name = 'neutral') {
  if (typeof name !== 'string') {
    throw TYPE('filmPreset: name must be a string');
  }
  const key = name.toLowerCase();
  if (!Object.hasOwn(PRESETS, key)) {
    throw TYPE(`filmPreset: unknown preset ${name}`);
  }
  return { name: key, ...filmGrade(PRESETS[key]) };
}

function gradeColor(rgb, grade) {
  const exposure = 2 ** grade.exposure;
  let r = rgb[0] * exposure;
  let g = rgb[1] * exposure;
  let b = rgb[2] * exposure;
  r *= 1 + 0.25 * grade.temperature;
  b *= 1 - 0.25 * grade.temperature;
  g *= 1 + 0.2 * grade.tint;
  r = (r - 0.5) * grade.contrast + 0.5;
  g = (g - 0.5) * grade.contrast + 0.5;
  b = (b - 0.5) * grade.contrast + 0.5;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  r = luma + (r - luma) * grade.saturation;
  g = luma + (g - luma) * grade.saturation;
  b = luma + (b - luma) * grade.saturation;
  r = r * grade.gain + grade.lift[0];
  g = g * grade.gain + grade.lift[1];
  b = b * grade.gain + grade.lift[2];
  const inverse = 1 / grade.gamma;
  r = Math.pow(clamp01(r), inverse);
  g = Math.pow(clamp01(g), inverse);
  b = Math.pow(clamp01(b), inverse);
  return [clamp01(r), clamp01(g), clamp01(b)];
}

/**
 * Deterministic RGB cube built from a grade: size^3 entries in red-fastest
 * order (index = (b * size * size + g * size + r) * 3) over domain [0, 1].
 */
export function buildLut(grade = {}, size) {
  const normalized = filmGrade(grade);
  const dim = size === undefined ? 9 : cubeSize(size, 'buildLut: size');
  const data = new Float32Array(dim * dim * dim * 3);
  const scale = dim - 1;
  let cursor = 0;
  for (let bIndex = 0; bIndex < dim; bIndex += 1) {
    for (let gIndex = 0; gIndex < dim; gIndex += 1) {
      for (let rIndex = 0; rIndex < dim; rIndex += 1) {
        const graded = gradeColor([rIndex / scale, gIndex / scale, bIndex / scale], normalized);
        data[cursor] = graded[0];
        data[cursor + 1] = graded[1];
        data[cursor + 2] = graded[2];
        cursor += 3;
      }
    }
  }
  return {
    size: dim,
    entries: dim * dim * dim,
    data,
    domain: [0, 1],
    grade: normalized,
  };
}

const lerp = (from, to, alpha) => from + (to - from) * alpha;

/**
 * Trilinear 3D LUT lookup: the input color clamps to [0, 1], the eight
 * neighbouring cube entries blend by fractional position and the interpolated
 * RGB array returns.
 */
export function sampleLut(lut, color) {
  if (lut === null || typeof lut !== 'object' || Array.isArray(lut)) {
    throw TYPE('sampleLut: lut must be an object');
  }
  const dim = cubeSize(lut.size, 'sampleLut: lut.size');
  const { data } = lut;
  if (!Array.isArray(data) && !(data instanceof Float32Array)) {
    throw TYPE('sampleLut: lut.data must be an array of numbers');
  }
  const expected = dim * dim * dim * 3;
  if (data.length !== expected) {
    throw TYPE(`sampleLut: lut.data must have ${expected} entries`);
  }
  const rgb = color3(color, 'sampleLut: color');
  const scale = dim - 1;
  const fr = rgb[0] * scale;
  const fg = rgb[1] * scale;
  const fb = rgb[2] * scale;
  const r0 = Math.min(dim - 1, Math.floor(fr));
  const g0 = Math.min(dim - 1, Math.floor(fg));
  const b0 = Math.min(dim - 1, Math.floor(fb));
  const r1 = Math.min(dim - 1, r0 + 1);
  const g1 = Math.min(dim - 1, g0 + 1);
  const b1 = Math.min(dim - 1, b0 + 1);
  const tr = fr - r0;
  const tg = fg - g0;
  const tb = fb - b0;
  const at = (r, g, b, channel) => data[((b * dim * dim + g * dim + r) * 3) + channel];
  const result = [0, 0, 0];
  for (let channel = 0; channel < 3; channel += 1) {
    const c000 = at(r0, g0, b0, channel);
    const c100 = at(r1, g0, b0, channel);
    const c010 = at(r0, g1, b0, channel);
    const c110 = at(r1, g1, b0, channel);
    const c001 = at(r0, g0, b1, channel);
    const c101 = at(r1, g0, b1, channel);
    const c011 = at(r0, g1, b1, channel);
    const c111 = at(r1, g1, b1, channel);
    const x00 = lerp(c000, c100, tr);
    const x10 = lerp(c010, c110, tr);
    const x01 = lerp(c001, c101, tr);
    const x11 = lerp(c011, c111, tr);
    const y0 = lerp(x00, x10, tg);
    const y1 = lerp(x01, x11, tg);
    result[channel] = lerp(y0, y1, tb);
  }
  return result;
}

export const LUT_GLSL_SHA256 = '32f6b535eb1b0663b3adc4db3eedd497aacba5ca62c5a6415584bfcc31ad5acc';

export const LUT_GLSL = String.raw`// Proscenium LUT grading helper - MIT License
// Trilinear 3D LUT lookup mixed over the source color by intensity.
precision highp float;
uniform sampler3D uLut;
uniform float uIntensity;
varying vec3 vColor;
void main() {
  vec3 source = clamp(vColor, 0.0, 1.0);
  vec3 graded = texture(uLut, source).rgb;
  float mixValue = clamp(uIntensity, 0.0, 1.0);
  gl_FragColor = vec4(mix(source, graded, mixValue), 1.0);
}`;

/**
 * LUT snippet descriptor: tier defines LUT_SIZE and MAX_ENTRIES, uniforms for
 * the 3D LUT texture and intensity, and a pinned MIT shader hash. No three
 * import.
 */
export function lutSnippet(options = {}) {
  const opts = optionsOf(options, 'lutSnippet');
  const settings = resolveLutTier(opts.tier === undefined ? 'high' : opts.tier);
  const intensity = opts.intensity === undefined ? 1 : unit(opts.intensity, 'lutSnippet: intensity');
  const grade = filmGrade(opts.grade === undefined ? {} : opts.grade);
  if (opts.texture !== undefined && opts.texture !== null && typeof opts.texture !== 'object') {
    throw TYPE('lutSnippet: texture must be an object or null');
  }
  const uniforms = {
    uLut: { value: opts.texture === undefined ? null : opts.texture },
    uIntensity: { value: intensity },
  };
  return {
    name: 'lut',
    fragment: LUT_GLSL,
    uniforms,
    defines: { LUT_SIZE: settings.cubeSize, MAX_ENTRIES: settings.maxEntries },
    cubeSize: settings.cubeSize,
    maxEntries: settings.maxEntries,
    resolutionScale: settings.resolutionScale,
    intensity,
    grade,
    license: 'MIT',
    sha256: LUT_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('lutSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'lutSnippet.update');
      if (values.intensity !== undefined) {
        uniforms.uIntensity.value = unit(values.intensity, 'lutSnippet.update: intensity');
      }
      if (values.texture !== undefined) {
        if (values.texture !== null && typeof values.texture !== 'object') {
          throw TYPE('lutSnippet.update: texture must be an object or null');
        }
        uniforms.uLut.value = values.texture;
      }
    },
  };
}

/**
 * Grade rig: eased intensity toward a target, fixed static intensity under
 * reduced motion, tier switching, mutable grade and tier-aware lut and snippet
 * helpers.
 */
export function createLutRig(options = {}) {
  const opts = optionsOf(options, 'createLutRig');
  let settings = resolveLutTier(opts.tier === undefined ? 'high' : opts.tier);
  const initial = opts.intensity === undefined ? 1 : unit(opts.intensity, 'createLutRig: intensity');
  const staticIntensity = opts.staticIntensity === undefined || opts.staticIntensity === null
    ? initial
    : unit(opts.staticIntensity, 'createLutRig: staticIntensity');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createLutRig: speed');
  let currentGrade = filmGrade(opts.grade === undefined ? {} : opts.grade);
  let intensity = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveLutTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createLutRig.setTarget: intensity');
    return target;
  }

  function setGrade(grade) {
    currentGrade = filmGrade(grade);
    return { ...currentGrade, lift: [...currentGrade.lift] };
  }

  function grade() {
    return { ...currentGrade, lift: [...currentGrade.lift] };
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createLutRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createLutRig.update');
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

  function lut(overrides = {}) {
    const extra = optionsOf(overrides, 'createLutRig.lut');
    const active = extra.grade === undefined ? currentGrade : filmGrade(extra.grade);
    const size = extra.size === undefined
      ? settings.cubeSize
      : cubeSize(extra.size, 'createLutRig.lut: size');
    return buildLut(active, size);
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createLutRig.snippet');
    return lutSnippet({
      tier: settings.quality,
      intensity,
      grade: grade(),
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    setGrade,
    grade,
    update,
    lut,
    snippet,
    get intensity() { return intensity; },
    get target() { return target; },
    get staticIntensity() { return staticIntensity; },
    get speed() { return speed; },
    get tier() { return settings.quality; },
    get cubeSize() { return settings.cubeSize; },
    get maxEntries() { return settings.maxEntries; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}
