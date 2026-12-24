// Opt-in sdf module: tier step, epsilon and distance budgets; validated signed-distance
// primitives; polynomial smooth union; central-difference normal estimation; a tier-capped
// sphere trace; an eased shape-blend rig with reduced-motion static blend; and a hash-pinned
// MIT sphere-trace GLSL snippet. Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { steps: 64, epsilon: 0.001, maxDistance: 64, resolutionScale: 1 },
  medium: { steps: 40, epsilon: 0.002, maxDistance: 48, resolutionScale: 0.75 },
  low: { steps: 20, epsilon: 0.004, maxDistance: 32, resolutionScale: 0.5 },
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

function size3(value, name) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw TYPE(`${name} must be a three-number array`);
  }
  return value.map((entry, index) => positive(entry, `${name}[${index}]`));
}

function normalizeVector(vector, name) {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  if (length === 0) {
    throw TYPE(`${name} must not be the zero vector`);
  }
  return vector.map((entry) => entry / length);
}

function shapeOf(shape, name) {
  const value = shape === undefined ? {} : optionsOf(shape, name);
  const type = value.type ?? 'sphere';
  const center = vector3(value.center ?? [0, 0, 0], `${name}.center`);
  if (type === 'sphere') {
    return { type, center, radius: positive(value.radius ?? 1, `${name}.radius`) };
  }
  if (type === 'box') {
    return { type, center, halfExtents: size3(value.halfExtents ?? [1, 1, 1], `${name}.halfExtents`) };
  }
  if (type === 'torus') {
    return {
      type,
      center,
      majorRadius: positive(value.majorRadius ?? 1, `${name}.majorRadius`),
      minorRadius: positive(value.minorRadius ?? 0.25, `${name}.minorRadius`),
    };
  }
  throw TYPE(`${name}.type must be "sphere", "box" or "torus"`);
}

function copyShape(shape) {
  const copy = { ...shape, center: shape.center.slice() };
  if (shape.halfExtents) copy.halfExtents = shape.halfExtents.slice();
  return copy;
}

function distanceToShape(point, shape) {
  if (shape.type === 'sphere') {
    return Math.hypot(
      point[0] - shape.center[0],
      point[1] - shape.center[1],
      point[2] - shape.center[2],
    ) - shape.radius;
  }
  if (shape.type === 'box') {
    const q = [
      Math.abs(point[0] - shape.center[0]) - shape.halfExtents[0],
      Math.abs(point[1] - shape.center[1]) - shape.halfExtents[1],
      Math.abs(point[2] - shape.center[2]) - shape.halfExtents[2],
    ];
    const outside = Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0));
    const inside = Math.min(Math.max(q[0], q[1], q[2]), 0);
    return outside + inside;
  }
  const ring = Math.hypot(point[0] - shape.center[0], point[2] - shape.center[2])
    - shape.majorRadius;
  return Math.hypot(ring, point[1] - shape.center[1]) - shape.minorRadius;
}

/** Resolve tier budgets for sphere tracing; unknown tiers fall back to high. */
export function resolveSdfTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { steps, epsilon, maxDistance, resolutionScale } = TIERS[quality];
  return { quality, steps, epsilon, maxDistance, resolutionScale, enabled: true };
}

/** Signed distance from a point to a sphere: distance to the centre minus the radius. */
export function sdSphere(point, center = [0, 0, 0], radius = 1) {
  const p = vector3(point, 'sdSphere: point');
  const c = vector3(center, 'sdSphere: center');
  const r = positive(radius, 'sdSphere: radius');
  return Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r;
}

/** Signed distance from a point to an axis-aligned box given its centre and positive half extents. */
export function sdBox(point, center = [0, 0, 0], halfExtents = [1, 1, 1]) {
  const p = vector3(point, 'sdBox: point');
  const c = vector3(center, 'sdBox: center');
  const h = size3(halfExtents, 'sdBox: halfExtents');
  const q = [
    Math.abs(p[0] - c[0]) - h[0],
    Math.abs(p[1] - c[1]) - h[1],
    Math.abs(p[2] - c[2]) - h[2],
  ];
  const outside = Math.hypot(
    Math.max(q[0], 0),
    Math.max(q[1], 0),
    Math.max(q[2], 0),
  );
  const inside = Math.min(Math.max(q[0], q[1], q[2]), 0);
  return outside + inside;
}

/** Signed distance from a point to a torus lying in the XZ plane around its centre. */
export function sdTorus(point, center = [0, 0, 0], majorRadius = 1, minorRadius = 0.25) {
  const p = vector3(point, 'sdTorus: point');
  const c = vector3(center, 'sdTorus: center');
  const major = positive(majorRadius, 'sdTorus: majorRadius');
  const minor = positive(minorRadius, 'sdTorus: minorRadius');
  const ring = Math.hypot(p[0] - c[0], p[2] - c[2]) - major;
  return Math.hypot(ring, p[1] - c[1]) - minor;
}

