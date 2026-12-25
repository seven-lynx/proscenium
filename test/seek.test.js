import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  SEEK_SOURCES,
  chapterRanges,
  createSeek,
  resolveSeekTier,
  seekAnchor,
  seekChapters,
  seekProgress,
  seekSettings,
  seekStep,
} from '../src/seek/index.js';

const source = () => readFileSync(new URL('../src/seek/index.js', import.meta.url), 'utf8');
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ~ ${b}`);

const chapters = [
  { id: 'signal', start: 0, end: 0.3 },
  { id: 'drift', start: 0.25, end: 0.55 },
  { id: 'fracture', start: 0.55, end: 0.8 },
  { id: 'return', start: 0.8, end: 1 },
];
const ranges = chapterRanges(chapters);

test('resolveSeekTier maps tiers to sample, chapter and anchor budgets', () => {
  assert.deepEqual(SEEK_SOURCES, ['native', 'anchor', 'keyboard', 'hash', 'route']);
  assert.ok(Object.isFrozen(SEEK_SOURCES));
  assert.deepEqual(resolveSeekTier(), {
    quality: 'high',
    maxSamples: 8,
    maxChapters: 16,
    maxAnchors: 64,
    enabled: true,
  });
  assert.deepEqual(resolveSeekTier('medium'), {
    quality: 'medium',
    maxSamples: 4,
    maxChapters: 8,
    maxAnchors: 24,
    enabled: true,
  });
  assert.deepEqual(resolveSeekTier('low'), {
    quality: 'low',
    maxSamples: 2,
    maxChapters: 4,
    maxAnchors: 8,
    enabled: true,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveSeekTier(tier).quality, 'low');
    assert.equal(resolveSeekTier(tier).maxChapters, 4);
  }
  assert.equal(resolveSeekTier({ quality: 'medium' }).maxAnchors, 24);
  assert.equal(resolveSeekTier({ tier: 'low' }).maxSamples, 2);
  assert.equal(resolveSeekTier('unknown').quality, 'high');
  assert.equal(resolveSeekTier(null).quality, 'high');
  assert.notEqual(resolveSeekTier('high'), resolveSeekTier('high'));
});

test('seekSettings validates and clamps the seek descriptor', () => {
  const defaults = seekSettings();
  assert.equal(defaults.stiffness, 100);
  close(defaults.damping, 20);
  assert.equal(defaults.settleEpsilon, 0.001);
  assert.equal(defaults.idleMs, 240);
  assert.equal(defaults.idleThreshold, 0.002);
  assert.equal(defaults.maxDt, 0.05);
  assert.equal(defaults.samples, 4);
  assert.equal(defaults.reducedMotion, false);
  assert.equal(defaults.snapOnReducedMotion, true);
  close(seekSettings({ stiffness: 400 }).damping, 40);
  assert.deepEqual(seekSettings({
    stiffness: 4000,
    damping: 900,
    settleEpsilon: 5,
    idleMs: -5,
    idleThreshold: 9,
    maxDt: 5,
    samples: 99,
    reducedMotion: true,
    snapOnReducedMotion: false,
  }), {
    stiffness: 1000,
    damping: 400,
    settleEpsilon: 1,
    idleMs: 0,
    idleThreshold: 1,
    maxDt: 0.25,
    samples: 16,
    reducedMotion: true,
    snapOnReducedMotion: false,
  });
  assert.equal(seekSettings({ samples: 0.4 }).samples, 1);
  assert.equal(seekSettings({ maxDt: 0 }).maxDt, 0.001);
  assert.throws(() => seekSettings(null), TypeError);
  assert.throws(() => seekSettings({ stiffness: 'fast' }), TypeError);
  assert.throws(() => seekSettings({ reducedMotion: 1 }), TypeError);
});

test('chapterRanges validates, orders and caps the chapter ranges', () => {
  assert.deepEqual(ranges, chapters);
  assert.deepEqual(chapterRanges([]), []);
  assert.throws(() => chapterRanges('signal'), TypeError);
  assert.throws(() => chapterRanges([{ id: '', start: 0, end: 1 }]), TypeError);
  assert.throws(() => chapterRanges([{ id: 'a', start: 'half', end: 1 }]), TypeError);
  assert.throws(() => chapterRanges([{ id: 'a', start: 0.5, end: 0.5 }]), RangeError);
  assert.throws(() => chapterRanges([{ id: 'a', start: -0.1, end: 0.5 }]), RangeError);
  assert.throws(() => chapterRanges([{ id: 'a', start: 0.9, end: 1.1 }]), RangeError);
  assert.throws(() => chapterRanges([{ id: 'a', start: 0.6, end: 0.5 }]), RangeError);
  assert.throws(() => chapterRanges([
    { id: 'a', start: 0.4, end: 0.6 },
    { id: 'b', start: 0.2, end: 0.5 },
  ]), RangeError);
  const many = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, start: i / 10, end: (i + 1) / 10 }));
  assert.equal(chapterRanges(many).length, 10);
  assert.equal(chapterRanges(many, { tier: 'medium' }).length, 8);
  assert.equal(chapterRanges(many, { tier: 'low' }).length, 4);
  assert.equal(chapterRanges(many, { tier: 'low' })[3].id, 'c3');
});

test('seekProgress maps native scroll position to a clamped master progress', () => {
  assert.deepEqual(seekProgress({ y: 0, viewport: 800, height: 4000 }), {
    progress: 0,
    maxScroll: 3200,
    clamped: false,
  });
  assert.equal(seekProgress({ y: 1600, viewport: 800, height: 4000 }).progress, 0.5);
  assert.equal(seekProgress({ y: 3200, viewport: 800, height: 4000 }).progress, 1);
  assert.equal(seekProgress({ y: 9000, viewport: 800, height: 4000 }).progress, 1);
  assert.equal(seekProgress({ y: 9000, viewport: 800, height: 4000 }).clamped, true);
  assert.deepEqual(seekProgress(), { progress: 0, maxScroll: 0, clamped: false });
  assert.deepEqual(seekProgress({ y: 100, viewport: 800, height: 800 }), {
    progress: 0,
    maxScroll: 0,
    clamped: true,
  });
  assert.deepEqual(seekProgress({ y: 50 }), { progress: 0, maxScroll: 0, clamped: true });
  assert.throws(() => seekProgress(null), TypeError);
  assert.throws(() => seekProgress({ y: -1 }), TypeError);
  assert.throws(() => seekProgress({ y: '1' }), TypeError);
  assert.throws(() => seekProgress({ height: NaN }), TypeError);
});

test('seekChapters finds the active chapter, local progress and adjacent blend', () => {
  assert.deepEqual(seekChapters(0, ranges), {
    id: 'signal',
    index: 0,
    local: 0,
    blend: { id: 'drift', mix: 0 },
  });
  const mid = seekChapters(0.15, ranges);
  assert.equal(mid.id, 'signal');
  assert.equal(mid.index, 0);
  close(mid.local, 0.5);
  assert.equal(mid.blend.id, 'drift');
  assert.equal(mid.blend.mix, 0);
  const overlap = seekChapters(0.28, ranges);
  assert.equal(overlap.id, 'drift');
  assert.equal(overlap.index, 1);
  close(overlap.local, 0.1);
  const fracture = seekChapters(0.7, ranges);
  assert.equal(fracture.id, 'fracture');
  assert.equal(fracture.index, 2);
  close(fracture.local, 0.6);
  assert.equal(fracture.blend.id, 'return');
  assert.equal(fracture.blend.mix, 0);
  const late = seekChapters(0.79, ranges);
  assert.equal(late.id, 'fracture');
  close(late.local, 0.96);
  close(late.blend.mix, 0.8);
  assert.deepEqual(seekChapters(1, ranges), {
    id: 'return',
    index: 3,
    local: 1,
    blend: null,
  });
  const first = seekChapters(0.1, chapterRanges([{ id: 'late', start: 0.2, end: 1 }]));
  assert.deepEqual(first, { id: 'late', index: 0, local: 0, blend: null });
  assert.deepEqual(seekChapters(0.5, []), { id: '', index: -1, local: 0, blend: null });
  assert.throws(() => seekChapters(NaN, ranges), TypeError);
  assert.throws(() => seekChapters(0.5, 'signal'), TypeError);
});

test('seekAnchor resolves an anchor id to a clamped progress target', () => {
  const anchors = [
    { id: 'sig', progress: 0.1 },
    { id: 'ret', progress: 0.9 },
    { id: 'sig', progress: 0.4 },
    { id: 'over', progress: 3 },
  ];
  assert.deepEqual(seekAnchor(anchors, 'ret'), { id: 'ret', progress: 0.9 });
  assert.deepEqual(seekAnchor(anchors, 'sig'), { id: 'sig', progress: 0.1 });
  assert.deepEqual(seekAnchor(anchors, 'over'), { id: 'over', progress: 1 });
  assert.equal(seekAnchor(anchors, 'missing'), null);
  assert.equal(seekAnchor([], 'sig'), null);
  assert.throws(() => seekAnchor(anchors, ''), TypeError);
  assert.throws(() => seekAnchor('anchors', 'sig'), TypeError);
  assert.throws(() => seekAnchor([{ id: 'a', progress: 'half' }], 'a'), TypeError);
  assert.throws(() => seekAnchor([{ id: '', progress: 0.1 }], 'a'), TypeError);
});

test('seekStep is frame-rate independent, overshoot free and delta capped', () => {
  const settings = seekSettings({ stiffness: 100, damping: 20, settleEpsilon: 0.0001 });
  let sixty = { progress: 0.2, velocity: 0 };
  for (let i = 0; i < 60; i += 1) sixty = seekStep(sixty, 0.8, 1 / 60, settings);
  let hundredFortyFour = { progress: 0.2, velocity: 0 };
  for (let i = 0; i < 144; i += 1) hundredFortyFour = seekStep(hundredFortyFour, 0.8, 1 / 144, settings);
  close(sixty.progress, hundredFortyFour.progress, 1e-9);
  close(sixty.velocity, hundredFortyFour.velocity, 1e-6);

  let peak = 0;
  let settle = { progress: 0, velocity: 0 };
  for (let i = 0; i < 120; i += 1) {
    settle = seekStep(settle, 1, 1 / 60, settings);
    peak = Math.max(peak, settle.progress);
  }
  assert.ok(peak <= 1, `critically damped progress never overshoots: ${peak}`);
  assert.ok(Math.abs(settle.progress - 1) <= 0.001, `settles at the target: ${settle.progress}`);
  assert.equal(settle.settled, true);

  const big = seekStep({ progress: 0, velocity: 0 }, 1, 5, settings);
  const capped = seekStep({ progress: 0, velocity: 0 }, 1, 0.05, settings);
  close(big.progress, capped.progress);
  close(big.velocity, capped.velocity);

  const still = seekStep({ progress: 0.5, velocity: 0 }, 0.5, 1 / 60, settings);
  assert.equal(still.settled, true);
  assert.equal(seekStep({ progress: 0.5, velocity: 0 }, 0.5, 0, settings).progress, 0.5);
  assert.equal(seekStep({ progress: 0 }, 0, 1 / 60).progress, 0);

  for (const damping of [5, 50]) {
    const tuned = seekSettings({ stiffness: 100, damping, settleEpsilon: 0.0001 });
    let state = { progress: 0, velocity: 0 };
    for (let i = 0; i < 600; i += 1) state = seekStep(state, 1, 1 / 60, tuned);
    assert.ok(Math.abs(state.progress - 1) <= 0.01, `damping ${damping} converges: ${state.progress}`);
  }

  const clamped = seekStep({ progress: 0.999, velocity: 50 }, 1, 1 / 60, settings);
  assert.ok(clamped.progress <= 1 && clamped.progress >= 0, `progress stays in range: ${clamped.progress}`);

  assert.deepEqual(seekStep({ progress: 0.1, velocity: 3 }, 0.7, 1 / 60, { reducedMotion: true }), {
    progress: 0.7,
    velocity: 0,
    settled: true,
  });
  assert.throws(() => seekStep(null, 1, 1 / 60), TypeError);
  assert.throws(() => seekStep({ progress: 'x' }, 1, 1 / 60), TypeError);
  assert.throws(() => seekStep({ progress: 0 }, NaN, 1 / 60), TypeError);
  assert.throws(() => seekStep({ progress: 0 }, 1, 'fast'), TypeError);
  assert.throws(() => seekStep({ progress: 0 }, 1, -1), TypeError);
});

test('createSeek samples, steps, seeks anchors, interrupts and cancels on idle', () => {
  const seek = createSeek({
    chapters,
    anchors: [{ id: 'sig', progress: 0.15 }, { id: 'ret', progress: 0.9 }],
  });
  const start = seek.snapshot();
  assert.equal(start.progress, 0);
  assert.equal(start.native, 0);
  assert.equal(start.target, 0);
  assert.equal(start.idle, false);
  assert.equal(start.interrupted, '');
  assert.equal(start.anchor, '');
  assert.equal(start.chapter.id, 'signal');
  assert.equal(start.tier.quality, 'high');
  assert.equal(start.tier.maxChapters, 16);
  assert.equal(start.settings.stiffness, 100);
  assert.equal(start.revision, 0);
  assert.equal(start.destroyed, false);

  let snap = seek.sample({ y: 1600, viewport: 800, height: 4000 });
  assert.equal(snap.native, 0.5);
  assert.equal(snap.target, 0.5);
  assert.equal(snap.revision, 1);
  snap = seek.step(1 / 60);
  assert.ok(snap.progress > 0 && snap.progress < 0.5, `spring lags the target: ${snap.progress}`);
  assert.equal(snap.chapter.id, 'signal');
  for (let i = 0; i < 180; i += 1) snap = seek.step(1 / 60);
  assert.ok(Math.abs(snap.progress - 0.5) < 0.01, `converges on the target: ${snap.progress}`);
  assert.equal(snap.chapter.id, 'drift');
  assert.equal(snap.settled, true);
  assert.equal(snap.idle, true);

  snap = seek.seekAnchor('ret');
  assert.equal(snap.target, 0.9);
  assert.equal(snap.anchor, 'ret');
  assert.equal(snap.idle, false);
  snap = seek.step(1 / 60);
  assert.equal(snap.interrupted, '');
  for (let i = 0; i < 300; i += 1) snap = seek.step(1 / 60);
  assert.ok(Math.abs(snap.progress - 0.9) < 0.01, `anchor target reached: ${snap.progress}`);
  assert.equal(seek.seekAnchor('missing'), null);

  snap = seek.sample({ y: 0, viewport: 800, height: 4000 });
  assert.equal(snap.interrupted, 'native');
  assert.equal(snap.anchor, '');
  assert.equal(snap.target, 0);
  assert.equal(snap.idle, false);

  seek.seekAnchor('ret');
  const intr = seek.interrupt('route');
  assert.equal(intr.interrupted, 'route');
  assert.equal(intr.anchor, '');
  assert.equal(intr.target, 0);
  assert.throws(() => seek.interrupt(''), TypeError);

  const reset = seek.reset(0.4);
  assert.equal(reset.native, 0.4);
  assert.equal(reset.target, 0.4);
  assert.equal(reset.progress, 0.4);
  assert.equal(reset.velocity, 0);
  assert.equal(reset.interrupted, '');
  assert.equal(reset.idle, false);

  const destroyed = seek.destroy();
  assert.equal(destroyed.destroyed, true);
  assert.equal(seek.destroy().destroyed, true);
  assert.equal(seek.sample({ y: 100, viewport: 800, height: 4000 }).destroyed, true);
  assert.equal(seek.seekAnchor('ret'), null);
  assert.equal(seek.step(1 / 60).destroyed, true);
  assert.throws(() => seek.step('fast'), TypeError);
});

test('createSeek switches tier and settings, caps chapters and snaps under reduced motion', () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, start: i / 10, end: (i + 1) / 10 }));
  const anchors = Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, progress: i / 10 }));
  const seek = createSeek({ chapters: many, anchors, tier: 'high' });
  assert.equal(seek.snapshot().tier.maxChapters, 16);
  assert.equal(seek.setTier('medium').tier.maxChapters, 8);
  const low = seek.setTier('low');
  assert.equal(low.tier.quality, 'low');
  assert.equal(low.chapter.id, 'c0');
  assert.equal(seek.seekAnchor('a9'), null);
  const anchored = seek.seekAnchor('a3');
  assert.equal(anchored.target, 0.3);
  assert.equal(anchored.target, chapterRanges(many, { tier: 'low' })[3].start);

  const tuned = seek.setSettings({ stiffness: 400, idleMs: 100 });
  assert.equal(tuned.settings.stiffness, 400);
  close(tuned.settings.damping, 40);
  assert.equal(tuned.settings.idleMs, 100);
  assert.equal(seek.setSettings({ damping: 10 }).settings.damping, 10);
  assert.equal(seek.setSettings({ stiffness: 400 }).settings.damping, 40);

  const still = createSeek({
    chapters,
    progress: 0,
    settings: { reducedMotion: true },
  });
  still.sample({ y: 1600, viewport: 800, height: 4000 });
  const snap = still.step(1 / 60);
  assert.equal(snap.progress, 0.5);
  assert.equal(snap.velocity, 0);
  assert.equal(snap.settled, true);
  assert.throws(() => createSeek({ settings: null }), TypeError);
  assert.throws(() => createSeek({ chapters: 'x' }), TypeError);
  assert.throws(() => createSeek({ anchors: [{ id: '', progress: 0.1 }] }), TypeError);
});

test('the seek helpers stay off the default import and out of three', () => {
  const names = [
    'SEEK_SOURCES',
    'resolveSeekTier',
    'seekSettings',
    'chapterRanges',
    'seekProgress',
    'seekChapters',
    'seekAnchor',
    'seekStep',
    'createSeek',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /seek/);
  assert.doesNotMatch(source(), /from\s+['"]three['"]/);
  assert.doesNotMatch(source(), /\b(document|window)\b/);
});
