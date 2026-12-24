import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ROPE_GLSL,
  ROPE_GLSL_SHA256,
  createRopeRig,
  resolveRopeTier,
  ropeRest,
  ropeSettings,
  ropeSnippet,
  stepRope,
} from '../src/rope/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

test('resolveRopeTier maps tiers to stable segment, point, iteration and resolution budgets', () => {
  assert.deepEqual(resolveRopeTier(), {
    quality: 'high',
    maxSegments: 64,
    maxPoints: 65,
    maxIterations: 8,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveRopeTier('medium'), {
    quality: 'medium',
    maxSegments: 32,
    maxPoints: 33,
    maxIterations: 5,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveRopeTier('low'), {
    quality: 'low',
    maxSegments: 16,
    maxPoints: 17,
    maxIterations: 3,
    resolution: 512,
    enabled: true,
  });
  assert.equal(resolveRopeTier({ tier: 'medium' }).maxSegments, 32);
  assert.equal(resolveRopeTier({ quality: 'low' }).resolution, 512);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveRopeTier(tier).quality, 'low');
    assert.equal(resolveRopeTier(tier).maxSegments, 16);
  }
  assert.equal(resolveRopeTier('unknown').quality, 'high');
  assert.notEqual(resolveRopeTier('high'), resolveRopeTier('high'));
});

