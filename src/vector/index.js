// Opt-in vector path fill tessellation and stroke outlines module: tier
// tolerance, point, stroke segment and resolution budgets; validated and
// clamped fill, stroke, colour, opacity, width, miter, fill-rule, join and
// closed style descriptors; adaptive quadratic and cubic Bezier path flattening
// bounded by tolerance and max points; deterministic ear-clipped simple polygon
// fill triangulation; miter-limited stroke outline expansion; an eased progress
// rig with a reduced-motion static progress and tier switching; and a
// hash-pinned MIT vector GLSL snippet. Plain data only: no three import and no
// scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { tolerance: 0.25, maxPoints: 512, strokeSegments: 16, resolutionScale: 1 },
  medium: { tolerance: 0.5, maxPoints: 256, strokeSegments: 12, resolutionScale: 0.75 },
  low: { tolerance: 1, maxPoints: 128, strokeSegments: 8, resolutionScale: 0.5 },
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

function integer(value, name, min) {
  if (!Number.isInteger(value) || value < min) {
    throw TYPE(`${name} must be an integer at least ${min}`);
  }
  return value;
}

function unit(value, name) {
  return clamp01(nonNegative(value, name));
}

function opacity(value, name) {
  return clamp01(number(value, name));
}

function booleanOf(value, name) {
  if (typeof value !== 'boolean') {
    throw TYPE(`${name} must be a boolean`);
  }
  return value;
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

function color3(value, name) {
  return vector3(value, name).map((entry, index) => clamp01(number(entry, `${name}[${index}]`)));
}

function range(value, min, max, name) {
  return clamp(number(value, name), min, max);
}

/** Resolve tier budgets for vector paths; unknown tiers fall back to high. */
export function resolveVectorTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { tolerance, maxPoints, strokeSegments, resolutionScale } = TIERS[quality];
  return { quality, tolerance, maxPoints, strokeSegments, resolutionScale, enabled: true };
}

/**
 * Validated vector style descriptor: clamped fill and stroke colours and
 * opacities, positive stroke width, clamped miter limit and curve tolerance,
 * boolean fill/stroke/closed flags and enum fill rule and join. Missing
 * tolerance follows the tier budget.
 */
export function vectorStyle(options = {}) {
  const opts = optionsOf(options, 'vectorStyle');
  const tier = resolveVectorTier(opts.tier === undefined ? 'high' : opts.tier);
  const fill = opts.fill === undefined ? true : booleanOf(opts.fill, 'vectorStyle: fill');
  const stroke = opts.stroke === undefined ? true : booleanOf(opts.stroke, 'vectorStyle: stroke');
  const fillColor = opts.fillColor === undefined ? [1, 1, 1] : color3(opts.fillColor, 'vectorStyle: fillColor');
  const strokeColor = opts.strokeColor === undefined ? [1, 1, 1] : color3(opts.strokeColor, 'vectorStyle: strokeColor');
  const fillOpacity = opts.fillOpacity === undefined ? 1 : opacity(opts.fillOpacity, 'vectorStyle: fillOpacity');
  const strokeOpacity = opts.strokeOpacity === undefined ? 1 : opacity(opts.strokeOpacity, 'vectorStyle: strokeOpacity');
  const strokeWidth = opts.strokeWidth === undefined ? 1 : positive(opts.strokeWidth, 'vectorStyle: strokeWidth');
  const miterLimit = opts.miterLimit === undefined ? 4 : range(opts.miterLimit, 1, 16, 'vectorStyle: miterLimit');
  const tolerance = opts.tolerance === undefined ? tier.tolerance : range(opts.tolerance, 0.01, 16, 'vectorStyle: tolerance');
  const closed = opts.closed === undefined ? true : booleanOf(opts.closed, 'vectorStyle: closed');
  const fillRule = opts.fillRule === undefined ? 'nonzero' : opts.fillRule;
  if (fillRule !== 'nonzero' && fillRule !== 'evenodd') {
    throw TYPE("vectorStyle: fillRule must be 'nonzero' or 'evenodd'");
  }
  const lineJoin = opts.lineJoin === undefined ? 'miter' : opts.lineJoin;
  if (lineJoin !== 'miter' && lineJoin !== 'round' && lineJoin !== 'bevel') {
    throw TYPE("vectorStyle: lineJoin must be 'miter', 'round' or 'bevel'");
  }
  return {
    fill,
    stroke,
    fillColor,
    strokeColor,
    fillOpacity,
    strokeOpacity,
    strokeWidth,
    miterLimit,
    tolerance,
    closed,
    fillRule,
    lineJoin,
  };
}

