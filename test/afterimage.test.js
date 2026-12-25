import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  AFTERIMAGE_CHAPTERS,
  afterimageCore,
  afterimageEcho,
  afterimagePose,
  afterimageSettings,
  afterimageStrands,
  createAfterimage,
  resolveAfterimageTier,
} from '../src/afterimage/index.js';

const source = () => readFileSync(new URL('../src/afterimage/index.js', import.meta.url), 'utf8');
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ~ ${b}`);

test('resolveAfterimageTier maps tiers to strand, particle, resolution and echo budgets', () => {
  assert.deepEqual(AFTERIMAGE_CHAPTERS, ['signal', 'drift', 'fracture', 'return']);
  assert.ok(Object.isFrozen(AFTERIMAGE_CHAPTERS));
  assert.deepEqual(resolveAfterimageTier(), {
    quality: 'high',
    maxStrands: 24,
    maxParticles: 2048,
    maxResolution: 2,
    maxEchoMs: 900,
    enabled: true,
  });
  assert.deepEqual(resolveAfterimageTier('medium'), {
    quality: 'medium',
    maxStrands: 14,
    maxParticles: 1024,
    maxResolution: 1.5,
    maxEchoMs: 600,
    enabled: true,
  });
  assert.deepEqual(resolveAfterimageTier('low'), {
    quality: 'low',
    maxStrands: 6,
    maxParticles: 256,
    maxResolution: 1,
    maxEchoMs: 200,
    enabled: true,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveAfterimageTier(tier).quality, 'low');
    assert.equal(resolveAfterimageTier(tier).maxStrands, 6);
  }
  assert.equal(resolveAfterimageTier({ quality: 'medium' }).maxParticles, 1024);
  assert.equal(resolveAfterimageTier({ tier: 'low' }).maxResolution, 1);
  assert.equal(resolveAfterimageTier('unknown').quality, 'high');
  assert.equal(resolveAfterimageTier(null).quality, 'high');
  assert.notEqual(resolveAfterimageTier('high'), resolveAfterimageTier('high'));
});

test('afterimageSettings validates and clamps the afterimage descriptor', () => {
  assert.deepEqual(afterimageSettings(), {
    chapter: 'signal',
    progress: 0,
    strands: 12,
    particles: 256,
    resolution: 1.5,
    echoMs: 450,
    reducedMotion: false,
    reducedMotionMs: 120,
    tier: 'high',
  });
  assert.deepEqual(afterimageSettings({
    chapter: 'return',
    progress: 9,
    strands: 999,
    particles: 1e9,
    resolution: 99,
    echoMs: 5000,
    reducedMotion: true,
    reducedMotionMs: 4000,
    tier: 'medium',
  }), {
    chapter: 'return',
    progress: 1,
    strands: 14,
    particles: 1024,
    resolution: 1.5,
    echoMs: 600,
    reducedMotion: true,
    reducedMotionMs: 1000,
    tier: 'medium',
  });
  assert.equal(afterimageSettings({ progress: -4 }).progress, 0);
  assert.equal(afterimageSettings({ strands: -3 }).strands, 0);
  assert.equal(afterimageSettings({ strands: 2.9 }).strands, 2);
  assert.equal(afterimageSettings({ particles: -1 }).particles, 0);
  assert.equal(afterimageSettings({ resolution: 0 }).resolution, 0.5);
  assert.equal(afterimageSettings({ echoMs: -5 }).echoMs, 0);
  assert.equal(afterimageSettings({ echoMs: 240.6 }).echoMs, 241);
  const low = afterimageSettings({ tier: 'low', strands: 99, particles: 9999, resolution: 5, echoMs: 900 });
  assert.equal(low.tier, 'low');
  assert.equal(low.strands, 6);
  assert.equal(low.particles, 256);
  assert.equal(low.resolution, 1);
  assert.equal(low.echoMs, 200);
  assert.equal(low.reducedMotionMs, 120);
  const medium = afterimageSettings({ tier: 'medium' });
  assert.equal(medium.strands, 12);
  assert.equal(medium.particles, 256);
  assert.equal(medium.resolution, 1.5);
  assert.equal(medium.echoMs, 450);
  assert.throws(() => afterimageSettings(null), TypeError);
  assert.throws(() => afterimageSettings([]), TypeError);
  assert.throws(() => afterimageSettings('fast'), TypeError);
  assert.throws(() => afterimageSettings({ chapter: 'signal2' }), TypeError);
  assert.throws(() => afterimageSettings({ progress: 'half' }), TypeError);
  assert.throws(() => afterimageSettings({ strands: 'many' }), TypeError);
  assert.throws(() => afterimageSettings({ reducedMotion: 1 }), TypeError);
  assert.throws(() => afterimageSettings({ particles: Number.NaN }), TypeError);
});

test('afterimagePose names the signal, drift, fracture and return base poses', () => {
  assert.deepEqual(afterimagePose(), { chapter: 'signal', index: 0, morph: 0.05, spread: 0.12, echo: 0 });
  assert.deepEqual(afterimagePose('drift'), { chapter: 'drift', index: 1, morph: 0.45, spread: 0.42, echo: 0.15 });
  assert.deepEqual(afterimagePose('fracture'), { chapter: 'fracture', index: 2, morph: 0.8, spread: 0.78, echo: 0.22 });
  assert.deepEqual(afterimagePose('return'), { chapter: 'return', index: 3, morph: 0.18, spread: 0.08, echo: 0.65 });
  assert.throws(() => afterimagePose('drift2'), TypeError);
  assert.throws(() => afterimagePose(3), TypeError);
});

test('afterimageCore morphs between the threaded spindle and the luminous cloud', () => {
  assert.deepEqual(afterimageCore(), {
    chapter: 'signal',
    progress: 0,
    morph: 0,
    spindleWeight: 1,
    cloudWeight: 0,
    spread: 0.04,
    radius: 0.5,
    static: false,
    tier: 'high',
  });
  const drift = afterimageCore(0.5, { chapter: 'drift' });
  assert.equal(drift.morph, 0.45);
  assert.equal(drift.spindleWeight, 0.55);
  assert.equal(drift.cloudWeight, 0.45);
  assert.equal(drift.spread, 0.42);
  close(drift.radius, 0.725);
  close(drift.spindleWeight + drift.cloudWeight, 1);
  const signal = afterimageCore(1, { chapter: 'signal' });
  assert.equal(signal.morph, 0.17);
  assert.equal(signal.spread, 0.2);
  assert.equal(signal.radius, 0.585);
  const fracture = afterimageCore(1, { chapter: 'fracture' });
  assert.equal(fracture.morph, 0.92);
  assert.equal(fracture.spread, 0.86);
  assert.equal(fracture.radius, 0.96);
  const back = afterimageCore(0.5, { chapter: 'return' });
  assert.equal(back.morph, 0.18);
  assert.equal(back.spread, 0.08);
  assert.equal(back.radius, 0.59);
  assert.equal(afterimageCore(9, { chapter: 'fracture' }).progress, 1);
  assert.equal(afterimageCore(-3).progress, 0);
  assert.equal(afterimageCore(undefined, { chapter: 'drift', progress: 0.5 }).morph, 0.45);
  const still = afterimageCore(1, { chapter: 'signal', reducedMotion: true });
  assert.equal(still.morph, 0.05);
  assert.equal(still.spread, 0.12);
  assert.equal(still.static, true);
  assert.throws(() => afterimageCore('fast'), TypeError);
  assert.throws(() => afterimageCore(0.5, null), TypeError);
  assert.throws(() => afterimageCore(0.5, { chapter: 'nowhere' }), TypeError);
});

test('afterimageStrands returns deterministic golden-angle strand offsets clamped by the tier', () => {
  const strands = afterimageStrands();
  assert.equal(strands.length, 12);
  assert.deepEqual(strands[0], { index: 0, angle: 0, offset: 0.01, twist: 0.5, weight: 1 });
  for (const [i, row] of strands.entries()) {
    assert.equal(row.index, i);
    assert.ok(row.angle >= 0 && row.angle < Math.PI * 2);
    assert.ok(row.twist >= 0 && row.twist <= 1);
    assert.ok(row.offset >= 0.01 && row.offset <= 0.04);
    assert.ok(row.weight >= 0.5 && row.weight <= 1);
    if (i > 0) {
      assert.ok(row.offset >= strands[i - 1].offset);
      assert.ok(row.weight <= strands[i - 1].weight);
    }
  }
  assert.equal(strands.at(-1).offset, 0.04);
  assert.equal(strands.at(-1).weight, 0.5);
  close(strands.at(-1).angle, 1.2669, 1e-4);
  assert.deepEqual(afterimageStrands(), strands);
  const three = afterimageStrands({ chapter: 'drift', progress: 0.5, strands: 3 });
  assert.deepEqual(three.map((row) => row.offset), [0.105, 0.2625, 0.42]);
  assert.equal(afterimageStrands({ strands: 999, tier: 'low' }).length, 6);
  assert.equal(afterimageStrands({ strands: 999, tier: 'medium' }).length, 14);
  assert.deepEqual(afterimageStrands({ strands: 0 }), []);
  assert.deepEqual(afterimageStrands({ strands: 1 }), [
    { index: 0, angle: 0, offset: 0.01, twist: 0.5, weight: 1 },
  ]);
  const still = afterimageStrands({ chapter: 'signal', progress: 1, reducedMotion: true });
  assert.equal(still.at(-1).offset, 0.12);
  assert.equal(afterimageStrands({ chapter: 'signal', progress: 1, strands: 3 }).at(-1).offset, 0.2);
  assert.throws(() => afterimageStrands(null), TypeError);
  assert.throws(() => afterimageStrands({ strands: 'six' }), TypeError);
});

test('afterimageEcho describes the residual afterimage and its reduced-motion hold', () => {
  assert.deepEqual(afterimageEcho(), {
    chapter: 'signal',
    strength: 0,
    decayMs: 0,
    enabled: false,
    fading: false,
    static: false,
    tier: 'high',
  });
  const ret = afterimageEcho({ chapter: 'return', progress: 0.5 });
  assert.equal(ret.strength, 0.69);
  assert.equal(ret.decayMs, 311);
  assert.equal(ret.enabled, true);
  assert.equal(ret.fading, true);
  assert.equal(ret.static, false);
  const drift = afterimageEcho({ chapter: 'drift' });
  assert.equal(drift.strength, 0.15);
  assert.equal(drift.decayMs, 68);
  assert.equal(drift.enabled, true);
  const still = afterimageEcho({ chapter: 'return', progress: 1, reducedMotion: true });
  assert.equal(still.strength, 0.65);
  assert.equal(still.decayMs, 0);
  assert.equal(still.enabled, true);
  assert.equal(still.fading, false);
  assert.equal(still.static, true);
  assert.equal(afterimageEcho({ chapter: 'return', progress: 0.5, echoMs: 100 }).decayMs, 69);
  assert.throws(() => afterimageEcho('return'), TypeError);
  assert.throws(() => afterimageEcho({ chapter: 'return', echoMs: 'long' }), TypeError);
});

test('createAfterimage exposes the snapshot and switches chapter and progress', () => {
  const image = createAfterimage();
  const start = image.snapshot();
  assert.equal(start.chapter, 'signal');
  assert.equal(start.progress, 0);
  assert.deepEqual(start.core, afterimageCore(0, afterimageSettings()));
  assert.equal(start.strands.length, 12);
  assert.deepEqual(start.echo, { ...afterimageEcho(afterimageSettings()), pulse: 0, remainingMs: 0 });
  assert.equal(start.elapsedMs, 0);
  assert.equal(start.tier.quality, 'high');
  assert.equal(start.settings.chapter, 'signal');
  assert.equal(start.revision, 0);
  assert.equal(start.destroyed, false);

  const drift = createAfterimage({ chapter: 'drift', progress: 0.5, tier: 'medium' });
  const mid = drift.snapshot();
  assert.equal(mid.chapter, 'drift');
  assert.equal(mid.progress, 0.5);
  assert.equal(mid.tier.quality, 'medium');
  assert.equal(mid.settings.tier, 'medium');
  assert.equal(mid.core.morph, 0.45);
  assert.equal(mid.echo.strength, 0.19);

  const fracture = drift.setChapter('fracture');
  assert.equal(fracture.chapter, 'fracture');
  assert.equal(fracture.progress, 0.5);
  assert.equal(fracture.revision, mid.revision + 1);
  const tuned = drift.setChapter('return', { progress: 1 });
  assert.equal(tuned.chapter, 'return');
  assert.equal(tuned.progress, 1);
  assert.equal(tuned.echo.strength, 0.73);
  assert.equal(drift.setProgress(0.25).progress, 0.25);
  assert.equal(drift.setProgress(9).progress, 1);
  assert.equal(drift.setProgress(-3).progress, 0);
  assert.throws(() => drift.setChapter('nowhere'), TypeError);
  assert.throws(() => drift.setProgress('half'), TypeError);
  assert.throws(() => drift.setChapter('drift', null), TypeError);
});

test('createAfterimage pulses an echo, decays it on tick and holds static under reduced motion', () => {
  const image = createAfterimage({ chapter: 'return', progress: 0.5, settings: { echoMs: 450 } });
  const before = image.snapshot().echo;
  assert.equal(before.pulse, 0);
  assert.equal(before.remainingMs, 0);
  const pulsed = image.pulse(0.5).echo;
  assert.equal(pulsed.pulse, 0.5);
  assert.equal(pulsed.remainingMs, 225);
  assert.equal(pulsed.fading, true);
  const half = image.tick(100);
  assert.equal(half.elapsedMs, 100);
  assert.equal(half.echo.remainingMs, 125);
  assert.equal(half.echo.fading, true);
  const spent = image.tick(125);
  assert.equal(spent.elapsedMs, 225);
  assert.equal(spent.echo.pulse, 0);
  assert.equal(spent.echo.remainingMs, 0);
  const clamped = image.pulse(9);
  assert.equal(clamped.echo.pulse, 1);
  assert.equal(clamped.echo.remainingMs, 450);
  assert.equal(image.pulse(-1).echo.pulse, 0);
  assert.throws(() => image.pulse('strong'), TypeError);
  assert.throws(() => image.tick('fast'), TypeError);
  assert.throws(() => image.tick(-5), TypeError);

  const still = createAfterimage({ chapter: 'return', settings: { reducedMotion: true, echoMs: 450 } });
  const staticPulse = still.pulse(0.5);
  assert.equal(staticPulse.echo.remainingMs, 0);
  assert.equal(staticPulse.echo.fading, false);
  assert.equal(staticPulse.core.static, true);
  assert.equal(staticPulse.elapsedMs, 0);
  const held = still.tick(1000);
  assert.equal(held.echo.pulse, 0.5);
  assert.equal(held.echo.remainingMs, 0);
  assert.equal(held.elapsedMs, 1000);
});

test('createAfterimage switches tier and settings and clamps to the new budgets', () => {
  const image = createAfterimage({ tier: 'high', chapter: 'return', progress: 0.5 });
  assert.equal(image.snapshot().strands.length, 12);
  assert.equal(image.snapshot().settings.particles, 256);
  const low = image.setTier('low');
  assert.equal(low.tier.quality, 'low');
  assert.equal(low.settings.tier, 'low');
  assert.equal(low.settings.strands, 6);
  assert.equal(low.strands.length, 6);
  assert.equal(low.settings.particles, 256);
  assert.equal(low.settings.resolution, 1);
  assert.equal(low.settings.echoMs, 200);
  const capped = image.setSettings({ strands: 99, particles: 9999, resolution: 9, echoMs: 900 });
  assert.equal(capped.settings.strands, 6);
  assert.equal(capped.settings.particles, 256);
  assert.equal(capped.settings.resolution, 1);
  assert.equal(capped.settings.echoMs, 200);
  assert.equal(capped.settings.tier, 'low');
  const moved = image.setSettings({ chapter: 'drift', progress: 0.5 });
  assert.equal(moved.chapter, 'drift');
  assert.equal(moved.progress, 0.5);
  assert.equal(moved.settings.tier, 'low');
  assert.throws(() => image.setSettings(null), TypeError);
  assert.throws(() => image.setSettings({ progress: 'half' }), TypeError);
  assert.throws(() => image.setSettings({ chapter: 'nowhere' }), TypeError);
});

test('createAfterimage destroys idempotently and keeps a frozen snapshot afterwards', () => {
  const image = createAfterimage({ chapter: 'drift', progress: 0.5 });
  image.tick(40);
  const before = image.snapshot();
  const destroyed = image.destroy();
  assert.equal(destroyed.destroyed, true);
  assert.equal(destroyed.revision, before.revision + 1);
  const once = image.destroy();
  assert.equal(once.revision, destroyed.revision);
  assert.equal(image.setChapter('return').chapter, 'drift');
  assert.equal(image.setProgress(1).progress, 0.5);
  assert.equal(image.pulse(1).echo.pulse, 0);
  assert.equal(image.tick(100).revision, once.revision);
  assert.equal(image.setTier('low').tier.quality, 'high');
  assert.equal(image.setSettings({ progress: 1 }).progress, 0.5);
  assert.equal(image.destroy().revision, once.revision);
  assert.throws(() => image.tick('fast'), TypeError);
});

test('the afterimage helpers stay off the default import and out of three', () => {
  const names = [
    'AFTERIMAGE_CHAPTERS',
    'resolveAfterimageTier',
    'afterimageSettings',
    'afterimagePose',
    'afterimageCore',
    'afterimageStrands',
    'afterimageEcho',
    'createAfterimage',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /afterimage/);
  assert.doesNotMatch(source(), /from\s+['"]three['"]/);
  assert.doesNotMatch(source(), /\b(document|window)\b/);
});
