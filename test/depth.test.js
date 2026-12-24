import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DEPTH_GLSL,
  DEPTH_GLSL_SHA256,
  createDepthRig,
  depthDisplace,
  depthSettings,
  depthSnippet,
  parallaxLayer,
  resolveDepthTier,
} from '../src/depth/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const closeArray = (actual, expected, tolerance = 1e-9) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((entry, index) => close(entry, expected[index], tolerance));
};

test('resolveDepthTier maps tiers to stable layer, segment and step budgets', () => {
  assert.deepEqual(resolveDepthTier(), {
    quality: 'high',
    layers: 4,
    segments: 64,
    maxSteps: 24,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.deepEqual(resolveDepthTier('medium'), {
    quality: 'medium',
    layers: 3,
    segments: 32,
    maxSteps: 12,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.deepEqual(resolveDepthTier('low'), {
    quality: 'low',
    layers: 1,
    segments: 16,
    maxSteps: 6,
    resolutionScale: 0.25,
    enabled: true,
  });
  assert.equal(resolveDepthTier({ tier: 'medium' }).maxSteps, 12);
  assert.equal(resolveDepthTier({ quality: 'low' }).segments, 16);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveDepthTier(tier).quality, 'low');
  }
  assert.equal(resolveDepthTier('unknown').quality, 'high');
  assert.notEqual(resolveDepthTier('high'), resolveDepthTier('high'));
});

test('depthSettings validates and clamps the depth descriptor', () => {
  assert.deepEqual(depthSettings(), {
    depth: 0.5,
    strength: 0.5,
    focus: 0.5,
    offset: [0, 0],
    parallax: 0.5,
    invert: false,
  });
  assert.deepEqual(depthSettings({
    depth: 2,
    strength: 3,
    focus: -1,
    offset: [2, -2],
    parallax: 4,
    invert: true,
  }), {
    depth: 1,
    strength: 1,
    focus: 0,
    offset: [1, -1],
    parallax: 1,
    invert: true,
  });
  assert.deepEqual(depthSettings({
    depth: -1,
    strength: -1,
    focus: 2,
    offset: [-2, 2],
    parallax: -1,
    invert: false,
  }), {
    depth: 0,
    strength: 0,
    focus: 1,
    offset: [-1, 1],
    parallax: 0,
    invert: false,
  });

  assert.throws(() => depthSettings(null), TypeError);
  assert.throws(() => depthSettings([]), TypeError);
  assert.throws(() => depthSettings({ depth: '0.5' }), TypeError);
  assert.throws(() => depthSettings({ depth: Number.NaN }), TypeError);
  assert.throws(() => depthSettings({ strength: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => depthSettings({ focus: '0.5' }), TypeError);
  assert.throws(() => depthSettings({ focus: Number.NaN }), TypeError);
  assert.throws(() => depthSettings({ offset: 'grid' }), TypeError);
  assert.throws(() => depthSettings({ offset: [1] }), TypeError);
  assert.throws(() => depthSettings({ offset: [1, '0'] }), TypeError);
  assert.throws(() => depthSettings({ parallax: '0.5' }), TypeError);
  assert.throws(() => depthSettings({ parallax: Number.NaN }), TypeError);
  assert.throws(() => depthSettings({ invert: 'yes' }), TypeError);
  assert.throws(() => depthSettings({ invert: 1 }), TypeError);
});

test('depthDisplace returns a bounded deterministic displacement offset', () => {
  closeArray(depthDisplace(), [0, 0, 0]);
  closeArray(depthDisplace({ depth: 1, strength: 1, focus: 0.5 }, [1, 1], 1), [1, 1, 1]);
  closeArray(depthDisplace({ depth: 1, strength: 1, focus: 0.5 }, [0, 0], 1), [-1, -1, 1]);
  closeArray(depthDisplace({ depth: 1, strength: 1, focus: 0.5 }, [1, 1], 0), [-1, -1, -1]);
  closeArray(depthDisplace({ depth: 1, strength: 1, focus: 0.5 }, [1, 1], 0.75), [0.5, 0.5, 0.5]);
  closeArray(depthDisplace({ depth: 1, strength: 0.5, focus: 0.5 }, [1, 1], 1), [0.5, 0.5, 1]);
  closeArray(depthDisplace({ depth: 1, strength: 1, focus: 0.5, invert: true }, [1, 1], 0), [1, 1, 1]);
  closeArray(depthDisplace({ depth: 1, strength: 1, focus: 0.5, offset: [0.25, 0] }, [0.25, 0.5], 1), [0, 0, 1]);
  closeArray(depthDisplace({ depth: 2, strength: 2, focus: 0.5 }, [1, -1], 1), [1, -1, 1]);

  const sample = depthDisplace({}, [0.2, 0.8], 0.7);
  assert.deepEqual(depthDisplace({}, [0.2, 0.8], 0.7), sample);
  for (let i = 0; i <= 8; i += 1) {
    for (let j = 0; j <= 8; j += 1) {
      for (const value of [0, 0.25, 0.5, 0.75, 1]) {
        const offset = depthDisplace({ depth: 1, strength: 1 }, [i / 8, j / 8], value);
        for (const entry of offset) {
          assert.ok(entry >= -1 && entry <= 1, `${entry} stays in [-1, 1]`);
        }
      }
    }
  }

  assert.throws(() => depthDisplace(null), TypeError);
  assert.throws(() => depthDisplace([], [0.5, 0.5], 0.5), TypeError);
  assert.throws(() => depthDisplace({}, 'uv'), TypeError);
  assert.throws(() => depthDisplace({}, [0.5], 0.5), TypeError);
  assert.throws(() => depthDisplace({}, [0.5, '0.5'], 0.5), TypeError);
  assert.throws(() => depthDisplace({}, [0.5, 0.5], '0.5'), TypeError);
  assert.throws(() => depthDisplace({}, [0.5, 0.5], Number.NaN), TypeError);
  assert.throws(() => depthDisplace({ depth: '0.5' }, [0.5, 0.5], 0.5), TypeError);
});

test('parallaxLayer returns clamped pointer-driven layer offsets', () => {
  closeArray(parallaxLayer(), [0, 0]);
  closeArray(parallaxLayer({ parallax: 1, strength: 1 }, 0, [1, 0]), [-1, 0]);
  closeArray(parallaxLayer({ parallax: 1, strength: 1 }, 0, [0.25, -0.5]), [-0.25, 0.5]);
  closeArray(parallaxLayer({ parallax: 1, strength: 1 }, 1, [0.25, -0.5]), [-0.5, 1]);
  closeArray(parallaxLayer({ parallax: 1, strength: 1, offset: [0.5, -0.25] }, 0, [0.25, 0.5]), [0.25, -0.75]);
  closeArray(parallaxLayer({ parallax: 1, strength: 1 }, 4, [2, -2]), [-1, 1]);
  closeArray(parallaxLayer({ parallax: 0.5, strength: 0.5 }, 0, [0.5, -0.5]), [-0.125, 0.125]);
  assert.deepEqual(parallaxLayer({}, 2, [0.2, 0.4]), parallaxLayer({}, 2, [0.2, 0.4]));

  for (let layer = 0; layer <= 5; layer += 1) {
    for (const pointer of [[0, 0], [1, 0], [-1, 1], [0.3, -0.7]]) {
      const offset = parallaxLayer({ parallax: 1, strength: 1 }, layer, pointer);
      for (const entry of offset) {
        assert.ok(entry >= -1 && entry <= 1, `${entry} stays in [-1, 1]`);
      }
    }
  }

  assert.throws(() => parallaxLayer(null), TypeError);
  assert.throws(() => parallaxLayer([], 0, [0, 0]), TypeError);
  assert.throws(() => parallaxLayer({}, -1, [0, 0]), TypeError);
  assert.throws(() => parallaxLayer({}, '0', [0, 0]), TypeError);
  assert.throws(() => parallaxLayer({}, Number.NaN, [0, 0]), TypeError);
  assert.throws(() => parallaxLayer({}, 0, 'pointer'), TypeError);
  assert.throws(() => parallaxLayer({}, 0, [0.5]), TypeError);
  assert.throws(() => parallaxLayer({}, 0, [0.5, '0']), TypeError);
  assert.throws(() => parallaxLayer({ parallax: '0.5' }, 0, [0, 0]), TypeError);
});

test('createDepthRig eases strength toward a target and caps large deltas', () => {
  const rig = createDepthRig({ strength: 0.2, staticStrength: 0.1, ease: 4 });
  assert.equal(rig.strength, 0.2);
  assert.equal(rig.target, 0.2);
  assert.equal(rig.staticStrength, 0.1);
  assert.equal(rig.ease, 4);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.layers, 4);
  assert.equal(rig.segments, 64);
  assert.equal(rig.maxSteps, 24);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.enabled, true);
  assert.deepEqual(rig.pointer, [0, 0]);
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0.2 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.strength, second);
  assert.equal(rig.update(0), second);

  const capped = createDepthRig({ strength: 0.2, ease: 4 });
  capped.setTarget(1);
  const big = capped.update(10);
  const small = createDepthRig({ strength: 0.2, ease: 4 });
  small.setTarget(1);
  close(big, small.update(0.05));

  assert.equal(createDepthRig({ strength: 2 }).strength, 1);
  assert.equal(createDepthRig().strength, 0.5);
  assert.deepEqual(rig.settings(), {
    depth: 0.5,
    strength: 0.5,
    focus: 0.5,
    offset: [0, 0],
    parallax: 0.5,
    invert: false,
  });

  const reference = { ...rig.settings(), strength: second };
  closeArray(rig.displace([1, 1], 1), depthDisplace(reference, [1, 1], 1));
  closeArray(rig.displace([0.2, 0.8], 0.7), depthDisplace(reference, [0.2, 0.8], 0.7));
  closeArray(
    rig.displace([1, 1], 1, { depth: 0.25, strength: 0.5 }),
    depthDisplace({ ...reference, depth: 0.25, strength: 0.5 }, [1, 1], 1),
  );
  closeArray(rig.parallax(0, [0.5, -0.25]), parallaxLayer(reference, 0, [0.5, -0.25]));
  closeArray(rig.parallax(2), parallaxLayer(reference, 2, [0, 0]));
  closeArray(
    rig.parallax(1, [0.5, -0.25], { parallax: 1 }),
    parallaxLayer({ ...reference, parallax: 1 }, 1, [0.5, -0.25]),
  );

  assert.throws(() => createDepthRig(null), TypeError);
  assert.throws(() => createDepthRig([]), TypeError);
  assert.throws(() => createDepthRig({ strength: -1 }), TypeError);
  assert.throws(() => createDepthRig({ strength: '0.5' }), TypeError);
  assert.throws(() => createDepthRig({ strength: Number.NaN }), TypeError);
  assert.throws(() => createDepthRig({ staticStrength: -1 }), TypeError);
  assert.throws(() => createDepthRig({ ease: 0 }), TypeError);
  assert.throws(() => createDepthRig({ ease: '4' }), TypeError);
  assert.throws(() => createDepthRig({ settings: null }), TypeError);
  assert.throws(() => createDepthRig({ settings: { depth: '0.5' } }), TypeError);
  assert.throws(() => createDepthRig({ settings: { invert: 'yes' } }), TypeError);
  assert.throws(() => rig.setTarget(-1), TypeError);
  assert.throws(() => rig.setTarget('1'), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.setSettings({ offset: [1] }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0, 1, []), TypeError);
  assert.throws(() => rig.update(0, 1, { pointer: [1] }), TypeError);
  assert.throws(() => rig.update(0, 1, { pointer: 'pointer' }), TypeError);
  assert.throws(() => rig.update(0, 1, { settings: null }), TypeError);
  assert.throws(() => rig.update(0, 1, { tier: 'medium', settings: { focus: '0.5' } }), TypeError);
  assert.throws(() => rig.displace('uv'), TypeError);
  assert.throws(() => rig.displace([1, 1], '1'), TypeError);
  assert.throws(() => rig.displace([1, 1], 1, null), TypeError);
  assert.throws(() => rig.displace([1, 1], 1, { depth: '0.5' }), TypeError);
  assert.throws(() => rig.parallax('0'), TypeError);
  assert.throws(() => rig.parallax(0, 'pointer'), TypeError);
  assert.throws(() => rig.parallax(0, [0, 0], null), TypeError);
  assert.throws(() => rig.parallax(0, [0, 0], { parallax: '0.5' }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('createDepthRig holds the static frame under reduced motion and switches tiers', () => {
  const rig = createDepthRig({
    strength: 0.8,
    staticStrength: 0.25,
    settings: { depth: 0.4, offset: [0.1, -0.1], invert: true },
  });
  rig.setTarget(1);
  assert.equal(rig.update(1 / 60, null, { reducedMotion: true }), 0.25);
  assert.equal(rig.strength, 0.25);
  assert.equal(rig.update(1 / 60, 1, { reducedMotion: true }), 0.25);

  const normal = rig.update(1 / 60);
  assert.ok(normal > 0.25);

  const budgets = rig.setTier('low');
  assert.deepEqual(budgets, resolveDepthTier('low'));
  assert.equal(rig.tier, 'low');
  assert.equal(rig.layers, 1);
  assert.equal(rig.segments, 16);
  assert.equal(rig.maxSteps, 6);
  assert.equal(rig.resolutionScale, 0.25);
  assert.deepEqual(rig.snippet().defines, { DEPTH_LAYERS: 1, DEPTH_SEGMENTS: 16, DEPTH_STEPS: 6 });

  rig.update(1 / 60, 0.5, { tier: 'medium' });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.layers, 3);
  assert.equal(rig.segments, 32);
  assert.equal(rig.resolutionScale, 0.375);

  const updated = rig.setSettings({
    depth: 0.75,
    focus: 0.25,
    offset: [0.5, -0.5],
    parallax: 0.25,
    invert: false,
  });
  assert.equal(updated.depth, 0.75);
  assert.equal(updated.focus, 0.25);
  assert.deepEqual(updated.offset, [0.5, -0.5]);
  assert.equal(updated.parallax, 0.25);
  assert.equal(updated.invert, false);
  const copied = rig.settings();
  copied.offset[0] = 9;
  assert.equal(rig.settings().offset[0], 0.5);

  rig.update(1 / 60, null, { pointer: [0.5, -0.25] });
  assert.deepEqual(rig.pointer, [0.5, -0.25]);
  closeArray(
    rig.parallax(1),
    parallaxLayer({ ...rig.settings(), strength: rig.strength }, 1, [0.5, -0.25]),
  );
  closeArray(rig.parallax(0, [1, 0], { parallax: 0 }), [0.5, -0.5]);

  rig.update(1 / 60, null, { settings: { depth: 0.1, focus: 0.9 } });
  assert.equal(rig.settings().depth, 0.1);
  assert.equal(rig.settings().focus, 0.9);
});

test('createDepthRig wires snippet helpers to its state', () => {
  const rig = createDepthRig({
    tier: 'medium',
    strength: 0.5,
    settings: { depth: 0.4, focus: 0.3, offset: [0.2, -0.2], parallax: 0.6, invert: true },
  });
  rig.update(0, null, { pointer: [0.25, -0.25] });
  const snippet = rig.snippet();
  assert.equal(snippet.name, 'depth');
  assert.equal(snippet.depth, 0.4);
  assert.equal(snippet.strength, 0.5);
  assert.equal(snippet.focus, 0.3);
  assert.deepEqual(snippet.offset, [0.2, -0.2]);
  assert.deepEqual(snippet.pointer, [0.25, -0.25]);
  assert.equal(snippet.parallax, 0.6);
  assert.equal(snippet.invert, true);
  assert.deepEqual(snippet.defines, { DEPTH_LAYERS: 3, DEPTH_SEGMENTS: 32, DEPTH_STEPS: 12 });
  assert.equal(snippet.uniforms.uDepth.value, null);
  assert.equal(snippet.uniforms.uDepthScale.value, 0.4);
  assert.equal(snippet.uniforms.uStrength.value, 0.5);
  assert.equal(snippet.uniforms.uFocus.value, 0.3);
  assert.deepEqual(snippet.uniforms.uOffset.value, [0.2, -0.2]);
  assert.deepEqual(snippet.uniforms.uPointer.value, [0.25, -0.25]);
  assert.equal(snippet.uniforms.uParallax.value, 0.6);
  assert.equal(snippet.uniforms.uInvert.value, 1);

  const texture = { id: 'depth-map' };
  const overridden = rig.snippet({ strength: 0.9, depthMap: texture });
  assert.equal(overridden.strength, 0.9);
  assert.equal(overridden.depth, 0.4);
  assert.equal(overridden.uniforms.uStrength.value, 0.9);
  assert.equal(overridden.uniforms.uDepth.value, texture);
});

test('depthSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(DEPTH_GLSL_SHA256, hashOf(DEPTH_GLSL));
  assert.match(DEPTH_GLSL, /MIT License/);
  const snippet = depthSnippet();
  assert.equal(snippet.name, 'depth');
  assert.equal(snippet.fragment, DEPTH_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, DEPTH_GLSL_SHA256);
  assert.deepEqual(snippet.defines, { DEPTH_LAYERS: 4, DEPTH_SEGMENTS: 64, DEPTH_STEPS: 24 });
  assert.equal(snippet.layers, 4);
  assert.equal(snippet.segments, 64);
  assert.equal(snippet.maxSteps, 24);
  assert.equal(snippet.resolutionScale, 0.5);
  assert.equal(snippet.depth, 0.5);
  assert.equal(snippet.strength, 0.5);
  assert.equal(snippet.focus, 0.5);
  assert.deepEqual(snippet.offset, [0, 0]);
  assert.deepEqual(snippet.pointer, [0, 0]);
  assert.equal(snippet.parallax, 0.5);
  assert.equal(snippet.invert, false);
  assert.equal(snippet.uniforms.uDepth.value, null);
  assert.equal(snippet.uniforms.uDepthScale.value, 0.5);
  assert.equal(snippet.uniforms.uStrength.value, 0.5);
  assert.equal(snippet.uniforms.uFocus.value, 0.5);
  assert.deepEqual(snippet.uniforms.uOffset.value, [0, 0]);
  assert.deepEqual(snippet.uniforms.uPointer.value, [0, 0]);
  assert.equal(snippet.uniforms.uParallax.value, 0.5);
  assert.equal(snippet.uniforms.uInvert.value, 0);

  assert.match(snippet.fragment, /uniform sampler2D uDepth;/);
  assert.match(snippet.fragment, /uniform float uDepthScale;/);
  assert.match(snippet.fragment, /uniform float uStrength;/);
  assert.match(snippet.fragment, /uniform float uFocus;/);
  assert.match(snippet.fragment, /uniform vec2 uOffset;/);
  assert.match(snippet.fragment, /uniform vec2 uPointer;/);
  assert.match(snippet.fragment, /uniform float uParallax;/);
  assert.match(snippet.fragment, /uniform float uInvert;/);
  assert.match(snippet.fragment, /varying vec2 vUv;/);
  assert.match(snippet.fragment, /for \(int i = 0; i < DEPTH_STEPS; i \+= 1\)/);
  assert.match(snippet.fragment, /clamp\(\(sampleDepth - uFocus\) \* 2\.0 \* \(1\.0 \+ t\), -1\.0, 1\.0\)/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(clamp\(displaced, -1\.0, 1\.0\) \* 0\.5 \+ 0\.5, 1\.0\);/);

  const texture = { id: 'depth' };
  const low = depthSnippet({
    tier: 'low',
    depth: 2,
    strength: 2,
    focus: -1,
    offset: [2, -2],
    parallax: 2,
    invert: true,
    pointer: [2, -2],
    depthMap: texture,
  });
  assert.deepEqual(low.defines, { DEPTH_LAYERS: 1, DEPTH_SEGMENTS: 16, DEPTH_STEPS: 6 });
  assert.equal(low.layers, 1);
  assert.equal(low.segments, 16);
  assert.equal(low.maxSteps, 6);
  assert.equal(low.resolutionScale, 0.25);
  assert.equal(low.depth, 1);
  assert.equal(low.strength, 1);
  assert.equal(low.focus, 0);
  assert.deepEqual(low.offset, [1, -1]);
  assert.equal(low.parallax, 1);
  assert.equal(low.invert, true);
  assert.deepEqual(low.pointer, [1, -1]);
  assert.equal(low.uniforms.uDepth.value, texture);
  assert.equal(low.uniforms.uDepthScale.value, 1);
  assert.equal(low.uniforms.uStrength.value, 1);
  assert.equal(low.uniforms.uFocus.value, 0);
  assert.deepEqual(low.uniforms.uOffset.value, [1, -1]);
  assert.equal(low.uniforms.uParallax.value, 1);
  assert.equal(low.uniforms.uInvert.value, 1);
  assert.deepEqual(low.uniforms.uPointer.value, [1, -1]);

  const medium = depthSnippet({ tier: 'medium', depth: 0.25 });
  assert.deepEqual(medium.defines, { DEPTH_LAYERS: 3, DEPTH_SEGMENTS: 32, DEPTH_STEPS: 12 });
  assert.equal(medium.depth, 0.25);
  assert.equal(depthSnippet({ depth: 3 }).depth, 1);

  const uniformRef = snippet.uniforms.uStrength;
  const nextTexture = { id: 'next-depth' };
  snippet.update(0.016, {
    depthMap: nextTexture,
    depth: 0.3,
    strength: 0.4,
    focus: 0.2,
    offset: [0.25, -0.25],
    pointer: [-0.5, 0.5],
    parallax: 0.8,
    invert: true,
  });
  assert.equal(snippet.uniforms.uStrength, uniformRef);
  assert.equal(snippet.uniforms.uDepth.value, nextTexture);
  assert.equal(snippet.uniforms.uDepthScale.value, 0.3);
  assert.equal(snippet.uniforms.uStrength.value, 0.4);
  assert.equal(snippet.uniforms.uFocus.value, 0.2);
  assert.deepEqual(snippet.uniforms.uOffset.value, [0.25, -0.25]);
  assert.deepEqual(snippet.uniforms.uPointer.value, [-0.5, 0.5]);
  assert.equal(snippet.uniforms.uParallax.value, 0.8);
  assert.equal(snippet.uniforms.uInvert.value, 1);
  snippet.update(0, {
    depth: 2,
    strength: 2,
    focus: 2,
    offset: [2, -2],
    pointer: [2, -2],
    parallax: 2,
    invert: false,
    depthMap: null,
  });
  assert.equal(snippet.uniforms.uDepth.value, null);
  assert.equal(snippet.uniforms.uDepthScale.value, 1);
  assert.equal(snippet.uniforms.uStrength.value, 1);
  assert.equal(snippet.uniforms.uFocus.value, 1);
  assert.deepEqual(snippet.uniforms.uOffset.value, [1, -1]);
  assert.deepEqual(snippet.uniforms.uPointer.value, [1, -1]);
  assert.equal(snippet.uniforms.uParallax.value, 1);
  assert.equal(snippet.uniforms.uInvert.value, 0);
  assert.equal(snippet.update(0, null), undefined);

  assert.throws(() => depthSnippet(null), TypeError);
  assert.throws(() => depthSnippet([]), TypeError);
  assert.throws(() => depthSnippet({ depth: '0.5' }), TypeError);
  assert.throws(() => depthSnippet({ strength: '0.5' }), TypeError);
  assert.throws(() => depthSnippet({ focus: '0.5' }), TypeError);
  assert.throws(() => depthSnippet({ offset: [1] }), TypeError);
  assert.throws(() => depthSnippet({ pointer: [1] }), TypeError);
  assert.throws(() => depthSnippet({ pointer: 'cursor' }), TypeError);
  assert.throws(() => depthSnippet({ parallax: '0.5' }), TypeError);
  assert.throws(() => depthSnippet({ invert: 'yes' }), TypeError);
  assert.throws(() => depthSnippet({ depthMap: 'texture' }), TypeError);
  assert.throws(() => snippet.update(-1, { strength: 0.5 }), TypeError);
  assert.throws(() => snippet.update(Number.NaN, { strength: 0.5 }), TypeError);
  assert.throws(() => snippet.update(0, []), TypeError);
  assert.throws(() => snippet.update(0, { depth: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { strength: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { focus: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { offset: [1] }), TypeError);
  assert.throws(() => snippet.update(0, { pointer: [1] }), TypeError);
  assert.throws(() => snippet.update(0, { parallax: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { invert: 'yes' }), TypeError);
  assert.throws(() => snippet.update(0, { depthMap: 'texture' }), TypeError);
});

test('the depth module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/depth/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
