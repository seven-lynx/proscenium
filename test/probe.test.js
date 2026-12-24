import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  createProbeRig,
  cubeCaptureFace,
  probePass,
  probeSettings,
  resolveProbeTier,
  roughnessMip,
} from '../src/probe/index.js';

const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveProbeTier maps tiers to stable probe, mip and resolution budgets', () => {
  assert.deepEqual(resolveProbeTier(), {
    quality: 'high',
    probeCap: 6,
    mipLevels: 8,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveProbeTier('medium'), {
    quality: 'medium',
    probeCap: 3,
    mipLevels: 6,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.deepEqual(resolveProbeTier('low'), {
    quality: 'low',
    probeCap: 1,
    mipLevels: 4,
    resolutionScale: 0.25,
    enabled: true,
  });
  assert.equal(resolveProbeTier({ tier: 'medium' }).probeCap, 3);
  assert.equal(resolveProbeTier({ quality: 'low' }).mipLevels, 4);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveProbeTier(tier).quality, 'low');
    assert.equal(resolveProbeTier(tier).probeCap, 1);
  }
  assert.equal(resolveProbeTier('unknown').quality, 'high');
  assert.notEqual(resolveProbeTier('high'), resolveProbeTier('high'));
});

test('probeSettings validates and clamps the capture, roughness and intensity descriptors', () => {
  assert.deepEqual(probeSettings(), {
    intensity: 1,
    roughness: 0.5,
    resolution: 256,
    near: 0.1,
    far: 100,
    capture: true,
    update: true,
  });
  assert.deepEqual(probeSettings({
    intensity: -1,
    roughness: -1,
    resolution: 1,
    near: -1,
    far: 50,
    capture: false,
    update: false,
  }), {
    intensity: 0,
    roughness: 0,
    resolution: 16,
    near: 0,
    far: 50,
    capture: false,
    update: false,
  });
  assert.deepEqual(probeSettings({
    intensity: 9,
    roughness: 9,
    resolution: 99999,
    near: 70,
    far: 99999,
  }), {
    intensity: 4,
    roughness: 1,
    resolution: 1024,
    near: 70,
    far: 10000,
    capture: true,
    update: true,
  });
  assert.deepEqual(probeSettings({
    intensity: 2.5,
    roughness: 0.25,
    resolution: 512,
    near: 0.5,
    far: 40,
    capture: false,
    update: false,
  }), {
    intensity: 2.5,
    roughness: 0.25,
    resolution: 512,
    near: 0.5,
    far: 40,
    capture: false,
    update: false,
  });

  assert.throws(() => probeSettings(null), TypeError);
  assert.throws(() => probeSettings([]), TypeError);
  assert.throws(() => probeSettings({ intensity: '1' }), TypeError);
  assert.throws(() => probeSettings({ intensity: Number.NaN }), TypeError);
  assert.throws(() => probeSettings({ roughness: '0.5' }), TypeError);
  assert.throws(() => probeSettings({ roughness: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => probeSettings({ resolution: '256' }), TypeError);
  assert.throws(() => probeSettings({ resolution: Number.NaN }), TypeError);
  assert.throws(() => probeSettings({ near: '0.1' }), TypeError);
  assert.throws(() => probeSettings({ far: '100' }), TypeError);
  assert.throws(() => probeSettings({ near: 10, far: 5 }), TypeError);
  assert.throws(() => probeSettings({ near: 10, far: 10 }), TypeError);
  assert.throws(() => probeSettings({ capture: 'yes' }), TypeError);
  assert.throws(() => probeSettings({ capture: 1 }), TypeError);
  assert.throws(() => probeSettings({ update: 0 }), TypeError);
  assert.throws(() => probeSettings({ update: null }), TypeError);
});

test('cubeCaptureFace picks deterministic cube faces and uv for directions', () => {
  assert.deepEqual(cubeCaptureFace([1, 0, 0]), {
    face: 0,
    axis: 'x',
    sign: 1,
    u: 0.5,
    v: 0.5,
    direction: [1, 0, 0],
  });
  assert.deepEqual(cubeCaptureFace([-1, 0, 0]), {
    face: 1,
    axis: 'x',
    sign: -1,
    u: 0.5,
    v: 0.5,
    direction: [-1, 0, 0],
  });
  assert.deepEqual(cubeCaptureFace([0, 1, 0]), {
    face: 2,
    axis: 'y',
    sign: 1,
    u: 0.5,
    v: 0.5,
    direction: [0, 1, 0],
  });
  assert.deepEqual(cubeCaptureFace([0, -1, 0]), {
    face: 3,
    axis: 'y',
    sign: -1,
    u: 0.5,
    v: 0.5,
    direction: [0, -1, 0],
  });
  assert.deepEqual(cubeCaptureFace([0, 0, 1]), {
    face: 4,
    axis: 'z',
    sign: 1,
    u: 0.5,
    v: 0.5,
    direction: [0, 0, 1],
  });
  assert.deepEqual(cubeCaptureFace([0, 0, -1]), {
    face: 5,
    axis: 'z',
    sign: -1,
    u: 0.5,
    v: 0.5,
    direction: [0, 0, -1],
  });
  assert.deepEqual(cubeCaptureFace({ x: 0, y: 0, z: -5 }), {
    face: 5,
    axis: 'z',
    sign: -1,
    u: 0.5,
    v: 0.5,
    direction: [0, 0, -1],
  });

  const tied = cubeCaptureFace([1, 1, 0]);
  assert.equal(tied.face, 0);
  assert.equal(tied.axis, 'x');
  close(tied.u, 0.5);
  close(tied.v, 0);
  close(tied.direction[0], Math.SQRT1_2);
  close(tied.direction[1], Math.SQRT1_2);
  close(tied.direction[2], 0);

  const yTie = cubeCaptureFace([0, 1, 1]);
  assert.equal(yTie.face, 2);
  assert.equal(yTie.axis, 'y');
  close(yTie.u, 0.5);
  close(yTie.v, 1);

  const zFace = cubeCaptureFace([0, -1, -2]);
  assert.equal(zFace.face, 5);
  assert.equal(zFace.axis, 'z');
  assert.equal(zFace.sign, -1);
  close(zFace.u, 0.5);
  close(zFace.v, 0.75);

  assert.throws(() => cubeCaptureFace(null), TypeError);
  assert.throws(() => cubeCaptureFace('x'), TypeError);
  assert.throws(() => cubeCaptureFace([1, 0]), TypeError);
  assert.throws(() => cubeCaptureFace([1, 0, 0, 0]), TypeError);
  assert.throws(() => cubeCaptureFace([0, 0, 0]), TypeError);
  assert.throws(() => cubeCaptureFace([1, '0', 0]), TypeError);
  assert.throws(() => cubeCaptureFace({ x: 1, y: 1 }), TypeError);
  assert.throws(() => cubeCaptureFace({ x: 0, y: 0, z: Number.NaN }), TypeError);
  assert.throws(() => cubeCaptureFace([Number.POSITIVE_INFINITY, 0, 0]), TypeError);
});

test('roughnessMip filters roughness into a fractional mip and resolution', () => {
  assert.deepEqual(roughnessMip(0), {
    tier: 'high',
    roughness: 0,
    mip: 0,
    mipLevel: 0,
    blend: 0,
    mipLevels: 8,
    resolution: 256,
    baseResolution: 256,
  });
  assert.deepEqual(roughnessMip(0.5), {
    tier: 'high',
    roughness: 0.5,
    mip: 3.5,
    mipLevel: 3,
    blend: 0.5,
    mipLevels: 8,
    resolution: 32,
    baseResolution: 256,
  });
  assert.deepEqual(roughnessMip(1), {
    tier: 'high',
    roughness: 1,
    mip: 7,
    mipLevel: 7,
    blend: 0,
    mipLevels: 8,
    resolution: 2,
    baseResolution: 256,
  });
  assert.equal(roughnessMip(-2).roughness, 0);
  assert.equal(roughnessMip(5).roughness, 1);
  assert.deepEqual(roughnessMip(0.5, { tier: 'medium', resolution: 512 }), {
    tier: 'medium',
    roughness: 0.5,
    mip: 2.5,
    mipLevel: 2,
    blend: 0.5,
    mipLevels: 6,
    resolution: 128,
    baseResolution: 512,
  });
  assert.deepEqual(roughnessMip(1, { tier: 'low', resolution: 128 }), {
    tier: 'low',
    roughness: 1,
    mip: 3,
    mipLevel: 3,
    blend: 0,
    mipLevels: 4,
    resolution: 16,
    baseResolution: 128,
  });
  assert.equal(roughnessMip(0.5, { tier: 'unknown' }).tier, 'high');
  assert.equal(roughnessMip(0.5, { resolution: 10 }).baseResolution, 16);
  assert.equal(roughnessMip(0.5, { resolution: 9999 }).baseResolution, 1024);

  assert.throws(() => roughnessMip('0.5'), TypeError);
  assert.throws(() => roughnessMip(Number.NaN), TypeError);
  assert.throws(() => roughnessMip(0.5, null), TypeError);
  assert.throws(() => roughnessMip(0.5, []), TypeError);
  assert.throws(() => roughnessMip(0.5, { resolution: '256' }), TypeError);
  assert.throws(() => roughnessMip(0.5, { resolution: Number.NaN }), TypeError);
});

test('probePass builds a six-face capture descriptor with tier budgets', () => {
  const pass = probePass();
  assert.equal(pass.name, 'probe');
  assert.equal(pass.kind, 'capture');
  assert.equal(pass.tier, 'high');
  assert.equal(pass.probeCap, 6);
  assert.equal(pass.mipLevels, 8);
  assert.equal(pass.resolutionScale, 1);
  assert.equal(pass.faceSize, 256);
  assert.equal(pass.resolution, 256);
  assert.equal(pass.roughness, 0.5);
  assert.equal(pass.mip, 3.5);
  assert.equal(pass.mipLevel, 3);
  assert.equal(pass.blend, 0.5);
  assert.equal(pass.intensity, 1);
  assert.equal(pass.near, 0.1);
  assert.equal(pass.far, 100);
  assert.equal(pass.capture, true);
  assert.equal(pass.update, true);
  assert.equal(pass.reducedMotion, false);
  assert.equal(pass.enabled, true);
  assert.equal(pass.faceCount, 6);
  assert.deepEqual(pass.faces, [
    { face: 0, axis: 'x', sign: 1, direction: [1, 0, 0] },
    { face: 1, axis: 'x', sign: -1, direction: [-1, 0, 0] },
    { face: 2, axis: 'y', sign: 1, direction: [0, 1, 0] },
    { face: 3, axis: 'y', sign: -1, direction: [0, -1, 0] },
    { face: 4, axis: 'z', sign: 1, direction: [0, 0, 1] },
    { face: 5, axis: 'z', sign: -1, direction: [0, 0, -1] },
  ]);

  const custom = probePass({
    tier: 'low',
    resolution: 512,
    roughness: 1,
    intensity: 2.5,
    near: 0.5,
    far: 50,
    reducedMotion: true,
  });
  assert.equal(custom.tier, 'low');
  assert.equal(custom.probeCap, 1);
  assert.equal(custom.mipLevels, 4);
  assert.equal(custom.resolutionScale, 0.25);
  assert.equal(custom.faceSize, 128);
  assert.equal(custom.resolution, 512);
  assert.equal(custom.roughness, 1);
  assert.equal(custom.mip, 3);
  assert.equal(custom.mipLevel, 3);
  assert.equal(custom.blend, 0);
  assert.equal(custom.intensity, 2.5);
  assert.equal(custom.near, 0.5);
  assert.equal(custom.far, 50);
  assert.equal(custom.reducedMotion, true);
  assert.equal(custom.enabled, true);

  const off = probePass({ tier: 'medium', capture: false, update: false });
  assert.equal(off.enabled, false);
  assert.equal(off.capture, false);
  assert.equal(off.update, false);
  assert.equal(off.faceSize, 128);
  assert.equal(off.probeCap, 3);

  assert.throws(() => probePass(null), TypeError);
  assert.throws(() => probePass([]), TypeError);
  assert.throws(() => probePass({ roughness: '0.5' }), TypeError);
  assert.throws(() => probePass({ resolution: '256' }), TypeError);
  assert.throws(() => probePass({ intensity: '1' }), TypeError);
  assert.throws(() => probePass({ near: 10, far: 5 }), TypeError);
  assert.throws(() => probePass({ far: Number.NaN }), TypeError);
  assert.throws(() => probePass({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => probePass({ capture: 1 }), TypeError);
  assert.throws(() => probePass({ update: 'yes' }), TypeError);
});

test('createProbeRig starts idle with tier budgets, settings and a pass descriptor', () => {
  const rig = createProbeRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.probeCap, 6);
  assert.equal(rig.mipLevels, 8);
  assert.equal(rig.resolutionScale, 1);
  assert.equal(rig.intensity, 1);
  assert.equal(rig.target, 1);
  assert.equal(rig.staticIntensity, 1);
  assert.equal(rig.speed, 4);
  assert.equal(rig.roughness, 0.5);
  assert.equal(rig.resolution, 256);
  assert.deepEqual(rig.direction, [0, 0, 1]);
  assert.equal(rig.probes, 0);
  assert.equal(rig.captures, 0);
  assert.equal(rig.reducedMotion, false);
  assert.equal(rig.visible, true);
  assert.equal(rig.enabled, true);
  assert.deepEqual(rig.state(), {
    tier: 'high',
    probeCap: 6,
    mipLevels: 8,
    resolutionScale: 1,
    intensity: 1,
    target: 1,
    staticIntensity: 1,
    speed: 4,
    roughness: 0.5,
    resolution: 256,
    direction: [0, 0, 1],
    face: 4,
    axis: 'z',
    sign: 1,
    u: 0.5,
    v: 0.5,
    mip: 3.5,
    mipLevel: 3,
    blend: 0.5,
    near: 0.1,
    far: 100,
    capture: true,
    update: true,
    probes: 0,
    captures: 0,
    lastProbe: null,
    reducedMotion: false,
    visible: true,
    reason: 'idle',
    enabled: true,
  });
  const pass = rig.pass();
  assert.equal(pass.name, 'probe');
  assert.equal(pass.tier, 'high');
  assert.equal(pass.faceSize, 256);
  assert.equal(pass.mip, 3.5);
  assert.equal(pass.reducedMotion, false);
});

test('createProbeRig eases intensity and caps captured probes per tier', () => {
  const rig = createProbeRig({ tier: 'low', intensity: 0, staticIntensity: 0.5, speed: 4 });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.probeCap, 1);
  assert.equal(rig.intensity, 0);
  assert.equal(rig.state().reason, 'idle');

  const alpha = 1 - Math.exp(-0.2);
  const eased = rig.update(0.1, { target: 4 });
  close(eased.intensity, 4 * alpha);
  close(rig.intensity, 4 * alpha);
  assert.equal(eased.target, 4);
  assert.equal(eased.reason, 'easing');

  const second = rig.update(1, { target: 1 });
  close(second.intensity, eased.intensity + (1 - eased.intensity) * alpha);
  assert.equal(second.target, 1);

  const captured = rig.update(0.1, { capture: true });
  assert.equal(captured.reason, 'capture');
  assert.equal(captured.probes, 1);
  assert.equal(captured.captures, 1);
  assert.equal(captured.lastProbe.face, 4);
  assert.equal(captured.lastProbe.axis, 'z');
  assert.equal(captured.lastProbe.mip, 1.5);
  assert.equal(captured.lastProbe.mipLevel, 1);
  assert.equal(captured.lastProbe.blend, 0.5);
  assert.equal(captured.lastProbe.resolution, 256);

  const turned = rig.update(0.1, { capture: [1, 0, 0] });
  assert.equal(turned.probes, 1);
  assert.equal(turned.captures, 2);
  assert.equal(turned.lastProbe.face, 0);
  assert.deepEqual(turned.direction, [1, 0, 0]);
  assert.deepEqual(turned.lastProbe.direction, [1, 0, 0]);

  assert.equal(rig.capture([-1, 0, 0]).face, 1);
  assert.equal(rig.probes, 1);
  assert.equal(rig.captures, 3);
  assert.equal(rig.capture().face, 1);

  rig.setTier('high');
  assert.equal(rig.probeCap, 6);
  assert.equal(rig.probes, 1);
  for (const direction of [[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 1], [-1, -1, -1]]) {
    rig.capture(direction);
  }
  assert.equal(rig.probes, 6);
  assert.equal(rig.captures, 10);

  const skipped = rig.update(0.1, { capture: false });
  assert.equal(skipped.captures, 10);

  const off = createProbeRig({ settings: { capture: false } });
  const blocked = off.update(0.1, { capture: true });
  assert.equal(blocked.captures, 0);
  assert.equal(blocked.probes, 0);
  assert.equal(blocked.reason, 'idle');
  assert.equal(off.capture(), null);
});

test('createProbeRig holds a reduced-motion static probe and freezes when hidden', () => {
  const rig = createProbeRig({
    tier: 'medium',
    intensity: 1,
    staticIntensity: 0.25,
    reducedMotion: true,
  });
  assert.equal(rig.intensity, 0.25);
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.state().reason, 'reduced-motion');
  assert.equal(rig.state().probes, 0);

  const held = rig.update(0.1, {
    target: 4,
    intensity: 3,
    capture: true,
    roughness: 0.1,
    resolution: 512,
    direction: [1, 0, 0],
  });
  assert.equal(held.reason, 'reduced-motion');
  assert.equal(held.intensity, 0.25);
  assert.equal(held.target, 1);
  assert.equal(held.roughness, 0.5);
  assert.equal(held.resolution, 256);
  assert.deepEqual(held.direction, [0, 0, 1]);
  assert.equal(held.probes, 0);
  assert.equal(held.captures, 0);
  assert.equal(rig.capture([1, 0, 0]), null);
  assert.deepEqual(rig.direction, [0, 0, 1]);

  const live = rig.update(0.1, {
    reducedMotion: false,
    target: 4,
    capture: true,
    roughness: 0.1,
    direction: [1, 0, 0],
  });
  assert.equal(live.reducedMotion, false);
  assert.equal(live.reason, 'capture');
  assert.equal(live.probes, 1);
  assert.equal(live.captures, 1);
  assert.equal(live.lastProbe.face, 0);
  assert.equal(live.roughness, 0.1);
  assert.ok(live.intensity > 0.25);

  const rig2 = createProbeRig({ intensity: 0, speed: 4 });
  const warmed = rig2.update(0.1, { target: 4, capture: true });
  assert.equal(warmed.captures, 1);
  assert.equal(warmed.probes, 1);
  const beforeIntensity = warmed.intensity;
  const beforeTarget = warmed.target;
  const frozen = rig2.update(0.1, {
    visible: false,
    target: 0,
    capture: [1, 0, 0],
    roughness: 0.1,
    resolution: 512,
  });
  assert.equal(frozen.reason, 'hidden');
  assert.equal(frozen.visible, false);
  assert.equal(frozen.captures, 1);
  assert.equal(frozen.probes, 1);
  assert.equal(frozen.roughness, 0.5);
  assert.equal(frozen.resolution, 256);
  assert.deepEqual(frozen.direction, [0, 0, 1]);
  assert.equal(frozen.intensity, beforeIntensity);
  assert.equal(frozen.target, beforeTarget);
  assert.equal(rig2.capture([0, 1, 0]), null);
  assert.deepEqual(rig2.direction, [0, 0, 1]);

  const shown = rig2.update(0.1, { visible: true, target: 0 });
  assert.equal(shown.visible, true);
  assert.equal(shown.reason, 'easing');
  assert.ok(shown.intensity < beforeIntensity);
});

test('createProbeRig switches tiers and settings, resets state and builds pass descriptors', () => {
  const rig = createProbeRig({
    tier: 'high',
    settings: { intensity: 1.5, roughness: 0.25, resolution: 128, near: 0.2, far: 80 },
  });
  assert.equal(rig.intensity, 1.5);
  assert.equal(rig.target, 1.5);
  assert.equal(rig.roughness, 0.25);
  assert.equal(rig.resolution, 128);
  assert.equal(rig.state().near, 0.2);
  assert.equal(rig.state().far, 80);

  assert.deepEqual(rig.setTier('medium'), resolveProbeTier('medium'));
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.probeCap, 3);
  assert.deepEqual(rig.setTier('low'), resolveProbeTier('low'));
  assert.equal(rig.probeCap, 1);

  const applied = rig.setSettings({
    intensity: 9,
    roughness: -1,
    resolution: 99999,
    near: -1,
    far: 99999,
    capture: true,
    update: false,
  });
  assert.deepEqual(applied, {
    intensity: 4,
    roughness: 0,
    resolution: 1024,
    near: 0,
    far: 10000,
    capture: true,
    update: false,
  });
  assert.equal(rig.target, 4);
  assert.equal(rig.roughness, 0);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.state().near, 0);
  assert.equal(rig.state().far, 10000);
  assert.equal(rig.state().update, false);

  assert.equal(rig.setTarget(-1), 0);
  assert.equal(rig.setTarget(9), 4);
  assert.equal(rig.setTarget(2.5), 2.5);

  rig.update(0.1, { target: 4, capture: true, direction: [0, 1, 0] });
  assert.equal(rig.probes, 1);
  assert.equal(rig.captures, 1);
  const pass = rig.pass();
  assert.equal(pass.tier, 'low');
  assert.equal(pass.resolution, 1024);
  assert.equal(pass.roughness, 0);
  assert.equal(pass.intensity, rig.intensity);
  assert.equal(pass.update, false);
  assert.equal(pass.faceSize, 256);
  const overridden = rig.pass({
    tier: 'high',
    reducedMotion: true,
    intensity: 2,
    capture: false,
    roughness: 0.5,
  });
  assert.equal(overridden.tier, 'high');
  assert.equal(overridden.reducedMotion, true);
  assert.equal(overridden.intensity, 2);
  assert.equal(overridden.enabled, false);
  assert.equal(overridden.mip, 3.5);

  const reset = rig.reset();
  assert.equal(reset.intensity, 4);
  assert.equal(reset.target, 4);
  assert.equal(reset.roughness, 0);
  assert.equal(reset.resolution, 1024);
  assert.equal(reset.probes, 0);
  assert.equal(reset.captures, 0);
  assert.deepEqual(reset.direction, [0, 0, 1]);
  assert.equal(reset.reason, 'idle');
  assert.equal(rig.tier, 'low');

  assert.throws(() => createProbeRig(null), TypeError);
  assert.throws(() => createProbeRig([]), TypeError);
  assert.throws(() => createProbeRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createProbeRig({ visible: 1 }), TypeError);
  assert.throws(() => createProbeRig({ intensity: '1' }), TypeError);
  assert.throws(() => createProbeRig({ staticIntensity: Number.NaN }), TypeError);
  assert.throws(() => createProbeRig({ speed: 0 }), TypeError);
  assert.throws(() => createProbeRig({ speed: '4' }), TypeError);
  assert.throws(() => createProbeRig({ direction: [0, 0, 0] }), TypeError);
  assert.throws(() => createProbeRig({ direction: null }), TypeError);
  assert.throws(() => createProbeRig({ settings: null }), TypeError);
  assert.throws(() => createProbeRig({ roughness: '0.5' }), TypeError);
  assert.throws(() => createProbeRig({ resolution: '256' }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(0.1, 'fast'), TypeError);
  assert.throws(() => rig.update(0.1, null), TypeError);
  assert.throws(() => rig.update(0.1, []), TypeError);
  assert.throws(() => rig.update(0.1, { reducedMotion: 1 }), TypeError);
  assert.throws(() => rig.update(0.1, { visible: 'yes' }), TypeError);
  assert.throws(() => rig.update(0.1, { target: '4' }), TypeError);
  assert.throws(() => rig.update(0.1, { intensity: Number.NaN }), TypeError);
  assert.throws(() => rig.update(0.1, { roughness: '0' }), TypeError);
  assert.throws(() => rig.update(0.1, { resolution: '256' }), TypeError);
  assert.throws(() => rig.update(0.1, { direction: 'up' }), TypeError);
  assert.throws(() => rig.update(0.1, { capture: [1, 2] }), TypeError);
  assert.throws(() => rig.update(0.1, { settings: null }), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.setTarget('1'), TypeError);
  assert.throws(() => rig.capture('left'), TypeError);
  assert.throws(() => rig.capture([1]), TypeError);
  assert.throws(() => rig.pass(null), TypeError);
  assert.throws(() => rig.pass([]), TypeError);
});

test('the probe module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/probe/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(?\s*['"]three['"]/);
  assert.doesNotMatch(source, /new\s+THREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /addEventListener|removeEventListener/);
  assert.doesNotMatch(source, /getContext\(/);
});
