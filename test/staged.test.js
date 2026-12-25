import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  STAGED_PHASES,
  createIdleQueue,
  createStagedLoader,
  planStagedTasks,
  resolveStagedTier,
  stagedMilestones,
  stagedReadiness,
  stagedSettings,
} from '../src/staged/index.js';

const source = () => readFileSync(new URL('../src/staged/index.js', import.meta.url), 'utf8');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const tasks = [
  { id: 'font', priority: 'hero', weight: 2 },
  { id: 'title', priority: 'hero', weight: 1 },
  { id: 'next', priority: 'secondary', weight: 3 },
  { id: 'later', priority: 'idle', weight: 1 },
];
const empty = {
  total: 4, ready: 0, failed: 0, pending: 4,
  heroTotal: 2, heroReady: 0, heroFailed: 0, heroPending: 2,
  heroResolved: false, heroDone: false, allReady: false,
};
const ids = (result) => result.milestones.map((milestone) => milestone.id);

test('resolveStagedTier maps tiers to task, hero, idle and milestone budgets', () => {
  assert.deepEqual(STAGED_PHASES, ['establish', 'hero', 'handoff', 'idle']);
  assert.ok(Object.isFrozen(STAGED_PHASES));
  assert.deepEqual(resolveStagedTier(), {
    quality: 'high',
    maxTasks: 32,
    maxHero: 8,
    maxIdleTasks: 16,
    maxMilestones: 6,
    enabled: true,
  });
  assert.deepEqual(resolveStagedTier('medium'), {
    quality: 'medium',
    maxTasks: 16,
    maxHero: 4,
    maxIdleTasks: 8,
    maxMilestones: 4,
    enabled: true,
  });
  assert.deepEqual(resolveStagedTier('low'), {
    quality: 'low',
    maxTasks: 8,
    maxHero: 2,
    maxIdleTasks: 4,
    maxMilestones: 3,
    enabled: true,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveStagedTier(tier).quality, 'low');
    assert.equal(resolveStagedTier(tier).maxTasks, 8);
  }
  assert.equal(resolveStagedTier({ quality: 'medium' }).maxIdleTasks, 8);
  assert.equal(resolveStagedTier({ tier: 'low' }).maxMilestones, 3);
  assert.equal(resolveStagedTier('unknown').quality, 'high');
  assert.equal(resolveStagedTier(null).quality, 'high');
  assert.notEqual(resolveStagedTier('high'), resolveStagedTier('high'));
});

test('stagedSettings validates and clamps the staged loading descriptor', () => {
  assert.deepEqual(stagedSettings(), {
    heroDeadlineMs: 900,
    idleTimeoutMs: 2000,
    reducedMotion: false,
    announceMilestones: true,
  });
  assert.deepEqual(stagedSettings({
    heroDeadlineMs: 1200,
    idleTimeoutMs: 5000,
    reducedMotion: true,
    announceMilestones: false,
  }), {
    heroDeadlineMs: 1200,
    idleTimeoutMs: 5000,
    reducedMotion: true,
    announceMilestones: false,
  });
  assert.equal(stagedSettings({ heroDeadlineMs: -50 }).heroDeadlineMs, 0);
  assert.equal(stagedSettings({ heroDeadlineMs: 9000 }).heroDeadlineMs, 5000);
  assert.equal(stagedSettings({ idleTimeoutMs: -50 }).idleTimeoutMs, 0);
  assert.equal(stagedSettings({ idleTimeoutMs: 99999 }).idleTimeoutMs, 10000);
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => stagedSettings(bad), TypeError);
  }
  for (const bad of [null, '900', Number.NaN, Infinity, true]) {
    assert.throws(() => stagedSettings({ heroDeadlineMs: bad }), TypeError);
    assert.throws(() => stagedSettings({ idleTimeoutMs: bad }), TypeError);
  }
  for (const bad of [null, 1, 'yes']) {
    assert.throws(() => stagedSettings({ reducedMotion: bad }), TypeError);
    assert.throws(() => stagedSettings({ announceMilestones: bad }), TypeError);
  }
});

