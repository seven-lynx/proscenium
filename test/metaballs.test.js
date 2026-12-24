import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  METABALLS_GLSL,
  METABALLS_GLSL_SHA256,
  blobSurface,
  createMetaballsRig,
  metaballField,
  metaballsSettings,
  metaballsSnippet,
  resolveMetaballsTier,
} from '../src/metaballs/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveMetaballsTier maps tiers to stable blob, candidate, grid and resolution budgets', () => {
  assert.deepEqual(resolveMetaballsTier(), {
    quality: 'high',
    maxBlobs: 32,
    maxCandidates: 2048,
    gridResolution: 64,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveMetaballsTier('medium'), {
    quality: 'medium',
    maxBlobs: 16,
    maxCandidates: 512,
    gridResolution: 32,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveMetaballsTier('low'), {
    quality: 'low',
    maxBlobs: 8,
    maxCandidates: 64,
    gridResolution: 16,
    resolution: 512,
    enabled: true,
  });
  assert.equal(resolveMetaballsTier({ tier: 'medium' }).maxBlobs, 16);
  assert.equal(resolveMetaballsTier({ quality: 'low' }).gridResolution, 16);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveMetaballsTier(tier).quality, 'low');
    assert.equal(resolveMetaballsTier(tier).maxCandidates, 64);
  }
  assert.equal(resolveMetaballsTier('unknown').quality, 'high');
  assert.notEqual(resolveMetaballsTier('high'), resolveMetaballsTier('high'));
});

test('metaballsSettings validates and clamps the metaball descriptors', () => {
  assert.deepEqual(metaballsSettings(), {
    threshold: 0.6,
    stiffness: 1,
    radius: 0.35,
    smoothing: 0.5,
    wobble: 0.2,
    speed: 0.6,
    seed: 1,
  });
  assert.deepEqual(metaballsSettings({
    threshold: 1.2,
    stiffness: 2,
    radius: 0.5,
    smoothing: 0.25,
    wobble: 0.75,
    speed: -1.5,
    seed: 7,
  }), {
    threshold: 1.2,
    stiffness: 2,
    radius: 0.5,
    smoothing: 0.25,
    wobble: 0.75,
    speed: -1.5,
    seed: 7,
  });
  assert.equal(metaballsSettings({ threshold: 0 }).threshold, 0.05);
  assert.equal(metaballsSettings({ threshold: 99 }).threshold, 4);
  assert.equal(metaballsSettings({ stiffness: 0 }).stiffness, 0.1);
  assert.equal(metaballsSettings({ stiffness: 99 }).stiffness, 4);
  assert.equal(metaballsSettings({ radius: 0 }).radius, 0.02);
  assert.equal(metaballsSettings({ radius: 99 }).radius, 1);
  assert.equal(metaballsSettings({ smoothing: -1 }).smoothing, 0);
  assert.equal(metaballsSettings({ smoothing: 2 }).smoothing, 1);
  assert.equal(metaballsSettings({ wobble: -1 }).wobble, 0);
  assert.equal(metaballsSettings({ wobble: 2 }).wobble, 1);
  assert.equal(metaballsSettings({ speed: -99 }).speed, -8);
  assert.equal(metaballsSettings({ speed: 99 }).speed, 8);
  assert.equal(metaballsSettings({ seed: 0 }).seed, 1);
  assert.equal(metaballsSettings({ seed: 99999999999 }).seed, 2147483647);
  assert.equal(metaballsSettings({ seed: 1.4 }).seed, 1);
  assert.equal(metaballsSettings({ seed: 2.6 }).seed, 3);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => metaballsSettings(bad), TypeError);
  }
  for (const key of ['threshold', 'stiffness', 'radius', 'smoothing', 'wobble', 'speed', 'seed']) {
    assert.throws(() => metaballsSettings({ [key]: '1' }), TypeError);
    assert.throws(() => metaballsSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => metaballsSettings({ [key]: Infinity }), TypeError);
  }
});

