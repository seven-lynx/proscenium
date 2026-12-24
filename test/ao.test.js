import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  AO_GLSL,
  AO_GLSL_SHA256,
  aoSnippet,
  contactShadow,
  createAoRig,
  depthAwareBlur,
  hemisphereKernel,
  resolveAoTier,
} from '../src/ao/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const sum = (values) => values.reduce((total, value) => total + value, 0);
const length = (vector) => Math.hypot(...vector);

test('resolveAoTier maps tiers to stable tap, blur and radius budgets', () => {
  assert.deepEqual(resolveAoTier(), {
    quality: 'high',
    taps: 16,
    blurTaps: 8,
    radius: 0.75,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.deepEqual(resolveAoTier('medium'), {
    quality: 'medium',
    taps: 8,
    blurTaps: 4,
    radius: 0.6,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.deepEqual(resolveAoTier('low'), {
    quality: 'low',
    taps: 4,
    blurTaps: 2,
    radius: 0.45,
    resolutionScale: 0.25,
    enabled: true,
  });
  assert.equal(resolveAoTier({ tier: 'medium' }).taps, 8);
  assert.equal(resolveAoTier({ quality: 'low' }).blurTaps, 2);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveAoTier(tier).quality, 'low');
  }
  assert.equal(resolveAoTier('unknown').quality, 'high');
  assert.notEqual(resolveAoTier('high'), resolveAoTier('high'));
});

test('hemisphereKernel returns deterministic unit upper-hemisphere directions for the tier', () => {
  const high = hemisphereKernel();
  assert.equal(high.length, 16);
  for (const vector of high) {
    assert.equal(vector.length, 3);
    close(length(vector), 1, 1e-12);
    assert.ok(vector[2] > 0 && vector[2] <= 1, 'direction points into the upper hemisphere');
  }
  for (let index = 1; index < high.length; index += 1) {
    assert.ok(high[index][2] < high[index - 1][2], 'z decreases along the spiral');
  }
  assert.equal(hemisphereKernel('medium').length, 8);
  assert.equal(hemisphereKernel('low').length, 4);
  assert.equal(hemisphereKernel('static').length, 4);

  const single = hemisphereKernel('low', { samples: 1 });
  assert.equal(single.length, 1);
  close(single[0][2], Math.sqrt(0.5));

  const three = hemisphereKernel('high', { samples: 3 });
  assert.equal(three.length, 3);
  for (const vector of three) close(length(vector), 1, 1e-12);
  const t1 = 1.5 / 3;
  const z1 = Math.sqrt(1 - t1);
  close(three[1][2], z1);

  const turned = hemisphereKernel('low', { rotation: Math.PI / 2 });
  assert.equal(turned.length, 4);
  assert.notDeepEqual(turned, hemisphereKernel('low'));
  close(length(turned[0]), 1, 1e-12);
  const base = hemisphereKernel('high', { samples: 2 });
  assert.deepEqual(hemisphereKernel('high', { samples: 2 }), base);
  const turnedFull = hemisphereKernel('high', { samples: 2, rotation: 2 * Math.PI });
  for (let index = 0; index < base.length; index += 1) {
    for (let axis = 0; axis < 3; axis += 1) close(turnedFull[index][axis], base[index][axis], 1e-12);
  }
  close(hemisphereKernel('high', { samples: 2, rotation: Math.PI / 2 })[0][0],
    -base[0][1], 1e-12);

  assert.throws(() => hemisphereKernel('high', null), TypeError);
  assert.throws(() => hemisphereKernel('high', []), TypeError);
  assert.throws(() => hemisphereKernel('high', 'rotation'), TypeError);
  assert.throws(() => hemisphereKernel('high', { samples: 0 }), TypeError);
  assert.throws(() => hemisphereKernel('high', { samples: 1.5 }), TypeError);
  assert.throws(() => hemisphereKernel('high', { samples: -2 }), TypeError);
  assert.throws(() => hemisphereKernel('high', { rotation: Number.NaN }), TypeError);
  assert.throws(() => hemisphereKernel('high', { rotation: Infinity }), TypeError);
});

test('depthAwareBlur weights equal depths equally and prefers depths near the centre', () => {
  const flat = depthAwareBlur(5, [5, 5, 5, 5]);
  assert.deepEqual(flat, [0.25, 0.25, 0.25, 0.25]);
  close(sum(flat), 1);

  const skewed = depthAwareBlur(10, [10, 10.1, 12, 20]);
  assert.equal(skewed.length, 4);
  close(sum(skewed), 1);
  close(skewed[0], 1 / (1 + Math.exp(-0.8) + Math.exp(-16) + Math.exp(-80)));
  assert.ok(skewed[0] > skewed[1]);
  assert.ok(skewed[1] > skewed[2]);
  assert.ok(skewed[2] > skewed[3]);

  const sharp = depthAwareBlur(10, [10, 11], { sharpness: 1 });
  close(sharp[0], 1 / (1 + Math.exp(-1)));
  const soft = depthAwareBlur(10, [10, 11], { sharpness: 0.5 });
  assert.ok(soft[1] > sharp[1]);

  const single = depthAwareBlur(3, [3]);
  assert.deepEqual(single, [1]);
  const underflow = depthAwareBlur(0, [1000, 2000], { sharpness: 1e6 });
  assert.deepEqual(underflow, [0.5, 0.5]);

  assert.throws(() => depthAwareBlur(-1, [1]), TypeError);
  assert.throws(() => depthAwareBlur(Number.NaN, [1]), TypeError);
  assert.throws(() => depthAwareBlur(1, []), TypeError);
  assert.throws(() => depthAwareBlur(1, 'depths'), TypeError);
  assert.throws(() => depthAwareBlur(1, [1, -2]), TypeError);
  assert.throws(() => depthAwareBlur(1, [1, Number.NaN]), TypeError);
  assert.throws(() => depthAwareBlur(1, [1], null), TypeError);
  assert.throws(() => depthAwareBlur(1, [1], []), TypeError);
  assert.throws(() => depthAwareBlur(1, [1], { sharpness: 0 }), TypeError);
  assert.throws(() => depthAwareBlur(1, [1], { sharpness: -3 }), TypeError);
  assert.throws(() => depthAwareBlur(1, [1], { sharpness: Number.NaN }), TypeError);
});

test('contactShadow fades from zero at the bias to none past the softness', () => {
  assert.equal(contactShadow(1, 1), 0);
  assert.equal(contactShadow(1, 0.5), 0);
  assert.equal(contactShadow(1, 1.02), 0);
  close(contactShadow(1, 1.03), 0.9);
  close(contactShadow(1, 1.07), 0.5);
  assert.equal(contactShadow(1, 1.12), 0);
  assert.equal(contactShadow(1, 2), 0);

  close(contactShadow(1, 1.02, { bias: 0 }), 0.8);
  close(contactShadow(1, 1.03, { bias: 0, softness: 0.5 }), 0.94);
  assert.equal(contactShadow(1, 1.06, { bias: 0, softness: 0.05 }), 0);
  assert.equal(contactShadow(0, 0), 0);
  close(contactShadow(0, 0.02 + 0.001), 0.99);
  close(contactShadow(0, 0.1), 0.2);
  assert.equal(contactShadow(0, 0.12), 0);

  assert.throws(() => contactShadow(-1, 1), TypeError);
  assert.throws(() => contactShadow(1, -1), TypeError);
  assert.throws(() => contactShadow(Number.NaN, 1), TypeError);
  assert.throws(() => contactShadow(1, Infinity), TypeError);
  assert.throws(() => contactShadow('1', 1), TypeError);
  assert.throws(() => contactShadow(1, 1, null), TypeError);
  assert.throws(() => contactShadow(1, 1, []), TypeError);
  assert.throws(() => contactShadow(1, 1, { bias: -0.1 }), TypeError);
  assert.throws(() => contactShadow(1, 1, { bias: Number.NaN }), TypeError);
  assert.throws(() => contactShadow(1, 1, { softness: 0 }), TypeError);
  assert.throws(() => contactShadow(1, 1, { softness: -1 }), TypeError);
});

test('createAoRig eases intensity toward a target and caps large deltas', () => {
  const rig = createAoRig({ intensity: 0, speed: 4 });
  assert.equal(rig.intensity, 0);
  assert.equal(rig.target, 0);
  assert.equal(rig.staticIntensity, 0);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.taps, 16);
  assert.equal(rig.blurTaps, 8);
  assert.equal(rig.radius, 0.75);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.enabled, true);
  assert.equal(rig.speed, 4);
  assert.equal(rig.sharpness, 8);
  assert.equal(rig.bias, 0.02);
  assert.equal(rig.softness, 0.1);
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.intensity, second);
  assert.equal(rig.update(0), second);

  const big = createAoRig({ intensity: 0, speed: 4 });
  big.setTarget(1);
  const reference = createAoRig({ intensity: 0, speed: 4 });
  reference.setTarget(1);
  close(big.update(5), reference.update(0.05), 1e-12);

  assert.equal(createAoRig({ intensity: 2 }).intensity, 1);
  assert.equal(createAoRig({ intensity: 2, staticIntensity: 3 }).staticIntensity, 1);
  assert.throws(() => createAoRig(null), TypeError);
  assert.throws(() => createAoRig([]), TypeError);
  assert.throws(() => createAoRig({ intensity: -1 }), TypeError);
  assert.throws(() => createAoRig({ intensity: '0.5' }), TypeError);
  assert.throws(() => createAoRig({ staticIntensity: Number.NaN }), TypeError);
  assert.throws(() => createAoRig({ speed: 0 }), TypeError);
  assert.throws(() => createAoRig({ radius: 0 }), TypeError);
  assert.throws(() => createAoRig({ sharpness: 0 }), TypeError);
  assert.throws(() => createAoRig({ bias: -1 }), TypeError);
  assert.throws(() => createAoRig({ softness: 0 }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, undefined, null), TypeError);
  assert.throws(() => rig.setTarget('0.5'), TypeError);
  assert.throws(() => rig.setTarget(Number.NaN), TypeError);
});

