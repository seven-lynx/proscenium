import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  FERROFLUID_GLSL,
  FERROFLUID_GLSL_SHA256,
  createFerrofluidRig,
  ferrofluidSettings,
  ferrofluidSnippet,
  resolveFerrofluidTier,
  ringContour,
  sheenRamp,
  spikeField,
} from '../src/ferrofluid/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveFerrofluidTier maps tiers to stable spike, ring and resolution budgets', () => {
  assert.deepEqual(resolveFerrofluidTier(), {
    quality: 'high',
    maxSpikes: 96,
    maxRings: 8,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveFerrofluidTier('medium'), {
    quality: 'medium',
    maxSpikes: 64,
    maxRings: 6,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveFerrofluidTier('low'), {
    quality: 'low',
    maxSpikes: 32,
    maxRings: 4,
    resolution: 512,
    enabled: true,
  });
  assert.equal(resolveFerrofluidTier({ tier: 'medium' }).maxRings, 6);
  assert.equal(resolveFerrofluidTier({ quality: 'low' }).maxSpikes, 32);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveFerrofluidTier(tier).quality, 'low');
    assert.equal(resolveFerrofluidTier(tier).maxRings, 4);
  }
  assert.equal(resolveFerrofluidTier('unknown').quality, 'high');
  assert.notEqual(resolveFerrofluidTier('high'), resolveFerrofluidTier('high'));
});

test('ferrofluidSettings validates and clamps the ferrofluid descriptors', () => {
  assert.deepEqual(ferrofluidSettings(), {
    strength: 1,
    spike: 0.8,
    falloff: 0.6,
    sheen: 0.9,
    seed: 1,
  });
  assert.deepEqual(ferrofluidSettings({
    strength: 2.5,
    spike: 1.5,
    falloff: 1.2,
    sheen: 0.4,
    seed: 42,
  }), {
    strength: 2.5,
    spike: 1.5,
    falloff: 1.2,
    sheen: 0.4,
    seed: 42,
  });
  assert.equal(ferrofluidSettings({ strength: -1 }).strength, 0);
  assert.equal(ferrofluidSettings({ strength: 99 }).strength, 3);
  assert.equal(ferrofluidSettings({ spike: -1 }).spike, 0);
  assert.equal(ferrofluidSettings({ spike: 99 }).spike, 2);
  assert.equal(ferrofluidSettings({ falloff: -1 }).falloff, 0);
  assert.equal(ferrofluidSettings({ falloff: 99 }).falloff, 2);
  assert.equal(ferrofluidSettings({ sheen: -1 }).sheen, 0);
  assert.equal(ferrofluidSettings({ sheen: 99 }).sheen, 2);
  assert.equal(ferrofluidSettings({ seed: -5 }).seed, 0);
  assert.equal(ferrofluidSettings({ seed: 3.7 }).seed, 3);
  assert.equal(ferrofluidSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => ferrofluidSettings(bad), TypeError);
  }
  for (const key of ['strength', 'spike', 'falloff', 'sheen', 'seed']) {
    assert.throws(() => ferrofluidSettings({ [key]: '1' }), TypeError);
    assert.throws(() => ferrofluidSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => ferrofluidSettings({ [key]: Infinity }), TypeError);
  }
});

