import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  GESTURE_GLSL,
  GESTURE_GLSL_SHA256,
  createGestureRig,
  dragDelta,
  gestureSettings,
  gestureSnippet,
  inertiaStep,
  pinchScale,
  resolveGestureTier,
  wheelDelta,
} from '../src/gesture/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveGestureTier maps tiers to stable sample, pointer and wheel budgets', () => {
  assert.deepEqual(resolveGestureTier(), {
    quality: 'high',
    sampleCap: 60,
    maxPointers: 8,
    wheelScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveGestureTier('medium'), {
    quality: 'medium',
    sampleCap: 30,
    maxPointers: 5,
    wheelScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveGestureTier('low'), {
    quality: 'low',
    sampleCap: 15,
    maxPointers: 2,
    wheelScale: 0.5,
    enabled: true,
  });
  assert.equal(resolveGestureTier({ tier: 'medium' }).sampleCap, 30);
  assert.equal(resolveGestureTier({ quality: 'low' }).maxPointers, 2);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveGestureTier(tier).quality, 'low');
    assert.equal(resolveGestureTier(tier).sampleCap, 15);
  }
  assert.equal(resolveGestureTier('unknown').quality, 'high');
  assert.notEqual(resolveGestureTier('high'), resolveGestureTier('high'));
});

