import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  JELLY_GLSL,
  JELLY_GLSL_SHA256,
  bellPulse,
  createJellyRig,
  glowRamp,
  jellySettings,
  jellySnippet,
  resolveJellyTier,
  tentacleSway,
} from '../src/jelly/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveJellyTier maps tiers to stable pulse, tentacle and resolution budgets', () => {
  assert.deepEqual(resolveJellyTier(), {
    quality: 'high',
    maxPulses: 96,
    maxTentacles: 12,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveJellyTier('medium'), {
    quality: 'medium',
    maxPulses: 64,
    maxTentacles: 8,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveJellyTier('low'), {
    quality: 'low',
    maxPulses: 32,
    maxTentacles: 5,
    resolution: 512,
    enabled: true,
  });
  assert.equal(resolveJellyTier({ tier: 'medium' }).maxTentacles, 8);
  assert.equal(resolveJellyTier({ quality: 'low' }).maxPulses, 32);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveJellyTier(tier).quality, 'low');
    assert.equal(resolveJellyTier(tier).maxTentacles, 5);
  }
  assert.equal(resolveJellyTier('unknown').quality, 'high');
  assert.notEqual(resolveJellyTier('high'), resolveJellyTier('high'));
});

test('jellySettings validates and clamps the jelly descriptors', () => {
  assert.deepEqual(jellySettings(), {
    pulse: 1,
    drift: 0.6,
    tentacle: 0.8,
    glow: 0.9,
    seed: 1,
  });
  assert.deepEqual(jellySettings({
    pulse: 2.5,
    drift: 1.5,
    tentacle: 1.2,
    glow: 0.4,
    seed: 42,
  }), {
    pulse: 2.5,
    drift: 1.5,
    tentacle: 1.2,
    glow: 0.4,
    seed: 42,
  });
  assert.equal(jellySettings({ pulse: -1 }).pulse, 0);
  assert.equal(jellySettings({ pulse: 99 }).pulse, 3);
  assert.equal(jellySettings({ drift: -1 }).drift, 0);
  assert.equal(jellySettings({ drift: 99 }).drift, 3);
  assert.equal(jellySettings({ tentacle: -1 }).tentacle, 0);
  assert.equal(jellySettings({ tentacle: 99 }).tentacle, 2);
  assert.equal(jellySettings({ glow: -1 }).glow, 0);
  assert.equal(jellySettings({ glow: 99 }).glow, 2);
  assert.equal(jellySettings({ seed: -5 }).seed, 0);
  assert.equal(jellySettings({ seed: 3.7 }).seed, 3);
  assert.equal(jellySettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => jellySettings(bad), TypeError);
  }
  for (const key of ['pulse', 'drift', 'tentacle', 'glow', 'seed']) {
    assert.throws(() => jellySettings({ [key]: '1' }), TypeError);
    assert.throws(() => jellySettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => jellySettings({ [key]: Infinity }), TypeError);
  }
});

