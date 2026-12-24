import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ECHO_GLSL,
  ECHO_GLSL_SHA256,
  createEchoRig,
  echoSettings,
  echoSnippet,
  feedbackBlend,
  resolveEchoTier,
} from '../src/echo/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveEchoTier maps tiers to stable buffer, tap and resolution budgets', () => {
  assert.deepEqual(resolveEchoTier(), {
    quality: 'high',
    buffers: 2,
    resolutionScale: 1,
    maxTaps: 8,
    trailLength: 16,
    enabled: true,
  });
  assert.deepEqual(resolveEchoTier('medium'), {
    quality: 'medium',
    buffers: 2,
    resolutionScale: 0.75,
    maxTaps: 4,
    trailLength: 10,
    enabled: true,
  });
  assert.deepEqual(resolveEchoTier('low'), {
    quality: 'low',
    buffers: 1,
    resolutionScale: 0.5,
    maxTaps: 2,
    trailLength: 6,
    enabled: true,
  });
  assert.equal(resolveEchoTier({ tier: 'medium' }).maxTaps, 4);
  assert.equal(resolveEchoTier({ quality: 'low' }).buffers, 1);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveEchoTier(tier).quality, 'low');
  }
  assert.equal(resolveEchoTier('unknown').quality, 'high');
  assert.notEqual(resolveEchoTier('high'), resolveEchoTier('high'));
});

