import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  TILT_GLSL,
  TILT_GLSL_SHA256,
  createTiltRig,
  resolveTiltTier,
  tiltOffset,
  tiltParallax,
  tiltSettings,
  tiltSnippet,
} from '../src/tilt/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveTiltTier maps tiers to stable sample, tilt and resolution budgets', () => {
  assert.deepEqual(resolveTiltTier(), {
    quality: 'high',
    maxSamples: 64,
    maxTilt: 0.12,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveTiltTier('medium'), {
    quality: 'medium',
    maxSamples: 32,
    maxTilt: 0.08,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveTiltTier('low'), {
    quality: 'low',
    maxSamples: 16,
    maxTilt: 0.04,
    resolution: 512,
    enabled: true,
  });
  assert.equal(resolveTiltTier({ tier: 'medium' }).maxSamples, 32);
  assert.equal(resolveTiltTier({ quality: 'low' }).maxTilt, 0.04);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveTiltTier(tier).quality, 'low');
    assert.equal(resolveTiltTier(tier).maxSamples, 16);
  }
  assert.equal(resolveTiltTier('unknown').quality, 'high');
  assert.notEqual(resolveTiltTier('high'), resolveTiltTier('high'));
});

test('tiltSettings validates and clamps the tilt descriptors', () => {
  assert.deepEqual(tiltSettings(), {
    range: 30,
    strength: 1,
    damping: 0.18,
    deadZone: 0.05,
    depth: 0.5,
  });
  assert.deepEqual(tiltSettings({
    range: 45,
    strength: 2,
    damping: 0.3,
    deadZone: 0.1,
    depth: 1.5,
  }), {
    range: 45,
    strength: 2,
    damping: 0.3,
    deadZone: 0.1,
    depth: 1.5,
  });
  assert.equal(tiltSettings({ range: 0 }).range, 5);
  assert.equal(tiltSettings({ range: 999 }).range, 90);
  assert.equal(tiltSettings({ strength: -1 }).strength, 0);
  assert.equal(tiltSettings({ strength: 99 }).strength, 4);
  assert.equal(tiltSettings({ damping: 0 }).damping, 0.02);
  assert.equal(tiltSettings({ damping: 99 }).damping, 2);
  assert.equal(tiltSettings({ deadZone: -1 }).deadZone, 0);
  assert.equal(tiltSettings({ deadZone: 2 }).deadZone, 0.5);
  assert.equal(tiltSettings({ depth: -1 }).depth, 0);
  assert.equal(tiltSettings({ depth: 99 }).depth, 4);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => tiltSettings(bad), TypeError);
  }
  for (const key of ['range', 'strength', 'damping', 'deadZone', 'depth']) {
    assert.throws(() => tiltSettings({ [key]: '1' }), TypeError);
    assert.throws(() => tiltSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => tiltSettings({ [key]: Infinity }), TypeError);
  }
});

