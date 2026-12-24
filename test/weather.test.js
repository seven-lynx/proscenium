import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  WEATHER_GLSL,
  WEATHER_GLSL_SHA256,
  createWeatherRig,
  gustAt,
  precipitationMix,
  resolveWeatherTier,
  weatherSnippet,
} from '../src/weather/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveWeatherTier maps tiers to stable drop, streak and wind budgets', () => {
  assert.deepEqual(resolveWeatherTier(), {
    quality: 'high',
    drops: 4000,
    streak: 1.0,
    windScale: 1.0,
    resolutionScale: 0.5,
    enabled: true,
  });
  assert.deepEqual(resolveWeatherTier('medium'), {
    quality: 'medium',
    drops: 1500,
    streak: 0.75,
    windScale: 0.75,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.deepEqual(resolveWeatherTier('low'), {
    quality: 'low',
    drops: 500,
    streak: 0.5,
    windScale: 0.5,
    resolutionScale: 0.25,
    enabled: true,
  });
  assert.equal(resolveWeatherTier({ tier: 'medium' }).drops, 1500);
  assert.equal(resolveWeatherTier({ quality: 'low' }).windScale, 0.5);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveWeatherTier(tier).quality, 'low');
  }
  assert.equal(resolveWeatherTier('unknown').quality, 'high');
  assert.notEqual(resolveWeatherTier('high'), resolveWeatherTier('high'));
});

test('precipitationMix splits intensity into clamped rain and snow weights', () => {
  const mixed = precipitationMix();
  close(mixed.snowShare, 1 / 3);
  close(mixed.rain, 2 / 3);
  close(mixed.snow, 1 / 3);
  assert.deepEqual(precipitationMix(1, 2), { rain: 1, snow: 0, snowShare: 0 });
  assert.deepEqual(precipitationMix(1, -4), { rain: 0, snow: 1, snowShare: 1 });
  assert.deepEqual(precipitationMix(1, 4), { rain: 1, snow: 0, snowShare: 0 });
  const cold = precipitationMix(1, -1);
  close(cold.snowShare, 0.5);
  close(cold.rain, 0.5);
  close(cold.snow, 0.5);
  const damp = precipitationMix(0.5, 0);
  close(damp.rain, 1 / 3);
  close(damp.snow, 1 / 6);
  assert.deepEqual(precipitationMix(0, -1), { rain: 0, snow: 0, snowShare: 0.5 });
  assert.deepEqual(precipitationMix(2, 2), { rain: 1, snow: 0, snowShare: 0 });
  assert.deepEqual(precipitationMix(1, -10), { rain: 0, snow: 1, snowShare: 1 });

  assert.throws(() => precipitationMix(-0.1), TypeError);
  assert.throws(() => precipitationMix('0.5'), TypeError);
  assert.throws(() => precipitationMix(Number.NaN), TypeError);
  assert.throws(() => precipitationMix(Infinity), TypeError);
  assert.throws(() => precipitationMix(1, '0'), TypeError);
  assert.throws(() => precipitationMix(1, Number.NaN), TypeError);
  assert.throws(() => precipitationMix(1, Infinity), TypeError);
  assert.throws(() => precipitationMix(1, null), TypeError);
});

test('gustAt returns a deterministic bounded envelope from detuned sine waves', () => {
  const atZero = 0.4 * Math.sin(1.3);
  close(gustAt(0), 0.5 + 0.25 * atZero);
  assert.equal(gustAt(0), gustAt(0));
  for (const time of [0, 0.5, 1, 2.5, 10, -3]) {
    const value = gustAt(time);
    assert.ok(value >= 0 && value <= 1, `gustAt(${time}) stays in [0, 1]`);
  }
  assert.equal(gustAt(0, { base: 0.2, amplitude: 0 }), 0.2);
  assert.equal(gustAt(0, { base: 1, amplitude: 0 }), 1);
  assert.ok(gustAt(7, { base: 1, amplitude: 1 }) <= 1);
  const phasedWave = 0.6 * Math.sin(Math.PI) + 0.4 * Math.sin(Math.PI * 1.7 + 1.3);
  close(gustAt(0, { base: 0, amplitude: 1, frequency: 1, phase: Math.PI }),
    Math.min(1, Math.max(0, phasedWave)));
  const wave = 0.6 * Math.sin(Math.PI * 2 * 1 * 1 + 0.5)
    + 0.4 * Math.sin(Math.PI * 2 * 1 * 2.3 * 1 + 0.5 * 1.7 + 1.3);
  close(gustAt(1, { base: 0.5, amplitude: 0.25, frequency: 1, phase: 0.5 }), Math.min(1, Math.max(0, 0.5 + 0.25 * wave)));
  assert.ok(gustAt(1, { frequency: 0.25 }) !== gustAt(1, { frequency: 1 }));

  assert.throws(() => gustAt(Number.NaN), TypeError);
  assert.throws(() => gustAt(Infinity), TypeError);
  assert.throws(() => gustAt('0'), TypeError);
  assert.throws(() => gustAt(null), TypeError);
  assert.throws(() => gustAt(0, null), TypeError);
  assert.throws(() => gustAt(0, []), TypeError);
  assert.throws(() => gustAt(0, { base: -0.1 }), TypeError);
  assert.throws(() => gustAt(0, { amplitude: -0.1 }), TypeError);
  assert.throws(() => gustAt(0, { frequency: 0 }), TypeError);
  assert.throws(() => gustAt(0, { frequency: -1 }), TypeError);
  assert.throws(() => gustAt(0, { phase: Number.NaN }), TypeError);
  assert.throws(() => gustAt(0, { base: '0.5' }), TypeError);
});

