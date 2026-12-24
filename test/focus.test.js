import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  FOCUS_FRAGMENT,
  FOCUS_FRAGMENT_SHA256,
  circleOfConfusion,
  createFocusRig,
  dofPass,
  resolveFocusTier,
} from '../src/focus/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');

test('resolveFocusTier maps tiers to stable tap and blur budgets', () => {
  assert.deepEqual(resolveFocusTier(), { quality: 'high', taps: 16, maxBlur: 8, enabled: true });
  assert.deepEqual(resolveFocusTier('high'), { quality: 'high', taps: 16, maxBlur: 8, enabled: true });
  assert.deepEqual(resolveFocusTier('medium'), { quality: 'medium', taps: 8, maxBlur: 5, enabled: true });
  assert.deepEqual(resolveFocusTier('low'), { quality: 'low', taps: 4, maxBlur: 2.5, enabled: true });
  assert.deepEqual(resolveFocusTier({ quality: 'medium' }), { quality: 'medium', taps: 8, maxBlur: 5, enabled: true });
  assert.deepEqual(resolveFocusTier({ tier: 'low' }), { quality: 'low', taps: 4, maxBlur: 2.5, enabled: true });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveFocusTier(tier).quality, 'low');
  }
  assert.equal(resolveFocusTier('unknown').quality, 'high');
  assert.notEqual(resolveFocusTier('high'), resolveFocusTier('high'));
});

test('circleOfConfusion clamps blur and scales with aperture and range', () => {
  assert.equal(circleOfConfusion(2, 2), 0);
  assert.equal(circleOfConfusion(2, 2, 0), 0);
  assert.equal(circleOfConfusion(3, 1, 1, 2), 1);
  assert.equal(circleOfConfusion(2, 1, 0.5, 4), 0.125);
  assert.equal(circleOfConfusion(100, 1, 4, 1), 1);
  assert.equal(circleOfConfusion(0.5, 1, 2, 1), 1);
  assert.equal(circleOfConfusion(1, 1, 4, 1), 0);
  assert.throws(() => circleOfConfusion(-1), TypeError);
  assert.throws(() => circleOfConfusion(Number.NaN), TypeError);
  assert.throws(() => circleOfConfusion(1, 0), TypeError);
  assert.throws(() => circleOfConfusion(1, 1, -0.1), TypeError);
  assert.throws(() => circleOfConfusion(1, 1, 1, 0), TypeError);
  assert.throws(() => circleOfConfusion('1'), TypeError);
});

test('createFocusRig eases focus toward a target and caps large deltas', () => {
  const rig = createFocusRig({ focusDistance: 1, aperture: 0.5, range: 2, speed: 4 });
  assert.equal(rig.focus, 1);
  assert.equal(rig.targetFocus, 1);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.taps, 16);
  assert.equal(rig.maxBlur, 8);

  assert.equal(rig.setTarget(2), 2);
  const first = rig.update(1 / 60);
  assert.ok(first > 1 && first < 2);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 2);
  assert.ok(second < 1.2, '60 Hz easing does not snap to the target');

  const big = createFocusRig({ focusDistance: 1, speed: 4 });
  big.setTarget(3);
  const capped = big.update(5);
  const reference = createFocusRig({ focusDistance: 1, speed: 4 });
  reference.setTarget(3);
  assert.ok(Math.abs(capped - reference.update(0.05)) < 1e-12);

  assert.equal(rig.update(0), rig.focus);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, 0), TypeError);
  assert.throws(() => rig.update(0.016, null, null), TypeError);
  assert.throws(() => rig.setTarget('2'), TypeError);
});

test('createFocusRig holds a fixed focus under reduced motion and switches tiers', () => {
  const rig = createFocusRig({ focusDistance: 1, staticFocus: 3, aperture: 1, range: 1 });
  rig.setTarget(2);
  rig.update(0.05);
  assert.ok(rig.focus < 2);
  assert.equal(rig.update(0.05, 2, { reducedMotion: true }), 3);
  assert.equal(rig.focus, 3);
  assert.equal(rig.targetFocus, 2);
  assert.equal(rig.update(0.05, undefined, { reducedMotion: true }), 3);
  const resumed = rig.update(0.05, undefined, { reducedMotion: false });
  assert.ok(resumed > 2 && resumed < 3);
  assert.ok(rig.update(0.05, undefined, { reducedMotion: false }) < resumed);

  assert.deepEqual(rig.setTier('low'), { quality: 'low', taps: 4, maxBlur: 2.5, enabled: true });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.taps, 4);
  assert.equal(rig.maxBlur, 2.5);
  rig.update(0, undefined, { tier: 'medium' });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.taps, 8);

  const fixed = createFocusRig({ focusDistance: 2 });
  assert.equal(fixed.staticFocus, 2);
  assert.equal(fixed.update(1, 4, { reducedMotion: true }), 2);
});

