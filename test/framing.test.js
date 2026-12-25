import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import * as framing from '../src/framing/index.js';
import {
  FRAMING_ANCHORS,
  createFramingRig,
  cropRect,
  frameCamera,
  framingRow,
  framingSettings,
  parseAspect,
  resolveFramingTier,
  safeArea,
} from '../src/framing/index.js';

const close = (actual, expected, tolerance = 1e-6) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveFramingTier maps tiers to aspect, safe-area, inset and resolution budgets', () => {
  assert.deepEqual(resolveFramingTier(), {
    quality: 'high',
    maxAspects: 8,
    maxSafeAreas: 16,
    maxInsetPx: 48,
    resolution: 3840,
    enabled: true,
  });
  assert.deepEqual(resolveFramingTier('medium'), {
    quality: 'medium',
    maxAspects: 4,
    maxSafeAreas: 8,
    maxInsetPx: 32,
    resolution: 2560,
    enabled: true,
  });
  assert.deepEqual(resolveFramingTier('low'), {
    quality: 'low',
    maxAspects: 2,
    maxSafeAreas: 4,
    maxInsetPx: 16,
    resolution: 1920,
    enabled: true,
  });
  assert.equal(resolveFramingTier('static').quality, 'low');
  assert.equal(resolveFramingTier('paused').quality, 'low');
  assert.equal(resolveFramingTier('unavailable').quality, 'low');
  assert.equal(resolveFramingTier('ultra').quality, 'high');
  assert.equal(resolveFramingTier({ quality: 'medium' }).quality, 'medium');
  assert.equal(resolveFramingTier({ tier: 'low' }).quality, 'low');
  assert.equal(resolveFramingTier(null).quality, 'high');
  assert.notEqual(resolveFramingTier('high'), resolveFramingTier('high'));
});

test('parseAspect parses pair strings, numeric strings and positive numbers', () => {
  assert.deepEqual(FRAMING_ANCHORS, ['center', 'top', 'bottom', 'left', 'right', 'focal']);
  assert.ok(Object.isFrozen(FRAMING_ANCHORS));
  close(parseAspect('16:9'), 16 / 9, 1e-12);
  close(parseAspect('4/3'), 4 / 3, 1e-12);
  close(parseAspect('21x9'), 21 / 9, 1e-12);
  close(parseAspect(' 3 : 2 '), 1.5, 1e-12);
  close(parseAspect('1.5'), 1.5, 1e-12);
  assert.equal(parseAspect(2.39), 2.39);
  assert.equal(parseAspect(1), 1);
  for (const bad of [0, -1, NaN, Infinity, '0:1', '1:0', '16:', ':9', '', 'abc', '16:9:1', null, {}, true, [1]]) {
    assert.throws(() => parseAspect(bad), TypeError, `parseAspect rejects ${String(bad)}`);
  }
});

test('framingSettings validates and clamps the framing descriptor', () => {
  assert.deepEqual(framingSettings(), {
    aspect: 16 / 9,
    focalX: 0.5,
    focalY: 0.5,
    anchor: 'focal',
    zoom: 1,
    safeInset: 0,
    minTargetPx: 44,
  });
  assert.deepEqual(framingSettings({
    aspect: '4:3',
    focalX: 1.5,
    focalY: -1,
    anchor: 'left',
    zoom: 9,
    safeInset: 999,
    minTargetPx: 999,
  }), {
    aspect: 4 / 3,
    focalX: 1,
    focalY: 0,
    anchor: 'left',
    zoom: 4,
    safeInset: 96,
    minTargetPx: 96,
  });
  assert.equal(framingSettings({ zoom: 0 }).zoom, 1);
  assert.equal(framingSettings({ aspect: 0.001 }).aspect, 0.2);
  assert.equal(framingSettings({ aspect: '99:1' }).aspect, 5);
  assert.equal(framingSettings({ safeInset: -20 }).safeInset, 0);
  for (const bad of [null, 5, 'x', []]) {
    assert.throws(() => framingSettings(bad), TypeError);
  }
  assert.throws(() => framingSettings({ anchor: 'middle' }), TypeError);
  assert.throws(() => framingSettings({ aspect: 'x:y' }), TypeError);
  assert.throws(() => framingSettings({ aspect: 0 }), TypeError);
  for (const key of ['focalX', 'focalY', 'zoom', 'safeInset', 'minTargetPx']) {
    for (const bad of ['1', NaN, Infinity, true, null]) {
      assert.throws(() => framingSettings({ [key]: bad }), TypeError, `${key} rejects ${String(bad)}`);
    }
  }
});