test('createAoRig holds the static pose under reduced motion and switches tiers', () => {
  const rig = createAoRig({ intensity: 0.2, staticIntensity: 0.9, speed: 4 });
  rig.setTarget(0);
  assert.equal(rig.update(0.05, undefined, { reducedMotion: true }), 0.9);
  assert.equal(rig.intensity, 0.9);
  assert.equal(rig.target, 0);
  const resumed = rig.update(0.05, undefined, { reducedMotion: false });
  assert.ok(resumed < 0.9 && resumed > 0);

  rig.update(0.016, undefined, { tier: 'low' });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.taps, 4);
  assert.equal(rig.blurTaps, 2);
  assert.equal(rig.resolutionScale, 0.25);
  assert.deepEqual(rig.setTier('medium'), {
    quality: 'medium',
    taps: 8,
    blurTaps: 4,
    radius: 0.6,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.equal(rig.setTier('static').quality, 'low');
  const defaults = createAoRig({ intensity: 0.4 });
  assert.equal(defaults.staticIntensity, 0.4);
  defaults.setTarget(1);
  assert.equal(defaults.update(1, 0, { reducedMotion: true }), 0.4);
});

test('createAoRig kernel, blur, contact and snippet follow the current tier and settings', () => {
  const rig = createAoRig({
    intensity: 1,
    tier: 'medium',
    radius: 0.8,
    sharpness: 4,
    bias: 0.05,
    softness: 0.2,
  });
  assert.equal(rig.speed, 4);
  assert.equal(rig.setTarget(0), 0);
  assert.equal(rig.update(0.016, 1), rig.intensity);

  assert.deepEqual(rig.kernel(), hemisphereKernel('medium'));
  assert.deepEqual(rig.kernel({ samples: 3 }), hemisphereKernel('medium', { samples: 3 }));
  assert.deepEqual(rig.kernel({ rotation: Math.PI / 2 }),
    hemisphereKernel('medium', { rotation: Math.PI / 2 }));

  assert.deepEqual(rig.blur(10, [10, 11]), depthAwareBlur(10, [10, 11], { sharpness: 4 }));
  assert.deepEqual(rig.blur(10, [10, 11], { sharpness: 1 }),
    depthAwareBlur(10, [10, 11], { sharpness: 1 }));
  assert.equal(rig.contact(1, 1.06), contactShadow(1, 1.06, { bias: 0.05, softness: 0.2 }));
  close(rig.contact(1, 1.06), 0.95);
  assert.equal(rig.contact(1, 1.01), 0);
  assert.equal(rig.contact(1, 2), 0);

  const snippet = rig.snippet();
  assert.equal(snippet.name, 'ao');
  assert.equal(snippet.defines.TAPS, 8);
  assert.equal(snippet.defines.BLUR_TAPS, 4);
  assert.equal(snippet.uniforms.uIntensity.value, rig.intensity);
  assert.equal(snippet.uniforms.uRadius.value, 0.8);
  assert.equal(snippet.uniforms.uSharpness.value, 4);
  assert.equal(snippet.uniforms.uBias.value, 0.05);
  assert.equal(snippet.uniforms.uSoftness.value, 0.2);
  close(snippet.uniforms.uIntensity.value, rig.intensity, 1e-12);

  rig.setTier('low');
  const low = rig.snippet();
  assert.equal(low.defines.TAPS, 4);
  assert.equal(low.defines.BLUR_TAPS, 2);
  assert.equal(low.resolutionScale, 0.25);
  assert.equal(low.taps, 4);
  assert.equal(low.blurTaps, 2);
  assert.equal(rig.kernel().length, 4);
  assert.equal(rig.snippet({ tier: 'high' }).defines.TAPS, 16);
  assert.equal(rig.snippet({ intensity: 0.25 }).uniforms.uIntensity.value, 0.25);

  assert.throws(() => rig.kernel(null), TypeError);
  assert.throws(() => rig.kernel([]), TypeError);
  assert.throws(() => rig.blur(-1, [10]), TypeError);
  assert.throws(() => rig.blur(10, [10], null), TypeError);
  assert.throws(() => rig.blur(10, []), TypeError);
  assert.throws(() => rig.contact(-1, 1), TypeError);
  assert.throws(() => rig.contact(1, 1, null), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.snippet([]), TypeError);
  assert.throws(() => rig.snippet({ radius: 0 }), TypeError);
});

test('aoSnippet is MIT, hash-pinned and wired for tiered depth-aware occlusion', () => {
  assert.equal(AO_GLSL_SHA256, hashOf(AO_GLSL));
  const snippet = aoSnippet();
  assert.equal(snippet.name, 'ao');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, AO_GLSL_SHA256);
  assert.equal(hashOf(snippet.fragment), snippet.sha256);
  assert.deepEqual(snippet.defines, { TAPS: 16, BLUR_TAPS: 8 });
  assert.equal(snippet.taps, 16);
  assert.equal(snippet.blurTaps, 8);
  assert.equal(snippet.radius, 0.75);
  assert.equal(snippet.resolutionScale, 0.5);
  assert.deepEqual(snippet.uniforms.uTexelSize.value, [1 / 1280, 1 / 720]);
  assert.equal(snippet.uniforms.uIntensity.value, 0.6);
  assert.equal(snippet.uniforms.uRadius.value, 0.75);
  assert.equal(snippet.uniforms.uSharpness.value, 8);
  assert.equal(snippet.uniforms.uBias.value, 0.02);
  assert.equal(snippet.uniforms.uSoftness.value, 0.1);
  assert.match(snippet.fragment, /uniform sampler2D uDepth;/);
  assert.match(snippet.fragment, /uniform vec2 uTexelSize;/);
  assert.match(snippet.fragment, /uniform float uIntensity;/);
  assert.match(snippet.fragment, /uniform float uRadius;/);
  assert.match(snippet.fragment, /uniform float uSharpness;/);
  assert.match(snippet.fragment, /uniform float uBias;/);
  assert.match(snippet.fragment, /uniform float uSoftness;/);
  assert.match(snippet.fragment, /for \(int i = 0; i < TAPS; i \+= 1\)/);
  assert.match(snippet.fragment, /for \(int i = 0; i < BLUR_TAPS; i \+= 1\)/);
  assert.match(snippet.fragment, /float occlusion\(vec2 uv\)/);
  assert.match(snippet.fragment, /float blur\(vec2 uv, float centre\)/);
  assert.match(snippet.fragment, /float contactShadow\(float rayDistance, float occluderDistance\)/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(vec3\(1\.0 - ao\), 1\.0\);/);

  const low = aoSnippet({
    tier: 'low',
    texelSize: [0.5, 0.25],
    intensity: 0.9,
    radius: 2,
    sharpness: 3,
    bias: 0.01,
    softness: 0.4,
  });
  assert.deepEqual(low.defines, { TAPS: 4, BLUR_TAPS: 2 });
  assert.equal(low.taps, 4);
  assert.equal(low.blurTaps, 2);
  assert.equal(low.radius, 2);
  assert.equal(low.resolutionScale, 0.25);
  assert.deepEqual(low.uniforms.uTexelSize.value, [0.5, 0.25]);
  assert.equal(low.uniforms.uIntensity.value, 0.9);
  assert.equal(low.uniforms.uRadius.value, 2);
  assert.equal(low.uniforms.uSharpness.value, 3);
  assert.equal(low.uniforms.uBias.value, 0.01);
  assert.equal(low.uniforms.uSoftness.value, 0.4);

  const medium = aoSnippet({ tier: 'medium' });
  assert.deepEqual(medium.defines, { TAPS: 8, BLUR_TAPS: 4 });
  assert.equal(medium.resolutionScale, 0.375);
  assert.equal(medium.radius, 0.6);

  const uniformRef = snippet.uniforms.uIntensity;
  snippet.update(0.016, {
    texelSize: [0.001, 0.002],
    intensity: 0.75,
    radius: 1.25,
    sharpness: 6,
    bias: 0.03,
    softness: 0.3,
  });
  assert.equal(snippet.uniforms.uIntensity, uniformRef);
  assert.deepEqual(snippet.uniforms.uTexelSize.value, [0.001, 0.002]);
  assert.equal(snippet.uniforms.uIntensity.value, 0.75);
  assert.equal(snippet.uniforms.uRadius.value, 1.25);
  assert.equal(snippet.uniforms.uSharpness.value, 6);
  assert.equal(snippet.uniforms.uBias.value, 0.03);
  assert.equal(snippet.uniforms.uSoftness.value, 0.3);
  assert.equal(snippet.update(0, null), undefined);
  assert.equal(aoSnippet({ intensity: 1.5 }).uniforms.uIntensity.value, 1);
  assert.throws(() => aoSnippet({ intensity: -1 }), TypeError);

  assert.throws(() => aoSnippet(null), TypeError);
  assert.throws(() => aoSnippet([]), TypeError);
  assert.throws(() => aoSnippet({ intensity: '0.5' }), TypeError);
  assert.throws(() => aoSnippet({ texelSize: [1] }), TypeError);
  assert.throws(() => aoSnippet({ texelSize: [1, 0] }), TypeError);
  assert.throws(() => aoSnippet({ texelSize: 'texel' }), TypeError);
  assert.throws(() => aoSnippet({ radius: 0 }), TypeError);
  assert.throws(() => aoSnippet({ sharpness: 0 }), TypeError);
  assert.throws(() => aoSnippet({ bias: -1 }), TypeError);
  assert.throws(() => aoSnippet({ softness: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { texelSize: [1] }), TypeError);
  assert.throws(() => snippet.update(0, { intensity: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { radius: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { sharpness: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { bias: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { softness: 0 }), TypeError);
});

test('the ao module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/ao/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