test('planStagedTasks orders by priority and enforces tier task, hero and idle caps', () => {
  const plan = planStagedTasks(tasks);
  assert.equal(plan.quality, 'high');
  assert.deepEqual(plan.tasks, [
    { id: 'font', priority: 'hero', weight: 2 },
    { id: 'title', priority: 'hero', weight: 1 },
    { id: 'next', priority: 'secondary', weight: 3 },
    { id: 'later', priority: 'idle', weight: 1 },
  ]);
  assert.deepEqual(plan.counts, {
    total: 4, accepted: 4, hero: 2, secondary: 1, idle: 1, deferred: 0,
  });
  assert.deepEqual(plan.deferred, []);
  assert.deepEqual(planStagedTasks([{ id: 'default' }]).tasks, [
    { id: 'default', priority: 'secondary', weight: 1 },
  ]);

  const crowded = [
    { id: 'h1', priority: 'hero' },
    { id: 'h2', priority: 'hero' },
    { id: 'h3', priority: 'hero' },
    ...Array.from({ length: 7 }, (_, index) => ({ id: `s${index}`, priority: 'secondary', weight: 2 })),
    ...Array.from({ length: 5 }, (_, index) => ({ id: `i${index}`, priority: 'idle' })),
  ];
  const low = planStagedTasks(crowded, { tier: 'low' });
  assert.equal(low.quality, 'low');
  assert.equal(low.counts.total, 15);
  assert.equal(low.counts.accepted, 8);
  assert.equal(low.counts.hero, 2);
  assert.equal(low.counts.secondary, 6);
  assert.equal(low.counts.idle, 0);
  assert.deepEqual(low.deferred, ['h3', 's6', 'i0', 'i1', 'i2', 'i3', 'i4']);
  assert.equal(low.tasks.every((task) => task.priority !== 'idle'), true);

  for (const bad of [null, {}, 'x']) {
    assert.throws(() => planStagedTasks(bad), TypeError);
  }
  assert.throws(() => planStagedTasks([null]), TypeError);
  assert.throws(() => planStagedTasks([{ id: '' }]), TypeError);
  assert.throws(() => planStagedTasks([{ id: 'a', priority: 'later' }]), TypeError);
  assert.throws(() => planStagedTasks([{ id: 'a', weight: 0 }]), TypeError);
  assert.throws(() => planStagedTasks([{ id: 'a', weight: '2' }]), TypeError);
  assert.throws(() => planStagedTasks([{ id: 'a' }, { id: 'a' }]), TypeError);
  assert.throws(() => planStagedTasks([], null), TypeError);
});

test('stagedReadiness computes weighted hero and total readiness', () => {
  const plan = planStagedTasks(tasks);
  const start = stagedReadiness(plan);
  assert.deepEqual({ ...start }, {
    ...empty,
    readyRatio: 0,
    heroRatio: 0,
  });
  const half = stagedReadiness(plan, { font: 'ready' });
  assert.equal(half.ready, 1);
  assert.equal(half.pending, 3);
  assert.equal(half.heroReady, 1);
  assert.equal(half.heroPending, 1);
  assert.equal(half.heroResolved, false);
  close(half.readyRatio, 2 / 7);
  close(half.heroRatio, 2 / 3);

  const heroDone = stagedReadiness(plan, { font: 'ready', title: 'ready' });
  assert.equal(heroDone.heroResolved, true);
  assert.equal(heroDone.heroDone, true);
  assert.equal(heroDone.allReady, false);
  assert.equal(heroDone.heroRatio, 1);
  close(heroDone.readyRatio, 3 / 7);

  const failed = stagedReadiness(plan, { font: 'ready', title: 'failed' });
  assert.equal(failed.heroResolved, true);
  assert.equal(failed.heroDone, false);
  assert.equal(failed.failed, 1);
  assert.equal(failed.heroFailed, 1);
  close(failed.heroRatio, 2 / 3);

  const all = stagedReadiness(plan, { font: 'ready', title: 'ready', next: 'ready', later: 'ready' });
  assert.equal(all.allReady, true);
  assert.equal(all.readyRatio, 1);
  assert.equal(all.heroRatio, 1);

  const nothing = stagedReadiness(planStagedTasks([]));
  assert.equal(nothing.total, 0);
  assert.equal(nothing.heroResolved, true);
  assert.equal(nothing.heroDone, true);
  assert.equal(nothing.allReady, true);
  assert.equal(nothing.readyRatio, 1);
  assert.equal(nothing.heroRatio, 1);

  for (const bad of [null, {}]) {
    assert.throws(() => stagedReadiness(bad), TypeError);
  }
  assert.throws(() => stagedReadiness(plan, null), TypeError);
  assert.throws(() => stagedReadiness(plan, { font: 'done' }), TypeError);
});