test('cropRect covers the source around the focal point or anchor with zoom', () => {
  const exact = cropRect({ width: 1920, height: 1080 });
  assert.equal(exact.x, 0);
  assert.equal(exact.y, 0);
  assert.equal(exact.width, 1920);
  assert.equal(exact.height, 1080);
  assert.equal(exact.sourceWidth, 1920);
  assert.equal(exact.sourceHeight, 1080);
  assert.equal(exact.anchor, 'focal');
  assert.equal(exact.zoom, 1);
  close(exact.aspect, 16 / 9, 1e-12);

  const square = cropRect({ width: 1920, height: 1080 }, { aspect: '1:1' });
  assert.deepEqual([square.x, square.y, square.width, square.height], [420, 0, 1080, 1080]);

  const left = cropRect({ width: 1000, height: 1000 }, { aspect: '1:2', anchor: 'left' });
  assert.deepEqual([left.x, left.y, left.width, left.height], [0, 0, 500, 1000]);
  const right = cropRect({ width: 1000, height: 1000 }, { aspect: '1:2', anchor: 'right' });
  assert.deepEqual([right.x, right.y, right.width, right.height], [500, 0, 500, 1000]);
  const centre = cropRect({ width: 1000, height: 1000 }, { aspect: '1:2', anchor: 'center' });
  assert.deepEqual([centre.x, centre.y], [250, 0]);

  const top = cropRect({ width: 1000, height: 1000 }, { aspect: '2:1', anchor: 'top' });
  assert.deepEqual([top.x, top.y, top.width, top.height], [0, 0, 1000, 500]);
  const bottom = cropRect({ width: 1000, height: 1000 }, { aspect: '2:1', anchor: 'bottom' });
  assert.deepEqual([bottom.x, bottom.y], [0, 500]);

  const focalLow = cropRect({ width: 1000, height: 2000 }, {
    aspect: '16:9',
    focalX: 0.2,
    focalY: 0.2,
  });
  close(focalLow.width, 1000, 1e-9);
  close(focalLow.height, 562.5, 1e-9);
  close(focalLow.x, 0, 1e-9);
  close(focalLow.y, 118.75, 1e-9);
  const focalHigh = cropRect({ width: 1000, height: 2000 }, {
    aspect: '16:9',
    focalX: 0.2,
    focalY: 0.8,
  });
  close(focalHigh.y, 1318.75, 1e-9);
  close(focalHigh.height, 562.5, 1e-9);

  const zoomed = cropRect({ width: 1600, height: 900 }, { zoom: 2, anchor: 'center' });
  assert.deepEqual([zoomed.x, zoomed.y, zoomed.width, zoomed.height], [400, 225, 800, 450]);
  assert.equal(zoomed.zoom, 2);

  for (const bad of [null, {}, { width: 0, height: 10 }, { width: -1, height: 10 }, { width: '10', height: 10 }, { width: 10 }]) {
    assert.throws(() => cropRect(bad), TypeError);
  }
  assert.throws(() => cropRect({ width: 10, height: 10 }, null), TypeError);
});

