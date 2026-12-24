// Opt-in light cookie and gobo projection module: tier tap, resolution and falloff budgets;
// validated projector cone descriptors; clamped angular and distance attenuation; a
// column-major cookie view-projection matrix; an eased intensity rig with a reduced-motion
// static state and tier switching; and a hash-pinned MIT cookie GLSL snippet.
// Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const HALF_PI = Math.PI / 2;

const TIERS = {
  high: { taps: 16, resolution: 512, falloff: 2.0 },
  medium: { taps: 8, resolution: 256, falloff: 1.5 },
  low: { taps: 4, resolution: 128, falloff: 1.0 },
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

function unitVector3(value, name) {
  return vector3(value, name).map((entry, index) => unit(entry, `${name}[${index}]`));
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

function length(vector) {
  return Math.hypot(vector[0], vector[1], vector[2]);
}

function normalize(vector, name) {
  const size = length(vector);
  if (size === 0) {
    throw TYPE(`${name} must not be the zero vector`);
  }
  return vector.map((entry) => entry / size);
}

function angleOf(value, name) {
  const angle = number(value, name);
  if (angle <= 0 || angle > HALF_PI) {
    throw TYPE(`${name} must be above 0 and at most PI/2`);
  }
  return angle;
}

function rangeOf(range, near, name) {
  const max = positive(range, name);
  const min = nonNegative(near, `${name} near`);
  if (min >= max) {
    throw TYPE(`${name} near must be below range`);
  }
  return { range: max, near: min };
}

function coneOf(value, name) {
  const cone = optionsOf(value, name);
  const position = vector3(cone.position, `${name}.position`);
  const direction = normalize(vector3(cone.direction, `${name}.direction`), `${name}.direction`);
  const angle = angleOf(cone.angle, `${name}.angle`);
  const { range, near } = rangeOf(cone.range, cone.near, `${name}.range`);
  const aspect = positive(cone.aspect ?? 1, `${name}.aspect`);
  const falloff = positive(cone.falloff ?? 1, `${name}.falloff`);
  return { position, direction, angle, range, near, aspect, falloff };
}

function multiply4(a, b) {
  const out = new Array(16).fill(0);
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        sum += a[k * 4 + row] * b[col * 4 + k];
      }
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

/** Resolve tier budgets for light cookies and gobos; unknown tiers fall back to high. */
export function resolveCookieTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { taps, resolution, falloff } = TIERS[quality];
  return { quality, taps, resolution, falloff, enabled: true };
}

/**
 * Projector cone descriptor: validated position, aim target, normalized direction, half
 * angle in (0, PI/2], range, near plane, aspect and falloff exponent, plus the cosine of the
 * half angle for angular tests.
 */
export function projectorCone(options = {}) {
  const opts = optionsOf(options, 'projectorCone');
  const position = vector3(opts.position ?? [0, 0, 0], 'projectorCone: position');
  const aim = vector3(opts.target ?? [0, 0, -1], 'projectorCone: target');
  const direction = normalize(
    [aim[0] - position[0], aim[1] - position[1], aim[2] - position[2]],
    'projectorCone: target',
  );
  const angle = angleOf(opts.angle ?? Math.PI / 6, 'projectorCone: angle');
  const { range, near } = rangeOf(opts.range ?? 10, opts.near ?? 0.1, 'projectorCone: range');
  const aspect = positive(opts.aspect ?? 1, 'projectorCone: aspect');
  const falloff = positive(opts.falloff ?? 1, 'projectorCone: falloff');
  return {
    position,
    target: aim,
    direction,
    angle,
    range,
    near,
    aspect,
    falloff,
    cosAngle: Math.cos(angle),
  };
}

/**
 * Clamped cookie attenuation in [0, 1]: angular falloff ramps from 1 on the cone axis to 0 at
 * the half angle and is shaped by the falloff exponent; distance falloff ramps from 1 at the
 * near plane to 0 at range. The product is returned.
 */
export function coneAttenuation(point, cone) {
  const p = vector3(point, 'coneAttenuation: point');
  const descriptor = coneOf(cone, 'coneAttenuation: cone');
  const toPoint = [
    p[0] - descriptor.position[0],
    p[1] - descriptor.position[1],
    p[2] - descriptor.position[2],
  ];
  const distance = length(toPoint);
  if (distance === 0) return 0;
  if (distance >= descriptor.range) return 0;
  const cosTheta = clamp01(dot(descriptor.direction, toPoint) / distance);
  const cosAngle = Math.cos(descriptor.angle);
  const angular = clamp01((cosTheta - cosAngle) / (1 - cosAngle));
  const shaped = Math.pow(angular, descriptor.falloff);
  const distanceFactor = clamp01(
    1 - (distance - descriptor.near) / (descriptor.range - descriptor.near),
  );
  return shaped * distanceFactor;
}

/**
 * Column-major 4x4 projector view-projection matrix mapping a world point into the
 * projector's clip space: the cone opens along the projector direction with half angle
 * `angle`, `aspect` scales x and the near and range planes bound depth.
 */
export function cookieMatrix(cone) {
  const descriptor = coneOf(cone, 'cookieMatrix: cone');
  const { position, direction, angle, range, near, aspect } = descriptor;
  const helper = Math.abs(direction[1]) < 0.99 ? [0, 1, 0] : [0, 0, 1];
  const side = normalize(cross(direction, helper), 'cookieMatrix: direction');
  const up = cross(side, direction);
  const view = [
    side[0], up[0], -direction[0], 0,
    side[1], up[1], -direction[1], 0,
    side[2], up[2], -direction[2], 0,
    -dot(side, position), -dot(up, position), dot(direction, position), 1,
  ];
  const tangent = Math.tan(angle);
  const xScale = 1 / (aspect * tangent);
  const yScale = 1 / tangent;
  const depth = (range + near) / (near - range);
  const depthOffset = (2 * range * near) / (near - range);
  const projection = [
    xScale, 0, 0, 0,
    0, yScale, 0, 0,
    0, 0, depth, -1,
    0, 0, depthOffset, 0,
  ];
  return multiply4(projection, view);
}

export const COOKIE_GLSL_SHA256 = 'ffc04c5866dd2d4b2cb8a8940984a01c6509c67ad4bc45b320ae737662252642';

export const COOKIE_GLSL = String.raw`// Proscenium light cookie and gobo projection helper - MIT License
// Project a world position through the cookie matrix and sample the gobo texture.
precision highp float;
uniform mat4 uCookieMatrix;
uniform sampler2D uCookieMap;
uniform float uCookieIntensity;
uniform vec3 uCookieColor;
varying vec3 vWorldPosition;
void main() {
  vec4 clip = uCookieMatrix * vec4(vWorldPosition, 1.0);
  vec2 uv = clip.xy / max(clip.w, 0.0001) * 0.5 + 0.5;
  float inside = step(0.0, clip.w) * step(0.0, uv.x) * step(uv.x, 1.0)
    * step(0.0, uv.y) * step(uv.y, 1.0);
  vec4 cookie = texture2D(uCookieMap, clamp(uv, 0.0, 1.0));
  gl_FragColor = vec4(uCookieColor * cookie.rgb, cookie.a * uCookieIntensity * inside);
}`;

/**
 * Cookie snippet descriptor: tier defines COOKIE_TAPS and COOKIE_RESOLUTION, cookie matrix,
 * map, intensity and colour uniforms, and a pinned MIT shader hash. No three import.
 */
export function cookieSnippet(options = {}) {
  const opts = optionsOf(options, 'cookieSnippet');
  const settings = resolveCookieTier(opts.tier ?? 'high');
  let cone = projectorCone({
    position: opts.position,
    target: opts.target,
    angle: opts.angle,
    range: opts.range,
    near: opts.near,
    aspect: opts.aspect,
    falloff: opts.falloff ?? settings.falloff,
  });
  const intensity = opts.intensity === undefined
    ? 1
    : unit(opts.intensity, 'cookieSnippet: intensity');
  const color = opts.color === undefined
    ? [1, 1, 1]
    : unitVector3(opts.color, 'cookieSnippet: color');
  const uniforms = {
    uCookieMatrix: { value: cookieMatrix(cone) },
    uCookieMap: { value: null },
    uCookieIntensity: { value: intensity },
    uCookieColor: { value: color },
  };
  return {
    name: 'cookie',
    fragment: COOKIE_GLSL,
    uniforms,
    defines: { COOKIE_TAPS: settings.taps, COOKIE_RESOLUTION: settings.resolution },
    taps: settings.taps,
    resolution: settings.resolution,
    falloff: cone.falloff,
    license: 'MIT',
    sha256: COOKIE_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('cookieSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'cookieSnippet.update');
      if (values.intensity !== undefined) {
        uniforms.uCookieIntensity.value = unit(values.intensity, 'cookieSnippet.update: intensity');
      }
      if (values.color !== undefined) {
        uniforms.uCookieColor.value = unitVector3(values.color, 'cookieSnippet.update: color');
      }
      const next = {
        position: values.position ?? cone.position,
        target: values.target ?? cone.target,
        angle: values.angle ?? cone.angle,
        range: values.range ?? cone.range,
        near: values.near ?? cone.near,
        aspect: values.aspect ?? cone.aspect,
        falloff: values.falloff ?? cone.falloff,
      };
      cone = projectorCone(next);
      uniforms.uCookieMatrix.value = cookieMatrix(cone);
    },
  };
}

/**
 * Cookie rig: eased intensity toward a target, fixed static intensity under reduced motion,
 * tier switching, mutable cone framing and tier-aware attenuation, matrix and snippet helpers.
 */
export function createCookieRig(options = {}) {
  const opts = optionsOf(options, 'createCookieRig');
  let settings = resolveCookieTier(opts.tier ?? 'high');
  const initial = opts.intensity === undefined ? 1 : unit(opts.intensity, 'createCookieRig: intensity');
  const staticIntensity = opts.staticIntensity === undefined || opts.staticIntensity === null
    ? initial
    : unit(opts.staticIntensity, 'createCookieRig: staticIntensity');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createCookieRig: speed');
  let position = vector3(opts.position ?? [0, 0, 0], 'createCookieRig: position');
  let aim = vector3(opts.target ?? [0, 0, -1], 'createCookieRig: target');
  let angle = angleOf(opts.angle ?? Math.PI / 6, 'createCookieRig: angle');
  let range = positive(opts.range ?? 10, 'createCookieRig: range');
  let near = nonNegative(opts.near ?? 0.1, 'createCookieRig: near');
  if (near >= range) throw TYPE('createCookieRig: near must be below range');
  let aspect = positive(opts.aspect ?? 1, 'createCookieRig: aspect');
  let intensity = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveCookieTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createCookieRig.setTarget: intensity');
    return target;
  }

  function currentCone() {
    return projectorCone({
      position,
      target: aim,
      angle,
      range,
      near,
      aspect,
      falloff: settings.falloff,
    });
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createCookieRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createCookieRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.position !== undefined) position = vector3(state.position, 'createCookieRig.update: position');
    if (state.aim !== undefined) aim = vector3(state.aim, 'createCookieRig.update: aim');
    if (state.angle !== undefined) angle = angleOf(state.angle, 'createCookieRig.update: angle');
    if (state.range !== undefined) range = positive(state.range, 'createCookieRig.update: range');
    if (state.near !== undefined) near = nonNegative(state.near, 'createCookieRig.update: near');
    if (near >= range) throw TYPE('createCookieRig.update: near must be below range');
    if (state.aspect !== undefined) aspect = positive(state.aspect, 'createCookieRig.update: aspect');
    if (state.reducedMotion) {
      intensity = staticIntensity;
      return intensity;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    intensity += (target - intensity) * alpha;
    return intensity;
  }

  function attenuation(point) {
    return coneAttenuation(point, currentCone());
  }

  function matrix() {
    return cookieMatrix(currentCone());
  }

  function snippet(snippetOptions = {}) {
    const extra = optionsOf(snippetOptions, 'createCookieRig.snippet');
    return cookieSnippet({
      tier: settings.quality,
      intensity,
      position,
      target: aim,
      angle,
      range,
      near,
      aspect,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    attenuation,
    matrix,
    snippet,
    get intensity() { return intensity; },
    get target() { return target; },
    get staticIntensity() { return staticIntensity; },
    get speed() { return speed; },
    get angle() { return angle; },
    get range() { return range; },
    get near() { return near; },
    get aspect() { return aspect; },
    get tier() { return settings.quality; },
    get taps() { return settings.taps; },
    get resolution() { return settings.resolution; },
    get falloff() { return settings.falloff; },
    get enabled() { return settings.enabled; },
  };
}
