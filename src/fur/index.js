// Opt-in fur module: tier shell, segment and strand budgets; validated normalized shell
// layer heights; a deterministic comb-bent strand from root to tip; an eased wind-bend rig
// with a reduced-motion rest pose and tier switching; and a hash-pinned MIT shell-layer GLSL
// snippet. Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { shells: 12, segments: 8, strands: 1024, resolutionScale: 1 },
  medium: { shells: 6, segments: 5, strands: 512, resolutionScale: 0.75 },
  low: { shells: 3, segments: 3, strands: 128, resolutionScale: 0.5 },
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
  return value.map((entry, index) => number(entry, `${name}[${index}]`));
}

function vector3(value, name) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw TYPE(`${name} must be a three-number array`);
  }
  return value.map((entry, index) => number(entry, `${name}[${index}]`));
}

function normalizeVector(vector, name) {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  if (length === 0) {
    throw TYPE(`${name} must not be the zero vector`);
  }
  return vector.map((entry) => entry / length);
}

function combDirection(point, combScale) {
  const x = Math.sin((point[1] + point[2] + 0.7) * combScale);
  const y = Math.sin((point[0] + point[2] + 1.3) * combScale) * 0.5;
  const z = Math.cos((point[0] - point[1] + 0.4) * combScale);
  const length = Math.hypot(x, y, z);
  if (length === 0) return [0, 1, 0];
  return [x / length, y / length, z / length];
}

/** Resolve tier budgets for fur shells; unknown tiers fall back to high. */
export function resolveFurTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { shells, segments, strands, resolutionScale } = TIERS[quality];
  return { quality, shells, segments, strands, resolutionScale, enabled: true };
}

/**
 * Normalized shell layer heights for the tier's shell count, from 0 at the root to 1 at the
 * tip. `bias` (default 1) skews the layers: values above 1 cluster layers toward the root.
 */
export function shellOffsets(tier = 'high', options = {}) {
  const settings = resolveFurTier(tier);
  const opts = optionsOf(options, 'shellOffsets');
  const bias = opts.bias === undefined ? 1 : positive(opts.bias, 'shellOffsets: bias');
  const offsets = [];
  for (let index = 0; index < settings.shells; index += 1) {
    const base = index / (settings.shells - 1);
    offsets.push(bias === 1 ? base : Math.pow(base, bias));
  }
  return offsets;
}

/**
 * Deterministic comb-bent strand from `root` to `tip`: the endpoints stay fixed and interior
 * points bow along the comb field at that root, scaled by `curl` and the tier's segment count.
 */
export function combStrand(root, tip, options = {}) {
  const r = vector3(root, 'combStrand: root');
  const t = vector3(tip, 'combStrand: tip');
  const opts = optionsOf(options, 'combStrand');
  const settings = resolveFurTier(opts.tier ?? 'high');
  const segments = opts.segments === undefined
    ? settings.segments
    : integer(opts.segments, 'combStrand: segments');
  const curl = opts.curl === undefined ? 0.1 : nonNegative(opts.curl, 'combStrand: curl');
  const combScale = opts.combScale === undefined
    ? 1
    : positive(opts.combScale, 'combStrand: combScale');
  const direction = combDirection(r, combScale);
  const points = [];
  for (let index = 0; index <= segments; index += 1) {
    const step = index / segments;
    const bow = curl * 4 * step * (1 - step);
    points.push([
      r[0] + (t[0] - r[0]) * step + direction[0] * bow,
      r[1] + (t[1] - r[1]) * step + direction[1] * bow,
      r[2] + (t[2] - r[2]) * step + direction[2] * bow,
    ]);
  }
  return points;
}

export const FUR_GLSL_SHA256 = '79c5e5deb81f8ee87e64db9c55eb0ab0dbe1679549b77be0279925571a9fb94d';

export const FUR_GLSL = String.raw`// Proscenium fur shell helper - MIT License
// Shell-layer fur fragment: discards by comb density and blends root to tip colour.
precision highp float;
uniform vec3 uFurColor;
uniform vec3 uTipColor;
uniform vec2 uWindDir;
uniform float uDensity;
uniform float uCombScale;
uniform float uShellHeight;
varying vec2 vUv;
float comb(vec2 p) {
  return sin(p.x * uCombScale) * cos(p.y * uCombScale);
}
void main() {
  float layer = clamp(vUv.y, 0.0, 1.0) * uShellHeight;
  float strand = comb(vUv * 4.0 + uWindDir * layer) * 0.5 + 0.5;
  float density = uDensity * (1.0 - layer * 0.65);
  if (strand > density) discard;
  vec3 color = mix(uFurColor, uTipColor, layer);
  gl_FragColor = vec4(color, 1.0);
}`;

