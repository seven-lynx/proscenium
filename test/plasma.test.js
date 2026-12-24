import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  PLASMA_GLSL,
  PLASMA_GLSL_SHA256,
  createPlasmaRig,
  dischargeFilaments,
  globeTaps,
  plasmaRamp,
  plasmaSettings,
  plasmaSnippet,
  resolvePlasmaTier,
} from '../src/plasma/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolvePlasmaTier maps tiers to stable filament, tap and resolution budgets', () => {
  assert.deepEqual(resolvePlasmaTier(), {
    quality: 'high',
    maxFilaments: 20,
    maxTaps: 80,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolvePlasmaTier('medium'), {
    quality: 'medium',
    maxFilaments: 14,
    maxTaps: 56,
    resolution: 512,
    enabled: true,
  });
  assert.deepEqual(resolvePlasmaTier('low'), {
    quality: 'low',
    maxFilaments: 8,
    maxTaps: 32,
    resolution: 256,
    enabled: true,
  });
  assert.equal(resolvePlasmaTier({ tier: 'medium' }).maxTaps, 56);
  assert.equal(resolvePlasmaTier({ quality: 'low' }).maxFilaments, 8);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolvePlasmaTier(tier).quality, 'low');
    assert.equal(resolvePlasmaTier(tier).maxFilaments, 8);
  }
  assert.equal(resolvePlasmaTier('unknown').quality, 'high');
  assert.notEqual(resolvePlasmaTier('high'), resolvePlasmaTier('high'));
});

test('plasmaSettings validates and clamps the plasma descriptors', () => {
  assert.deepEqual(plasmaSettings(), {
    filament: 0.55,
    wander: 0.5,
    flicker: 0.45,
    glow: 0.6,
    seed: 1,
  });
  assert.deepEqual(plasmaSettings({
    filament: 0.8,
    wander: 0.7,
    flicker: 0.6,
    glow: 0.9,
    seed: 42,
  }), {
    filament: 0.8,
    wander: 0.7,
    flicker: 0.6,
    glow: 0.9,
    seed: 42,
  });
  assert.equal(plasmaSettings({ filament: -1 }).filament, 0);
  assert.equal(plasmaSettings({ filament: 99 }).filament, 1);
  assert.equal(plasmaSettings({ wander: -1 }).wander, 0);
  assert.equal(plasmaSettings({ wander: 99 }).wander, 1);
  assert.equal(plasmaSettings({ flicker: -1 }).flicker, 0);
  assert.equal(plasmaSettings({ flicker: 99 }).flicker, 1);
  assert.equal(plasmaSettings({ glow: -1 }).glow, 0);
  assert.equal(plasmaSettings({ glow: 99 }).glow, 1);
  assert.equal(plasmaSettings({ seed: -5 }).seed, 0);
  assert.equal(plasmaSettings({ seed: 3.7 }).seed, 3);
  assert.equal(plasmaSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => plasmaSettings(bad), TypeError);
  }
  for (const key of ['filament', 'wander', 'flicker', 'glow', 'seed']) {
    assert.throws(() => plasmaSettings({ [key]: '1' }), TypeError);
    assert.throws(() => plasmaSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => plasmaSettings({ [key]: Infinity }), TypeError);
  }
});