test('gestureSettings validates and clamps the drag, pinch, wheel and inertia descriptors', () => {
  assert.deepEqual(gestureSettings(), {
    dragThreshold: 4,
    dragGain: 1,
    pinchThreshold: 0.02,
    pinchGain: 1,
    wheelStep: 0.002,
    wheelGain: 1,
    inertiaDecay: 0.92,
    inertiaMin: 0.02,
    drag: true,
    pinch: true,
    wheel: true,
  });
  assert.deepEqual(gestureSettings({
    dragThreshold: -1,
    dragGain: 0,
    pinchThreshold: -1,
    pinchGain: 99,
    wheelStep: 0,
    wheelGain: 0,
    inertiaDecay: 0,
    inertiaMin: -1,
    drag: false,
    pinch: false,
    wheel: false,
  }), {
    dragThreshold: 0,
    dragGain: 0.05,
    pinchThreshold: 0,
    pinchGain: 4,
    wheelStep: 0.0001,
    wheelGain: 0.05,
    inertiaDecay: 0.5,
    inertiaMin: 0,
    drag: false,
    pinch: false,
    wheel: false,
  });
  assert.deepEqual(gestureSettings({
    dragThreshold: 99,
    dragGain: 9,
    pinchThreshold: 9,
    pinchGain: 9,
    wheelStep: 9,
    wheelGain: 9,
    inertiaDecay: 9,
    inertiaMin: 9,
  }), {
    dragThreshold: 64,
    dragGain: 4,
    pinchThreshold: 1,
    pinchGain: 4,
    wheelStep: 0.5,
    wheelGain: 4,
    inertiaDecay: 0.999,
    inertiaMin: 1,
    drag: true,
    pinch: true,
    wheel: true,
  });
  assert.deepEqual(gestureSettings({
    dragThreshold: 12,
    dragGain: 2,
    pinchThreshold: 0.1,
    pinchGain: 1.5,
    wheelStep: 0.01,
    wheelGain: 0.5,
    inertiaDecay: 0.95,
    inertiaMin: 0.05,
  }), {
    dragThreshold: 12,
    dragGain: 2,
    pinchThreshold: 0.1,
    pinchGain: 1.5,
    wheelStep: 0.01,
    wheelGain: 0.5,
    inertiaDecay: 0.95,
    inertiaMin: 0.05,
    drag: true,
    pinch: true,
    wheel: true,
  });

  assert.throws(() => gestureSettings(null), TypeError);
  assert.throws(() => gestureSettings([]), TypeError);
  assert.throws(() => gestureSettings({ dragThreshold: '4' }), TypeError);
  assert.throws(() => gestureSettings({ dragThreshold: Number.NaN }), TypeError);
  assert.throws(() => gestureSettings({ dragGain: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => gestureSettings({ pinchThreshold: '0' }), TypeError);
  assert.throws(() => gestureSettings({ pinchGain: null }), TypeError);
  assert.throws(() => gestureSettings({ wheelStep: '0.002' }), TypeError);
  assert.throws(() => gestureSettings({ wheelGain: true }), TypeError);
  assert.throws(() => gestureSettings({ inertiaDecay: '0.9' }), TypeError);
  assert.throws(() => gestureSettings({ inertiaMin: Number.NaN }), TypeError);
  assert.throws(() => gestureSettings({ drag: 'yes' }), TypeError);
  assert.throws(() => gestureSettings({ pinch: 1 }), TypeError);
  assert.throws(() => gestureSettings({ wheel: 0 }), TypeError);
});

test('dragDelta thresholds and gains a pointer drag between two points', () => {
  assert.deepEqual(dragDelta({ x: 0, y: 0 }, { x: 3, y: 4 }), {
    dx: 3,
    dy: 4,
    distance: 5,
    deltaX: 3,
    deltaY: 4,
    dragging: true,
  });
  assert.deepEqual(dragDelta([10, 10], [12, 12]), {
    dx: 2,
    dy: 2,
    distance: Math.hypot(2, 2),
    deltaX: 0,
    deltaY: 0,
    dragging: false,
  });
  assert.equal(dragDelta([0, 0], [0, 4]).dragging, true);
  assert.equal(dragDelta([0, 0], [0, 3.99]).dragging, false);

  const gained = dragDelta([0, 0], [10, 0], { dragGain: 2 });
  assert.equal(gained.deltaX, 20);
  assert.equal(gained.deltaY, 0);
  const halved = dragDelta([0, 0], [-6, -8], { dragGain: 0.5, dragThreshold: 5 });
  assert.equal(halved.dragging, true);
  assert.equal(halved.deltaX, -3);
  assert.equal(halved.deltaY, -4);
  const dead = dragDelta([0, 0], [50, 0], { dragThreshold: 64 });
  assert.equal(dead.dragging, false);
  assert.equal(dead.deltaX, 0);

  const off = dragDelta([0, 0], [20, 0], { drag: false });
  assert.equal(off.dragging, false);
  assert.equal(off.deltaX, 0);
  assert.equal(off.distance, 20);

  assert.throws(() => dragDelta(null, [0, 0]), TypeError);
  assert.throws(() => dragDelta([0, 0], null), TypeError);
  assert.throws(() => dragDelta([0], [0, 0]), TypeError);
  assert.throws(() => dragDelta(['0', 0], [0, 0]), TypeError);
  assert.throws(() => dragDelta({ x: 0, y: Number.NaN }, [0, 0]), TypeError);
  assert.throws(() => dragDelta([0, 0], [1, 2], null), TypeError);
  assert.throws(() => dragDelta([0, 0], [1, 2], []), TypeError);
});

test('pinchScale ratios two pointer pairs and clamps the gained scale', () => {
  const grow = pinchScale([[0, 0], [3, 4]], [[0, 0], [6, 8]]);
  assert.equal(grow.fromDistance, 5);
  assert.equal(grow.toDistance, 10);
  assert.equal(grow.scale, 2);
  assert.equal(grow.delta, 1);
  assert.equal(grow.scaled, 2);
  assert.equal(grow.pinching, true);

  const small = pinchScale([[0, 0], [10, 0]], [[0, 0], [10.1, 0]]);
  assert.equal(small.pinching, false);
  assert.equal(small.scaled, 1);
  const edge = pinchScale([[0, 0], [10, 0]], [[0, 0], [10.2, 0]]);
  assert.equal(edge.pinching, true);
  close(edge.scaled, 1.02);

  const gained = pinchScale([[0, 0], [10, 0]], [[0, 0], [15, 0]], { pinchGain: 2 });
  assert.equal(gained.scale, 1.5);
  assert.equal(gained.scaled, 2);
  const shrink = pinchScale([[0, 0], [10, 0]], [[0, 0], [4, 0]], { pinchGain: 1.5 });
  close(shrink.scale, 0.4);
  close(shrink.scaled, 0.1);
  const floor = pinchScale([[0, 0], [10, 0]], [[0, 0], [1, 0]], { pinchGain: 4 });
  assert.equal(floor.scaled, 0.1);

  const zeroFrom = pinchScale([[5, 5], [5, 5]], [[0, 0], [3, 4]]);
  assert.equal(zeroFrom.fromDistance, 0);
  assert.equal(zeroFrom.scale, 1);
  assert.equal(zeroFrom.pinching, false);
  const zeroTo = pinchScale([[0, 0], [3, 4]], [[5, 5], [5, 5]]);
  assert.equal(zeroTo.toDistance, 0);
  assert.equal(zeroTo.scale, 1);
  assert.equal(zeroTo.pinching, false);

  const off = pinchScale([[0, 0], [10, 0]], [[0, 0], [20, 0]], { pinch: false });
  assert.equal(off.pinching, false);
  assert.equal(off.scaled, 1);
  assert.equal(off.scale, 2);

  assert.throws(() => pinchScale(null, [[0, 0], [10, 0]]), TypeError);
  assert.throws(() => pinchScale([[0, 0], [10, 0]], null), TypeError);
  assert.throws(() => pinchScale([[0, 0]], [[0, 0], [10, 0]]), TypeError);
  assert.throws(() => pinchScale([[0, 0], [10, 0]], [[0, 0], [10]]), TypeError);
  assert.throws(() => pinchScale([[0, 0], [10, '0']], [[0, 0], [10, 0]]), TypeError);
  assert.throws(() => pinchScale([[0, 0], [10, 0]], [[0, 0], [10, 0]], 'fast'), TypeError);
});

test('wheelDelta clamps and tier-scales wheel input', () => {
  const normal = wheelDelta(100);
  assert.equal(normal.raw, 100);
  assert.equal(normal.clamped, 100);
  close(normal.delta, 0.2);
  assert.equal(normal.wheel, true);
  assert.equal(normal.tier, 'high');
  assert.equal(normal.wheelScale, 1);

  const clamped = wheelDelta(-5000);
  assert.equal(clamped.clamped, -2400);
  close(clamped.delta, -4.8);
  close(wheelDelta(100, { tier: 'medium' }).delta, 0.15);
  close(wheelDelta(100, { tier: 'low' }).delta, 0.1);
  close(wheelDelta(100, { wheelGain: 2, wheelStep: 0.01 }).delta, 2);
  assert.equal(wheelDelta(100, { wheel: false }).delta, 0);
  assert.equal(wheelDelta(0).delta, 0);

  assert.throws(() => wheelDelta('100'), TypeError);
  assert.throws(() => wheelDelta(Number.NaN), TypeError);
  assert.throws(() => wheelDelta(Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => wheelDelta(100, null), TypeError);
  assert.throws(() => wheelDelta(100, []), TypeError);
  assert.throws(() => wheelDelta(100, { wheelStep: '0.002' }), TypeError);
});

test('inertiaStep decays velocity per 60 Hz-normalized second and stops below the threshold', () => {
  const one = inertiaStep({ x: 100, y: 0 }, 1 / 60);
  close(one.factor, 0.92);
  close(one.vx, 92);
  assert.equal(one.vy, 0);
  close(one.dx, 92 / 60);
  assert.equal(one.dy, 0);
  close(one.speed, 92);
  assert.equal(one.stopped, false);
  assert.equal(one.tier, 'high');
  assert.equal(one.sampleCap, 60);

  const half = inertiaStep([0, 100], 0.5);
  close(half.factor, 0.92 ** 30);
  assert.equal(half.vx, 0);
  close(half.vy, 100 * 0.92 ** 30);
  close(half.dx, 0);
  close(half.dy, 100 * 0.92 ** 30 * 0.5);
  assert.equal(half.stopped, false);

  const still = inertiaStep([0.01, 0], 0);
  assert.equal(still.factor, 1);
  assert.equal(still.vx, 0);
  assert.equal(still.vy, 0);
  assert.equal(still.dx, 0);
  assert.equal(still.dy, 0);
  assert.equal(still.stopped, true);
  const edge = inertiaStep([0.02, 0], 0);
  assert.equal(edge.vx, 0.02);
  assert.equal(edge.stopped, false);
  const low = inertiaStep([10, 0], 0, { tier: 'low', inertiaMin: 0.5 });
  assert.equal(low.tier, 'low');
  assert.equal(low.sampleCap, 15);
  assert.equal(low.stopped, false);
  const stopped = inertiaStep([0.4, 0], 0, { inertiaMin: 0.5 });
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.vx, 0);

  assert.throws(() => inertiaStep('fast', 0.1), TypeError);
  assert.throws(() => inertiaStep([1], 0.1), TypeError);
  assert.throws(() => inertiaStep({ x: 1, y: Number.NaN }, 0.1), TypeError);
  assert.throws(() => inertiaStep([1, 0], -0.1), TypeError);
  assert.throws(() => inertiaStep([1, 0], '0.1'), TypeError);
  assert.throws(() => inertiaStep([1, 0], Number.NaN), TypeError);
  assert.throws(() => inertiaStep([1, 0], 0.1, null), TypeError);
  assert.throws(() => inertiaStep([1, 0], 0.1, []), TypeError);
});

test('createGestureRig starts idle and exposes its tier, settings and snippet', () => {
  const rig = createGestureRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.sampleCap, 60);
  assert.equal(rig.maxPointers, 8);
  assert.equal(rig.wheelScale, 1);
  assert.equal(rig.offsetX, 0);
  assert.equal(rig.offsetY, 0);
  assert.equal(rig.scale, 1);
  assert.equal(rig.velocityX, 0);
  assert.equal(rig.velocityY, 0);
  assert.equal(rig.speed, 0);
  assert.equal(rig.dragging, false);
  assert.equal(rig.pinching, false);
  assert.equal(rig.inertia, false);
  assert.equal(rig.wheel, 0);
  assert.equal(rig.wheelTotal, 0);
  assert.equal(rig.samples, 0);
  assert.equal(rig.reducedMotion, false);
  assert.equal(rig.visible, true);
  assert.equal(rig.enabled, true);
  assert.deepEqual(rig.settings(), gestureSettings());
  assert.deepEqual(rig.state(), {
    tier: 'high',
    sampleCap: 60,
    maxPointers: 8,
    wheelScale: 1,
    offsetX: 0,
    offsetY: 0,
    deltaX: 0,
    deltaY: 0,
    scale: 1,
    velocityX: 0,
    velocityY: 0,
    speed: 0,
    dragging: false,
    pinching: false,
    inertia: false,
    wheel: 0,
    wheelTotal: 0,
    samples: 0,
    reducedMotion: false,
    visible: true,
    reason: 'idle',
    enabled: true,
  });
  const snippet = rig.snippet();
  assert.equal(snippet.name, 'gesture');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.sampleCap, 60);
  assert.equal(snippet.sha256, GESTURE_GLSL_SHA256);
});

