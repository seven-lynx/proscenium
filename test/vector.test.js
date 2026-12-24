import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  VECTOR_GLSL,
  VECTOR_GLSL_SHA256,
  createVectorRig,
  expandStroke,
  fillTriangles,
  flattenPath,
  resolveVectorTier,
  vectorSnippet,
  vectorStyle,
} from '../src/vector/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const closeArray = (actual, expected, tolerance = 1e-9) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((entry, index) => close(entry, expected[index], tolerance));
};
const triangleAreaSum = (result) => {
  let sum = 0;
  for (let index = 0; index < result.indices.length; index += 3) {
    const [a, b, c] = [result.indices[index], result.indices[index + 1], result.indices[index + 2]]
      .map((id) => [result.vertices[id * 2], result.vertices[id * 2 + 1]]);
    sum += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  }
  return sum;
};

const QUAD = [[0, 0], [1, 2], [2, 0]];
const CUBIC = [[0, 0], [1, 3], [3, 3], [4, 0]];
const SQUARE = [[0, 0], [2, 0], [2, 2], [0, 2]];
const RING = [[0, 0], [10, 0], [10, 10], [0, 10]];

test('resolveVectorTier maps tiers to stable tolerance, point and segment budgets', () => {
  assert.deepEqual(resolveVectorTier(), {
    quality: 'high',
    tolerance: 0.25,
    maxPoints: 512,
    strokeSegments: 16,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveVectorTier('medium'), {
    quality: 'medium',
    tolerance: 0.5,
    maxPoints: 256,
    strokeSegments: 12,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveVectorTier('low'), {
    quality: 'low',
    tolerance: 1,
    maxPoints: 128,
    strokeSegments: 8,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(resolveVectorTier({ tier: 'medium' }).maxPoints, 256);
  assert.equal(resolveVectorTier({ quality: 'low' }).strokeSegments, 8);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveVectorTier(tier).quality, 'low');
  }
  assert.equal(resolveVectorTier('unknown').quality, 'high');
  assert.notEqual(resolveVectorTier('high'), resolveVectorTier('high'));
});

test('vectorStyle validates and clamps the style descriptor', () => {
  assert.deepEqual(vectorStyle(), {
    fill: true,
    stroke: true,
    fillColor: [1, 1, 1],
    strokeColor: [1, 1, 1],
    fillOpacity: 1,
    strokeOpacity: 1,
    strokeWidth: 1,
    miterLimit: 4,
    tolerance: 0.25,
    closed: true,
    fillRule: 'nonzero',
    lineJoin: 'miter',
  });
  assert.equal(vectorStyle({ tier: 'medium' }).tolerance, 0.5);
  assert.equal(vectorStyle({ tier: 'low' }).tolerance, 1);
  assert.deepEqual(vectorStyle({
    tier: 'medium',
    fill: false,
    stroke: false,
    fillColor: [2, -1, 0.5],
    strokeColor: [0.2, 0.3, 0.4],
    fillOpacity: 2,
    strokeOpacity: -1,
    strokeWidth: 3,
    miterLimit: 99,
    tolerance: 99,
    closed: false,
    fillRule: 'evenodd',
    lineJoin: 'bevel',
  }), {
    fill: false,
    stroke: false,
    fillColor: [1, 0, 0.5],
    strokeColor: [0.2, 0.3, 0.4],
    fillOpacity: 1,
    strokeOpacity: 0,
    strokeWidth: 3,
    miterLimit: 16,
    tolerance: 16,
    closed: false,
    fillRule: 'evenodd',
    lineJoin: 'bevel',
  });
  assert.deepEqual(vectorStyle({
    miterLimit: -5,
    tolerance: -1,
    strokeWidth: 0.5,
  }).miterLimit, 1);
  assert.equal(vectorStyle({ tolerance: -1 }).tolerance, 0.01);
  assert.equal(vectorStyle({ miterLimit: 0 }).miterLimit, 1);
  assert.equal(vectorStyle({ tolerance: 0 }).tolerance, 0.01);
  assert.equal(vectorStyle({ lineJoin: 'round' }).lineJoin, 'round');

  assert.throws(() => vectorStyle(null), TypeError);
  assert.throws(() => vectorStyle([]), TypeError);
  assert.throws(() => vectorStyle({ fill: 'yes' }), TypeError);
  assert.throws(() => vectorStyle({ stroke: 1 }), TypeError);
  assert.throws(() => vectorStyle({ fillColor: 'red' }), TypeError);
  assert.throws(() => vectorStyle({ fillColor: [1, 1] }), TypeError);
  assert.throws(() => vectorStyle({ fillColor: [1, '0', 1] }), TypeError);
  assert.throws(() => vectorStyle({ strokeColor: Number.NaN }), TypeError);
  assert.throws(() => vectorStyle({ fillOpacity: '1' }), TypeError);
  assert.throws(() => vectorStyle({ fillOpacity: Number.NaN }), TypeError);
  assert.throws(() => vectorStyle({ strokeOpacity: '1' }), TypeError);
  assert.throws(() => vectorStyle({ strokeWidth: 0 }), TypeError);
  assert.throws(() => vectorStyle({ strokeWidth: -1 }), TypeError);
  assert.throws(() => vectorStyle({ strokeWidth: '1' }), TypeError);
  assert.throws(() => vectorStyle({ miterLimit: '4' }), TypeError);
  assert.throws(() => vectorStyle({ miterLimit: Number.NaN }), TypeError);
  assert.throws(() => vectorStyle({ tolerance: '0.5' }), TypeError);
  assert.throws(() => vectorStyle({ tolerance: Number.NaN }), TypeError);
  assert.throws(() => vectorStyle({ closed: 'yes' }), TypeError);
  assert.throws(() => vectorStyle({ fillRule: 'winding' }), TypeError);
  assert.throws(() => vectorStyle({ lineJoin: 'square' }), TypeError);
});

test('flattenPath adapts points to tolerance and caps the point budget', () => {
  assert.deepEqual(flattenPath([[0, 0], [1, 0], [2, 0], [3, 0]]), [[0, 0], [3, 0]]);
  assert.deepEqual(flattenPath(QUAD, { tolerance: 16 }), [[0, 0], [2, 0]]);
  assert.deepEqual(flattenPath(QUAD, { tier: 'medium', tolerance: 16 }), [[0, 0], [2, 0]]);

  const coarse = flattenPath(QUAD, { tolerance: 0.5 });
  const medium = flattenPath(QUAD, { tolerance: 0.1 });
  const fine = flattenPath(QUAD, { tolerance: 0.01 });
  assert.ok(coarse.length > 2);
  assert.ok(medium.length > coarse.length);
  assert.ok(fine.length > medium.length);
  assert.deepEqual(coarse, flattenPath(QUAD, { tolerance: 0.5 }));
  assert.deepEqual(coarse[0], [0, 0]);
  assert.deepEqual(coarse[coarse.length - 1], [2, 0]);
  for (const point of fine) {
    assert.equal(point.length, 2);
    for (const entry of point) assert.ok(Number.isFinite(entry));
  }
  const midpoint = fine.reduce((best, point) => (
    Math.hypot(point[0] - 1, point[1] - 1) < Math.hypot(best[0] - 1, best[1] - 1) ? point : best
  ));
  assert.ok(Math.abs(midpoint[1] - 1) <= 0.25, 'the flattened curve follows the quadratic midpoint');

  const capped = flattenPath(QUAD, { tolerance: 0.001, maxPoints: 5 });
  assert.equal(capped.length, 5);
  assert.deepEqual(capped[0], [0, 0]);
  assert.deepEqual(capped[capped.length - 1], [2, 0]);
  assert.deepEqual(flattenPath(QUAD, { tier: 'low' }), flattenPath(QUAD, { tolerance: 1, maxPoints: 128 }));

  const cubic = flattenPath(CUBIC);
  assert.ok(cubic.length > 2);
  assert.ok(cubic.length <= 512);
  assert.deepEqual(cubic[0], [0, 0]);
  assert.deepEqual(cubic[cubic.length - 1], [4, 0]);
  assert.ok(flattenPath(CUBIC, { tolerance: 0.0001, tier: 'low' }).length <= 128);
  assert.equal(flattenPath(CUBIC, { tolerance: 16 }).length, 2);

  assert.throws(() => flattenPath(null), TypeError);
  assert.throws(() => flattenPath([]), TypeError);
  assert.throws(() => flattenPath([[0, 0], [1, 1]]), TypeError);
  assert.throws(() => flattenPath([[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]]), TypeError);
  assert.throws(() => flattenPath([[0, 0], [1, '1'], [2, 0]]), TypeError);
  assert.throws(() => flattenPath([[0, 0], 'point', [2, 0]]), TypeError);
  assert.throws(() => flattenPath(QUAD, null), TypeError);
  assert.throws(() => flattenPath(QUAD, []), TypeError);
  assert.throws(() => flattenPath(QUAD, { tolerance: '0.5' }), TypeError);
  assert.throws(() => flattenPath(QUAD, { tolerance: 0 }), TypeError);
  assert.throws(() => flattenPath(QUAD, { tolerance: Number.NaN }), TypeError);
  assert.throws(() => flattenPath(QUAD, { maxPoints: 1 }), TypeError);
  assert.throws(() => flattenPath(QUAD, { maxPoints: 2.5 }), TypeError);
  assert.throws(() => flattenPath(QUAD, { maxPoints: '4' }), TypeError);
});

test('fillTriangles ear-clips simple polygons deterministically', () => {
  const square = fillTriangles(SQUARE);
  assert.deepEqual(square.vertices, [0, 0, 2, 0, 2, 2, 0, 2]);
  assert.equal(square.vertexCount, 4);
  assert.equal(square.triangleCount, 2);
  assert.equal(square.indexCount, 6);
  assert.equal(square.indices.length, 6);
  assert.equal(square.area, 4);
  close(triangleAreaSum(square), 4);
  for (const id of square.indices) {
    assert.ok(Number.isInteger(id) && id >= 0 && id < square.vertexCount);
  }
  assert.deepEqual(fillTriangles(SQUARE), square);
  const copied = fillTriangles(SQUARE);
  copied.vertices[0] = 9;
  copied.indices[0] = 9;
  assert.deepEqual(fillTriangles(SQUARE), square);

  const closed = fillTriangles([[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]);
  assert.equal(closed.vertexCount, 4);
  assert.equal(closed.triangleCount, 2);
  assert.equal(closed.area, 4);
  const repeated = fillTriangles([[0, 0], [0, 0], [2, 0], [2, 2], [0, 2]]);
  assert.equal(repeated.vertexCount, 4);
  assert.equal(repeated.area, 4);

  const clockwise = fillTriangles([[0, 0], [0, 2], [2, 2], [2, 0]]);
  assert.deepEqual(clockwise.vertices, [2, 0, 2, 2, 0, 2, 0, 0]);
  assert.equal(clockwise.triangleCount, 2);
  assert.equal(clockwise.area, 4);
  close(triangleAreaSum(clockwise), 4);

  const concave = fillTriangles([[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]);
  assert.equal(concave.vertexCount, 6);
  assert.equal(concave.triangleCount, 4);
  assert.equal(concave.indexCount, 12);
  assert.equal(concave.area, 3);
  close(triangleAreaSum(concave), 3);

  const triangle = fillTriangles([[0, 0], [3, 0], [0, 4]]);
  assert.equal(triangle.vertexCount, 3);
  assert.equal(triangle.triangleCount, 1);
  assert.equal(triangle.indexCount, 3);
  assert.equal(triangle.area, 6);
  close(triangleAreaSum(triangle), 6);

  assert.throws(() => fillTriangles(), TypeError);
  assert.throws(() => fillTriangles(null), TypeError);
  assert.throws(() => fillTriangles([]), TypeError);
  assert.throws(() => fillTriangles([[0, 0], [1, 1]]), TypeError);
  assert.throws(() => fillTriangles([[0, 0], [1, 0], [2, 0]]), TypeError);
  assert.throws(() => fillTriangles([[0, 0], [1, 1], [1, 0], [0, 1]]), TypeError);
  assert.throws(() => fillTriangles([[0, 0], [1, '0'], [2, 1]]), TypeError);
  assert.throws(() => fillTriangles(['a', [1, 0], [0, 1]]), TypeError);
});

test('expandStroke expands miter-limited stroke outlines', () => {
  const open = expandStroke([[0, 0], [10, 0]], { closed: false, strokeWidth: 2 });
  assert.deepEqual(open.vertices, [0, 1, 0, -1, 10, 1, 10, -1]);
  assert.deepEqual(open.indices, [0, 1, 2, 1, 3, 2]);
  assert.equal(open.vertexCount, 4);
  assert.equal(open.indexCount, 6);
  assert.equal(open.segmentCount, 1);
  assert.equal(open.strokeWidth, 2);
  assert.equal(open.miterLimit, 4);
  assert.equal(open.lineJoin, 'miter');
  assert.equal(open.closed, false);

  const square = expandStroke(RING, { strokeWidth: 2 });
  assert.equal(square.vertexCount, 8);
  assert.equal(square.indexCount, 24);
  assert.equal(square.segmentCount, 4);
  assert.equal(square.vertices.length, 16);
  closeArray(square.vertices.slice(0, 2), [1, 1]);
  closeArray(square.vertices.slice(2, 4), [-1, -1]);
  for (const id of square.indices) {
    assert.ok(Number.isInteger(id) && id >= 0 && id < square.vertexCount);
  }
  assert.deepEqual(expandStroke(RING, { strokeWidth: 2 }), square);

  const sharp = [[0, 0], [10, 0], [0, 0.5]];
  const offsetAt = (result) => [result.vertices[4] - 10, result.vertices[5]];
  for (const limit of [2, 4, 16]) {
    const result = expandStroke(sharp, { closed: false, strokeWidth: 2, miterLimit: limit });
    const offset = offsetAt(result);
    const length = Math.hypot(offset[0], offset[1]);
    assert.ok(length <= limit + 1e-9, `miter offset ${length} stays within ${limit}`);
    assert.ok(length > 1, 'the miter join exceeds the half width');
  }
  const flat = expandStroke(sharp, { closed: false, strokeWidth: 2, miterLimit: 1 });
  close(Math.hypot(...offsetAt(flat)), 1);
  const capped = Math.hypot(...offsetAt(expandStroke(sharp, { closed: false, strokeWidth: 2, miterLimit: 2 })));
  const wide = Math.hypot(...offsetAt(expandStroke(sharp, { closed: false, strokeWidth: 2, miterLimit: 16 })));
  assert.ok(wide > capped);

  const bevel = expandStroke(sharp, { closed: false, strokeWidth: 2, lineJoin: 'bevel' });
  const round = expandStroke(sharp, { closed: false, strokeWidth: 2, lineJoin: 'round' });
  const miter = expandStroke(sharp, { closed: false, strokeWidth: 2, lineJoin: 'miter' });
  closeArray(offsetAt(bevel), [-0.04993761694389223, -0.9987523388778445], 1e-9);
  close(Math.hypot(...offsetAt(bevel)), 1);
  deepEqualRound(round, bevel);
  closeArray(offsetAt(round), offsetAt(bevel));
  assert.notDeepEqual(offsetAt(miter), offsetAt(bevel));
  assert.equal(bevel.lineJoin, 'bevel');
  assert.equal(round.lineJoin, 'round');

  assert.throws(() => expandStroke(), TypeError);
  assert.throws(() => expandStroke(null), TypeError);
  assert.throws(() => expandStroke([[0, 0]]), TypeError);
  assert.throws(() => expandStroke([[0, 0], [0, 0]]), TypeError);
  assert.throws(() => expandStroke([[0, 0], [1, 0], [1, 0]]), TypeError);
  assert.throws(() => expandStroke([[0, 0], ['1', 0]]), TypeError);
  assert.throws(() => expandStroke(RING, null), TypeError);
  assert.throws(() => expandStroke(RING, []), TypeError);
  assert.throws(() => expandStroke(RING, { strokeWidth: 0 }), TypeError);
  assert.throws(() => expandStroke(RING, { strokeWidth: '2' }), TypeError);
  assert.throws(() => expandStroke(RING, { miterLimit: '4' }), TypeError);
  assert.throws(() => expandStroke(RING, { closed: 'yes' }), TypeError);
  assert.throws(() => expandStroke(RING, { lineJoin: 'square' }), TypeError);
});

function deepEqualRound(actual, expected) {
  assert.equal(actual.vertexCount, expected.vertexCount);
  assert.deepEqual(actual.indices, expected.indices);
  for (let index = 0; index < actual.vertices.length; index += 1) {
    close(actual.vertices[index], expected.vertices[index], 1e-9);
  }
}

test('createVectorRig eases progress toward a target and caps large deltas', () => {
  const rig = createVectorRig();
  assert.equal(rig.progress, 0);
  assert.equal(rig.target, 0);
  assert.equal(rig.staticProgress, 0);
  assert.equal(rig.speed, 4);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.tolerance, 0.25);
  assert.equal(rig.maxPoints, 512);
  assert.equal(rig.strokeSegments, 16);
  assert.equal(rig.resolutionScale, 1);
  assert.equal(rig.enabled, true);

  const eased = createVectorRig({ progress: 0.2, staticProgress: 0.1, speed: 4 });
  assert.equal(eased.setTarget(1), 1);
  const first = eased.update(1 / 60);
  assert.ok(first > 0.2 && first < 1);
  const second = eased.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(eased.progress, second);
  assert.equal(eased.update(0), second);

  const capped = createVectorRig({ progress: 0.2, speed: 4 });
  capped.setTarget(1);
  const big = capped.update(10);
  const small = createVectorRig({ progress: 0.2, speed: 4 });
  small.setTarget(1);
  close(big, small.update(0.05));
  assert.equal(createVectorRig({ progress: 2 }).progress, 1);
  assert.equal(createVectorRig({ progress: 0.25 }).setTarget(2), 1);

  const style = eased.style();
  assert.deepEqual(style, vectorStyle({ tier: 'high' }));
  assert.equal(eased.style({ strokeWidth: 4, lineJoin: 'round' }).strokeWidth, 4);
  assert.equal(eased.style({ strokeWidth: 4, lineJoin: 'round' }).lineJoin, 'round');
  style.fillColor[0] = 0;
  assert.equal(eased.style().fillColor[0], 1);

  const set = eased.setStyle({
    fill: false,
    fillColor: [0.1, 0.2, 0.3],
    strokeWidth: 2,
    closed: false,
  });
  assert.equal(set.fill, false);
  assert.equal(set.stroke, true);
  assert.deepEqual(set.fillColor, [0.1, 0.2, 0.3]);
  assert.equal(set.strokeWidth, 2);
  assert.equal(set.closed, false);
  assert.equal(eased.style().strokeWidth, 2);

  closeArray(eased.flatten(QUAD)[0], [0, 0]);
  assert.deepEqual(
    eased.flatten(QUAD),
    flattenPath(QUAD, { tier: 'high', tolerance: eased.tolerance, maxPoints: eased.maxPoints }),
  );
  assert.equal(eased.flatten(QUAD, { maxPoints: 4 }).length, 4);
  assert.deepEqual(eased.fill(SQUARE), fillTriangles(SQUARE));
  assert.deepEqual(eased.stroke(RING), expandStroke(RING, eased.style()));
  assert.deepEqual(
    eased.stroke(RING, { lineJoin: 'bevel', strokeWidth: 3 }),
    expandStroke(RING, eased.style({ lineJoin: 'bevel', strokeWidth: 3 })),
  );

  const snippet = eased.snippet();
  assert.equal(snippet.name, 'vector');
  assert.equal(snippet.progress, eased.progress);
  assert.equal(snippet.tolerance, eased.tolerance);
  assert.equal(snippet.uniforms.uProgress.value, eased.progress);
  const overridden = eased.snippet({ progress: 0.5, strokeWidth: 9 });
  assert.equal(overridden.progress, 0.5);
  assert.equal(overridden.strokeWidth, 9);
  assert.equal(overridden.uniforms.uProgress.value, 0.5);
  assert.equal(overridden.uniforms.uStrokeWidth.value, 9);

  assert.throws(() => createVectorRig(null), TypeError);
  assert.throws(() => createVectorRig([]), TypeError);
  assert.throws(() => createVectorRig({ progress: -1 }), TypeError);
  assert.throws(() => createVectorRig({ progress: '0.5' }), TypeError);
  assert.throws(() => createVectorRig({ staticProgress: -1 }), TypeError);
  assert.throws(() => createVectorRig({ staticProgress: '0.5' }), TypeError);
  assert.throws(() => createVectorRig({ speed: 0 }), TypeError);
  assert.throws(() => createVectorRig({ speed: -1 }), TypeError);
  assert.throws(() => createVectorRig({ speed: '4' }), TypeError);
  assert.throws(() => createVectorRig({ fill: 'yes' }), TypeError);
  assert.throws(() => createVectorRig({ fillColor: 'red' }), TypeError);
  assert.throws(() => createVectorRig({ fillColor: [1, 2] }), TypeError);
  assert.throws(() => createVectorRig({ strokeWidth: 0 }), TypeError);
  assert.throws(() => createVectorRig({ tolerance: '0.5' }), TypeError);
  assert.throws(() => createVectorRig({ closed: 'yes' }), TypeError);
  assert.throws(() => createVectorRig({ fillRule: 'winding' }), TypeError);
  assert.throws(() => createVectorRig({ lineJoin: 'square' }), TypeError);
  assert.throws(() => eased.setTarget(-1), TypeError);
  assert.throws(() => eased.setTarget('1'), TypeError);
  assert.throws(() => eased.setStyle(null), TypeError);
  assert.throws(() => eased.setStyle({ strokeWidth: 0 }), TypeError);
  assert.throws(() => eased.setStyle({ fillRule: 'winding' }), TypeError);
  assert.throws(() => eased.update(-1), TypeError);
  assert.throws(() => eased.update(Number.NaN), TypeError);
  assert.throws(() => eased.update(0, 1, []), TypeError);
  assert.throws(() => eased.update(0, 1, { style: null }), TypeError);
  assert.throws(() => eased.update(0, 1, { style: { strokeWidth: 0 } }), TypeError);
  assert.throws(() => eased.flatten('curve'), TypeError);
  assert.throws(() => eased.flatten(QUAD, null), TypeError);
  assert.throws(() => eased.flatten(QUAD, { maxPoints: 1 }), TypeError);
  assert.throws(() => eased.fill(null), TypeError);
  assert.throws(() => eased.stroke(null), TypeError);
  assert.throws(() => eased.stroke(RING, null), TypeError);
  assert.throws(() => eased.snippet(null), TypeError);
});

test('createVectorRig holds static progress under reduced motion and switches tiers', () => {
  const rig = createVectorRig({
    progress: 0.8,
    staticProgress: 0.25,
    fillColor: [0.2, 0.3, 0.4],
    strokeWidth: 2,
  });
  rig.setTarget(1);
  assert.equal(rig.update(1 / 60, null, { reducedMotion: true }), 0.25);
  assert.equal(rig.progress, 0.25);
  assert.equal(rig.update(1 / 60, 1, { reducedMotion: true }), 0.25);
  const normal = rig.update(1 / 60);
  assert.ok(normal > 0.25);

  const budgets = rig.setTier('low');
  assert.deepEqual(budgets, resolveVectorTier('low'));
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxPoints, 128);
  assert.equal(rig.strokeSegments, 8);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.tolerance, 1);
  assert.deepEqual(rig.snippet().defines, { VECTOR_MAX_POINTS: 128, VECTOR_STROKE_SEGMENTS: 8 });

  rig.update(0, null, { tier: 'medium' });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxPoints, 256);
  assert.equal(rig.strokeSegments, 12);
  assert.equal(rig.resolutionScale, 0.75);

  rig.update(0, null, { style: { strokeWidth: 5, fillRule: 'evenodd' } });
  assert.equal(rig.style().strokeWidth, 5);
  assert.equal(rig.style().fillRule, 'evenodd');

  const tiered = createVectorRig();
  tiered.setTier('medium');
  assert.equal(tiered.tolerance, 0.5);
  assert.equal(tiered.style().tolerance, 0.5);
  tiered.setTier('low');
  assert.equal(tiered.tolerance, 1);
  assert.equal(tiered.snippet().tolerance, 1);
  tiered.update(0, null, { tier: 'high' });
  assert.equal(tiered.tolerance, 0.25);
});

