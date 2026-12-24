import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  COOKIE_GLSL,
  COOKIE_GLSL_SHA256,
  coneAttenuation,
  cookieMatrix,
  cookieSnippet,
  createCookieRig,
  projectorCone,
  resolveCookieTier,
} from '../src/cookie/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

const apply = (matrix, point) => {
  const clip = [0, 1, 2, 3].map(
    (row) => matrix[row] * point[0] + matrix[4 + row] * point[1]
      + matrix[8 + row] * point[2] + matrix[12 + row],
  );
  return { x: clip[0] / clip[3], y: clip[1] / clip[3], z: clip[2] / clip[3], w: clip[3] };
};

test('resolveCookieTier maps tiers to stable tap, resolution and falloff budgets', () => {
  assert.deepEqual(resolveCookieTier(), {
    quality: 'high',
    taps: 16,
    resolution: 512,
    falloff: 2.0,
    enabled: true,
  });
  assert.deepEqual(resolveCookieTier('medium'), {
    quality: 'medium',
    taps: 8,
    resolution: 256,
    falloff: 1.5,
    enabled: true,
  });
  assert.deepEqual(resolveCookieTier('low'), {
    quality: 'low',
    taps: 4,
    resolution: 128,
    falloff: 1.0,
    enabled: true,
  });
  assert.equal(resolveCookieTier({ tier: 'medium' }).taps, 8);
  assert.equal(resolveCookieTier({ quality: 'low' }).resolution, 128);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveCookieTier(tier).quality, 'low');
  }
  assert.equal(resolveCookieTier('unknown').quality, 'high');
  assert.notEqual(resolveCookieTier('high'), resolveCookieTier('high'));
});

test('projectorCone validates position, aim, direction, angle, range, near, aspect and falloff', () => {
  const cone = projectorCone();
  assert.deepEqual(cone.position, [0, 0, 0]);
  assert.deepEqual(cone.target, [0, 0, -1]);
  assert.deepEqual(cone.direction, [0, 0, -1]);
  assert.equal(cone.angle, Math.PI / 6);
  assert.equal(cone.range, 10);
  assert.equal(cone.near, 0.1);
  assert.equal(cone.aspect, 1);
  assert.equal(cone.falloff, 1);
  close(cone.cosAngle, Math.cos(Math.PI / 6));

  const aimed = projectorCone({ position: [1, 2, 3], target: [4, 6, 3], angle: Math.PI / 4, range: 20, near: 0.5, aspect: 2, falloff: 3 });
  assert.deepEqual(aimed.direction, [0.6, 0.8, 0]);
  assert.equal(aimed.angle, Math.PI / 4);
  assert.equal(aimed.range, 20);
  assert.equal(aimed.near, 0.5);
  assert.equal(aimed.aspect, 2);
  assert.equal(aimed.falloff, 3);
  close(aimed.cosAngle, Math.SQRT1_2);

  assert.throws(() => projectorCone(null), TypeError);
  assert.throws(() => projectorCone([]), TypeError);
  assert.throws(() => projectorCone({ position: [0, 0] }), TypeError);
  assert.throws(() => projectorCone({ position: [0, Number.NaN, 0] }), TypeError);
  assert.throws(() => projectorCone({ position: [1, 1, 1], target: [1, 1, 1] }), TypeError);
  assert.throws(() => projectorCone({ angle: 0 }), TypeError);
  assert.throws(() => projectorCone({ angle: -0.1 }), TypeError);
  assert.throws(() => projectorCone({ angle: Math.PI }), TypeError);
  assert.throws(() => projectorCone({ angle: '0.5' }), TypeError);
  assert.throws(() => projectorCone({ range: 0 }), TypeError);
  assert.throws(() => projectorCone({ range: 5, near: 5 }), TypeError);
  assert.throws(() => projectorCone({ range: 5, near: 6 }), TypeError);
  assert.throws(() => projectorCone({ near: -0.1 }), TypeError);
  assert.throws(() => projectorCone({ aspect: 0 }), TypeError);
  assert.throws(() => projectorCone({ falloff: 0 }), TypeError);
});

