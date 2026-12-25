import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import * as springModule from '../src/spring/index.js';
import {
  createSpring,
  followDescriptor,
  resolveSpringTier,
  settleTime,
  springSettings,
  stepSpring,
} from '../src/spring/index.js';

const source = () => readFileSync(new URL('../src/spring/index.js', import.meta.url), 'utf8');
const near = (actual, expected, tolerance, label = 'value') => {
  const gap = Math.abs(actual - expected);
  assert.ok(gap <= tolerance, `${label} ${actual} differs from ${expected} by ${gap} > ${tolerance}`);
};

test('resolveSpringTier maps tiers to substep and active spring budgets', () => {
  assert.deepEqual(resolveSpringTier(), { quality: 'high', maxSubsteps: 8, maxSprings: 64 });
  assert.deepEqual(resolveSpringTier('medium'), { quality: 'medium', maxSubsteps: 4, maxSprings: 32 });
  assert.deepEqual(resolveSpringTier('low'), { quality: 'low', maxSubsteps: 2, maxSprings: 8 });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.deepEqual(resolveSpringTier(tier), { quality: 'low', maxSubsteps: 2, maxSprings: 8 });
  }
  assert.equal(resolveSpringTier({ quality: 'medium' }).maxSubsteps, 4);
  assert.equal(resolveSpringTier({ tier: 'low' }).maxSprings, 8);
  assert.equal(resolveSpringTier('unknown').quality, 'high');
  assert.equal(resolveSpringTier(null).quality, 'high');
  assert.notEqual(resolveSpringTier('high'), resolveSpringTier('high'));
});

test('springSettings validates and clamps the spring descriptor', () => {
  const defaults = springSettings();
  const { stiffness, damping, settleTime: settle, ...rest } = defaults;
  assert.deepEqual(rest, {
    epsilon: 1e-3,
    maxDt: 1 / 30,
    maxSubsteps: 8,
    maxSprings: 64,
    reducedMotion: false,
    tier: 'high',
  });
  assert.ok(stiffness > 0);
  near(damping, 2 * Math.sqrt(stiffness), 1e-9, 'damping');
  near(settle, 0.3, 1e-9, 'settleTime');

  const tuned = springSettings({ settleTime: 0.6, tier: 'low' });
  near(tuned.settleTime, 0.6, 1e-9);
  near(tuned.damping, 2 * Math.sqrt(tuned.stiffness), 1e-9);
  assert.ok(tuned.stiffness < defaults.stiffness);
  assert.equal(tuned.maxSubsteps, 2);
  assert.equal(tuned.maxSprings, 8);
  assert.equal(springSettings({ tier: 'static' }).tier, 'low');

  const fromStiffness = springSettings({ stiffness: 400 });
  near(fromStiffness.stiffness, 400, 1e-9);
  near(fromStiffness.damping, 40, 1e-9, 'damping');
  assert.equal(fromStiffness.settleTime, settleTime(fromStiffness, 1));

  assert.equal(springSettings({ stiffness: 1e9 }).stiffness, 1e6);
  assert.equal(springSettings({ stiffness: -5 }).stiffness, 0.05);
  near(springSettings({ settleTime: 99 }).settleTime, 10, 1e-9, 'clamped settle time');
  assert.equal(springSettings({ maxDt: 1 }).maxDt, 0.1);
  assert.equal(springSettings({ maxDt: 0 }).maxDt, 1 / 240);
  assert.equal(springSettings({ maxSubsteps: 99 }).maxSubsteps, 8);
  assert.equal(springSettings({ maxSubsteps: 99, tier: 'low' }).maxSubsteps, 2);
  assert.equal(springSettings({ maxSprings: 99, tier: 'medium' }).maxSprings, 32);
  assert.equal(springSettings({ epsilon: 1e-12 }).epsilon, 1e-9);
  assert.equal(springSettings({ epsilon: 4 }).epsilon, 1);
  assert.equal(springSettings({ reducedMotion: true }).reducedMotion, true);
  assert.equal(springSettings(defaults).stiffness, defaults.stiffness);

  for (const bad of [
    null,
    [],
    'settings',
    { stiffness: 'x' },
    { settleTime: 'slow' },
    { maxDt: 'x' },
    { maxSubsteps: 'x' },
    { maxSubsteps: 0 },
    { maxSprings: 0 },
    { epsilon: 'x' },
    { reducedMotion: 'yes' },
  ]) {
    assert.throws(() => springSettings(bad), TypeError);
  }
});

