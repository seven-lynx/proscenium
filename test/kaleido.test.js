import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  KALEIDO_GLSL,
  KALEIDO_GLSL_SHA256,
  createKaleidoRig,
  foldPoints,
  kaleidoSettings,
  kaleidoSnippet,
  mirrorFold,
  resolveKaleidoTier,
} from '../src/kaleido/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const RAD = Math.PI / 180;

test('resolveKaleidoTier maps tiers to stable sector, segment and resolution budgets', () => {
  assert.deepEqual(resolveKaleidoTier(), {
    quality: 'high',
    maxSectors: 48,
    maxSegments: 4096,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveKaleidoTier('medium'), {
    quality: 'medium',
    maxSectors: 24,
    maxSegments: 2048,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveKaleidoTier('low'), {
    quality: 'low',
    maxSectors: 12,
    maxSegments: 1024,
    resolution: 512,
    enabled: true,
  });
  assert.equal(resolveKaleidoTier({ tier: 'medium' }).maxSectors, 24);
  assert.equal(resolveKaleidoTier({ quality: 'low' }).resolution, 512);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveKaleidoTier(tier).quality, 'low');
    assert.equal(resolveKaleidoTier(tier).maxSegments, 1024);
  }
  assert.equal(resolveKaleidoTier('unknown').quality, 'high');
  assert.notEqual(resolveKaleidoTier('high'), resolveKaleidoTier('high'));
});

test('kaleidoSettings validates and clamps the fold descriptors', () => {
  assert.deepEqual(kaleidoSettings(), {
    sectors: 8,
    rotation: 0,
    spin: 12,
    zoom: 1,
    centerX: 0.5,
    centerY: 0.5,
    twist: 0,
    mirror: true,
  });
  assert.deepEqual(kaleidoSettings({
    sectors: 20,
    rotation: 45,
    spin: -30,
    zoom: 2,
    centerX: 0.25,
    centerY: 0.75,
    twist: 0.5,
    mirror: false,
  }), {
    sectors: 20,
    rotation: 45,
    spin: -30,
    zoom: 2,
    centerX: 0.25,
    centerY: 0.75,
    twist: 0.5,
    mirror: false,
  });
  assert.equal(kaleidoSettings({ sectors: 2.4 }).sectors, 2);
  assert.equal(kaleidoSettings({ sectors: 5.6 }).sectors, 6);
  assert.equal(kaleidoSettings({ sectors: 1 }).sectors, 2);
  assert.equal(kaleidoSettings({ sectors: 500 }).sectors, 64);
  assert.equal(kaleidoSettings({ rotation: 900 }).rotation, 360);
  assert.equal(kaleidoSettings({ rotation: -900 }).rotation, -360);
  assert.equal(kaleidoSettings({ spin: 900 }).spin, 180);
  assert.equal(kaleidoSettings({ spin: -900 }).spin, -180);
  assert.equal(kaleidoSettings({ zoom: 0 }).zoom, 0.2);
  assert.equal(kaleidoSettings({ zoom: 99 }).zoom, 8);
  assert.equal(kaleidoSettings({ centerX: -1 }).centerX, 0);
  assert.equal(kaleidoSettings({ centerX: 2 }).centerX, 1);
  assert.equal(kaleidoSettings({ centerY: -1 }).centerY, 0);
  assert.equal(kaleidoSettings({ centerY: 2 }).centerY, 1);
  assert.equal(kaleidoSettings({ twist: -1 }).twist, 0);
  assert.equal(kaleidoSettings({ twist: 2 }).twist, 1);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => kaleidoSettings(bad), TypeError);
  }
  for (const key of ['sectors', 'rotation', 'spin', 'zoom', 'centerX', 'centerY', 'twist']) {
    assert.throws(() => kaleidoSettings({ [key]: '1' }), TypeError);
    assert.throws(() => kaleidoSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => kaleidoSettings({ [key]: Infinity }), TypeError);
  }
  assert.throws(() => kaleidoSettings({ mirror: 1 }), TypeError);
  assert.throws(() => kaleidoSettings({ mirror: 'yes' }), TypeError);
});

