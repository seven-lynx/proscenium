import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  SOFT_GLSL,
  SOFT_GLSL_SHA256,
  createSoftRig,
  nearFade,
  resolveSoftTier,
  softFade,
  softSnippet,
} from '../src/softparticles/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveSoftTier maps tiers to stable particle, softness and near-fade budgets', () => {
  assert.deepEqual(resolveSoftTier(), {
    quality: 'high',
    particles: 4096,
    softness: 1.0,
    nearFade: 0.25,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.deepEqual(resolveSoftTier('medium'), {
    quality: 'medium',
    particles: 2048,
    softness: 0.75,
    nearFade: 0.5,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.deepEqual(resolveSoftTier('low'), {
    quality: 'low',
    particles: 512,
    softness: 0.5,
    nearFade: 1.0,
    resolutionScale: 0.25,
    enabled: true,
  });
  assert.equal(resolveSoftTier({ tier: 'medium' }).particles, 2048);
  assert.equal(resolveSoftTier({ quality: 'low' }).nearFade, 1.0);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveSoftTier(tier).quality, 'low');
  }
  assert.equal(resolveSoftTier('unknown').quality, 'high');
  assert.notEqual(resolveSoftTier('high'), resolveSoftTier('high'));
});

test('softFade clamps the depth-intersection fade between particle and scene depth', () => {
  assert.equal(softFade(2, 3), 1);
  assert.equal(softFade(2, 3, 1), 1);
  close(softFade(2, 2.5), 0.5);
  assert.equal(softFade(3, 2), 0);
  assert.equal(softFade(2, 2), 0);
  assert.equal(softFade(0, 0.25, 1), 0.25);
  assert.equal(softFade(0, 10, 2), 1);
  assert.equal(softFade(1, 1, 5), 0);
  assert.equal(softFade(0, 1, 2), 0.5);
  assert.equal(softFade(2, 0, 1), 0);
  assert.equal(softFade(5, 5.5, 2), 0.25);

  assert.throws(() => softFade(-0.1, 1), TypeError);
  assert.throws(() => softFade(1, -0.1), TypeError);
  assert.throws(() => softFade('1', 2), TypeError);
  assert.throws(() => softFade(1, '2'), TypeError);
  assert.throws(() => softFade(Number.NaN, 2), TypeError);
  assert.throws(() => softFade(1, Infinity), TypeError);
  assert.throws(() => softFade(1, 2, 0), TypeError);
  assert.throws(() => softFade(1, 2, -1), TypeError);
  assert.throws(() => softFade(1, 2, '1'), TypeError);
  assert.throws(() => softFade(1, 2, null), TypeError);
});

test('nearFade clamps the near-camera fade between near and near plus range', () => {
  assert.equal(nearFade(0.05), 0);
  assert.equal(nearFade(0.1), 0);
  close(nearFade(0.35), 0.5);
  assert.equal(nearFade(0.6), 1);
  assert.equal(nearFade(0.2, 0.2, 0.4), 0);
  close(nearFade(0.4, 0.2, 0.4), 0.5);
  close(nearFade(0.6, 0.2, 0.4), 1);
  assert.equal(nearFade(2, 0, 1), 1);
  assert.equal(nearFade(0, 0, 1), 0);
  assert.equal(nearFade(5, 0, 1), 1);

  assert.throws(() => nearFade(-0.1), TypeError);
  assert.throws(() => nearFade('0.5'), TypeError);
  assert.throws(() => nearFade(Number.NaN), TypeError);
  assert.throws(() => nearFade(0.5, -0.1), TypeError);
  assert.throws(() => nearFade(0.5, 0.1, 0), TypeError);
  assert.throws(() => nearFade(0.5, 0.1, -1), TypeError);
  assert.throws(() => nearFade(0.5, 0.1, '1'), TypeError);
  assert.throws(() => nearFade(0.5, '0.1'), TypeError);
  assert.throws(() => nearFade(0.5, Number.NaN), TypeError);
  assert.throws(() => nearFade(0.5, Infinity), TypeError);
});

test('createSoftRig eases softness toward a target and caps large deltas', () => {
  const rig = createSoftRig({ softness: 0.2, speed: 4 });
  assert.equal(rig.softness, 0.2);
  assert.equal(rig.target, 0.2);
  assert.equal(rig.staticSoftness, 0.2);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.particles, 4096);
  assert.equal(rig.nearFade, 0.25);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.enabled, true);
  assert.equal(rig.speed, 4);
  assert.equal(rig.near, 0.1);
  assert.equal(rig.nearRange, 0.25);
  assert.equal(rig.opacity, 1);
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0.2 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.softness, second);
  assert.equal(rig.update(0), second);

  const capped = createSoftRig({ softness: 0.2, speed: 4 });
  capped.setTarget(1);
  const big = capped.update(10);
  const small = createSoftRig({ softness: 0.2, speed: 4 });
  small.setTarget(1);
  close(big, small.update(0.05));

  assert.throws(() => createSoftRig(null), TypeError);
  assert.throws(() => createSoftRig([]), TypeError);
  assert.throws(() => createSoftRig({ softness: 0 }), TypeError);
  assert.throws(() => createSoftRig({ softness: -1 }), TypeError);
  assert.throws(() => createSoftRig({ softness: '0.5' }), TypeError);
  assert.throws(() => createSoftRig({ staticSoftness: 0 }), TypeError);
  assert.throws(() => createSoftRig({ speed: 0 }), TypeError);
  assert.throws(() => createSoftRig({ near: -1 }), TypeError);
  assert.throws(() => createSoftRig({ nearRange: 0 }), TypeError);
  assert.throws(() => createSoftRig({ opacity: -0.1 }), TypeError);
  assert.throws(() => rig.setTarget(0), TypeError);
  assert.throws(() => rig.setTarget(-1), TypeError);
  assert.throws(() => rig.setTarget('1'), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update('0.016'), TypeError);
  assert.throws(() => rig.update(0, 0), TypeError);
  assert.throws(() => rig.update(0, 1, null), TypeError);
  assert.throws(() => rig.update(0, 1, []), TypeError);
});

