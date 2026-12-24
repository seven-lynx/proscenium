import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  PANORAMA_GLSL,
  PANORAMA_GLSL_SHA256,
  createPanoramaRig,
  equirectUV,
  hotspotBearing,
  panoramaInertia,
  panoramaSettings,
  panoramaSize,
  panoramaSnippet,
  resolvePanoramaTier,
} from '../src/panorama/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const RAD = Math.PI / 180;

test('resolvePanoramaTier maps tiers to stable resolution, pixel and hotspot budgets', () => {
  assert.deepEqual(resolvePanoramaTier(), {
    quality: 'high',
    maxWidth: 3840,
    maxHeight: 1920,
    maxPixels: 7372800,
    hotspotCap: 256,
    enabled: true,
  });
  assert.deepEqual(resolvePanoramaTier('medium'), {
    quality: 'medium',
    maxWidth: 2560,
    maxHeight: 1280,
    maxPixels: 3276800,
    hotspotCap: 128,
    enabled: true,
  });
  assert.deepEqual(resolvePanoramaTier('low'), {
    quality: 'low',
    maxWidth: 1280,
    maxHeight: 640,
    maxPixels: 819200,
    hotspotCap: 64,
    enabled: true,
  });
  assert.equal(resolvePanoramaTier({ tier: 'medium' }).maxWidth, 2560);
  assert.equal(resolvePanoramaTier({ quality: 'low' }).hotspotCap, 64);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolvePanoramaTier(tier).quality, 'low');
    assert.equal(resolvePanoramaTier(tier).maxWidth, 1280);
  }
  assert.equal(resolvePanoramaTier('unknown').quality, 'high');
  assert.notEqual(resolvePanoramaTier('high'), resolvePanoramaTier('high'));
});

