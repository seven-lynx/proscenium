import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  RAYMARCH_GLSL,
  RAYMARCH_GLSL_SHA256,
  createSdfRig,
  estimateNormal,
  raymarchSnippet,
  resolveSdfTier,
  sdBox,
  sdSphere,
  sdTorus,
  smoothUnion,
  sphereTrace,
} from '../src/sdf/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const sphereField = (point) => sdSphere(point, [0, 0, 0], 1);

test('resolveSdfTier maps tiers to stable step, epsilon and distance budgets', () => {
  assert.deepEqual(resolveSdfTier(), {
    quality: 'high',
    steps: 64,
    epsilon: 0.001,
    maxDistance: 64,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveSdfTier('medium'), {
    quality: 'medium',
    steps: 40,
    epsilon: 0.002,
    maxDistance: 48,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveSdfTier('low'), {
    quality: 'low',
    steps: 20,
    epsilon: 0.004,
    maxDistance: 32,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(resolveSdfTier({ tier: 'medium' }).steps, 40);
  assert.equal(resolveSdfTier({ quality: 'low' }).maxDistance, 32);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveSdfTier(tier).quality, 'low');
  }
  assert.equal(resolveSdfTier('unknown').quality, 'high');
  assert.notEqual(resolveSdfTier('high'), resolveSdfTier('high'));
});

test('sdSphere returns signed distances and validates input', () => {
  assert.equal(sdSphere([0, 0, 0], [0, 0, 0], 2), -2);
  assert.equal(sdSphere([2, 0, 0]), 1);
  assert.equal(sdSphere([3, 0, 0], [0, 0, 0], 1), 2);
  assert.equal(sdSphere([0, 0, 0], [0, 0, 0], 1), -1);
  assert.equal(sdSphere([0, 0, 0], [1, 2, 3], 0.5), Math.hypot(1, 2, 3) - 0.5);
  assert.equal(sdSphere([1, 2, 3], [1, 2, 3], 0.5), -0.5);
  assert.throws(() => sdSphere([0, 0], [0, 0, 0], 1), TypeError);
  assert.throws(() => sdSphere([0, 0, 0], [0, 0], 1), TypeError);
  assert.throws(() => sdSphere([0, 0, Number.NaN], [0, 0, 0], 1), TypeError);
  assert.throws(() => sdSphere([0, 0, 0], [0, 0, 0], 0), TypeError);
  assert.throws(() => sdSphere([0, 0, 0], [0, 0, 0], -1), TypeError);
  assert.throws(() => sdSphere([0, 0, 0], [0, 0, 0], Number.NaN), TypeError);
});

test('sdBox returns signed distances and validates input', () => {
  assert.equal(sdBox([0, 0, 0], [0, 0, 0], [1, 1, 1]), -1);
  assert.equal(sdBox([0.5, 0.5, 0.5], [0, 0, 0], [1, 1, 1]), -0.5);
  assert.equal(sdBox([2, 0, 0], [0, 0, 0], [1, 1, 1]), 1);
  assert.equal(sdBox([2, 2, 2], [0, 0, 0], [1, 1, 1]), Math.sqrt(3));
  assert.equal(sdBox([1, 1, 1], [1, 1, 1], [2, 1, 3]), -1);
  assert.equal(sdBox([5, 1, 1], [1, 1, 1], [2, 1, 3]), 2);
  assert.throws(() => sdBox([0, 0], [0, 0, 0], [1, 1, 1]), TypeError);
  assert.throws(() => sdBox([0, 0, 0], 'center', [1, 1, 1]), TypeError);
  assert.throws(() => sdBox([0, 0, 0], [0, 0, 0], [1, 0, 1]), TypeError);
  assert.throws(() => sdBox([0, 0, 0], [0, 0, 0], [1, 1]), TypeError);
  assert.throws(() => sdBox([0, 0, 0], [0, 0, 0], [1, 1, Number.NaN]), TypeError);
});

test('sdTorus returns signed distances and validates input', () => {
  close(sdTorus([1.25, 0, 0], [0, 0, 0], 1, 0.25), 0);
  close(sdTorus([1, 0, 0], [0, 0, 0], 1, 0.25), -0.25);
  close(sdTorus([0, 0, 0], [0, 0, 0], 1, 0.25), 0.75);
  close(sdTorus([1, 0.25, 0], [0, 0, 0], 1, 0.25), 0);
  close(sdTorus([2, 0, 2], [1, 0, 1], 1, 0.25), Math.hypot(Math.SQRT2 - 1, 0) - 0.25);
  assert.throws(() => sdTorus([0, 0, 0], [0, 0, 0], 0, 0.25), TypeError);
  assert.throws(() => sdTorus([0, 0, 0], [0, 0, 0], 1, 0), TypeError);
  assert.throws(() => sdTorus([0, 0], [0, 0, 0], 1, 0.25), TypeError);
  assert.throws(() => sdTorus([0, 0, 0], [0, 0], 1, 0.25), TypeError);
  assert.throws(() => sdTorus([0, 0, 0], [0, 0, 0], 1, Number.NaN), TypeError);
});

test('smoothUnion blends distances symmetrically and never exceeds the hard minimum', () => {
  assert.equal(smoothUnion(0, 1, 0), 0);
  assert.equal(smoothUnion(3, -2, 0), -2);
  assert.equal(smoothUnion(0, 0, 1), -0.25);
  close(smoothUnion(0, 0.5, 1), -0.0625);
  close(smoothUnion(0.5, 0, 1), smoothUnion(0, 0.5, 1));
  close(smoothUnion(-1, 1, 1), -1);
  for (const [a, b, k] of [[0, 0, 0.5], [0, 0.5, 1], [1, 2, 3], [-3, 0.5, 0.25]]) {
    assert.ok(smoothUnion(a, b, k) <= Math.min(a, b) + 1e-12);
  }
  assert.throws(() => smoothUnion(0, Number.NaN, 0.1), TypeError);
  assert.throws(() => smoothUnion('0', 1, 0.1), TypeError);
  assert.throws(() => smoothUnion(0, 1, -0.1), TypeError);
  assert.throws(() => smoothUnion(0, 1, Number.NaN), TypeError);
});

test('estimateNormal returns a unit gradient for a signed-distance field', () => {
  const east = estimateNormal([1, 0, 0], sphereField);
  close(east[0], 1, 1e-6);
  close(east[1], 0, 1e-6);
  close(east[2], 0, 1e-6);
  const south = estimateNormal([0, 0, -2], sphereField);
  close(south[0], 0, 1e-6);
  close(south[1], 0, 1e-6);
  close(south[2], -1, 1e-6);
  const diagonal = estimateNormal([1, 1, 1], (point) => sdSphere(point, [0, 0, 0], 0.5));
  close(Math.hypot(diagonal[0], diagonal[1], diagonal[2]), 1);
  close(diagonal[0], 1 / Math.sqrt(3), 1e-6);
  assert.throws(() => estimateNormal([0, 0], sphereField), TypeError);
  assert.throws(() => estimateNormal([1, 0, 0], 'field'), TypeError);
  assert.throws(() => estimateNormal([1, 0, 0], sphereField, 0), TypeError);
  assert.throws(() => estimateNormal([1, 0, 0], () => 0), TypeError);
  assert.throws(() => estimateNormal([1, 0, 0], () => Number.NaN), TypeError);
});

test('sphereTrace finds a sphere hit and reports a miss within maxDistance', () => {
  const hit = sphereTrace([0, 0, 3], [0, 0, -1], sphereField);
  assert.equal(hit.hit, true);
  close(hit.distance, 2, 1e-3);
  assert.ok(hit.steps >= 1 && hit.steps <= 64);
  close(hit.point[0], 0, 1e-3);
  close(hit.point[2], 1, 1e-3);

  const scaled = sphereTrace([0, 0, 3], [0, 0, -3], sphereField);
  assert.equal(scaled.hit, true);
  close(scaled.distance, 2, 1e-3);

  const inside = sphereTrace([0, 0, 0], [0, 0, -1], sphereField);
  assert.equal(inside.hit, true);
  assert.equal(inside.distance, 0);
  assert.equal(inside.steps, 1);

  const miss = sphereTrace([0, 3, 3], [0, 0, -1], sphereField, { maxDistance: 5 });
  assert.equal(miss.hit, false);
  assert.equal(miss.distance, 5);
  close(miss.point[2], -2);
  assert.ok(miss.steps >= 1 && miss.steps <= 64);

  const capped = sphereTrace([0, 0, 0], [0, 0, -1], () => 1, { tier: 'low', maxDistance: 100 });
  assert.equal(capped.hit, false);
  assert.equal(capped.steps, 20);
  assert.equal(capped.distance, 20);

  assert.throws(() => sphereTrace([0, 0], [0, 0, -1], sphereField), TypeError);
  assert.throws(() => sphereTrace([0, 0, 3], [0, 0, 0], sphereField), TypeError);
  assert.throws(() => sphereTrace([0, 0, 3], [0, 0, -1], 'field'), TypeError);
  assert.throws(() => sphereTrace([0, 0, 3], [0, 0, -1], sphereField, null), TypeError);
  assert.throws(() => sphereTrace([0, 0, 3], [0, 0, -1], sphereField, { maxDistance: 0 }), TypeError);
  assert.throws(() => sphereTrace([0, 0, 3], [0, 0, -1], () => Number.NaN), TypeError);
});

test('createSdfRig eases the shape blend toward a target and caps large deltas', () => {
  const rig = createSdfRig({
    from: { type: 'sphere', radius: 1 },
    to: { type: 'box', halfExtents: [1, 1, 1] },
    blend: 0,
    speed: 3,
  });
  assert.equal(rig.blend, 0);
  assert.equal(rig.target, 0);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.steps, 64);
  assert.equal(rig.epsilon, 0.001);
  assert.equal(rig.maxDistance, 64);
  assert.equal(rig.smoothness, 0.2);
  assert.equal(rig.speed, 3);
  assert.deepEqual(rig.from, { type: 'sphere', center: [0, 0, 0], radius: 1 });
  assert.deepEqual(rig.to, { type: 'box', center: [0, 0, 0], halfExtents: [1, 1, 1] });
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.blend, second);
  assert.equal(rig.update(0), second);

  const big = createSdfRig({ blend: 0, speed: 3 });
  big.setTarget(1);
  const reference = createSdfRig({ blend: 0, speed: 3 });
  reference.setTarget(1);
  close(big.update(5), reference.update(0.05), 1e-12);

  assert.equal(createSdfRig({ blend: 2 }).blend, 1);
  assert.throws(() => createSdfRig({ blend: -1 }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, undefined, null), TypeError);
  assert.throws(() => rig.setTarget('0.5'), TypeError);
  assert.throws(() => rig.setTarget(Number.NaN), TypeError);
});

