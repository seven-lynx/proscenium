// Opt-in mycelium module: tier hypha, node and resolution budgets; validated
// and clamped spread, branch, fusion, glow and seed descriptors; a seeded
// hyphal tip field capped by the tier hypha budget; seeded branch nodes capped
// by the tier node budget; a spore-to-hypha-to-moss-to-glow colour ramp; a
// mycelium rig with reduced-motion static network, visibility freeze, tier and
// settings switching, reset and snapshot; and a hash-pinned MIT mycelium GLSL
// snippet. Plain data only: no three import and no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const MAX_SEED = 4294967295;

const TAU = Math.PI * 2;

const TIERS = {
  high: { maxHyphae: 96, maxNodes: 160, resolution: 1024 },
  medium: { maxHyphae: 64, maxNodes: 104, resolution: 512 },
  low: { maxHyphae: 36, maxNodes: 60, resolution: 256 },
};

const MYCELIUM = [
  { at: 0, r: 0.93, g: 0.9, b: 0.8, a: 1 },
  { at: 0.35, r: 0.8, g: 0.84, b: 0.68, a: 0.95 },
  { at: 0.7, r: 0.4, g: 0.62, b: 0.42, a: 0.9 },
  { at: 1, r: 0.13, g: 0.78, b: 0.66, a: 0 },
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
  return myceliumSettings(raw);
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

/** Resolve tier budgets for the mycelium module; unknown tiers fall back to high. */
export function resolveMyceliumTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxHyphae, maxNodes, resolution } = TIERS[quality];
  return {
    quality,
    maxHyphae,
    maxNodes,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped mycelium descriptor: spread, branch, fusion, glow and
 * integer seed.
 */
export function myceliumSettings(options = {}) {
  const opts = optionsOf(options, 'myceliumSettings');
  return {
    spread: bounded(opts.spread, 0.55, 0, 1, 'myceliumSettings: spread'),
    branch: bounded(opts.branch, 0.5, 0, 1, 'myceliumSettings: branch'),
    fusion: bounded(opts.fusion, 0.45, 0, 1, 'myceliumSettings: fusion'),
    glow: bounded(opts.glow, 0.6, 0, 1, 'myceliumSettings: glow'),
    seed: opts.seed === undefined ? 1 : seedOf(opts.seed, 'myceliumSettings: seed'),
  };
}

/**
 * Seeded hyphal tip field: returns count capped at the tier hypha budget, each
 * tip carrying seeded grid column, row, position, angle, length, thickness,
 * curvature, growth, fusion, glow and phase.
 */
export function hyphalTips(options = {}) {
  const opts = optionsOf(options, 'hyphalTips');
  const tier = resolveMyceliumTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'hyphalTips');
  const time = opts.time === undefined ? 0 : number(opts.time, 'hyphalTips: time');
  const requestedRaw = opts.count === undefined
    ? Math.min(tier.maxHyphae, 48)
    : nonNegative(opts.count, 'hyphalTips: count');
  const requested = Math.floor(requestedRaw);
  const count = Math.min(requested, tier.maxHyphae);
  const capped = requested > tier.maxHyphae;
  const columns = count === 0 ? 0 : Math.ceil(Math.sqrt(count));
  const rows = columns === 0 ? 0 : Math.ceil(count / columns);
  const spacing = 0.5 + 0.5 * cfg.spread;
  const tips = [];
  let lengthSum = 0;
  let thicknessSum = 0;
  let curvatureSum = 0;
  let growthSum = 0;
  let fusionSum = 0;
  let glowSum = 0;
  for (let index = 0; index < count; index += 1) {
    const offset = index * 11;
    const col = index % columns;
    const row = Math.floor(index / columns);
    const x = columns <= 1 ? 0 : (col - (columns - 1) / 2) * spacing;
    const y = rows <= 1 ? 0 : (row - (rows - 1) / 2) * spacing;
    const jitter = (hash01(cfg.seed, offset + 7) - 0.5) * 0.22 * (0.4 + 0.6 * cfg.spread);
    const phase = hash01(cfg.seed, offset + 3) * TAU;
    const sway = (0.25 + 0.5 * hash01(cfg.seed, offset + 5)) * (0.3 + 0.7 * cfg.spread);
    const angle = wrapAngle(phase + time * sway);
    const length = clamp(
      0.35 + 0.55 * (0.45 + 0.55 * cfg.spread) * (0.7 + 0.6 * hash01(cfg.seed, offset)),
      0.25,
      1.05,
    );
    const thickness = clamp(
      0.015 + 0.03 * (0.5 + 0.5 * cfg.spread) * (0.6 + 0.8 * hash01(cfg.seed, offset + 1)),
      0.01,
      0.06,
    );
    const curvature = clamp(
      (hash01(cfg.seed, offset + 2) * 2 - 1) * (0.3 + 0.7 * cfg.branch),
      -1,
      1,
    );
    const wave = 0.5 + 0.5 * Math.sin(phase + time * (0.6 + hash01(cfg.seed, offset + 5)));
    const growth = clamp(wave * (0.45 + 0.55 * cfg.spread), 0, 1);
    const fusion = clamp(
      (0.4 * hash01(cfg.seed, offset + 4) + 0.6 * growth) * (0.35 + 0.65 * cfg.fusion),
      0,
      1,
    );
    const glow = clamp(growth * (0.3 + 0.7 * cfg.glow), 0, 1);
    lengthSum += length;
    thicknessSum += thickness;
    curvatureSum += curvature;
    growthSum += growth;
    fusionSum += fusion;
    glowSum += glow;
    tips.push({
      index,
      col,
      row,
      x: x + jitter,
      y: y - jitter,
      angle,
      length,
      thickness,
      curvature,
      growth,
      fusion,
      glow,
      phase,
    });
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time,
    spread: cfg.spread,
    branch: cfg.branch,
    fusion: cfg.fusion,
    glow: cfg.glow,
    requested,
    count,
    capped,
    maxHyphae: tier.maxHyphae,
    maxNodes: tier.maxNodes,
    resolution: tier.resolution,
    columns,
    rows,
    spacing,
    meanLength: count === 0 ? 0 : lengthSum / count,
    meanThickness: count === 0 ? 0 : thicknessSum / count,
    meanCurvature: count === 0 ? 0 : curvatureSum / count,
    meanGrowth: count === 0 ? 0 : growthSum / count,
    meanFusion: count === 0 ? 0 : fusionSum / count,
    meanGlow: count === 0 ? 0 : glowSum / count,
    tips,
  };
}

