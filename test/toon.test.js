import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  TOON_GLSL,
  TOON_GLSL_SHA256,
  createToonRig,
  resolveToonTier,
  rimLight,
  toonRamp,
  toonSnippet,
} from '../src/toon/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveToonTier maps tiers to stable band, rim and threshold budgets', () => {
  assert.deepEqual(resolveToonTier(), {
    quality: 'high',
    bands: 5,
    rimPower: 3,
    rimStrength: 0.35,
    shadowThreshold: 0.2,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.deepEqual(resolveToonTier('medium'), {
    quality: 'medium',
    bands: 4,
    rimPower: 2.5,
    rimStrength: 0.25,
    shadowThreshold: 0.3,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.deepEqual(resolveToonTier('low'), {
    quality: 'low',
    bands: 3,
    rimPower: 2,
    rimStrength: 0.15,
    shadowThreshold: 0.4,
    resolutionScale: 0.25,
    enabled: true,
  });
  assert.equal(resolveToonTier({ tier: 'medium' }).bands, 4);
  assert.equal(resolveToonTier({ quality: 'low' }).shadowThreshold, 0.4);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveToonTier(tier).quality, 'low');
  }
  assert.equal(resolveToonTier('unknown').quality, 'high');
  assert.notEqual(resolveToonTier('high'), resolveToonTier('high'));
});

test('toonRamp quantizes diffuse light into bands above the shadow threshold', () => {
  assert.equal(toonRamp(0), 0);
  assert.equal(toonRamp(-1), 0);
  assert.equal(toonRamp(0, 4), 0);
  close(toonRamp(0.25, 4), 0.25);
  close(toonRamp(0.5, 4), 0.5);
  close(toonRamp(0.26, 4), 0.5);
  close(toonRamp(0.5000001, 4), 0.75);
  close(toonRamp(1, 4), 1);
  close(toonRamp(2, 4), 1);
  close(toonRamp(0.5, 1), 1);
  close(toonRamp(0.5, 2), 0.5);
  close(toonRamp(0.4, 5, { threshold: 0.2 }), 0.4);
  assert.equal(toonRamp(0.2, 5, { threshold: 0.2 }), 0);
  close(toonRamp(0.21, 5, { threshold: 0.2 }), 0.2);
  close(toonRamp(1, 5, { threshold: 0.2 }), 1);
  close(toonRamp(0.9, 3, { threshold: 0.4 }), 1);
  close(toonRamp(0.5, undefined, { threshold: 0.1 }), 0.5);
  close(toonRamp(0.999, 4, { threshold: 0.99 }), 1);

  assert.throws(() => toonRamp('0.5'), TypeError);
  assert.throws(() => toonRamp(Number.NaN), TypeError);
  assert.throws(() => toonRamp(Infinity), TypeError);
  assert.throws(() => toonRamp(0.5, 0), TypeError);
  assert.throws(() => toonRamp(0.5, 1.5), TypeError);
  assert.throws(() => toonRamp(0.5, '4'), TypeError);
  assert.throws(() => toonRamp(0.5, 4, null), TypeError);
  assert.throws(() => toonRamp(0.5, 4, []), TypeError);
  assert.throws(() => toonRamp(0.5, 4, { threshold: -0.1 }), TypeError);
  assert.throws(() => toonRamp(0.5, 4, { threshold: 1 }), TypeError);
  assert.throws(() => toonRamp(0.5, 4, { threshold: Number.NaN }), TypeError);
  assert.throws(() => toonRamp(0.5, 4, { threshold: '0.2' }), TypeError);
});

test('rimLight returns a normalized fresnel rim highlight', () => {
  close(rimLight([0, 1, 0], [1, 0, 0]), 0.35);
  close(rimLight([0, 1, 0], [1, 0, 0], { strength: 1 }), 1);
  close(rimLight([0, 1, 0], [1, 0, 0], { strength: 0.8 }), 0.8);
  close(rimLight([0, 1, 0], [1, 0, 0], { power: 1, strength: 0.5 }), 0.5);
  close(rimLight([0, 1, 0], [1, 0, 0], { strength: 2 }), 1);
  assert.equal(rimLight([0, 1, 0], [0, 2, 0]), 0);
  assert.equal(rimLight([0, 1, 0], [0, -1, 0]), 0);
  assert.equal(rimLight([0, 1, 0], [1, 0, 0], { strength: 0 }), 0);
  close(
    rimLight([1, 0, 0], [1, 1, 0], { power: 2, strength: 1 }),
    Math.pow(1 - 1 / Math.sqrt(2), 2),
  );

  assert.throws(() => rimLight([0, 0, 0], [1, 0, 0]), TypeError);
  assert.throws(() => rimLight([0, 1, 0], [0, 0, 0]), TypeError);
  assert.throws(() => rimLight([0, 1], [1, 0, 0]), TypeError);
  assert.throws(() => rimLight('normal', [1, 0, 0]), TypeError);
  assert.throws(() => rimLight([0, 1, 0], [1, 0, 0], null), TypeError);
  assert.throws(() => rimLight([0, 1, 0], [1, 0, 0], []), TypeError);
  assert.throws(() => rimLight([0, 1, 0], [1, 0, 0], { power: 0 }), TypeError);
  assert.throws(() => rimLight([0, 1, 0], [1, 0, 0], { power: -1 }), TypeError);
  assert.throws(() => rimLight([0, 1, 0], [1, 0, 0], { power: Number.NaN }), TypeError);
  assert.throws(() => rimLight([0, 1, 0], [1, 0, 0], { strength: -0.1 }), TypeError);
  assert.throws(() => rimLight([0, 1, 0], [1, 0, 0], { strength: Number.NaN }), TypeError);
  assert.throws(() => rimLight([0, Number.NaN, 0], [1, 0, 0]), TypeError);
});

test('createToonRig eases rim strength toward a target and caps large deltas', () => {
  const rig = createToonRig({ rimStrength: 0.2, speed: 4 });
  assert.equal(rig.rimStrength, 0.2);
  assert.equal(rig.target, 0.2);
  assert.equal(rig.staticRimStrength, 0.2);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.bands, 5);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.enabled, true);
  assert.equal(rig.speed, 4);
  assert.equal(rig.rimPower, 3);
  assert.equal(rig.shadowThreshold, 0.2);
  assert.equal(rig.setTarget(0.8), 0.8);

  const first = rig.update(1 / 60);
  assert.ok(first > 0.2 && first < 0.8);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 0.8);
  assert.equal(rig.rimStrength, second);
  assert.equal(rig.update(0), second);

  const big = createToonRig({ rimStrength: 0.2, speed: 4 });
  big.setTarget(0.8);
  const reference = createToonRig({ rimStrength: 0.2, speed: 4 });
  reference.setTarget(0.8);
  close(big.update(5), reference.update(0.05), 1e-12);

  const defaults = createToonRig();
  assert.equal(defaults.rimStrength, 0.35);
  assert.equal(defaults.staticRimStrength, 0.35);
  assert.equal(createToonRig({ staticRimStrength: 0.9 }).staticRimStrength, 0.9);
  assert.equal(createToonRig({ rimStrength: 2 }).rimStrength, 1);
  assert.equal(createToonRig({ rimStrength: 0.2 }).setTarget(1.5), 1);

  assert.throws(() => createToonRig(null), TypeError);
  assert.throws(() => createToonRig([]), TypeError);
  assert.throws(() => createToonRig({ rimStrength: -1 }), TypeError);
  assert.throws(() => createToonRig({ rimStrength: '0.5' }), TypeError);
  assert.throws(() => createToonRig({ rimStrength: Number.NaN }), TypeError);
  assert.throws(() => createToonRig({ staticRimStrength: Number.NaN }), TypeError);
  assert.throws(() => createToonRig({ speed: 0 }), TypeError);
  assert.throws(() => createToonRig({ rimPower: 0 }), TypeError);
  assert.throws(() => createToonRig({ shadowThreshold: -1 }), TypeError);
  assert.throws(() => createToonRig({ shadowThreshold: 1 }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, undefined, null), TypeError);
  assert.throws(() => rig.setTarget('0.5'), TypeError);
  assert.throws(() => rig.setTarget(Number.NaN), TypeError);
  assert.throws(() => rig.setTarget(-1), TypeError);
});

