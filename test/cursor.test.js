import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CURSOR_GLSL,
  CURSOR_GLSL_SHA256,
  createCursorRig,
  cursorSettings,
  cursorSnippet,
  cursorTrail,
  magneticPull,
  resolveCursorTier,
} from '../src/cursor/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveCursorTier maps tiers to stable sample, magnet and resolution budgets', () => {
  assert.deepEqual(resolveCursorTier(), {
    quality: 'high',
    maxSamples: 64,
    maxMagnets: 16,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveCursorTier('medium'), {
    quality: 'medium',
    maxSamples: 32,
    maxMagnets: 8,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveCursorTier('low'), {
    quality: 'low',
    maxSamples: 16,
    maxMagnets: 4,
    resolution: 512,
    enabled: true,
  });
  assert.equal(resolveCursorTier({ tier: 'medium' }).maxSamples, 32);
  assert.equal(resolveCursorTier({ quality: 'low' }).maxMagnets, 4);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveCursorTier(tier).quality, 'low');
    assert.equal(resolveCursorTier(tier).maxSamples, 16);
  }
  assert.equal(resolveCursorTier('unknown').quality, 'high');
  assert.notEqual(resolveCursorTier('high'), resolveCursorTier('high'));
});

test('cursorSettings validates and clamps the cursor descriptors', () => {
  assert.deepEqual(cursorSettings(), {
    radius: 0.25,
    strength: 1,
    damping: 0.18,
    trail: 0.35,
    snap: 0.35,
  });
  assert.deepEqual(cursorSettings({
    radius: 0.5,
    strength: 2,
    damping: 0.3,
    trail: 0.75,
    snap: 0.5,
  }), {
    radius: 0.5,
    strength: 2,
    damping: 0.3,
    trail: 0.75,
    snap: 0.5,
  });
  assert.equal(cursorSettings({ radius: 0 }).radius, 0.02);
  assert.equal(cursorSettings({ radius: 99 }).radius, 1);
  assert.equal(cursorSettings({ strength: -1 }).strength, 0);
  assert.equal(cursorSettings({ strength: 99 }).strength, 4);
  assert.equal(cursorSettings({ damping: 0 }).damping, 0.02);
  assert.equal(cursorSettings({ damping: 99 }).damping, 2);
  assert.equal(cursorSettings({ trail: -1 }).trail, 0);
  assert.equal(cursorSettings({ trail: 2 }).trail, 1);
  assert.equal(cursorSettings({ snap: -1 }).snap, 0);
  assert.equal(cursorSettings({ snap: 2 }).snap, 1);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => cursorSettings(bad), TypeError);
  }
  for (const key of ['radius', 'strength', 'damping', 'trail', 'snap']) {
    assert.throws(() => cursorSettings({ [key]: '1' }), TypeError);
    assert.throws(() => cursorSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => cursorSettings({ [key]: Infinity }), TypeError);
  }
});

