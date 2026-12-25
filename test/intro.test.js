import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  arcDescriptor,
  createIntro,
  curtainDescriptor,
  domHandoff,
} from '../src/intro/index.js';

const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('createIntro starts idle with default timings and validates options', () => {
  const intro = createIntro();
  assert.deepEqual(intro.snapshot(), {
    state: 'idle',
    progress: 0,
    timedOut: false,
    skipped: false,
    reducedMotion: false,
    elapsed: 0,
    minDuration: 600,
    timeout: 5000,
    reveal: 0,
    tasks: [],
    taskCount: 0,
  });
  assert.equal(intro.state, 'idle');
  assert.equal(intro.progress, 0);
  assert.equal(intro.timedOut, false);
  assert.equal(intro.skipped, false);
  assert.equal(intro.reducedMotion, false);
  assert.equal(intro.reveal, 0);
  assert.deepEqual(createIntro({ reducedMotion: true }).reducedMotion, true);
  assert.equal(createIntro({ minDuration: 0, timeout: 0 }).state, 'idle');

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => createIntro(bad), TypeError);
  }
  for (const bad of [null, [], 'x']) {
    assert.throws(() => createIntro({ minDuration: bad }), TypeError);
    assert.throws(() => createIntro({ timeout: bad }), TypeError);
  }
  assert.throws(() => createIntro({ minDuration: -1 }), TypeError);
  assert.throws(() => createIntro({ timeout: -1 }), TypeError);
  assert.throws(() => createIntro({ minDuration: Number.NaN }), TypeError);
  assert.throws(() => createIntro({ timeout: Infinity }), TypeError);
  assert.throws(() => createIntro({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createIntro({ reducedMotion: 1 }), TypeError);
  assert.throws(() => createIntro({ reducedMotion: null }), TypeError);
});

test('createIntro weights task progress monotonically and waits for every task', () => {
  const intro = createIntro({ minDuration: 200, timeout: 1000 });
  const added = intro.addTask('fonts', 3);
  assert.equal(added.state, 'loading');
  assert.equal(added.taskCount, 1);
  assert.deepEqual(added.tasks, [{ id: 'fonts', weight: 3, ratio: 0, done: false }]);
  intro.addTask('img', 1);
  assert.equal(intro.snapshot().taskCount, 2);

  const halfFonts = intro.progressTask('fonts', 0.5);
  close(halfFonts.progress, 3 * 0.5 / 4);
  assert.equal(halfFonts.state, 'loading');
  const lower = intro.progressTask('fonts', 0.25);
  close(lower.tasks[0].ratio, 0.5);
  close(lower.progress, 0.375);
  const halfImg = intro.progressTask('img', 0.5);
  close(halfImg.progress, 0.5);
  const cappedImg = intro.progressTask('img', 2);
  close(cappedImg.tasks[1].ratio, 1);
  assert.equal(cappedImg.tasks[1].done, true);
  close(cappedImg.progress, (3 * 0.5 + 1) / 4);

  const fontsDone = intro.completeTask('fonts');
  close(fontsDone.progress, 1);
  assert.equal(fontsDone.state, 'loading');
  assert.equal(fontsDone.tasks[0].done, true);
  assert.equal(fontsDone.tasks[1].done, true);
  close(intro.progress, 1);

  intro.addTask('late', 5);
  close(intro.progress, 1);
  close(intro.snapshot().progress, 1);
  assert.equal(intro.completeTask('late').state, 'loading');
  intro.completeTask('late');
  const halfMin = intro.tick(100);
  assert.equal(halfMin.state, 'loading');
  assert.equal(halfMin.elapsed, 100);
  const ready = intro.tick(100);
  assert.equal(ready.state, 'ready');
  assert.equal(ready.reveal, 0);
  assert.equal(ready.elapsed, 200);

  const revealing = intro.tick(250);
  assert.equal(revealing.state, 'revealing');
  close(revealing.reveal, 0.5);
  close(intro.reveal, 0.5);
  const done = intro.tick(250);
  assert.equal(done.state, 'done');
  assert.equal(done.reveal, 1);
  assert.equal(done.progress, 1);
  assert.equal(intro.snapshot().state, 'done');
  assert.deepEqual(intro.tick(100), done);
});

test('createIntro can progress a task to complete without completeTask', () => {
  const intro = createIntro({ minDuration: 0, timeout: 1000 });
  intro.addTask('a', 2);
  intro.addTask('b', 1);
  intro.progressTask('a', 1);
  close(intro.progress, 2 / 3);
  assert.equal(intro.state, 'loading');
  const ready = intro.progressTask('b', 1);
  close(ready.progress, 1);
  assert.equal(ready.state, 'ready');
  assert.equal(ready.tasks.every((task) => task.done), true);
});

