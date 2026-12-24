import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  FIRE_GLSL,
  FIRE_GLSL_SHA256,
  coolingRamp,
  createFireRig,
  fireSettings,
  fireSnippet,
  flameAdvect,
  flameTongues,
  resolveFireTier,
} from '../src/fire/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveFireTier maps tiers to stable particle, step and resolution budgets', () => {
  assert.deepEqual(resolveFireTier(), {
    quality: 'high',
    maxParticles: 256,
    maxSteps: 32,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveFireTier('medium'), {
    quality: 'medium',
    maxParticles: 128,
    maxSteps: 16,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveFireTier('low'), {
    quality: 'low',
    maxParticles: 64,
    maxSteps: 8,
    resolution: 512,
    enabled: true,
  });
  assert.equal(resolveFireTier({ tier: 'medium' }).maxParticles, 128);
  assert.equal(resolveFireTier({ quality: 'low' }).maxSteps, 8);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveFireTier(tier).quality, 'low');
    assert.equal(resolveFireTier(tier).maxParticles, 64);
  }
  assert.equal(resolveFireTier('unknown').quality, 'high');
  assert.notEqual(resolveFireTier('high'), resolveFireTier('high'));
});

test('fireSettings validates and clamps the fire descriptors', () => {
  assert.deepEqual(fireSettings(), {
    speed: 1,
    buoyancy: 1,
    cooling: 0.8,
    turbulence: 0.4,
    seed: 1,
  });
  assert.deepEqual(fireSettings({
    speed: 2.5,
    buoyancy: 0.5,
    cooling: 1.2,
    turbulence: 0.7,
    seed: 42,
  }), {
    speed: 2.5,
    buoyancy: 0.5,
    cooling: 1.2,
    turbulence: 0.7,
    seed: 42,
  });
  assert.equal(fireSettings({ speed: -1 }).speed, 0);
  assert.equal(fireSettings({ speed: 99 }).speed, 4);
  assert.equal(fireSettings({ buoyancy: -1 }).buoyancy, 0);
  assert.equal(fireSettings({ buoyancy: 99 }).buoyancy, 4);
  assert.equal(fireSettings({ cooling: 0 }).cooling, 0.05);
  assert.equal(fireSettings({ cooling: 99 }).cooling, 2);
  assert.equal(fireSettings({ turbulence: -1 }).turbulence, 0);
  assert.equal(fireSettings({ turbulence: 99 }).turbulence, 2);
  assert.equal(fireSettings({ seed: -5 }).seed, 0);
  assert.equal(fireSettings({ seed: 3.7 }).seed, 3);
  assert.equal(fireSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => fireSettings(bad), TypeError);
  }
  for (const key of ['speed', 'buoyancy', 'cooling', 'turbulence', 'seed']) {
    assert.throws(() => fireSettings({ [key]: '1' }), TypeError);
    assert.throws(() => fireSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => fireSettings({ [key]: Infinity }), TypeError);
  }
});