test('createSdfRig holds the static blend under reduced motion and switches tiers', () => {
  const rig = createSdfRig({ blend: 0.2, staticBlend: 0.9, speed: 3 });
  rig.setTarget(0);
  assert.equal(rig.update(0.05, undefined, { reducedMotion: true }), 0.9);
  assert.equal(rig.blend, 0.9);
  assert.equal(rig.target, 0);
  const resumed = rig.update(0.05, undefined, { reducedMotion: false });
  assert.ok(resumed < 0.9 && resumed > 0);

  rig.update(0.016, undefined, { tier: 'low' });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.steps, 20);
  assert.equal(rig.epsilon, 0.004);
  assert.equal(rig.maxDistance, 32);
  assert.deepEqual(rig.setTier('medium'), {
    quality: 'medium',
    steps: 40,
    epsilon: 0.002,
    maxDistance: 48,
    resolutionScale: 0.75,
    enabled: true,
  });
  const one = createSdfRig({ blend: 0.4 });
  assert.equal(one.staticBlend, 0.4);
  one.setTarget(1);
  assert.equal(one.update(1, 0, { reducedMotion: true }), 0.4);
});

test('createSdfRig samples blended distances and normals and builds a matching snippet', () => {
  const sphereToSphere = createSdfRig({
    from: { type: 'sphere', radius: 1 },
    to: { type: 'sphere', radius: 2 },
    blend: 1,
  });
  close(sphereToSphere.distance([0, 0, 0]), -2);
  close(sphereToSphere.distance([3, 0, 0]), 1);
  const sphere = createSdfRig({ from: { type: 'sphere', radius: 1 } });
  close(sphere.distance([2, 0, 0]), 1);
  close(sphere.distance([0, 0, 0]), -1);
  const normal = sphere.normal([2, 0, 0]);
  close(normal[0], 1, 1e-5);
  close(normal[1], 0, 1e-5);
  close(normal[2], 0, 1e-5);

  const torus = createSdfRig({
    from: { type: 'torus', majorRadius: 1, minorRadius: 0.25 },
    to: { type: 'torus', majorRadius: 1, minorRadius: 0.25 },
  });
  close(torus.distance([1.25, 0, 0]), 0);
  const snippet = torus.snippet({ tier: 'low', color: [1, 0, 0] });
  assert.equal(snippet.name, 'raymarch');
  assert.equal(snippet.steps, 20);
  assert.equal(snippet.defines.STEPS, 20);
  assert.deepEqual(snippet.uniforms.uColor.value, [1, 0, 0]);
  assert.equal(torus.snippet().uniforms.uSmoothness.value, 0.2);

  assert.equal(createSdfRig({ from: { type: 'box', halfExtents: [2, 1, 3] } }).distance([3, 0, 0]), 1);
  assert.throws(() => createSdfRig(null), TypeError);
  assert.throws(() => createSdfRig([]), TypeError);
  assert.throws(() => createSdfRig({ from: { type: 'cone' } }), TypeError);
  assert.throws(() => createSdfRig({ to: { type: 'sphere', radius: 0 } }), TypeError);
  assert.throws(() => createSdfRig({ to: { type: 'box', halfExtents: [1, 0, 1] } }), TypeError);
  assert.throws(() => createSdfRig({ speed: 0 }), TypeError);
  assert.throws(() => createSdfRig({ speed: Number.NaN }), TypeError);
  assert.throws(() => createSdfRig({ blend: '0.5' }), TypeError);
  assert.throws(() => createSdfRig({ staticBlend: Number.NaN }), TypeError);
  assert.throws(() => createSdfRig({ smoothness: -0.1 }), TypeError);
  assert.throws(() => sphere.distance([0, 0]), TypeError);
});

