import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  GOSSAMER_GLSL,
  GOSSAMER_GLSL_SHA256,
  createGossamerRig,
  dewBeads,
  gossamerRamp,
  gossamerSettings,
  gossamerSnippet,
  resolveGossamerTier,
  webStrands,
} from '../src/gossamer/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

test('resolveGossamerTier maps tiers to stable strand, bead and resolution budgets', () => {
  assert.deepEqual(resolveGossamerTier(), {
    quality: 'high',
    maxStrands: 24,
    maxBeads: 48,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveGossamerTier('medium'), {
    quality: 'medium',
    maxStrands: 16,
    maxBeads: 32,
    resolution: 512,
    enabled: true,
  });
  assert.deepEqual(resolveGossamerTier('low'), {
    quality: 'low',
    maxStrands: 8,
    maxBeads: 16,
    resolution: 256,
    enabled: true,
  });
  assert.equal(resolveGossamerTier({ tier: 'medium' }).maxBeads, 32);
  assert.equal(resolveGossamerTier({ quality: 'low' }).maxStrands, 8);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveGossamerTier(tier).quality, 'low');
    assert.equal(resolveGossamerTier(tier).maxStrands, 8);
  }
  assert.equal(resolveGossamerTier('unknown').quality, 'high');
  assert.notEqual(resolveGossamerTier('high'), resolveGossamerTier('high'));
});

test('gossamerSettings validates and clamps the gossamer descriptors', () => {
  assert.deepEqual(gossamerSettings(), {
    sag: 0.45,
    tension: 0.6,
    dew: 0.5,
    sheen: 0.5,
    seed: 1,
  });
  assert.deepEqual(gossamerSettings({
    sag: 0.8,
    tension: 0.7,
    dew: 0.4,
    sheen: 0.9,
    seed: 42,
  }), {
    sag: 0.8,
    tension: 0.7,
    dew: 0.4,
    sheen: 0.9,
    seed: 42,
  });
  assert.equal(gossamerSettings({ sag: -1 }).sag, 0);
  assert.equal(gossamerSettings({ sag: 99 }).sag, 1);
  assert.equal(gossamerSettings({ tension: -1 }).tension, 0);
  assert.equal(gossamerSettings({ tension: 99 }).tension, 1);
  assert.equal(gossamerSettings({ dew: -1 }).dew, 0);
  assert.equal(gossamerSettings({ dew: 99 }).dew, 1);
  assert.equal(gossamerSettings({ sheen: -1 }).sheen, 0);
  assert.equal(gossamerSettings({ sheen: 99 }).sheen, 1);
  assert.equal(gossamerSettings({ seed: -5 }).seed, 0);
  assert.equal(gossamerSettings({ seed: 3.7 }).seed, 3);
  assert.equal(gossamerSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => gossamerSettings(bad), TypeError);
  }
  for (const key of ['sag', 'tension', 'dew', 'sheen', 'seed']) {
    assert.throws(() => gossamerSettings({ [key]: '1' }), TypeError);
    assert.throws(() => gossamerSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => gossamerSettings({ [key]: Infinity }), TypeError);
  }
});