test('panoramaSettings validates and clamps the view and inertia descriptors', () => {
  assert.deepEqual(panoramaSettings(), {
    yaw: 0,
    pitch: 0,
    fov: 75,
    inertiaDecay: 0.93,
    inertiaMin: 0.02,
    yawGain: 1,
    pitchGain: 1,
  });
  assert.deepEqual(panoramaSettings({
    yaw: -999,
    pitch: -999,
    fov: 0,
    inertiaDecay: 0,
    inertiaMin: -1,
    yawGain: 0,
    pitchGain: 0,
  }), {
    yaw: -180,
    pitch: -85,
    fov: 30,
    inertiaDecay: 0.5,
    inertiaMin: 0,
    yawGain: 0.05,
    pitchGain: 0.05,
  });
  assert.deepEqual(panoramaSettings({
    yaw: 999,
    pitch: 999,
    fov: 999,
    inertiaDecay: 9,
    inertiaMin: 9,
    yawGain: 9,
    pitchGain: 9,
  }), {
    yaw: 180,
    pitch: 85,
    fov: 110,
    inertiaDecay: 0.999,
    inertiaMin: 1,
    yawGain: 4,
    pitchGain: 4,
  });
  assert.deepEqual(panoramaSettings({
    yaw: 45,
    pitch: 20,
    fov: 90,
    inertiaDecay: 0.95,
    inertiaMin: 0.05,
    yawGain: 2,
    pitchGain: 0.5,
  }), {
    yaw: 45,
    pitch: 20,
    fov: 90,
    inertiaDecay: 0.95,
    inertiaMin: 0.05,
    yawGain: 2,
    pitchGain: 0.5,
  });
  assert.throws(() => panoramaSettings(null), TypeError);
  assert.throws(() => panoramaSettings([]), TypeError);
  assert.throws(() => panoramaSettings('fast'), TypeError);
  assert.throws(() => panoramaSettings({ yaw: '0' }), TypeError);
  assert.throws(() => panoramaSettings({ yaw: Number.NaN }), TypeError);
  assert.throws(() => panoramaSettings({ pitch: null }), TypeError);
  assert.throws(() => panoramaSettings({ fov: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => panoramaSettings({ inertiaDecay: '0.9' }), TypeError);
  assert.throws(() => panoramaSettings({ inertiaMin: true }), TypeError);
  assert.throws(() => panoramaSettings({ yawGain: null }), TypeError);
  assert.throws(() => panoramaSettings({ pitchGain: {} }), TypeError);
});

test('panoramaSize aspect-fits the tier resolution within width and height budgets', () => {
  assert.deepEqual(panoramaSize(), {
    tier: 'high',
    aspect: 2,
    width: 3840,
    height: 1920,
    pixels: 7372800,
    maxWidth: 3840,
    maxHeight: 1920,
    maxPixels: 7372800,
  });
  const square = panoramaSize('high', 1);
  assert.equal(square.width, 1920);
  assert.equal(square.height, 1920);
  assert.equal(square.pixels, 3686400);
  const tall = panoramaSize('high', 0.5);
  assert.equal(tall.width, 960);
  assert.equal(tall.height, 1920);
  assert.equal(tall.pixels <= tall.maxPixels, true);
  const medium = panoramaSize('medium', 2);
  assert.equal(medium.tier, 'medium');
  assert.equal(medium.width, 2560);
  assert.equal(medium.height, 1280);
  assert.equal(medium.pixels, 3276800);
  const low = panoramaSize({ tier: 'low' }, 1);
  assert.equal(low.tier, 'low');
  assert.equal(low.width, 640);
  assert.equal(low.height, 640);
  assert.equal(low.pixels, 409600);
  const narrow = panoramaSize('low', 0.25);
  assert.equal(narrow.width, 160);
  assert.equal(narrow.height, 640);
  assert.equal(panoramaSize('unknown', 2).tier, 'high');

  assert.throws(() => panoramaSize('high', 0), TypeError);
  assert.throws(() => panoramaSize('high', -2), TypeError);
  assert.throws(() => panoramaSize('high', Number.NaN), TypeError);
  assert.throws(() => panoramaSize('high', '2'), TypeError);
  assert.throws(() => panoramaSize('high', null), TypeError);
});

test('equirectUV wraps yaw, clamps pitch and projects to UV and unit direction', () => {
  const center = equirectUV(0, 0);
  assert.equal(center.yaw, 0);
  assert.equal(center.pitch, 0);
  assert.equal(center.u, 0.5);
  assert.equal(center.v, 0.5);
  close(center.direction[0], 0);
  close(center.direction[1], 0);
  close(center.direction[2], -1);

  const east = equirectUV(90, 0);
  assert.equal(east.u, 0.75);
  assert.equal(east.v, 0.5);
  close(east.direction[0], 1);
  close(east.direction[1], 0);
  close(east.direction[2], 0);

  const west = equirectUV(-90, 0);
  assert.equal(west.u, 0.25);
  close(west.direction[0], -1);
  close(west.direction[1], 0);
  close(west.direction[2], 0);

  const north = equirectUV(0, 90);
  assert.equal(north.v, 0);
  close(north.direction[0], 0);
  close(north.direction[1], 1);
  close(north.direction[2], 0);

  const south = equirectUV(0, -90);
  assert.equal(south.v, 1);
  close(south.direction[0], 0);
  close(south.direction[1], -1);
  close(south.direction[2], 0);

  const wrapped = equirectUV(370, 120);
  assert.equal(wrapped.yaw, 10);
  assert.equal(wrapped.pitch, 90);
  close(wrapped.u, 10 / 360 + 0.5);
  assert.equal(wrapped.v, 0);
  assert.equal(equirectUV(180, 0).yaw, -180);
  assert.equal(equirectUV(180, 0).u, 0);
  const unit = equirectUV(0, 0).direction;
  close(Math.hypot(unit[0], unit[1], unit[2]), 1);

  assert.throws(() => equirectUV('0', 0), TypeError);
  assert.throws(() => equirectUV(0, Number.NaN), TypeError);
  assert.throws(() => equirectUV(0, null), TypeError);
  assert.throws(() => equirectUV(undefined, 0), TypeError);
});

test('hotspotBearing projects hotspot bearings into the view frustum', () => {
  const center = hotspotBearing({ yaw: 0, pitch: 0 }, { yaw: 0, pitch: 0, fov: 75, aspect: 16 / 9 });
  close(center.x, 0);
  close(center.y, 0);
  close(center.u, 0.5);
  close(center.v, 0.5);
  close(center.depth, 1);
  close(center.deltaYaw, 0);
  close(center.deltaPitch, 0);
  assert.equal(center.visible, true);
  assert.equal(center.behind, false);

  const focal = 1 / Math.tan((75 * RAD) / 2);
  const offset = hotspotBearing({ yaw: 30, pitch: 0 }, { yaw: 0, pitch: 0, fov: 75, aspect: 16 / 9 });
  const expectedX = (Math.sin(30 * RAD) * focal / (16 / 9)) / Math.cos(30 * RAD);
  close(offset.x, expectedX, 1e-9);
  close(offset.u, expectedX / 2 + 0.5, 1e-9);
  close(offset.depth, Math.cos(30 * RAD), 1e-9);
  close(offset.deltaYaw, 30);
  assert.equal(offset.visible, true);
  assert.equal(offset.behind, false);

  const panned = hotspotBearing({ yaw: 30, pitch: 0 }, { yaw: 30, pitch: 0, fov: 75, aspect: 16 / 9 });
  close(panned.x, 0);
  close(panned.y, 0);
  close(panned.deltaYaw, 0);
  assert.equal(panned.visible, true);

  const pitched = hotspotBearing({ yaw: 0, pitch: 20 }, { yaw: 0, pitch: 0, fov: 75, aspect: 16 / 9 });
  const expectedY = Math.tan(20 * RAD) * focal;
  close(pitched.y, expectedY, 1e-9);
  close(pitched.v, 0.5 - expectedY / 2, 1e-9);
  assert.equal(pitched.visible, true);
  const pitchedView = hotspotBearing({ yaw: 0, pitch: 20 }, { yaw: 0, pitch: 20, fov: 75, aspect: 16 / 9 });
  close(pitchedView.x, 0);
  close(pitchedView.y, 0);

  const outside = hotspotBearing({ yaw: 60, pitch: 0 }, { yaw: 0, pitch: 0, fov: 75, aspect: 16 / 9 });
  assert.equal(outside.visible, false);
  assert.equal(outside.behind, false);
  assert.ok(outside.x > 1);
  assert.ok(outside.y === 0);

  const behind = hotspotBearing({ yaw: 180, pitch: 0 });
  assert.equal(behind.behind, true);
  assert.equal(behind.visible, false);
  assert.equal(behind.x, 0);
  assert.equal(behind.y, 0);
  assert.equal(behind.u, 0.5);
  assert.equal(behind.v, 0.5);
  assert.ok(behind.depth < 0);

  const wrapped = hotspotBearing({ yaw: 170, pitch: 0 }, { yaw: -170, pitch: 0 });
  close(wrapped.deltaYaw, -20);
  const aligned = hotspotBearing({ yaw: -170, pitch: 0 }, { yaw: 170, pitch: 0 });
  close(aligned.deltaYaw, 20);
  assert.equal(aligned.visible, true);

  const defaults = hotspotBearing({ yaw: 0, pitch: 0 });
  assert.equal(defaults.visible, true);
  close(defaults.aspect, 16 / 9);
  const wide = hotspotBearing({ yaw: 60, pitch: 0 }, { yaw: 0, pitch: 0, fov: 110, aspect: 16 / 9 });
  assert.equal(wide.visible, true);

  assert.throws(() => hotspotBearing(null), TypeError);
  assert.throws(() => hotspotBearing([]), TypeError);
  assert.throws(() => hotspotBearing({ yaw: 0 }), TypeError);
  assert.throws(() => hotspotBearing({ yaw: '0', pitch: 0 }), TypeError);
  assert.throws(() => hotspotBearing({ yaw: 0, pitch: 0 }, null), TypeError);
  assert.throws(() => hotspotBearing({ yaw: 0, pitch: 0 }, []), TypeError);
  assert.throws(() => hotspotBearing({ yaw: 0, pitch: 0 }, { yaw: Number.NaN }), TypeError);
  assert.throws(() => hotspotBearing({ yaw: 0, pitch: 0 }, { fov: '75' }), TypeError);
  assert.throws(() => hotspotBearing({ yaw: 0, pitch: 0 }, { aspect: 0 }), TypeError);
});

test('panoramaInertia decays angular velocity and stops below the threshold', () => {
  const step = panoramaInertia({ yaw: 100, pitch: 0 }, 1 / 60);
  close(step.factor, 0.93);
  close(step.yaw, 93);
  close(step.pitch, 0);
  close(step.dyaw, 93 / 60);
  close(step.dpitch, 0);
  close(step.speed, 93);
  assert.equal(step.stopped, false);
  assert.equal(step.tier, 'high');

  const twoAxis = panoramaInertia([50, -20], 0.1);
  const factor = Math.pow(0.93, 6);
  close(twoAxis.factor, factor);
  close(twoAxis.yaw, 50 * factor);
  close(twoAxis.pitch, -20 * factor);
  close(twoAxis.dyaw, 50 * factor * 0.1);
  close(twoAxis.dpitch, -20 * factor * 0.1);
  close(twoAxis.speed, Math.hypot(50 * factor, -20 * factor));

  const stopped = panoramaInertia({ yaw: 0.03, pitch: 0 }, 1 / 60, { inertiaDecay: 0.5, inertiaMin: 0.05 });
  close(stopped.factor, 0.5);
  assert.equal(stopped.yaw, 0);
  assert.equal(stopped.pitch, 0);
  assert.equal(stopped.dyaw, 0);
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.speed, 0);

  const instant = panoramaInertia({ x: 100, y: 0 }, 0, { tier: 'low' });
  close(instant.factor, 1);
  close(instant.yaw, 100);
  assert.equal(instant.dyaw, 0);
  assert.equal(instant.stopped, false);
  assert.equal(instant.tier, 'low');

  assert.throws(() => panoramaInertia({ yaw: 1, pitch: 0 }, -1), TypeError);
  assert.throws(() => panoramaInertia({ yaw: 1, pitch: 0 }, Number.NaN), TypeError);
  assert.throws(() => panoramaInertia({ yaw: 1, pitch: 0 }, '0.1'), TypeError);
  assert.throws(() => panoramaInertia(null, 0.1), TypeError);
  assert.throws(() => panoramaInertia([1], 0.1), TypeError);
  assert.throws(() => panoramaInertia({ yaw: '1', pitch: 0 }, 0.1), TypeError);
  assert.throws(() => panoramaInertia({ yaw: 1, pitch: 0 }, 0.1, null), TypeError);
});

test('createPanoramaRig drags, decays inertia, clamps pitch and reports snapshots', () => {
  const rig = createPanoramaRig();
  let state = rig.state();
  assert.equal(state.tier, 'high');
  assert.equal(state.maxWidth, 3840);
  assert.equal(state.maxHeight, 1920);
  assert.equal(state.maxPixels, 7372800);
  assert.equal(state.hotspotCap, 256);
  assert.equal(state.width, 3840);
  assert.equal(state.height, 1920);
  assert.equal(state.pixels, 7372800);
  assert.equal(state.yaw, 0);
  assert.equal(state.pitch, 0);
  assert.equal(state.fov, 75);
  assert.equal(state.aspect, 2);
  assert.equal(state.velocityYaw, 0);
  assert.equal(state.velocityPitch, 0);
  assert.equal(state.speed, 0);
  assert.equal(state.dragging, false);
  assert.equal(state.inertia, false);
  assert.equal(state.reducedMotion, false);
  assert.equal(state.visible, true);
  assert.equal(state.reason, 'idle');
  assert.equal(state.enabled, true);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxWidth, 3840);
  assert.equal(rig.maxHeight, 1920);
  assert.equal(rig.maxPixels, 7372800);
  assert.equal(rig.hotspotCap, 256);
  assert.equal(rig.yaw, 0);
  assert.equal(rig.pitch, 0);
  assert.equal(rig.fov, 75);
  assert.equal(rig.aspect, 2);
  assert.equal(rig.velocityYaw, 0);
  assert.equal(rig.velocityPitch, 0);
  assert.equal(rig.speed, 0);
  assert.equal(rig.dragging, false);
  assert.equal(rig.inertia, false);
  assert.equal(rig.reducedMotion, false);
  assert.equal(rig.visible, true);
  assert.equal(rig.enabled, true);

  const drag = rig.update(1 / 60, { drag: { dx: 10, dy: 20 } });
  close(drag.yaw, -1);
  close(drag.pitch, 2);
  assert.equal(drag.dragging, true);
  assert.equal(drag.reason, 'drag');
  assert.equal(drag.inertia, false);
  close(drag.velocityYaw, -60);
  close(drag.velocityPitch, 120);
  close(drag.speed, Math.hypot(-60, 120));

  const release = rig.update(1 / 60, {});
  assert.equal(release.dragging, false);
  assert.equal(release.reason, 'inertia');
  assert.equal(release.inertia, true);
  close(release.yaw, -1 - 0.93);
  close(release.pitch, 2 + 1.86);
  assert.ok(release.speed < drag.speed);

  for (let i = 0; i < 200; i += 1) rig.update(1 / 60, {});
  const rest = rig.state();
  assert.equal(rest.reason, 'idle');
  assert.equal(rest.inertia, false);
  assert.equal(rest.speed, 0);
  assert.equal(rest.velocityYaw, 0);
  assert.equal(rest.velocityPitch, 0);

  const arrayDrag = rig.update(0.1, { drag: [10, -20], fov: 90, aspect: 1 });
  close(arrayDrag.yaw, rest.yaw - 1);
  close(arrayDrag.pitch, rest.pitch - 2);
  assert.equal(arrayDrag.fov, 90);
  assert.equal(arrayDrag.aspect, 1);
  assert.equal(arrayDrag.width, 1920);
  assert.equal(arrayDrag.height, 1920);

  const clamped = rig.update(0.1, { drag: { dx: 0, dy: 10000 } });
  assert.equal(clamped.pitch, 85);
  const held = rig.update(0.1, {});
  assert.equal(held.pitch, 85);
  assert.equal(held.velocityPitch, 0);
  assert.equal(held.dragging, false);

  const wrapRig = createPanoramaRig({ yaw: 179 });
  const wrapped = wrapRig.update(1 / 60, { drag: { dx: -100, dy: 0 } });
  close(wrapped.yaw, -171);

  const instant = createPanoramaRig({ yaw: 10, pitch: 5, fov: 80, aspect: 1, velocity: { yaw: 60, pitch: 0 } });
  const first = instant.update(1 / 60, {});
  close(first.yaw, 10 + 0.93);
  assert.equal(first.reason, 'inertia');
  assert.equal(first.width, 1920);
  assert.equal(first.height, 1920);

  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(0.1, 'fast'), TypeError);
  assert.throws(() => rig.update(0.1, null), TypeError);
  assert.throws(() => rig.update(0.1, []), TypeError);
  assert.throws(() => rig.update(0.1, { settings: null }), TypeError);
  assert.throws(() => rig.update(0.1, { reducedMotion: 1 }), TypeError);
  assert.throws(() => rig.update(0.1, { visible: 'yes' }), TypeError);
  assert.throws(() => rig.update(0.1, { aspect: 0 }), TypeError);
  assert.throws(() => rig.update(0.1, { fov: '80' }), TypeError);
  assert.throws(() => rig.update(0.1, { drag: 'left' }), TypeError);
  assert.throws(() => rig.update(0.1, { drag: [1] }), TypeError);
  assert.throws(() => rig.update(0.1, { drag: { dx: '1', dy: 0 } }), TypeError);
});

