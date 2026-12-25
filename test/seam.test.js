import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  SEAM_BEATS,
  SEAM_FAIL_COPY,
  SEAM_LOADING_COPY,
  createSeam,
  resolveSeamTier,
  seamBeats,
  seamFailure,
  seamHold,
  seamProgress,
  seamSettings,
} from '../src/seam/index.js';

const source = () => readFileSync(new URL('../src/seam/index.js', import.meta.url), 'utf8');
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ~ ${b}`);

test('resolveSeamTier maps tiers to hold, deadline and retry budgets', () => {
  assert.deepEqual(SEAM_BEATS, ['intent', 'leave', 'seam', 'arrive', 'settle']);
  assert.ok(Object.isFrozen(SEAM_BEATS));
  assert.equal(SEAM_LOADING_COPY, 'Loading the visual layer');
  assert.equal(SEAM_FAIL_COPY, 'The visual layer could not load. The text experience is still available.');
  assert.deepEqual(resolveSeamTier(), {
    quality: 'high',
    maxHoldMs: 1200,
    maxDeadlineMs: 600,
    maxRetries: 3,
    enabled: true,
  });
  assert.deepEqual(resolveSeamTier('medium'), {
    quality: 'medium',
    maxHoldMs: 600,
    maxDeadlineMs: 400,
    maxRetries: 2,
    enabled: true,
  });
  assert.deepEqual(resolveSeamTier('low'), {
    quality: 'low',
    maxHoldMs: 200,
    maxDeadlineMs: 120,
    maxRetries: 1,
    enabled: true,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveSeamTier(tier).quality, 'low');
    assert.equal(resolveSeamTier(tier).maxRetries, 1);
  }
  assert.equal(resolveSeamTier({ quality: 'medium' }).maxHoldMs, 600);
  assert.equal(resolveSeamTier({ tier: 'low' }).maxDeadlineMs, 120);
  assert.equal(resolveSeamTier('unknown').quality, 'high');
  assert.equal(resolveSeamTier(null).quality, 'high');
  assert.notEqual(resolveSeamTier('high'), resolveSeamTier('high'));
});

test('seamSettings validates and clamps the seam descriptor', () => {
  assert.deepEqual(seamSettings(), {
    intentMs: 80,
    leaveMs: 200,
    seamMs: 240,
    arriveMs: 240,
    settleMs: 140,
    deadlineMs: 280,
    holdPosition: 0.5,
    maxRetries: 3,
    reducedMotion: false,
    reducedMotionMs: 120,
    totalMs: 900,
    tier: 'high',
  });
  assert.deepEqual(seamSettings({
    intentMs: -5,
    leaveMs: 99999,
    seamMs: 240.6,
    arriveMs: 1e9,
    settleMs: 0,
    deadlineMs: 5000,
    holdPosition: 9,
    maxRetries: 99,
    reducedMotion: true,
    reducedMotionMs: 4000,
  }), {
    intentMs: 0,
    leaveMs: 5000,
    seamMs: 241,
    arriveMs: 5000,
    settleMs: 0,
    deadlineMs: 600,
    holdPosition: 1,
    maxRetries: 3,
    reducedMotion: true,
    reducedMotionMs: 1000,
    totalMs: 1000,
    tier: 'high',
  });
  assert.equal(seamSettings({ deadlineMs: -3 }).deadlineMs, 0);
  assert.equal(seamSettings({ maxRetries: -2 }).maxRetries, 0);
  assert.equal(seamSettings({ maxRetries: 2.9 }).maxRetries, 2);
  assert.equal(seamSettings({ holdPosition: -4 }).holdPosition, 0);
  const low = seamSettings({ tier: 'low', deadlineMs: 500, maxRetries: 5 });
  assert.equal(low.tier, 'low');
  assert.equal(low.deadlineMs, 120);
  assert.equal(low.maxRetries, 1);
  assert.equal(low.totalMs, 900);
  const medium = seamSettings({ tier: 'medium' });
  assert.equal(medium.deadlineMs, 280);
  assert.equal(medium.maxRetries, 2);
  assert.equal(seamSettings({ reducedMotion: true }).totalMs, 120);
  assert.equal(seamSettings({ totalMs: 1 }).totalMs, 900);
  assert.throws(() => seamSettings(null), TypeError);
  assert.throws(() => seamSettings([]), TypeError);
  assert.throws(() => seamSettings('fast'), TypeError);
  assert.throws(() => seamSettings({ seamMs: 'fast' }), TypeError);
  assert.throws(() => seamSettings({ reducedMotion: 1 }), TypeError);
  assert.throws(() => seamSettings({ holdPosition: Number.NaN }), TypeError);
});

test('seamBeats returns the ordered beat schedule and a reduced-motion cut', () => {
  assert.deepEqual(seamBeats(), [
    { id: 'intent', start: 0, end: 80, duration: 80, easing: 'linear' },
    { id: 'leave', start: 80, end: 280, duration: 200, easing: 'easeOutCubic' },
    { id: 'seam', start: 280, end: 520, duration: 240, easing: 'easeInOutCubic' },
    { id: 'arrive', start: 520, end: 760, duration: 240, easing: 'easeOutQuint' },
    { id: 'settle', start: 760, end: 900, duration: 140, easing: 'easeOutCubic' },
  ]);
  const short = seamBeats({ intentMs: 0, leaveMs: 100, seamMs: 50, arriveMs: 50, settleMs: 0 });
  assert.deepEqual(short.map((beat) => beat.id), SEAM_BEATS);
  assert.deepEqual(short.map((beat) => beat.start), [0, 0, 100, 150, 200]);
  assert.deepEqual(short.map((beat) => beat.end), [0, 100, 150, 200, 200]);
  assert.deepEqual(seamBeats({ reducedMotion: true }), [
    { id: 'cut', start: 0, end: 120, duration: 120, easing: 'linear' },
  ]);
  assert.deepEqual(seamBeats({ reducedMotion: true, reducedMotionMs: 80 }), [
    { id: 'cut', start: 0, end: 80, duration: 80, easing: 'linear' },
  ]);
  assert.throws(() => seamBeats(null), TypeError);
});

test('seamProgress maps elapsed time to the active beat with eased progress', () => {
  assert.deepEqual(seamProgress(0), {
    elapsed: 0,
    total: 900,
    beat: 'intent',
    index: 0,
    local: 0,
    eased: 0,
    progress: 0,
    done: false,
    reducedMotion: false,
  });
  const half = seamProgress(40);
  assert.equal(half.beat, 'intent');
  close(half.local, 0.5);
  close(half.eased, 0.5);
  close(half.progress, 40 / 900);
  const leaving = seamProgress(180);
  assert.equal(leaving.beat, 'leave');
  assert.equal(leaving.index, 1);
  close(leaving.local, 0.5);
  close(leaving.eased, 0.875);
  const left = seamProgress(80);
  assert.equal(left.beat, 'leave');
  assert.equal(left.local, 0);
  assert.equal(left.eased, 0);
  const seamStart = seamProgress(280);
  assert.equal(seamStart.beat, 'seam');
  assert.equal(seamStart.local, 0);
  const seamMid = seamProgress(400);
  assert.equal(seamMid.beat, 'seam');
  close(seamMid.local, 0.5);
  close(seamMid.eased, 0.5);
  const arriving = seamProgress(640);
  assert.equal(arriving.beat, 'arrive');
  assert.equal(arriving.index, 3);
  close(arriving.local, 0.5);
  close(arriving.eased, 0.96875);
  const settled = seamProgress(830);
  assert.equal(settled.beat, 'settle');
  assert.equal(settled.index, 4);
  close(settled.local, 0.5);
  close(settled.eased, 0.875);
  const done = seamProgress(900);
  assert.equal(done.done, true);
  assert.equal(done.beat, 'settle');
  assert.equal(done.local, 1);
  assert.equal(done.eased, 1);
  assert.equal(done.progress, 1);
  assert.equal(seamProgress(5000).elapsed, 900);
  assert.equal(seamProgress(-20).elapsed, 0);
  const cut = seamProgress(60, { reducedMotion: true });
  assert.deepEqual(cut, {
    elapsed: 60,
    total: 120,
    beat: 'cut',
    index: 0,
    local: 0.5,
    eased: 0.5,
    progress: 0.5,
    done: false,
    reducedMotion: true,
  });
  const instant = seamProgress(0, { reducedMotion: true, reducedMotionMs: 0 });
  assert.equal(instant.done, true);
  assert.equal(instant.local, 1);
  assert.equal(instant.eased, 1);
  assert.equal(instant.progress, 1);
  assert.throws(() => seamProgress('half'), TypeError);
  assert.throws(() => seamProgress(10, { deadlineMs: 'soon' }), TypeError);
});

test('seamHold holds the seam at its midpoint past the deadline and never blanks', () => {
  const early = seamHold({ elapsed: 100, ready: false });
  assert.deepEqual(early, {
    holding: false,
    position: 0,
    beat: 'leave',
    elapsed: 100,
    status: 'running',
    message: SEAM_LOADING_COPY,
  });
  const readyEarly = seamHold({ elapsed: 100, ready: true });
  assert.equal(readyEarly.holding, false);
  assert.equal(readyEarly.status, 'ready');
  assert.equal(readyEarly.message, '');
  const atDeadline = seamHold({ elapsed: 280, ready: false });
  assert.deepEqual(atDeadline, {
    holding: true,
    position: 0.5,
    beat: 'seam',
    elapsed: 280,
    status: 'holding',
    message: SEAM_LOADING_COPY,
  });
  const seamReady = seamHold({ elapsed: 280, ready: true });
  assert.equal(seamReady.holding, false);
  assert.equal(seamReady.position, 0);
  assert.equal(seamReady.beat, 'seam');
  assert.equal(seamReady.status, 'ready');
  assert.equal(seamReady.message, '');
  const sweeping = seamHold({ elapsed: 400, ready: true });
  assert.equal(sweeping.holding, false);
  assert.equal(sweeping.position, 0.5);
  assert.equal(sweeping.beat, 'seam');
  const arriving = seamHold({ elapsed: 520, ready: true });
  assert.equal(arriving.position, 1);
  assert.equal(arriving.beat, 'arrive');
  const finished = seamHold({ elapsed: 900, ready: true });
  assert.equal(finished.status, 'done');
  assert.equal(finished.position, 1);
  assert.equal(finished.message, '');
  const stillHeld = seamHold({ elapsed: 900, ready: false });
  assert.equal(stillHeld.holding, true);
  assert.equal(stillHeld.position, 0.5);
  assert.equal(stillHeld.status, 'holding');
  assert.equal(stillHeld.message, SEAM_LOADING_COPY);
  const quarter = seamHold({ elapsed: 290, ready: false }, { holdPosition: 0.25 });
  assert.equal(quarter.holding, true);
  assert.equal(quarter.position, 0.25);
  const cut = seamHold({ elapsed: 60, ready: false }, { reducedMotion: true });
  assert.deepEqual(cut, {
    holding: false,
    position: 1,
    beat: 'cut',
    elapsed: 60,
    status: 'running',
    message: SEAM_LOADING_COPY,
  });
  const cutReady = seamHold({ elapsed: 60, ready: true }, { reducedMotion: true });
  assert.equal(cutReady.status, 'ready');
  assert.equal(cutReady.message, '');
  const cutDone = seamHold({ elapsed: 120, ready: true }, { reducedMotion: true });
  assert.equal(cutDone.status, 'done');
  const cutLate = seamHold({ elapsed: 500, ready: false }, { reducedMotion: true });
  assert.equal(cutLate.holding, false);
  assert.equal(cutLate.status, 'running');
  const defaults = seamHold();
  assert.equal(defaults.holding, false);
  assert.equal(defaults.beat, 'intent');
  assert.equal(defaults.position, 0);
  assert.equal(defaults.status, 'running');
  assert.equal(defaults.message, SEAM_LOADING_COPY);
  assert.throws(() => seamHold(null), TypeError);
  assert.throws(() => seamHold({ elapsed: 'fast' }), TypeError);
  assert.throws(() => seamHold({ ready: 1 }), TypeError);
});

test('seamFailure returns the copy, retry flag, DOM-only completion and focus return', () => {
  assert.deepEqual(seamFailure({ route: 'drift', source: 'signal-link' }), {
    copy: SEAM_FAIL_COPY,
    status: 'failed',
    route: 'drift',
    source: 'signal-link',
    focus: 'signal-link',
    domOnly: true,
    retry: true,
    retries: 0,
    maxRetries: 3,
  });
  assert.equal(seamFailure({ route: 'drift', retries: 3 }).retry, false);
  assert.equal(seamFailure({ route: 'drift', retries: 5, maxRetries: 2 }).retry, false);
  assert.equal(seamFailure({ route: 'drift', retries: 1, maxRetries: 2 }).retry, true);
  assert.equal(seamFailure({ route: 'drift' }).focus, 'drift');
  assert.equal(seamFailure({ source: 'signal-link' }).focus, 'signal-link');
  assert.equal(seamFailure().focus, '');
  assert.equal(seamFailure().domOnly, true);
  assert.equal(seamFailure().route, '');
  assert.equal(seamFailure().source, '');
  assert.throws(() => seamFailure(null), TypeError);
  assert.throws(() => seamFailure({ route: '' }), TypeError);
  assert.throws(() => seamFailure({ source: 7 }), TypeError);
  assert.throws(() => seamFailure({ retries: -1 }), TypeError);
  assert.throws(() => seamFailure({ maxRetries: 'many' }), TypeError);
});

test('createSeam runs the seam, freezes at the midpoint and resumes when assets arrive', () => {
  const seam = createSeam({ route: 'drift', source: 'signal-link' });
  const start = seam.snapshot();
  assert.equal(start.phase, 'running');
  assert.equal(start.beat, 'intent');
  assert.equal(start.position, 0);
  assert.equal(start.elapsed, 0);
  assert.equal(start.total, 900);
  assert.equal(start.progress, 0);
  assert.equal(start.focus, '');
  assert.equal(start.domOnly, false);
  assert.equal(start.retry, false);
  assert.equal(start.message, SEAM_LOADING_COPY);
  assert.equal(start.superseded, 0);
  assert.equal(start.revision, 0);
  assert.equal(start.tier.quality, 'high');

  const leaving = seam.tick(100);
  assert.equal(leaving.phase, 'running');
  assert.equal(leaving.beat, 'leave');
  assert.equal(leaving.elapsed, 100);
  assert.equal(leaving.holding, false);

  const held = seam.tick(200);
  assert.equal(held.phase, 'holding');
  assert.equal(held.holding, true);
  assert.equal(held.beat, 'seam');
  assert.equal(held.elapsed, 400);
  assert.equal(held.position, 0.5);
  assert.equal(held.message, SEAM_LOADING_COPY);

  const frozen = seam.tick(100);
  assert.equal(frozen.phase, 'holding');
  assert.equal(frozen.elapsed, 400);
  assert.equal(frozen.position, 0.5);

  const ready = seam.assetsReady();
  assert.equal(ready.ready, true);
  assert.equal(ready.phase, 'running');
  assert.equal(ready.holding, false);
  assert.equal(ready.position, 0.5);
  assert.equal(ready.beat, 'seam');
  assert.equal(ready.message, '');

  const resumed = seam.tick(60);
  assert.equal(resumed.elapsed, 460);
  assert.equal(resumed.beat, 'seam');
  close(resumed.position, 0.75);
  assert.equal(resumed.holding, false);

  const complete = seam.tick(500);
  assert.equal(complete.phase, 'complete');
  assert.equal(complete.elapsed, 900);
  assert.equal(complete.progress, 1);
  assert.equal(complete.position, 1);
  assert.equal(complete.beat, 'settle');
  assert.equal(complete.focus, 'drift');
  assert.equal(complete.domOnly, false);
  assert.equal(complete.message, '');

  const later = seam.tick(50);
  assert.equal(later.phase, 'complete');
  assert.equal(later.elapsed, 900);
});

test('createSeam flags a hold-budget failure and retry respects the tier cap', () => {
  const low = createSeam({ route: 'drift', source: 'signal-link', tier: 'low' });
  assert.equal(low.snapshot().settings.deadlineMs, 120);
  assert.equal(low.snapshot().settings.maxRetries, 1);
  assert.equal(low.snapshot().tier.maxHoldMs, 200);
  const held = low.tick(130);
  assert.equal(held.phase, 'holding');
  assert.equal(held.elapsed, 400);
  assert.equal(held.position, 0.5);
  const failed = low.tick(100);
  assert.equal(failed.phase, 'failed');
  assert.equal(failed.failed, true);
  assert.equal(failed.reason, 'hold-budget');
  assert.equal(failed.domOnly, true);
  assert.equal(failed.copy, SEAM_FAIL_COPY);
  assert.equal(failed.message, SEAM_FAIL_COPY);
  assert.equal(failed.focus, 'signal-link');
  assert.equal(failed.retry, true);
  assert.equal(failed.retries, 0);
  assert.equal(failed.beat, 'failed');

  const retried = low.retry();
  assert.equal(retried.phase, 'running');
  assert.equal(retried.failed, false);
  assert.equal(retried.retries, 1);
  assert.equal(retried.elapsed, 0);
  assert.equal(retried.ready, false);
  assert.equal(retried.retry, false);

  const heldAgain = low.tick(150);
  assert.equal(heldAgain.phase, 'holding');
  const failedAgain = low.tick(60);
  assert.equal(failedAgain.phase, 'failed');
  assert.equal(failedAgain.retry, false);
  assert.equal(failedAgain.retries, 1);
  const refused = low.retry();
  assert.equal(refused.phase, 'failed');
  assert.equal(refused.retries, 1);

  const direct = createSeam({ route: 'drift', source: 'signal-link' });
  direct.tick(10);
  const broke = direct.assetsFailed('decode');
  assert.equal(broke.phase, 'failed');
  assert.equal(broke.failed, true);
  assert.equal(broke.reason, 'decode');
  assert.equal(broke.focus, 'signal-link');
  assert.equal(broke.domOnly, true);
  assert.equal(broke.copy, SEAM_FAIL_COPY);
  assert.equal(broke.retry, true);
  assert.equal(broke.elapsed, 10);
  const ignored = direct.tick(100);
  assert.equal(ignored.phase, 'failed');
  assert.equal(ignored.elapsed, 10);
  assert.equal(direct.assetsReady().phase, 'failed');
  const back = direct.retry();
  assert.equal(back.phase, 'running');
  assert.equal(back.retries, 1);
  assert.equal(back.failed, false);
  assert.equal(back.ready, false);
  assert.equal(back.elapsed, 0);
});

test('createSeam begin takes the latest intent and cancel resets to idle', () => {
  const seam = createSeam();
  assert.equal(seam.snapshot().phase, 'idle');
  assert.equal(seam.snapshot().route, '');
  assert.equal(seam.snapshot().revision, 0);
  const first = seam.begin('drift', { source: 'signal-link' });
  assert.equal(first.phase, 'running');
  assert.equal(first.route, 'drift');
  assert.equal(first.source, 'signal-link');
  assert.equal(first.superseded, 0);
  assert.equal(first.revision, 1);
  const holding = seam.tick(290);
  assert.equal(holding.phase, 'holding');
  assert.equal(holding.elapsed, 400);
  const second = seam.begin('return', { source: 'drift-link' });
  assert.equal(second.phase, 'running');
  assert.equal(second.route, 'return');
  assert.equal(second.source, 'drift-link');
  assert.equal(second.superseded, 1);
  assert.equal(second.elapsed, 0);
  assert.equal(second.holding, false);
  assert.equal(second.ready, false);
  assert.equal(second.retries, 0);
  assert.ok(second.revision > holding.revision);
  const third = seam.begin('final');
  assert.equal(third.route, 'final');
  assert.equal(third.source, 'drift-link');
  assert.equal(third.superseded, 2);
  seam.tick(10);
  const idle = seam.cancel();
  assert.equal(idle.phase, 'idle');
  assert.equal(idle.route, '');
  assert.equal(idle.source, '');
  assert.equal(idle.elapsed, 0);
  assert.equal(idle.ready, false);

  assert.throws(() => seam.begin(''), TypeError);
  assert.throws(() => seam.begin('drift', null), TypeError);
  assert.throws(() => seam.begin(7), TypeError);
  assert.throws(() => createSeam(null), TypeError);
  assert.throws(() => createSeam({ settings: null }), TypeError);
  assert.throws(() => createSeam({ route: '' }), TypeError);
  assert.throws(() => createSeam({ ready: 1 }), TypeError);

  const destroyed = createSeam({ route: 'drift', source: 'signal-link' });
  const before = destroyed.snapshot();
  const once = destroyed.destroy();
  assert.equal(once.destroyed, true);
  assert.equal(once.revision, before.revision + 1);
  const twice = destroyed.destroy();
  assert.equal(twice.revision, once.revision);
  assert.equal(destroyed.tick(100).revision, once.revision);
  assert.equal(destroyed.begin('other').route, 'drift');
  assert.equal(destroyed.assetsReady().ready, false);
  assert.equal(destroyed.cancel().phase, before.phase);
  assert.throws(() => destroyed.tick('fast'), TypeError);
});

test('createSeam switches tier and settings and cuts under reduced motion', () => {
  const seam = createSeam({ tier: 'medium' });
  assert.equal(seam.snapshot().tier.quality, 'medium');
  assert.equal(seam.snapshot().tier.maxDeadlineMs, 400);
  assert.equal(seam.snapshot().settings.deadlineMs, 280);
  assert.equal(seam.snapshot().settings.maxRetries, 2);
  const low = seam.setTier('low');
  assert.equal(low.tier.quality, 'low');
  assert.equal(low.settings.tier, 'low');
  assert.equal(low.settings.deadlineMs, 120);
  assert.equal(low.settings.maxRetries, 1);
  const tuned = seam.setSettings({ holdPosition: 0.25, deadlineMs: 500 });
  assert.equal(tuned.settings.holdPosition, 0.25);
  assert.equal(tuned.settings.deadlineMs, 120);
  assert.equal(tuned.settings.tier, 'low');
  const still = seam.setSettings({ reducedMotion: true });
  assert.equal(still.settings.reducedMotion, true);
  assert.equal(still.settings.totalMs, 120);
  assert.equal(still.settings.tier, 'low');
  assert.throws(() => seam.setSettings(null), TypeError);
  assert.throws(() => seam.setSettings({ holdPosition: 'half' }), TypeError);

  const cut = createSeam({ route: 'drift', settings: { reducedMotion: true } });
  const start = cut.snapshot();
  assert.equal(start.total, 120);
  assert.equal(start.beat, 'cut');
  assert.equal(start.position, 1);
  assert.equal(start.phase, 'running');
  const half = cut.tick(60);
  assert.equal(half.elapsed, 60);
  assert.equal(half.holding, false);
  assert.equal(half.position, 1);
  assert.equal(half.beat, 'cut');
  assert.equal(half.message, SEAM_LOADING_COPY);
  close(half.progress, 0.5);
  const ready = cut.assetsReady();
  assert.equal(ready.holding, false);
  assert.equal(ready.message, '');
  assert.equal(ready.phase, 'running');
  const done = cut.tick(60);
  assert.equal(done.phase, 'complete');
  assert.equal(done.elapsed, 120);
  assert.equal(done.focus, 'drift');
  assert.equal(done.beat, 'cut');
  assert.equal(done.position, 1);
  assert.equal(done.progress, 1);
});

test('the seam helpers stay off the default import and out of three', () => {
  const names = [
    'SEAM_BEATS',
    'SEAM_LOADING_COPY',
    'SEAM_FAIL_COPY',
    'resolveSeamTier',
    'seamSettings',
    'seamBeats',
    'seamProgress',
    'seamHold',
    'seamFailure',
    'createSeam',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /seam/);
  assert.doesNotMatch(source(), /from\s+['"]three['"]/);
  assert.doesNotMatch(source(), /\b(document|window)\b/);
});