/**
 * Fur shell snippet descriptor: tier defines SHELLS, SEGMENTS and STRANDS, colour, wind,
 * density, comb and height uniforms, and a pinned MIT shader hash. No three import.
 */
export function furSnippet(options = {}) {
  const opts = optionsOf(options, 'furSnippet');
  const settings = resolveFurTier(opts.tier ?? 'high');
  const furColor = vector3(opts.furColor ?? [0.42, 0.3, 0.2], 'furSnippet: furColor');
  const tipColor = vector3(opts.tipColor ?? [0.95, 0.82, 0.64], 'furSnippet: tipColor');
  const windDir = vector2(opts.windDir ?? [0, 1], 'furSnippet: windDir');
  const density = unit(opts.density ?? 0.6, 'furSnippet: density');
  const combScale = opts.combScale === undefined
    ? 1
    : positive(opts.combScale, 'furSnippet: combScale');
  const height = opts.height === undefined ? 1 : unit(opts.height, 'furSnippet: height');
  const uniforms = {
    uFurColor: { value: furColor },
    uTipColor: { value: tipColor },
    uWindDir: { value: windDir },
    uDensity: { value: density },
    uCombScale: { value: combScale },
    uShellHeight: { value: height },
  };
  return {
    name: 'fur',
    fragment: FUR_GLSL,
    uniforms,
    defines: {
      SHELLS: settings.shells,
      SEGMENTS: settings.segments,
      STRANDS: settings.strands,
    },
    shells: settings.shells,
    segments: settings.segments,
    strands: settings.strands,
    resolutionScale: settings.resolutionScale,
    license: 'MIT',
    sha256: FUR_GLSL_SHA256,
    update(dt, params) {
      if (!params) return;
      const values = optionsOf(params, 'furSnippet.update');
      if (values.furColor !== undefined) {
        uniforms.uFurColor.value = vector3(values.furColor, 'furSnippet.update: furColor');
      }
      if (values.tipColor !== undefined) {
        uniforms.uTipColor.value = vector3(values.tipColor, 'furSnippet.update: tipColor');
      }
      if (values.windDir !== undefined) {
        uniforms.uWindDir.value = vector2(values.windDir, 'furSnippet.update: windDir');
      }
      if (values.density !== undefined) {
        uniforms.uDensity.value = unit(values.density, 'furSnippet.update: density');
      }
      if (values.combScale !== undefined) {
        uniforms.uCombScale.value = positive(values.combScale, 'furSnippet.update: combScale');
      }
      if (values.height !== undefined) {
        uniforms.uShellHeight.value = unit(values.height, 'furSnippet.update: height');
      }
    },
  };
}

/**
 * Fur rig: eased wind bend toward a target, fixed rest bend under reduced motion, tier
 * switching, tier shell layers and comb-bent strands that read the current bend.
 */
export function createFurRig(options = {}) {
  const opts = optionsOf(options, 'createFurRig');
  let settings = resolveFurTier(opts.tier ?? 'high');
  const initial = unit(opts.bend ?? 0, 'createFurRig: bend');
  const staticBend = opts.staticBend === undefined || opts.staticBend === null
    ? initial
    : unit(opts.staticBend, 'createFurRig: staticBend');
  const speed = opts.speed === undefined ? 3 : positive(opts.speed, 'createFurRig: speed');
  const curl = opts.curl === undefined ? 0.1 : nonNegative(opts.curl, 'createFurRig: curl');
  const combScale = opts.combScale === undefined
    ? 1
    : positive(opts.combScale, 'createFurRig: combScale');
  let bend = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveFurTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createFurRig.setTarget: bend');
    return target;
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createFurRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createFurRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.reducedMotion) {
      bend = staticBend;
      return bend;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    bend += (target - bend) * alpha;
    return bend;
  }

  function layers(layerOptions = {}) {
    return shellOffsets(settings.quality, layerOptions);
  }

  function strand(root, tip, strandOptions = {}) {
    const extra = optionsOf(strandOptions, 'createFurRig.strand');
    return combStrand(root, tip, {
      tier: settings.quality,
      combScale,
      curl: curl * bend,
      ...extra,
    });
  }

  function snippet(snippetOptions = {}) {
    const extra = optionsOf(snippetOptions, 'createFurRig.snippet');
    return furSnippet({
      tier: settings.quality,
      combScale,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    layers,
    strand,
    snippet,
    get bend() { return bend; },
    get target() { return target; },
    get staticBend() { return staticBend; },
    get speed() { return speed; },
    get curl() { return curl; },
    get combScale() { return combScale; },
    get tier() { return settings.quality; },
    get shellCount() { return settings.shells; },
    get segments() { return settings.segments; },
    get strands() { return settings.strands; },
    get resolutionScale() { return settings.resolutionScale; },
  };
}