test('createPanoramaRig freezes a reduced-motion static view and visibility freeze', () => {
  const rig = createPanoramaRig({ reducedMotion: true });
  const frozen = rig.update(0.1, { drag: { dx: 50, dy: 50 }, fov: 90 });
  assert.equal(frozen.yaw, 0);
  assert.equal(frozen.pitch, 0);
  assert.equal(frozen.fov, 90);
  assert.equal(frozen.velocityYaw, 0);
  assert.equal(frozen.velocityPitch, 0);
  assert.equal(frozen.dragging, false);
  assert.equal(frozen.inertia, false);
  assert.equal(frozen.reason, 'reduced-motion');
  assert.equal(frozen.reducedMotion, true);

  const resumed = rig.update(0.1, { reducedMotion: false, drag: { dx: 10, dy: 0 } });
  close(resumed.yaw, -1);
  assert.equal(resumed.dragging, true);
  assert.equal(resumed.reason, 'drag');
  const moving = rig.update(0.1, {});
  assert.equal(moving.reason, 'inertia');
  assert.ok(moving.speed > 0);

  const hidden = rig.update(0.1, { visible: false });
  assert.equal(hidden.reason, 'hidden');
  assert.equal(hidden.visible, false);
  assert.equal(hidden.velocityYaw, 0);
  assert.equal(hidden.velocityPitch, 0);
  assert.equal(hidden.inertia, false);
  assert.equal(hidden.dragging, false);
  close(hidden.yaw, moving.yaw);

  const shown = rig.update(0.1, { visible: true, drag: { dx: 0, dy: 10 } });
  assert.equal(shown.reason, 'drag');
  close(shown.pitch, hidden.pitch + 1);
});

