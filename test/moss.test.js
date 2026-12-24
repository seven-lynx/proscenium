import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  MOSS_GLSL,
  MOSS_GLSL_SHA256,
  createMossRig,
  cushionGrowth,
  mossRamp,
  mossSettings,
  mossSnippet,
  resolveMossTier,
  sporeSites,
} from '../src/moss/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

test('resolveMossTier maps tiers to stable tuft, cell and resolution budgets', () => {
  assert.deepEqual(resolveMossTier(), {
    quality: 'high',
    maxTufts: 32,
    maxCells: 64,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveMossTier('medium'), {
    quality: 'medium',
    maxTufts: 20,
    maxCells: 40,
    resolution: 512,
    enabled: true,
  });
  assert.deepEqual(resolveMossTier('low'), {
    quality: 'low',
    maxTufts: 10,
    maxCells: 20,
    resolution: 256,
    enabled: true,
  });
  assert.equal(resolveMossTier({ tier: 'medium' }).maxCells, 40);
  assert.equal(resolveMossTier({ quality: 'low' }).maxTufts, 10);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveMossTier(tier).quality, 'low');
    assert.equal(resolveMossTier(tier).maxTufts, 10);
  }
  assert.equal(resolveMossTier('unknown').quality, 'high');
  assert.notEqual(resolveMossTier('high'), resolveMossTier('high'));
});

test('mossSettings validates and clamps the moss descriptors', () => {
  assert.deepEqual(mossSettings(), {
    moisture: 0.5,
    growth: 0.5,
    cushion: 0.5,
    tone: 0.4,
    seed: 1,
  });
  assert.deepEqual(mossSettings({
    moisture: 0.8,
    growth: 0.7,
    cushion: 0.6,
    tone: 0.9,
    seed: 42,
  }), {
    moisture: 0.8,
    growth: 0.7,
    cushion: 0.6,
    tone: 0.9,
    seed: 42,
  });
  assert.equal(mossSettings({ moisture: -1 }).moisture, 0);
  assert.equal(mossSettings({ moisture: 99 }).moisture, 1);
  assert.equal(mossSettings({ growth: -1 }).growth, 0);
  assert.equal(mossSettings({ growth: 99 }).growth, 1);
  assert.equal(mossSettings({ cushion: -1 }).cushion, 0);
  assert.equal(mossSettings({ cushion: 99 }).cushion, 1);
  assert.equal(mossSettings({ tone: -1 }).tone, 0);
  assert.equal(mossSettings({ tone: 99 }).tone, 1);
  assert.equal(mossSettings({ seed: -5 }).seed, 0);
  assert.equal(mossSettings({ seed: 3.7 }).seed, 3);
  assert.equal(mossSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => mossSettings(bad), TypeError);
  }
  for (const key of ['moisture', 'growth', 'cushion', 'tone', 'seed']) {
    assert.throws(() => mossSettings({ [key]: '1' }), TypeError);
    assert.throws(() => mossSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => mossSettings({ [key]: Infinity }), TypeError);
  }
});

