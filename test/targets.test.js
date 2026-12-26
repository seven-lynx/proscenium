import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import * as targetsModule from '../src/targets/index.js';
import {
  createTargetPool,
  mipChain,
  resolveTargetsTier,
  targetDescriptor,
  targetsSettings,
} from '../src/targets/index.js';

const source = () => readFileSync(new URL('../src/targets/index.js', import.meta.url), 'utf8');

const HIGH = 64 * 1024 * 1024;
const MEDIUM = 32 * 1024 * 1024;
const LOW = 16 * 1024 * 1024;

test('resolveTargetsTier maps tiers to memory and resolution budgets', () => {
  assert.deepEqual(resolveTargetsTier(), {
    quality: 'high',
    memoryBytes: HIGH,
    maxResolution: 2048,
    maxTargets: 16,
    maxMipLevels: 12,
    maxSamples: 4,
  });
  assert.deepEqual(resolveTargetsTier('medium'), {
    quality: 'medium',
    memoryBytes: MEDIUM,
    maxResolution: 1024,
    maxTargets: 8,
    maxMipLevels: 10,
    maxSamples: 2,
  });
  assert.deepEqual(resolveTargetsTier('low'), {
    quality: 'low',
    memoryBytes: LOW,
    maxResolution: 512,
    maxTargets: 4,
    maxMipLevels: 8,
    maxSamples: 1,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.deepEqual(resolveTargetsTier(tier), resolveTargetsTier('low'));
  }
  assert.equal(resolveTargetsTier({ quality: 'medium' }).maxResolution, 1024);
  assert.equal(resolveTargetsTier({ tier: 'low' }).maxTargets, 4);
  assert.equal(resolveTargetsTier('unknown').quality, 'high');
  assert.equal(resolveTargetsTier(null).quality, 'high');
  assert.notEqual(resolveTargetsTier('high'), resolveTargetsTier('high'));
});

test('targetsSettings validates and clamps the pool budgets', () => {
  assert.deepEqual(targetsSettings(), {
    memoryBytes: HIGH,
    maxResolution: 2048,
    maxTargets: 16,
    mipLevels: 12,
    samples: 1,
    format: 'rgba8',
    reducedMotion: false,
    tier: 'high',
  });
  assert.equal(targetsSettings({ memoryBytes: 1e12 }).memoryBytes, HIGH);
  assert.equal(targetsSettings({ memoryBytes: 1 }).memoryBytes, 65536);
  assert.equal(targetsSettings({ maxResolution: 99999 }).maxResolution, 2048);
  assert.equal(targetsSettings({ maxResolution: 1 }).maxResolution, 16);
  assert.equal(targetsSettings({ maxTargets: 99, tier: 'low' }).maxTargets, 4);
  assert.equal(targetsSettings({ maxTargets: 99, tier: 'medium' }).maxTargets, 8);
  assert.equal(targetsSettings({ mipLevels: 99, tier: 'medium' }).mipLevels, 10);
  assert.equal(targetsSettings({ samples: 8, tier: 'medium' }).samples, 2);
  assert.equal(targetsSettings({ samples: 0 }).samples, 1);
  assert.equal(targetsSettings({ maxTargets: 0 }).maxTargets, 1);
  assert.equal(targetsSettings({ mipLevels: 0 }).mipLevels, 1);
  assert.equal(targetsSettings({ samples: 99, tier: 'low' }).samples, 1);
  assert.equal(targetsSettings({ format: 'rgba16f' }).format, 'rgba16f');
  assert.equal(targetsSettings({ format: 'rgba16f', tier: 'low' }).format, 'rgba8');
  assert.equal(targetsSettings({ format: 'depth24', tier: 'low' }).format, 'depth24');
  assert.equal(targetsSettings({ reducedMotion: true }).reducedMotion, true);
  assert.equal(targetsSettings({ tier: 'static' }).tier, 'low');
  assert.equal(targetsSettings({ memoryBytes: 1024 * 1024, tier: 'low' }).memoryBytes, 1024 * 1024);

  for (const bad of [
    null,
    [],
    'settings',
    { memoryBytes: 'x' },
    { maxResolution: 'x' },
    { maxTargets: 'x' },
    { maxTargets: 1.5 },
    { mipLevels: 1.5 },
    { samples: 'x' },
    { format: 'rgb' },
    { format: 4 },
    { reducedMotion: 'yes' },
  ]) {
    assert.throws(() => targetsSettings(bad), TypeError);
  }
});

test('ordered target descriptors stay in order and inside the tier budget', () => {
  const settings = targetsSettings({ memoryBytes: 4 * 1024 * 1024 });
  assert.deepEqual(
    targetDescriptor({ name: 'scene', width: 256, height: 128 }, settings),
    { name: 'scene', width: 256, height: 128, format: 'rgba8', mips: 1, bytes: 131072 },
  );
  const mipped = targetDescriptor(
    { name: 'bloom', width: 64, height: 64, mips: 3, format: 'rgba16f' },
    settings,
  );
  assert.equal(mipped.bytes, 43008);
  assert.equal(mipped.mips, 3);

  const clamped = targetDescriptor({ name: 'big', width: 9999, height: 9999 });
  assert.equal(clamped.width, 2048);
  assert.equal(clamped.height, 2048);
  assert.equal(clamped.bytes, 16777216);
  assert.equal(targetDescriptor({ name: 'tiny', width: 1, height: 1 }).bytes, 4);

  const list = targetDescriptor(
    [
      { name: 'a', width: 64, height: 64 },
      { name: 'b', width: 32, height: 32 },
      { name: 'c', width: 128, height: 128 },
    ],
    targetsSettings({ memoryBytes: 20496 }),
  );
  assert.deepEqual(list.descriptors.map((item) => item.name), ['a', 'b']);
  assert.deepEqual(list.dropped, ['c']);
  assert.equal(list.bytes, 20480);
  assert.equal(list.withinBudget, false);
  const kept = targetDescriptor(
    [{ name: 'a', width: 64, height: 64 }],
    targetsSettings({ memoryBytes: 20496 }),
  );
  assert.equal(kept.withinBudget, true);
  assert.deepEqual(kept.dropped, []);

  assert.throws(
    () => targetDescriptor({ name: 'x', width: 2048, height: 2048 }, targetsSettings({ memoryBytes: 1024 * 1024 })),
    RangeError,
  );
  for (const bad of [null, [], 'descriptor', { width: 16, height: 16 }, { name: '', width: 8, height: 8 }]) {
    assert.throws(() => targetDescriptor(bad), TypeError);
  }
  for (const bad of [
    { name: 'x', width: 0, height: 8 },
    { name: 'x', width: 8, height: -1 },
    { name: 'x', width: '8', height: 8 },
    { name: 'x', width: 8, height: 8, mips: 0 },
    { name: 'x', width: 8, height: 8, format: 'rgb' },
  ]) {
    assert.throws(() => targetDescriptor(bad), TypeError);
  }
  assert.throws(
    () => targetDescriptor([
      { name: 'same', width: 8, height: 8 },
      { name: 'same', width: 16, height: 16 },
    ]),
    TypeError,
  );
});

test('mipChain halves a base resolution to one pixel inside the memory budget', () => {
  const chain = mipChain(256);
  assert.deepEqual(chain.levels.map((level) => [level.width, level.height]), [
    [256, 256],
    [128, 128],
    [64, 64],
    [32, 32],
    [16, 16],
    [8, 8],
    [4, 4],
    [2, 2],
    [1, 1],
  ]);
  assert.equal(chain.count, 9);
  assert.deepEqual(chain.levels[0], { level: 0, width: 256, height: 256, bytes: 262144 });
  assert.equal(chain.bytes, 349524);
  assert.equal(chain.truncated, false);

  const rect = mipChain({ width: 64, height: 32 });
  assert.deepEqual(rect.levels.map((level) => level.width), [64, 32, 16, 8, 4, 2, 1]);
  assert.deepEqual(rect.levels.map((level) => level.height), [32, 16, 8, 4, 2, 1, 1]);
  assert.equal(rect.bytes, 10924);

  assert.equal(mipChain(4096, { tier: 'low' }).levels[0].width, 512);
  assert.equal(mipChain(1024, { format: 'rgba16f' }).bytes, 11184808);

  const capped = mipChain(256, { memoryBytes: 300000 });
  assert.equal(capped.count, 1);
  assert.equal(capped.bytes, 262144);
  assert.equal(capped.truncated, true);
  assert.throws(() => mipChain(256, { memoryBytes: 200000 }), RangeError);

  for (const bad of ['x', 0, -5, 1.5, null, { width: 0, height: 8 }, { width: 8 }]) {
    if (bad === null) continue;
    assert.throws(() => mipChain(bad), TypeError);
  }
  assert.throws(() => mipChain(256, null), TypeError);
  assert.throws(() => mipChain(256, { format: 'rgb' }), TypeError);
});

test('the targets module pools render targets and budgets the mip chain', () => {
  const pool = createTargetPool({ memoryBytes: 400000 });
  const first = pool.acquire('scene', { width: 256, height: 256 });
  assert.equal(first.state, 'active');
  assert.equal(first.static, false);
  assert.equal(first.active, 1);
  assert.equal(first.free, 0);
  assert.equal(first.bytes, 262144);
  assert.deepEqual(first.targets[0], {
    name: 'scene', width: 256, height: 256, format: 'rgba8', mips: 1, bytes: 262144,
  });
  assert.deepEqual(first.ledger, {
    created: 1, reused: 0, resized: 0, released: 0, disposed: 0, live: 1,
  });

  const two = pool.acquire('bloom', { width: 128, height: 128 });
  assert.equal(two.active, 2);
  assert.equal(two.bytes, 327680);
  assert.deepEqual(two.targets.map((item) => item.name), ['scene', 'bloom']);
  assert.equal(two.ledger.created, 2);

  const released = pool.release('scene');
  assert.equal(released.active, 1);
  assert.equal(released.free, 1);
  assert.equal(released.bytes, 327680);
  assert.equal(released.released[0].name, 'scene');
  assert.equal(released.ledger.released, 1);
  assert.equal(released.ledger.live, 2);

  const reused = pool.acquire('mirror', { width: 256, height: 256 });
  assert.equal(reused.active, 2);
  assert.equal(reused.free, 0);
  assert.deepEqual(reused.targets.map((item) => item.name), ['bloom', 'mirror']);
  assert.equal(reused.targets[1].bytes, 262144);
  assert.equal(reused.ledger.reused, 1);
  assert.equal(reused.ledger.created, 2);
  assert.equal(reused.ledger.live, 2);

  const resized = pool.acquire('bloom', { width: 64, height: 64 });
  assert.equal(resized.targets.find((item) => item.name === 'bloom').bytes, 16384);
  assert.equal(resized.bytes, 278528);
  assert.equal(resized.ledger.resized, 1);
  assert.equal(resized.ledger.created, 3);
  assert.equal(resized.ledger.disposed, 1);
  assert.equal(resized.ledger.live, 2);
  assert.equal(pool.acquire('bloom', { width: 64, height: 64 }).ledger.resized, 1);

  const low = pool.setTier('low');
  assert.equal(low.tier.quality, 'low');
  assert.equal(low.settings.maxResolution, 512);
  assert.equal(low.settings.maxTargets, 4);
  assert.equal(low.bytes, 278528);
  const tight = pool.setSettings({ maxTargets: 2 });
  assert.equal(tight.settings.maxTargets, 2);
  assert.throws(() => pool.acquire('extra', { width: 16, height: 16 }), RangeError);

  const done = pool.dispose();
  assert.equal(done.state, 'disposed');
  assert.equal(done.active, 0);
  assert.equal(done.free, 0);
  assert.equal(done.bytes, 0);
  assert.deepEqual(done.targets, []);
  assert.equal(done.ledger.live, 0);
  assert.equal(done.ledger.created, 3);
  assert.equal(done.ledger.disposed, 3);
  assert.equal(pool.dispose().state, 'disposed');
  assert.equal(pool.release('scene').state, 'disposed');
  assert.equal(pool.setSettings({ maxTargets: 1 }).state, 'disposed');
  assert.equal(pool.acquire('late', { width: 8, height: 8 }).active, 0);
});

test('the pool evicts released targets and refuses a target over budget', () => {
  const evict = createTargetPool({ memoryBytes: 300000 });
  evict.acquire('a', { width: 256, height: 256 });
  evict.release('a');
  const after = evict.acquire('b', { width: 128, height: 128 });
  assert.equal(after.free, 0);
  assert.equal(after.bytes, 65536);
  assert.equal(after.ledger.disposed, 1);
  assert.equal(after.ledger.created, 2);
  assert.equal(after.ledger.live, 1);

  const tight = createTargetPool({ memoryBytes: 200000 });
  assert.throws(() => tight.acquire('a', { width: 256, height: 256 }), RangeError);
  assert.equal(tight.snapshot().ledger.created, 0);
});

test('the reduced-motion targets plan acquires once and never resizes', () => {
  const pool = createTargetPool({ reducedMotion: true });
  const plan = pool.acquire('bloom', { width: 512, height: 512 });
  assert.equal(plan.static, true);
  assert.equal(plan.targets[0].width, 512);
  const again = pool.acquire('bloom', { width: 1024, height: 1024 });
  assert.equal(again.targets.length, 1);
  assert.equal(again.targets[0].width, 512);
  assert.equal(again.ledger.resized, 0);
  assert.equal(again.ledger.created, 1);

  const other = pool.acquire('glow', { width: 1024, height: 1024 });
  assert.equal(other.active, 2);
  assert.equal(other.targets[1].width, 512);
  assert.equal(other.ledger.created, 2);
  const switched = pool.setTier('low');
  assert.equal(switched.tier.quality, 'low');
  assert.deepEqual(switched.targets.map((item) => item.width), [512, 512]);
  const patched = pool.setSettings({ maxResolution: 256 });
  assert.deepEqual(patched.targets.map((item) => item.width), [512, 512]);
});

test('invalid pool input throws and the helpers stay off the default import', () => {
  const pool = createTargetPool();
  assert.throws(() => createTargetPool(null), TypeError);
  assert.throws(() => createTargetPool([]), TypeError);
  assert.throws(() => createTargetPool({ memoryBytes: 'x' }), TypeError);
  assert.throws(() => pool.acquire(''), TypeError);
  assert.throws(() => pool.acquire(42, { width: 8, height: 8 }), TypeError);
  assert.throws(() => pool.acquire('x', null), TypeError);
  assert.throws(() => pool.acquire('x', { width: '8', height: 8 }), TypeError);
  assert.throws(() => pool.release('missing'), TypeError);
  assert.throws(() => pool.release(7), TypeError);
  assert.throws(() => pool.setTier(42), TypeError);
  assert.throws(() => pool.setSettings(null), TypeError);

  for (const name of [
    'resolveTargetsTier', 'targetsSettings', 'targetDescriptor', 'mipChain', 'createTargetPool',
  ]) {
    assert.equal(typeof targetsModule[name], 'function', `${name} is exported`);
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default import`);
  }
  assert.equal('default' in targetsModule, false);

  const text = source();
  assert.doesNotMatch(text, /from ['"]three['"]/);
  assert.doesNotMatch(text, /\b(document|window)\b|addEventListener|querySelector|getContext/);
  assert.doesNotMatch(text, /require\(/);
});