test('tiltOffset calibrates beta and gamma with range, dead zone and clamping', () => {
  const zero = tiltOffset([0, 0]);
  assert.equal(zero.tier, 'high');
  assert.equal(zero.x, 0);
  assert.equal(zero.y, 0);
  assert.equal(zero.magnitude, 0);
  assert.equal(zero.active, false);
  assert.equal(zero.range, 30);
  assert.equal(zero.deadZone, 0.05);
  assert.equal(zero.maxTilt, 0.12);
  assert.equal(zero.maxSamples, 64);
  assert.equal(zero.resolution, 2048);

  const full = tiltOffset([30, 30]);
  assert.equal(full.rawX, 1);
  assert.equal(full.rawY, 1);
  assert.equal(full.x, 1);
  assert.equal(full.y, 1);
  assert.equal(full.magnitude, 1);
  assert.equal(full.active, true);

  const dead = tiltOffset([0, 1], { range: 30 });
  close(dead.rawX, 1 / 30);
  assert.equal(dead.x, 0);
  assert.equal(dead.active, false);

  const partial = tiltOffset([0, 10], { range: 30 });
  close(partial.rawX, 1 / 3);
  close(partial.x, (1 / 3 - 0.05) / 0.95);
  assert.equal(partial.y, 0);

  const clamped = tiltOffset([-90, 90], { range: 30 });
  assert.equal(clamped.rawX, 1);
  assert.equal(clamped.rawY, -1);
  assert.equal(clamped.x, 1);
  assert.equal(clamped.y, -1);

  const noDead = tiltOffset([0, 15], { range: 30, deadZone: 0 });
  close(noDead.x, 0.5);

  const calibrated = tiltOffset({
    beta: 10,
    gamma: 20,
    baselineBeta: 5,
    baselineGamma: 10,
  });
  close(calibrated.rawY, 5 / 30);
  close(calibrated.y, (5 / 30 - 0.05) / 0.95);
  close(calibrated.x, (10 / 30 - 0.05) / 0.95);
  assert.equal(calibrated.baselineBeta, 5);
  assert.equal(calibrated.baselineGamma, 10);

  const overridden = tiltOffset({ beta: 10, gamma: 20 }, {
    baselineBeta: 0,
    baselineGamma: 10,
  });
  close(overridden.rawY, 10 / 30);
  close(overridden.rawX, 10 / 30);

  const low = tiltOffset([30, 30], { tier: 'low' });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxTilt, 0.04);
  assert.equal(low.maxSamples, 16);

  assert.throws(() => tiltOffset('x'), TypeError);
  assert.throws(() => tiltOffset([1]), TypeError);
  assert.throws(() => tiltOffset(['x', 0]), TypeError);
  assert.throws(() => tiltOffset({ beta: 'x', gamma: 0 }), TypeError);
  assert.throws(() => tiltOffset([0, 0], null), TypeError);
  assert.throws(() => tiltOffset([0, 0], { range: 'x' }), TypeError);
  assert.throws(() => tiltOffset([0, 0], { baselineBeta: 'x' }), TypeError);
});

test('tiltParallax scales by depth and strength and caps at the tier tilt budget', () => {
  const capped = tiltParallax([1, 0]);
  assert.equal(capped.tier, 'high');
  assert.equal(capped.rawX, 0.5);
  assert.equal(capped.rawY, 0);
  assert.equal(capped.capped, true);
  close(capped.x, 0.12);
  assert.equal(capped.y, 0);
  close(capped.magnitude, 0.12);
  assert.equal(capped.depth, 0.5);
  assert.equal(capped.strength, 1);
  assert.equal(capped.maxTilt, 0.12);

  const uncapped = tiltParallax([0.1, 0], { depth: 0.5, strength: 1 });
  assert.equal(uncapped.capped, false);
  close(uncapped.x, 0.05);
  close(uncapped.magnitude, 0.05);

  const deep = tiltParallax([1, 0], { depth: 2 });
  assert.equal(deep.rawX, 2);
  close(deep.x, 0.12);

  const strong = tiltParallax([0.1, 0], { strength: 2 });
  close(strong.x, 0.1);

  const diagonal = tiltParallax([1, 1], { depth: 0.05, strength: 1 });
  assert.equal(diagonal.capped, false);
  close(diagonal.x, 0.05);
  close(diagonal.y, 0.05);

  const low = tiltParallax([1, 0], { tier: 'low' });
  assert.equal(low.tier, 'low');
  close(low.x, 0.04);
  assert.equal(low.maxTilt, 0.04);

  const zero = tiltParallax([0, 0]);
  assert.equal(zero.capped, false);
  assert.equal(zero.magnitude, 0);

  assert.throws(() => tiltParallax('x'), TypeError);
  assert.throws(() => tiltParallax([1]), TypeError);
  assert.throws(() => tiltParallax({ x: 'x', y: 0 }), TypeError);
  assert.throws(() => tiltParallax([1, 0], null), TypeError);
  assert.throws(() => tiltParallax([1, 0], { depth: -1 }), TypeError);
  assert.throws(() => tiltParallax([1, 0], { strength: 'x' }), TypeError);
});