test('stepSpring advances the exact critically damped closed form and clamps dt', () => {
  const settings = springSettings({ settleTime: 0.4 });
  const w = Math.sqrt(settings.stiffness);
  const h = settings.maxDt;
  const start = { value: 0, velocity: 0 };
  const exact = stepSpring(start, 100, h, settings);
  const decay = Math.exp(-w * h);
  near(exact.value, 100 - 100 * (1 + w * h) * decay, 1e-9, 'position');
  near(exact.velocity, 100 * w * w * h * decay, 1e-9, 'velocity');
  assert.ok(exact.value < 100);
  assert.deepEqual(stepSpring(start, 100, 10, settings), exact);
  assert.deepEqual(stepSpring(start, 100, 0, settings), start);
  assert.deepEqual(stepSpring(start, 0, h, settings), start);

  const falling = stepSpring({ value: 10, velocity: -2 }, 10, h, settings);
  assert.ok(falling.value < 10);
  assert.ok(falling.velocity < 0);
  const rising = stepSpring({ value: 0, velocity: 0 }, 10, h, settings);
  assert.ok(rising.value > 0 && rising.value < 10);
  assert.ok(rising.velocity > 0);
  assert.deepEqual(
    stepSpring({ value: 1, velocity: 0 }, 2, h, settings),
    stepSpring({ value: 1 }, 2, h, settings),
  );

  for (const args of [
    [null, 0, 0.016],
    [{ value: '1', velocity: 0 }, 0, 0.016],
    [{ value: 0, velocity: 'x' }, 0, 0.016],
    [{ value: 0, velocity: 0 }, 'target', 0.016],
    [{ value: 0, velocity: 0 }, 0, 'dt'],
    [{ value: 0, velocity: 0 }, 0, -1],
    [{ value: 0, velocity: 0 }, 0, 0.016, { stiffness: 'x' }],
  ]) {
    assert.throws(() => stepSpring(...args), TypeError);
  }
});

test('stepSpring never overshoots the target and is framerate independent', () => {
  const settings = springSettings({ settleTime: 0.5 });
  let state = { value: -50, velocity: 0 };
  let crossed = false;
  for (let i = 0; i < 600; i += 1) {
    state = stepSpring(state, 20, 1 / 240, settings);
    if (state.value > 20) crossed = true;
  }
  assert.equal(crossed, false);
  near(state.value, 20, settings.epsilon, 'settled position');

  const uphill = stepSpring({ value: -1, velocity: 8 }, 0, 1 / 240, settings);
  assert.ok(uphill.value <= 0);
  const downhill = stepSpring({ value: 1, velocity: -8 }, 0, 1 / 240, settings);
  assert.ok(downhill.value >= 0);
  const charging = stepSpring({ value: 1, velocity: -2000 }, 0, 1 / 60, settings);
  assert.equal(charging.value, 0);
  assert.equal(charging.velocity, 0);

  const horizon = 1 / 60;
  const once = stepSpring({ value: 0, velocity: 8 }, 40, horizon, settings);
  let many = { value: 0, velocity: 8 };
  const n = 240;
  for (let i = 0; i < n; i += 1) many = stepSpring(many, 40, horizon / n, settings);
  near(many.value, once.value, 1e-6, 'position');
  near(many.velocity, once.velocity, 1e-6, 'velocity');

  const crossingOnce = stepSpring({ value: 2, velocity: -400 }, 0, 1 / 60, settings);
  let crossingMany = { value: 2, velocity: -400 };
  for (let i = 0; i < 60; i += 1) {
    crossingMany = stepSpring(crossingMany, 0, 1 / 60 / 60, settings);
  }
  near(crossingMany.value, crossingOnce.value, 1e-6, 'crossing position');
  near(crossingMany.velocity, crossingOnce.velocity, 1e-6, 'crossing velocity');
});

