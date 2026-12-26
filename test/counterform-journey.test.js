import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  CHAPTERS,
  TWEEN_MS,
  advance,
  cameraAt,
  chapterAt,
  chapterRanges,
  chapterTicks,
  createJourney,
  createReadiness,
  drag,
  driftOffset,
  end,
  home,
  introProgress,
  key,
  mayDrawFirstFrame,
  resolveTask,
  setChapter,
  stepChapter,
  wheel,
} from '../showcase/counterform/journey.js';

const read = (name) => readFileSync(new URL(`../showcase/counterform/${name}`, import.meta.url), 'utf8');

function run(state, deltas) {
  for (const delta of deltas) advance(state, delta);
  return state;
}

test('five chapters sit on one master progress with even sections', () => {
  assert.equal(CHAPTERS.length, 5);
  const ranges = chapterRanges();
  assert.equal(ranges.length, 5);
  assert.equal(ranges[0].start, 0);
  assert.equal(ranges[4].end, 1);
  assert.equal(ranges[2].center, 2);
  assert.equal(chapterAt(0), 0);
  assert.equal(chapterAt(0.49), 0);
  assert.equal(chapterAt(0.51), 1);
  assert.equal(chapterAt(4.4), 4);
  for (const range of ranges) {
    assert.ok(range.start < range.end, 'a section has positive width');
    assert.equal(range.center, range.index);
  }
});

test('one tween moves the camera from chapter 1 to chapter 2 and stops', () => {
  const state = createJourney({ reducedMotion: true });
  const start = cameraAt(state).position[2];
  stepChapter(state, 1);
  assert.equal(state.target, 1);
  run(state, [TWEEN_MS / 2]);
  assert.ok(state.progress > 0 && state.progress < 1, 'the tween is between chapters');
  run(state, [TWEEN_MS]);
  assert.equal(state.progress, 1, 'the tween lands exactly on the chapter');
  assert.equal(state.chapter, 1);
  const settled = cameraAt(state).position[2];
  assert.ok(settled < start, 'chapter 2 moves the camera forward');
  run(state, [2000]);
  assert.equal(state.progress, 1, 'a settled tween does not creep');
});

test('wheel, drag, arrow, Home and End step the master progress', () => {
  const state = createJourney({ reducedMotion: true });
  assert.equal(wheel(state, 3), 0, 'a tiny wheel jitter does not step');
  assert.equal(wheel(state, 120), 1);
  assert.equal(chapterAt(state.target), 1);
  // The step lock is 660 ms, the whole settle: a deliberate notch inside it is spent.
  run(state, [660]);
  assert.equal(drag(state, -10), 0, 'a short drag does not step');
  assert.equal(drag(state, -140), 1);
  assert.equal(chapterAt(state.target), 2);
  run(state, [660]);
  assert.equal(key(state, 'ArrowRight'), 1);
  assert.equal(chapterAt(state.target), 3);
  run(state, [660]);
  assert.equal(key(state, 'ArrowLeft'), -1);
  assert.equal(chapterAt(state.target), 2);
  assert.equal(key(state, 'Home'), -1);
  assert.equal(state.target, 0);
  assert.equal(key(state, 'End'), 1);
  assert.equal(state.target, 4);
  assert.equal(stepChapter(state, 1).target, 4, 'End clamps at the last chapter');
  assert.equal(home(state).target, 0);
});

test('keyboard reaches chapter 2 from chapter 1 with a visible state change', () => {
  const state = createJourney({ reducedMotion: true });
  setChapter(state, 1);
  const before = chapterTicks(state).map((tick) => tick.active);
  assert.deepEqual(before, [false, true, false, false, false]);
  key(state, 'ArrowRight');
  advance(state, TWEEN_MS);
  const after = chapterTicks(state);
  assert.deepEqual(after.map((tick) => tick.active), [false, false, true, false, false]);
  assert.ok(after.some((tick) => tick.active), 'the state is visible as the active tick');
  assert.equal(after[2].reached, true);
  assert.equal(after[3].reached, false);
});