test('createPanoramaRig switches tiers, settings and resets, and projects capped hotspots', () => {
  const rig = createPanoramaRig();
  const tier = rig.setTier('medium');
  assert.deepEqual(tier, {
    quality: 'medium',
    maxWidth: 2560,
    maxHeight: 1280,
    maxPixels: 3276800,
    hotspotCap: 128,
    enabled: true,
  });
  let state = rig.state();
  assert.equal(state.tier, 'medium');
  assert.equal(state.width, 2560);
  assert.equal(state.height, 1280);
  assert.equal(state.hotspotCap, 128);

  state = rig.update(0.1, { tier: 'low', aspect: 1 });
  assert.equal(state.tier, 'low');
  assert.equal(state.width, 640);
  assert.equal(state.height, 640);
  assert.equal(state.hotspotCap, 64);
  assert.equal(state.aspect, 1);

  rig.setSettings({ yawGain: 2, pitchGain: 0.5 });
  assert.deepEqual(rig.settings(), {
    yaw: 0,
    pitch: 0,
    fov: 75,
    inertiaDecay: 0.93,
    inertiaMin: 0.02,
    yawGain: 2,
    pitchGain: 0.5,
  });
  const dragged = rig.update(0.1, { drag: { dx: 10, dy: 20 } });
  close(dragged.yaw, -2);
  close(dragged.pitch, 1);
  const reset = rig.reset();
  assert.equal(reset.yaw, 0);
  assert.equal(reset.pitch, 0);
  assert.equal(reset.fov, 75);
  assert.equal(reset.velocityYaw, 0);
  assert.equal(reset.velocityPitch, 0);
  assert.equal(reset.reason, 'idle');
  assert.equal(reset.aspect, 1);

  const single = rig.projectHotspot({ yaw: 0, pitch: 0, label: 'origin' });
  assert.equal(single.visible, true);
  assert.equal(single.tier, 'low');
  assert.equal(single.cap, 64);
  close(single.u, 0.5);
  close(single.v, 0.5);
  assert.equal(rig.projectHotspot({ yaw: 180, pitch: 0 }).behind, true);

  const many = Array.from({ length: 300 }, (_, index) => ({
    yaw: index - 150,
    pitch: 0,
    label: `h${index}`,
  }));
  const highRig = createPanoramaRig();
  const projected = highRig.projectHotspots(many);
  assert.equal(projected.tier, 'high');
  assert.equal(projected.cap, 256);
  assert.equal(projected.count, 256);
  assert.equal(projected.total, 300);
  assert.equal(projected.truncated, true);
  assert.equal(projected.hotspots.length, 256);
  assert.equal(projected.hotspots[0].label, 'h0');
  assert.equal(projected.hotspots[0].tier, 'high');
  assert.equal(projected.hotspots[0].cap, 256);
  const lowRig = createPanoramaRig({ tier: 'low' });
  const lowProjected = lowRig.projectHotspots(many);
  assert.equal(lowProjected.count, 64);
  assert.equal(lowProjected.cap, 64);
  assert.equal(lowProjected.truncated, true);
  const few = highRig.projectHotspots([{ yaw: 0, pitch: 0 }]);
  assert.equal(few.count, 1);
  assert.equal(few.total, 1);
  assert.equal(few.truncated, false);
  assert.equal(highRig.projectHotspots().count, 0);

  assert.throws(() => createPanoramaRig(null), TypeError);
  assert.throws(() => createPanoramaRig([]), TypeError);
  assert.throws(() => createPanoramaRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createPanoramaRig({ visible: 1 }), TypeError);
  assert.throws(() => createPanoramaRig({ aspect: 0 }), TypeError);
  assert.throws(() => createPanoramaRig({ yaw: '0' }), TypeError);
  assert.throws(() => createPanoramaRig({ pitch: Number.NaN }), TypeError);
  assert.throws(() => createPanoramaRig({ fov: '75' }), TypeError);
  assert.throws(() => createPanoramaRig({ velocity: null }), TypeError);
  assert.throws(() => createPanoramaRig({ velocity: [1] }), TypeError);
  assert.throws(() => createPanoramaRig({ settings: null }), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.snippet([]), TypeError);
  assert.throws(() => rig.projectHotspots('many'), TypeError);
  assert.throws(() => rig.projectHotspots([null]), TypeError);
  assert.throws(() => rig.projectHotspots([{ yaw: '0', pitch: 0 }]), TypeError);
  assert.throws(() => rig.projectHotspot(null), TypeError);
  assert.throws(() => rig.projectHotspot({ yaw: 0 }), TypeError);
});

