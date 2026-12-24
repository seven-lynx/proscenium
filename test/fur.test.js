import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  FUR_GLSL,
  FUR_GLSL_SHA256,
  combStrand,
  createFurRig,
  furSnippet,
  resolveFurTier,
  shellOffsets,
} from '../src/fur/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('resolveFurTier maps tiers to stable shell, segment and strand budgets', () => {
  assert.deepEqual(resolveFurTier(), {
    quality: 'high',
    shells: 12,
    segments: 8,
    strands: 1024,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveFurTier('medium'), {
    quality: 'medium',
    shells: 6,
    segments: 5,
    strands: 512,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveFurTier('low'), {
    quality: 'low',
    shells: 3,
    segments: 3,
    strands: 128,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(resolveFurTier({ tier: 'medium' }).shells, 6);
  assert.equal(resolveFurTier({ quality: 'low' }).strands, 128);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveFurTier(tier).quality, 'low');
  }
  assert.equal(resolveFurTier('unknown').quality, 'high');
  assert.notEqual(resolveFurTier('high'), resolveFurTier('high'));
});

test('shellOffsets returns normalized layer heights for the tier shell count', () => {
  const high = shellOffsets();
  assert.equal(high.length, 12);
  assert.equal(high[0], 0);
  assert.equal(high[11], 1);
  assert.ok(high.every((offset) => offset >= 0 && offset <= 1));
  for (let index = 1; index < high.length; index += 1) {
    assert.ok(high[index] > high[index - 1], 'offsets increase from root to tip');
  }
  close(high[1], 1 / 11);
  close(high[6], 6 / 11);
  assert.equal(shellOffsets('medium').length, 6);
  assert.deepEqual(shellOffsets('low'), [0, 0.5, 1]);
  assert.equal(shellOffsets('static').length, 3);
  assert.equal(shellOffsets({ tier: 'medium' }).length, 6);

  const skewed = shellOffsets('low', { bias: 2 });
  assert.deepEqual(skewed, [0, 0.25, 1]);
  const eased = shellOffsets('low', { bias: 0.5 });
  close(eased[1], Math.sqrt(0.5));

  assert.notEqual(shellOffsets('low'), shellOffsets('low'));
  assert.throws(() => shellOffsets('low', { bias: 0 }), TypeError);
  assert.throws(() => shellOffsets('low', { bias: -1 }), TypeError);
  assert.throws(() => shellOffsets('low', { bias: Number.NaN }), TypeError);
  assert.throws(() => shellOffsets('low', null), TypeError);
  assert.throws(() => shellOffsets('low', []), TypeError);
  assert.throws(() => shellOffsets('low', 'bias'), TypeError);
});

test('combStrand keeps endpoints fixed, bows interior points and follows tier segments', () => {
  const root = [0, 0, 0];
  const tip = [0, 1, 0];
  const high = combStrand(root, tip);
  assert.equal(high.length, 9);
  assert.deepEqual(high[0], root);
  assert.deepEqual(high[8], tip);
  assert.deepEqual(root, [0, 0, 0]);
  assert.deepEqual(tip, [0, 1, 0]);

  const straightMid = [0, 0.5, 0];
  const bowed = distance(high[4], straightMid);
  close(bowed, 0.1, 1e-9);

  const flat = combStrand(root, tip, { curl: 0, segments: 4 });
  assert.equal(flat.length, 5);
  assert.deepEqual(flat[0], root);
  assert.deepEqual(flat[4], tip);
  close(flat[2][0], 0);
  close(flat[2][1], 0.5);
  close(flat[2][2], 0);
  for (const point of flat) {
    close(point[0], 0);
    close(point[2], 0);
  }

  const low = combStrand(root, tip, { tier: 'low' });
  assert.equal(low.length, 4);
  assert.deepEqual(low[0], root);
  assert.deepEqual(low[3], tip);
  const custom = combStrand(root, tip, { segments: 2, curl: 0.5 });
  assert.equal(custom.length, 3);
  close(distance(custom[1], [0, 0.5, 0]), 0.5);

  assert.deepEqual(combStrand(root, tip, { curl: 0.3, combScale: 2 }), combStrand(root, tip, { curl: 0.3, combScale: 2 }));
  assert.notDeepEqual(combStrand(root, tip, { curl: 0.3, combScale: 1 }), combStrand(root, tip, { curl: 0.3, combScale: 2 }));

  assert.throws(() => combStrand([0, 0], tip), TypeError);
  assert.throws(() => combStrand(root, [0, 1]), TypeError);
  assert.throws(() => combStrand(root, tip, null), TypeError);
  assert.throws(() => combStrand(root, tip, { segments: 0 }), TypeError);
  assert.throws(() => combStrand(root, tip, { segments: 1.5 }), TypeError);
  assert.throws(() => combStrand(root, tip, { curl: -0.1 }), TypeError);
  assert.throws(() => combStrand(root, tip, { combScale: 0 }), TypeError);
  assert.throws(() => combStrand(root, tip, { combScale: Number.NaN }), TypeError);
});