test('createGestureRig accumulates drag offsets, velocities and capped samples', () => {
  const rig = createGestureRig({ tier: 'low', settings: { dragThreshold: 2 } });
  assert.equal(rig.sampleCap, 15);

  const start = rig.update(1 / 60, { drag: [0, 0] });
  assert.equal(start.dragging, true);
  assert.equal(start.reason, 'drag');
  assert.equal(start.deltaX, 0);
  assert.equal(start.offsetX, 0);
  assert.equal(start.samples, 1);

  const moved = rig.update(1 / 60, { drag: [10, 0] });
  assert.equal(moved.deltaX, 10);
  assert.equal(moved.deltaY, 0);
  assert.equal(moved.offsetX, 10);
  assert.equal(moved.offsetY, 0);
  close(moved.velocityX, 600);
  assert.equal(moved.velocityY, 0);
  assert.equal(moved.samples, 2);

  const turned = rig.update(1 / 60, { drag: [10, 20] });
  assert.equal(turned.deltaX, 0);
  assert.equal(turned.deltaY, 20);
  assert.equal(turned.offsetX, 10);
  assert.equal(turned.offsetY, 20);
  assert.equal(turned.velocityX, 0);
  close(turned.velocityY, 1200);
  assert.equal(turned.samples, 3);

  const jitter = rig.update(1 / 60, { drag: [10.5, 20.5] });
  assert.equal(jitter.dragging, true);
  assert.equal(jitter.deltaX, 0);
  assert.equal(jitter.deltaY, 0);
  assert.equal(jitter.offsetX, 10);
  assert.equal(jitter.offsetY, 20);
  assert.equal(jitter.velocityX, 0);
  assert.equal(jitter.velocityY, 0);
  assert.equal(jitter.samples, 4);

  const capped = createGestureRig({ settings: { dragThreshold: 0 } });
  for (let i = 0; i <= 20; i += 1) {
    capped.update(1 / 60, { drag: [i, 0] });
  }
  assert.equal(capped.samples, 21);
  assert.deepEqual(capped.setTier('medium'), resolveGestureTier('medium'));
  assert.equal(capped.samples, 21);
  assert.deepEqual(capped.setTier('low'), resolveGestureTier('low'));
  assert.equal(capped.samples, 15);
  assert.equal(capped.tier, 'low');
});

