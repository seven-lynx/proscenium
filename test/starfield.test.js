import assert from 'node:assert/strict';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import * as starfieldModule from '../src/starfield/index.js';
import {
  createStarfieldRig,
  parallaxLayers,
  starfieldSettings,
  starDistribution,
  resolveStarfieldTier,
} from '../src/starfield/index.js';

test('the starfield module distributes stars across parallax depth layers', () => {
  assert.equal(typeof starfieldModule.createStarfieldRig, 'function');
});

test('resolveStarfieldTier maps tiers to star, layer and sample budgets', () => {
  assert.deepEqual(resolveStarfieldTier(), {
    quality: 'high',
    stars: 1200,
    layers: 4,
    samples: 4800,
  });
  assert.deepEqual(resolveStarfieldTier('medium'), {
    quality: 'medium',
    stars: 640,
    layers: 3,
    samples: 1920,
  });
  assert.deepEqual(resolveStarfieldTier('low'), {
    quality: 'low',
    stars: 240,
    layers: 2,
    samples: 480,
  });
  for (const tier of ['static', 'paused', 'unavailable', { quality: 'low' }]) {
    assert.equal(resolveStarfieldTier(tier).quality, 'low');
  }
  assert.equal(resolveStarfieldTier({ quality: 'medium' }).stars, 640);
});

test('starfieldSettings validates and clamps stars, layers and twinkle', () => {
  const high = starfieldSettings();
  assert.equal(high.stars, 1200);
  assert.equal(high.layers, 4);
  assert.equal(high.depth, 1);
  assert.equal(high.parallax, 1);
  assert.equal(high.twinkle, 0.4);
  assert.equal(high.speed, 1);
  assert.equal(high.exposure, 1);
  assert.equal(high.nebula, 0.3);
  assert.equal(high.seed, 1);
  assert.equal(high.reducedMotion, false);
  assert.equal(high.tier, 'high');

  const low = starfieldSettings({
    tier: 'low',
    stars: 9999,
    layers: 9,
    depth: 9,
    parallax: 9,
    twinkle: 9,
    speed: 0,
    exposure: 9,
    nebula: -1,
    seed: 7,
    reducedMotion: true,
  });
  assert.equal(low.stars, 240);
  assert.equal(low.layers, 2);
  assert.equal(low.depth, 1);
  assert.equal(low.parallax, 2);
  assert.equal(low.twinkle, 1);
  assert.equal(low.speed, 0.1);
  assert.equal(low.exposure, 2);
  assert.equal(low.nebula, 0);
  assert.equal(low.seed, 7);
  assert.equal(low.reducedMotion, true);

  assert.equal(starfieldSettings({ stars: 300 }).stars, 300);
  assert.equal(starfieldSettings({ twinkle: 0.2 }).twinkle, 0.2);
  assert.throws(() => starfieldSettings({ stars: 'many' }), TypeError);
  assert.throws(() => starfieldSettings({ seed: 1.5 }), TypeError);
});

test('starDistribution is seeded, deterministic and tier bounded', () => {
  const one = starDistribution({ seed: 4, count: 32, layers: 4 });
  const two = starDistribution({ seed: 4, count: 32, layers: 4 });
  assert.deepEqual(one, two);
  assert.equal(one.count, 32);
  assert.equal(one.stars.length, 32);
  for (const star of one.stars) {
    assert.ok(star.x >= 0 && star.x <= 1, 'x stays in the unit square');
    assert.ok(star.y >= 0 && star.y <= 1, 'y stays in the unit square');
    assert.ok(star.depth > 0 && star.depth <= 1, 'depth stays inside the far plane');
    assert.ok(star.magnitude >= 0 && star.magnitude <= 1, 'magnitude stays normalized');
    assert.ok(star.phase >= 0 && star.phase <= Math.PI * 2, 'phase stays inside one turn');
    assert.ok(Number.isInteger(star.band) && star.band >= 0 && star.band < 4, 'band is a layer');
  }

  const other = starDistribution({ seed: 5, count: 32, layers: 4 });
  assert.notDeepEqual(other.stars, one.stars, 'different seeds scatter differently');

  const capped = starDistribution({ seed: 4, count: 9999, layers: 9, tier: 'low' });
  assert.equal(capped.count, 240, 'the tier caps the star count');
  assert.equal(capped.layers, 2, 'the tier caps the layer count');

  assert.throws(() => starDistribution({ count: 0 }), TypeError);
  assert.throws(() => starDistribution({ count: 'many' }), TypeError);
  assert.throws(() => starDistribution({ seed: -1 }), TypeError);
});

