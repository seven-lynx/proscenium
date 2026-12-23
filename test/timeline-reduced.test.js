import assert from 'node:assert/strict';
import test from 'node:test';
import { createTimelineDriver } from '../src/timeline/driver.js';
import { createTimeline } from '../src/timeline/index.js';

function fakeStage(tier = 'static') {
  const state = { tier };
  return {
    stats: () => ({ tier: state.tier, paused: false }),
    set tier(value) {
      state.tier = value;
    },
  };
}

function fakeRoot() {
  const listeners = new Map();
  return {
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
    removeEventListener(type, handler) {
      if (listeners.get(type) === handler) listeners.delete(type);
    },
    emit(type) {
      const handler = listeners.get(type);
      if (!handler) return false;
      handler({ type });
      return true;
    },
    get event() {
      return listeners.get('ns:select');
    },
  };
}

const keyedTimeline = () => createTimeline({
  duration: 2,
  tracks: [
    {
      key: 'x',
      keys: [
        { at: 0, value: 0, ease: 'linear' },
        { at: 1, value: 10, ease: 'linear' },
        { at: 2, value: 20, ease: 'linear' },
      ],
    },
  ],
});

test('static tier returns the first-key pose and one selection advances one keyframe', () => {
  const root = fakeRoot();
  const stage = fakeStage('static');
  const driver = createTimelineDriver(keyedTimeline(), {
    mode: 'time',
    root,
    stage,
    selectEvent: 'ns:select',
  });
  assert.ok(root.event, 'the selection event is registered');
  assert.deepEqual(driver.target(), { x: 0 });
  assert.deepEqual(driver.update(0.05), { x: 0 });
  assert.equal(driver.time, 0, 'time stays fixed under static tier');
  assert.deepEqual(driver.update(0.05), { x: 0 });

  assert.equal(root.emit('ns:select'), true);
  assert.deepEqual(driver.update(0.05), { x: 10 });
  assert.equal(driver.time, 0, 'selection does not start the time driver');
  assert.deepEqual(driver.update(0.05), { x: 10 });
});

test('reducedMotionPose overrides the static pose and is returned as a fresh copy', () => {
  const stage = fakeStage('static');
  const driver = createTimelineDriver(keyedTimeline(), {
    mode: 'time',
    stage,
    reducedMotionPose: { x: 42, label: 'poster', meta: { tone: 'calm' } },
  });
  const first = driver.update(0.05);
  assert.deepEqual(first, { x: 42, label: 'poster', meta: { tone: 'calm' } });
  first.meta.tone = 'changed';
  assert.equal(driver.update(0.05).meta.tone, 'calm');

  stage.tier = 'high';
  driver.update(0.05);
  assert.ok(driver.target().x > 0 && driver.target().x !== 42, 'high tier samples the timeline again');
});

test('destroy removes the selection listener', () => {
  const root = fakeRoot();
  const driver = createTimelineDriver(keyedTimeline(), {
    mode: 'time',
    root,
    stage: fakeStage('static'),
    selectEvent: ['ns:select'],
  });
  driver.destroy();
  assert.equal(root.emit('ns:select'), false);
});