test('webStrands seeds deterministic strands capped by the tier strand budget', () => {
  const web = webStrands();
  assert.equal(web.tier, 'high');
  assert.equal(web.seed, 1);
  assert.equal(web.time, 0);
  assert.equal(web.requested, 12);
  assert.equal(web.count, 12);
  assert.equal(web.capped, false);
  assert.equal(web.maxStrands, 24);
  assert.equal(web.maxBeads, 48);
  assert.equal(web.resolution, 1024);
  assert.equal(web.strands.length, 12);
  assert.deepEqual(webStrands(), web);

  let radiusSum = 0;
  let sagSum = 0;
  for (const [index, strand] of web.strands.entries()) {
    assert.equal(strand.index, index);
    assert.ok(strand.angle >= 0 && strand.angle <= Math.PI * 2);
    assert.ok(strand.radius >= 0.45 && strand.radius <= 0.95);
    assert.ok(strand.spiral >= 0 && strand.spiral <= 1);
    assert.equal(strand.kind, strand.spiral < 0.5 ? 'radial' : 'spiral');
    assert.ok(strand.sag >= 0.1 && strand.sag <= 0.73);
    assert.ok(strand.phase >= 0 && strand.phase <= Math.PI * 2);
    assert.ok(strand.speed >= 0.5 && strand.speed <= 1.5);
    assert.ok(strand.thickness >= 0.04 && strand.thickness <= 0.12);
    radiusSum += strand.radius;
    sagSum += strand.sag;
  }
  close(web.meanRadius, radiusSum / 12);
  close(web.meanSag, sagSum / 12);

  assert.notDeepEqual(webStrands({ seed: 2 }).strands, web.strands);

  const high = webStrands({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 24);
  assert.equal(high.capped, true);
  assert.equal(high.strands.length, 24);

  const low = webStrands({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxStrands, 8);
  assert.equal(low.count, 8);
  assert.equal(low.capped, true);

  const lowDefault = webStrands({ tier: 'low' });
  assert.equal(lowDefault.requested, 8);
  assert.equal(lowDefault.count, 8);
  assert.equal(lowDefault.capped, false);

  const medium = webStrands({ tier: 'medium', count: 12 });
  assert.equal(medium.maxStrands, 16);
  assert.equal(medium.count, 12);
  assert.equal(medium.capped, false);

  const empty = webStrands({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanRadius, 0);
  assert.equal(empty.meanSag, 0);
  assert.deepEqual(empty.strands, []);

  assert.equal(webStrands({ count: 4.9 }).count, 4);
  assert.equal(webStrands({ sag: 1 }).meanSag >= web.meanSag, true);
  assert.throws(() => webStrands(null), TypeError);
  assert.throws(() => webStrands({ count: 'x' }), TypeError);
  assert.throws(() => webStrands({ count: -1 }), TypeError);
  assert.throws(() => webStrands({ sag: 'x' }), TypeError);
  assert.throws(() => webStrands({ time: 'x' }), TypeError);
});

test('dewBeads spreads sagging dew beads capped by the tier bead budget', () => {
  const beads = dewBeads();
  const web = webStrands();
  assert.equal(beads.tier, 'high');
  assert.equal(beads.seed, 1);
  assert.equal(beads.time, 0);
  assert.equal(beads.sag, 0.45);
  assert.equal(beads.tension, 0.6);
  assert.equal(beads.dew, 0.5);
  assert.equal(beads.sheen, 0.5);
  assert.equal(beads.requested, 12);
  assert.equal(beads.count, 12);
  assert.equal(beads.capped, false);
  assert.equal(beads.maxStrands, 24);
  assert.equal(beads.maxBeads, 48);
  assert.equal(beads.resolution, 1024);
  assert.equal(beads.beads.length, 24);
  assert.deepEqual(dewBeads(), beads);
  close(beads.meanRadius, web.meanRadius);
  close(beads.meanSag, web.meanSag);

  let radiusSum = 0;
  let glints = 0;
  for (const [index, bead] of beads.beads.entries()) {
    assert.equal(bead.index, index);
    assert.equal(bead.strand, Math.floor(index / 2));
    assert.equal(bead.slot, index % 2);
    assert.ok(bead.t >= 0.05 && bead.t <= 0.95);
    assert.ok(bead.radius >= 0.01 && bead.radius <= 0.1);
    assert.ok(bead.glint >= 0 && bead.glint <= 1);
    assert.ok(bead.refraction >= 0 && bead.refraction <= 1);
    assert.ok(bead.drop >= 0 && bead.drop <= 1);
    radiusSum += bead.radius;
    if (bead.glint > 0.5) glints += 1;
  }
  close(beads.meanBeadRadius, radiusSum / 24);
  assert.equal(beads.glints, glints);

  const low = dewBeads({ tier: 'low', count: 100 });
  assert.equal(low.tier, 'low');
  assert.equal(low.requested, 100);
  assert.equal(low.count, 8);
  assert.equal(low.capped, true);
  assert.equal(low.maxStrands, 8);
  assert.equal(low.maxBeads, 16);
  assert.equal(low.beads.length, 16);
  assert.ok(low.beads.length <= low.maxBeads);

  const medium = dewBeads({ tier: 'medium', count: 100 });
  assert.equal(medium.count, 16);
  assert.equal(medium.maxBeads, 32);
  assert.equal(medium.beads.length, 32);

  assert.ok(dewBeads({ dew: 1 }).meanBeadRadius >= beads.meanBeadRadius);
  assert.ok(dewBeads({ dew: 0 }).meanBeadRadius <= beads.meanBeadRadius);
  assert.ok(dewBeads({ sheen: 1 }).beads[0].glint >= beads.beads[0].glint);
  assert.ok(dewBeads({ tension: 1 }).beads[0].refraction >= beads.beads[0].refraction);
  assert.ok(dewBeads({ sag: 1 }).beads[0].drop >= beads.beads[0].drop);
  assert.notDeepEqual(dewBeads({ time: 1 }).beads, beads.beads);

  const empty = dewBeads({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanBeadRadius, 0);
  assert.equal(empty.glints, 0);
  assert.deepEqual(empty.beads, []);

  assert.throws(() => dewBeads(null), TypeError);
  assert.throws(() => dewBeads({ count: 'x' }), TypeError);
  assert.throws(() => dewBeads({ count: -1 }), TypeError);
  assert.throws(() => dewBeads({ sag: 'x' }), TypeError);
  assert.throws(() => dewBeads({ time: 'x' }), TypeError);
});

test('gossamerRamp interpolates shadow, silk, dew and glint stops', () => {
  const shadow = gossamerRamp(0);
  assert.deepEqual(shadow, {
    value: 0,
    r: 0.08,
    g: 0.09,
    b: 0.12,
    a: 0.7,
    color: [0.08, 0.09, 0.12],
    stage: 'shadow',
    stop: 0,
    next: 0.4,
  });

  const mid = gossamerRamp(0.2);
  close(mid.r, 0.23);
  close(mid.g, 0.255);
  close(mid.b, 0.3);
  close(mid.a, 0.775);
  assert.equal(mid.stage, 'silk');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const silk = gossamerRamp(0.4);
  close(silk.r, 0.38);
  close(silk.g, 0.42);
  close(silk.b, 0.48);
  close(silk.a, 0.85);
  assert.equal(silk.stage, 'silk');
  assert.equal(silk.stop, 0);

  const dew = gossamerRamp(0.75);
  close(dew.r, 0.74);
  close(dew.g, 0.82);
  close(dew.b, 0.9);
  close(dew.a, 0.95);
  assert.equal(dew.stage, 'dew');
  assert.equal(dew.stop, 1);

  const glint = gossamerRamp(1);
  close(glint.r, 0.98);
  close(glint.g, 0.99);
  close(glint.b, 1);
  assert.equal(glint.a, 1);
  assert.equal(glint.stage, 'glint');
  assert.equal(glint.stop, 2);

  assert.equal(gossamerRamp(-2).value, 0);
  assert.equal(gossamerRamp(2).value, 1);
  assert.equal(gossamerRamp(-2).stage, 'shadow');
  assert.equal(gossamerRamp(2).stage, 'glint');
  assert.throws(() => gossamerRamp('x'), TypeError);
  assert.throws(() => gossamerRamp(Number.NaN), TypeError);
});

test('createGossamerRig advances the web strands and dew beads', () => {
  const rig = createGossamerRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxStrands, 24);
  assert.equal(rig.maxBeads, 48);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const beads = dewBeads();
  assert.equal(initial.strands, 12);
  assert.equal(initial.beads, 24);
  assert.equal(initial.sag, 0.45);
  assert.equal(initial.tension, 0.6);
  assert.equal(initial.dew, 0.5);
  assert.equal(initial.sheen, 0.5);
  assert.equal(initial.seed, 1);
  close(initial.meanRadius, beads.meanRadius);
  close(initial.meanSag, beads.meanSag);
  close(initial.meanBeadRadius, beads.meanBeadRadius);
  assert.equal(initial.glints, beads.glints);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  const movedBeads = dewBeads({ time: 0.05 });
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanBeadRadius, movedBeads.meanBeadRadius);
  assert.equal(moved.glints, movedBeads.glints);
  assert.equal(moved.strands, 12);
  assert.equal(moved.beads, 24);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createGossamerRig({ tier: 'low' });
  assert.equal(low.snapshot().strands, 8);
  assert.equal(low.snapshot().beads, 16);

  assert.throws(() => createGossamerRig(null), TypeError);
  assert.equal(createGossamerRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createGossamerRig({ settings: 'x' }), TypeError);
  assert.throws(() => createGossamerRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createGossamerRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { sag: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createGossamerRig holds a static web under reduced motion and while hidden', () => {
  const still = createGossamerRig({ tier: 'low', reducedMotion: true });
  const web = still.snapshot();
  assert.equal(web.reducedMotion, true);
  assert.equal(web.frozen, true);
  assert.equal(web.time, 0);
  assert.equal(web.updates, 0);

  const frozen = still.update(0.05, {});
  assert.deepEqual(frozen, web);
  assert.equal(still.frozen, true);
  assert.equal(still.time, 0);

  const awake = still.update(0.05, { reducedMotion: false });
  assert.equal(awake.reducedMotion, false);
  assert.equal(awake.frozen, false);
  assert.equal(awake.updates, 1);
  close(awake.time, 0.05);

  const hidden = createGossamerRig({ tier: 'low', visible: false });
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

test('createGossamerRig switches tier and settings, resets and caps fields', () => {
  const rig = createGossamerRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxStrands: 8,
    maxBeads: 16,
    resolution: 256,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxStrands, 8);
  assert.equal(rig.maxBeads, 16);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.snapshot().strands, 8);
  assert.equal(rig.snapshot().beads, 16);

  const settings = rig.setSettings({
    seed: 7,
    sag: 1,
    tension: 1,
    dew: 1,
    sheen: 0.8,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.sag, 1);
  assert.equal(rig.tension, 1);
  assert.equal(rig.dew, 1);
  assert.equal(rig.sheen, 0.8);

  const web = rig.web();
  assert.equal(web.tier, 'low');
  assert.equal(web.seed, 7);
  assert.equal(web.requested, 8);
  assert.equal(web.count, 8);
  assert.equal(web.capped, false);
  assert.equal(web.maxStrands, 8);
  assert.equal(web.maxBeads, 16);
  assert.equal(web.resolution, 256);

  const beads = rig.beadField();
  assert.equal(beads.tier, 'low');
  assert.equal(beads.seed, 7);
  assert.equal(beads.sag, 1);
  assert.equal(beads.tension, 1);
  assert.equal(beads.dew, 1);
  assert.equal(beads.sheen, 0.8);
  assert.equal(beads.requested, 8);
  assert.equal(beads.count, 8);
  assert.equal(beads.capped, false);
  assert.equal(beads.beads.length, 16);

  const many = rig.beadField({ count: 70 });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 8);
  assert.equal(many.capped, true);
  assert.equal(many.beads.length, 16);

  const timed = rig.beadField({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  close(timed.meanBeadRadius, dewBeads({
    tier: 'low',
    count: 8,
    time: 1.5,
    seed: 7,
    sag: 1,
    tension: 1,
    dew: 1,
    sheen: 0.8,
  }).meanBeadRadius);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.strands, 8);
  assert.equal(reset.beads, 16);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, sheen: 0.25 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxStrands, 16);
  assert.equal(rig.maxBeads, 32);
  assert.equal(rig.seed, 9);
  assert.equal(rig.sheen, 0.25);
  assert.equal(rig.snapshot().strands, 12);
  assert.equal(rig.snapshot().beads, 24);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.web().tier, 'low');
  assert.throws(() => rig.beadField(null), TypeError);
  assert.throws(() => rig.beadField({ count: 'x' }), TypeError);
  assert.throws(() => rig.beadField({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('gossamerSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = gossamerSnippet();
  assert.equal(snippet.name, 'gossamer');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxStrands, 24);
  assert.equal(snippet.maxBeads, 48);
  assert.equal(snippet.resolution, 1024);
  assert.equal(snippet.sag, 0.45);
  assert.equal(snippet.tension, 0.6);
  assert.equal(snippet.dew, 0.5);
  assert.equal(snippet.sheen, 0.5);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, GOSSAMER_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    GOSSAMER_MAX_STRANDS: 24,
    GOSSAMER_MAX_BEADS: 48,
    GOSSAMER_RESOLUTION: 1024,
    GOSSAMER_SAG: 0.45,
    GOSSAMER_TENSION: 0.6,
    GOSSAMER_DEW: 0.5,
    GOSSAMER_SHEEN: 0.5,
    GOSSAMER_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uSag, { value: 0.45 });
  assert.deepEqual(snippet.uniforms.uTension, { value: 0.6 });
  assert.deepEqual(snippet.uniforms.uDew, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uSheen, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, GOSSAMER_GLSL);

  const positioned = gossamerSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.GOSSAMER_MAX_STRANDS, 8);
  assert.equal(positioned.defines.GOSSAMER_MAX_BEADS, 16);
  assert.equal(positioned.defines.GOSSAMER_RESOLUTION, 256);
  assert.equal(positioned.defines.GOSSAMER_SEED, 42);

  const updated = gossamerSnippet();
  updated.update(0.05, {
    seed: 2.9,
    sag: 99,
    tension: 99,
    dew: -99,
    sheen: 99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uSag.value, 1);
  assert.equal(updated.uniforms.uTension.value, 1);
  assert.equal(updated.uniforms.uDew.value, 0);
  assert.equal(updated.uniforms.uSheen.value, 1);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => gossamerSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => gossamerSnippet({ time: 'x' }), TypeError);
  assert.throws(() => gossamerSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => gossamerSnippet({ sag: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { sag: 'x' }), TypeError);
});

test('the gossamer snippet is MIT-marked and hash-pinned', () => {
  assert.equal(GOSSAMER_GLSL_SHA256, hashOf(GOSSAMER_GLSL));
  assert.match(GOSSAMER_GLSL, /^\/\/ Proscenium gossamer helper - MIT License/);
  assert.match(GOSSAMER_GLSL, /GOSSAMER_MAX_STRANDS/);
  assert.match(GOSSAMER_GLSL, /GOSSAMER_MAX_BEADS/);
  assert.match(GOSSAMER_GLSL, /GOSSAMER_RESOLUTION/);
  assert.match(GOSSAMER_GLSL, /uSeed/);
  assert.match(GOSSAMER_GLSL, /uSag/);
  assert.match(GOSSAMER_GLSL, /uTension/);
  assert.match(GOSSAMER_GLSL, /uDew/);
  assert.match(GOSSAMER_GLSL, /uSheen/);
  assert.match(GOSSAMER_GLSL, /uReducedMotion/);
});

test('the gossamer module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/gossamer/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveGossamerTier/);
  assert.match(source, /export function gossamerSettings/);
  assert.match(source, /export function webStrands/);
  assert.match(source, /export function dewBeads/);
  assert.match(source, /export function gossamerRamp/);
  assert.match(source, /export function createGossamerRig/);
  assert.match(source, /export function gossamerSnippet/);
  assert.match(source, /export const GOSSAMER_GLSL_SHA256/);
});
