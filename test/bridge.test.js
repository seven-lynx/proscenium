import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  bridgeSettings,
  createBridge,
  fitCameraDistance,
  projectRect,
  resolveBridgeTier,
  tokenUniforms,
} from '../src/bridge/index.js';

const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

const linear = (channel) => (
  channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4
);

const RECT = Object.freeze({ left: 0, top: 0, width: 100, height: 100 });

function fakeRectReader(entries) {
  const rects = new Map(entries);
  const calls = [];
  const readRect = (el, id) => {
    calls.push(id);
    return rects.get(id);
  };
  return { readRect, calls, rects };
}

function frozenElement(id) {
  return Object.freeze({ id });
}

const rectAt = (cx, cy, viewport = { width: 800, height: 600 }, w = 10, h = 10) => ({
  left: viewport.width / 2 + cx - w / 2,
  top: viewport.height / 2 - cy - h / 2,
  width: w,
  height: h,
});

test('resolveBridgeTier maps tiers to plane, cadence and enabled budgets', () => {
  assert.deepEqual(resolveBridgeTier(), {
    quality: 'high',
    maxPlanes: 64,
    syncCadence: 1,
    enabled: true,
  });
  assert.deepEqual(resolveBridgeTier('medium'), {
    quality: 'medium',
    maxPlanes: 32,
    syncCadence: 1,
    enabled: true,
  });
  assert.deepEqual(resolveBridgeTier('low'), {
    quality: 'low',
    maxPlanes: 12,
    syncCadence: 2,
    enabled: true,
  });
  assert.equal(resolveBridgeTier({ tier: 'medium' }).maxPlanes, 32);
  assert.equal(resolveBridgeTier({ quality: 'low' }).syncCadence, 2);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveBridgeTier(tier).quality, 'low');
    assert.equal(resolveBridgeTier(tier).maxPlanes, 12);
    assert.equal(resolveBridgeTier(tier).syncCadence, 2);
  }
  assert.equal(resolveBridgeTier('unknown').quality, 'high');
  assert.equal(resolveBridgeTier(5).quality, 'high');
  assert.notEqual(resolveBridgeTier('high'), resolveBridgeTier('high'));
});

test('bridgeSettings validates and clamps overscan and smoothing', () => {
  assert.deepEqual(bridgeSettings(), { overscan: 0.25, smoothing: 0 });
  assert.deepEqual(bridgeSettings({ overscan: 0.6, smoothing: 0.35 }), {
    overscan: 0.6,
    smoothing: 0.35,
  });
  assert.equal(bridgeSettings({ overscan: -1 }).overscan, 0);
  assert.equal(bridgeSettings({ overscan: 2 }).overscan, 1);
  assert.equal(bridgeSettings({ smoothing: -0.5 }).smoothing, 0);
  assert.equal(bridgeSettings({ smoothing: 9 }).smoothing, 1);
  assert.throws(() => bridgeSettings({ overscan: 'x' }), TypeError);
  assert.throws(() => bridgeSettings({ smoothing: Number.NaN }), TypeError);
  assert.throws(() => bridgeSettings({ overscan: Infinity }), TypeError);
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => bridgeSettings(bad), TypeError);
  }
});