function midpoint(a, b) {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

function pointLineDistanceSquared(point, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSquared = dx * dx + dy * dy;
  const offsetX = point[0] - a[0];
  const offsetY = point[1] - a[1];
  if (lengthSquared === 0) return offsetX * offsetX + offsetY * offsetY;
  const t = clamp01((offsetX * dx + offsetY * dy) / lengthSquared);
  const closestX = a[0] + t * dx;
  const closestY = a[1] + t * dy;
  const px = point[0] - closestX;
  const py = point[1] - closestY;
  return px * px + py * py;
}

function flatEnough(control, toleranceSquared) {
  const last = control.length - 1;
  const first = control[0];
  const end = control[last];
  for (let index = 1; index < last; index += 1) {
    if (pointLineDistanceSquared(control[index], first, end) > toleranceSquared) return false;
  }
  return true;
}

function subdivide(control) {
  if (control.length === 3) {
    const [p0, p1, p2] = control;
    const p01 = midpoint(p0, p1);
    const p12 = midpoint(p1, p2);
    const p012 = midpoint(p01, p12);
    return [[p0, p01, p012], [p012, p12, p2]];
  }
  const [p0, p1, p2, p3] = control;
  const p01 = midpoint(p0, p1);
  const p12 = midpoint(p1, p2);
  const p23 = midpoint(p2, p3);
  const p012 = midpoint(p01, p12);
  const p123 = midpoint(p12, p23);
  const p0123 = midpoint(p012, p123);
  return [[p0, p01, p012, p0123], [p0123, p123, p23, p3]];
}

function capPoints(points, maxPoints) {
  if (points.length <= maxPoints) return points;
  const last = points.length - 1;
  const capped = [];
  for (let index = 0; index < maxPoints; index += 1) {
    const source = Math.round((index * last) / (maxPoints - 1));
    capped.push([points[source][0], points[source][1]]);
  }
  capped[0] = [points[0][0], points[0][1]];
  capped[maxPoints - 1] = [points[last][0], points[last][1]];
  return capped;
}

/**
 * Adaptive Bezier path flattening: a quadratic (three points) or cubic (four
 * points) control curve is subdivided until every control point sits within
 * `tolerance` of the chord, including both endpoints, capped at `maxPoints`
 * by even resampling and bounded by the tier point and tolerance budgets.
 */
export function flattenPath(curve, options = {}) {
  const opts = optionsOf(options, 'flattenPath');
  const settings = resolveVectorTier(opts.tier === undefined ? 'high' : opts.tier);
  const tolerance = opts.tolerance === undefined
    ? settings.tolerance
    : Math.min(64, positive(opts.tolerance, 'flattenPath: tolerance'));
  const maxPoints = opts.maxPoints === undefined
    ? settings.maxPoints
    : integer(opts.maxPoints, 'flattenPath: maxPoints', 2);
  if (!Array.isArray(curve) || (curve.length !== 3 && curve.length !== 4)) {
    throw TYPE('flattenPath: curve must be an array of three or four points');
  }
  const parsed = curve.map((point, index) => vector2(point, `flattenPath: curve[${index}]`));
  const toleranceSquared = tolerance * tolerance;
  const points = [[parsed[0][0], parsed[0][1]]];
  const stack = [{ control: parsed, level: 0 }];
  while (stack.length > 0) {
    const item = stack.pop();
    if (item.level >= 12 || flatEnough(item.control, toleranceSquared)) {
      const end = item.control[item.control.length - 1];
      points.push([end[0], end[1]]);
      continue;
    }
    const [left, right] = subdivide(item.control);
    stack.push({ control: right, level: item.level + 1 });
    stack.push({ control: left, level: item.level + 1 });
  }
  return capPoints(points, maxPoints);
}

function cross(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function pointInTriangle(point, a, b, c) {
  return cross(a, b, point) >= -1e-12
    && cross(b, c, point) >= -1e-12
    && cross(c, a, point) >= -1e-12;
}

function cleanRing(points) {
  if (!Array.isArray(points)) {
    throw TYPE('fillTriangles: points must be an array of at least three points');
  }
  const parsed = points.map((point, index) => vector2(point, `fillTriangles: points[${index}]`));
  const ring = [];
  for (const point of parsed) {
    const previous = ring[ring.length - 1];
    if (previous && previous[0] === point[0] && previous[1] === point[1]) continue;
    ring.push(point);
  }
  while (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0]
    && ring[0][1] === ring[ring.length - 1][1]) {
    ring.pop();
  }
  if (ring.length < 3) {
    throw TYPE('fillTriangles: points must describe at least three distinct vertices');
  }
  return ring;
}

/**
 * Deterministic ear-clipped fill triangulation of a simple polygon: the ring
 * is normalised to counter-clockwise winding, consecutive and closing
 * duplicates are dropped, reflex ears with contained vertices are skipped and
 * the result carries flat vertices, triangle indices and the polygon area.
 */
export function fillTriangles(points) {
  const ring = cleanRing(points);
  const vertices = ring.map((point) => [point[0], point[1]]);
  let signed = 0;
  for (let index = 0; index < vertices.length; index += 1) {
    const a = vertices[index];
    const b = vertices[(index + 1) % vertices.length];
    signed += a[0] * b[1] - b[0] * a[1];
  }
  if (Math.abs(signed) <= 1e-12) {
    throw TYPE('fillTriangles: polygon must have non-zero area');
  }
  if (signed < 0) vertices.reverse();
  const order = vertices.map((_, index) => index);
  const indices = [];
  let guard = 0;
  while (order.length > 3) {
    guard += 1;
    if (guard > order.length * order.length) {
      throw TYPE('fillTriangles: polygon must be simple (no self-intersection)');
    }
    let clipped = false;
    for (let index = 0; index < order.length; index += 1) {
      const previous = order[(index - 1 + order.length) % order.length];
      const current = order[index];
      const next = order[(index + 1) % order.length];
      const a = vertices[previous];
      const b = vertices[current];
      const c = vertices[next];
      if (cross(a, b, c) <= 1e-12) continue;
      let contains = false;
      for (const candidate of order) {
        if (candidate === previous || candidate === current || candidate === next) continue;
        if (pointInTriangle(vertices[candidate], a, b, c)) {
          contains = true;
          break;
        }
      }
      if (contains) continue;
      indices.push(previous, current, next);
      order.splice(index, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      throw TYPE('fillTriangles: polygon must be simple (no self-intersection)');
    }
  }
  indices.push(order[0], order[1], order[2]);
  return {
    vertices: vertices.flat(),
    indices,
    vertexCount: vertices.length,
    triangleCount: indices.length / 3,
    indexCount: indices.length,
    area: Math.abs(signed) / 2,
  };
}

function segmentNormal(from, to) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    throw TYPE('expandStroke: consecutive points must not repeat a position');
  }
  return [-dy / length, dx / length];
}

