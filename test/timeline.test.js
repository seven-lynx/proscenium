import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTimeline,
  cubicBezier,
  inOutCubic,
  inQuad,
  linear,
  outExpo,
} from '../src/timeline/index.js';

const near = (actual, expected, tolerance = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is within ${tolerance} of ${expected}`);
};

test('easings produce their defined values and clamp outside 0..1', () => {
  near(linear(0.25), 0.25);
  near(inQuad(0.5), 0.25);
  near(inOutCubic(0.25), 0.0625);
  near(inOutCubic(0.75), 0.9375);
  near(outExpo(0), 0);
  near(outExpo(0.5), 0.96875);
  near(outExpo(1), 1);
  assert.equal(inQuad(-2), 0);
  assert.equal(outExpo(4), 1);
  near(cubicBezier(0, 0, 1, 1)(0.5), 0.5);
  near(cubicBezier(0.25, 0.1, 0.25, 1)(0.5), 0.8024033877, 1e-6);
});

test('keys are ordered and seek clamps at both ends', () => {
  const timeline = createTimeline({
    duration: 4,
    tracks: [
      {
        key: 'x',
        keys: [
          { at: 2, value: 20, ease: 'linear' },
          { at: 0, value: 0, ease: 'inQuad' },
          { at: 1, value: 10, ease: 'outExpo' },
        ],
      },
    ],
  });
  assert.equal(timeline.seek(-5), 0);
  assert.equal(timeline.time, 0);
  assert.equal(timeline.sample().x, 0);
  timeline.seek(0.5);
  assert.equal(timeline.sample().x, 2.5);
  timeline.seek(1);
  assert.equal(timeline.sample().x, 10);
  timeline.seek(1.5);
  near(timeline.sample().x, 19.6875);
  timeline.seek(99);
  assert.equal(timeline.seek(99), 4);
  assert.equal(timeline.sample().x, 20);
});

test('sample returns a fresh plain object without mutating its base params', () => {
  const base = { opacity: 1, nested: { label: 'stage' }, list: [1, 2] };
  const timeline = createTimeline({
    duration: 2,
    tracks: [
      { key: 'color', keys: [{ at: 0, value: [0.2, 0.4, 0.8] }] },
      { key: 'nested', keys: [{ at: 0, value: { label: 'moved' } }] },
    ],
  });
  timeline.seek(1);
  const first = timeline.sample(base);
  assert.deepEqual(first, {
    opacity: 1,
    nested: { label: 'moved' },
    list: [1, 2],
    color: [0.2, 0.4, 0.8],
  });
  assert.notEqual(first, base);
  assert.notEqual(first.nested, base.nested);
  assert.notEqual(first.list, base.list);
  assert.notEqual(first.color, timeline.sample().color);
  first.color[0] = 99;
  first.nested.label = 'changed';
  assert.deepEqual(timeline.sample(base).color, [0.2, 0.4, 0.8]);
  assert.deepEqual(timeline.sample(base).nested, { label: 'moved' });
  assert.deepEqual(base, { opacity: 1, nested: { label: 'stage' }, list: [1, 2] });
  assert.equal(Object.getPrototypeOf(timeline.sample()), Object.prototype);
});

test('markers register with clamped times and sort by time', () => {
  const timeline = createTimeline({ duration: 3 });
  const markers = timeline.markers(
    { at: 2, name: 'middle' },
    { at: -1, name: 'start' },
    { at: 8, name: 'end' },
  );
  assert.deepEqual(markers, [
    { at: 0, name: 'start' },
    { at: 2, name: 'middle' },
    { at: 3, name: 'end' },
  ]);
  markers[0].name = 'mutated';
  assert.equal(timeline.markers()[0].name, 'start');
  assert.equal(timeline.markers({ at: 1, name: 'added' }).length, 4);
});