test('projectRect projects to centered y-up pixel space at several viewports', () => {
  assert.deepEqual(
    projectRect({ left: 100, top: 50, width: 200, height: 100 }, { width: 1200, height: 800 }),
    { cx: -400, cy: 300, w: 200, h: 100 },
  );
  assert.deepEqual(
    projectRect({ left: 0, top: 0, width: 390, height: 844 }, { width: 390, height: 844 }),
    { cx: 0, cy: 0, w: 390, h: 844 },
  );
  assert.deepEqual(
    projectRect({ left: 340, top: 260, width: 120, height: 80 }, { width: 800, height: 600 }),
    { cx: 0, cy: 0, w: 120, h: 80 },
  );
  assert.deepEqual(
    projectRect({ x: 10, y: 20, w: 30, h: 40 }, { width: 100, height: 100 }),
    { cx: -25, cy: 10, w: 30, h: 40 },
  );
  assert.deepEqual(
    projectRect({ left: 10, top: 20, right: 40, bottom: 60 }, { width: 100, height: 100 }),
    { cx: -25, cy: 10, w: 30, h: 40 },
  );
  assert.deepEqual(
    projectRect({ left: 400, top: 300, width: 0, height: 0 }, { width: 800, height: 600 }),
    { cx: 0, cy: 0, w: 0, h: 0 },
  );

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(
      () => projectRect(bad, { width: 800, height: 600 }),
      TypeError,
    );
  }
  assert.throws(() => projectRect(RECT, null), TypeError);
  assert.throws(() => projectRect({ top: 0, width: 10, height: 10 }, { width: 1, height: 1 }), TypeError);
  assert.throws(() => projectRect({ left: 0, top: 0, width: -1, height: 10 }, { width: 1, height: 1 }), TypeError);
  assert.throws(() => projectRect({ left: 0, top: 0, width: 10, height: -1 }, { width: 1, height: 1 }), TypeError);
  assert.throws(() => projectRect({ left: 0, top: 0, width: Number.NaN, height: 10 }, { width: 1, height: 1 }), TypeError);
  assert.throws(() => projectRect(RECT, { width: 0, height: 10 }), TypeError);
  assert.throws(() => projectRect(RECT, { width: 10, height: 0 }), TypeError);
  assert.throws(() => projectRect(RECT, { width: -1, height: 10 }), TypeError);
});

test('fitCameraDistance puts one CSS pixel on one world unit at z = 0', () => {
  const halfAngle = (fovDeg) => (fovDeg * Math.PI) / 360;
  close(fitCameraDistance(800, 45), 800 / (2 * Math.tan(halfAngle(45))));
  close(fitCameraDistance(600, 60), 600 / (2 * Math.tan(halfAngle(60))));
  close(fitCameraDistance(844, 50), 844 / (2 * Math.tan(halfAngle(50))));
  close(fitCameraDistance(600, 90), 300);
  for (const [height, fov] of [[600, 60], [844, 50], [1080, 45]]) {
    close(fitCameraDistance(height, fov) * 2 * Math.tan(halfAngle(fov)), height);
  }
  for (const bad of [0, -1, Number.NaN, Infinity, '800', null]) {
    assert.throws(() => fitCameraDistance(bad, 45), TypeError);
  }
  for (const bad of [0, 180, -10, 200, Number.NaN, Infinity, '60', null]) {
    assert.throws(() => fitCameraDistance(800, bad), TypeError);
  }
});

test('tokenUniforms reads number tokens and returns finite numbers', () => {
  const values = {
    '--gain': ' 0.75 ',
    '--count': '42',
    '--pct': '50%',
    '--neg': '-2.5',
    '--exp': '1e2',
  };
  const read = (name) => values[name] ?? '';
  const uniforms = tokenUniforms(read, {
    uGain: { token: '--gain', type: 'number' },
    uCount: { token: '--count', type: 'number' },
    uPct: { token: 'pct', type: 'number' },
    uNeg: { token: '--neg', type: 'number' },
    uExp: { token: '--exp', type: 'number' },
    uShort: '--gain',
  });
  assert.deepEqual(uniforms, {
    uGain: 0.75,
    uCount: 42,
    uPct: 0.5,
    uNeg: -2.5,
    uExp: 100,
    uShort: 0.75,
  });
  assert.equal(tokenUniforms({ '--gain': '2' }, { u: '--gain' }).u, 2);
  assert.equal(
    tokenUniforms({ getPropertyValue: (name) => (name === '--gain' ? '3' : '') }, {
      u: { token: '--gain', type: 'number' },
    }).u,
    3,
  );
});