test('coneAttenuation clamps angular and distance falloff and honours the exponent', () => {
  const wide = projectorCone({ angle: Math.PI / 2, range: 10, near: 0, falloff: 1 });
  close(coneAttenuation([1.7320508075688772, 0, -1], wide), 0.4);
  const shaped = projectorCone({ angle: Math.PI / 2, range: 10, near: 0, falloff: 2 });
  close(coneAttenuation([1.7320508075688772, 0, -1], shaped), 0.2);
  const narrow = projectorCone({ angle: Math.PI / 6, range: 10, near: 0.1, falloff: 1 });
  close(coneAttenuation([0, 0, -1], narrow), 0.9 / 9.9 * 10);
  const axisNear = projectorCone({ angle: Math.PI / 6, range: 10, near: 1, falloff: 1 });
  assert.equal(coneAttenuation([0, 0, -0.5], axisNear), 1);
  assert.equal(coneAttenuation([0, 0, 0], narrow), 0);
  assert.equal(coneAttenuation([0, 0, -11], narrow), 0);
  assert.equal(coneAttenuation([0, 0, 2], narrow), 0);
  assert.ok(coneAttenuation([0.5, 0, -1], narrow) > 0);
  const edge = projectorCone({ angle: Math.PI / 6, range: 10, near: 0.1, falloff: 1 });
  const atEdge = [0, Math.sin(Math.PI / 6) * 2, -Math.cos(Math.PI / 6) * 2];
  assert.equal(coneAttenuation(atEdge, edge), 0);
  assert.throws(() => coneAttenuation([0, 0], narrow), TypeError);
  assert.throws(() => coneAttenuation('point', narrow), TypeError);
  assert.throws(() => coneAttenuation([0, 0, -1], {}), TypeError);
  assert.throws(() => coneAttenuation([0, 0, -1], null), TypeError);
});

test('cookieMatrix builds a column-major projector view-projection with cone framing', () => {
  const cone = projectorCone({ angle: Math.PI / 4, range: 10, near: 0.1, aspect: 1, falloff: 1 });
  const matrix = cookieMatrix(cone);
  assert.equal(matrix.length, 16);
  for (const value of matrix) assert.ok(Number.isFinite(value));

  const onAxis = apply(matrix, [0, 0, -2]);
  close(onAxis.x, 0);
  close(onAxis.y, 0);
  close(onAxis.w, 2);
  assert.ok(onAxis.z > -1 && onAxis.z < 1);

  const atEdge = apply(matrix, [0, 2, -2]);
  close(atEdge.y, 1);
  assert.ok(apply(matrix, [0, 3, -2]).y > 1);

  const wide = cookieMatrix(projectorCone({ angle: Math.PI / 4, range: 10, near: 0.1, aspect: 2 }));
  close(apply(wide, [4, 0, -2]).x, 1);
  close(apply(wide, [2, 0, -2]).x, 0.5);

  const side = cookieMatrix(projectorCone({ position: [1, 0, 0], target: [3, 0, 0], angle: Math.PI / 4 }));
  const forward = apply(side, [3, 0, 0]);
  close(forward.x, 0);
  close(forward.y, 0);
  close(forward.w, 2);
  const outside = apply(side, [1, 0, 3]);
  assert.ok(Math.abs(outside.x) > 1);

  assert.throws(() => cookieMatrix(null), TypeError);
  assert.throws(() => cookieMatrix({}), TypeError);
  assert.throws(() => cookieMatrix({ ...cone, direction: [0, 0, 0] }), TypeError);
});

test('createCookieRig eases intensity toward a target and caps large deltas', () => {
  const rig = createCookieRig();
  assert.equal(rig.intensity, 1);
  close(rig.update(0.01, 0), Math.exp(-0.04));
  close(createCookieRig().update(1, 0), Math.exp(-0.2));
  const fast = createCookieRig({ intensity: 0, speed: 10 });
  close(fast.update(0.05, 1), 1 - Math.exp(-0.5));
  close(createCookieRig({ intensity: 0, speed: 10 }).update(2, 1), 1 - Math.exp(-0.5));
  assert.throws(() => rig.update(-0.1, 0), TypeError);
  assert.throws(() => rig.update('0.1', 0), TypeError);
  assert.throws(() => rig.update(0.1, -0.1), TypeError);
  assert.throws(() => rig.setTarget(-1), TypeError);
  assert.throws(() => createCookieRig(null), TypeError);
});

test('createCookieRig holds the static intensity under reduced motion and switches tiers', () => {
  const rig = createCookieRig({ intensity: 1, staticIntensity: 0.25, tier: 'high' });
  assert.equal(rig.update(0.016, 0, { reducedMotion: true }), 0.25);
  assert.equal(rig.intensity, 0.25);
  assert.equal(rig.staticIntensity, 0.25);

  const copy = rig.setTier('medium');
  assert.deepEqual(copy, { quality: 'medium', taps: 8, resolution: 256, falloff: 1.5, enabled: true });
  assert.notEqual(copy, rig.setTier('medium'));
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.taps, 8);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.falloff, 1.5);
  assert.equal(rig.enabled, true);
  assert.equal(rig.update(0.016, 0, { tier: 'low', reducedMotion: true }), 0.25);
  assert.equal(rig.taps, 4);
  assert.equal(rig.falloff, 1.0);
  assert.throws(() => rig.update(0.016, 0, { angle: 2 }), TypeError);
});