test('createToonRig holds the static tone under reduced motion and switches tiers', () => {
  const rig = createToonRig({ rimStrength: 0.2, staticRimStrength: 0.9, speed: 4 });
  rig.setTarget(0.8);
  assert.equal(rig.update(0.05, undefined, { reducedMotion: true }), 0.9);
  assert.equal(rig.rimStrength, 0.9);
  assert.equal(rig.target, 0.8);
  const resumed = rig.update(0.05, undefined, { reducedMotion: false });
  assert.ok(resumed < 0.9 && resumed > 0.8);

  rig.update(0.016, undefined, { tier: 'low' });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.bands, 3);
  assert.equal(rig.resolutionScale, 0.25);
  assert.deepEqual(rig.setTier('medium'), {
    quality: 'medium',
    bands: 4,
    rimPower: 2.5,
    rimStrength: 0.25,
    shadowThreshold: 0.3,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.equal(rig.setTier('static').quality, 'low');
  const defaults = createToonRig({ rimStrength: 0.4 });
  assert.equal(defaults.staticRimStrength, 0.4);
  defaults.setTarget(0.9);
  assert.equal(defaults.update(1, 0.9, { reducedMotion: true }), 0.4);
});

test('createToonRig ramp, rim and snippet follow the current tier and settings', () => {
  const rig = createToonRig({
    rimStrength: 0.25,
    tier: 'medium',
    rimPower: 2,
    shadowThreshold: 0.3,
  });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.bands, 4);
  assert.equal(rig.resolutionScale, 0.375);
  assert.equal(rig.rimPower, 2);
  assert.equal(rig.shadowThreshold, 0.3);

  close(rig.ramp(0.5), 0.5);
  assert.equal(rig.ramp(0.3), 0);
  close(rig.ramp(0.5, { bands: 2 }), 0.5);
  close(rig.ramp(0.5, { threshold: 0 }), 0.5);
  close(rig.ramp(0.4, { bands: 2, threshold: 0 }), 0.5);

  close(rig.rim([0, 1, 0], [1, 0, 0]), 0.25);
  close(rig.rim([1, 0, 0], [1, 1, 0]), 0.25 * Math.pow(1 - 1 / Math.sqrt(2), 2));
  close(rig.rim([0, 1, 0], [1, 0, 0], { strength: 0.8 }), 0.8);
  close(rig.rim([0, 1, 0], [1, 0, 0], { power: 1, strength: 0.5 }), 0.5);

  const snippet = rig.snippet();
  assert.equal(snippet.name, 'toon');
  assert.deepEqual(snippet.defines, { BANDS: 4 });
  assert.equal(snippet.bands, 4);
  assert.equal(snippet.resolutionScale, 0.375);
  assert.equal(snippet.uniforms.uRimStrength.value, 0.25);
  assert.equal(snippet.uniforms.uRimPower.value, 2);
  assert.equal(snippet.uniforms.uShadowThreshold.value, 0.3);

  rig.update(0.05, 0.6);
  const live = rig.rimStrength;
  assert.ok(live > 0.25 && live < 0.6);
  assert.equal(rig.snippet().uniforms.uRimStrength.value, live);

  rig.setTier('low');
  const low = rig.snippet();
  assert.deepEqual(low.defines, { BANDS: 3 });
  assert.equal(low.bands, 3);
  assert.equal(low.resolutionScale, 0.25);
  assert.equal(rig.snippet({ tier: 'high' }).defines.BANDS, 5);
  assert.equal(rig.snippet({ rimPower: 4 }).uniforms.uRimPower.value, 4);
  assert.equal(rig.snippet({ rimStrength: 0.9 }).uniforms.uRimStrength.value, 0.9);

  assert.throws(() => rig.ramp('0.5'), TypeError);
  assert.throws(() => rig.ramp(0.5, null), TypeError);
  assert.throws(() => rig.ramp(0.5, []), TypeError);
  assert.throws(() => rig.ramp(0.5, { bands: 0 }), TypeError);
  assert.throws(() => rig.rim([0, 1, 0], [0, 0, 0]), TypeError);
  assert.throws(() => rig.rim('normal', [1, 0, 0]), TypeError);
  assert.throws(() => rig.rim([0, 1, 0], [1, 0, 0], null), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.snippet([]), TypeError);
  assert.throws(() => rig.snippet({ rimPower: 0 }), TypeError);
  assert.throws(() => rig.snippet({ rimStrength: -1 }), TypeError);
});