test('tokenUniforms parses CSS colours into linear rgb triples', () => {
  const values = {
    '--red': '#ff0000',
    '--green': '#0f0',
    '--blue': 'rgb(0, 0, 255)',
    '--half': '#808080',
    '--percent': 'rgb(100% 50% 0%)',
    '--rgba': 'rgba(255, 0, 0, 0.5)',
    '--short-alpha': '#f008',
    '--long-alpha': '#00ff0080',
    '--spaced': 'rgb(0 128 255 / 25%)',
  };
  const uniforms = tokenUniforms((name) => values[name] ?? '', {
    uRed: { token: '--red', type: 'color' },
    uGreen: { token: '--green', type: 'rgb' },
    uBlue: { token: '--blue', type: 'color' },
    uHalf: { token: '--half', type: 'color' },
    uPercent: { token: '--percent', type: 'color' },
    uRgba: { token: '--rgba', type: 'color' },
    uShort: { token: '--short-alpha', type: 'color' },
    uLong: { token: '--long-alpha', type: 'color' },
    uSpaced: { token: '--spaced', type: 'color' },
  });
  assert.deepEqual(uniforms.uRed, [1, 0, 0]);
  assert.deepEqual(uniforms.uGreen, [0, 1, 0]);
  assert.deepEqual(uniforms.uBlue, [0, 0, 1]);
  assert.deepEqual(uniforms.uShort, [1, 0, 0]);
  assert.deepEqual(uniforms.uLong, [0, 1, 0]);
  for (let index = 0; index < 3; index += 1) {
    close(uniforms.uHalf[index], linear(128 / 255));
    close(uniforms.uPercent[index], [1, linear(0.5), 0][index]);
    close(uniforms.uSpaced[index], [0, linear(128 / 255), 1][index]);
  }
  assert.deepEqual(uniforms.uRgba, [1, 0, 0]);
});

test('tokenUniforms uses fallbacks for missing, empty and malformed tokens', () => {
  const values = { '--bad-number': 'nope', '--bad-colour': 'not-a-colour', '--empty': '   ' };
  const uniforms = tokenUniforms((name) => values[name] ?? '', {
    uMissingNumber: { token: '--missing', type: 'number', fallback: 1.5 },
    uMissingColour: { token: '--missing', type: 'color', fallback: [0.1, 0.2, 0.3] },
    uEmptyNumber: { token: '--empty', type: 'number' },
    uEmptyColour: { token: '--empty', type: 'color' },
    uBadNumber: { token: '--bad-number', type: 'number', fallback: 2 },
    uBadColour: { token: '--bad-colour', type: 'color', fallback: [0.25, 0, 0] },
    uInferredNumber: { token: '--missing', fallback: 4 },
    uInferredColour: { token: '--missing', fallback: [0, 0.5, 0] },
  });
  assert.deepEqual(uniforms, {
    uMissingNumber: 1.5,
    uMissingColour: [0.1, 0.2, 0.3],
    uEmptyNumber: 0,
    uEmptyColour: [0, 0, 0],
    uBadNumber: 2,
    uBadColour: [0.25, 0, 0],
    uInferredNumber: 4,
    uInferredColour: [0, 0.5, 0],
  });
  assert.throws(() => tokenUniforms((name) => values[name] ?? '', {
    u: { token: '--bad-number', type: 'number' },
  }), TypeError);
  assert.throws(() => tokenUniforms((name) => values[name] ?? '', {
    u: { token: '--bad-colour', type: 'color' },
  }), TypeError);
  assert.throws(() => tokenUniforms(() => { throw new Error('boom'); }, {
    u: { token: '--gain', type: 'number' },
  }), /boom/);

  for (const badRead of [null, 3, 'x', [], undefined]) {
    assert.throws(() => tokenUniforms(badRead, {}), TypeError);
  }
  for (const badMap of [null, [], 'x', 3]) {
    assert.throws(() => tokenUniforms(() => '', badMap), TypeError);
  }
  assert.throws(() => tokenUniforms(() => '', { '': { token: '--x', type: 'number' } }), TypeError);
  assert.throws(() => tokenUniforms(() => '', { u: null }), TypeError);
  assert.throws(() => tokenUniforms(() => '', { u: { token: '', type: 'number' } }), TypeError);
  assert.throws(() => tokenUniforms(() => '', { u: { token: '--x', type: 'vec3' } }), TypeError);
  assert.throws(() => tokenUniforms(() => '', { u: { token: '--x', type: 'number', fallback: '1' } }), TypeError);
  assert.throws(() => tokenUniforms(() => '', { u: { token: '--x', type: 'color', fallback: [1, 2] } }), TypeError);
  assert.throws(() => tokenUniforms(() => '', { u: { token: '--x', type: 'color', fallback: [0, 0, 2] } }), TypeError);
});

