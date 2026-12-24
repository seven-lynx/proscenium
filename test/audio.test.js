import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  applyAudioTier,
  createAudioClock,
  createAudioDriver,
  createGestureUnlock,
  tierAudioState,
} from '../src/audio/index.js';
import { createDirector } from '../src/director.js';
import { createTimeline } from '../src/timeline/index.js';

const near = (actual, expected, tolerance = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is within ${tolerance} of ${expected}`);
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

const fakeStage = (tier = 'high') => {
  const state = { tier };
  return {
    stats: () => ({ tier: state.tier }),
    get tier() {
      return state.tier;
    },
    set tier(value) {
      state.tier = value;
    },
  };
};

function fakeRoot() {
  const map = new Map();
  return {
    map,
    addEventListener(type, handler, options) {
      map.set(type, { handler, options });
    },
    removeEventListener(type, handler) {
      if (map.get(type)?.handler === handler) map.delete(type);
    },
  };
}

test('createAudioClock reads the context clock monotonically and falls back to wall time', () => {
  const context = { currentTime: 1.5, state: 'running' };
  const clock = createAudioClock(context, { now: () => 99 });
  assert.equal(clock.now(), 1.5);
  context.currentTime = 2.25;
  assert.equal(clock.now(), 2.25);
  context.currentTime = 1;
  assert.equal(clock.now(), 2.25, 'a backwards context time never rewinds the clock');
  assert.equal(clock.state, 'running');
  assert.equal(clock.context, context);

  const fallback = createAudioClock({ currentTime: undefined, state: 'suspended' }, { now: () => 7 });
  assert.equal(fallback.now(), 7);
  const absent = createAudioClock(null, { now: () => 3 });
  assert.equal(absent.now(), 3);
  assert.equal(absent.state, 'absent');
  const defaulted = createAudioClock();
  assert.equal(typeof defaulted.now(), 'number');
});

test('createAudioClock forwards resume and suspend without throwing', async () => {
  const calls = [];
  const context = {
    currentTime: 0,
    state: 'suspended',
    resume() {
      calls.push('resume');
      this.state = 'running';
      return Promise.resolve();
    },
    suspend() {
      calls.push('suspend');
      this.state = 'suspended';
      return Promise.resolve();
    },
  };
  const clock = createAudioClock(context);
  assert.equal(await clock.resume(), true);
  assert.equal(context.state, 'running');
  assert.equal(await clock.resume(), true, 'an already running context is a no-op');
  assert.equal(await clock.suspend(), true);
  assert.equal(context.state, 'suspended');
  assert.equal(await clock.suspend(), true, 'an already suspended context is a no-op');
  assert.deepEqual(calls, ['resume', 'suspend']);

  const throwingResume = createAudioClock({ state: 'suspended', resume() { throw new Error('nope'); } });
  assert.equal(await throwingResume.resume(), false);
  const rejectingSuspend = createAudioClock({
    state: 'running',
    suspend: () => Promise.reject(new Error('blocked')),
  });
  assert.equal(await rejectingSuspend.suspend(), false);
  const noMethods = createAudioClock({ state: 'running' });
  assert.equal(await noMethods.resume(), true, 'running context needs no resume');
  assert.equal(await noMethods.suspend(), false, 'no suspend method reports false');
});

test('createGestureUnlock resolves immediately when the context is already running', async () => {
  const root = fakeRoot();
  let unlocks = 0;
  const gate = createGestureUnlock({ state: 'running' }, {
    root,
    onUnlock: () => { unlocks += 1; },
  });
  assert.equal(gate.unlocked, true);
  assert.equal(await gate.ready, true);
  assert.equal(root.map.size, 0, 'no listeners are registered for a running context');
  assert.equal(unlocks, 0, 'onUnlock fires only for an unlock, not an already-live context');
  gate.dispose();
});

test('createGestureUnlock resumes once on the first gesture and removes every listener', async () => {
  const root = fakeRoot();
  let resumes = 0;
  let unlocks = 0;
  const context = {
    state: 'suspended',
    resume() {
      resumes += 1;
      this.state = 'running';
      return Promise.resolve();
    },
  };
  const gate = createGestureUnlock(context, {
    root,
    events: ['pointerdown', 'keydown'],
    onUnlock: () => { unlocks += 1; },
  });
  assert.equal(gate.unlocked, false);
  assert.deepEqual([...root.map.keys()], ['pointerdown', 'keydown']);
  assert.equal(root.map.get('pointerdown').options.passive, true);
  const handler = root.map.get('pointerdown').handler;

  const result = handler();
  assert.equal(result, undefined, 'the listener handler does not return the promise');
  assert.equal(await gate.ready, true);
  assert.equal(gate.unlocked, true);
  assert.equal(resumes, 1);
  assert.equal(unlocks, 1);
  assert.equal(root.map.size, 0, 'all gesture listeners are removed after unlocking');
  assert.equal(await gate.unlock(), true);
  assert.equal(resumes, 1, 'a second unlock is a no-op');
});

test('createGestureUnlock keeps listeners armed after a rejected resume and disposes cleanly', async () => {
  const root = fakeRoot();
  let attempts = 0;
  const context = {
    state: 'suspended',
    resume() {
      attempts += 1;
      return attempts === 1 ? Promise.reject(new Error('denied')) : Promise.resolve();
    },
  };
  const gate = createGestureUnlock(context, { root, events: ['pointerdown'] });
  assert.equal(await gate.unlock(), false);
  assert.equal(gate.unlocked, false);
  assert.equal(root.map.size, 1, 'a denied resume leaves the gesture armed');
  assert.equal(await gate.unlock(), true);
  assert.equal(gate.unlocked, true);
  assert.equal(root.map.size, 0);
  assert.equal(await gate.ready, true);

  const secondRoot = fakeRoot();
  const disposed = createGestureUnlock({ state: 'suspended', resume: () => Promise.resolve() }, {
    root: secondRoot,
    events: ['pointerdown', 'touchend'],
  });
  disposed.dispose();
  assert.equal(secondRoot.map.size, 0);
  assert.equal(disposed.unlocked, false);
  assert.equal(await disposed.ready, false);
  assert.equal(await disposed.unlock(), false);
  assert.equal(await disposed.ready, false);

  assert.throws(
    () => createGestureUnlock({ state: 'suspended' }, { root: null }),
    TypeError,
    'a suspended context needs a root to listen on',
  );
});

test('tierAudioState pauses and mutes on paused, static and unavailable tiers only', () => {
  for (const tier of ['paused', 'static', 'unavailable']) {
    assert.deepEqual(tierAudioState(tier), { tier, paused: true, muted: true });
  }
  for (const tier of ['high', 'medium', 'low']) {
    assert.deepEqual(tierAudioState(tier), { tier, paused: false, muted: false });
  }
  assert.deepEqual(tierAudioState({ quality: 'low' }), { tier: 'low', paused: false, muted: false });
  assert.deepEqual(tierAudioState({ tier: 'paused' }), { tier: 'paused', paused: true, muted: true });
  assert.deepEqual(tierAudioState(undefined), { tier: 'high', paused: false, muted: false });
});

test('applyAudioTier suspends and mutes on a stopped tier, then restores gain and resumes', () => {
  const calls = [];
  const audio = {
    state: 'running',
    muted: false,
    gain: { value: 1 },
    suspend() {
      calls.push('suspend');
      this.state = 'suspended';
    },
    resume() {
      calls.push('resume');
      this.state = 'running';
    },
  };
  const paused = applyAudioTier(audio, 'static');
  assert.deepEqual(paused, { tier: 'static', paused: true, muted: true });
  assert.deepEqual(calls, ['suspend']);
  assert.equal(audio.muted, true);
  assert.equal(audio.gain.value, 0);

  const live = applyAudioTier(audio, 'high');
  assert.deepEqual(live, { tier: 'high', paused: false, muted: false });
  assert.deepEqual(calls, ['suspend', 'resume']);
  assert.equal(audio.muted, false);
  assert.equal(audio.gain.value, 1);

  applyAudioTier(audio, 'medium', { level: 0.6 });
  assert.equal(audio.gain.value, 0.6, 'a live tier returns to the requested level');

  const hostile = {
    suspend() { throw new Error('cannot suspend'); },
    gain: null,
  };
  assert.equal(applyAudioTier(hostile, 'paused').paused, true, 'a throwing handle never throws');
  const rejecting = {
    suspend: () => Promise.reject(new Error('blocked')),
    gain: { value: 1 },
  };
  assert.equal(applyAudioTier(rejecting, 'paused').muted, true);
});

test('createAudioDriver advances the timeline from the audio clock and fires markers once', () => {
  let now = 10;
  const timeline = linearTimeline(2);
  timeline.markers({ at: 0.5, name: 'mid' }, { at: 1.5, name: 'late' });
  const seen = [];
  const targets = [];
  const director = createDirector({ sceneFor: (data) => data, tier: 'high' });
  const driver = createAudioDriver(timeline, {
    clock: { now: () => now },
    stage: fakeStage('high'),
    onMarker: (marker) => seen.push(marker.name),
    director,
    onTarget: (target) => targets.push(target.x),
  });
  assert.equal(driver.update().x, 0);
  assert.equal(driver.time, 0);
  now = 10.5;
  near(driver.update().x, 25);
  near(driver.time, 0.5);
  assert.deepEqual(seen, ['mid']);
  now = 11.5;
  near(driver.update().x, 75);
  near(driver.time, 1.5);
  assert.deepEqual(seen, ['mid', 'late']);
  near(driver.update().x, 75, 1e-9);
  assert.deepEqual(seen, ['mid', 'late'], 'markers fire at most once');
  assert.deepEqual(director.target(), { x: 75 });
  near(targets[0], 0);
  near(targets[1], 25);
  near(targets[2], 75);
  near(driver.progress, 0.75);
  driver.speed = 2;
  now = 11.625;
  near(driver.update().x, 87.5);
  near(driver.time, 1.75, 1e-9);
});

test('createAudioDriver pauses without a jump, mutes audio on a paused tier and resumes', () => {
  let now = 0;
  const timeline = linearTimeline(4);
  const stage = fakeStage('high');
  const calls = [];
  const audio = {
    gain: { value: 1 },
    muted: false,
    suspend() { calls.push('suspend'); },
    resume() { calls.push('resume'); },
  };
  const driver = createAudioDriver(timeline, {
    clock: { now: () => now },
    stage,
    audio,
  });
  driver.update();
  now = 1;
  near(driver.update().x, 25);
  near(driver.time, 1);
  assert.deepEqual(calls, ['resume'], 'a live tier applies the audible posture once');
  assert.equal(audio.muted, false);

  stage.tier = 'paused';
  now = 2;
  const pausedPose = driver.update();
  near(pausedPose.x, 25, 1e-9);
  near(driver.time, 1, 1e-9);
  assert.equal(audio.muted, true);
  assert.equal(audio.gain.value, 0);
  assert.deepEqual(calls, ['resume', 'suspend']);

  now = 5;
  near(driver.update().x, 25, 1e-9);
  near(driver.time, 1, 1e-9, 'time stays frozen while the tier is paused');
  assert.deepEqual(calls, ['resume', 'suspend'], 'the posture is not reapplied on every paused frame');

  stage.tier = 'high';
  driver.update();
  near(driver.time, 1, 1e-9, 'resume re-anchors at the frozen time');
  now = 5.5;
  near(driver.update().x, 37.5, 1e-6);
  near(driver.time, 1.5, 1e-9);
  assert.equal(audio.muted, false);
  assert.equal(audio.gain.value, 1);
  assert.deepEqual(calls, ['resume', 'suspend', 'resume']);

  driver.pause();
  now = 6;
  near(driver.update().x, 37.5, 1e-6);
  assert.equal(audio.muted, true, 'a caller pause also mutes the audio');
  near(driver.time, 1.5, 1e-9);
});

test('createAudioDriver loops through markers, clamps at the end and rejects a bad timeline', () => {
  let now = 0;
  const looping = linearTimeline(1);
  looping.markers({ at: 0.75, name: 'wrap' });
  const seen = [];
  const loopDriver = createAudioDriver(looping, {
    clock: { now: () => now },
    loop: true,
    onMarker: (marker) => seen.push(marker.name),
  });
  loopDriver.update();
  now = 1.25;
  near(loopDriver.update().x, 25);
  near(loopDriver.time, 0.25);
  assert.deepEqual(seen, ['wrap']);
  now = 2.75;
  near(loopDriver.update().x, 75);
  near(loopDriver.time, 0.75);
  assert.equal(loopDriver.playing, true);
  assert.equal(loopDriver.loop, true);
  loopDriver.loop = false;
  assert.equal(loopDriver.loop, false);

  now = 0;
  const ending = linearTimeline(1);
  const endDriver = createAudioDriver(ending, { clock: { now: () => now }, loop: false });
  endDriver.update();
  now = 1.5;
  near(endDriver.update().x, 100);
  assert.equal(endDriver.playing, false);
  assert.equal(endDriver.time, 1);
  now = 3;
  near(endDriver.update().x, 100);
  assert.equal(endDriver.time, 1, 'a finished timeline stays at the end');

  let wallNow = 0.25;
  const wall = createAudioDriver(linearTimeline(1), { now: () => wallNow });
  near(wall.update().x, 0);
  wallNow = 0.75;
  near(wall.update().x, 50);

  assert.throws(() => createAudioDriver(null), TypeError);
  assert.throws(() => createAudioDriver({ seek() {} }), TypeError);
});

test('the audio module imports no three and constructs no AudioContext', () => {
  const source = readFileSync(new URL('../src/audio/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/new\s+AudioContext\b/.test(source), 'the caller owns the AudioContext');
  assert.ok(!/window\.|document\./.test(source), 'no DOM globals at import time');
});
