import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  SKINNING_GLSL,
  SKINNING_GLSL_SHA256,
  blendMorphTargets,
  blendMorphWeights,
  createSkeletonRig,
  normalizeSkinWeights,
  packJointPalette,
  resolveSkeletonTier,
  skinningSnippet,
} from '../src/skeleton/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const matrix = (offset = 0) => Array.from({ length: 16 }, (_, index) => offset + index);
const matrices = (count) => Array.from({ length: count }, (_, index) => matrix(index));

test('resolveSkeletonTier maps tiers to stable bone, morph and weight budgets', () => {
  assert.deepEqual(resolveSkeletonTier(), {
    quality: 'high',
    bones: 128,
    morphTargets: 8,
    weights: 4,
    enabled: true,
  });
  assert.deepEqual(resolveSkeletonTier('high'), {
    quality: 'high',
    bones: 128,
    morphTargets: 8,
    weights: 4,
    enabled: true,
  });
  assert.deepEqual(resolveSkeletonTier('medium'), {
    quality: 'medium',
    bones: 64,
    morphTargets: 4,
    weights: 4,
    enabled: true,
  });
  assert.deepEqual(resolveSkeletonTier('low'), {
    quality: 'low',
    bones: 32,
    morphTargets: 2,
    weights: 2,
    enabled: true,
  });
  assert.equal(resolveSkeletonTier({ quality: 'medium' }).bones, 64);
  assert.equal(resolveSkeletonTier({ tier: 'low' }).morphTargets, 2);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveSkeletonTier(tier).quality, 'low');
  }
  assert.equal(resolveSkeletonTier('unknown').quality, 'high');
  assert.notEqual(resolveSkeletonTier('high'), resolveSkeletonTier('high'));
});

