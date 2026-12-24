import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  WOOD_GLSL,
  WOOD_GLSL_SHA256,
  createWoodRig,
  growthRings,
  knotPores,
  resolveWoodTier,
  woodRamp,
  woodSettings,
  woodSnippet,
} from '../src/wood/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveWoodTier maps tiers to stable ring, pore and resolution budgets', () => {
  assert.deepEqual(resolveWoodTier(), {
    quality: 'high',
    maxRings: 24,
    maxPores: 96,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveWoodTier('medium'), {
    quality: 'medium',
    maxRings: 16,
    maxPores: 64,
    resolution: 512,
    enabled: true,
  });
  assert.deepEqual(resolveWoodTier('low'), {
    quality: 'low',
    maxRings: 8,
    maxPores: 32,
    resolution: 256,
    enabled: true,
  });
  assert.equal(resolveWoodTier({ tier: 'medium' }).maxPores, 64);
  assert.equal(resolveWoodTier({ quality: 'low' }).maxRings, 8);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveWoodTier(tier).quality, 'low');
    assert.equal(resolveWoodTier(tier).maxRings, 8);
  }
  assert.equal(resolveWoodTier('unknown').quality, 'high');
  assert.notEqual(resolveWoodTier('high'), resolveWoodTier('high'));
});

test('woodSettings validates and clamps the wood descriptors', () => {
  assert.deepEqual(woodSettings(), {
    ring: 0.5,
    knot: 0.4,
    pore: 0.5,
    sheen: 0.45,
    seed: 1,
  });
  assert.deepEqual(woodSettings({
    ring: 0.8,
    knot: 0.7,
    pore: 0.6,
    sheen: 0.9,
    seed: 42,
  }), {
    ring: 0.8,
    knot: 0.7,
    pore: 0.6,
    sheen: 0.9,
    seed: 42,
  });
  assert.equal(woodSettings({ ring: -1 }).ring, 0);
  assert.equal(woodSettings({ ring: 99 }).ring, 1);
  assert.equal(woodSettings({ knot: -1 }).knot, 0);
  assert.equal(woodSettings({ knot: 99 }).knot, 1);
  assert.equal(woodSettings({ pore: -1 }).pore, 0);
  assert.equal(woodSettings({ pore: 99 }).pore, 1);
  assert.equal(woodSettings({ sheen: -1 }).sheen, 0);
  assert.equal(woodSettings({ sheen: 99 }).sheen, 1);
  assert.equal(woodSettings({ seed: -5 }).seed, 0);
  assert.equal(woodSettings({ seed: 3.7 }).seed, 3);
  assert.equal(woodSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => woodSettings(bad), TypeError);
  }
  for (const key of ['ring', 'knot', 'pore', 'sheen', 'seed']) {
    assert.throws(() => woodSettings({ [key]: '1' }), TypeError);
    assert.throws(() => woodSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => woodSettings({ [key]: Infinity }), TypeError);
  }
});

