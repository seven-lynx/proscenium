import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DECAL_FRAGMENT,
  DECAL_FRAGMENT_SHA256,
  createDecalRig,
  projectDecal,
  reflectionBlurWeight,
  reflectionPass,
  resolveDecalTier,
  sampleDecal,
} from '../src/decal/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');

const near = (actual, expected, epsilon = 1e-12) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `expected ${actual} to be within ${epsilon} of ${expected}`,
  );
};

test('resolveDecalTier maps tiers to stable decal and blur budgets', () => {
  assert.deepEqual(resolveDecalTier(), {
    quality: 'high',
    maxDecals: 32,
    blurTaps: 16,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveDecalTier('high'), {
    quality: 'high',
    maxDecals: 32,
    blurTaps: 16,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveDecalTier('medium'), {
    quality: 'medium',
    maxDecals: 16,
    blurTaps: 8,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveDecalTier('low'), {
    quality: 'low',
    maxDecals: 8,
    blurTaps: 4,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.deepEqual(resolveDecalTier({ quality: 'medium' }), {
    quality: 'medium',
    maxDecals: 16,
    blurTaps: 8,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.equal(resolveDecalTier({ tier: 'low' }).quality, 'low');
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveDecalTier(tier).quality, 'low');
  }
  assert.equal(resolveDecalTier('unknown').quality, 'high');
  assert.notEqual(resolveDecalTier('high'), resolveDecalTier('high'));
});

test('projectDecal builds an orthonormal descriptor and box matrix', () => {
  const base = projectDecal();
  assert.deepEqual(base.position, [0, 0, 0]);
  assert.deepEqual(base.normal, [0, 0, 1]);
  assert.deepEqual(base.right, [1, 0, 0]);
  assert.deepEqual(base.up, [0, 1, 0]);
  assert.deepEqual(base.size, [1, 1]);
  assert.equal(base.rotation, 0);
  assert.equal(base.opacity, 1);
  assert.equal(base.depth, 1);
  assert.deepEqual(base.color, [1, 1, 1]);
  assert.deepEqual(base.matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  assert.notEqual(projectDecal(), projectDecal());
  assert.notEqual(projectDecal().matrix, base.matrix);

  const placed = projectDecal({
    position: [1, 2, 3],
    normal: [0, 0, 2],
    size: [2, 3],
    depth: 4,
    opacity: 0.5,
    color: [0.2, 0.4, 0.6],
  });
  assert.deepEqual(placed.normal, [0, 0, 1]);
  assert.deepEqual(placed.matrix, [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 1, 2, 3, 1]);
  assert.equal(placed.opacity, 0.5);
  assert.deepEqual(placed.color, [0.2, 0.4, 0.6]);
  assert.equal(projectDecal({ opacity: 4 }).opacity, 1);

  const turned = projectDecal({ normal: [0, 0, 1], rotation: Math.PI / 2 });
  near(turned.right[0], 0);
  near(turned.right[1], 1);
  near(turned.right[2], 0);
  near(turned.up[0], -1);
  near(turned.up[1], 0);
  near(turned.up[2], 0);
  assert.equal(turned.rotation, Math.PI / 2);

  const floor = projectDecal({ normal: [0, 1, 0], size: [2, 2] });
  assert.deepEqual(floor.normal, [0, 1, 0]);
  assert.deepEqual(floor.right, [0, 0, 1]);
  assert.deepEqual(floor.up, [1, 0, 0]);
  assert.deepEqual(floor.matrix, [0, 0, 2, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]);
});

test('projectDecal rejects invalid options and values', () => {
  assert.throws(() => projectDecal(null), TypeError);
  assert.throws(() => projectDecal([]), TypeError);
  assert.throws(() => projectDecal({ position: [0, 0] }), TypeError);
  assert.throws(() => projectDecal({ position: [0, 0, Number.NaN] }), TypeError);
  assert.throws(() => projectDecal({ normal: [0, 0, 0] }), TypeError);
  assert.throws(() => projectDecal({ normal: [0, 0, '1'] }), TypeError);
  assert.throws(() => projectDecal({ size: [1] }), TypeError);
  assert.throws(() => projectDecal({ size: [1, 0] }), TypeError);
  assert.throws(() => projectDecal({ size: [1, -2] }), TypeError);
  assert.throws(() => projectDecal({ rotation: Number.NaN }), TypeError);
  assert.throws(() => projectDecal({ rotation: '1' }), TypeError);
  assert.throws(() => projectDecal({ opacity: -1 }), TypeError);
  assert.throws(() => projectDecal({ opacity: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => projectDecal({ depth: 0 }), TypeError);
  assert.throws(() => projectDecal({ color: [1, 1] }), TypeError);
});

test('sampleDecal projects world points into the decal box with depth fade', () => {
  const decal = projectDecal({ size: [2, 2], depth: 1, opacity: 0.4 });
  const center = sampleDecal([0, 0, 0], decal);
  assert.equal(center.u, 0.5);
  assert.equal(center.v, 0.5);
  assert.equal(center.depth, 0);
  assert.equal(center.inside, true);
  near(center.weight, 0.4);

  const quarter = sampleDecal([0.5, -0.5, 0], decal);
  near(quarter.u, 0.75);
  near(quarter.v, 0.25);
  assert.equal(quarter.inside, true);
  near(quarter.weight, 0.4);

  const halfway = sampleDecal([0, 0, 0.25], decal);
  assert.equal(halfway.depth, 0.25);
  assert.equal(halfway.inside, true);
  near(halfway.weight, 0.2);

  const boundary = sampleDecal([0, 0, 0.5], decal);
  assert.equal(boundary.inside, true);
  assert.equal(boundary.weight, 0);

  const beyond = sampleDecal([0, 0, 0.6], decal);
  assert.equal(beyond.inside, false);
  assert.equal(beyond.weight, 0);

  const outside = sampleDecal([1.2, 0, 0], decal);
  assert.ok(outside.u > 1);
  assert.equal(outside.inside, false);
  assert.equal(outside.weight, 0);

  assert.throws(() => sampleDecal('point', decal), TypeError);
  assert.throws(() => sampleDecal([0, 0, 0], null), TypeError);
  assert.throws(() => sampleDecal([0, 0, 0], {}), TypeError);
  assert.throws(() => sampleDecal([0, 0, 0], { ...decal, size: [1, 0] }), TypeError);
  assert.throws(() => sampleDecal([0, 0, 0], { ...decal, depth: 0 }), TypeError);
});

test('reflectionBlurWeight grows with roughness and distance and shrinks at the edge', () => {
  assert.equal(reflectionBlurWeight(), 0);
  assert.equal(reflectionBlurWeight(0, 1, 0), 0);
  assert.equal(reflectionBlurWeight(1, 1, 0), 1);
  assert.equal(reflectionBlurWeight(1, 0, 0), 0.5);
  assert.equal(reflectionBlurWeight(1, 1, 1), 0.5);
  near(reflectionBlurWeight(0.25, 0.5, 0.5), 0.5 * 0.75 * 0.75);
  assert.ok(reflectionBlurWeight(0.5, 0.5, 0) < reflectionBlurWeight(1, 0.5, 0));
  assert.ok(reflectionBlurWeight(1, 0.25, 0) < reflectionBlurWeight(1, 0.75, 0));
  assert.ok(reflectionBlurWeight(1, 1, 0.8) < reflectionBlurWeight(1, 1, 0));
  assert.equal(reflectionBlurWeight(4, 10, 0), 1);
  assert.equal(reflectionBlurWeight(1, 10, 2), 0.5);
  assert.ok(Math.abs(reflectionBlurWeight(0.5, 1, 0) - Math.SQRT1_2) < 1e-12);
  assert.throws(() => reflectionBlurWeight(-1), TypeError);
  assert.throws(() => reflectionBlurWeight(Number.NaN), TypeError);
  assert.throws(() => reflectionBlurWeight(1, -0.1), TypeError);
  assert.throws(() => reflectionBlurWeight(1, 1, '0'), TypeError);
  assert.throws(() => reflectionBlurWeight('0.5'), TypeError);
});

test('reflectionPass is MIT, hash-pinned and wired for tiered blur and decals', () => {
  assert.equal(DECAL_FRAGMENT_SHA256, hashOf(DECAL_FRAGMENT));
  const pass = reflectionPass({
    tier: 'medium',
    roughness: 0.5,
    thickness: 2,
    maxDistance: 12,
    blurWeight: 0.3,
    opacity: 0.6,
    decalTexture: { id: 'decals' },
    depthTexture: { id: 'depth' },
  });
  assert.equal(pass.name, 'decal');
  assert.equal(pass.license, 'MIT');
  assert.equal(pass.sha256, DECAL_FRAGMENT_SHA256);
  assert.equal(hashOf(pass.fragment), pass.sha256);
  assert.equal(pass.requiresDepth, true);
  assert.deepEqual(pass.defines, { BLUR_TAPS: 8, MAX_DECALS: 16 });
  assert.equal(pass.blurTaps, 8);
  assert.equal(pass.maxDecals, 16);
  assert.equal(pass.resolutionScale, 0.75);
  assert.equal(pass.uniforms.tDecals.value.id, 'decals');
  assert.equal(pass.uniforms.tDepth.value.id, 'depth');
  assert.equal(pass.uniforms.uRoughness.value, 0.5);
  assert.equal(pass.uniforms.uThickness.value, 2);
  assert.equal(pass.uniforms.uMaxDistance.value, 12);
  assert.equal(pass.uniforms.uBlurWeight.value, 0.3);
  assert.equal(pass.uniforms.uDecalOpacity.value, 0.6);
  assert.match(pass.fragment, /uniform sampler2D tDecals;/);
  assert.match(pass.fragment, /uniform sampler2D tDepth;/);
  assert.match(pass.fragment, /BLUR_TAPS/);
  assert.match(pass.fragment, /uBlurWeight/);
  assert.match(pass.fragment, /uDecalOpacity/);

  const defaults = reflectionPass();
  assert.equal(defaults.uniforms.tDiffuse.value, null);
  assert.equal(defaults.uniforms.tDepth.value, null);
  assert.equal(defaults.uniforms.tDecals.value, null);
  assert.deepEqual(defaults.uniforms.uResolution.value, [1, 1]);
  assert.equal(defaults.uniforms.uRoughness.value, 0.2);
  assert.equal(defaults.uniforms.uThickness.value, 0.5);
  assert.equal(defaults.uniforms.uMaxDistance.value, 8);
  assert.equal(defaults.uniforms.uDecalOpacity.value, 1);
  near(defaults.uniforms.uBlurWeight.value, reflectionBlurWeight(0.2, 1, 0));
  assert.deepEqual(defaults.defines, { BLUR_TAPS: 16, MAX_DECALS: 32 });
  assert.deepEqual(reflectionPass({ tier: 'low' }).defines, { BLUR_TAPS: 4, MAX_DECALS: 8 });
  assert.deepEqual(reflectionPass({ tier: 'static' }).defines, { BLUR_TAPS: 4, MAX_DECALS: 8 });
  assert.equal(reflectionPass({ roughness: 4 }).uniforms.uRoughness.value, 1);
  assert.equal(reflectionPass({ opacity: 4 }).uniforms.uDecalOpacity.value, 1);
});

test('reflectionPass update mutates uniform values in place and validates input', () => {
  const pass = reflectionPass();
  const roughness = pass.uniforms.uRoughness;
  const blur = pass.uniforms.uBlurWeight;
  pass.update(0.016, {
    roughness: 0.8,
    thickness: 1.5,
    maxDistance: 20,
    blurWeight: 0.4,
    opacity: 0.25,
  });
  assert.equal(pass.uniforms.uRoughness, roughness);
  assert.equal(pass.uniforms.uBlurWeight, blur);
  assert.equal(pass.uniforms.uRoughness.value, 0.8);
  assert.equal(pass.uniforms.uThickness.value, 1.5);
  assert.equal(pass.uniforms.uMaxDistance.value, 20);
  assert.equal(pass.uniforms.uBlurWeight.value, 0.4);
  assert.equal(pass.uniforms.uDecalOpacity.value, 0.25);
  pass.update(0.016, null);
  assert.equal(pass.uniforms.uRoughness.value, 0.8);
  assert.throws(() => pass.update(0.016, { roughness: -1 }), TypeError);
  assert.throws(() => pass.update(0.016, { thickness: 0 }), TypeError);
  assert.throws(() => pass.update(0.016, { maxDistance: 0 }), TypeError);
  assert.throws(() => pass.update(0.016, { blurWeight: -1 }), TypeError);
  assert.throws(() => pass.update(0.016, { opacity: Number.NaN }), TypeError);
  assert.throws(() => reflectionPass({ roughness: -1 }), TypeError);
  assert.throws(() => reflectionPass({ thickness: 0 }), TypeError);
  assert.throws(() => reflectionPass({ maxDistance: 0 }), TypeError);
  assert.throws(() => reflectionPass({ blurWeight: -1 }), TypeError);
  assert.throws(() => reflectionPass({ opacity: -1 }), TypeError);
});

test('createDecalRig enforces tier budgets and trims on downgrade', () => {
  const decals = Array.from({ length: 8 }, (_, index) => ({ position: [index * 2, 0, 0] }));
  const low = createDecalRig({ tier: 'low', decals });
  assert.equal(low.count, 8);
  assert.equal(low.maxDecals, 8);
  assert.equal(low.blurTaps, 4);
  assert.equal(low.resolutionScale, 0.5);
  assert.throws(() => low.add({ position: [20, 0, 0] }), RangeError);
  assert.equal(low.count, 8);
  assert.throws(() => createDecalRig({ tier: 'low', decals: [...decals, { position: [0, 0, 0] }] }), RangeError);

  const rig = createDecalRig({ decals: [{ position: [0, 0, 0] }] });
  assert.equal(rig.count, 1);
  const added = rig.add({ position: [2, 0, 0], opacity: 0.5 });
  assert.deepEqual(added.position, [2, 0, 0]);
  assert.equal(added.opacity, 0.5);
  assert.equal(rig.count, 2);
  const copy = rig.list();
  assert.equal(copy.length, 2);
  copy.length = 0;
  assert.equal(rig.count, 2);
  rig.clear();
  assert.equal(rig.count, 0);
  assert.deepEqual(rig.list(), []);

  const many = createDecalRig({
    decals: Array.from({ length: 10 }, (_, index) => ({ position: [index, 0, 0] })),
  });
  assert.equal(many.count, 10);
  const settings = many.setTier('low');
  assert.equal(settings.quality, 'low');
  assert.equal(many.tier, 'low');
  assert.equal(many.count, 8);
  assert.deepEqual(many.list().map((decal) => decal.position[0]), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(many.setTier('high').maxDecals, 32);
  assert.equal(many.count, 8);
});

test('createDecalRig eases opacity toward a target and caps large deltas', () => {
  const rig = createDecalRig({ opacity: 0, speed: 3 });
  assert.equal(rig.opacity, 0);
  assert.equal(rig.targetOpacity, 0);
  assert.equal(rig.staticOpacity, 0);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxDecals, 32);
  assert.equal(rig.blurTaps, 16);
  assert.equal(rig.resolutionScale, 1);
  assert.equal(rig.roughness, 0.2);
  assert.equal(rig.thickness, 0.5);
  assert.equal(rig.maxDistance, 8);
  assert.equal(rig.speed, 3);

  assert.equal(rig.setTarget(1), 1);
  const first = rig.update(1 / 60);
  assert.ok(first > 0 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.ok(second < 0.2, '60 Hz easing does not snap to the target');

  const big = createDecalRig({ opacity: 0, speed: 3 });
  big.setTarget(1);
  const capped = big.update(5);
  const reference = createDecalRig({ opacity: 0, speed: 3 });
  reference.setTarget(1);
  assert.ok(Math.abs(capped - reference.update(0.05)) < 1e-12);

  assert.equal(rig.update(0), rig.opacity);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, -1), TypeError);
  assert.throws(() => rig.update(0.016, null, null), TypeError);
  assert.equal(rig.update(0.016, 0), rig.opacity);
  assert.throws(() => rig.setTarget('2'), TypeError);
});

test('createDecalRig holds a fixed opacity under reduced motion and switches tiers', () => {
  const rig = createDecalRig({ opacity: 0, staticOpacity: 0.3, speed: 3 });
  rig.setTarget(1);
  rig.update(0.05);
  assert.ok(rig.opacity > 0 && rig.opacity < 1);
  assert.equal(rig.update(0.05, 1, { reducedMotion: true }), 0.3);
  assert.equal(rig.opacity, 0.3);
  assert.equal(rig.targetOpacity, 1);
  assert.equal(rig.update(0.05, undefined, { reducedMotion: true }), 0.3);
  const resumed = rig.update(0.05, undefined, { reducedMotion: false });
  assert.ok(resumed > 0.3 && resumed < 1);
  assert.ok(rig.update(0.05, undefined, { reducedMotion: false }) > resumed);

  rig.update(0, undefined, { tier: 'low' });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.blurTaps, 4);
  assert.equal(rig.maxDecals, 8);

  const fixed = createDecalRig({ opacity: 0.6 });
  assert.equal(fixed.staticOpacity, 0.6);
  assert.equal(fixed.update(1, 0, { reducedMotion: true }), 0.6);
});

test('createDecalRig samples projected decals and builds a matching pass', () => {
  const rig = createDecalRig({
    tier: 'medium',
    roughness: 0.5,
    thickness: 2,
    maxDistance: 12,
    opacity: 0.6,
    decals: [
      { position: [0, 0, 0], size: [2, 2], opacity: 0.4 },
      { position: [0, 0, 0], opacity: 0.8 },
      { position: [5, 0, 0] },
    ],
  });
  assert.equal(rig.count, 3);
  const first = rig.list()[0];
  assert.deepEqual(first.right, [1, 0, 0]);
  assert.equal(first.matrix.length, 16);

  const center = rig.sample([0, 0, 0]);
  assert.equal(center.weight, 0.8);
  assert.equal(center.decal.position[0], 0);
  assert.equal(center.decal.opacity, 0.8);
  const edge = rig.sample([0.75, 0, 0]);
  assert.equal(edge.weight, 0.4);
  assert.equal(rig.sample([-1.25, 0, 0]), null);
  assert.equal(rig.sample([50, 0, 0]), null);
  assert.equal(rig.sample([5, 0, 0]).weight, 1);
  assert.throws(() => rig.sample('point'), TypeError);

  const pass = rig.pass();
  assert.equal(pass.name, 'decal');
  assert.deepEqual(pass.defines, { BLUR_TAPS: 8, MAX_DECALS: 16 });
  assert.equal(pass.blurTaps, 8);
  assert.equal(pass.maxDecals, 16);
  assert.equal(pass.resolutionScale, 0.75);
  assert.equal(pass.uniforms.uRoughness.value, 0.5);
  assert.equal(pass.uniforms.uThickness.value, 2);
  assert.equal(pass.uniforms.uMaxDistance.value, 12);
  assert.equal(pass.uniforms.uDecalOpacity.value, 0.6);
  near(pass.uniforms.uBlurWeight.value, reflectionBlurWeight(0.5, 1, 0));
  const texture = { name: 'decals' };
  assert.equal(rig.pass({ decalTexture: texture }).uniforms.tDecals.value, texture);
  assert.equal(rig.pass({ tier: 'low' }).defines.BLUR_TAPS, 4);
  assert.equal(rig.pass({ opacity: 0.1 }).uniforms.uDecalOpacity.value, 0.1);
});

test('createDecalRig rejects invalid options and values', () => {
  assert.throws(() => createDecalRig(null), TypeError);
  assert.throws(() => createDecalRig([]), TypeError);
  assert.throws(() => createDecalRig({ opacity: -1 }), TypeError);
  assert.throws(() => createDecalRig({ opacity: Number.NaN }), TypeError);
  assert.throws(() => createDecalRig({ staticOpacity: -0.1 }), TypeError);
  assert.throws(() => createDecalRig({ speed: 0 }), TypeError);
  assert.throws(() => createDecalRig({ roughness: -1 }), TypeError);
  assert.throws(() => createDecalRig({ thickness: 0 }), TypeError);
  assert.throws(() => createDecalRig({ maxDistance: 0 }), TypeError);
  assert.throws(() => createDecalRig({ decals: 'none' }), TypeError);
  assert.throws(() => createDecalRig({ decals: [{ position: [0, 0] }] }), TypeError);
  assert.throws(() => createDecalRig({ opacity: Number.POSITIVE_INFINITY }), TypeError);
});

test('the decal module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/decal/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /\bTHREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
});
