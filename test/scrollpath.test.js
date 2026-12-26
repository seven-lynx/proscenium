import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import * as scrollpathModule from '../src/scrollpath/index.js';
import {
  createScrollpath,
  resolveScrollpathTier,
  scrollProgress,
  scrollSegments,
  scrollpathSettings,
  wheelInertia,
} from '../src/scrollpath/index.js';

const source = () => readFileSync(new URL('../src/scrollpath/index.js', import.meta.url), 'utf8');
const near = (actual, expected, tolerance, label = 'value') => {
  const gap = Math.abs(actual - expected);
  assert.ok(gap <= tolerance, `${label} ${actual} differs from ${expected} by ${gap} > ${tolerance}`);
};

test('resolveScrollpathTier maps tiers to segment, sample and wheel budgets', () => {
  assert.deepEqual(resolveScrollpathTier(), {
    quality: 'high', maxSegments: 16, maxSamples: 240, maxWheel: 3,
  });
  assert.deepEqual(resolveScrollpathTier('medium'), {
    quality: 'medium', maxSegments: 8, maxSamples: 120, maxWheel: 2,
  });
  assert.deepEqual(resolveScrollpathTier('low'), {
    quality: 'low', maxSegments: 4, maxSamples: 60, maxWheel: 1,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.deepEqual(resolveScrollpathTier(tier), {
      quality: 'low', maxSegments: 4, maxSamples: 60, maxWheel: 1,
    });
  }
  assert.equal(resolveScrollpathTier({ quality: 'medium' }).maxSegments, 8);
  assert.equal(resolveScrollpathTier({ tier: 'low' }).maxSamples, 60);
  assert.equal(resolveScrollpathTier('unknown').quality, 'high');
  assert.equal(resolveScrollpathTier(null).quality, 'high');
  assert.notEqual(resolveScrollpathTier('high'), resolveScrollpathTier('high'));
});

test('the scrollpath module budgets segments and eases scroll progress', () => {
  assert.deepEqual(scrollpathSettings(), {
    edgeEasing: 1,
    lerpSpeed: 12,
    wheelMultiplier: 1,
    inertiaDecay: 0.9,
    epsilon: 1e-3,
    maxSegments: 16,
    maxSamples: 240,
    reducedMotion: false,
    tier: 'high',
  });
  assert.equal(scrollpathSettings({ tier: 'static' }).tier, 'low');
  assert.equal(scrollpathSettings({ tier: 'low' }).maxSegments, 4);
  assert.equal(scrollpathSettings({ maxSegments: 99, tier: 'medium' }).maxSegments, 8);
  assert.equal(scrollpathSettings({ maxSamples: 99, tier: 'low' }).maxSamples, 60);
  assert.equal(scrollpathSettings({ edgeEasing: 4 }).edgeEasing, 1);
  assert.equal(scrollpathSettings({ edgeEasing: -1 }).edgeEasing, 0);
  assert.equal(scrollpathSettings({ lerpSpeed: 1e6 }).lerpSpeed, 240);
  assert.equal(scrollpathSettings({ lerpSpeed: 0 }).lerpSpeed, 0.01);
  assert.equal(scrollpathSettings({ wheelMultiplier: 9, tier: 'low' }).wheelMultiplier, 1);
  assert.equal(scrollpathSettings({ wheelMultiplier: 9, tier: 'high' }).wheelMultiplier, 3);
  assert.equal(scrollpathSettings({ wheelMultiplier: 0 }).wheelMultiplier, 0.01);
  assert.equal(scrollpathSettings({ inertiaDecay: 2 }).inertiaDecay, 0.999);
  assert.equal(scrollpathSettings({ inertiaDecay: 0 }).inertiaDecay, 0.5);
  assert.equal(scrollpathSettings({ epsilon: 0 }).epsilon, 1e-9);
  assert.equal(scrollpathSettings({ epsilon: 4 }).epsilon, 1);
  assert.equal(scrollpathSettings({ reducedMotion: true }).reducedMotion, true);
  assert.equal(scrollpathSettings({ maxSegments: 2 }).maxSegments, 2);
  assert.equal(scrollpathSettings(scrollpathSettings()).maxSegments, 16);
  for (const bad of [
    null,
    [],
    'settings',
    { edgeEasing: 'x' },
    { lerpSpeed: 'x' },
    { wheelMultiplier: 'x' },
    { inertiaDecay: 'x' },
    { epsilon: 'x' },
    { maxSegments: 'x' },
    { maxSegments: 0 },
    { maxSamples: 'x' },
    { maxSamples: 0 },
    { reducedMotion: 'yes' },
  ]) {
    assert.throws(() => scrollpathSettings(bad), TypeError);
  }
});

test('scrollSegments validates, orders and caps the camera target segments', () => {
  assert.deepEqual(scrollSegments(), [{ start: 0, end: 1, lerp: 12 }]);
  assert.deepEqual(
    scrollSegments([
      { start: 0.6, end: 1, lerp: 8 },
      { start: 0, end: 0.6 },
    ]),
    [
      { start: 0, end: 0.6, lerp: 12 },
      { start: 0.6, end: 1, lerp: 8 },
    ],
  );
  assert.deepEqual(
    scrollSegments([{ start: 0.2, end: 0.4 }], { lerpSpeed: 20 }),
    [{ start: 0.2, end: 0.4, lerp: 20 }],
  );
  assert.deepEqual(
    scrollSegments([{ start: -0.5, end: 2 }]),
    [{ start: 0, end: 1, lerp: 12 }],
  );
  assert.deepEqual(
    scrollSegments([{ start: 0.2, end: 0.4, lerp: 1e6 }]),
    [{ start: 0.2, end: 0.4, lerp: 240 }],
  );

  const many = [];
  for (let i = 0; i < 10; i += 1) many.push({ start: i / 10, end: (i + 1) / 10 });
  assert.equal(scrollSegments(many).length, 10);
  const low = scrollSegments(many, { tier: 'low' });
  assert.equal(low.length, 4);
  assert.deepEqual(low.map((segment) => segment.start), [0, 0.1, 0.2, 0.3]);

  for (const bad of [
    null,
    'segments',
    {},
    [],
    [null],
    ['x'],
    [{ start: 0 }],
    [{ end: 1 }],
    [{ start: 'x', end: 1 }],
    [{ start: 0.5, end: 0.2 }],
    [{ start: 1, end: 1 }],
    [{ start: 1.2, end: 1.5 }],
  ]) {
    assert.throws(() => scrollSegments(bad), TypeError);
  }
  assert.throws(() => scrollSegments([{ start: 0, end: 1 }], null), TypeError);
  assert.throws(() => scrollSegments([{ start: 0, end: 1, lerp: 'x' }]), TypeError);
});

test('scrollProgress eases progress into a section, local progress and lerp', () => {
  const segments = [
    { start: 0, end: 0.5, lerp: 8 },
    { start: 0.5, end: 1, lerp: 24 },
  ];
  assert.deepEqual(scrollProgress(0.25, segments), {
    progress: 0.25,
    index: 0,
    start: 0,
    end: 0.5,
    local: 0.5,
    eased: 0.5,
    lerp: 8,
  });
  near(scrollProgress(0.125, segments).eased, 0.15625, 1e-12, 'smoothstep');
  assert.equal(scrollProgress(0.125, segments, { edgeEasing: 0 }).eased, 0.25);
  assert.equal(scrollProgress(0.125, segments, { edgeEasing: 0.5 }).eased, 0.203125);
  const second = scrollProgress(0.75, segments);
  assert.equal(second.index, 1);
  assert.equal(second.local, 0.5);
  assert.equal(second.eased, 0.5);
  assert.equal(second.lerp, 24);
  assert.equal(second.start, 0.5);

  assert.equal(scrollProgress(-1, segments).progress, 0);
  assert.equal(scrollProgress(2, segments).progress, 1);
  assert.equal(scrollProgress(0.1).index, 0);
  assert.equal(scrollProgress(0.1).end, 1);
  assert.equal(scrollProgress(0.1).lerp, 12);

  let last = -1;
  let moved = 0;
  for (let p = 0; p <= 1.0001; p += 0.001) {
    const row = scrollProgress(p, segments);
    const overall = row.start + row.eased * (row.end - row.start);
    assert.ok(overall >= last - 1e-12, `eased progress is monotonic at ${p}`);
    if (overall > last) moved += 1;
    last = overall;
  }
  assert.ok(moved > 900, 'the eased progress advances through the whole path');

  for (const bad of ['x', null, undefined, {}]) {
    assert.throws(() => scrollProgress(bad, segments), TypeError);
  }
  assert.throws(() => scrollProgress(0.5, 'segments'), TypeError);
  assert.throws(() => scrollProgress(0.5, segments, null), TypeError);
  assert.throws(() => scrollProgress(0.5, segments, { edgeEasing: 'x' }), TypeError);
});

test('wheelInertia normalizes delta modes and decays to rest', () => {
  const pixel = wheelInertia(100);
  assert.equal(pixel.mode, 'pixel');
  assert.equal(pixel.multiplier, 1);
  assert.equal(pixel.delta, 100);
  assert.equal(pixel.decay, 0.9);
  near(pixel.velocity, 0.1, 1e-12);
  assert.equal(wheelInertia(3, 'line').delta, 120, 'three lines at 40 px each');
  assert.equal(wheelInertia(1, 'page').delta, 1000);
  assert.equal(wheelInertia(100, 'line', { wheelMultiplier: 2 }).delta, 8000);
  assert.equal(wheelInertia(100, 'pixel', { wheelMultiplier: 9, tier: 'low' }).delta, 100);
  assert.equal(wheelInertia(-100).velocity, -0.1);

  const inertia = wheelInertia(500, 'pixel', { inertiaDecay: 0.8, epsilon: 1e-4 });
  const start = inertia.velocity;
  let state = { velocity: start, delta: 0, rested: false };
  let travel = 0;
  let steps = 0;
  while (!state.rested && steps < 1000) {
    state = inertia.step(1 / 60);
    travel += state.delta;
    steps += 1;
  }
  assert.equal(state.rested, true);
  assert.equal(state.velocity, 0);
  assert.ok(steps < 200, `settled in ${steps} steps`);
  near(travel, start / (-60 * Math.log(0.8)), 1e-4, 'total wheel travel');
  assert.deepEqual(inertia.step(1 / 60), { velocity: 0, delta: 0, rested: true });
  assert.deepEqual(wheelInertia(10).step(0), { velocity: 0.01, delta: 0, rested: false });

  for (const bad of [['x'], [null], [undefined], [{}]]) {
    assert.throws(() => wheelInertia(...bad), TypeError);
  }
  assert.throws(() => wheelInertia(1, 'grid'), TypeError);
  assert.throws(() => wheelInertia(1, null), TypeError);
  assert.throws(() => wheelInertia(1, 'pixel', null), TypeError);
  assert.throws(() => wheelInertia(1, 'pixel', { inertiaDecay: 'x' }), TypeError);
  assert.throws(() => wheelInertia(1).step('dt'), TypeError);
  assert.throws(() => wheelInertia(1).step(-1), TypeError);
});

test('createScrollpath runs the controller lifecycle', () => {
  const path = createScrollpath();
  const start = path.snapshot();
  assert.equal(start.state, 'active');
  assert.equal(start.tier.quality, 'high');
  assert.equal(start.settings.maxSegments, 16);
  assert.deepEqual(start.segments, [{ start: 0, end: 1, lerp: 12 }]);
  assert.equal(start.progress, 0);
  assert.equal(start.target, 0);
  assert.equal(start.velocity, 0);
  assert.equal(start.static, false);
  assert.deepEqual(start.framing, {
    progress: 0, index: 0, start: 0, end: 1, local: 0, eased: 0, lerp: 12,
  });

  const two = path.setSegments([{ start: 0, end: 0.5 }, { start: 0.5, end: 1, lerp: 24 }]);
  assert.equal(two.segments.length, 2);
  assert.equal(two.segments[1].lerp, 24);
  assert.equal(two.framing.end, 0.5);

  const targeted = path.progress(0.4);
  assert.equal(targeted.target, 0.4);
  assert.equal(targeted.progress, 0);
  assert.equal(targeted.framing.index, 0);

  const framed = path.frame(1 / 60);
  assert.ok(framed.progress > 0 && framed.progress < 0.4);
  near(framed.progress, 0.4 * (1 - Math.exp(-12 / 60)), 1e-9, 'first frame');
  near(framed.framing.local, framed.progress / 0.5, 1e-12, 'framing follows progress');

  const once = createScrollpath();
  once.progress(0.6);
  const oneFrame = once.frame(0.016);
  const many = createScrollpath();
  many.progress(0.6);
  let snapped = many.snapshot();
  for (let i = 0; i < 24; i += 1) snapped = many.frame(0.016 / 24);
  near(snapped.progress, oneFrame.progress, 1e-9, 'framerate independent lerp');

  const wheeled = path.wheel(100, 'pixel');
  near(wheeled.velocity, 0.1, 1e-12);
  const stepped = path.step(1 / 60);
  assert.ok(stepped.progress > framed.progress);
  assert.ok(stepped.velocity > 0 && stepped.velocity < 0.1);
  let settled = stepped;
  for (let i = 0; i < 400; i += 1) settled = path.step(1 / 60);
  assert.equal(settled.velocity, 0);
  assert.equal(path.step(1 / 60).velocity, 0);

  const manySegments = [];
  for (let i = 0; i < 12; i += 1) manySegments.push({ start: i / 12, end: (i + 1) / 12 });
  const low = createScrollpath({ tier: 'low' });
  assert.equal(low.snapshot().settings.maxSegments, 4);
  assert.equal(low.setSegments(manySegments).segments.length, 4);
  const upgraded = low.setTier('high');
  assert.equal(upgraded.tier.quality, 'high');
  assert.equal(upgraded.settings.maxSegments, 16);
  assert.equal(upgraded.settings.maxSamples, 240);
  assert.equal(upgraded.segments.length, 4);
  assert.equal(low.setSettings({ maxSegments: 1 }).segments.length, 1);
  assert.equal(low.snapshot().settings.maxSegments, 1);

  assert.throws(() => path.progress('x'), TypeError);
  assert.throws(() => path.progress(null), TypeError);
  assert.throws(() => path.wheel('x'), TypeError);
  assert.throws(() => path.wheel(1, 'grid'), TypeError);
  assert.throws(() => path.step('dt'), TypeError);
  assert.throws(() => path.step(-1), TypeError);
  assert.throws(() => path.frame('dt'), TypeError);
  assert.throws(() => path.frame(-1), TypeError);
  assert.throws(() => path.setTier(42), TypeError);
  assert.throws(() => path.setTier(null), TypeError);
  assert.throws(() => path.setSegments([{ start: 0.9, end: 0.1 }]), TypeError);
  assert.throws(() => path.setSegments(null), TypeError);
  assert.throws(() => path.setSettings(null), TypeError);

  const disposed = path.dispose();
  assert.equal(disposed.state, 'disposed');
  assert.equal(disposed.velocity, 0);
  assert.deepEqual(disposed.segments, []);
  assert.equal(disposed.framing.progress, disposed.progress);
  assert.equal(path.dispose().state, 'disposed');
  assert.equal(path.progress(0.5).state, 'disposed');
  assert.equal(path.wheel(10).state, 'disposed');
  assert.equal(path.step(1 / 60).state, 'disposed');
  assert.equal(path.frame(1 / 60).state, 'disposed');
  assert.equal(path.setTier('low').state, 'disposed');
  assert.equal(path.setSettings({ lerpSpeed: 30 }).state, 'disposed');
  assert.equal(path.setSegments(manySegments).state, 'disposed');
});

test('reduced motion frames statically and the helpers stay off the default import', () => {
  const still = createScrollpath({ reducedMotion: true });
  still.setSegments([{ start: 0, end: 0.5 }, { start: 0.5, end: 1 }]);
  const snap = still.progress(0.75);
  assert.equal(snap.static, true);
  assert.equal(snap.progress, 0.75);
  assert.equal(snap.target, 0.75);
  assert.equal(snap.velocity, 0);
  assert.equal(snap.framing.index, 1);
  assert.equal(snap.framing.local, 0.5);

  const wheeled = still.wheel(1, 'page');
  assert.equal(wheeled.velocity, 0);
  assert.equal(wheeled.progress, 0.75);
  const framed = still.frame(1 / 60);
  assert.equal(framed.progress, 0.75);
  assert.equal(framed.velocity, 0);
  assert.equal(still.step(1 / 60).progress, 0.75);
  assert.equal(wheelInertia(1, 'page', { reducedMotion: true }).velocity, 1);

  for (const name of [
    'resolveScrollpathTier',
    'scrollpathSettings',
    'scrollSegments',
    'scrollProgress',
    'wheelInertia',
    'createScrollpath',
  ]) {
    assert.equal(typeof scrollpathModule[name], 'function', `${name} is exported`);
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default import`);
  }
  assert.equal('default' in scrollpathModule, false);

  const text = source();
  assert.doesNotMatch(text, /from ['"]three['"]/);
  assert.doesNotMatch(text, /\b(document|window)\b|addEventListener|querySelector|getContext/);
  assert.doesNotMatch(text, /require\(/);
});