test('mirrorFold folds a point into the fundamental wedge', () => {
  const right = mirrorFold([1, 0.5]);
  close(right.r, 1);
  close(right.x, 1);
  close(right.y, 0);
  close(right.angle, 0);
  close(right.wedge, Math.PI / 4);
  assert.equal(right.sector, 0);
  assert.equal(right.mirrored, false);
  assert.equal(right.sectors, 8);
  assert.equal(right.tier, 'high');

  const center = mirrorFold({ x: 0.5, y: 0.5 });
  assert.equal(center.r, 0);
  assert.equal(center.x, 0);
  assert.equal(center.y, 0);
  assert.equal(center.sector, 0);
  assert.equal(center.mirrored, false);

  const top = mirrorFold([0.5, 1]);
  close(top.r, 1);
  close(top.x, 1);
  close(top.y, 0);
  assert.equal(top.sector, 2);

  const upper = mirrorFold([0.75, 0.5 + Math.sqrt(3) / 4], { sectors: 4 });
  close(upper.r, 1);
  close(upper.sector, 0);
  assert.equal(upper.mirrored, true);
  close(upper.angle, Math.PI / 6);
  close(upper.x, Math.sqrt(3) / 2);
  close(upper.y, 0.5);

  const unmirrored = mirrorFold([0.75, 0.5 + Math.sqrt(3) / 4], {
    sectors: 4,
    mirror: false,
  });
  assert.equal(unmirrored.mirrored, false);
  close(unmirrored.angle, Math.PI / 3);
  close(unmirrored.x, 0.5);
  close(unmirrored.y, Math.sqrt(3) / 2);
});

test('mirrorFold applies rotation, zoom, center, twist and the tier sector cap', () => {
  const rotated = mirrorFold([1, 0.5], { sectors: 4, rotation: 90 });
  close(rotated.r, 1);
  close(rotated.angle, 0);
  close(rotated.x, 1);
  close(rotated.y, 0);
  assert.equal(rotated.sector, 3);
  assert.equal(rotated.mirrored, false);

  const zoomed = mirrorFold([1, 0.5], { zoom: 0.5 });
  close(zoomed.r, 0.5);
  close(zoomed.x, 0.5);
  close(zoomed.y, 0);

  const shifted = mirrorFold([0.5, 0.5], { centerX: 0 });
  close(shifted.r, 1);
  close(shifted.x, 1);
  close(shifted.y, 0);

  const twisted = mirrorFold([0.75, 0.5 + Math.sqrt(3) / 4], {
    sectors: 4,
    twist: 0.5,
  });
  close(twisted.angle, Math.PI / 6 + 0.5);
  close(twisted.x, Math.cos(Math.PI / 6 + 0.5));
  close(twisted.y, Math.sin(Math.PI / 6 + 0.5));
  assert.equal(twisted.twist, 0.5);

  const capped = mirrorFold([1, 0.5], { sectors: 64, tier: 'low' });
  assert.equal(capped.sectors, 12);
  assert.equal(capped.tier, 'low');
  close(capped.wedge, (Math.PI * 2) / 12);
  const medium = mirrorFold([1, 0.5], { sectors: 40, tier: 'medium' });
  assert.equal(medium.sectors, 24);
});

test('mirrorFold validates its point and options', () => {
  for (const bad of [null, 'point', 3, [], [1], ['1', 0], [0, Number.NaN]]) {
    assert.throws(() => mirrorFold(bad), TypeError);
  }
  assert.throws(() => mirrorFold({ x: '1', y: 0 }), TypeError);
  assert.throws(() => mirrorFold({ x: 0 }), TypeError);
  assert.throws(() => mirrorFold([0, 0], null), TypeError);
  assert.throws(() => mirrorFold([0, 0], 'x'), TypeError);
  assert.throws(() => mirrorFold([0, 0], { sectors: '4' }), TypeError);
  assert.throws(() => mirrorFold([0, 0], { settings: 'x' }), TypeError);
  assert.throws(() => mirrorFold([0, 0], { settings: { zoom: '2' } }), TypeError);

  const point = [0.75, 0.5 + Math.sqrt(3) / 4];
  const first = mirrorFold(point, { sectors: 4 });
  const second = mirrorFold(point, { sectors: 4 });
  assert.deepEqual(first, second);
  assert.deepEqual(point, [0.75, 0.5 + Math.sqrt(3) / 4]);
});