test('createBridge validates options, starts idle and tracks without writing DOM', () => {
  const viewport = { width: 800, height: 600 };
  const { readRect, calls } = fakeRectReader([]);
  assert.throws(() => createBridge(), TypeError);
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => createBridge(bad), TypeError);
  }
  assert.throws(() => createBridge({ viewport }), TypeError);
  assert.throws(() => createBridge({ viewport, readRect: 'x' }), TypeError);
  assert.throws(() => createBridge({ viewport: null, readRect }), TypeError);
  assert.throws(() => createBridge({ viewport: { width: 0, height: 10 }, readRect }), TypeError);
  assert.throws(() => createBridge({ viewport: { width: 10, height: -1 }, readRect }), TypeError);
  assert.throws(() => createBridge({ viewport, readRect, settings: null }), TypeError);
  assert.throws(() => createBridge({ viewport, readRect, overscan: 'x' }), TypeError);
  assert.throws(() => createBridge({ viewport, readRect, reducedMotion: 'yes' }), TypeError);

  const bridge = createBridge({ viewport, readRect, overscan: 2, smoothing: -1 });
  assert.equal(bridge.tier, 'high');
  assert.equal(bridge.maxPlanes, 64);
  assert.equal(bridge.syncCadence, 1);
  assert.deepEqual(bridge.viewport, { width: 800, height: 600 });
  const viewCopy = bridge.viewport;
  viewCopy.width = 1;
  assert.deepEqual(bridge.viewport, { width: 800, height: 600 });
  assert.equal(bridge.overscan, 1);
  assert.equal(bridge.smoothing, 0);
  assert.equal(bridge.frozen, false);
  assert.equal(bridge.destroyed, false);
  const initial = bridge.snapshot();
  assert.deepEqual(initial, {
    tier: 'high',
    maxPlanes: 64,
    syncCadence: 1,
    viewport: { width: 800, height: 600 },
    overscan: 1,
    smoothing: 0,
    frozen: false,
    destroyed: false,
    tracked: 0,
    visible: 0,
    capped: false,
    planes: [],
    reads: 0,
    syncs: 0,
  });
  assert.deepEqual(bridge.sync(), []);
  assert.deepEqual(calls, []);

  const element = frozenElement('hero');
  const tracked = bridge.track('hero', element);
  assert.equal(tracked.tracked, 1);
  assert.equal(tracked.planes.length, 0);
  assert.deepEqual(calls, []);
  assert.deepEqual(element, { id: 'hero' });
  assert.throws(() => bridge.track('', element), TypeError);
  assert.throws(() => bridge.track('  ', element), TypeError);
  assert.throws(() => bridge.track(5, element), TypeError);
  assert.throws(() => bridge.track('x', null), TypeError);
  assert.throws(() => bridge.track('x', 'el'), TypeError);
  assert.throws(() => bridge.untrack(''), TypeError);
  assert.throws(() => bridge.untrack(null), TypeError);
  assert.equal(bridge.untrack('missing').tracked, 1);
  assert.equal(bridge.untrack('hero').tracked, 0);
  assert.deepEqual(element, { id: 'hero' });
});

