import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  LINES_GLSL,
  LINES_GLSL_SHA256,
  createLineRig,
  dashIntervals,
  expandPolyline,
  lineStyle,
  linesSnippet,
  resolveLinesTier,
} from '../src/lines/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveLinesTier maps tiers to stable segment, width, miter and resolution budgets', () => {
  assert.deepEqual(resolveLinesTier(), {
    quality: 'high',
    maxSegments: 4096,
    width: 4,
    miterLimit: 4,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveLinesTier('medium'), {
    quality: 'medium',
    maxSegments: 2048,
    width: 3,
    miterLimit: 3,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveLinesTier('low'), {
    quality: 'low',
    maxSegments: 1024,
    width: 2,
    miterLimit: 2,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(resolveLinesTier({ tier: 'medium' }).maxSegments, 2048);
  assert.equal(resolveLinesTier({ quality: 'low' }).miterLimit, 2);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveLinesTier(tier).quality, 'low');
  }
  assert.equal(resolveLinesTier('unknown').quality, 'high');
  assert.notEqual(resolveLinesTier('high'), resolveLinesTier('high'));
});

test('lineStyle validates and clamps the line style descriptor', () => {
  assert.deepEqual(lineStyle(), {
    color: [1, 1, 1],
    width: 4,
    opacity: 1,
    dash: 0,
    gap: 0,
    offset: 0,
    closed: false,
  });
  assert.equal(lineStyle({ tier: 'low' }).width, 2);
  assert.deepEqual(lineStyle({
    color: [2, -1, 0.5],
    width: 10,
    opacity: 2,
    dash: 3,
    gap: 1,
    offset: 2,
    closed: true,
  }), {
    color: [1, 0, 0.5],
    width: 10,
    opacity: 1,
    dash: 3,
    gap: 1,
    offset: 2,
    closed: true,
  });
  const dashed = lineStyle({ dash: 2 });
  assert.equal(dashed.dash, 2);
  assert.equal(dashed.gap, 2);

  assert.throws(() => lineStyle(null), TypeError);
  assert.throws(() => lineStyle([]), TypeError);
  assert.throws(() => lineStyle({ color: [1, 0] }), TypeError);
  assert.throws(() => lineStyle({ color: [1, 0, '1'] }), TypeError);
  assert.throws(() => lineStyle({ color: [1, 0, Number.NaN] }), TypeError);
  assert.throws(() => lineStyle({ width: 0 }), TypeError);
  assert.throws(() => lineStyle({ width: -1 }), TypeError);
  assert.throws(() => lineStyle({ width: '4' }), TypeError);
  assert.throws(() => lineStyle({ opacity: -0.1 }), TypeError);
  assert.throws(() => lineStyle({ opacity: '1' }), TypeError);
  assert.throws(() => lineStyle({ opacity: Number.NaN }), TypeError);
  assert.throws(() => lineStyle({ dash: -1 }), TypeError);
  assert.throws(() => lineStyle({ dash: '2' }), TypeError);
  assert.throws(() => lineStyle({ gap: -1 }), TypeError);
  assert.throws(() => lineStyle({ gap: '1' }), TypeError);
  assert.throws(() => lineStyle({ offset: -1 }), TypeError);
  assert.throws(() => lineStyle({ offset: '1' }), TypeError);
  assert.throws(() => lineStyle({ closed: 'yes' }), TypeError);
});

test('expandPolyline expands a horizontal segment into a miter-limited quad strip', () => {
  assert.deepEqual(expandPolyline([[0, 0], [10, 0]], 2, 4), {
    vertices: [0, 1, 0, -1, 10, 1, 10, -1],
    indices: [0, 1, 2, 1, 3, 2],
    segmentCount: 1,
    vertexCount: 4,
    indexCount: 6,
    width: 2,
    miterLimit: 4,
    closed: false,
  });

  const corner = expandPolyline([[0, 0], [10, 0], [10, 10]], 2, 4);
  assert.equal(corner.segmentCount, 2);
  assert.equal(corner.indexCount, 12);
  close(corner.vertices[4], 9);
  close(corner.vertices[5], 1);
  close(corner.vertices[6], 11);
  close(corner.vertices[7], -1);

  const sharp = expandPolyline([[0, 0], [10, 0], [0, 0.01]], 2, 2);
  const miterX = sharp.vertices[4] - 10;
  const miterY = sharp.vertices[5] - 0;
  close(Math.hypot(miterX, miterY), 2, 1e-6);

  const closed = expandPolyline([[0, 0], [10, 0], [10, 10], [0, 10]], 2, 4, true);
  assert.equal(closed.segmentCount, 4);
  assert.equal(closed.vertexCount, 8);
  assert.equal(closed.indexCount, 24);
  assert.equal(closed.closed, true);

  assert.throws(() => expandPolyline([[0, 0]], 2), TypeError);
  assert.throws(() => expandPolyline('points', 2), TypeError);
  assert.throws(() => expandPolyline([[0, 0], [1]], 2), TypeError);
  assert.throws(() => expandPolyline([[0, 0], [0, 0]], 2), TypeError);
  assert.throws(() => expandPolyline([[0, 0], [1, 0]], 0), TypeError);
  assert.throws(() => expandPolyline([[0, 0], [1, 0]], 2, 0.5), TypeError);
  assert.throws(() => expandPolyline([[0, 0], [1, 0]], 2, 4, 'yes'), TypeError);
});

test('dashIntervals clips, shifts and merges dash and gap spans', () => {
  assert.deepEqual(dashIntervals(10, 3, 2), [[0, 3], [5, 8]]);
  assert.deepEqual(dashIntervals(10, 3, 2, 1), [[0, 2], [4, 7], [9, 10]]);
  assert.deepEqual(dashIntervals(10, 3, 2, 12), [[0, 1], [3, 6], [8, 10]]);
  assert.deepEqual(dashIntervals(10, 3, 0), [[0, 10]]);
  assert.deepEqual(dashIntervals(0, 3, 2), []);
  assert.deepEqual(dashIntervals(2, 3, 2), [[0, 2]]);

  assert.throws(() => dashIntervals(-1, 3), TypeError);
  assert.throws(() => dashIntervals('10', 3), TypeError);
  assert.throws(() => dashIntervals(10, 0), TypeError);
  assert.throws(() => dashIntervals(10, -1), TypeError);
  assert.throws(() => dashIntervals(10, 3, -1), TypeError);
  assert.throws(() => dashIntervals(10, 3, 2, -1), TypeError);
  assert.throws(() => dashIntervals(10, 3, 2, Number.NaN), TypeError);
});

test('createLineRig eases opacity toward a target and caps large deltas', () => {
  const rig = createLineRig({ opacity: 0.2, staticOpacity: 0.1, speed: 4 });
  assert.equal(rig.opacity, 0.2);
  assert.equal(rig.target, 0.2);
  assert.equal(rig.staticOpacity, 0.1);
  assert.equal(rig.speed, 4);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.width, 4);
  assert.equal(rig.maxSegments, 4096);
  assert.equal(rig.miterLimit, 4);
  assert.equal(rig.resolutionScale, 1);
  assert.equal(rig.enabled, true);
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0.2 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.opacity, second);
  assert.equal(rig.update(0), second);

  const capped = createLineRig({ opacity: 0.2, speed: 4 });
  capped.setTarget(1);
  const big = capped.update(10);
  const small = createLineRig({ opacity: 0.2, speed: 4 });
  small.setTarget(1);
  close(big, small.update(0.05));

  assert.equal(createLineRig({ opacity: 2 }).opacity, 1);
  assert.equal(createLineRig().opacity, 1);

  assert.throws(() => createLineRig(null), TypeError);
  assert.throws(() => createLineRig([]), TypeError);
  assert.throws(() => createLineRig({ opacity: -1 }), TypeError);
  assert.throws(() => createLineRig({ opacity: '0.5' }), TypeError);
  assert.throws(() => createLineRig({ opacity: Number.NaN }), TypeError);
  assert.throws(() => createLineRig({ staticOpacity: -1 }), TypeError);
  assert.throws(() => createLineRig({ speed: 0 }), TypeError);
  assert.throws(() => createLineRig({ speed: '4' }), TypeError);
  assert.throws(() => createLineRig({ color: [1, 0] }), TypeError);
  assert.throws(() => createLineRig({ width: 0 }), TypeError);
  assert.throws(() => createLineRig({ dash: -1 }), TypeError);
  assert.throws(() => createLineRig({ closed: 'yes' }), TypeError);
  assert.throws(() => rig.setTarget(-1), TypeError);
  assert.throws(() => rig.setTarget('1'), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0, 1, []), TypeError);
});

