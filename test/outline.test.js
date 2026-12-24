import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  OUTLINE_GLSL,
  OUTLINE_GLSL_SHA256,
  createOutlineRig,
  edgeStrength,
  invertedHullOffset,
  outlineSnippet,
  resolveOutlineTier,
} from '../src/outline/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveOutlineTier maps tiers to stable tap, thickness and threshold budgets', () => {
  assert.deepEqual(resolveOutlineTier(), {
    quality: 'high',
    taps: 8,
    thickness: 1.5,
    threshold: 0.12,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.deepEqual(resolveOutlineTier('medium'), {
    quality: 'medium',
    taps: 4,
    thickness: 1.0,
    threshold: 0.18,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.deepEqual(resolveOutlineTier('low'), {
    quality: 'low',
    taps: 2,
    thickness: 0.75,
    threshold: 0.24,
    resolutionScale: 0.25,
    enabled: true,
  });
  assert.equal(resolveOutlineTier({ tier: 'medium' }).taps, 4);
  assert.equal(resolveOutlineTier({ quality: 'low' }).threshold, 0.24);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveOutlineTier(tier).quality, 'low');
  }
  assert.equal(resolveOutlineTier('unknown').quality, 'high');
  assert.notEqual(resolveOutlineTier('high'), resolveOutlineTier('high'));
});

test('edgeStrength clamps the largest depth difference past the threshold', () => {
  assert.equal(edgeStrength(5, [5, 5, 5]), 0);
  assert.equal(edgeStrength(5, [5, 5.1], { threshold: 0.1 }), 0);
  close(edgeStrength(5, [5.35], { threshold: 0.1, scale: 0.5 }), 0.5);
  close(edgeStrength(5, [5.35]), 0.5);
  assert.equal(edgeStrength(5, [10]), 1);
  assert.equal(edgeStrength(5, [0]), 1);
  close(edgeStrength(5, [5.05, 5.35, 5.2], { threshold: 0.1, scale: 0.5 }), 0.5);
  close(edgeStrength(5, [5.3], { threshold: 0, scale: 0.3 }), 1);
  close(edgeStrength(0, [0.02], { threshold: 0, scale: 0.2 }), 0.1);
  assert.equal(edgeStrength(5, [5.4], { threshold: 1 }), 0);

  assert.throws(() => edgeStrength(-1, [1]), TypeError);
  assert.throws(() => edgeStrength(Number.NaN, [1]), TypeError);
  assert.throws(() => edgeStrength(1, []), TypeError);
  assert.throws(() => edgeStrength(1, 'depths'), TypeError);
  assert.throws(() => edgeStrength(1, [1, -2]), TypeError);
  assert.throws(() => edgeStrength(1, [1, Number.NaN]), TypeError);
  assert.throws(() => edgeStrength(1, [1], null), TypeError);
  assert.throws(() => edgeStrength(1, [1], []), TypeError);
  assert.throws(() => edgeStrength(1, [1], { threshold: -0.1 }), TypeError);
  assert.throws(() => edgeStrength(1, [1], { threshold: Number.NaN }), TypeError);
  assert.throws(() => edgeStrength(1, [1], { scale: 0 }), TypeError);
  assert.throws(() => edgeStrength(1, [1], { scale: -1 }), TypeError);
  assert.throws(() => edgeStrength(1, [1], { scale: Number.NaN }), TypeError);
});

test('invertedHullOffset normalizes the normal and extrudes it by the thickness', () => {
  assert.deepEqual(invertedHullOffset([0, 0, 1], 1), [0, 0, 1]);
  assert.deepEqual(invertedHullOffset([0, 0, 2], 1.5), [0, 0, 1.5]);
  const angled = invertedHullOffset([1, 2, 2], 0.5);
  close(angled[0], 0.5 / 3);
  close(angled[1], 1 / 3);
  close(angled[2], 1 / 3);
  close(Math.hypot(...angled), 0.5, 1e-12);
  const defaulted = invertedHullOffset([3, 0, 4]);
  close(defaulted[0], 0.6);
  close(defaulted[1], 0);
  close(defaulted[2], 0.8);
  assert.deepEqual(invertedHullOffset([0, 0, -2]), [0, 0, -1]);

  assert.throws(() => invertedHullOffset([0, 0, 0]), TypeError);
  assert.throws(() => invertedHullOffset([1, 2]), TypeError);
  assert.throws(() => invertedHullOffset('normal'), TypeError);
  assert.throws(() => invertedHullOffset([0, Number.NaN, 1]), TypeError);
  assert.throws(() => invertedHullOffset([0, Infinity, 1]), TypeError);
  assert.throws(() => invertedHullOffset([0, 0, 1], 0), TypeError);
  assert.throws(() => invertedHullOffset([0, 0, 1], -1), TypeError);
  assert.throws(() => invertedHullOffset([0, 0, 1], Number.NaN), TypeError);
  assert.throws(() => invertedHullOffset([0, 0, 1], '1'), TypeError);
});

test('createOutlineRig eases thickness toward a target and caps large deltas', () => {
  const rig = createOutlineRig({ thickness: 1, speed: 4 });
  assert.equal(rig.thickness, 1);
  assert.equal(rig.target, 1);
  assert.equal(rig.staticThickness, 1);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.taps, 8);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.enabled, true);
  assert.equal(rig.speed, 4);
  assert.equal(rig.threshold, 0.12);
  assert.equal(rig.scale, 0.5);
  assert.equal(rig.setTarget(2), 2);

  const first = rig.update(1 / 60);
  assert.ok(first > 1 && first < 2);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 2);
  assert.equal(rig.thickness, second);
  assert.equal(rig.update(0), second);

  const big = createOutlineRig({ thickness: 1, speed: 4 });
  big.setTarget(2);
  const reference = createOutlineRig({ thickness: 1, speed: 4 });
  reference.setTarget(2);
  close(big.update(5), reference.update(0.05), 1e-12);

  const defaults = createOutlineRig();
  assert.equal(defaults.thickness, 1.5);
  assert.equal(defaults.staticThickness, 1.5);
  assert.equal(createOutlineRig({ staticThickness: 3 }).staticThickness, 3);

  assert.throws(() => createOutlineRig(null), TypeError);
  assert.throws(() => createOutlineRig([]), TypeError);
  assert.throws(() => createOutlineRig({ thickness: 0 }), TypeError);
  assert.throws(() => createOutlineRig({ thickness: '0.5' }), TypeError);
  assert.throws(() => createOutlineRig({ staticThickness: Number.NaN }), TypeError);
  assert.throws(() => createOutlineRig({ speed: 0 }), TypeError);
  assert.throws(() => createOutlineRig({ threshold: -1 }), TypeError);
  assert.throws(() => createOutlineRig({ scale: 0 }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, undefined, null), TypeError);
  assert.throws(() => rig.setTarget('0.5'), TypeError);
  assert.throws(() => rig.setTarget(Number.NaN), TypeError);
  assert.throws(() => rig.setTarget(0), TypeError);
});

