import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ORIGAMI_GLSL,
  ORIGAMI_GLSL_SHA256,
  createOrigamiRig,
  creasePattern,
  foldPose,
  origamiSettings,
  origamiSnippet,
  paperSheen,
  resolveOrigamiTier,
} from '../src/origami/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

test('resolveOrigamiTier maps tiers to stable fold, facet and resolution budgets', () => {
  assert.deepEqual(resolveOrigamiTier(), {
    quality: 'high',
    maxFolds: 24,
    maxFacets: 64,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveOrigamiTier('medium'), {
    quality: 'medium',
    maxFolds: 16,
    maxFacets: 32,
    resolution: 512,
    enabled: true,
  });
  assert.deepEqual(resolveOrigamiTier('low'), {
    quality: 'low',
    maxFolds: 8,
    maxFacets: 16,
    resolution: 256,
    enabled: true,
  });
  assert.equal(resolveOrigamiTier({ tier: 'medium' }).maxFacets, 32);
  assert.equal(resolveOrigamiTier({ quality: 'low' }).maxFolds, 8);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveOrigamiTier(tier).quality, 'low');
    assert.equal(resolveOrigamiTier(tier).maxFolds, 8);
  }
  assert.equal(resolveOrigamiTier('unknown').quality, 'high');
  assert.notEqual(resolveOrigamiTier('high'), resolveOrigamiTier('high'));
});

test('origamiSettings validates and clamps the origami descriptors', () => {
  assert.deepEqual(origamiSettings(), {
    crease: 1,
    fold: 0.5,
    thickness: 0.25,
    sheen: 0.4,
    seed: 1,
  });
  assert.deepEqual(origamiSettings({
    crease: 1.5,
    fold: 0.8,
    thickness: 0.6,
    sheen: 0.9,
    seed: 42,
  }), {
    crease: 1.5,
    fold: 0.8,
    thickness: 0.6,
    sheen: 0.9,
    seed: 42,
  });
  assert.equal(origamiSettings({ crease: -1 }).crease, 0);
  assert.equal(origamiSettings({ crease: 99 }).crease, 2);
  assert.equal(origamiSettings({ fold: -1 }).fold, 0);
  assert.equal(origamiSettings({ fold: 99 }).fold, 1);
  assert.equal(origamiSettings({ thickness: -1 }).thickness, 0);
  assert.equal(origamiSettings({ thickness: 99 }).thickness, 1);
  assert.equal(origamiSettings({ sheen: -1 }).sheen, 0);
  assert.equal(origamiSettings({ sheen: 99 }).sheen, 1);
  assert.equal(origamiSettings({ seed: -5 }).seed, 0);
  assert.equal(origamiSettings({ seed: 3.7 }).seed, 3);
  assert.equal(origamiSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => origamiSettings(bad), TypeError);
  }
  for (const key of ['crease', 'fold', 'thickness', 'sheen', 'seed']) {
    assert.throws(() => origamiSettings({ [key]: '1' }), TypeError);
    assert.throws(() => origamiSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => origamiSettings({ [key]: Infinity }), TypeError);
  }
});