test('createLineRig holds the static line under reduced motion and switches tiers', () => {
  const rig = createLineRig({ opacity: 0.8, staticOpacity: 0.25 });
  rig.setTarget(1);
  assert.equal(rig.update(1 / 60, null, { reducedMotion: true }), 0.25);
  assert.equal(rig.opacity, 0.25);
  assert.equal(rig.update(1 / 60, 1, { reducedMotion: true }), 0.25);

  rig.setTarget(1);
  const normal = rig.update(1 / 60);
  assert.ok(normal > 0.25);

  const budgets = rig.setTier('low');
  assert.deepEqual(budgets, resolveLinesTier('low'));
  assert.equal(rig.tier, 'low');
  assert.equal(rig.width, 2);
  assert.equal(rig.maxSegments, 1024);
  assert.equal(rig.miterLimit, 2);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.style().width, 2);
  assert.equal(rig.snippet().defines.MAX_SEGMENTS, 1024);

  rig.update(1 / 60, 0.5, { tier: 'medium' });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.width, 3);

  const custom = createLineRig({ width: 7, tier: 'high' });
  custom.setTier('low');
  assert.equal(custom.width, 7);
  assert.equal(custom.style().width, 7);

  const styled = rig.style({ color: [0, 1, 0], opacity: 0.4, dash: 3, gap: 2 });
  assert.deepEqual(styled.color, [0, 1, 0]);
  assert.equal(styled.opacity, 0.4);
  assert.equal(styled.dash, 3);
  assert.equal(styled.gap, 2);
  assert.throws(() => rig.style(null), TypeError);
  assert.throws(() => rig.style([]), TypeError);
  assert.throws(() => rig.style({ width: 0 }), TypeError);
});

