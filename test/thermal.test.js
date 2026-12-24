import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  THERMAL_GLSL,
  THERMAL_GLSL_SHA256,
  createThermalRig,
  hotspotPeaks,
  temperatureField,
  thermalRamp,
  thermalSettings,
  thermalSnippet,
  resolveThermalTier,
} from '../src/thermal/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

test('resolveThermalTier maps tiers to stable sample, hotspot and resolution budgets', () => {
  assert.deepEqual(resolveThermalTier(), {
    quality: 'high',
    maxSamples: 64,
    maxHotspots: 8,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveThermalTier('medium'), {
    quality: 'medium',
    maxSamples: 32,
    maxHotspots: 6,
    resolution: 512,
    enabled: true,
  });
  assert.deepEqual(resolveThermalTier('low'), {
    quality: 'low',
    maxSamples: 16,
    maxHotspots: 4,
    resolution: 256,
    enabled: true,
  });
  assert.equal(resolveThermalTier({ tier: 'medium' }).maxHotspots, 6);
  assert.equal(resolveThermalTier({ quality: 'low' }).maxSamples, 16);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveThermalTier(tier).quality, 'low');
    assert.equal(resolveThermalTier(tier).maxHotspots, 4);
  }
  assert.equal(resolveThermalTier('unknown').quality, 'high');
  assert.notEqual(resolveThermalTier('high'), resolveThermalTier('high'));
});

test('thermalSettings validates and clamps the thermal descriptors', () => {
  assert.deepEqual(thermalSettings(), {
    gain: 1,
    bias: 0,
    range: 1,
    contrast: 1,
    noise: 0.3,
    seed: 1,
  });
  assert.deepEqual(thermalSettings({
    gain: 2.5,
    bias: -0.5,
    range: 1.5,
    contrast: 0.4,
    noise: 0.8,
    seed: 42,
  }), {
    gain: 2.5,
    bias: -0.5,
    range: 1.5,
    contrast: 0.4,
    noise: 0.8,
    seed: 42,
  });
  assert.equal(thermalSettings({ gain: -1 }).gain, 0);
  assert.equal(thermalSettings({ gain: 99 }).gain, 3);
  assert.equal(thermalSettings({ bias: -99 }).bias, -1);
  assert.equal(thermalSettings({ bias: 99 }).bias, 1);
  assert.equal(thermalSettings({ range: -1 }).range, 0);
  assert.equal(thermalSettings({ range: 99 }).range, 2);
  assert.equal(thermalSettings({ contrast: -1 }).contrast, 0);
  assert.equal(thermalSettings({ contrast: 99 }).contrast, 2);
  assert.equal(thermalSettings({ noise: -1 }).noise, 0);
  assert.equal(thermalSettings({ noise: 99 }).noise, 1);
  assert.equal(thermalSettings({ seed: -5 }).seed, 0);
  assert.equal(thermalSettings({ seed: 3.7 }).seed, 3);
  assert.equal(thermalSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => thermalSettings(bad), TypeError);
  }
  for (const key of ['gain', 'bias', 'range', 'contrast', 'noise', 'seed']) {
    assert.throws(() => thermalSettings({ [key]: '1' }), TypeError);
    assert.throws(() => thermalSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => thermalSettings({ [key]: Infinity }), TypeError);
  }
});

