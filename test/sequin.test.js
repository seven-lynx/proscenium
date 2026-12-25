import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  SEQUIN_GLSL,
  SEQUIN_GLSL_SHA256,
  createSequinRig,
  glintField,
  pailletteGrid,
  resolveSequinTier,
  sequinRamp,
  sequinSettings,
  sequinSnippet,
} from '../src/sequin/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveSequinTier maps tiers to stable sequin, glint and resolution budgets', () => {
  assert.deepEqual(resolveSequinTier(), {
    quality: 'high',
    maxSequins: 128,
    maxGlints: 192,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveSequinTier('medium'), {
    quality: 'medium',
    maxSequins: 80,
    maxGlints: 120,
    resolution: 512,
    enabled: true,
  });
  assert.deepEqual(resolveSequinTier('low'), {
    quality: 'low',
    maxSequins: 48,
    maxGlints: 72,
    resolution: 256,
    enabled: true,
  });
  assert.equal(resolveSequinTier({ tier: 'medium' }).maxGlints, 120);
  assert.equal(resolveSequinTier({ quality: 'low' }).maxSequins, 48);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveSequinTier(tier).quality, 'low');
    assert.equal(resolveSequinTier(tier).maxGlints, 72);
  }
  assert.equal(resolveSequinTier('unknown').quality, 'high');
  assert.notEqual(resolveSequinTier('high'), resolveSequinTier('high'));
});

test('sequinSettings validates and clamps the sequin descriptors', () => {
  assert.deepEqual(sequinSettings(), {
    pitch: 0.5,
    tilt: 0.55,
    glint: 0.6,
    flip: 0.5,
    seed: 1,
  });
  assert.deepEqual(sequinSettings({
    pitch: 0.8,
    tilt: 0.7,
    glint: 0.6,
    flip: 0.9,
    seed: 42,
  }), {
    pitch: 0.8,
    tilt: 0.7,
    glint: 0.6,
    flip: 0.9,
    seed: 42,
  });
  assert.equal(sequinSettings({ pitch: -1 }).pitch, 0);
  assert.equal(sequinSettings({ pitch: 99 }).pitch, 1);
  assert.equal(sequinSettings({ tilt: -1 }).tilt, 0);
  assert.equal(sequinSettings({ tilt: 99 }).tilt, 1);
  assert.equal(sequinSettings({ glint: -1 }).glint, 0);
  assert.equal(sequinSettings({ glint: 99 }).glint, 1);
  assert.equal(sequinSettings({ flip: -1 }).flip, 0);
  assert.equal(sequinSettings({ flip: 99 }).flip, 1);
  assert.equal(sequinSettings({ seed: -5 }).seed, 0);
  assert.equal(sequinSettings({ seed: 3.7 }).seed, 3);
  assert.equal(sequinSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => sequinSettings(bad), TypeError);
  }
  for (const key of ['pitch', 'tilt', 'glint', 'flip', 'seed']) {
    assert.throws(() => sequinSettings({ [key]: '1' }), TypeError);
    assert.throws(() => sequinSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => sequinSettings({ [key]: Infinity }), TypeError);
  }
});

