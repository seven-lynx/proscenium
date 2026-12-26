import assert from 'node:assert/strict';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import * as surfModule from '../src/surf/index.js';
import {
  createSurfRig,
  foamCrest,
  resolveSurfTier,
  surfSettings,
  waveField,
} from '../src/surf/index.js';

test('the surf module advects swells and crests foam along the shore', () => {
  assert.equal(typeof surfModule.createSurfRig, 'function');
});

test('resolveSurfTier maps tiers to wave, foam and resolution budgets', () => {
  assert.deepEqual(resolveSurfTier(), {
    quality: 'high',
    waves: 6,
    foam: 256,
    resolution: 1024,
  });
  assert.deepEqual(resolveSurfTier('medium'), {
    quality: 'medium',
    waves: 4,
    foam: 128,
    resolution: 512,
  });
  assert.deepEqual(resolveSurfTier('low'), {
    quality: 'low',
    waves: 2,
    foam: 32,
    resolution: 128,
  });
  for (const tier of ['static', 'paused', 'unavailable', { quality: 'low' }]) {
    assert.equal(resolveSurfTier(tier).quality, 'low');
  }
  assert.equal(resolveSurfTier({ quality: 'medium' }).foam, 128);
});

test('surfSettings validates and clamps the swell descriptors', () => {
  const high = surfSettings();
  assert.equal(high.swell, 0.35);
  assert.equal(high.length, 0.5);
  assert.equal(high.speed, 1);
  assert.equal(high.foam, 0.55);
  assert.equal(high.sheen, 0.4);
  assert.equal(high.tide, 0.5);
  assert.equal(high.waves, 6);
  assert.equal(high.samples, 1024);
  assert.equal(high.seed, 1);
  assert.equal(high.reducedMotion, false);
  assert.equal(high.tier, 'high');

  const low = surfSettings({
    tier: 'low',
    swell: 9,
    length: 0,
    speed: 0,
    foam: 9,
    sheen: -1,
    tide: 9,
    waves: 9999,
    samples: 9999,
    seed: 7,
    reducedMotion: true,
  });
  assert.equal(low.swell, 1);
  assert.equal(low.length, 0.05);
  assert.equal(low.speed, 0.1);
  assert.equal(low.foam, 1);
  assert.equal(low.sheen, 0);
  assert.equal(low.tide, 1);
  assert.equal(low.waves, 2);
  assert.equal(low.samples, 128);
  assert.equal(low.seed, 7);
  assert.equal(low.reducedMotion, true);

  assert.equal(surfSettings({ samples: 64 }).samples, 64);
  assert.equal(surfSettings({ sheen: 0.2 }).sheen, 0.2);
  assert.throws(() => surfSettings({ swell: 'high' }), TypeError);
  assert.throws(() => surfSettings({ seed: 1.5 }), TypeError);
  assert.throws(() => surfSettings({ waves: 0 }), TypeError);
});

test('waveField advects a seeded swell field along the shoreline', () => {
  const one = waveField({ seed: 4, samples: 33 });
  const two = waveField({ seed: 4, samples: 33 });
  assert.deepEqual(one, two, 'the same seed builds the same swell');
  assert.equal(one.count, 33);
  assert.equal(one.points.length, 33);
  assert.equal(one.waves, 6);
  assert.ok(one.points[0].x === 0 && one.points[32].x === 1, 'the grid spans the shoreline');
  for (const point of one.points) {
    assert.ok(point.height >= 0 && point.height <= 1, 'a height stays in the unit range');
    assert.ok(Number.isFinite(point.slope), 'a sample carries a finite slope');
    assert.ok(Number.isFinite(point.velocity), 'a sample carries a finite velocity');
    assert.equal(typeof point.crest, 'boolean');
  }
  assert.ok(one.maxHeight >= one.minHeight, 'the field reports its extremes');

  const other = waveField({ seed: 5, samples: 33 });
  assert.notDeepEqual(other.points, one.points, 'different seeds carry different swells');

  const later = waveField({ seed: 4, samples: 33, phase: 0.25 });
  assert.notDeepEqual(later.points, one.points, 'the swell advects with phase');

  const flat = waveField({ seed: 4, samples: 9, swell: 0, tide: 0.2 });
  for (const point of flat.points) {
    assert.equal(point.height, 0.2, 'a flat sea sits at the tide');
    assert.ok(point.velocity === 0, 'a flat sea does not move');
    assert.equal(point.crest, false);
  }

  const low = waveField({ tier: 'low', samples: 9999 });
  assert.equal(low.count, 128, 'the tier caps the shoreline resolution');
  assert.ok(surfSettings({ tier: 'low' }).waves <= low.waves);
  assert.throws(() => waveField({ samples: 'many' }), TypeError);
  assert.throws(() => waveField({ swell: 'high' }), TypeError);
});