function joinOffset(normalIn, normalOut, half, miterLimit, lineJoin) {
  if (!normalIn && !normalOut) return [0, 0];
  if (!normalIn) return [normalOut[0] * half, normalOut[1] * half];
  if (!normalOut) return [normalIn[0] * half, normalIn[1] * half];
  if (lineJoin !== 'miter') {
    return [normalOut[0] * half, normalOut[1] * half];
  }
  let mx = normalIn[0] + normalOut[0];
  let my = normalIn[1] + normalOut[1];
  const length = Math.hypot(mx, my);
  if (length < 1e-9) return [normalOut[0] * half, normalOut[1] * half];
  mx /= length;
  my /= length;
  const denominator = Math.max(mx * normalOut[0] + my * normalOut[1], 1 / miterLimit);
  return [(mx * half) / denominator, (my * half) / denominator];
}

/**
 * Miter-limited stroke outline expansion: each point becomes a left and right
 * vertex offset along the join of its adjacent segment normals, miter joins
 * are capped at `miterLimit` times the half width, bevel and round joins take
 * the adjacent normal offset, and closed rings join the last segment to the
 * first. Flat vertices and triangle indices only.
 */
export function expandStroke(points, style = {}) {
  const cfg = vectorStyle(style);
  if (!Array.isArray(points) || points.length < 2) {
    throw TYPE('expandStroke: points must be an array of at least two points');
  }
  const parsed = points.map((point, index) => vector2(point, `expandStroke: points[${index}]`));
  const count = parsed.length;
  const closed = cfg.closed;
  const segmentCount = closed ? count : count - 1;
  const normals = [];
  for (let index = 0; index < segmentCount; index += 1) {
    normals.push(segmentNormal(parsed[index], parsed[(index + 1) % count]));
  }
  const half = cfg.strokeWidth / 2;
  const vertices = [];
  for (let index = 0; index < count; index += 1) {
    const normalIn = closed ? normals[(index - 1 + count) % count] : index > 0 ? normals[index - 1] : null;
    const normalOut = closed ? normals[index % count] : index < count - 1 ? normals[index] : null;
    const offset = joinOffset(normalIn, normalOut, half, cfg.miterLimit, cfg.lineJoin);
    const point = parsed[index];
    vertices.push(point[0] + offset[0], point[1] + offset[1]);
    vertices.push(point[0] - offset[0], point[1] - offset[1]);
  }
  const indices = [];
  for (let index = 0; index < segmentCount; index += 1) {
    const left = index * 2;
    const right = left + 1;
    const nextLeft = ((index + 1) % count) * 2;
    const nextRight = nextLeft + 1;
    indices.push(left, right, nextLeft, right, nextRight, nextLeft);
  }
  return {
    vertices,
    indices,
    vertexCount: count * 2,
    indexCount: indices.length,
    segmentCount,
    strokeWidth: cfg.strokeWidth,
    miterLimit: cfg.miterLimit,
    lineJoin: cfg.lineJoin,
    closed,
  };
}