test('createOutlineRig holds the static pose under reduced motion and switches tiers', () => {
  const rig = createOutlineRig({ thickness: 1, staticThickness: 2.5, speed: 4 });
  rig.setTarget(2);
  assert.equal(rig.update(0.05, undefined, { reducedMotion: true }), 2.5);
  assert.equal(rig.thickness, 2.5);
  assert.equal(rig.target, 2);
  const resumed = rig.update(0.05, undefined, { reducedMotion: false });
  assert.ok(resumed < 2.5 && resumed > 2);

  rig.update(0.016, undefined, { tier: 'low' });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.taps, 2);
  assert.equal(rig.resolutionScale, 0.25);
  assert.deepEqual(rig.setTier('medium'), {
    quality: 'medium',
    taps: 4,
    thickness: 1.0,
    threshold: 0.18,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.equal(rig.setTier('static').quality, 'low');
  const defaults = createOutlineRig({ thickness: 0.9 });
  assert.equal(defaults.staticThickness, 0.9);
  defaults.setTarget(2);
  assert.equal(defaults.update(1, 2, { reducedMotion: true }), 0.9);
});

test('createOutlineRig edge, hull and snippet follow the current tier and settings', () => {
  const rig = createOutlineRig({
    thickness: 1.25,
    tier: 'medium',
    threshold: 0.3,
    scale: 0.75,
  });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.taps, 4);
  assert.equal(rig.resolutionScale, 0.375);
  assert.equal(rig.scale, 0.75);

  close(rig.edge(5, [5.35]), (0.35 - 0.3) / 0.75);
  assert.equal(rig.edge(5, [5.2]), 0);
  close(rig.edge(5, [5.8], { threshold: 0.1, scale: 0.5 }), 1);
  close(rig.edge(5, [5.35], { threshold: 0 }), 0.35 / 0.75);

  assert.deepEqual(rig.hull([0, 0, 4]), [0, 0, 1.25]);
  assert.deepEqual(rig.hull([0, 0, 4], 3), [0, 0, 3]);
  rig.setTarget(1.25);
  rig.update(0.05, 2);
  const live = rig.thickness;
  close(rig.hull([3, 0, 4])[0], 0.6 * live, 1e-12);

  const snippet = rig.snippet();
  assert.equal(snippet.name, 'outline');
  assert.deepEqual(snippet.defines, { TAPS: 4 });
  assert.equal(snippet.taps, 4);
  assert.equal(snippet.resolutionScale, 0.375);
  assert.equal(snippet.uniforms.uThickness.value, rig.thickness);
  assert.equal(snippet.uniforms.uThreshold.value, 0.3);
  assert.equal(snippet.uniforms.uScale.value, 0.75);

  rig.setTier('low');
  const low = rig.snippet();
  assert.deepEqual(low.defines, { TAPS: 2 });
  assert.equal(low.taps, 2);
  assert.equal(low.resolutionScale, 0.25);
  assert.equal(rig.snippet({ tier: 'high' }).defines.TAPS, 8);
  assert.equal(rig.snippet({ thickness: 2 }).uniforms.uThickness.value, 2);
  close(rig.snippet({ opacity: 0.4 }).uniforms.uOpacity.value, 0.4);

  assert.throws(() => rig.edge(-1, [1]), TypeError);
  assert.throws(() => rig.edge(5, [5], null), TypeError);
  assert.throws(() => rig.edge(5, []), TypeError);
  assert.throws(() => rig.hull([0, 0, 0]), TypeError);
  assert.throws(() => rig.hull('normal'), TypeError);
  assert.throws(() => rig.hull([0, 0, 1], 0), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.snippet([]), TypeError);
  assert.throws(() => rig.snippet({ thickness: 0 }), TypeError);
});

