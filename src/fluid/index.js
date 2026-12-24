// Opt-in smoke and fluid simulation module: tier grid, iteration, dissipation and
// resolution budgets; validated velocity and density grid descriptors; clamped
// semi-Lagrangian advection and dissipation; an eased plume rig with a reduced-motion
// static plume and tier switching; and a hash-pinned MIT fluid GLSL snippet.
// Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { grid: 128, iterations: 20, dissipation: 0.995, resolutionScale: 1 },
  medium: { grid: 64, iterations: 12, dissipation: 0.98, resolutionScale: 0.75 },
  low: { grid: 32, iterations: 6, dissipation: 0.95, resolutionScale: 0.5 },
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

function gridSize(value, name) {
  if (!Number.isInteger(value) || value < 2) {
    throw TYPE(`${name} must be an integer at least 2`);
  }
  return value;
}

/** Resolve tier budgets for smoke and fluid simulation; unknown tiers fall back to high. */
export function resolveFluidTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { grid, iterations, dissipation, resolutionScale } = TIERS[quality];
  return { quality, grid, iterations, dissipation, resolutionScale, enabled: true };
}

/**
 * Validated fluid grid descriptor: grid size, cell size, dissipation, velocity and density.
 * A missing size or dissipation follows the named tier when one is supplied.
 */
export function fluidGrid(options = {}) {
  const opts = optionsOf(options, 'fluidGrid');
  const tier = opts.tier === undefined ? 'high' : opts.tier;
  const defaults = resolveFluidTier(tier);
  const size = opts.size === undefined ? defaults.grid : gridSize(opts.size, 'fluidGrid: size');
  const cellSize = opts.cellSize === undefined ? 1 : positive(opts.cellSize, 'fluidGrid: cellSize');
  const dissipation = opts.dissipation === undefined
    ? defaults.dissipation
    : unit(opts.dissipation, 'fluidGrid: dissipation');
  const velocity = opts.velocity === undefined
    ? [0, 0, 0]
    : vector3(opts.velocity, 'fluidGrid: velocity');
  const density = opts.density === undefined ? 0 : nonNegative(opts.density, 'fluidGrid: density');
  return { size, cellSize, dissipation, velocity, density, cells: size * size };
}

/**
 * Semi-Lagrangian advection and dissipation step: sample the density field at the
 * backtraced position `position - velocity * dt` (dt clamped at 0.05 s), then decay it
 * by the dissipation factor.
 */
export function advect(sample, position, velocity, dt, dissipation = 0.98) {
  if (typeof sample !== 'function') {
    throw TYPE('advect: sample must be a function');
  }
  const at = vector3(position, 'advect: position');
  const field = vector3(velocity, 'advect: velocity');
  const step = Math.min(nonNegative(dt, 'advect: dt'), 0.05);
  const decay = unit(dissipation, 'advect: dissipation');
  const back = [
    at[0] - field[0] * step,
    at[1] - field[1] * step,
    at[2] - field[2] * step,
  ];
  const sampled = sample(back[0], back[1], back[2]);
  const density = nonNegative(sampled, 'advect: sample result');
  return density * decay;
}

export const FLUID_GLSL_SHA256 = 'e7fabdc595ded6ea69d8f1b55ffbbc68802ea75dae86e46b5ac523142e140d89';

export const FLUID_GLSL = String.raw`// Proscenium fluid helper - MIT License
// Semi-Lagrangian density advection with clamped grid coordinates and dissipation.
precision highp float;
uniform sampler2D tDensity;
uniform sampler2D tVelocity;
uniform vec3 uWind;
uniform float uDensity;
uniform float uIntensity;
uniform float uDissipation;
varying vec2 vUv;
void main() {
  vec2 texel = 1.0 / vec2(float(GRID_SIZE), float(GRID_SIZE));
  vec2 advected = vUv - uWind.xy * uDissipation * texel;
  vec2 coord = clamp(advected, texel * 0.5, 1.0 - texel * 0.5);
  float density = texture2D(tDensity, coord).r;
  float plume = clamp(density * uDensity * uIntensity, 0.0, 1.0);
  gl_FragColor = vec4(vec3(plume), plume * uDissipation);
}`;