test('toonSnippet is MIT, hash-pinned and wired for tiered cel shading', () => {
  assert.equal(TOON_GLSL_SHA256, hashOf(TOON_GLSL));
  const snippet = toonSnippet();
  assert.equal(snippet.name, 'toon');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, TOON_GLSL_SHA256);
  assert.equal(hashOf(snippet.fragment), snippet.sha256);
  assert.deepEqual(snippet.defines, { BANDS: 5 });
  assert.equal(snippet.bands, 5);
  assert.equal(snippet.rimPower, 3);
  assert.equal(snippet.rimStrength, 0.35);
  assert.equal(snippet.shadowThreshold, 0.2);
  assert.equal(snippet.resolutionScale, 0.5);
  assert.equal(snippet.uniforms.uShadowThreshold.value, 0.2);
  assert.equal(snippet.uniforms.uRimStrength.value, 0.35);
  assert.equal(snippet.uniforms.uRimPower.value, 3);
  assert.deepEqual(snippet.uniforms.uBaseColor.value, [1, 1, 1]);
  assert.deepEqual(snippet.uniforms.uRimColor.value, [1, 1, 1]);
  assert.deepEqual(snippet.uniforms.uLightDir.value, [0, 1, 0]);
  assert.deepEqual(snippet.uniforms.uNormal.value, [0, 1, 0]);
  assert.deepEqual(snippet.uniforms.uViewDir.value, [0, 0, 1]);
  assert.match(snippet.fragment, /MIT License/);
  assert.match(snippet.fragment, /uniform float uShadowThreshold;/);
  assert.match(snippet.fragment, /uniform float uRimStrength;/);
  assert.match(snippet.fragment, /uniform float uRimPower;/);
  assert.match(snippet.fragment, /uniform vec3 uBaseColor;/);
  assert.match(snippet.fragment, /uniform vec3 uRimColor;/);
  assert.match(snippet.fragment, /uniform vec3 uLightDir;/);
  assert.match(snippet.fragment, /uniform vec3 uNormal;/);
  assert.match(snippet.fragment, /uniform vec3 uViewDir;/);
  assert.match(snippet.fragment, /float toonRamp\(float ndotl\)/);
  assert.match(snippet.fragment, /float rimLight\(vec3 n, vec3 v\)/);
  assert.match(snippet.fragment, /float\(BANDS\)/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(shade, 1\.0\);/);

  const low = toonSnippet({
    tier: 'low',
    bands: 2,
    rimPower: 4.5,
    rimStrength: 0.6,
    shadowThreshold: 0.15,
    baseColor: [0.2, 0.4, 0.6],
    rimColor: [0.9, 0.1, 0.3],
    lightDir: [-1, 0, 0],
    normal: [0, 1, 0],
    viewDir: [0, 0, -2],
  });
  assert.deepEqual(low.defines, { BANDS: 2 });
  assert.equal(low.bands, 2);
  assert.equal(low.rimPower, 4.5);
  assert.equal(low.rimStrength, 0.6);
  assert.equal(low.shadowThreshold, 0.15);
  assert.equal(low.resolutionScale, 0.25);
  assert.deepEqual(low.uniforms.uBaseColor.value, [0.2, 0.4, 0.6]);
  assert.deepEqual(low.uniforms.uRimColor.value, [0.9, 0.1, 0.3]);
  assert.deepEqual(low.uniforms.uLightDir.value, [-1, 0, 0]);
  assert.deepEqual(low.uniforms.uNormal.value, [0, 1, 0]);
  assert.deepEqual(low.uniforms.uViewDir.value, [0, 0, -2]);

  const medium = toonSnippet({ tier: 'medium' });
  assert.deepEqual(medium.defines, { BANDS: 4 });
  assert.equal(medium.resolutionScale, 0.375);
  assert.equal(medium.rimPower, 2.5);
  assert.equal(medium.shadowThreshold, 0.3);
  assert.equal(toonSnippet({ rimStrength: 3 }).uniforms.uRimStrength.value, 1);
  assert.equal(toonSnippet({ shadowThreshold: 0 }).uniforms.uShadowThreshold.value, 0);
  assert.deepEqual(toonSnippet({ baseColor: [1.5, 0, 0] }).uniforms.uBaseColor.value, [1, 0, 0]);
  assert.deepEqual(toonSnippet({ rimColor: [0, 2, 0] }).uniforms.uRimColor.value, [0, 1, 0]);

  const uniformRef = snippet.uniforms.uRimPower;
  snippet.update(0.016, {
    rimStrength: 0.5,
    rimPower: 5,
    shadowThreshold: 0.35,
    baseColor: [0, 0.5, 1],
    rimColor: [1, 0.5, 0],
    lightDir: [1, 0, 0],
    normal: [0, 0, 1],
    viewDir: [1, -1, 0],
  });
  assert.equal(snippet.uniforms.uRimPower, uniformRef);
  assert.equal(snippet.uniforms.uRimStrength.value, 0.5);
  assert.equal(snippet.uniforms.uRimPower.value, 5);
  assert.equal(snippet.uniforms.uShadowThreshold.value, 0.35);
  assert.deepEqual(snippet.uniforms.uBaseColor.value, [0, 0.5, 1]);
  assert.deepEqual(snippet.uniforms.uRimColor.value, [1, 0.5, 0]);
  assert.deepEqual(snippet.uniforms.uLightDir.value, [1, 0, 0]);
  assert.deepEqual(snippet.uniforms.uNormal.value, [0, 0, 1]);
  assert.deepEqual(snippet.uniforms.uViewDir.value, [1, -1, 0]);
  assert.equal(snippet.update(0, null), undefined);
  assert.equal(snippet.update(0, {}), undefined);

  assert.throws(() => toonSnippet(null), TypeError);
  assert.throws(() => toonSnippet([]), TypeError);
  assert.throws(() => toonSnippet({ bands: 0 }), TypeError);
  assert.throws(() => toonSnippet({ bands: 1.5 }), TypeError);
  assert.throws(() => toonSnippet({ rimPower: 0 }), TypeError);
  assert.throws(() => toonSnippet({ rimStrength: -1 }), TypeError);
  assert.throws(() => toonSnippet({ shadowThreshold: -0.1 }), TypeError);
  assert.throws(() => toonSnippet({ shadowThreshold: 1 }), TypeError);
  assert.throws(() => toonSnippet({ baseColor: [1] }), TypeError);
  assert.throws(() => toonSnippet({ baseColor: [0, 0, -1] }), TypeError);
  assert.throws(() => toonSnippet({ rimColor: 'rim' }), TypeError);
  assert.throws(() => toonSnippet({ lightDir: [0, 0, 0] }), TypeError);
  assert.throws(() => toonSnippet({ normal: [1, 2] }), TypeError);
  assert.throws(() => toonSnippet({ viewDir: 'view' }), TypeError);
  assert.throws(() => snippet.update(0, { rimStrength: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { rimPower: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { shadowThreshold: 1 }), TypeError);
  assert.throws(() => snippet.update(0, { baseColor: [1, 2] }), TypeError);
  assert.throws(() => snippet.update(0, { rimColor: [0, -1, 0] }), TypeError);
  assert.throws(() => snippet.update(0, { lightDir: [0, 0, 0] }), TypeError);
  assert.throws(() => snippet.update(0, { normal: [0, 0, 0] }), TypeError);
  assert.throws(() => snippet.update(0, { viewDir: [0, 0, 0] }), TypeError);
});

test('the toon module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/toon/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