test('normalizeSkinWeights normalises one to four weights and pads with zeros', () => {
  assert.deepEqual(normalizeSkinWeights([1]), [1, 0, 0, 0]);
  assert.deepEqual(normalizeSkinWeights([1, 3]), [0.25, 0.75, 0, 0]);
  assert.deepEqual(normalizeSkinWeights([1, 1, 2, 4]), [0.125, 0.125, 0.25, 0.5]);
  const input = [2, 2];
  const normalized = normalizeSkinWeights(input);
  assert.notEqual(normalized, input);
  assert.deepEqual(input, [2, 2]);
  assert.ok(Math.abs(normalized.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
  assert.throws(() => normalizeSkinWeights([]), TypeError);
  assert.throws(() => normalizeSkinWeights([1, 1, 1, 1, 1]), TypeError);
  assert.throws(() => normalizeSkinWeights([3, -1]), TypeError);
  assert.throws(() => normalizeSkinWeights([3, Number.NaN]), TypeError);
  assert.throws(() => normalizeSkinWeights([0, 0]), TypeError);
  assert.throws(() => normalizeSkinWeights('1'), TypeError);
});

test('blendMorphWeights clamps to [0, 1] and caps to the tier morph target count', () => {
  assert.deepEqual(blendMorphWeights([-1, 0.5, 2]), [0, 0.5, 1]);
  const nine = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
  assert.deepEqual(blendMorphWeights(nine), nine.slice(0, 8));
  assert.deepEqual(blendMorphWeights([0.1, 0.2, 0.3], 'low'), [0.1, 0.2]);
  assert.deepEqual(blendMorphWeights([0.1, 0.2, 0.3, 0.4, 0.5], 'medium'), [0.1, 0.2, 0.3, 0.4]);
  assert.deepEqual(blendMorphWeights([], 'high'), []);
  assert.throws(() => blendMorphWeights('0.5'), TypeError);
  assert.throws(() => blendMorphWeights([0.5, Number.NaN]), TypeError);
});

test('blendMorphTargets combines morph deltas without mutating inputs', () => {
  const base = [1, 2];
  const targets = [[1, 0], [0, 2]];
  const weights = [0.5, 0.25];
  assert.deepEqual(blendMorphTargets(base, targets, weights), [1.5, 2.5]);
  assert.deepEqual(base, [1, 2]);
  assert.deepEqual(targets, [[1, 0], [0, 2]]);
  const copied = blendMorphTargets(base, targets, []);
  assert.deepEqual(copied, [1, 2]);
  assert.notEqual(copied, base);
  assert.deepEqual(blendMorphTargets([0], [[-2]], [0.5]), [-1]);
  assert.throws(() => blendMorphTargets([], targets, weights), TypeError);
  assert.throws(() => blendMorphTargets('base', targets, weights), TypeError);
  assert.throws(() => blendMorphTargets(base, 'targets', weights), TypeError);
  assert.throws(() => blendMorphTargets(base, targets, 'weights'), TypeError);
  assert.throws(() => blendMorphTargets(base, [targets[0]], [0.5, 0.5]), TypeError);
  assert.throws(() => blendMorphTargets(base, [[1]], [0.5]), TypeError);
  assert.throws(() => blendMorphTargets(base, [[1, Number.NaN]], [0.5]), TypeError);
  assert.throws(() => blendMorphTargets(base, targets, [Number.NaN]), TypeError);
});

test('packJointPalette caps matrices to the tier bone count and lays out rows', () => {
  const two = packJointPalette([matrix(0), matrix(16)], 'high');
  assert.equal(two.count, 2);
  assert.equal(two.width, 32);
  assert.equal(two.rows, 1);
  assert.equal(two.columns, 128);
  assert.deepEqual(two.matrices, [matrix(0), matrix(16)]);
  assert.notEqual(two.matrices[0], matrix(0));

  const capped = packJointPalette(matrices(40), 'low');
  assert.equal(capped.count, 32);
  assert.equal(capped.width, 32);
  assert.equal(capped.rows, 1);
  assert.equal(capped.matrices.length, 32);
  assert.deepEqual(capped.matrices[31], matrix(31));

  const medium = packJointPalette(matrices(65), 'medium');
  assert.equal(medium.count, 64);
  assert.equal(medium.width, 32);
  assert.equal(medium.rows, 2);
  assert.equal(medium.matrices.length, 64);
  assert.deepEqual(medium.matrices[63], matrix(63));

  const high = packJointPalette(matrices(128), 'high');
  assert.equal(high.count, 128);
  assert.equal(high.rows, 4);

  assert.throws(() => packJointPalette([]), TypeError);
  assert.throws(() => packJointPalette('matrices'), TypeError);
  assert.throws(() => packJointPalette([matrix(0).slice(0, 15)]), TypeError);
  assert.throws(() => packJointPalette([[0, 1, 2]]), TypeError);
  const bad = matrix();
  bad[4] = Number.NaN;
  assert.throws(() => packJointPalette([bad]), TypeError);
  assert.throws(() => packJointPalette([matrix(0), 'bad']), TypeError);
});

test('createSkeletonRig eases morph weights toward a target and caps large deltas', () => {
  const rig = createSkeletonRig({ weights: [0, 0], speed: 3 });
  assert.deepEqual(rig.weights, [0, 0]);
  assert.deepEqual(rig.target, [0, 0]);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.bones, 128);
  assert.equal(rig.morphTargets, 8);
  assert.equal(rig.speed, 3);
  assert.deepEqual(rig.staticWeights, [0, 0]);
  assert.deepEqual(rig.setTarget([1, 0.5]), [1, 0.5]);

  const first = rig.update(1 / 60);
  assert.ok(first[0] > 0 && first[0] < 1);
  assert.ok(first[1] > 0 && first[1] < 0.5);
  const second = rig.update(1 / 60);
  assert.ok(second[0] > first[0] && second[0] < 1);
  assert.ok(second[1] > first[1] && second[1] < 0.5);
  assert.deepEqual(rig.weights, second);
  assert.notEqual(rig.weights, second);

  const big = createSkeletonRig({ weights: [0], speed: 3 });
  big.setTarget([1]);
  const reference = createSkeletonRig({ weights: [0], speed: 3 });
  reference.setTarget([1]);
  assert.deepEqual(big.update(5), reference.update(0.05));
  assert.deepEqual(rig.update(0), rig.weights);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, [1]), TypeError);
  assert.throws(() => rig.update(0.016, undefined, null), TypeError);
  assert.throws(() => rig.setTarget([2]), TypeError);
  assert.throws(() => rig.setTarget('0.5'), TypeError);
});

test('createSkeletonRig holds static weights under reduced motion and switches tiers', () => {
  const rig = createSkeletonRig({ weights: [0.2, 0.4], staticWeights: [1, 0], speed: 3 });
  rig.setTarget([0, 1]);
  const fixed = rig.update(0.05, undefined, { reducedMotion: true });
  assert.deepEqual(fixed, [1, 0]);
  assert.deepEqual(rig.weights, [1, 0]);
  assert.deepEqual(rig.target, [0, 1]);
  const resumed = rig.update(0.05, undefined, { reducedMotion: false });
  assert.ok(resumed[0] < 1 && resumed[0] > 0);
  assert.ok(resumed[1] > 0 && resumed[1] < 1);

  const layered = createSkeletonRig({ weights: [0.1, 0.2, 0.3, 0.4] });
  layered.setTarget([0.4, 0.3, 0.2, 0.1]);
  assert.deepEqual(layered.setTier('low'), {
    quality: 'low',
    bones: 32,
    morphTargets: 2,
    weights: 2,
    enabled: true,
  });
  assert.equal(layered.tier, 'low');
  assert.equal(layered.bones, 32);
  assert.equal(layered.morphTargets, 2);
  assert.deepEqual(layered.weights, [0.1, 0.2]);
  assert.deepEqual(layered.target, [0.4, 0.3]);
  layered.update(0.016, undefined, { tier: 'medium' });
  assert.equal(layered.tier, 'medium');
  assert.equal(layered.bones, 64);
  assert.equal(layered.morphTargets, 4);

  const one = createSkeletonRig({ weights: [0.4] });
  assert.deepEqual(one.staticWeights, [0.4]);
  one.setTarget([1]);
  assert.deepEqual(one.update(1, [0], { reducedMotion: true }), [0.4]);
});

