import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  SORT_GLSL,
  SORT_GLSL_SHA256,
  createSortRig,
  drawOrder,
  packSortKey,
  radixSort,
  resolveSortTier,
  sortSettings,
  sortSnippet,
} from '../src/sort/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');

test('resolveSortTier maps tiers to stable key, pass, radix and resolution budgets', () => {
  assert.deepEqual(resolveSortTier(), {
    quality: 'high',
    maxKeys: 65536,
    maxPasses: 4,
    radix: 256,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveSortTier('medium'), {
    quality: 'medium',
    maxKeys: 16384,
    maxPasses: 3,
    radix: 256,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveSortTier('low'), {
    quality: 'low',
    maxKeys: 4096,
    maxPasses: 2,
    radix: 256,
    resolution: 512,
    enabled: true,
  });
  assert.equal(resolveSortTier({ tier: 'medium' }).maxKeys, 16384);
  assert.equal(resolveSortTier({ quality: 'low' }).resolution, 512);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveSortTier(tier).quality, 'low');
    assert.equal(resolveSortTier(tier).maxKeys, 4096);
  }
  assert.equal(resolveSortTier('unknown').quality, 'high');
  assert.notEqual(resolveSortTier('high'), resolveSortTier('high'));
});

test('sortSettings validates and clamps the sort descriptor', () => {
  assert.deepEqual(sortSettings(), {
    keyBits: 24,
    radix: 256,
    passes: 4,
    depthRange: 100,
    stable: true,
    frontToBack: false,
  });
  assert.deepEqual(sortSettings({
    keyBits: -5,
    radix: 1,
    passes: 0,
    depthRange: -1,
    stable: false,
    frontToBack: true,
  }), {
    keyBits: 8,
    radix: 2,
    passes: 1,
    depthRange: 0.001,
    stable: false,
    frontToBack: true,
  });
  assert.deepEqual(sortSettings({
    keyBits: 999,
    radix: 999,
    passes: 999,
    depthRange: 9999,
    stable: true,
    frontToBack: true,
  }), {
    keyBits: 32,
    radix: 256,
    passes: 8,
    depthRange: 1000,
    stable: true,
    frontToBack: true,
  });
  assert.deepEqual(sortSettings({
    keyBits: 16.6,
    radix: 100.4,
    passes: 2.5,
  }), {
    keyBits: 17,
    radix: 100,
    passes: 3,
    depthRange: 100,
    stable: true,
    frontToBack: false,
  });

  assert.throws(() => sortSettings(null), TypeError);
  assert.throws(() => sortSettings([]), TypeError);
  assert.throws(() => sortSettings('sort'), TypeError);
  assert.throws(() => sortSettings({ keyBits: '24' }), TypeError);
  assert.throws(() => sortSettings({ keyBits: Number.NaN }), TypeError);
  assert.throws(() => sortSettings({ keyBits: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => sortSettings({ radix: true }), TypeError);
  assert.throws(() => sortSettings({ passes: null }), TypeError);
  assert.throws(() => sortSettings({ depthRange: '100' }), TypeError);
  assert.throws(() => sortSettings({ stable: 1 }), TypeError);
  assert.throws(() => sortSettings({ frontToBack: 'no' }), TypeError);
});

test('packSortKey packs depth direction and stable tie index into a bounded key', () => {
  assert.equal(packSortKey(100, 0), 0);
  assert.equal(packSortKey(0, 0), 65535 * 256);
  assert.equal(packSortKey(50, 0), 32767 * 256);
  assert.ok(packSortKey(80, 0) < packSortKey(50, 0));
  assert.ok(packSortKey(50, 0) < packSortKey(20, 0));

  assert.equal(packSortKey(0, 0, { frontToBack: true }), 0);
  assert.equal(packSortKey(100, 0, { frontToBack: true }), 65535 * 256);
  assert.ok(packSortKey(20, 0, { frontToBack: true }) < packSortKey(50, 0, { frontToBack: true }));

  assert.equal(packSortKey(50, 1) - packSortKey(50, 0), 1);
  assert.equal(packSortKey(50, 120, { stable: false }), packSortKey(50, 0, { stable: false }));
  assert.equal(packSortKey(50, 256), packSortKey(50, 0));

  assert.equal(packSortKey(-5, 0), packSortKey(0, 0));
  assert.equal(packSortKey(999, 0), packSortKey(100, 0));

  const narrow = packSortKey(0, 7, { keyBits: 8 });
  assert.equal(narrow, 255);
  const medium = packSortKey(100, 3, { keyBits: 16 });
  assert.equal(medium, 3);
  for (const key of [packSortKey(12, 9), packSortKey(88, 4, { frontToBack: true })]) {
    assert.ok(Number.isInteger(key) && key >= 0 && key < 2 ** 24);
  }

  assert.throws(() => packSortKey(), TypeError);
  assert.throws(() => packSortKey(Number.NaN), TypeError);
  assert.throws(() => packSortKey(Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => packSortKey('10'), TypeError);
  assert.throws(() => packSortKey(10, -1), TypeError);
  assert.throws(() => packSortKey(10, 1.5), TypeError);
  assert.throws(() => packSortKey(10, '0'), TypeError);
  assert.throws(() => packSortKey(10, 0, null), TypeError);
  assert.throws(() => packSortKey(10, 0, []), TypeError);
  assert.throws(() => packSortKey(10, 0, { settings: null }), TypeError);
  assert.throws(() => packSortKey(10, 0, { keyBits: '24' }), TypeError);
});

test('radixSort orders integer keys stably, honours descending and clamps tiers', () => {
  const numbers = [5, 1, 4, 2, 3, 1];
  const sorted = radixSort(numbers);
  assert.deepEqual(sorted.order.map((entry) => entry.value), [1, 1, 2, 3, 4, 5]);
  assert.deepEqual(sorted.order.map((entry) => entry.index), [1, 5, 3, 4, 2, 0]);
  assert.deepEqual(numbers, [5, 1, 4, 2, 3, 1]);
  assert.equal(sorted.tier, 'high');
  assert.equal(sorted.count, 6);
  assert.equal(sorted.capped, false);
  assert.equal(sorted.descending, false);
  assert.equal(sorted.passes, 4);
  assert.equal(sorted.radix, 256);

  const typed = [
    { key: 3, id: 'a' },
    { key: 1, id: 'b' },
    { key: 3, id: 'c' },
    { key: 1, id: 'd' },
  ];
  const ascending = radixSort(typed);
  assert.deepEqual(ascending.order.map((entry) => entry.value.id), ['b', 'd', 'a', 'c']);
  const descending = radixSort(typed, { descending: true });
  assert.deepEqual(descending.order.map((entry) => entry.value.id), ['a', 'c', 'b', 'd']);
  assert.equal(descending.descending, true);
  assert.deepEqual(typed.map((entry) => entry.id), ['a', 'b', 'c', 'd']);

  const low = radixSort(typed, { tier: 'low' });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxKeys, 4096);
  assert.equal(low.maxPasses, 2);
  assert.equal(low.passes, 2);
  const medium = radixSort(typed, { tier: 'medium' });
  assert.equal(medium.passes, 3);

  const many = Array.from({ length: 4100 }, (_, index) => index);
  const capped = radixSort(many, { tier: 'low' });
  assert.equal(capped.capped, true);
  assert.equal(capped.count, 4096);
  assert.equal(capped.order[0].value, 0);

  const narrow = radixSort(typed, { settings: { radix: 16, passes: 2 } });
  assert.equal(narrow.radix, 16);
  assert.equal(narrow.passes, 2);
  assert.deepEqual(narrow.order.map((entry) => entry.value.id), ['b', 'd', 'a', 'c']);

  assert.throws(() => radixSort('nope'), TypeError);
  assert.throws(() => radixSort([-1]), TypeError);
  assert.throws(() => radixSort([1.5]), TypeError);
  assert.throws(() => radixSort(['1']), TypeError);
  assert.throws(() => radixSort([{ id: 'x' }]), TypeError);
  assert.throws(() => radixSort([{ key: '1' }]), TypeError);
  assert.throws(() => radixSort([{ key: -1 }]), TypeError);
  assert.throws(() => radixSort([[1]]), TypeError);
  assert.throws(() => radixSort(null), TypeError);
  assert.throws(() => radixSort([1], null), TypeError);
  assert.throws(() => radixSort([1], []), TypeError);
  assert.throws(() => radixSort([1], { descending: 'yes' }), TypeError);
  assert.throws(() => radixSort([1], { settings: null }), TypeError);
  assert.throws(() => radixSort([1], { passes: '4' }), TypeError);
});

test('drawOrder sorts transparent instances by depth with stable ties and reduced-motion order', () => {
  const instances = [
    { id: 'mid', depth: 50 },
    { id: 'far', depth: 90 },
    { id: 'near', depth: 10 },
  ];
  const back = drawOrder(instances);
  assert.deepEqual(back.order.map((entry) => entry.id), ['far', 'mid', 'near']);
  assert.deepEqual(back.order.map((entry) => entry.position), [0, 1, 2]);
  assert.deepEqual(back.order.map((entry) => entry.index), [1, 0, 2]);
  assert.equal(back.sorted, true);
  assert.equal(back.reducedMotion, false);
  assert.equal(back.frontToBack, false);
  assert.equal(back.count, 3);
  assert.equal(back.capped, false);
  assert.deepEqual(instances.map((entry) => entry.id), ['mid', 'far', 'near']);

  const front = drawOrder(instances, { frontToBack: true });
  assert.deepEqual(front.order.map((entry) => entry.id), ['near', 'mid', 'far']);
  assert.equal(front.frontToBack, true);

  const ties = [
    { id: 'a', depth: 20 },
    { id: 'b', depth: 20 },
    { id: 'c', depth: 20 },
  ];
  assert.deepEqual(drawOrder(ties).order.map((entry) => entry.id), ['a', 'b', 'c']);
  assert.deepEqual(
    drawOrder(ties, { frontToBack: true }).order.map((entry) => entry.id),
    ['a', 'b', 'c'],
  );

  const still = drawOrder(instances, { reducedMotion: true });
  assert.deepEqual(still.order.map((entry) => entry.id), ['mid', 'far', 'near']);
  assert.equal(still.reducedMotion, true);
  assert.equal(still.sorted, false);
  assert.deepEqual(still.order.map((entry) => entry.position), [0, 1, 2]);

  const anonymous = drawOrder([{ depth: 5 }, { depth: 1 }]);
  assert.deepEqual(anonymous.order.map((entry) => entry.id), [0, 1]);
  for (const entry of back.order) {
    assert.ok(Number.isInteger(entry.key) && entry.key >= 0);
  }

  const many = Array.from({ length: 4100 }, (_, index) => ({ id: index, depth: index }));
  const capped = drawOrder(many, { tier: 'low' });
  assert.equal(capped.capped, true);
  assert.equal(capped.count, 4096);
  assert.equal(capped.keyBits, 16);
  assert.equal(capped.passes, 2);
  assert.ok(capped.order.every((entry) => entry.id < 4096));

  assert.throws(() => drawOrder('nope'), TypeError);
  assert.throws(() => drawOrder(null), TypeError);
  assert.throws(() => drawOrder([null]), TypeError);
  assert.throws(() => drawOrder([[]]), TypeError);
  assert.throws(() => drawOrder(['x']), TypeError);
  assert.throws(() => drawOrder([{ id: 'a' }]), TypeError);
  assert.throws(() => drawOrder([{ depth: '10' }]), TypeError);
  assert.throws(() => drawOrder([{ depth: Number.NaN }]), TypeError);
  assert.throws(() => drawOrder([{ depth: 1 }], null), TypeError);
  assert.throws(() => drawOrder([{ depth: 1 }], []), TypeError);
  assert.throws(() => drawOrder([{ depth: 1 }], { reducedMotion: 'yes' }), TypeError);
  assert.throws(() => drawOrder([{ depth: 1 }], { settings: null }), TypeError);
});

test('createSortRig sorts, freezes while hidden, holds reduced-motion order and switches tiers', () => {
  const rig = createSortRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxKeys, 65536);
  assert.equal(rig.updates, 0);
  assert.deepEqual(rig.snapshot().order, []);
  assert.equal(rig.snapshot().frozen, false);

  const first = rig.update([
    { id: 'mid', depth: 50 },
    { id: 'far', depth: 90 },
    { id: 'near', depth: 10 },
  ]);
  assert.deepEqual(first.order.map((entry) => entry.id), ['far', 'mid', 'near']);
  assert.equal(first.updates, 1);
  assert.equal(first.sorted, true);

  const still = rig.update(
    [{ id: 'near', depth: 1 }, { id: 'far', depth: 2 }],
    { reducedMotion: true },
  );
  assert.deepEqual(still.order.map((entry) => entry.id), ['near', 'far']);
  assert.equal(still.reducedMotion, true);
  assert.equal(still.frozen, true);
  assert.equal(still.sorted, false);

  const resumed = rig.update(
    [{ id: 'near', depth: 1 }, { id: 'far', depth: 2 }],
    { reducedMotion: false },
  );
  assert.deepEqual(resumed.order.map((entry) => entry.id), ['far', 'near']);
  assert.equal(resumed.sorted, true);

  const frozen = rig.update(
    [{ id: 'a', depth: 100 }, { id: 'b', depth: 1 }],
    { visible: false },
  );
  assert.deepEqual(frozen.order.map((entry) => entry.id), ['far', 'near']);
  assert.equal(frozen.frozen, true);
  assert.equal(frozen.visible, false);

  const visible = rig.update(
    [{ id: 'a', depth: 100 }, { id: 'b', depth: 1 }],
    { visible: true },
  );
  assert.deepEqual(visible.order.map((entry) => entry.id), ['a', 'b']);
  assert.equal(visible.frozen, false);

  const low = rig.update(
    [{ id: 'a', depth: 100 }, { id: 'b', depth: 1 }],
    { tier: 'low', settings: { passes: 8, frontToBack: true } },
  );
  assert.equal(low.tier, 'low');
  assert.equal(low.maxKeys, 4096);
  assert.equal(low.passes, 2);
  assert.equal(low.frontToBack, true);
  assert.deepEqual(low.order.map((entry) => entry.id), ['b', 'a']);

  const cloned = rig.snapshot();
  cloned.order[0].id = 'mutated';
  assert.equal(rig.snapshot().order[0].id, 'b');

  const reset = rig.reset();
  assert.deepEqual(reset.order, []);
  assert.equal(reset.count, 0);
  assert.equal(rig.updates, 0);

  assert.equal(rig.setTier('medium').maxKeys, 16384);
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.setSettings({ radix: 16, passes: 5 }).radix, 16);
  assert.equal(rig.passes, 3);
  assert.equal(rig.snippet({ reducedMotion: true }).uniforms.uReducedMotion.value, 1);

  assert.throws(() => createSortRig(null), TypeError);
  assert.throws(() => createSortRig([]), TypeError);
  assert.throws(() => createSortRig({ settings: null }), TypeError);
  assert.throws(() => createSortRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createSortRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(null), TypeError);
  assert.throws(() => rig.update('x'), TypeError);
  assert.throws(() => rig.update([], null), TypeError);
  assert.throws(() => rig.update([], []), TypeError);
  assert.throws(() => rig.update([], { settings: null }), TypeError);
  assert.throws(() => rig.update([], { reducedMotion: 'no' }), TypeError);
  assert.throws(() => rig.update([], { visible: 'yes' }), TypeError);
  assert.throws(() => rig.update([{ depth: 'x' }]), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.setSettings({ passes: '4' }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('sortSnippet exposes tier defines, live uniforms and a pinned MIT shader hash', () => {
  assert.equal(hashOf(SORT_GLSL), SORT_GLSL_SHA256);
  assert.match(SORT_GLSL, /MIT License/);
  assert.match(SORT_GLSL, /precision highp float/);

  const snippet = sortSnippet();
  assert.equal(snippet.name, 'sort');
  assert.equal(snippet.fragment, SORT_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, SORT_GLSL_SHA256);
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxKeys, 65536);
  assert.equal(snippet.maxPasses, 4);
  assert.equal(snippet.resolution, 2048);
  assert.equal(snippet.radix, 256);
  assert.equal(snippet.passes, 4);
  assert.equal(snippet.enabled, true);
  assert.deepEqual(snippet.defines, {
    SORT_MAX_KEYS: 65536,
    SORT_MAX_PASSES: 4,
    SORT_RADIX: 256,
    SORT_RESOLUTION: 2048,
    SORT_KEY_BITS: 24,
    SORT_PASSES: 4,
    SORT_DEPTH_RANGE: 100,
    SORT_STABLE: 1,
    SORT_FRONT_TO_BACK: 0,
  });
  assert.deepEqual(snippet.uniforms, {
    uKeyBits: { value: 24 },
    uRadix: { value: 256 },
    uPasses: { value: 4 },
    uDepthRange: { value: 100 },
    uStable: { value: 1 },
    uFrontToBack: { value: 0 },
    uReducedMotion: { value: 0 },
  });

  const low = sortSnippet({
    tier: 'low',
    passes: 8,
    radix: 16,
    stable: false,
    frontToBack: true,
    reducedMotion: true,
  });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxKeys, 4096);
  assert.equal(low.maxPasses, 2);
  assert.equal(low.passes, 2);
  assert.equal(low.radix, 16);
  assert.equal(low.defines.SORT_MAX_KEYS, 4096);
  assert.equal(low.defines.SORT_STABLE, 0);
  assert.equal(low.defines.SORT_FRONT_TO_BACK, 1);
  assert.equal(low.uniforms.uRadix.value, 16);
  assert.equal(low.uniforms.uPasses.value, 2);
  assert.equal(low.uniforms.uStable.value, 0);
  assert.equal(low.uniforms.uFrontToBack.value, 1);
  assert.equal(low.uniforms.uReducedMotion.value, 1);

  const updated = sortSnippet();
  updated.update(0.1, {
    keyBits: 999,
    radix: 9999,
    passes: 99,
    depthRange: 9999,
    stable: false,
    frontToBack: true,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uKeyBits.value, 32);
  assert.equal(updated.uniforms.uRadix.value, 256);
  assert.equal(updated.uniforms.uPasses.value, 4);
  assert.equal(updated.uniforms.uDepthRange.value, 1000);
  assert.equal(updated.uniforms.uStable.value, 0);
  assert.equal(updated.uniforms.uFrontToBack.value, 1);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);
  updated.update(0, {
    keyBits: -1,
    radix: 0,
    passes: 0,
    depthRange: -1,
    stable: true,
    frontToBack: false,
    reducedMotion: false,
  });
  assert.equal(updated.uniforms.uKeyBits.value, 8);
  assert.equal(updated.uniforms.uRadix.value, 2);
  assert.equal(updated.uniforms.uPasses.value, 1);
  assert.equal(updated.uniforms.uDepthRange.value, 0.001);
  assert.equal(updated.uniforms.uStable.value, 1);
  assert.equal(updated.uniforms.uFrontToBack.value, 0);
  assert.equal(updated.uniforms.uReducedMotion.value, 0);
  updated.update(0, null);
  updated.update(0);
  updated.update(0, {});
  assert.equal(updated.uniforms.uKeyBits.value, 8);

  assert.throws(() => sortSnippet(null), TypeError);
  assert.throws(() => sortSnippet([]), TypeError);
  assert.throws(() => sortSnippet('sort'), TypeError);
  assert.throws(() => sortSnippet({ settings: null }), TypeError);
  assert.throws(() => sortSnippet({ settings: [] }), TypeError);
  assert.throws(() => sortSnippet({ passes: '4' }), TypeError);
  assert.throws(() => sortSnippet({ keyBits: Number.NaN }), TypeError);
  assert.throws(() => sortSnippet({ radix: null }), TypeError);
  assert.throws(() => sortSnippet({ depthRange: '100' }), TypeError);
  assert.throws(() => sortSnippet({ stable: 1 }), TypeError);
  assert.throws(() => sortSnippet({ frontToBack: 'yes' }), TypeError);
  assert.throws(() => sortSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(Number.NaN, {}), TypeError);
  assert.throws(() => updated.update('0', {}), TypeError);
  assert.throws(() => updated.update(0, 'args'), TypeError);
  assert.throws(() => updated.update(0, []), TypeError);
  assert.throws(() => updated.update(0, { keyBits: '24' }), TypeError);
  assert.throws(() => updated.update(0, { radix: '256' }), TypeError);
  assert.throws(() => updated.update(0, { passes: null }), TypeError);
  assert.throws(() => updated.update(0, { depthRange: '10' }), TypeError);
  assert.throws(() => updated.update(0, { stable: 'yes' }), TypeError);
  assert.throws(() => updated.update(0, { frontToBack: 1 }), TypeError);
  assert.throws(() => updated.update(0, { reducedMotion: 'no' }), TypeError);
});

test('the sort module exports the documented helpers and imports no three', async () => {
  const namespace = await import('../src/sort/index.js');
  for (const name of [
    'resolveSortTier',
    'sortSettings',
    'packSortKey',
    'radixSort',
    'drawOrder',
    'createSortRig',
    'sortSnippet',
  ]) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported`);
  }
  assert.equal(typeof namespace.SORT_GLSL, 'string');
  assert.equal(typeof namespace.SORT_GLSL_SHA256, 'string');
  const source = readFileSync(new URL('../src/sort/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(?\s*['"]three['"]/);
  assert.doesNotMatch(source, /new\s+THREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /addEventListener|removeEventListener/);
});