test('createIntro waits the minimum duration, then timeout reveals anyway', () => {
  const waiting = createIntro({ minDuration: 100, timeout: 50 });
  waiting.addTask('a', 1);
  waiting.completeTask('a');
  const first = waiting.tick(50);
  assert.equal(first.state, 'loading');
  assert.equal(first.timedOut, false);
  const ready = waiting.tick(50);
  assert.equal(ready.state, 'ready');
  assert.equal(ready.timedOut, false);

  const slow = createIntro({ minDuration: 1000, timeout: 100 });
  slow.addTask('a', 1);
  slow.progressTask('a', 0.4);
  assert.equal(slow.tick(50).state, 'loading');
  assert.equal(slow.timedOut, false);
  const timedOut = slow.tick(50);
  assert.equal(timedOut.state, 'ready');
  assert.equal(timedOut.timedOut, true);
  assert.equal(slow.timedOut, true);
  assert.equal(timedOut.reveal, 0);
  close(timedOut.progress, 0.4);
  const half = slow.tick(250);
  assert.equal(half.state, 'revealing');
  close(half.reveal, 0.5);
  const done = slow.tick(250);
  assert.equal(done.state, 'done');
  assert.equal(done.timedOut, true);
  assert.equal(done.reveal, 1);
  const late = slow.completeTask('a');
  assert.equal(late.state, 'done');
  close(late.progress, 1);
});

test('createIntro skips instantly and reveals instantly under reduced motion', () => {
  const skipped = createIntro({ minDuration: 1000, timeout: 5000 });
  skipped.addTask('a', 1);
  skipped.progressTask('a', 0.3);
  const done = skipped.skip();
  assert.equal(done.state, 'done');
  assert.equal(done.skipped, true);
  assert.equal(done.reveal, 1);
  close(done.progress, 0.3);
  assert.deepEqual(skipped.skip(), done);
  assert.equal(skipped.tick(100).state, 'done');

  const idleSkip = createIntro();
  const skippedIdle = idleSkip.skip();
  assert.equal(skippedIdle.state, 'done');
  assert.equal(skippedIdle.skipped, true);
  assert.equal(skippedIdle.reveal, 1);

  const instant = createIntro({ minDuration: 1000, reducedMotion: true });
  instant.addTask('a', 1);
  assert.equal(instant.state, 'loading');
  const revealed = instant.completeTask('a');
  assert.equal(revealed.state, 'done');
  assert.equal(revealed.reveal, 1);
  assert.equal(revealed.progress, 1);
  assert.equal(revealed.reducedMotion, true);
  assert.equal(revealed.skipped, false);
  assert.equal(revealed.timedOut, false);

  const instantTimeout = createIntro({
    minDuration: 1000,
    timeout: 100,
    reducedMotion: true,
  });
  instantTimeout.addTask('a', 1);
  instantTimeout.tick(50);
  assert.equal(instantTimeout.state, 'loading');
  const timedOut = instantTimeout.tick(50);
  assert.equal(timedOut.state, 'done');
  assert.equal(timedOut.timedOut, true);
  assert.equal(timedOut.reveal, 1);
});

test('createIntro throws TypeError on invalid tasks, progress, tick and state', () => {
  const intro = createIntro();
  for (const bad of ['', '  ', 5, null, undefined]) {
    assert.throws(() => intro.addTask(bad, 1), TypeError);
  }
  for (const bad of [0, -1, Number.NaN, Infinity, '2', null, undefined]) {
    assert.throws(() => intro.addTask('a', bad), TypeError);
  }
  intro.addTask('a', 1);
  assert.throws(() => intro.addTask('a', 2), TypeError);
  for (const bad of ['', 5, null]) {
    assert.throws(() => intro.progressTask(bad, 0.5), TypeError);
  }
  assert.throws(() => intro.progressTask('missing', 0.5), TypeError);
  for (const bad of ['0.5', Number.NaN, Infinity, null, undefined]) {
    assert.throws(() => intro.progressTask('a', bad), TypeError);
  }
  assert.throws(() => intro.completeTask(''), TypeError);
  assert.throws(() => intro.completeTask(5), TypeError);
  assert.throws(() => intro.completeTask('missing'), TypeError);
  for (const bad of [-1, Number.NaN, '10', null]) {
    assert.throws(() => intro.tick(bad), TypeError);
  }
  const negativeRatio = intro.progressTask('a', -5);
  close(negativeRatio.progress, 0);
  close(negativeRatio.tasks[0].ratio, 0);

  const finished = createIntro({ minDuration: 0 });
  finished.addTask('a', 1);
  finished.completeTask('a');
  assert.equal(finished.state, 'ready');
  assert.throws(() => finished.addTask('b', 1), TypeError);
  finished.tick(1);
  assert.throws(() => finished.addTask('b', 1), TypeError);
  finished.skip();
  assert.throws(() => finished.addTask('b', 1), TypeError);
});