test('temperatureField seeds deterministic samples capped by the tier sample budget', () => {
  const field = temperatureField();
  assert.equal(field.tier, 'high');
  assert.equal(field.seed, 1);
  assert.equal(field.time, 0);
  assert.equal(field.requested, 32);
  assert.equal(field.count, 32);
  assert.equal(field.capped, false);
  assert.equal(field.maxSamples, 64);
  assert.equal(field.maxHotspots, 8);
  assert.equal(field.resolution, 1024);
  assert.equal(field.samples.length, 32);
  assert.deepEqual(temperatureField(), field);

  let sum = 0;
  let peak = 0;
  for (const [index, sample] of field.samples.entries()) {
    assert.equal(sample.index, index);
    assert.ok(sample.x >= -1 && sample.x <= 1);
    assert.ok(sample.y >= -1 && sample.y <= 1);
    assert.ok(sample.phase >= 0 && sample.phase <= Math.PI * 2);
    assert.ok(sample.speed >= 0.8 && sample.speed <= 1.6);
    assert.ok(sample.base >= 0.15 && sample.base <= 0.6);
    assert.ok(sample.jitter >= -1 && sample.jitter <= 1);
    close(sample.wave, 0.5 + 0.5 * Math.sin(sample.phase));
    const level = 0
      + (sample.base + 0.35 * sample.wave + 0.3 * 0.1 * sample.jitter) * 1 * 1;
    close(sample.level, level);
    const expected = clamp(0.5 + (level - 0.5) * 1, 0, 1);
    close(sample.temperature, expected);
    assert.ok(sample.temperature >= 0 && sample.temperature <= 1);
    sum += sample.temperature;
    peak = Math.max(peak, sample.temperature);
  }
  close(field.meanTemperature, sum / 32);
  close(field.peakTemperature, peak);

  assert.notDeepEqual(temperatureField({ seed: 2 }).samples, field.samples);
  assert.notDeepEqual(temperatureField({ time: 1 }).samples, field.samples);

  const first = field.samples[0];
  const moved = temperatureField({ time: 0.5 }).samples[0];
  const wave = 0.5 + 0.5 * Math.sin(0.5 * first.speed + first.phase);
  close(moved.wave, wave);
  const level = (first.base + 0.35 * wave + 0.3 * 0.1 * first.jitter);
  close(moved.temperature, clamp(0.5 + (level - 0.5), 0, 1));

  const high = temperatureField({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 64);
  assert.equal(high.capped, true);
  assert.equal(high.samples.length, 64);

  const low = temperatureField({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxSamples, 16);
  assert.equal(low.count, 16);
  assert.equal(low.capped, true);

  const medium = temperatureField({ tier: 'medium', count: 20 });
  assert.equal(medium.maxSamples, 32);
  assert.equal(medium.count, 20);
  assert.equal(medium.capped, false);

  const cold = temperatureField({ gain: 0, bias: 0 });
  for (const sample of cold.samples) {
    assert.equal(sample.level, 0);
    assert.equal(sample.temperature, 0);
  }

  const hot = temperatureField({ gain: 3, range: 2, bias: 1, contrast: 2 });
  assert.ok(hot.samples.every((sample) => sample.temperature >= 0 && sample.temperature <= 1));
  assert.ok(hot.samples.some((sample) => sample.temperature === 1));

  const biased = temperatureField({ bias: -1, gain: 3, range: 2 });
  assert.ok(biased.samples.some((sample) => sample.temperature === 0));

  const flat = temperatureField({ contrast: 0, gain: 3 });
  for (const sample of flat.samples) close(sample.temperature, 0.5);

  assert.equal(temperatureField({ count: 0 }).count, 0);
  assert.equal(temperatureField({ count: 0 }).meanTemperature, 0);
  assert.equal(temperatureField({ count: 0 }).peakTemperature, 0);
  assert.equal(temperatureField({ count: 4.9 }).count, 4);

  assert.throws(() => temperatureField(null), TypeError);
  assert.throws(() => temperatureField({ count: 'x' }), TypeError);
  assert.throws(() => temperatureField({ count: -1 }), TypeError);
  assert.throws(() => temperatureField({ gain: 'x' }), TypeError);
  assert.throws(() => temperatureField({ time: 'x' }), TypeError);
});

test('hotspotPeaks ranks the hottest samples and caps at the tier hotspot budget', () => {
  const peaks = hotspotPeaks();
  const field = temperatureField();
  assert.equal(peaks.tier, 'high');
  assert.equal(peaks.seed, 1);
  assert.equal(peaks.time, 0);
  assert.equal(peaks.requested, 32);
  assert.equal(peaks.count, 32);
  assert.equal(peaks.capped, false);
  assert.equal(peaks.maxSamples, 64);
  assert.equal(peaks.maxHotspots, 8);
  assert.equal(peaks.resolution, 1024);
  assert.equal(peaks.hotspots.length, 8);
  assert.deepEqual(hotspotPeaks(), peaks);
  close(peaks.meanTemperature, field.meanTemperature);
  close(peaks.peakTemperature, field.peakTemperature);

  for (const [rank, spot] of peaks.hotspots.entries()) {
    assert.equal(spot.rank, rank);
    const sample = field.samples[spot.index];
    assert.ok(sample);
    assert.equal(spot.x, sample.x);
    assert.equal(spot.y, sample.y);
    assert.equal(spot.temperature, sample.temperature);
    if (rank > 0) {
      assert.ok(peaks.hotspots[rank - 1].temperature >= spot.temperature);
    }
  }
  const top = [...field.samples].sort(
    (a, b) => b.temperature - a.temperature || a.index - b.index,
  )[0];
  assert.equal(peaks.hotspots[0].index, top.index);
  assert.equal(peaks.hotspots[0].temperature, top.temperature);

  const low = hotspotPeaks({ tier: 'low' });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxSamples, 16);
  assert.equal(low.maxHotspots, 4);
  assert.equal(low.count, 16);
  assert.equal(low.hotspots.length, 4);

  const medium = hotspotPeaks({ tier: 'medium', count: 20 });
  assert.equal(medium.maxHotspots, 6);
  assert.equal(medium.count, 20);
  assert.equal(medium.hotspots.length, 6);

  const few = hotspotPeaks({ count: 2 });
  assert.equal(few.count, 2);
  assert.equal(few.hotspots.length, 2);

  const capped = hotspotPeaks({ tier: 'low', count: 99 });
  assert.equal(capped.requested, 99);
  assert.equal(capped.count, 16);
  assert.equal(capped.capped, true);
  assert.equal(capped.hotspots.length, 4);

  const empty = hotspotPeaks({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.hotspots.length, 0);
  assert.equal(empty.meanTemperature, 0);
  assert.equal(empty.peakTemperature, 0);

  assert.notDeepEqual(hotspotPeaks({ seed: 2 }).hotspots, peaks.hotspots);
  assert.notDeepEqual(hotspotPeaks({ time: 1 }).hotspots, peaks.hotspots);

  assert.throws(() => hotspotPeaks(null), TypeError);
  assert.throws(() => hotspotPeaks({ count: 'x' }), TypeError);
  assert.throws(() => hotspotPeaks({ count: -1 }), TypeError);
  assert.throws(() => hotspotPeaks({ gain: 'x' }), TypeError);
  assert.throws(() => hotspotPeaks({ time: 'x' }), TypeError);
});

test('thermalRamp interpolates cold, plasma, ember and white-hot stops', () => {
  const cold = thermalRamp(0);
  assert.deepEqual(cold, {
    value: 0,
    r: 0.02,
    g: 0.02,
    b: 0.1,
    a: 0.6,
    color: [0.02, 0.02, 0.1],
    stage: 'cold',
    stop: 0,
    next: 0.35,
  });

  const mid = thermalRamp(0.175);
  close(mid.r, 0.185);
  close(mid.g, 0.035);
  close(mid.b, 0.24);
  close(mid.a, 0.675);
  assert.equal(mid.stage, 'plasma');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const plasma = thermalRamp(0.35);
  assert.equal(plasma.r, 0.35);
  assert.equal(plasma.g, 0.05);
  assert.equal(plasma.b, 0.38);
  assert.equal(plasma.a, 0.75);
  assert.equal(plasma.stage, 'plasma');
  assert.equal(plasma.stop, 0);

  const ember = thermalRamp(0.7);
  assert.equal(ember.r, 0.95);
  assert.equal(ember.g, 0.32);
  close(ember.b, 0.08);
  assert.equal(ember.a, 0.9);
  assert.equal(ember.stage, 'ember');
  assert.equal(ember.stop, 1);

  const whiteHot = thermalRamp(1);
  assert.equal(whiteHot.r, 1);
  assert.equal(whiteHot.g, 0.96);
  assert.equal(whiteHot.b, 0.72);
  assert.equal(whiteHot.a, 1);
  assert.equal(whiteHot.stage, 'white-hot');
  assert.equal(whiteHot.stop, 2);

  assert.equal(thermalRamp(-2).value, 0);
  assert.equal(thermalRamp(2).value, 1);
  assert.equal(thermalRamp(-2).stage, 'cold');
  assert.equal(thermalRamp(2).stage, 'white-hot');
  assert.throws(() => thermalRamp('x'), TypeError);
  assert.throws(() => thermalRamp(Number.NaN), TypeError);
});

test('createThermalRig advances the temperature field and hotspot peaks', () => {
  const rig = createThermalRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxSamples, 64);
  assert.equal(rig.maxHotspots, 8);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const field = temperatureField();
  assert.equal(initial.samples, 32);
  assert.equal(initial.hotspots, 8);
  assert.equal(initial.gain, 1);
  assert.equal(initial.bias, 0);
  assert.equal(initial.range, 1);
  assert.equal(initial.contrast, 1);
  assert.equal(initial.noise, 0.3);
  assert.equal(initial.seed, 1);
  close(initial.meanTemperature, field.meanTemperature);
  close(initial.peakTemperature, field.peakTemperature);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  const movedField = temperatureField({ time: 0.05 });
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanTemperature, movedField.meanTemperature);
  close(moved.peakTemperature, movedField.peakTemperature);
  assert.equal(moved.samples, 32);
  assert.equal(moved.hotspots, 8);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createThermalRig({ tier: 'low' });
  assert.equal(low.snapshot().samples, 16);
  assert.equal(low.snapshot().hotspots, 4);

  assert.throws(() => createThermalRig(null), TypeError);
  assert.equal(createThermalRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createThermalRig({ settings: 'x' }), TypeError);
  assert.throws(() => createThermalRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createThermalRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { gain: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createThermalRig holds a static thermograph under reduced motion and while hidden', () => {
  const still = createThermalRig({ tier: 'low', reducedMotion: true });
  const sheet = still.snapshot();
  assert.equal(sheet.reducedMotion, true);
  assert.equal(sheet.frozen, true);
  assert.equal(sheet.time, 0);
  assert.equal(sheet.updates, 0);

  const frozen = still.update(0.05, {});
  assert.deepEqual(frozen, sheet);
  assert.equal(still.frozen, true);
  assert.equal(still.time, 0);

  const awake = still.update(0.05, { reducedMotion: false });
  assert.equal(awake.reducedMotion, false);
  assert.equal(awake.frozen, false);
  assert.equal(awake.updates, 1);
  close(awake.time, 0.05);

  const hidden = createThermalRig({ tier: 'low', visible: false });
  const before = hidden.snapshot();
  const paused = hidden.update(0.05, {});
  assert.deepEqual(paused, before);
  assert.equal(paused.visible, false);
  assert.equal(paused.frozen, true);
  assert.equal(paused.updates, 0);

  const resumed = hidden.update(0.05, { visible: true });
  assert.equal(resumed.visible, true);
  assert.equal(resumed.frozen, false);
  assert.equal(resumed.updates, 1);
  close(resumed.time, 0.05);
});

test('createThermalRig switches tier and settings, resets and caps hotspots', () => {
  const rig = createThermalRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxSamples: 16,
    maxHotspots: 4,
    resolution: 256,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxSamples, 16);
  assert.equal(rig.maxHotspots, 4);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.snapshot().samples, 16);
  assert.equal(rig.snapshot().hotspots, 4);

  const settings = rig.setSettings({
    seed: 7,
    gain: 2,
    bias: 0.5,
    range: 1.5,
    contrast: 1.2,
    noise: 0.4,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.gain, 2);
  assert.equal(rig.bias, 0.5);
  assert.equal(rig.range, 1.5);
  assert.equal(rig.contrast, 1.2);
  assert.equal(rig.noise, 0.4);

  const field = rig.field();
  assert.equal(field.tier, 'low');
  assert.equal(field.seed, 7);
  assert.equal(field.requested, 16);
  assert.equal(field.count, 16);
  assert.equal(field.capped, false);
  assert.equal(field.maxSamples, 16);
  assert.equal(field.maxHotspots, 4);
  assert.equal(field.resolution, 256);

  const peaks = rig.hotspots();
  assert.equal(peaks.tier, 'low');
  assert.equal(peaks.seed, 7);
  assert.equal(peaks.requested, 16);
  assert.equal(peaks.count, 16);
  assert.equal(peaks.capped, false);
  assert.equal(peaks.hotspots.length, 4);

  const many = rig.hotspots({ count: 70 });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 16);
  assert.equal(many.capped, true);
  assert.equal(many.hotspots.length, 4);

  const timed = rig.hotspots({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  assert.deepEqual(timed.hotspots, hotspotPeaks({
    tier: 'low',
    count: 16,
    time: 1.5,
    seed: 7,
    gain: 2,
    bias: 0.5,
    range: 1.5,
    contrast: 1.2,
    noise: 0.4,
  }).hotspots);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.samples, 16);
  assert.equal(reset.hotspots, 4);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, gain: 0.5 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxSamples, 32);
  assert.equal(rig.maxHotspots, 6);
  assert.equal(rig.seed, 9);
  assert.equal(rig.gain, 0.5);
  assert.equal(rig.snapshot().samples, 32);
  assert.equal(rig.snapshot().hotspots, 6);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.field().tier, 'low');
  assert.throws(() => rig.hotspots(null), TypeError);
  assert.throws(() => rig.hotspots({ count: 'x' }), TypeError);
  assert.throws(() => rig.hotspots({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('thermalSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = thermalSnippet();
  assert.equal(snippet.name, 'thermal');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxSamples, 64);
  assert.equal(snippet.maxHotspots, 8);
  assert.equal(snippet.resolution, 1024);
  assert.equal(snippet.gain, 1);
  assert.equal(snippet.bias, 0);
  assert.equal(snippet.range, 1);
  assert.equal(snippet.contrast, 1);
  assert.equal(snippet.noise, 0.3);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, THERMAL_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    THERMAL_MAX_SAMPLES: 64,
    THERMAL_MAX_HOTSPOTS: 8,
    THERMAL_RESOLUTION: 1024,
    THERMAL_GAIN: 1,
    THERMAL_BIAS: 0,
    THERMAL_RANGE: 1,
    THERMAL_CONTRAST: 1,
    THERMAL_NOISE: 0.3,
    THERMAL_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uGain, { value: 1 });
  assert.deepEqual(snippet.uniforms.uBias, { value: 0 });
  assert.deepEqual(snippet.uniforms.uRange, { value: 1 });
  assert.deepEqual(snippet.uniforms.uContrast, { value: 1 });
  assert.deepEqual(snippet.uniforms.uNoise, { value: 0.3 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, THERMAL_GLSL);

  const positioned = thermalSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.THERMAL_MAX_SAMPLES, 16);
  assert.equal(positioned.defines.THERMAL_MAX_HOTSPOTS, 4);
  assert.equal(positioned.defines.THERMAL_RESOLUTION, 256);
  assert.equal(positioned.defines.THERMAL_SEED, 42);

  const updated = thermalSnippet();
  updated.update(0.05, {
    seed: 2.9,
    gain: 99,
    bias: -99,
    range: 99,
    contrast: 99,
    noise: 99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uGain.value, 3);
  assert.equal(updated.uniforms.uBias.value, -1);
  assert.equal(updated.uniforms.uRange.value, 2);
  assert.equal(updated.uniforms.uContrast.value, 2);
  assert.equal(updated.uniforms.uNoise.value, 1);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => thermalSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => thermalSnippet({ time: 'x' }), TypeError);
  assert.throws(() => thermalSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => thermalSnippet({ gain: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { gain: 'x' }), TypeError);
});

test('the thermal snippet is MIT-marked and hash-pinned', () => {
  assert.equal(THERMAL_GLSL_SHA256, hashOf(THERMAL_GLSL));
  assert.match(THERMAL_GLSL, /^\/\/ Proscenium thermal helper - MIT License/);
  assert.match(THERMAL_GLSL, /THERMAL_MAX_SAMPLES/);
  assert.match(THERMAL_GLSL, /THERMAL_MAX_HOTSPOTS/);
  assert.match(THERMAL_GLSL, /THERMAL_RESOLUTION/);
  assert.match(THERMAL_GLSL, /uSeed/);
  assert.match(THERMAL_GLSL, /uGain/);
  assert.match(THERMAL_GLSL, /uNoise/);
  assert.match(THERMAL_GLSL, /uReducedMotion/);
});

test('the thermal module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/thermal/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveThermalTier/);
  assert.match(source, /export function thermalSettings/);
  assert.match(source, /export function temperatureField/);
  assert.match(source, /export function hotspotPeaks/);
  assert.match(source, /export function thermalRamp/);
  assert.match(source, /export function createThermalRig/);
  assert.match(source, /export function thermalSnippet/);
  assert.match(source, /export const THERMAL_GLSL_SHA256/);
});