test('panoramaSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(PANORAMA_GLSL_SHA256, hashOf(PANORAMA_GLSL));
  assert.match(PANORAMA_GLSL, /MIT License/);
  const snippet = panoramaSnippet();
  assert.equal(snippet.name, 'panorama');
  assert.equal(snippet.fragment, PANORAMA_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, PANORAMA_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    PANORAMA_MAX_WIDTH: 3840,
    PANORAMA_MAX_HEIGHT: 1920,
    PANORAMA_HOTSPOT_CAP: 256,
    PANORAMA_INERTIA_DECAY: 0.93,
    PANORAMA_FOV: 75,
  });
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxWidth, 3840);
  assert.equal(snippet.maxHeight, 1920);
  assert.equal(snippet.maxPixels, 7372800);
  assert.equal(snippet.hotspotCap, 256);
  assert.equal(snippet.yaw, 0);
  assert.equal(snippet.pitch, 0);
  assert.equal(snippet.fov, 75);
  close(snippet.aspect, 16 / 9);
  assert.equal(snippet.inertiaDecay, 0.93);
  assert.equal(snippet.inertiaMin, 0.02);
  assert.equal(snippet.yawGain, 1);
  assert.equal(snippet.pitchGain, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.uniforms.uYaw.value, 0);
  assert.equal(snippet.uniforms.uPitch.value, 0);
  assert.equal(snippet.uniforms.uFov.value, 75);
  close(snippet.uniforms.uAspect.value, 16 / 9);
  assert.equal(snippet.uniforms.uReducedMotion.value, 0);

  assert.match(snippet.fragment, /uniform float uYaw;/);
  assert.match(snippet.fragment, /uniform float uPitch;/);
  assert.match(snippet.fragment, /uniform float uFov;/);
  assert.match(snippet.fragment, /uniform float uAspect;/);
  assert.match(snippet.fragment, /uniform float uReducedMotion;/);
  assert.match(snippet.fragment, /PANORAMA_MAX_WIDTH/);
  assert.match(snippet.fragment, /PANORAMA_MAX_HEIGHT/);
  assert.match(snippet.fragment, /PANORAMA_HOTSPOT_CAP/);
  assert.match(snippet.fragment, /PANORAMA_INERTIA_DECAY/);
  assert.match(snippet.fragment, /PANORAMA_FOV/);
  assert.match(snippet.fragment, /PANORAMA_PI/);

  const custom = panoramaSnippet({
    tier: 'low',
    yaw: 370,
    pitch: 20,
    fov: 90,
    aspect: 1.5,
    inertiaDecay: 0.95,
    inertiaMin: 0.05,
    yawGain: 2,
    pitchGain: 2,
    reducedMotion: true,
  });
  assert.deepEqual(custom.defines, {
    PANORAMA_MAX_WIDTH: 1280,
    PANORAMA_MAX_HEIGHT: 640,
    PANORAMA_HOTSPOT_CAP: 64,
    PANORAMA_INERTIA_DECAY: 0.95,
    PANORAMA_FOV: 90,
  });
  assert.equal(custom.tier, 'low');
  assert.equal(custom.maxWidth, 1280);
  assert.equal(custom.maxHeight, 640);
  assert.equal(custom.hotspotCap, 64);
  assert.equal(custom.yaw, 10);
  assert.equal(custom.pitch, 20);
  assert.equal(custom.fov, 90);
  assert.equal(custom.aspect, 1.5);
  assert.equal(custom.inertiaDecay, 0.95);
  assert.equal(custom.inertiaMin, 0.05);
  assert.equal(custom.yawGain, 2);
  assert.equal(custom.pitchGain, 2);
  assert.equal(custom.reducedMotion, true);
  assert.equal(custom.uniforms.uYaw.value, 10);
  assert.equal(custom.uniforms.uPitch.value, 20);
  assert.equal(custom.uniforms.uFov.value, 90);
  assert.equal(custom.uniforms.uAspect.value, 1.5);
  assert.equal(custom.uniforms.uReducedMotion.value, 1);

  const updated = panoramaSnippet();
  updated.update(0.016, { yaw: 370, pitch: 99, fov: 200, aspect: 2, reducedMotion: true });
  assert.equal(updated.uniforms.uYaw.value, 10);
  assert.equal(updated.uniforms.uPitch.value, 85);
  assert.equal(updated.uniforms.uFov.value, 110);
  assert.equal(updated.uniforms.uAspect.value, 2);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);
  updated.update(0, { yaw: -370, pitch: -99, fov: 1, aspect: 0.5, reducedMotion: false });
  assert.equal(updated.uniforms.uYaw.value, -10);
  assert.equal(updated.uniforms.uPitch.value, -85);
  assert.equal(updated.uniforms.uFov.value, 30);
  assert.equal(updated.uniforms.uAspect.value, 0.5);
  assert.equal(updated.uniforms.uReducedMotion.value, 0);
  updated.update(0, null);

  assert.throws(() => panoramaSnippet(null), TypeError);
  assert.throws(() => panoramaSnippet([]), TypeError);
  assert.throws(() => panoramaSnippet({ yaw: '0' }), TypeError);
  assert.throws(() => panoramaSnippet({ yaw: Number.NaN }), TypeError);
  assert.throws(() => panoramaSnippet({ pitch: '0' }), TypeError);
  assert.throws(() => panoramaSnippet({ fov: '75' }), TypeError);
  assert.throws(() => panoramaSnippet({ aspect: 0 }), TypeError);
  assert.throws(() => panoramaSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => panoramaSnippet({ inertiaDecay: '0.9' }), TypeError);
  assert.throws(() => panoramaSnippet({ inertiaMin: Number.NaN }), TypeError);
  assert.throws(() => panoramaSnippet({ yawGain: null }), TypeError);
  assert.throws(() => panoramaSnippet({ pitchGain: true }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0, 'args'), TypeError);
  assert.throws(() => updated.update(0, { yaw: '0' }), TypeError);
  assert.throws(() => updated.update(0, { pitch: '0' }), TypeError);
  assert.throws(() => updated.update(0, { fov: '0' }), TypeError);
  assert.throws(() => updated.update(0, { aspect: 0 }), TypeError);
  assert.throws(() => updated.update(0, { reducedMotion: 'no' }), TypeError);
});

test('the panorama module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/panorama/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(?\s*['"]three['"]/);
  assert.doesNotMatch(source, /new\s+THREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /addEventListener|removeEventListener/);
});