test('stagedMilestones announces only phase and readiness transitions', () => {
  const plan = planStagedTasks(tasks);
  const read = (states) => stagedReadiness(plan, states);
  const first = stagedMilestones(plan, { phase: 'establish', readiness: read({}) });
  assert.deepEqual(ids(first), ['start']);
  assert.equal(first.live, 'polite');
  assert.equal(first.atomic, true);
  assert.equal(first.milestones[0].live, 'polite');
  assert.equal(first.milestones[0].atomic, true);
  assert.equal(first.overflow, 0);

  const establish = { phase: 'establish', heroDone: false, allReady: false, failed: 0 };
  const hero = stagedMilestones(plan, { phase: 'hero', readiness: read({}) }, establish);
  assert.deepEqual(ids(hero), ['hero']);

  const heroPrev = { phase: 'hero', heroDone: false, allReady: false, failed: 0 };
  const heroDone = stagedMilestones(plan, { phase: 'hero', readiness: read({ font: 'ready', title: 'ready' }) }, heroPrev);
  assert.deepEqual(ids(heroDone), ['hero-ready']);

  const failedNow = stagedMilestones(plan, { phase: 'hero', readiness: read({ font: 'ready', title: 'failed' }) }, {
    phase: 'hero', heroDone: false, allReady: false, failed: 0,
  });
  assert.deepEqual(ids(failedNow), ['failure']);
  assert.match(failedNow.milestones[0].text, /Asset load failed: 1/);

  const timeout = stagedMilestones(plan, { phase: 'handoff', timedOut: true, readiness: read({}) }, {
    phase: 'hero', timedOut: false, heroDone: false, allReady: false, failed: 0,
  });
  assert.deepEqual(ids(timeout), ['handoff', 'timeout']);

  const allReady = read({ font: 'ready', title: 'ready', next: 'ready', later: 'ready' });
  const idle = stagedMilestones(plan, { phase: 'idle', handedOff: true, readiness: allReady }, {
    phase: 'handoff', handedOff: false, heroDone: true, allReady: false, failed: 0,
  });
  assert.deepEqual(ids(idle), ['idle', 'done']);

  const again = stagedMilestones(plan, { phase: 'idle', handedOff: true, readiness: allReady }, {
    phase: 'idle', handedOff: true, heroDone: true, allReady: true, failed: 0,
  });
  assert.deepEqual(ids(again), []);

  const progressOnly = stagedMilestones(plan, { phase: 'hero', readiness: read({ font: 'ready' }) }, {
    phase: 'hero', heroDone: false, allReady: false, failed: 0,
  });
  assert.deepEqual(ids(progressOnly), []);

  const capped = stagedMilestones(plan, {
    phase: 'idle',
    timedOut: true,
    handedOff: true,
    readiness: { heroDone: true, allReady: true, failed: 2 },
  }, {
    phase: 'establish',
    timedOut: false,
    handedOff: false,
    heroDone: false,
    allReady: false,
    failed: 0,
  }, { tier: 'low' });
  assert.deepEqual(ids(capped), ['idle', 'hero-ready', 'failure']);
  assert.equal(capped.overflow, 2);

  const reduced = stagedMilestones(plan, {
    phase: 'idle',
    handedOff: true,
    readiness: { heroDone: true, allReady: false, failed: 0 },
  }, null, { settings: { reducedMotion: true } });
  assert.deepEqual(ids(reduced), ['ready']);
  assert.equal(reduced.milestones.length, 1);

  const quiet = stagedMilestones(plan, { phase: 'hero', readiness: read({}) }, null, {
    settings: { announceMilestones: false },
  });
  assert.deepEqual(ids(quiet), []);

  for (const bad of [null, {}, 'x']) {
    assert.throws(() => stagedMilestones(bad, { phase: 'hero' }), TypeError);
  }
  assert.throws(() => stagedMilestones(plan, null), TypeError);
  assert.throws(() => stagedMilestones(plan, { phase: 'later' }), TypeError);
  assert.throws(() => stagedMilestones(plan, { phase: 'hero' }, [], {}), TypeError);
  assert.throws(() => stagedMilestones(plan, { phase: 'hero' }, null, null), TypeError);
});