test('createLineRig wires dash and snippet helpers to its state', () => {
  const rig = createLineRig({
    tier: 'medium',
    color: [1, 0, 0],
    opacity: 0.5,
    dash: 3,
    gap: 2,
    offset: 1,
  });
  assert.deepEqual(rig.dash(10), [[0, 2], [4, 7], [9, 10]]);
  assert.deepEqual(rig.dash(10, 0), [[0, 3], [5, 8]]);
  assert.deepEqual(rig.dash(0), []);

  const snippet = rig.snippet();
  assert.equal(snippet.tier, undefined);
  assert.equal(snippet.name, 'lines');
  assert.equal(snippet.width, 3);
  assert.equal(snippet.opacity, 0.5);
  assert.equal(snippet.dash, 3);
  assert.equal(snippet.gap, 2);
  assert.equal(snippet.offset, 1);
  assert.deepEqual(snippet.color, [1, 0, 0]);
  assert.equal(snippet.uniforms.uOpacity.value, 0.5);
  assert.deepEqual(snippet.uniforms.uColor.value, [1, 0, 0]);
  assert.equal(snippet.uniforms.uWidth.value, 3);
  assert.deepEqual(snippet.uniforms.uDash.value, [3, 2, 1]);
  assert.deepEqual(snippet.defines, { MAX_SEGMENTS: 2048, MITER_LIMIT: 3 });
  assert.throws(() => rig.snippet(null), TypeError);

  const solid = createLineRig({ dash: 0 });
  assert.deepEqual(solid.dash(5), [[0, 5]]);
  assert.deepEqual(solid.dash(0), []);
});

