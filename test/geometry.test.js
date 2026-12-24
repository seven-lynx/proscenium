import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCurve,
  createDisplacedPlane,
  createRibbon,
  createTube,
  disposeGeometry,
} from '../src/geometry/index.js';

const LINE = [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]];

test('createCurve samples two or more points and rejects a missing path', () => {
  const curve = createCurve(LINE);
  assert.ok(curve.getPointAt(0).isVector3);
  assert.deepEqual(curve.getPointAt(0).toArray().map((n) => Math.round(n * 1e6) / 1e6), [0, 0, 0]);
  const closed = createCurve([{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 1, y: 1, z: 0 }], { closed: true });
  assert.equal(closed.closed, true);
  assert.throws(() => createCurve([[0, 0, 0]]), TypeError);
  assert.throws(() => createCurve('nope'), TypeError);
});

test('createTube builds a tube and caps radial and tubular segments by tier', () => {
  const high = createTube({ points: LINE, radius: 0.5, radialSegments: 12, tubularSegments: 20 });
  assert.ok(high.getAttribute('position').count > 0);
  assert.ok(high.index);
  const low = createTube({
    curve: createCurve(LINE),
    radialSegments: 32,
    tubularSegments: 400,
    tier: 'low',
  });
  // low caps: 8 radial * 48 tubular quads -> (48 + 1) * (8 + 1) vertices before seam merge
  const lowCount = low.getAttribute('position').count;
  const uncapped = createTube({ points: LINE, radialSegments: 32, tubularSegments: 400 });
  assert.ok(lowCount < uncapped.getAttribute('position').count, 'low tier caps segment detail');
  assert.throws(() => createTube({}), TypeError);
  assert.throws(() => createTube({ points: LINE, radius: 0 }), TypeError);
  assert.throws(() => createTube({ points: LINE, radialSegments: 0 }), TypeError);
});

test('createRibbon builds a two-vertex-wide strip with uv and normals', () => {
  const geometry = createRibbon({ points: LINE, width: 1, segments: 12 });
  assert.equal(geometry.getAttribute('position').count, 26);
  assert.equal(geometry.getAttribute('uv').count, 26);
  assert.ok(geometry.getAttribute('normal').count === 26);
  assert.equal(geometry.index.count, 12 * 6);
  const normal = geometry.getAttribute('normal');
  const length = Math.hypot(normal.getX(0), normal.getY(0), normal.getZ(0));
  assert.ok(Math.abs(length - 1) < 1e-3, 'ribbon normals are unit length');
  const low = createRibbon({ points: LINE, segments: 500, tier: 'low' });
  assert.equal(low.getAttribute('position').count, 2 * (96 + 1));
  assert.throws(() => createRibbon({}), TypeError);
  assert.throws(() => createRibbon({ points: LINE, width: 0 }), TypeError);
});

test('createDisplacedPlane displaces z, recomputes normals and caps segments by tier', () => {
  const flat = createDisplacedPlane({ width: 2, height: 2, widthSegments: 4, heightSegments: 4 });
  assert.equal(flat.getAttribute('position').count, 25);
  assert.ok(Math.abs(flat.getAttribute('normal').getZ(0) - 1) < 1e-3);
  const bumpy = createDisplacedPlane({
    widthSegments: 4,
    heightSegments: 4,
    displace: (x) => x,
  });
  const position = bumpy.getAttribute('position');
  let moved = false;
  for (let i = 0; i < position.count; i += 1) {
    if (Math.abs(position.getZ(i)) > 1e-6) moved = true;
  }
  assert.ok(moved, 'displace writes z offsets');
  const normal = bumpy.getAttribute('normal');
  const length = Math.hypot(normal.getX(0), normal.getY(0), normal.getZ(0));
  assert.ok(Math.abs(length - 1) < 1e-3, 'displaced normals are recomputed');
  const low = createDisplacedPlane({
    widthSegments: 200,
    heightSegments: 200,
    tier: 'low',
  });
  assert.equal(low.getAttribute('position').count, 49 * 49);
  assert.throws(() => createDisplacedPlane({ displace: 'nope' }), TypeError);
  assert.throws(() => createDisplacedPlane({ width: 0 }), TypeError);
});

test('disposeGeometry disposes once and rejects a non-geometry', () => {
  let calls = 0;
  const fake = { dispose() { calls += 1; } };
  assert.equal(disposeGeometry(fake), true);
  assert.equal(calls, 1);
  assert.throws(() => disposeGeometry({}), TypeError);
  assert.throws(() => disposeGeometry(null), TypeError);
});