test('createFocusRig samples blur and builds a matching depth-of-field pass', () => {
  const rig = createFocusRig({ focusDistance: 2, aperture: 0.5, range: 2, tier: 'medium' });
  assert.deepEqual(rig.sample(2), { coc: 0, blur: 0 });
  assert.deepEqual(rig.sample(6), { coc: 1, blur: 5 });
  const near = rig.sample(1);
  assert.ok(Math.abs(near.coc - 0.25) < 1e-12);
  assert.ok(Math.abs(near.blur - 1.25) < 1e-12);
  assert.throws(() => rig.sample(-1), TypeError);

  const pass = rig.pass();
  assert.equal(pass.name, 'dof');
  assert.equal(pass.defines.TAPS, 8);
  assert.equal(pass.uniforms.uFocus.value, 2);
  assert.equal(pass.uniforms.uAperture.value, 0.5);
  assert.equal(pass.uniforms.uRange.value, 2);
  assert.equal(pass.uniforms.uMaxBlur.value, 5);
  const texture = { name: 'depth' };
  assert.equal(rig.pass({ depthTexture: texture }).uniforms.tDepth.value, texture);
  assert.equal(rig.pass({ tier: 'low' }).defines.TAPS, 4);
});

test('createFocusRig rejects invalid options and values', () => {
  assert.throws(() => createFocusRig(null), TypeError);
  assert.throws(() => createFocusRig([]), TypeError);
  assert.throws(() => createFocusRig({ focusDistance: 0 }), TypeError);
  assert.throws(() => createFocusRig({ aperture: -1 }), TypeError);
  assert.throws(() => createFocusRig({ range: 0 }), TypeError);
  assert.throws(() => createFocusRig({ speed: 0 }), TypeError);
  assert.throws(() => createFocusRig({ staticFocus: 0 }), TypeError);
  assert.throws(() => createFocusRig({ focusDistance: Number.POSITIVE_INFINITY }), TypeError);
});

test('dofPass is MIT, hash-pinned and wired for tiered depth blur', () => {
  assert.equal(FOCUS_FRAGMENT_SHA256, hashOf(FOCUS_FRAGMENT));
  const pass = dofPass({
    tier: 'medium',
    focusDistance: 2,
    aperture: 0.5,
    range: 3,
    depthTexture: { id: 'depth' },
  });
  assert.equal(pass.name, 'dof');
  assert.equal(pass.license, 'MIT');
  assert.equal(pass.sha256, FOCUS_FRAGMENT_SHA256);
  assert.equal(hashOf(FOCUS_FRAGMENT_SHA256 ? pass.fragment : ''), pass.sha256);
  assert.equal(pass.requiresDepth, true);
  assert.equal(pass.defines.TAPS, 8);
  assert.equal(pass.taps, 8);
  assert.equal(pass.maxBlur, 5);
  assert.equal(pass.uniforms.tDepth.value.id, 'depth');
  assert.equal(pass.uniforms.uFocus.value, 2);
  assert.equal(pass.uniforms.uAperture.value, 0.5);
  assert.equal(pass.uniforms.uRange.value, 3);
  assert.equal(pass.uniforms.uMaxBlur.value, 5);
  assert.match(pass.fragment, /uniform sampler2D tDepth;/);
  assert.match(pass.fragment, /TAPS/);
  assert.equal(dofPass({ tier: 'low' }).defines.TAPS, 4);
  assert.equal(dofPass({ tier: 'static' }).defines.TAPS, 4);
  assert.equal(dofPass({ tier: 'high', maxBlur: 12 }).uniforms.uMaxBlur.value, 12);
});

test('dofPass update mutates uniform values in place and validates input', () => {
  const pass = dofPass();
  const focusEntry = pass.uniforms.uFocus;
  const depth = pass.uniforms.tDepth;
  pass.update(0.016, { focusDistance: 4, aperture: 0.25, range: 2, maxBlur: 3 });
  assert.equal(pass.uniforms.uFocus, focusEntry);
  assert.equal(pass.uniforms.uFocus.value, 4);
  assert.equal(pass.uniforms.uAperture.value, 0.25);
  assert.equal(pass.uniforms.uRange.value, 2);
  assert.equal(pass.uniforms.uMaxBlur.value, 3);
  assert.equal(pass.uniforms.tDepth, depth);
  pass.update(0.016, null);
  assert.equal(pass.uniforms.uFocus.value, 4);
  assert.throws(() => pass.update(0.016, { focusDistance: 0 }), TypeError);
  assert.throws(() => pass.update(0.016, { aperture: -1 }), TypeError);
  assert.throws(() => pass.update(0.016, { range: 0 }), TypeError);
  assert.throws(() => pass.update(0.016, { maxBlur: -1 }), TypeError);
  assert.throws(() => dofPass({ focusDistance: 0 }), TypeError);
  assert.throws(() => dofPass({ aperture: -0.1 }), TypeError);
  assert.throws(() => dofPass({ range: 0 }), TypeError);
});