test('dischargeFilaments seeds deterministic filaments capped by the tier filament budget', () => {
  const field = dischargeFilaments();
  assert.equal(field.tier, 'high');
  assert.equal(field.seed, 1);
  assert.equal(field.time, 0);
  assert.equal(field.requested, 12);
  assert.equal(field.count, 12);
  assert.equal(field.capped, false);
  assert.equal(field.maxFilaments, 20);
  assert.equal(field.maxTaps, 80);
  assert.equal(field.resolution, 1024);
  assert.equal(field.filaments.length, 12);
  assert.deepEqual(dischargeFilaments(), field);

  let reachSum = 0;
  let widthSum = 0;
  let wanderSum = 0;
  let energySum = 0;
  for (const [index, filament] of field.filaments.entries()) {
    assert.equal(filament.index, index);
    assert.ok(filament.angle >= 0 && filament.angle <= Math.PI * 2);
    assert.ok(filament.reach >= 0.35 && filament.reach <= 0.9);
    assert.ok(filament.width >= 0.01 && filament.width <= 0.08);
    assert.ok(filament.wander >= 0 && filament.wander <= 1);
    assert.ok(filament.energy >= 0 && filament.energy <= 1);
    assert.ok(filament.phase >= 0 && filament.phase <= Math.PI * 2);
    assert.ok(filament.speed >= 0.5 && filament.speed <= 1.5);
    reachSum += filament.reach;
    widthSum += filament.width;
    wanderSum += filament.wander;
    energySum += filament.energy;
  }
  close(field.meanReach, reachSum / 12);
  close(field.meanWidth, widthSum / 12);
  close(field.meanWander, wanderSum / 12);
  close(field.meanEnergy, energySum / 12);

  assert.notDeepEqual(dischargeFilaments({ seed: 2 }).filaments, field.filaments);

  const high = dischargeFilaments({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 20);
  assert.equal(high.capped, true);
  assert.equal(high.filaments.length, 20);

  const low = dischargeFilaments({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxFilaments, 8);
  assert.equal(low.count, 8);
  assert.equal(low.capped, true);

  const lowDefault = dischargeFilaments({ tier: 'low' });
  assert.equal(lowDefault.requested, 8);
  assert.equal(lowDefault.count, 8);
  assert.equal(lowDefault.capped, false);

  const medium = dischargeFilaments({ tier: 'medium', count: 12 });
  assert.equal(medium.maxFilaments, 14);
  assert.equal(medium.count, 12);
  assert.equal(medium.capped, false);

  const empty = dischargeFilaments({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanReach, 0);
  assert.equal(empty.meanWidth, 0);
  assert.equal(empty.meanWander, 0);
  assert.equal(empty.meanEnergy, 0);
  assert.deepEqual(empty.filaments, []);

  assert.equal(dischargeFilaments({ count: 4.9 }).count, 4);
  assert.ok(dischargeFilaments({ filament: 1 }).meanWidth >= field.meanWidth);
  assert.ok(dischargeFilaments({ wander: 1 }).meanWander >= field.meanWander);
  assert.ok(dischargeFilaments({ flicker: 1 }).meanEnergy >= field.meanEnergy);
  assert.throws(() => dischargeFilaments(null), TypeError);
  assert.throws(() => dischargeFilaments({ count: 'x' }), TypeError);
  assert.throws(() => dischargeFilaments({ count: -1 }), TypeError);
  assert.throws(() => dischargeFilaments({ filament: 'x' }), TypeError);
  assert.throws(() => dischargeFilaments({ time: 'x' }), TypeError);
});

test('globeTaps spreads flickering globe taps capped by the tier tap budget', () => {
  const taps = globeTaps();
  const field = dischargeFilaments();
  assert.equal(taps.tier, 'high');
  assert.equal(taps.seed, 1);
  assert.equal(taps.time, 0);
  assert.equal(taps.filament, 0.55);
  assert.equal(taps.wander, 0.5);
  assert.equal(taps.flicker, 0.45);
  assert.equal(taps.glow, 0.6);
  assert.equal(taps.requested, 12);
  assert.equal(taps.count, 12);
  assert.equal(taps.capped, false);
  assert.equal(taps.maxFilaments, 20);
  assert.equal(taps.maxTaps, 80);
  assert.equal(taps.resolution, 1024);
  assert.equal(taps.taps.length, 48);
  assert.deepEqual(globeTaps(), taps);
  close(taps.meanReach, field.meanReach);
  close(taps.meanWidth, field.meanWidth);
  close(taps.meanWander, field.meanWander);
  close(taps.meanEnergy, field.meanEnergy);

  let radiusSum = 0;
  let intensitySum = 0;
  for (const [index, tap] of taps.taps.entries()) {
    assert.equal(tap.index, index);
    assert.equal(tap.filament, Math.floor(index / 4));
    assert.equal(tap.slot, index % 4);
    assert.ok(tap.u >= 0.02 && tap.u <= 0.98);
    assert.ok(tap.angle >= -1 && tap.angle <= Math.PI * 2 + 1);
    assert.ok(tap.distance >= 0 && tap.distance <= 1);
    assert.ok(tap.radius >= 0.004 && tap.radius <= 0.03);
    assert.ok(tap.intensity >= 0 && tap.intensity <= 1);
    assert.ok(tap.flicker >= 0 && tap.flicker <= 1);
    radiusSum += tap.radius;
    intensitySum += tap.intensity;
  }
  close(taps.meanTapRadius, radiusSum / 48);
  close(taps.meanIntensity, intensitySum / 48);

  const low = globeTaps({ tier: 'low', count: 100 });
  assert.equal(low.tier, 'low');
  assert.equal(low.requested, 100);
  assert.equal(low.count, 8);
  assert.equal(low.capped, true);
  assert.equal(low.maxFilaments, 8);
  assert.equal(low.maxTaps, 32);
  assert.equal(low.taps.length, 32);
  assert.ok(low.taps.length <= low.maxTaps);

  const medium = globeTaps({ tier: 'medium', count: 100 });
  assert.equal(medium.count, 14);
  assert.equal(medium.maxTaps, 56);
  assert.equal(medium.taps.length, 56);

  assert.ok(globeTaps({ glow: 1 }).meanTapRadius >= taps.meanTapRadius);
  assert.ok(globeTaps({ glow: 0 }).meanTapRadius <= taps.meanTapRadius);
  assert.ok(globeTaps({ glow: 1 }).meanIntensity >= taps.meanIntensity);
  assert.notDeepEqual(globeTaps({ time: 1 }).taps, taps.taps);

  const empty = globeTaps({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanTapRadius, 0);
  assert.equal(empty.meanIntensity, 0);
  assert.deepEqual(empty.taps, []);

  assert.throws(() => globeTaps(null), TypeError);
  assert.throws(() => globeTaps({ count: 'x' }), TypeError);
  assert.throws(() => globeTaps({ count: -1 }), TypeError);
  assert.throws(() => globeTaps({ glow: 'x' }), TypeError);
  assert.throws(() => globeTaps({ time: 'x' }), TypeError);
});

test('plasmaRamp interpolates core, arc, glow and halo stops', () => {
  const core = plasmaRamp(0);
  assert.deepEqual(core, {
    value: 0,
    r: 0.95,
    g: 0.98,
    b: 1,
    a: 1,
    color: [0.95, 0.98, 1],
    stage: 'core',
    stop: 0,
    next: 0.35,
  });

  const mid = plasmaRamp(0.175);
  close(mid.r, 0.835);
  close(mid.g, 0.765);
  close(mid.b, 1);
  close(mid.a, 0.975);
  assert.equal(mid.stage, 'arc');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const arc = plasmaRamp(0.35);
  close(arc.r, 0.72);
  close(arc.g, 0.55);
  close(arc.b, 1);
  close(arc.a, 0.95);
  assert.equal(arc.stage, 'arc');
  assert.equal(arc.stop, 0);

  const glow = plasmaRamp(0.7);
  close(glow.r, 0.45);
  close(glow.g, 0.22);
  close(glow.b, 0.95);
  close(glow.a, 0.85);
  assert.equal(glow.stage, 'glow');
  assert.equal(glow.stop, 1);

  const halo = plasmaRamp(1);
  close(halo.r, 0.12);
  close(halo.g, 0.06);
  close(halo.b, 0.35);
  assert.equal(halo.a, 0);
  assert.equal(halo.stage, 'halo');
  assert.equal(halo.stop, 2);

  assert.equal(plasmaRamp(-2).value, 0);
  assert.equal(plasmaRamp(2).value, 1);
  assert.equal(plasmaRamp(-2).stage, 'core');
  assert.equal(plasmaRamp(2).stage, 'halo');
  assert.throws(() => plasmaRamp('x'), TypeError);
  assert.throws(() => plasmaRamp(Number.NaN), TypeError);
});

test('createPlasmaRig advances the discharge filaments and globe taps', () => {
  const rig = createPlasmaRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxFilaments, 20);
  assert.equal(rig.maxTaps, 80);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const taps = globeTaps();
  assert.equal(initial.filaments, 12);
  assert.equal(initial.taps, 48);
  assert.equal(initial.filament, 0.55);
  assert.equal(initial.wander, 0.5);
  assert.equal(initial.flicker, 0.45);
  assert.equal(initial.glow, 0.6);
  assert.equal(initial.seed, 1);
  close(initial.meanReach, taps.meanReach);
  close(initial.meanWidth, taps.meanWidth);
  close(initial.meanWander, taps.meanWander);
  close(initial.meanEnergy, taps.meanEnergy);
  close(initial.meanTapRadius, taps.meanTapRadius);
  close(initial.meanIntensity, taps.meanIntensity);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  const movedTaps = globeTaps({ time: 0.05 });
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanTapRadius, movedTaps.meanTapRadius);
  close(moved.meanIntensity, movedTaps.meanIntensity);
  assert.equal(moved.filaments, 12);
  assert.equal(moved.taps, 48);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createPlasmaRig({ tier: 'low' });
  assert.equal(low.snapshot().filaments, 8);
  assert.equal(low.snapshot().taps, 32);

  assert.throws(() => createPlasmaRig(null), TypeError);
  assert.equal(createPlasmaRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createPlasmaRig({ settings: 'x' }), TypeError);
  assert.throws(() => createPlasmaRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createPlasmaRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { filament: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createPlasmaRig holds a static globe under reduced motion and while hidden', () => {
  const still = createPlasmaRig({ tier: 'low', reducedMotion: true });
  const field = still.snapshot();
  assert.equal(field.reducedMotion, true);
  assert.equal(field.frozen, true);
  assert.equal(field.time, 0);
  assert.equal(field.updates, 0);

  const frozen = still.update(0.05, {});
  assert.deepEqual(frozen, field);
  assert.equal(still.frozen, true);
  assert.equal(still.time, 0);

  const awake = still.update(0.05, { reducedMotion: false });
  assert.equal(awake.reducedMotion, false);
  assert.equal(awake.frozen, false);
  assert.equal(awake.updates, 1);
  close(awake.time, 0.05);

  const hidden = createPlasmaRig({ tier: 'low', visible: false });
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

test('createPlasmaRig switches tier and settings, resets and caps fields', () => {
  const rig = createPlasmaRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxFilaments: 8,
    maxTaps: 32,
    resolution: 256,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxFilaments, 8);
  assert.equal(rig.maxTaps, 32);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.snapshot().filaments, 8);
  assert.equal(rig.snapshot().taps, 32);

  const settings = rig.setSettings({
    seed: 7,
    filament: 1,
    wander: 1,
    flicker: 1,
    glow: 0.8,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.filament, 1);
  assert.equal(rig.wander, 1);
  assert.equal(rig.flicker, 1);
  assert.equal(rig.glow, 0.8);

  const field = rig.filaments();
  assert.equal(field.tier, 'low');
  assert.equal(field.seed, 7);
  assert.equal(field.requested, 8);
  assert.equal(field.count, 8);
  assert.equal(field.capped, false);
  assert.equal(field.maxFilaments, 8);
  assert.equal(field.maxTaps, 32);
  assert.equal(field.resolution, 256);

  const taps = rig.tapField();
  assert.equal(taps.tier, 'low');
  assert.equal(taps.seed, 7);
  assert.equal(taps.filament, 1);
  assert.equal(taps.wander, 1);
  assert.equal(taps.flicker, 1);
  assert.equal(taps.glow, 0.8);
  assert.equal(taps.requested, 8);
  assert.equal(taps.count, 8);
  assert.equal(taps.capped, false);
  assert.equal(taps.taps.length, 32);

  const many = rig.tapField({ count: 70 });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 8);
  assert.equal(many.capped, true);
  assert.equal(many.taps.length, 32);

  const timed = rig.tapField({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  close(timed.meanTapRadius, globeTaps({
    tier: 'low',
    count: 8,
    time: 1.5,
    seed: 7,
    filament: 1,
    wander: 1,
    flicker: 1,
    glow: 0.8,
  }).meanTapRadius);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.filaments, 8);
  assert.equal(reset.taps, 32);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, glow: 0.25 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxFilaments, 14);
  assert.equal(rig.maxTaps, 56);
  assert.equal(rig.seed, 9);
  assert.equal(rig.glow, 0.25);
  assert.equal(rig.snapshot().filaments, 12);
  assert.equal(rig.snapshot().taps, 48);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.filaments().tier, 'low');
  assert.throws(() => rig.tapField(null), TypeError);
  assert.throws(() => rig.tapField({ count: 'x' }), TypeError);
  assert.throws(() => rig.tapField({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('plasmaSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = plasmaSnippet();
  assert.equal(snippet.name, 'plasma');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxFilaments, 20);
  assert.equal(snippet.maxTaps, 80);
  assert.equal(snippet.resolution, 1024);
  assert.equal(snippet.filament, 0.55);
  assert.equal(snippet.wander, 0.5);
  assert.equal(snippet.flicker, 0.45);
  assert.equal(snippet.glow, 0.6);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, PLASMA_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    PLASMA_MAX_FILAMENTS: 20,
    PLASMA_MAX_TAPS: 80,
    PLASMA_RESOLUTION: 1024,
    PLASMA_FILAMENT: 0.55,
    PLASMA_WANDER: 0.5,
    PLASMA_FLICKER: 0.45,
    PLASMA_GLOW: 0.6,
    PLASMA_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uFilament, { value: 0.55 });
  assert.deepEqual(snippet.uniforms.uWander, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uFlicker, { value: 0.45 });
  assert.deepEqual(snippet.uniforms.uGlow, { value: 0.6 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, PLASMA_GLSL);

  const positioned = plasmaSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.PLASMA_MAX_FILAMENTS, 8);
  assert.equal(positioned.defines.PLASMA_MAX_TAPS, 32);
  assert.equal(positioned.defines.PLASMA_RESOLUTION, 256);
  assert.equal(positioned.defines.PLASMA_SEED, 42);

  const updated = plasmaSnippet();
  updated.update(0.05, {
    seed: 2.9,
    filament: 99,
    wander: 99,
    flicker: -99,
    glow: 99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uFilament.value, 1);
  assert.equal(updated.uniforms.uWander.value, 1);
  assert.equal(updated.uniforms.uFlicker.value, 0);
  assert.equal(updated.uniforms.uGlow.value, 1);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => plasmaSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => plasmaSnippet({ time: 'x' }), TypeError);
  assert.throws(() => plasmaSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => plasmaSnippet({ filament: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { filament: 'x' }), TypeError);
});

test('the plasma snippet is MIT-marked and hash-pinned', () => {
  assert.equal(PLASMA_GLSL_SHA256, hashOf(PLASMA_GLSL));
  assert.match(PLASMA_GLSL, /^\/\/ Proscenium plasma helper - MIT License/);
  assert.match(PLASMA_GLSL, /PLASMA_MAX_FILAMENTS/);
  assert.match(PLASMA_GLSL, /PLASMA_MAX_TAPS/);
  assert.match(PLASMA_GLSL, /PLASMA_RESOLUTION/);
  assert.match(PLASMA_GLSL, /uSeed/);
  assert.match(PLASMA_GLSL, /uFilament/);
  assert.match(PLASMA_GLSL, /uWander/);
  assert.match(PLASMA_GLSL, /uFlicker/);
  assert.match(PLASMA_GLSL, /uGlow/);
  assert.match(PLASMA_GLSL, /uReducedMotion/);
});

test('the plasma module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/plasma/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolvePlasmaTier/);
  assert.match(source, /export function plasmaSettings/);
  assert.match(source, /export function dischargeFilaments/);
  assert.match(source, /export function globeTaps/);
  assert.match(source, /export function plasmaRamp/);
  assert.match(source, /export function createPlasmaRig/);
  assert.match(source, /export function plasmaSnippet/);
  assert.match(source, /export const PLASMA_GLSL_SHA256/);
});
