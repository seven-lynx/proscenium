// Opt-in reaction-diffusion and cellular pattern module: tier grid, iteration
// and resolution budgets; validated and clamped feed, kill, diffusion, dt and
// threshold descriptors; a tier-aware ping-pong grid descriptor; deterministic
// seeded A/B fields; a Gray-Scott step with a 9-point Laplacian; thresholded
// cellular masks; a rig with a reduced-motion frozen pattern, tier switching
// and reset; and a hash-pinned MIT reaction GLSL snippet.
// Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { grid: 128, iterations: 16, resolutionScale: 1 },
  medium: { grid: 64, iterations: 10, resolutionScale: 0.75 },
  low: { grid: 32, iterations: 4, resolutionScale: 0.5 },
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
  if (!finite(value) || value < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
  }
  return value;
}

function positive(value, name) {
  if (!finite(value) || value <= 0) {
    throw TYPE(`${name} must be a finite number above 0`);
  }
  return value;
}

function unit(value, name) {
  return clamp01(number(value, name));
}

function range(value, min, max, name) {
  return Math.min(max, Math.max(min, number(value, name)));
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

function gridSize(value, name) {
  if (!Number.isInteger(value) || value < 2) {
    throw TYPE(`${name} must be an integer at least 2`);
  }
  return value;
}

function iterationCount(value, name) {
  if (!Number.isInteger(value) || value < 1) {
    throw TYPE(`${name} must be an integer at least 1`);
  }
  return value;
}

function vector2(value, name) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a two-number array`);
  }
  return value.map((entry, index) => positive(entry, `${name}[${index}]`));
}

/** Resolve tier budgets for reaction-diffusion; unknown tiers fall back to high. */
export function resolveReactionTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { grid, iterations, resolutionScale } = TIERS[quality];
  return { quality, grid, iterations, resolutionScale, enabled: true };
}

/**
 * Validated reaction descriptor: feed and kill rates, diffusion weights, time
 * step and cellular mask threshold. Numeric fields clamp to safe ranges;
 * non-finite or non-number values throw.
 */
export function reactionSettings(options = {}) {
  const opts = optionsOf(options, 'reactionSettings');
  const feed = opts.feed === undefined ? 0.055 : range(opts.feed, 0, 0.1, 'reactionSettings: feed');
  const kill = opts.kill === undefined ? 0.062 : range(opts.kill, 0, 0.1, 'reactionSettings: kill');
  const diffusionA = opts.diffusionA === undefined ? 1 : range(opts.diffusionA, 0, 2, 'reactionSettings: diffusionA');
  const diffusionB = opts.diffusionB === undefined ? 0.5 : range(opts.diffusionB, 0, 1, 'reactionSettings: diffusionB');
  const dt = opts.dt === undefined ? 1 : range(opts.dt, 0.01, 2, 'reactionSettings: dt');
  const threshold = opts.threshold === undefined ? 0.3 : range(opts.threshold, 0, 1, 'reactionSettings: threshold');
  return { feed, kill, diffusionA, diffusionB, dt, threshold };
}

/**
 * Tier-aware ping-pong grid descriptor: side length, cell count, iteration
 * cap, resolution scale, deterministic seed and the validated reaction
 * settings. A missing size or iteration count follows the named tier.
 */
export function reactionGrid(options = {}) {
  const opts = optionsOf(options, 'reactionGrid');
  const tier = opts.tier === undefined ? 'high' : opts.tier;
  const defaults = resolveReactionTier(tier);
  const size = opts.size === undefined ? defaults.grid : gridSize(opts.size, 'reactionGrid: size');
  const iterations = opts.iterations === undefined
    ? defaults.iterations
    : iterationCount(opts.iterations, 'reactionGrid: iterations');
  const seed = opts.seed === undefined ? 1 : nonNegative(opts.seed, 'reactionGrid: seed');
  const cfg = reactionSettings(opts);
  return {
    size,
    cells: size * size,
    iterations,
    resolutionScale: defaults.resolutionScale,
    seed,
    ...cfg,
  };
}

function hashAt(x, y, seed) {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * Deterministic seeded initial fields: A is 1 everywhere and B is 1 inside a
 * central seeded pool, 0 elsewhere. The same seed always yields the same
 * ping-pong input.
 */
export function seedReaction(options = {}) {
  const grid = reactionGrid(options);
  const { size, cells, seed } = grid;
  const a = new Array(cells).fill(1);
  const b = new Array(cells).fill(0);
  const radius = Math.max(1, Math.floor(size / 4));
  const center = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x - center;
      const dy = y - center;
      if (dx * dx + dy * dy <= radius * radius && hashAt(x, y, seed) > 0.2) {
        b[y * size + x] = 1;
      }
    }
  }
  return { size, cells, seed, a, b };
}

function stateOf(value, name) {
  const state = optionsOf(value, name);
  const size = gridSize(state.size, `${name}: size`);
  const cells = size * size;
  if (!Array.isArray(state.a) || !Array.isArray(state.b)) {
    throw TYPE(`${name}: a and b must be arrays`);
  }
  if (state.a.length !== cells || state.b.length !== cells) {
    throw TYPE(`${name}: a and b must have size*size entries`);
  }
  const a = state.a.map((entry, index) => nonNegative(entry, `${name}: a[${index}]`));
  const b = state.b.map((entry, index) => nonNegative(entry, `${name}: b[${index}]`));
  return { size, cells, a, b };
}

/**
 * One Gray-Scott ping-pong step: a 9-point weighted Laplacian with clamped
 * borders, feed and kill rates and clamped next A/B fields. Returns a fresh
 * pair of arrays; the input state is never mutated.
 */
export function stepReaction(state, options = {}) {
  const current = stateOf(state, 'stepReaction');
  const cfg = reactionSettings(optionsOf(options, 'stepReaction'));
  const { size, cells } = current;
  const { feed, kill, diffusionA, diffusionB, dt } = cfg;
  const nextA = new Array(cells);
  const nextB = new Array(cells);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * size + x;
      const a = current.a[index];
      const b = current.b[index];
      let lapA = -a;
      let lapB = -b;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const weight = dx === 0 || dy === 0 ? 0.2 : 0.05;
          const nx = Math.min(size - 1, Math.max(0, x + dx));
          const ny = Math.min(size - 1, Math.max(0, y + dy));
          const neighbor = ny * size + nx;
          lapA += weight * current.a[neighbor];
          lapB += weight * current.b[neighbor];
        }
      }
      const reaction = a * b * b;
      nextA[index] = clamp01(a + dt * (diffusionA * lapA - reaction + feed * (1 - a)));
      nextB[index] = clamp01(b + dt * (diffusionB * lapB + reaction - (kill + feed) * b));
    }
  }
  return { size, cells, a: nextA, b: nextB };
}

/**
 * Cellular pattern mask: threshold B into 0/1 cells and report the active
 * count and fraction for a static reduced-motion or poster pattern.
 */
export function patternMask(state, threshold = 0.3) {
  const current = stateOf(state, 'patternMask');
  const limit = range(threshold, 0, 1, 'patternMask: threshold');
  const mask = current.b.map((entry) => (entry >= limit ? 1 : 0));
  const active = mask.reduce((sum, cell) => sum + cell, 0);
  return {
    size: current.size,
    cells: current.cells,
    threshold: limit,
    active,
    coverage: current.cells > 0 ? active / current.cells : 0,
    mask,
  };
}

export const REACTION_GLSL_SHA256 = 'aba974c8f4244a870489e9c085c4064c7a0c1c6e937801fd4d1c90fd46a1337c';

export const REACTION_GLSL = String.raw`// Proscenium reaction helper - MIT License
// Ping-pong Gray-Scott reaction-diffusion step with a 9-point Laplacian and cellular mask.
precision highp float;
uniform sampler2D tStateA;
uniform sampler2D tStateB;
uniform vec2 uTexel;
uniform float uFeed;
uniform float uKill;
uniform float uDiffusionA;
uniform float uDiffusionB;
uniform float uDt;
uniform float uThreshold;
varying vec2 vUv;
float laplacian(sampler2D state, vec2 uv, vec2 texel) {
  float sum = -texture2D(state, uv).r;
  sum += 0.2 * texture2D(state, clamp(uv + vec2(texel.x, 0.0), 0.0, 1.0)).r;
  sum += 0.2 * texture2D(state, clamp(uv - vec2(texel.x, 0.0), 0.0, 1.0)).r;
  sum += 0.2 * texture2D(state, clamp(uv + vec2(0.0, texel.y), 0.0, 1.0)).r;
  sum += 0.2 * texture2D(state, clamp(uv - vec2(0.0, texel.y), 0.0, 1.0)).r;
  sum += 0.05 * texture2D(state, clamp(uv + texel, 0.0, 1.0)).r;
  sum += 0.05 * texture2D(state, clamp(uv - texel, 0.0, 1.0)).r;
  sum += 0.05 * texture2D(state, clamp(uv + vec2(texel.x, -texel.y), 0.0, 1.0)).r;
  sum += 0.05 * texture2D(state, clamp(uv + vec2(-texel.x, texel.y), 0.0, 1.0)).r;
  return sum;
}
void main() {
  vec2 texel = uTexel / vec2(float(GRID_SIZE), float(GRID_SIZE));
  float a = texture2D(tStateA, vUv).r;
  float b = texture2D(tStateB, vUv).r;
  float lapA = laplacian(tStateA, vUv, texel);
  float lapB = laplacian(tStateB, vUv, texel);
  float reaction = a * b * b;
  float nextA = a + uDt * (uDiffusionA * lapA - reaction + uFeed * (1.0 - a));
  float nextB = b + uDt * (uDiffusionB * lapB + reaction - (uKill + uFeed) * b);
  float cell = step(uThreshold, nextB);
  gl_FragColor = vec4(clamp(nextA, 0.0, 1.0), clamp(nextB, 0.0, 1.0), cell, 1.0);
}`;

/**
 * Reaction snippet descriptor: tier defines GRID_SIZE and REACTION_ITERATIONS,
 * uniforms for the ping-pong state textures, texel size, feed, kill, diffusion,
 * dt and threshold, and a pinned MIT shader hash. No three import.
 */
export function reactionSnippet(options = {}) {
  const opts = optionsOf(options, 'reactionSnippet');
  const budget = resolveReactionTier(opts.tier === undefined ? 'high' : opts.tier);
  const texel = opts.texel === undefined
    ? [1, 1]
    : vector2(opts.texel, 'reactionSnippet: texel');
  const config = reactionSettings({
    feed: opts.feed,
    kill: opts.kill,
    diffusionA: opts.diffusionA,
    diffusionB: opts.diffusionB,
    dt: opts.dt,
    threshold: opts.threshold,
  });
  const uniforms = {
    tStateA: { value: null },
    tStateB: { value: null },
    uTexel: { value: [...texel] },
    uFeed: { value: config.feed },
    uKill: { value: config.kill },
    uDiffusionA: { value: config.diffusionA },
    uDiffusionB: { value: config.diffusionB },
    uDt: { value: config.dt },
    uThreshold: { value: config.threshold },
  };
  return {
    name: 'reaction',
    fragment: REACTION_GLSL,
    uniforms,
    defines: { GRID_SIZE: budget.grid, REACTION_ITERATIONS: budget.iterations },
    grid: budget.grid,
    iterations: budget.iterations,
    resolutionScale: budget.resolutionScale,
    feed: config.feed,
    kill: config.kill,
    diffusionA: config.diffusionA,
    diffusionB: config.diffusionB,
    dt: config.dt,
    threshold: config.threshold,
    texel,
    license: 'MIT',
    sha256: REACTION_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('reactionSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'reactionSnippet.update');
      if (values.feed !== undefined) {
        uniforms.uFeed.value = range(values.feed, 0, 0.1, 'reactionSnippet.update: feed');
      }
      if (values.kill !== undefined) {
        uniforms.uKill.value = range(values.kill, 0, 0.1, 'reactionSnippet.update: kill');
      }
      if (values.diffusionA !== undefined) {
        uniforms.uDiffusionA.value = range(values.diffusionA, 0, 2, 'reactionSnippet.update: diffusionA');
      }
      if (values.diffusionB !== undefined) {
        uniforms.uDiffusionB.value = range(values.diffusionB, 0, 1, 'reactionSnippet.update: diffusionB');
      }
      if (values.dt !== undefined) {
        uniforms.uDt.value = range(values.dt, 0.01, 2, 'reactionSnippet.update: dt');
      }
      if (values.threshold !== undefined) {
        uniforms.uThreshold.value = unit(values.threshold, 'reactionSnippet.update: threshold');
      }
      if (values.texel !== undefined) {
        uniforms.uTexel.value = vector2(values.texel, 'reactionSnippet.update: texel');
      }
    },
  };
}

function cloneState(state) {
  return { size: state.size, cells: state.cells, a: [...state.a], b: [...state.b] };
}

/**
 * Reaction rig: seeded ping-pong A/B fields, manually stepped frames capped by
 * the tier iteration budget, timed updates with a step accumulator, a frozen
 * static pattern under reduced motion, tier and settings switching, reseeding
 * and reset. Callers own GL state; the rig holds plain arrays only.
 */
export function createReactionRig(options = {}) {
  const opts = optionsOf(options, 'createReactionRig');
  let tier = resolveReactionTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = reactionSettings(opts);
  let seed = opts.seed === undefined ? 1 : nonNegative(opts.seed, 'createReactionRig: seed');
  const sizeOverride = opts.size;
  const iterationOverride = opts.iterations;
  const speed = opts.speed === undefined ? 8 : positive(opts.speed, 'createReactionRig: speed');
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createReactionRig: reducedMotion');
  let steps = 0;
  let time = 0;
  let accumulator = 0;
  let descriptor;
  let state;
  let staticState;

  function build() {
    const input = { tier: tier.quality, seed, ...cfg };
    if (sizeOverride !== undefined) input.size = sizeOverride;
    if (iterationOverride !== undefined) input.iterations = iterationOverride;
    return reactionGrid(input);
  }

  function reseed() {
    descriptor = build();
    state = seedReaction(descriptor);
    staticState = cloneState(state);
    steps = 0;
    time = 0;
    accumulator = 0;
  }

  reseed();

  function setTier(nextTier) {
    tier = resolveReactionTier(nextTier);
    reseed();
    return { ...tier };
  }

  function setSettings(next) {
    cfg = reactionSettings({ ...cfg, ...optionsOf(next, 'createReactionRig.setSettings') });
    descriptor = build();
    return { ...cfg };
  }

  function setSeed(nextSeed) {
    seed = nonNegative(nextSeed, 'createReactionRig.setSeed: seed');
    reseed();
    return seed;
  }

  function setReducedMotion(next) {
    reducedMotion = booleanOf(next, 'createReactionRig.setReducedMotion: reducedMotion');
    return reducedMotion;
  }

  function currentState() {
    return reducedMotion ? staticState : state;
  }

  function pattern() {
    return patternMask(currentState(), cfg.threshold);
  }

  function staticPattern() {
    return patternMask(staticState, cfg.threshold);
  }

  function snapshot() {
    const mask = pattern();
    return {
      tier: tier.quality,
      size: descriptor.size,
      cells: descriptor.cells,
      iterations: descriptor.iterations,
      resolutionScale: descriptor.resolutionScale,
      seed,
      feed: cfg.feed,
      kill: cfg.kill,
      diffusionA: cfg.diffusionA,
      diffusionB: cfg.diffusionB,
      dt: cfg.dt,
      threshold: cfg.threshold,
      speed,
      steps,
      time,
      reducedMotion,
      active: mask.active,
      coverage: mask.coverage,
      enabled: tier.enabled,
    };
  }

  function step(count = 1) {
    const requested = iterationCount(count, 'createReactionRig.step: count');
    const run = Math.min(requested, descriptor.iterations);
    if (!reducedMotion) {
      for (let index = 0; index < run; index += 1) {
        state = stepReaction(state, cfg);
      }
      steps += run;
      time += run * cfg.dt;
    }
    return snapshot();
  }

  function update(dt, next = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createReactionRig.update: dt must be a finite number at least 0');
    }
    const values = optionsOf(next, 'createReactionRig.update');
    if (values.tier !== undefined) setTier(values.tier);
    if (values.seed !== undefined) setSeed(values.seed);
    const patch = {};
    if (values.settings !== undefined) {
      Object.assign(patch, optionsOf(values.settings, 'createReactionRig.update: settings'));
    }
    for (const key of ['feed', 'kill', 'diffusionA', 'diffusionB', 'dt', 'threshold']) {
      if (values[key] !== undefined) patch[key] = values[key];
    }
    if (Object.keys(patch).length > 0) setSettings(patch);
    if (values.reducedMotion !== undefined) {
      reducedMotion = booleanOf(values.reducedMotion, 'createReactionRig.update: reducedMotion');
    }
    if (reducedMotion) return snapshot();
    accumulator += Math.min(dt, 0.05) * speed;
    let advanced = 0;
    while (accumulator >= 1 && advanced < descriptor.iterations) {
      state = stepReaction(state, cfg);
      accumulator -= 1;
      advanced += 1;
      steps += 1;
      time += cfg.dt;
    }
    return snapshot();
  }

  function reset() {
    reseed();
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createReactionRig.snippet');
    return reactionSnippet({
      tier: tier.quality,
      ...cfg,
      ...extra,
    });
  }

  return {
    setTier,
    setSettings,
    setSeed,
    setReducedMotion,
    step,
    update,
    reset,
    pattern,
    staticPattern,
    snippet,
    snapshot,
    state: snapshot,
    get tier() { return tier.quality; },
    get grid() { return descriptor.size; },
    get size() { return descriptor.size; },
    get cells() { return descriptor.cells; },
    get iterations() { return descriptor.iterations; },
    get resolutionScale() { return descriptor.resolutionScale; },
    get seed() { return seed; },
    get feed() { return cfg.feed; },
    get kill() { return cfg.kill; },
    get diffusionA() { return cfg.diffusionA; },
    get diffusionB() { return cfg.diffusionB; },
    get dt() { return cfg.dt; },
    get threshold() { return cfg.threshold; },
    get speed() { return speed; },
    get steps() { return steps; },
    get time() { return time; },
    get reducedMotion() { return reducedMotion; },
    get enabled() { return tier.enabled; },
  };
}