/**
 * Polynomial smooth minimum of two signed distances: `k` is the blend radius in world units,
 * `k = 0` reduces to the hard minimum. The result is never greater than either input.
 */
export function smoothUnion(a, b, k = 0.1) {
  number(a, 'smoothUnion: a');
  number(b, 'smoothUnion: b');
  nonNegative(k, 'smoothUnion: k');
  if (k === 0) return Math.min(a, b);
  const h = clamp01(0.5 + 0.5 * (b - a) / k);
  return b + (a - b) * h - k * h * (1 - h);
}

/**
 * Estimate the unit gradient of a scalar field at a point with six central-difference
 * samples. Throws when the field does not answer a finite number or has no gradient there.
 */
export function estimateNormal(point, field, epsilon = 0.001) {
  const p = vector3(point, 'estimateNormal: point');
  if (typeof field !== 'function') {
    throw TYPE('estimateNormal: field must be a function');
  }
  const e = positive(epsilon, 'estimateNormal: epsilon');
  const sample = (x, y, z) => {
    const value = field([x, y, z]);
    if (!finite(value)) {
      throw TYPE('estimateNormal: field must return a finite number');
    }
    return value;
  };
  const dx = sample(p[0] + e, p[1], p[2]) - sample(p[0] - e, p[1], p[2]);
  const dy = sample(p[0], p[1] + e, p[2]) - sample(p[0], p[1] - e, p[2]);
  const dz = sample(p[0], p[1], p[2] + e) - sample(p[0], p[1], p[2] - e);
  const length = Math.hypot(dx, dy, dz);
  if (length === 0) {
    throw TYPE('estimateNormal: field has no gradient at this point');
  }
  return [dx / length, dy / length, dz / length];
}

/**
 * Sphere-trace a scalar field from `origin` along a normalised `direction` with the tier's
 * step budget. Returns `{ hit, distance, steps, point }`; a miss stops at `maxDistance`.
 */
export function sphereTrace(origin, direction, field, options = {}) {
  const o = vector3(origin, 'sphereTrace: origin');
  const raw = vector3(direction, 'sphereTrace: direction');
  if (typeof field !== 'function') {
    throw TYPE('sphereTrace: field must be a function');
  }
  const opts = optionsOf(options, 'sphereTrace');
  const settings = resolveSdfTier(opts.tier ?? 'high');
  const d = normalizeVector(raw, 'sphereTrace: direction');
  const maxDistance = opts.maxDistance === undefined
    ? settings.maxDistance
    : positive(opts.maxDistance, 'sphereTrace: maxDistance');
  const pointAt = (t) => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  let t = 0;
  let steps = 0;
  for (let index = 0; index < settings.steps; index += 1) {
    const distance = field(pointAt(t));
    if (!finite(distance)) {
      throw TYPE('sphereTrace: field must return a finite number');
    }
    steps += 1;
    if (distance < settings.epsilon) {
      return { hit: true, distance: t, steps, point: pointAt(t) };
    }
    t += distance;
    if (t > maxDistance) break;
  }
  const missed = Math.min(t, maxDistance);
  return { hit: false, distance: missed, steps, point: pointAt(missed) };
}

export const RAYMARCH_GLSL_SHA256 = '4436aafb3563b1f9df7f776657858eb63aa5da52f65e24b647fb55cd62c716c0';

export const RAYMARCH_GLSL = String.raw`// Proscenium SDF raymarch helper - MIT License
// Sphere tracing for a smooth-unioned sphere and box; wire uniforms and defines from the descriptor.
precision highp float;
uniform vec2 uResolution;
uniform vec3 uCameraPos;
uniform vec3 uLightDir;
uniform vec3 uColor;
uniform float uSmoothness;
varying vec2 vUv;
float opSphere(vec3 p, float radius) {
  return length(p) - radius;
}
float opBox(vec3 p, vec3 halfExtents) {
  vec3 q = abs(p) - halfExtents;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
float opSmoothUnion(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.0001), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float map(vec3 p) {
  float sphere = opSphere(p - vec3(-0.6, 0.0, 0.0), 0.8);
  float box = opBox(p - vec3(0.6, 0.0, 0.0), vec3(0.6));
  return opSmoothUnion(sphere, box, uSmoothness);
}
vec3 estimateNormal(vec3 p) {
  vec2 e = vec2(EPSILON, 0.0);
  return normalize(vec3(
    map(p + e.xyy) - map(p - e.xyy),
    map(p + e.yxy) - map(p - e.yxy),
    map(p + e.yyx) - map(p - e.yyx)
  ));
}
void main() {
  vec3 ro = uCameraPos;
  vec3 rd = normalize(vec3(vUv * 2.0 - 1.0, -1.5));
  float t = 0.0;
  float hit = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float d = map(ro + rd * t);
    if (d < EPSILON) {
      hit = 1.0;
      break;
    }
    t += d;
    if (t > MAX_DISTANCE) break;
  }
  vec3 color = uColor * 0.2;
  if (hit > 0.5) {
    vec3 p = ro + rd * t;
    vec3 n = estimateNormal(p);
    float light = max(dot(n, normalize(uLightDir)), 0.0);
    color = uColor * (0.25 + 0.75 * light);
  }
  gl_FragColor = vec4(color, 1.0);
}`;