test('magneticPull finds the nearest active magnet and its clamped pull vector', () => {
  const near = magneticPull([0, 0], [[0.2, 0]]);
  assert.equal(near.tier, 'high');
  assert.equal(near.active, true);
  assert.equal(near.magnet, 0);
  assert.equal(near.x, 0);
  assert.equal(near.y, 0);
  close(near.distance, 0.2);
  close(near.influence, 0.0625 / 0.1025);
  close(near.strength, 0.0625 / 0.1025);
  close(near.pullX, 0.0625 / 0.1025);
  assert.equal(near.pullY, 0);
  assert.equal(near.count, 1);
  assert.equal(near.requested, 1);
  assert.equal(near.capped, false);
  assert.equal(near.maxMagnets, 16);
  assert.equal(near.threshold, 0.35);

  const far = magneticPull([0, 0], [[2, 0]]);
  assert.equal(far.active, false);
  assert.equal(far.magnet, -1);
  assert.equal(far.distance, null);
  assert.equal(far.influence, 0);
  assert.equal(far.strength, 0);
  assert.equal(far.pullX, 0);
  assert.equal(far.pullY, 0);

  const strong = magneticPull([0, 0], [[0.2, 0]], { strength: 2 });
  close(strong.strength, (0.0625 / 0.1025) * 2);
  close(strong.pullX, (0.0625 / 0.1025) * 2);

  const gated = magneticPull([0, 0], [[0.2, 0]], { snap: 0.9 });
  assert.equal(gated.active, false);

  const centred = magneticPull([0, 0], [[0, 0], [0.2, 0]]);
  assert.equal(centred.active, true);
  assert.equal(centred.magnet, 0);
  assert.equal(centred.distance, 0);
  close(centred.strength, 1);
  assert.equal(centred.pullX, 0);
  assert.equal(centred.pullY, 0);

  const diagonal = magneticPull([0, 0], [[0.1, 0.1]]);
  assert.equal(diagonal.active, true);
  close(diagonal.pullX, diagonal.pullY);

  const capped = magneticPull(
    [0, 0],
    Array.from({ length: 6 }, (_, index) => [0.05 * (index + 1), 0]),
    { tier: 'low' },
  );
  assert.equal(capped.count, 4);
  assert.equal(capped.requested, 6);
  assert.equal(capped.capped, true);
  assert.equal(capped.maxMagnets, 4);
  assert.equal(capped.magnet, 0);

  assert.throws(() => magneticPull([0, 0], 'x'), TypeError);
  assert.throws(() => magneticPull('x', []), TypeError);
  assert.throws(() => magneticPull([0], []), TypeError);
  assert.throws(() => magneticPull([0, 0], [[0, 'x']]), TypeError);
  assert.throws(() => magneticPull([0, 0], [{ x: 0, y: 0, strength: -1 }]), TypeError);
  assert.throws(() => magneticPull([0, 0], [{ x: 0, y: 0, radius: 0 }]), TypeError);
});

test('cursorTrail keeps the newest samples, caps at the tier budget and weights the fade', () => {
  const trail = cursorTrail([[0, 0], [1, 0], [2, 0], [3, 0]]);
  assert.equal(trail.tier, 'high');
  assert.equal(trail.maxSamples, 64);
  assert.equal(trail.requested, 4);
  assert.equal(trail.count, 4);
  assert.equal(trail.capped, false);
  assert.equal(trail.trail, 0.35);
  close(trail.samples[0].weight, 0.65);
  close(trail.samples[1].weight, 0.65 + 0.35 / 3);
  close(trail.samples[2].weight, 0.65 + (0.35 * 2) / 3);
  close(trail.samples[3].weight, 1);
  assert.deepEqual(trail.samples[3], { x: 3, y: 0, weight: 1 });

  const single = cursorTrail([[2, 3]]);
  assert.equal(single.count, 1);
  assert.deepEqual(single.samples[0], { x: 2, y: 3, weight: 1 });

  const capped = cursorTrail(
    Array.from({ length: 70 }, (_, index) => [index, 0]),
  );
  assert.equal(capped.capped, true);
  assert.equal(capped.requested, 70);
  assert.equal(capped.count, 64);
  assert.equal(capped.samples[0].x, 6);
  assert.equal(capped.samples[63].x, 69);

  const low = cursorTrail(
    Array.from({ length: 20 }, (_, index) => [index, 0]),
    { tier: 'low', trail: 0 },
  );
  assert.equal(low.count, 16);
  assert.equal(low.samples[0].x, 4);
  assert.equal(low.samples[0].weight, 1);
  assert.equal(low.samples[15].x, 19);

  assert.throws(() => cursorTrail('x'), TypeError);
  assert.throws(() => cursorTrail([['x', 0]]), TypeError);
  assert.throws(() => cursorTrail([[0]]), TypeError);
});