test('createStagedLoader advances establish, hero, handoff and idle with milestones', () => {
  const loader = createStagedLoader({ tasks, tier: 'high' });
  const start = loader.snapshot();
  assert.equal(start.phase, 'establish');
  assert.equal(start.readiness.heroPending, 2);
  assert.equal(start.handedOff, false);
  assert.equal(start.tier.quality, 'high');
  assert.deepEqual(loader.idleTasks().map((task) => task.id), ['next', 'later']);
  assert.deepEqual(ids(loader.announcement()), ['start']);

  const hero = loader.begin();
  assert.equal(hero.phase, 'hero');
  assert.equal(loader.markReady('font').readiness.heroReady, 1);
  assert.deepEqual(ids(loader.announcement()), ['hero']);

  const handoff = loader.markReady('title');
  assert.equal(handoff.phase, 'handoff');
  assert.equal(handoff.readiness.heroDone, true);
  assert.deepEqual(ids(loader.announcement()), ['handoff', 'hero-ready']);
  assert.deepEqual(loader.idleTasks().map((task) => task.id), ['next', 'later']);

  const idle = loader.handoff();
  assert.equal(idle.phase, 'idle');
  assert.equal(idle.handedOff, true);
  assert.deepEqual(ids(loader.announcement()), ['idle']);
  assert.equal(loader.markReady('next').readiness.ready, 3);
  assert.deepEqual(loader.idleTasks().map((task) => task.id), ['later']);
  loader.markReady('later');
  assert.deepEqual(ids(loader.announcement()), ['done']);
  assert.equal(loader.snapshot().readiness.allReady, true);
  assert.equal(loader.snapshot().idleElapsed, 0);
});

test('createStagedLoader passes the hero deadline, idle timeout and failures', () => {
  const timed = createStagedLoader({ tasks: [{ id: 'hero', priority: 'hero' }, { id: 'tail' }], tier: 'high' });
  timed.begin();
  assert.deepEqual(ids(timed.announcement()), ['start']);
  assert.equal(timed.tick(500).elapsed, 500);
  assert.deepEqual(ids(timed.announcement()), []);
  assert.equal(timed.tick(400).timedOut, true);
  assert.equal(timed.snapshot().phase, 'handoff');
  assert.deepEqual(ids(timed.announcement()), ['handoff', 'timeout']);
  const early = createStagedLoader({ tasks: [{ id: 'hero', priority: 'hero' }] });
  early.begin();
  assert.throws(() => early.handoff(), Error);
  assert.throws(() => timed.tick(-1), TypeError);
  assert.throws(() => timed.tick('1'), TypeError);

  const failed = createStagedLoader({ tasks, tier: 'high' });
  failed.begin();
  failed.markReady('font');
  const done = failed.markFailed('title');
  assert.equal(done.phase, 'handoff');
  assert.equal(done.readiness.heroDone, false);
  assert.equal(done.readiness.failed, 1);
  assert.deepEqual(ids(failed.announcement()), ['start', 'failure']);
  assert.throws(() => failed.markReady('missing'), TypeError);
  assert.throws(() => failed.markFailed(''), TypeError);

  const warm = createStagedLoader({
    tasks: [{ id: 'hero', priority: 'hero' }, { id: 'tail' }],
    tier: 'high',
    heroDeadlineMs: 2000,
    idleTimeoutMs: 1000,
  });
  warm.begin();
  warm.markReady('hero');
  assert.equal(warm.snapshot().phase, 'handoff');
  warm.handoff();
  assert.equal(warm.tick(500).idleTimedOut, false);
  const timedOutIdle = warm.tick(600);
  assert.equal(timedOutIdle.idleElapsed, 1100);
  assert.equal(timedOutIdle.idleTimedOut, true);
});