test('metaballField evaluates the implicit field, radius, stiffness and threshold', () => {
  const near = metaballField([0, 0], [[0, 0]]);
  assert.equal(near.tier, 'high');
  assert.equal(near.value, 122499.99999999999);
  assert.equal(near.threshold, 0.6);
  assert.equal(near.inside, true);
  assert.equal(near.alpha, 1);
  assert.equal(near.count, 1);
  assert.equal(near.requested, 1);
  assert.equal(near.capped, false);
  assert.equal(near.maxBlobs, 32);

  const far = metaballField([1, 1], [[0, 0]]);
  close(far.value, 0.0612499693750153);
  assert.equal(far.inside, false);
  assert.equal(far.alpha, 0);

  close(metaballField([0.45, 0], [[0, 0]]).value, 0.604935284270201);
  assert.equal(metaballField([0.45, 0], [[0, 0]]).inside, true);
  close(metaballField([0.45, 0], [[0, 0]], { stiffness: 2 }).value, 0.365946698155069);
  assert.equal(metaballField([0.45, 0], [[0, 0]], { stiffness: 2 }).inside, false);
  close(metaballField([0.5, 0], [[0, 0]]).value, 0.48999804000784);
  assert.equal(metaballField([0.5, 0], [[0, 0]]).inside, false);
  assert.equal(metaballField([0.5, 0], [[0, 0]], { radius: 0.6 }).inside, true);

  const doubled = metaballField([0.5, 0], [{ x: 0, y: 0, r: 2 }]);
  assert.ok(doubled.value > 1.9);
  assert.equal(doubled.inside, true);
  assert.equal(metaballField([0, 0], [{ x: 0, y: 0, strength: 0 }]).value, 0);
  assert.equal(metaballField([0, 0], [[0, 0, 1, 0]]).inside, false);

  const soft = metaballField([0.45, 0], [[0, 0]], { smoothing: 0 });
  assert.ok(soft.alpha > 0.5 && soft.alpha < 1);
  const blurred = metaballField([0.45, 0], [[0, 0]], { smoothing: 1 });
  assert.ok(blurred.alpha > 0.5 && blurred.alpha < soft.alpha);
});

test('metaballField caps blobs by the tier budget and validates its input', () => {
  const far = Array.from({ length: 8 }, () => [2, 2]);
  const blobs = [...far, [0, 0]];
  const low = metaballField([0, 0], blobs, { tier: 'low' });
  assert.equal(low.tier, 'low');
  assert.equal(low.count, 8);
  assert.equal(low.requested, 9);
  assert.equal(low.capped, true);
  assert.equal(low.maxBlobs, 8);
  assert.equal(low.inside, false);
  assert.ok(low.value < 0.2);

  const high = metaballField([0, 0], blobs);
  assert.equal(high.count, 9);
  assert.equal(high.capped, false);
  assert.equal(high.inside, true);

  assert.throws(() => metaballField([0, 0], null), TypeError);
  assert.throws(() => metaballField([0, 0], 'x'), TypeError);
  assert.throws(() => metaballField(null, []), TypeError);
  assert.throws(() => metaballField([0], []), TypeError);
  assert.throws(() => metaballField({ x: '0', y: 0 }, []), TypeError);
  assert.throws(() => metaballField([0, 0], [[0, 0], null]), TypeError);
  assert.throws(() => metaballField([0, 0], [[0, 0], {}]), TypeError);
  assert.throws(() => metaballField([0, 0], [[0, 0, 0]]), TypeError);
  assert.throws(() => metaballField([0, 0], [[0, 0, 1, -1]]), TypeError);
  assert.throws(() => metaballField([0, 0], [], null), TypeError);
  assert.throws(() => metaballField([0, 0], [], { threshold: '0.6' }), TypeError);
});