test('arcDescriptor computes circumference, dash, gap and offset', () => {
  const zero = arcDescriptor(0, { radius: 10 });
  close(zero.circumference, 20 * Math.PI);
  close(zero.dash, 0);
  close(zero.gap, 20 * Math.PI);
  close(zero.offset, 20 * Math.PI);
  assert.equal(zero.progress, 0);
  assert.equal(zero.radius, 10);

  const quarter = arcDescriptor(0.25, { radius: 10 });
  close(quarter.circumference, 20 * Math.PI);
  close(quarter.dash, 5 * Math.PI);
  close(quarter.gap, 15 * Math.PI);
  close(quarter.offset, 15 * Math.PI);

  const full = arcDescriptor(1, { radius: 4 });
  close(full.circumference, 8 * Math.PI);
  close(full.dash, 8 * Math.PI);
  close(full.gap, 0);
  close(full.offset, 0);

  const defaults = arcDescriptor(0.5);
  assert.equal(defaults.radius, 24);
  close(defaults.circumference, 48 * Math.PI);
  close(defaults.dash, 24 * Math.PI);
  close(defaults.offset, 24 * Math.PI);
  assert.equal(arcDescriptor(-3).progress, 0);
  assert.equal(arcDescriptor(9).progress, 1);
  assert.equal(arcDescriptor(9).offset, 0);

  for (const bad of ['0.5', Number.NaN, Infinity, null, undefined]) {
    assert.throws(() => arcDescriptor(bad), TypeError);
  }
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => arcDescriptor(0.5, bad), TypeError);
  }
  for (const bad of [0, -1, Number.NaN, '10', null]) {
    assert.throws(() => arcDescriptor(0.5, { radius: bad }), TypeError);
  }
});

test('curtainDescriptor staggers panel offsets by direction', () => {
  assert.deepEqual(curtainDescriptor(0, { panels: 3, direction: 'up' }), {
    t: 0,
    panels: 3,
    direction: 'up',
    sign: -1,
    offsets: [0, 0, 0],
  });
  assert.deepEqual(curtainDescriptor(0.5, { panels: 4, direction: 'up' }), {
    t: 0.5,
    panels: 4,
    direction: 'up',
    sign: -1,
    offsets: [-1, -1, 0, 0],
  });
  assert.deepEqual(curtainDescriptor(0.25, { panels: 4, direction: 'up' }).offsets, [
    -1, 0, 0, 0,
  ]);
  assert.deepEqual(curtainDescriptor(0.125, { panels: 4, direction: 'up' }).offsets, [
    -0.5, 0, 0, 0,
  ]);
  assert.deepEqual(curtainDescriptor(0.625, { panels: 4, direction: 'up' }).offsets, [
    -1, -1, -0.5, 0,
  ]);
  assert.deepEqual(curtainDescriptor(1, { panels: 4, direction: 'down' }).offsets, [
    1, 1, 1, 1,
  ]);
  assert.equal(curtainDescriptor(1, { panels: 1, direction: 'left' }).offsets[0], -1);
  assert.equal(curtainDescriptor(1, { panels: 1, direction: 'right' }).offsets[0], 1);
  assert.equal(curtainDescriptor(1, { panels: 1, direction: 'up' }).offsets[0], -1);
  assert.equal(curtainDescriptor(1, { panels: 1, direction: 'down' }).offsets[0], 1);

  const defaults = curtainDescriptor(1);
  assert.equal(defaults.panels, 5);
  assert.equal(defaults.direction, 'up');
  assert.deepEqual(defaults.offsets, [-1, -1, -1, -1, -1]);
  assert.deepEqual(curtainDescriptor(-1, { panels: 2 }).offsets, [0, 0]);
  assert.deepEqual(curtainDescriptor(2, { panels: 2 }).offsets, [-1, -1]);

  for (const bad of ['0.5', Number.NaN, Infinity, null, undefined]) {
    assert.throws(() => curtainDescriptor(bad), TypeError);
  }
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => curtainDescriptor(0.5, bad), TypeError);
  }
  for (const bad of [0, -1, 1.5, '4', Number.NaN, null]) {
    assert.throws(() => curtainDescriptor(0.5, { panels: bad }), TypeError);
  }
  for (const bad of ['diagonal', 5, null, '']) {
    assert.throws(() => curtainDescriptor(0.5, { direction: bad }), TypeError);
  }
});

test('domHandoff returns fresh reveal flags for a readable DOM', () => {
  const first = domHandoff();
  const second = domHandoff();
  assert.deepEqual(first, { ariaBusy: false, inert: false });
  assert.deepEqual(second, { ariaBusy: false, inert: false });
  assert.notEqual(first, second);
  assert.equal(Object.keys(first).length, 2);
});

test('the intro module exports its helpers, imports no three and writes no DOM', () => {
  const source = readFileSync(new URL('../src/intro/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.doesNotMatch(source, /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|Renderer|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /setAttribute|removeAttribute|innerHTML|textContent\s*=|appendChild|removeChild|createElement|\.style\b/);
  assert.match(source, /export function createIntro/);
  assert.match(source, /export function arcDescriptor/);
  assert.match(source, /export function curtainDescriptor/);
  assert.match(source, /export function domHandoff/);
  assert.equal(defaultEntry.createIntro, undefined);
  assert.equal(defaultEntry.arcDescriptor, undefined);
  assert.equal(defaultEntry.curtainDescriptor, undefined);
  assert.equal(defaultEntry.domHandoff, undefined);
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /intro/);
});