test('createCursorRig eases the pointer and holds a static pose under reduced motion', () => {
  const rig = createCursorRig({ pointer: [1, 0] });
  assert.equal(rig.tier, 'high');
  assert.equal(rig.x, 1);
  assert.equal(rig.y, 0);
  assert.equal(rig.targetX, 1);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);
  assert.equal(rig.magnets, 0);

  const moving = createCursorRig();
  const blend = 1 - Math.exp(-0.05 / 0.18);
  const first = moving.update(0.05, { pointer: [1, 0] });
  close(first.x, blend);
  assert.equal(first.y, 0);
  assert.equal(first.targetX, 1);
  close(first.offset, 1 - blend);
  close(first.time, 0.05);
  assert.equal(first.updates, 1);

  const second = moving.update(0.05, { pointer: [1, 0] });
  close(second.x, blend + (1 - blend) * blend);
  close(second.time, 0.1);
  assert.equal(second.updates, 2);
  assert.ok(second.offset < first.offset);

  const capped = moving.update(1, { pointer: [1, 0] });
  close(capped.time, 0.15);

  const still = createCursorRig({ pointer: [1, 0], reducedMotion: true, time: 5 });
  const frozen = still.update(0.05, { pointer: [2, 0] });
  assert.equal(frozen.x, 2);
  assert.equal(frozen.y, 0);
  assert.equal(frozen.time, 0);
  assert.equal(frozen.updates, 0);
  assert.equal(frozen.frozen, true);
  assert.equal(frozen.reducedMotion, true);
  assert.equal(frozen.history, 1);
  assert.equal(still.trailSamples().count, 1);

  const hidden = createCursorRig({ pointer: [1, 0], visible: false });
  const paused = hidden.update(0.05, { pointer: [2, 0] });
  assert.equal(paused.x, 1);
  assert.equal(paused.targetX, 2);
  assert.equal(paused.time, 0);
  assert.equal(paused.updates, 0);
  assert.equal(paused.frozen, true);
  assert.equal(paused.visible, false);

  const resumed = hidden.update(0.05, { visible: true, pointer: [2, 0] });
  close(resumed.x, 1 + blend);
  assert.equal(resumed.updates, 1);
  assert.equal(resumed.frozen, false);

  assert.throws(() => createCursorRig(null), TypeError);
  assert.throws(() => createCursorRig({ pointer: 'x' }), TypeError);
  assert.throws(() => createCursorRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => moving.update(-1, {}), TypeError);
  assert.throws(() => moving.update(0.05, { pointer: 'x' }), TypeError);
});

test('createCursorRig switches tier and settings, trims history, resets and pulls', () => {
  const rig = createCursorRig({ magnets: [[0.2, 0]], pointer: [0, 0] });
  for (let index = 0; index < 25; index += 1) {
    rig.update(0.05, { pointer: [index / 25, 0] });
  }
  assert.equal(rig.state().history, 26);
  assert.equal(rig.updates, 25);

  const low = rig.setTier('low');
  assert.equal(low.quality, 'low');
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxSamples, 16);
  assert.equal(rig.maxMagnets, 4);
  assert.equal(rig.state().history, 16);

  const settings = rig.setSettings({ radius: 0.5, strength: 0.25, trail: 0.5 });
  assert.equal(settings.radius, 0.5);
  assert.equal(rig.radius, 0.5);
  assert.equal(rig.strength, 0.25);
  assert.equal(rig.trail, 0.5);

  const pulled = rig.pull([0, 0]);
  assert.equal(pulled.active, true);
  assert.equal(pulled.magnet, 0);
  assert.equal(pulled.tier, 'low');

  const trail = rig.trailSamples();
  assert.equal(trail.count, 16);
  assert.equal(trail.maxSamples, 16);

  rig.update(0.05, { settings: { trail: 0 }, magnets: [[0.3, 0]], tier: 'high' });
  assert.equal(rig.trail, 0);
  assert.equal(rig.magnets, 1);
  assert.equal(rig.maxSamples, 64);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.history, 1);
  assert.equal(reset.x, reset.targetX);
  assert.equal(reset.y, reset.targetY);
});

