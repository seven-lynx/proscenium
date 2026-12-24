// Opt-in metaballs and liquid blobs module: tier blob, candidate, grid and
// resolution budgets; validated and clamped threshold, stiffness, radius,
// smoothing, wobble, speed and seed descriptors; a deterministic implicit blob
// field capped by the tier blob budget; marching-squares contour extraction
// over a tier grid capped by the tier candidate budget; a seeded orbiting-blob
// rig with reduced-motion static pose, visibility freeze, tier and settings
// switching, reset, field and surface helpers, and snapshot; and a
// hash-pinned MIT metaballs GLSL snippet. Plain data only: no three import and
// no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const EPSILON = 1e-6;

const TIERS = {
  high: { maxBlobs: 32, maxCandidates: 2048, gridResolution: 64, resolution: 2048 },
  medium: { maxBlobs: 16, maxCandidates: 512, gridResolution: 32, resolution: 1024 },
  low: { maxBlobs: 8, maxCandidates: 64, gridResolution: 16, resolution: 512 },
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

function nonNegative(value, name) {
  const numeric = number(value, name);
  if (numeric < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
  }
  return numeric;
}

function positive(value, name) {
  const numeric = number(value, name);
  if (numeric <= 0) {
    throw TYPE(`${name} must be a finite number greater than 0`);
  }
  return numeric;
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

function bounded(value, fallback, min, max, name) {
  return value === undefined ? fallback : clamp(number(value, name), min, max);
}

function seedCount(value, fallback, name) {
  if (value === undefined) return fallback;
  const rounded = Math.round(number(value, name));
  return clamp(rounded, 1, 2147483647);
}

function countOf(value, fallback, name, max = 2147483647) {
  if (value === undefined) return fallback;
  const rounded = Math.round(number(value, name));
  return clamp(rounded, 1, max);
}

function resolutionOf(value, fallback, name) {
  if (value === undefined) return fallback;
  const rounded = Math.round(number(value, name));
  return clamp(rounded, 2, fallback);
}

function settingsOf(options, name) {
  const raw = options.settings === undefined
    ? options
    : optionsOf(options.settings, `${name}: settings`);
  return metaballsSettings(raw);
}

function pointOf(point, name) {
  if (Array.isArray(point)) {
    if (point.length < 2) {
      throw TYPE(`${name} must have an x and a y`);
    }
    return {
      x: number(point[0], `${name}[0]`),
      y: number(point[1], `${name}[1]`),
    };
  }
  if (point === null || typeof point !== 'object') {
    throw TYPE(`${name} must be an [x, y] pair or an object with x and y`);
  }
  return {
    x: number(point.x, `${name}.x`),
    y: number(point.y, `${name}.y`),
  };
}

function blobOf(blob, name) {
  if (Array.isArray(blob)) {
    if (blob.length < 2) {
      throw TYPE(`${name} must have an x and a y`);
    }
    return {
      x: number(blob[0], `${name}[0]`),
      y: number(blob[1], `${name}[1]`),
      r: blob.length > 2 ? positive(blob[2], `${name}[2]`) : 1,
      strength: blob.length > 3 ? nonNegative(blob[3], `${name}[3]`) : 1,
    };
  }
  if (blob === null || typeof blob !== 'object') {
    throw TYPE(`${name} must be an [x, y] pair or an object with x and y`);
  }
  return {
    x: number(blob.x, `${name}.x`),
    y: number(blob.y, `${name}.y`),
    r: blob.r === undefined ? 1 : positive(blob.r, `${name}.r`),
    strength: blob.strength === undefined ? 1 : nonNegative(blob.strength, `${name}.strength`),
  };
}

function boundsOf(value, name) {
  if (value === undefined) {
    return { minX: -1, minY: -1, maxX: 1, maxY: 1 };
  }
  const opts = optionsOf(value, name);
  const bounds = {
    minX: number(opts.minX, `${name}.minX`),
    minY: number(opts.minY, `${name}.minY`),
    maxX: number(opts.maxX, `${name}.maxX`),
    maxY: number(opts.maxY, `${name}.maxY`),
  };
  if (!(bounds.maxX > bounds.minX)) {
    throw TYPE(`${name}: maxX must be greater than minX`);
  }
  if (!(bounds.maxY > bounds.minY)) {
    throw TYPE(`${name}: maxY must be greater than minY`);
  }
  return bounds;
}

function fieldValue(x, y, blobs, cfg) {
  let value = 0;
  for (const blob of blobs) {
    const radius = cfg.radius * blob.r;
    const dx = x - blob.x;
    const dy = y - blob.y;
    const d2 = dx * dx + dy * dy + EPSILON;
    const raw = Math.min((radius * radius) / d2, 1e6);
    value += blob.strength * Math.pow(raw, cfg.stiffness);
  }
  return value;
}

function alphaOf(value, cfg) {
  const edge = 0.05 + cfg.smoothing * 0.45;
  return clamp(((value - cfg.threshold) / edge) * 0.5 + 0.5, 0, 1);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededBlobs(seed, count) {
  const random = mulberry32(seed);
  const blobs = [];
  for (let index = 0; index < count; index += 1) {
    const cx = (random() * 2 - 1) * 0.45;
    const cy = (random() * 2 - 1) * 0.45;
    const ax = 0.08 + random() * 0.22;
    const ay = 0.08 + random() * 0.22;
    const px = random() * Math.PI * 2;
    const py = random() * Math.PI * 2;
    const rate = 0.4 + random() * 0.8;
    const r = 0.7 + random() * 0.6;
    const strength = 0.8 + random() * 0.5;
    blobs.push({ cx, cy, ax, ay, px, py, rate, r, strength, dir: index % 2 === 0 ? 1 : -1 });
  }
  return blobs;
}

/** Resolve tier budgets for metaballs; unknown tiers fall back to high. */
export function resolveMetaballsTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxBlobs, maxCandidates, gridResolution, resolution } = TIERS[quality];
  return {
    quality,
    maxBlobs,
    maxCandidates,
    gridResolution,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped metaballs descriptor: threshold, field stiffness,
 * normalized blob radius, smoothing edge, orbit wobble, speed and seed.
 * Numeric fields clamp to safe ranges and non-number values throw; the seed
 * rounds to a positive integer.
 */
export function metaballsSettings(options = {}) {
  const opts = optionsOf(options, 'metaballsSettings');
  return {
    threshold: bounded(opts.threshold, 0.6, 0.05, 4, 'metaballsSettings: threshold'),
    stiffness: bounded(opts.stiffness, 1, 0.1, 4, 'metaballsSettings: stiffness'),
    radius: bounded(opts.radius, 0.35, 0.02, 1, 'metaballsSettings: radius'),
    smoothing: bounded(opts.smoothing, 0.5, 0, 1, 'metaballsSettings: smoothing'),
    wobble: bounded(opts.wobble, 0.2, 0, 1, 'metaballsSettings: wobble'),
    speed: bounded(opts.speed, 0.6, -8, 8, 'metaballsSettings: speed'),
    seed: seedCount(opts.seed, 1, 'metaballsSettings: seed'),
  };
}

/**
 * Evaluate the implicit blob field at one point. Each blob is an [x, y] pair
 * or an object with x and y plus optional r multiplier and strength; blobs are
 * capped by the tier blob budget. Every blob contributes
 * strength * ((radius * r)^2 / d^2)^stiffness clamped against infinity, and
 * the point reports value, threshold, inside and a smoothed alpha coverage.
 */
export function metaballField(point, blobsInput, options = {}) {
  if (!Array.isArray(blobsInput)) {
    throw TYPE('metaballField: blobs must be an array');
  }
  const opts = optionsOf(options, 'metaballField');
  const tier = resolveMetaballsTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'metaballField');
  const p = pointOf(point, 'metaballField: point');
  const count = Math.min(blobsInput.length, tier.maxBlobs);
  const parsed = blobsInput
    .slice(0, count)
    .map((blob, index) => blobOf(blob, `metaballField: blobs[${index}]`));
  const value = fieldValue(p.x, p.y, parsed, cfg);
  return {
    tier: tier.quality,
    x: p.x,
    y: p.y,
    value,
    threshold: cfg.threshold,
    inside: value >= cfg.threshold,
    alpha: alphaOf(value, cfg),
    count: parsed.length,
    requested: blobsInput.length,
    capped: blobsInput.length > tier.maxBlobs,
    maxBlobs: tier.maxBlobs,
  };
}

/**
 * Extract the threshold contour of the blob field with marching squares over
 * a grid spanning the bounds (default [-1, 1] on both axes). The grid
 * resolution clamps to the tier grid budget and the emitted segments stop at
 * the tier candidate budget with capped set. Each segment is two interpolated
 * endpoints { x1, y1, x2, y2 }.
 */
export function blobSurface(blobsInput, options = {}) {
  if (!Array.isArray(blobsInput)) {
    throw TYPE('blobSurface: blobs must be an array');
  }
  const opts = optionsOf(options, 'blobSurface');
  const tier = resolveMetaballsTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'blobSurface');
  const resolution = resolutionOf(
    opts.resolution,
    tier.gridResolution,
    'blobSurface: resolution',
  );
  const bounds = boundsOf(opts.bounds, 'blobSurface: bounds');
  const count = Math.min(blobsInput.length, tier.maxBlobs);
  const parsed = blobsInput
    .slice(0, count)
    .map((blob, index) => blobOf(blob, `blobSurface: blobs[${index}]`));
  const size = resolution + 1;
  const stepX = (bounds.maxX - bounds.minX) / resolution;
  const stepY = (bounds.maxY - bounds.minY) / resolution;
  const values = new Float64Array(size * size);
  for (let j = 0; j < size; j += 1) {
    const y = bounds.minY + j * stepY;
    for (let i = 0; i < size; i += 1) {
      const x = bounds.minX + i * stepX;
      values[j * size + i] = fieldValue(x, y, parsed, cfg);
    }
  }
  const threshold = cfg.threshold;
  const segments = [];
  let capped = false;
  const addSegment = (first, second) => {
    if (segments.length >= tier.maxCandidates) {
      capped = true;
      return;
    }
    segments.push({
      x1: first.x,
      y1: first.y,
      x2: second.x,
      y2: second.y,
    });
    if (segments.length >= tier.maxCandidates) capped = true;
  };
  for (let j = 0; j < resolution && !capped; j += 1) {
    const y0 = bounds.minY + j * stepY;
    const y1 = y0 + stepY;
    for (let i = 0; i < resolution && !capped; i += 1) {
      const x0 = bounds.minX + i * stepX;
      const x1 = x0 + stepX;
      const va = values[j * size + i];
      const vb = values[j * size + i + 1];
      const vc = values[(j + 1) * size + i + 1];
      const vd = values[(j + 1) * size + i];
      const code = (va >= threshold ? 1 : 0)
        | (vb >= threshold ? 2 : 0)
        | (vc >= threshold ? 4 : 0)
        | (vd >= threshold ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const lerp = (from, to) => {
        const denom = to - from;
        return denom === 0 ? 0.5 : clamp((threshold - from) / denom, 0, 1);
      };
      const top = () => ({ x: x0 + lerp(va, vb) * (x1 - x0), y: y0 });
      const right = () => ({ x: x1, y: y0 + lerp(vb, vc) * (y1 - y0) });
      const bottom = () => ({ x: x0 + lerp(vd, vc) * (x1 - x0), y: y1 });
      const left = () => ({ x: x0, y: y0 + lerp(va, vd) * (y1 - y0) });
      switch (code) {
        case 1:
        case 14:
          addSegment(left(), top());
          break;
        case 2:
        case 13:
          addSegment(top(), right());
          break;
        case 3:
        case 12:
          addSegment(left(), right());
          break;
        case 4:
        case 11:
          addSegment(right(), bottom());
          break;
        case 5:
          addSegment(left(), top());
          addSegment(right(), bottom());
          break;
        case 6:
        case 9:
          addSegment(top(), bottom());
          break;
        case 7:
        case 8:
          addSegment(left(), bottom());
          break;
        case 10:
          addSegment(top(), right());
          addSegment(left(), bottom());
          break;
        default:
          break;
      }
    }
  }
  return {
    tier: tier.quality,
    resolution,
    gridResolution: tier.gridResolution,
    maxCandidates: tier.maxCandidates,
    maxBlobs: tier.maxBlobs,
    threshold,
    bounds: { ...bounds },
    blobs: parsed.length,
    requestedBlobs: blobsInput.length,
    blobsCapped: blobsInput.length > tier.maxBlobs,
    capped,
    count: segments.length,
    segments,
  };
}

/**
 * Metaballs rig: holds seeded orbiting blobs and settings for the current
 * frame, advances orbit time while visible, holds the time-zero static pose
 * under reduced motion, freezes while hidden, switches tier and settings
 * (regenerating seeded blobs when the seed changes), and exposes reset,
 * pose, field, surface, snapshot and a metaballs snippet.
 */
export function createMetaballsRig(options = {}) {
  const opts = optionsOf(options, 'createMetaballsRig');
  let tier = resolveMetaballsTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = metaballsSettings(opts.settings === undefined
    ? {}
    : optionsOf(opts.settings, 'createMetaballsRig: settings'));
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createMetaballsRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createMetaballsRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createMetaballsRig: time');
  let requestedCount = countOf(opts.count, 6, 'createMetaballsRig: count', 64);
  let base = seededBlobs(cfg.seed, Math.min(requestedCount, 64));
  let updates = 0;

  function pose() {
    const count = Math.min(requestedCount, tier.maxBlobs);
    return base.slice(0, count).map((blob) => {
      const swing = blob.dir * time * blob.rate;
      return {
        x: blob.cx + blob.ax * cfg.wobble * Math.cos(blob.px + swing),
        y: blob.cy + blob.ay * cfg.wobble * Math.sin(blob.py + swing),
        r: blob.r,
        strength: blob.strength,
      };
    });
  }

  function snapshot() {
    const count = Math.min(requestedCount, tier.maxBlobs);
    return {
      tier: tier.quality,
      maxBlobs: tier.maxBlobs,
      maxCandidates: tier.maxCandidates,
      gridResolution: tier.gridResolution,
      resolution: tier.resolution,
      threshold: cfg.threshold,
      stiffness: cfg.stiffness,
      radius: cfg.radius,
      smoothing: cfg.smoothing,
      wobble: cfg.wobble,
      speed: cfg.speed,
      seed: cfg.seed,
      count,
      requestedCount,
      countCapped: requestedCount > tier.maxBlobs,
      time,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      updates,
    };
  }

  function setTier(nextTier) {
    tier = resolveMetaballsTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    const previousSeed = cfg.seed;
    const previousCount = requestedCount;
    cfg = metaballsSettings(next);
    if (cfg.seed !== previousSeed || requestedCount !== previousCount) {
      base = seededBlobs(cfg.seed, Math.min(requestedCount, 64));
    }
    if (reducedMotion) time = 0;
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createMetaballsRig.update: dt');
    const states = optionsOf(state, 'createMetaballsRig.update');
    if (states.tier !== undefined) {
      tier = resolveMetaballsTier(states.tier);
    }
    if (states.count !== undefined) {
      requestedCount = countOf(
        states.count,
        requestedCount,
        'createMetaballsRig.update: count',
        64,
      );
      base = seededBlobs(cfg.seed, requestedCount);
    }
    if (states.settings !== undefined) {
      const previousSeed = cfg.seed;
      cfg = metaballsSettings(
        optionsOf(states.settings, 'createMetaballsRig.update: settings'),
      );
      if (cfg.seed !== previousSeed) {
        base = seededBlobs(cfg.seed, requestedCount);
      }
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(
        states.reducedMotion,
        'createMetaballsRig.update: reducedMotion',
      );
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createMetaballsRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createMetaballsRig.update: time');
    }
    if (reducedMotion) {
      time = 0;
    } else if (visible) {
      const step = Math.min(seconds, 0.05);
      time += cfg.speed * step;
      updates += 1;
    }
    return snapshot();
  }

  function field(point, overrides = {}) {
    const extra = optionsOf(overrides, 'createMetaballsRig.field');
    return metaballField(point, pose(), {
      tier: tier.quality,
      settings: cfg,
      ...extra,
    });
  }

  function surface(overrides = {}) {
    const extra = optionsOf(overrides, 'createMetaballsRig.surface');
    return blobSurface(pose(), {
      tier: tier.quality,
      settings: cfg,
      ...extra,
    });
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createMetaballsRig.snippet');
    return metaballsSnippet({
      tier: tier.quality,
      ...cfg,
      count: requestedCount,
      reducedMotion,
      time,
      ...extra,
    });
  }

  return {
    setTier,
    setSettings,
    reset,
    update,
    pose,
    field,
    surface,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxBlobs() { return tier.maxBlobs; },
    get maxCandidates() { return tier.maxCandidates; },
    get gridResolution() { return tier.gridResolution; },
    get resolution() { return tier.resolution; },
    get threshold() { return cfg.threshold; },
    get stiffness() { return cfg.stiffness; },
    get radius() { return cfg.radius; },
    get smoothing() { return cfg.smoothing; },
    get wobble() { return cfg.wobble; },
    get speed() { return cfg.speed; },
    get seed() { return cfg.seed; },
    get count() { return Math.min(requestedCount, tier.maxBlobs); },
    get requestedCount() { return requestedCount; },
    get countCapped() { return requestedCount > tier.maxBlobs; },
    get time() { return time; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
    get updates() { return updates; },
  };
}

export const METABALLS_GLSL_SHA256 = 'fa28d9fcc3c8d7319289b6ad1e016cbce51c15785d9dd9132a6799c24b0ba9d5';

export const METABALLS_GLSL = String.raw`// Proscenium metaballs helper - MIT License
// Implicit 2D metaball field with smooth threshold, tier blob and resolution budgets.
precision highp float;
uniform float uThreshold;
uniform float uStiffness;
uniform float uRadius;
uniform float uSmoothing;
uniform float uWobble;
uniform float uSpeed;
uniform float uTime;
uniform float uCount;
uniform float uReducedMotion;
varying vec2 vUv;
float metaballHash(float n) {
  return fract(sin(n * 127.1) * 43758.5453123);
}
float metaballField(vec2 p, float time) {
  float value = 0.0;
  float seed = float(METABALLS_SEED);
  int count = int(clamp(uCount, 1.0, float(METABALLS_MAX_BLOBS)));
  for (int i = 0; i < METABALLS_MAX_BLOBS; i++) {
    if (i >= count) break;
    float f = float(i);
    float h1 = metaballHash(f * 12.9898 + seed * 0.1);
    float h2 = metaballHash(f * 78.233 + seed * 0.2);
    float h3 = metaballHash(f * 37.719 + seed * 0.3);
    float h4 = metaballHash(f * 45.164 + seed * 0.4);
    float h5 = metaballHash(f * 94.673 + seed * 0.5);
    float h6 = metaballHash(f * 63.726 + seed * 0.6);
    vec2 home = (vec2(h1, h2) * 2.0 - 1.0) * 0.45;
    vec2 orbit = vec2(0.08 + h3 * 0.22, 0.08 + h4 * 0.22);
    vec2 phase = vec2(h1, h2) * 6.283185307179586 + f * 1.7;
    float rate = 0.4 + h5 * 0.8;
    float dir = mod(f, 2.0) < 0.5 ? 1.0 : -1.0;
    vec2 swing = vec2(cos(phase.x + time * rate * dir), sin(phase.y + time * rate * dir));
    vec2 q = p - (home + orbit * swing * clamp(uWobble, 0.0, 1.0));
    float radius = max(uRadius, 0.02) * (0.7 + h6 * 0.6);
    float raw = clamp((radius * radius) / (dot(q, q) + 0.000001), 0.0, 1000000.0);
    value += (0.8 + h5 * 0.5) * pow(raw, clamp(uStiffness, 0.1, 4.0));
  }
  return value;
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float value = metaballField(vUv, time);
  float threshold = max(uThreshold, 0.05);
  float edge = 0.05 + clamp(uSmoothing, 0.0, 1.0) * 0.45;
  float alpha = clamp(((value - threshold) / edge) * 0.5 + 0.5, 0.0, 1.0);
  float resolution = max(float(METABALLS_RESOLUTION), 1.0);
  float gridStep = 1.0 / max(float(METABALLS_GRID_RESOLUTION), 1.0);
  float maxCandidates = max(float(METABALLS_MAX_CANDIDATES), 1.0);
  float grain = fract(sin(dot(floor(vUv * resolution), vec2(12.9898, 78.233))) * 43758.5453) * gridStep;
  float band = smoothstep(0.0, gridStep + clamp(1.0 / maxCandidates, 0.0, 1.0), abs(value - threshold));
  gl_FragColor = vec4(alpha, alpha * (1.0 - staticFrame), clamp(value / max(threshold, 0.0001), 0.0, 1.0) + grain * band, 1.0);
}`;

/**
 * Metaballs snippet descriptor: tier defines METABALLS_MAX_BLOBS,
 * METABALLS_MAX_CANDIDATES, METABALLS_GRID_RESOLUTION and
 * METABALLS_RESOLUTION plus the effective settings defines
 * METABALLS_THRESHOLD, METABALLS_STIFFNESS, METABALLS_RADIUS,
 * METABALLS_SMOOTHING, METABALLS_WOBBLE, METABALLS_SPEED, METABALLS_SEED and
 * METABALLS_COUNT, matching uniforms and a pinned MIT shader hash.
 */
export function metaballsSnippet(options = {}) {
  const opts = optionsOf(options, 'metaballsSnippet');
  const tier = resolveMetaballsTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'metaballsSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'metaballsSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'metaballsSnippet: time');
  const requestedCount = countOf(opts.count, 6, 'metaballsSnippet: count', 64);
  const count = Math.min(requestedCount, tier.maxBlobs);
  const uniforms = {
    uThreshold: { value: cfg.threshold },
    uStiffness: { value: cfg.stiffness },
    uRadius: { value: cfg.radius },
    uSmoothing: { value: cfg.smoothing },
    uWobble: { value: cfg.wobble },
    uSpeed: { value: cfg.speed },
    uTime: { value: time },
    uCount: { value: count },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'metaballs',
    fragment: METABALLS_GLSL,
    uniforms,
    defines: {
      METABALLS_MAX_BLOBS: tier.maxBlobs,
      METABALLS_MAX_CANDIDATES: tier.maxCandidates,
      METABALLS_GRID_RESOLUTION: tier.gridResolution,
      METABALLS_RESOLUTION: tier.resolution,
      METABALLS_THRESHOLD: cfg.threshold,
      METABALLS_STIFFNESS: cfg.stiffness,
      METABALLS_RADIUS: cfg.radius,
      METABALLS_SMOOTHING: cfg.smoothing,
      METABALLS_WOBBLE: cfg.wobble,
      METABALLS_SPEED: cfg.speed,
      METABALLS_SEED: cfg.seed,
      METABALLS_COUNT: count,
    },
    tier: tier.quality,
    maxBlobs: tier.maxBlobs,
    maxCandidates: tier.maxCandidates,
    gridResolution: tier.gridResolution,
    resolution: tier.resolution,
    threshold: cfg.threshold,
    stiffness: cfg.stiffness,
    radius: cfg.radius,
    smoothing: cfg.smoothing,
    wobble: cfg.wobble,
    speed: cfg.speed,
    seed: cfg.seed,
    count,
    requestedCount,
    countCapped: requestedCount > tier.maxBlobs,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: METABALLS_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('metaballsSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'metaballsSnippet.update');
      if (values.threshold !== undefined) {
        uniforms.uThreshold.value = clamp(
          number(values.threshold, 'metaballsSnippet.update: threshold'),
          0.05,
          4,
        );
      }
      if (values.stiffness !== undefined) {
        uniforms.uStiffness.value = clamp(
          number(values.stiffness, 'metaballsSnippet.update: stiffness'),
          0.1,
          4,
        );
      }
      if (values.radius !== undefined) {
        uniforms.uRadius.value = clamp(
          number(values.radius, 'metaballsSnippet.update: radius'),
          0.02,
          1,
        );
      }
      if (values.smoothing !== undefined) {
        uniforms.uSmoothing.value = clamp(
          number(values.smoothing, 'metaballsSnippet.update: smoothing'),
          0,
          1,
        );
      }
      if (values.wobble !== undefined) {
        uniforms.uWobble.value = clamp(
          number(values.wobble, 'metaballsSnippet.update: wobble'),
          0,
          1,
        );
      }
      if (values.speed !== undefined) {
        uniforms.uSpeed.value = clamp(
          number(values.speed, 'metaballsSnippet.update: speed'),
          -8,
          8,
        );
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'metaballsSnippet.update: time');
      }
      if (values.count !== undefined) {
        const rounded = Math.round(
          number(values.count, 'metaballsSnippet.update: count'),
        );
        uniforms.uCount.value = Math.min(tier.maxBlobs, clamp(rounded, 1, 64));
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'metaballsSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
