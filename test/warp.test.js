import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  WARP_CHAPTERS,
  createWarp,
  resolveWarpTier,
  warpOffset,
  warpProgress,
  warpSettings,
  warpTransition,
} from '../src/warp/index.js';

const source = () => readFileSync(new URL('../src/warp/index.js', import.meta.url), 'utf8');
const R = (v) => Number(v.toFixed(4));

test('resolveWarpTier maps tiers to pass, resolution, distortion and velocity budgets', () => {
  assert.deepEqual(WARP_CHAPTERS, ['signal', 'drift', 'fracture', 'return']);
  assert.ok(Object.isFrozen(WARP_CHAPTERS));
  assert.deepEqual(resolveWarpTier(), {
    quality: 'high',
    maxPasses: 2,
    maxResolution: 1.5,
    maxDistortion: 0.08,
    maxVelocity: 2400,
    enabled: true,
  });
  assert.deepEqual(resolveWarpTier('medium'), {
    quality: 'medium',
    maxPasses: 2,
    maxResolution: 1,
    maxDistortion: 0.05,
    maxVelocity: 1600,
    enabled: true,
  });
  assert.deepEqual(resolveWarpTier('low'), {
    quality: 'low',
    maxPasses: 1,
    maxResolution: 0.75,
    maxDistortion: 0.02,
    maxVelocity: 800,
    enabled: true,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveWarpTier(tier).quality, 'low');
    assert.equal(resolveWarpTier(tier).maxVelocity, 800);
  }
  assert.equal(resolveWarpTier({ quality: 'medium' }).maxVelocity, 1600);
  assert.equal(resolveWarpTier({ tier: 'low' }).maxPasses, 1);
  assert.equal(resolveWarpTier('unknown').quality, 'high');
  assert.equal(resolveWarpTier(null).quality, 'high');
  assert.notEqual(resolveWarpTier('high'), resolveWarpTier('high'));
});

test('warpSettings validates and clamps the warp descriptor', () => {
  assert.deepEqual(warpSettings(), {
    from: 'signal',
    to: 'drift',
    progress: 0,
    velocity: 1200,
    angle: 0,
    ratio: 1.6,
    distortion: 0.04,
    resolution: 1,
    reducedMotion: false,
    reducedMotionMs: 120,
    durationMs: 520,
    tier: 'high',
  });
  assert.deepEqual(warpSettings({
    from: 'return',
    to: 'fracture',
    progress: 9,
    velocity: 1e9,
    angle: 9,
    ratio: 99,
    distortion: 9,
    resolution: 9,
    reducedMotion: true,
    reducedMotionMs: 4000,
    durationMs: 99999,
    tier: 'medium',
  }), {
    from: 'return',
    to: 'fracture',
    progress: 1,
    velocity: 1600,
    angle: Math.PI,
    ratio: 2.5,
    distortion: 0.05,
    resolution: 1,
    reducedMotion: true,
    reducedMotionMs: 1000,
    durationMs: 5000,
    tier: 'medium',
  });
  const negative = warpSettings({
    progress: -4, velocity: -5, angle: -9, ratio: 0, distortion: -1,
    resolution: 0, reducedMotionMs: -5, durationMs: -10,
  });
  assert.equal(negative.progress, 0);
  assert.equal(negative.velocity, 0);
  assert.equal(negative.angle, -Math.PI);
  assert.equal(negative.ratio, 0.5);
  assert.equal(negative.distortion, 0);
  assert.equal(negative.resolution, 0.5);
  assert.equal(negative.reducedMotionMs, 0);
  assert.equal(negative.durationMs, 0);
  const low = warpSettings({ tier: 'low', velocity: 9999, distortion: 9, resolution: 9 });
  assert.equal(low.tier, 'low');
  assert.equal(low.velocity, 800);
  assert.equal(low.distortion, 0.02);
  assert.equal(low.resolution, 0.75);
  assert.throws(() => warpSettings(null), TypeError);
  assert.throws(() => warpSettings([]), TypeError);
  assert.throws(() => warpSettings('fast'), TypeError);
  assert.throws(() => warpSettings({ from: 'nowhere' }), TypeError);
  assert.throws(() => warpSettings({ to: 'nowhere' }), TypeError);
  assert.throws(() => warpSettings({ progress: 'half' }), TypeError);
  assert.throws(() => warpSettings({ velocity: 'fast' }), TypeError);
  assert.throws(() => warpSettings({ angle: 'left' }), TypeError);
  assert.throws(() => warpSettings({ ratio: Number.NaN }), TypeError);
  assert.throws(() => warpSettings({ distortion: 'deep' }), TypeError);
  assert.throws(() => warpSettings({ resolution: 'high' }), TypeError);
  assert.throws(() => warpSettings({ reducedMotion: 1 }), TypeError);
  assert.throws(() => warpSettings({ durationMs: 'long' }), TypeError);
});