test('safeArea caps insets by tier and reports the minimum-target flag', () => {
  const area = safeArea({ width: 390, height: 844 }, { top: 44, right: 16, bottom: 34, left: 16 });
  assert.equal(area.x, 16);
  assert.equal(area.y, 44);
  assert.equal(area.width, 358);
  assert.equal(area.height, 766);
  assert.equal(area.top, 44);
  assert.equal(area.right, 16);
  assert.equal(area.bottom, 34);
  assert.equal(area.left, 16);
  assert.equal(area.viewportWidth, 390);
  assert.equal(area.viewportHeight, 844);
  assert.equal(area.area, 358 * 766);
  assert.equal(area.maxInsetPx, 48);
  assert.equal(area.capped, false);
  assert.equal(area.minTargetPx, 44);
  assert.equal(area.meetsTarget, true);
  assert.equal(area.tier, 'high');

  const low = safeArea({ width: 390, height: 844 }, { top: 44, right: 16, bottom: 34, left: 16 }, { tier: 'low' });
  assert.equal(low.top, 16);
  assert.equal(low.bottom, 16);
  assert.equal(low.left, 16);
  assert.equal(low.right, 16);
  assert.equal(low.width, 358);
  assert.equal(low.height, 812);
  assert.equal(low.maxInsetPx, 16);
  assert.equal(low.capped, true);
  assert.equal(low.tier, 'low');
  assert.equal(low.meetsTarget, true);

  const tiny = safeArea({ width: 60, height: 30 }, {});
  assert.equal(tiny.width, 60);
  assert.equal(tiny.height, 30);
  assert.equal(tiny.area, 1800);
  assert.equal(tiny.x, 0);
  assert.equal(tiny.y, 0);
  assert.equal(tiny.capped, false);
  assert.equal(tiny.meetsTarget, false);

  const insetDefault = safeArea({ width: 400, height: 300 }, {}, { safeInset: 12 });
  assert.equal(insetDefault.x, 12);
  assert.equal(insetDefault.y, 12);
  assert.equal(insetDefault.width, 376);
  assert.equal(insetDefault.height, 276);

  const clamped = safeArea({ width: 400, height: 300 }, { top: -10, left: -5 });
  assert.equal(clamped.top, 0);
  assert.equal(clamped.left, 0);
  assert.equal(clamped.capped, false);

  for (const bad of [null, {}, { width: 0, height: 10 }, { width: 10, height: -1 }, { width: '10', height: 10 }]) {
    assert.throws(() => safeArea(bad), TypeError);
  }
  for (const bad of ['x', 5, [], { top: '4' }, { left: NaN }, { right: Infinity }]) {
    assert.throws(() => safeArea({ width: 100, height: 100 }, bad), TypeError);
  }
  assert.throws(() => safeArea({ width: 100, height: 100 }, {}, null), TypeError);
});