test('createWeatherRig eases intensity toward a target and caps large deltas', () => {
  const rig = createWeatherRig({ intensity: 0.2, speed: 4 });
  assert.equal(rig.intensity, 0.2);
  assert.equal(rig.target, 0.2);
  assert.equal(rig.staticIntensity, 0.2);
  assert.equal(rig.tier, 'high');
  assert.equal(rig.drops, 4000);
  assert.equal(rig.streak, 1.0);
  assert.equal(rig.windScale, 1.0);
  assert.equal(rig.resolutionScale, 0.5);
  assert.equal(rig.enabled, true);
  assert.equal(rig.speed, 4);
  assert.equal(rig.temperature, 0);
  assert.deepEqual(rig.wind, [1, 0, 0]);
  assert.equal(rig.setTarget(1), 1);

  const first = rig.update(1 / 60);
  assert.ok(first > 0.2 && first < 1);
  const second = rig.update(1 / 60);
  assert.ok(second > first && second < 1);
  assert.equal(rig.intensity, second);
  assert.equal(rig.update(0), second);

  const big = createWeatherRig({ intensity: 0.2, speed: 4 });
  big.setTarget(1);
  const reference = createWeatherRig({ intensity: 0.2, speed: 4 });
  reference.setTarget(1);
  close(big.update(5), reference.update(0.05), 1e-12);

  const defaults = createWeatherRig();
  assert.equal(defaults.intensity, 0.5);
  assert.equal(defaults.target, 0.5);
  assert.equal(defaults.staticIntensity, 0.5);
  assert.equal(createWeatherRig({ staticIntensity: 0.8 }).staticIntensity, 0.8);
  assert.equal(createWeatherRig({ staticIntensity: null }).staticIntensity, 0.5);
  assert.equal(createWeatherRig({ intensity: 2 }).intensity, 1);
  assert.equal(createWeatherRig({ intensity: 0.5 }).setTarget(2), 1);

  assert.throws(() => createWeatherRig(null), TypeError);
  assert.throws(() => createWeatherRig([]), TypeError);
  assert.throws(() => createWeatherRig({ intensity: -0.1 }), TypeError);
  assert.throws(() => createWeatherRig({ intensity: '0.5' }), TypeError);
  assert.throws(() => createWeatherRig({ staticIntensity: -1 }), TypeError);
  assert.throws(() => createWeatherRig({ speed: 0 }), TypeError);
  assert.throws(() => createWeatherRig({ temperature: Number.NaN }), TypeError);
  assert.throws(() => createWeatherRig({ wind: [1, 0] }), TypeError);
  assert.throws(() => createWeatherRig({ wind: [1, '0', 0] }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update(0.016, undefined, null), TypeError);
  assert.throws(() => rig.update(0.016, undefined, { temperature: '0' }), TypeError);
  assert.throws(() => rig.update(0.016, undefined, { wind: [1, 2] }), TypeError);
  assert.throws(() => rig.setTarget('0.5'), TypeError);
  assert.throws(() => rig.setTarget(Number.NaN), TypeError);
  assert.throws(() => rig.setTarget(-1), TypeError);
});

test('createWeatherRig holds the static intensity under reduced motion and switches tiers', () => {
  const rig = createWeatherRig({ intensity: 0.2, staticIntensity: 0.8, speed: 4 });
  rig.setTarget(1);
  assert.equal(rig.update(0.05, undefined, { reducedMotion: true }), 0.8);
  assert.equal(rig.intensity, 0.8);
  assert.equal(rig.target, 1);
  const resumed = rig.update(0.05, undefined, { reducedMotion: false });
  assert.ok(resumed > 0.8 && resumed < 1);

  rig.update(0.016, undefined, { tier: 'low' });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.drops, 500);
  assert.equal(rig.streak, 0.5);
  assert.equal(rig.windScale, 0.5);
  assert.equal(rig.resolutionScale, 0.25);
  assert.deepEqual(rig.setTier('medium'), {
    quality: 'medium',
    drops: 1500,
    streak: 0.75,
    windScale: 0.75,
    resolutionScale: 0.375,
    enabled: true,
  });
  assert.equal(rig.setTier('static').quality, 'low');
  const defaults = createWeatherRig({ intensity: 0.9 });
  assert.equal(defaults.staticIntensity, 0.9);
  defaults.setTarget(0.1);
  assert.equal(defaults.update(1, 0.1, { reducedMotion: true }), 0.9);
});