test('sync reads every tracked rect once, projects, culls and returns nearest planes', () => {
  const viewport = { width: 800, height: 600 };
  const { readRect, calls } = fakeRectReader([
    ['center', { left: 350, top: 250, width: 100, height: 100 }],
    ['left', { left: 0, top: 250, width: 100, height: 100 }],
    ['upperRight', { left: 600, top: 0, width: 100, height: 100 }],
    ['far', { left: 1500, top: 0, width: 100, height: 100 }],
  ]);
  const bridge = createBridge({ viewport, readRect });
  const elements = ['center', 'left', 'upperRight', 'far'].map(frozenElement);
  bridge.track('center', elements[0]);
  bridge.track('left', elements[1]);
  bridge.track('upperRight', elements[2]);
  bridge.track('far', elements[3]);
  const planes = bridge.sync();
  assert.deepEqual(calls, ['center', 'left', 'upperRight', 'far']);
  assert.equal(planes.length, 3);
  assert.deepEqual(planes.map((plane) => plane.id), ['center', 'left', 'upperRight']);
  assert.deepEqual(planes[0], {
    id: 'center',
    cx: 0,
    cy: 0,
    w: 100,
    h: 100,
    distance: 0,
  });
  assert.deepEqual(planes[1], {
    id: 'left',
    cx: -350,
    cy: 0,
    w: 100,
    h: 100,
    distance: 350,
  });
  assert.equal(planes[2].id, 'upperRight');
  close(planes[2].cx, 250);
  close(planes[2].cy, 250);
  close(planes[2].w, 100);
  close(planes[2].h, 100);
  close(planes[2].distance, Math.sqrt(125000));

  const snap = bridge.snapshot();
  assert.equal(snap.reads, 4);
  assert.equal(snap.syncs, 1);
  assert.equal(snap.visible, 3);
  assert.equal(snap.capped, false);
  assert.equal(snap.tracked, 4);
  assert.deepEqual(elements, [
    { id: 'center' },
    { id: 'left' },
    { id: 'upperRight' },
    { id: 'far' },
  ]);

  planes[0].cx = 9999;
  assert.equal(bridge.snapshot().planes[0].cx, 0);
  const second = bridge.sync();
  assert.equal(second[0].cx, 0);
  assert.equal(bridge.snapshot().reads, 8);
});

test('culling keeps rects touching the viewport and overscan keeps nearby rects', () => {
  const viewport = { width: 800, height: 600 };
  const entries = [
    ['in', { left: 0, top: 0, width: 100, height: 100 }],
    ['edge', { left: 700, top: 500, width: 100, height: 100 }],
    ['outRight', { left: 801, top: 0, width: 100, height: 100 }],
    ['outLeft', { left: -101, top: 0, width: 100, height: 100 }],
    ['outTop', { left: 0, top: -101, width: 100, height: 100 }],
    ['outBottom', { left: 0, top: 601, width: 100, height: 100 }],
  ];
  const { readRect } = fakeRectReader(entries);

  const tight = createBridge({ viewport, readRect, settings: { overscan: 0 } });
  for (const [id] of entries) tight.track(id, frozenElement(id));
  const tightPlanes = tight.sync();
  assert.deepEqual(tightPlanes.map((plane) => plane.id).sort(), ['edge', 'in']);
  assert.equal(tight.snapshot().visible, 2);

  const loose = createBridge({ viewport, readRect });
  for (const [id] of entries) loose.track(id, frozenElement(id));
  const loosePlanes = loose.sync();
  assert.equal(loosePlanes.length, 6);
  assert.equal(loose.snapshot().visible, 6);
});

test('the tier cap selects planes nearest to center first, tie-broken by track order', () => {
  const viewport = { width: 800, height: 600 };
  const entries = [];
  for (let index = 0; index < 16; index += 1) {
    const cx = index * 20;
    entries.push([`e${index}`, rectAt(cx, 0)]);
  }
  entries.push(['farRight', { left: 2000, top: 295, width: 10, height: 10 }]);
  entries.push(['farTop', { left: 395, top: -500, width: 10, height: 10 }]);
  const { readRect, calls } = fakeRectReader(entries);
  const order = [
    'farRight', 'e15', 'e0', 'e14', 'e1', 'e13', 'e2', 'e12',
    'e3', 'e11', 'e4', 'e10', 'e5', 'e9', 'e6', 'e8', 'e7', 'farTop',
  ];
  const bridge = createBridge({
    viewport,
    tier: 'low',
    readRect,
    settings: { overscan: 0 },
  });
  for (const id of order) bridge.track(id, frozenElement(id));
  const planes = bridge.sync();
  assert.equal(calls.length, 18);
  assert.equal(bridge.snapshot().reads, 18);
  assert.equal(bridge.snapshot().visible, 16);
  assert.equal(bridge.snapshot().capped, true);
  assert.equal(planes.length, 12);
  assert.deepEqual(planes.map((plane) => plane.id), [
    'e0', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8', 'e9', 'e10', 'e11',
  ]);
  for (const [index, plane] of planes.entries()) {
    close(plane.cx, index * 20);
    close(plane.cy, 0);
    close(plane.distance, index * 20);
  }

  const tieEntries = [
    ['right', { left: 495, top: 295, width: 10, height: 10 }],
    ['left', { left: 295, top: 295, width: 10, height: 10 }],
  ];
  const tie = createBridge({
    viewport,
    readRect: fakeRectReader(tieEntries).readRect,
    settings: { overscan: 0 },
  });
  tie.track('right', frozenElement('right'));
  tie.track('left', frozenElement('left'));
  assert.deepEqual(tie.sync().map((plane) => plane.id), ['right', 'left']);
});

