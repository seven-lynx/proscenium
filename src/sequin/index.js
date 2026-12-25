// Opt-in sequin module: tier sequin, glint and resolution budgets; validated and
// clamped pitch, tilt, glint, flip and seed descriptors; a seeded stitched
// paillette grid capped by the tier sequin budget; tilt glints with colour flip
// capped by the tier glint budget; a rose-to-gold-to-cyan colour-flip ramp; a
// sequin rig with reduced-motion static shimmer, visibility freeze, tier and
// settings switching, reset and snapshot; and a hash-pinned MIT sequin GLSL
// snippet. Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const TAU = Math.PI * 2;

const TIERS = {
  high: { maxSequins: 128, maxGlints: 192, resolution: 1024 },
  medium: { maxSequins: 80, maxGlints: 120, resolution: 512 },
  low: { maxSequins: 48, maxGlints: 72, resolution: 256 },
};

const SEQUIN = [
  { at: 0, r: 0.45, g: 0.1, b: 0.35, a: 1 },
  { at: 0.35, r: 0.9, g: 0.25, b: 0.48, a: 0.95 },
  { at: 0.7, r: 0.98, g: 0.8, b: 0.38, a: 0.9 },
  { at: 1, r: 0.45, g: 0.88, b: 0.9, a: 0 },
];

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

function seedOf(value, name) {
  return Math.min(MAX_SEED, Math.max(0, Math.floor(number(value, name))));
}

function settingsOf(options, name) {
  const raw = options.settings === undefined
    ? options
    : optionsOf(options.settings, `${name}: settings`);
  return sequinSettings(raw);
}