test('outlineSnippet is MIT, hash-pinned and wired for tiered depth-edge outline', () => {
  assert.equal(OUTLINE_GLSL_SHA256, hashOf(OUTLINE_GLSL));
  const snippet = outlineSnippet();
  assert.equal(snippet.name, 'outline');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, OUTLINE_GLSL_SHA256);
  assert.equal(hashOf(snippet.fragment), snippet.sha256);
  assert.deepEqual(snippet.defines, { TAPS: 8 });
  assert.equal(snippet.taps, 8);
  assert.equal(snippet.thickness, 1.5);
  assert.equal(snippet.threshold, 0.12);
  assert.equal(snippet.resolutionScale, 0.5);
  assert.deepEqual(snippet.uniforms.uTexelSize.value, [1 / 1280, 1 / 720]);
  assert.equal(snippet.uniforms.uThickness.value, 1.5);
  assert.equal(snippet.uniforms.uThreshold.value, 0.12);
  assert.equal(snippet.uniforms.uScale.value, 0.5);
  assert.deepEqual(snippet.uniforms.uColor.value, [0, 0, 0]);
  assert.equal(snippet.uniforms.uOpacity.value, 1);
  assert.match(snippet.fragment, /MIT License/);
  assert.match(snippet.fragment, /uniform sampler2D uDepth;/);
  assert.match(snippet.fragment, /uniform vec2 uTexelSize;/);
  assert.match(snippet.fragment, /uniform float uThickness;/);
  assert.match(snippet.fragment, /uniform float uThreshold;/);
  assert.match(snippet.fragment, /uniform float uScale;/);
  assert.match(snippet.fragment, /uniform vec3 uColor;/);
  assert.match(snippet.fragment, /uniform float uOpacity;/);
  assert.match(snippet.fragment, /for \(int i = 0; i < TAPS; i \+= 1\)/);
  assert.match(snippet.fragment, /float edgeStrength\(float centre, float neighbour\)/);
  assert.match(snippet.fragment, /float outlineMask\(vec2 uv\)/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(uColor, edge \* uOpacity\);/);

  const low = outlineSnippet({
    tier: 'low',
    texelSize: [0.5, 0.25],
    thickness: 2,
    threshold: 0.4,
    scale: 0.25,
    color: [1, 0.5, 0],
    opacity: 0.8,
  });
  assert.deepEqual(low.defines, { TAPS: 2 });
  assert.equal(low.taps, 2);
  assert.equal(low.thickness, 2);
  assert.equal(low.threshold, 0.4);
  assert.equal(low.resolutionScale, 0.25);
  assert.deepEqual(low.uniforms.uTexelSize.value, [0.5, 0.25]);
  assert.equal(low.uniforms.uThickness.value, 2);
  assert.equal(low.uniforms.uThreshold.value, 0.4);
  assert.equal(low.uniforms.uScale.value, 0.25);
  assert.deepEqual(low.uniforms.uColor.value, [1, 0.5, 0]);
  assert.equal(low.uniforms.uOpacity.value, 0.8);

  const medium = outlineSnippet({ tier: 'medium' });
  assert.deepEqual(medium.defines, { TAPS: 4 });
  assert.equal(medium.resolutionScale, 0.375);
  assert.equal(medium.thickness, 1.0);
  assert.equal(medium.threshold, 0.18);
  assert.equal(outlineSnippet({ threshold: 2 }).uniforms.uThreshold.value, 1);
  assert.deepEqual(outlineSnippet({ color: [1.5, 0, 0] }).uniforms.uColor.value, [1, 0, 0]);
  assert.equal(outlineSnippet({ opacity: 3 }).uniforms.uOpacity.value, 1);

  const uniformRef = snippet.uniforms.uThickness;
  snippet.update(0.016, {
    texelSize: [0.001, 0.002],
    thickness: 1.75,
    threshold: 0.2,
    scale: 0.6,
    color: [0.1, 0.2, 0.3],
    opacity: 0.5,
  });
  assert.equal(snippet.uniforms.uThickness, uniformRef);
  assert.deepEqual(snippet.uniforms.uTexelSize.value, [0.001, 0.002]);
  assert.equal(snippet.uniforms.uThickness.value, 1.75);
  assert.equal(snippet.uniforms.uThreshold.value, 0.2);
  assert.equal(snippet.uniforms.uScale.value, 0.6);
  assert.deepEqual(snippet.uniforms.uColor.value, [0.1, 0.2, 0.3]);
  assert.equal(snippet.uniforms.uOpacity.value, 0.5);
  assert.equal(snippet.update(0, null), undefined);

  assert.throws(() => outlineSnippet(null), TypeError);
  assert.throws(() => outlineSnippet([]), TypeError);
  assert.throws(() => outlineSnippet({ thickness: 0 }), TypeError);
  assert.throws(() => outlineSnippet({ thickness: '0.5' }), TypeError);
  assert.throws(() => outlineSnippet({ threshold: -1 }), TypeError);
  assert.throws(() => outlineSnippet({ scale: 0 }), TypeError);
  assert.throws(() => outlineSnippet({ texelSize: [1] }), TypeError);
  assert.throws(() => outlineSnippet({ texelSize: [1, 0] }), TypeError);
  assert.throws(() => outlineSnippet({ texelSize: 'texel' }), TypeError);
  assert.throws(() => outlineSnippet({ color: [1, 2] }), TypeError);
  assert.throws(() => outlineSnippet({ color: [0, 0, -1] }), TypeError);
  assert.throws(() => outlineSnippet({ opacity: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { texelSize: [1] }), TypeError);
  assert.throws(() => snippet.update(0, { thickness: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { threshold: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { scale: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { color: [1, 2] }), TypeError);
  assert.throws(() => snippet.update(0, { opacity: -1 }), TypeError);
});

test('the outline module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/outline/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