test('foldPoints folds a polyline and caps it by the tier segment budget', () => {
  const points = [[1, 0.5], [0.5, 1], { x: 0.75, y: 0.5 + Math.sqrt(3) / 4 }];
  const folded = foldPoints(points, { sectors: 4 });
  assert.equal(folded.tier, 'high');
  assert.equal(folded.maxSectors, 48);
  assert.equal(folded.maxSegments, 4096);
  assert.equal(folded.resolution, 2048);
  assert.equal(folded.sectors, 4);
  assert.equal(folded.requestedSectors, 4);
  assert.equal(folded.sectorsCapped, false);
  assert.equal(folded.capped, false);
  assert.equal(folded.count, 3);
  assert.equal(folded.points.length, 3);
  assert.deepEqual(folded.points.map((entry) => entry.index), [0, 1, 2]);
  close(folded.points[0].x, 1);
  close(folded.points[0].y, 0);
  assert.equal(folded.points[0].sourceX, 1);
  assert.equal(folded.points[0].sourceY, 0.5);
  assert.equal(folded.points[2].mirrored, true);
  close(folded.points[2].angle, Math.PI / 6);
  assert.deepEqual(points[2], { x: 0.75, y: 0.5 + Math.sqrt(3) / 4 });

  const many = Array.from({ length: 1030 }, () => [0.5, 0.5]);
  const capped = foldPoints(many, { tier: 'low' });
  assert.equal(capped.tier, 'low');
  assert.equal(capped.maxSegments, 1024);
  assert.equal(capped.capped, true);
  assert.equal(capped.count, 1024);
  assert.equal(capped.points.length, 1024);
  assert.equal(many.length, 1030);

  const sectorsCapped = foldPoints([[1, 0.5]], { sectors: 32, tier: 'low' });
  assert.equal(sectorsCapped.sectors, 12);
  assert.equal(sectorsCapped.requestedSectors, 32);
  assert.equal(sectorsCapped.sectorsCapped, true);
  assert.equal(sectorsCapped.points[0].sectors, 12);

  const empty = foldPoints([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.capped, false);
  assert.deepEqual(empty.points, []);

  assert.throws(() => foldPoints('points'), TypeError);
  assert.throws(() => foldPoints(null), TypeError);
  assert.throws(() => foldPoints([], 'x'), TypeError);
  assert.throws(() => foldPoints([null]), TypeError);
  assert.throws(() => foldPoints([[1]]), TypeError);
  assert.throws(() => foldPoints([{ x: 1 }]), TypeError);
  assert.throws(() => foldPoints([], { settings: { mirror: 'no' } }), TypeError);
});

test('createKaleidoRig holds a static frame under reduced motion and freezes when hidden', () => {
  const rig = createKaleidoRig();
  assert.deepEqual(rig.snapshot(), {
    tier: 'high',
    maxSectors: 48,
    maxSegments: 4096,
    resolution: 2048,
    sectors: 8,
    requestedSectors: 8,
    sectorsCapped: false,
    wedge: Math.PI / 4,
    rotation: 0,
    spin: 12,
    zoom: 1,
    centerX: 0.5,
    centerY: 0.5,
    twist: 0,
    mirror: true,
    angle: 0,
    reducedMotion: false,
    visible: true,
    frozen: false,
    updates: 0,
  });
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxSectors, 48);
  assert.equal(rig.maxSegments, 4096);
  assert.equal(rig.resolution, 2048);
  assert.equal(rig.sectors, 8);
  assert.equal(rig.requestedSectors, 8);
  assert.equal(rig.sectorsCapped, false);
  close(rig.wedge, Math.PI / 4);
  assert.equal(rig.rotation, 0);
  assert.equal(rig.spin, 12);
  assert.equal(rig.zoom, 1);
  assert.equal(rig.centerX, 0.5);
  assert.equal(rig.centerY, 0.5);
  assert.equal(rig.twist, 0);
  assert.equal(rig.mirror, true);
  assert.equal(rig.angle, 0);
  assert.equal(rig.reducedMotion, false);
  assert.equal(rig.visible, true);
  assert.equal(rig.frozen, false);
  assert.equal(rig.updates, 0);

  const moved = rig.update(0.05);
  close(moved.angle, 0.6);
  assert.equal(moved.updates, 1);
  const clamped = rig.update(1);
  close(clamped.angle, 1.2);
  assert.equal(clamped.updates, 2);

  const hidden = rig.update(0.05, { visible: false });
  close(hidden.angle, 1.2);
  assert.equal(hidden.updates, 2);
  assert.equal(hidden.visible, false);
  assert.equal(hidden.frozen, true);
  const shown = rig.update(0.05, { visible: true });
  close(shown.angle, 1.8);
  assert.equal(shown.updates, 3);
  assert.equal(shown.frozen, false);

  const reducedRig = createKaleidoRig({
    reducedMotion: true,
    settings: { rotation: 30, spin: 90 },
  });
  const held = reducedRig.update(0.05);
  assert.equal(held.angle, 30);
  assert.equal(held.updates, 0);
  assert.equal(held.frozen, true);
  assert.equal(held.reducedMotion, true);
  const live = reducedRig.update(0.05, { reducedMotion: false });
  close(live.angle, 34.5);
  assert.equal(live.updates, 1);
  assert.equal(live.frozen, false);
  const relocked = reducedRig.update(0.05, { reducedMotion: true });
  assert.equal(relocked.angle, 30);
  assert.equal(relocked.updates, 1);
  assert.equal(relocked.frozen, true);

  const wrapRig = createKaleidoRig({ settings: { rotation: 350, spin: 100 } });
  close(wrapRig.update(0.05).angle, 355);
  close(wrapRig.update(0.05).angle, 0);
  close(wrapRig.update(0.05).angle, 5);

  const resetRig = createKaleidoRig({ settings: { rotation: 10, spin: 30 } });
  close(resetRig.update(0.05).angle, 11.5);
  const reset = resetRig.reset();
  assert.equal(reset.angle, 10);
  assert.equal(reset.updates, 0);
  assert.equal(resetRig.state().angle, 10);
  const reducedReset = createKaleidoRig({ reducedMotion: true, settings: { rotation: 15 } });
  assert.equal(reducedReset.reset().angle, 15);
});