test('warpProgress eases progress, cuts under reduced motion and picks warp or dissolve mode', () => {
  assert.deepEqual(warpProgress(), {
    from: 'signal',
    to: 'drift',
    progress: 0,
    eased: 0,
    mix: 0,
    mode: 'warp',
    static: false,
    tier: 'high',
  });
  assert.equal(warpProgress(0.25).eased, 0.0625);
  assert.equal(warpProgress(0.5).eased, 0.5);
  assert.equal(warpProgress(0.75).eased, 0.9375);
  assert.equal(warpProgress(1).eased, 1);
  assert.equal(warpProgress(9).progress, 1);
  assert.equal(warpProgress(-3).progress, 0);
  assert.equal(warpProgress(undefined, { progress: 0.5 }).eased, 0.5);
  const beforeCut = warpProgress(0.49, { reducedMotion: true });
  assert.equal(beforeCut.eased, 0);
  assert.equal(beforeCut.mode, 'cut');
  assert.equal(beforeCut.static, true);
  const cut = warpProgress(0.5, { reducedMotion: true });
  assert.equal(cut.eased, 1);
  assert.equal(cut.mix, 1);
  assert.equal(warpProgress(0.5, { velocity: 0 }).mode, 'dissolve');
  assert.equal(warpProgress(0.5, { distortion: 0 }).mode, 'dissolve');
  assert.equal(warpProgress(0.5, { velocity: 0, distortion: 0 }).eased, 0.5);
  assert.equal(warpProgress(0.5, { reducedMotion: true, velocity: 0 }).mode, 'cut');
  assert.throws(() => warpProgress('fast'), TypeError);
  assert.throws(() => warpProgress(0.5, null), TypeError);
  assert.throws(() => warpProgress(0.5, { from: 'nowhere' }), TypeError);
});

test('warpOffset returns a deterministic offset from velocity, angle, ratio and progress', () => {
  const start = warpOffset();
  assert.equal(start.x, 0);
  assert.equal(start.y, 0);
  assert.equal(start.amount, 0);
  assert.equal(start.max, 0.04);
  assert.equal(start.static, false);
  assert.equal(start.tier, 'high');
  const mid = warpOffset({ progress: 0.5 });
  assert.equal(mid.amount, 0.02);
  assert.equal(mid.x, 0.032);
  assert.equal(mid.y, 0);
  const turned = warpOffset({ progress: 0.5, velocity: 2400, angle: Math.PI });
  assert.equal(turned.amount, 0.04);
  assert.equal(turned.x, -0.064);
  assert.equal(turned.y, 0);
  const quarter = warpOffset({ progress: 0.5, velocity: 2400, angle: Math.PI / 2 });
  assert.equal(quarter.amount, 0.04);
  assert.equal(quarter.x, 0);
  assert.equal(quarter.y, 0.04);
  const wide = warpOffset({ progress: 0.5, velocity: 2400, ratio: 99 });
  assert.equal(wide.ratio, 2.5);
  assert.equal(wide.x, 0.1);
  const stopped = warpOffset({ progress: 0.5, velocity: 0 });
  assert.equal(stopped.amount, 0);
  assert.equal(stopped.x, 0);
  const still = warpOffset({ progress: 0.5, reducedMotion: true });
  assert.equal(still.amount, 0);
  assert.equal(still.static, true);
  assert.equal(warpOffset({ progress: 0.5 }).x, warpOffset({ progress: 0.5 }).x);
  assert.throws(() => warpOffset('fast'), TypeError);
  assert.throws(() => warpOffset({ progress: 0.5, angle: 'left' }), TypeError);
  assert.throws(() => warpOffset({ progress: 0.5, ratio: 'wide' }), TypeError);
});

