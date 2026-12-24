import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  FLUID_GLSL,
  FLUID_GLSL_SHA256,
  advect,
  createFluidRig,
  fluidGrid,
  fluidSnippet,
  resolveFluidTier,
} from '../src/fluid/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveFluidTier maps tiers to stable grid, iteration and dissipation budgets', () => {
  assert.deepEqual(resolveFluidTier(), {
    quality: 'high',
    grid: 128,
    iterations: 20,
    dissipation: 0.995,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveFluidTier('medium'), {
    quality: 'medium',
    grid: 64,
    iterations: 12,
    dissipation: 0.98,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveFluidTier('low'), {
    quality: 'low',
    grid: 32,
    iterations: 6,
    dissipation: 0.95,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(resolveFluidTier({ tier: 'medium' }).grid, 64);
  assert.equal(resolveFluidTier({ quality: 'low' }).iterations, 6);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveFluidTier(tier).quality, 'low');
  }
  assert.equal(resolveFluidTier('unknown').quality, 'high');
  assert.notEqual(resolveFluidTier('high'), resolveFluidTier('high'));
});

test('fluidGrid validates the velocity and density grid descriptor', () => {
  assert.deepEqual(fluidGrid(), {
    size: 128,
    cellSize: 1,
    dissipation: 0.995,
    velocity: [0, 0, 0],
    density: 0,
    cells: 16384,
  });
  assert.deepEqual(fluidGrid({ tier: 'medium' }), {
    size: 64,
    cellSize: 1,
    dissipation: 0.98,
    velocity: [0, 0, 0],
    density: 0,
    cells: 4096,
  });
  assert.deepEqual(fluidGrid({
    tier: 'low',
    size: 8,
    cellSize: 0.5,
    dissipation: 0.9,
    velocity: [1, 2, 3],
    density: 2.5,
  }), {
    size: 8,
    cellSize: 0.5,
    dissipation: 0.9,
    velocity: [1, 2, 3],
    density: 2.5,
    cells: 64,
  });
  assert.equal(fluidGrid({ dissipation: 5 }).dissipation, 1);

  assert.throws(() => fluidGrid(null), TypeError);
  assert.throws(() => fluidGrid([]), TypeError);
  assert.throws(() => fluidGrid({ size: 0 }), TypeError);
  assert.throws(() => fluidGrid({ size: 1 }), TypeError);
  assert.throws(() => fluidGrid({ size: 4.5 }), TypeError);
  assert.throws(() => fluidGrid({ size: '8' }), TypeError);
  assert.throws(() => fluidGrid({ cellSize: 0 }), TypeError);
  assert.throws(() => fluidGrid({ cellSize: -1 }), TypeError);
  assert.throws(() => fluidGrid({ cellSize: '1' }), TypeError);
  assert.throws(() => fluidGrid({ dissipation: -0.1 }), TypeError);
  assert.throws(() => fluidGrid({ dissipation: '0.9' }), TypeError);
  assert.throws(() => fluidGrid({ dissipation: Number.NaN }), TypeError);
  assert.throws(() => fluidGrid({ velocity: [1, 2] }), TypeError);
  assert.throws(() => fluidGrid({ velocity: ['1', 2, 3] }), TypeError);
  assert.throws(() => fluidGrid({ velocity: [1, 2, Number.NaN] }), TypeError);
  assert.throws(() => fluidGrid({ density: -1 }), TypeError);
  assert.throws(() => fluidGrid({ density: '1' }), TypeError);
});

test('advect backtraces the sample and applies clamped dt and dissipation', () => {
  const field = (x, y, z) => x + y + z;
  close(advect(field, [1, 2, 3], [1, 0, 0], 0.02, 1), 5.98);
  close(advect(field, [1, 2, 3], [1, 0, 0], 0.05, 1), 5.95);
  close(advect(field, [1, 2, 3], [1, 0, 0], 1, 1), 5.95);
  close(advect(field, [1, 2, 3], [1, 0, 0], 0.05, 0.5), 2.975);
  close(advect(field, [1, 2, 3], [-2, 0, 0], 0.05, 1), 6.1);
  close(advect(field, [0, 0, 0], [0, 0, 0], 0, 1), 0);
  assert.equal(advect(() => 4, [0, 0, 0], [0, 0, 0], 0, 5), 4);

  let seen = null;
  const capture = (...args) => {
    seen = args;
    return 1;
  };
  assert.equal(advect(capture, [1, 2, 3], [2, 0, 0], 0.05, 1), 1);
  close(seen[0], 0.9);
  assert.equal(seen[1], 2);
  assert.equal(seen[2], 3);

  assert.throws(() => advect(null, [0, 0, 0], [0, 0, 0], 0), TypeError);
  assert.throws(() => advect('field', [0, 0, 0], [0, 0, 0], 0), TypeError);
  assert.throws(() => advect(field, [0, 0], [0, 0, 0], 0), TypeError);
  assert.throws(() => advect(field, [0, 0, '1'], [0, 0, 0], 0), TypeError);
  assert.throws(() => advect(field, [0, 0, 0], [0, 0], 0), TypeError);
  assert.throws(() => advect(field, [0, 0, 0], [0, 0, Number.NaN], 0), TypeError);
  assert.throws(() => advect(field, [0, 0, 0], [0, 0, 0], -0.01), TypeError);
  assert.throws(() => advect(field, [0, 0, 0], [0, 0, 0], Number.NaN), TypeError);
  assert.throws(() => advect(field, [0, 0, 0], [0, 0, 0], '0.016'), TypeError);
  assert.throws(() => advect(field, [0, 0, 0], [0, 0, 0], 0, -0.1), TypeError);
  assert.throws(() => advect(field, [0, 0, 0], [0, 0, 0], 0, '0.9'), TypeError);
  assert.throws(() => advect(() => -1, [0, 0, 0], [0, 0, 0], 0), TypeError);
  assert.throws(() => advect(() => '1', [0, 0, 0], [0, 0, 0], 0), TypeError);
  assert.throws(() => advect(() => Number.NaN, [0, 0, 0], [0, 0, 0], 0), TypeError);
});

test('createFluidRig eases intensity toward a target and caps large deltas', () => {
  const rig = createFluidRig({ intensity: 0.2, speed: 4 });
  assert.equal(rig.intensity, 0.2);
  assert.equal(rig.target, 0.2);
  assert.equal(rig.staticIntensity, 0.2);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.grid, 128);
  assert.equal(rig.iterations, 20);
  assert.equal(rig.dissipation, 0.995);
  assert.equal(rig.resolutionScale, 1);
  assert.equal(rig.enabled, true);
  assert.equal(rig.speed, 4);
  assert.deepEqual(rig.wind, [0, 1, 0]);
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0.2 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.intensity, second);
  assert.equal(rig.update(0), second);

  const capped = createFluidRig({ intensity: 0.2, speed: 4 });
  capped.setTarget(1);
  const big = capped.update(10);
  const small = createFluidRig({ intensity: 0.2, speed: 4 });
  small.setTarget(1);
  close(big, small.update(0.05));

  assert.equal(createFluidRig({ intensity: 2 }).intensity, 1);
  assert.equal(createFluidRig().intensity, 0.5);

  assert.throws(() => createFluidRig(null), TypeError);
  assert.throws(() => createFluidRig([]), TypeError);
  assert.throws(() => createFluidRig({ intensity: -1 }), TypeError);
  assert.throws(() => createFluidRig({ intensity: '0.5' }), TypeError);
  assert.throws(() => createFluidRig({ intensity: Number.NaN }), TypeError);
  assert.throws(() => createFluidRig({ staticIntensity: -1 }), TypeError);
  assert.throws(() => createFluidRig({ staticIntensity: '0.5' }), TypeError);
  assert.throws(() => createFluidRig({ speed: 0 }), TypeError);
  assert.throws(() => createFluidRig({ speed: -1 }), TypeError);
  assert.throws(() => createFluidRig({ speed: '4' }), TypeError);
  assert.throws(() => createFluidRig({ wind: [1, 2] }), TypeError);
  assert.throws(() => createFluidRig({ wind: [0, '1', 0] }), TypeError);
  assert.throws(() => rig.setTarget(-1), TypeError);
  assert.throws(() => rig.setTarget('1'), TypeError);
  assert.throws(() => rig.setTarget(Number.NaN), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update('0.016'), TypeError);
  assert.throws(() => rig.update(0, null, null), TypeError);
  assert.throws(() => rig.update(0, null, []), TypeError);
  assert.throws(() => rig.update(0, null, { wind: [1, 2] }), TypeError);
});