/**
 * Seeded branch nodes across the hyphal tip field: each tip yields two branch
 * slots with position, radius, fusion and glow, capped by the tier node budget.
 */
export function branchNodes(options = {}) {
  const opts = optionsOf(options, 'branchNodes');
  const field = hyphalTips(opts);
  const tier = resolveMyceliumTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'branchNodes');
  const nodes = [];
  let radiusSum = 0;
  let fusionSum = 0;
  let glowSum = 0;
  let distanceSum = 0;
  for (const tip of field.tips) {
    for (let slot = 0; slot < 2; slot += 1) {
      if (nodes.length >= tier.maxNodes) break;
      const offset = 6000 + tip.index * 7 + slot * 3;
      const sign = slot === 0 ? 1 : -1;
      const angle = wrapAngle(tip.angle + sign * (0.45 + 0.4 * hash01(cfg.seed, offset)));
      const distance = clamp(
        tip.length * (0.45 + 0.35 * hash01(cfg.seed, offset + 1)),
        0.1,
        1.1,
      );
      const x = tip.x + Math.cos(angle) * distance;
      const y = tip.y + Math.sin(angle) * distance;
      const radius = clamp(
        tip.thickness * (1.4 + 0.8 * hash01(cfg.seed, offset + 2)),
        0.005,
        0.09,
      );
      const wave = 0.5 + 0.5
        * Math.sin(tip.phase * 2 + field.time * (0.7 + hash01(cfg.seed, offset + 5)));
      const pulse = clamp(wave * (0.3 + 0.7 * cfg.branch), 0, 1);
      const fusion = clamp(
        tip.fusion * (0.7 + 0.3 * hash01(cfg.seed, offset + 3)) + 0.1 * slot,
        0,
        1,
      );
      const glow = clamp(tip.glow * (0.65 + 0.35 * hash01(cfg.seed, offset + 4)), 0, 1);
      radiusSum += radius;
      fusionSum += fusion;
      glowSum += glow;
      distanceSum += distance;
      nodes.push({
        index: nodes.length,
        tip: tip.index,
        slot,
        x,
        y,
        angle,
        distance,
        radius,
        pulse,
        fusion,
        glow,
        phase: tip.phase,
      });
    }
    if (nodes.length >= tier.maxNodes) break;
  }
  return {
    tier: tier.quality,
    seed: cfg.seed,
    time: field.time,
    spread: cfg.spread,
    branch: cfg.branch,
    fusion: cfg.fusion,
    glow: cfg.glow,
    requested: field.requested,
    count: field.count,
    capped: field.capped,
    maxHyphae: tier.maxHyphae,
    maxNodes: tier.maxNodes,
    resolution: tier.resolution,
    columns: field.columns,
    rows: field.rows,
    spacing: field.spacing,
    meanLength: field.meanLength,
    meanThickness: field.meanThickness,
    meanCurvature: field.meanCurvature,
    meanGrowth: field.meanGrowth,
    meanFusion: field.meanFusion,
    meanGlow: field.meanGlow,
    meanRadius: nodes.length === 0 ? 0 : radiusSum / nodes.length,
    meanNodeFusion: nodes.length === 0 ? 0 : fusionSum / nodes.length,
    meanNodeGlow: nodes.length === 0 ? 0 : glowSum / nodes.length,
    meanDistance: nodes.length === 0 ? 0 : distanceSum / nodes.length,
    nodes,
  };
}