test('createSkeletonRig applies blended morph targets and validates options', () => {
  const rig = createSkeletonRig({ weights: [0.5, 0.25] });
  assert.deepEqual(rig.apply([1, 2], [[1, 0], [0, 2]]), [1.5, 2.5]);
  const empty = createSkeletonRig();
  assert.deepEqual(empty.weights, []);
  assert.deepEqual(empty.update(0.016), []);

  assert.throws(() => createSkeletonRig(null), TypeError);
  assert.throws(() => createSkeletonRig([]), TypeError);
  assert.throws(() => createSkeletonRig({ weights: 'w' }), TypeError);
  assert.throws(() => createSkeletonRig({ weights: [-1] }), TypeError);
  assert.throws(() => createSkeletonRig({ weights: [2] }), TypeError);
  assert.throws(() => createSkeletonRig({ weights: [0.5], staticWeights: [0.5, 0.5] }), TypeError);
  assert.throws(() => createSkeletonRig({ weights: [0.5], staticWeights: [-0.1] }), TypeError);
  assert.throws(() => createSkeletonRig({ speed: 0 }), TypeError);
  assert.throws(() => createSkeletonRig({ speed: Number.NaN }), TypeError);
});

test('skinningSnippet is MIT, hash-pinned and wired for tiered skinning', () => {
  assert.equal(SKINNING_GLSL_SHA256, hashOf(SKINNING_GLSL));
  const snippet = skinningSnippet();
  assert.equal(snippet.name, 'skinning');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, SKINNING_GLSL_SHA256);
  assert.equal(hashOf(snippet.vertex), snippet.sha256);
  assert.deepEqual(snippet.defines, { SKIN_WEIGHTS: 4, MORPH_CAP: 8, BONE_COUNT: 1 });
  assert.equal(snippet.bones, 1);
  assert.equal(snippet.morphTargets, 0);
  assert.equal(snippet.maxBones, 128);
  assert.equal(snippet.uniforms.uBoneTexture.value, null);
  assert.equal(snippet.uniforms.uBoneWidth.value, 32);
  assert.equal(snippet.uniforms.uBoneRows.value, 1);
  assert.deepEqual(snippet.uniforms.uMorphWeights.value, []);
  assert.match(snippet.vertex, /uniform sampler2D uBoneTexture;/);
  assert.match(snippet.vertex, /vec4 skinPosition\(vec4 position\)/);
  assert.match(snippet.vertex, /SKIN_WEIGHTS/);
  assert.match(snippet.vertex, /uMorphWeights/);

  const low = skinningSnippet({ tier: 'low', boneCount: 32, morphCount: 2 });
  assert.deepEqual(low.defines, { SKIN_WEIGHTS: 2, MORPH_CAP: 2, BONE_COUNT: 32 });
  assert.equal(low.maxBones, 32);
  assert.equal(low.uniforms.uBoneWidth.value, 32);
  assert.equal(low.uniforms.uBoneRows.value, 1);
  assert.deepEqual(low.uniforms.uMorphWeights.value, [0, 0]);

  const high = skinningSnippet({ tier: 'high', boneCount: 128, morphCount: 8 });
  assert.equal(high.uniforms.uBoneRows.value, 4);
  assert.equal(high.uniforms.uMorphWeights.value.length, 8);
  assert.equal(high.defines.BONE_COUNT, 128);

  const medium = skinningSnippet({ tier: 'medium', boneCount: 64, morphCount: 4 });
  assert.equal(medium.uniforms.uBoneRows.value, 2);
  assert.equal(medium.defines.MORPH_CAP, 4);

  assert.throws(() => skinningSnippet(null), TypeError);
  assert.throws(() => skinningSnippet({ boneCount: 0 }), TypeError);
  assert.throws(() => skinningSnippet({ boneCount: 1.5 }), TypeError);
  assert.throws(() => skinningSnippet({ boneCount: 129 }), TypeError);
  assert.throws(() => skinningSnippet({ tier: 'low', boneCount: 33 }), TypeError);
  assert.throws(() => skinningSnippet({ morphCount: -1 }), TypeError);
  assert.throws(() => skinningSnippet({ tier: 'low', morphCount: 3 }), TypeError);
});

test('the skeleton module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/skeleton/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|SkinnedMesh|Skeleton|Bone|Material)\b/.test(source),
    'no scene or skeleton construction');
});