test('createTiltRig eases the tilt offset and holds a rest pose under reduced motion', () => {
  const rig = createTiltRig({ gamma: 30 });
  assert.equal(rig.tier, 'high');
  assert.equal(rig.x, 1);
  assert.equal(rig.y, 0);
  assert.equal(rig.targetX, 1);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const moving = createTiltRig();
  const blend = 1 - Math.exp(-0.05 / 0.18);
  const first = moving.update(0.05, { gamma: 30 });
  close(first.x, blend);
  assert.equal(first.y, 0);
  assert.equal(first.targetX, 1);
  close(first.offset, 1 - blend);
  close(first.time, 0.05);
  assert.equal(first.updates, 1);

  const second = moving.update(0.05, { gamma: 30 });
  close(second.x, blend + (1 - blend) * blend);
  close(second.time, 0.1);
  assert.equal(second.updates, 2);
  assert.ok(second.offset < first.offset);

  const capped = moving.update(1, { gamma: 30 });
  close(capped.time, 0.15);

  const still = createTiltRig({ gamma: 30, reducedMotion: true, time: 5 });
  const frozen = still.update(0.05, { gamma: 30 });
  assert.equal(frozen.x, 0);
  assert.equal(frozen.y, 0);
  assert.equal(frozen.targetX, 1);
  assert.equal(frozen.time, 0);
  assert.equal(frozen.updates, 0);
  assert.equal(frozen.frozen, true);
  assert.equal(frozen.reducedMotion, true);
  assert.equal(frozen.history, 1);
  assert.equal(still.parallax().magnitude, 0);
  assert.equal(still.parallax().capped, false);

  const hidden = createTiltRig({ gamma: 30, visible: false });
  const paused = hidden.update(0.05, { gamma: 0 });
  assert.equal(paused.x, 1);
  assert.equal(paused.targetX, 0);
  assert.equal(paused.time, 0);
  assert.equal(paused.updates, 0);
  assert.equal(paused.frozen, true);
  assert.equal(paused.visible, false);

  const resumed = hidden.update(0.05, { visible: true, gamma: 0 });
  close(resumed.x, 1 - blend);
  assert.equal(resumed.updates, 1);
  assert.equal(resumed.frozen, false);

  assert.throws(() => createTiltRig(null), TypeError);
  assert.throws(() => createTiltRig({ gamma: 'x' }), TypeError);
  assert.throws(() => createTiltRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => moving.update(-1, {}), TypeError);
  assert.throws(() => moving.update(0.05, { gamma: 'x' }), TypeError);
});

test('createTiltRig switches tier and settings, trims history, resets and samples parallax', () => {
  const rig = createTiltRig({ gamma: 0 });
  for (let index = 0; index < 25; index += 1) {
    rig.update(0.05, { gamma: (index / 25) * 30 });
  }
  assert.equal(rig.state().history, 26);
  assert.equal(rig.updates, 25);

  const low = rig.setTier('low');
  assert.equal(low.quality, 'low');
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxSamples, 16);
  assert.equal(rig.maxTilt, 0.04);
  assert.equal(rig.state().history, 16);

  const settings = rig.setSettings({ range: 60, strength: 0.5, depth: 1 });
  assert.equal(settings.range, 60);
  assert.equal(rig.range, 60);
  assert.equal(rig.strength, 0.5);
  assert.equal(rig.depth, 1);

  const parallax = rig.parallax();
  assert.equal(parallax.tier, 'low');
  assert.ok(parallax.capped);
  assert.ok(parallax.magnitude <= 0.04 + 1e-9);

  const samples = rig.historySamples();
  assert.equal(samples.count, 16);
  assert.equal(samples.maxSamples, 16);
  assert.equal(samples.capped, false);
  assert.equal(samples.requested, 16);
  assert.ok(Array.isArray(samples.samples));

  const more = rig.historySamples({
    points: Array.from({ length: 20 }, (_, index) => [index, 0]),
  });
  assert.equal(more.capped, true);
  assert.equal(more.count, 16);
  assert.equal(more.samples[0].x, 4);
  assert.equal(more.samples[15].x, 19);

  rig.update(0.05, { settings: { deadZone: 0 }, tier: 'high', gamma: 15 });
  assert.equal(rig.deadZone, 0);
  assert.equal(rig.maxSamples, 64);
  assert.equal(rig.tier, 'high');

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.history, 1);
  assert.equal(reset.x, reset.targetX);
  assert.equal(reset.y, reset.targetY);

  assert.throws(() => rig.historySamples({ points: 'x' }), TypeError);
  assert.throws(() => rig.historySamples({ points: [['x', 0]] }), TypeError);
});