test('createSoftRig holds the static softness under reduced motion and switches tiers', () => {
  const rig = createSoftRig({ softness: 0.2, staticSoftness: 0.75, speed: 4 });
  rig.setTarget(1);
  assert.equal(rig.update(0.016, null, { reducedMotion: true }), 0.75);
  assert.equal(rig.softness, 0.75);
  const resumed = rig.update(0.016);
  assert.ok(resumed > 0.75 && resumed < 1);

  const tiers = createSoftRig({ nearRange: 0.4 });
  assert.deepEqual(tiers.setTier('low'), {
    quality: 'low',
    particles: 512,
    softness: 0.5,
    nearFade: 1.0,
    resolutionScale: 0.25,
    enabled: true,
  });
  assert.equal(tiers.tier, 'low');
  assert.equal(tiers.particles, 512);
  assert.equal(tiers.nearFade, 1.0);
  assert.equal(tiers.resolutionScale, 0.25);
  tiers.update(0.016, null, { tier: 'medium' });
  assert.equal(tiers.tier, 'medium');
  assert.equal(tiers.particles, 2048);
  assert.equal(tiers.nearFade, 0.5);
  assert.equal(tiers.nearRange, 0.4);
});

test('createSoftRig exposes fade, near and snippet helpers wired to its state', () => {
  const rig = createSoftRig({ softness: 1, near: 0.2, nearRange: 0.4, opacity: 0.8 });
  close(rig.fade(2, 2.5), 0.5);
  assert.equal(rig.fade(2, 3), 1);
  assert.equal(rig.fade(2, 1), 0);
  close(rig.nearAt(0.4), 0.5);
  close(rig.nearAt(0.6), 1);
  assert.equal(rig.nearAt(0.1), 0);

  rig.update(0.016, null, { near: 0.1, nearRange: 0.3, opacity: 0.5 });
  assert.equal(rig.near, 0.1);
  assert.equal(rig.nearRange, 0.3);
  assert.equal(rig.opacity, 0.5);
  close(rig.nearAt(0.25), 0.5);
  assert.throws(() => rig.update(0, null, { near: -1 }), TypeError);
  assert.throws(() => rig.update(0, null, { nearRange: 0 }), TypeError);
  assert.throws(() => rig.update(0, null, { opacity: -0.1 }), TypeError);

  const snippet = rig.snippet({ sceneDepth: 4, color: [0.5, 0.25, 0.75, 1] });
  assert.equal(snippet.name, 'softparticles');
  assert.equal(snippet.softness, rig.softness);
  assert.equal(snippet.uniforms.uSoftness.value, rig.softness);
  assert.equal(snippet.uniforms.uNear.value, 0.1);
  assert.equal(snippet.uniforms.uNearRange.value, 0.3);
  assert.equal(snippet.uniforms.uOpacity.value, 0.5);
  assert.equal(snippet.uniforms.uSceneDepth.value, 4);
  assert.deepEqual(snippet.uniforms.uColor.value, [0.5, 0.25, 0.75, 1]);
  assert.equal(snippet.defines.MAX_PARTICLES, 4096);
  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.snippet([]), TypeError);
});

