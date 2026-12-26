import assert from 'node:assert/strict';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import * as cymaticsModule from '../src/cymatics/index.js';
import {
  chladniField,
  createCymaticsRig,
  cymaticsSettings,
  nodalContours,
  resolveCymaticsTier,
} from '../src/cymatics/index.js';

test('the cymatics module maps a vibrating plate to Chladni nodal patterns', () => {
  assert.equal(typeof cymaticsModule.createCymaticsRig, 'function');
});

test('resolveCymaticsTier maps tiers to grid, mode and segment budgets', () => {
  assert.deepEqual(resolveCymaticsTier(), {
    quality: 'high',
    grid: 48,
    modes: 12,
    maxSegments: 512,
    maxSamples: 2401,
  });
  assert.deepEqual(resolveCymaticsTier('medium'), {
    quality: 'medium',
    grid: 32,
    modes: 8,
    maxSegments: 256,
    maxSamples: 1089,
  });
  assert.deepEqual(resolveCymaticsTier('low'), {
    quality: 'low',
    grid: 16,
    modes: 4,
    maxSegments: 128,
    maxSamples: 289,
  });
  for (const tier of ['static', 'paused', 'unavailable', { quality: 'low' }]) {
    assert.equal(resolveCymaticsTier(tier).quality, 'low');
  }
  assert.equal(resolveCymaticsTier({ quality: 'medium' }).grid, 32);
});

test('cymaticsSettings validates and clamps frequency, modes and threshold', () => {
  const high = cymaticsSettings();
  assert.equal(high.grid, 48);
  assert.equal(high.modes, 12);
  assert.equal(high.threshold, 0.02);
  assert.equal(high.frequency, 220);
  assert.equal(high.amplitude, 0.8);
  assert.equal(high.damping, 0.2);
  assert.equal(high.speed, 1);
  assert.equal(high.seed, 1);
  assert.equal(high.reducedMotion, false);
  assert.equal(high.tier, 'high');

  const low = cymaticsSettings({
    tier: 'low',
    grid: 100,
    modes: 50,
    frequency: 9000,
    amplitude: 4,
    damping: -1,
    speed: 0,
    threshold: 2,
    seed: 7,
    reducedMotion: true,
  });
  assert.equal(low.grid, 16);
  assert.equal(low.modes, 4);
  assert.equal(low.frequency, 2000);
  assert.equal(low.amplitude, 1);
  assert.equal(low.damping, 0);
  assert.equal(low.speed, 0.1);
  assert.equal(low.threshold, 0.5);
  assert.equal(low.seed, 7);
  assert.equal(low.reducedMotion, true);

  assert.equal(cymaticsSettings({ grid: 24 }).grid, 24);
  assert.equal(cymaticsSettings({ frequency: 40 }).frequency, 40);
  assert.throws(() => cymaticsSettings({ grid: 'wide' }), TypeError);
  assert.throws(() => cymaticsSettings({ seed: 1.5 }), TypeError);
});

test('chladniField is deterministic, antisymmetric and bounded', () => {
  const a = chladniField({ n: 1, m: 2, x: 0.3, y: 0.7 });
  const b = chladniField({ n: 1, m: 2, x: 0.3, y: 0.7 });
  assert.equal(a, b);
  assert.ok(Number.isFinite(a));
  assert.ok(Math.abs(a) <= 1);

  const swapped = chladniField({ n: 1, m: 2, x: 0.7, y: 0.3 });
  assert.ok(Math.abs(a + swapped) < 1e-12, 'swapping the axes flips the sign');

  assert.equal(chladniField({ n: 1, m: 2, x: 0.5, y: 0.5 }), 0);
  assert.equal(chladniField({ n: 1, m: 2, x: 0, y: 0 }), 0);
  assert.ok(Math.abs(chladniField({ n: 1, m: 2, x: 0, y: 0.1 })) > 1e-6);

  assert.throws(() => chladniField({ n: 1, m: 1, x: 0.2, y: 0.3 }), RangeError);
  assert.throws(() => chladniField({ n: 0, m: 2, x: 0.2, y: 0.3 }), TypeError);
  assert.throws(() => chladniField({ n: 1.5, m: 2, x: 0.2, y: 0.3 }), TypeError);
  assert.throws(() => chladniField({ n: 1, m: 2, x: 'a', y: 0.3 }), TypeError);
});

