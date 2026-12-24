import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CLOUDS_GLSL,
  CLOUDS_GLSL_SHA256,
  cloudDensity,
  cloudSettings,
  cloudsSnippet,
  createCloudRig,
  resolveCloudsTier,
  sunScatter,
} from '../src/clouds/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveCloudsTier maps tiers to stable octave, layer and step budgets', () => {
  assert.deepEqual(resolveCloudsTier(), {
    quality: 'high',
    octaves: 5,
    layers: 3,
    maxSteps: 48,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.deepEqual(resolveCloudsTier('medium'), {
    quality: 'medium',
    octaves: 3,
    layers: 2,
    maxSteps: 24,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.deepEqual(resolveCloudsTier('low'), {
    quality: 'low',
    octaves: 1,
    layers: 1,
    maxSteps: 12,
    resolutionScale: 0.25,
    enabled: true,
  });
  assert.equal(resolveCloudsTier({ tier: 'medium' }).octaves, 3);
  assert.equal(resolveCloudsTier({ quality: 'low' }).layers, 1);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveCloudsTier(tier).quality, 'low');
  }
  assert.equal(resolveCloudsTier('unknown').quality, 'high');
  assert.notEqual(resolveCloudsTier('high'), resolveCloudsTier('high'));
});

test('cloudSettings validates and clamps the cloud descriptor', () => {
  assert.deepEqual(cloudSettings(), {
    coverage: 0.5,
    density: 0.6,
    scale: 4,
    speed: 0.15,
    offset: [0, 0],
    sun: [0.4, 0.6, 0.2],
    brightness: 0.8,
  });
  assert.deepEqual(cloudSettings({
    coverage: 2,
    density: 3,
    scale: 1000,
    speed: -1,
    offset: [200, -200],
    sun: [2, -2, 0.5],
    brightness: 4,
  }), {
    coverage: 1,
    density: 1,
    scale: 100,
    speed: 0,
    offset: [100, -100],
    sun: [1, -1, 0.5],
    brightness: 1,
  });
  assert.deepEqual(cloudSettings({ scale: 0, speed: 500, coverage: -1, density: -1, brightness: -1 }), {
    coverage: 0,
    density: 0,
    scale: 0.01,
    speed: 100,
    offset: [0, 0],
    sun: [0.4, 0.6, 0.2],
    brightness: 0,
  });

  assert.throws(() => cloudSettings(null), TypeError);
  assert.throws(() => cloudSettings([]), TypeError);
  assert.throws(() => cloudSettings({ coverage: '0.5' }), TypeError);
  assert.throws(() => cloudSettings({ coverage: Number.NaN }), TypeError);
  assert.throws(() => cloudSettings({ density: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => cloudSettings({ scale: '4' }), TypeError);
  assert.throws(() => cloudSettings({ speed: Number.NaN }), TypeError);
  assert.throws(() => cloudSettings({ offset: 'sky' }), TypeError);
  assert.throws(() => cloudSettings({ offset: [1] }), TypeError);
  assert.throws(() => cloudSettings({ offset: [1, '0'] }), TypeError);
  assert.throws(() => cloudSettings({ sun: [1, 0] }), TypeError);
  assert.throws(() => cloudSettings({ sun: [1, 0, '0'] }), TypeError);
  assert.throws(() => cloudSettings({ brightness: '0.5' }), TypeError);
  assert.throws(() => cloudSettings({ brightness: Number.NaN }), TypeError);
});

test('cloudDensity returns a bounded deterministic layered field', () => {
  assert.equal(cloudDensity({ coverage: 0 }, [0.3, 0.7]), 0);
  assert.equal(cloudDensity({ density: 0 }, [0.3, 0.7]), 0);
  close(cloudDensity({ coverage: 1, density: 1 }, [0.3, 0.7]), 1);
  const sample = cloudDensity({}, [0, 0.2]);
  assert.ok(sample > 0 && sample < 1);
  assert.equal(cloudDensity({}, [0, 0.2]), sample);
  assert.equal(cloudDensity({}, [0, 0.2]), cloudDensity({}, [0, 0.2]));

  for (let i = 0; i < 12; i += 1) {
    for (let j = 0; j < 12; j += 1) {
      const density = cloudDensity({}, [i / 12, j / 12]);
      assert.ok(density >= 0 && density <= 1, `${density} stays in [0, 1]`);
    }
  }

  close(
    cloudDensity({ offset: [0, 0] }, [0.2, 0.4], 2),
    cloudDensity({ offset: [0.3, 0] }, [0.2, 0.4], 0),
  );
  assert.notEqual(cloudDensity({ offset: [0, 0] }, [0.2, 0.4], 2), cloudDensity({}, [0.2, 0.4]));
  assert.equal(cloudDensity({}, [0.2, 0.4], 0), cloudDensity({}, [0.2, 0.4]));

  assert.throws(() => cloudDensity(null), TypeError);
  assert.throws(() => cloudDensity({}, 'uv'), TypeError);
  assert.throws(() => cloudDensity({}, [0.2]), TypeError);
  assert.throws(() => cloudDensity({}, [0.2, '0.4']), TypeError);
  assert.throws(() => cloudDensity({}, [0.2, 0.4], '2'), TypeError);
  assert.throws(() => cloudDensity({}, [0.2, 0.4], Number.NaN), TypeError);
});

test('sunScatter returns clamped forward scatter scaled by sun elevation and brightness', () => {
  const settings = { sun: [0, 1, 0], brightness: 1 };
  close(sunScatter(settings, 1), 1);
  close(sunScatter(settings, 2), 1);
  close(sunScatter(settings, -2), sunScatter(settings, -1));
  close(sunScatter(settings, 0), 0.04035260826882558);
  close(sunScatter(settings, -1), 0.015625);
  assert.ok(sunScatter(settings, 1) > sunScatter(settings, 0.5));
  assert.ok(sunScatter(settings, 0.5) > sunScatter(settings, 0));
  assert.ok(sunScatter(settings, 0) > sunScatter(settings, -1));
  assert.equal(sunScatter({ sun: [0, 0, 0], brightness: 1 }, 1), 0);
  assert.equal(sunScatter({ sun: [0, -1, 0], brightness: 1 }, 1), 0);
  assert.equal(sunScatter({ sun: [0, 1, 0], brightness: 0 }, 1), 0);
  close(sunScatter({ sun: [0, 1, 0], brightness: 0.5 }, 1), 0.5);

  assert.throws(() => sunScatter(null), TypeError);
  assert.throws(() => sunScatter([], 1), TypeError);
  assert.throws(() => sunScatter(settings, '1'), TypeError);
  assert.throws(() => sunScatter(settings, Number.NaN), TypeError);
  assert.throws(() => sunScatter({ sun: [0, 1] }, 1), TypeError);
});

test('createCloudRig eases coverage toward a target and caps large deltas', () => {
  const rig = createCloudRig({ coverage: 0.2, staticCoverage: 0.1, ease: 4 });
  assert.equal(rig.coverage, 0.2);
  assert.equal(rig.target, 0.2);
  assert.equal(rig.staticCoverage, 0.1);
  assert.equal(rig.ease, 4);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.octaves, 5);
  assert.equal(rig.layers, 3);
  assert.equal(rig.maxSteps, 48);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.enabled, true);
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0.2 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.coverage, second);
  assert.equal(rig.update(0), second);

  const capped = createCloudRig({ coverage: 0.2, ease: 4 });
  capped.setTarget(1);
  const big = capped.update(10);
  const small = createCloudRig({ coverage: 0.2, ease: 4 });
  small.setTarget(1);
  close(big, small.update(0.05));

  assert.equal(createCloudRig({ coverage: 2 }).coverage, 1);
  assert.equal(createCloudRig().coverage, 0.5);
  assert.deepEqual(rig.settings(), {
    coverage: 0.5,
    density: 0.6,
    scale: 4,
    speed: 0.15,
    offset: [0, 0],
    sun: [0.4, 0.6, 0.2],
    brightness: 0.8,
  });

  close(rig.density([0.2, 0.4], 1), cloudDensity({ ...rig.settings(), coverage: second }, [0.2, 0.4], 1));
  close(rig.scatter(1), sunScatter({ ...rig.settings(), coverage: second }, 1));
  close(rig.density([0.2, 0.4], 1, { density: 0.25 }), cloudDensity({ ...rig.settings(), coverage: second, density: 0.25 }, [0.2, 0.4], 1));

  assert.throws(() => createCloudRig(null), TypeError);
  assert.throws(() => createCloudRig([]), TypeError);
  assert.throws(() => createCloudRig({ coverage: -1 }), TypeError);
  assert.throws(() => createCloudRig({ coverage: '0.5' }), TypeError);
  assert.throws(() => createCloudRig({ coverage: Number.NaN }), TypeError);
  assert.throws(() => createCloudRig({ staticCoverage: -1 }), TypeError);
  assert.throws(() => createCloudRig({ ease: 0 }), TypeError);
  assert.throws(() => createCloudRig({ ease: '4' }), TypeError);
  assert.throws(() => createCloudRig({ settings: null }), TypeError);
  assert.throws(() => createCloudRig({ settings: { density: '0.5' } }), TypeError);
  assert.throws(() => createCloudRig({ settings: { sun: [1, 0] } }), TypeError);
  assert.throws(() => rig.setTarget(-1), TypeError);
  assert.throws(() => rig.setTarget('1'), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.setSettings({ offset: [1] }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0, 1, []), TypeError);
  assert.throws(() => rig.density('uv'), TypeError);
  assert.throws(() => rig.density([0.2, 0.4], 0, null), TypeError);
  assert.throws(() => rig.scatter(1, null), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('createCloudRig holds the static sky under reduced motion and switches tiers', () => {
  const rig = createCloudRig({ coverage: 0.8, staticCoverage: 0.25, settings: { density: 0.4, sun: [0, 1, 0] } });
  rig.setTarget(1);
  assert.equal(rig.update(1 / 60, null, { reducedMotion: true }), 0.25);
  assert.equal(rig.coverage, 0.25);
  assert.equal(rig.update(1 / 60, 1, { reducedMotion: true }), 0.25);

  const normal = rig.update(1 / 60);
  assert.ok(normal > 0.25);

  const budgets = rig.setTier('low');
  assert.deepEqual(budgets, resolveCloudsTier('low'));
  assert.equal(rig.tier, 'low');
  assert.equal(rig.octaves, 1);
  assert.equal(rig.layers, 1);
  assert.equal(rig.maxSteps, 12);
  assert.equal(rig.resolutionScale, 0.25);
  assert.deepEqual(rig.snippet().defines, { CLOUD_OCTAVES: 1, CLOUD_LAYERS: 1, CLOUD_STEPS: 12 });

  rig.update(1 / 60, 0.5, { tier: 'medium' });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.octaves, 3);
  assert.equal(rig.layers, 2);
  assert.equal(rig.resolutionScale, 0.375);

  const updated = rig.setSettings({ density: 0.75, scale: 2, speed: 0.5, offset: [1, -1], sun: [1, 1, 0], brightness: 0.6 });
  assert.equal(updated.density, 0.75);
  assert.equal(updated.scale, 2);
  assert.equal(updated.speed, 0.5);
  assert.deepEqual(updated.offset, [1, -1]);
  assert.deepEqual(updated.sun, [1, 1, 0]);
  assert.equal(updated.brightness, 0.6);
  const copied = rig.settings();
  copied.offset[0] = 9;
  copied.sun[0] = -1;
  assert.equal(rig.settings().offset[0], 1);
  assert.equal(rig.settings().sun[0], 1);
  close(rig.scatter(1), sunScatter({ ...rig.settings(), coverage: rig.coverage }, 1));
  const overridden = rig.scatter(1, { sun: [0, 0, 0] });
  assert.equal(overridden, 0);

  rig.update(1 / 60, null, { settings: { density: 0.3, speed: 0 } });
  assert.equal(rig.settings().density, 0.3);
  assert.equal(rig.settings().speed, 0);
});

test('createCloudRig wires snippet helpers to its state', () => {
  const rig = createCloudRig({
    tier: 'medium',
    coverage: 0.4,
    settings: { density: 0.7, scale: 2, speed: 0.3, offset: [1, 2], sun: [0, 1, 0], brightness: 0.5 },
  });
  const snippet = rig.snippet();
  assert.equal(snippet.name, 'clouds');
  assert.equal(snippet.coverage, 0.4);
  assert.equal(snippet.density, 0.7);
  assert.equal(snippet.scale, 2);
  assert.equal(snippet.speed, 0.3);
  assert.deepEqual(snippet.offset, [1, 2]);
  assert.deepEqual(snippet.sun, [0, 1, 0]);
  assert.equal(snippet.brightness, 0.5);
  assert.deepEqual(snippet.defines, { CLOUD_OCTAVES: 3, CLOUD_LAYERS: 2, CLOUD_STEPS: 24 });
  assert.equal(snippet.uniforms.uCoverage.value, 0.4);
  assert.equal(snippet.uniforms.uDensity.value, 0.7);
  assert.equal(snippet.uniforms.uScale.value, 2);
  assert.equal(snippet.uniforms.uSpeed.value, 0.3);
  assert.deepEqual(snippet.uniforms.uOffset.value, [1, 2]);
  assert.deepEqual(snippet.uniforms.uSun.value, [0, 1, 0]);
  assert.equal(snippet.uniforms.uBrightness.value, 0.5);
  assert.equal(snippet.uniforms.uTime.value, 0);

  const overridden = rig.snippet({ coverage: 0.9, time: 3 });
  assert.equal(overridden.coverage, 0.9);
  assert.equal(overridden.uniforms.uTime.value, 3);
  assert.equal(overridden.density, 0.7);
});

test('cloudsSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(CLOUDS_GLSL_SHA256, hashOf(CLOUDS_GLSL));
  assert.match(CLOUDS_GLSL, /MIT License/);
  const snippet = cloudsSnippet();
  assert.equal(snippet.name, 'clouds');
  assert.equal(snippet.fragment, CLOUDS_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, CLOUDS_GLSL_SHA256);
  assert.deepEqual(snippet.defines, { CLOUD_OCTAVES: 5, CLOUD_LAYERS: 3, CLOUD_STEPS: 48 });
  assert.equal(snippet.octaves, 5);
  assert.equal(snippet.layers, 3);
  assert.equal(snippet.maxSteps, 48);
  assert.equal(snippet.resolutionScale, 0.5);
  assert.equal(snippet.coverage, 0.5);
  assert.equal(snippet.density, 0.6);
  assert.equal(snippet.scale, 4);
  assert.equal(snippet.speed, 0.15);
  assert.deepEqual(snippet.offset, [0, 0]);
  assert.deepEqual(snippet.sun, [0.4, 0.6, 0.2]);
  assert.equal(snippet.brightness, 0.8);
  assert.equal(snippet.uniforms.uTime.value, 0);
  assert.equal(snippet.uniforms.uCoverage.value, 0.5);
  assert.equal(snippet.uniforms.uDensity.value, 0.6);
  assert.equal(snippet.uniforms.uScale.value, 4);
  assert.equal(snippet.uniforms.uSpeed.value, 0.15);
  assert.deepEqual(snippet.uniforms.uOffset.value, [0, 0]);
  assert.deepEqual(snippet.uniforms.uSun.value, [0.4, 0.6, 0.2]);
  assert.equal(snippet.uniforms.uBrightness.value, 0.8);

  assert.match(snippet.fragment, /uniform float uTime;/);
  assert.match(snippet.fragment, /uniform float uCoverage;/);
  assert.match(snippet.fragment, /uniform float uDensity;/);
  assert.match(snippet.fragment, /uniform float uScale;/);
  assert.match(snippet.fragment, /uniform float uSpeed;/);
  assert.match(snippet.fragment, /uniform vec2 uOffset;/);
  assert.match(snippet.fragment, /uniform vec3 uSun;/);
  assert.match(snippet.fragment, /uniform float uBrightness;/);
  assert.match(snippet.fragment, /varying vec2 vUv;/);
  assert.match(snippet.fragment, /for \(int i = 0; i < CLOUD_OCTAVES; i \+= 1\)/);
  assert.match(snippet.fragment, /smoothstep\(1\.0 - uCoverage, 1\.25 - uCoverage, field\) \* uDensity/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(lit, cover\);/);

  const low = cloudsSnippet({
    tier: 'low',
    time: 5,
    coverage: 2,
    density: 2,
    scale: 0,
    speed: -1,
    offset: [200, -200],
    sun: [2, -2, 0.5],
    brightness: 2,
  });
  assert.deepEqual(low.defines, { CLOUD_OCTAVES: 1, CLOUD_LAYERS: 1, CLOUD_STEPS: 12 });
  assert.equal(low.octaves, 1);
  assert.equal(low.layers, 1);
  assert.equal(low.maxSteps, 12);
  assert.equal(low.resolutionScale, 0.25);
  assert.equal(low.coverage, 1);
  assert.equal(low.density, 1);
  assert.equal(low.scale, 0.01);
  assert.equal(low.speed, 0);
  assert.deepEqual(low.offset, [100, -100]);
  assert.deepEqual(low.sun, [1, -1, 0.5]);
  assert.equal(low.brightness, 1);
  assert.equal(low.uniforms.uTime.value, 5);

  const medium = cloudsSnippet({ tier: 'medium', coverage: 0.25 });
  assert.deepEqual(medium.defines, { CLOUD_OCTAVES: 3, CLOUD_LAYERS: 2, CLOUD_STEPS: 24 });
  assert.equal(medium.coverage, 0.25);
  assert.equal(cloudsSnippet({ coverage: 3 }).coverage, 1);

  const uniformRef = snippet.uniforms.uCoverage;
  snippet.update(0.016, {
    time: 2,
    coverage: 0.3,
    density: 0.4,
    scale: 2,
    speed: 0.5,
    offset: [0.25, -0.25],
    sun: [0.5, 0.5, 0.5],
    brightness: 0.2,
  });
  assert.equal(snippet.uniforms.uCoverage, uniformRef);
  assert.equal(snippet.uniforms.uTime.value, 2);
  assert.equal(snippet.uniforms.uCoverage.value, 0.3);
  assert.equal(snippet.uniforms.uDensity.value, 0.4);
  assert.equal(snippet.uniforms.uScale.value, 2);
  assert.equal(snippet.uniforms.uSpeed.value, 0.5);
  assert.deepEqual(snippet.uniforms.uOffset.value, [0.25, -0.25]);
  assert.deepEqual(snippet.uniforms.uSun.value, [0.5, 0.5, 0.5]);
  assert.equal(snippet.uniforms.uBrightness.value, 0.2);
  snippet.update(0, { coverage: 2, density: 2, scale: 1000, speed: 500, offset: [200, -200], sun: [2, -2, 0], brightness: 2 });
  assert.equal(snippet.uniforms.uCoverage.value, 1);
  assert.equal(snippet.uniforms.uDensity.value, 1);
  assert.equal(snippet.uniforms.uScale.value, 100);
  assert.equal(snippet.uniforms.uSpeed.value, 100);
  assert.deepEqual(snippet.uniforms.uOffset.value, [100, -100]);
  assert.deepEqual(snippet.uniforms.uSun.value, [1, -1, 0]);
  assert.equal(snippet.uniforms.uBrightness.value, 1);
  assert.equal(snippet.update(0, null), undefined);

  assert.throws(() => cloudsSnippet(null), TypeError);
  assert.throws(() => cloudsSnippet([]), TypeError);
  assert.throws(() => cloudsSnippet({ coverage: '0.5' }), TypeError);
  assert.throws(() => cloudsSnippet({ density: '0.5' }), TypeError);
  assert.throws(() => cloudsSnippet({ scale: '4' }), TypeError);
  assert.throws(() => cloudsSnippet({ speed: '1' }), TypeError);
  assert.throws(() => cloudsSnippet({ offset: [1] }), TypeError);
  assert.throws(() => cloudsSnippet({ sun: [1, 0] }), TypeError);
  assert.throws(() => cloudsSnippet({ brightness: '0.5' }), TypeError);
  assert.throws(() => cloudsSnippet({ time: '1' }), TypeError);
  assert.throws(() => snippet.update(-1, { coverage: 0.5 }), TypeError);
  assert.throws(() => snippet.update(Number.NaN, { coverage: 0.5 }), TypeError);
  assert.throws(() => snippet.update(0, []), TypeError);
  assert.throws(() => snippet.update(0, { time: '1' }), TypeError);
  assert.throws(() => snippet.update(0, { coverage: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { density: '0.5' }), TypeError);
  assert.throws(() => snippet.update(0, { scale: '4' }), TypeError);
  assert.throws(() => snippet.update(0, { speed: '1' }), TypeError);
  assert.throws(() => snippet.update(0, { offset: [1] }), TypeError);
  assert.throws(() => snippet.update(0, { sun: [1, 0] }), TypeError);
  assert.throws(() => snippet.update(0, { brightness: '0.5' }), TypeError);
});

test('the clouds module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/clouds/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
