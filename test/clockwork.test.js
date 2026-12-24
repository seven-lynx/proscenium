import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CLOCKWORK_GLSL,
  CLOCKWORK_GLSL_SHA256,
  clockworkRamp,
  clockworkSettings,
  clockworkSnippet,
  createClockworkRig,
  escapementTicks,
  gearTrain,
  resolveClockworkTier,
} from '../src/clockwork/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveClockworkTier maps tiers to stable gear, tooth and resolution budgets', () => {
  assert.deepEqual(resolveClockworkTier(), {
    quality: 'high',
    maxGears: 8,
    maxTeeth: 160,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveClockworkTier('medium'), {
    quality: 'medium',
    maxGears: 6,
    maxTeeth: 96,
    resolution: 512,
    enabled: true,
  });
  assert.deepEqual(resolveClockworkTier('low'), {
    quality: 'low',
    maxGears: 4,
    maxTeeth: 48,
    resolution: 256,
    enabled: true,
  });
  assert.equal(resolveClockworkTier({ tier: 'medium' }).maxTeeth, 96);
  assert.equal(resolveClockworkTier({ quality: 'low' }).maxGears, 4);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveClockworkTier(tier).quality, 'low');
    assert.equal(resolveClockworkTier(tier).maxTeeth, 48);
  }
  assert.equal(resolveClockworkTier('unknown').quality, 'high');
  assert.notEqual(resolveClockworkTier('high'), resolveClockworkTier('high'));
});

test('clockworkSettings validates and clamps the clockwork descriptors', () => {
  assert.deepEqual(clockworkSettings(), {
    gear: 0.6,
    tooth: 0.55,
    escapement: 0.5,
    sheen: 0.45,
    seed: 1,
  });
  assert.deepEqual(clockworkSettings({
    gear: 0.8,
    tooth: 0.7,
    escapement: 0.6,
    sheen: 0.9,
    seed: 42,
  }), {
    gear: 0.8,
    tooth: 0.7,
    escapement: 0.6,
    sheen: 0.9,
    seed: 42,
  });
  assert.equal(clockworkSettings({ gear: -1 }).gear, 0);
  assert.equal(clockworkSettings({ gear: 99 }).gear, 1);
  assert.equal(clockworkSettings({ tooth: -1 }).tooth, 0);
  assert.equal(clockworkSettings({ tooth: 99 }).tooth, 1);
  assert.equal(clockworkSettings({ escapement: -1 }).escapement, 0);
  assert.equal(clockworkSettings({ escapement: 99 }).escapement, 1);
  assert.equal(clockworkSettings({ sheen: -1 }).sheen, 0);
  assert.equal(clockworkSettings({ sheen: 99 }).sheen, 1);
  assert.equal(clockworkSettings({ seed: -5 }).seed, 0);
  assert.equal(clockworkSettings({ seed: 3.7 }).seed, 3);
  assert.equal(clockworkSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => clockworkSettings(bad), TypeError);
  }
  for (const key of ['gear', 'tooth', 'escapement', 'sheen', 'seed']) {
    assert.throws(() => clockworkSettings({ [key]: '1' }), TypeError);
    assert.throws(() => clockworkSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => clockworkSettings({ [key]: Infinity }), TypeError);
  }
});

