import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  VOLUMETRIC_FRAGMENT,
  VOLUMETRIC_FRAGMENT_SHA256,
  createVolumetricRig,
  fogDensity,
  phaseFactor,
  resolveVolumetricTier,
  volumetricPass,
} from '../src/volumetric/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');

test('resolveVolumetricTier maps tiers to stable step and distance budgets', () => {
  assert.deepEqual(resolveVolumetricTier(), {
    quality: 'high',
    steps: 48,
    maxDistance: 64,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveVolumetricTier('high'), {
    quality: 'high',
    steps: 48,
    maxDistance: 64,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveVolumetricTier('medium'), {
    quality: 'medium',
    steps: 24,
    maxDistance: 48,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveVolumetricTier('low'), {
    quality: 'low',
    steps: 12,
    maxDistance: 32,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.deepEqual(resolveVolumetricTier({ quality: 'medium' }), {
    quality: 'medium',
    steps: 24,
    maxDistance: 48,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.equal(resolveVolumetricTier({ tier: 'low' }).quality, 'low');
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveVolumetricTier(tier).quality, 'low');
  }
  assert.equal(resolveVolumetricTier('unknown').quality, 'high');
  assert.notEqual(resolveVolumetricTier('high'), resolveVolumetricTier('high'));
});

test('fogDensity decays with height and clamps to [0, 1]', () => {
  assert.equal(fogDensity(0, 0, 1, 1), 1);
  assert.equal(fogDensity(-5, 0, 1, 1), 1);
  assert.equal(fogDensity(1, 1, 1, 1), 1);
  assert.ok(Math.abs(fogDensity(1, 0, 1, 1) - Math.exp(-1)) < 1e-12);
  assert.ok(Math.abs(fogDensity(1, 0, 1, 0.5) - 0.5 * Math.exp(-1)) < 1e-12);
  assert.equal(fogDensity(1, 0, 1, 4), 1);
  assert.equal(fogDensity(1000, 0, 1, 1), 0);
  assert.ok(fogDensity(1, 0, 2, 1) > fogDensity(1, 0, 1, 1));
  assert.throws(() => fogDensity('1'), TypeError);
  assert.throws(() => fogDensity(Number.NaN), TypeError);
  assert.throws(() => fogDensity(1, '0'), TypeError);
  assert.throws(() => fogDensity(1, 0, 0), TypeError);
  assert.throws(() => fogDensity(1, 0, 1, -1), TypeError);
  assert.throws(() => fogDensity(1, 0, 1, Number.POSITIVE_INFINITY), TypeError);
});

test('phaseFactor follows Henyey-Greenstein and clamps to valid inputs', () => {
  assert.ok(Math.abs(phaseFactor(0, 0) - 1 / (4 * Math.PI)) < 1e-12);
  assert.ok(Math.abs(phaseFactor(1, 0) - 1 / (4 * Math.PI)) < 1e-12);
  assert.ok(Math.abs(phaseFactor(1, 0.5) - 1.5 / Math.PI) < 1e-12);
  assert.ok(Math.abs(phaseFactor(-1, 0.5) - 1 / (18 * Math.PI)) < 1e-12);
  assert.ok(phaseFactor(1, 0.5) > phaseFactor(0, 0.5));
  assert.ok(phaseFactor(0, 0.5) > phaseFactor(-1, 0.5));
  assert.ok(phaseFactor(-1, -0.5) > phaseFactor(1, -0.5));
  assert.ok(Math.abs(phaseFactor(1) - phaseFactor(1, 0.6)) < 1e-12);
  assert.throws(() => phaseFactor(1.1, 0), TypeError);
  assert.throws(() => phaseFactor(-1.1, 0), TypeError);
  assert.throws(() => phaseFactor(Number.NaN, 0), TypeError);
  assert.throws(() => phaseFactor('0', 0), TypeError);
  assert.throws(() => phaseFactor(0, 1), TypeError);
  assert.throws(() => phaseFactor(0, -1), TypeError);
  assert.throws(() => phaseFactor(0, Number.NaN), TypeError);
});

test('createVolumetricRig eases density toward a target and caps large deltas', () => {
  const rig = createVolumetricRig({ density: 1, ground: 0, falloff: 2, scattering: 0.5, speed: 3 });
  assert.equal(rig.density, 1);
  assert.equal(rig.targetDensity, 1);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.steps, 48);
  assert.equal(rig.maxDistance, 64);
  assert.equal(rig.scattering, 0.5);

  assert.equal(rig.setTarget(2), 2);
  const first = rig.update(1 / 60);
  assert.ok(first > 1 && first < 2);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 2);
  assert.ok(second < 1.2, '60 Hz easing does not snap to the target');

  const big = createVolumetricRig({ density: 1, speed: 3 });
  big.setTarget(3);
  const capped = big.update(5);
  const reference = createVolumetricRig({ density: 1, speed: 3 });
  reference.setTarget(3);
  assert.ok(Math.abs(capped - reference.update(0.05)) < 1e-12);

  assert.equal(rig.update(0), rig.density);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, -1), TypeError);
  assert.throws(() => rig.update(0.016, null, null), TypeError);
  assert.equal(rig.update(0.016, 0), rig.density);
  assert.throws(() => rig.setTarget('2'), TypeError);
});

test('createVolumetricRig holds a fixed density under reduced motion and switches tiers', () => {
  const rig = createVolumetricRig({ density: 1, staticDensity: 3, speed: 3 });
  rig.setTarget(2);
  rig.update(0.05);
  assert.ok(rig.density < 2);
  assert.equal(rig.update(0.05, 2, { reducedMotion: true }), 3);
  assert.equal(rig.density, 3);
  assert.equal(rig.targetDensity, 2);
  assert.equal(rig.update(0.05, undefined, { reducedMotion: true }), 3);
  const resumed = rig.update(0.05, undefined, { reducedMotion: false });
  assert.ok(resumed > 2 && resumed < 3);
  assert.ok(rig.update(0.05, undefined, { reducedMotion: false }) < resumed);

  assert.deepEqual(rig.setTier('low'), {
    quality: 'low',
    steps: 12,
    maxDistance: 32,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.steps, 12);
  assert.equal(rig.maxDistance, 32);
  rig.update(0, undefined, { tier: 'medium' });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.steps, 24);

  const fixed = createVolumetricRig({ density: 2 });
  assert.equal(fixed.staticDensity, 2);
  assert.equal(fixed.update(1, 4, { reducedMotion: true }), 2);
});

test('createVolumetricRig samples height fog and builds a matching pass', () => {
  const rig = createVolumetricRig({
    density: 1,
    ground: 1,
    falloff: 2,
    scattering: 0.5,
    tier: 'medium',
  });
  assert.equal(rig.densityAt(1), 1);
  assert.ok(Math.abs(rig.densityAt(3) - Math.exp(-1)) < 1e-12);
  assert.equal(rig.densityAt(0), 1);
  assert.throws(() => rig.densityAt(Number.NaN), TypeError);

  const pass = rig.pass();
  assert.equal(pass.name, 'volumetric');
  assert.equal(pass.defines.STEPS, 24);
  assert.equal(pass.steps, 24);
  assert.equal(pass.maxDistance, 48);
  assert.equal(pass.resolutionScale, 0.75);
  assert.equal(pass.uniforms.uDensity.value, 1);
  assert.equal(pass.uniforms.uGround.value, 1);
  assert.equal(pass.uniforms.uFalloff.value, 2);
  assert.equal(pass.uniforms.uMaxDistance.value, 48);
  assert.ok(Math.abs(pass.uniforms.uPhase.value - phaseFactor(1, 0.5)) < 1e-12);
  const texture = { name: 'depth' };
  assert.equal(rig.pass({ depthTexture: texture }).uniforms.tDepth.value, texture);
  assert.equal(rig.pass({ tier: 'low' }).defines.STEPS, 12);
  assert.deepEqual(rig.pass({ color: [1, 0, 0] }).uniforms.uColor.value, [1, 0, 0]);
});

test('createVolumetricRig rejects invalid options and values', () => {
  assert.throws(() => createVolumetricRig(null), TypeError);
  assert.throws(() => createVolumetricRig([]), TypeError);
  assert.throws(() => createVolumetricRig({ density: -1 }), TypeError);
  assert.throws(() => createVolumetricRig({ ground: Number.NaN }), TypeError);
  assert.throws(() => createVolumetricRig({ falloff: 0 }), TypeError);
  assert.throws(() => createVolumetricRig({ scattering: 1 }), TypeError);
  assert.throws(() => createVolumetricRig({ speed: 0 }), TypeError);
  assert.throws(() => createVolumetricRig({ staticDensity: -0.1 }), TypeError);
  assert.throws(() => createVolumetricRig({ density: Number.POSITIVE_INFINITY }), TypeError);
});

test('volumetricPass is MIT, hash-pinned and wired for tiered fog raymarching', () => {
  assert.equal(VOLUMETRIC_FRAGMENT_SHA256, hashOf(VOLUMETRIC_FRAGMENT));
  const pass = volumetricPass({
    tier: 'medium',
    density: 2,
    ground: 1,
    falloff: 4,
    color: [0.1, 0.2, 0.3],
    lightDir: [0, 1, 0],
    scattering: 0.25,
    maxDistance: 10,
    depthTexture: { id: 'depth' },
  });
  assert.equal(pass.name, 'volumetric');
  assert.equal(pass.license, 'MIT');
  assert.equal(pass.sha256, VOLUMETRIC_FRAGMENT_SHA256);
  assert.equal(hashOf(pass.fragment), pass.sha256);
  assert.equal(pass.requiresDepth, true);
  assert.equal(pass.defines.STEPS, 24);
  assert.equal(pass.steps, 24);
  assert.equal(pass.maxDistance, 10);
  assert.equal(pass.resolutionScale, 0.75);
  assert.equal(pass.uniforms.tDepth.value.id, 'depth');
  assert.equal(pass.uniforms.uDensity.value, 2);
  assert.equal(pass.uniforms.uGround.value, 1);
  assert.equal(pass.uniforms.uFalloff.value, 4);
  assert.deepEqual(pass.uniforms.uColor.value, [0.1, 0.2, 0.3]);
  assert.deepEqual(pass.uniforms.uLightDir.value, [0, 1, 0]);
  assert.equal(pass.uniforms.uMaxDistance.value, 10);
  assert.ok(Math.abs(pass.uniforms.uPhase.value - phaseFactor(1, 0.25)) < 1e-12);
  assert.match(pass.fragment, /uniform sampler2D tDepth;/);
  assert.match(pass.fragment, /STEPS/);
  assert.match(pass.fragment, /uDensity/);
  assert.equal(volumetricPass({ tier: 'low' }).defines.STEPS, 12);
  assert.equal(volumetricPass({ tier: 'static' }).defines.STEPS, 12);
  assert.equal(volumetricPass({ tier: 'high', maxDistance: 12 }).uniforms.uMaxDistance.value, 12);
  assert.deepEqual(volumetricPass().uniforms.uColor.value, [0.8, 0.86, 1]);
  assert.deepEqual(volumetricPass().uniforms.uResolution.value, [1, 1]);
});

test('volumetricPass update mutates uniform values in place and validates input', () => {
  const pass = volumetricPass();
  const densityEntry = pass.uniforms.uDensity;
  const depth = pass.uniforms.tDepth;
  pass.update(0.016, {
    density: 0.5,
    ground: -1,
    falloff: 2,
    color: [1, 0, 0],
    lightDir: [0, 0, 1],
    maxDistance: 20,
    scattering: 0.2,
  });
  assert.equal(pass.uniforms.uDensity, densityEntry);
  assert.equal(pass.uniforms.uDensity.value, 0.5);
  assert.equal(pass.uniforms.uGround.value, -1);
  assert.equal(pass.uniforms.uFalloff.value, 2);
  assert.deepEqual(pass.uniforms.uColor.value, [1, 0, 0]);
  assert.deepEqual(pass.uniforms.uLightDir.value, [0, 0, 1]);
  assert.equal(pass.uniforms.uMaxDistance.value, 20);
  assert.ok(Math.abs(pass.uniforms.uPhase.value - phaseFactor(1, 0.2)) < 1e-12);
  assert.equal(pass.uniforms.tDepth, depth);
  pass.update(0.016, null);
  assert.equal(pass.uniforms.uDensity.value, 0.5);
  assert.throws(() => pass.update(0.016, { density: -1 }), TypeError);
  assert.throws(() => pass.update(0.016, { ground: Number.NaN }), TypeError);
  assert.throws(() => pass.update(0.016, { falloff: 0 }), TypeError);
  assert.throws(() => pass.update(0.016, { color: [1, 0] }), TypeError);
  assert.throws(() => pass.update(0.016, { lightDir: [0, 0, '1'] }), TypeError);
  assert.throws(() => pass.update(0.016, { maxDistance: 0 }), TypeError);
  assert.throws(() => pass.update(0.016, { scattering: 1 }), TypeError);
  assert.throws(() => volumetricPass({ density: -1 }), TypeError);
  assert.throws(() => volumetricPass({ ground: Number.NaN }), TypeError);
  assert.throws(() => volumetricPass({ falloff: 0 }), TypeError);
  assert.throws(() => volumetricPass({ maxDistance: 0 }), TypeError);
  assert.throws(() => volumetricPass({ color: [1, 2] }), TypeError);
  assert.throws(() => volumetricPass({ lightDir: [0, 0, Number.NaN] }), TypeError);
  assert.throws(() => volumetricPass({ scattering: 1 }), TypeError);
});