test('echoSettings validates and clamps the echo descriptor', () => {
  assert.deepEqual(echoSettings(), {
    decay: 0.85,
    tint: [1, 1, 1],
    offset: [0, 0],
    threshold: 0,
    strength: 0.5,
  });
  assert.deepEqual(echoSettings({
    decay: 2,
    tint: [2, -1, 0.5],
    offset: [2, -2],
    threshold: 3,
    strength: 4,
  }), {
    decay: 0.99,
    tint: [1, 0, 0.5],
    offset: [1, -1],
    threshold: 1,
    strength: 1,
  });
  assert.deepEqual(echoSettings({ decay: -1, threshold: -1, strength: -1 }), {
    decay: 0,
    tint: [1, 1, 1],
    offset: [0, 0],
    threshold: 0,
    strength: 0,
  });

  assert.throws(() => echoSettings(null), TypeError);
  assert.throws(() => echoSettings([]), TypeError);
  assert.throws(() => echoSettings({ decay: '1' }), TypeError);
  assert.throws(() => echoSettings({ decay: Number.NaN }), TypeError);
  assert.throws(() => echoSettings({ tint: 'white' }), TypeError);
  assert.throws(() => echoSettings({ tint: [1, 0] }), TypeError);
  assert.throws(() => echoSettings({ tint: [1, 0, '0'] }), TypeError);
  assert.throws(() => echoSettings({ offset: [1] }), TypeError);
  assert.throws(() => echoSettings({ offset: [1, '0'] }), TypeError);
  assert.throws(() => echoSettings({ threshold: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => echoSettings({ threshold: '0.5' }), TypeError);
  assert.throws(() => echoSettings({ strength: Number.NaN }), TypeError);
});

test('feedbackBlend blends decayed previous and current colors with threshold and tint', () => {
  const defaulted = feedbackBlend({}, [1, 0, 0], [0, 0, 0]);
  close(defaulted[0], 0.85);
  assert.equal(defaulted[1], 0);
  assert.equal(defaulted[2], 0);

  const fromCurrent = feedbackBlend({}, [0, 0, 0], [0, 1, 0]);
  assert.equal(fromCurrent[0], 0);
  close(fromCurrent[1], 0.5);
  assert.equal(fromCurrent[2], 0);

  const dropped = feedbackBlend({ decay: 1, strength: 0, threshold: 0.5 }, [0.4, 0.6, 0], [0, 0, 0]);
  assert.equal(dropped[0], 0);
  close(dropped[1], 0.6 * 0.99);
  assert.equal(dropped[2], 0);

  const tinted = feedbackBlend({ decay: 0.5, tint: [0.5, 1, 0], strength: 0 }, [1, 1, 1], [0, 0, 0]);
  close(tinted[0], 0.25);
  assert.equal(tinted[1], 0.5);
  assert.equal(tinted[2], 0);

  const clamped = feedbackBlend({ decay: 0.99, strength: 1 }, [1, 1, 1], [1, 1, 1]);
  assert.deepEqual(clamped, [1, 1, 1]);

  const combined = feedbackBlend({ decay: 0.5, tint: [0.5, 1, 1], strength: 0.25 }, [1, 1, 1], [0.4, 0.8, 0]);
  close(combined[0], 0.35);
  close(combined[1], 0.7);
  close(combined[2], 0.5);

  assert.throws(() => feedbackBlend(null, [0, 0, 0], [0, 0, 0]), TypeError);
  assert.throws(() => feedbackBlend({}, [1, 0], [0, 0, 0]), TypeError);
  assert.throws(() => feedbackBlend({}, [1, 0, '0'], [0, 0, 0]), TypeError);
  assert.throws(() => feedbackBlend({}, [0, 0, 0], [Number.NaN, 0, 0]), TypeError);
  assert.throws(() => feedbackBlend({ decay: '0.5' }, [0, 0, 0], [0, 0, 0]), TypeError);
});

test('createEchoRig eases strength toward a target and caps large deltas', () => {
  const rig = createEchoRig({ strength: 0.2, staticStrength: 0.1, speed: 4 });
  assert.equal(rig.strength, 0.2);
  assert.equal(rig.target, 0.2);
  assert.equal(rig.staticStrength, 0.1);
  assert.equal(rig.speed, 4);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.buffers, 2);
  assert.equal(rig.resolutionScale, 1);
  assert.equal(rig.maxTaps, 8);
  assert.equal(rig.trailLength, 16);
  assert.equal(rig.enabled, true);
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0.2 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.strength, second);
  assert.equal(rig.update(0), second);

  const capped = createEchoRig({ strength: 0.2, speed: 4 });
  capped.setTarget(1);
  const big = capped.update(10);
  const small = createEchoRig({ strength: 0.2, speed: 4 });
  small.setTarget(1);
  close(big, small.update(0.05));

  assert.equal(createEchoRig({ strength: 2 }).strength, 1);
  assert.equal(createEchoRig().strength, 0.5);
  assert.deepEqual(rig.settings(), {
    decay: 0.85,
    tint: [1, 1, 1],
    offset: [0, 0],
    threshold: 0,
    strength: 0.5,
  });

  const mixed = rig.blend([1, 0, 0], [0.2, 0.2, 0.2]);
  close(mixed[0], 0.85 + second * 0.2);
  close(mixed[1], second * 0.2);

  assert.throws(() => createEchoRig(null), TypeError);
  assert.throws(() => createEchoRig([]), TypeError);
  assert.throws(() => createEchoRig({ strength: -1 }), TypeError);
  assert.throws(() => createEchoRig({ strength: '0.5' }), TypeError);
  assert.throws(() => createEchoRig({ strength: Number.NaN }), TypeError);
  assert.throws(() => createEchoRig({ staticStrength: -1 }), TypeError);
  assert.throws(() => createEchoRig({ speed: 0 }), TypeError);
  assert.throws(() => createEchoRig({ speed: '4' }), TypeError);
  assert.throws(() => createEchoRig({ settings: null }), TypeError);
  assert.throws(() => createEchoRig({ settings: { decay: '0.5' } }), TypeError);
  assert.throws(() => createEchoRig({ settings: { tint: [1, 0] } }), TypeError);
  assert.throws(() => rig.setTarget(-1), TypeError);
  assert.throws(() => rig.setTarget('1'), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.setSettings({ offset: [1] }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0, 1, []), TypeError);
  assert.throws(() => rig.blend([0, 0, 0], [0, 0, 0], null), TypeError);
  assert.throws(() => rig.blend([0, 0, 0], [0, 0, 0], { decay: '0.5' }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('createEchoRig holds the static echo under reduced motion and switches tiers', () => {
  const rig = createEchoRig({ strength: 0.8, staticStrength: 0.25, settings: { decay: 0.5, tint: [1, 0.5, 0.25] } });
  rig.setTarget(1);
  assert.equal(rig.update(1 / 60, null, { reducedMotion: true }), 0.25);
  assert.equal(rig.strength, 0.25);
  assert.equal(rig.update(1 / 60, 1, { reducedMotion: true }), 0.25);

  const normal = rig.update(1 / 60);
  assert.ok(normal > 0.25);

  const budgets = rig.setTier('low');
  assert.deepEqual(budgets, resolveEchoTier('low'));
  assert.equal(rig.tier, 'low');
  assert.equal(rig.buffers, 1);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.maxTaps, 2);
  assert.equal(rig.trailLength, 6);
  assert.deepEqual(rig.snippet().defines, { ECHO_BUFFERS: 1, ECHO_MAX_TAPS: 2, ECHO_TRAIL_LENGTH: 6 });

  rig.update(1 / 60, 0.5, { tier: 'medium' });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.buffers, 2);
  assert.equal(rig.resolutionScale, 0.75);

  const updated = rig.setSettings({ decay: 0.75, tint: [0.5, 0.5, 0.5], threshold: 0.2, strength: 0.9 });
  assert.equal(updated.decay, 0.75);
  assert.deepEqual(updated.tint, [0.5, 0.5, 0.5]);
  assert.equal(updated.offset[0], 0);
  const copied = rig.settings();
  copied.tint[0] = 0.9;
  assert.equal(rig.settings().tint[0], 0.5);
  assert.equal(rig.blend([0.5, 0.5, 0.5], [0, 0, 0])[0], 0.75 * 0.5 * 0.5 + normal * 0);

  const overridden = rig.blend([0.5, 0.5, 0.5], [0.4, 0, 0], { decay: 0.5, strength: 0.25 });
  close(overridden[0], 0.5 * 0.5 * 0.5 + 0.25 * 0.4);

  rig.update(1 / 60, null, { settings: { decay: 0.1, threshold: 0.9 } });
  assert.equal(rig.settings().decay, 0.1);
  assert.equal(rig.settings().threshold, 0.9);
});

test('createEchoRig wires snippet helpers to its state', () => {
  const rig = createEchoRig({
    tier: 'medium',
    strength: 0.5,
    settings: { decay: 0.6, tint: [1, 0.5, 0.25], threshold: 0.1 },
  });
  const snippet = rig.snippet();
  assert.equal(snippet.name, 'echo');
  assert.equal(snippet.strength, 0.5);
  assert.equal(snippet.decay, 0.6);
  assert.deepEqual(snippet.tint, [1, 0.5, 0.25]);
  assert.equal(snippet.threshold, 0.1);
  assert.deepEqual(snippet.defines, { ECHO_BUFFERS: 2, ECHO_MAX_TAPS: 4, ECHO_TRAIL_LENGTH: 10 });
  assert.equal(snippet.uniforms.uStrength.value, 0.5);
  assert.equal(snippet.uniforms.uDecay.value, 0.6);
  assert.deepEqual(snippet.uniforms.uTint.value, [1, 0.5, 0.25]);
  assert.equal(snippet.uniforms.uPrevious.value, null);
  assert.equal(snippet.uniforms.uCurrent.value, null);

  const previous = { id: 'previous' };
  const current = { id: 'current' };
  const withTextures = rig.snippet({ previous, current });
  assert.equal(withTextures.uniforms.uPrevious.value, previous);
  assert.equal(withTextures.uniforms.uCurrent.value, current);
  assert.equal(withTextures.strength, 0.5);
});

test('echoSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(ECHO_GLSL_SHA256, hashOf(ECHO_GLSL));
  assert.match(ECHO_GLSL, /MIT License/);
  const snippet = echoSnippet();
  assert.equal(snippet.name, 'echo');
  assert.equal(snippet.fragment, ECHO_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, ECHO_GLSL_SHA256);
  assert.deepEqual(snippet.defines, { ECHO_BUFFERS: 2, ECHO_MAX_TAPS: 8, ECHO_TRAIL_LENGTH: 16 });
  assert.equal(snippet.buffers, 2);
  assert.equal(snippet.resolutionScale, 1);
  assert.equal(snippet.maxTaps, 8);
  assert.equal(snippet.trailLength, 16);
  assert.equal(snippet.decay, 0.85);
  assert.deepEqual(snippet.tint, [1, 1, 1]);
  assert.deepEqual(snippet.offset, [0, 0]);
  assert.equal(snippet.threshold, 0);
  assert.equal(snippet.strength, 0.5);
  assert.equal(snippet.uniforms.uDecay.value, 0.85);
  assert.deepEqual(snippet.uniforms.uTint.value, [1, 1, 1]);
  assert.deepEqual(snippet.uniforms.uOffset.value, [0, 0]);
  assert.equal(snippet.uniforms.uThreshold.value, 0);
  assert.equal(snippet.uniforms.uStrength.value, 0.5);
  assert.equal(snippet.uniforms.uPrevious.value, null);
  assert.equal(snippet.uniforms.uCurrent.value, null);

  assert.match(snippet.fragment, /uniform sampler2D uPrevious;/);
  assert.match(snippet.fragment, /uniform sampler2D uCurrent;/);
  assert.match(snippet.fragment, /uniform float uDecay;/);
  assert.match(snippet.fragment, /uniform vec3 uTint;/);
  assert.match(snippet.fragment, /uniform vec2 uOffset;/);
  assert.match(snippet.fragment, /uniform float uThreshold;/);
  assert.match(snippet.fragment, /uniform float uStrength;/);
  assert.match(snippet.fragment, /varying vec2 vUv;/);
  assert.match(snippet.fragment, /vec2 uv = clamp\(vUv \+ uOffset, 0\.0, 1\.0\);/);
  assert.match(snippet.fragment, /vec3 previous = texture2D\(uPrevious, uv\)\.rgb;/);
  assert.match(snippet.fragment, /vec3 current = texture2D\(uCurrent, vUv\)\.rgb;/);
  assert.match(snippet.fragment, /float luma = dot\(previous, vec3\(0\.2126, 0\.7152, 0\.0722\)\);/);
  assert.match(snippet.fragment, /previous = luma < uThreshold \? vec3\(0\.0\) : previous;/);
  assert.match(snippet.fragment, /vec3 echoed = uDecay \* previous \* uTint \+ uStrength \* current;/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(clamp\(echoed, 0\.0, 1\.0\), 1\.0\);/);

  const previous = { id: 'previous' };
  const current = { id: 'current' };
  const low = echoSnippet({
    tier: 'low',
    decay: 2,
    tint: [2, 0.5, -1],
    offset: [2, -2],
    threshold: 2,
    strength: 2,
    previous,
    current,
  });
  assert.deepEqual(low.defines, { ECHO_BUFFERS: 1, ECHO_MAX_TAPS: 2, ECHO_TRAIL_LENGTH: 6 });
  assert.equal(low.buffers, 1);
  assert.equal(low.resolutionScale, 0.5);
  assert.equal(low.decay, 0.99);
  assert.deepEqual(low.tint, [1, 0.5, 0]);
  assert.deepEqual(low.offset, [1, -1]);
  assert.equal(low.threshold, 1);
  assert.equal(low.strength, 1);
  assert.equal(low.uniforms.uDecay.value, 0.99);
  assert.deepEqual(low.uniforms.uTint.value, [1, 0.5, 0]);
  assert.deepEqual(low.uniforms.uOffset.value, [1, -1]);
  assert.equal(low.uniforms.uThreshold.value, 1);
  assert.equal(low.uniforms.uStrength.value, 1);
  assert.equal(low.uniforms.uPrevious.value, previous);
  assert.equal(low.uniforms.uCurrent.value, current);

  const medium = echoSnippet({ tier: 'medium', strength: 0.4 });
  assert.deepEqual(medium.defines, { ECHO_BUFFERS: 2, ECHO_MAX_TAPS: 4, ECHO_TRAIL_LENGTH: 10 });
  assert.equal(medium.strength, 0.4);
  assert.equal(echoSnippet({ strength: 3 }).strength, 1);
  assert.equal(echoSnippet({ previous: null, current: null }).uniforms.uPrevious.value, null);

  const uniformRef = snippet.uniforms.uStrength;
  const nextPrevious = { id: 'next-previous' };
  const nextCurrent = { id: 'next-current' };
  snippet.update(0.016, {
    decay: 0.5,
    tint: [0.5, 0.5, 0.5],
    offset: [0.25, -0.25],
    threshold: 0.1,
    strength: 0.3,
    previous: nextPrevious,
    current: nextCurrent,
  });
  assert.equal(snippet.uniforms.uStrength, uniformRef);
  assert.equal(snippet.uniforms.uStrength.value, 0.3);
  assert.equal(snippet.uniforms.uDecay.value, 0.5);
  assert.deepEqual(snippet.uniforms.uTint.value, [0.5, 0.5, 0.5]);
  assert.deepEqual(snippet.uniforms.uOffset.value, [0.25, -0.25]);
  assert.equal(snippet.uniforms.uThreshold.value, 0.1);
  assert.equal(snippet.uniforms.uPrevious.value, nextPrevious);
  assert.equal(snippet.uniforms.uCurrent.value, nextCurrent);
  snippet.update(0, { decay: 2, strength: 2 });
  assert.equal(snippet.uniforms.uDecay.value, 0.99);
  assert.equal(snippet.uniforms.uStrength.value, 1);
  snippet.update(0, { strength: 0.8, previous: null, current: null });
  assert.equal(snippet.uniforms.uStrength.value, 0.8);
  assert.equal(snippet.uniforms.uPrevious.value, null);
  assert.equal(snippet.uniforms.uCurrent.value, null);
  assert.equal(snippet.update(0, null), undefined);

  assert.throws(() => echoSnippet(null), TypeError);
  assert.throws(() => echoSnippet([]), TypeError);
  assert.throws(() => echoSnippet({ decay: '0.5' }), TypeError);
  assert.equal(echoSnippet({ decay: -0.1 }).decay, 0);
  assert.throws(() => echoSnippet({ tint: [1, 0] }), TypeError);
  assert.throws(() => echoSnippet({ offset: [1] }), TypeError);
  assert.throws(() => echoSnippet({ threshold: '0.5' }), TypeError);
  assert.throws(() => echoSnippet({ strength: '0.5' }), TypeError);
  assert.throws(() => echoSnippet({ previous: 'texture' }), TypeError);
  assert.throws(() => echoSnippet({ current: 'texture' }), TypeError);
  assert.throws(() => snippet.update(-1, { strength: 0.5 }), TypeError);
  assert.throws(() => snippet.update(Number.NaN, { strength: 0.5 }), TypeError);
  assert.throws(() => snippet.update(0, []), TypeError);
  assert.throws(() => snippet.update(0, { decay: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { tint: [1, 0] }), TypeError);
  assert.throws(() => snippet.update(0, { offset: [1] }), TypeError);
  assert.throws(() => snippet.update(0, { threshold: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { strength: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { strength: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { previous: 'texture' }), TypeError);
  assert.throws(() => snippet.update(0, { current: 'texture' }), TypeError);
});

test('the echo module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/echo/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