test('createKaleidoRig switches tier, settings and state on update', () => {
  const rig = createKaleidoRig({ settings: { sectors: 32, spin: 30 } });
  assert.equal(rig.sectors, 32);
  assert.equal(rig.sectorsCapped, false);
  const switched = rig.setTier('low');
  assert.equal(switched.quality, 'low');
  assert.equal(switched.maxSectors, 12);
  assert.equal(rig.maxSectors, 12);
  assert.equal(rig.sectors, 12);
  assert.equal(rig.sectorsCapped, true);
  assert.equal(rig.snapshot().requestedSectors, 32);
  close(rig.wedge, (Math.PI * 2) / 12);

  const next = rig.setSettings({ rotation: 45, mirror: false, spin: 0 });
  assert.equal(next.rotation, 45);
  assert.equal(next.mirror, false);
  assert.equal(rig.rotation, 45);
  assert.equal(rig.mirror, false);
  assert.equal(rig.spin, 0);

  const updated = rig.update(0.05, {
    tier: 'medium',
    settings: {
      sectors: 100,
      rotation: 20,
      spin: 60,
      zoom: 2,
      centerX: 0.25,
      centerY: 0.75,
      twist: 0.5,
      mirror: false,
    },
    reducedMotion: false,
    visible: true,
  });
  assert.equal(updated.tier, 'medium');
  assert.equal(updated.maxSectors, 24);
  assert.equal(updated.sectors, 24);
  assert.equal(updated.requestedSectors, 64);
  assert.equal(updated.sectorsCapped, true);
  assert.equal(updated.rotation, 20);
  assert.equal(updated.spin, 60);
  assert.equal(updated.zoom, 2);
  assert.equal(updated.centerX, 0.25);
  assert.equal(updated.centerY, 0.75);
  assert.equal(updated.twist, 0.5);
  assert.equal(updated.mirror, false);
  assert.equal(updated.angle, 3);
  assert.equal(updated.updates, 1);

  const forced = rig.update(0.05, { angle: 200 });
  close(forced.angle, 203);
  const held = rig.update(0.05, { reducedMotion: true, angle: 200 });
  assert.equal(held.angle, 20);
  assert.equal(held.frozen, true);

  const snippet = rig.snippet();
  assert.equal(snippet.name, 'kaleido');
  assert.equal(snippet.tier, 'medium');
  assert.equal(snippet.sectors, 24);
  assert.equal(snippet.rotation, 20);
  assert.equal(snippet.spin, 60);
  assert.equal(snippet.zoom, 2);
  assert.equal(snippet.centerX, 0.25);
  assert.equal(snippet.centerY, 0.75);
  assert.equal(snippet.twist, 0.5);
  assert.equal(snippet.mirror, false);
  assert.equal(snippet.reducedMotion, true);
  assert.equal(snippet.angle, 20);

  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update('0.1'), TypeError);
  assert.throws(() => rig.update(0.1, 'state'), TypeError);
  assert.throws(() => rig.update(0.1, { settings: 'x' }), TypeError);
  assert.throws(() => rig.update(0.1, { settings: { zoom: '2' } }), TypeError);
  assert.throws(() => rig.update(0.1, { reducedMotion: 'no' }), TypeError);
  assert.throws(() => rig.update(0.1, { visible: 1 }), TypeError);
  assert.throws(() => rig.update(0.1, { angle: 'x' }), TypeError);
  assert.throws(() => rig.setSettings('x'), TypeError);
  assert.throws(() => rig.setSettings({ mirror: 1 }), TypeError);
  assert.throws(() => rig.snippet('x'), TypeError);

  const first = rig.snapshot();
  first.angle = 999;
  assert.notEqual(rig.snapshot().angle, 999);
  assert.notEqual(rig.snapshot(), rig.snapshot());
});