test('softSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(SOFT_GLSL_SHA256, hashOf(SOFT_GLSL));
  assert.match(SOFT_GLSL, /MIT License/);
  const snippet = softSnippet();
  assert.equal(snippet.name, 'softparticles');
  assert.equal(snippet.fragment, SOFT_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, SOFT_GLSL_SHA256);
  assert.deepEqual(snippet.defines, { MAX_PARTICLES: 4096 });
  assert.equal(snippet.particles, 4096);
  assert.equal(snippet.softness, 1);
  assert.equal(snippet.resolutionScale, 0.5);
  assert.equal(snippet.uniforms.uSceneDepth.value, 10);
  assert.equal(snippet.uniforms.uSoftness.value, 1);
  assert.equal(snippet.uniforms.uNear.value, 0.1);
  assert.equal(snippet.uniforms.uNearRange.value, 0.25);
  assert.equal(snippet.uniforms.uOpacity.value, 1);
  assert.deepEqual(snippet.uniforms.uColor.value, [1, 1, 1, 1]);

  assert.match(snippet.fragment, /uniform float uSceneDepth;/);
  assert.match(snippet.fragment, /uniform float uSoftness;/);
  assert.match(snippet.fragment, /uniform float uNear;/);
  assert.match(snippet.fragment, /uniform float uNearRange;/);
  assert.match(snippet.fragment, /uniform float uOpacity;/);
  assert.match(snippet.fragment, /uniform vec4 uColor;/);
  assert.match(snippet.fragment, /float intersection = clamp\(\(uSceneDepth - vDepth\) \/ max\(uSoftness, 0.0001\), 0.0, 1.0\);/);
  assert.match(snippet.fragment, /float nearFadeFactor = clamp\(\(vDepth - uNear\) \/ max\(uNearRange, 0.0001\), 0.0, 1.0\);/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(uColor\.rgb \* vColor\.rgb, uColor\.a \* vColor\.a \* fade \* uOpacity\);/);

  const low = softSnippet({
    tier: 'low',
    sceneDepth: 6,
    softness: 2,
    near: 0.2,
    nearRange: 1.5,
    opacity: 0.6,
    color: [0.1, 0.2, 0.3, 0.4],
  });
  assert.deepEqual(low.defines, { MAX_PARTICLES: 512 });
  assert.equal(low.particles, 512);
  assert.equal(low.softness, 2);
  assert.equal(low.resolutionScale, 0.25);
  assert.equal(low.uniforms.uSceneDepth.value, 6);
  assert.equal(low.uniforms.uSoftness.value, 2);
  assert.equal(low.uniforms.uNear.value, 0.2);
  assert.equal(low.uniforms.uNearRange.value, 1.5);
  assert.equal(low.uniforms.uOpacity.value, 0.6);
  assert.deepEqual(low.uniforms.uColor.value, [0.1, 0.2, 0.3, 0.4]);

  const medium = softSnippet({ tier: 'medium' });
  assert.deepEqual(medium.defines, { MAX_PARTICLES: 2048 });
  assert.equal(medium.softness, 0.75);
  assert.equal(medium.resolutionScale, 0.375);
  assert.equal(medium.uniforms.uNearRange.value, 0.5);
  assert.equal(softSnippet({ opacity: 3 }).uniforms.uOpacity.value, 1);
  assert.deepEqual(softSnippet({ color: [2, 1.5, 0.5, 1] }).uniforms.uColor.value, [1, 1, 0.5, 1]);
  assert.throws(() => softSnippet({ color: [2, 0, -1, 0.5] }), TypeError);

  const uniformRef = snippet.uniforms.uSoftness;
  snippet.update(0.016, {
    sceneDepth: 8,
    softness: 1.25,
    near: 0.05,
    nearRange: 0.75,
    opacity: 0.25,
    color: [0.2, 0.4, 0.6, 0.8],
  });
  assert.equal(snippet.uniforms.uSoftness, uniformRef);
  assert.equal(snippet.uniforms.uSceneDepth.value, 8);
  assert.equal(snippet.uniforms.uSoftness.value, 1.25);
  assert.equal(snippet.uniforms.uNear.value, 0.05);
  assert.equal(snippet.uniforms.uNearRange.value, 0.75);
  assert.equal(snippet.uniforms.uOpacity.value, 0.25);
  assert.deepEqual(snippet.uniforms.uColor.value, [0.2, 0.4, 0.6, 0.8]);
  assert.equal(snippet.update(0, null), undefined);

  assert.throws(() => softSnippet(null), TypeError);
  assert.throws(() => softSnippet([]), TypeError);
  assert.throws(() => softSnippet({ sceneDepth: -1 }), TypeError);
  assert.throws(() => softSnippet({ sceneDepth: Number.NaN }), TypeError);
  assert.throws(() => softSnippet({ softness: 0 }), TypeError);
  assert.throws(() => softSnippet({ softness: '1' }), TypeError);
  assert.throws(() => softSnippet({ near: -0.1 }), TypeError);
  assert.throws(() => softSnippet({ nearRange: 0 }), TypeError);
  assert.throws(() => softSnippet({ opacity: -1 }), TypeError);
  assert.throws(() => softSnippet({ color: [1, 2] }), TypeError);
  assert.throws(() => softSnippet({ color: [0, -1, 0, 1] }), TypeError);
  assert.throws(() => snippet.update(-1, { softness: 1 }), TypeError);
  assert.throws(() => snippet.update(Number.NaN, { softness: 1 }), TypeError);
  assert.throws(() => snippet.update(0, []), TypeError);
  assert.throws(() => snippet.update(0, { sceneDepth: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { softness: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { near: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { nearRange: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { opacity: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { color: [1, 2] }), TypeError);
  assert.throws(() => snippet.update(0, { color: [0, -1, 0, 1] }), TypeError);
});

test('the softparticles module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/softparticles/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