test('blobSurface extracts a contour bounded by tier resolution, bounds and candidates', () => {
  const single = blobSurface([[0, 0]], { tier: 'low' });
  assert.equal(single.tier, 'low');
  assert.equal(single.resolution, 16);
  assert.equal(single.gridResolution, 16);
  assert.equal(single.maxCandidates, 64);
  assert.equal(single.threshold, 0.6);
  assert.equal(single.blobs, 1);
  assert.equal(single.requestedBlobs, 1);
  assert.equal(single.blobsCapped, false);
  assert.equal(single.capped, false);
  assert.ok(single.count > 0);
  assert.equal(single.segments.length, single.count);
  for (const segment of single.segments) {
    for (const value of [segment.x1, segment.y1, segment.x2, segment.y2]) {
      assert.ok(Number.isFinite(value));
      assert.ok(value >= -1 && value <= 1);
    }
  }

  const empty = blobSurface([[3, 3]], { tier: 'low' });
  assert.equal(empty.count, 0);
  assert.equal(empty.capped, false);

  const cappedResolution = blobSurface([[0, 0]], { tier: 'low', resolution: 999 });
  assert.equal(cappedResolution.resolution, 16);
  const smallResolution = blobSurface([[0, 0]], { tier: 'low', resolution: 4 });
  assert.equal(smallResolution.resolution, 4);
  assert.ok(smallResolution.count > 0);
  assert.ok(smallResolution.count <= 32);

  const bounds = { minX: -0.5, minY: -0.5, maxX: 0.5, maxY: 0.5 };
  const framed = blobSurface([[0, 0]], { tier: 'low', bounds });
  assert.deepEqual(framed.bounds, bounds);
  for (const segment of framed.segments) {
    for (const value of [segment.x1, segment.y1, segment.x2, segment.y2]) {
      assert.ok(value >= -0.5 && value <= 0.5);
    }
  }

  const ring = Array.from({ length: 8 }, (_, index) => {
    const angle = (index / 8) * Math.PI * 2;
    return [Math.cos(angle) * 0.65, Math.sin(angle) * 0.65, 0.6];
  });
  const capped = blobSurface(ring, { tier: 'low', threshold: 0.9 });
  assert.equal(capped.count, 64);
  assert.equal(capped.capped, true);
  assert.equal(capped.segments.length, 64);

  const many = Array.from({ length: 10 }, (_, index) => [index * 0.1 - 0.5, 0, 0.4]);
  const blobLimited = blobSurface(many, { tier: 'low' });
  assert.equal(blobLimited.blobs, 8);
  assert.equal(blobLimited.requestedBlobs, 10);
  assert.equal(blobLimited.blobsCapped, true);

  assert.throws(() => blobSurface(null), TypeError);
  assert.throws(() => blobSurface('x'), TypeError);
  assert.throws(() => blobSurface([], null), TypeError);
  assert.throws(() => blobSurface([], { resolution: '8' }), TypeError);
  assert.throws(() => blobSurface([], { bounds: null }), TypeError);
  assert.throws(() => blobSurface([], { bounds: { minX: 1, minY: 0, maxX: 1, maxY: 1 } }), TypeError);
  assert.throws(() => blobSurface([], { bounds: { minX: 0, minY: 2, maxX: 1, maxY: 1 } }), TypeError);
  assert.throws(() => blobSurface([[0, 0], 'bad']), TypeError);
});

test('createMetaballsRig holds a static pose under reduced motion and freezes when hidden', () => {
  const rig = createMetaballsRig();
  const snapshot = rig.snapshot();
  assert.equal(snapshot.tier, 'high');
  assert.equal(snapshot.maxBlobs, 32);
  assert.equal(snapshot.maxCandidates, 2048);
  assert.equal(snapshot.gridResolution, 64);
  assert.equal(snapshot.resolution, 2048);
  assert.equal(snapshot.threshold, 0.6);
  assert.equal(snapshot.stiffness, 1);
  assert.equal(snapshot.radius, 0.35);
  assert.equal(snapshot.smoothing, 0.5);
  assert.equal(snapshot.wobble, 0.2);
  assert.equal(snapshot.speed, 0.6);
  assert.equal(snapshot.seed, 1);
  assert.equal(snapshot.count, 6);
  assert.equal(snapshot.requestedCount, 6);
  assert.equal(snapshot.countCapped, false);
  assert.equal(snapshot.time, 0);
  assert.equal(snapshot.reducedMotion, false);
  assert.equal(snapshot.visible, true);
  assert.equal(snapshot.frozen, false);
  assert.equal(snapshot.updates, 0);
  assert.equal(rig.pose().length, 6);
  assert.deepEqual(rig.pose(), rig.pose());
  const initial = rig.pose().map((blob) => ({ ...blob }));

  const moved = rig.update(0.05);
  close(moved.time, 0.03);
  assert.equal(moved.updates, 1);
  assert.notDeepEqual(rig.pose(), initial);

  const clamped = rig.update(1);
  close(clamped.time, 0.06);
  assert.equal(clamped.updates, 2);

  const staticPose = rig.reset();
  assert.equal(staticPose.time, 0);
  assert.equal(staticPose.updates, 0);
  const rest = rig.pose().map((blob) => ({ ...blob }));
  const held = rig.update(0.05, { reducedMotion: true });
  assert.equal(held.reducedMotion, true);
  assert.equal(held.frozen, true);
  assert.equal(held.time, 0);
  assert.equal(held.updates, 0);
  assert.deepEqual(rig.pose(), rest);

  const hidden = rig.update(0.05, { reducedMotion: false, visible: false });
  assert.equal(hidden.visible, false);
  assert.equal(hidden.frozen, true);
  assert.equal(hidden.time, 0);
  assert.equal(hidden.updates, 0);
  assert.deepEqual(rig.pose(), rest);

  const resumed = rig.update(0.05, { visible: true });
  assert.equal(resumed.frozen, false);
  close(resumed.time, 0.03);
  assert.equal(resumed.updates, 1);
  assert.notDeepEqual(rig.pose(), rest);

  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(Number.NaN, {}), TypeError);
  assert.throws(() => rig.update('0', {}), TypeError);
  assert.throws(() => rig.update(0, 'args'), TypeError);
  assert.throws(() => rig.update(0, []), TypeError);
  assert.throws(() => rig.update(0, { reducedMotion: 'no' }), TypeError);
  assert.throws(() => rig.update(0, { visible: 1 }), TypeError);
  assert.throws(() => rig.update(0, { time: '0' }), TypeError);
  assert.throws(() => createMetaballsRig(null), TypeError);
  assert.throws(() => createMetaballsRig({ count: '6' }), TypeError);
  assert.throws(() => createMetaballsRig({ tier: 'low', count: Number.NaN }), TypeError);
});