test('createWeatherRig update tracks temperature and wind and builds mix and drift', () => {
  const rig = createWeatherRig({ intensity: 1, temperature: 2, wind: [2, 0, 4] });
  assert.deepEqual(rig.mix(), { rain: 1, snow: 0, snowShare: 0 });
  rig.update(0.016, undefined, { temperature: -1, wind: [0.5, 0, -0.5] });
  assert.equal(rig.temperature, -1);
  assert.deepEqual(rig.wind, [0.5, 0, -0.5]);
  const mixed = rig.mix();
  close(mixed.snowShare, 0.5);
  close(mixed.rain, 0.5 * rig.intensity);
  close(mixed.snow, 0.5 * rig.intensity);

  const gust = gustAt(0);
  const drift = rig.drift(0);
  assert.deepEqual(rig.wind, [0.5, 0, -0.5]);
  close(drift[0], 0.5 * gust);
  assert.equal(drift[1], 0);
  close(drift[2], -0.5 * gust);
  assert.equal(rig.gust(0), gust);
  assert.equal(rig.gust(1, { base: 0.2, amplitude: 0 }), 0.2);

  const low = createWeatherRig({ tier: 'low', wind: [2, 0, 4] });
  close(low.drift(0)[0], 2 * 0.5 * gust);
  close(low.drift(0)[2], 4 * 0.5 * gust);
});

test('createWeatherRig snippet follows the current tier and settings', () => {
  const rig = createWeatherRig({
    intensity: 0.75,
    temperature: -2,
    wind: [1, 0.2, -0.4],
    tier: 'medium',
  });
  const snippet = rig.snippet();
  assert.equal(snippet.name, 'weather');
  assert.deepEqual(snippet.defines, { DROPS: 1500 });
  assert.equal(snippet.drops, 1500);
  assert.equal(snippet.streak, 0.75);
  assert.equal(snippet.resolutionScale, 0.375);
  assert.equal(snippet.uniforms.uIntensity.value, 0.75);
  assert.equal(snippet.uniforms.uTemperature.value, -2);
  assert.deepEqual(snippet.uniforms.uWind.value, [1, 0.2, -0.4]);
  assert.equal(snippet.uniforms.uStreak.value, 0.75);

  rig.setTier('low');
  const low = rig.snippet();
  assert.deepEqual(low.defines, { DROPS: 500 });
  assert.equal(low.drops, 500);
  assert.equal(low.streak, 0.5);
  assert.equal(low.resolutionScale, 0.25);
  assert.deepEqual(rig.snippet({ tier: 'high' }).defines, { DROPS: 4000 });
  assert.equal(rig.snippet({ intensity: 0.25 }).uniforms.uIntensity.value, 0.25);
  close(rig.snippet({ opacity: 0.4 }).uniforms.uOpacity.value, 0.4);

  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.snippet([]), TypeError);
  assert.throws(() => rig.snippet({ intensity: -1 }), TypeError);
  assert.throws(() => rig.snippet({ gust: -1 }), TypeError);
  assert.throws(() => rig.snippet({ streak: 0 }), TypeError);
  assert.throws(() => rig.snippet({ wind: [1, 2] }), TypeError);
});