test('createCookieRig tracks cone framing and wires attenuation, matrix and snippet helpers', () => {
  const rig = createCookieRig({ intensity: 0.5, angle: Math.PI / 6, range: 10, near: 0.1, aspect: 1 });
  assert.equal(rig.angle, Math.PI / 6);
  assert.equal(rig.range, 10);
  assert.equal(rig.near, 0.1);
  assert.equal(rig.aspect, 1);

  rig.update(0.016, 0.5, {
    position: [1, 0, 0],
    aim: [3, 0, 0],
    angle: Math.PI / 4,
    range: 20,
    near: 0.5,
    aspect: 2,
  });
  assert.equal(rig.angle, Math.PI / 4);
  assert.equal(rig.range, 20);
  assert.equal(rig.near, 0.5);
  assert.equal(rig.aspect, 2);
  close(rig.attenuation([2, 0, 0]), 1 - (1 - 0.5) / (20 - 0.5));
  assert.deepEqual(rig.matrix(), cookieMatrix(projectorCone({
    position: [1, 0, 0],
    target: [3, 0, 0],
    angle: Math.PI / 4,
    range: 20,
    near: 0.5,
    aspect: 2,
    falloff: rig.falloff,
  })));

  const snippet = rig.snippet({ color: [0.5, 0.25, 1] });
  assert.equal(snippet.taps, rig.taps);
  assert.equal(snippet.resolution, rig.resolution);
  assert.equal(snippet.falloff, rig.falloff);
  assert.deepEqual(snippet.uniforms.uCookieMatrix.value, rig.matrix());
  close(snippet.uniforms.uCookieIntensity.value, 0.5);
  assert.deepEqual(snippet.uniforms.uCookieColor.value, [0.5, 0.25, 1]);

  assert.throws(() => rig.update(0.016, 0.5, { range: 0.05 }), TypeError);
  assert.throws(() => rig.update(0.016, 0.5, { near: 30 }), TypeError);
  assert.throws(() => rig.update(0.016, 0.5, { aim: [1, 0] }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('cookieSnippet is MIT, hash-pinned and wired for tiered gobo projection', () => {
  assert.equal(hashOf(COOKIE_GLSL), COOKIE_GLSL_SHA256);
  assert.match(COOKIE_GLSL, /MIT License/);
  assert.match(COOKIE_GLSL, /uCookieMatrix/);
  assert.match(COOKIE_GLSL, /uCookieMap/);

  const snippet = cookieSnippet();
  assert.equal(snippet.name, 'cookie');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, COOKIE_GLSL_SHA256);
  assert.equal(snippet.fragment, COOKIE_GLSL);
  assert.deepEqual(snippet.defines, { COOKIE_TAPS: 16, COOKIE_RESOLUTION: 512 });
  assert.equal(snippet.taps, 16);
  assert.equal(snippet.resolution, 512);
  assert.equal(snippet.falloff, 2.0);
  assert.equal(snippet.uniforms.uCookieMatrix.value.length, 16);
  assert.equal(snippet.uniforms.uCookieMap.value, null);
  assert.equal(snippet.uniforms.uCookieIntensity.value, 1);
  assert.deepEqual(snippet.uniforms.uCookieColor.value, [1, 1, 1]);

  const low = cookieSnippet({ tier: 'low', intensity: 0.5, color: [0.5, 0.25, 0.75] });
  assert.deepEqual(low.defines, { COOKIE_TAPS: 4, COOKIE_RESOLUTION: 128 });
  assert.equal(low.falloff, 1.0);
  assert.equal(low.uniforms.uCookieIntensity.value, 0.5);
  assert.deepEqual(low.uniforms.uCookieColor.value, [0.5, 0.25, 0.75]);

  const before = low.uniforms.uCookieMatrix.value;
  low.update(0.016, { intensity: 1, color: [1, 0.5, 0.25], angle: Math.PI / 4, position: [1, 0, 0], target: [3, 0, 0] });
  assert.equal(low.uniforms.uCookieIntensity.value, 1);
  assert.deepEqual(low.uniforms.uCookieColor.value, [1, 0.5, 0.25]);
  assert.notDeepEqual(low.uniforms.uCookieMatrix.value, before);
  const moved = low.uniforms.uCookieMatrix.value;
  low.update(0.016, { intensity: 0.5 });
  assert.deepEqual(low.uniforms.uCookieMatrix.value, moved);
  low.update(0.016, null);

  assert.throws(() => low.update(-1, {}), TypeError);
  assert.throws(() => low.update(0.016, []), TypeError);
  assert.throws(() => low.update(0.016, { intensity: -0.5 }), TypeError);
  assert.throws(() => low.update(0.016, { angle: 0 }), TypeError);
  assert.throws(() => cookieSnippet(null), TypeError);
  assert.throws(() => cookieSnippet({ color: [1, 1] }), TypeError);
  assert.throws(() => cookieSnippet({ intensity: -1 }), TypeError);
});

test('the cookie module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/cookie/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three/);
  assert.doesNotMatch(source, /require\(['"]three/);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer|PerspectiveCamera)\b/);
  assert.doesNotMatch(source, /three\/addons/);
});