test('settleTime reports the seconds to settle within epsilon', () => {
  const settings = springSettings({ settleTime: 0.25 });
  near(settleTime(settings), 0.25, 1e-6, 'unit settle time');
  assert.equal(settleTime(settings), settleTime(settings, 1));
  assert.ok(settleTime(settings, 2) > settleTime(settings, 1));
  assert.ok(settleTime(settings, 100) > settleTime(settings, 2));
  const stiffer = springSettings({ stiffness: 400 });
  near(
    settleTime(stiffer, 1) * Math.sqrt(400),
    settleTime(settings, 1) * Math.sqrt(settings.stiffness),
    1e-9,
  );

  const t = settleTime(settings);
  const step = 1 / 240;
  const advance = (seconds) => {
    let state = { value: 0, velocity: 0 };
    const count = Math.round(seconds / step);
    for (let i = 0; i < count; i += 1) state = stepSpring(state, 1, step, settings);
    return state;
  };
  const settled = advance(t);
  assert.ok(Math.abs(1 - settled.value) <= settings.epsilon * (1 + 1e-6));
  const halfway = advance(t / 2);
  assert.ok(Math.abs(1 - halfway.value) > settings.epsilon);

  assert.equal(settleTime(springSettings({ reducedMotion: true })), 0);
  assert.equal(settleTime(settings, 0), 0);
  for (const bad of [null, 'settings']) assert.throws(() => settleTime(bad), TypeError);
  for (const bad of [-1, 'x', null]) assert.throws(() => settleTime(settings, bad), TypeError);
});

test('followDescriptor validates cursor and scroll follow descriptors', () => {
  const cursor = followDescriptor('cursor');
  assert.deepEqual(
    {
      kind: cursor.kind,
      axis: cursor.axis,
      tier: cursor.tier,
      maxSubsteps: cursor.maxSubsteps,
      maxSprings: cursor.maxSprings,
    },
    {
      kind: 'cursor', axis: 'x', tier: 'high', maxSubsteps: 8, maxSprings: 64,
    },
  );
  near(cursor.settleTime, 0.3, 1e-9);
  near(cursor.damping, 2 * Math.sqrt(cursor.stiffness), 1e-9);

  const scroll = followDescriptor('scroll', { settleTime: 0.5, tier: 'low' });
  assert.equal(scroll.kind, 'scroll');
  assert.equal(scroll.axis, 'y');
  assert.equal(scroll.tier, 'low');
  assert.equal(scroll.maxSubsteps, 2);
  assert.equal(scroll.maxSprings, 8);
  near(scroll.settleTime, 0.5, 1e-9);

  const both = followDescriptor('cursor', { axis: 'xy', reducedMotion: true });
  assert.equal(both.axis, 'xy');
  assert.equal(both.reducedMotion, true);
  assert.equal(followDescriptor('scroll', { axis: 'x' }).axis, 'x');

  for (const bad of ['', 'wheel', 42, null, 'Cursor']) {
    assert.throws(() => followDescriptor(bad), TypeError);
  }
  for (const bad of [{ axis: 'z' }, { axis: 4 }, { axis: null }, { settleTime: 'x' }]) {
    assert.throws(() => followDescriptor('cursor', bad), TypeError);
  }
  assert.throws(() => followDescriptor('scroll', null), TypeError);
});

