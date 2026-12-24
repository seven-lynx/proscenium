import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  FOAM_GLSL,
  FOAM_GLSL_SHA256,
  bubbleCells,
  createFoamRig,
  foamRamp,
  foamSettings,
  foamSnippet,
  resolveFoamTier,
  rimFilms,
} from '../src/foam/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

test('resolveFoamTier maps tiers to stable cell, rim and resolution budgets', () => {
  assert.deepEqual(resolveFoamTier(), {
    quality: 'high',
    maxCells: 28,
    maxRims: 56,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveFoamTier('medium'), {
    quality: 'medium',
    maxCells: 18,
    maxRims: 36,
    resolution: 512,
    enabled: true,
  });
  assert.deepEqual(resolveFoamTier('low'), {
    quality: 'low',
    maxCells: 9,
    maxRims: 18,
    resolution: 256,
    enabled: true,
  });
  assert.equal(resolveFoamTier({ tier: 'medium' }).maxRims, 36);
  assert.equal(resolveFoamTier({ quality: 'low' }).maxCells, 9);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveFoamTier(tier).quality, 'low');
    assert.equal(resolveFoamTier(tier).maxCells, 9);
  }
  assert.equal(resolveFoamTier('unknown').quality, 'high');
  assert.notEqual(resolveFoamTier('high'), resolveFoamTier('high'));
});

test('foamSettings validates and clamps the foam descriptors', () => {
  assert.deepEqual(foamSettings(), {
    thickness: 0.55,
    density: 0.6,
    burst: 0.25,
    sheen: 0.5,
    seed: 1,
  });
  assert.deepEqual(foamSettings({
    thickness: 0.8,
    density: 0.7,
    burst: 0.4,
    sheen: 0.9,
    seed: 42,
  }), {
    thickness: 0.8,
    density: 0.7,
    burst: 0.4,
    sheen: 0.9,
    seed: 42,
  });
  assert.equal(foamSettings({ thickness: -1 }).thickness, 0);
  assert.equal(foamSettings({ thickness: 99 }).thickness, 1);
  assert.equal(foamSettings({ density: -1 }).density, 0);
  assert.equal(foamSettings({ density: 99 }).density, 1);
  assert.equal(foamSettings({ burst: -1 }).burst, 0);
  assert.equal(foamSettings({ burst: 99 }).burst, 1);
  assert.equal(foamSettings({ sheen: -1 }).sheen, 0);
  assert.equal(foamSettings({ sheen: 99 }).sheen, 1);
  assert.equal(foamSettings({ seed: -5 }).seed, 0);
  assert.equal(foamSettings({ seed: 3.7 }).seed, 3);
  assert.equal(foamSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => foamSettings(bad), TypeError);
  }
  for (const key of ['thickness', 'density', 'burst', 'sheen', 'seed']) {
    assert.throws(() => foamSettings({ [key]: '1' }), TypeError);
    assert.throws(() => foamSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => foamSettings({ [key]: Infinity }), TypeError);
  }
});

