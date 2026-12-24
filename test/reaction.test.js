import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  REACTION_GLSL,
  REACTION_GLSL_SHA256,
  createReactionRig,
  patternMask,
  reactionGrid,
  reactionSettings,
  reactionSnippet,
  resolveReactionTier,
  seedReaction,
  stepReaction,
} from '../src/reaction/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveReactionTier maps tiers to stable grid, iteration and resolution budgets', () => {
  assert.deepEqual(resolveReactionTier(), {
    quality: 'high',
    grid: 128,
    iterations: 16,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveReactionTier('medium'), {
    quality: 'medium',
    grid: 64,
    iterations: 10,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveReactionTier('low'), {
    quality: 'low',
    grid: 32,
    iterations: 4,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(resolveReactionTier({ tier: 'medium' }).grid, 64);
  assert.equal(resolveReactionTier({ quality: 'low' }).iterations, 4);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveReactionTier(tier).quality, 'low');
    assert.equal(resolveReactionTier(tier).grid, 32);
  }
  assert.equal(resolveReactionTier('unknown').quality, 'high');
  assert.notEqual(resolveReactionTier('high'), resolveReactionTier('high'));
});

test('reactionSettings validates and clamps feed, kill, diffusion, dt and threshold', () => {
  assert.deepEqual(reactionSettings(), {
    feed: 0.055,
    kill: 0.062,
    diffusionA: 1,
    diffusionB: 0.5,
    dt: 1,
    threshold: 0.3,
  });
  assert.deepEqual(reactionSettings({
    feed: 2,
    kill: -1,
    diffusionA: 9,
    diffusionB: -2,
    dt: 0,
    threshold: 5,
  }), {
    feed: 0.1,
    kill: 0,
    diffusionA: 2,
    diffusionB: 0,
    dt: 0.01,
    threshold: 1,
  });
  assert.deepEqual(reactionSettings({
    feed: -1,
    kill: 5,
    diffusionA: -1,
    diffusionB: 4,
    dt: 100,
    threshold: -1,
  }), {
    feed: 0,
    kill: 0.1,
    diffusionA: 0,
    diffusionB: 1,
    dt: 2,
    threshold: 0,
  });

  assert.throws(() => reactionSettings(null), TypeError);
  assert.throws(() => reactionSettings([]), TypeError);
  assert.throws(() => reactionSettings({ feed: '0.05' }), TypeError);
  assert.throws(() => reactionSettings({ feed: Number.NaN }), TypeError);
  assert.throws(() => reactionSettings({ kill: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => reactionSettings({ diffusionA: '1' }), TypeError);
  assert.throws(() => reactionSettings({ diffusionB: Number.NaN }), TypeError);
  assert.throws(() => reactionSettings({ dt: '1' }), TypeError);
  assert.throws(() => reactionSettings({ threshold: '0.3' }), TypeError);
});

test('reactionGrid builds a tier-aware ping-pong grid descriptor', () => {
  assert.deepEqual(reactionGrid(), {
    size: 128,
    cells: 16384,
    iterations: 16,
    resolutionScale: 1,
    seed: 1,
    feed: 0.055,
    kill: 0.062,
    diffusionA: 1,
    diffusionB: 0.5,
    dt: 1,
    threshold: 0.3,
  });
  assert.deepEqual(reactionGrid({ tier: 'medium' }), {
    size: 64,
    cells: 4096,
    iterations: 10,
    resolutionScale: 0.75,
    seed: 1,
    feed: 0.055,
    kill: 0.062,
    diffusionA: 1,
    diffusionB: 0.5,
    dt: 1,
    threshold: 0.3,
  });
  assert.deepEqual(reactionGrid({
    tier: 'low',
    size: 8,
    iterations: 3,
    seed: 7,
    feed: 0.04,
    kill: 0.05,
    diffusionA: 0.8,
    diffusionB: 0.4,
    dt: 0.5,
    threshold: 0.25,
  }), {
    size: 8,
    cells: 64,
    iterations: 3,
    resolutionScale: 0.5,
    seed: 7,
    feed: 0.04,
    kill: 0.05,
    diffusionA: 0.8,
    diffusionB: 0.4,
    dt: 0.5,
    threshold: 0.25,
  });
  assert.equal(reactionGrid({ tier: 'static' }).resolutionScale, 0.5);

  assert.throws(() => reactionGrid(null), TypeError);
  assert.throws(() => reactionGrid([]), TypeError);
  assert.throws(() => reactionGrid({ size: 1 }), TypeError);
  assert.throws(() => reactionGrid({ size: 8.5 }), TypeError);
  assert.throws(() => reactionGrid({ size: '8' }), TypeError);
  assert.throws(() => reactionGrid({ iterations: 0 }), TypeError);
  assert.throws(() => reactionGrid({ iterations: 2.5 }), TypeError);
  assert.throws(() => reactionGrid({ iterations: '2' }), TypeError);
  assert.throws(() => reactionGrid({ seed: -1 }), TypeError);
  assert.throws(() => reactionGrid({ seed: Number.NaN }), TypeError);
  assert.throws(() => reactionGrid({ feed: '0.05' }), TypeError);
});

test('seedReaction returns deterministic seeded A/B fields', () => {
  const seeded = seedReaction({ size: 8, seed: 3 });
  assert.equal(seeded.size, 8);
  assert.equal(seeded.cells, 64);
  assert.equal(seeded.seed, 3);
  assert.equal(seeded.a.length, 64);
  assert.equal(seeded.b.length, 64);
  assert.ok(seeded.a.every((entry) => entry === 1));
  assert.ok(seeded.b.every((entry) => entry === 0 || entry === 1));
  assert.ok(seeded.b.some((entry) => entry === 1));

  const again = seedReaction({ size: 8, seed: 3 });
  assert.deepEqual(again, seeded);
  assert.notEqual(again.a, seeded.a);
  assert.notEqual(again.b, seeded.b);
  assert.notDeepEqual(seedReaction({ size: 16, seed: 1 }).b, seedReaction({ size: 16, seed: 2 }).b);

  assert.throws(() => seedReaction(null), TypeError);
  assert.throws(() => seedReaction([]), TypeError);
  assert.throws(() => seedReaction({ size: 1 }), TypeError);
  assert.throws(() => seedReaction({ seed: -1 }), TypeError);
});

test('stepReaction applies a deterministic Gray-Scott ping-pong step without mutating input', () => {
  const flat = { size: 2, a: [1, 1, 1, 1], b: [0, 0, 0, 0] };
  assert.deepEqual(stepReaction(flat), {
    size: 2,
    cells: 4,
    a: [1, 1, 1, 1],
    b: [0, 0, 0, 0],
  });

  const seeded = seedReaction({ size: 8, seed: 1 });
  const aBefore = [...seeded.a];
  const bBefore = [...seeded.b];
  const next = stepReaction(seeded, {});
  assert.deepEqual(seeded.a, aBefore);
  assert.deepEqual(seeded.b, bBefore);
  assert.notEqual(next.a, seeded.a);
  assert.notEqual(next.b, seeded.b);
  assert.equal(next.size, 8);
  assert.equal(next.cells, 64);
  assert.equal(next.a.length, 64);
  assert.equal(next.b.length, 64);
  assert.notDeepEqual(next, seeded);
  for (const value of [...next.a, ...next.b]) {
    assert.ok(value >= 0 && value <= 1, `${value} stays in [0, 1]`);
  }

  const tuned = { feed: 0.04, kill: 0.05, diffusionA: 0.9, diffusionB: 0.4, dt: 0.5 };
  assert.deepEqual(stepReaction(next, tuned), stepReaction(next, tuned));
  const second = stepReaction(next, tuned);
  assert.notEqual(second.a, next.a);
  const third = stepReaction(second, tuned);
  assert.notDeepEqual(third, second);

  assert.throws(() => stepReaction(null), TypeError);
  assert.throws(() => stepReaction([]), TypeError);
  assert.throws(() => stepReaction({ size: 2, a: [1, 1, 1], b: [0, 0, 0, 0] }), TypeError);
  assert.throws(() => stepReaction({ size: 2, a: [1, 1, 1, 1] }), TypeError);
  assert.throws(() => stepReaction({ size: 2, a: [1, 1, 1, -1], b: [0, 0, 0, 0] }), TypeError);
  assert.throws(() => stepReaction({ size: 1, a: [1], b: [0] }), TypeError);
  assert.throws(() => stepReaction(flat, null), TypeError);
  assert.throws(() => stepReaction(flat, []), TypeError);
  assert.throws(() => stepReaction(flat, { feed: '0.05' }), TypeError);
  assert.throws(() => stepReaction(flat, { dt: Number.NaN }), TypeError);
});

test('patternMask thresholds the B field into a cellular mask with coverage', () => {
  const state = { size: 2, a: [1, 1, 1, 1], b: [0, 0.2, 0.3, 0.9] };
  assert.deepEqual(patternMask(state), {
    size: 2,
    cells: 4,
    threshold: 0.3,
    active: 2,
    coverage: 0.5,
    mask: [0, 0, 1, 1],
  });
  assert.deepEqual(patternMask(state, 0), {
    size: 2,
    cells: 4,
    threshold: 0,
    active: 4,
    coverage: 1,
    mask: [1, 1, 1, 1],
  });
  assert.deepEqual(patternMask(state, 2), {
    size: 2,
    cells: 4,
    threshold: 1,
    active: 0,
    coverage: 0,
    mask: [0, 0, 0, 0],
  });
  assert.deepEqual(patternMask(state, 0.5).mask, [0, 0, 0, 1]);

  assert.throws(() => patternMask(null), TypeError);
  assert.throws(() => patternMask({ size: 2, a: [1, 1, 1, 1], b: [0, 0] }), TypeError);
  assert.throws(() => patternMask(state, '0.3'), TypeError);
  assert.throws(() => patternMask(state, Number.NaN), TypeError);
});

test('createReactionRig steps, clamps iterations and reports snapshots', () => {
  const rig = createReactionRig({ tier: 'low', size: 8, seed: 2, speed: 20 });
  const initialMask = rig.pattern();
  const initial = rig.snapshot();
  assert.deepEqual(initial, {
    tier: 'low',
    size: 8,
    cells: 64,
    iterations: 4,
    resolutionScale: 0.5,
    seed: 2,
    feed: 0.055,
    kill: 0.062,
    diffusionA: 1,
    diffusionB: 0.5,
    dt: 1,
    threshold: 0.3,
    speed: 20,
    steps: 0,
    time: 0,
    reducedMotion: false,
    active: initialMask.active,
    coverage: initialMask.coverage,
    enabled: true,
  });
  assert.equal(initial.active, initialMask.active);
  close(initial.coverage, initialMask.active / 64);
  assert.equal(rig.grid, 8);
  assert.equal(rig.size, 8);
  assert.equal(rig.cells, 64);
  assert.equal(rig.iterations, 4);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.seed, 2);
  assert.equal(rig.feed, 0.055);
  assert.equal(rig.kill, 0.062);
  assert.equal(rig.diffusionA, 1);
  assert.equal(rig.diffusionB, 0.5);
  assert.equal(rig.dt, 1);
  assert.equal(rig.threshold, 0.3);
  assert.equal(rig.speed, 20);
  assert.equal(rig.steps, 0);
  assert.equal(rig.time, 0);
  assert.equal(rig.reducedMotion, false);
  assert.equal(rig.enabled, true);
  assert.deepEqual(rig.state(), rig.snapshot());

  const two = rig.step(2);
  assert.equal(two.steps, 2);
  assert.equal(two.time, 2);
  assert.notDeepEqual(rig.pattern(), initialMask);
  assert.equal(rig.steps, 2);
  const capped = rig.step(99);
  assert.equal(capped.steps, 6);
  assert.equal(capped.time, 6);
  assert.equal(capped.iterations, 4);
  const again = rig.step();
  assert.equal(again.steps, 7);
  assert.equal(again.time, 7);

  assert.throws(() => rig.step(0), TypeError);
  assert.throws(() => rig.step(-1), TypeError);
  assert.throws(() => rig.step(1.5), TypeError);
  assert.throws(() => rig.step('1'), TypeError);
  assert.throws(() => createReactionRig(null), TypeError);
  assert.throws(() => createReactionRig([]), TypeError);
  assert.throws(() => createReactionRig({ size: 1 }), TypeError);
  assert.throws(() => createReactionRig({ seed: -1 }), TypeError);
  assert.throws(() => createReactionRig({ speed: 0 }), TypeError);
  assert.throws(() => createReactionRig({ reducedMotion: 'yes' }), TypeError);
});

test('createReactionRig freezes a reduced-motion static pattern and resumes stepping', () => {
  const rig = createReactionRig({ tier: 'low', size: 8, seed: 2, speed: 20 });
  const initialMask = rig.pattern();
  rig.step(2);
  assert.notDeepEqual(rig.pattern(), initialMask);
  assert.deepEqual(rig.staticPattern(), initialMask);

  assert.equal(rig.setReducedMotion(true), true);
  assert.equal(rig.reducedMotion, true);
  assert.deepEqual(rig.pattern(), initialMask);
  assert.deepEqual(rig.pattern(), rig.staticPattern());
  const frozen = rig.step(3);
  assert.equal(frozen.steps, 2);
  assert.equal(frozen.time, 2);
  assert.equal(frozen.reducedMotion, true);
  assert.deepEqual(rig.pattern(), initialMask);

  const held = rig.update(0.05, { reducedMotion: true });
  assert.equal(held.steps, 2);
  assert.equal(held.time, 2);
  assert.equal(rig.pattern().active, initialMask.active);

  const resumed = rig.update(0.05, { reducedMotion: false });
  assert.equal(resumed.reducedMotion, false);
  assert.equal(resumed.steps, 3);
  assert.equal(resumed.time, 3);
  assert.notDeepEqual(rig.pattern(), initialMask);

  assert.throws(() => rig.setReducedMotion('no'), TypeError);
  assert.throws(() => rig.update(0.05, { reducedMotion: 1 }), TypeError);

  const alwaysStatic = createReactionRig({ tier: 'low', size: 8, reducedMotion: true });
  const before = alwaysStatic.steps;
  alwaysStatic.update(0.05);
  alwaysStatic.step(2);
  assert.equal(alwaysStatic.steps, before);
  assert.deepEqual(alwaysStatic.pattern(), alwaysStatic.staticPattern());
});

test('createReactionRig switches tiers, settings and seeds, and resets', () => {
  const rig = createReactionRig({ tier: 'low', size: 8, seed: 2, speed: 10 });
  rig.step(2);

  const lowTier = rig.setTier('low');
  assert.deepEqual(lowTier, {
    quality: 'low',
    grid: 32,
    iterations: 4,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(rig.steps, 0);
  assert.equal(rig.time, 0);

  const medium = rig.setTier('medium');
  assert.equal(medium.quality, 'medium');
  assert.equal(rig.iterations, 10);
  assert.equal(rig.resolutionScale, 0.75);
  assert.equal(rig.size, 8);

  const cfg = rig.setSettings({ feed: 0.04, kill: 0.05, threshold: 0.4 });
  assert.deepEqual(cfg, {
    feed: 0.04,
    kill: 0.05,
    diffusionA: 1,
    diffusionB: 0.5,
    dt: 1,
    threshold: 0.4,
  });
  assert.equal(rig.feed, 0.04);
  assert.equal(rig.kill, 0.05);
  assert.equal(rig.threshold, 0.4);
  assert.equal(rig.pattern().threshold, 0.4);

  assert.equal(rig.setSeed(5), 5);
  assert.equal(rig.seed, 5);
  assert.equal(rig.steps, 0);
  const expectedSeed = patternMask(seedReaction({ size: 8, seed: 5 }), 0.4);
  assert.deepEqual(rig.pattern(), expectedSeed);

  rig.step(1);
  const updated = rig.update(0.05, {
    tier: 'low',
    seed: 9,
    settings: { feed: 0.03 },
    kill: 0.06,
    diffusionA: 0.9,
    diffusionB: 0.4,
    dt: 0.5,
    threshold: 0.35,
  });
  assert.equal(updated.tier, 'low');
  assert.equal(updated.iterations, 4);
  assert.equal(updated.resolutionScale, 0.5);
  assert.equal(updated.seed, 9);
  assert.equal(updated.feed, 0.03);
  assert.equal(updated.kill, 0.06);
  assert.equal(updated.diffusionA, 0.9);
  assert.equal(updated.diffusionB, 0.4);
  assert.equal(updated.dt, 0.5);
  assert.equal(updated.threshold, 0.35);

  rig.step(1);
  const reset = rig.reset();
  assert.equal(reset.steps, 0);
  assert.equal(reset.time, 0);
  assert.equal(reset.seed, 9);
  assert.deepEqual(rig.pattern(), patternMask(seedReaction({
    size: 8,
    seed: 9,
    feed: 0.03,
    kill: 0.06,
    diffusionA: 0.9,
    diffusionB: 0.4,
    dt: 0.5,
    threshold: 0.35,
  }), 0.35));

  const auto = createReactionRig({ tier: 'low' });
  assert.equal(auto.size, 32);
  assert.equal(auto.iterations, 4);
  const larger = auto.setTier('medium');
  assert.equal(larger.grid, 64);
  assert.equal(auto.size, 64);
  assert.equal(auto.cells, 4096);
  assert.equal(auto.iterations, 10);

  const snippet = rig.snippet({ feed: 0.02 });
  assert.equal(snippet.name, 'reaction');
  assert.equal(snippet.feed, 0.02);
  assert.equal(snippet.defines.GRID_SIZE, 32);
  assert.equal(snippet.uniforms.uFeed.value, 0.02);
  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.snippet([]), TypeError);

  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.setSettings([]), TypeError);
  assert.throws(() => rig.setSettings({ feed: '0.04' }), TypeError);
  assert.throws(() => rig.setSeed(-1), TypeError);
  assert.throws(() => rig.setSeed('5'), TypeError);
  assert.throws(() => rig.update(-0.01), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, null), TypeError);
  assert.throws(() => rig.update(0.016, []), TypeError);
  assert.throws(() => rig.update(0.016, { settings: [] }), TypeError);
  assert.throws(() => rig.update(0.016, { feed: '0.04' }), TypeError);
  assert.throws(() => rig.update(0.016, { seed: -1 }), TypeError);
});

test('reactionSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(REACTION_GLSL_SHA256, hashOf(REACTION_GLSL));
  assert.match(REACTION_GLSL, /MIT License/);
  const snippet = reactionSnippet();
  assert.equal(snippet.name, 'reaction');
  assert.equal(snippet.fragment, REACTION_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, REACTION_GLSL_SHA256);
  assert.deepEqual(snippet.defines, { GRID_SIZE: 128, REACTION_ITERATIONS: 16 });
  assert.equal(snippet.grid, 128);
  assert.equal(snippet.iterations, 16);
  assert.equal(snippet.resolutionScale, 1);
  assert.equal(snippet.feed, 0.055);
  assert.equal(snippet.kill, 0.062);
  assert.equal(snippet.diffusionA, 1);
  assert.equal(snippet.diffusionB, 0.5);
  assert.equal(snippet.dt, 1);
  assert.equal(snippet.threshold, 0.3);
  assert.deepEqual(snippet.texel, [1, 1]);
  assert.equal(snippet.uniforms.tStateA.value, null);
  assert.equal(snippet.uniforms.tStateB.value, null);
  assert.deepEqual(snippet.uniforms.uTexel.value, [1, 1]);
  assert.equal(snippet.uniforms.uFeed.value, 0.055);
  assert.equal(snippet.uniforms.uKill.value, 0.062);
  assert.equal(snippet.uniforms.uDiffusionA.value, 1);
  assert.equal(snippet.uniforms.uDiffusionB.value, 0.5);
  assert.equal(snippet.uniforms.uDt.value, 1);
  assert.equal(snippet.uniforms.uThreshold.value, 0.3);

  assert.match(snippet.fragment, /uniform sampler2D tStateA;/);
  assert.match(snippet.fragment, /uniform sampler2D tStateB;/);
  assert.match(snippet.fragment, /uniform vec2 uTexel;/);
  assert.match(snippet.fragment, /uniform float uFeed;/);
  assert.match(snippet.fragment, /uniform float uKill;/);
  assert.match(snippet.fragment, /uniform float uDiffusionA;/);
  assert.match(snippet.fragment, /uniform float uDiffusionB;/);
  assert.match(snippet.fragment, /uniform float uDt;/);
  assert.match(snippet.fragment, /uniform float uThreshold;/);
  assert.match(snippet.fragment, /float reaction = a \* b \* b;/);
  assert.match(snippet.fragment, /float cell = step\(uThreshold, nextB\);/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(clamp\(nextA, 0\.0, 1\.0\), clamp\(nextB, 0\.0, 1\.0\), cell, 1\.0\);/);

  const low = reactionSnippet({
    tier: 'low',
    feed: 2,
    kill: -1,
    diffusionA: 5,
    diffusionB: -2,
    dt: 0,
    threshold: 3,
    texel: [2, 3],
  });
  assert.deepEqual(low.defines, { GRID_SIZE: 32, REACTION_ITERATIONS: 4 });
  assert.equal(low.grid, 32);
  assert.equal(low.iterations, 4);
  assert.equal(low.resolutionScale, 0.5);
  assert.equal(low.feed, 0.1);
  assert.equal(low.kill, 0);
  assert.equal(low.diffusionA, 2);
  assert.equal(low.diffusionB, 0);
  assert.equal(low.dt, 0.01);
  assert.equal(low.threshold, 1);
  assert.deepEqual(low.texel, [2, 3]);
  assert.equal(low.uniforms.uFeed.value, 0.1);
  assert.equal(low.uniforms.uKill.value, 0);
  assert.equal(low.uniforms.uDiffusionA.value, 2);
  assert.equal(low.uniforms.uDiffusionB.value, 0);
  assert.equal(low.uniforms.uDt.value, 0.01);
  assert.equal(low.uniforms.uThreshold.value, 1);
  assert.deepEqual(low.uniforms.uTexel.value, [2, 3]);

  const medium = reactionSnippet({ tier: 'medium' });
  assert.deepEqual(medium.defines, { GRID_SIZE: 64, REACTION_ITERATIONS: 10 });
  assert.equal(medium.resolutionScale, 0.75);
  assert.equal(medium.feed, 0.055);
  assert.equal(medium.kill, 0.062);

  const uniformRef = snippet.uniforms.uFeed;
  snippet.update(0.016, {
    feed: 0.03,
    kill: 0.04,
    diffusionA: 0.8,
    diffusionB: 0.3,
    dt: 0.5,
    threshold: 0.5,
    texel: [4, 4],
  });
  assert.equal(snippet.uniforms.uFeed, uniformRef);
  assert.equal(snippet.uniforms.uFeed.value, 0.03);
  assert.equal(snippet.uniforms.uKill.value, 0.04);
  assert.equal(snippet.uniforms.uDiffusionA.value, 0.8);
  assert.equal(snippet.uniforms.uDiffusionB.value, 0.3);
  assert.equal(snippet.uniforms.uDt.value, 0.5);
  assert.equal(snippet.uniforms.uThreshold.value, 0.5);
  assert.deepEqual(snippet.uniforms.uTexel.value, [4, 4]);
  assert.equal(snippet.update(0, null), undefined);

  snippet.update(0, { feed: 99, kill: 99, diffusionA: 99, diffusionB: 99, dt: 99, threshold: 99 });
  assert.equal(snippet.uniforms.uFeed.value, 0.1);
  assert.equal(snippet.uniforms.uKill.value, 0.1);
  assert.equal(snippet.uniforms.uDiffusionA.value, 2);
  assert.equal(snippet.uniforms.uDiffusionB.value, 1);
  assert.equal(snippet.uniforms.uDt.value, 2);
  assert.equal(snippet.uniforms.uThreshold.value, 1);

  assert.throws(() => reactionSnippet(null), TypeError);
  assert.throws(() => reactionSnippet([]), TypeError);
  assert.throws(() => reactionSnippet({ feed: '0.05' }), TypeError);
  assert.throws(() => reactionSnippet({ kill: Number.NaN }), TypeError);
  assert.throws(() => reactionSnippet({ diffusionA: '1' }), TypeError);
  assert.throws(() => reactionSnippet({ diffusionB: Number.NaN }), TypeError);
  assert.throws(() => reactionSnippet({ dt: '1' }), TypeError);
  assert.throws(() => reactionSnippet({ threshold: '0.3' }), TypeError);
  assert.throws(() => reactionSnippet({ texel: [1] }), TypeError);
  assert.throws(() => reactionSnippet({ texel: [0, 1] }), TypeError);
  assert.throws(() => snippet.update(-1, { feed: 1 }), TypeError);
  assert.throws(() => snippet.update(Number.NaN, { feed: 1 }), TypeError);
  assert.throws(() => snippet.update(0, []), TypeError);
  assert.throws(() => snippet.update(0, { feed: 'x' }), TypeError);
  assert.throws(() => snippet.update(0, { kill: 'x' }), TypeError);
  assert.throws(() => snippet.update(0, { diffusionA: 'x' }), TypeError);
  assert.throws(() => snippet.update(0, { diffusionB: 'x' }), TypeError);
  assert.throws(() => snippet.update(0, { dt: 'x' }), TypeError);
  assert.throws(() => snippet.update(0, { threshold: 'x' }), TypeError);
  assert.throws(() => snippet.update(0, { texel: [1, '2'] }), TypeError);
});

test('the reaction module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/reaction/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