test('raymarchSnippet is MIT, hash-pinned and wired for tiered raymarching', () => {
  assert.equal(RAYMARCH_GLSL_SHA256, hashOf(RAYMARCH_GLSL));
  const snippet = raymarchSnippet();
  assert.equal(snippet.name, 'raymarch');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, RAYMARCH_GLSL_SHA256);
  assert.equal(hashOf(snippet.fragment), snippet.sha256);
  assert.deepEqual(snippet.defines, { STEPS: 64, EPSILON: 0.001, MAX_DISTANCE: 64 });
  assert.equal(snippet.steps, 64);
  assert.equal(snippet.epsilon, 0.001);
  assert.equal(snippet.maxDistance, 64);
  assert.equal(snippet.resolutionScale, 1);
  assert.deepEqual(snippet.uniforms.uResolution.value, [1, 1]);
  assert.deepEqual(snippet.uniforms.uCameraPos.value, [0, 0, 3]);
  assert.deepEqual(snippet.uniforms.uColor.value, [0.8, 0.86, 1]);
  assert.equal(snippet.uniforms.uSmoothness.value, 0.2);
  const light = snippet.uniforms.uLightDir.value;
  close(Math.hypot(light[0], light[1], light[2]), 1, 1e-12);
  close(light[0], 0.5 / Math.hypot(0.5, 1, 0.6), 1e-12);
  assert.match(snippet.fragment, /uniform float uSmoothness;/);
  assert.match(snippet.fragment, /float opSmoothUnion\(float a, float b, float k\)/);
  assert.match(snippet.fragment, /for \(int i = 0; i < STEPS; i\+\+\)/);
  assert.match(snippet.fragment, /MAX_DISTANCE/);
  assert.match(snippet.fragment, /uCameraPos/);

  const low = raymarchSnippet({
    tier: 'low',
    smoothness: 0.5,
    color: [1, 0, 0],
    cameraPos: [0, 0, 5],
    lightDir: [0, 1, 0],
    maxDistance: 12,
  });
  assert.deepEqual(low.defines, { STEPS: 20, EPSILON: 0.004, MAX_DISTANCE: 12 });
  assert.equal(low.steps, 20);
  assert.equal(low.epsilon, 0.004);
  assert.equal(low.maxDistance, 12);
  assert.equal(low.resolutionScale, 0.5);
  assert.deepEqual(low.uniforms.uColor.value, [1, 0, 0]);
  assert.deepEqual(low.uniforms.uCameraPos.value, [0, 0, 5]);
  assert.deepEqual(low.uniforms.uLightDir.value, [0, 1, 0]);
  assert.equal(low.uniforms.uSmoothness.value, 0.5);

  const medium = raymarchSnippet({ tier: 'medium' });
  assert.equal(medium.defines.STEPS, 40);
  assert.equal(medium.defines.EPSILON, 0.002);
  assert.equal(medium.defines.MAX_DISTANCE, 48);

  const uniformRef = snippet.uniforms.uColor;
  snippet.update(0.016, {
    smoothness: 0.8,
    color: [0.1, 0.2, 0.3],
    cameraPos: [1, 2, 3],
    lightDir: [0, 0, -1],
  });
  assert.equal(snippet.uniforms.uColor, uniformRef);
  assert.deepEqual(snippet.uniforms.uColor.value, [0.1, 0.2, 0.3]);
  assert.deepEqual(snippet.uniforms.uCameraPos.value, [1, 2, 3]);
  assert.deepEqual(snippet.uniforms.uLightDir.value, [0, 0, -1]);
  assert.equal(snippet.uniforms.uSmoothness.value, 0.8);
  assert.equal(snippet.update(0, null), undefined);
  assert.equal(raymarchSnippet({ smoothness: 1.5 }).uniforms.uSmoothness.value, 1);

  assert.throws(() => raymarchSnippet(null), TypeError);
  assert.throws(() => raymarchSnippet({ smoothness: -0.1 }), TypeError);
  assert.throws(() => raymarchSnippet({ color: [1, 0] }), TypeError);
  assert.throws(() => raymarchSnippet({ cameraPos: 'camera' }), TypeError);
  assert.throws(() => raymarchSnippet({ lightDir: [0, 0, 0] }), TypeError);
  assert.throws(() => raymarchSnippet({ maxDistance: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { color: [1] }), TypeError);
  assert.throws(() => snippet.update(0, { lightDir: [0, 0, 0] }), TypeError);
});

test('the sdf module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/sdf/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