test('bubbleCells seeds deterministic cells capped by the tier cell budget', () => {
  const raft = bubbleCells();
  assert.equal(raft.tier, 'high');
  assert.equal(raft.seed, 1);
  assert.equal(raft.time, 0);
  assert.equal(raft.requested, 12);
  assert.equal(raft.count, 12);
  assert.equal(raft.capped, false);
  assert.equal(raft.maxCells, 28);
  assert.equal(raft.maxRims, 56);
  assert.equal(raft.resolution, 1024);
  assert.equal(raft.cells.length, 12);
  assert.deepEqual(bubbleCells(), raft);

  let radiusSum = 0;
  for (const [index, cell] of raft.cells.entries()) {
    assert.equal(cell.index, index);
    assert.ok(cell.x >= -1 && cell.x <= 1);
    assert.ok(cell.y >= -1 && cell.y <= 1);
    assert.ok(cell.radius >= 0.09 && cell.radius <= 0.3);
    assert.ok(cell.pressure >= 0.2 && cell.pressure <= 0.8);
    assert.ok(cell.film >= 0.15 && cell.film <= 1);
    assert.ok(cell.phase >= 0 && cell.phase <= Math.PI * 2);
    assert.ok(cell.speed >= 0.5 && cell.speed <= 1.5);
    radiusSum += cell.radius;
  }
  close(raft.meanRadius, radiusSum / 12);

  assert.notDeepEqual(bubbleCells({ seed: 2 }).cells, raft.cells);

  const high = bubbleCells({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 28);
  assert.equal(high.capped, true);
  assert.equal(high.cells.length, 28);

  const low = bubbleCells({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxCells, 9);
  assert.equal(low.count, 9);
  assert.equal(low.capped, true);

  const medium = bubbleCells({ tier: 'medium', count: 12 });
  assert.equal(medium.maxCells, 18);
  assert.equal(medium.count, 12);
  assert.equal(medium.capped, false);

  const empty = bubbleCells({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanRadius, 0);
  assert.deepEqual(empty.cells, []);

  assert.equal(bubbleCells({ count: 4.9 }).count, 4);
  assert.throws(() => bubbleCells(null), TypeError);
  assert.throws(() => bubbleCells({ count: 'x' }), TypeError);
  assert.throws(() => bubbleCells({ count: -1 }), TypeError);
  assert.throws(() => bubbleCells({ density: 'x' }), TypeError);
  assert.throws(() => bubbleCells({ time: 'x' }), TypeError);
});

test('rimFilms spreads film-thickness rims capped by the tier rim budget', () => {
  const rims = rimFilms();
  const raft = bubbleCells();
  assert.equal(rims.tier, 'high');
  assert.equal(rims.seed, 1);
  assert.equal(rims.time, 0);
  assert.equal(rims.thickness, 0.55);
  assert.equal(rims.density, 0.6);
  assert.equal(rims.burst, 0.25);
  assert.equal(rims.sheen, 0.5);
  assert.equal(rims.requested, 12);
  assert.equal(rims.count, 12);
  assert.equal(rims.capped, false);
  assert.equal(rims.maxCells, 28);
  assert.equal(rims.maxRims, 56);
  assert.equal(rims.resolution, 1024);
  assert.equal(rims.rims.length, 24);
  assert.deepEqual(rimFilms(), rims);
  close(rims.meanRadius, raft.meanRadius);

  let thicknessSum = 0;
  let ruptured = 0;
  let rimIndex = 0;
  for (const cell of raft.cells) {
    for (let ring = 0; ring < 2; ring += 1) {
      const phase = 0.5 + 0.5 * Math.sin(cell.phase + ring * 1.1);
      const thickness = clamp(cell.film * 0.685 * (ring === 0 ? 1 : 0.8) * (0.6 + 0.4 * phase), 0, 1);
      const iridescence = clamp((0.25 + 0.75 * cell.film) * 0.75, 0, 1);
      const rupture = clamp(0.25 * cell.pressure * phase, 0, 1);
      const sheen = clamp((0.35 + 0.65 * cell.pressure) * 0.7, 0, 1);
      thicknessSum += thickness;
      if (rupture > 0.4) ruptured += 1;
      const rim = rims.rims[rimIndex];
      assert.equal(rim.index, rimIndex);
      assert.equal(rim.cell, cell.index);
      assert.equal(rim.ring, ring);
      close(rim.thickness, thickness);
      close(rim.iridescence, iridescence);
      close(rim.rupture, rupture);
      close(rim.sheen, sheen);
      rimIndex += 1;
    }
  }
  close(rims.meanThickness, thicknessSum / 24);
  assert.equal(rims.ruptured, ruptured);

  const low = rimFilms({ tier: 'low', count: 100 });
  assert.equal(low.tier, 'low');
  assert.equal(low.requested, 100);
  assert.equal(low.count, 9);
  assert.equal(low.capped, true);
  assert.equal(low.maxRims, 18);
  assert.equal(low.rims.length, 18);
  assert.ok(low.rims.length <= low.maxRims);

  const medium = rimFilms({ tier: 'medium', count: 100 });
  assert.equal(medium.count, 18);
  assert.equal(medium.rims.length, 36);

  assert.ok(rimFilms({ thickness: 1 }).meanThickness >= rims.meanThickness);
  assert.ok(rimFilms({ thickness: 0 }).meanThickness <= rims.meanThickness);
  assert.ok(rimFilms({ sheen: 1 }).rims[0].iridescence >= rims.rims[0].iridescence);
  assert.ok(rimFilms({ density: 1 }).rims[0].sheen >= rims.rims[0].sheen);
  assert.ok(rimFilms({ burst: 1 }).rims[0].rupture >= rims.rims[0].rupture);
  assert.notDeepEqual(rimFilms({ time: 1 }).rims, rims.rims);

  const empty = rimFilms({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanThickness, 0);
  assert.equal(empty.ruptured, 0);
  assert.deepEqual(empty.rims, []);

  assert.throws(() => rimFilms(null), TypeError);
  assert.throws(() => rimFilms({ count: 'x' }), TypeError);
  assert.throws(() => rimFilms({ count: -1 }), TypeError);
  assert.throws(() => rimFilms({ thickness: 'x' }), TypeError);
  assert.throws(() => rimFilms({ time: 'x' }), TypeError);
});

test('foamRamp interpolates deep-water, film, foam and highlight stops', () => {
  const water = foamRamp(0);
  assert.deepEqual(water, {
    value: 0,
    r: 0.03,
    g: 0.15,
    b: 0.23,
    a: 0.85,
    color: [0.03, 0.15, 0.23],
    stage: 'water',
    stop: 0,
    next: 0.4,
  });

  const mid = foamRamp(0.2);
  close(mid.r, 0.195);
  close(mid.g, 0.355);
  close(mid.b, 0.415);
  close(mid.a, 0.885);
  assert.equal(mid.stage, 'film');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const film = foamRamp(0.4);
  close(film.r, 0.36);
  close(film.g, 0.56);
  close(film.b, 0.6);
  close(film.a, 0.92);
  assert.equal(film.stage, 'film');
  assert.equal(film.stop, 0);

  const foam = foamRamp(0.75);
  close(foam.r, 0.74);
  close(foam.g, 0.86);
  close(foam.b, 0.84);
  assert.equal(foam.a, 0.97);
  assert.equal(foam.stage, 'foam');
  assert.equal(foam.stop, 1);

  const highlight = foamRamp(1);
  close(highlight.r, 0.97);
  close(highlight.g, 0.99);
  close(highlight.b, 0.97);
  assert.equal(highlight.a, 1);
  assert.equal(highlight.stage, 'highlight');
  assert.equal(highlight.stop, 2);

  assert.equal(foamRamp(-2).value, 0);
  assert.equal(foamRamp(2).value, 1);
  assert.equal(foamRamp(-2).stage, 'water');
  assert.equal(foamRamp(2).stage, 'highlight');
  assert.throws(() => foamRamp('x'), TypeError);
  assert.throws(() => foamRamp(Number.NaN), TypeError);
});

test('createFoamRig advances the bubble raft and rim films', () => {
  const rig = createFoamRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxCells, 28);
  assert.equal(rig.maxRims, 56);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const rims = rimFilms();
  assert.equal(initial.cells, 12);
  assert.equal(initial.rims, 24);
  assert.equal(initial.thickness, 0.55);
  assert.equal(initial.density, 0.6);
  assert.equal(initial.burst, 0.25);
  assert.equal(initial.sheen, 0.5);
  assert.equal(initial.seed, 1);
  close(initial.meanRadius, rims.meanRadius);
  close(initial.meanThickness, rims.meanThickness);
  assert.equal(initial.ruptured, rims.ruptured);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  const movedRims = rimFilms({ time: 0.05 });
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanThickness, movedRims.meanThickness);
  assert.equal(moved.ruptured, movedRims.ruptured);
  assert.equal(moved.cells, 12);
  assert.equal(moved.rims, 24);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createFoamRig({ tier: 'low' });
  assert.equal(low.snapshot().cells, 9);
  assert.equal(low.snapshot().rims, 18);

  assert.throws(() => createFoamRig(null), TypeError);
  assert.equal(createFoamRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createFoamRig({ settings: 'x' }), TypeError);
  assert.throws(() => createFoamRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createFoamRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { thickness: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createFoamRig holds a static raft under reduced motion and while hidden', () => {
  const still = createFoamRig({ tier: 'low', reducedMotion: true });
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

  const hidden = createFoamRig({ tier: 'low', visible: false });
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

test('createFoamRig switches tier and settings, resets and caps fields', () => {
  const rig = createFoamRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxCells: 9,
    maxRims: 18,
    resolution: 256,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxCells, 9);
  assert.equal(rig.maxRims, 18);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.snapshot().cells, 9);
  assert.equal(rig.snapshot().rims, 18);

  const settings = rig.setSettings({
    seed: 7,
    thickness: 1,
    density: 1,
    burst: 1,
    sheen: 0.8,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.thickness, 1);
  assert.equal(rig.density, 1);
  assert.equal(rig.burst, 1);
  assert.equal(rig.sheen, 0.8);

  const raft = rig.raft();
  assert.equal(raft.tier, 'low');
  assert.equal(raft.seed, 7);
  assert.equal(raft.requested, 9);
  assert.equal(raft.count, 9);
  assert.equal(raft.capped, false);
  assert.equal(raft.maxCells, 9);
  assert.equal(raft.maxRims, 18);
  assert.equal(raft.resolution, 256);

  const rims = rig.rimField();
  assert.equal(rims.tier, 'low');
  assert.equal(rims.seed, 7);
  assert.equal(rims.thickness, 1);
  assert.equal(rims.density, 1);
  assert.equal(rims.burst, 1);
  assert.equal(rims.sheen, 0.8);
  assert.equal(rims.requested, 9);
  assert.equal(rims.count, 9);
  assert.equal(rims.capped, false);
  assert.equal(rims.rims.length, 18);

  const many = rig.rimField({ count: 70 });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 9);
  assert.equal(many.capped, true);
  assert.equal(many.rims.length, 18);

  const timed = rig.rimField({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  close(timed.meanThickness, rimFilms({
    tier: 'low',
    count: 9,
    time: 1.5,
    seed: 7,
    thickness: 1,
    density: 1,
    burst: 1,
    sheen: 0.8,
  }).meanThickness);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.cells, 9);
  assert.equal(reset.rims, 18);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, sheen: 0.25 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxCells, 18);
  assert.equal(rig.maxRims, 36);
  assert.equal(rig.seed, 9);
  assert.equal(rig.sheen, 0.25);
  assert.equal(rig.snapshot().cells, 12);
  assert.equal(rig.snapshot().rims, 24);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.raft().tier, 'low');
  assert.throws(() => rig.rimField(null), TypeError);
  assert.throws(() => rig.rimField({ count: 'x' }), TypeError);
  assert.throws(() => rig.rimField({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('foamSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = foamSnippet();
  assert.equal(snippet.name, 'foam');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxCells, 28);
  assert.equal(snippet.maxRims, 56);
  assert.equal(snippet.resolution, 1024);
  assert.equal(snippet.thickness, 0.55);
  assert.equal(snippet.density, 0.6);
  assert.equal(snippet.burst, 0.25);
  assert.equal(snippet.sheen, 0.5);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, FOAM_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    FOAM_MAX_CELLS: 28,
    FOAM_MAX_RIMS: 56,
    FOAM_RESOLUTION: 1024,
    FOAM_THICKNESS: 0.55,
    FOAM_DENSITY: 0.6,
    FOAM_BURST: 0.25,
    FOAM_SHEEN: 0.5,
    FOAM_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uThickness, { value: 0.55 });
  assert.deepEqual(snippet.uniforms.uDensity, { value: 0.6 });
  assert.deepEqual(snippet.uniforms.uBurst, { value: 0.25 });
  assert.deepEqual(snippet.uniforms.uSheen, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, FOAM_GLSL);

  const positioned = foamSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.FOAM_MAX_CELLS, 9);
  assert.equal(positioned.defines.FOAM_MAX_RIMS, 18);
  assert.equal(positioned.defines.FOAM_RESOLUTION, 256);
  assert.equal(positioned.defines.FOAM_SEED, 42);

  const updated = foamSnippet();
  updated.update(0.05, {
    seed: 2.9,
    thickness: 99,
    density: 99,
    burst: -99,
    sheen: 99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uThickness.value, 1);
  assert.equal(updated.uniforms.uDensity.value, 1);
  assert.equal(updated.uniforms.uBurst.value, 0);
  assert.equal(updated.uniforms.uSheen.value, 1);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => foamSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => foamSnippet({ time: 'x' }), TypeError);
  assert.throws(() => foamSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => foamSnippet({ thickness: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { thickness: 'x' }), TypeError);
});

test('the foam snippet is MIT-marked and hash-pinned', () => {
  assert.equal(FOAM_GLSL_SHA256, hashOf(FOAM_GLSL));
  assert.match(FOAM_GLSL, /^\/\/ Proscenium foam helper - MIT License/);
  assert.match(FOAM_GLSL, /FOAM_MAX_CELLS/);
  assert.match(FOAM_GLSL, /FOAM_MAX_RIMS/);
  assert.match(FOAM_GLSL, /FOAM_RESOLUTION/);
  assert.match(FOAM_GLSL, /uSeed/);
  assert.match(FOAM_GLSL, /uThickness/);
  assert.match(FOAM_GLSL, /uDensity/);
  assert.match(FOAM_GLSL, /uBurst/);
  assert.match(FOAM_GLSL, /uSheen/);
  assert.match(FOAM_GLSL, /uReducedMotion/);
});

test('the foam module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/foam/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveFoamTier/);
  assert.match(source, /export function foamSettings/);
  assert.match(source, /export function bubbleCells/);
  assert.match(source, /export function rimFilms/);
  assert.match(source, /export function foamRamp/);
  assert.match(source, /export function createFoamRig/);
  assert.match(source, /export function foamSnippet/);
  assert.match(source, /export const FOAM_GLSL_SHA256/);
});