test('sync cadence reads every frame on high and medium and every second call on low', () => {
  const viewport = { width: 800, height: 600 };
  const { readRect, calls } = fakeRectReader([['a', rectAt(0, 0)]]);
  const low = createBridge({ viewport, tier: 'low', readRect, settings: { overscan: 0 } });
  low.track('a', frozenElement('a'));
  low.sync();
  assert.equal(calls.length, 1);
  low.sync();
  assert.equal(calls.length, 1);
  assert.equal(low.snapshot().reads, 1);
  assert.equal(low.snapshot().syncs, 1);
  low.sync();
  assert.equal(calls.length, 2);
  assert.equal(low.snapshot().syncs, 2);

  low.sync();
  assert.equal(calls.length, 2);
  const refreshed = low.refresh();
  assert.equal(calls.length, 3);
  assert.equal(refreshed.length, 1);
  low.sync();
  assert.equal(calls.length, 3);
  low.sync();
  assert.equal(calls.length, 4);

  const { readRect: readMedium, calls: mediumCalls } = fakeRectReader([['a', rectAt(0, 0)]]);
  const medium = createBridge({ viewport, tier: 'medium', readRect: readMedium });
  medium.track('a', frozenElement('a'));
  medium.sync();
  medium.sync();
  assert.equal(mediumCalls.length, 2);

  const { readRect: readHigh, calls: highCalls } = fakeRectReader([['a', rectAt(0, 0)]]);
  const high = createBridge({ viewport, tier: 'high', readRect: readHigh });
  high.track('a', frozenElement('a'));
  high.sync();
  high.sync();
  assert.equal(highCalls.length, 2);
});

test('resize changes the projection and resets cadence and smoothing', () => {
  const viewport = { width: 800, height: 600 };
  const { readRect, calls } = fakeRectReader([
    ['hero', { left: 350, top: 250, width: 100, height: 100 }],
  ]);
  const bridge = createBridge({
    viewport,
    tier: 'low',
    readRect,
    settings: { overscan: 0, smoothing: 0.5 },
  });
  bridge.track('hero', frozenElement('hero'));
  assert.equal(bridge.sync()[0].cx, 0);
  assert.equal(calls.length, 1);
  const resized = bridge.resize({ width: 1000, height: 500 });
  assert.deepEqual(resized.viewport, { width: 1000, height: 500 });
  assert.equal(resized.planes[0].cx, 0);
  const planes = bridge.sync();
  assert.equal(calls.length, 2);
  assert.equal(planes[0].id, 'hero');
  close(planes[0].cx, -100);
  close(planes[0].cy, -50);
  assert.throws(() => bridge.resize(null), TypeError);
  assert.throws(() => bridge.resize({ width: 0, height: 500 }), TypeError);
  assert.throws(() => bridge.resize('x'), TypeError);
});