test('pailletteGrid seeds a deterministic stitched grid capped by the tier sequin budget', () => {
  const grid = pailletteGrid();
  assert.equal(grid.tier, 'high');
  assert.equal(grid.seed, 1);
  assert.equal(grid.time, 0);
  assert.equal(grid.requested, 64);
  assert.equal(grid.count, 64);
  assert.equal(grid.capped, false);
  assert.equal(grid.maxSequins, 128);
  assert.equal(grid.maxGlints, 192);
  assert.equal(grid.resolution, 1024);
  assert.equal(grid.pitch, 0.5);
  assert.equal(grid.tilt, 0.55);
  assert.equal(grid.glint, 0.6);
  assert.equal(grid.flip, 0.5);
  assert.equal(grid.columns, 8);
  assert.equal(grid.rows, 8);
  close(grid.spacing, 0.725);
  assert.equal(grid.paillettes.length, 64);
  assert.deepEqual(pailletteGrid(), grid);

  let radiusSum = 0;
  let tiltSum = 0;
  let glintSum = 0;
  let flipSum = 0;
  for (const [index, paillette] of grid.paillettes.entries()) {
    assert.equal(paillette.index, index);
    assert.equal(paillette.col, index % 8);
    assert.equal(paillette.row, Math.floor(index / 8));
    assert.ok(paillette.x > -3.2 && paillette.x < 3.2);
    assert.ok(paillette.y > -3.2 && paillette.y < 3.2);
    assert.ok(paillette.radius >= 0.12 && paillette.radius <= 0.34);
    assert.ok(paillette.tilt >= -1 && paillette.tilt <= 1);
    assert.ok(paillette.glint >= 0 && paillette.glint <= 1);
    assert.ok(paillette.flip >= 0 && paillette.flip <= 1);
    assert.ok(paillette.phase >= 0 && paillette.phase < Math.PI * 2);
    assert.ok(paillette.angle >= 0 && paillette.angle < Math.PI * 2);
    assert.ok(Math.abs(paillette.spin) >= 0.3425 && Math.abs(paillette.spin) <= 0.685);
    assert.equal(paillette.spin >= 0, index % 2 === 0);
    radiusSum += paillette.radius;
    tiltSum += paillette.tilt;
    glintSum += paillette.glint;
    flipSum += paillette.flip;
  }
  close(grid.meanRadius, radiusSum / 64);
  close(grid.meanTilt, tiltSum / 64);
  close(grid.meanGlint, glintSum / 64);
  close(grid.meanFlip, flipSum / 64);

  assert.notDeepEqual(pailletteGrid({ seed: 2 }).paillettes, grid.paillettes);
  assert.notDeepEqual(pailletteGrid({ time: 1 }).paillettes, grid.paillettes);

  const high = pailletteGrid({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 128);
  assert.equal(high.capped, true);
  assert.equal(high.paillettes.length, 128);
  assert.equal(high.columns, 12);
  assert.equal(high.rows, 11);

  const low = pailletteGrid({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxSequins, 48);
  assert.equal(low.maxGlints, 72);
  assert.equal(low.count, 48);
  assert.equal(low.capped, true);
  assert.equal(low.paillettes.length, 48);
  assert.equal(low.columns, 7);
  assert.equal(low.rows, 7);

  const lowDefault = pailletteGrid({ tier: 'low' });
  assert.equal(lowDefault.requested, 48);
  assert.equal(lowDefault.count, 48);
  assert.equal(lowDefault.capped, false);

  const medium = pailletteGrid({ tier: 'medium', count: 100 });
  assert.equal(medium.maxSequins, 80);
  assert.equal(medium.count, 80);
  assert.equal(medium.capped, true);

  const single = pailletteGrid({ count: 1 });
  assert.equal(single.count, 1);
  assert.equal(single.columns, 1);
  assert.equal(single.rows, 1);
  assert.equal(single.paillettes[0].x, single.paillettes[0].x);
  assert.equal(single.paillettes[0].col, 0);

  const empty = pailletteGrid({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.columns, 0);
  assert.equal(empty.rows, 0);
  assert.equal(empty.meanRadius, 0);
  assert.equal(empty.meanTilt, 0);
  assert.equal(empty.meanGlint, 0);
  assert.equal(empty.meanFlip, 0);
  assert.deepEqual(empty.paillettes, []);

  assert.equal(pailletteGrid({ count: 4.9 }).count, 4);
  assert.ok(pailletteGrid({ pitch: 1 }).spacing > grid.spacing);
  assert.ok(pailletteGrid({ pitch: 1 }).meanRadius >= grid.meanRadius);
  assert.ok(pailletteGrid({ tilt: 1 }).meanGlint >= 0);
  assert.ok(pailletteGrid({ glint: 1 }).meanGlint >= grid.meanGlint);
  assert.ok(pailletteGrid({ flip: 1 }).meanFlip >= grid.meanFlip);
  assert.throws(() => pailletteGrid(null), TypeError);
  assert.throws(() => pailletteGrid({ count: 'x' }), TypeError);
  assert.throws(() => pailletteGrid({ count: -1 }), TypeError);
  assert.throws(() => pailletteGrid({ pitch: 'x' }), TypeError);
  assert.throws(() => pailletteGrid({ time: 'x' }), TypeError);
});

test('glintField spreads tilt glints capped by the tier glint budget', () => {
  const glints = glintField();
  const grid = pailletteGrid();
  assert.equal(glints.tier, 'high');
  assert.equal(glints.seed, 1);
  assert.equal(glints.time, 0);
  assert.equal(glints.pitch, 0.5);
  assert.equal(glints.tilt, 0.55);
  assert.equal(glints.glint, 0.6);
  assert.equal(glints.flip, 0.5);
  assert.equal(glints.requested, 64);
  assert.equal(glints.count, 64);
  assert.equal(glints.capped, false);
  assert.equal(glints.maxSequins, 128);
  assert.equal(glints.maxGlints, 192);
  assert.equal(glints.resolution, 1024);
  assert.equal(glints.glints.length, 128);
  assert.deepEqual(glintField(), glints);
  assert.equal(glints.columns, grid.columns);
  assert.equal(glints.rows, grid.rows);
  close(glints.spacing, grid.spacing);
  close(glints.meanRadius, grid.meanRadius);
  close(glints.meanTilt, grid.meanTilt);
  close(glints.meanGlint, grid.meanGlint);
  close(glints.meanFlip, grid.meanFlip);

  let intensitySum = 0;
  let flipSum = 0;
  let tiltSum = 0;
  for (const [index, glint] of glints.glints.entries()) {
    assert.equal(glint.index, index);
    assert.equal(glint.sequin, Math.floor(index / 2));
    assert.equal(glint.slot, index % 2);
    assert.ok(Number.isFinite(glint.x));
    assert.ok(Number.isFinite(glint.y));
    assert.ok(glint.angle >= 0 && glint.angle < Math.PI * 2);
    assert.ok(glint.intensity >= 0 && glint.intensity <= 1);
    assert.ok(glint.flip >= 0 && glint.flip <= 1);
    intensitySum += glint.intensity;
    flipSum += glint.flip;
    tiltSum += grid.paillettes[glint.sequin].tilt;
  }
  close(glints.meanIntensity, intensitySum / 128);
  close(glints.meanGlintFlip, flipSum / 128);
  close(glints.meanGlintTilt, tiltSum / 128);

  const highFull = glintField({ count: 128 });
  assert.equal(highFull.count, 128);
  assert.equal(highFull.capped, false);
  assert.equal(highFull.glints.length, 192);
  assert.equal(highFull.maxGlints, 192);

  const low = glintField({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.requested, 500);
  assert.equal(low.count, 48);
  assert.equal(low.capped, true);
  assert.equal(low.maxSequins, 48);
  assert.equal(low.maxGlints, 72);
  assert.equal(low.glints.length, 72);
  assert.ok(low.glints.length <= low.maxGlints);

  const medium = glintField({ tier: 'medium', count: 100 });
  assert.equal(medium.count, 80);
  assert.equal(medium.maxGlints, 120);
  assert.equal(medium.glints.length, 120);

  assert.ok(glintField({ glint: 1 }).meanIntensity >= glints.meanIntensity);
  assert.ok(glintField({ glint: 0 }).meanIntensity <= glints.meanIntensity);
  assert.notDeepEqual(glintField({ time: 1 }).glints, glints.glints);

  const empty = glintField({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanIntensity, 0);
  assert.equal(empty.meanGlintFlip, 0);
  assert.equal(empty.meanGlintTilt, 0);
  assert.deepEqual(empty.glints, []);

  assert.throws(() => glintField(null), TypeError);
  assert.throws(() => glintField({ count: 'x' }), TypeError);
  assert.throws(() => glintField({ count: -1 }), TypeError);
  assert.throws(() => glintField({ glint: 'x' }), TypeError);
  assert.throws(() => glintField({ time: 'x' }), TypeError);
});

test('sequinRamp interpolates plum, rose, gold and cyan stops', () => {
  const plum = sequinRamp(0);
  assert.deepEqual(plum, {
    value: 0,
    r: 0.45,
    g: 0.1,
    b: 0.35,
    a: 1,
    color: [0.45, 0.1, 0.35],
    stage: 'plum',
    stop: 0,
    next: 0.35,
  });

  const mid = sequinRamp(0.175);
  close(mid.r, 0.675);
  close(mid.g, 0.175);
  close(mid.b, 0.415);
  close(mid.a, 0.975);
  assert.equal(mid.stage, 'rose');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const rose = sequinRamp(0.35);
  close(rose.r, 0.9);
  close(rose.g, 0.25);
  close(rose.b, 0.48);
  close(rose.a, 0.95);
  assert.equal(rose.stage, 'rose');
  assert.equal(rose.stop, 0);

  const goldMid = sequinRamp(0.525);
  close(goldMid.r, 0.94);
  close(goldMid.g, 0.525);
  close(goldMid.b, 0.43);
  close(goldMid.a, 0.925);
  assert.equal(goldMid.stage, 'gold');
  assert.equal(goldMid.stop, 1);

  const gold = sequinRamp(0.7);
  close(gold.r, 0.98);
  close(gold.g, 0.8);
  close(gold.b, 0.38);
  close(gold.a, 0.9);
  assert.equal(gold.stage, 'gold');
  assert.equal(gold.stop, 1);

  const cyan = sequinRamp(1);
  close(cyan.r, 0.45);
  close(cyan.g, 0.88);
  close(cyan.b, 0.9);
  assert.equal(cyan.a, 0);
  assert.equal(cyan.stage, 'cyan');
  assert.equal(cyan.stop, 2);

  assert.equal(sequinRamp(-2).value, 0);
  assert.equal(sequinRamp(2).value, 1);
  assert.equal(sequinRamp(-2).stage, 'plum');
  assert.equal(sequinRamp(2).stage, 'cyan');
  assert.throws(() => sequinRamp('x'), TypeError);
  assert.throws(() => sequinRamp(Number.NaN), TypeError);
});

test('createSequinRig advances the paillette grid and tilt glints', () => {
  const rig = createSequinRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxSequins, 128);
  assert.equal(rig.maxGlints, 192);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.pitch, 0.5);
  assert.equal(rig.tilt, 0.55);
  assert.equal(rig.glint, 0.6);
  assert.equal(rig.flip, 0.5);
  assert.equal(rig.seed, 1);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const grid = pailletteGrid();
  const glints = glintField();
  assert.equal(initial.sequins, 64);
  assert.equal(initial.glints, 128);
  assert.equal(initial.columns, grid.columns);
  assert.equal(initial.rows, grid.rows);
  close(initial.meanRadius, grid.meanRadius);
  close(initial.meanTilt, grid.meanTilt);
  close(initial.meanGlint, grid.meanGlint);
  close(initial.meanFlip, grid.meanFlip);
  close(initial.meanIntensity, glints.meanIntensity);
  close(initial.meanGlintFlip, glints.meanGlintFlip);
  close(initial.meanGlintTilt, glints.meanGlintTilt);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  const movedGlints = glintField({ time: 0.05 });
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanGlint, movedGlints.meanGlint);
  close(moved.meanIntensity, movedGlints.meanIntensity);
  close(moved.meanGlintFlip, movedGlints.meanGlintFlip);
  assert.equal(moved.sequins, 64);
  assert.equal(moved.glints, 128);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createSequinRig({ tier: 'low' });
  assert.equal(low.snapshot().sequins, 48);
  assert.equal(low.snapshot().glints, 72);

  assert.throws(() => createSequinRig(null), TypeError);
  assert.equal(createSequinRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createSequinRig({ settings: 'x' }), TypeError);
  assert.throws(() => createSequinRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createSequinRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { pitch: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createSequinRig holds a static shimmer under reduced motion and while hidden', () => {
  const still = createSequinRig({ tier: 'low', reducedMotion: true });
  const field = still.snapshot();
  assert.equal(field.reducedMotion, true);
  assert.equal(field.frozen, true);
  assert.equal(field.time, 0);
  assert.equal(field.updates, 0);

  const frozen = still.update(0.05, {});
  assert.deepEqual(frozen, field);
  assert.equal(still.frozen, true);
  assert.equal(still.time, 0);

  const awake = still.update(0.05, { reducedMotion: false });
  assert.equal(awake.reducedMotion, false);
  assert.equal(awake.frozen, false);
  assert.equal(awake.updates, 1);
  close(awake.time, 0.05);

  const hidden = createSequinRig({ tier: 'low', visible: false });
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

test('createSequinRig switches tier and settings, resets and caps fields', () => {
  const rig = createSequinRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxSequins: 48,
    maxGlints: 72,
    resolution: 256,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxSequins, 48);
  assert.equal(rig.maxGlints, 72);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.snapshot().sequins, 48);
  assert.equal(rig.snapshot().glints, 72);

  const settings = rig.setSettings({
    seed: 7,
    pitch: 1,
    tilt: 1,
    glint: 1,
    flip: 0.8,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.pitch, 1);
  assert.equal(rig.tilt, 1);
  assert.equal(rig.glint, 1);
  assert.equal(rig.flip, 0.8);

  const grid = rig.paillettes();
  assert.equal(grid.tier, 'low');
  assert.equal(grid.seed, 7);
  assert.equal(grid.requested, 48);
  assert.equal(grid.count, 48);
  assert.equal(grid.capped, false);
  assert.equal(grid.maxSequins, 48);
  assert.equal(grid.maxGlints, 72);
  assert.equal(grid.resolution, 256);

  const glints = rig.glintField();
  assert.equal(glints.tier, 'low');
  assert.equal(glints.seed, 7);
  assert.equal(glints.pitch, 1);
  assert.equal(glints.tilt, 1);
  assert.equal(glints.glint, 1);
  assert.equal(glints.flip, 0.8);
  assert.equal(glints.requested, 48);
  assert.equal(glints.count, 48);
  assert.equal(glints.capped, false);
  assert.equal(glints.glints.length, 72);

  const many = rig.glintField({ count: 200 });
  assert.equal(many.requested, 200);
  assert.equal(many.count, 48);
  assert.equal(many.capped, true);
  assert.equal(many.glints.length, 72);

  const timed = rig.glintField({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  close(timed.meanIntensity, glintField({
    tier: 'low',
    count: 48,
    time: 1.5,
    seed: 7,
    pitch: 1,
    tilt: 1,
    glint: 1,
    flip: 0.8,
  }).meanIntensity);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.sequins, 48);
  assert.equal(reset.glints, 72);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, flip: 0.25 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxSequins, 80);
  assert.equal(rig.maxGlints, 120);
  assert.equal(rig.seed, 9);
  assert.equal(rig.flip, 0.25);
  assert.equal(rig.snapshot().sequins, 64);
  assert.equal(rig.snapshot().glints, 120);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.paillettes().tier, 'low');
  assert.throws(() => rig.glintField(null), TypeError);
  assert.throws(() => rig.glintField({ count: 'x' }), TypeError);
  assert.throws(() => rig.glintField({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('sequinSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = sequinSnippet();
  assert.equal(snippet.name, 'sequin');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxSequins, 128);
  assert.equal(snippet.maxGlints, 192);
  assert.equal(snippet.resolution, 1024);
  assert.equal(snippet.pitch, 0.5);
  assert.equal(snippet.tilt, 0.55);
  assert.equal(snippet.glint, 0.6);
  assert.equal(snippet.flip, 0.5);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, SEQUIN_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    SEQUIN_MAX_SEQUINS: 128,
    SEQUIN_MAX_GLINTS: 192,
    SEQUIN_RESOLUTION: 1024,
    SEQUIN_PITCH: 0.5,
    SEQUIN_TILT: 0.55,
    SEQUIN_GLINT: 0.6,
    SEQUIN_FLIP: 0.5,
    SEQUIN_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uPitch, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uTilt, { value: 0.55 });
  assert.deepEqual(snippet.uniforms.uGlint, { value: 0.6 });
  assert.deepEqual(snippet.uniforms.uFlip, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, SEQUIN_GLSL);

  const positioned = sequinSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.SEQUIN_MAX_SEQUINS, 48);
  assert.equal(positioned.defines.SEQUIN_MAX_GLINTS, 72);
  assert.equal(positioned.defines.SEQUIN_RESOLUTION, 256);
  assert.equal(positioned.defines.SEQUIN_SEED, 42);

  const updated = sequinSnippet();
  updated.update(0.05, {
    seed: 2.9,
    pitch: 99,
    tilt: 99,
    glint: 99,
    flip: -99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uPitch.value, 1);
  assert.equal(updated.uniforms.uTilt.value, 1);
  assert.equal(updated.uniforms.uGlint.value, 1);
  assert.equal(updated.uniforms.uFlip.value, 0);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => sequinSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => sequinSnippet({ time: 'x' }), TypeError);
  assert.throws(() => sequinSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => sequinSnippet({ pitch: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { pitch: 'x' }), TypeError);
});

test('the sequin snippet is MIT-marked and hash-pinned', () => {
  assert.equal(SEQUIN_GLSL_SHA256, hashOf(SEQUIN_GLSL));
  assert.match(SEQUIN_GLSL, /^\/\/ Proscenium sequin helper - MIT License/);
  assert.match(SEQUIN_GLSL, /SEQUIN_MAX_SEQUINS/);
  assert.match(SEQUIN_GLSL, /SEQUIN_MAX_GLINTS/);
  assert.match(SEQUIN_GLSL, /SEQUIN_RESOLUTION/);
  assert.match(SEQUIN_GLSL, /uSeed/);
  assert.match(SEQUIN_GLSL, /uPitch/);
  assert.match(SEQUIN_GLSL, /uTilt/);
  assert.match(SEQUIN_GLSL, /uGlint/);
  assert.match(SEQUIN_GLSL, /uFlip/);
  assert.match(SEQUIN_GLSL, /uReducedMotion/);
});

test('the sequin module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/sequin/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveSequinTier/);
  assert.match(source, /export function sequinSettings/);
  assert.match(source, /export function pailletteGrid/);
  assert.match(source, /export function glintField/);
  assert.match(source, /export function sequinRamp/);
  assert.match(source, /export function createSequinRig/);
  assert.match(source, /export function sequinSnippet/);
  assert.match(source, /export const SEQUIN_GLSL_SHA256/);
});