test('createMetaballsRig switches tier, settings and count and exposes field and surface helpers', () => {
  const rig = createMetaballsRig({ tier: 'low', count: 12, settings: { seed: 2 } });
  const capped = rig.snapshot();
  assert.equal(capped.tier, 'low');
  assert.equal(capped.count, 8);
  assert.equal(capped.requestedCount, 12);
  assert.equal(capped.countCapped, true);
  assert.equal(capped.seed, 2);
  assert.equal(rig.pose().length, 8);

  const pose = rig.pose();
  const field = rig.field([pose[0].x, pose[0].y]);
  assert.equal(field.tier, 'low');
  assert.equal(field.count, 8);
  assert.equal(field.inside, true);

  const surface = rig.surface({ resolution: 8 });
  assert.equal(surface.tier, 'low');
  assert.equal(surface.resolution, 8);
  assert.ok(Array.isArray(surface.segments));

  const before = rig.pose().map((blob) => blob.x);
  const switched = rig.update(0.05, {
    tier: 'medium',
    count: 4,
    settings: { threshold: 0.8, seed: 5, speed: 1.2 },
  });
  assert.equal(switched.tier, 'medium');
  assert.equal(switched.count, 4);
  assert.equal(switched.requestedCount, 4);
  assert.equal(switched.countCapped, false);
  assert.equal(switched.threshold, 0.8);
  assert.equal(switched.seed, 5);
  assert.equal(switched.speed, 1.2);
  assert.equal(rig.pose().length, 4);
  close(switched.time, 0.06);
  assert.notDeepEqual(rig.pose().map((blob) => blob.x), before);

  const reseeded = rig.setSettings({ seed: 9 });
  assert.equal(reseeded.seed, 9);
  rig.reset();
  const after = rig.pose();
  const single = rig.update(0.05, { reducedMotion: true });
  assert.equal(single.time, 0);
  assert.deepEqual(rig.pose(), after);

  const snippet = rig.snippet();
  assert.equal(snippet.name, 'metaballs');
  assert.equal(snippet.tier, 'medium');
  assert.equal(snippet.seed, 9);
  assert.equal(snippet.count, 4);
  assert.equal(snippet.reducedMotion, true);

  const low = rig.setTier('low');
  assert.equal(low.maxBlobs, 8);
  assert.equal(rig.maxBlobs, 8);
  assert.equal(rig.update(0, { count: 64 }).count, 8);
  assert.equal(rig.snapshot().requestedCount, 64);
  assert.equal(rig.snapshot().countCapped, true);

  assert.throws(() => rig.setSettings({ seed: '9' }), TypeError);
  assert.throws(() => rig.update(0, { settings: [] }), TypeError);
  assert.throws(() => rig.update(0, { settings: { threshold: 'x' } }), TypeError);
  assert.throws(() => rig.update(0, { count: '4' }), TypeError);
  assert.throws(() => rig.field([0, 0], null), TypeError);
  assert.throws(() => rig.surface(null), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('metaballsSnippet returns tier defines, uniforms and a pinned MIT shader hash', () => {
  assert.throws(() => metaballsSnippet(null), TypeError);
  assert.throws(() => metaballsSnippet([]), TypeError);
  assert.throws(() => metaballsSnippet({ threshold: '0.6' }), TypeError);
  assert.throws(() => metaballsSnippet({ count: '6' }), TypeError);
  assert.throws(() => metaballsSnippet({ reducedMotion: 'no' }), TypeError);
  assert.throws(() => metaballsSnippet({ time: '0' }), TypeError);

  const snippet = metaballsSnippet();
  assert.equal(snippet.name, 'metaballs');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.fragment, METABALLS_GLSL);
  assert.equal(snippet.sha256, METABALLS_GLSL_SHA256);
  assert.equal(snippet.maxBlobs, 32);
  assert.equal(snippet.maxCandidates, 2048);
  assert.equal(snippet.gridResolution, 64);
  assert.equal(snippet.resolution, 2048);
  assert.equal(snippet.threshold, 0.6);
  assert.equal(snippet.stiffness, 1);
  assert.equal(snippet.radius, 0.35);
  assert.equal(snippet.smoothing, 0.5);
  assert.equal(snippet.wobble, 0.2);
  assert.equal(snippet.speed, 0.6);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.count, 6);
  assert.equal(snippet.requestedCount, 6);
  assert.equal(snippet.countCapped, false);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.deepEqual(snippet.defines, {
    METABALLS_MAX_BLOBS: 32,
    METABALLS_MAX_CANDIDATES: 2048,
    METABALLS_GRID_RESOLUTION: 64,
    METABALLS_RESOLUTION: 2048,
    METABALLS_THRESHOLD: 0.6,
    METABALLS_STIFFNESS: 1,
    METABALLS_RADIUS: 0.35,
    METABALLS_SMOOTHING: 0.5,
    METABALLS_WOBBLE: 0.2,
    METABALLS_SPEED: 0.6,
    METABALLS_SEED: 1,
    METABALLS_COUNT: 6,
  });
  assert.equal(snippet.uniforms.uThreshold.value, 0.6);
  assert.equal(snippet.uniforms.uStiffness.value, 1);
  assert.equal(snippet.uniforms.uRadius.value, 0.35);
  assert.equal(snippet.uniforms.uSmoothing.value, 0.5);
  assert.equal(snippet.uniforms.uWobble.value, 0.2);
  assert.equal(snippet.uniforms.uSpeed.value, 0.6);
  assert.equal(snippet.uniforms.uTime.value, 0);
  assert.equal(snippet.uniforms.uCount.value, 6);
  assert.equal(snippet.uniforms.uReducedMotion.value, 0);

  const low = metaballsSnippet({
    tier: 'low',
    threshold: 1.2,
    stiffness: 2,
    radius: 0.5,
    smoothing: 0.25,
    wobble: 0.75,
    speed: -1.5,
    seed: 7,
    count: 20,
    reducedMotion: true,
    time: 2,
  });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxBlobs, 8);
  assert.equal(low.maxCandidates, 64);
  assert.equal(low.gridResolution, 16);
  assert.equal(low.resolution, 512);
  assert.equal(low.count, 8);
  assert.equal(low.requestedCount, 20);
  assert.equal(low.countCapped, true);
  assert.deepEqual(low.defines, {
    METABALLS_MAX_BLOBS: 8,
    METABALLS_MAX_CANDIDATES: 64,
    METABALLS_GRID_RESOLUTION: 16,
    METABALLS_RESOLUTION: 512,
    METABALLS_THRESHOLD: 1.2,
    METABALLS_STIFFNESS: 2,
    METABALLS_RADIUS: 0.5,
    METABALLS_SMOOTHING: 0.25,
    METABALLS_WOBBLE: 0.75,
    METABALLS_SPEED: -1.5,
    METABALLS_SEED: 7,
    METABALLS_COUNT: 8,
  });
  assert.equal(low.uniforms.uThreshold.value, 1.2);
  assert.equal(low.uniforms.uStiffness.value, 2);
  assert.equal(low.uniforms.uRadius.value, 0.5);
  assert.equal(low.uniforms.uSmoothing.value, 0.25);
  assert.equal(low.uniforms.uWobble.value, 0.75);
  assert.equal(low.uniforms.uSpeed.value, -1.5);
  assert.equal(low.uniforms.uCount.value, 8);
  assert.equal(low.uniforms.uTime.value, 2);
  assert.equal(low.uniforms.uReducedMotion.value, 1);
  assert.equal(low.reducedMotion, true);
  assert.equal(low.time, 2);

  const updated = metaballsSnippet();
  updated.update(0.016, {
    threshold: 99,
    stiffness: 99,
    radius: 99,
    smoothing: 99,
    wobble: 99,
    speed: 99,
    count: 999,
    time: 12,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uThreshold.value, 4);
  assert.equal(updated.uniforms.uStiffness.value, 4);
  assert.equal(updated.uniforms.uRadius.value, 1);
  assert.equal(updated.uniforms.uSmoothing.value, 1);
  assert.equal(updated.uniforms.uWobble.value, 1);
  assert.equal(updated.uniforms.uSpeed.value, 8);
  assert.equal(updated.uniforms.uCount.value, 32);
  assert.equal(updated.uniforms.uTime.value, 12);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);
  updated.update(0.016, {
    threshold: 0,
    stiffness: 0,
    radius: 0,
    smoothing: -1,
    wobble: -1,
    speed: -99,
    count: 0,
    reducedMotion: false,
  });
  assert.equal(updated.uniforms.uThreshold.value, 0.05);
  assert.equal(updated.uniforms.uStiffness.value, 0.1);
  assert.equal(updated.uniforms.uRadius.value, 0.02);
  assert.equal(updated.uniforms.uSmoothing.value, 0);
  assert.equal(updated.uniforms.uWobble.value, 0);
  assert.equal(updated.uniforms.uSpeed.value, -8);
  assert.equal(updated.uniforms.uCount.value, 1);
  assert.equal(updated.uniforms.uReducedMotion.value, 0);
  updated.update(0.016, null);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(Number.NaN, {}), TypeError);
  assert.throws(() => updated.update('0', {}), TypeError);
  assert.throws(() => updated.update(0, 'args'), TypeError);
  assert.throws(() => updated.update(0, []), TypeError);
  assert.throws(() => updated.update(0, { threshold: '0.6' }), TypeError);
  assert.throws(() => updated.update(0, { stiffness: null }), TypeError);
  assert.throws(() => updated.update(0, { radius: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { smoothing: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { wobble: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { speed: '1' }), TypeError);
  assert.throws(() => updated.update(0, { count: '6' }), TypeError);
  assert.throws(() => updated.update(0, { time: '0' }), TypeError);
  assert.throws(() => updated.update(0, { reducedMotion: 'no' }), TypeError);
});

test('the metaballs snippet is MIT-marked and hash-pinned', () => {
  assert.match(METABALLS_GLSL, /^\/\/ Proscenium metaballs helper - MIT License/);
  assert.match(METABALLS_GLSL, /precision highp float;/);
  assert.match(METABALLS_GLSL, /METABALLS_MAX_BLOBS/);
  assert.match(METABALLS_GLSL, /METABALLS_MAX_CANDIDATES/);
  assert.match(METABALLS_GLSL, /METABALLS_GRID_RESOLUTION/);
  assert.match(METABALLS_GLSL, /METABALLS_RESOLUTION/);
  assert.equal(hashOf(METABALLS_GLSL), METABALLS_GLSL_SHA256);
  assert.match(METABALLS_GLSL_SHA256, /^[0-9a-f]{64}$/);
  assert.equal(metaballsSnippet().sha256, hashOf(metaballsSnippet().fragment));
});

test('the metaballs module exports the documented helpers and imports no three', async () => {
  const namespace = await import('../src/metaballs/index.js');
  for (const name of [
    'resolveMetaballsTier',
    'metaballsSettings',
    'metaballField',
    'blobSurface',
    'createMetaballsRig',
    'metaballsSnippet',
  ]) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported`);
  }
  assert.equal(typeof namespace.METABALLS_GLSL, 'string');
  assert.equal(typeof namespace.METABALLS_GLSL_SHA256, 'string');
  const source = readFileSync(new URL('../src/metaballs/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(?\s*['"]three['"]/);
  assert.doesNotMatch(source, /new\s+THREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /addEventListener|removeEventListener/);
});