test('smoothing lerps planes toward the target and snaps after cull or resize', () => {
  const viewport = { width: 800, height: 600 };
  const { readRect, rects } = fakeRectReader([
    ['hero', { left: 350, top: 250, width: 100, height: 100 }],
  ]);
  const bridge = createBridge({
    viewport,
    readRect,
    settings: { overscan: 0, smoothing: 0.5 },
  });
  bridge.track('hero', frozenElement('hero'));
  assert.equal(bridge.sync()[0].cx, 0);
  rects.set('hero', { left: 450, top: 250, width: 100, height: 100 });
  const half = bridge.sync()[0];
  close(half.cx, 50);
  close(half.cy, 0);
  close(half.distance, 100);
  rects.set('hero', { left: 650, top: 250, width: 100, height: 100 });
  const threeQuarter = bridge.sync()[0];
  close(threeQuarter.cx, 175);
  close(threeQuarter.distance, 300);

  rects.set('hero', { left: 3000, top: 250, width: 100, height: 100 });
  assert.deepEqual(bridge.sync(), []);
  rects.set('hero', { left: 350, top: 250, width: 100, height: 100 });
  close(bridge.sync()[0].cx, 0);

  const hold = createBridge({
    viewport,
    readRect,
    settings: { overscan: 0, smoothing: 1 },
  });
  hold.track('hero', frozenElement('hero'));
  rects.set('hero', { left: 350, top: 250, width: 100, height: 100 });
  assert.equal(hold.sync()[0].cx, 0);
  rects.set('hero', { left: 450, top: 250, width: 100, height: 100 });
  close(hold.sync()[0].cx, 0);

  const immediate = createBridge({
    viewport,
    readRect,
    settings: { overscan: 0, smoothing: 0 },
  });
  immediate.track('hero', frozenElement('hero'));
  rects.set('hero', { left: 350, top: 250, width: 100, height: 100 });
  immediate.sync();
  rects.set('hero', { left: 450, top: 250, width: 100, height: 100 });
  close(immediate.sync()[0].cx, 100);
});

test('freeze holds planes for reduced motion and refresh reads on demand', () => {
  const viewport = { width: 800, height: 600 };
  const { readRect, calls, rects } = fakeRectReader([
    ['hero', { left: 350, top: 250, width: 100, height: 100 }],
  ]);
  const bridge = createBridge({ viewport, readRect, settings: { overscan: 0 } });
  bridge.track('hero', frozenElement('hero'));
  assert.equal(bridge.freeze().frozen, true);
  assert.equal(bridge.frozen, true);
  assert.deepEqual(bridge.sync(), []);
  assert.equal(calls.length, 0);
  assert.equal(bridge.refresh()[0].cx, 0);
  assert.equal(calls.length, 1);
  rects.set('hero', { left: 450, top: 250, width: 100, height: 100 });
  assert.equal(bridge.sync()[0].cx, 0);
  assert.equal(calls.length, 1);
  close(bridge.refresh()[0].cx, 100);
  assert.equal(calls.length, 2);
  assert.equal(bridge.freeze(false).frozen, false);
  rects.set('hero', { left: 550, top: 250, width: 100, height: 100 });
  close(bridge.sync()[0].cx, 200);

  const still = createBridge({ viewport, readRect, reducedMotion: true });
  assert.equal(still.frozen, true);
  assert.throws(() => bridge.freeze('yes'), TypeError);
  assert.throws(() => bridge.freeze(1), TypeError);
  assert.throws(() => bridge.freeze(null), TypeError);
});

test('setTier switches budgets, caps existing planes and reports fresh objects', () => {
  const viewport = { width: 800, height: 600 };
  const entries = [];
  for (let index = 0; index < 20; index += 1) entries.push([`e${index}`, rectAt(index * 10, 0)]);
  const { readRect } = fakeRectReader(entries);
  const bridge = createBridge({ viewport, readRect, settings: { overscan: 0 } });
  for (const [id] of entries) bridge.track(id, frozenElement(id));
  assert.equal(bridge.sync().length, 20);
  const low = bridge.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxPlanes: 12,
    syncCadence: 2,
    enabled: true,
  });
  assert.equal(bridge.tier, 'low');
  assert.equal(bridge.maxPlanes, 12);
  assert.equal(bridge.syncCadence, 2);
  assert.equal(bridge.snapshot().planes.length, 12);
  assert.equal(bridge.snapshot().capped, true);
  assert.equal(bridge.snapshot().visible, 20);
  low.maxPlanes = 999;
  assert.equal(bridge.maxPlanes, 12);
  assert.equal(bridge.sync().length, 12);
  assert.equal(bridge.setTier({ quality: 'medium' }).maxPlanes, 32);
  assert.equal(bridge.sync().length, 20);
  assert.equal(bridge.setTier('unknown').quality, 'high');
  assert.equal(bridge.snapshot().maxPlanes, 64);
});

