import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  LUT_GLSL,
  LUT_GLSL_SHA256,
  buildLut,
  createLutRig,
  filmGrade,
  filmPreset,
  lutSnippet,
  resolveLutTier,
  sampleLut,
} from '../src/lut/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const row = (lut, r, g, b) => Array.from(lut.data.slice((b * lut.size * lut.size + g * lut.size + r) * 3, (b * lut.size * lut.size + g * lut.size + r) * 3 + 3));

test('resolveLutTier maps tiers to stable cube, entry and resolution budgets', () => {
  assert.deepEqual(resolveLutTier(), {
    quality: 'high',
    cubeSize: 33,
    maxEntries: 35937,
    resolutionScale: 1,
    enabled: true,
  });
  assert.deepEqual(resolveLutTier('medium'), {
    quality: 'medium',
    cubeSize: 17,
    maxEntries: 4913,
    resolutionScale: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveLutTier('low'), {
    quality: 'low',
    cubeSize: 9,
    maxEntries: 729,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.equal(resolveLutTier({ tier: 'medium' }).cubeSize, 17);
  assert.equal(resolveLutTier({ quality: 'low' }).maxEntries, 729);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveLutTier(tier).quality, 'low');
  }
  assert.equal(resolveLutTier('unknown').quality, 'high');
  assert.notEqual(resolveLutTier('high'), resolveLutTier('high'));
});

test('filmGrade validates and clamps the grade descriptor', () => {
  assert.deepEqual(filmGrade(), {
    exposure: 0,
    contrast: 1,
    saturation: 1,
    temperature: 0,
    tint: 0,
    lift: [0, 0, 0],
    gamma: 1,
    gain: 1,
  });
  assert.deepEqual(filmGrade({
    exposure: 9,
    contrast: -1,
    saturation: 10,
    temperature: 2,
    tint: -2,
    lift: [2, -2, 0.5],
    gamma: 0,
    gain: 0,
  }), {
    exposure: 4,
    contrast: 0,
    saturation: 4,
    temperature: 1,
    tint: -1,
    lift: [1, -1, 0.5],
    gamma: 0.1,
    gain: 0.01,
  });

  assert.throws(() => filmGrade(null), TypeError);
  assert.throws(() => filmGrade([]), TypeError);
  assert.throws(() => filmGrade({ exposure: '1' }), TypeError);
  assert.throws(() => filmGrade({ contrast: Number.NaN }), TypeError);
  assert.throws(() => filmGrade({ saturation: -Infinity }), TypeError);
  assert.throws(() => filmGrade({ tint: '0' }), TypeError);
  assert.throws(() => filmGrade({ lift: [1, 0] }), TypeError);
  assert.throws(() => filmGrade({ lift: [1, 0, '0'] }), TypeError);
  assert.throws(() => filmGrade({ gamma: '1' }), TypeError);
  assert.throws(() => filmGrade({ gain: Number.NaN }), TypeError);
});

test('filmPreset returns named film emulation grade descriptors', () => {
  assert.deepEqual(filmPreset(), {
    name: 'neutral',
    exposure: 0,
    contrast: 1,
    saturation: 1,
    temperature: 0,
    tint: 0,
    lift: [0, 0, 0],
    gamma: 1,
    gain: 1,
  });
  const warm = filmPreset('warm');
  assert.equal(warm.name, 'warm');
  assert.equal(warm.exposure, 0.15);
  assert.equal(warm.temperature, 0.4);
  assert.deepEqual(warm.lift, [0.02, 0.01, 0]);
  assert.equal(warm.gamma, 0.95);
  assert.equal(warm.gain, 1.05);

  const cool = filmPreset('COOL');
  assert.equal(cool.name, 'cool');
  assert.equal(cool.temperature, -0.35);
  assert.deepEqual(cool.lift, [0, 0.01, 0.02]);

  const vintage = filmPreset('vintage');
  assert.equal(vintage.saturation, 0.8);
  assert.equal(vintage.gamma, 1.1);

  const mono = filmPreset('mono');
  assert.equal(mono.saturation, 0);
  assert.equal(mono.contrast, 1.15);
  assert.equal(mono.gamma, 1.05);

  assert.throws(() => filmPreset(null), TypeError);
  assert.throws(() => filmPreset(42), TypeError);
  assert.throws(() => filmPreset('nope'), TypeError);
  assert.throws(() => filmPreset('toString'), TypeError);
});

test('buildLut builds a deterministic RGB cube from a grade', () => {
  const lut = buildLut({}, 2);
  assert.equal(lut.size, 2);
  assert.equal(lut.entries, 8);
  assert.equal(lut.data.length, 24);
  assert.deepEqual(lut.domain, [0, 1]);
  assert.deepEqual(lut.grade, filmGrade());
  assert.deepEqual(row(lut, 0, 0, 0), [0, 0, 0]);
  assert.deepEqual(row(lut, 1, 0, 0), [1, 0, 0]);
  assert.deepEqual(row(lut, 0, 1, 0), [0, 1, 0]);
  assert.deepEqual(row(lut, 0, 0, 1), [0, 0, 1]);
  assert.deepEqual(row(lut, 1, 1, 1), [1, 1, 1]);

  const defaults = buildLut();
  assert.equal(defaults.size, 9);
  assert.equal(defaults.entries, 729);
  assert.equal(defaults.data.length, 2187);

  const graded = buildLut({ gain: 0.5 }, 3);
  close(row(graded, 1, 1, 1)[0], 0.25);
  close(row(graded, 1, 1, 1)[1], 0.25);
  close(row(graded, 1, 1, 1)[2], 0.25);
  const bright = buildLut({ exposure: 1 }, 3);
  assert.deepEqual(row(bright, 1, 1, 1), [1, 1, 1]);
  const mono = buildLut({ saturation: 0 }, 3);
  close(row(mono, 2, 0, 0)[0], 0.2126, 1e-6);
  close(row(mono, 2, 0, 0)[1], 0.2126, 1e-6);
  close(row(mono, 2, 0, 0)[2], 0.2126, 1e-6);

  const first = buildLut({ temperature: 0.3 }, 3);
  const second = buildLut({ temperature: 0.3 }, 3);
  assert.deepEqual(first.data, second.data);

  assert.throws(() => buildLut(null, 2), TypeError);
  assert.throws(() => buildLut([], 2), TypeError);
  assert.throws(() => buildLut({}, 1), TypeError);
  assert.throws(() => buildLut({}, 2.5), TypeError);
  assert.throws(() => buildLut({}, '2'), TypeError);
});

test('sampleLut performs clamped trilinear LUT lookup', () => {
  const identity = buildLut({}, 2);
  assert.deepEqual(sampleLut(identity, [0, 0, 0]), [0, 0, 0]);
  assert.deepEqual(sampleLut(identity, [1, 0, 0]), [1, 0, 0]);
  assert.deepEqual(sampleLut(identity, [0, 1, 0]), [0, 1, 0]);
  assert.deepEqual(sampleLut(identity, [0, 0, 1]), [0, 0, 1]);
  assert.deepEqual(sampleLut(identity, [1, 1, 1]), [1, 1, 1]);
  assert.deepEqual(sampleLut(identity, [0.25, 0.75, 0.5]), [0.25, 0.75, 0.5]);
  assert.deepEqual(sampleLut(identity, [2, -1, 0.5]), [1, 0, 0.5]);

  const halved = buildLut({ gain: 0.5 }, 2);
  assert.deepEqual(sampleLut(halved, [1, 0, 0]), [0.5, 0, 0]);
  const center = sampleLut(halved, [0.5, 0.5, 0.5]);
  close(center[0], 0.25);
  close(center[1], 0.25);
  close(center[2], 0.25);
  const clamped = sampleLut(halved, [2, -1, 0.5]);
  close(clamped[0], 0.5);
  close(clamped[1], 0);
  close(clamped[2], 0.25);

  assert.throws(() => sampleLut(null, [0, 0, 0]), TypeError);
  assert.throws(() => sampleLut([], [0, 0, 0]), TypeError);
  assert.throws(() => sampleLut({ size: 1, data: [] }, [0, 0, 0]), TypeError);
  assert.throws(() => sampleLut({ size: 2, data: 'data' }, [0, 0, 0]), TypeError);
  assert.throws(() => sampleLut({ size: 2, data: [0] }, [0, 0, 0]), TypeError);
  assert.throws(() => sampleLut(identity, [1, 0]), TypeError);
  assert.throws(() => sampleLut(identity, [1, 0, '0']), TypeError);
  assert.throws(() => sampleLut(identity, [Number.NaN, 0, 0]), TypeError);
});

test('createLutRig eases intensity toward a target and caps large deltas', () => {
  const rig = createLutRig({ intensity: 0.2, staticIntensity: 0.1, speed: 4 });
  assert.equal(rig.intensity, 0.2);
  assert.equal(rig.target, 0.2);
  assert.equal(rig.staticIntensity, 0.1);
  assert.equal(rig.speed, 4);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.cubeSize, 33);
  assert.equal(rig.maxEntries, 35937);
  assert.equal(rig.resolutionScale, 1);
  assert.equal(rig.enabled, true);
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0.2 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.intensity, second);
  assert.equal(rig.update(0), second);

  const capped = createLutRig({ intensity: 0.2, speed: 4 });
  capped.setTarget(1);
  const big = capped.update(10);
  const small = createLutRig({ intensity: 0.2, speed: 4 });
  small.setTarget(1);
  close(big, small.update(0.05));

  assert.equal(createLutRig({ intensity: 2 }).intensity, 1);
  assert.equal(createLutRig().intensity, 1);
  assert.deepEqual(rig.grade(), filmGrade());

  assert.throws(() => createLutRig(null), TypeError);
  assert.throws(() => createLutRig([]), TypeError);
  assert.throws(() => createLutRig({ intensity: -1 }), TypeError);
  assert.throws(() => createLutRig({ intensity: '0.5' }), TypeError);
  assert.throws(() => createLutRig({ intensity: Number.NaN }), TypeError);
  assert.throws(() => createLutRig({ staticIntensity: -1 }), TypeError);
  assert.throws(() => createLutRig({ speed: 0 }), TypeError);
  assert.throws(() => createLutRig({ speed: '4' }), TypeError);
  assert.throws(() => createLutRig({ grade: null }), TypeError);
  assert.throws(() => createLutRig({ grade: { lift: [1, 0] } }), TypeError);
  assert.throws(() => rig.setTarget(-1), TypeError);
  assert.throws(() => rig.setTarget('1'), TypeError);
  assert.throws(() => rig.setGrade(null), TypeError);
  assert.throws(() => rig.setGrade({ exposure: '1' }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0, 1, []), TypeError);
  assert.throws(() => rig.lut(null), TypeError);
  assert.throws(() => rig.lut({ size: 1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('createLutRig holds the static grade under reduced motion and switches tiers', () => {
  const rig = createLutRig({ intensity: 0.8, staticIntensity: 0.25 });
  rig.setTarget(1);
  assert.equal(rig.update(1 / 60, null, { reducedMotion: true }), 0.25);
  assert.equal(rig.intensity, 0.25);
  assert.equal(rig.update(1 / 60, 1, { reducedMotion: true }), 0.25);

  rig.setTarget(1);
  const normal = rig.update(1 / 60);
  assert.ok(normal > 0.25);

  const budgets = rig.setTier('low');
  assert.deepEqual(budgets, resolveLutTier('low'));
  assert.equal(rig.tier, 'low');
  assert.equal(rig.cubeSize, 9);
  assert.equal(rig.maxEntries, 729);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.lut().size, 9);
  assert.equal(rig.lut().entries, 729);
  assert.deepEqual(rig.snippet().defines, { LUT_SIZE: 9, MAX_ENTRIES: 729 });

  rig.update(1 / 60, 0.5, { tier: 'medium' });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.cubeSize, 17);
  assert.equal(rig.lut().size, 17);

  const custom = rig.lut({ grade: { gain: 0.5 }, size: 2 });
  assert.equal(custom.size, 2);
  assert.equal(custom.grade.gain, 0.5);
  close(sampleLut(custom, [0.5, 0.5, 0.5])[0], 0.25);

  const updated = rig.setGrade({ temperature: 0.5, exposure: 1 });
  assert.equal(updated.temperature, 0.5);
  assert.equal(updated.exposure, 1);
  assert.equal(rig.grade().temperature, 0.5);
  const copied = rig.grade();
  copied.lift[0] = 0.7;
  assert.equal(rig.grade().lift[0], 0);
});

test('createLutRig wires snippet helpers to its state', () => {
  const rig = createLutRig({
    tier: 'medium',
    intensity: 0.5,
    grade: { temperature: 0.2, lift: [0.01, 0.02, 0.03] },
  });
  const snippet = rig.snippet();
  assert.equal(snippet.name, 'lut');
  assert.equal(snippet.intensity, 0.5);
  assert.equal(snippet.grade.temperature, 0.2);
  assert.deepEqual(snippet.grade.lift, [0.01, 0.02, 0.03]);
  assert.deepEqual(snippet.defines, { LUT_SIZE: 17, MAX_ENTRIES: 4913 });
  assert.equal(snippet.uniforms.uIntensity.value, 0.5);
  assert.equal(snippet.uniforms.uLut.value, null);

  const texture = { id: 'lut-texture' };
  const withTexture = rig.snippet({ texture });
  assert.equal(withTexture.uniforms.uLut.value, texture);
  assert.equal(withTexture.intensity, 0.5);
});

test('lutSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(LUT_GLSL_SHA256, hashOf(LUT_GLSL));
  assert.match(LUT_GLSL, /MIT License/);
  const snippet = lutSnippet();
  assert.equal(snippet.name, 'lut');
  assert.equal(snippet.fragment, LUT_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, LUT_GLSL_SHA256);
  assert.deepEqual(snippet.defines, { LUT_SIZE: 33, MAX_ENTRIES: 35937 });
  assert.equal(snippet.cubeSize, 33);
  assert.equal(snippet.maxEntries, 35937);
  assert.equal(snippet.resolutionScale, 1);
  assert.equal(snippet.intensity, 1);
  assert.deepEqual(snippet.grade, filmGrade());
  assert.equal(snippet.uniforms.uIntensity.value, 1);
  assert.equal(snippet.uniforms.uLut.value, null);

  assert.match(snippet.fragment, /uniform sampler3D uLut;/);
  assert.match(snippet.fragment, /uniform float uIntensity;/);
  assert.match(snippet.fragment, /varying vec3 vColor;/);
  assert.match(snippet.fragment, /vec3 source = clamp\(vColor, 0\.0, 1\.0\);/);
  assert.match(snippet.fragment, /vec3 graded = texture\(uLut, source\)\.rgb;/);
  assert.match(snippet.fragment, /float mixValue = clamp\(uIntensity, 0\.0, 1\.0\);/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(mix\(source, graded, mixValue\), 1\.0\);/);

  const texture = { id: 'grade' };
  const low = lutSnippet({
    tier: 'low',
    intensity: 2,
    grade: { temperature: 0.5 },
    texture,
  });
  assert.deepEqual(low.defines, { LUT_SIZE: 9, MAX_ENTRIES: 729 });
  assert.equal(low.cubeSize, 9);
  assert.equal(low.maxEntries, 729);
  assert.equal(low.resolutionScale, 0.5);
  assert.equal(low.intensity, 1);
  assert.equal(low.grade.temperature, 0.5);
  assert.equal(low.uniforms.uIntensity.value, 1);
  assert.equal(low.uniforms.uLut.value, texture);

  const medium = lutSnippet({ tier: 'medium', intensity: 0.4 });
  assert.deepEqual(medium.defines, { LUT_SIZE: 17, MAX_ENTRIES: 4913 });
  assert.equal(medium.intensity, 0.4);
  assert.equal(lutSnippet({ intensity: 3 }).intensity, 1);
  assert.equal(lutSnippet({ texture: null }).uniforms.uLut.value, null);

  const uniformRef = snippet.uniforms.uIntensity;
  const nextTexture = { id: 'next' };
  snippet.update(0.016, { intensity: 0.3, texture: nextTexture });
  assert.equal(snippet.uniforms.uIntensity, uniformRef);
  assert.equal(snippet.uniforms.uIntensity.value, 0.3);
  assert.equal(snippet.uniforms.uLut.value, nextTexture);
  snippet.update(0, { intensity: 2 });
  assert.equal(snippet.uniforms.uIntensity.value, 1);
  snippet.update(0, { intensity: 0.8, texture: null });
  assert.equal(snippet.uniforms.uIntensity.value, 0.8);
  assert.equal(snippet.uniforms.uLut.value, null);
  assert.equal(snippet.update(0, null), undefined);

  assert.throws(() => lutSnippet(null), TypeError);
  assert.throws(() => lutSnippet([]), TypeError);
  assert.throws(() => lutSnippet({ intensity: -0.1 }), TypeError);
  assert.throws(() => lutSnippet({ intensity: '0.5' }), TypeError);
  assert.throws(() => lutSnippet({ grade: null }), TypeError);
  assert.throws(() => lutSnippet({ grade: { lift: [1, 0] } }), TypeError);
  assert.throws(() => lutSnippet({ texture: 'texture' }), TypeError);
  assert.throws(() => snippet.update(-1, { intensity: 0.5 }), TypeError);
  assert.throws(() => snippet.update(Number.NaN, { intensity: 0.5 }), TypeError);
  assert.throws(() => snippet.update(0, []), TypeError);
  assert.throws(() => snippet.update(0, { intensity: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { intensity: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { texture: 'texture' }), TypeError);
});

test('the lut module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/lut/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