test('growthRings seeds deterministic rings capped by the tier ring budget', () => {
  const field = growthRings();
  assert.equal(field.tier, 'high');
  assert.equal(field.seed, 1);
  assert.equal(field.time, 0);
  assert.equal(field.requested, 12);
  assert.equal(field.count, 12);
  assert.equal(field.capped, false);
  assert.equal(field.maxRings, 24);
  assert.equal(field.maxPores, 96);
  assert.equal(field.resolution, 1024);
  assert.equal(field.rings.length, 12);
  assert.deepEqual(growthRings(), field);

  let radiusSum = 0;
  let widthSum = 0;
  let warpSum = 0;
  for (const [index, ring] of field.rings.entries()) {
    assert.equal(ring.index, index);
    assert.ok(ring.radius >= 0.2 && ring.radius <= 0.9);
    assert.ok(ring.width >= 0.01 && ring.width <= 0.1);
    assert.ok(ring.warp >= 0 && ring.warp <= 1);
    assert.ok(ring.tone >= 0.25 && ring.tone <= 1);
    assert.ok(ring.phase >= 0 && ring.phase <= Math.PI * 2);
    assert.ok(ring.speed >= 0.5 && ring.speed <= 1.5);
    radiusSum += ring.radius;
    widthSum += ring.width;
    warpSum += ring.warp;
  }
  close(field.meanRadius, radiusSum / 12);
  close(field.meanWidth, widthSum / 12);
  close(field.meanWarp, warpSum / 12);

  assert.notDeepEqual(growthRings({ seed: 2 }).rings, field.rings);

  const high = growthRings({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 24);
  assert.equal(high.capped, true);
  assert.equal(high.rings.length, 24);

  const low = growthRings({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxRings, 8);
  assert.equal(low.count, 8);
  assert.equal(low.capped, true);

  const lowDefault = growthRings({ tier: 'low' });
  assert.equal(lowDefault.requested, 8);
  assert.equal(lowDefault.count, 8);
  assert.equal(lowDefault.capped, false);

  const medium = growthRings({ tier: 'medium', count: 12 });
  assert.equal(medium.maxRings, 16);
  assert.equal(medium.count, 12);
  assert.equal(medium.capped, false);

  const empty = growthRings({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanRadius, 0);
  assert.equal(empty.meanWidth, 0);
  assert.equal(empty.meanWarp, 0);
  assert.deepEqual(empty.rings, []);

  assert.equal(growthRings({ count: 4.9 }).count, 4);
  assert.ok(growthRings({ ring: 1 }).meanWidth >= field.meanWidth);
  assert.ok(growthRings({ knot: 1 }).meanWarp >= field.meanWarp);
  assert.throws(() => growthRings(null), TypeError);
  assert.throws(() => growthRings({ count: 'x' }), TypeError);
  assert.throws(() => growthRings({ count: -1 }), TypeError);
  assert.throws(() => growthRings({ ring: 'x' }), TypeError);
  assert.throws(() => growthRings({ time: 'x' }), TypeError);
});

test('knotPores spreads knot-warped pores capped by the tier pore budget', () => {
  const pores = knotPores();
  const field = growthRings();
  assert.equal(pores.tier, 'high');
  assert.equal(pores.seed, 1);
  assert.equal(pores.time, 0);
  assert.equal(pores.ring, 0.5);
  assert.equal(pores.knot, 0.4);
  assert.equal(pores.pore, 0.5);
  assert.equal(pores.sheen, 0.45);
  assert.equal(pores.requested, 12);
  assert.equal(pores.count, 12);
  assert.equal(pores.capped, false);
  assert.equal(pores.maxRings, 24);
  assert.equal(pores.maxPores, 96);
  assert.equal(pores.resolution, 1024);
  assert.equal(pores.pores.length, 24);
  assert.deepEqual(knotPores(), pores);
  close(pores.meanRadius, field.meanRadius);
  close(pores.meanWidth, field.meanWidth);
  close(pores.meanWarp, field.meanWarp);

  let poreRadiusSum = 0;
  let depthSum = 0;
  for (const [index, pore] of pores.pores.entries()) {
    assert.equal(pore.index, index);
    assert.equal(pore.ring, Math.floor(index / 2));
    assert.equal(pore.slot, index % 2);
    assert.ok(pore.t >= 0.05 && pore.t <= 0.95);
    assert.ok(pore.angle >= 0 && pore.angle <= Math.PI * 2);
    assert.ok(pore.distance >= 0 && pore.distance <= 1);
    assert.ok(pore.radius >= 0.005 && pore.radius <= 0.05);
    assert.ok(pore.depth >= 0 && pore.depth <= 1);
    assert.ok(pore.warp >= 0 && pore.warp <= 1);
    poreRadiusSum += pore.radius;
    depthSum += pore.depth;
  }
  close(pores.meanPoreRadius, poreRadiusSum / 24);
  close(pores.meanDepth, depthSum / 24);

  const low = knotPores({ tier: 'low', count: 100 });
  assert.equal(low.tier, 'low');
  assert.equal(low.requested, 100);
  assert.equal(low.count, 8);
  assert.equal(low.capped, true);
  assert.equal(low.maxRings, 8);
  assert.equal(low.maxPores, 32);
  assert.equal(low.pores.length, 16);
  assert.ok(low.pores.length <= low.maxPores);

  const medium = knotPores({ tier: 'medium', count: 100 });
  assert.equal(medium.count, 16);
  assert.equal(medium.maxPores, 64);
  assert.equal(medium.pores.length, 32);

  assert.ok(knotPores({ pore: 1 }).meanPoreRadius >= pores.meanPoreRadius);
  assert.ok(knotPores({ pore: 0 }).meanPoreRadius <= pores.meanPoreRadius);
  assert.ok(knotPores({ knot: 1 }).meanDepth >= pores.meanDepth);
  assert.notDeepEqual(knotPores({ time: 1 }).pores, pores.pores);

  const empty = knotPores({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanPoreRadius, 0);
  assert.equal(empty.meanDepth, 0);
  assert.deepEqual(empty.pores, []);

  assert.throws(() => knotPores(null), TypeError);
  assert.throws(() => knotPores({ count: 'x' }), TypeError);
  assert.throws(() => knotPores({ count: -1 }), TypeError);
  assert.throws(() => knotPores({ pore: 'x' }), TypeError);
  assert.throws(() => knotPores({ time: 'x' }), TypeError);
});

test('woodRamp interpolates sapwood, growth, heartwood and char stops', () => {
  const sapwood = woodRamp(0);
  assert.deepEqual(sapwood, {
    value: 0,
    r: 0.86,
    g: 0.72,
    b: 0.52,
    a: 0.9,
    color: [0.86, 0.72, 0.52],
    stage: 'sapwood',
    stop: 0,
    next: 0.4,
  });

  const mid = woodRamp(0.2);
  close(mid.r, 0.74);
  close(mid.g, 0.585);
  close(mid.b, 0.405);
  close(mid.a, 0.92);
  assert.equal(mid.stage, 'growth');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const growth = woodRamp(0.4);
  close(growth.r, 0.62);
  close(growth.g, 0.45);
  close(growth.b, 0.29);
  close(growth.a, 0.94);
  assert.equal(growth.stage, 'growth');
  assert.equal(growth.stop, 0);

  const heartwood = woodRamp(0.75);
  close(heartwood.r, 0.36);
  close(heartwood.g, 0.24);
  close(heartwood.b, 0.16);
  close(heartwood.a, 0.98);
  assert.equal(heartwood.stage, 'heartwood');
  assert.equal(heartwood.stop, 1);

  const char = woodRamp(1);
  close(char.r, 0.16);
  close(char.g, 0.1);
  close(char.b, 0.07);
  assert.equal(char.a, 1);
  assert.equal(char.stage, 'char');
  assert.equal(char.stop, 2);

  assert.equal(woodRamp(-2).value, 0);
  assert.equal(woodRamp(2).value, 1);
  assert.equal(woodRamp(-2).stage, 'sapwood');
  assert.equal(woodRamp(2).stage, 'char');
  assert.throws(() => woodRamp('x'), TypeError);
  assert.throws(() => woodRamp(Number.NaN), TypeError);
});

test('createWoodRig advances the growth rings and knot pores', () => {
  const rig = createWoodRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxRings, 24);
  assert.equal(rig.maxPores, 96);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const pores = knotPores();
  assert.equal(initial.rings, 12);
  assert.equal(initial.pores, 24);
  assert.equal(initial.ring, 0.5);
  assert.equal(initial.knot, 0.4);
  assert.equal(initial.pore, 0.5);
  assert.equal(initial.sheen, 0.45);
  assert.equal(initial.seed, 1);
  close(initial.meanRadius, pores.meanRadius);
  close(initial.meanWidth, pores.meanWidth);
  close(initial.meanWarp, pores.meanWarp);
  close(initial.meanPoreRadius, pores.meanPoreRadius);
  close(initial.meanDepth, pores.meanDepth);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  const movedPores = knotPores({ time: 0.05 });
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanPoreRadius, movedPores.meanPoreRadius);
  close(moved.meanDepth, movedPores.meanDepth);
  assert.equal(moved.rings, 12);
  assert.equal(moved.pores, 24);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createWoodRig({ tier: 'low' });
  assert.equal(low.snapshot().rings, 8);
  assert.equal(low.snapshot().pores, 16);

  assert.throws(() => createWoodRig(null), TypeError);
  assert.equal(createWoodRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createWoodRig({ settings: 'x' }), TypeError);
  assert.throws(() => createWoodRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createWoodRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { ring: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createWoodRig holds a static grain under reduced motion and while hidden', () => {
  const still = createWoodRig({ tier: 'low', reducedMotion: true });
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

  const hidden = createWoodRig({ tier: 'low', visible: false });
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

test('createWoodRig switches tier and settings, resets and caps fields', () => {
  const rig = createWoodRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxRings: 8,
    maxPores: 32,
    resolution: 256,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxRings, 8);
  assert.equal(rig.maxPores, 32);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.snapshot().rings, 8);
  assert.equal(rig.snapshot().pores, 16);

  const settings = rig.setSettings({
    seed: 7,
    ring: 1,
    knot: 1,
    pore: 1,
    sheen: 0.8,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.ring, 1);
  assert.equal(rig.knot, 1);
  assert.equal(rig.pore, 1);
  assert.equal(rig.sheen, 0.8);

  const field = rig.rings();
  assert.equal(field.tier, 'low');
  assert.equal(field.seed, 7);
  assert.equal(field.requested, 8);
  assert.equal(field.count, 8);
  assert.equal(field.capped, false);
  assert.equal(field.maxRings, 8);
  assert.equal(field.maxPores, 32);
  assert.equal(field.resolution, 256);

  const pores = rig.poreField();
  assert.equal(pores.tier, 'low');
  assert.equal(pores.seed, 7);
  assert.equal(pores.ring, 1);
  assert.equal(pores.knot, 1);
  assert.equal(pores.pore, 1);
  assert.equal(pores.sheen, 0.8);
  assert.equal(pores.requested, 8);
  assert.equal(pores.count, 8);
  assert.equal(pores.capped, false);
  assert.equal(pores.pores.length, 16);

  const many = rig.poreField({ count: 70 });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 8);
  assert.equal(many.capped, true);
  assert.equal(many.pores.length, 16);

  const timed = rig.poreField({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  close(timed.meanPoreRadius, knotPores({
    tier: 'low',
    count: 8,
    time: 1.5,
    seed: 7,
    ring: 1,
    knot: 1,
    pore: 1,
    sheen: 0.8,
  }).meanPoreRadius);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.rings, 8);
  assert.equal(reset.pores, 16);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, sheen: 0.25 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxRings, 16);
  assert.equal(rig.maxPores, 64);
  assert.equal(rig.seed, 9);
  assert.equal(rig.sheen, 0.25);
  assert.equal(rig.snapshot().rings, 12);
  assert.equal(rig.snapshot().pores, 24);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.rings().tier, 'low');
  assert.throws(() => rig.poreField(null), TypeError);
  assert.throws(() => rig.poreField({ count: 'x' }), TypeError);
  assert.throws(() => rig.poreField({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('woodSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = woodSnippet();
  assert.equal(snippet.name, 'wood');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxRings, 24);
  assert.equal(snippet.maxPores, 96);
  assert.equal(snippet.resolution, 1024);
  assert.equal(snippet.ring, 0.5);
  assert.equal(snippet.knot, 0.4);
  assert.equal(snippet.pore, 0.5);
  assert.equal(snippet.sheen, 0.45);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, WOOD_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    WOOD_MAX_RINGS: 24,
    WOOD_MAX_PORES: 96,
    WOOD_RESOLUTION: 1024,
    WOOD_RING: 0.5,
    WOOD_KNOT: 0.4,
    WOOD_PORE: 0.5,
    WOOD_SHEEN: 0.45,
    WOOD_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uRing, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uKnot, { value: 0.4 });
  assert.deepEqual(snippet.uniforms.uPore, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uSheen, { value: 0.45 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, WOOD_GLSL);

  const positioned = woodSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.WOOD_MAX_RINGS, 8);
  assert.equal(positioned.defines.WOOD_MAX_PORES, 32);
  assert.equal(positioned.defines.WOOD_RESOLUTION, 256);
  assert.equal(positioned.defines.WOOD_SEED, 42);

  const updated = woodSnippet();
  updated.update(0.05, {
    seed: 2.9,
    ring: 99,
    knot: 99,
    pore: -99,
    sheen: 99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uRing.value, 1);
  assert.equal(updated.uniforms.uKnot.value, 1);
  assert.equal(updated.uniforms.uPore.value, 0);
  assert.equal(updated.uniforms.uSheen.value, 1);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => woodSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => woodSnippet({ time: 'x' }), TypeError);
  assert.throws(() => woodSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => woodSnippet({ ring: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { ring: 'x' }), TypeError);
});

test('the wood snippet is MIT-marked and hash-pinned', () => {
  assert.equal(WOOD_GLSL_SHA256, hashOf(WOOD_GLSL));
  assert.match(WOOD_GLSL, /^\/\/ Proscenium wood helper - MIT License/);
  assert.match(WOOD_GLSL, /WOOD_MAX_RINGS/);
  assert.match(WOOD_GLSL, /WOOD_MAX_PORES/);
  assert.match(WOOD_GLSL, /WOOD_RESOLUTION/);
  assert.match(WOOD_GLSL, /uSeed/);
  assert.match(WOOD_GLSL, /uRing/);
  assert.match(WOOD_GLSL, /uKnot/);
  assert.match(WOOD_GLSL, /uPore/);
  assert.match(WOOD_GLSL, /uSheen/);
  assert.match(WOOD_GLSL, /uReducedMotion/);
});

test('the wood module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/wood/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveWoodTier/);
  assert.match(source, /export function woodSettings/);
  assert.match(source, /export function growthRings/);
  assert.match(source, /export function knotPores/);
  assert.match(source, /export function woodRamp/);
  assert.match(source, /export function createWoodRig/);
  assert.match(source, /export function woodSnippet/);
  assert.match(source, /export const WOOD_GLSL_SHA256/);
});