test('vectorSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(VECTOR_GLSL_SHA256, hashOf(VECTOR_GLSL));
  assert.match(VECTOR_GLSL, /MIT License/);
  const snippet = vectorSnippet();
  assert.equal(snippet.name, 'vector');
  assert.equal(snippet.fragment, VECTOR_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, VECTOR_GLSL_SHA256);
  assert.deepEqual(snippet.defines, { VECTOR_MAX_POINTS: 512, VECTOR_STROKE_SEGMENTS: 16 });
  assert.equal(snippet.maxPoints, 512);
  assert.equal(snippet.strokeSegments, 16);
  assert.equal(snippet.resolutionScale, 1);
  assert.equal(snippet.fill, true);
  assert.equal(snippet.stroke, true);
  assert.deepEqual(snippet.fillColor, [1, 1, 1]);
  assert.deepEqual(snippet.strokeColor, [1, 1, 1]);
  assert.equal(snippet.fillOpacity, 1);
  assert.equal(snippet.strokeOpacity, 1);
  assert.equal(snippet.strokeWidth, 1);
  assert.equal(snippet.miterLimit, 4);
  assert.equal(snippet.tolerance, 0.25);
  assert.equal(snippet.closed, true);
  assert.equal(snippet.fillRule, 'nonzero');
  assert.equal(snippet.lineJoin, 'miter');
  assert.equal(snippet.progress, 1);
  assert.deepEqual(snippet.uniforms.uFillColor.value, [1, 1, 1]);
  assert.deepEqual(snippet.uniforms.uStrokeColor.value, [1, 1, 1]);
  assert.equal(snippet.uniforms.uFillOpacity.value, 1);
  assert.equal(snippet.uniforms.uStrokeOpacity.value, 1);
  assert.equal(snippet.uniforms.uStrokeWidth.value, 1);
  assert.equal(snippet.uniforms.uMiterLimit.value, 4);
  assert.equal(snippet.uniforms.uTolerance.value, 0.25);
  assert.equal(snippet.uniforms.uProgress.value, 1);

  assert.match(snippet.fragment, /uniform vec3 uFillColor;/);
  assert.match(snippet.fragment, /uniform vec3 uStrokeColor;/);
  assert.match(snippet.fragment, /uniform float uFillOpacity;/);
  assert.match(snippet.fragment, /uniform float uStrokeOpacity;/);
  assert.match(snippet.fragment, /uniform float uStrokeWidth;/);
  assert.match(snippet.fragment, /uniform float uMiterLimit;/);
  assert.match(snippet.fragment, /uniform float uTolerance;/);
  assert.match(snippet.fragment, /uniform float uProgress;/);
  assert.match(snippet.fragment, /varying vec2 vLocal;/);
  assert.match(snippet.fragment, /varying float vEdge;/);
  assert.match(snippet.fragment, /float fillEdge = step\(0\.0, vEdge\) \* step\(max\(uTolerance, 0\.0001\), abs\(vEdge\)\);/);
  assert.match(snippet.fragment, /float reveal = step\(clamp\(vLocal\.x, 0\.0, 1\.0\), clamp\(uProgress, 0\.0, 1\.0\)\);/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(color, clamp\(alpha, 0\.0, 1\.0\)\);/);

  const low = vectorSnippet({
    tier: 'low',
    fill: false,
    stroke: false,
    fillColor: [2, -2, 0.5],
    strokeColor: [0.1, 0.2, 0.3],
    fillOpacity: 2,
    strokeOpacity: -1,
    strokeWidth: 3,
    miterLimit: 99,
    tolerance: 99,
    closed: false,
    fillRule: 'evenodd',
    lineJoin: 'bevel',
    progress: 2,
  });
  assert.deepEqual(low.defines, { VECTOR_MAX_POINTS: 128, VECTOR_STROKE_SEGMENTS: 8 });
  assert.equal(low.maxPoints, 128);
  assert.equal(low.strokeSegments, 8);
  assert.equal(low.resolutionScale, 0.5);
  assert.equal(low.fill, false);
  assert.equal(low.stroke, false);
  assert.deepEqual(low.fillColor, [1, 0, 0.5]);
  assert.deepEqual(low.strokeColor, [0.1, 0.2, 0.3]);
  assert.equal(low.fillOpacity, 1);
  assert.equal(low.strokeOpacity, 0);
  assert.equal(low.strokeWidth, 3);
  assert.equal(low.miterLimit, 16);
  assert.equal(low.tolerance, 16);
  assert.equal(low.closed, false);
  assert.equal(low.fillRule, 'evenodd');
  assert.equal(low.lineJoin, 'bevel');
  assert.equal(low.progress, 1);
  assert.deepEqual(low.uniforms.uFillColor.value, [1, 0, 0.5]);
  assert.deepEqual(low.uniforms.uStrokeColor.value, [0.1, 0.2, 0.3]);
  assert.equal(low.uniforms.uFillOpacity.value, 1);
  assert.equal(low.uniforms.uStrokeOpacity.value, 0);
  assert.equal(low.uniforms.uStrokeWidth.value, 3);
  assert.equal(low.uniforms.uMiterLimit.value, 16);
  assert.equal(low.uniforms.uTolerance.value, 16);
  assert.equal(low.uniforms.uProgress.value, 1);

  const medium = vectorSnippet({ tier: 'medium', tolerance: 0.25 });
  assert.deepEqual(medium.defines, { VECTOR_MAX_POINTS: 256, VECTOR_STROKE_SEGMENTS: 12 });
  assert.equal(medium.tolerance, 0.25);
  assert.equal(vectorSnippet({ tier: 'medium' }).tolerance, 0.5);

  const uniformRef = snippet.uniforms.uStrokeWidth;
  snippet.update(0.016, {
    fillColor: [2, -1, 0.5],
    strokeColor: [0.2, 0.3, 0.4],
    fillOpacity: 2,
    strokeOpacity: -1,
    strokeWidth: 2.5,
    miterLimit: 99,
    tolerance: -1,
    progress: 2,
  });
  assert.equal(snippet.uniforms.uStrokeWidth, uniformRef);
  assert.deepEqual(snippet.uniforms.uFillColor.value, [1, 0, 0.5]);
  assert.deepEqual(snippet.uniforms.uStrokeColor.value, [0.2, 0.3, 0.4]);
  assert.equal(snippet.uniforms.uFillOpacity.value, 1);
  assert.equal(snippet.uniforms.uStrokeOpacity.value, 0);
  assert.equal(snippet.uniforms.uStrokeWidth.value, 2.5);
  assert.equal(snippet.uniforms.uMiterLimit.value, 16);
  assert.equal(snippet.uniforms.uTolerance.value, 0.01);
  assert.equal(snippet.uniforms.uProgress.value, 1);
  assert.equal(snippet.update(0, null), undefined);

  assert.throws(() => vectorSnippet(null), TypeError);
  assert.throws(() => vectorSnippet([]), TypeError);
  assert.throws(() => vectorSnippet({ fill: 'yes' }), TypeError);
  assert.throws(() => vectorSnippet({ stroke: 'yes' }), TypeError);
  assert.throws(() => vectorSnippet({ fillColor: 'red' }), TypeError);
  assert.throws(() => vectorSnippet({ fillColor: [1, 2] }), TypeError);
  assert.throws(() => vectorSnippet({ strokeColor: 'red' }), TypeError);
  assert.throws(() => vectorSnippet({ fillOpacity: '1' }), TypeError);
  assert.throws(() => vectorSnippet({ strokeOpacity: '1' }), TypeError);
  assert.throws(() => vectorSnippet({ strokeWidth: 0 }), TypeError);
  assert.throws(() => vectorSnippet({ strokeWidth: '2' }), TypeError);
  assert.throws(() => vectorSnippet({ miterLimit: '4' }), TypeError);
  assert.throws(() => vectorSnippet({ tolerance: '0.5' }), TypeError);
  assert.throws(() => vectorSnippet({ closed: 'yes' }), TypeError);
  assert.throws(() => vectorSnippet({ fillRule: 'winding' }), TypeError);
  assert.throws(() => vectorSnippet({ lineJoin: 'square' }), TypeError);
  assert.throws(() => vectorSnippet({ progress: -1 }), TypeError);
  assert.throws(() => vectorSnippet({ progress: '0.5' }), TypeError);
  assert.throws(() => snippet.update(-1, { progress: 0.5 }), TypeError);
  assert.throws(() => snippet.update(Number.NaN, { progress: 0.5 }), TypeError);
  assert.throws(() => snippet.update(0, []), TypeError);
  assert.throws(() => snippet.update(0, { fillColor: 'red' }), TypeError);
  assert.throws(() => snippet.update(0, { fillColor: [1, 2] }), TypeError);
  assert.throws(() => snippet.update(0, { fillColor: [1, '0', 1] }), TypeError);
  assert.throws(() => snippet.update(0, { strokeColor: 'red' }), TypeError);
  assert.throws(() => snippet.update(0, { fillOpacity: '1' }), TypeError);
  assert.throws(() => snippet.update(0, { strokeOpacity: Number.NaN }), TypeError);
  assert.throws(() => snippet.update(0, { strokeWidth: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { strokeWidth: '2' }), TypeError);
  assert.throws(() => snippet.update(0, { miterLimit: '4' }), TypeError);
  assert.throws(() => snippet.update(0, { miterLimit: Number.NaN }), TypeError);
  assert.throws(() => snippet.update(0, { tolerance: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { tolerance: Number.NaN }), TypeError);
  assert.throws(() => snippet.update(0, { progress: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { progress: -1 }), TypeError);
});

test('the vector module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/vector/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