test('nodalContours samples the plate on a tier-bounded grid', () => {
  const one = nodalContours({ n: 1, m: 2, grid: 16, threshold: 0.02 });
  const two = nodalContours({ n: 1, m: 2, grid: 16, threshold: 0.02 });
  assert.deepEqual(one, two);
  assert.equal(one.grid, 16);
  assert.ok(one.segments.length > 0, 'a 1x2 plate has nodal lines');
  assert.equal(one.count, one.segments.length);
  assert.equal(one.truncated, false);
  for (const segment of one.segments) {
    for (const [x, y] of [[segment.x1, segment.y1], [segment.x2, segment.y2]]) {
      assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1, 'contour points stay on the plate');
    }
  }

  const capped = nodalContours({ n: 1, m: 2, grid: 16, threshold: 0.02, maxSegments: 3 });
  assert.equal(capped.segments.length, 3);
  assert.equal(capped.truncated, true);

  const lowGrid = nodalContours({ n: 1, m: 2, grid: 80, tier: 'low', threshold: 0.02 });
  assert.equal(lowGrid.grid, 16, 'the tier caps the sampling grid');

  const coarse = nodalContours({ n: 1, m: 2, grid: 8, threshold: 0 });
  assert.notDeepEqual(coarse.segments, one.segments, 'the threshold and grid change the contour');
  assert.throws(() => nodalContours({ n: 1, m: 1, grid: 8 }), RangeError);
  assert.throws(() => nodalContours({ n: 1, m: 2, grid: 0 }), TypeError);
});

test('createCymaticsRig is seeded, deterministic and sweepable', () => {
  const rig = createCymaticsRig({ seed: 3 });
  const start = rig.snapshot();
  assert.equal(start.time, 0);
  assert.equal(start.n !== start.m, true);
  assert.equal(start.state, 'active');
  assert.equal(start.tier.quality, 'high');

  const a = rig.step(0.05);
  const b = rig.step(0.05);
  assert.ok(a.time > start.time);
  assert.ok(b.time > a.time);
  assert.equal(a.n, start.n);
  assert.ok(Number.isFinite(a.frequency));
  assert.ok(a.amplitude >= 0 && a.amplitude <= 1);

  const twin = createCymaticsRig({ seed: 3 });
  twin.step(0.05);
  assert.deepEqual(twin.snapshot(), a);

  const other = createCymaticsRig({ seed: 4 });
  const pairs = new Set();
  for (let seed = 1; seed <= 6; seed += 1) {
    const s = createCymaticsRig({ seed }).snapshot();
    pairs.add(`${s.n}:${s.m}`);
  }
  assert.ok(pairs.size > 1, 'different seeds choose different mode pairs');
  assert.equal(other.snapshot().state, 'active');
});

test('the rig freezes under reduced motion, pause, tier and settings switches', () => {
  const still = createCymaticsRig({ seed: 5, reducedMotion: true });
  const first = still.snapshot();
  still.step(1);
  const second = still.snapshot();
  assert.equal(second.time, 0);
  assert.equal(second.frequency, first.frequency);
  assert.equal(second.static, true);

  const rig = createCymaticsRig({ seed: 5 });
  rig.step(0.1);
  rig.setVisible(false);
  const frozen = rig.snapshot();
  rig.step(1);
  assert.deepEqual(rig.snapshot(), frozen);
  rig.setVisible(true);
  rig.step(0.1);
  assert.ok(rig.snapshot().time > frozen.time);

  const low = rig.setTier('low');
  assert.equal(low.tier.quality, 'low');
  assert.equal(low.settings.grid, 16);
  assert.equal(low.pattern.grid, 16);
  const adjusted = rig.setSettings({ threshold: 0.05, amplitude: 0.5 });
  assert.equal(adjusted.settings.threshold, 0.05);
  assert.equal(adjusted.pattern.threshold, 0.05);
});

test('the rig resets, snapshots and disposes once', () => {
  const rig = createCymaticsRig({ seed: 9 });
  const start = rig.snapshot();
  rig.step(0.2);
  const moved = rig.snapshot();
  assert.notEqual(moved.time, start.time);
  rig.reset();
  const reset = rig.snapshot();
  assert.equal(reset.time, 0);
  assert.equal(reset.n, start.n);
  assert.equal(reset.m, start.m);
  assert.deepEqual(rig.pattern(), nodalContours({
    n: start.n, m: start.m, grid: start.settings.grid, threshold: start.settings.threshold,
    maxSegments: start.tier.maxSegments,
  }));

  const done = rig.dispose();
  assert.equal(done.state, 'disposed');
  assert.equal(rig.dispose().state, 'disposed');
  assert.equal(rig.step(1).state, 'disposed');
});

test('the cymatics helpers stay off the default entry', () => {
  for (const name of [
    'resolveCymaticsTier', 'cymaticsSettings', 'chladniField', 'nodalContours', 'createCymaticsRig',
  ]) {
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default entry`);
  }
});
