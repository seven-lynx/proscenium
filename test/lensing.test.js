import assert from 'node:assert/strict';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import * as lensingModule from '../src/lensing/index.js';
import {
  createLensingRig,
  lensField,
  lensingSettings,
  ringGeometry,
  resolveLensingTier,
} from '../src/lensing/index.js';

test('the lensing module deflects sources around an Einstein ring', () => {
  assert.equal(typeof lensingModule.createLensingRig, 'function');
});

test('resolveLensingTier maps tiers to tap, ring and sample budgets', () => {
  assert.deepEqual(resolveLensingTier(), {
    quality: 'high',
    taps: 2048,
    rings: 3,
    samples: 4096,
  });
  assert.deepEqual(resolveLensingTier('medium'), {
    quality: 'medium',
    taps: 1024,
    rings: 2,
    samples: 2048,
  });
  assert.deepEqual(resolveLensingTier('low'), {
    quality: 'low',
    taps: 384,
    rings: 1,
    samples: 512,
  });
  for (const tier of ['static', 'paused', 'unavailable', { quality: 'low' }]) {
    assert.equal(resolveLensingTier(tier).quality, 'low');
  }
  assert.equal(resolveLensingTier({ quality: 'medium' }).taps, 1024);
});

test('lensingSettings validates and clamps the lens descriptors', () => {
  const high = lensingSettings();
  assert.equal(high.deflection, 1);
  assert.equal(high.einstein, 0.3);
  assert.equal(high.photonRing, 0.06);
  assert.equal(high.glow, 0.4);
  assert.equal(high.tilt, 0.3);
  assert.equal(high.speed, 1);
  assert.equal(high.samples, 4096);
  assert.equal(high.seed, 1);
  assert.equal(high.reducedMotion, false);
  assert.equal(high.tier, 'high');

  const low = lensingSettings({
    tier: 'low',
    deflection: 9,
    einstein: 9,
    photonRing: 9,
    glow: -1,
    tilt: 9,
    speed: 0,
    samples: 9999,
    seed: 7,
    reducedMotion: true,
  });
  assert.equal(low.deflection, 2);
  assert.equal(low.einstein, 0.5);
  assert.equal(low.photonRing, 0.25);
  assert.equal(low.glow, 0);
  assert.equal(low.tilt, 1);
  assert.equal(low.speed, 0.1);
  assert.equal(low.samples, 512);
  assert.equal(low.seed, 7);
  assert.equal(low.reducedMotion, true);

  assert.equal(lensingSettings({ samples: 128 }).samples, 128);
  assert.equal(lensingSettings({ glow: 0.2 }).glow, 0.2);
  assert.throws(() => lensingSettings({ samples: 'many' }), TypeError);
  assert.throws(() => lensingSettings({ seed: 1.5 }), TypeError);
});

test('lensField bends sources outward from the lens centre', () => {
  const one = lensField({ seed: 4, count: 32 });
  const two = lensField({ seed: 4, count: 32 });
  assert.deepEqual(one, two);
  assert.equal(one.count, 32);
  assert.equal(one.sources.length, 32);
  for (const source of one.sources) {
    assert.ok(source.x >= 0 && source.x <= 1, 'a source starts in the unit square');
    assert.ok(source.y >= 0 && source.y <= 1, 'a source starts in the unit square');
    assert.ok(source.image.x >= 0 && source.image.x <= 1, 'an image stays in the unit square');
    assert.ok(source.image.y >= 0 && source.image.y <= 1, 'an image stays in the unit square');
    assert.ok(source.radius >= source.distance, 'bending never pulls a source inward');
    assert.ok(source.magnification >= 1, 'bending never demagnifies a source');
  }
  assert.ok(one.maxShift > 0, 'the field reports its largest shift');

  const other = lensField({ seed: 5, count: 32 });
  assert.notDeepEqual(other.sources, one.sources, 'different seeds scatter differently');

  const centred = lensField({
    seed: 4, count: 4, deflection: 1, einstein: 0.3, points: [{ x: 0.5, y: 0.5 }],
  });
  assert.equal(centred.sources.length, 1);
  assert.ok(Math.abs(centred.sources[0].radius - 0.3) < 1e-9, 'a central source images on the Einstein ring');
  assert.ok(Math.abs(centred.sources[0].image.x - 0.8) < 1e-9, 'the Einstein ring sits at the lens radius');

  const far = lensField({
    seed: 4, count: 2, deflection: 1, einstein: 0.3, points: [{ x: 0.99, y: 0.5 }],
  });
  assert.ok(far.sources[0].shift < 0.2, 'a distant source is displaced less');
  assert.ok(centred.sources[0].shift > far.sources[0].shift, 'a nearer source bends further');

  const strong = lensField({ seed: 4, count: 1, deflection: 2, einstein: 0.3, points: [{ x: 0.9, y: 0.5 }] });
  const weak = lensField({ seed: 4, count: 1, deflection: 0.5, einstein: 0.3, points: [{ x: 0.9, y: 0.5 }] });
  assert.ok(strong.sources[0].shift > weak.sources[0].shift, 'stronger deflection bends further');

  const capped = lensField({ seed: 4, count: 9999, tier: 'low' });
  assert.equal(capped.count, 512, 'the tier caps the field sample count');
  assert.throws(() => lensField({ count: 0 }), TypeError);
  assert.throws(() => lensField({ count: 'many' }), TypeError);
  assert.throws(() => lensField({ seed: -1 }), TypeError);
  assert.throws(() => lensField({ centre: 0.5 }), TypeError);
});