test('cursorSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = cursorSnippet();
  assert.equal(snippet.name, 'cursor');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxSamples, 64);
  assert.equal(snippet.maxMagnets, 16);
  assert.equal(snippet.resolution, 2048);
  assert.equal(snippet.radius, 0.25);
  assert.equal(snippet.strength, 1);
  assert.equal(snippet.damping, 0.18);
  assert.equal(snippet.trail, 0.35);
  assert.equal(snippet.snap, 0.35);
  assert.deepEqual(snippet.pointer, [0, 0]);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, CURSOR_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    CURSOR_MAX_SAMPLES: 64,
    CURSOR_MAX_MAGNETS: 16,
    CURSOR_RESOLUTION: 2048,
    CURSOR_RADIUS: 0.25,
    CURSOR_STRENGTH: 1,
    CURSOR_DAMPING: 0.18,
    CURSOR_TRAIL: 0.35,
    CURSOR_SNAP: 0.35,
  });
  assert.deepEqual(snippet.uniforms.uPointer, { value: [0, 0] });
  assert.deepEqual(snippet.uniforms.uRadius, { value: 0.25 });
  assert.deepEqual(snippet.uniforms.uStrength, { value: 1 });
  assert.deepEqual(snippet.uniforms.uDamping, { value: 0.18 });
  assert.deepEqual(snippet.uniforms.uTrail, { value: 0.35 });
  assert.deepEqual(snippet.uniforms.uSnap, { value: 0.35 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, CURSOR_GLSL);

  const positioned = cursorSnippet({
    tier: 'low',
    pointer: [0.5, 0.25],
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.pointer, [0.5, 0.25]);
  assert.deepEqual(positioned.uniforms.uPointer, { value: [0.5, 0.25] });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.CURSOR_MAX_SAMPLES, 16);
  assert.equal(positioned.defines.CURSOR_MAX_MAGNETS, 4);

  const overridden = cursorSnippet({ pointer: [0.5, 0.25], x: 0.8, y: 0.1 });
  assert.deepEqual(overridden.pointer, [0.8, 0.1]);

  const updated = cursorSnippet();
  updated.update(0.05, {
    pointer: [1, 2],
    radius: 9,
    strength: -1,
    damping: 99,
    trail: 2,
    snap: -2,
    time: 4,
    reducedMotion: true,
  });
  assert.deepEqual(updated.uniforms.uPointer.value, [1, 2]);
  assert.equal(updated.uniforms.uRadius.value, 1);
  assert.equal(updated.uniforms.uStrength.value, 0);
  assert.equal(updated.uniforms.uDamping.value, 2);
  assert.equal(updated.uniforms.uTrail.value, 1);
  assert.equal(updated.uniforms.uSnap.value, 0);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  updated.update(0.05, { x: 0.4 });
  assert.deepEqual(updated.uniforms.uPointer.value, [0.4, 2]);
  updated.update(0.05, { y: 0.6 });
  assert.deepEqual(updated.uniforms.uPointer.value, [0.4, 0.6]);

  assert.throws(() => cursorSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => cursorSnippet({ time: 'x' }), TypeError);
  assert.throws(() => cursorSnippet({ pointer: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, { radius: 'x' }), TypeError);
});

test('the cursor snippet is MIT-marked and hash-pinned', () => {
  assert.equal(CURSOR_GLSL_SHA256, hashOf(CURSOR_GLSL));
  assert.match(CURSOR_GLSL, /^\/\/ Proscenium cursor helper - MIT License/);
  assert.match(CURSOR_GLSL, /CURSOR_MAX_SAMPLES/);
  assert.match(CURSOR_GLSL, /CURSOR_MAX_MAGNETS/);
  assert.match(CURSOR_GLSL, /CURSOR_RESOLUTION/);
  assert.match(CURSOR_GLSL, /uReducedMotion/);
});

test('the cursor module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/cursor/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveCursorTier/);
  assert.match(source, /export function cursorSettings/);
  assert.match(source, /export function magneticPull/);
  assert.match(source, /export function cursorTrail/);
  assert.match(source, /export function createCursorRig/);
  assert.match(source, /export function cursorSnippet/);
  assert.match(source, /export const CURSOR_GLSL_SHA256/);
});