/**
 * Fluid snippet descriptor: tier defines GRID_SIZE and JACOBI_ITERATIONS, density,
 * intensity, wind and dissipation uniforms, and a pinned MIT shader hash. No three import.
 */
export function fluidSnippet(options = {}) {
  const opts = optionsOf(options, 'fluidSnippet');
  const settings = resolveFluidTier(opts.tier ?? 'high');
  const density = opts.density === undefined
    ? 1
    : nonNegative(opts.density, 'fluidSnippet: density');
  const intensity = opts.intensity === undefined
    ? 0.5
    : unit(opts.intensity, 'fluidSnippet: intensity');
  const wind = opts.wind === undefined
    ? [0, 1, 0]
    : vector3(opts.wind, 'fluidSnippet: wind');
  const dissipation = opts.dissipation === undefined
    ? settings.dissipation
    : unit(opts.dissipation, 'fluidSnippet: dissipation');
  const uniforms = {
    tDensity: { value: null },
    tVelocity: { value: null },
    uWind: { value: wind },
    uDensity: { value: density },
    uIntensity: { value: intensity },
    uDissipation: { value: dissipation },
  };
  return {
    name: 'fluid',
    fragment: FLUID_GLSL,
    uniforms,
    defines: { GRID_SIZE: settings.grid, JACOBI_ITERATIONS: settings.iterations },
    grid: settings.grid,
    iterations: settings.iterations,
    resolutionScale: settings.resolutionScale,
    density,
    intensity,
    wind,
    dissipation,
    license: 'MIT',
    sha256: FLUID_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('fluidSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'fluidSnippet.update');
      if (values.density !== undefined) {
        uniforms.uDensity.value = nonNegative(values.density, 'fluidSnippet.update: density');
      }
      if (values.intensity !== undefined) {
        uniforms.uIntensity.value = unit(values.intensity, 'fluidSnippet.update: intensity');
      }
      if (values.wind !== undefined) {
        uniforms.uWind.value = vector3(values.wind, 'fluidSnippet.update: wind');
      }
      if (values.dissipation !== undefined) {
        uniforms.uDissipation.value = unit(values.dissipation, 'fluidSnippet.update: dissipation');
      }
    },
  };
}

/**
 * Fluid rig: eased plume intensity toward a target, fixed static intensity under reduced
 * motion, tier switching, wind state, and tier-aware advection and snippet helpers.
 */
export function createFluidRig(options = {}) {
  const opts = optionsOf(options, 'createFluidRig');
  let settings = resolveFluidTier(opts.tier ?? 'high');
  const initial = opts.intensity === undefined
    ? 0.5
    : unit(opts.intensity, 'createFluidRig: intensity');
  const staticIntensity = opts.staticIntensity === undefined || opts.staticIntensity === null
    ? initial
    : unit(opts.staticIntensity, 'createFluidRig: staticIntensity');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createFluidRig: speed');
  let wind = opts.wind === undefined ? [0, 1, 0] : vector3(opts.wind, 'createFluidRig: wind');
  let intensity = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveFluidTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createFluidRig.setTarget: intensity');
    return target;
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createFluidRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createFluidRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.wind !== undefined) {
      wind = vector3(state.wind, 'createFluidRig.update: wind');
    }
    if (state.reducedMotion) {
      intensity = staticIntensity;
      return intensity;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    intensity += (target - intensity) * alpha;
    return intensity;
  }

  function advectAt(sample, position, dt, velocity) {
    const field = velocity === undefined
      ? wind
      : vector3(velocity, 'createFluidRig.advect: velocity');
    return advect(sample, position, field, dt, settings.dissipation);
  }

  function snippet(snippetOptions = {}) {
    const extra = optionsOf(snippetOptions, 'createFluidRig.snippet');
    return fluidSnippet({
      tier: settings.quality,
      intensity,
      wind,
      dissipation: settings.dissipation,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    advect: advectAt,
    snippet,
    get intensity() { return intensity; },
    get target() { return target; },
    get staticIntensity() { return staticIntensity; },
    get speed() { return speed; },
    get wind() { return [...wind]; },
    get tier() { return settings.quality; },
    get grid() { return settings.grid; },
    get iterations() { return settings.iterations; },
    get dissipation() { return settings.dissipation; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}