test('createGestureRig coasting decays after release and settles', () => {
  const rig = createGestureRig({ settings: { inertiaDecay: 0.92, inertiaMin: 0.02 } });
  rig.update(1 / 60, { drag: [0, 0] });
  rig.update(1 / 60, { drag: [6, 0] });
  assert.equal(rig.offsetX, 6);
  close(rig.velocityX, 360);

  const coast = rig.update(1 / 60, { drag: null });
  assert.equal(coast.dragging, false);
  assert.equal(coast.samples, 0);
  assert.equal(coast.reason, 'inertia');
  assert.equal(coast.inertia, true);
  close(coast.velocityX, 360 * 0.92);
  close(coast.offsetX, 6 + (360 * 0.92) / 60);

  let last = coast;
  for (let i = 0; i < 300; i += 1) {
    last = rig.update(1 / 60);
  }
  assert.equal(rig.velocityX, 0);
  assert.equal(rig.velocityY, 0);
  assert.equal(rig.speed, 0);
  assert.equal(rig.inertia, false);
  assert.equal(last.reason, 'idle');
  assert.ok(rig.offsetX > coast.offsetX);
});

test('createGestureRig pinches with clamped scale and tier-scaled wheel totals', () => {
  const rig = createGestureRig({ tier: 'medium' });
  const first = rig.update(0.1, { pinch: [[0, 0], [10, 0]] });
  assert.equal(first.pinching, false);
  assert.equal(first.scale, 1);

  const grow = rig.update(0.1, { pinch: [[0, 0], [20, 0]] });
  assert.equal(grow.pinching, true);
  assert.equal(grow.scale, 2);
  assert.equal(grow.reason, 'pinch');

  const shrink = rig.update(0.1, { pinch: [[0, 0], [10, 0]] });
  assert.equal(shrink.pinching, true);
  assert.equal(shrink.scale, 1);
  assert.equal(shrink.reason, 'pinch');

  const released = rig.update(0.1, { pinch: null });
  assert.equal(released.pinching, false);
  assert.equal(released.reason, 'idle');

  const grown = createGestureRig({ scale: 5 });
  grown.update(0.1, { pinch: [[0, 0], [10, 0]] });
  assert.equal(grown.update(0.1, { pinch: [[0, 0], [30, 0]] }).scale, 10);

  const wheelRig = createGestureRig({ tier: 'medium' });
  const w1 = wheelRig.update(0.1, { wheel: 100 });
  close(w1.wheel, 0.15);
  close(w1.wheelTotal, 0.15);
  const w2 = wheelRig.update(0.1, {});
  assert.equal(w2.wheel, 0);
  close(w2.wheelTotal, 0.15);
  const w3 = wheelRig.update(0.1, { wheel: -200 });
  close(w3.wheel, -0.3);
  close(w3.wheelTotal, -0.15);
  const off = createGestureRig({ settings: { wheel: false } });
  assert.equal(off.update(0.1, { wheel: 100 }).wheel, 0);
});