test('sporeSites seeds deterministic sites capped by the tier tuft budget', () => {
  const colony = sporeSites();
  assert.equal(colony.tier, 'high');
  assert.equal(colony.seed, 1);
  assert.equal(colony.time, 0);
  assert.equal(colony.requested, 12);
  assert.equal(colony.count, 12);
  assert.equal(colony.capped, false);
  assert.equal(colony.maxTufts, 32);
  assert.equal(colony.maxCells, 64);
  assert.equal(colony.resolution, 1024);
  assert.equal(colony.sites.length, 12);
  assert.deepEqual(sporeSites(), colony);

  let radiusSum = 0;
  for (const [index, site] of colony.sites.entries()) {
    assert.equal(site.index, index);
    assert.ok(site.x >= -1 && site.x <= 1);
    assert.ok(site.y >= -1 && site.y <= 1);
    assert.ok(site.radius >= 0.08 && site.radius <= 0.3);
    assert.ok(site.height >= 0.2 && site.height <= 1);
    assert.ok(site.shade >= 0 && site.shade <= 1);
    assert.ok(site.phase >= 0 && site.phase <= Math.PI * 2);
    assert.ok(site.speed >= 0.6 && site.speed <= 1.4);
    radiusSum += site.radius;
  }
  close(colony.meanRadius, radiusSum / 12);

  assert.notDeepEqual(sporeSites({ seed: 2 }).sites, colony.sites);

  const high = sporeSites({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 32);
  assert.equal(high.capped, true);
  assert.equal(high.sites.length, 32);

  const low = sporeSites({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxTufts, 10);
  assert.equal(low.count, 10);
  assert.equal(low.capped, true);

  const medium = sporeSites({ tier: 'medium', count: 12 });
  assert.equal(medium.maxTufts, 20);
  assert.equal(medium.count, 12);
  assert.equal(medium.capped, false);

  const empty = sporeSites({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanRadius, 0);
  assert.deepEqual(empty.sites, []);

  assert.equal(sporeSites({ count: 4.9 }).count, 4);
  assert.throws(() => sporeSites(null), TypeError);
  assert.throws(() => sporeSites({ count: 'x' }), TypeError);
  assert.throws(() => sporeSites({ count: -1 }), TypeError);
  assert.throws(() => sporeSites({ moisture: 'x' }), TypeError);
  assert.throws(() => sporeSites({ time: 'x' }), TypeError);
});

test('cushionGrowth grows humid ring cells capped by the tier cell budget', () => {
  const growth = cushionGrowth();
  const colony = sporeSites();
  assert.equal(growth.tier, 'high');
  assert.equal(growth.seed, 1);
  assert.equal(growth.time, 0);
  assert.equal(growth.moisture, 0.5);
  assert.equal(growth.growth, 0.5);
  assert.equal(growth.cushion, 0.5);
  assert.equal(growth.tone, 0.4);
  assert.equal(growth.requested, 12);
  assert.equal(growth.count, 12);
  assert.equal(growth.capped, false);
  assert.equal(growth.maxTufts, 32);
  assert.equal(growth.maxCells, 64);
  assert.equal(growth.resolution, 1024);
  assert.equal(growth.cells.length, 36);
  assert.deepEqual(cushionGrowth(), growth);
  close(growth.meanRadius, colony.meanRadius);

  let heightSum = 0;
  let peak = 0;
  let covered = 0;
  let cellIndex = 0;
  for (const site of colony.sites) {
    for (let ring = 0; ring < 3; ring += 1) {
      const pulse = 0.6 + 0.4 * Math.sin(site.phase + ring * 0.8);
      const height = clamp(site.height * 0.675 * 0.775 * 0.8 * pulse, 0, 1);
      const coverage = clamp(0.675 * 0.7 * (0.7 + 0.3 * pulse), 0, 1);
      const shade = clamp((0.2 + 0.8 * site.shade) * 0.7, 0, 1);
      heightSum += height;
      peak = Math.max(peak, height);
      if (coverage > 0.45) covered += 1;
      const cell = growth.cells[cellIndex];
      assert.equal(cell.index, cellIndex);
      assert.equal(cell.site, site.index);
      assert.equal(cell.ring, ring);
      close(cell.height, height);
      close(cell.coverage, coverage);
      close(cell.shade, shade);
      cellIndex += 1;
    }
  }
  close(growth.meanHeight, heightSum / 36);
  close(growth.peakHeight, peak);
  assert.equal(growth.covered, covered);

  const low = cushionGrowth({ tier: 'low', count: 100 });
  assert.equal(low.tier, 'low');
  assert.equal(low.requested, 100);
  assert.equal(low.count, 10);
  assert.equal(low.capped, true);
  assert.equal(low.maxCells, 20);
  assert.equal(low.cells.length, 20);
  assert.ok(low.cells.length <= low.maxCells);

  const medium = cushionGrowth({ tier: 'medium', count: 100 });
  assert.equal(medium.count, 20);
  assert.equal(medium.cells.length, 40);

  assert.ok(cushionGrowth({ growth: 1 }).peakHeight >= growth.peakHeight);
  assert.ok(cushionGrowth({ growth: 0 }).peakHeight <= growth.peakHeight);
  assert.ok(cushionGrowth({ moisture: 1 }).meanHeight >= growth.meanHeight);
  assert.ok(cushionGrowth({ cushion: 1 }).meanHeight >= growth.meanHeight);
  const toned = cushionGrowth({ tone: 0 });
  const defaultShade = growth.cells[0].shade;
  assert.ok(toned.cells[0].shade <= defaultShade);
  assert.notDeepEqual(cushionGrowth({ time: 1 }).cells, growth.cells);

  const empty = cushionGrowth({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanHeight, 0);
  assert.equal(empty.peakHeight, 0);
  assert.equal(empty.covered, 0);
  assert.deepEqual(empty.cells, []);

  assert.throws(() => cushionGrowth(null), TypeError);
  assert.throws(() => cushionGrowth({ count: 'x' }), TypeError);
  assert.throws(() => cushionGrowth({ count: -1 }), TypeError);
  assert.throws(() => cushionGrowth({ growth: 'x' }), TypeError);
  assert.throws(() => cushionGrowth({ time: 'x' }), TypeError);
});

test('mossRamp interpolates shadow, damp, moss and tip stops', () => {
  const shadow = mossRamp(0);
  assert.deepEqual(shadow, {
    value: 0,
    r: 0.04,
    g: 0.07,
    b: 0.03,
    a: 0.9,
    color: [0.04, 0.07, 0.03],
    stage: 'shadow',
    stop: 0,
    next: 0.4,
  });

  const mid = mossRamp(0.2);
  close(mid.r, 0.1);
  close(mid.g, 0.185);
  close(mid.b, 0.065);
  close(mid.a, 0.925);
  assert.equal(mid.stage, 'damp');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const damp = mossRamp(0.4);
  close(damp.r, 0.16);
  close(damp.g, 0.3);
  close(damp.b, 0.1);
  close(damp.a, 0.95);
  assert.equal(damp.stage, 'damp');
  assert.equal(damp.stop, 0);

  const moss = mossRamp(0.75);
  close(moss.r, 0.42);
  close(moss.g, 0.55);
  close(moss.b, 0.16);
  assert.equal(moss.a, 1);
  assert.equal(moss.stage, 'moss');
  assert.equal(moss.stop, 1);

  const tip = mossRamp(1);
  close(tip.r, 0.72);
  close(tip.g, 0.78);
  close(tip.b, 0.34);
  assert.equal(tip.a, 1);
  assert.equal(tip.stage, 'tip');
  assert.equal(tip.stop, 2);

  assert.equal(mossRamp(-2).value, 0);
  assert.equal(mossRamp(2).value, 1);
  assert.equal(mossRamp(-2).stage, 'shadow');
  assert.equal(mossRamp(2).stage, 'tip');
  assert.throws(() => mossRamp('x'), TypeError);
  assert.throws(() => mossRamp(Number.NaN), TypeError);
});

test('createMossRig advances the spore colony and cushion growth', () => {
  const rig = createMossRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxTufts, 32);
  assert.equal(rig.maxCells, 64);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const growth = cushionGrowth();
  assert.equal(initial.tufts, 12);
  assert.equal(initial.cells, 36);
  assert.equal(initial.moisture, 0.5);
  assert.equal(initial.growth, 0.5);
  assert.equal(initial.cushion, 0.5);
  assert.equal(initial.tone, 0.4);
  assert.equal(initial.seed, 1);
  close(initial.meanRadius, growth.meanRadius);
  close(initial.meanHeight, growth.meanHeight);
  close(initial.peakHeight, growth.peakHeight);
  assert.equal(initial.covered, growth.covered);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  const movedGrowth = cushionGrowth({ time: 0.05 });
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanHeight, movedGrowth.meanHeight);
  close(moved.peakHeight, movedGrowth.peakHeight);
  assert.equal(moved.covered, movedGrowth.covered);
  assert.equal(moved.tufts, 12);
  assert.equal(moved.cells, 36);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createMossRig({ tier: 'low' });
  assert.equal(low.snapshot().tufts, 10);
  assert.equal(low.snapshot().cells, 20);

  assert.throws(() => createMossRig(null), TypeError);
  assert.equal(createMossRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createMossRig({ settings: 'x' }), TypeError);
  assert.throws(() => createMossRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createMossRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { growth: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createMossRig holds a static patch under reduced motion and while hidden', () => {
  const still = createMossRig({ tier: 'low', reducedMotion: true });
  const patch = still.snapshot();
  assert.equal(patch.reducedMotion, true);
  assert.equal(patch.frozen, true);
  assert.equal(patch.time, 0);
  assert.equal(patch.updates, 0);

  const frozen = still.update(0.05, {});
  assert.deepEqual(frozen, patch);
  assert.equal(still.frozen, true);
  assert.equal(still.time, 0);

  const awake = still.update(0.05, { reducedMotion: false });
  assert.equal(awake.reducedMotion, false);
  assert.equal(awake.frozen, false);
  assert.equal(awake.updates, 1);
  close(awake.time, 0.05);

  const hidden = createMossRig({ tier: 'low', visible: false });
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

test('createMossRig switches tier and settings, resets and caps fields', () => {
  const rig = createMossRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxTufts: 10,
    maxCells: 20,
    resolution: 256,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxTufts, 10);
  assert.equal(rig.maxCells, 20);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.snapshot().tufts, 10);
  assert.equal(rig.snapshot().cells, 20);

  const settings = rig.setSettings({
    seed: 7,
    moisture: 1,
    growth: 1,
    cushion: 1,
    tone: 0.8,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.moisture, 1);
  assert.equal(rig.growth, 1);
  assert.equal(rig.cushion, 1);
  assert.equal(rig.tone, 0.8);

  const colony = rig.colony();
  assert.equal(colony.tier, 'low');
  assert.equal(colony.seed, 7);
  assert.equal(colony.requested, 10);
  assert.equal(colony.count, 10);
  assert.equal(colony.capped, false);
  assert.equal(colony.maxTufts, 10);
  assert.equal(colony.maxCells, 20);
  assert.equal(colony.resolution, 256);

  const growth = rig.cushionField();
  assert.equal(growth.tier, 'low');
  assert.equal(growth.seed, 7);
  assert.equal(growth.moisture, 1);
  assert.equal(growth.growth, 1);
  assert.equal(growth.cushion, 1);
  assert.equal(growth.tone, 0.8);
  assert.equal(growth.requested, 10);
  assert.equal(growth.count, 10);
  assert.equal(growth.capped, false);
  assert.equal(growth.cells.length, 20);

  const many = rig.cushionField({ count: 70 });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 10);
  assert.equal(many.capped, true);
  assert.equal(many.cells.length, 20);

  const timed = rig.cushionField({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  close(timed.meanHeight, cushionGrowth({
    tier: 'low',
    count: 10,
    time: 1.5,
    seed: 7,
    moisture: 1,
    growth: 1,
    cushion: 1,
    tone: 0.8,
  }).meanHeight);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.tufts, 10);
  assert.equal(reset.cells, 20);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, growth: 0.25 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxTufts, 20);
  assert.equal(rig.maxCells, 40);
  assert.equal(rig.seed, 9);
  assert.equal(rig.growth, 0.25);
  assert.equal(rig.snapshot().tufts, 12);
  assert.equal(rig.snapshot().cells, 36);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.colony().tier, 'low');
  assert.throws(() => rig.cushionField(null), TypeError);
  assert.throws(() => rig.cushionField({ count: 'x' }), TypeError);
  assert.throws(() => rig.cushionField({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('mossSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = mossSnippet();
  assert.equal(snippet.name, 'moss');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxTufts, 32);
  assert.equal(snippet.maxCells, 64);
  assert.equal(snippet.resolution, 1024);
  assert.equal(snippet.moisture, 0.5);
  assert.equal(snippet.growth, 0.5);
  assert.equal(snippet.cushion, 0.5);
  assert.equal(snippet.tone, 0.4);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, MOSS_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    MOSS_MAX_TUFTS: 32,
    MOSS_MAX_CELLS: 64,
    MOSS_RESOLUTION: 1024,
    MOSS_MOISTURE: 0.5,
    MOSS_GROWTH: 0.5,
    MOSS_CUSHION: 0.5,
    MOSS_TONE: 0.4,
    MOSS_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uMoisture, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uGrowth, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uCushion, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uTone, { value: 0.4 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, MOSS_GLSL);

  const positioned = mossSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.MOSS_MAX_TUFTS, 10);
  assert.equal(positioned.defines.MOSS_MAX_CELLS, 20);
  assert.equal(positioned.defines.MOSS_RESOLUTION, 256);
  assert.equal(positioned.defines.MOSS_SEED, 42);

  const updated = mossSnippet();
  updated.update(0.05, {
    seed: 2.9,
    moisture: 99,
    growth: 99,
    cushion: -99,
    tone: 99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uMoisture.value, 1);
  assert.equal(updated.uniforms.uGrowth.value, 1);
  assert.equal(updated.uniforms.uCushion.value, 0);
  assert.equal(updated.uniforms.uTone.value, 1);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => mossSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => mossSnippet({ time: 'x' }), TypeError);
  assert.throws(() => mossSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => mossSnippet({ moisture: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { moisture: 'x' }), TypeError);
});

test('the moss snippet is MIT-marked and hash-pinned', () => {
  assert.equal(MOSS_GLSL_SHA256, hashOf(MOSS_GLSL));
  assert.match(MOSS_GLSL, /^\/\/ Proscenium moss helper - MIT License/);
  assert.match(MOSS_GLSL, /MOSS_MAX_TUFTS/);
  assert.match(MOSS_GLSL, /MOSS_MAX_CELLS/);
  assert.match(MOSS_GLSL, /MOSS_RESOLUTION/);
  assert.match(MOSS_GLSL, /uSeed/);
  assert.match(MOSS_GLSL, /uMoisture/);
  assert.match(MOSS_GLSL, /uGrowth/);
  assert.match(MOSS_GLSL, /uCushion/);
  assert.match(MOSS_GLSL, /uTone/);
  assert.match(MOSS_GLSL, /uReducedMotion/);
});

test('the moss module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/moss/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveMossTier/);
  assert.match(source, /export function mossSettings/);
  assert.match(source, /export function sporeSites/);
  assert.match(source, /export function cushionGrowth/);
  assert.match(source, /export function mossRamp/);
  assert.match(source, /export function createMossRig/);
  assert.match(source, /export function mossSnippet/);
  assert.match(source, /export const MOSS_GLSL_SHA256/);
});