test('creasePattern seeds deterministic crease lines capped by the tier fold budget', () => {
  const pattern = creasePattern();
  assert.equal(pattern.tier, 'high');
  assert.equal(pattern.seed, 1);
  assert.equal(pattern.time, 0);
  assert.equal(pattern.requested, 12);
  assert.equal(pattern.count, 12);
  assert.equal(pattern.capped, false);
  assert.equal(pattern.maxFolds, 24);
  assert.equal(pattern.maxFacets, 64);
  assert.equal(pattern.resolution, 1024);
  assert.equal(pattern.folds.length, 12);
  assert.deepEqual(creasePattern(), pattern);

  let weightSum = 0;
  for (const [index, fold] of pattern.folds.entries()) {
    assert.equal(fold.index, index);
    assert.ok(fold.x >= -1 && fold.x <= 1);
    assert.ok(fold.y >= -1 && fold.y <= 1);
    assert.ok(fold.angle >= 0 && fold.angle <= Math.PI);
    assert.ok(fold.length >= 0.4 && fold.length <= 1.4);
    assert.ok(fold.sign === 1 || fold.sign === -1);
    assert.ok(fold.weight >= 0.2 && fold.weight <= 1);
    assert.ok(fold.phase >= 0 && fold.phase <= Math.PI * 2);
    assert.ok(fold.speed >= 0.8 && fold.speed <= 1.6);
    close(fold.speed, fold.weight + 0.6);
    weightSum += fold.weight;
  }
  close(pattern.meanWeight, weightSum / 12);

  assert.notDeepEqual(creasePattern({ seed: 2 }).folds, pattern.folds);

  const high = creasePattern({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 24);
  assert.equal(high.capped, true);
  assert.equal(high.folds.length, 24);

  const low = creasePattern({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxFolds, 8);
  assert.equal(low.count, 8);
  assert.equal(low.capped, true);

  const medium = creasePattern({ tier: 'medium', count: 12 });
  assert.equal(medium.maxFolds, 16);
  assert.equal(medium.count, 12);
  assert.equal(medium.capped, false);

  const empty = creasePattern({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanWeight, 0);
  assert.deepEqual(empty.folds, []);

  assert.equal(creasePattern({ count: 4.9 }).count, 4);
  assert.throws(() => creasePattern(null), TypeError);
  assert.throws(() => creasePattern({ count: 'x' }), TypeError);
  assert.throws(() => creasePattern({ count: -1 }), TypeError);
  assert.throws(() => creasePattern({ crease: 'x' }), TypeError);
  assert.throws(() => creasePattern({ time: 'x' }), TypeError);
});

test('foldPose swings creases into mountain and valley angles capped by the tier facet budget', () => {
  const pose = foldPose();
  const pattern = creasePattern();
  assert.equal(pose.tier, 'high');
  assert.equal(pose.seed, 1);
  assert.equal(pose.time, 0);
  assert.equal(pose.crease, 1);
  assert.equal(pose.fold, 0.5);
  assert.equal(pose.thickness, 0.25);
  assert.equal(pose.sheen, 0.4);
  assert.equal(pose.requested, 12);
  assert.equal(pose.count, 12);
  assert.equal(pose.capped, false);
  assert.equal(pose.maxFolds, 24);
  assert.equal(pose.maxFacets, 64);
  assert.equal(pose.resolution, 1024);
  assert.equal(pose.facets.length, 24);
  assert.deepEqual(foldPose(), pose);

  let angleSum = 0;
  let peak = 0;
  let opened = 0;
  for (const [index, fold] of pattern.folds.entries()) {
    const swing = 0.55 + 0.45 * Math.sin(fold.phase);
    const raw = fold.sign * 0.575 * 1 * swing * fold.weight;
    const expected = clamp(raw, -Math.PI / 2, Math.PI / 2);
    const magnitude = Math.abs(expected);
    const lift = clamp(0.25 * (0.4 + 0.6 * magnitude / (Math.PI / 2)), 0, 1);
    angleSum += magnitude;
    peak = Math.max(peak, magnitude);
    if (magnitude > 0.45) opened += 1;
    const left = pose.facets[index * 2];
    const right = pose.facets[index * 2 + 1];
    assert.equal(left.fold, index);
    assert.equal(left.side, 0);
    assert.equal(right.fold, index);
    assert.equal(right.side, 1);
    assert.equal(left.sign, fold.sign);
    assert.equal(right.sign, fold.sign);
    assert.ok(Math.abs(left.angle) <= Math.PI / 2);
    assert.ok(Math.abs(right.angle) <= Math.PI / 2);
    close(left.angle, expected);
    close(right.angle, expected);
    close(left.lift, lift);
    close(right.lift, lift);
  }
  close(pose.meanFold, angleSum / 12);
  close(pose.peakFold, peak);
  assert.equal(pose.opened, opened);

  const low = foldPose({ tier: 'low', count: 100 });
  assert.equal(low.tier, 'low');
  assert.equal(low.requested, 100);
  assert.equal(low.count, 8);
  assert.equal(low.capped, true);
  assert.equal(low.facets.length, 16);
  assert.ok(low.facets.length <= low.maxFacets);

  const medium = foldPose({ tier: 'medium', count: 100 });
  assert.equal(medium.count, 16);
  assert.equal(medium.facets.length, 32);

  assert.ok(foldPose({ fold: 1 }).peakFold >= pose.peakFold);
  assert.ok(foldPose({ fold: 0 }).peakFold <= pose.peakFold);
  assert.ok(foldPose({ crease: 2 }).peakFold >= pose.peakFold);
  assert.ok(foldPose({ thickness: 0 }).facets.every((facet) => facet.lift === 0));
  assert.ok(foldPose({ thickness: 1 }).facets.some((facet) => facet.lift > 0.4));
  assert.notDeepEqual(foldPose({ time: 1 }).facets, pose.facets);

  const empty = foldPose({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanFold, 0);
  assert.equal(empty.peakFold, 0);
  assert.equal(empty.opened, 0);
  assert.deepEqual(empty.facets, []);

  assert.throws(() => foldPose(null), TypeError);
  assert.throws(() => foldPose({ count: 'x' }), TypeError);
  assert.throws(() => foldPose({ count: -1 }), TypeError);
  assert.throws(() => foldPose({ fold: 'x' }), TypeError);
  assert.throws(() => foldPose({ time: 'x' }), TypeError);
});

test('paperSheen interpolates shadow, washi, fold and gloss stops', () => {
  const shadow = paperSheen(0);
  assert.deepEqual(shadow, {
    value: 0,
    r: 0.12,
    g: 0.1,
    b: 0.09,
    a: 0.85,
    color: [0.12, 0.1, 0.09],
    stage: 'shadow',
    stop: 0,
    next: 0.4,
  });

  const mid = paperSheen(0.2);
  close(mid.r, 0.49);
  close(mid.g, 0.45);
  close(mid.b, 0.385);
  close(mid.a, 0.9);
  assert.equal(mid.stage, 'washi');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const washi = paperSheen(0.4);
  assert.equal(washi.r, 0.86);
  assert.equal(washi.g, 0.8);
  assert.equal(washi.b, 0.68);
  assert.equal(washi.a, 0.95);
  assert.equal(washi.stage, 'washi');
  assert.equal(washi.stop, 0);

  const fold = paperSheen(0.75);
  assert.equal(fold.r, 0.95);
  assert.equal(fold.g, 0.9);
  close(fold.b, 0.78);
  assert.equal(fold.a, 1);
  assert.equal(fold.stage, 'fold');
  assert.equal(fold.stop, 1);

  const gloss = paperSheen(1);
  assert.equal(gloss.r, 1);
  assert.equal(gloss.g, 0.98);
  assert.equal(gloss.b, 0.93);
  assert.equal(gloss.a, 1);
  assert.equal(gloss.stage, 'gloss');
  assert.equal(gloss.stop, 2);

  assert.equal(paperSheen(-2).value, 0);
  assert.equal(paperSheen(2).value, 1);
  assert.equal(paperSheen(-2).stage, 'shadow');
  assert.equal(paperSheen(2).stage, 'gloss');
  assert.throws(() => paperSheen('x'), TypeError);
  assert.throws(() => paperSheen(Number.NaN), TypeError);
});

test('createOrigamiRig advances the crease pattern and fold pose', () => {
  const rig = createOrigamiRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxFolds, 24);
  assert.equal(rig.maxFacets, 64);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const pose = foldPose();
  assert.equal(initial.folds, 12);
  assert.equal(initial.facets, 24);
  assert.equal(initial.crease, 1);
  assert.equal(initial.fold, 0.5);
  assert.equal(initial.thickness, 0.25);
  assert.equal(initial.sheen, 0.4);
  assert.equal(initial.seed, 1);
  close(initial.meanFold, pose.meanFold);
  close(initial.peakFold, pose.peakFold);
  assert.equal(initial.opened, pose.opened);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  const movedPose = foldPose({ time: 0.05 });
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanFold, movedPose.meanFold);
  close(moved.peakFold, movedPose.peakFold);
  assert.equal(moved.opened, movedPose.opened);
  assert.equal(moved.folds, 12);
  assert.equal(moved.facets, 24);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createOrigamiRig({ tier: 'low' });
  assert.equal(low.snapshot().folds, 8);
  assert.equal(low.snapshot().facets, 16);

  assert.throws(() => createOrigamiRig(null), TypeError);
  assert.equal(createOrigamiRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createOrigamiRig({ settings: 'x' }), TypeError);
  assert.throws(() => createOrigamiRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createOrigamiRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { fold: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createOrigamiRig holds a static folded form under reduced motion and while hidden', () => {
  const still = createOrigamiRig({ tier: 'low', reducedMotion: true });
  const form = still.snapshot();
  assert.equal(form.reducedMotion, true);
  assert.equal(form.frozen, true);
  assert.equal(form.time, 0);
  assert.equal(form.updates, 0);

  const frozen = still.update(0.05, {});
  assert.deepEqual(frozen, form);
  assert.equal(still.frozen, true);
  assert.equal(still.time, 0);

  const awake = still.update(0.05, { reducedMotion: false });
  assert.equal(awake.reducedMotion, false);
  assert.equal(awake.frozen, false);
  assert.equal(awake.updates, 1);
  close(awake.time, 0.05);

  const hidden = createOrigamiRig({ tier: 'low', visible: false });
  const before = hidden.snapshot();
  const paused = hidden.update(0.05, {});
  assert.deepEqual(paused, before);
  assert.equal(paused.visible, false);
  assert.equal(paused.frozen, true);
  assert.equal(paused.updates, 0);

  const resumed = hidden.update(0.05, { visible: true });
  assert.equal(resumed.visible, true);
  assert.equal(resumed.frozen, false);
  assert.equal(resumed.updates, 1);
  close(resumed.time, 0.05);
});

test('createOrigamiRig switches tier and settings, resets and caps poses', () => {
  const rig = createOrigamiRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxFolds: 8,
    maxFacets: 16,
    resolution: 256,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxFolds, 8);
  assert.equal(rig.maxFacets, 16);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.snapshot().folds, 8);
  assert.equal(rig.snapshot().facets, 16);

  const settings = rig.setSettings({
    seed: 7,
    crease: 2,
    fold: 1,
    thickness: 0.5,
    sheen: 0.8,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.crease, 2);
  assert.equal(rig.fold, 1);
  assert.equal(rig.thickness, 0.5);
  assert.equal(rig.sheen, 0.8);

  const pattern = rig.pattern();
  assert.equal(pattern.tier, 'low');
  assert.equal(pattern.seed, 7);
  assert.equal(pattern.requested, 8);
  assert.equal(pattern.count, 8);
  assert.equal(pattern.capped, false);
  assert.equal(pattern.maxFolds, 8);
  assert.equal(pattern.maxFacets, 16);
  assert.equal(pattern.resolution, 256);

  const pose = rig.pose();
  assert.equal(pose.tier, 'low');
  assert.equal(pose.seed, 7);
  assert.equal(pose.crease, 2);
  assert.equal(pose.fold, 1);
  assert.equal(pose.thickness, 0.5);
  assert.equal(pose.sheen, 0.8);
  assert.equal(pose.requested, 8);
  assert.equal(pose.count, 8);
  assert.equal(pose.capped, false);
  assert.equal(pose.facets.length, 16);

  const many = rig.pose({ count: 70 });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 8);
  assert.equal(many.capped, true);
  assert.equal(many.facets.length, 16);

  const timed = rig.pose({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  close(timed.meanFold, foldPose({
    tier: 'low',
    count: 8,
    time: 1.5,
    seed: 7,
    crease: 2,
    fold: 1,
    thickness: 0.5,
    sheen: 0.8,
  }).meanFold);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.folds, 8);
  assert.equal(reset.facets, 16);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, fold: 0.25 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxFolds, 16);
  assert.equal(rig.maxFacets, 32);
  assert.equal(rig.seed, 9);
  assert.equal(rig.fold, 0.25);
  assert.equal(rig.snapshot().folds, 12);
  assert.equal(rig.snapshot().facets, 24);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.pattern().tier, 'low');
  assert.throws(() => rig.pose(null), TypeError);
  assert.throws(() => rig.pose({ count: 'x' }), TypeError);
  assert.throws(() => rig.pose({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('origamiSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = origamiSnippet();
  assert.equal(snippet.name, 'origami');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxFolds, 24);
  assert.equal(snippet.maxFacets, 64);
  assert.equal(snippet.resolution, 1024);
  assert.equal(snippet.crease, 1);
  assert.equal(snippet.fold, 0.5);
  assert.equal(snippet.thickness, 0.25);
  assert.equal(snippet.sheen, 0.4);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, ORIGAMI_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    ORIGAMI_MAX_FOLDS: 24,
    ORIGAMI_MAX_FACETS: 64,
    ORIGAMI_RESOLUTION: 1024,
    ORIGAMI_CREASE: 1,
    ORIGAMI_FOLD: 0.5,
    ORIGAMI_THICKNESS: 0.25,
    ORIGAMI_SHEEN: 0.4,
    ORIGAMI_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uCrease, { value: 1 });
  assert.deepEqual(snippet.uniforms.uFold, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uThickness, { value: 0.25 });
  assert.deepEqual(snippet.uniforms.uSheen, { value: 0.4 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, ORIGAMI_GLSL);

  const positioned = origamiSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.ORIGAMI_MAX_FOLDS, 8);
  assert.equal(positioned.defines.ORIGAMI_MAX_FACETS, 16);
  assert.equal(positioned.defines.ORIGAMI_RESOLUTION, 256);
  assert.equal(positioned.defines.ORIGAMI_SEED, 42);

  const updated = origamiSnippet();
  updated.update(0.05, {
    seed: 2.9,
    crease: 99,
    fold: 99,
    thickness: -99,
    sheen: 99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uCrease.value, 2);
  assert.equal(updated.uniforms.uFold.value, 1);
  assert.equal(updated.uniforms.uThickness.value, 0);
  assert.equal(updated.uniforms.uSheen.value, 1);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => origamiSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => origamiSnippet({ time: 'x' }), TypeError);
  assert.throws(() => origamiSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => origamiSnippet({ crease: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { crease: 'x' }), TypeError);
});

test('the origami snippet is MIT-marked and hash-pinned', () => {
  assert.equal(ORIGAMI_GLSL_SHA256, hashOf(ORIGAMI_GLSL));
  assert.match(ORIGAMI_GLSL, /^\/\/ Proscenium origami helper - MIT License/);
  assert.match(ORIGAMI_GLSL, /ORIGAMI_MAX_FOLDS/);
  assert.match(ORIGAMI_GLSL, /ORIGAMI_MAX_FACETS/);
  assert.match(ORIGAMI_GLSL, /ORIGAMI_RESOLUTION/);
  assert.match(ORIGAMI_GLSL, /uSeed/);
  assert.match(ORIGAMI_GLSL, /uCrease/);
  assert.match(ORIGAMI_GLSL, /uFold/);
  assert.match(ORIGAMI_GLSL, /uSheen/);
  assert.match(ORIGAMI_GLSL, /uReducedMotion/);
});

test('the origami module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/origami/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveOrigamiTier/);
  assert.match(source, /export function origamiSettings/);
  assert.match(source, /export function creasePattern/);
  assert.match(source, /export function foldPose/);
  assert.match(source, /export function paperSheen/);
  assert.match(source, /export function createOrigamiRig/);
  assert.match(source, /export function origamiSnippet/);
  assert.match(source, /export const ORIGAMI_GLSL_SHA256/);
});
