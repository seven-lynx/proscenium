import assert from 'node:assert/strict';
import test from 'node:test';
import { createDirector } from '../src/director.js';
import { createTimelineDriver } from '../src/timeline/driver.js';
import { createTimeline } from '../src/timeline/index.js';

const near = (actual, expected, tolerance = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is within ${tolerance} of ${expected}`);
};

const fakeStage = (tier = 'high') => {
  const state = { tier };
  return {
    stats: () => ({ tier: state.tier, paused: state.tier === 'paused' }),
    set tier(value) {
      state.tier = value;
    },
  };
};

const linearTimeline = (duration = 2) => createTimeline({
  duration,
  tracks: [
    {
      key: 'x',
      keys: [
        { at: 0, value: 0, ease: 'linear' },
        { at: duration, value: 100, ease: 'linear' },
      ],
    },
  ],
});

function fakeRoot() {
  const listeners = new Map();
  const state = { scrollTop: 0, scrollHeight: 1000, clientHeight: 500, writes: 0 };
  return {
    get scrollTop() {
      return state.scrollTop;
    },
    set scrollTop(value) {
      state.writes += 1;
      state.scrollTop = value;
    },
    get scrollHeight() {
      return state.scrollHeight;
    },
    get clientHeight() {
      return state.clientHeight;
    },
    get writes() {
      return state.writes;
    },
    get listener() {
      return listeners.get('scroll');
    },
    addEventListener(type, handler, options) {
      listeners.set(type, { handler, options });
    },
    removeEventListener(type, handler) {
      if (listeners.get(type)?.handler === handler) listeners.delete(type);
    },
    scrollTo() {
      state.writes += 1;
    },
  };
}

test('time mode advances by clamped delta, respects speed, play/pause and loop', () => {
  const timeline = linearTimeline();
  const stage = fakeStage();
  const driver = createTimelineDriver(timeline, { mode: 'time', stage });
  near(driver.update(0.01).x, 0.5);
  near(driver.time, 0.01);
  driver.update(5);
  near(driver.time, 0.06, 1e-9);
  driver.speed = 2;
  driver.update(0.02);
  near(driver.time, 0.1, 1e-9);
  driver.pause();
  assert.equal(driver.playing, false);
  driver.update(0.05);
  near(driver.time, 0.1, 1e-9);
  driver.play();
  driver.update(0.05);
  near(driver.time, 0.2, 1e-9);

  const looping = createTimelineDriver(linearTimeline(1), { mode: 'time', stage, loop: true });
  looping.speed = 30;
  looping.update(0.05);
  near(looping.time, 0.5, 1e-9);
  assert.equal(looping.progress, 0.5);

  const ending = createTimelineDriver(linearTimeline(1), { mode: 'time', stage });
  ending.speed = 30;
  ending.update(0.05);
  assert.equal(ending.time, 1);
  assert.equal(ending.playing, false);
});

test('time mode stops while the stage tier is paused or static', () => {
  const timeline = linearTimeline();
  const stage = fakeStage('paused');
  const driver = createTimelineDriver(timeline, { mode: 'time', stage });
  driver.update(0.05);
  assert.equal(driver.time, 0);
  stage.tier = 'static';
  driver.update(0.05);
  assert.equal(driver.time, 0);
  stage.tier = 'high';
  driver.update(0.05);
  near(driver.time, 0.05, 1e-9);
});

test('markers fire once and the driver feeds createDirector as target source', () => {
  const timeline = linearTimeline();
  timeline.markers({ at: 0.5, name: 'mid' }, { at: 1.5, name: 'late' });
  const seen = [];
  const director = createDirector({ sceneFor: (data) => data, tier: 'high' });
  const driver = createTimelineDriver(timeline, {
    mode: 'time',
    stage: fakeStage(),
    director,
    onMarker: (marker) => seen.push(marker.name),
  });
  for (let index = 0; index < 50; index += 1) driver.update(0.05);
  assert.equal(driver.time, 2);
  assert.deepEqual(seen, ['mid', 'late']);
  assert.deepEqual(director.target(), { x: 100 });
  assert.deepEqual(driver.target(), { x: 100 });
  driver.update(0.05);
  assert.deepEqual(seen, ['mid', 'late']);
});

test('scroll mode uses a passive listener and lerp without preventing or rewriting scroll', () => {
  const root = fakeRoot();
  const timeline = linearTimeline();
  const driver = createTimelineDriver(timeline, {
    mode: 'scroll',
    root,
    stage: fakeStage(),
    smoothing: 0.5,
  });
  const listener = root.listener;
  assert.ok(listener, 'a scroll listener is registered');
  assert.equal(listener.options?.passive, true, 'the scroll listener is passive');

  root.scrollTop = 250;
  const writesBefore = root.writes;
  let prevented = false;
  listener.handler({ preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
  driver.update(1 / 60);
  near(driver.progress, 0.25, 1e-9);
  near(driver.time, 0.5, 1e-9);
  near(timeline.sample().x, 25, 1e-9);
  for (let index = 0; index < 40; index += 1) driver.update(1 / 60);
  near(driver.progress, 0.5, 1e-6);
  near(timeline.sample().x, 50, 1e-4);
  assert.equal(prevented, false);
  assert.equal(root.writes, writesBefore, 'scrollTop is never written');
  assert.equal(root.scrollTop, 250);

  driver.destroy();
  assert.equal(root.listener, undefined);
});

const settle = (driver) => {
  for (let index = 0; index < 60; index += 1) driver.update(1 / 60);
};

test('a scroll range measures progress from the pinned region, not the document', () => {
  const root = fakeRoot();
  const timeline = linearTimeline();
  const driver = createTimelineDriver(timeline, {
    mode: 'scroll',
    root,
    stage: fakeStage(),
    smoothing: 0.5,
    scrollRange: { start: 200, length: 800 },
  });
  assert.equal(driver.progress, 0, 'the first pixel of the document is before the range: progress 0');

  root.scrollTop = 100;
  root.listener.handler({ preventDefault() {} });
  settle(driver);
  assert.equal(driver.progress, 0, 'above the range start progress is 0');

  root.scrollTop = 250;
  root.listener.handler({ preventDefault() {} });
  settle(driver);
  near(driver.progress, 0.0625, 1e-9, 'document progress 0.5 is 0.0625 of the pinned range');

  root.scrollTop = 600;
  root.listener.handler({ preventDefault() {} });
  settle(driver);
  near(driver.progress, 0.5, 1e-9);

  root.scrollTop = 1000;
  root.listener.handler({ preventDefault() {} });
  settle(driver);
  near(driver.progress, 1, 1e-9);

  root.scrollTop = 1400;
  root.listener.handler({ preventDefault() {} });
  settle(driver);
  near(driver.progress, 1, 1e-9, 'past the range the progress stays clamped at 1');
  assert.equal(timeline.sample().x, 100, 'the timeline is at the end of the range, not of the document');

  driver.destroy();
});

test('a scroll range function is re-read, so a resize remeasures the pin', () => {
  const root = fakeRoot();
  const timeline = linearTimeline();
  let range = { start: 0, length: 1000 };
  const driver = createTimelineDriver(timeline, {
    mode: 'scroll',
    root,
    stage: fakeStage(),
    smoothing: 0.5,
    scrollRange: () => range,
  });
  root.scrollTop = 500;
  root.listener.handler({ preventDefault() {} });
  settle(driver);
  near(driver.progress, 0.5, 1e-9);
  range = { start: 500, length: 400 };
  root.listener.handler({ preventDefault() {} });
  settle(driver);
  near(driver.progress, 0, 1e-9, 'the new range starts where the scroll position is');
  root.scrollTop = 700;
  root.listener.handler({ preventDefault() {} });
  settle(driver);
  near(driver.progress, 0.5, 1e-9);
  driver.destroy();
});

test('scroll mode also pauses with a paused stage tier', () => {
  const root = fakeRoot();
  const stage = fakeStage('paused');
  const timeline = linearTimeline();
  const driver = createTimelineDriver(timeline, { mode: 'scroll', root, stage, smoothing: 0.5 });
  root.scrollTop = 250;
  root.listener.handler({ preventDefault() {} });
  driver.update(1 / 60);
  assert.equal(driver.time, 0);
  stage.tier = 'high';
  driver.update(1 / 60);
  near(driver.time, 0.5, 1e-9);
});