function hash01(seed, index) {
  let x = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function wrapAngle(value) {
  return ((value % TAU) + TAU) % TAU;
}

/** Resolve tier budgets for the sequin module; unknown tiers fall back to high. */
export function resolveSequinTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxSequins, maxGlints, resolution } = TIERS[quality];
  return {
    quality,
    maxSequins,
    maxGlints,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped sequin descriptor: stitch pitch, tilt, glint, colour
 * flip and integer seed.
 */
export function sequinSettings(options = {}) {
  const opts = optionsOf(options, 'sequinSettings');
  return {
    pitch: bounded(opts.pitch, 0.5, 0, 1, 'sequinSettings: pitch'),
    tilt: bounded(opts.tilt, 0.55, 0, 1, 'sequinSettings: tilt'),
    glint: bounded(opts.glint, 0.6, 0, 1, 'sequinSettings: glint'),
    flip: bounded(opts.flip, 0.5, 0, 1, 'sequinSettings: flip'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'sequinSettings: seed'),
  };
}

/**
 * Seeded stitched paillette grid: returns count capped at the tier sequin
 * budget, each paillette carrying seeded grid column, row, position, radius,
 * tilt, glint, flip, phase, spin and angle.
 */
export function pailletteGrid(options = {}) {
  const opts = optionsOf(options, 'pailletteGrid');
  const tier = resolveSequinTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'pailletteGrid');
  const time = opts.time === undefined ? 0 : number(opts.time, 'pailletteGrid: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxSequins, 64)
    : nonNegative(opts.count, 'pailletteGrid: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxSequins);
  const capped = requested > tier.maxSequins;
  const columns = count === 0 ? 0 : Math.ceil(Math.sqrt(count));
  const rows = columns === 0 ? 0 : Math.ceil(count / columns);
  const spacing = 0.45 + 0.55 * cfg.pitch;
  const paillettes = [];
  let radiusSum = 0;
  let tiltSum = 0;
  let glintSum = 0;
  let flipSum = 0;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 9;
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = columns <= 1 ? 0 : (col - (columns - 1) / 2) * spacing;
    const y = rows <= 1 ? 0 : (row - (rows - 1) / 2) * spacing;
    const jitter = (hash01(cfg.seed, offset + 7) - 0.5) * 0.18 * (0.4 + 0.6 * cfg.pitch);
    const radius = clamp(
      0.16 + 0.22 * (0.55 + 0.45 * cfg.pitch) * (0.8 + 0.4 * hash01(cfg.seed, offset)),
      0.12,
      0.34,
    );
    const phase = hash01(cfg.seed, offset + 3) * TAU;
    const spin = (index % 2 === 0 ? 1 : -1)
      * (0.5 + hash01(cfg.seed, offset + 4) * 0.5)
      * (0.3 + 0.7 * cfg.tilt);
    const angle = wrapAngle(phase + time * spin);
    const tilt = clamp(
      (hash01(cfg.seed, offset + 1) * 2 - 1) * (0.25 + 0.75 * cfg.tilt),
      -1,
      1,
    );
    const spark = 0.5 + 0.5 * Math.sin(phase + time * (1.2 + hash01(cfg.seed, offset + 5)));
    const glint = clamp(spark * (0.35 + 0.65 * cfg.glint), 0, 1);
    const flip = clamp(
      (0.5 * hash01(cfg.seed, offset + 2) + 0.5 * spark) * (0.4 + 0.6 * cfg.flip),
      0,
      1,
    );
    radiusSum += radius;
    tiltSum += tilt;
    glintSum += glint;
    flipSum += flip;
    paillettes.push({
      index,
      col,
      row,
      x: x + jitter,
      y: y - jitter,
      radius,
      tilt,
      glint,
      flip,
      phase,
      spin,
      angle,
    });
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    pitch: cfg.pitch,
    tilt: cfg.tilt,
    glint: cfg.glint,
    flip: cfg.flip,
    requested,
    count,
    capped,
    maxSequins: tier.maxSequins,
    maxGlints: tier.maxGlints,
    resolution: tier.resolution,
    columns,
    rows,
    spacing,
    meanRadius: count === 0 ? 0 : radiusSum / count,
    meanTilt: count === 0 ? 0 : tiltSum / count,
    meanGlint: count === 0 ? 0 : glintSum / count,
    meanFlip: count === 0 ? 0 : flipSum / count,
    paillettes,
  };
}

/**
 * Tilt glints across the seeded paillette grid: each paillette yields two
 * glint slots with intensity and colour flip, capped by the tier glint budget.
 */
export function glintField(options = {}) {
  const opts = optionsOf(options, 'glintField');
  const field = pailletteGrid(opts);
  const tier = resolveSequinTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'glintField');
  const glints = [];
  let intensitySum = 0;
  let flipSum = 0;
  let tiltSum = 0;
  for (const paillette of field.paillettes) {
    for (let slot = 0; slot < 2; slot += 1) {
      if (glints.length >= tier.maxGlints) break;
      const offset = 4000 + paillette.index * 5 + slot * 2;
      const phase = paillette.angle * (slot === 0 ? 1 : 2.5) + slot * Math.PI;
      const intensity = clamp(
        (0.5 + 0.5 * Math.sin(phase + field.time * (0.8 + hash01(cfg.seed, offset))))
          * (0.3 + 0.7 * cfg.glint)
          * (0.6 + 0.4 * Math.abs(paillette.tilt)),
        0,
        1,
      );
      const flip = clamp(
        paillette.flip * (0.7 + 0.3 * hash01(cfg.seed, offset + 1))
          + 0.15 * slot,
        0,
        1,
      );
      intensitySum += intensity;
      flipSum += flip;
      tiltSum += paillette.tilt;
      glints.push({
        index: glints.length,
        sequin: paillette.index,
        slot,
        x: paillette.x + (slot === 0 ? -0.25 : 0.25) * paillette.radius,
        y: paillette.y + (slot === 0 ? 0.2 : -0.2) * paillette.radius,
        angle: wrapAngle(paillette.angle + slot * 0.6),
        intensity,
        flip,
      });
    }
    if (glints.length >= tier.maxGlints) break;
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time: field.time,
    pitch: cfg.pitch,
    tilt: cfg.tilt,
    glint: cfg.glint,
    flip: cfg.flip,
    requested: field.requested,
    count: field.count,
    capped: field.capped,
    maxSequins: tier.maxSequins,
    maxGlints: tier.maxGlints,
    resolution: tier.resolution,
    columns: field.columns,
    rows: field.rows,
    spacing: field.spacing,
    meanRadius: field.meanRadius,
    meanTilt: field.meanTilt,
    meanGlint: field.meanGlint,
    meanFlip: field.meanFlip,
    meanIntensity: glints.length === 0 ? 0 : intensitySum / glints.length,
    meanGlintFlip: glints.length === 0 ? 0 : flipSum / glints.length,
    meanGlintTilt: glints.length === 0 ? 0 : tiltSum / glints.length,
    glints,
  };
}

/**
 * Sequin colour-flip ramp: interpolates between plum, rose, gold and cyan
 * stops for a value clamped to [0, 1].
 */