test('frameCamera fits a target inside the crop and reports FOV and distance', () => {
  const tall = frameCamera({ width: 1920, height: 1080 }, { width: 400, height: 300 });
  const tanV = Math.tan((45 * Math.PI) / 360);
  assert.equal(tall.fit, 'height');
  assert.equal(tall.fov, 45);
  close(tall.viewAspect, 16 / 9, 1e-12);
  close(tall.targetAspect, 4 / 3, 1e-12);
  close(tall.hfov, (Math.atan(tanV * (16 / 9)) * 360) / Math.PI, 1e-9);
  close(tall.distance, 150 / tanV, 1e-9);
  assert.equal(tall.resolution, 3840);
  assert.equal(tall.tier, 'high');
  close(tall.crop.height, 1080, 1e-9);
  assert.equal(tall.safe.width, 1920);

  const wide = frameCamera({ width: 1920, height: 1080 }, { width: 400, height: 100 });
  assert.equal(wide.fit, 'width');
  close(wide.distance, 200 / (tanV * (16 / 9)), 1e-9);

  const square = frameCamera({ width: 1000, height: 500 }, { width: 200, height: 200 }, {
    aspect: '1:1',
    fov: 60,
  });
  const tanSquare = Math.tan((60 * Math.PI) / 360);
  assert.equal(square.fit, 'width');
  close(square.viewAspect, 1, 1e-12);
  close(square.crop.x, 250, 1e-9);
  close(square.crop.width, 500, 1e-9);
  close(square.crop.height, 500, 1e-9);
  close(square.distance, 100 / tanSquare, 1e-9);
  close(square.hfov, 60, 1e-9);

  const zoomed = frameCamera({ width: 1600, height: 900 }, { width: 100, height: 100 }, { zoom: 2 });
  assert.equal(zoomed.fit, 'height');
  close(zoomed.distance, 50 / tanV, 1e-9);
  close(zoomed.crop.width, 800, 1e-9);
  close(zoomed.crop.height, 450, 1e-9);

  assert.equal(frameCamera({ width: 100, height: 100 }, { width: 10, height: 10 }, { fov: 0 }).fov, 1);
  assert.equal(frameCamera({ width: 100, height: 100 }, { width: 10, height: 10 }, { fov: 200 }).fov, 179);
  const inset = frameCamera({ width: 400, height: 300 }, { width: 100, height: 100 }, {
    insets: { top: 20, left: 10 },
  });
  assert.equal(inset.safe.top, 20);
  assert.equal(inset.safe.left, 10);
  assert.equal(inset.safe.width, 390);
  assert.equal(inset.safe.height, 280);

  for (const bad of [null, {}, { width: 0, height: 10 }, { width: 10, height: -1 }]) {
    assert.throws(() => frameCamera(bad, { width: 10, height: 10 }), TypeError);
    assert.throws(() => frameCamera({ width: 10, height: 10 }, bad), TypeError);
  }
  for (const bad of ['45', NaN, Infinity, true]) {
    assert.throws(() => frameCamera({ width: 100, height: 100 }, { width: 10, height: 10 }, { fov: bad }), TypeError);
  }
  assert.throws(() => frameCamera({ width: 100, height: 100 }, { width: 10, height: 10 }, null), TypeError);
});

test('framingRow is deterministic and carries crop, safe area and target fit', () => {
  const row = framingRow({ width: 1440, height: 900 }, { aspect: '16:9', anchor: 'center' });
  const expected = {
    tier: 'high',
    aspect: 16 / 9,
    anchor: 'center',
    focalX: 0.5,
    focalY: 0.5,
    cropX: 0,
    cropY: 45,
    cropWidth: 1440,
    cropHeight: 810,
    safeX: 0,
    safeY: 0,
    safeWidth: 1440,
    safeHeight: 900,
    meetsTarget: true,
    ok: true,
  };
  assert.deepEqual(row, expected);
  close(row.aspect, 16 / 9, 1e-12);
  assert.equal(row.cropHeight, 810);
  assert.deepEqual(framingRow({ width: 1440, height: 900 }, { aspect: '16:9', anchor: 'center' }), row);

  const withTarget = framingRow({ width: 1440, height: 900 }, {
    aspect: '16:9',
    anchor: 'center',
    target: { width: 400, height: 300 },
  });
  assert.equal(withTarget.fit, 'height');
  assert.equal(withTarget.fov, 45);
  close(withTarget.distance, 150 / Math.tan((45 * Math.PI) / 360), 1e-9);

  const tiny = framingRow({ width: 60, height: 30 }, {});
  assert.equal(tiny.meetsTarget, false);
  assert.equal(tiny.ok, false);
  assert.equal(tiny.cropHeight, 30);
  close(tiny.cropWidth, 30 * (16 / 9), 1e-9);
  assert.equal(tiny.fit, undefined);

  const low = framingRow({ width: 390, height: 844 }, {
    tier: 'low',
    insets: { top: 44, bottom: 34, left: 16, right: 16 },
  });
  assert.equal(low.tier, 'low');
  assert.equal(low.safeX, 16);
  assert.equal(low.safeY, 16);
  assert.equal(low.safeWidth, 358);
  assert.equal(low.safeHeight, 812);

  for (const bad of [null, {}, { width: 0, height: 10 }]) {
    assert.throws(() => framingRow(bad), TypeError);
  }
  assert.throws(() => framingRow({ width: 100, height: 100 }, null), TypeError);
});

