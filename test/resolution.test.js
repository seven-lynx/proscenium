import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  RESOLUTION_GLSL,
  RESOLUTION_GLSL_SHA256,
  adaptScale,
  createResolutionRig,
  frameBudget,
  resolutionSettings,
  resolutionSnippet,
  resolveResolutionTier,
  scaledSize,
} from '../src/resolution/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveResolutionTier maps tiers to stable scale, frame and pixel budgets', () => {
  assert.deepEqual(resolveResolutionTier(), {
    quality: 'high',
    minScale: 0.5,
    maxScale: 1,
    targetMs: 8,
    maxMs: 12,
    window: 30,
    step: 0.1,
    maxPixels: 4000000,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveResolutionTier('medium'), {
    quality: 'medium',
    minScale: 0.35,
    maxScale: 0.75,
    targetMs: 10,
    maxMs: 15,
    window: 24,
    step: 0.1,
    maxPixels: 2500000,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveResolutionTier('low'), {
    quality: 'low',
    minScale: 0.25,
    maxScale: 0.5,
    targetMs: 12,
    maxMs: 18,
    window: 16,
    step: 0.125,
    maxPixels: 1200000,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(resolveResolutionTier({ tier: 'medium' }).maxScale, 0.75);
  assert.equal(resolveResolutionTier({ quality: 'low' }).window, 16);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveResolutionTier(tier).quality, 'low');
  }
  assert.equal(resolveResolutionTier('unknown').quality, 'high');
  assert.notEqual(resolveResolutionTier('high'), resolveResolutionTier('high'));
});

test('resolutionSettings validates, clamps and sorts the descriptor', () => {
  assert.deepEqual(resolutionSettings(), {
    minScale: 0.25,
    maxScale: 1,
    targetMs: 8,
    maxMs: 12,
    hysteresis: 0.1,
    step: 0.1,
  });
  assert.deepEqual(resolutionSettings({
    minScale: 0,
    maxScale: 3,
    targetMs: -5,
    maxMs: 500,
    hysteresis: 2,
    step: 0,
  }), {
    minScale: 0.1,
    maxScale: 1,
    targetMs: 1,
    maxMs: 100,
    hysteresis: 0.5,
    step: 0.01,
  });
  assert.deepEqual(resolutionSettings({ minScale: 0.8, maxScale: 0.2 }), {
    minScale: 0.2,
    maxScale: 0.8,
    targetMs: 8,
    maxMs: 12,
    hysteresis: 0.1,
    step: 0.1,
  });
  assert.equal(resolutionSettings({ targetMs: 20, maxMs: 5 }).maxMs, 20);
  assert.equal(resolutionSettings({ targetMs: 10, maxMs: 15 }).maxMs, 15);

  assert.throws(() => resolutionSettings(null), TypeError);
  assert.throws(() => resolutionSettings([]), TypeError);
  assert.throws(() => resolutionSettings({ minScale: '0.5' }), TypeError);
  assert.throws(() => resolutionSettings({ maxScale: Number.NaN }), TypeError);
  assert.throws(() => resolutionSettings({ targetMs: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => resolutionSettings({ maxMs: '12' }), TypeError);
  assert.throws(() => resolutionSettings({ hysteresis: '0.1' }), TypeError);
  assert.throws(() => resolutionSettings({ step: Number.NaN }), TypeError);
});

test('frameBudget classifies frames against the target and max budget', () => {
  assert.deepEqual(frameBudget(6), {
    frameMs: 6,
    targetMs: 8,
    maxMs: 12,
    status: 'under',
    headroom: 0.25,
  });
  assert.deepEqual(frameBudget(8), {
    frameMs: 8,
    targetMs: 8,
    maxMs: 12,
    status: 'ok',
    headroom: 0,
  });
  assert.equal(frameBudget(12).status, 'ok');
  assert.equal(frameBudget(12).headroom, -0.5);
  assert.equal(frameBudget(12.1).status, 'over');
  close(frameBudget(12.1).headroom, -0.5125);
  assert.equal(frameBudget(20).headroom, -1);
  assert.equal(frameBudget(0).status, 'under');
  assert.equal(frameBudget(0).headroom, 1);

  const custom = { targetMs: 10, maxMs: 20, hysteresis: 0.25 };
  assert.equal(frameBudget(7.5, custom).status, 'ok');
  assert.equal(frameBudget(7.49, custom).status, 'under');
  assert.equal(frameBudget(15, custom).status, 'ok');
  assert.equal(frameBudget(20, custom).status, 'ok');
  assert.equal(frameBudget(20.01, custom).status, 'over');
  assert.equal(frameBudget(50, custom).headroom, -1);

  assert.throws(() => frameBudget(-1), TypeError);
  assert.throws(() => frameBudget('8'), TypeError);
  assert.throws(() => frameBudget(Number.NaN), TypeError);
  assert.throws(() => frameBudget(Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => frameBudget(8, null), TypeError);
});

test('adaptScale steps down over budget, steps up under budget and clamps to bounds', () => {
  assert.equal(adaptScale(1, 20), 0.9);
  assert.equal(adaptScale(0.5, 20), 0.4);
  assert.equal(adaptScale(0.25, 20), 0.25);
  assert.equal(adaptScale(0.95, 20), 0.85);
  assert.equal(adaptScale(0.5, 4), 0.6);
  assert.equal(adaptScale(0.95, 4), 1);
  assert.equal(adaptScale(0.5, 8), 0.5);
  assert.equal(adaptScale(2, 8), 1);
  assert.equal(adaptScale(0.05, 8), 0.25);

  const custom = { minScale: 0.5, maxScale: 0.8, step: 0.05 };
  assert.equal(adaptScale(1, 20, custom), 0.8);
  assert.equal(adaptScale(0.8, 20, custom), 0.75);
  assert.equal(adaptScale(0.52, 4, custom), 0.5700000000000001);
  assert.equal(adaptScale(0.79, 4, custom), 0.8);
  assert.equal(adaptScale(0.6, 9, { targetMs: 10, maxMs: 20, hysteresis: 0.1, step: 0.05 }), 0.6);
  assert.throws(() => adaptScale(-1, 8), TypeError);
  assert.throws(() => adaptScale('0.5', 8), TypeError);
  assert.throws(() => adaptScale(0.5, -1), TypeError);
  assert.throws(() => adaptScale(0.5, 8, null), TypeError);
});

test('scaledSize grows and shrinks by scale and caps the pixel count', () => {
  assert.deepEqual(scaledSize(1000, 500), [1000, 500]);
  assert.deepEqual(scaledSize(1000, 500, 0.5), [500, 250]);
  assert.deepEqual(scaledSize(1001, 501, 0.5), [501, 251]);
  assert.deepEqual(scaledSize(1000, 1000, 1, { maxPixels: 250000 }), [500, 500]);
  assert.deepEqual(scaledSize(4000, 3000, 1, { maxPixels: 1000000 }), [1154, 866]);
  assert.deepEqual(scaledSize(10, 10, 0.01), [1, 1]);
  assert.deepEqual(scaledSize(100, 100, 1, { maxPixels: 1 }), [1, 1]);
  assert.deepEqual(scaledSize(10, 100, 1, { maxPixels: 10 }), [1, 10]);
  assert.deepEqual(scaledSize(100, 10, 1, { maxPixels: 10 }), [10, 1]);
  assert.deepEqual(scaledSize(3, 100, 1, { maxPixels: 5 }), [1, 5]);

  for (const [width, height, scale, cap] of [
    [1920, 1080, 1, 4000000],
    [2560, 1440, 0.75, 2500000],
    [1280, 720, 0.5, 1200000],
    [333, 777, 0.33, 90000],
  ]) {
    const [outW, outH] = scaledSize(width, height, scale, { maxPixels: cap });
    assert.ok(outW >= 1 && outH >= 1, 'both dimensions stay at least 1');
    assert.ok(outW * outH <= cap, `${outW}x${outH} stays within ${cap}`);
  }

  assert.throws(() => scaledSize(0, 10), TypeError);
  assert.throws(() => scaledSize(10, -1), TypeError);
  assert.throws(() => scaledSize(10, 10, 0), TypeError);
  assert.throws(() => scaledSize('10', 10), TypeError);
  assert.throws(() => scaledSize(10, Number.NaN), TypeError);
  assert.throws(() => scaledSize(10, 10, 1, null), TypeError);
  assert.throws(() => scaledSize(10, 10, 1, { maxPixels: 0 }), TypeError);
  assert.throws(() => scaledSize(10, 10, 1, { maxPixels: '1' }), TypeError);
});

test('createResolutionRig eases the scale toward the governed target', () => {
  const rig = createResolutionRig({ scale: 1, ease: 6 });
  assert.equal(rig.tier, 'high');
  assert.equal(rig.minScale, 0.5);
  assert.equal(rig.maxScale, 1);
  assert.equal(rig.targetMs, 8);
  assert.equal(rig.maxMs, 12);
  assert.equal(rig.hysteresis, 0.1);
  assert.equal(rig.step, 0.1);
  assert.equal(rig.window, 30);
  assert.equal(rig.maxPixels, 4000000);
  assert.equal(rig.resolutionScale, 1);
  assert.equal(rig.enabled, true);
  assert.equal(rig.scale, 1);
  assert.equal(rig.target, 1);
  assert.equal(rig.staticScale, 1);
  assert.equal(rig.frameMs, 0);
  assert.equal(rig.samples, 0);
  assert.equal(rig.reducedMotion, false);
  assert.deepEqual(rig.settings(), resolutionSettings());
  assert.equal(rig.budget(20).status, 'over');

  const alpha = 1 - Math.exp(-6 * 0.05);
  const first = rig.update(0.1, 20);
  assert.equal(rig.target, 0.9);
  assert.equal(rig.samples, 1);
  assert.equal(rig.frameMs, 20);
  close(first, 1 + (0.9 - 1) * alpha);
  close(rig.scale, first);

  const second = rig.update(0.1, 30);
  assert.equal(rig.target, 0.8);
  assert.equal(rig.samples, 2);
  close(second, first + (0.8 - first) * alpha);
  close(rig.scale, second);

  const up = rig.update(0.1, 4);
  assert.equal(rig.target, 0.9);
  assert.equal(rig.samples, 3);
  close(up, second + (0.9 - second) * alpha);

  const hold = rig.update(0.1, 8);
  assert.equal(rig.target, 0.9);
  assert.equal(rig.samples, 4);
  close(hold, up + (0.9 - up) * alpha);

  const clamped = rig.update(0.1, 30);
  assert.equal(rig.target, 0.8);
  close(clamped, hold + (0.8 - hold) * alpha);

  const sampled = createResolutionRig();
  assert.equal(sampled.sample(20), 0.9);
  assert.equal(sampled.frameMs, 20);
  assert.equal(sampled.samples, 1);
  assert.equal(sampled.sample(4), 1);
  assert.equal(sampled.sample(8), 1);
  assert.equal(sampled.sample(30), 0.9);
  assert.equal(sampled.samples, 4);
  assert.equal(sampled.update(0, null), sampled.scale);
});

test('createResolutionRig holds the locked scale under reduced motion and switches tiers', () => {
  const rig = createResolutionRig({ scale: 1, staticScale: 0.6, ease: 6 });
  assert.equal(rig.staticScale, 0.6);
  rig.update(0.1, 20);
  assert.equal(rig.target, 0.9);
  assert.ok(rig.scale < 1 && rig.scale > 0.9);

  const locked = rig.update(0.1, 20, { reducedMotion: true });
  assert.equal(rig.reducedMotion, true);
  assert.equal(locked, 0.6);
  assert.equal(rig.scale, 0.6);
  assert.equal(rig.target, 0.6);
  assert.equal(rig.samples, 1);
  assert.equal(rig.frameMs, 20);

  rig.update(0.1, 4);
  assert.equal(rig.scale, 0.6);
  assert.equal(rig.target, 0.6);
  assert.equal(rig.frameMs, 4);
  assert.equal(rig.samples, 1);

  const unlocked = rig.update(0.1, 4, { reducedMotion: false });
  assert.equal(rig.reducedMotion, false);
  assert.equal(rig.target, 0.7);
  assert.equal(rig.samples, 2);
  assert.ok(unlocked > 0.6 && unlocked < 0.7);

  const tiered = createResolutionRig();
  tiered.setTier('medium');
  assert.equal(tiered.tier, 'medium');
  assert.equal(tiered.minScale, 0.35);
  assert.equal(tiered.maxScale, 0.75);
  assert.equal(tiered.window, 24);
  assert.equal(tiered.maxPixels, 2500000);
  assert.equal(tiered.resolutionScale, 0.75);
  assert.equal(tiered.scale, 0.75);
  assert.equal(tiered.target, 0.75);
  assert.deepEqual(tiered.snippet().defines, {
    RESOLUTION_MIN_SCALE: 0.35,
    RESOLUTION_MAX_SCALE: 0.75,
    RESOLUTION_WINDOW: 24,
    RESOLUTION_MAX_PIXELS: 2500000,
  });

  tiered.update(0, null, { tier: 'low' });
  assert.equal(tiered.tier, 'low');
  assert.equal(tiered.minScale, 0.25);
  assert.equal(tiered.maxScale, 0.5);
  assert.equal(tiered.window, 16);
  assert.equal(tiered.maxPixels, 1200000);
  assert.equal(tiered.resolutionScale, 0.5);
  assert.equal(tiered.scale, 0.5);
  assert.equal(tiered.target, 0.5);
  assert.equal(tiered.snippet().scale, 0.5);
  assert.deepEqual(tiered.size(4000, 3000), [1264, 948]);

  const sized = createResolutionRig({ tier: 'low', scale: 0.5 });
  assert.deepEqual(sized.size(1000, 500), [500, 250]);
  const [capW, capH] = sized.size(4000, 3000);
  assert.ok(capW * capH <= sized.maxPixels, `${capW}x${capH} stays within the tier cap`);

  const defaults = createResolutionRig({ scale: 0.8 });
  assert.equal(defaults.staticScale, 0.8);
  defaults.setTier('low');
  assert.equal(defaults.staticScale, 0.5);

  const adjusted = createResolutionRig();
  adjusted.setSettings({
    minScale: 0.6,
    maxScale: 0.8,
    targetMs: 10,
    maxMs: 20,
    hysteresis: 0.2,
    step: 0.05,
  });
  assert.deepEqual(adjusted.settings(), {
    minScale: 0.6,
    maxScale: 0.8,
    targetMs: 10,
    maxMs: 20,
    hysteresis: 0.2,
    step: 0.05,
  });
  assert.equal(adjusted.minScale, 0.6);
  assert.equal(adjusted.maxScale, 0.8);
  assert.equal(adjusted.targetMs, 10);
  assert.equal(adjusted.maxMs, 20);
  assert.equal(adjusted.hysteresis, 0.2);
  assert.equal(adjusted.step, 0.05);
  assert.equal(adjusted.scale, 0.8);
  assert.equal(adjusted.target, 0.8);
  assert.equal(adjusted.setTarget(2), 0.8);
  assert.equal(adjusted.setTarget(0.1), 0.6);
  assert.equal(adjusted.sample(30), 0.6);
  assert.equal(adjusted.sample(2), 0.65);
});

test('createResolutionRig snippet and invalid inputs', () => {
  const rig = createResolutionRig({ scale: 0.75, ease: 4 });
  const snippet = rig.snippet();
  assert.equal(snippet.name, 'resolution');
  assert.equal(snippet.scale, rig.scale);
  assert.equal(snippet.uniforms.uScale.value, rig.scale);
  assert.equal(snippet.uniforms.uTargetMs.value, 8);
  assert.equal(snippet.uniforms.uMaxMs.value, 12);

  const overridden = rig.snippet({ scale: 0.5, frameMs: 20 });
  assert.equal(overridden.scale, 0.5);
  assert.equal(overridden.frameMs, 20);
  assert.equal(overridden.uniforms.uScale.value, 0.5);
  assert.equal(overridden.uniforms.uFrameMs.value, 20);

  assert.throws(() => createResolutionRig(null), TypeError);
  assert.throws(() => createResolutionRig([]), TypeError);
  assert.throws(() => createResolutionRig({ scale: '1' }), TypeError);
  assert.throws(() => createResolutionRig({ ease: 0 }), TypeError);
  assert.throws(() => createResolutionRig({ staticScale: Number.NaN }), TypeError);
  assert.throws(() => createResolutionRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createResolutionRig({ settings: null }), TypeError);
  assert.throws(() => rig.update(-1, null), TypeError);
  assert.throws(() => rig.update(0.1, 'fast'), TypeError);
  assert.throws(() => rig.update(0.1, null, null), TypeError);
  assert.throws(() => rig.update(0.1, 20, { reducedMotion: 1 }), TypeError);
  assert.throws(() => rig.setTarget('0.5'), TypeError);
  assert.throws(() => rig.setTarget(Number.NaN), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.budget(-1), TypeError);
  assert.throws(() => rig.size(0, 10), TypeError);
  assert.throws(() => rig.size(10, Number.NaN), TypeError);
});

test('resolutionSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(RESOLUTION_GLSL_SHA256, hashOf(RESOLUTION_GLSL));
  assert.match(RESOLUTION_GLSL, /MIT License/);
  const snippet = resolutionSnippet();
  assert.equal(snippet.name, 'resolution');
  assert.equal(snippet.fragment, RESOLUTION_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, RESOLUTION_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    RESOLUTION_MIN_SCALE: 0.5,
    RESOLUTION_MAX_SCALE: 1,
    RESOLUTION_WINDOW: 30,
    RESOLUTION_MAX_PIXELS: 4000000,
  });
  assert.equal(snippet.minScale, 0.5);
  assert.equal(snippet.maxScale, 1);
  assert.equal(snippet.targetMs, 8);
  assert.equal(snippet.maxMs, 12);
  assert.equal(snippet.hysteresis, 0.1);
  assert.equal(snippet.step, 0.1);
  assert.equal(snippet.scale, 1);
  assert.equal(snippet.frameMs, 0);
  assert.deepEqual(snippet.texel, [0.001, 0.001]);
  assert.equal(snippet.window, 30);
  assert.equal(snippet.maxPixels, 4000000);
  assert.equal(snippet.resolutionScale, 1);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.uniforms.uScene.value, null);
  assert.equal(snippet.uniforms.uScale.value, 1);
  assert.equal(snippet.uniforms.uTargetMs.value, 8);
  assert.equal(snippet.uniforms.uMaxMs.value, 12);
  assert.equal(snippet.uniforms.uFrameMs.value, 0);
  assert.deepEqual(snippet.uniforms.uTexel.value, [0.001, 0.001]);

  assert.match(snippet.fragment, /uniform sampler2D uScene;/);
  assert.match(snippet.fragment, /uniform float uScale;/);
  assert.match(snippet.fragment, /uniform float uTargetMs;/);
  assert.match(snippet.fragment, /uniform float uMaxMs;/);
  assert.match(snippet.fragment, /uniform float uFrameMs;/);
  assert.match(snippet.fragment, /uniform vec2 uTexel;/);

  const custom = resolutionSnippet({
    tier: 'low',
    minScale: 0.3,
    maxScale: 0.45,
    targetMs: 12,
    maxMs: 20,
    hysteresis: 0.2,
    step: 0.05,
    scale: 0.9,
    frameMs: 20,
    texel: [0.002, 0.004],
  });
  assert.deepEqual(custom.defines, {
    RESOLUTION_MIN_SCALE: 0.3,
    RESOLUTION_MAX_SCALE: 0.45,
    RESOLUTION_WINDOW: 16,
    RESOLUTION_MAX_PIXELS: 1200000,
  });
  assert.equal(custom.minScale, 0.3);
  assert.equal(custom.maxScale, 0.45);
  assert.equal(custom.scale, 0.45);
  assert.equal(custom.frameMs, 20);
  assert.equal(custom.hysteresis, 0.2);
  assert.equal(custom.step, 0.05);
  assert.deepEqual(custom.texel, [0.002, 0.004]);
  assert.equal(custom.uniforms.uScale.value, 0.45);
  assert.equal(custom.uniforms.uFrameMs.value, 20);
  assert.equal(custom.uniforms.uTargetMs.value, 12);
  assert.equal(custom.uniforms.uMaxMs.value, 20);
  assert.deepEqual(custom.uniforms.uTexel.value, [0.002, 0.004]);

  custom.update(0.016, {
    scale: 0.9,
    frameMs: 4,
    targetMs: 15,
    maxMs: 10,
    texel: [0.01, 0.02],
    scene: {},
  });
  assert.equal(custom.uniforms.uScale.value, 0.45);
  assert.equal(custom.uniforms.uFrameMs.value, 4);
  assert.equal(custom.uniforms.uTargetMs.value, 15);
  assert.equal(custom.uniforms.uMaxMs.value, 15);
  assert.deepEqual(custom.uniforms.uTexel.value, [0.01, 0.02]);
  assert.deepEqual(custom.uniforms.uScene.value, {});
  custom.update(0, {});
  custom.update(0, null);

  assert.throws(() => resolutionSnippet(null), TypeError);
  assert.throws(() => resolutionSnippet([]), TypeError);
  assert.throws(() => resolutionSnippet({ minScale: '0.5' }), TypeError);
  assert.throws(() => resolutionSnippet({ maxScale: Number.NaN }), TypeError);
  assert.throws(() => resolutionSnippet({ targetMs: '8' }), TypeError);
  assert.throws(() => resolutionSnippet({ maxMs: Number.NaN }), TypeError);
  assert.throws(() => resolutionSnippet({ hysteresis: '0.1' }), TypeError);
  assert.throws(() => resolutionSnippet({ step: Number.NaN }), TypeError);
  assert.throws(() => resolutionSnippet({ scale: '1' }), TypeError);
  assert.throws(() => resolutionSnippet({ frameMs: -1 }), TypeError);
  assert.throws(() => resolutionSnippet({ texel: 'grid' }), TypeError);
  assert.throws(() => resolutionSnippet({ texel: [1] }), TypeError);
  assert.throws(() => resolutionSnippet({ texel: [1, '0'] }), TypeError);
  assert.throws(() => resolutionSnippet({ texel: [1, 0] }), TypeError);
  assert.throws(() => resolutionSnippet({ scene: 'canvas' }), TypeError);
  assert.throws(() => custom.update(-1, {}), TypeError);
  assert.throws(() => custom.update(0, 'args'), TypeError);
  assert.throws(() => custom.update(0, { scale: '0.5' }), TypeError);
  assert.throws(() => custom.update(0, { targetMs: '0' }), TypeError);
  assert.throws(() => custom.update(0, { maxMs: '12' }), TypeError);
  assert.throws(() => custom.update(0, { frameMs: Number.NaN }), TypeError);
  assert.throws(() => custom.update(0, { texel: [1] }), TypeError);
  assert.throws(() => custom.update(0, { scene: 'canvas' }), TypeError);
});