/**
 * Mycelium colour ramp: interpolates between spore, hypha, moss and glow stops
 * for a value clamped to [0, 1].
 */
export function myceliumRamp(valueInput) {
  const value = clamp(number(valueInput, 'myceliumRamp: value'), 0, 1);
  let index = MYCELIUM.length - 2;
  for (let i = 0; i < MYCELIUM.length - 1; i += 1) {
    if (value <= MYCELIUM[i + 1].at) {
      index = i;
      break;
    }
  }
  const low = MYCELIUM[index];
  const high = MYCELIUM[index + 1];
  const span = high.at - low.at;
  const t = span <= 0 ? 0 : (value - low.at) / span;
  const r = low.r + (high.r - low.r) * t;
  const g = low.g + (high.g - low.g) * t;
  const b = low.b + (high.b - low.b) * t;
  const a = low.a + (high.a - low.a) * t;
  const stage = value <= 0
    ? 'spore'
    : value <= 0.35
      ? 'hypha'
      : value <= 0.7
        ? 'moss'
        : 'glow';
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
 * Mycelium rig: derives the seeded hyphal tips and branch nodes at the current
 * time, holds a static network under reduced motion, freezes while hidden,
 * switches tier and settings, and exposes reset, hyphae, branchNodes, snapshot
 * and snippet.
 */
export function createMyceliumRig(options = {}) {
  const opts = optionsOf(options, 'createMyceliumRig');
  let tier = resolveMyceliumTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = optionsOf(
    opts.settings === undefined ? {} : opts.settings,
    'createMyceliumRig: settings',
  );
  cfg = myceliumSettings(cfg);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createMyceliumRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createMyceliumRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createMyceliumRig: time');
  let updates = 0;

  function hyphae() {
    return hyphalTips({
      tier: tier.quality,
      settings: cfg,
      count: Math.min(tier.maxHyphae, 48),
      time,
    });
  }

  function branchNodesAt(overrides = {}) {
    const extra = optionsOf(overrides, 'createMyceliumRig.branchNodes');
    return branchNodes({
      tier: tier.quality,
      settings: cfg,
      time: extra.time === undefined ? time : extra.time,
      count: extra.count === undefined ? Math.min(tier.maxHyphae, 48) : extra.count,
    });
  }

  function snapshot() {
    const field = hyphae();
    const nodeSet = branchNodesAt();
    return {
      tier: tier.quality,
      maxHyphae: tier.maxHyphae,
      maxNodes: tier.maxNodes,
      resolution: tier.resolution,
      spread: cfg.spread,
      branch: cfg.branch,
      fusion: cfg.fusion,
      glow: cfg.glow,
      seed: cfg.seed,
      time,
      updates,
      hyphae: field.count,
      nodes: nodeSet.nodes.length,
      columns: field.columns,
      rows: field.rows,
      meanLength: field.meanLength,
      meanThickness: field.meanThickness,
      meanCurvature: field.meanCurvature,
      meanGrowth: field.meanGrowth,
      meanFusion: field.meanFusion,
      meanGlow: field.meanGlow,
      meanNodeRadius: nodeSet.meanRadius,
      meanNodeFusion: nodeSet.meanNodeFusion,
      meanNodeGlow: nodeSet.meanNodeGlow,
      meanDistance: nodeSet.meanDistance,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
    };
  }

  function setTier(nextTier) {
    tier = resolveMyceliumTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = myceliumSettings(next);
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createMyceliumRig.update: dt');
    const states = optionsOf(state, 'createMyceliumRig.update');
    if (states.tier !== undefined) {
      tier = resolveMyceliumTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = myceliumSettings(
        optionsOf(states.settings, 'createMyceliumRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createMyceliumRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createMyceliumRig.update: visible');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createMyceliumRig.update: time');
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
    const extra = optionsOf(overrides, 'createMyceliumRig.snippet');
    return myceliumSnippet({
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
    hyphae,
    branchNodes: branchNodesAt,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxHyphae() { return tier.maxHyphae; },
    get maxNodes() { return tier.maxNodes; },
    get resolution() { return tier.resolution; },
    get spread() { return cfg.spread; },
    get branch() { return cfg.branch; },
    get fusion() { return cfg.fusion; },
    get glow() { return cfg.glow; },
    get seed() { return cfg.seed; },
    get time() { return time; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}

export const MYCELIUM_GLSL_SHA256 = '21af015f53b592cd9826c07e64e1c23e68924c796795607c81b96ad57509d603';

export const MYCELIUM_GLSL = String.raw`// Proscenium mycelium helper - MIT License
// Seeded hyphal growth tips, branch nodes and a spore-to-glow colour ramp.
precision highp float;
uniform float uSeed;
uniform float uTime;
uniform float uSpread;
uniform float uBranch;
uniform float uFusion;
uniform float uGlow;
uniform float uReducedMotion;
varying vec2 vUv;
float myceliumHash(float n) {
  return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453123);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  float hyphaCap = max(float(MYCELIUM_MAX_HYPHAE), 1.0);
  float nodeCap = max(float(MYCELIUM_MAX_NODES), 1.0);
  float spreadCfg = clamp(uSpread, 0.0, 1.0);
  float branchCfg = clamp(uBranch, 0.0, 1.0);
  float fusionCfg = clamp(uFusion, 0.0, 1.0);
  float glowCfg = clamp(uGlow, 0.0, 1.0);
  float columns = max(ceil(sqrt(hyphaCap)), 1.0);
  float rows = max(ceil(hyphaCap / columns), 1.0);
  float spacing = 0.5 + 0.5 * spreadCfg;
  vec2 grid = vec2(vUv.x * columns, vUv.y * rows);
  vec2 cell = floor(grid);
  float index = cell.y * columns + cell.x;
  if (index >= hyphaCap) discard;
  float offset = index * 11.0;
  float jitter = (myceliumHash(offset + 7.0) - 0.5) * 0.24 * (0.4 + 0.6 * spreadCfg);
  vec2 center = (cell + 0.5) / vec2(columns, rows);
  vec2 q = (vUv - center) * vec2(columns, rows) * spacing;
  q += vec2(jitter, -jitter) * spacing;
  float phase = myceliumHash(offset + 3.0) * 6.2831853;
  float sway = (0.25 + 0.5 * myceliumHash(offset + 5.0)) * (0.3 + 0.7 * spreadCfg);
  float angle = phase + time * sway;
  float length = clamp(0.35 + 0.55 * (0.45 + 0.55 * spreadCfg) * (0.7 + 0.6 * myceliumHash(offset)), 0.25, 1.05);
  float thickness = clamp(0.015 + 0.03 * (0.5 + 0.5 * spreadCfg) * (0.6 + 0.8 * myceliumHash(offset + 1.0)), 0.01, 0.06);
  float curvature = clamp((myceliumHash(offset + 2.0) * 2.0 - 1.0) * (0.3 + 0.7 * branchCfg), -1.0, 1.0);
  vec2 dir = vec2(cos(angle), sin(angle));
  float along = dot(q, dir);
  float across = dot(q, vec2(-dir.y, dir.x));
  float bend = curvature * along * along * max(length, 0.01);
  float strand = 1.0 - smoothstep(thickness, thickness + 0.02, abs(across + bend));
  float reach = 1.0 - smoothstep(length - 0.12, length, along);
  float tipMask = smoothstep(-0.02, 0.02, along) * reach;
  float wave = 0.5 + 0.5 * sin(phase + time * (0.6 + myceliumHash(offset + 5.0)));
  float growth = clamp(wave * (0.45 + 0.55 * spreadCfg), 0.0, 1.0);
  float fusion = clamp((0.4 * myceliumHash(offset + 4.0) + 0.6 * growth) * (0.35 + 0.65 * fusionCfg), 0.0, 1.0);
  float glow = clamp(growth * (0.3 + 0.7 * glowCfg), 0.0, 1.0);
  float nodeMask = 0.0;
  if (index < floor(nodeCap / 2.0)) {
    float nodeOffset = 6000.0 + index * 7.0;
    float sign = mod(index, 2.0) < 0.5 ? 1.0 : -1.0;
    float nodeAngle = angle + sign * (0.45 + 0.4 * myceliumHash(nodeOffset));
    float distance = clamp(length * (0.45 + 0.35 * myceliumHash(nodeOffset + 1.0)), 0.1, 1.1);
    vec2 nodePos = dir * distance;
    float nodeRadius = clamp(thickness * (1.4 + 0.8 * myceliumHash(nodeOffset + 2.0)), 0.01, 0.09);
    nodeMask = 1.0 - smoothstep(nodeRadius, nodeRadius + 0.015, length(q - nodePos));
  }
  float alpha = clamp(max(strand * tipMask, nodeMask), 0.0, 1.0);
  float ramp = clamp(growth * 0.5 + fusion * 0.5, 0.0, 1.0);
  vec3 spore = vec3(0.93, 0.9, 0.8);
  vec3 hypha = vec3(0.8, 0.84, 0.68);
  vec3 moss = vec3(0.4, 0.62, 0.42);
  vec3 glowColor = vec3(0.13, 0.78, 0.66);
  vec3 color = mix(spore, hypha, smoothstep(0.0, 0.35, ramp));
  color = mix(color, moss, smoothstep(0.35, 0.7, ramp));
  color = mix(color, glowColor, smoothstep(0.7, 1.0, fusion));
  color += glowColor * glow * 0.35;
  float resolution = max(float(MYCELIUM_RESOLUTION), 1.0);
  float grain = myceliumHash(floor(vUv.x * resolution) + floor(vUv.y * resolution) * 5.0) * 0.012;
  if (alpha <= 0.001) discard;
  gl_FragColor = vec4(color + grain, alpha);
}`;

/**
 * Mycelium snippet descriptor: tier defines MYCELIUM_MAX_HYPHAE,
 * MYCELIUM_MAX_NODES and MYCELIUM_RESOLUTION plus the effective settings
 * defines MYCELIUM_SPREAD, MYCELIUM_BRANCH, MYCELIUM_FUSION, MYCELIUM_GLOW and
 * MYCELIUM_SEED, matching uniforms and a pinned MIT shader hash.
 */
export function myceliumSnippet(options = {}) {
  const opts = optionsOf(options, 'myceliumSnippet');
  const tier = resolveMyceliumTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'myceliumSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'myceliumSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'myceliumSnippet: time');
  const uniforms = {
    uSeed: { value: cfg.seed },
    uTime: { value: time },
    uSpread: { value: cfg.spread },
    uBranch: { value: cfg.branch },
    uFusion: { value: cfg.fusion },
    uGlow: { value: cfg.glow },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'mycelium',
    fragment: MYCELIUM_GLSL,
    uniforms,
    defines: {
      MYCELIUM_MAX_HYPHAE: tier.maxHyphae,
      MYCELIUM_MAX_NODES: tier.maxNodes,
      MYCELIUM_RESOLUTION: tier.resolution,
      MYCELIUM_SPREAD: cfg.spread,
      MYCELIUM_BRANCH: cfg.branch,
      MYCELIUM_FUSION: cfg.fusion,
      MYCELIUM_GLOW: cfg.glow,
      MYCELIUM_SEED: cfg.seed,
    },
    tier: tier.quality,
    maxHyphae: tier.maxHyphae,
    maxNodes: tier.maxNodes,
    resolution: tier.resolution,
    spread: cfg.spread,
    branch: cfg.branch,
    fusion: cfg.fusion,
    glow: cfg.glow,
    seed: cfg.seed,
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: MYCELIUM_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('myceliumSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'myceliumSnippet.update');
      if (values.seed !== undefined) {
        uniforms.uSeed.value = seedOf(values.seed, 'myceliumSnippet.update: seed');
      }
      if (values.spread !== undefined) {
        uniforms.uSpread.value = clamp(number(values.spread, 'myceliumSnippet.update: spread'), 0, 1);
      }
      if (values.branch !== undefined) {
        uniforms.uBranch.value = clamp(number(values.branch, 'myceliumSnippet.update: branch'), 0, 1);
      }
      if (values.fusion !== undefined) {
        uniforms.uFusion.value = clamp(number(values.fusion, 'myceliumSnippet.update: fusion'), 0, 1);
      }
      if (values.glow !== undefined) {
        uniforms.uGlow.value = clamp(number(values.glow, 'myceliumSnippet.update: glow'), 0, 1);
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'myceliumSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'myceliumSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}