test('createFramingRig holds framing, updates, freezes and switches tier and settings', () => {
  const rig = createFramingRig();
  let snap = rig.snapshot();
  assert.equal(snap.tier, 'high');
  assert.equal(snap.aspect, 16 / 9);
  assert.equal(snap.anchor, 'focal');
  assert.equal(snap.zoom, 1);
  assert.equal(snap.safeInset, 0);
  assert.equal(snap.minTargetPx, 44);
  assert.equal(snap.fov, 45);
  assert.equal(snap.maxAspects, 8);
  assert.equal(snap.maxSafeAreas, 16);
  assert.equal(snap.maxInsetPx, 48);
  assert.equal(snap.resolution, 3840);
  assert.deepEqual(snap.viewport, { width: 1440, height: 900 });
  assert.equal(snap.target, null);
  assert.equal(snap.reducedMotion, false);
  assert.equal(snap.visible, true);
  assert.equal(snap.frozen, false);
  assert.equal(snap.time, 0);
  assert.equal(snap.updates, 0);
  assert.equal(snap.frame.camera, null);
  assert.deepEqual(
    [snap.frame.crop.x, snap.frame.crop.y, snap.frame.crop.width, snap.frame.crop.height],
    [0, 45, 1440, 810],
  );
  assert.deepEqual(
    [snap.frame.safe.x, snap.frame.safe.y, snap.frame.safe.width, snap.frame.safe.height],
    [0, 0, 1440, 900],
  );

  snap = rig.update(1, {
    viewport: { width: 800, height: 600 },
    target: { width: 200, height: 100 },
    insets: { top: 20, bottom: 10 },
  });
  assert.equal(snap.updates, 1);
  close(snap.time, 0.05, 1e-12);
  assert.equal(snap.frame.crop.sourceWidth, 800);
  assert.equal(snap.frame.crop.sourceHeight, 600);
  assert.equal(snap.frame.safe.top, 20);
  assert.equal(snap.frame.safe.bottom, 10);
  assert.equal(snap.frame.camera.fit, 'width');
  assert.equal(snap.frame.camera.fov, 45);
  const tanV = Math.tan((45 * Math.PI) / 360);
  close(snap.frame.camera.distance, 100 / (tanV * (16 / 9)), 1e-9);

  const before = rig.snapshot();
  snap = rig.update(0.016, { reducedMotion: true });
  assert.equal(snap.frozen, true);
  assert.equal(snap.time, 0);
  assert.equal(snap.updates, 1);
  assert.deepEqual(snap.frame, before.frame);
  snap = rig.update(0.016, { viewport: { width: 400, height: 300 } });
  assert.equal(snap.frozen, true);
  assert.equal(snap.updates, 1);
  assert.equal(snap.time, 0);
  assert.equal(snap.frame.crop.sourceWidth, 400);
  assert.equal(snap.frame.safe.width, 400);

  const frozenFrame = rig.snapshot().frame;
  snap = rig.update(0.016, {
    reducedMotion: false,
    visible: false,
    viewport: { width: 500, height: 300 },
  });
  assert.equal(snap.frozen, true);
  assert.equal(snap.updates, 1);
  assert.deepEqual(snap.frame, frozenFrame);

  snap = rig.update(0.016, { visible: true });
  assert.equal(snap.frozen, false);
  assert.equal(snap.updates, 2);
  close(snap.time, 0.016, 1e-12);
  assert.equal(snap.frame.crop.sourceWidth, 500);

  const lowTier = rig.setTier('low');
  assert.equal(lowTier.quality, 'low');
  snap = rig.snapshot();
  assert.equal(snap.tier, 'low');
  assert.equal(snap.maxInsetPx, 16);
  assert.equal(snap.maxAspects, 2);
  assert.equal(snap.maxSafeAreas, 4);
  assert.equal(snap.resolution, 1920);
  assert.equal(snap.frame.safe.maxInsetPx, 16);

  const settings = rig.setSettings({ aspect: '1:1', anchor: 'center', zoom: 2 });
  assert.equal(settings.aspect, 1);
  snap = rig.snapshot();
  assert.equal(snap.aspect, 1);
  assert.equal(snap.anchor, 'center');
  assert.equal(snap.zoom, 2);
  close(snap.frame.crop.width, snap.frame.crop.height, 1e-9);
  close(snap.frame.crop.height, 150, 1e-9);
  close(snap.frame.crop.x, 175, 1e-9);

  snap = rig.update(0.016, { settings: { aspect: '4:3' }, tier: 'medium', fov: 60 });
  assert.equal(snap.tier, 'medium');
  close(snap.aspect, 4 / 3, 1e-12);
  assert.equal(snap.fov, 60);
  assert.equal(snap.maxInsetPx, 32);
  assert.equal(snap.frame.camera.fov, 60);

  snap = rig.update(0.016, { target: null });
  assert.equal(snap.target, null);
  assert.equal(snap.frame.camera, null);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.frame.crop.sourceWidth, 500);

  assert.equal(rig.tier, 'medium');
  assert.equal(rig.aspect, 4 / 3);
  assert.equal(rig.anchor, 'focal');
  assert.equal(rig.reducedMotion, false);
  assert.equal(rig.visible, true);
  assert.equal(rig.frozen, false);
  assert.equal(rig.updates, 0);
  assert.equal(rig.time, 0);
  assert.equal(rig.maxAspects, 4);
  assert.equal(rig.maxInsetPx, 32);
  assert.equal(rig.resolution, 2560);
  assert.deepEqual(rig.state(), rig.snapshot());

  const copy = rig.frame();
  copy.crop.x = -100;
  assert.notEqual(rig.frame().crop.x, -100);
  assert.notEqual(rig.snapshot().frame, rig.snapshot().frame);

  assert.throws(() => createFramingRig(null), TypeError);
  assert.throws(() => createFramingRig({ viewport: { width: 0, height: 10 } }), TypeError);
  assert.throws(() => createFramingRig({ insets: 'x' }), TypeError);
  assert.throws(() => createFramingRig({ reducedMotion: 1 }), TypeError);
  assert.throws(() => createFramingRig({ target: { width: 10 } }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(0.016, null), TypeError);
  assert.throws(() => rig.update(0.016, { reducedMotion: 1 }), TypeError);
  assert.throws(() => rig.update(0.016, { visible: 'no' }), TypeError);
  assert.throws(() => rig.update(0.016, { viewport: { width: -5, height: 10 } }), TypeError);
  assert.throws(() => rig.update(0.016, { insets: { top: '4' } }), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.setTier('unknown').quality, 'high');
});

test('the framing module exports its helpers, imports no three and writes no DOM', () => {
  const names = [
    'resolveFramingTier',
    'framingSettings',
    'parseAspect',
    'cropRect',
    'safeArea',
    'frameCamera',
    'framingRow',
    'createFramingRig',
  ];
  for (const name of names) {
    assert.equal(typeof framing[name], 'function', `${name} is exported from ./framing`);
  }
  assert.ok(Array.isArray(framing.FRAMING_ANCHORS));
  assert.ok(Object.isFrozen(framing.FRAMING_ANCHORS));
  const source = readFileSync(new URL('../src/framing/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from ['"]three/);
  assert.doesNotMatch(source, /\bdocument\.|\bwindow\.|\bglobalThis\b/);
  assert.doesNotMatch(source, /new THREE/);
});

test('framing stays off the default import', () => {
  const names = [
    'resolveFramingTier',
    'framingSettings',
    'parseAspect',
    'cropRect',
    'safeArea',
    'frameCamera',
    'framingRow',
    'createFramingRig',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /framing/);
});