test('ropeSettings validates and clamps the rope descriptor', () => {
  assert.deepEqual(ropeSettings(), {
    segments: 12,
    length: 4,
    gravity: 9.8,
    wind: [0, 0, 0],
    damping: 0.99,
    iterations: 8,
    stiffness: 1,
    thickness: 0.04,
    pinStart: true,
    pinEnd: true,
  });
  assert.deepEqual(ropeSettings({
    segments: -5,
    length: -1,
    gravity: -2,
    wind: [-200, 5, 200],
    damping: -1,
    iterations: 0,
    stiffness: -1,
    thickness: -1,
    pinStart: false,
    pinEnd: false,
  }), {
    segments: 2,
    length: 0.1,
    gravity: 0,
    wind: [-100, 5, 100],
    damping: 0,
    iterations: 1,
    stiffness: 0,
    thickness: 0,
    pinStart: false,
    pinEnd: false,
  });
  assert.deepEqual(ropeSettings({
    segments: 999,
    length: 999,
    gravity: 999,
    wind: [999, -999, 1],
    damping: 99,
    iterations: 999,
    stiffness: 99,
    thickness: 99,
    pinStart: true,
    pinEnd: true,
  }), {
    segments: 128,
    length: 100,
    gravity: 100,
    wind: [100, -100, 1],
    damping: 1,
    iterations: 32,
    stiffness: 1,
    thickness: 1,
    pinStart: true,
    pinEnd: true,
  });
  assert.deepEqual(ropeSettings({
    segments: 12.6,
    iterations: 3.4,
  }), {
    segments: 13,
    length: 4,
    gravity: 9.8,
    wind: [0, 0, 0],
    damping: 0.99,
    iterations: 3,
    stiffness: 1,
    thickness: 0.04,
    pinStart: true,
    pinEnd: true,
  });
  const wind = [1, 2, 3];
  const first = ropeSettings({ wind });
  wind[0] = 99;
  assert.deepEqual(first.wind, [1, 2, 3]);
  assert.notEqual(ropeSettings().wind, ropeSettings().wind);

  assert.throws(() => ropeSettings(null), TypeError);
  assert.throws(() => ropeSettings([]), TypeError);
  assert.throws(() => ropeSettings('rope'), TypeError);
  assert.throws(() => ropeSettings({ segments: '12' }), TypeError);
  assert.throws(() => ropeSettings({ segments: Number.NaN }), TypeError);
  assert.throws(() => ropeSettings({ length: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => ropeSettings({ gravity: '9.8' }), TypeError);
  assert.throws(() => ropeSettings({ wind: 'down' }), TypeError);
  assert.throws(() => ropeSettings({ wind: [0, 0] }), TypeError);
  assert.throws(() => ropeSettings({ wind: [0, 0, 'x'] }), TypeError);
  assert.throws(() => ropeSettings({ damping: null }), TypeError);
  assert.throws(() => ropeSettings({ iterations: true }), TypeError);
  assert.throws(() => ropeSettings({ stiffness: '1' }), TypeError);
  assert.throws(() => ropeSettings({ thickness: {} }), TypeError);
  assert.throws(() => ropeSettings({ pinStart: 1 }), TypeError);
  assert.throws(() => ropeSettings({ pinEnd: 'yes' }), TypeError);
});

test('ropeRest lays out a deterministic rest pose with pinned endpoints and tier caps', () => {
  const rest = ropeRest();
  assert.equal(rest.tier, 'high');
  assert.equal(rest.maxSegments, 64);
  assert.equal(rest.maxPoints, 65);
  assert.equal(rest.maxIterations, 8);
  assert.equal(rest.resolution, 2048);
  assert.equal(rest.segments, 12);
  assert.equal(rest.count, 13);
  assert.equal(rest.length, 4);
  close(rest.segmentLength, 4 / 12);
  assert.equal(rest.gravity, 9.8);
  assert.deepEqual(rest.wind, [0, 0, 0]);
  assert.equal(rest.damping, 0.99);
  assert.equal(rest.iterations, 8);
  assert.equal(rest.stiffness, 1);
  assert.equal(rest.thickness, 0.04);
  assert.equal(rest.pinStart, true);
  assert.equal(rest.pinEnd, true);
  assert.equal(rest.points.length, 13);
  for (let index = 0; index < rest.points.length; index += 1) {
    const point = rest.points[index];
    assert.equal(point.index, index);
    close(point.x, -2 + index * (4 / 12));
    assert.equal(point.y, 0);
    assert.equal(point.z, 0);
    assert.equal(point.px, point.x);
    assert.equal(point.py, 0);
    assert.equal(point.pz, 0);
    assert.equal(point.pinned, index === 0 || index === 12);
  }
  assert.deepEqual(ropeRest(), rest);
  assert.notEqual(ropeRest().points, rest.points);

  const low = ropeRest({ tier: 'low', segments: 64, iterations: 32 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxSegments, 16);
  assert.equal(low.maxPoints, 17);
  assert.equal(low.maxIterations, 3);
  assert.equal(low.resolution, 512);
  assert.equal(low.segments, 16);
  assert.equal(low.count, 17);
  close(low.segmentLength, 4 / 16);
  assert.equal(low.iterations, 3);
  assert.equal(low.points.length, 17);
  close(low.points[0].x, -2);
  close(low.points[16].x, 2);
  assert.equal(low.points[0].pinned, true);
  assert.equal(low.points[16].pinned, true);

  const custom = ropeRest({
    tier: 'medium',
    settings: {
      segments: 4,
      length: 8,
      gravity: 2,
      wind: [1, 0, -1],
      damping: 0.5,
      iterations: 2,
      stiffness: 0.5,
      thickness: 0.2,
      pinStart: false,
      pinEnd: false,
    },
  });
  assert.equal(custom.tier, 'medium');
  assert.equal(custom.maxSegments, 32);
  assert.equal(custom.maxPoints, 33);
  assert.equal(custom.maxIterations, 5);
  assert.equal(custom.resolution, 1024);
  assert.equal(custom.segments, 4);
  assert.equal(custom.count, 5);
  assert.equal(custom.length, 8);
  close(custom.segmentLength, 2);
  assert.equal(custom.gravity, 2);
  assert.deepEqual(custom.wind, [1, 0, -1]);
  assert.equal(custom.damping, 0.5);
  assert.equal(custom.iterations, 2);
  assert.equal(custom.stiffness, 0.5);
  assert.equal(custom.thickness, 0.2);
  assert.equal(custom.pinStart, false);
  assert.equal(custom.pinEnd, false);
  assert.deepEqual(custom.points.map((point) => point.x), [-4, -2, 0, 2, 4]);
  assert.deepEqual(custom.points.map((point) => point.pinned), [false, false, false, false, false]);

  const startOnly = ropeRest({ pinStart: true, pinEnd: false });
  assert.equal(startOnly.points[0].pinned, true);
  assert.equal(startOnly.points[12].pinned, false);
  const endOnly = ropeRest({ pinStart: false, pinEnd: true });
  assert.equal(endOnly.points[0].pinned, false);
  assert.equal(endOnly.points[12].pinned, true);

  assert.throws(() => ropeRest(null), TypeError);
  assert.throws(() => ropeRest([]), TypeError);
  assert.throws(() => ropeRest('high'), TypeError);
  assert.throws(() => ropeRest({ settings: null }), TypeError);
  assert.throws(() => ropeRest({ settings: [] }), TypeError);
  assert.throws(() => ropeRest({ segments: '4' }), TypeError);
  assert.throws(() => ropeRest({ wind: [0, 0] }), TypeError);
  assert.throws(() => ropeRest({ pinStart: 'yes' }), TypeError);
});

test('stepRope integrates gravity, wind and damping deterministically with pinned endpoints', () => {
  const rest = ropeRest();
  const snapshot = rest.points.map((point) => ({ ...point }));
  const stepped = stepRope(rest.points, 0.05);
  assert.deepEqual(rest.points, snapshot, 'input points are not mutated');
  assert.equal(stepped.tier, 'high');
  assert.equal(stepped.maxSegments, 64);
  assert.equal(stepped.maxPoints, 65);
  assert.equal(stepped.maxIterations, 8);
  assert.equal(stepped.resolution, 2048);
  assert.equal(stepped.segments, 12);
  assert.equal(stepped.count, 13);
  assert.equal(stepped.length, 4);
  close(stepped.segmentLength, 4 / 12);
  assert.equal(stepped.gravity, 9.8);
  assert.deepEqual(stepped.wind, [0, 0, 0]);
  assert.equal(stepped.damping, 0.99);
  assert.equal(stepped.iterations, 8);
  assert.equal(stepped.stiffness, 1);
  assert.equal(stepped.thickness, 0.04);
  assert.equal(stepped.pinStart, true);
  assert.equal(stepped.pinEnd, true);
  assert.equal(stepped.dt, 0.05);
  assert.equal(stepped.capped, false);
  assert.equal(stepped.points.length, 13);
  for (const point of stepped.points) {
    for (const key of ['x', 'y', 'z', 'px', 'py', 'pz']) {
      assert.ok(Number.isFinite(point[key]), `${key} stays finite`);
    }
  }
  assert.deepEqual(stepped.points[0], { ...snapshot[0] });
  assert.deepEqual(stepped.points[12], { ...snapshot[12] });
  assert.equal(stepped.points[6].y < 0, true, 'interior sags under gravity');
  close(stepped.points[6].y, -0.0245, 1e-9);
  close(stepped.points[1].y, -0.024296, 1e-6);
  for (let index = 0; index < stepped.points.length - 1; index += 1) {
    close(distance(stepped.points[index], stepped.points[index + 1]), 4 / 12, 0.001);
  }
  assert.deepEqual(stepRope(rest.points, 0.05), stepped);

  const wind = stepRope(rest.points, 0.05, { gravity: 0, wind: [10, 0, 0] });
  assert.equal(wind.points[6].y, 0);
  assert.ok(wind.points[6].x > 0.01, 'wind leans the interior along x');
  close(wind.points[6].x, 0.01753997802734365, 1e-9);
  assert.equal(wind.points[0].x, -2);
  assert.equal(wind.points[12].x, 2);

  const clamped = stepRope(rest.points, 1, { gravity: 0, wind: [10, 0, 0] });
  assert.equal(clamped.dt, 0.05);
  assert.deepEqual(clamped.points, wind.points);

  const zero = stepRope(rest.points, 0);
  assert.equal(zero.dt, 0);
  for (let index = 0; index < rest.points.length; index += 1) {
    close(zero.points[index].x, rest.points[index].x);
    close(zero.points[index].y, 0);
    close(zero.points[index].z, 0);
  }

  const loose = stepRope(rest.points, 0.02, { stiffness: 0 });
  close(loose.points[1].y, -9.8 * 0.0004);
  close(loose.points[6].y, -9.8 * 0.0004);
  close(loose.points[1].px, -2 + 4 / 12);
  close(loose.points[1].py, 0);
  assert.equal(loose.points[0].y, 0);
  assert.equal(loose.points[12].y, 0);

  const freeRest = ropeRest({ pinStart: false, pinEnd: false });
  assert.equal(freeRest.points[0].pinned, false);
  const free = stepRope(freeRest.points, 0.05, { stiffness: 0 });
  for (const point of free.points) close(point.y, -9.8 * 0.0025);
  const startOnly = stepRope(ropeRest({ pinStart: true, pinEnd: false }).points, 0.05, { stiffness: 0 });
  assert.equal(startOnly.points[0].y, 0);
  close(startOnly.points[12].y, -9.8 * 0.0025);
  const endOnly = stepRope(ropeRest({ pinStart: false, pinEnd: true }).points, 0.05, { stiffness: 0 });
  close(endOnly.points[0].y, -9.8 * 0.0025);
  assert.equal(endOnly.points[12].y, 0);

  const upward = stepRope(rest.points, 0.02, { gravity: 0, wind: [0, 5, 0], stiffness: 0 });
  close(upward.points[6].y, 5 * 0.0004);
  const depth = stepRope(rest.points, 0.02, { gravity: 0, wind: [0, 0, 3], stiffness: 0 });
  close(depth.points[6].z, 3 * 0.0004);

  const two = [
    { x: 0, y: 0, z: 0, pinned: false },
    { x: 1, y: 0, z: 0, pinned: false },
  ];
  const once = stepRope(two, 0.05, { stiffness: 0, gravity: 0, wind: [10, 0, 0], damping: 0.5 });
  close(once.points[0].x, 0.025);
  const twice = stepRope(once.points, 0.05, { stiffness: 0, gravity: 0, wind: [10, 0, 0], damping: 0.5 });
  close(twice.points[0].x, 0.0625);
  close(twice.points[0].px, 0.025);

  const full = stepRope(rest.points, 0.05, { iterations: 1 });
  const strong = stepRope(rest.points, 0.05, { iterations: 32 });
  assert.equal(full.iterations, 1);
  assert.equal(strong.iterations, 8);
  for (let index = 0; index < strong.points.length - 1; index += 1) {
    close(distance(strong.points[index], strong.points[index + 1]), 4 / 12, 0.001);
  }

  const many = Array.from({ length: 20 }, (_, index) => ({ x: index, y: 0, z: 0, pinned: false }));
  const capped = stepRope(many, 0.05, { tier: 'low', iterations: 32 });
  assert.equal(capped.tier, 'low');
  assert.equal(capped.maxPoints, 17);
  assert.equal(capped.maxSegments, 16);
  assert.equal(capped.maxIterations, 3);
  assert.equal(capped.resolution, 512);
  assert.equal(capped.count, 17);
  assert.equal(capped.segments, 16);
  assert.equal(capped.iterations, 3);
  assert.equal(capped.capped, true);
  assert.equal(capped.points.length, 17);
  close(capped.segmentLength, 4 / 16);
  const uncapped = stepRope(many.slice(0, 10), 0.05, { tier: 'low' });
  assert.equal(uncapped.capped, false);
  assert.equal(uncapped.count, 10);

  assert.throws(() => stepRope(), TypeError);
  assert.throws(() => stepRope(null), TypeError);
  assert.throws(() => stepRope('points'), TypeError);
  assert.throws(() => stepRope([]), TypeError);
  assert.throws(() => stepRope([{ x: 0, y: 0, z: 0 }]), TypeError);
  assert.throws(() => stepRope([null, { x: 1, y: 0, z: 0 }]), TypeError);
  assert.throws(() => stepRope([[], { x: 1, y: 0, z: 0 }]), TypeError);
  assert.throws(() => stepRope([{ x: 0, y: 0, z: 0 }, { x: 1, y: 0 }]), TypeError);
  assert.throws(() => stepRope([{ x: 0, y: 0, z: 0 }, { x: '1', y: 0, z: 0 }]), TypeError);
  assert.throws(() => stepRope([{ x: 0, y: 0, z: 0, pinned: 'yes' }, { x: 1, y: 0, z: 0 }]), TypeError);
  assert.throws(() => stepRope(rest.points, -0.1), TypeError);
  assert.throws(() => stepRope(rest.points, Number.NaN), TypeError);
  assert.throws(() => stepRope(rest.points, '0.05'), TypeError);
  assert.throws(() => stepRope(rest.points, 0.05, null), TypeError);
  assert.throws(() => stepRope(rest.points, 0.05, []), TypeError);
  assert.throws(() => stepRope(rest.points, 0.05, { settings: null }), TypeError);
  assert.throws(() => stepRope(rest.points, 0.05, { settings: [] }), TypeError);
  assert.throws(() => stepRope(rest.points, 0.05, { settings: { length: '4' } }), TypeError);
});

test('createRopeRig steps, freezes on hidden and reduced motion, switches tier and resets', () => {
  const rig = createRopeRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxSegments, 64);
  assert.equal(rig.maxPoints, 65);
  assert.equal(rig.maxIterations, 8);
  assert.equal(rig.resolution, 2048);
  assert.equal(rig.segments, 12);
  assert.equal(rig.count, 13);
  assert.equal(rig.length, 4);
  assert.equal(rig.gravity, 9.8);
  assert.deepEqual(rig.wind, [0, 0, 0]);
  assert.equal(rig.damping, 0.99);
  assert.equal(rig.iterations, 8);
  assert.equal(rig.stiffness, 1);
  assert.equal(rig.thickness, 0.04);
  assert.equal(rig.pinStart, true);
  assert.equal(rig.pinEnd, true);
  assert.equal(rig.elapsed, 0);
  assert.equal(rig.reducedMotion, false);
  assert.equal(rig.visible, true);
  assert.equal(rig.frozen, false);
  const start = rig.state();
  assert.equal(start.tier, 'high');
  assert.equal(start.maxSegments, 64);
  assert.equal(start.maxPoints, 65);
  assert.equal(start.maxIterations, 8);
  assert.equal(start.resolution, 2048);
  assert.equal(start.segments, 12);
  assert.equal(start.count, 13);
  assert.equal(start.length, 4);
  close(start.segmentLength, 4 / 12);
  assert.equal(start.gravity, 9.8);
  assert.deepEqual(start.wind, [0, 0, 0]);
  assert.equal(start.damping, 0.99);
  assert.equal(start.iterations, 8);
  assert.equal(start.stiffness, 1);
  assert.equal(start.thickness, 0.04);
  assert.equal(start.pinStart, true);
  assert.equal(start.pinEnd, true);
  assert.equal(start.elapsed, 0);
  assert.equal(start.reducedMotion, false);
  assert.equal(start.visible, true);
  assert.equal(start.frozen, false);
  assert.equal(start.rest, false);
  assert.equal(start.points.length, 13);
  assert.deepEqual(start.points, ropeRest().points);

  const stepped = rig.update(0.05);
  close(stepped.elapsed, 0.05);
  assert.deepEqual(stepped.points, stepRope(ropeRest().points, 0.05).points);
  assert.ok(stepped.points[6].y < 0);
  const clamped = rig.update(1);
  close(clamped.elapsed, 0.1);
  assert.equal(clamped.points.length, 13);
  for (const point of clamped.points) {
    for (const key of ['x', 'y', 'z', 'px', 'py', 'pz']) {
      assert.ok(Number.isFinite(point[key]));
    }
  }

  const beforeHide = rig.state();
  const hidden = rig.update(0.05, { visible: false });
  assert.equal(hidden.visible, false);
  assert.equal(hidden.frozen, true);
  close(hidden.elapsed, beforeHide.elapsed);
  assert.deepEqual(hidden.points, beforeHide.points);
  const stillHidden = rig.update(0.05);
  close(stillHidden.elapsed, beforeHide.elapsed);
  assert.deepEqual(stillHidden.points, beforeHide.points);
  const shown = rig.update(0.05, { visible: true });
  assert.equal(shown.visible, true);
  assert.equal(shown.frozen, false);
  close(shown.elapsed, 0.15);
  assert.notDeepEqual(shown.points, beforeHide.points);

  const beforeReduced = rig.state();
  const reduced = rig.update(0.05, { reducedMotion: true });
  assert.equal(reduced.reducedMotion, true);
  assert.equal(reduced.frozen, true);
  assert.equal(reduced.rest, true);
  close(reduced.elapsed, beforeReduced.elapsed);
  assert.deepEqual(reduced.points, ropeRest().points);
  const stillReduced = rig.update(0.05);
  close(stillReduced.elapsed, beforeReduced.elapsed);
  assert.deepEqual(stillReduced.points, ropeRest().points);
  const resumed = rig.update(0.05, { reducedMotion: false });
  assert.equal(resumed.reducedMotion, false);
  assert.equal(resumed.rest, false);
  assert.equal(resumed.frozen, false);
  close(resumed.elapsed, 0.2);
  assert.ok(resumed.points[6].y < 0);

  const reset = rig.reset();
  assert.equal(reset.elapsed, 0);
  assert.deepEqual(reset.points, ropeRest().points);
  assert.deepEqual(reset.wind, [0, 0, 0]);

  const switched = rig.setTier('low');
  assert.equal(switched.quality, 'low');
  assert.equal(switched.maxSegments, 16);
  assert.equal(switched.maxPoints, 17);
  assert.equal(switched.maxIterations, 3);
  assert.equal(switched.resolution, 512);
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxSegments, 16);
  assert.equal(rig.iterations, 3);
  assert.equal(rig.segments, 12);
  assert.deepEqual(rig.points, ropeRest({ tier: 'low' }).points);

  const big = createRopeRig({ tier: 'high', settings: { segments: 64, iterations: 32, length: 8, wind: [1, 2, 3] } });
  assert.equal(big.segments, 64);
  assert.equal(big.count, 65);
  assert.equal(big.iterations, 8);
  close(big.state().segmentLength, 8 / 64);
  const medium = big.setTier('medium');
  assert.equal(medium.maxSegments, 32);
  assert.equal(big.segments, 32);
  assert.equal(big.count, 33);
  assert.equal(big.iterations, 5);
  assert.equal(big.length, 8);
  assert.deepEqual(big.wind, [1, 2, 3]);
  const low = big.setTier('low');
  assert.equal(low.maxSegments, 16);
  assert.equal(big.segments, 16);
  assert.equal(big.count, 17);
  assert.equal(big.iterations, 3);

  const configured = big.setSettings({
    segments: 4,
    length: 2,
    gravity: 3,
    wind: [0, 0, 2],
    damping: 0.8,
    iterations: 2,
    stiffness: 0.5,
    thickness: 0.2,
    pinStart: false,
    pinEnd: true,
  });
  assert.equal(configured.segments, 4);
  assert.equal(configured.length, 2);
  assert.equal(configured.gravity, 3);
  assert.deepEqual(configured.wind, [0, 0, 2]);
  assert.equal(configured.damping, 0.8);
  assert.equal(configured.iterations, 2);
  assert.equal(configured.stiffness, 0.5);
  assert.equal(configured.thickness, 0.2);
  assert.equal(configured.pinStart, false);
  assert.equal(configured.pinEnd, true);
  assert.equal(big.segments, 4);
  assert.equal(big.count, 5);
  assert.equal(big.pinStart, false);
  assert.equal(big.pinEnd, true);
  const w = big.wind;
  w[0] = 99;
  assert.deepEqual(big.wind, [0, 0, 2]);
  const snippet = rig.snippet();
  assert.equal(snippet.name, 'rope');
  assert.equal(snippet.tier, 'low');

  const stateUpdate = rig.update(0, {
    tier: 'medium',
    settings: { segments: 6, iterations: 4, pinStart: false, pinEnd: false },
  });
  assert.equal(stateUpdate.tier, 'medium');
  assert.equal(stateUpdate.segments, 6);
  assert.equal(stateUpdate.count, 7);
  assert.equal(stateUpdate.iterations, 4);
  assert.equal(stateUpdate.pinStart, false);
  assert.equal(stateUpdate.pinEnd, false);
  assert.deepEqual(stateUpdate.points.map((point) => point.pinned), [false, false, false, false, false, false, false]);
  const fall = rig.update(0.05);
  assert.ok(fall.points[0].y < 0, 'unpinned start falls');
  assert.ok(fall.points[6].y < 0, 'unpinned end falls');

  const zero = rig.update(0);
  assert.deepEqual(zero, rig.state());

  assert.throws(() => createRopeRig(null), TypeError);
  assert.throws(() => createRopeRig([]), TypeError);
  assert.throws(() => createRopeRig('rope'), TypeError);
  assert.throws(() => createRopeRig({ settings: null }), TypeError);
  assert.throws(() => createRopeRig({ settings: [] }), TypeError);
  assert.throws(() => createRopeRig({ settings: { segments: '12' } }), TypeError);
  assert.throws(() => createRopeRig({ reducedMotion: 1 }), TypeError);
  assert.throws(() => createRopeRig({ visible: 'yes' }), TypeError);
  assert.throws(() => rig.update(-0.1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update('0.05'), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, []), TypeError);
  assert.throws(() => rig.update(0.05, 'state'), TypeError);
  assert.throws(() => rig.update(0.05, { reducedMotion: 1 }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 1 }), TypeError);
  assert.throws(() => rig.update(0.05, { settings: null }), TypeError);
  assert.throws(() => rig.update(0.05, { settings: [] }), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { length: '2' } }), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.setSettings([]), TypeError);
  assert.throws(() => rig.setSettings({ damping: '0.5' }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.snippet([]), TypeError);
});