test('createGestureRig holds a reduced-motion static state and freezes when hidden', () => {
  const rig = createGestureRig({
    offset: [4, 6],
    scale: 2,
    velocity: [100, 0],
    reducedMotion: true,
  });
  assert.equal(rig.state().reason, 'reduced-motion');
  assert.equal(rig.inertia, false);

  const held = rig.update(0.1, {
    drag: [10, 10],
    pinch: [[0, 0], [20, 0]],
    wheel: 100,
  });
  assert.equal(held.reason, 'reduced-motion');
  assert.equal(held.offsetX, 4);
  assert.equal(held.offsetY, 6);
  assert.equal(held.scale, 2);
  assert.equal(held.deltaX, 0);
  assert.equal(held.deltaY, 0);
  assert.equal(held.velocityX, 0);
  assert.equal(held.velocityY, 0);
  assert.equal(held.wheel, 0);
  assert.equal(held.dragging, false);
  assert.equal(held.pinching, false);
  assert.equal(held.samples, 0);
  assert.equal(held.inertia, false);

  const live = rig.update(0.1, { reducedMotion: false, drag: [0, 0] });
  assert.equal(live.reducedMotion, false);
  assert.equal(live.dragging, true);
  assert.equal(live.reason, 'drag');
  const moved = rig.update(0.1, { drag: [10, 0] });
  assert.equal(moved.offsetX, 14);
  assert.equal(moved.offsetY, 6);

  const hiddenRig = createGestureRig();
  hiddenRig.update(0.1, { drag: [0, 0] });
  hiddenRig.update(0.1, { drag: [10, 0] });
  assert.equal(hiddenRig.offsetX, 10);
  assert.ok(hiddenRig.speed > 0);
  const frozen = hiddenRig.update(0.1, { visible: false, drag: [30, 0], wheel: 100 });
  assert.equal(frozen.reason, 'hidden');
  assert.equal(frozen.visible, false);
  assert.equal(frozen.offsetX, 10);
  assert.equal(frozen.velocityX, 0);
  assert.equal(frozen.deltaX, 0);
  assert.equal(frozen.wheel, 0);
  assert.equal(frozen.dragging, false);
  assert.equal(frozen.samples, 0);
  const shown = hiddenRig.update(0.1, { visible: true });
  assert.equal(shown.visible, true);
  assert.equal(shown.reason, 'idle');
});