test('createSpring runs the controller lifecycle', () => {
  const spring = createSpring({ settleTime: 0.3 });
  const added = spring.add('pointer', 0);
  assert.equal(added.state, 'active');
  assert.equal(added.count, 1);
  assert.equal(added.tier.quality, 'high');
  assert.deepEqual(added.springs.pointer, { value: 0, velocity: 0, target: 0 });

  const two = spring.add('scroll', 10);
  assert.equal(two.count, 2);
  assert.deepEqual(two.springs.scroll, { value: 10, velocity: 0, target: 10 });

  const targeted = spring.setTarget('pointer', 100);
  assert.equal(targeted.springs.pointer.target, 100);
  assert.equal(targeted.springs.pointer.value, 0);

  const stepped = spring.step(1 / 60);
  assert.ok(stepped.springs.pointer.value > 0);
  assert.ok(stepped.springs.pointer.value < 100);
  assert.equal(stepped.springs.scroll.value, 10);
  assert.deepEqual(stepped.springs.scroll, { value: 10, velocity: 0, target: 10 });

  const once = createSpring({ settleTime: 0.3 });
  once.add('p', 0);
  once.setTarget('p', 50);
  const single = once.step(1 / 60).springs.p;
  const many = createSpring({ settleTime: 0.3 });
  many.add('p', 0);
  many.setTarget('p', 50);
  let last = many.snapshot().springs.p;
  for (let i = 0; i < 240; i += 1) last = many.step(1 / 60 / 240).springs.p;
  near(last.value, single.value, 1e-6, 'controller position');
  near(last.velocity, single.velocity, 1e-6, 'controller velocity');

  const snapped = spring.snap('pointer');
  assert.deepEqual(snapped.springs.pointer, { value: 100, velocity: 0, target: 100 });
  const snappedAll = spring.snap();
  assert.deepEqual(snappedAll.springs.scroll, { value: 10, velocity: 0, target: 10 });

  const budget = createSpring({ maxDt: 1 / 120, maxSubsteps: 4 });
  budget.add('x', 0);
  budget.setTarget('x', 100);
  const longStep = budget.step(1).springs.x;
  const ref = createSpring({ maxDt: 1 / 120, maxSubsteps: 4 });
  ref.add('x', 0);
  ref.setTarget('x', 100);
  const oneFrame = ref.step(4 / 120).springs.x;
  near(longStep.value, oneFrame.value, 1e-9, 'budget position');
  near(longStep.velocity, oneFrame.velocity, 1e-9, 'budget velocity');
  assert.ok(longStep.value < 100);

  const crowded = createSpring({ tier: 'low' });
  for (let i = 0; i < 10; i += 1) crowded.add(`s${i}`, i);
  const full = crowded.snapshot();
  assert.equal(full.count, 8);
  assert.equal(full.settings.maxSprings, 8);
  assert.deepEqual(Object.keys(full.springs), ['s2', 's3', 's4', 's5', 's6', 's7', 's8', 's9']);

  const upgraded = crowded.setTier('high');
  assert.equal(upgraded.tier.quality, 'high');
  assert.equal(upgraded.settings.maxSprings, 64);
  assert.equal(upgraded.settings.maxSubsteps, 8);
  assert.equal(upgraded.count, 8);

  const trimmed = crowded.setSettings({ maxSprings: 4 });
  assert.equal(trimmed.settings.maxSprings, 4);
  assert.equal(trimmed.count, 4);
  assert.deepEqual(Object.keys(trimmed.springs), ['s6', 's7', 's8', 's9']);

  assert.throws(() => spring.add('', 1), TypeError);
  assert.throws(() => spring.add('ok', 'x'), TypeError);
  assert.throws(() => spring.add(42, 1), TypeError);
  assert.throws(() => spring.setTarget('missing', 1), TypeError);
  assert.throws(() => spring.setTarget('pointer', 'x'), TypeError);
  assert.throws(() => spring.step('dt'), TypeError);
  assert.throws(() => spring.setTier(42), TypeError);

  const disposed = spring.dispose();
  assert.equal(disposed.state, 'disposed');
  assert.equal(disposed.count, 0);
  assert.deepEqual(disposed.springs, {});
  assert.equal(spring.dispose().state, 'disposed');
  assert.equal(spring.add('x', 1).count, 0);
  assert.equal(spring.step(1 / 60).state, 'disposed');
  assert.equal(spring.setTier('low').state, 'disposed');
  assert.equal(spring.setSettings({ settleTime: 0.9 }).state, 'disposed');
});

test('reduced motion snaps to the target and the helpers stay off the default import', () => {
  const still = springSettings({ reducedMotion: true });
  assert.deepEqual(stepSpring({ value: 0, velocity: 5 }, 12, 1 / 60, still), { value: 12, velocity: 0 });
  assert.deepEqual(stepSpring({ value: 0, velocity: 5 }, 12, 0, still), { value: 12, velocity: 0 });

  const spring = createSpring({ reducedMotion: true });
  spring.add('p', 3);
  spring.setTarget('p', 9);
  const snap = spring.step(1 / 60);
  assert.deepEqual(snap.springs.p, { value: 9, velocity: 0, target: 9 });
  assert.equal(snap.static, true);
  const descriptor = followDescriptor('scroll', { reducedMotion: true });
  assert.equal(descriptor.reducedMotion, true);
  assert.equal(settleTime(descriptor), 0);

  for (const name of [
    'resolveSpringTier', 'springSettings', 'stepSpring', 'settleTime', 'followDescriptor', 'createSpring',
  ]) {
    assert.equal(typeof springModule[name], 'function', `${name} is exported`);
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default import`);
  }
  assert.equal('default' in springModule, false);

  const text = source();
  assert.doesNotMatch(text, /from ['"]three['"]/);
  assert.doesNotMatch(text, /\b(document|window)\b|addEventListener|querySelector|getContext/);
  assert.doesNotMatch(text, /require\(/);
});