test('tiltSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = tiltSnippet();
  assert.equal(snippet.name, 'tilt');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxSamples, 64);
  assert.equal(snippet.maxTilt, 0.12);
  assert.equal(snippet.resolution, 2048);
  assert.equal(snippet.range, 30);
  assert.equal(snippet.strength, 1);
  assert.equal(snippet.damping, 0.18);
  assert.equal(snippet.deadZone, 0.05);
  assert.equal(snippet.depth, 0.5);
  assert.deepEqual(snippet.tilt, [0, 0]);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, TILT_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    TILT_MAX_SAMPLES: 64,
    TILT_MAX_TILT: 0.12,
    TILT_RESOLUTION: 2048,
    TILT_RANGE: 30,
    TILT_STRENGTH: 1,
    TILT_DAMPING: 0.18,
    TILT_DEADZONE: 0.05,
    TILT_DEPTH: 0.5,
  });
  assert.deepEqual(snippet.uniforms.uTilt, { value: [0, 0] });
  assert.deepEqual(snippet.uniforms.uRange, { value: 30 });
  assert.deepEqual(snippet.uniforms.uStrength, { value: 1 });
  assert.deepEqual(snippet.uniforms.uDamping, { value: 0.18 });
  assert.deepEqual(snippet.uniforms.uDeadZone, { value: 0.05 });
  assert.deepEqual(snippet.uniforms.uDepth, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, TILT_GLSL);

  const positioned = tiltSnippet({
    tier: 'low',
    tilt: [0.5, 0.25],
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.tilt, [0.5, 0.25]);
  assert.deepEqual(positioned.uniforms.uTilt, { value: [0.5, 0.25] });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.TILT_MAX_SAMPLES, 16);
  assert.equal(positioned.defines.TILT_MAX_TILT, 0.04);

  const overridden = tiltSnippet({ tilt: [0.5, 0.25], x: 0.8, y: 0.1 });
  assert.deepEqual(overridden.tilt, [0.8, 0.1]);

  const updated = tiltSnippet();
  updated.update(0.05, {
    tilt: [1, 2],
    range: 999,
    strength: -1,
    damping: 99,
    deadZone: 99,
    depth: -1,
    time: 4,
    reducedMotion: true,
  });
  assert.deepEqual(updated.uniforms.uTilt.value, [1, 2]);
  assert.equal(updated.uniforms.uRange.value, 90);
  assert.equal(updated.uniforms.uStrength.value, 0);
  assert.equal(updated.uniforms.uDamping.value, 2);
  assert.equal(updated.uniforms.uDeadZone.value, 0.5);
  assert.equal(updated.uniforms.uDepth.value, 0);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  updated.update(0.05, { x: 0.4 });
  assert.deepEqual(updated.uniforms.uTilt.value, [0.4, 2]);
  updated.update(0.05, { y: 0.6 });
  assert.deepEqual(updated.uniforms.uTilt.value, [0.4, 0.6]);

  assert.throws(() => tiltSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => tiltSnippet({ time: 'x' }), TypeError);
  assert.throws(() => tiltSnippet({ tilt: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, { range: 'x' }), TypeError);
});

test('the tilt snippet is MIT-marked and hash-pinned', () => {
  assert.equal(TILT_GLSL_SHA256, hashOf(TILT_GLSL));
  assert.match(TILT_GLSL, /^\/\/ Proscenium tilt helper - MIT License/);
  assert.match(TILT_GLSL, /TILT_MAX_SAMPLES/);
  assert.match(TILT_GLSL, /TILT_MAX_TILT/);
  assert.match(TILT_GLSL, /TILT_RESOLUTION/);
  assert.match(TILT_GLSL, /uRange/);
  assert.match(TILT_GLSL, /uDeadZone/);
  assert.match(TILT_GLSL, /uDepth/);
  assert.match(TILT_GLSL, /uReducedMotion/);
});

test('the tilt module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/tilt/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveTiltTier/);
  assert.match(source, /export function tiltSettings/);
  assert.match(source, /export function tiltOffset/);
  assert.match(source, /export function tiltParallax/);
  assert.match(source, /export function createTiltRig/);
  assert.match(source, /export function tiltSnippet/);
  assert.match(source, /export const TILT_GLSL_SHA256/);
});