test('createStagedLoader skips handoff under reduced motion and switches tier and settings', () => {
  const loader = createStagedLoader({
    tasks: [{ id: 'hero', priority: 'hero' }, { id: 'tail' }],
    reducedMotion: true,
  });
  loader.begin();
  const idle = loader.markReady('hero');
  assert.equal(idle.phase, 'idle');
  assert.equal(idle.handedOff, true);
  assert.deepEqual(ids(loader.announcement()), ['ready']);

  const timed = createStagedLoader({
    tasks: [{ id: 'hero', priority: 'hero' }],
    settings: { reducedMotion: true },
    tier: 'medium',
  });
  timed.begin();
  const afterTimeout = timed.tick(900);
  assert.equal(afterTimeout.timedOut, true);
  assert.equal(afterTimeout.phase, 'idle');
  assert.equal(afterTimeout.handedOff, true);
  assert.equal(afterTimeout.settings.reducedMotion, true);

  const normal = createStagedLoader({ tasks, tier: 'high' });
  normal.begin();
  normal.markReady('font');
  normal.markReady('title');
  assert.equal(normal.snapshot().phase, 'handoff');
  const switched = normal.setSettings({ reducedMotion: true });
  assert.equal(switched.reducedMotion, true);
  assert.equal(normal.snapshot().phase, 'idle');
  assert.equal(normal.snapshot().handedOff, true);

  const low = normal.setTier('low');
  assert.equal(low.quality, 'low');
  const reset = normal.snapshot();
  assert.equal(reset.phase, 'establish');
  assert.equal(reset.readiness.pending, reset.plan.tasks.length);
  assert.equal(reset.tier.quality, 'low');
  const restart = normal.reset();
  assert.equal(restart.phase, 'establish');
  assert.deepEqual(restart.states, {});

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => createStagedLoader(bad), TypeError);
  }
  assert.throws(() => createStagedLoader({ tasks: 'hero' }), TypeError);
  assert.throws(() => createStagedLoader({ tasks: [], settings: null }), TypeError);
  assert.throws(() => normal.setSettings(null), TypeError);
});

test('createIdleQueue runs non-hero tasks one idle callback at a time', () => {
  const plan = planStagedTasks(tasks);
  const scheduled = [];
  const cancelled = [];
  const ran = [];
  const queue = createIdleQueue(plan, {
    run: (task) => ran.push(task.id),
    idle: (callback) => {
      scheduled.push(callback);
      return scheduled.length;
    },
    cancel: (handle) => cancelled.push(handle),
    timeout: () => { throw new Error('fallback should not run'); },
  });
  const started = queue.start();
  assert.equal(started.fallback, false);
  assert.equal(started.running, true);
  assert.equal(started.done, false);
  assert.deepEqual(started.tasks, ['next', 'later']);
  assert.equal(started.pending, 2);
  assert.equal(scheduled.length, 1);
  assert.deepEqual(ran, []);
  assert.equal(queue.start().pending, 2);
  assert.equal(scheduled.length, 1);

  scheduled.shift()();
  const middle = queue.snapshot();
  assert.deepEqual(ran, ['next']);
  assert.equal(middle.pending, 1);
  assert.deepEqual(middle.completed, ['next']);
  assert.equal(middle.batches, 1);
  assert.equal(middle.running, true);
  assert.equal(scheduled.length, 1);

  scheduled.shift()();
  const done = queue.snapshot();
  assert.deepEqual(ran, ['next', 'later']);
  assert.equal(done.pending, 0);
  assert.equal(done.done, true);
  assert.equal(done.running, false);
  assert.equal(done.batches, 2);
  assert.equal(scheduled.length, 0);
  assert.deepEqual(cancelled, []);

  const emptyQueue = createIdleQueue(planStagedTasks([{ id: 'only', priority: 'hero' }]), {
    run: () => { throw new Error('no tasks'); },
    idle: () => 1,
  });
  const emptyDone = emptyQueue.start();
  assert.equal(emptyDone.done, true);
  assert.equal(emptyDone.tasks.length, 0);
});