test('warpTransition returns cross-fade weights, texture slots, distortion and tier passes', () => {
  assert.deepEqual(warpTransition(), {
    from: 'signal',
    to: 'drift',
    progress: 0,
    eased: 0,
    mode: 'warp',
    fromWeight: 1,
    toWeight: 0,
    textures: { from: 'tMap1', to: 'tMap2' },
    offset: { x: 0, y: 0 },
    angle: 0,
    ratio: 1.6,
    distortion: 0,
    passes: 2,
    resolution: 1,
    static: false,
    tier: 'high',
  });
  const mid = warpTransition({ progress: 0.5 });
  assert.equal(mid.eased, 0.5);
  assert.equal(mid.fromWeight, 0.5);
  assert.equal(mid.toWeight, 0.5);
  assert.deepEqual(mid.offset, { x: 0.032, y: 0 });
  assert.equal(mid.distortion, 0.02);
  const low = warpTransition({ progress: 0.5, tier: 'low' });
  assert.equal(low.passes, 1);
  assert.equal(low.resolution, 0.75);
  assert.equal(low.distortion, 0.02);
  const still = warpTransition({ progress: 0.5, reducedMotion: true });
  assert.equal(still.mode, 'cut');
  assert.equal(still.eased, 1);
  assert.equal(still.fromWeight, 0);
  assert.equal(still.toWeight, 1);
  assert.deepEqual(still.offset, { x: 0, y: 0 });
  assert.equal(still.distortion, 0);
  assert.equal(still.passes, 1);
  assert.equal(still.static, true);
  const dissolve = warpTransition({ progress: 0.5, velocity: 0 });
  assert.equal(dissolve.mode, 'dissolve');
  assert.equal(dissolve.distortion, 0);
  assert.equal(dissolve.toWeight, 0.5);
  assert.throws(() => warpTransition(null), TypeError);
  assert.throws(() => warpTransition({ progress: 'half' }), TypeError);
});

test('createWarp exposes the snapshot and switches transition, progress and velocity', () => {
  const warp = createWarp();
  const start = warp.snapshot();
  assert.equal(start.from, 'signal');
  assert.equal(start.to, 'drift');
  assert.equal(start.progress, 0);
  assert.deepEqual(start.state, warpProgress(0, warpSettings()));
  assert.deepEqual(start.offset, warpOffset(warpSettings()));
  assert.deepEqual(start.transition, warpTransition(warpSettings()));
  assert.equal(start.elapsedMs, 0);
  assert.equal(start.tier.quality, 'high');
  assert.equal(start.settings.from, 'signal');
  assert.equal(start.revision, 0);
  assert.equal(start.destroyed, false);

  const drift = createWarp({ from: 'drift', to: 'fracture', progress: 0.5, tier: 'medium' });
  const mid = drift.snapshot();
  assert.equal(mid.from, 'drift');
  assert.equal(mid.to, 'fracture');
  assert.equal(mid.progress, 0.5);
  assert.equal(mid.tier.quality, 'medium');
  assert.equal(mid.settings.tier, 'medium');
  assert.equal(mid.state.eased, 0.5);
  assert.equal(mid.transition.mode, 'warp');

  const moved = drift.setTransition('fracture', 'return');
  assert.equal(moved.from, 'fracture');
  assert.equal(moved.to, 'return');
  assert.equal(moved.progress, 0);
  assert.equal(moved.elapsedMs, 0);
  assert.equal(moved.revision, mid.revision + 1);
  assert.equal(drift.setProgress(0.25).progress, 0.25);
  assert.equal(drift.setProgress(0.25).elapsedMs, 130);
  assert.equal(drift.setProgress(9).progress, 1);
  assert.equal(drift.setProgress(-3).progress, 0);
  const quick = drift.setVelocity(9999, 9);
  assert.equal(quick.settings.velocity, 1600);
  assert.equal(quick.settings.angle, Math.PI);
  assert.equal(quick.transition.mode, 'warp');
  assert.equal(drift.setVelocity(0).transition.mode, 'dissolve');
  assert.throws(() => drift.setTransition('drift', 'nowhere'), TypeError);
  assert.throws(() => drift.setTransition('nowhere', 'drift'), TypeError);
  assert.throws(() => drift.setProgress('half'), TypeError);
  assert.throws(() => drift.setVelocity('fast'), TypeError);
  assert.throws(() => drift.setVelocity(100, 'left'), TypeError);
});