test('gearTrain seeds deterministic gears capped by the tier gear and tooth budgets', () => {
  const train = gearTrain();
  assert.equal(train.tier, 'high');
  assert.equal(train.seed, 1);
  assert.equal(train.time, 0);
  assert.equal(train.requested, 5);
  assert.equal(train.count, 5);
  assert.equal(train.capped, false);
  assert.equal(train.maxGears, 8);
  assert.equal(train.maxTeeth, 160);
  assert.equal(train.resolution, 1024);
  assert.equal(train.gear, 0.6);
  assert.equal(train.tooth, 0.55);
  assert.equal(train.escapement, 0.5);
  assert.equal(train.sheen, 0.45);
  assert.equal(train.gears.length, 5);
  assert.ok(train.totalTeeth <= 160);
  assert.deepEqual(gearTrain(), train);

  let teethSum = 0;
  let radiusSum = 0;
  let ratioSum = 0;
  let speedSum = 0;
  for (const [index, gear] of train.gears.entries()) {
    assert.equal(gear.index, index);
    assert.ok(gear.teeth >= 8 && gear.teeth <= 20);
    assert.ok(gear.ratio >= 0.25 && gear.ratio <= 4);
    assert.ok(gear.radius >= 0.15 && gear.radius <= 0.45);
    assert.ok(gear.depth >= 0.01 && gear.depth <= 0.05);
    assert.ok(gear.phase >= 0 && gear.phase <= Math.PI * 2);
    assert.ok(gear.angle >= 0 && gear.angle < Math.PI * 2);
    assert.equal(gear.direction, index % 2 === 0 ? 1 : -1);
    assert.ok(Math.abs(gear.speed) >= 0.125 && Math.abs(gear.speed) <= 1);
    close(gear.x, -0.4 + (0.8 * index) / 4);
    teethSum += gear.teeth;
    radiusSum += gear.radius;
    ratioSum += gear.ratio;
    speedSum += Math.abs(gear.speed);
  }
  assert.equal(train.totalTeeth, teethSum);
  close(train.meanTeeth, teethSum / 5);
  close(train.meanRadius, radiusSum / 5);
  close(train.meanRatio, ratioSum / 5);
  close(train.meanSpeed, speedSum / 5);
  assert.equal(train.gears[0].ratio, 1);

  assert.notDeepEqual(gearTrain({ seed: 2 }).gears, train.gears);
  assert.notDeepEqual(gearTrain({ time: 1 }).gears, train.gears);

  const high = gearTrain({ count: 500 });
  assert.equal(high.requested, 500);
  assert.equal(high.count, 8);
  assert.equal(high.capped, true);
  assert.equal(high.gears.length, 8);
  assert.ok(high.totalTeeth <= high.maxTeeth);

  const low = gearTrain({ tier: 'low', count: 500 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxGears, 4);
  assert.equal(low.maxTeeth, 48);
  assert.equal(low.count, 4);
  assert.equal(low.capped, true);
  assert.ok(low.totalTeeth <= 48);
  for (const gear of low.gears) {
    assert.ok(gear.teeth >= 8 && gear.teeth <= 12);
  }

  const lowDefault = gearTrain({ tier: 'low' });
  assert.equal(lowDefault.requested, 4);
  assert.equal(lowDefault.count, 4);
  assert.equal(lowDefault.capped, false);

  const medium = gearTrain({ tier: 'medium', count: 5 });
  assert.equal(medium.maxGears, 6);
  assert.equal(medium.maxTeeth, 96);
  assert.equal(medium.count, 5);
  assert.equal(medium.capped, false);
  for (const gear of medium.gears) {
    assert.ok(gear.teeth >= 8 && gear.teeth <= 16);
  }

  const single = gearTrain({ count: 1 });
  assert.equal(single.count, 1);
  assert.equal(single.gears[0].x, 0);
  assert.equal(single.gears[0].ratio, 1);

  const empty = gearTrain({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.totalTeeth, 0);
  assert.equal(empty.meanTeeth, 0);
  assert.equal(empty.meanRadius, 0);
  assert.equal(empty.meanRatio, 0);
  assert.equal(empty.meanSpeed, 0);
  assert.deepEqual(empty.gears, []);

  assert.equal(gearTrain({ count: 4.9 }).count, 4);
  assert.ok(gearTrain({ gear: 1 }).meanRadius >= train.meanRadius);
  assert.ok(
    gearTrain({ tooth: 1 }).gears.reduce((sum, gear) => sum + gear.depth, 0)
      >= train.gears.reduce((sum, gear) => sum + gear.depth, 0),
  );
  assert.ok(gearTrain({ escapement: 1 }).meanSpeed >= train.meanSpeed);
  assert.equal(gearTrain({ sheen: 0.9 }).sheen, 0.9);
  assert.throws(() => gearTrain(null), TypeError);
  assert.throws(() => gearTrain({ count: 'x' }), TypeError);
  assert.throws(() => gearTrain({ count: -1 }), TypeError);
  assert.throws(() => gearTrain({ gear: 'x' }), TypeError);
  assert.throws(() => gearTrain({ time: 'x' }), TypeError);
});

test('escapementTicks spreads pallet ticks capped by the tier tooth budget', () => {
  const ticks = escapementTicks();
  const field = gearTrain();
  assert.equal(ticks.tier, 'high');
  assert.equal(ticks.seed, 1);
  assert.equal(ticks.time, 0);
  assert.equal(ticks.gear, 0.6);
  assert.equal(ticks.tooth, 0.55);
  assert.equal(ticks.escapement, 0.5);
  assert.equal(ticks.sheen, 0.45);
  assert.equal(ticks.requested, 5);
  assert.equal(ticks.count, 5);
  assert.equal(ticks.capped, false);
  assert.equal(ticks.maxGears, 8);
  assert.equal(ticks.maxTeeth, 160);
  assert.equal(ticks.resolution, 1024);
  assert.equal(ticks.ticks.length, 10);
  assert.deepEqual(escapementTicks(), ticks);
  assert.equal(ticks.totalTeeth, field.totalTeeth);
  close(ticks.meanTeeth, field.meanTeeth);
  close(ticks.meanRadius, field.meanRadius);
  close(ticks.meanRatio, field.meanRatio);
  close(ticks.meanSpeed, field.meanSpeed);

  let phaseSum = 0;
  let liftSum = 0;
  let energySum = 0;
  for (const [index, tick] of ticks.ticks.entries()) {
    assert.equal(tick.index, index);
    assert.equal(tick.gear, Math.floor(index / 2));
    assert.equal(tick.slot, index % 2);
    const gear = field.gears[tick.gear];
    assert.ok(tick.tooth >= 0 && tick.tooth < gear.teeth);
    assert.ok(tick.phase >= 0 && tick.phase < 1);
    assert.ok(tick.angle >= 0 && tick.angle < Math.PI * 2);
    assert.ok(tick.lift >= 0 && tick.lift <= 1);
    assert.ok(tick.energy >= 0 && tick.energy <= 1);
    phaseSum += tick.phase;
    liftSum += tick.lift;
    energySum += tick.energy;
  }
  close(ticks.meanTickPhase, phaseSum / 10);
  close(ticks.meanLift, liftSum / 10);
  close(ticks.meanEnergy, energySum / 10);

  const low = escapementTicks({ tier: 'low', count: 100 });
  assert.equal(low.tier, 'low');
  assert.equal(low.requested, 100);
  assert.equal(low.count, 4);
  assert.equal(low.capped, true);
  assert.equal(low.maxGears, 4);
  assert.equal(low.maxTeeth, 48);
  assert.equal(low.ticks.length, 8);
  assert.ok(low.ticks.length <= low.maxTeeth);

  const medium = escapementTicks({ tier: 'medium', count: 100 });
  assert.equal(medium.count, 6);
  assert.equal(medium.maxTeeth, 96);
  assert.equal(medium.ticks.length, 12);

  assert.ok(escapementTicks({ escapement: 1 }).meanEnergy >= ticks.meanEnergy);
  assert.ok(escapementTicks({ escapement: 0 }).meanEnergy <= ticks.meanEnergy);
  assert.notDeepEqual(escapementTicks({ time: 1 }).ticks, ticks.ticks);

  const empty = escapementTicks({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.meanTickPhase, 0);
  assert.equal(empty.meanLift, 0);
  assert.equal(empty.meanEnergy, 0);
  assert.deepEqual(empty.ticks, []);

  assert.throws(() => escapementTicks(null), TypeError);
  assert.throws(() => escapementTicks({ count: 'x' }), TypeError);
  assert.throws(() => escapementTicks({ count: -1 }), TypeError);
  assert.throws(() => escapementTicks({ escapement: 'x' }), TypeError);
  assert.throws(() => escapementTicks({ time: 'x' }), TypeError);
});

test('clockworkRamp interpolates brass, bronze, patina and steel stops', () => {
  const brass = clockworkRamp(0);
  assert.deepEqual(brass, {
    value: 0,
    r: 0.94,
    g: 0.78,
    b: 0.4,
    a: 1,
    color: [0.94, 0.78, 0.4],
    stage: 'brass',
    stop: 0,
    next: 0.35,
  });

  const mid = clockworkRamp(0.175);
  close(mid.r, 0.86);
  close(mid.g, 0.69);
  close(mid.b, 0.33);
  close(mid.a, 0.975);
  assert.equal(mid.stage, 'bronze');
  assert.equal(mid.stop, 0);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);

  const bronze = clockworkRamp(0.35);
  close(bronze.r, 0.78);
  close(bronze.g, 0.6);
  close(bronze.b, 0.26);
  close(bronze.a, 0.95);
  assert.equal(bronze.stage, 'bronze');
  assert.equal(bronze.stop, 0);

  const patinaMid = clockworkRamp(0.525);
  close(patinaMid.r, 0.65);
  close(patinaMid.g, 0.575);
  close(patinaMid.b, 0.42);
  close(patinaMid.a, 0.9);
  assert.equal(patinaMid.stage, 'patina');
  assert.equal(patinaMid.stop, 1);

  const patina = clockworkRamp(0.7);
  close(patina.r, 0.52);
  close(patina.g, 0.55);
  close(patina.b, 0.58);
  close(patina.a, 0.85);
  assert.equal(patina.stage, 'patina');
  assert.equal(patina.stop, 1);

  const steel = clockworkRamp(1);
  close(steel.r, 0.25);
  close(steel.g, 0.28);
  close(steel.b, 0.32);
  assert.equal(steel.a, 0);
  assert.equal(steel.stage, 'steel');
  assert.equal(steel.stop, 2);

  assert.equal(clockworkRamp(-2).value, 0);
  assert.equal(clockworkRamp(2).value, 1);
  assert.equal(clockworkRamp(-2).stage, 'brass');
  assert.equal(clockworkRamp(2).stage, 'steel');
  assert.throws(() => clockworkRamp('x'), TypeError);
  assert.throws(() => clockworkRamp(Number.NaN), TypeError);
});

test('createClockworkRig advances the gear train and escapement ticks', () => {
  const rig = createClockworkRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxGears, 8);
  assert.equal(rig.maxTeeth, 160);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.gear, 0.6);
  assert.equal(rig.tooth, 0.55);
  assert.equal(rig.escapement, 0.5);
  assert.equal(rig.sheen, 0.45);
  assert.equal(rig.seed, 1);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const train = gearTrain();
  const ticks = escapementTicks();
  assert.equal(initial.gears, 5);
  assert.equal(initial.ticks, 10);
  assert.equal(initial.totalTeeth, train.totalTeeth);
  close(initial.meanTeeth, train.meanTeeth);
  close(initial.meanRadius, train.meanRadius);
  close(initial.meanRatio, train.meanRatio);
  close(initial.meanSpeed, train.meanSpeed);
  close(initial.meanTickPhase, ticks.meanTickPhase);
  close(initial.meanLift, ticks.meanLift);
  close(initial.meanEnergy, ticks.meanEnergy);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  const movedTicks = escapementTicks({ time: 0.05 });
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanTickPhase, movedTicks.meanTickPhase);
  close(moved.meanLift, movedTicks.meanLift);
  close(moved.meanEnergy, movedTicks.meanEnergy);
  assert.equal(moved.gears, 5);
  assert.equal(moved.ticks, 10);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createClockworkRig({ tier: 'low' });
  assert.equal(low.snapshot().gears, 4);
  assert.equal(low.snapshot().ticks, 8);

  assert.throws(() => createClockworkRig(null), TypeError);
  assert.equal(createClockworkRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createClockworkRig({ settings: 'x' }), TypeError);
  assert.throws(() => createClockworkRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createClockworkRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { gear: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createClockworkRig holds a static train under reduced motion and while hidden', () => {
  const still = createClockworkRig({ tier: 'low', reducedMotion: true });
  const field = still.snapshot();
  assert.equal(field.reducedMotion, true);
  assert.equal(field.frozen, true);
  assert.equal(field.time, 0);
  assert.equal(field.updates, 0);

  const frozen = still.update(0.05, {});
  assert.deepEqual(frozen, field);
  assert.equal(still.frozen, true);
  assert.equal(still.time, 0);

  const awake = still.update(0.05, { reducedMotion: false });
  assert.equal(awake.reducedMotion, false);
  assert.equal(awake.frozen, false);
  assert.equal(awake.updates, 1);
  close(awake.time, 0.05);

  const hidden = createClockworkRig({ tier: 'low', visible: false });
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

test('createClockworkRig switches tier and settings, resets and caps fields', () => {
  const rig = createClockworkRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxGears: 4,
    maxTeeth: 48,
    resolution: 256,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxGears, 4);
  assert.equal(rig.maxTeeth, 48);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.snapshot().gears, 4);
  assert.equal(rig.snapshot().ticks, 8);

  const settings = rig.setSettings({
    seed: 7,
    gear: 1,
    tooth: 1,
    escapement: 1,
    sheen: 0.8,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.gear, 1);
  assert.equal(rig.tooth, 1);
  assert.equal(rig.escapement, 1);
  assert.equal(rig.sheen, 0.8);

  const train = rig.gears();
  assert.equal(train.tier, 'low');
  assert.equal(train.seed, 7);
  assert.equal(train.requested, 4);
  assert.equal(train.count, 4);
  assert.equal(train.capped, false);
  assert.equal(train.maxGears, 4);
  assert.equal(train.maxTeeth, 48);
  assert.equal(train.resolution, 256);
  assert.ok(train.totalTeeth <= 48);

  const ticks = rig.tickField();
  assert.equal(ticks.tier, 'low');
  assert.equal(ticks.seed, 7);
  assert.equal(ticks.gear, 1);
  assert.equal(ticks.tooth, 1);
  assert.equal(ticks.escapement, 1);
  assert.equal(ticks.sheen, 0.8);
  assert.equal(ticks.requested, 4);
  assert.equal(ticks.count, 4);
  assert.equal(ticks.capped, false);
  assert.equal(ticks.ticks.length, 8);

  const many = rig.tickField({ count: 70 });
  assert.equal(many.requested, 70);
  assert.equal(many.count, 4);
  assert.equal(many.capped, true);
  assert.equal(many.ticks.length, 8);

  const timed = rig.tickField({ time: 1.5 });
  assert.equal(timed.time, 1.5);
  close(timed.meanTickPhase, escapementTicks({
    tier: 'low',
    count: 4,
    time: 1.5,
    seed: 7,
    gear: 1,
    tooth: 1,
    escapement: 1,
    sheen: 0.8,
  }).meanTickPhase);

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(reset.gears, 4);
  assert.equal(reset.ticks, 8);
  assert.equal(rig.updates, 0);

  rig.update(0.05, { tier: 'medium', settings: { seed: 9, sheen: 0.25 } });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.maxGears, 6);
  assert.equal(rig.maxTeeth, 96);
  assert.equal(rig.seed, 9);
  assert.equal(rig.sheen, 0.25);
  assert.equal(rig.snapshot().gears, 5);
  assert.equal(rig.snapshot().ticks, 10);

  assert.equal(rig.setTier({ quality: 'low' }).quality, 'low');
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.gears().tier, 'low');
  assert.throws(() => rig.tickField(null), TypeError);
  assert.throws(() => rig.tickField({ count: 'x' }), TypeError);
  assert.throws(() => rig.tickField({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('clockworkSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = clockworkSnippet();
  assert.equal(snippet.name, 'clockwork');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxGears, 8);
  assert.equal(snippet.maxTeeth, 160);
  assert.equal(snippet.resolution, 1024);
  assert.equal(snippet.gear, 0.6);
  assert.equal(snippet.tooth, 0.55);
  assert.equal(snippet.escapement, 0.5);
  assert.equal(snippet.sheen, 0.45);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, CLOCKWORK_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    CLOCKWORK_MAX_GEARS: 8,
    CLOCKWORK_MAX_TEETH: 160,
    CLOCKWORK_RESOLUTION: 1024,
    CLOCKWORK_GEAR: 0.6,
    CLOCKWORK_TOOTH: 0.55,
    CLOCKWORK_ESCAPEMENT: 0.5,
    CLOCKWORK_SHEEN: 0.45,
    CLOCKWORK_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uGear, { value: 0.6 });
  assert.deepEqual(snippet.uniforms.uTooth, { value: 0.55 });
  assert.deepEqual(snippet.uniforms.uEscapement, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uSheen, { value: 0.45 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, CLOCKWORK_GLSL);

  const positioned = clockworkSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.CLOCKWORK_MAX_GEARS, 4);
  assert.equal(positioned.defines.CLOCKWORK_MAX_TEETH, 48);
  assert.equal(positioned.defines.CLOCKWORK_RESOLUTION, 256);
  assert.equal(positioned.defines.CLOCKWORK_SEED, 42);

  const updated = clockworkSnippet();
  updated.update(0.05, {
    seed: 2.9,
    gear: 99,
    tooth: 99,
    escapement: -99,
    sheen: 99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uGear.value, 1);
  assert.equal(updated.uniforms.uTooth.value, 1);
  assert.equal(updated.uniforms.uEscapement.value, 0);
  assert.equal(updated.uniforms.uSheen.value, 1);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => clockworkSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => clockworkSnippet({ time: 'x' }), TypeError);
  assert.throws(() => clockworkSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => clockworkSnippet({ gear: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { gear: 'x' }), TypeError);
});

test('the clockwork snippet is MIT-marked and hash-pinned', () => {
  assert.equal(CLOCKWORK_GLSL_SHA256, hashOf(CLOCKWORK_GLSL));
  assert.match(CLOCKWORK_GLSL, /^\/\/ Proscenium clockwork helper - MIT License/);
  assert.match(CLOCKWORK_GLSL, /CLOCKWORK_MAX_GEARS/);
  assert.match(CLOCKWORK_GLSL, /CLOCKWORK_MAX_TEETH/);
  assert.match(CLOCKWORK_GLSL, /CLOCKWORK_RESOLUTION/);
  assert.match(CLOCKWORK_GLSL, /uSeed/);
  assert.match(CLOCKWORK_GLSL, /uGear/);
  assert.match(CLOCKWORK_GLSL, /uTooth/);
  assert.match(CLOCKWORK_GLSL, /uEscapement/);
  assert.match(CLOCKWORK_GLSL, /uSheen/);
  assert.match(CLOCKWORK_GLSL, /uReducedMotion/);
});

test('the clockwork module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/clockwork/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveClockworkTier/);
  assert.match(source, /export function clockworkSettings/);
  assert.match(source, /export function gearTrain/);
  assert.match(source, /export function escapementTicks/);
  assert.match(source, /export function clockworkRamp/);
  assert.match(source, /export function createClockworkRig/);
  assert.match(source, /export function clockworkSnippet/);
  assert.match(source, /export const CLOCKWORK_GLSL_SHA256/);
});
