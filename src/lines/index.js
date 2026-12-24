// Opt-in fat lines and polyline rendering module: tier segment, width, miter and
// resolution budgets; validated line style descriptors; screen-space miter-limited
// polyline quad expansion; dash and gap pattern spans; an eased opacity rig with a
// reduced-motion static line and tier switching; and a hash-pinned MIT line GLSL
// snippet. Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { maxSegments: 4096, width: 4, miterLimit: 4, resolutionScale: 1 },
  medium: { maxSegments: 2048, width: 3, miterLimit: 3, resolutionScale: 0.75 },
  low: { maxSegments: 1024, width: 2, miterLimit: 2, resolutionScale: 0.5 },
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

function booleanOf(value, name) {
  if (typeof value !== 'boolean') {
    throw TYPE(`${name} must be a boolean`);
  }
  return value;
}

function vector2(value, name, check = number) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a two-number array`);
  }
  return value.map((entry, index) => check(entry, `${name}[${index}]`));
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

/** Resolve tier budgets for fat lines and polyline rendering; unknown tiers fall back to high. */
export function resolveLinesTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxSegments, width, miterLimit, resolutionScale } = TIERS[quality];
  return { quality, maxSegments, width, miterLimit, resolutionScale, enabled: true };
}

/**
 * Validated line style descriptor: clamped color, positive width, clamped opacity,
 * dash and gap lengths, dash offset and closed flag. Missing width follows the tier.
 */
export function lineStyle(options = {}) {
  const opts = optionsOf(options, 'lineStyle');
  const settings = resolveLinesTier(opts.tier === undefined ? 'high' : opts.tier);
  const color = opts.color === undefined ? [1, 1, 1] : color3(opts.color, 'lineStyle: color');
  const width = opts.width === undefined ? settings.width : positive(opts.width, 'lineStyle: width');
  const opacity = opts.opacity === undefined ? 1 : unit(opts.opacity, 'lineStyle: opacity');
  const dash = opts.dash === undefined || opts.dash === null
    ? 0
    : nonNegative(opts.dash, 'lineStyle: dash');
  const gap = opts.gap === undefined ? dash : nonNegative(opts.gap, 'lineStyle: gap');
  const offset = opts.offset === undefined ? 0 : nonNegative(opts.offset, 'lineStyle: offset');
  const closed = opts.closed === undefined ? false : booleanOf(opts.closed, 'lineStyle: closed');
  return { color, width, opacity, dash, gap, offset, closed };
}

function segmentNormal(from, to) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    throw TYPE('expandPolyline: consecutive points must not repeat a position');
  }
  return [-dy / length, dx / length];
}

function vertexOffset(normalIn, normalOut, half, miterLimit) {
  if (!normalIn) return [normalOut[0] * half, normalOut[1] * half];
  if (!normalOut) return [normalIn[0] * half, normalIn[1] * half];
  let mx = normalIn[0] + normalOut[0];
  let my = normalIn[1] + normalOut[1];
  const miterLength = Math.hypot(mx, my);
  if (miterLength < 1e-9) {
    return [normalOut[0] * half, normalOut[1] * half];
  }
  mx /= miterLength;
  my /= miterLength;
  const denominator = Math.max(mx * normalOut[0] + my * normalOut[1], 1 / miterLimit);
  const scale = half / denominator;
  return [mx * scale, my * scale];
}

/**
 * Screen-space polyline expansion: each point becomes a left and right vertex offset
 * along the miter vector of its adjacent segment normals (capped at `miterLimit` times
 * half width), and each segment becomes two triangles. Flat vertices and indices only.
 */
export function expandPolyline(points, width = 1, miterLimit = 4, closed = false) {
  if (!Array.isArray(points) || points.length < 2) {
    throw TYPE('expandPolyline: points must be an array of at least two points');
  }
  const lineWidth = positive(width, 'expandPolyline: width');
  const limit = number(miterLimit, 'expandPolyline: miterLimit');
  if (limit < 1) {
    throw TYPE('expandPolyline: miterLimit must be a finite number at least 1');
  }
  const isClosed = booleanOf(closed, 'expandPolyline: closed');
  const count = points.length;
  const parsed = points.map((point, index) => vector2(point, `expandPolyline: points[${index}]`));
  const segmentCount = isClosed ? count : count - 1;
  const normals = [];
  for (let index = 0; index < segmentCount; index += 1) {
    normals.push(segmentNormal(parsed[index], parsed[(index + 1) % count]));
  }
  const half = lineWidth / 2;
  const vertices = [];
  for (let index = 0; index < count; index += 1) {
    const normalIn = isClosed ? normals[(index - 1 + count) % count] : index > 0 ? normals[index - 1] : null;
    const normalOut = isClosed ? normals[index] : index < count - 1 ? normals[index] : null;
    const offset = vertexOffset(normalIn, normalOut, half, limit);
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
    segmentCount,
    vertexCount: count * 2,
    indexCount: indices.length,
    width: lineWidth,
    miterLimit: limit,
    closed: isClosed,
  };
}

/**
 * Dash and gap spans over a line of `length`: the offset shifts the pattern, partial
 * leading and trailing dashes are clipped, adjacent spans merge and zero length is empty.
 */
export function dashIntervals(length, dash, gap = 0, offset = 0) {
  const total = nonNegative(length, 'dashIntervals: length');
  const dashLength = positive(dash, 'dashIntervals: dash');
  const gapLength = nonNegative(gap, 'dashIntervals: gap');
  const shift = nonNegative(offset, 'dashIntervals: offset');
  if (total === 0) return [];
  const period = dashLength + gapLength;
  const spans = [];
  for (let cursor = -(shift % period); cursor < total; cursor += period) {
    const start = Math.max(0, cursor);
    const end = Math.min(total, cursor + dashLength);
    if (end <= start) continue;
    if (spans.length > 0 && spans[spans.length - 1][1] >= start) {
      spans[spans.length - 1][1] = Math.max(spans[spans.length - 1][1], end);
    } else {
      spans.push([start, end]);
    }
  }
  return spans;
}

export const LINES_GLSL_SHA256 = 'fb092153c3a3c499bfe58826a3fcc9e9c6a558e86a199d6d28bd56b9e94cf647';

export const LINES_GLSL = String.raw`// Proscenium lines helper - MIT License
// Screen-space polyline coverage with clamped width, dash pattern and opacity.
precision highp float;
uniform vec2 uResolution;
uniform vec3 uColor;
uniform float uWidth;
uniform float uOpacity;
uniform vec3 uDash;
varying vec2 vEdge;
varying float vAlong;
void main() {
  float halfWidth = max(uWidth * 0.5 * max(uResolution.y / 1080.0, 0.25), 0.5);
  float coverage = 1.0 - smoothstep(halfWidth - 0.5, halfWidth + 0.5, abs(vEdge.x));
  float dashMask = 1.0;
  if (uDash.x > 0.0) {
    float period = uDash.x + uDash.y;
    float phase = mod(vAlong + uDash.z, period);
    dashMask = step(phase, uDash.x);
  }
  float alpha = coverage * dashMask * clamp(uOpacity, 0.0, 1.0);
  gl_FragColor = vec4(uColor, alpha);
}`;

/**
 * Line snippet descriptor: tier defines MAX_SEGMENTS and MITER_LIMIT, uniforms for
 * resolution, color, width, opacity and dash pattern, and a pinned MIT shader hash.
 * No three import.
 */
export function linesSnippet(options = {}) {
  const opts = optionsOf(options, 'linesSnippet');
  const settings = resolveLinesTier(opts.tier === undefined ? 'high' : opts.tier);
  const resolution = opts.resolution === undefined
    ? [1920, 1080]
    : vector2(opts.resolution, 'linesSnippet: resolution', positive);
  const color = opts.color === undefined ? [1, 1, 1] : color3(opts.color, 'linesSnippet: color');
  const width = opts.width === undefined ? settings.width : positive(opts.width, 'linesSnippet: width');
  const opacity = opts.opacity === undefined ? 1 : unit(opts.opacity, 'linesSnippet: opacity');
  const dash = opts.dash === undefined || opts.dash === null
    ? 0
    : nonNegative(opts.dash, 'linesSnippet: dash');
  const gap = opts.gap === undefined ? dash : nonNegative(opts.gap, 'linesSnippet: gap');
  const offset = opts.offset === undefined ? 0 : nonNegative(opts.offset, 'linesSnippet: offset');
  const uniforms = {
    uResolution: { value: resolution },
    uColor: { value: color },
    uWidth: { value: width },
    uOpacity: { value: opacity },
    uDash: { value: [dash, gap, offset] },
  };
  return {
    name: 'lines',
    fragment: LINES_GLSL,
    uniforms,
    defines: { MAX_SEGMENTS: settings.maxSegments, MITER_LIMIT: settings.miterLimit },
    maxSegments: settings.maxSegments,
    miterLimit: settings.miterLimit,
    resolutionScale: settings.resolutionScale,
    resolution,
    color,
    width,
    opacity,
    dash,
    gap,
    offset,
    license: 'MIT',
    sha256: LINES_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('linesSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'linesSnippet.update');
      if (values.resolution !== undefined) {
        uniforms.uResolution.value = vector2(
          values.resolution,
          'linesSnippet.update: resolution',
          positive,
        );
      }
      if (values.color !== undefined) {
        uniforms.uColor.value = color3(values.color, 'linesSnippet.update: color');
      }
      if (values.width !== undefined) {
        uniforms.uWidth.value = positive(values.width, 'linesSnippet.update: width');
      }
      if (values.opacity !== undefined) {
        uniforms.uOpacity.value = unit(values.opacity, 'linesSnippet.update: opacity');
      }
      if (values.dash !== undefined) {
        uniforms.uDash.value[0] = nonNegative(values.dash, 'linesSnippet.update: dash');
      }
      if (values.gap !== undefined) {
        uniforms.uDash.value[1] = nonNegative(values.gap, 'linesSnippet.update: gap');
      }
      if (values.offset !== undefined) {
        uniforms.uDash.value[2] = nonNegative(values.offset, 'linesSnippet.update: offset');
      }
    },
  };
}

/**
 * Line rig: eased opacity toward a target, fixed static opacity under reduced motion,
 * tier switching, and tier-aware style, dash and snippet helpers.
 */
export function createLineRig(options = {}) {
  const opts = optionsOf(options, 'createLineRig');
  let settings = resolveLinesTier(opts.tier === undefined ? 'high' : opts.tier);
  const initial = opts.opacity === undefined ? 1 : unit(opts.opacity, 'createLineRig: opacity');
  const staticOpacity = opts.staticOpacity === undefined || opts.staticOpacity === null
    ? initial
    : unit(opts.staticOpacity, 'createLineRig: staticOpacity');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createLineRig: speed');
  const base = lineStyle({
    tier: settings.quality,
    color: opts.color,
    width: opts.width,
    opacity: initial,
    dash: opts.dash,
    gap: opts.gap,
    offset: opts.offset,
    closed: opts.closed,
  });
  const customWidth = opts.width === undefined ? null : base.width;
  let opacity = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveLinesTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createLineRig.setTarget: opacity');
    return target;
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createLineRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createLineRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.reducedMotion) {
      opacity = staticOpacity;
      return opacity;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    opacity += (target - opacity) * alpha;
    return opacity;
  }

  function style(overrides = {}) {
    const extra = optionsOf(overrides, 'createLineRig.style');
    return lineStyle({
      tier: settings.quality,
      color: base.color,
      width: customWidth ?? settings.width,
      opacity,
      dash: base.dash,
      gap: base.gap,
      offset: base.offset,
      closed: base.closed,
      ...extra,
    });
  }

  function dash(length, offset) {
    const current = style();
    return dashIntervals(
      length,
      current.dash > 0 ? current.dash : 1,
      current.dash > 0 ? current.gap : 0,
      offset === undefined ? current.offset : offset,
    );
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createLineRig.snippet');
    const current = style();
    return linesSnippet({
      tier: settings.quality,
      color: current.color,
      width: current.width,
      opacity,
      dash: current.dash,
      gap: current.gap,
      offset: current.offset,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    style,
    dash,
    snippet,
    get opacity() { return opacity; },
    get target() { return target; },
    get staticOpacity() { return staticOpacity; },
    get speed() { return speed; },
    get tier() { return settings.quality; },
    get width() { return customWidth ?? settings.width; },
    get maxSegments() { return settings.maxSegments; },
    get miterLimit() { return settings.miterLimit; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}