test('createFurRig eases the wind bend toward a target and caps large deltas', () => {
  const rig = createFurRig({ bend: 0, speed: 3 });
  assert.equal(rig.bend, 0);
  assert.equal(rig.target, 0);
  assert.equal(rig.staticBend, 0);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.shellCount, 12);
  assert.equal(rig.segments, 8);
  assert.equal(rig.strands, 1024);
  assert.equal(rig.resolutionScale, 1);
  assert.equal(rig.speed, 3);
  assert.equal(rig.curl, 0.1);
  assert.equal(rig.combScale, 1);
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.bend, second);
  assert.equal(rig.update(0), second);

  const big = createFurRig({ bend: 0, speed: 3 });
  big.setTarget(1);
  const reference = createFurRig({ bend: 0, speed: 3 });
  reference.setTarget(1);
  close(big.update(5), reference.update(0.05), 1e-12);

  assert.equal(createFurRig({ bend: 2 }).bend, 1);
  assert.equal(createFurRig({ bend: 2, staticBend: 3 }).staticBend, 1);
  assert.throws(() => createFurRig(null), TypeError);
  assert.throws(() => createFurRig([]), TypeError);
  assert.throws(() => createFurRig({ bend: -1 }), TypeError);
  assert.throws(() => createFurRig({ bend: '0.5' }), TypeError);
  assert.throws(() => createFurRig({ staticBend: Number.NaN }), TypeError);
  assert.throws(() => createFurRig({ speed: 0 }), TypeError);
  assert.throws(() => createFurRig({ curl: -0.1 }), TypeError);
  assert.throws(() => createFurRig({ combScale: 0 }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, undefined, null), TypeError);
  assert.throws(() => rig.setTarget('0.5'), TypeError);
  assert.throws(() => rig.setTarget(Number.NaN), TypeError);
});

test('createFurRig holds the static rest pose under reduced motion and switches tiers', () => {
  const rig = createFurRig({ bend: 0.2, staticBend: 0.9, speed: 3 });
  rig.setTarget(0);
  assert.equal(rig.update(0.05, undefined, { reducedMotion: true }), 0.9);
  assert.equal(rig.bend, 0.9);
  assert.equal(rig.target, 0);
  const resumed = rig.update(0.05, undefined, { reducedMotion: false });
  assert.ok(resumed < 0.9 && resumed > 0);

  rig.update(0.016, undefined, { tier: 'low' });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.shellCount, 3);
  assert.equal(rig.segments, 3);
  assert.equal(rig.strands, 128);
  assert.equal(rig.resolutionScale, 0.5);
  assert.deepEqual(rig.setTier('medium'), {
    quality: 'medium',
    shells: 6,
    segments: 5,
    strands: 512,
    resolutionScale: 0.75,
    enabled: true,
  });
  const defaults = createFurRig({ bend: 0.4 });
  assert.equal(defaults.staticBend, 0.4);
  defaults.setTarget(1);
  assert.equal(defaults.update(1, 0, { reducedMotion: true }), 0.4);
});