test('flameTongues seeds deterministic emitters capped by the tier particle budget', () => {
  const field = flameTongues();
  assert.equal(field.tier, 'high');
  assert.equal(field.seed, 1);
  assert.equal(field.requested, 32);
  assert.equal(field.count, 32);
  assert.equal(field.capped, false);
  assert.equal(field.maxParticles, 256);
  assert.equal(field.maxSteps, 32);
  assert.equal(field.resolution, 2048);
  assert.equal(field.tongues.length, 32);
  assert.deepEqual(flameTongues(), field);

  for (const [index, tongue] of field.tongues.entries()) {
    assert.equal(tongue.index, index);
    assert.ok(tongue.x >= -1 && tongue.x <= 1);
    assert.ok(tongue.y >= 0 && tongue.y <= 0.6);
    assert.ok(tongue.heat >= 0.35 && tongue.heat <= 1);
    assert.ok(tongue.size >= 0.2 && tongue.size <= 1);
    assert.ok(tongue.phase >= 0 && tongue.phase <= Math.PI * 2);
  }
  assert.notDeepEqual(flameTongues({ seed: 2 }).tongues, field.tongues);

  const high = flameTongues({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 256);
  assert.equal(high.capped, true);
  assert.equal(high.tongues.length, 256);

  const low = flameTongues({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxParticles, 64);
  assert.equal(low.count, 64);
  assert.equal(low.capped, true);

  const medium = flameTongues({ tier: 'medium', count: 40 });
  assert.equal(medium.maxParticles, 128);
  assert.equal(medium.count, 40);
  assert.equal(medium.capped, false);

  assert.equal(flameTongues({ count: 0 }).count, 0);
  assert.equal(flameTongues({ count: 4.9 }).count, 4);

  assert.throws(() => flameTongues(null), TypeError);
  assert.throws(() => flameTongues({ count: 'x' }), TypeError);
  assert.throws(() => flameTongues({ count: -1 }), TypeError);
  assert.throws(() => flameTongues({ speed: 'x' }), TypeError);
});

test('flameAdvect rises, sways, cools and clamps its step and substeps', () => {
  const step = flameAdvect([0, 0, 1], 0.05);
  assert.equal(step.tier, 'high');
  assert.equal(step.x, 0);
  close(step.y, 0.125);
  close(step.rise, 0.125);
  close(step.sway, 0);
  close(step.heat, 0.96);
  close(step.step, 0.05);
  assert.equal(step.steps, 1);
  close(step.age, 0.05);
  assert.equal(step.alive, true);
  assert.equal(step.ember, false);
  assert.equal(step.maxParticles, 256);
  assert.equal(step.maxSteps, 32);
  assert.equal(step.resolution, 2048);

  const hot = flameAdvect({ x: 0.2, y: 0.4, heat: 0.5 }, 0.05);
  close(hot.rise, 0.1);
  close(hot.heat, 0.46);
  close(hot.y, 0.5);
  assert.equal(hot.alive, true);
  assert.equal(hot.ember, false);

  const cooling = flameAdvect([0, 0, 0.1], 0.05);
  close(cooling.heat, 0.06);
  assert.equal(cooling.alive, true);
  assert.equal(cooling.ember, true);

  const dead = flameAdvect([0, 0, 0.02], 0.05);
  assert.equal(dead.heat, 0);
  assert.equal(dead.alive, false);
  assert.equal(dead.ember, false);

  const capped = flameAdvect([0, 0, 1], 1);
  close(capped.step, 0.05);
  assert.equal(capped.steps, 20);
  close(capped.y, 0.125);

  const low = flameAdvect([0, 0, 1], 1, { tier: 'low' });
  assert.equal(low.tier, 'low');
  assert.equal(low.steps, 8);
  assert.equal(low.maxParticles, 64);
  assert.equal(low.maxSteps, 8);
  assert.equal(low.resolution, 512);

  const swayed = flameAdvect({ x: 0, y: 0, heat: 1, phase: 0 }, 0.05, { time: 1 });
  close(swayed.sway, Math.sin(2.5) * 0.4 * 0.05);
  close(swayed.x, Math.sin(2.5) * 0.4 * 0.05);

  const still = flameAdvect([0, 0, 1], 0.05, { speed: 0, buoyancy: 0, turbulence: 0 });
  assert.equal(still.rise, 0);
  assert.equal(still.sway, 0);
  close(still.heat, 0.96);

  const heavy = flameAdvect([0, 0, 1], 0.05, { buoyancy: 4 });
  close(heavy.rise, (1 + 4 * 1.5) * 0.05);

  assert.throws(() => flameAdvect('x', 0.05), TypeError);
  assert.throws(() => flameAdvect([0, 0], 0.05), TypeError);
  assert.throws(() => flameAdvect([0, 0, 'x'], 0.05), TypeError);
  assert.throws(() => flameAdvect({ x: 'x', y: 0, heat: 1 }, 0.05), TypeError);
  assert.throws(() => flameAdvect([0, 0, 1], -1), TypeError);
  assert.throws(() => flameAdvect([0, 0, 1], 0.05, null), TypeError);
  assert.throws(() => flameAdvect([0, 0, 1], 0.05, { speed: 'x' }), TypeError);
  assert.throws(() => flameAdvect([0, 0, 1], 0.05, { time: 'x' }), TypeError);
});

test('coolingRamp interpolates ash, ember, flame, core and white stops', () => {
  const ash = coolingRamp(0);
  assert.deepEqual(ash, {
    heat: 0,
    r: 0.05,
    g: 0.02,
    b: 0.01,
    a: 0,
    color: [0.05, 0.02, 0.01],
    stage: 'ash',
    stop: 0,
    next: 0.25,
  });

  const mid = coolingRamp(0.125);
  close(mid.r, 0.25);
  close(mid.g, 0.035);
  close(mid.b, 0.015);
  close(mid.a, 0.275);
  assert.equal(mid.stage, 'ember');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const ember = coolingRamp(0.25);
  assert.equal(ember.r, 0.45);
  assert.equal(ember.g, 0.05);
  assert.equal(ember.b, 0.02);
  assert.equal(ember.a, 0.55);
  assert.equal(ember.stage, 'ember');
  assert.equal(ember.stop, 0);

  const flame = coolingRamp(0.55);
  assert.equal(flame.r, 1);
  assert.equal(flame.g, 0.35);
  assert.equal(flame.b, 0.05);
  assert.equal(flame.a, 0.85);
  assert.equal(flame.stage, 'flame');

  const core = coolingRamp(0.8);
  assert.equal(core.r, 1);
  assert.equal(core.g, 0.72);
  assert.equal(core.b, 0.18);
  assert.equal(core.a, 1);
  assert.equal(core.stage, 'core');

  const white = coolingRamp(1);
  assert.equal(white.r, 1);
  close(white.g, 0.96);
  close(white.b, 0.82);
  assert.equal(white.a, 1);
  assert.equal(white.stage, 'white');
  assert.equal(white.stop, 3);

  assert.equal(coolingRamp(-2).heat, 0);
  assert.equal(coolingRamp(2).heat, 1);
  assert.equal(coolingRamp(-2).stage, 'ash');
  assert.throws(() => coolingRamp('x'), TypeError);
  assert.throws(() => coolingRamp(Number.NaN), TypeError);
});

test('createFireRig advances the plume and respawns cooled tongues', () => {
  const rig = createFireRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxParticles, 256);
  assert.equal(rig.maxSteps, 32);
  assert.equal(rig.resolution, 2048);
  assert.equal(rig.count, 256);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  assert.equal(initial.count, 256);
  assert.equal(initial.alive, 256);
  assert.equal(initial.embers, 0);
  assert.equal(initial.spawns, 0);
  close(initial.meanRise, 1 + (0.5 + initial.meanHeat));

  const moved = rig.update(0.05, {});
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanHeat, initial.meanHeat - 0.04);
  close(moved.meanRise, 1 + (0.5 + moved.meanHeat));
  assert.equal(moved.count, 256);
  assert.equal(moved.spawns, 0);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const cooled = createFireRig({ settings: { cooling: 2, seed: 3 } });
  for (let index = 0; index < 40; index += 1) {
    cooled.update(0.05, {});
  }
  const state = cooled.snapshot();
  assert.ok(state.spawns > 0, 'cooled tongues respawn at the base');
  assert.equal(state.count, 256);

  const low = createFireRig({ tier: 'low' });
  assert.equal(low.count, 64);

  assert.throws(() => createFireRig(null), TypeError);
  assert.equal(createFireRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createFireRig({ settings: 'x' }), TypeError);
  assert.throws(() => createFireRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createFireRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { speed: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createFireRig holds a static ember sheet under reduced motion and while hidden', () => {
  const still = createFireRig({ tier: 'low', reducedMotion: true });
  const sheet = still.snapshot();
  assert.equal(sheet.reducedMotion, true);
  assert.equal(sheet.frozen, true);
  assert.equal(sheet.time, 0);
  assert.equal(sheet.updates, 0);

  const frozen = still.update(0.05, {});
  assert.deepEqual(frozen, sheet);
  assert.equal(still.frozen, true);
  assert.equal(still.time, 0);

  const awake = still.update(0.05, { reducedMotion: false });
  assert.equal(awake.reducedMotion, false);
  assert.equal(awake.frozen, false);
  assert.equal(awake.updates, 1);
  close(awake.time, 0.05);

  const hidden = createFireRig({ tier: 'low', visible: false });
  const before = hidden.snapshot();
  const paused = hidden.update(0.05, {});
  assert.deepEqual(paused, before);
  assert.equal(paused.visible, false);
  assert.equal(paused.frozen, true);
  assert.equal(paused.updates, 0);

  const resumed = hidden.update(0.05, { visible: true });
  assert.equal(resumed.visible, true);
  assert.equal(resumed.frozen, false);
  assert.equal(resumed.updates, 1);
  close(resumed.time, 0.05);
});

test('createFireRig switches tier and settings, resets and caps embers', () => {
  const rig = createFireRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.equal(low.quality, 'low');
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxParticles, 64);
  assert.equal(rig.maxSteps, 8);
  assert.equal(rig.resolution, 512);
  assert.equal(rig.count, 64);

  const settings = rig.setSettings({ seed: 7, speed: 2, cooling: 1 });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.speed, 2);
  assert.equal(rig.cooling, 1);
  assert.equal(rig.count, 64);

  const embers = rig.embers();
  assert.equal(embers.tier, 'low');
  assert.equal(embers.maxParticles, 64);
  assert.equal(embers.requested, 64);
  assert.equal(embers.count, 64);
  assert.equal(embers.capped, false);
  assert.equal(embers.samples.length, 64);

  const many = rig.embers({
    points: Array.from({ length: 70 }, (_, index) => [index / 70, 0, 0.1]),
  });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 64);
  assert.equal(many.capped, true);
  assert.equal(many.samples[0].x, 0);
  assert.equal(many.samples[0].ember, true);
  assert.equal(many.samples[0].alive, true);
  assert.equal(many.samples[63].x, 63 / 70);

  const flagged = rig.embers({ points: [[0, 0, 0], [0, 0, 0.2], [0, 0, 1]] });
  assert.equal(flagged.samples[0].alive, false);
  assert.equal(flagged.samples[0].ember, false);
  assert.equal(flagged.samples[1].alive, true);
  assert.equal(flagged.samples[1].ember, true);
  assert.equal(flagged.samples[2].alive, true);
  assert.equal(flagged.samples[2].ember, false);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.spawns, 0);
  assert.equal(reset.count, 64);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, speed: 0.5 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxParticles, 128);
  assert.equal(rig.seed, 9);
  assert.equal(rig.speed, 0.5);
  assert.equal(rig.count, 128);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.embers({ points: 'x' }), TypeError);
  assert.throws(() => rig.embers({ points: [['x', 0, 1]] }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('fireSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = fireSnippet();
  assert.equal(snippet.name, 'fire');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxParticles, 256);
  assert.equal(snippet.maxSteps, 32);
  assert.equal(snippet.resolution, 2048);
  assert.equal(snippet.speed, 1);
  assert.equal(snippet.buoyancy, 1);
  assert.equal(snippet.cooling, 0.8);
  assert.equal(snippet.turbulence, 0.4);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, FIRE_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    FIRE_MAX_PARTICLES: 256,
    FIRE_MAX_STEPS: 32,
    FIRE_RESOLUTION: 2048,
    FIRE_SPEED: 1,
    FIRE_BUOYANCY: 1,
    FIRE_COOLING: 0.8,
    FIRE_TURBULENCE: 0.4,
    FIRE_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uSpeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uBuoyancy, { value: 1 });
  assert.deepEqual(snippet.uniforms.uCooling, { value: 0.8 });
  assert.deepEqual(snippet.uniforms.uTurbulence, { value: 0.4 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, FIRE_GLSL);

  const positioned = fireSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.FIRE_MAX_PARTICLES, 64);
  assert.equal(positioned.defines.FIRE_MAX_STEPS, 8);
  assert.equal(positioned.defines.FIRE_RESOLUTION, 512);
  assert.equal(positioned.defines.FIRE_SEED, 42);

  const updated = fireSnippet();
  updated.update(0.05, {
    seed: 2.9,
    speed: 99,
    buoyancy: -1,
    cooling: 99,
    turbulence: -1,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uSpeed.value, 4);
  assert.equal(updated.uniforms.uBuoyancy.value, 0);
  assert.equal(updated.uniforms.uCooling.value, 2);
  assert.equal(updated.uniforms.uTurbulence.value, 0);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => fireSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => fireSnippet({ time: 'x' }), TypeError);
  assert.throws(() => fireSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => fireSnippet({ speed: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { speed: 'x' }), TypeError);
});

test('the fire snippet is MIT-marked and hash-pinned', () => {
  assert.equal(FIRE_GLSL_SHA256, hashOf(FIRE_GLSL));
  assert.match(FIRE_GLSL, /^\/\/ Proscenium fire helper - MIT License/);
  assert.match(FIRE_GLSL, /FIRE_MAX_PARTICLES/);
  assert.match(FIRE_GLSL, /FIRE_MAX_STEPS/);
  assert.match(FIRE_GLSL, /FIRE_RESOLUTION/);
  assert.match(FIRE_GLSL, /uSeed/);
  assert.match(FIRE_GLSL, /uCooling/);
  assert.match(FIRE_GLSL, /uReducedMotion/);
});

test('the fire module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/fire/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveFireTier/);
  assert.match(source, /export function fireSettings/);
  assert.match(source, /export function flameTongues/);
  assert.match(source, /export function flameAdvect/);
  assert.match(source, /export function coolingRamp/);
  assert.match(source, /export function createFireRig/);
  assert.match(source, /export function fireSnippet/);
  assert.match(source, /export const FIRE_GLSL_SHA256/);
});