/**
 * Sphere-trace snippet descriptor: tier defines STEPS, EPSILON and MAX_DISTANCE, color and
 * camera/light uniforms, and a pinned MIT shader hash. No three import and no scene objects.
 */
export function raymarchSnippet(options = {}) {
  const opts = optionsOf(options, 'raymarchSnippet');
  const settings = resolveSdfTier(opts.tier ?? 'high');
  const smoothness = unit(opts.smoothness ?? 0.2, 'raymarchSnippet: smoothness');
  const color = vector3(opts.color ?? [0.8, 0.86, 1], 'raymarchSnippet: color');
  const camera = vector3(opts.cameraPos ?? [0, 0, 3], 'raymarchSnippet: cameraPos');
  const light = normalizeVector(
    vector3(opts.lightDir ?? [0.5, 1, 0.6], 'raymarchSnippet: lightDir'),
    'raymarchSnippet: lightDir',
  );
  const distance = opts.maxDistance === undefined
    ? settings.maxDistance
    : positive(opts.maxDistance, 'raymarchSnippet: maxDistance');
  const uniforms = {
    uResolution: { value: [1, 1] },
    uCameraPos: { value: camera },
    uLightDir: { value: light },
    uColor: { value: color },
    uSmoothness: { value: smoothness },
  };
  return {
    name: 'raymarch',
    fragment: RAYMARCH_GLSL,
    uniforms,
    defines: { STEPS: settings.steps, EPSILON: settings.epsilon, MAX_DISTANCE: distance },
    steps: settings.steps,
    epsilon: settings.epsilon,
    maxDistance: distance,
    resolutionScale: settings.resolutionScale,
    license: 'MIT',
    sha256: RAYMARCH_GLSL_SHA256,
    update(dt, params) {
      if (!params) return;
      const values = optionsOf(params, 'raymarchSnippet.update');
      if (values.smoothness !== undefined) {
        uniforms.uSmoothness.value = unit(values.smoothness, 'raymarchSnippet.update: smoothness');
      }
      if (values.color !== undefined) {
        uniforms.uColor.value = vector3(values.color, 'raymarchSnippet.update: color');
      }
      if (values.cameraPos !== undefined) {
        uniforms.uCameraPos.value = vector3(values.cameraPos, 'raymarchSnippet.update: cameraPos');
      }
      if (values.lightDir !== undefined) {
        uniforms.uLightDir.value = normalizeVector(
          vector3(values.lightDir, 'raymarchSnippet.update: lightDir'),
          'raymarchSnippet.update: lightDir',
        );
      }
    },
  };
}

/**
 * SDF rig: eased blend between two shape descriptors, tier step budgets, a fixed blend under
 * reduced motion, signed-distance and normal sampling and a matching snippet builder.
 */
export function createSdfRig(options = {}) {
  const opts = optionsOf(options, 'createSdfRig');
  let settings = resolveSdfTier(opts.tier ?? 'high');
  const from = shapeOf(opts.from ?? { type: 'sphere', radius: 1 }, 'createSdfRig: from');
  const to = shapeOf(opts.to ?? { type: 'box' }, 'createSdfRig: to');
  const initial = unit(opts.blend ?? 0, 'createSdfRig: blend');
  const staticBlend = opts.staticBlend === undefined || opts.staticBlend === null
    ? initial
    : unit(opts.staticBlend, 'createSdfRig: staticBlend');
  const speed = opts.speed === undefined ? 3 : positive(opts.speed, 'createSdfRig: speed');
  const smoothness = unit(opts.smoothness ?? 0.2, 'createSdfRig: smoothness');
  let blend = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveSdfTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createSdfRig.setTarget: blend');
    return target;
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createSdfRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createSdfRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.reducedMotion) {
      blend = staticBlend;
      return blend;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    blend += (target - blend) * alpha;
    return blend;
  }

  function distance(point) {
    const p = vector3(point, 'createSdfRig.distance: point');
    const a = distanceToShape(p, from);
    const b = distanceToShape(p, to);
    return a + (b - a) * blend;
  }

  function normal(point) {
    return estimateNormal(point, distance, settings.epsilon);
  }

  function snippet(snippetOptions = {}) {
    return raymarchSnippet({
      tier: settings.quality,
      smoothness,
      ...snippetOptions,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    distance,
    normal,
    snippet,
    get blend() { return blend; },
    get target() { return target; },
    get staticBlend() { return staticBlend; },
    get speed() { return speed; },
    get smoothness() { return smoothness; },
    get from() { return copyShape(from); },
    get to() { return copyShape(to); },
    get tier() { return settings.quality; },
    get steps() { return settings.steps; },
    get epsilon() { return settings.epsilon; },
    get maxDistance() { return settings.maxDistance; },
  };
}