test('progress is identical at 60 Hz and at 120 Hz, tween and drift included', () => {
  const sixty = createJourney();
  const hundredTwenty = createJourney();
  const frames60 = Array.from({ length: 300 }, () => 16.6667);
  const frames120 = Array.from({ length: 600 }, () => 8.33335);
  run(sixty, frames60.slice(0, 30));
  run(hundredTwenty, frames120.slice(0, 60));
  wheel(sixty, 120);
  wheel(hundredTwenty, 120);
  run(sixty, frames60.slice(30));
  run(hundredTwenty, frames120.slice(60));
  assert.equal(sixty.steps, hundredTwenty.steps, 'same number of fixed substeps');
  assert.equal(sixty.elapsedUs, hundredTwenty.elapsedUs);
  assert.equal(sixty.progress, hundredTwenty.progress, 'same master progress');
  assert.equal(sixty.driftMs, hundredTwenty.driftMs, 'same drift phase');
  assert.deepEqual(cameraAt(sixty), cameraAt(hundredTwenty), 'same camera');

  const single = createJourney();
  advance(single, 1000);
  const doubled = createJourney();
  advance(doubled, 500);
  advance(doubled, 500);
  assert.equal(single.progress, doubled.progress, 'the split of the same elapsed time does not matter');
});

test('ambient drift moves the camera but never the progress, and stops under reduced motion', () => {
  const moving = createJourney();
  advance(moving, 6000);
  const offset = driftOffset(moving);
  assert.ok(Math.abs(offset.x) > 0, 'drift is alive');
  assert.equal(moving.progress, 0, 'drift never changes progress');
  const still = createJourney({ reducedMotion: true });
  advance(still, 6000);
  assert.deepEqual(driftOffset(still), { x: 0, y: 0 });
  assert.equal(still.driftMs, 0, 'the drift clock does not even run');
  const a = cameraAt(moving);
  const b = cameraAt(still);
  assert.notDeepEqual(a.position, b.position, 'reduced motion removes the drift');
  assert.deepEqual(a.lookAt, b.lookAt, 'but not the chapter path');
});

test('readiness gates the first frame and time cannot open it', () => {
  const readiness = createReadiness([
    { id: 'context', weight: 1 },
    { id: 'program', weight: 1 },
    { id: 'atlas', weight: 2 },
  ]);
  assert.equal(readiness.progress, 0);
  assert.equal(readiness.ready, false);
  assert.equal(mayDrawFirstFrame({ readiness }), false);
  resolveTask(readiness, 'context');
  resolveTask(readiness, 'program');
  assert.equal(readiness.progress, 0.5, 'weights are real');
  const journey = createJourney();
  advance(journey, 60000);
  assert.equal(mayDrawFirstFrame({ readiness }), false, 'a minute of clock opens nothing');
  assert.deepEqual(readiness.pending(), ['atlas']);
  resolveTask(readiness, 'atlas');
  assert.equal(readiness.ready, true);
  assert.equal(introProgress(readiness), 1);
  assert.equal(mayDrawFirstFrame({ readiness }), true);
  assert.equal(mayDrawFirstFrame({ readiness, reducedMotion: true }), false);
  assert.equal(mayDrawFirstFrame({ readiness, contextLost: true }), false);
});

test('readiness rejects an empty or malformed registry', () => {
  assert.throws(() => createReadiness([]), TypeError);
  assert.throws(() => createReadiness([{ weight: 1 }]), TypeError);
  assert.throws(() => createReadiness([{ id: 'a', weight: 0 }]), TypeError);
  assert.throws(() => resolveTask(createReadiness(['a']), 'b'), /unknown task/);
});