test('createFurRig layers, strands and snippet follow the current bend and tier', () => {
  const rig = createFurRig({ bend: 1, target: 1, curl: 0.2, combScale: 2 });
  assert.deepEqual(rig.layers(), shellOffsets('high'));
  assert.deepEqual(rig.layers({ bias: 2 }), shellOffsets('high', { bias: 2 }));
  const strand = rig.strand([0, 0, 0], [0, 1, 0]);
  assert.deepEqual(strand, combStrand([0, 0, 0], [0, 1, 0], { tier: 'high', curl: 0.2, combScale: 2 }));
  const straight = createFurRig({ bend: 0, curl: 0.2 }).strand([0, 0, 0], [0, 1, 0]);
  close(distance(straight[4], [0, 0.5, 0]), 0);

  const frozen = createFurRig({ bend: 1, staticBend: 0, curl: 1 });
  frozen.update(0.016, undefined, { reducedMotion: true });
  const rest = frozen.strand([0, 0, 0], [0, 1, 0]);
  close(distance(rest[4], [0, 0.5, 0]), 0);

  const snippet = rig.snippet();
  assert.equal(snippet.name, 'fur');
  assert.equal(snippet.defines.SHELLS, 12);
  assert.equal(snippet.uniforms.uCombScale.value, 2);
  rig.setTier('low');
  const low = rig.snippet();
  assert.equal(low.defines.SHELLS, 3);
  assert.equal(low.defines.SEGMENTS, 3);
  assert.equal(low.defines.STRANDS, 128);
  assert.equal(low.shells, 3);
  assert.equal(low.segments, 3);
  assert.equal(low.strands, 128);
  assert.equal(low.resolutionScale, 0.5);
  assert.equal(rig.snippet({ tier: 'medium' }).defines.SHELLS, 6);

  assert.throws(() => rig.layers(null), TypeError);
  assert.throws(() => rig.layers({ bias: 0 }), TypeError);
  assert.throws(() => rig.strand([0, 0], [0, 1, 0]), TypeError);
  assert.throws(() => rig.strand([0, 0, 0], [0, 1, 0], null), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('furSnippet is MIT, hash-pinned and wired for tiered shell fur', () => {
  assert.equal(FUR_GLSL_SHA256, hashOf(FUR_GLSL));
  const snippet = furSnippet();
  assert.equal(snippet.name, 'fur');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, FUR_GLSL_SHA256);
  assert.equal(hashOf(snippet.fragment), snippet.sha256);
  assert.deepEqual(snippet.defines, { SHELLS: 12, SEGMENTS: 8, STRANDS: 1024 });
  assert.equal(snippet.shells, 12);
  assert.equal(snippet.segments, 8);
  assert.equal(snippet.strands, 1024);
  assert.equal(snippet.resolutionScale, 1);
  assert.deepEqual(snippet.uniforms.uFurColor.value, [0.42, 0.3, 0.2]);
  assert.deepEqual(snippet.uniforms.uTipColor.value, [0.95, 0.82, 0.64]);
  assert.deepEqual(snippet.uniforms.uWindDir.value, [0, 1]);
  assert.equal(snippet.uniforms.uDensity.value, 0.6);
  assert.equal(snippet.uniforms.uCombScale.value, 1);
  assert.equal(snippet.uniforms.uShellHeight.value, 1);
  assert.match(snippet.fragment, /uniform vec3 uFurColor;/);
  assert.match(snippet.fragment, /uniform vec2 uWindDir;/);
  assert.match(snippet.fragment, /float comb\(vec2 p\)/);
  assert.match(snippet.fragment, /if \(strand > density\) discard;/);
  assert.match(snippet.fragment, /uCombScale/);
  assert.match(snippet.fragment, /uShellHeight/);

  const low = furSnippet({
    tier: 'low',
    furColor: [1, 0, 0],
    tipColor: [0, 1, 0],
    windDir: [1, 0],
    density: 0.9,
    combScale: 2,
    height: 0.5,
  });
  assert.deepEqual(low.defines, { SHELLS: 3, SEGMENTS: 3, STRANDS: 128 });
  assert.equal(low.shells, 3);
  assert.equal(low.segments, 3);
  assert.equal(low.strands, 128);
  assert.equal(low.resolutionScale, 0.5);
  assert.deepEqual(low.uniforms.uFurColor.value, [1, 0, 0]);
  assert.deepEqual(low.uniforms.uTipColor.value, [0, 1, 0]);
  assert.deepEqual(low.uniforms.uWindDir.value, [1, 0]);
  assert.equal(low.uniforms.uDensity.value, 0.9);
  assert.equal(low.uniforms.uCombScale.value, 2);
  assert.equal(low.uniforms.uShellHeight.value, 0.5);

  const medium = furSnippet({ tier: 'medium' });
  assert.equal(medium.defines.SHELLS, 6);
  assert.equal(medium.defines.SEGMENTS, 5);
  assert.equal(medium.defines.STRANDS, 512);

  const uniformRef = snippet.uniforms.uFurColor;
  snippet.update(0.016, {
    furColor: [0.1, 0.2, 0.3],
    tipColor: [0.4, 0.5, 0.6],
    windDir: [0, -1],
    density: 0.8,
    combScale: 3,
    height: 0.75,
  });
  assert.equal(snippet.uniforms.uFurColor, uniformRef);
  assert.deepEqual(snippet.uniforms.uFurColor.value, [0.1, 0.2, 0.3]);
  assert.deepEqual(snippet.uniforms.uTipColor.value, [0.4, 0.5, 0.6]);
  assert.deepEqual(snippet.uniforms.uWindDir.value, [0, -1]);
  assert.equal(snippet.uniforms.uDensity.value, 0.8);
  assert.equal(snippet.uniforms.uCombScale.value, 3);
  assert.equal(snippet.uniforms.uShellHeight.value, 0.75);
  assert.equal(snippet.update(0, null), undefined);
  assert.equal(furSnippet({ density: 1.5 }).uniforms.uDensity.value, 1);
  assert.equal(furSnippet({ height: 2 }).uniforms.uShellHeight.value, 1);

  assert.throws(() => furSnippet(null), TypeError);
  assert.throws(() => furSnippet([]), TypeError);
  assert.throws(() => furSnippet({ density: -0.1 }), TypeError);
  assert.throws(() => furSnippet({ furColor: [1, 0] }), TypeError);
  assert.throws(() => furSnippet({ tipColor: 'tip' }), TypeError);
  assert.throws(() => furSnippet({ windDir: [1] }), TypeError);
  assert.throws(() => furSnippet({ windDir: 'wind' }), TypeError);
  assert.throws(() => furSnippet({ combScale: 0 }), TypeError);
  assert.throws(() => furSnippet({ combScale: Number.NaN }), TypeError);
  assert.throws(() => furSnippet({ height: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { furColor: [1] }), TypeError);
  assert.throws(() => snippet.update(0, { windDir: [1, 2, 3] }), TypeError);
  assert.throws(() => snippet.update(0, { density: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { combScale: 0 }), TypeError);
});

test('the fur module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/fur/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