export function sequinRamp(valueInput) {
  const value = clamp(number(valueInput, 'sequinRamp: value'), 0, 1);
  let index = SEQUIN.length - 2;
  for (let i = 0; i < SEQUIN.length - 1; i += 1) {
    if (value <= SEQUIN[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = SEQUIN[index];
  const high = SEQUIN[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (value - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = value <= 0
    ? 'plum'
    : value <= 0.35
      ? 'rose'
      : value <= 0.7
        ? 'gold'
        : 'cyan';
  return {
    value,
    r,
    g,
    b,
    a,
    color: [r, g, b],
    stage,
    stop: index,
    next: high.at,
  };
}

/**
 * Sequin rig: derives the seeded paillette grid and tilt glints at the current
 * time, holds a static shimmer under reduced motion, freezes while hidden,
 * switches tier and settings, and exposes reset, paillettes, glints, snapshot
 * and snippet.
 */
export function createSequinRig(options = {}) {
  const opts = optionsOf(options, 'createSequinRig');
  let tier = resolveSequinTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createSequinRig: settings',
  );
  cfg = sequinSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createSequinRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createSequinRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createSequinRig: time');
  let updates = 0;

  function paillettes() {
    return pailletteGrid({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxSequins, 64),
      time,
    });
  }

  function glintFieldAt(overrides = {}) {
    const extra = optionsOf(overrides, 'createSequinRig.glintField');
    return glintField({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxSequins, 64) : extra.count,
    });
  }

  function snapshot() {
    const field = paillettes();
    const glintSet = glintFieldAt();
    return {
      tier: tier.quality,
      maxSequins: tier.maxSequins,
      maxGlints: tier.maxGlints,
      resolution: tier.resolution,
      pitch: cfg.pitch,
      tilt: cfg.tilt,
      glint: cfg.glint,
      flip: cfg.flip,
      seed: cfg.seed,
      time,
      updates,
      sequins: field.count,
      glints: glintSet.glints.length,
      columns: field.columns,
      rows: field.rows,
      meanRadius: field.meanRadius,
      meanTilt: field.meanTilt,
      meanGlint: field.meanGlint,
      meanFlip: field.meanFlip,
      meanIntensity: glintSet.meanIntensity,
      meanGlintFlip: glintSet.meanGlintFlip,
      meanGlintTilt: glintSet.meanGlintTilt,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveSequinTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = sequinSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createSequinRig.update: dt');
    const states = optionsOf(state, 'createSequinRig.update');
    if (states.tier !== undefined) {
      tier = resolveSequinTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = sequinSettings(
        optionsOf(states.settings, 'createSequinRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createSequinRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createSequinRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createSequinRig.update: time');
    }
    if (reducedMotion) {
      time = 0;
      updates = 0;
      return snapshot();
    }
    if (!visible) {
      return snapshot();
    }
    const step = Math.min(seconds, 0.05);
    time += step;
    updates += 1;
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createSequinRig.snippet');
    return sequinSnippet({
      tier: tier.quality,
      ...cfg,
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
    paillettes,
    glintField: glintFieldAt,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxSequins() { return tier.maxSequins; },
    get maxGlints() { return tier.maxGlints; },
    get resolution() { return tier.resolution; },
    get pitch() { return cfg.pitch; },
    get tilt() { return cfg.tilt; },
    get glint() { return cfg.glint; },
    get flip() { return cfg.flip; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const SEQUIN_GLSL_SHA256 = 'eef9d0fb14bef59c0647db2dfbc018d7e75217120735541b24453157a85bf493';

export const SEQUIN_GLSL = String.raw`// Proscenium sequin helper - MIT License
// Seeded stitched paillette grid, tilt glints and a rose-to-gold-to-cyan colour flip.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uPitch;
uniform float uTilt;
uniform float uGlint;
uniform float uFlip;
uniform float uReducedMotion;
varying vec2 vUv;
float sequinHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float sequinCap = max(float(SEQUIN_MAX_SEQUINS), 1.0);
  float glintCap = max(float(SEQUIN_MAX_GLINTS), 1.0);
  float pitchCfg = clamp(uPitch, 0.0, 1.0);
  float tiltCfg = clamp(uTilt, 0.0, 1.0);
  float glintCfg = clamp(uGlint, 0.0, 1.0);
  float flipCfg = clamp(uFlip, 0.0, 1.0);
  float columns = max(ceil(sqrt(sequinCap)), 1.0);
  float rows = max(ceil(sequinCap / columns), 1.0);
  float spacing = 0.45 + 0.55 * pitchCfg;
  vec2 safePitch = vec2(spacing, spacing);
  vec2 grid = vec2(vUv.x * columns, vUv.y * rows);
  vec2 cell = floor(grid);
  float index = cell.y * columns + cell.x;
  if (index >= sequinCap) discard;
  float offset = index * 9.0;
  float jitter = (sequinHash(offset + 7.0) - 0.5) * 0.18 * (0.4 + 0.6 * pitchCfg);
  vec2 center = (cell + 0.5) / vec2(columns, rows);
  vec2 q = (vUv - center) * vec2(columns, rows) * safePitch;
  q += vec2(jitter, -jitter) * safePitch;
  float radius = clamp(0.16 + 0.22 * (0.55 + 0.45 * pitchCfg) * (0.8 + 0.4 * sequinHash(offset)), 0.12, 0.34);
  float r = length(q);
  float disc = 1.0 - smoothstep(radius - 0.02, radius + 0.02, r);
  float phase = sequinHash(offset + 3.0) * 6.2831853;
  float spin = (mod(index, 2.0) < 0.5 ? 1.0 : -1.0) * (0.5 + sequinHash(offset + 4.0) * 0.5) * (0.3 + 0.7 * tiltCfg);
  float angle = phase + time * spin;
  float tilt = clamp((sequinHash(offset + 1.0) * 2.0 - 1.0) * (0.25 + 0.75 * tiltCfg), -1.0, 1.0);
  float spark = pow(clamp(0.5 + 0.5 * sin(phase + time * (1.2 + sequinHash(offset + 5.0))), 0.0, 1.0), max(glintCfg * 6.0, 1.0));
  float glint = clamp(spark * (0.35 + 0.65 * glintCfg) * (0.6 + 0.4 * abs(tilt)), 0.0, 1.0);
  float flip = clamp((0.5 * sequinHash(offset + 2.0) + 0.5 * spark) * (0.4 + 0.6 * flipCfg), 0.0, 1.0);
  float sheen = clamp(cos(atan(q.y, q.x) + angle) * 0.5 + 0.5, 0.0, 1.0);
  vec3 plum = vec3(0.45, 0.1, 0.35);
  vec3 rose = vec3(0.9, 0.25, 0.48);
  vec3 gold = vec3(0.98, 0.8, 0.38);
  vec3 cyan = vec3(0.45, 0.88, 0.9);
  vec3 color = mix(plum, rose, smoothstep(0.0, 0.35, flip));
  color = mix(color, gold, smoothstep(0.35, 0.7, flip));
  color = mix(color, cyan, smoothstep(0.7, 1.0, flip));
  color += vec3(1.0, 0.94, 0.82) * glint * 0.45;
  color *= 0.7 + 0.3 * sheen;
  float resolution = max(float(SEQUIN_RESOLUTION), 1.0);
  float thread = sequinHash(floor(vUv.x * resolution) + floor(vUv.y * resolution) * 7.0) * 0.012;
  float alpha = clamp(disc * (0.75 + 0.25 * sheen + glint * 0.2), 0.0, 1.0);
  if (index >= floor(glintCap / 2.0)) alpha *= 0.85;
  gl_FragColor = vec4(color + thread, alpha);
}`;

/**
 * Sequin snippet descriptor: tier defines SEQUIN_MAX_SEQUINS,
 * SEQUIN_MAX_GLINTS and SEQUIN_RESOLUTION plus the effective settings defines
 * SEQUIN_PITCH, SEQUIN_TILT, SEQUIN_GLINT, SEQUIN_FLIP and SEQUIN_SEED,
 * matching uniforms and a pinned MIT shader hash.
 */
export function sequinSnippet(options = {}) {
  const opts = optionsOf(options, 'sequinSnippet');
  const tier = resolveSequinTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'sequinSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'sequinSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'sequinSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uPitch: { value: cfg.pitch },
    uTilt: { value: cfg.tilt },
    uGlint: { value: cfg.glint },
    uFlip: { value: cfg.flip },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'sequin',
    fragment: SEQUIN_GLSL,
    uniforms,
    defines: {
      SEQUIN_MAX_SEQUINS: tier.maxSequins,
      SEQUIN_MAX_GLINTS: tier.maxGlints,
      SEQUIN_RESOLUTION: tier.resolution,
      SEQUIN_PITCH: cfg.pitch,
      SEQUIN_TILT: cfg.tilt,
      SEQUIN_GLINT: cfg.glint,
      SEQUIN_FLIP: cfg.flip,
      SEQUIN_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxSequins: tier.maxSequins,
    maxGlints: tier.maxGlints,
    resolution: tier.resolution,
    pitch: cfg.pitch,
    tilt: cfg.tilt,
    glint: cfg.glint,
    flip: cfg.flip,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: SEQUIN_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('sequinSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'sequinSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'sequinSnippet.update: seed');
      }
      if (values.pitch !== undefined) {
        uniforms.uPitch.value = clamp(number(values.pitch, 'sequinSnippet.update: pitch'), 0, 1);
      }
      if (values.tilt !== undefined) {
        uniforms.uTilt.value = clamp(number(values.tilt, 'sequinSnippet.update: tilt'), 0, 1);
      }
      if (values.glint !== undefined) {
        uniforms.uGlint.value = clamp(number(values.glint, 'sequinSnippet.update: glint'), 0, 1);
      }
      if (values.flip !== undefined) {
        uniforms.uFlip.value = clamp(number(values.flip, 'sequinSnippet.update: flip'), 0, 1);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'sequinSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'sequinSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