test('the skip control is in the first byte, before the canvas box, and is a real button', () => {
  const html = read('index.html');
  const skip = html.indexOf('id="skip-intro"');
  const stage = html.indexOf('id="stage-box"');
  const script = html.indexOf('dist/counterform.js');
  assert.ok(skip > 0, 'the skip is in the page');
  assert.ok(stage > 0, 'the canvas box is in the page');
  assert.ok(skip < stage, 'the skip is present before the canvas box');
  assert.ok(skip < script, 'the skip is present before the bundle');
  const head = html.slice(0, html.indexOf('<body'));
  assert.match(head, /prefers-reduced-motion/, 'the pre-paint script reads reduced motion');
  assert.match(head, /webgl2/);
  assert.match(html, /<button[^>]+id="skip-intro"/);
  assert.match(html, /aria-live="polite"/, 'the shell carries a polite live region');
  assert.equal(/timer|setTimeout\([^)]*first/i.test(read('main.js')), false, 'no timer draws the first frame');
});

test('main draws only through mayDrawFirstFrame and reports a renderer', () => {
  const source = read('main.js');
  assert.match(source, /mayDrawFirstFrame/);
  assert.match(source, /__CF__/);
  assert.match(source, /WEBGL_debug_renderer_info/);
  assert.match(source, /prefers-reduced-motion/);
  assert.equal(/canvas\.getContext\('webgl2'/.test(source), true);
  assert.equal(/requestAnimationFrame/.test(source), true);
});

test('a four-event 8 px burst moves no chapter', () => {
  const state = createJourney({ reducedMotion: true });
  const results = [];
  for (let index = 0; index < 4; index += 1) {
    results.push(wheel(state, 8));
    advance(state, 33);
  }
  assert.deepEqual(results, [0, 0, 0, 0], 'no event of the burst steps');
  assert.equal(state.target, 0, 'the chapter is still the first');
  advance(state, 200);
  assert.equal(state.target, 0, 'the gesture settled without stepping');
});

test('one 120 px notch moves exactly one chapter', () => {
  const state = createJourney({ reducedMotion: true });
  advance(state, 100);
  assert.equal(wheel(state, 120), 1, 'the notch steps on arrival');
  assert.equal(chapterAt(state.target), 1);
  assert.equal(wheel(state, 120), 0, 'a second notch inside the lock does not step');
  advance(state, TWEEN_MS);
  assert.equal(state.progress, 1);
});

test('the recorded 31-event 400 px flick moves at most one chapter', () => {
  const state = createJourney({ reducedMotion: true });
  const shape = [6, 20, 10, 16, 8, 18, 12, 14];
  const raw = Array.from({ length: 31 }, (_, index) => shape[index % shape.length]);
  const sum = raw.reduce((left, right) => left + right, 0);
  const flick = raw.map((value) => Math.round((value * 400) / sum));
  let drift = 400 - flick.reduce((left, right) => left + right, 0);
  for (let index = 0; drift !== 0; index = (index + 1) % flick.length) {
    const move = drift > 0 ? 1 : -1;
    flick[index] += move;
    drift -= move;
  }
  assert.equal(flick.reduce((left, right) => left + right, 0), 400);
  let steps = 0;
  for (const delta of flick) {
    if (wheel(state, delta) !== 0) steps += 1;
    advance(state, 16);
  }
  assert.equal(steps, 1, 'the whole flick is one step, not one per event');
  advance(state, 200);
  assert.equal(state.target, 1, 'the flick lands one chapter on');
});

test('a direction change resets the travel instead of stepping', () => {
  const state = createJourney({ reducedMotion: true });
  setChapter(state, 1);
  assert.equal(wheel(state, 80), 0, '80 px is under the floor');
  advance(state, 16);
  assert.equal(wheel(state, -30), 0, 'the flip discards the 80 px and starts again');
  advance(state, 16);
  assert.equal(wheel(state, -30), 0, '-60 px from the flip is still under the floor');
  advance(state, 16);
  assert.equal(state.target, 1, 'nothing stepped through the flip');
  assert.equal(wheel(state, -60), -1, 'the reverse gesture reaches the floor from its own start');
  advance(state, TWEEN_MS);
  assert.equal(state.target, 0);
});

test('a held repeat steps once per lock, never once per event', () => {
  const state = createJourney({ reducedMotion: true });
  const changes = [];
  let last = state.target;
  for (let index = 0; index < 24; index += 1) {
    wheel(state, 30);
    advance(state, 50);
    if (state.target !== last) {
      changes.push(state.elapsedUs / 1000);
      last = state.target;
    }
  }
  assert.ok(changes.length >= 1, 'a held repeat does move the journey');
  assert.ok(changes.length <= Math.ceil((50 * 24) / 500) + 1, `steps ${changes.length} stay under the lock ceiling`);
  for (let index = 1; index < changes.length; index += 1) {
    assert.ok(changes[index] - changes[index - 1] >= 500, `step at ${changes[index]} ms is a lock after ${changes[index - 1]} ms`);
  }
});
test('a key press inside the wheel lock does not double-step', () => {
  const state = createJourney({ reducedMotion: true });
  advance(state, 100);
  assert.equal(wheel(state, 120), 1, 'the notch takes the first chapter');
  advance(state, 100);
  assert.equal(key(state, 'ArrowDown'), 0, 'a key 100 ms later is inside the lock');
  advance(state, 300);
  assert.equal(key(state, 'ArrowDown'), 0, 'the key is still inside the lock at 500 ms');
  advance(state, 160);
  assert.equal(key(state, 'ArrowDown'), 0, 'the key is still inside the 660 ms lock at 660 ms of travel');
  advance(state, 100);
  assert.equal(key(state, 'ArrowDown'), 1, 'the first key after the lock steps');
  assert.equal(state.target, 2);
});

test('a key press spends the wheel accumulator and starts its own lock', () => {
  const state = createJourney({ reducedMotion: true });
  advance(state, 100);
  assert.equal(wheel(state, 60), 0, '60 px banks without stepping');
  assert.equal(state.wheel.acc, 60);
  assert.equal(key(state, 'ArrowRight'), 1, 'the key steps');
  assert.equal(state.wheel.acc, 0, 'the key cleared the banked travel');
  assert.ok(state.wheel.lockUntilMs > state.elapsedUs / 1000, 'the key set the lock');
  advance(state, 100);
  assert.equal(wheel(state, 120), 0, 'a notch inside the key lock is spent, not banked');
  advance(state, 500);
  assert.equal(wheel(state, 60), 0, 'the expired lock took the banked 120 with it');
});

test('a held key steps no faster than the same lock', () => {
  const state = createJourney({ reducedMotion: true });
  const changes = [];
  let last = state.target;
  for (let index = 0; index < 24; index += 1) {
    key(state, 'ArrowDown');
    advance(state, 50);
    if (state.target !== last) {
      changes.push(state.elapsedUs / 1000);
      last = state.target;
    }
  }
  assert.ok(changes.length >= 2, 'a held key does move the journey more than once');
  for (let index = 1; index < changes.length; index += 1) {
    assert.ok(changes[index] - changes[index - 1] >= 500, `key step at ${changes[index]} ms is a lock after ${changes[index - 1]} ms`);
  }
});

test('Home and End end the wheel gesture without waiting for the lock', () => {
  const state = createJourney({ reducedMotion: true });
  advance(state, 100);
  assert.equal(wheel(state, 60), 0);
  assert.equal(state.wheel.acc, 60);
  assert.equal(key(state, 'Home'), -1);
  assert.equal(state.target, 0);
  assert.equal(state.wheel.acc, 0, 'a destination key clears banked travel');
  assert.equal(state.wheel.lastAtMs, 100, 'and ends the gesture at its own time');
});

test('the wheel listener is passive and never prevents default', () => {
  const source = read('main.js');
  const start = source.indexOf("window.addEventListener('wheel'");
  const end = source.indexOf('let dragX', start);
  assert.ok(start > 0 && end > start, 'the wheel registration is in the page');
  const block = source.slice(start, end);
  assert.match(block, /passive: true/, 'the wheel listener is passive');
  assert.equal(block.includes('preventDefault'), false, 'nothing on the wheel path cancels');
});