test('linesSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(LINES_GLSL_SHA256, hashOf(LINES_GLSL));
  assert.match(LINES_GLSL, /MIT License/);
  const snippet = linesSnippet();
  assert.equal(snippet.name, 'lines');
  assert.equal(snippet.fragment, LINES_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, LINES_GLSL_SHA256);
  assert.deepEqual(snippet.defines, { MAX_SEGMENTS: 4096, MITER_LIMIT: 4 });
  assert.equal(snippet.maxSegments, 4096);
  assert.equal(snippet.miterLimit, 4);
  assert.equal(snippet.resolutionScale, 1);
  assert.deepEqual(snippet.resolution, [1920, 1080]);
  assert.deepEqual(snippet.color, [1, 1, 1]);
  assert.equal(snippet.width, 4);
  assert.equal(snippet.opacity, 1);
  assert.equal(snippet.dash, 0);
  assert.equal(snippet.gap, 0);
  assert.equal(snippet.offset, 0);
  assert.deepEqual(snippet.uniforms.uResolution.value, [1920, 1080]);
  assert.deepEqual(snippet.uniforms.uColor.value, [1, 1, 1]);
  assert.equal(snippet.uniforms.uWidth.value, 4);
  assert.equal(snippet.uniforms.uOpacity.value, 1);
  assert.deepEqual(snippet.uniforms.uDash.value, [0, 0, 0]);

  assert.match(snippet.fragment, /uniform vec2 uResolution;/);
  assert.match(snippet.fragment, /uniform vec3 uColor;/);
  assert.match(snippet.fragment, /uniform float uWidth;/);
  assert.match(snippet.fragment, /uniform float uOpacity;/);
  assert.match(snippet.fragment, /uniform vec3 uDash;/);
  assert.match(snippet.fragment, /float halfWidth = max\(uWidth \* 0\.5 \* max\(uResolution\.y \/ 1080\.0, 0\.25\), 0\.5\);/);
  assert.match(snippet.fragment, /float coverage = 1\.0 - smoothstep\(halfWidth - 0\.5, halfWidth \+ 0\.5, abs\(vEdge\.x\)\);/);
  assert.match(snippet.fragment, /float phase = mod\(vAlong \+ uDash\.z, period\);/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(uColor, alpha\);/);

  const low = linesSnippet({
    tier: 'low',
    resolution: [800, 600],
    color: [2, -1, 0.5],
    width: 3,
    opacity: 2,
    dash: 4,
    gap: 2,
    offset: 1,
  });
  assert.deepEqual(low.defines, { MAX_SEGMENTS: 1024, MITER_LIMIT: 2 });
  assert.equal(low.maxSegments, 1024);
  assert.equal(low.miterLimit, 2);
  assert.equal(low.resolutionScale, 0.5);
  assert.deepEqual(low.resolution, [800, 600]);
  assert.deepEqual(low.color, [1, 0, 0.5]);
  assert.equal(low.width, 3);
  assert.equal(low.opacity, 1);
  assert.equal(low.dash, 4);
  assert.equal(low.gap, 2);
  assert.equal(low.offset, 1);
  assert.deepEqual(low.uniforms.uResolution.value, [800, 600]);
  assert.deepEqual(low.uniforms.uColor.value, [1, 0, 0.5]);
  assert.equal(low.uniforms.uWidth.value, 3);
  assert.equal(low.uniforms.uOpacity.value, 1);
  assert.deepEqual(low.uniforms.uDash.value, [4, 2, 1]);

  const medium = linesSnippet({ tier: 'medium', dash: 2 });
  assert.deepEqual(medium.defines, { MAX_SEGMENTS: 2048, MITER_LIMIT: 3 });
  assert.equal(medium.gap, 2);
  assert.equal(medium.width, 3);
  assert.equal(medium.opacity, 1);
  assert.equal(linesSnippet({ opacity: 3 }).opacity, 1);
  assert.equal(linesSnippet({ width: 2.5 }).width, 2.5);

  const uniformRef = snippet.uniforms.uOpacity;
  snippet.update(0.016, {
    resolution: [1280, 720],
    color: [0.2, 0.4, 0.6],
    width: 5,
    opacity: 0.3,
    dash: 1.5,
    gap: 0.5,
    offset: 0.25,
  });
  assert.equal(snippet.uniforms.uOpacity, uniformRef);
  assert.deepEqual(snippet.uniforms.uResolution.value, [1280, 720]);
  assert.deepEqual(snippet.uniforms.uColor.value, [0.2, 0.4, 0.6]);
  assert.equal(snippet.uniforms.uWidth.value, 5);
  assert.equal(snippet.uniforms.uOpacity.value, 0.3);
  assert.deepEqual(snippet.uniforms.uDash.value, [1.5, 0.5, 0.25]);
  snippet.update(0, { opacity: 0.8 });
  assert.equal(snippet.uniforms.uOpacity.value, 0.8);
  assert.equal(snippet.uniforms.uWidth.value, 5);
  assert.equal(snippet.update(0, null), undefined);

  assert.throws(() => linesSnippet(null), TypeError);
  assert.throws(() => linesSnippet([]), TypeError);
  assert.throws(() => linesSnippet({ resolution: [0, 600] }), TypeError);
  assert.throws(() => linesSnippet({ resolution: [800] }), TypeError);
  assert.throws(() => linesSnippet({ color: [1, 0] }), TypeError);
  assert.throws(() => linesSnippet({ width: 0 }), TypeError);
  assert.throws(() => linesSnippet({ width: '4' }), TypeError);
  assert.throws(() => linesSnippet({ opacity: -0.1 }), TypeError);
  assert.throws(() => linesSnippet({ opacity: '0.5' }), TypeError);
  assert.throws(() => linesSnippet({ dash: -1 }), TypeError);
  assert.throws(() => linesSnippet({ gap: -1 }), TypeError);
  assert.throws(() => linesSnippet({ offset: -1 }), TypeError);
  assert.throws(() => snippet.update(-1, { width: 4 }), TypeError);
  assert.throws(() => snippet.update(Number.NaN, { width: 4 }), TypeError);
  assert.throws(() => snippet.update(0, []), TypeError);
  assert.throws(() => snippet.update(0, { resolution: [0, 1] }), TypeError);
  assert.throws(() => snippet.update(0, { color: [1, 0] }), TypeError);
  assert.throws(() => snippet.update(0, { width: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { opacity: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { dash: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { gap: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { offset: -1 }), TypeError);
});

test('the lines module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/lines/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
