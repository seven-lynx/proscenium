// Opt-in decal module: projected decal descriptors, decal point sampling, reflection blur
// weights, tier budgets, a decal rig with reduced-motion static opacity, and a tiered
// screen-space reflection post pass descriptor. Plain data only: no three import and no
// scene objects.

const TYPE = (message) => new TypeError(message);
const RANGE = (message) => new RangeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { maxDecals: 32, blurTaps: 16, resolutionScale: 1 },
  medium: { maxDecals: 16, blurTaps: 8, resolutionScale: 0.75 },
  low: { maxDecals: 8, blurTaps: 4, resolutionScale: 0.5 },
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

function vector3(value, name) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw TYPE(`${name} must be a three-number array`);
  }
  return value.map((entry, index) => number(entry, `${name}[${index}]`));
}

function size2(value, name) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a two-number array`);
  }
  return value.map((entry, index) => positive(entry, `${name}[${index}]`));
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize(vector, name) {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  if (length === 0) {
    throw TYPE(`${name} must not be the zero vector`);
  }
  return vector.map((entry) => entry / length);
}

/** Resolve tier budgets for decals and the reflection pass; unknown tiers fall back to high. */
export function resolveDecalTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxDecals, blurTaps, resolutionScale } = TIERS[quality];
  return { quality, maxDecals, blurTaps, resolutionScale, enabled: true };
}

/**
 * Projected decal descriptor: validated position, unit normal, tangent basis rotated about the
 * normal, size, depth, opacity, colour and a column-major matrix mapping the local [-0.5, 0.5]
 * decal box into world space.
 */
export function projectDecal(options = {}) {
  const opts = optionsOf(options, 'projectDecal');
  const position = vector3(opts.position ?? [0, 0, 0], 'projectDecal: position');
  const normal = normalize(
    vector3(opts.normal ?? [0, 0, 1], 'projectDecal: normal'),
    'projectDecal: normal',
  );
  const size = size2(opts.size ?? [1, 1], 'projectDecal: size');
  const rotation = number(opts.rotation ?? 0, 'projectDecal: rotation');
  const opacity = unit(opts.opacity ?? 1, 'projectDecal: opacity');
  const depth = positive(opts.depth ?? 1, 'projectDecal: depth');
  const color = vector3(opts.color ?? [1, 1, 1], 'projectDecal: color');

  const helper = Math.abs(normal[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
  const baseRight = normalize(cross(helper, normal), 'projectDecal: normal');
  const baseUp = cross(normal, baseRight);
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const right = baseRight.map((entry, index) => entry * cos + baseUp[index] * sin);
  const up = baseUp.map((entry, index) => -baseRight[index] * sin + entry * cos);

  const [width, height] = size;
  const matrix = [
    right[0] * width, right[1] * width, right[2] * width, 0,
    up[0] * height, up[1] * height, up[2] * height, 0,
    normal[0] * depth, normal[1] * depth, normal[2] * depth, 0,
    position[0], position[1], position[2], 1,
  ];

  return {
    position,
    normal,
    right,
    up,
    size,
    rotation,
    opacity,
    depth,
    color,
    matrix,
  };
}

/**
 * Sample a world point against a projected decal descriptor: UV inside the decal box, signed
 * depth along the normal, whether the point falls inside and an opacity weight that fades to
 * zero at the box depth boundary.
 */
export function sampleDecal(point, decal) {
  const p = vector3(point, 'sampleDecal: point');
  const descriptor = optionsOf(decal, 'sampleDecal');
  const position = vector3(descriptor.position, 'sampleDecal: decal.position');
  const right = vector3(descriptor.right, 'sampleDecal: decal.right');
  const up = vector3(descriptor.up, 'sampleDecal: decal.up');
  const normal = vector3(descriptor.normal, 'sampleDecal: decal.normal');
  const size = size2(descriptor.size, 'sampleDecal: decal.size');
  const depth = positive(descriptor.depth, 'sampleDecal: decal.depth');
  const opacity = unit(descriptor.opacity ?? 1, 'sampleDecal: decal.opacity');

  const delta = [p[0] - position[0], p[1] - position[1], p[2] - position[2]];
  const u = 0.5 + dot(delta, right) / size[0];
  const v = 0.5 + dot(delta, up) / size[1];
  const along = dot(delta, normal);
  const half = depth / 2;
  const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1 && Math.abs(along) <= half;
  const fade = 1 - Math.min(1, Math.abs(along) / half);
  const weight = inside ? clamp01(opacity * fade) : 0;

  return { u, v, depth: along, inside, weight };
}

/**
 * Clamped screen-space reflection blur weight in [0, 1]: grows with surface roughness and ray
 * distance, and shrinks toward the screen edge. Negative inputs throw; values above 1 clamp.
 */
export function reflectionBlurWeight(roughness = 0, distance = 0, edge = 0) {
  const r = unit(roughness, 'reflectionBlurWeight: roughness');
  const d = unit(distance, 'reflectionBlurWeight: distance');
  const e = unit(edge, 'reflectionBlurWeight: edge');
  return clamp01(Math.sqrt(r) * (0.5 + 0.5 * d) * (1 - 0.5 * e));
}

export const DECAL_FRAGMENT_SHA256 = '198a59f879ac34de6d31f0e4f6d423a12b913fa8757162b0197e2c1c6e0954f4';

export const DECAL_FRAGMENT = String.raw`precision highp float;
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform sampler2D tDecals;
uniform vec2 uResolution;
uniform float uRoughness;
uniform float uThickness;
uniform float uMaxDistance;
uniform float uBlurWeight;
uniform float uDecalOpacity;
varying vec2 vUv;
void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  float depth = texture2D(tDepth, vUv).x;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < BLUR_TAPS; i++) {
    float t = (float(i) + 0.5) / float(BLUR_TAPS);
    vec2 offset = vec2(t * uBlurWeight, 0.0) / max(uResolution, vec2(1.0));
    sum += texture2D(tDiffuse, clamp(vUv + offset, 0.0, 1.0)).rgb;
  }
  vec3 reflection = sum / float(BLUR_TAPS);
  float fade = 1.0 - smoothstep(uMaxDistance * 0.5, uMaxDistance + uThickness, depth);
  vec4 decal = texture2D(tDecals, vUv);
  float decalWeight = clamp(decal.a * uDecalOpacity, 0.0, 1.0);
  vec3 color = mix(base.rgb, reflection, clamp(uRoughness * fade, 0.0, 1.0));
  color = mix(color, decal.rgb, decalWeight);
  gl_FragColor = vec4(color, base.a);
}`;

/**
 * Screen-space reflection and decal post pass descriptor: tier defines BLUR_TAPS and
 * MAX_DECALS, roughness/thickness/opacity/blur uniforms and caller-supplied depth and decal
 * texture uniforms. MIT, hash-pinned and no three import.
 */
export function reflectionPass({
  tier = 'high',
  roughness = 0.2,
  thickness = 0.5,
  maxDistance = 8,
  blurWeight,
  opacity = 1,
  decalTexture = null,
  depthTexture = null,
} = {}) {
  const settings = resolveDecalTier(tier);
  const rough = unit(roughness, 'reflectionPass: roughness');
  const thick = positive(thickness, 'reflectionPass: thickness');
  const distance = positive(maxDistance, 'reflectionPass: maxDistance');
  const blur = blurWeight === undefined
    ? reflectionBlurWeight(rough, 1, 0)
    : unit(blurWeight, 'reflectionPass: blurWeight');
  const decalOpacity = unit(opacity, 'reflectionPass: opacity');

  const uniforms = {
    tDiffuse: { value: null },
    tDepth: { value: depthTexture },
    tDecals: { value: decalTexture },
    uResolution: { value: [1, 1] },
    uRoughness: { value: rough },
    uThickness: { value: thick },
    uMaxDistance: { value: distance },
    uBlurWeight: { value: blur },
    uDecalOpacity: { value: decalOpacity },
  };

  return {
    name: 'decal',
    fragment: DECAL_FRAGMENT,
    uniforms,
    defines: { BLUR_TAPS: settings.blurTaps, MAX_DECALS: settings.maxDecals },
    blurTaps: settings.blurTaps,
    maxDecals: settings.maxDecals,
    resolutionScale: settings.resolutionScale,
    requiresDepth: true,
    license: 'MIT',
    sha256: DECAL_FRAGMENT_SHA256,
    update(dt, params) {
      if (!params) return;
      if (params.roughness !== undefined) {
        uniforms.uRoughness.value = unit(params.roughness, 'reflectionPass.update: roughness');
      }
      if (params.thickness !== undefined) {
        uniforms.uThickness.value = positive(params.thickness, 'reflectionPass.update: thickness');
      }
      if (params.maxDistance !== undefined) {
        uniforms.uMaxDistance.value = positive(
          params.maxDistance,
          'reflectionPass.update: maxDistance',
        );
      }
      if (params.blurWeight !== undefined) {
        uniforms.uBlurWeight.value = unit(params.blurWeight, 'reflectionPass.update: blurWeight');
      }
      if (params.opacity !== undefined) {
        uniforms.uDecalOpacity.value = unit(params.opacity, 'reflectionPass.update: opacity');
      }
    },
  };
}

/**
 * Decal rig: a tier-budgeted decal list, eased opacity toward a target, a fixed opacity for
 * reduced motion and a matching reflection pass. `update(dt, target, { reducedMotion, tier })`
 * returns the opacity; `sample(point)` returns the strongest decal hit or null; `pass(options)`
 * builds the pass.
 */
export function createDecalRig(options = {}) {
  const opts = optionsOf(options, 'createDecalRig');
  let settings = resolveDecalTier(opts.tier ?? 'high');
  let current = unit(opts.opacity ?? 1, 'createDecalRig: opacity');
  let target = current;
  const staticOpacity = opts.staticOpacity === undefined || opts.staticOpacity === null
    ? current
    : unit(opts.staticOpacity, 'createDecalRig: staticOpacity');
  const speed = positive(opts.speed ?? 4, 'createDecalRig: speed');
  const roughness = unit(opts.roughness ?? 0.2, 'createDecalRig: roughness');
  const thickness = positive(opts.thickness ?? 0.5, 'createDecalRig: thickness');
  const maxDistance = positive(opts.maxDistance ?? 8, 'createDecalRig: maxDistance');

  const decals = [];
  const initial = opts.decals ?? [];
  if (!Array.isArray(initial)) {
    throw TYPE('createDecalRig: decals must be an array');
  }
  if (initial.length > settings.maxDecals) {
    throw RANGE(
      `createDecalRig: ${initial.length} decals exceed the ${settings.quality} budget of ${settings.maxDecals}`,
    );
  }
  for (const entry of initial) {
    decals.push(projectDecal(entry));
  }

  function setTier(tier) {
    settings = resolveDecalTier(tier);
    if (decals.length > settings.maxDecals) decals.length = settings.maxDecals;
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createDecalRig.setTarget: opacity');
    return target;
  }

  function add(decalOptions) {
    if (decals.length >= settings.maxDecals) {
      throw RANGE(
        `createDecalRig.add: ${settings.quality} budget of ${settings.maxDecals} decals reached`,
      );
    }
    const descriptor = projectDecal(decalOptions);
    decals.push(descriptor);
    return descriptor;
  }

  function clear() {
    decals.length = 0;
  }

  function list() {
    return decals.slice();
  }

  function sample(point) {
    let best = null;
    for (const descriptor of decals) {
      const hit = sampleDecal(point, descriptor);
      if (hit.weight > 0 && (best === null || hit.weight > best.weight)) {
        best = { ...hit, decal: descriptor };
      }
    }
    return best;
  }

  function update(dt, targetOpacity, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createDecalRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createDecalRig.update');
    if (targetOpacity !== undefined && targetOpacity !== null) setTarget(targetOpacity);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.reducedMotion) {
      current = staticOpacity;
      return current;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    current += (target - current) * alpha;
    return current;
  }

  function pass(passOptions = {}) {
    return reflectionPass({
      tier: settings.quality,
      roughness,
      thickness,
      maxDistance,
      opacity: current,
      ...passOptions,
    });
  }

  return {
    setTier,
    setTarget,
    add,
    clear,
    list,
    sample,
    update,
    pass,
    get opacity() { return current; },
    get targetOpacity() { return target; },
    get staticOpacity() { return staticOpacity; },
    get tier() { return settings.quality; },
    get maxDecals() { return settings.maxDecals; },
    get blurTaps() { return settings.blurTaps; },
    get resolutionScale() { return settings.resolutionScale; },
    get count() { return decals.length; },
    get roughness() { return roughness; },
    get thickness() { return thickness; },
    get maxDistance() { return maxDistance; },
    get speed() { return speed; },
  };
}