test('bellPulse seeds deterministic pulses capped by the tier pulse budget', () => {
  const field = bellPulse();
  assert.equal(field.tier, 'high');
  assert.equal(field.seed, 1);
  assert.equal(field.time, 0);
  assert.equal(field.requested, 32);
  assert.equal(field.count, 32);
  assert.equal(field.capped, false);
  assert.equal(field.maxPulses, 96);
  assert.equal(field.maxTentacles, 12);
  assert.equal(field.resolution, 2048);
  assert.equal(field.pulses.length, 32);
  assert.deepEqual(bellPulse(), field);

  for (const [index, pulse] of field.pulses.entries()) {
    assert.equal(pulse.index, index);
    assert.ok(pulse.phase >= 0 && pulse.phase <= Math.PI * 2);
    assert.ok(pulse.period >= 1.2 && pulse.period <= 2.4);
    assert.ok(pulse.size >= 0.5 && pulse.size <= 1);
    const wave = 0.5 + 0.5 * Math.sin(pulse.phase);
    close(pulse.contraction, wave);
    close(pulse.radius, pulse.size * (1 - 0.22 * pulse.contraction));
    assert.ok(pulse.radius >= pulse.size * 0.78 && pulse.radius <= pulse.size);
  }
  assert.notDeepEqual(bellPulse({ seed: 2 }).pulses, field.pulses);

  const high = bellPulse({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 96);
  assert.equal(high.capped, true);
  assert.equal(high.pulses.length, 96);

  const low = bellPulse({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxPulses, 32);
  assert.equal(low.count, 32);
  assert.equal(low.capped, true);

  const medium = bellPulse({ tier: 'medium', count: 40 });
  assert.equal(medium.maxPulses, 64);
  assert.equal(medium.count, 40);
  assert.equal(medium.capped, false);

  const still = bellPulse({ pulse: 0 });
  for (const pulse of still.pulses) {
    assert.equal(pulse.contraction, 0);
    close(pulse.radius, pulse.size);
  }

  const packed = bellPulse({ pulse: 3 });
  for (const pulse of packed.pulses) {
    const wave = 0.5 + 0.5 * Math.sin(pulse.phase);
    close(pulse.contraction, Math.min(1, wave * 3));
  }

  const half = bellPulse({ time: 0.6 });
  const first = field.pulses[0];
  const moved = half.pulses[0];
  const wave = 0.5 + 0.5 * Math.sin(0.6 * (Math.PI * 2 / first.period) + first.phase);
  close(moved.contraction, wave);
  close(moved.radius, first.size * (1 - 0.22 * moved.contraction));

  assert.equal(bellPulse({ count: 0 }).count, 0);
  assert.equal(bellPulse({ count: 4.9 }).count, 4);

  assert.throws(() => bellPulse(null), TypeError);
  assert.throws(() => bellPulse({ count: 'x' }), TypeError);
  assert.throws(() => bellPulse({ count: -1 }), TypeError);
  assert.throws(() => bellPulse({ pulse: 'x' }), TypeError);
  assert.throws(() => bellPulse({ time: 'x' }), TypeError);
});

test('tentacleSway seeds hanging segments, sways toward the tip and caps tentacles', () => {
  const field = tentacleSway();
  assert.equal(field.tier, 'high');
  assert.equal(field.seed, 1);
  assert.equal(field.time, 0);
  assert.equal(field.requested, 12);
  assert.equal(field.count, 12);
  assert.equal(field.capped, false);
  assert.equal(field.segments, 6);
  assert.equal(field.maxPulses, 96);
  assert.equal(field.maxTentacles, 12);
  assert.equal(field.resolution, 2048);
  assert.equal(field.tentacles.length, 12);
  assert.deepEqual(tentacleSway(), field);

  for (const [index, tentacle] of field.tentacles.entries()) {
    assert.equal(tentacle.index, index);
    assert.ok(tentacle.length >= 0.4 && tentacle.length <= 1.2);
    assert.equal(tentacle.segments.length, 6);
    assert.ok(tentacle.tipX >= -1 && tentacle.tipX <= 1);
    close(tentacle.tipY, -tentacle.length);
    assert.equal(tentacle.offset, tentacle.segments[5].offset);
    for (const [k, segment] of tentacle.segments.entries()) {
      assert.equal(segment.index, k);
      close(segment.t, (k + 1) / 6);
      close(segment.y, -tentacle.length * ((k + 1) / 6));
      close(segment.x, tentacle.baseX + segment.offset);
      assert.ok(Math.abs(segment.offset) <= 0.8 * 0.3);
    }
    const first = tentacle.segments[0];
    const expected = Math.sin(tentacle.phase - (2.2 / 6)) * 0.8 * (1 / 6) * 0.3;
    close(first.offset, expected);
    const last = tentacle.segments[5];
    assert.ok(Math.abs(last.offset) > Math.abs(first.offset));
  }
  assert.notDeepEqual(tentacleSway({ seed: 2 }).tentacles, field.tentacles);
  assert.notDeepEqual(tentacleSway({ time: 1 }).tentacles, field.tentacles);

  const first = field.tentacles[0];
  const moved = tentacleSway({ time: 1 }).tentacles[0];
  const expected = Math.sin(first.phase + first.speed * (0.5 + 0.5 * 0.6) - 2.2) * 0.8 * 0.3;
  close(moved.offset, expected);
  close(moved.tipX, moved.baseX + moved.offset);
  close(moved.baseX, first.baseX + (Math.sin(first.phase + 0.6) - Math.sin(first.phase)) * 0.6 * 0.08);

  const stiff = tentacleSway({ tentacle: 0 });
  for (const tentacle of stiff.tentacles) {
    for (const segment of tentacle.segments) assert.equal(Math.abs(segment.offset), 0);
  }
  const drifting = tentacleSway({ time: 1, drift: 2, tentacle: 0 });
  const still = tentacleSway({ time: 1, drift: 0, tentacle: 0 });
  for (const [index, tentacle] of drifting.tentacles.entries()) {
    assert.notEqual(tentacle.baseX, still.tentacles[index].baseX);
  }

  const high = tentacleSway({ count: 99 });
  assert.equal(high.requested, 99);
  assert.equal(high.count, 12);
  assert.equal(high.capped, true);

  const low = tentacleSway({ tier: 'low' });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxTentacles, 5);
  assert.equal(low.count, 5);
  assert.equal(low.tentacles.length, 5);

  const medium = tentacleSway({ tier: 'medium', count: 3 });
  assert.equal(medium.maxTentacles, 8);
  assert.equal(medium.count, 3);
  assert.equal(medium.capped, false);

  assert.equal(tentacleSway({ count: 0 }).count, 0);
  assert.equal(tentacleSway({ count: 4.9 }).count, 4);

  assert.throws(() => tentacleSway(null), TypeError);
  assert.throws(() => tentacleSway({ count: 'x' }), TypeError);
  assert.throws(() => tentacleSway({ count: -1 }), TypeError);
  assert.throws(() => tentacleSway({ tentacle: 'x' }), TypeError);
  assert.throws(() => tentacleSway({ time: 'x' }), TypeError);
});

test('glowRamp interpolates dark, deep, cyan and bioluminescent stops', () => {
  const dark = glowRamp(0);
  assert.deepEqual(dark, {
    glow: 0,
    r: 0.01,
    g: 0.03,
    b: 0.12,
    a: 0.2,
    color: [0.01, 0.03, 0.12],
    stage: 'dark',
    stop: 0,
    next: 0.35,
  });

  const mid = glowRamp(0.175);
  close(mid.r, 0.015);
  close(mid.g, 0.155);
  close(mid.b, 0.335);
  close(mid.a, 0.35);
  assert.equal(mid.stage, 'deep');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const deep = glowRamp(0.35);
  assert.equal(deep.r, 0.02);
  assert.equal(deep.g, 0.28);
  assert.equal(deep.b, 0.55);
  assert.equal(deep.a, 0.5);
  assert.equal(deep.stage, 'deep');
  assert.equal(deep.stop, 0);

  const cyan = glowRamp(0.7);
  assert.equal(cyan.r, 0.1);
  assert.equal(cyan.g, 0.7);
  assert.equal(cyan.b, 0.85);
  assert.equal(cyan.a, 0.8);
  assert.equal(cyan.stage, 'cyan');
  assert.equal(cyan.stop, 1);

  const biolum = glowRamp(1);
  assert.equal(biolum.r, 0.75);
  assert.equal(biolum.g, 0.95);
  assert.equal(biolum.b, 1);
  assert.equal(biolum.a, 1);
  assert.equal(biolum.stage, 'biolum');
  assert.equal(biolum.stop, 2);

  assert.equal(glowRamp(-2).glow, 0);
  assert.equal(glowRamp(2).glow, 1);
  assert.equal(glowRamp(-2).stage, 'dark');
  assert.throws(() => glowRamp('x'), TypeError);
  assert.throws(() => glowRamp(Number.NaN), TypeError);
});

test('createJellyRig advances bell pulses and tentacle sway', () => {
  const rig = createJellyRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxPulses, 96);
  assert.equal(rig.maxTentacles, 12);
  assert.equal(rig.resolution, 2048);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  assert.equal(initial.bells, 32);
  assert.equal(initial.tentacles, 12);
  assert.equal(initial.segments, 72);
  assert.equal(initial.pulse, 1);
  assert.equal(initial.drift, 0.6);
  assert.equal(initial.tentacle, 0.8);
  assert.equal(initial.glow, 0.9);
  assert.equal(initial.seed, 1);
  close(initial.contraction, 0.4710310026827966);
  close(initial.radius, 0.6446245091212195);
  close(initial.maxSway, 0.23923089664403524);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  assert.notEqual(moved.contraction, initial.contraction);
  assert.notEqual(moved.radius, initial.radius);
  assert.notEqual(moved.maxSway, initial.maxSway);
  assert.equal(moved.bells, 32);
  assert.equal(moved.tentacles, 12);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createJellyRig({ tier: 'low' });
  assert.equal(low.snapshot().bells, 32);
  assert.equal(low.snapshot().tentacles, 5);
  assert.equal(low.snapshot().segments, 30);

  assert.throws(() => createJellyRig(null), TypeError);
  assert.equal(createJellyRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createJellyRig({ settings: 'x' }), TypeError);
  assert.throws(() => createJellyRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createJellyRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { pulse: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createJellyRig holds a static pose under reduced motion and while hidden', () => {
  const still = createJellyRig({ tier: 'low', reducedMotion: true });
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

  const hidden = createJellyRig({ tier: 'low', visible: false });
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

test('createJellyRig switches tier and settings, resets and caps tentacles', () => {
  const rig = createJellyRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.equal(low.quality, 'low');
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxPulses, 32);
  assert.equal(rig.maxTentacles, 5);
  assert.equal(rig.resolution, 512);
  assert.equal(rig.snapshot().tentacles, 5);
  assert.equal(rig.snapshot().bells, 32);

  const settings = rig.setSettings({ seed: 7, pulse: 2, drift: 1, tentacle: 1, glow: 1 });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.pulse, 2);
  assert.equal(rig.drift, 1);
  assert.equal(rig.tentacle, 1);
  assert.equal(rig.glow, 1);

  const sway = rig.tentacles();
  assert.equal(sway.tier, 'low');
  assert.equal(sway.maxTentacles, 5);
  assert.equal(sway.requested, 5);
  assert.equal(sway.count, 5);
  assert.equal(sway.capped, false);
  assert.equal(sway.tentacles.length, 5);
  assert.equal(sway.seed, 7);

  const many = rig.tentacles({ count: 70 });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 5);
  assert.equal(many.capped, true);
  assert.equal(many.tentacles.length, 5);

  const timed = rig.tentacles({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  assert.notDeepEqual(timed.tentacles, sway.tentacles);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.tentacles, 5);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, pulse: 0.5 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxTentacles, 8);
  assert.equal(rig.seed, 9);
  assert.equal(rig.pulse, 0.5);
  assert.equal(rig.snapshot().tentacles, 8);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.tentacles(null), TypeError);
  assert.throws(() => rig.tentacles({ count: 'x' }), TypeError);
  assert.throws(() => rig.tentacles({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('jellySnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = jellySnippet();
  assert.equal(snippet.name, 'jelly');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxPulses, 96);
  assert.equal(snippet.maxTentacles, 12);
  assert.equal(snippet.resolution, 2048);
  assert.equal(snippet.pulse, 1);
  assert.equal(snippet.drift, 0.6);
  assert.equal(snippet.tentacle, 0.8);
  assert.equal(snippet.glow, 0.9);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, JELLY_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    JELLY_MAX_PULSES: 96,
    JELLY_MAX_TENTACLES: 12,
    JELLY_RESOLUTION: 2048,
    JELLY_PULSE: 1,
    JELLY_DRIFT: 0.6,
    JELLY_TENTACLE: 0.8,
    JELLY_GLOW: 0.9,
    JELLY_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uPulse, { value: 1 });
  assert.deepEqual(snippet.uniforms.uDrift, { value: 0.6 });
  assert.deepEqual(snippet.uniforms.uTentacle, { value: 0.8 });
  assert.deepEqual(snippet.uniforms.uGlow, { value: 0.9 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, JELLY_GLSL);

  const positioned = jellySnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.JELLY_MAX_PULSES, 32);
  assert.equal(positioned.defines.JELLY_MAX_TENTACLES, 5);
  assert.equal(positioned.defines.JELLY_RESOLUTION, 512);
  assert.equal(positioned.defines.JELLY_SEED, 42);

  const updated = jellySnippet();
  updated.update(0.05, {
    seed: 2.9,
    pulse: 99,
    drift: -1,
    tentacle: 99,
    glow: -1,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uPulse.value, 3);
  assert.equal(updated.uniforms.uDrift.value, 0);
  assert.equal(updated.uniforms.uTentacle.value, 2);
  assert.equal(updated.uniforms.uGlow.value, 0);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => jellySnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => jellySnippet({ time: 'x' }), TypeError);
  assert.throws(() => jellySnippet({ seed: 'x' }), TypeError);
  assert.throws(() => jellySnippet({ pulse: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { pulse: 'x' }), TypeError);
});

test('the jelly snippet is MIT-marked and hash-pinned', () => {
  assert.equal(JELLY_GLSL_SHA256, hashOf(JELLY_GLSL));
  assert.match(JELLY_GLSL, /^\/\/ Proscenium jelly helper - MIT License/);
  assert.match(JELLY_GLSL, /JELLY_MAX_PULSES/);
  assert.match(JELLY_GLSL, /JELLY_MAX_TENTACLES/);
  assert.match(JELLY_GLSL, /JELLY_RESOLUTION/);
  assert.match(JELLY_GLSL, /uSeed/);
  assert.match(JELLY_GLSL, /uGlow/);
  assert.match(JELLY_GLSL, /uReducedMotion/);
});

test('the jelly module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/jelly/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveJellyTier/);
  assert.match(source, /export function jellySettings/);
  assert.match(source, /export function bellPulse/);
  assert.match(source, /export function tentacleSway/);
  assert.match(source, /export function glowRamp/);
  assert.match(source, /export function createJellyRig/);
  assert.match(source, /export function jellySnippet/);
  assert.match(source, /export const JELLY_GLSL_SHA256/);
});
