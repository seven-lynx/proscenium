import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createDirector,
  clampDelta,
  lerpAlpha,
  stepParams,
  MAX_DELTA,
  FRAME_HZ,
} from '../src/director.js';

/** A pure sceneFor: data and tier in, a fresh plain params object out, no side effects. */
function pureSceneFor(data, tier) {
  const selected = Math.min(2, Math.max(0, Math.round(Number(data?.selected) || 0)));
  const tone = tier === 'low' ? 0.4 : tier === 'static' ? 0.2 : 0.8;
  return {
    selected,
    x: selected * 10,
    tone,
    label: `item-${selected}`,
    meta: { tier },
  };
}

test('clampDelta caps at 0.05 s and rejects non-finite or negative input', () => {
  assert.equal(MAX_DELTA, 0.05);
  assert.equal(clampDelta(0), 0);
  assert.equal(clampDelta(1 / 60), 1 / 60);
  assert.equal(clampDelta(0.05), 0.05);
  assert.equal(clampDelta(0.5), 0.05);
  assert.equal(clampDelta(12), 0.05);
  assert.equal(clampDelta(-0.2), 0);
  assert.equal(clampDelta(Number.NaN), 0);
  assert.equal(clampDelta(undefined), 0);
  assert.equal(clampDelta('0.02'), 0.02);
});

test('lerpAlpha is 60 Hz-normalized: one frame equals the smoothing rate, three frames the cap', () => {
  assert.equal(FRAME_HZ, 60);
  const oneFrame = lerpAlpha(1 / 60, 0.18);
  assert.ok(Math.abs(oneFrame - 0.18) < 1e-12);
  const threeFrames = lerpAlpha(0.05, 0.18);
  assert.ok(Math.abs(threeFrames - (1 - Math.pow(0.82, 3))) < 1e-12);
  // A delta past the cap never produces a bigger alpha than the cap.
  assert.equal(lerpAlpha(2, 0.18), threeFrames);
  assert.equal(lerpAlpha(0, 0.18), 0);
  assert.equal(lerpAlpha(Number.NaN, 0.18), 0);
  assert.equal(lerpAlpha(1, 1), 1);
  assert.equal(lerpAlpha(1, 0), 0);
  assert.equal(lerpAlpha(1 / 60, 'bad'), lerpAlpha(1 / 60, 0.18));
});

test('stepParams eases numbers, snaps other values, copies deeply and never mutates inputs', () => {
  const current = { x: 0, label: 'old', meta: { tier: 'low' }, keep: 3 };
  const target = { x: 10, label: 'new', meta: { tier: 'high' } };
  const next = stepParams(current, target, 0.25);
  assert.equal(next.x, 2.5);
  assert.equal(next.label, 'new');
  assert.deepEqual(next.meta, { tier: 'high' });
  assert.equal(next.keep, 3);
  assert.deepEqual(current, { x: 0, label: 'old', meta: { tier: 'low' }, keep: 3 });
  assert.deepEqual(target, { x: 10, label: 'new', meta: { tier: 'high' } });
  next.meta.tier = 'changed';
  assert.equal(target.meta.tier, 'high', 'nested objects are copied');
  assert.equal(stepParams(current, target, 2).x, 10);
  assert.equal(stepParams(current, target, -1).x, 0);
  assert.notEqual(stepParams(current, target, 0.5), current);
});

test('createDirector requires sceneFor and drives a pure sceneFor with fresh copies', () => {
  assert.throws(() => createDirector({}), TypeError);
  let calls = 0;
  const seen = [];
  const sceneFor = (data, tier) => {
    calls += 1;
    seen.push([data, tier]);
    return pureSceneFor(data, tier);
  };

  const director = createDirector({ sceneFor, tier: 'high', data: { selected: 0 } });
  assert.equal(calls, 1);
  assert.deepEqual(seen[0], [{ selected: 0 }, 'high']);
  assert.deepEqual(director.target(), {
    selected: 0, x: 0, tone: 0.8, label: 'item-0', meta: { tier: 'high' },
  });
  assert.deepEqual(director.params(), director.target());

  const input = { selected: 2 };
  const selected = director.select(input);
  assert.equal(calls, 2);
  assert.deepEqual(seen[1], [input, 'high']);
  assert.equal(selected.x, 20);
  // Mutating what select() returned or the caller's input cannot move the director target.
  selected.meta.tier = 'tampered';
  selected.x = -1;
  input.selected = 1;
  assert.deepEqual(director.target(), {
    selected: 2, x: 20, tone: 0.8, label: 'item-2', meta: { tier: 'high' },
  });

  const before = director.params();
  const stepped = director.update(1 / 60);
  assert.equal(calls, 2, 'update never re-invokes sceneFor');
  assert.notEqual(stepped, before);
  assert.ok(Math.abs(stepped.x - 20 * 0.18) < 1e-9);
  assert.equal(stepped.label, 'item-2');
  assert.equal(stepped.meta.tier, 'high');
  // One frame of input moves a scalar toward the target; a clamped 0.05 s moves further.
  const small = director.update(0);
  assert.deepEqual(small, stepped);
  const large = director.update(10);
  assert.ok(large.x > stepped.x && large.x < 20);
  assert.equal(director.snap().x, 20);
});

test('createDirector keeps initialParams and static tiers without animating past targets', () => {
  const director = createDirector({
    sceneFor: pureSceneFor,
    tier: 'static',
    data: { selected: 1 },
    initialParams: { x: 5 },
  });
  assert.equal(director.params().x, 5);
  assert.equal(director.params().tone, 0.2);
  assert.equal(director.update(0).x, 5, 'zero delta leaves current params in place');
  assert.equal(director.update(1 / 60).x > 5, true);
  assert.equal(director.snap().x, 10);
  const fallback = createDirector({ sceneFor: () => null });
  assert.deepEqual(fallback.params(), {});
  assert.deepEqual(fallback.target(), {});
});