test('kaleidoSnippet returns tier defines, uniforms and a pinned MIT shader hash', () => {
  assert.throws(() => kaleidoSnippet(null), TypeError);
  assert.throws(() => kaleidoSnippet([]), TypeError);
  assert.throws(() => kaleidoSnippet({ sectors: '8' }), TypeError);
  assert.throws(() => kaleidoSnippet({ mirror: 1 }), TypeError);
  assert.throws(() => kaleidoSnippet({ reducedMotion: 'no' }), TypeError);
  assert.throws(() => kaleidoSnippet({ angle: '0' }), TypeError);

  const snippet = kaleidoSnippet();
  assert.equal(snippet.name, 'kaleido');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.fragment, KALEIDO_GLSL);
  assert.equal(snippet.sha256, KALEIDO_GLSL_SHA256);
  assert.equal(snippet.maxSectors, 48);
  assert.equal(snippet.maxSegments, 4096);
  assert.equal(snippet.resolution, 2048);
  assert.equal(snippet.sectors, 8);
  assert.equal(snippet.requestedSectors, 8);
  assert.equal(snippet.sectorsCapped, false);
  close(snippet.wedge, Math.PI / 4);
  assert.equal(snippet.rotation, 0);
  assert.equal(snippet.spin, 12);
  assert.equal(snippet.zoom, 1);
  assert.equal(snippet.centerX, 0.5);
  assert.equal(snippet.centerY, 0.5);
  assert.equal(snippet.twist, 0);
  assert.equal(snippet.mirror, true);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.angle, 0);
  assert.deepEqual(snippet.defines, {
    KALEIDO_MAX_SECTORS: 48,
    KALEIDO_MAX_SEGMENTS: 4096,
    KALEIDO_RESOLUTION: 2048,
    KALEIDO_SECTORS: 8,
    KALEIDO_ROTATION: 0,
    KALEIDO_SPIN: 12,
    KALEIDO_ZOOM: 1,
    KALEIDO_CENTER_X: 0.5,
    KALEIDO_CENTER_Y: 0.5,
    KALEIDO_TWIST: 0,
    KALEIDO_MIRROR: 1,
  });
  assert.equal(snippet.uniforms.uSectors.value, 8);
  assert.equal(snippet.uniforms.uRotation.value, 0);
  assert.equal(snippet.uniforms.uSpin.value, 12);
  assert.equal(snippet.uniforms.uZoom.value, 1);
  assert.equal(snippet.uniforms.uCenterX.value, 0.5);
  assert.equal(snippet.uniforms.uCenterY.value, 0.5);
  assert.equal(snippet.uniforms.uTwist.value, 0);
  assert.equal(snippet.uniforms.uMirror.value, 1);
  assert.equal(snippet.uniforms.uAngle.value, 0);
  assert.equal(snippet.uniforms.uReducedMotion.value, 0);

  const low = kaleidoSnippet({
    tier: 'low',
    sectors: 32,
    rotation: 30,
    spin: 45,
    zoom: 2,
    centerX: 0.25,
    centerY: 0.75,
    twist: 0.25,
    mirror: false,
    reducedMotion: true,
    angle: 120,
  });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxSectors, 12);
  assert.equal(low.maxSegments, 1024);
  assert.equal(low.resolution, 512);
  assert.equal(low.sectors, 12);
  assert.equal(low.requestedSectors, 32);
  assert.equal(low.sectorsCapped, true);
  assert.equal(low.defines.KALEIDO_MAX_SECTORS, 12);
  assert.equal(low.defines.KALEIDO_MAX_SEGMENTS, 1024);
  assert.equal(low.defines.KALEIDO_RESOLUTION, 512);
  assert.equal(low.defines.KALEIDO_SECTORS, 12);
  assert.equal(low.defines.KALEIDO_ROTATION, 30);
  assert.equal(low.defines.KALEIDO_SPIN, 45);
  assert.equal(low.defines.KALEIDO_ZOOM, 2);
  assert.equal(low.defines.KALEIDO_CENTER_X, 0.25);
  assert.equal(low.defines.KALEIDO_CENTER_Y, 0.75);
  assert.equal(low.defines.KALEIDO_TWIST, 0.25);
  assert.equal(low.defines.KALEIDO_MIRROR, 0);
  assert.equal(low.uniforms.uSectors.value, 12);
  assert.equal(low.uniforms.uRotation.value, 30);
  assert.equal(low.uniforms.uSpin.value, 45);
  assert.equal(low.uniforms.uZoom.value, 2);
  assert.equal(low.uniforms.uCenterX.value, 0.25);
  assert.equal(low.uniforms.uCenterY.value, 0.75);
  assert.equal(low.uniforms.uTwist.value, 0.25);
  assert.equal(low.uniforms.uMirror.value, 0);
  assert.equal(low.uniforms.uAngle.value, 120);
  assert.equal(low.uniforms.uReducedMotion.value, 1);
  assert.equal(low.reducedMotion, true);
  assert.equal(low.angle, 120);

  const updated = kaleidoSnippet();
  updated.update(0.016, {
    sectors: 100,
    rotation: 999,
    spin: -999,
    zoom: 999,
    centerX: -5,
    centerY: 5,
    twist: 5,
    mirror: true,
    angle: 720,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSectors.value, 48);
  assert.equal(updated.uniforms.uRotation.value, 360);
  assert.equal(updated.uniforms.uSpin.value, -180);
  assert.equal(updated.uniforms.uZoom.value, 8);
  assert.equal(updated.uniforms.uCenterX.value, 0);
  assert.equal(updated.uniforms.uCenterY.value, 1);
  assert.equal(updated.uniforms.uTwist.value, 1);
  assert.equal(updated.uniforms.uMirror.value, 1);
  assert.equal(updated.uniforms.uAngle.value, 720);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);
  updated.update(0.016, {
    sectors: 1,
    rotation: -999,
    spin: 999,
    zoom: 0,
    centerX: 5,
    centerY: -5,
    twist: -5,
    mirror: false,
    reducedMotion: false,
  });
  assert.equal(updated.uniforms.uSectors.value, 2);
  assert.equal(updated.uniforms.uRotation.value, -360);
  assert.equal(updated.uniforms.uSpin.value, 180);
  assert.equal(updated.uniforms.uZoom.value, 0.2);
  assert.equal(updated.uniforms.uCenterX.value, 1);
  assert.equal(updated.uniforms.uCenterY.value, 0);
  assert.equal(updated.uniforms.uTwist.value, 0);
  assert.equal(updated.uniforms.uMirror.value, 0);
  assert.equal(updated.uniforms.uReducedMotion.value, 0);
  updated.update(0.016, null);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(Number.NaN, {}), TypeError);
  assert.throws(() => updated.update('0', {}), TypeError);
  assert.throws(() => updated.update(0, 'args'), TypeError);
  assert.throws(() => updated.update(0, []), TypeError);
  assert.throws(() => updated.update(0, { sectors: '8' }), TypeError);
  assert.throws(() => updated.update(0, { rotation: null }), TypeError);
  assert.throws(() => updated.update(0, { spin: '45' }), TypeError);
  assert.throws(() => updated.update(0, { zoom: '1' }), TypeError);
  assert.throws(() => updated.update(0, { centerX: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { centerY: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { twist: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { mirror: 1 }), TypeError);
  assert.throws(() => updated.update(0, { angle: '0' }), TypeError);
  assert.throws(() => updated.update(0, { reducedMotion: 'no' }), TypeError);
});

test('the kaleido snippet is MIT-marked and hash-pinned', () => {
  assert.match(KALEIDO_GLSL, /^\/\/ Proscenium kaleido helper - MIT License/);
  assert.match(KALEIDO_GLSL, /precision highp float;/);
  assert.match(KALEIDO_GLSL, /KALEIDO_MAX_SECTORS/);
  assert.match(KALEIDO_GLSL, /KALEIDO_MAX_SEGMENTS/);
  assert.match(KALEIDO_GLSL, /KALEIDO_RESOLUTION/);
  assert.match(KALEIDO_GLSL, /KALEIDO_SECTORS/);
  assert.equal(hashOf(KALEIDO_GLSL), KALEIDO_GLSL_SHA256);
  assert.match(KALEIDO_GLSL_SHA256, /^[0-9a-f]{64}$/);
  assert.equal(kaleidoSnippet().sha256, hashOf(kaleidoSnippet().fragment));
});

test('the kaleido module exports the documented helpers and imports no three', async () => {
  const namespace = await import('../src/kaleido/index.js');
  for (const name of [
    'resolveKaleidoTier',
    'kaleidoSettings',
    'mirrorFold',
    'foldPoints',
    'createKaleidoRig',
    'kaleidoSnippet',
  ]) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported`);
  }
  assert.equal(typeof namespace.KALEIDO_GLSL, 'string');
  assert.equal(typeof namespace.KALEIDO_GLSL_SHA256, 'string');
  const source = readFileSync(new URL('../src/kaleido/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(?\s*['"]three['"]/);
  assert.doesNotMatch(source, /new\s+THREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /addEventListener|removeEventListener/);
});