test('createIdleQueue falls back to timeout, cancels, clears and captures errors', () => {
  const plan = planStagedTasks(tasks);
  const timeouts = [];
  const cleared = [];
  const ran = [];
  const queue = createIdleQueue(plan, {
    run: (task) => ran.push(task.id),
    timeout: (callback) => {
      timeouts.push(callback);
      return 7;
    },
    clear: (handle) => cleared.push(handle),
  });
  const started = queue.start();
  assert.equal(started.fallback, true);
  assert.equal(started.running, true);
  assert.equal(timeouts.length, 1);
  queue.stop();
  const stopped = queue.snapshot();
  assert.equal(stopped.cancelled, true);
  assert.equal(stopped.running, false);
  assert.deepEqual(cleared, [7]);
  timeouts[0]();
  assert.deepEqual(ran, []);
  assert.equal(queue.snapshot().batches, 0);
  assert.equal(queue.snapshot().done, false);
  queue.stop();
  assert.equal(cleared.length, 1);

  const failing = [];
  const errorQueue = createIdleQueue(planStagedTasks(tasks), {
    run: (task) => {
      failing.push(task.id);
      if (task.id === 'next') throw new Error('boom');
    },
    idle: (callback) => callback(),
  });
  errorQueue.start();
  const errors = errorQueue.snapshot().errors;
  assert.deepEqual(errors, [{ id: 'next', message: 'boom' }]);
  assert.deepEqual(failing, ['next', 'later']);
  assert.deepEqual(errorQueue.snapshot().completed, ['later']);
  assert.equal(errorQueue.snapshot().done, true);

  const capped = createIdleQueue(plan, {
    run: () => {},
    idle: () => 1,
    maxTasks: 1,
  });
  assert.deepEqual(capped.snapshot().tasks, ['next']);
  for (const bad of [0, -1, 1.5, '2']) {
    assert.throws(() => createIdleQueue(plan, { run: () => {}, idle: () => 1, maxTasks: bad }), TypeError);
  }
  for (const bad of [null, {}, 'x']) {
    assert.throws(() => createIdleQueue(bad, { run: () => {}, idle: () => 1 }), TypeError);
  }
  for (const bad of [null, {}, 'x']) {
    assert.throws(() => createIdleQueue(plan, bad), TypeError);
  }
  assert.throws(() => createIdleQueue(plan, { idle: () => 1 }), TypeError);
  assert.throws(() => createIdleQueue(plan, { run: () => {} }), TypeError);
  assert.throws(() => createIdleQueue(plan, { run: () => {}, idle: 'x' }), TypeError);
});

test('the staged helpers stay off the default import and out of three', () => {
  const names = [
    'STAGED_PHASES',
    'resolveStagedTier',
    'stagedSettings',
    'planStagedTasks',
    'stagedReadiness',
    'stagedMilestones',
    'createStagedLoader',
    'createIdleQueue',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /staged/);
  assert.doesNotMatch(source(), /from\s+['"]three['"]/);
  assert.doesNotMatch(source(), /\b(document|window)\b/);
});