test('parallaxLayers groups stars by depth band and scales their offsets', () => {
  const one = parallaxLayers({
    seed: 6, count: 40, layers: 4, focus: 0.5, strength: 1,
  });
  const two = parallaxLayers({
    seed: 6, count: 40, layers: 4, focus: 0.5, strength: 1,
  });
  assert.deepEqual(one, two);
  assert.equal(one.layers, 4);
  assert.equal(one.count, 40);
  assert.equal(one.bands.length, 4);
  let total = 0;
  for (const band of one.bands) {
    total += band.count;
    assert.equal(band.count, band.stars.length);
    assert.ok(Math.abs(band.offset) <= 1, 'the offset stays inside one screen width');
    for (const star of band.stars) {
      assert.ok(star.x >= 0 && star.x < 1, 'projected x wraps into the unit square');
      assert.equal(star.band, band.index, 'a star stays in its own band');
    }
  }
  assert.equal(total, 40, 'every star lands in exactly one band');

  const near = Math.abs(one.bands[0].offset);
  const far = Math.abs(one.bands[3].offset);
  assert.ok(near > far, 'nearer layers travel further than far layers');

  const still = parallaxLayers({
    seed: 6, count: 40, layers: 4, focus: 0, strength: 1,
  });
  for (const band of still.bands) assert.equal(band.offset, 0, 'no focus means no offset');

  const capped = parallaxLayers({ seed: 6, count: 9999, layers: 9, tier: 'low' });
  assert.equal(capped.layers, 2, 'the tier caps the layer count');
  assert.equal(capped.count, 240, 'the tier caps the star count');
  assert.throws(() => parallaxLayers({ focus: 'ahead' }), TypeError);
  assert.throws(() => parallaxLayers({ layers: 0 }), TypeError);
});

test('createStarfieldRig is seeded, deterministic and drifts', () => {
  const rig = createStarfieldRig({ seed: 3 });
  const start = rig.snapshot();
  assert.equal(start.time, 0);
  assert.equal(start.state, 'active');
  assert.equal(start.tier.quality, 'high');
  assert.equal(start.settings.seed, 3);
  assert.equal(start.sky.count, 1200);

  const a = rig.step(0.05);
  const b = rig.step(0.05);
  assert.ok(a.time > start.time);
  assert.ok(b.time > a.time);
  assert.ok(a.sky.drift > 0, 'the sky drifts with time');
  for (const star of a.sky.stars) {
    assert.ok(star.alpha >= 0 && star.alpha <= 1, 'twinkle stays normalized');
  }

  const twin = createStarfieldRig({ seed: 3 });
  twin.step(0.05);
  assert.deepEqual(twin.snapshot(), a);

  const other = createStarfieldRig({ seed: 8 });
  assert.notDeepEqual(other.snapshot().sky.stars, start.sky.stars, 'the seed scatters differently');
  assert.equal(other.snapshot().state, 'active');
});

test('the rig freezes under reduced motion, pause, tier and settings switches', () => {
  const still = createStarfieldRig({ seed: 5, reducedMotion: true });
  const first = still.snapshot();
  still.step(1);
  const second = still.snapshot();
  assert.equal(second.time, 0);
  assert.equal(second.static, true);
  assert.deepEqual(second.sky.stars, first.sky.stars, 'a static sky does not twinkle');

  const rig = createStarfieldRig({ seed: 5, stars: 64, layers: 2 });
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
  assert.ok(low.settings.stars <= 240);
  assert.ok(low.settings.layers <= 2);
  assert.equal(low.sky.count, low.settings.stars);

  const adjusted = rig.setSettings({ twinkle: 0.8 });
  assert.equal(adjusted.settings.twinkle, 0.8);
  assert.equal(adjusted.settings.stars, 64);
  const focused = rig.setFocus(0.5);
  assert.equal(focused.focus, 0.5);
  assert.throws(() => rig.setFocus('ahead'), TypeError);
});

test('the rig resets, snapshots and disposes once', () => {
  const rig = createStarfieldRig({ seed: 9, stars: 48, layers: 2 });
  const start = rig.snapshot();
  rig.step(0.2);
  rig.setFocus(0.4);
  const moved = rig.snapshot();
  assert.notEqual(moved.time, start.time);
  rig.reset();
  const reset = rig.snapshot();
  assert.equal(reset.time, 0);
  assert.equal(reset.focus, 0);
  assert.deepEqual(reset.sky.stars, start.sky.stars);

  rig.reset(12);
  assert.equal(rig.snapshot().settings.seed, 12);

  const done = rig.dispose();
  assert.equal(done.state, 'disposed');
  assert.equal(rig.dispose().state, 'disposed');
  assert.equal(rig.step(1).state, 'disposed');
});

test('the starfield helpers stay off the default entry', () => {
  for (const name of [
    'resolveStarfieldTier', 'starfieldSettings', 'starDistribution', 'parallaxLayers',
    'createStarfieldRig',
  ]) {
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default entry`);
  }
});