/**
 * Vector rig: eased progress toward a target, fixed static progress under
 * reduced motion, tier switching, raw style overrides, tier-aware flatten,
 * fill, stroke and snippet helpers.
 */
export function createVectorRig(options = {}) {
  const opts = optionsOf(options, 'createVectorRig');
  let settings = resolveVectorTier(opts.tier === undefined ? 'high' : opts.tier);
  const initial = opts.progress === undefined ? 0 : unit(opts.progress, 'createVectorRig: progress');
  const staticProgress = opts.staticProgress === undefined || opts.staticProgress === null
    ? initial
    : unit(opts.staticProgress, 'createVectorRig: staticProgress');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createVectorRig: speed');
  let rawStyle = {};
  for (const key of ['fill', 'stroke', 'fillColor', 'strokeColor', 'fillOpacity', 'strokeOpacity',
    'strokeWidth', 'miterLimit', 'tolerance', 'closed', 'fillRule', 'lineJoin']) {
    if (opts[key] !== undefined) rawStyle[key] = opts[key];
  }
  vectorStyle({ tier: settings.quality, ...rawStyle });
  let progress = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveVectorTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createVectorRig.setTarget: progress');
    return target;
  }

  function setStyle(next) {
    const validated = vectorStyle({ tier: settings.quality, ...optionsOf(next, 'createVectorRig.setStyle') });
    rawStyle = {};
    for (const key of ['fill', 'stroke', 'fillColor', 'strokeColor', 'fillOpacity', 'strokeOpacity',
      'strokeWidth', 'miterLimit', 'tolerance', 'closed', 'fillRule', 'lineJoin']) {
      rawStyle[key] = validated[key];
    }
    rawStyle.fillColor = [...validated.fillColor];
    rawStyle.strokeColor = [...validated.strokeColor];
    return style();
  }

  function style(overrides = {}) {
    const extra = optionsOf(overrides, 'createVectorRig.style');
    return vectorStyle({ ...rawStyle, ...extra, tier: settings.quality });
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createVectorRig.update: dt must be a finite number at least 0');
    }
    const states = optionsOf(state, 'createVectorRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (states.tier !== undefined) setTier(states.tier);
    if (states.style !== undefined) setStyle(states.style);
    if (states.reducedMotion) {
      progress = staticProgress;
      return progress;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    progress += (target - progress) * alpha;
    return progress;
  }

  function flatten(curve, overrides = {}) {
    const extra = optionsOf(overrides, 'createVectorRig.flatten');
    const current = style();
    return flattenPath(curve, {
      tier: settings.quality,
      tolerance: current.tolerance,
      maxPoints: settings.maxPoints,
      ...extra,
    });
  }

  function fill(points) {
    return fillTriangles(points);
  }

  function stroke(points, overrides = {}) {
    return expandStroke(points, style(overrides));
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createVectorRig.snippet');
    return vectorSnippet({
      tier: settings.quality,
      ...style(),
      progress,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    setStyle,
    style,
    update,
    flatten,
    fill,
    stroke,
    snippet,
    get progress() { return progress; },
    get target() { return target; },
    get staticProgress() { return staticProgress; },
    get speed() { return speed; },
    get tier() { return settings.quality; },
    get tolerance() { return style().tolerance; },
    get maxPoints() { return settings.maxPoints; },
    get strokeSegments() { return settings.strokeSegments; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}

export const VECTOR_GLSL_SHA256 = 'fe79d03f6b5420b9abb744c381c6b4a27ae4b1a374167ac5d6035c1f6de82717';

export const VECTOR_GLSL = String.raw`// Proscenium vector helper - MIT License
// Vector path fill coverage and stroke outline with tier tolerance and draw progress.
precision highp float;
uniform vec3 uFillColor;
uniform vec3 uStrokeColor;
uniform float uFillOpacity;
uniform float uStrokeOpacity;
uniform float uStrokeWidth;
uniform float uMiterLimit;
uniform float uTolerance;
uniform float uProgress;
varying vec2 vLocal;
varying float vEdge;
void main() {
  float fillEdge = step(0.0, vEdge) * step(max(uTolerance, 0.0001), abs(vEdge));
  float strokeHalf = max(uStrokeWidth * 0.5, uMiterLimit * 0.001);
  float stroke = 1.0 - smoothstep(strokeHalf - uTolerance, strokeHalf + uTolerance, abs(vEdge));
  float reveal = step(clamp(vLocal.x, 0.0, 1.0), clamp(uProgress, 0.0, 1.0));
  vec3 color = mix(uStrokeColor, uFillColor, fillEdge);
  float alpha = max(fillEdge * uFillOpacity, stroke * uStrokeOpacity) * reveal;
  gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
}`;

/**
 * Vector snippet descriptor: tier defines VECTOR_MAX_POINTS and
 * VECTOR_STROKE_SEGMENTS, uniforms for fill and stroke colours, opacities,
 * stroke width, miter limit, tolerance and progress, and a pinned MIT shader
 * hash. No three import.
 */
export function vectorSnippet(options = {}) {
  const opts = optionsOf(options, 'vectorSnippet');
  const settings = resolveVectorTier(opts.tier === undefined ? 'high' : opts.tier);
  const style = vectorStyle({
    tier: settings.quality,
    fill: opts.fill,
    stroke: opts.stroke,
    fillColor: opts.fillColor,
    strokeColor: opts.strokeColor,
    fillOpacity: opts.fillOpacity,
    strokeOpacity: opts.strokeOpacity,
    strokeWidth: opts.strokeWidth,
    miterLimit: opts.miterLimit,
    tolerance: opts.tolerance,
    closed: opts.closed,
    fillRule: opts.fillRule,
    lineJoin: opts.lineJoin,
  });
  const progress = opts.progress === undefined ? 1 : unit(opts.progress, 'vectorSnippet: progress');
  const uniforms = {
    uFillColor: { value: [...style.fillColor] },
    uStrokeColor: { value: [...style.strokeColor] },
    uFillOpacity: { value: style.fillOpacity },
    uStrokeOpacity: { value: style.strokeOpacity },
    uStrokeWidth: { value: style.strokeWidth },
    uMiterLimit: { value: style.miterLimit },
    uTolerance: { value: style.tolerance },
    uProgress: { value: progress },
  };
  return {
    name: 'vector',
    fragment: VECTOR_GLSL,
    uniforms,
    defines: {
      VECTOR_MAX_POINTS: settings.maxPoints,
      VECTOR_STROKE_SEGMENTS: settings.strokeSegments,
    },
    maxPoints: settings.maxPoints,
    strokeSegments: settings.strokeSegments,
    resolutionScale: settings.resolutionScale,
    fill: style.fill,
    stroke: style.stroke,
    fillColor: [...style.fillColor],
    strokeColor: [...style.strokeColor],
    fillOpacity: style.fillOpacity,
    strokeOpacity: style.strokeOpacity,
    strokeWidth: style.strokeWidth,
    miterLimit: style.miterLimit,
    tolerance: style.tolerance,
    closed: style.closed,
    fillRule: style.fillRule,
    lineJoin: style.lineJoin,
    progress,
    license: 'MIT',
    sha256: VECTOR_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('vectorSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'vectorSnippet.update');
      if (values.fillColor !== undefined) {
        uniforms.uFillColor.value = color3(values.fillColor, 'vectorSnippet.update: fillColor');
      }
      if (values.strokeColor !== undefined) {
        uniforms.uStrokeColor.value = color3(values.strokeColor, 'vectorSnippet.update: strokeColor');
      }
      if (values.fillOpacity !== undefined) {
        uniforms.uFillOpacity.value = opacity(values.fillOpacity, 'vectorSnippet.update: fillOpacity');
      }
      if (values.strokeOpacity !== undefined) {
        uniforms.uStrokeOpacity.value = opacity(values.strokeOpacity, 'vectorSnippet.update: strokeOpacity');
      }
      if (values.strokeWidth !== undefined) {
        uniforms.uStrokeWidth.value = positive(values.strokeWidth, 'vectorSnippet.update: strokeWidth');
      }
      if (values.miterLimit !== undefined) {
        uniforms.uMiterLimit.value = range(values.miterLimit, 1, 16, 'vectorSnippet.update: miterLimit');
      }
      if (values.tolerance !== undefined) {
        uniforms.uTolerance.value = range(values.tolerance, 0.01, 16, 'vectorSnippet.update: tolerance');
      }
      if (values.progress !== undefined) {
        uniforms.uProgress.value = unit(values.progress, 'vectorSnippet.update: progress');
      }
    },
  };
}