test('weatherSnippet is MIT, hash-pinned and wired for tiered precipitation', () => {
  assert.equal(WEATHER_GLSL_SHA256, hashOf(WEATHER_GLSL));
  const snippet = weatherSnippet();
  assert.equal(snippet.name, 'weather');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, WEATHER_GLSL_SHA256);
  assert.equal(hashOf(snippet.fragment), snippet.sha256);
  assert.deepEqual(snippet.defines, { DROPS: 4000 });
  assert.equal(snippet.drops, 4000);
  assert.equal(snippet.streak, 1.0);
  assert.equal(snippet.resolutionScale, 0.5);
  assert.equal(snippet.uniforms.uTime.value, 0);
  assert.equal(snippet.uniforms.uIntensity.value, 0.5);
  assert.equal(snippet.uniforms.uTemperature.value, 0);
  assert.deepEqual(snippet.uniforms.uWind.value, [1, 0, 0]);
  assert.equal(snippet.uniforms.uGust.value, 0.5);
  assert.equal(snippet.uniforms.uFallSpeed.value, 1);
  assert.equal(snippet.uniforms.uStreak.value, 1.0);
  assert.deepEqual(snippet.uniforms.uResolution.value, [1280, 720]);
  assert.deepEqual(snippet.uniforms.uRainColor.value, [0.65, 0.8, 1]);
  assert.deepEqual(snippet.uniforms.uSnowColor.value, [1, 1, 1]);
  assert.equal(snippet.uniforms.uOpacity.value, 1);
  assert.match(snippet.fragment, /MIT License/);
  assert.match(snippet.fragment, /uniform float uTime;/);
  assert.match(snippet.fragment, /uniform float uIntensity;/);
  assert.match(snippet.fragment, /uniform float uTemperature;/);
  assert.match(snippet.fragment, /uniform vec3 uWind;/);
  assert.match(snippet.fragment, /uniform float uGust;/);
  assert.match(snippet.fragment, /uniform float uFallSpeed;/);
  assert.match(snippet.fragment, /uniform float uStreak;/);
  assert.match(snippet.fragment, /uniform vec2 uResolution;/);
  assert.match(snippet.fragment, /uniform vec3 uRainColor;/);
  assert.match(snippet.fragment, /uniform vec3 uSnowColor;/);
  assert.match(snippet.fragment, /uniform float uOpacity;/);
  assert.match(snippet.fragment, /for \(int i = 0; i < DROPS; i \+= 1\)/);
  assert.match(snippet.fragment, /float snowShare\(float temperature\)/);
  assert.match(snippet.fragment, /float streakMask\(vec2 uv, vec2 centre, float streak, float snow, vec2 aspect\)/);
  assert.match(snippet.fragment, /gl_FragColor = vec4\(color, cover \* uOpacity\);/);

  const low = weatherSnippet({
    tier: 'low',
    time: 2,
    intensity: 0.8,
    temperature: -1,
    wind: [0.5, 1, -0.25],
    gust: 0.3,
    fallSpeed: 1.5,
    streak: 2,
    resolution: [800, 600],
    rainColor: [0.1, 0.2, 0.3],
    snowColor: [0.9, 0.9, 0.9],
    opacity: 0.7,
  });
  assert.deepEqual(low.defines, { DROPS: 500 });
  assert.equal(low.drops, 500);
  assert.equal(low.streak, 2);
  assert.equal(low.resolutionScale, 0.25);
  assert.equal(low.uniforms.uTime.value, 2);
  assert.equal(low.uniforms.uIntensity.value, 0.8);
  assert.equal(low.uniforms.uTemperature.value, -1);
  assert.deepEqual(low.uniforms.uWind.value, [0.5, 1, -0.25]);
  assert.equal(low.uniforms.uGust.value, 0.3);
  assert.equal(low.uniforms.uFallSpeed.value, 1.5);
  assert.equal(low.uniforms.uStreak.value, 2);
  assert.deepEqual(low.uniforms.uResolution.value, [800, 600]);
  assert.deepEqual(low.uniforms.uRainColor.value, [0.1, 0.2, 0.3]);
  assert.deepEqual(low.uniforms.uSnowColor.value, [0.9, 0.9, 0.9]);
  assert.equal(low.uniforms.uOpacity.value, 0.7);

  const medium = weatherSnippet({ tier: 'medium' });
  assert.deepEqual(medium.defines, { DROPS: 1500 });
  assert.equal(medium.streak, 0.75);
  assert.equal(medium.resolutionScale, 0.375);
  assert.equal(weatherSnippet({ intensity: 3 }).uniforms.uIntensity.value, 1);
  assert.equal(weatherSnippet({ opacity: 3 }).uniforms.uOpacity.value, 1);
  assert.deepEqual(weatherSnippet({ rainColor: [2, 0, 0] }).uniforms.uRainColor.value, [1, 0, 0]);
  assert.equal(weatherSnippet({ temperature: -8 }).uniforms.uTemperature.value, -8);

  const uniformRef = snippet.uniforms.uIntensity;
  snippet.update(0.016, {
    time: 3,
    intensity: 0.25,
    temperature: -2,
    wind: [0.25, 0.5, 0.75],
    gust: 0.75,
    fallSpeed: 2,
    streak: 1.5,
    resolution: [640, 360],
    rainColor: [0.2, 0.3, 0.4],
    snowColor: [0.8, 0.7, 0.6],
    opacity: 0.5,
  });
  assert.equal(snippet.uniforms.uIntensity, uniformRef);
  assert.equal(snippet.uniforms.uTime.value, 3);
  assert.equal(snippet.uniforms.uIntensity.value, 0.25);
  assert.equal(snippet.uniforms.uTemperature.value, -2);
  assert.deepEqual(snippet.uniforms.uWind.value, [0.25, 0.5, 0.75]);
  assert.equal(snippet.uniforms.uGust.value, 0.75);
  assert.equal(snippet.uniforms.uFallSpeed.value, 2);
  assert.equal(snippet.uniforms.uStreak.value, 1.5);
  assert.deepEqual(snippet.uniforms.uResolution.value, [640, 360]);
  assert.deepEqual(snippet.uniforms.uRainColor.value, [0.2, 0.3, 0.4]);
  assert.deepEqual(snippet.uniforms.uSnowColor.value, [0.8, 0.7, 0.6]);
  assert.equal(snippet.uniforms.uOpacity.value, 0.5);
  assert.equal(snippet.update(0, null), undefined);

  assert.throws(() => weatherSnippet(null), TypeError);
  assert.throws(() => weatherSnippet([]), TypeError);
  assert.throws(() => weatherSnippet({ time: Number.NaN }), TypeError);
  assert.throws(() => weatherSnippet({ intensity: -1 }), TypeError);
  assert.throws(() => weatherSnippet({ temperature: Number.NaN }), TypeError);
  assert.throws(() => weatherSnippet({ wind: [1, 2] }), TypeError);
  assert.throws(() => weatherSnippet({ wind: [1, '0', 0] }), TypeError);
  assert.throws(() => weatherSnippet({ gust: -1 }), TypeError);
  assert.throws(() => weatherSnippet({ fallSpeed: 0 }), TypeError);
  assert.throws(() => weatherSnippet({ streak: 0 }), TypeError);
  assert.throws(() => weatherSnippet({ resolution: [1] }), TypeError);
  assert.throws(() => weatherSnippet({ resolution: [1, 0] }), TypeError);
  assert.throws(() => weatherSnippet({ rainColor: [1, 2] }), TypeError);
  assert.throws(() => weatherSnippet({ rainColor: [0, -1, 0] }), TypeError);
  assert.throws(() => weatherSnippet({ snowColor: [1, '1', 1] }), TypeError);
  assert.throws(() => weatherSnippet({ opacity: -1 }), TypeError);
  assert.throws(() => snippet.update(-1, { intensity: 1 }), TypeError);
  assert.throws(() => snippet.update(Number.NaN, { intensity: 1 }), TypeError);
  assert.throws(() => snippet.update(0, []), TypeError);
  assert.throws(() => snippet.update(0, { time: Number.NaN }), TypeError);
  assert.throws(() => snippet.update(0, { intensity: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { temperature: Infinity }), TypeError);
  assert.throws(() => snippet.update(0, { wind: [1, 2] }), TypeError);
  assert.throws(() => snippet.update(0, { gust: -1 }), TypeError);
  assert.throws(() => snippet.update(0, { fallSpeed: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { streak: 0 }), TypeError);
  assert.throws(() => snippet.update(0, { resolution: [1, 0] }), TypeError);
  assert.throws(() => snippet.update(0, { rainColor: [1, 2] }), TypeError);
  assert.throws(() => snippet.update(0, { snowColor: [0, -1, 0] }), TypeError);
  assert.throws(() => snippet.update(0, { opacity: -1 }), TypeError);
});

test('the weather module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/weather/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|ShaderMaterial|WebGLRenderer)\b/.test(source),
    'no scene or material construction');
});