test('spikeField seeds deterministic radial spikes capped by the tier spike budget', () => {
  const field = spikeField();
  assert.equal(field.tier, 'high');
  assert.equal(field.seed, 1);
  assert.equal(field.time, 0);
  assert.equal(field.requested, 32);
  assert.equal(field.count, 32);
  assert.equal(field.capped, false);
  assert.equal(field.maxSpikes, 96);
  assert.equal(field.maxRings, 8);
  assert.equal(field.resolution, 2048);
  assert.equal(field.spikes.length, 32);
  assert.deepEqual(spikeField(), field);

  for (const [index, spike] of field.spikes.entries()) {
    assert.equal(spike.index, index);
    assert.equal(spike.ring, index % 8);
    assert.ok(spike.phase >= 0 && spike.phase <= Math.PI * 2);
    assert.ok(spike.angle >= 0 && spike.angle <= Math.PI * 2);
    const ringFloor = (spike.ring + 1) / 8;
    assert.ok(spike.radial >= ringFloor * 0.85 - 1e-12 && spike.radial <= ringFloor + 1e-12);
    close(spike.taper, Math.min(1, Math.max(0, 1 - spike.radial / 1.1)));
    assert.ok(spike.base >= 0.35 && spike.base <= 1);
    assert.ok(spike.speed >= 1.5 && spike.speed <= 2);
    close(spike.wave, 0.5 + 0.5 * Math.sin(spike.phase));
    const expected = Math.min(2, Math.max(0,
      0.8 * spike.taper ** 1.6 * spike.base * (0.75 + 0.25 * spike.wave)));
    close(spike.height, expected);
    assert.ok(spike.height >= 0 && spike.height <= 2);
    close(spike.x, Math.cos(spike.angle) * spike.radial);
    close(spike.y, Math.sin(spike.angle) * spike.radial);
    close(Math.hypot(spike.x, spike.y), spike.radial);
  }
  assert.notDeepEqual(spikeField({ seed: 2 }).spikes, field.spikes);
  assert.notDeepEqual(spikeField({ time: 1 }).spikes, field.spikes);

  const first = field.spikes[0];
  const moved = spikeField({ time: 0.5 }).spikes[0];
  const wave = 0.5 + 0.5 * Math.sin(0.5 * first.speed + first.phase);
  close(moved.wave, wave);
  close(moved.height, Math.min(2, Math.max(0,
    0.8 * first.taper ** 1.6 * first.base * (0.75 + 0.25 * wave))));

  const high = spikeField({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 96);
  assert.equal(high.capped, true);
  assert.equal(high.spikes.length, 96);

  const low = spikeField({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxSpikes, 32);
  assert.equal(low.count, 32);
  assert.equal(low.capped, true);

  const medium = spikeField({ tier: 'medium', count: 40 });
  assert.equal(medium.maxSpikes, 64);
  assert.equal(medium.count, 40);
  assert.equal(medium.capped, false);

  const still = spikeField({ strength: 0 });
  for (const spike of still.spikes) assert.equal(spike.height, 0);

  const packed = spikeField({ strength: 3, spike: 2, falloff: 0 });
  assert.ok(packed.spikes.some((spike) => spike.height === 2));
  assert.ok(packed.spikes.every((spike) => spike.height >= 0 && spike.height <= 2));

  const sharp = spikeField({ falloff: 2 });
  const soft = spikeField({ falloff: 0 });
  const firstSharp = sharp.spikes[0];
  close(firstSharp.height, Math.min(2, Math.max(0,
    0.8 * firstSharp.taper ** 3 * firstSharp.base * (0.75 + 0.25 * firstSharp.wave))));
  const firstSoft = soft.spikes[0];
  close(firstSoft.height, Math.min(2, Math.max(0,
    0.8 * firstSoft.taper * firstSoft.base * (0.75 + 0.25 * firstSoft.wave))));

  assert.equal(spikeField({ count: 0 }).count, 0);
  assert.equal(spikeField({ count: 4.9 }).count, 4);

  assert.throws(() => spikeField(null), TypeError);
  assert.throws(() => spikeField({ count: 'x' }), TypeError);
  assert.throws(() => spikeField({ count: -1 }), TypeError);
  assert.throws(() => spikeField({ spike: 'x' }), TypeError);
  assert.throws(() => spikeField({ time: 'x' }), TypeError);
});

test('ringContour aggregates seeded spikes per tier ring', () => {
  const contour = ringContour();
  const field = spikeField();
  assert.equal(contour.tier, 'high');
  assert.equal(contour.seed, 1);
  assert.equal(contour.requested, 32);
  assert.equal(contour.count, 32);
  assert.equal(contour.capped, false);
  assert.equal(contour.maxSpikes, 96);
  assert.equal(contour.maxRings, 8);
  assert.equal(contour.resolution, 2048);
  assert.equal(contour.spikes, 32);
  assert.equal(contour.rings.length, 8);
  assert.deepEqual(ringContour(), contour);

  let spikes = 0;
  let total = 0;
  let peak = 0;
  for (const [index, ring] of contour.rings.entries()) {
    assert.equal(ring.index, index);
    const members = field.spikes.filter((spike) => spike.ring === index);
    assert.equal(ring.spikes, members.length);
    assert.ok(ring.spikes > 0);
    spikes += ring.spikes;
    const heights = members.map((spike) => spike.height);
    const radial = members.map((spike) => spike.radial);
    const mean = heights.reduce((sum, height) => sum + height, 0) / members.length;
    const meanRadius = radial.reduce((sum, value) => sum + value, 0) / members.length;
    close(ring.meanHeight, mean);
    close(ring.peakHeight, Math.max(...heights));
    close(ring.radius, meanRadius);
    total += heights.reduce((sum, height) => sum + height, 0);
    peak = Math.max(peak, ...heights);
  }
  assert.equal(spikes, 32);
  close(contour.meanHeight, total / 32);
  close(contour.peakHeight, peak);

  const low = ringContour({ tier: 'low' });
  assert.equal(low.tier, 'low');
  assert.equal(low.rings.length, 4);
  assert.equal(low.maxRings, 4);
  for (const ring of low.rings) assert.equal(ring.spikes, 8);

  const medium = ringContour({ tier: 'medium', count: 5 });
  assert.equal(medium.rings.length, 6);
  assert.equal(medium.count, 5);
  assert.equal(medium.rings.reduce((sum, ring) => sum + ring.spikes, 0), 5);

  const empty = ringContour({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.spikes, 0);
  assert.equal(empty.meanHeight, 0);
  assert.equal(empty.peakHeight, 0);
  assert.equal(empty.rings.length, 8);
  for (const ring of empty.rings) {
    assert.equal(ring.spikes, 0);
    assert.equal(ring.meanHeight, 0);
    assert.equal(ring.peakHeight, 0);
    close(ring.radius, (ring.index + 1) / 8);
  }

  assert.notDeepEqual(ringContour({ seed: 2 }).rings, contour.rings);
  assert.notDeepEqual(ringContour({ time: 1 }).rings, contour.rings);
  const capped = ringContour({ tier: 'low', count: 99 });
  assert.equal(capped.requested, 99);
  assert.equal(capped.count, 32);
  assert.equal(capped.capped, true);

  assert.throws(() => ringContour(null), TypeError);
  assert.throws(() => ringContour({ count: 'x' }), TypeError);
  assert.throws(() => ringContour({ count: -1 }), TypeError);
  assert.throws(() => ringContour({ strength: 'x' }), TypeError);
  assert.throws(() => ringContour({ time: 'x' }), TypeError);
});

test('sheenRamp interpolates shadow, steel, sheen and glint stops', () => {
  const shadow = sheenRamp(0);
  assert.deepEqual(shadow, {
    sheen: 0,
    r: 0.02,
    g: 0.02,
    b: 0.04,
    a: 0.25,
    color: [0.02, 0.02, 0.04],
    stage: 'shadow',
    stop: 0,
    next: 0.35,
  });

  const mid = sheenRamp(0.175);
  close(mid.r, 0.07);
  close(mid.g, 0.09);
  close(mid.b, 0.13);
  close(mid.a, 0.4);
  assert.equal(mid.stage, 'steel');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const steel = sheenRamp(0.35);
  assert.equal(steel.r, 0.12);
  assert.equal(steel.g, 0.16);
  assert.equal(steel.b, 0.22);
  assert.equal(steel.a, 0.55);
  assert.equal(steel.stage, 'steel');
  assert.equal(steel.stop, 0);

  const sheen = sheenRamp(0.7);
  assert.equal(sheen.r, 0.35);
  assert.equal(sheen.g, 0.5);
  assert.equal(sheen.b, 0.62);
  assert.equal(sheen.a, 0.8);
  assert.equal(sheen.stage, 'sheen');
  assert.equal(sheen.stop, 1);

  const glint = sheenRamp(1);
  assert.equal(glint.r, 0.78);
  assert.equal(glint.g, 0.9);
  assert.equal(glint.b, 1);
  assert.equal(glint.a, 1);
  assert.equal(glint.stage, 'glint');
  assert.equal(glint.stop, 2);

  assert.equal(sheenRamp(-2).sheen, 0);
  assert.equal(sheenRamp(2).sheen, 1);
  assert.equal(sheenRamp(-2).stage, 'shadow');
  assert.throws(() => sheenRamp('x'), TypeError);
  assert.throws(() => sheenRamp(Number.NaN), TypeError);
});

test('createFerrofluidRig advances the spike field and ring contour', () => {
  const rig = createFerrofluidRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxSpikes, 96);
  assert.equal(rig.maxRings, 8);
  assert.equal(rig.resolution, 2048);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const contour = ringContour();
  assert.equal(initial.spikes, 32);
  assert.equal(initial.rings, 8);
  assert.equal(initial.strength, 1);
  assert.equal(initial.spike, 0.8);
  assert.equal(initial.falloff, 0.6);
  assert.equal(initial.sheen, 0.9);
  assert.equal(initial.seed, 1);
  close(initial.meanHeight, contour.meanHeight);
  close(initial.peakHeight, contour.peakHeight);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  assert.notEqual(moved.meanHeight, initial.meanHeight);
  assert.notEqual(moved.peakHeight, initial.peakHeight);
  assert.equal(moved.spikes, 32);
  assert.equal(moved.rings, 8);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createFerrofluidRig({ tier: 'low' });
  assert.equal(low.snapshot().spikes, 32);
  assert.equal(low.snapshot().rings, 4);

  assert.throws(() => createFerrofluidRig(null), TypeError);
  assert.equal(createFerrofluidRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createFerrofluidRig({ settings: 'x' }), TypeError);
  assert.throws(() => createFerrofluidRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createFerrofluidRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { spike: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createFerrofluidRig holds a static crown under reduced motion and while hidden', () => {
  const still = createFerrofluidRig({ tier: 'low', reducedMotion: true });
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

  const hidden = createFerrofluidRig({ tier: 'low', visible: false });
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

test('createFerrofluidRig switches tier and settings, resets and caps contours', () => {
  const rig = createFerrofluidRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.equal(low.quality, 'low');
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxSpikes, 32);
  assert.equal(rig.maxRings, 4);
  assert.equal(rig.resolution, 512);
  assert.equal(rig.snapshot().rings, 4);
  assert.equal(rig.snapshot().spikes, 32);

  const settings = rig.setSettings({
    seed: 7,
    strength: 2,
    spike: 1,
    falloff: 1,
    sheen: 1,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.strength, 2);
  assert.equal(rig.spike, 1);
  assert.equal(rig.falloff, 1);
  assert.equal(rig.sheen, 1);

  const contour = rig.contour();
  assert.equal(contour.tier, 'low');
  assert.equal(contour.maxRings, 4);
  assert.equal(contour.requested, 32);
  assert.equal(contour.count, 32);
  assert.equal(contour.capped, false);
  assert.equal(contour.rings.length, 4);
  assert.equal(contour.seed, 7);

  const many = rig.contour({ count: 70 });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 32);
  assert.equal(many.capped, true);
  assert.equal(many.spikes, 32);

  const timed = rig.contour({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  assert.notDeepEqual(timed.rings, contour.rings);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.rings, 4);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, strength: 0.5 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxRings, 6);
  assert.equal(rig.seed, 9);
  assert.equal(rig.strength, 0.5);
  assert.equal(rig.snapshot().rings, 6);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.contour(null), TypeError);
  assert.throws(() => rig.contour({ count: 'x' }), TypeError);
  assert.throws(() => rig.contour({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('ferrofluidSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = ferrofluidSnippet();
  assert.equal(snippet.name, 'ferrofluid');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxSpikes, 96);
  assert.equal(snippet.maxRings, 8);
  assert.equal(snippet.resolution, 2048);
  assert.equal(snippet.strength, 1);
  assert.equal(snippet.spike, 0.8);
  assert.equal(snippet.falloff, 0.6);
  assert.equal(snippet.sheen, 0.9);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, FERROFLUID_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    FERROFLUID_MAX_SPIKES: 96,
    FERROFLUID_MAX_RINGS: 8,
    FERROFLUID_RESOLUTION: 2048,
    FERROFLUID_STRENGTH: 1,
    FERROFLUID_SPIKE: 0.8,
    FERROFLUID_FALLOFF: 0.6,
    FERROFLUID_SHEEN: 0.9,
    FERROFLUID_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uStrength, { value: 1 });
  assert.deepEqual(snippet.uniforms.uSpike, { value: 0.8 });
  assert.deepEqual(snippet.uniforms.uFalloff, { value: 0.6 });
  assert.deepEqual(snippet.uniforms.uSheen, { value: 0.9 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, FERROFLUID_GLSL);

  const positioned = ferrofluidSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.FERROFLUID_MAX_SPIKES, 32);
  assert.equal(positioned.defines.FERROFLUID_MAX_RINGS, 4);
  assert.equal(positioned.defines.FERROFLUID_RESOLUTION, 512);
  assert.equal(positioned.defines.FERROFLUID_SEED, 42);

  const updated = ferrofluidSnippet();
  updated.update(0.05, {
    seed: 2.9,
    strength: 99,
    spike: 99,
    falloff: -1,
    sheen: 99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uStrength.value, 3);
  assert.equal(updated.uniforms.uSpike.value, 2);
  assert.equal(updated.uniforms.uFalloff.value, 0);
  assert.equal(updated.uniforms.uSheen.value, 2);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => ferrofluidSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => ferrofluidSnippet({ time: 'x' }), TypeError);
  assert.throws(() => ferrofluidSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => ferrofluidSnippet({ spike: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { spike: 'x' }), TypeError);
});

test('the ferrofluid snippet is MIT-marked and hash-pinned', () => {
  assert.equal(FERROFLUID_GLSL_SHA256, hashOf(FERROFLUID_GLSL));
  assert.match(FERROFLUID_GLSL, /^\/\/ Proscenium ferrofluid helper - MIT License/);
  assert.match(FERROFLUID_GLSL, /FERROFLUID_MAX_SPIKES/);
  assert.match(FERROFLUID_GLSL, /FERROFLUID_MAX_RINGS/);
  assert.match(FERROFLUID_GLSL, /FERROFLUID_RESOLUTION/);
  assert.match(FERROFLUID_GLSL, /uSeed/);
  assert.match(FERROFLUID_GLSL, /uSheen/);
  assert.match(FERROFLUID_GLSL, /uReducedMotion/);
});

test('the ferrofluid module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/ferrofluid/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveFerrofluidTier/);
  assert.match(source, /export function ferrofluidSettings/);
  assert.match(source, /export function spikeField/);
  assert.match(source, /export function ringContour/);
  assert.match(source, /export function sheenRamp/);
  assert.match(source, /export function createFerrofluidRig/);
  assert.match(source, /export function ferrofluidSnippet/);
  assert.match(source, /export const FERROFLUID_GLSL_SHA256/);
});