test('foamCrest finds foam runs and wet-sand sheen inside the tier budget', () => {
  const one = foamCrest({ seed: 4, samples: 64, foam: 0.5, sheen: 0.4 });
  const two = foamCrest({ seed: 4, samples: 64, foam: 0.5, sheen: 0.4 });
  assert.deepEqual(one, two, 'the same seed crests the same foam');
  assert.equal(one.samples, 64);
  assert.equal(one.threshold, 0.5);
  assert.ok(Math.abs(one.depth - 0.048) < 1e-9, 'the sheen depth scales with the sheen setting');
  assert.ok(one.coverage > 0, 'the swell crosses the foam threshold');
  assert.ok(one.coverage <= 1);
  assert.ok(one.crests.length > 0, 'a crossing becomes a crest run');
  let seen = -1;
  for (const crest of one.crests) {
    assert.ok(crest.start > seen, 'runs are ordered and do not overlap');
    assert.ok(crest.end >= crest.start);
    seen = crest.end;
    assert.ok(crest.width > 0, 'a crest has a width');
    assert.ok(crest.peak > one.threshold, 'a crest peaks above the threshold');
    assert.ok(crest.foam > 0 && crest.foam <= 1, 'foam strength stays normalized');
    assert.ok(crest.sheen.depth > 0, 'the wet sand keeps a sheen band');
    assert.equal(crest.sheen.strength, crest.foam);
  }

  const dry = foamCrest({ seed: 4, samples: 16, swell: 0, tide: 0.2, foam: 0.55 });
  assert.equal(dry.crests.length, 0, 'a flat sea crests no foam');
  assert.equal(dry.coverage, 0);

  const low = foamCrest({ tier: 'low', samples: 9999 });
  assert.equal(low.samples, 32, 'the tier caps the foam sample count');
  assert.equal(foamCrest({ sheen: 0 }).depth, 0);
  assert.throws(() => foamCrest({ foam: 'wet' }), TypeError);
  assert.throws(() => foamCrest({ samples: 0 }), TypeError);
});

test('createSurfRig is seeded, deterministic and advects', () => {
  const rig = createSurfRig({ seed: 3 });
  const start = rig.snapshot();
  assert.equal(start.time, 0);
  assert.equal(start.phase, 0);
  assert.equal(start.state, 'active');
  assert.equal(start.tier.quality, 'high');
  assert.equal(start.settings.seed, 3);
  assert.equal(start.field.count, 1024);
  assert.equal(start.foam.samples, 256);
  assert.equal(start.shore.tide, start.settings.tide);
  assert.equal(start.shore.sheen, start.settings.sheen);

  const a = rig.step(0.05);
  const b = rig.step(0.05);
  assert.ok(a.time > start.time);
  assert.ok(b.time > a.time);
  assert.ok(a.phase > start.phase, 'the swell phase advances');
  assert.notDeepEqual(a.field.points, start.field.points, 'the swell advects with time');

  const twin = createSurfRig({ seed: 3 });
  twin.step(0.05);
  assert.deepEqual(twin.snapshot(), a);

  const other = createSurfRig({ seed: 8 });
  assert.notDeepEqual(other.snapshot().field.points, start.field.points, 'the seed swells differently');
});

test('the rig holds a static shoreline, freezes and switches tier and settings', () => {
  const still = createSurfRig({ seed: 5, reducedMotion: true });
  const first = still.snapshot();
  still.step(1);
  const second = still.snapshot();
  assert.equal(second.time, 0);
  assert.equal(second.phase, 0);
  assert.equal(second.static, true);
  assert.deepEqual(second.field, first.field, 'a static shoreline does not advect');
  assert.deepEqual(second.foam, first.foam, 'a static shoreline does not crest');

  const rig = createSurfRig({ seed: 5, samples: 64 });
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
  assert.equal(low.field.count, 64, 'the rig keeps its own sample count under the tier cap');
  assert.equal(low.foam.samples, 32);
  assert.ok(low.settings.waves <= 2);

  const adjusted = rig.setSettings({ sheen: 0.9 });
  assert.equal(adjusted.settings.sheen, 0.9);
  assert.equal(adjusted.shore.sheen, 0.9);
  assert.equal(adjusted.settings.seed, 5);
  assert.throws(() => rig.setSettings({ swell: 'high' }), TypeError);
});

test('the rig resets, snapshots and disposes once', () => {
  const rig = createSurfRig({ seed: 9, samples: 48 });
  const start = rig.snapshot();
  rig.step(0.2);
  assert.notEqual(rig.snapshot().time, start.time);
  rig.reset();
  const reset = rig.snapshot();
  assert.equal(reset.time, 0);
  assert.equal(reset.phase, 0);
  assert.deepEqual(reset.field.points, start.field.points);

  rig.reset(12);
  assert.equal(rig.snapshot().settings.seed, 12);

  const done = rig.dispose();
  assert.equal(done.state, 'disposed');
  assert.equal(rig.dispose().state, 'disposed');
  assert.equal(rig.step(1).state, 'disposed');
});

test('the surf helpers stay off the default entry', () => {
  for (const name of [
    'resolveSurfTier', 'surfSettings', 'waveField', 'foamCrest', 'createSurfRig',
  ]) {
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default entry`);
  }
});