test('createFluidRig holds the static plume under reduced motion and switches tiers', () => {
  const rig = createFluidRig({ intensity: 0.2, staticIntensity: 0.75, speed: 4 });
  rig.setTarget(1);
  assert.equal(rig.update(0.016, null, { reducedMotion: true }), 0.75);
  assert.equal(rig.intensity, 0.75);
  const resumed = rig.update(0.016);
  assert.ok(resumed > 0.75 && resumed < 1);

  const tiers = createFluidRig({ dissipation: 0.4 });
  assert.deepEqual(tiers.setTier('low'), {
    quality: 'low',
    grid: 32,
    iterations: 6,
    dissipation: 0.95,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(tiers.tier, 'low');
  assert.equal(tiers.grid, 32);
  assert.equal(tiers.iterations, 6);
  assert.equal(tiers.dissipation, 0.95);
  assert.equal(tiers.resolutionScale, 0.5);
  tiers.update(0.016, null, { tier: 'medium' });
  assert.equal(tiers.tier, 'medium');
  assert.equal(tiers.grid, 64);
  assert.equal(tiers.iterations, 12);
  assert.equal(tiers.dissipation, 0.98);
  assert.equal(createFluidRig().setTier('paused').quality, 'low');

  tiers.update(0.016, null, { wind: [1, 2, 3] });
  assert.deepEqual(tiers.wind, [1, 2, 3]);
  const wind = tiers.wind;
  wind[0] = 99;
  assert.deepEqual(tiers.wind, [1, 2, 3]);
});

test('createFluidRig wires advection and snippet helpers to its state', () => {
  const rig = createFluidRig({ intensity: 0.8, wind: [1, 0, 0], tier: 'high' });
  const field = (x, y, z) => x + y + z;
  close(rig.advect(field, [1, 2, 3], 0.05), 5.95 * 0.995);
  close(rig.advect(field, [1, 2, 3], 0.05, [0, 2, 0]), 5.9 * 0.995);
  assert.throws(() => rig.advect(field, [1, 2, 3], 0.05, [1, 2]), TypeError);
  assert.throws(() => rig.advect(null, [1, 2, 3], 0.05), TypeError);

  const medium = createFluidRig({ intensity: 0.8, wind: [0, 2, 0], tier: 'medium' });
  const snippet = medium.snippet({ density: 3 });
  assert.equal(snippet.name, 'fluid');
  assert.equal(snippet.intensity, 0.8);
  assert.equal(snippet.uniforms.uIntensity.value, 0.8);
  assert.equal(snippet.uniforms.uWind.value[0], 0);
  assert.equal(snippet.uniforms.uWind.value[1], 2);
  assert.equal(snippet.uniforms.uWind.value[2], 0);
  assert.equal(snippet.uniforms.uDensity.value, 3);
  assert.equal(snippet.uniforms.uDissipation.value, 0.98);
  assert.deepEqual(snippet.defines, { GRID_SIZE: 64, JACOBI_ITERATIONS: 12 });
  assert.equal(snippet.resolutionScale, 0.75);
  assert.throws(() => medium.snippet(null), TypeError);
  assert.throws(() => medium.snippet([]), TypeError);
});

test('fluidSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(FLUID_GLSL_SHA256, hashOf(FLUID_GLSL));
  assert.match(FLUID_GLSL, /MIT License/);
  const snippet = fluidSnippet();
  assert.equal(snippet.name, 'fluid');
  assert.equal(snippet.fragment, FLUID_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, FLUID_GLSL_SHA256);
  assert.deepEqual(snippet.defines, { GRID_SIZE: 128, JACOBI_ITERATIONS: 20 });
  assert.equal(snippet.grid, 128);
  assert.equal(snippet.iterations, 20);
  assert.equal(snippet.resolutionScale, 1);
  assert.equal(snippet.density, 1);
  assert.equal(snippet.intensity, 0.5);
  assert.equal(snippet.uniforms.tDensity.value, null);
  assert.equal(snippet.uniforms.tVelocity.value, null);
  assert.equal(snippet.uniforms.uDensity.value, 1);
  assert.equal(snippet.uniforms.uIntensity.value, 0.5);
  assert.deepEqual(snippet.uniforms.uWind.value, [0, 1, 0]);
  assert.equal(snippet.uniforms.uDissipation.value, 0.995);

  assert.match(snippet.fragment, /uniform sampler2D tDensity;/);
  assert.match(snippet.fragment, /uniform sampler2D tVelocity;/);
  assert.match(snippet.fragment, /uniform vec3 uWind;/);
  assert.match(snippet.fragment, /uniform float uDensity;/);
  assert.match(snippet.fragment, /uniform float uIntensity;/);
  assert.match(snippet.fragment, /uniform float uDissipation;/);
  assert.match(snippet.fragment, /vec2 texel = 1\.0 \/ vec2\(float\(GRID_SIZE\), float\(GRID_SIZE\)\);/);
  assert.match(snippet.fragment, /vec2 advected = vUv - uWind\.xy \* uDissipation \* texel;/);
  assert.match(snippet.fragment, /float plume = clamp\(density \* uDensity \* uIntensity, 0\.0, 1\.0\);/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(vec3\(plume\), plume \* uDissipation\);/);

  const low = fluidSnippet({
    tier: 'low',
    density: 4,
    intensity: 0.6,
    wind: [1, 2, 3],
    dissipation: 0.9,
  });
  assert.deepEqual(low.defines, { GRID_SIZE: 32, JACOBI_ITERATIONS: 6 });
  assert.equal(low.grid, 32);
  assert.equal(low.iterations, 6);
  assert.equal(low.resolutionScale, 0.5);
  assert.equal(low.density, 4);
  assert.equal(low.intensity, 0.6);
  assert.equal(low.uniforms.uDensity.value, 4);
  assert.equal(low.uniforms.uIntensity.value, 0.6);
  assert.deepEqual(low.uniforms.uWind.value, [1, 2, 3]);
  assert.equal(low.uniforms.uDissipation.value, 0.9);

  const medium = fluidSnippet({ tier: 'medium' });
  assert.deepEqual(medium.defines, { GRID_SIZE: 64, JACOBI_ITERATIONS: 12 });
  assert.equal(medium.dissipation, 0.98);
  assert.equal(medium.resolutionScale, 0.75);
  assert.equal(fluidSnippet({ intensity: 3 }).uniforms.uIntensity.value, 1);
  assert.equal(fluidSnippet({ dissipation: 2 }).uniforms.uDissipation.value, 1);

  const uniformRef = snippet.uniforms.uIntensity;
  snippet.update(0.016, {
    density: 8,
    intensity: 0.25,
    wind: [0, 4, 0],
    dissipation: 0.75,
  });
  assert.equal(snippet.uniforms.uIntensity, uniformRef);
  assert.equal(snippet.uniforms.uDensity.value, 8);
  assert.equal(snippet.uniforms.uIntensity.value, 0.25);
  assert.deepEqual(snippet.uniforms.uWind.value, [0, 4, 0]);
  assert.equal(snippet.uniforms.uDissipation.value, 0.75);
  assert.equal(snippet.update(0, null), undefined);

  assert.throws(() => fluidSnippet(null), TypeError);
  assert.throws(() => fluidSnippet([]), TypeError);
  assert.throws(() => fluidSnippet({ density: -1 }), TypeError);
  assert.throws(() => fluidSnippet({ density: '1' }), TypeError);
  assert.throws(() => fluidSnippet({ density: Number.NaN }), TypeError);
  assert.throws(() => fluidSnippet({ intensity: -0.1 }), TypeError);
  assert.throws(() => fluidSnippet({ intensity: '0.5' }), TypeError);
  assert.throws(() => fluidSnippet({ wind: [1, 2] }), TypeError);
  assert.throws(() => fluidSnippet({ wind: [0, Number.NaN, 0] }), TypeError);
  assert.throws(() => fluidSnippet({ dissipation: -0.1 }), TypeError);
  assert.throws(() => fluidSnippet({ dissipation: '0.9' }), TypeError);
  assert.throws(() => snippet.update(-1, { density: 1 }), TypeError);
  assert.throws(() => snippet.update(Number.NaN, { density: 1 }), TypeError);
  assert.throws(() => snippet.update(0, []), TypeError);
  assert.throws(() => snippet.update(0, { density: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { intensity: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { wind: [1, 2] }), TypeError);
  assert.throws(() => snippet.update(0, { dissipation: -1 }), TypeError);
});

test('the fluid module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/fluid/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