test('createWarp ticks to the destination and snaps under reduced motion', () => {
  const warp = createWarp();
  const half = warp.tick(260);
  assert.equal(half.progress, 0.5);
  assert.equal(half.elapsedMs, 260);
  assert.equal(half.state.eased, 0.5);
  const done = warp.tick(260);
  assert.equal(done.progress, 1);
  assert.equal(done.elapsedMs, 520);
  assert.equal(done.state.eased, 1);
  assert.equal(done.transition.toWeight, 1);
  assert.equal(warp.tick(100).progress, 1);
  assert.equal(warp.tick(100).elapsedMs, 720);
  assert.equal(createWarp({ durationMs: 0 }).tick(16).progress, 1);
  assert.equal(createWarp({ durationMs: 100 }).tick(50).progress, 0.5);
  assert.equal(createWarp({ durationMs: 100, progress: 0.5 }).snapshot().elapsedMs, 50);

  const still = createWarp({ reducedMotion: true, progress: 0 });
  const cut = still.tick(16);
  assert.equal(cut.progress, 1);
  assert.equal(cut.state.mode, 'cut');
  assert.equal(cut.state.eased, 1);
  assert.equal(cut.transition.static, true);
  assert.equal(cut.transition.passes, 1);
  assert.equal(cut.elapsedMs, 16);
  assert.equal(still.setProgress(0.2).progress, 0.2);
  assert.equal(still.setProgress(0.2).state.eased, 0);
  assert.throws(() => still.tick('fast'), TypeError);
  assert.throws(() => still.tick(-5), TypeError);
});

test('createWarp switches tier and settings and clamps to the new budgets', () => {
  const warp = createWarp({ tier: 'high', progress: 0.5 });
  assert.equal(warp.snapshot().settings.velocity, 1200);
  const low = warp.setTier('low');
  assert.equal(low.tier.quality, 'low');
  assert.equal(low.settings.tier, 'low');
  assert.equal(low.settings.velocity, 800);
  assert.equal(low.settings.distortion, 0.02);
  assert.equal(low.settings.resolution, 0.75);
  assert.equal(low.transition.passes, 1);
  const capped = warp.setSettings({ velocity: 9999, distortion: 9, resolution: 9, ratio: 99 });
  assert.equal(capped.settings.velocity, 800);
  assert.equal(capped.settings.distortion, 0.02);
  assert.equal(capped.settings.resolution, 0.75);
  assert.equal(capped.settings.ratio, 2.5);
  assert.equal(capped.settings.tier, 'low');
  const moved = warp.setSettings({ from: 'drift', to: 'return', progress: 0.5 });
  assert.equal(moved.from, 'drift');
  assert.equal(moved.to, 'return');
  assert.equal(moved.progress, 0.5);
  assert.equal(moved.settings.tier, 'low');
  assert.throws(() => warp.setSettings(null), TypeError);
  assert.throws(() => warp.setSettings({ progress: 'half' }), TypeError);
  assert.throws(() => warp.setSettings({ from: 'nowhere' }), TypeError);
});

test('createWarp destroys idempotently and keeps a frozen snapshot afterwards', () => {
  const warp = createWarp({ from: 'drift', to: 'fracture', progress: 0.5 });
  warp.tick(40);
  const before = warp.snapshot();
  const destroyed = warp.destroy();
  assert.equal(destroyed.destroyed, true);
  assert.equal(destroyed.revision, before.revision + 1);
  const once = warp.destroy();
  assert.equal(once.revision, destroyed.revision);
  assert.equal(warp.setTransition('signal', 'return').from, 'drift');
  assert.equal(warp.setProgress(1).progress, before.progress);
  assert.equal(warp.setVelocity(100).revision, once.revision);
  assert.equal(warp.tick(100).revision, once.revision);
  assert.equal(warp.setTier('low').tier.quality, 'high');
  assert.equal(warp.setSettings({ progress: 1 }).progress, before.progress);
  assert.equal(warp.destroy().revision, once.revision);
  assert.throws(() => warp.tick('fast'), TypeError);
});

test('the warp helpers stay off the default import and out of three', () => {
  const names = [
    'WARP_CHAPTERS',
    'resolveWarpTier',
    'warpSettings',
    'warpProgress',
    'warpTransition',
    'warpOffset',
    'createWarp',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /warp/);
  assert.doesNotMatch(source(), /from\s+['"]three['"]/);
  assert.doesNotMatch(source(), /\b(document|window)\b/);
});