test('untrack removes a plane, destroy clears state and closed methods throw', () => {
  const viewport = { width: 800, height: 600 };
  const { readRect, calls } = fakeRectReader([
    ['a', rectAt(0, 0)],
    ['b', rectAt(20, 0)],
  ]);
  const bridge = createBridge({ viewport, readRect, settings: { overscan: 0 } });
  bridge.track('a', frozenElement('a'));
  bridge.track('b', frozenElement('b'));
  assert.deepEqual(bridge.sync().map((plane) => plane.id), ['a', 'b']);
  const removed = bridge.untrack('a');
  assert.equal(removed.tracked, 1);
  assert.deepEqual(removed.planes.map((plane) => plane.id), ['b']);
  bridge.sync();
  assert.deepEqual(calls.slice(-1), ['b']);
  assert.equal(bridge.untrack('a').tracked, 1);

  const destroyed = bridge.destroy();
  assert.equal(destroyed.destroyed, true);
  assert.equal(destroyed.tracked, 0);
  assert.equal(destroyed.visible, 0);
  assert.equal(destroyed.capped, false);
  assert.deepEqual(destroyed.planes, []);
  assert.equal(bridge.destroyed, true);
  assert.deepEqual(bridge.snapshot(), destroyed);
  assert.equal(bridge.snapshot().syncs, destroyed.syncs);
  assert.equal(bridge.destroy().destroyed, true);
  assert.deepEqual(bridge.snapshot(), destroyed);
});

test('destroyed bridge methods throw TypeError after destroy', () => {
  const { readRect } = fakeRectReader([]);
  const bridge = createBridge({ viewport: { width: 800, height: 600 }, readRect });
  bridge.destroy();
  assert.throws(() => bridge.track('a', frozenElement('a')), TypeError);
  assert.throws(() => bridge.untrack('a'), TypeError);
  assert.throws(() => bridge.sync(), TypeError);
  assert.throws(() => bridge.refresh(), TypeError);
  assert.throws(() => bridge.resize({ width: 800, height: 600 }), TypeError);
  assert.throws(() => bridge.setTier('low'), TypeError);
  assert.throws(() => bridge.freeze(true), TypeError);
});

test('sync rejects invalid rects from readRect and keeps batch reads to one per element', () => {
  const viewport = { width: 800, height: 600 };
  const { readRect, calls } = fakeRectReader([
    ['bad', null],
    ['good', rectAt(0, 0)],
  ]);
  const bridge = createBridge({ viewport, readRect });
  bridge.track('bad', frozenElement('bad'));
  bridge.track('good', frozenElement('good'));
  assert.throws(() => bridge.sync(), TypeError);
  assert.deepEqual(calls, ['bad', 'good']);
  assert.equal(bridge.snapshot().reads, 2);

  const negative = fakeRectReader([
    ['neg', { left: 0, top: 0, width: -1, height: 10 }],
  ]);
  const bridgeNeg = createBridge({ viewport, readRect: negative.readRect });
  bridgeNeg.track('neg', frozenElement('neg'));
  assert.throws(() => bridgeNeg.sync(), TypeError);
});

test('the bridge module exports its helpers, imports no three and writes no DOM', () => {
  const source = readFileSync(new URL('../src/bridge/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.doesNotMatch(source, /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|Renderer|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /setAttribute|removeAttribute|innerHTML|textContent\s*=|appendChild|removeChild|createElement|\.style\b/);
  assert.match(source, /export function resolveBridgeTier/);
  assert.match(source, /export function bridgeSettings/);
  assert.match(source, /export function projectRect/);
  assert.match(source, /export function fitCameraDistance/);
  assert.match(source, /export function tokenUniforms/);
  assert.match(source, /export function createBridge/);
  assert.equal(defaultEntry.createBridge, undefined);
  assert.equal(defaultEntry.resolveBridgeTier, undefined);
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /bridge/);
});