test('createGestureRig switches tiers and settings, resets state and builds snippets', () => {
  const rig = createGestureRig({ tier: 'medium', settings: { dragGain: 1 } });
  assert.deepEqual(rig.setTier('low'), resolveGestureTier('low'));
  assert.equal(rig.tier, 'low');
  assert.equal(rig.sampleCap, 15);
  assert.deepEqual(rig.setSettings({ dragGain: 2, dragThreshold: 0, wheelGain: 2 }), gestureSettings({
    dragGain: 2,
    dragThreshold: 0,
    wheelGain: 2,
  }));
  assert.equal(rig.settings().dragGain, 2);

  rig.update(0.1, { drag: [0, 0] });
  const moved = rig.update(0.1, { drag: [5, 0] });
  assert.equal(moved.deltaX, 10);
  assert.equal(rig.offsetX, 10);
  rig.update(0.1, { wheel: 100 });

  const snippet = rig.snippet();
  assert.equal(snippet.name, 'gesture');
  assert.equal(snippet.tier, 'low');
  assert.equal(snippet.sampleCap, 15);
  assert.equal(snippet.dragGain, 2);
  assert.deepEqual(snippet.offset, [rig.offsetX, rig.offsetY]);
  assert.ok(snippet.offset[0] > 10);
  const overridden = rig.snippet({ tier: 'high', reducedMotion: true, scale: 3 });
  assert.equal(overridden.tier, 'high');
  assert.equal(overridden.sampleCap, 60);
  assert.equal(overridden.reducedMotion, true);
  assert.equal(overridden.scale, 3);
  assert.equal(overridden.uniforms.uReducedMotion.value, 1);

  const reset = rig.reset();
  assert.equal(reset.offsetX, 0);
  assert.equal(reset.offsetY, 0);
  assert.equal(reset.scale, 1);
  assert.equal(reset.velocityX, 0);
  assert.equal(reset.velocityY, 0);
  assert.equal(reset.wheel, 0);
  assert.equal(reset.wheelTotal, 0);
  assert.equal(reset.samples, 0);
  assert.equal(reset.reason, 'idle');
  assert.equal(rig.tier, 'low');
  assert.equal(rig.settings().dragGain, 2);

  assert.throws(() => createGestureRig(null), TypeError);
  assert.throws(() => createGestureRig([]), TypeError);
  assert.throws(() => createGestureRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createGestureRig({ visible: 1 }), TypeError);
  assert.throws(() => createGestureRig({ offset: 'center' }), TypeError);
  assert.throws(() => createGestureRig({ offset: [1] }), TypeError);
  assert.throws(() => createGestureRig({ velocity: null }), TypeError);
  assert.throws(() => createGestureRig({ settings: null }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(0.1, 'fast'), TypeError);
  assert.throws(() => rig.update(0.1, null), TypeError);
  assert.throws(() => rig.update(0.1, []), TypeError);
  assert.throws(() => rig.update(0.1, { reducedMotion: 1 }), TypeError);
  assert.throws(() => rig.update(0.1, { visible: 'yes' }), TypeError);
  assert.throws(() => rig.update(0.1, { drag: 'left' }), TypeError);
  assert.throws(() => rig.update(0.1, { drag: [1] }), TypeError);
  assert.throws(() => rig.update(0.1, { pinch: 'wide' }), TypeError);
  assert.throws(() => rig.update(0.1, { pinch: [[0, 0]] }), TypeError);
  assert.throws(() => rig.update(0.1, { pinch: [[0, 0], [1]] }), TypeError);
  assert.throws(() => rig.update(0.1, { wheel: '100' }), TypeError);
  assert.throws(() => rig.update(0.1, { wheel: Number.NaN }), TypeError);
  assert.throws(() => rig.update(0.1, { settings: null }), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.snippet([]), TypeError);
});

test('gestureSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(GESTURE_GLSL_SHA256, hashOf(GESTURE_GLSL));
  assert.match(GESTURE_GLSL, /MIT License/);
  const snippet = gestureSnippet();
  assert.equal(snippet.name, 'gesture');
  assert.equal(snippet.fragment, GESTURE_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, GESTURE_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    GESTURE_SAMPLE_CAP: 60,
    GESTURE_MAX_POINTERS: 8,
    GESTURE_WHEEL_SCALE: 1,
    GESTURE_INERTIA_DECAY: 0.92,
    GESTURE_DRAG_GAIN: 1,
  });
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.sampleCap, 60);
  assert.equal(snippet.maxPointers, 8);
  assert.equal(snippet.wheelScale, 1);
  assert.deepEqual(snippet.offset, [0, 0]);
  assert.deepEqual(snippet.velocity, [0, 0]);
  assert.deepEqual(snippet.bounds, [1920, 1080]);
  assert.equal(snippet.scale, 1);
  assert.equal(snippet.wheel, 0);
  assert.equal(snippet.dragThreshold, 4);
  assert.equal(snippet.dragGain, 1);
  assert.equal(snippet.pinchThreshold, 0.02);
  assert.equal(snippet.pinchGain, 1);
  assert.equal(snippet.wheelStep, 0.002);
  assert.equal(snippet.wheelGain, 1);
  assert.equal(snippet.inertiaDecay, 0.92);
  assert.equal(snippet.inertiaMin, 0.02);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.enabled, true);
  assert.deepEqual(snippet.uniforms.uOffset.value, [0, 0]);
  assert.deepEqual(snippet.uniforms.uVelocity.value, [0, 0]);
  assert.deepEqual(snippet.uniforms.uBounds.value, [1920, 1080]);
  assert.equal(snippet.uniforms.uScale.value, 1);
  assert.equal(snippet.uniforms.uWheel.value, 0);
  assert.equal(snippet.uniforms.uReducedMotion.value, 0);

  assert.match(snippet.fragment, /uniform vec2 uOffset;/);
  assert.match(snippet.fragment, /uniform vec2 uVelocity;/);
  assert.match(snippet.fragment, /uniform vec2 uBounds;/);
  assert.match(snippet.fragment, /uniform float uScale;/);
  assert.match(snippet.fragment, /uniform float uWheel;/);
  assert.match(snippet.fragment, /uniform float uReducedMotion;/);
  assert.match(snippet.fragment, /GESTURE_SAMPLE_CAP/);
  assert.match(snippet.fragment, /GESTURE_MAX_POINTERS/);
  assert.match(snippet.fragment, /GESTURE_WHEEL_SCALE/);
  assert.match(snippet.fragment, /GESTURE_INERTIA_DECAY/);
  assert.match(snippet.fragment, /GESTURE_DRAG_GAIN/);

  const custom = gestureSnippet({
    tier: 'low',
    dragThreshold: 8,
    dragGain: 2,
    pinchThreshold: 0.1,
    pinchGain: 1.5,
    wheelStep: 0.01,
    wheelGain: 2,
    inertiaDecay: 0.95,
    inertiaMin: 0.05,
    offset: [4, 6],
    velocity: [10, 20],
    scale: 2.5,
    wheel: 0.5,
    bounds: [800, 600],
    reducedMotion: true,
  });
  assert.deepEqual(custom.defines, {
    GESTURE_SAMPLE_CAP: 15,
    GESTURE_MAX_POINTERS: 2,
    GESTURE_WHEEL_SCALE: 0.5,
    GESTURE_INERTIA_DECAY: 0.95,
    GESTURE_DRAG_GAIN: 2,
  });
  assert.equal(custom.tier, 'low');
  assert.equal(custom.sampleCap, 15);
  assert.equal(custom.maxPointers, 2);
  assert.equal(custom.wheelScale, 0.5);
  assert.deepEqual(custom.offset, [4, 6]);
  assert.deepEqual(custom.velocity, [10, 20]);
  assert.deepEqual(custom.bounds, [800, 600]);
  assert.equal(custom.scale, 2.5);
  assert.equal(custom.wheel, 0.5);
  assert.equal(custom.dragThreshold, 8);
  assert.equal(custom.dragGain, 2);
  assert.equal(custom.pinchThreshold, 0.1);
  assert.equal(custom.pinchGain, 1.5);
  assert.equal(custom.wheelStep, 0.01);
  assert.equal(custom.wheelGain, 2);
  assert.equal(custom.inertiaDecay, 0.95);
  assert.equal(custom.inertiaMin, 0.05);
  assert.equal(custom.reducedMotion, true);
  assert.deepEqual(custom.uniforms.uOffset.value, [4, 6]);
  assert.deepEqual(custom.uniforms.uVelocity.value, [10, 20]);
  assert.deepEqual(custom.uniforms.uBounds.value, [800, 600]);
  assert.equal(custom.uniforms.uScale.value, 2.5);
  assert.equal(custom.uniforms.uWheel.value, 0.5);
  assert.equal(custom.uniforms.uReducedMotion.value, 1);

  const updated = gestureSnippet();
  updated.update(0.016, {
    offset: [3, 4],
    velocity: [5, 6],
    scale: 12,
    wheel: 9,
    reducedMotion: true,
    bounds: [320, 180],
  });
  assert.deepEqual(updated.uniforms.uOffset.value, [3, 4]);
  assert.deepEqual(updated.uniforms.uVelocity.value, [5, 6]);
  assert.equal(updated.uniforms.uScale.value, 10);
  assert.equal(updated.uniforms.uWheel.value, 1);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);
  assert.deepEqual(updated.uniforms.uBounds.value, [320, 180]);
  updated.update(0, { scale: 0.5, wheel: -2, reducedMotion: false });
  assert.equal(updated.uniforms.uScale.value, 0.5);
  assert.equal(updated.uniforms.uWheel.value, -1);
  assert.equal(updated.uniforms.uReducedMotion.value, 0);
  updated.update(0, null);

  assert.throws(() => gestureSnippet(null), TypeError);
  assert.throws(() => gestureSnippet([]), TypeError);
  assert.throws(() => gestureSnippet({ offset: 'center' }), TypeError);
  assert.throws(() => gestureSnippet({ offset: [1, 2, 3] }), TypeError);
  assert.throws(() => gestureSnippet({ velocity: null }), TypeError);
  assert.throws(() => gestureSnippet({ scale: '1' }), TypeError);
  assert.throws(() => gestureSnippet({ scale: Number.NaN }), TypeError);
  assert.throws(() => gestureSnippet({ wheel: '0.5' }), TypeError);
  assert.throws(() => gestureSnippet({ wheel: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => gestureSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => gestureSnippet({ bounds: '1920' }), TypeError);
  assert.throws(() => gestureSnippet({ bounds: [1920] }), TypeError);
  assert.throws(() => gestureSnippet({ bounds: [0, 1080] }), TypeError);
  assert.throws(() => gestureSnippet({ dragThreshold: '4' }), TypeError);
  assert.throws(() => gestureSnippet({ dragGain: Number.NaN }), TypeError);
  assert.throws(() => gestureSnippet({ pinchThreshold: '0' }), TypeError);
  assert.throws(() => gestureSnippet({ pinchGain: null }), TypeError);
  assert.throws(() => gestureSnippet({ wheelStep: '0.002' }), TypeError);
  assert.throws(() => gestureSnippet({ wheelGain: true }), TypeError);
  assert.throws(() => gestureSnippet({ inertiaDecay: '0.9' }), TypeError);
  assert.throws(() => gestureSnippet({ inertiaMin: Number.NaN }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0, 'args'), TypeError);
  assert.throws(() => updated.update(0, { offset: 'center' }), TypeError);
  assert.throws(() => updated.update(0, { velocity: [1] }), TypeError);
  assert.throws(() => updated.update(0, { scale: '2' }), TypeError);
  assert.throws(() => updated.update(0, { wheel: '1' }), TypeError);
  assert.throws(() => updated.update(0, { reducedMotion: 'no' }), TypeError);
  assert.throws(() => updated.update(0, { bounds: [1] }), TypeError);
  assert.throws(() => updated.update(0, { bounds: [1, '0'] }), TypeError);
});

test('the gesture module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/gesture/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(?\s*['"]three['"]/);
  assert.doesNotMatch(source, /new\s+THREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /addEventListener|removeEventListener/);
});