test('ropeSnippet exposes tier defines, live uniforms and a pinned MIT shader hash', () => {
  assert.equal(ROPE_GLSL_SHA256, hashOf(ROPE_GLSL));
  assert.match(ROPE_GLSL, /^\/\/ Proscenium rope helper - MIT License/);
  assert.match(ROPE_GLSL, /precision highp float;/);
  for (const token of [
    'ROPE_MAX_SEGMENTS',
    'ROPE_MAX_POINTS',
    'ROPE_MAX_ITERATIONS',
    'ROPE_RESOLUTION',
    'ROPE_SEGMENTS',
    'ROPE_LENGTH',
    'ROPE_GRAVITY',
    'ROPE_DAMPING',
    'ROPE_ITERATIONS',
    'ROPE_STIFFNESS',
    'ROPE_THICKNESS',
    'uLength',
    'uGravity',
    'uWind',
    'uDamping',
    'uStiffness',
    'uThickness',
    'uReducedMotion',
  ]) {
    assert.ok(ROPE_GLSL.includes(token), `the rope GLSL names ${token}`);
  }

  const snippet = ropeSnippet();
  assert.equal(snippet.name, 'rope');
  assert.equal(snippet.fragment, ROPE_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, ROPE_GLSL_SHA256);
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxSegments, 64);
  assert.equal(snippet.maxPoints, 65);
  assert.equal(snippet.maxIterations, 8);
  assert.equal(snippet.resolution, 2048);
  assert.equal(snippet.segments, 12);
  assert.equal(snippet.length, 4);
  assert.equal(snippet.gravity, 9.8);
  assert.deepEqual(snippet.wind, [0, 0, 0]);
  assert.equal(snippet.damping, 0.99);
  assert.equal(snippet.iterations, 8);
  assert.equal(snippet.stiffness, 1);
  assert.equal(snippet.thickness, 0.04);
  assert.equal(snippet.pinStart, true);
  assert.equal(snippet.pinEnd, true);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.enabled, true);
  assert.deepEqual(snippet.uniforms.uLength, { value: 4 });
  assert.deepEqual(snippet.uniforms.uGravity, { value: 9.8 });
  assert.deepEqual(snippet.uniforms.uWind, { value: [0, 0, 0] });
  assert.deepEqual(snippet.uniforms.uDamping, { value: 0.99 });
  assert.deepEqual(snippet.uniforms.uStiffness, { value: 1 });
  assert.deepEqual(snippet.uniforms.uThickness, { value: 0.04 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.deepEqual(snippet.defines, {
    ROPE_MAX_SEGMENTS: 64,
    ROPE_MAX_POINTS: 65,
    ROPE_MAX_ITERATIONS: 8,
    ROPE_RESOLUTION: 2048,
    ROPE_SEGMENTS: 12,
    ROPE_LENGTH: 4,
    ROPE_GRAVITY: 9.8,
    ROPE_DAMPING: 0.99,
    ROPE_ITERATIONS: 8,
    ROPE_STIFFNESS: 1,
    ROPE_THICKNESS: 0.04,
  });

  const low = ropeSnippet({
    tier: 'low',
    segments: 99,
    length: 3,
    gravity: 2,
    wind: [1, -2, 300],
    damping: 0.5,
    iterations: 99,
    stiffness: 0.4,
    thickness: 0.3,
    pinStart: false,
    pinEnd: true,
    reducedMotion: true,
  });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxSegments, 16);
  assert.equal(low.segments, 16);
  assert.equal(low.maxIterations, 3);
  assert.equal(low.iterations, 3);
  assert.equal(low.defines.ROPE_MAX_SEGMENTS, 16);
  assert.equal(low.defines.ROPE_MAX_POINTS, 17);
  assert.equal(low.defines.ROPE_MAX_ITERATIONS, 3);
  assert.equal(low.defines.ROPE_RESOLUTION, 512);
  assert.equal(low.defines.ROPE_SEGMENTS, 16);
  assert.equal(low.defines.ROPE_LENGTH, 3);
  assert.equal(low.defines.ROPE_GRAVITY, 2);
  assert.equal(low.defines.ROPE_DAMPING, 0.5);
  assert.equal(low.defines.ROPE_ITERATIONS, 3);
  assert.equal(low.defines.ROPE_STIFFNESS, 0.4);
  assert.equal(low.defines.ROPE_THICKNESS, 0.3);
  assert.deepEqual(low.wind, [1, -2, 100]);
  assert.deepEqual(low.uniforms.uWind, { value: [1, -2, 100] });
  assert.equal(low.uniforms.uLength.value, 3);
  assert.equal(low.uniforms.uGravity.value, 2);
  assert.equal(low.uniforms.uDamping.value, 0.5);
  assert.equal(low.uniforms.uStiffness.value, 0.4);
  assert.equal(low.uniforms.uThickness.value, 0.3);
  assert.equal(low.uniforms.uReducedMotion.value, 1);
  assert.equal(low.pinStart, false);
  assert.equal(low.pinEnd, true);
  assert.equal(low.reducedMotion, true);

  const viaSettings = ropeSnippet({ tier: 'medium', settings: { length: 6, wind: [0, 1, 0] } });
  assert.equal(viaSettings.defines.ROPE_LENGTH, 6);
  assert.deepEqual(viaSettings.wind, [0, 1, 0]);

  const updated = ropeSnippet();
  updated.update(0.1, {
    length: 999,
    gravity: -5,
    wind: [-999, 5, 999],
    damping: 9,
    stiffness: -1,
    thickness: 2,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uLength.value, 100);
  assert.equal(updated.uniforms.uGravity.value, 0);
  assert.deepEqual(updated.uniforms.uWind.value, [-100, 5, 100]);
  assert.equal(updated.uniforms.uDamping.value, 1);
  assert.equal(updated.uniforms.uStiffness.value, 0);
  assert.equal(updated.uniforms.uThickness.value, 1);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);
  updated.update(0, {
    length: -1,
    gravity: 999,
    wind: [999, -999, 0],
    damping: -1,
    stiffness: 9,
    thickness: -1,
    reducedMotion: false,
  });
  assert.equal(updated.uniforms.uLength.value, 0.1);
  assert.equal(updated.uniforms.uGravity.value, 100);
  assert.deepEqual(updated.uniforms.uWind.value, [100, -100, 0]);
  assert.equal(updated.uniforms.uDamping.value, 0);
  assert.equal(updated.uniforms.uStiffness.value, 1);
  assert.equal(updated.uniforms.uThickness.value, 0);
  assert.equal(updated.uniforms.uReducedMotion.value, 0);
  updated.update(0, null);
  updated.update(0);
  updated.update(0, {});
  assert.equal(updated.uniforms.uLength.value, 0.1);

  assert.throws(() => ropeSnippet(null), TypeError);
  assert.throws(() => ropeSnippet([]), TypeError);
  assert.throws(() => ropeSnippet('rope'), TypeError);
  assert.throws(() => ropeSnippet({ settings: null }), TypeError);
  assert.throws(() => ropeSnippet({ settings: [] }), TypeError);
  assert.throws(() => ropeSnippet({ length: '4' }), TypeError);
  assert.throws(() => ropeSnippet({ gravity: Number.NaN }), TypeError);
  assert.throws(() => ropeSnippet({ wind: [0, 0] }), TypeError);
  assert.throws(() => ropeSnippet({ wind: [0, 0, 'x'] }), TypeError);
  assert.throws(() => ropeSnippet({ damping: null }), TypeError);
  assert.throws(() => ropeSnippet({ iterations: '8' }), TypeError);
  assert.throws(() => ropeSnippet({ stiffness: true }), TypeError);
  assert.throws(() => ropeSnippet({ thickness: {} }), TypeError);
  assert.throws(() => ropeSnippet({ pinStart: 1 }), TypeError);
  assert.throws(() => ropeSnippet({ pinEnd: 'no' }), TypeError);
  assert.throws(() => ropeSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(Number.NaN, {}), TypeError);
  assert.throws(() => updated.update('0', {}), TypeError);
  assert.throws(() => updated.update(0, 'args'), TypeError);
  assert.throws(() => updated.update(0, []), TypeError);
  assert.throws(() => updated.update(0, { length: '4' }), TypeError);
  assert.throws(() => updated.update(0, { gravity: '2' }), TypeError);
  assert.throws(() => updated.update(0, { wind: [0, 1] }), TypeError);
  assert.throws(() => updated.update(0, { wind: [0, 1, 'x'] }), TypeError);
  assert.throws(() => updated.update(0, { damping: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { stiffness: null }), TypeError);
  assert.throws(() => updated.update(0, { thickness: '0.1' }), TypeError);
  assert.throws(() => updated.update(0, { reducedMotion: 'yes' }), TypeError);
});

test('the rope module exports the documented helpers and imports no three', async () => {
  const namespace = await import('../src/rope/index.js');
  for (const name of [
    'resolveRopeTier',
    'ropeSettings',
    'ropeRest',
    'stepRope',
    'createRopeRig',
    'ropeSnippet',
  ]) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported`);
  }
  assert.equal(typeof namespace.ROPE_GLSL, 'string');
  assert.equal(typeof namespace.ROPE_GLSL_SHA256, 'string');
  const source = readFileSync(new URL('../src/rope/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(?\s*['"]three['"]/);
  assert.doesNotMatch(source, /new\s+THREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /addEventListener|removeEventListener/);
});