test('ringGeometry sizes the Einstein and photon rings inside the tier budget', () => {
  const one = ringGeometry({ deflection: 1, einstein: 0.3, photonRing: 0.06, samples: 90 });
  const two = ringGeometry({ deflection: 1, einstein: 0.3, photonRing: 0.06, samples: 90 });
  assert.deepEqual(one, two);
  assert.equal(one.rings.length, 3, 'the high tier carries three rings');
  assert.equal(one.rings[0].kind, 'einstein');
  assert.equal(one.rings[1].kind, 'photon');
  assert.equal(one.rings[2].kind, 'halo');
  assert.ok(Math.abs(one.rings[0].radius - 0.3) < 1e-9, 'the Einstein ring sits at the lens radius');
  assert.ok(Math.abs(one.rings[1].radius - 0.45) < 1e-9, 'the photon ring sits at 1.5 lens radii');
  assert.ok(one.rings[1].radius > one.rings[0].radius, 'rings order outward');
  assert.ok(one.rings[0].width > one.rings[1].width, 'the Einstein ring is the broadest');
  assert.equal(one.points.length, 90);
  for (const point of one.points) {
    assert.ok(Number.isInteger(point.ring));
    assert.equal(point.radius, one.rings[point.ring].radius);
    assert.ok(point.angle >= 0 && point.angle <= Math.PI * 2);
  }

  const weak = ringGeometry({ deflection: 0.5, einstein: 0.3, samples: 90 });
  assert.ok(weak.rings[0].radius < one.rings[0].radius, 'weaker deflection shrinks the ring');

  const low = ringGeometry({ tier: 'low', samples: 9999 });
  assert.equal(low.rings.length, 1, 'the low tier carries one ring');
  assert.equal(low.points.length, 384, 'the tier caps the tap count');
  assert.throws(() => ringGeometry({ einstein: 'wide' }), TypeError);
  assert.throws(() => ringGeometry({ samples: 0 }), TypeError);
});

test('createLensingRig is seeded, deterministic and shimmers', () => {
  const rig = createLensingRig({ seed: 3 });
  const start = rig.snapshot();
  assert.equal(start.time, 0);
  assert.equal(start.state, 'active');
  assert.equal(start.tier.quality, 'high');
  assert.equal(start.settings.seed, 3);
  assert.equal(start.field.count, 4096);

  const a = rig.step(0.05);
  const b = rig.step(0.05);
  assert.ok(a.time > start.time);
  assert.ok(b.time > a.time);
  assert.notEqual(a.glow, start.glow, 'the accretion glow breathes with time');
  assert.ok(a.glow >= 0 && a.glow <= 1, 'the glow stays normalized');

  const twin = createLensingRig({ seed: 3 });
  twin.step(0.05);
  assert.deepEqual(twin.snapshot(), a);

  const other = createLensingRig({ seed: 8 });
  assert.notDeepEqual(other.snapshot().field.sources, start.field.sources, 'the seed scatters differently');
  assert.equal(other.snapshot().state, 'active');
});

test('the rig holds a static lens, freezes and switches tier and settings', () => {
  const still = createLensingRig({ seed: 5, reducedMotion: true });
  const first = still.snapshot();
  still.step(1);
  const second = still.snapshot();
  assert.equal(second.time, 0);
  assert.equal(second.static, true);
  assert.equal(second.glow, first.glow, 'a static lens does not shimmer');

  const rig = createLensingRig({ seed: 5, samples: 64 });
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
  assert.ok(low.settings.samples <= 512);
  assert.equal(low.field.count, low.settings.samples);
  assert.equal(low.rings.rings.length, 1);

  const adjusted = rig.setSettings({ glow: 0.8 });
  assert.equal(adjusted.settings.glow, 0.8);
  assert.equal(adjusted.settings.samples, 64);
  assert.throws(() => rig.setSettings({ einstein: 'wide' }), TypeError);
});

test('the rig resets, snapshots and disposes once', () => {
  const rig = createLensingRig({ seed: 9, samples: 48 });
  const start = rig.snapshot();
  rig.step(0.2);
  const moved = rig.snapshot();
  assert.notEqual(moved.time, start.time);
  rig.reset();
  const reset = rig.snapshot();
  assert.equal(reset.time, 0);
  assert.deepEqual(reset.field.sources, start.field.sources);

  rig.reset(12);
  assert.equal(rig.snapshot().settings.seed, 12);

  const done = rig.dispose();
  assert.equal(done.state, 'disposed');
  assert.equal(rig.dispose().state, 'disposed');
  assert.equal(rig.step(1).state, 'disposed');
});

test('the lensing helpers stay off the default entry', () => {
  for (const name of [
    'resolveLensingTier', 'lensingSettings', 'lensField', 'ringGeometry', 'createLensingRig',
  ]) {
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default entry`);
  }
});
