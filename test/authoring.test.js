import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as authoringModule from '../src/authoring/index.js';
import * as defaultEntry from '../src/index.js';
import {
  authoringSettings,
  createAuthoring,
  panelDescriptor,
  resolveAuthoringTier,
  scrubOverSeek,
  shaderHotSwap,
} from '../src/authoring/index.js';

const source = () => readFileSync(new URL('../src/authoring/index.js', import.meta.url), 'utf8');

const descriptor = {
  label: 'Exposure',
  kind: 'number',
  min: -2,
  max: 2,
  step: 0.1,
  get: 'exposure',
  set: 'exposure',
};

test('resolveAuthoringTier maps tiers to panel, field and swap budgets', () => {
  assert.deepEqual(resolveAuthoringTier(), {
    quality: 'high', dev: true, maxPanels: 8, maxFields: 32, maxSwaps: 8,
  });
  assert.deepEqual(resolveAuthoringTier('medium'), {
    quality: 'medium', dev: true, maxPanels: 4, maxFields: 16, maxSwaps: 4,
  });
  assert.deepEqual(resolveAuthoringTier('low'), {
    quality: 'low', dev: false, maxPanels: 2, maxFields: 8, maxSwaps: 2,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.deepEqual(resolveAuthoringTier(tier), {
      quality: 'low', dev: false, maxPanels: 2, maxFields: 8, maxSwaps: 2,
    });
  }
  assert.equal(resolveAuthoringTier({ quality: 'medium' }).maxPanels, 4);
  assert.equal(resolveAuthoringTier({ dev: true, tier: 'low' }).maxFields, 8);
  assert.equal(resolveAuthoringTier('unknown').quality, 'high');
  assert.equal(resolveAuthoringTier(null).quality, 'high');
  assert.notEqual(resolveAuthoringTier('high'), resolveAuthoringTier('high'));
});

test('authoringSettings validates and clamps the authoring descriptor', () => {
  assert.deepEqual(authoringSettings(), {
    maxPanels: 8,
    maxFields: 32,
    maxSwaps: 8,
    scrubTime: 5,
    reducedMotion: false,
    dev: true,
    productionBytes: 0,
    tier: 'high',
  });

  const low = authoringSettings({ tier: 'low' });
  assert.equal(low.dev, false);
  assert.equal(low.productionBytes, 0);
  assert.equal(low.maxPanels, 2);
  assert.equal(low.maxFields, 8);
  assert.equal(low.maxSwaps, 2);
  assert.equal(authoringSettings({ tier: 'static' }).tier, 'low');
  assert.equal(authoringSettings({ dev: false }).dev, false);
  assert.equal(authoringSettings({ dev: false }).productionBytes, 0);
  assert.equal(authoringSettings({ tier: 'low', dev: true }).dev, true);
  assert.equal(authoringSettings({ tier: 'low', dev: true }).maxPanels, 2);

  assert.equal(authoringSettings({ maxPanels: 99 }).maxPanels, 8);
  assert.equal(authoringSettings({ maxPanels: 99, tier: 'low' }).maxPanels, 2);
  assert.equal(authoringSettings({ maxFields: 99, tier: 'medium' }).maxFields, 16);
  assert.equal(authoringSettings({ maxSwaps: 99, tier: 'low' }).maxSwaps, 2);
  assert.equal(authoringSettings({ scrubTime: 0 }).scrubTime, 0.01);
  assert.equal(authoringSettings({ scrubTime: 999 }).scrubTime, 60);
  assert.equal(authoringSettings({ scrubTime: 2.5 }).scrubTime, 2.5);
  assert.equal(authoringSettings({ reducedMotion: true }).reducedMotion, true);
  assert.equal(authoringSettings(authoringSettings()).maxPanels, 8);

  for (const bad of [
    null,
    [],
    'settings',
    { maxPanels: 'x' },
    { maxPanels: 0 },
    { maxPanels: 2.5 },
    { maxFields: 'x' },
    { maxFields: 0 },
    { maxSwaps: 'x' },
    { maxSwaps: 0 },
    { scrubTime: 'x' },
    { reducedMotion: 'yes' },
    { dev: 1 },
  ]) {
    assert.throws(() => authoringSettings(bad), TypeError);
  }
});

test('panelDescriptor validates and clamps tweak-panel descriptors', () => {
  const exposure = panelDescriptor(descriptor);
  assert.deepEqual({
    label: exposure.label,
    kind: exposure.kind,
    min: exposure.min,
    max: exposure.max,
    step: exposure.step,
    get: exposure.get,
    set: exposure.set,
    fields: exposure.fields,
  }, {
    label: 'Exposure',
    kind: 'number',
    min: -2,
    max: 2,
    step: 0.1,
    get: 'exposure',
    set: 'exposure',
    fields: 1,
  });

  const defaults = panelDescriptor({ label: 'Opacity', kind: 'number', get: 'opacity', set: 'opacity' });
  assert.equal(defaults.min, 0);
  assert.equal(defaults.max, 1);
  assert.equal(defaults.step, 0.01);
  assert.equal(defaults.fields, 1);

  const sorted = panelDescriptor({
    label: 'Wide', kind: 'number', min: 9, max: -9, step: 99, get: 'wide', set: 'wide',
  });
  assert.equal(sorted.min, -9);
  assert.equal(sorted.max, 9);
  assert.equal(sorted.step, 18);

  const extreme = panelDescriptor({
    label: 'Extreme', kind: 'number', min: -1e9, max: 1e9, step: 0, get: 'extreme', set: 'extreme',
  });
  assert.equal(extreme.min, -1e6);
  assert.equal(extreme.max, 1e6);
  assert.equal(extreme.step, 1e-6);

  const enabled = panelDescriptor({
    label: 'Enabled', kind: 'boolean', min: 5, max: -5, step: 9, get: 'enabled', set: 'enabled',
  });
  assert.equal(enabled.min, 0);
  assert.equal(enabled.max, 1);
  assert.equal(enabled.step, 1);

  const tint = panelDescriptor({ label: 'Tint', kind: 'color', get: 'tint', set: 'tint' });
  assert.equal(tint.min, 0);
  assert.equal(tint.max, 255);
  assert.equal(tint.step, 1);
  const clampedTint = panelDescriptor({
    label: 'Tint', kind: 'color', min: -5, max: 999, step: 0, get: 'tint', set: 'tint',
  });
  assert.equal(clampedTint.min, 0);
  assert.equal(clampedTint.max, 255);
  assert.equal(clampedTint.step, 1e-6);

  const mode = panelDescriptor({
    label: 'Mode', kind: 'enum', options: ['auto', 'manual'], get: 'mode', set: 'mode', fields: 3,
  });
  assert.deepEqual(mode.options, ['auto', 'manual']);
  assert.equal(mode.min, 0);
  assert.equal(mode.max, 1);
  assert.equal(mode.step, 1);
  assert.equal(mode.fields, 3);
  assert.equal(panelDescriptor({
    label: 'Big', kind: 'number', fields: 99, get: 'big', set: 'big',
  }).fields, 64);

  for (const bad of [
    null,
    [],
    'panel',
    { kind: 'number', get: 'x', set: 'x' },
    { label: '', kind: 'number', get: 'x', set: 'x' },
    { label: 4, kind: 'number', get: 'x', set: 'x' },
    { label: 'X', kind: 'range', get: 'x', set: 'x' },
    { label: 'X', kind: 'number', set: 'x' },
    { label: 'X', kind: 'number', get: '', set: 'x' },
    { label: 'X', kind: 'number', get: 'x' },
    { label: 'X', kind: 'number', get: 'x', set: 5 },
    { label: 'X', kind: 'number', min: 'x', get: 'x', set: 'x' },
    { label: 'X', kind: 'number', max: 'x', get: 'x', set: 'x' },
    { label: 'X', kind: 'number', step: 'x', get: 'x', set: 'x' },
    { label: 'X', kind: 'number', min: 1, max: 1, get: 'x', set: 'x' },
    { label: 'X', kind: 'boolean', min: 'x', get: 'x', set: 'x' },
    { label: 'X', kind: 'number', fields: 0, get: 'x', set: 'x' },
    { label: 'X', kind: 'number', fields: 2.5, get: 'x', set: 'x' },
    { label: 'X', kind: 'enum', get: 'x', set: 'x' },
    { label: 'X', kind: 'enum', options: [], get: 'x', set: 'x' },
    { label: 'X', kind: 'enum', options: ['a', 'a'], get: 'x', set: 'x' },
    { label: 'X', kind: 'enum', options: ['a', ''], get: 'x', set: 'x' },
  ]) {
    assert.throws(() => panelDescriptor(bad), TypeError);
  }
});

test('shaderHotSwap plans a hash-compared hot swap and its no-op path', () => {
  const original = 'void main() { gl_FragColor = vec4(1.0); }';
  const patched = 'void main() { gl_FragColor = vec4(0.5); }';

  const first = shaderHotSwap({ program: 'sky', source: original });
  assert.equal(first.program, 'sky');
  assert.equal(first.swapped, true);
  assert.equal(first.changed, true);
  assert.equal(first.source, original);
  assert.match(first.hash, /^[0-9a-f]{8}$/);
  assert.match(first.previousHash, /^[0-9a-f]{8}$/);
  assert.notEqual(first.hash, first.previousHash);

  const again = shaderHotSwap({ program: 'sky', previous: original, source: original });
  assert.equal(again.program, 'sky');
  assert.equal(again.swapped, false);
  assert.equal(again.changed, false);
  assert.equal(again.source, original);
  assert.equal(again.hash, again.previousHash);
  assert.equal(again.hash, first.hash);

  const changed = shaderHotSwap({ program: 'sky', previous: original, source: patched });
  assert.equal(changed.swapped, true);
  assert.equal(changed.changed, true);
  assert.equal(changed.source, patched);
  assert.notEqual(changed.hash, changed.previousHash);

  const spacing = shaderHotSwap({ program: 'sky', previous: patched, source: `${patched} ` });
  assert.equal(spacing.swapped, true);

  assert.equal(shaderHotSwap({ program: 'first', source: 'x' }).swapped, true);

  for (const bad of [
    null,
    [],
    'plan',
    { source: 'x' },
    { program: '', source: 'x' },
    { program: 4, source: 'x' },
    { program: 'sky', previous: 4, source: 'x' },
    { program: 'sky', previous: null, source: 'x' },
    { program: 'sky' },
    { program: 'sky', source: '' },
    { program: 'sky', source: null },
  ]) {
    assert.throws(() => shaderHotSwap(bad), TypeError);
  }
});

test('scrubOverSeek maps seek progress to a clamped scrub time', () => {
  assert.deepEqual(scrubOverSeek(0.25, 4), { progress: 0.25, duration: 4, time: 1, paused: false });
  assert.deepEqual(scrubOverSeek(0.5, 4), { progress: 0.5, duration: 4, time: 2, paused: false });
  assert.deepEqual(scrubOverSeek(2, 4), { progress: 1, duration: 4, time: 4, paused: false });
  assert.deepEqual(scrubOverSeek(-1, 4), { progress: 0, duration: 4, time: 0, paused: false });
  assert.deepEqual(scrubOverSeek(0.5, 0), { progress: 0.5, duration: 0, time: 0, paused: false });
  assert.deepEqual(scrubOverSeek(0.5, 20), { progress: 0.5, duration: 5, time: 2.5, paused: false });
  assert.deepEqual(
    scrubOverSeek(0.5, 10, { scrubTime: 2 }),
    { progress: 0.5, duration: 2, time: 1, paused: false },
  );
  assert.deepEqual(
    scrubOverSeek(0.5, 4, { reducedMotion: true }),
    { progress: 0.5, duration: 4, time: 0, paused: true },
  );

  for (const bad of ['x', null, undefined, NaN]) {
    assert.throws(() => scrubOverSeek(bad, 4), TypeError);
  }
  for (const bad of ['x', -1, null, undefined, Infinity]) {
    assert.throws(() => scrubOverSeek(0.5, bad), TypeError);
  }
  for (const bad of [null, 'settings', 'settings']) {
    assert.throws(() => scrubOverSeek(0.5, 4, bad), TypeError);
  }
});

test('createAuthoring runs the controller lifecycle and stays inert outside dev', () => {
  const authoring = createAuthoring();
  const initial = authoring.snapshot();
  assert.equal(initial.state, 'active');
  assert.equal(initial.dev, true);
  assert.equal(initial.tier.quality, 'high');
  assert.equal(initial.settings.maxPanels, 8);
  assert.deepEqual(initial.panels, {});
  assert.deepEqual(initial.swaps, {});
  assert.deepEqual(initial.scrub, { progress: 0, time: 0, paused: false });

  const withPanel = authoring.panel(descriptor);
  assert.equal(withPanel.panels.exposure.label, 'Exposure');
  assert.equal(withPanel.panels.exposure.min, -2);

  const withSwap = authoring.swap({ program: 'sky', previous: 'a', source: 'b' });
  assert.equal(withSwap.swaps.sky.swapped, true);
  assert.equal(withSwap.swaps.sky.source, 'b');
  const reSwap = authoring.swap({ program: 'sky', previous: 'b', source: 'b' });
  assert.equal(reSwap.swaps.sky.swapped, false);
  assert.equal(reSwap.swaps.sky.source, 'b');

  const scrubbed = authoring.scrub(0.5, 4);
  assert.deepEqual(scrubbed.scrub, { progress: 0.5, time: 2, paused: false });
  assert.equal(scrubbed.state, 'active');
  assert.equal(scrubbed.panels.exposure.label, 'Exposure');
  assert.equal(scrubbed.swaps.sky.source, 'b');

  const low = createAuthoring({ tier: 'low', dev: true });
  assert.equal(low.snapshot().tier.quality, 'low');
  low.panel({ ...descriptor, get: 'a', set: 'a', fields: 5 });
  low.panel({ ...descriptor, get: 'b', set: 'b', fields: 5 });
  const crowded = low.panel({ ...descriptor, get: 'c', set: 'c', fields: 1 });
  assert.deepEqual(Object.keys(crowded.panels), ['b', 'c']);
  assert.equal(crowded.settings.maxFields, 8);
  assert.ok(crowded.panels.c.fields <= crowded.settings.maxFields);

  low.swap({ program: 'one', source: 'a' });
  low.swap({ program: 'two', source: 'b' });
  const threeSwaps = low.swap({ program: 'three', source: 'c' });
  assert.deepEqual(Object.keys(threeSwaps.swaps), ['two', 'three']);

  const upgraded = low.setTier('high');
  assert.equal(upgraded.tier.quality, 'high');
  assert.equal(upgraded.settings.maxPanels, 8);
  assert.equal(upgraded.settings.maxSwaps, 8);
  assert.deepEqual(Object.keys(upgraded.panels), ['b', 'c']);

  const trimmed = low.setSettings({ maxPanels: 1, maxFields: 2, maxSwaps: 1 });
  assert.equal(trimmed.settings.maxPanels, 1);
  assert.equal(trimmed.settings.maxSwaps, 1);
  assert.deepEqual(Object.keys(trimmed.panels), ['c']);
  assert.deepEqual(Object.keys(trimmed.swaps), ['three']);

  const paused = low.setSettings({ reducedMotion: true });
  assert.equal(paused.static, true);
  assert.equal(paused.scrub.paused, true);
  assert.equal(paused.scrub.time, 0);

  const inert = createAuthoring({ tier: 'low' });
  const still = inert.snapshot();
  assert.equal(still.state, 'inert');
  assert.equal(still.dev, false);
  assert.equal(still.settings.productionBytes, 0);
  assert.deepEqual(inert.panel(descriptor).panels, {});
  assert.deepEqual(inert.swap({ program: 'sky', source: 'x' }).swaps, {});
  assert.deepEqual(inert.scrub(0.5, 4).scrub, { progress: 0, time: 0, paused: false });
  const enabled = inert.setSettings({ dev: true });
  assert.equal(enabled.state, 'active');
  assert.equal(inert.panel(descriptor).panels.exposure.label, 'Exposure');

  assert.throws(() => authoring.panel(null), TypeError);
  assert.throws(() => authoring.swap(null), TypeError);
  assert.throws(() => authoring.scrub('x', 4), TypeError);
  assert.throws(() => authoring.scrub(0.5, -1), TypeError);
  assert.throws(() => authoring.setTier(42), TypeError);
  assert.throws(() => authoring.setSettings(null), TypeError);

  const disposed = authoring.dispose();
  assert.equal(disposed.state, 'disposed');
  assert.deepEqual(disposed.panels, {});
  assert.deepEqual(disposed.swaps, {});
  assert.deepEqual(disposed.scrub, { progress: 0, time: 0, paused: false });
  assert.equal(authoring.dispose().state, 'disposed');
  assert.deepEqual(authoring.panel(descriptor).panels, {});
  assert.deepEqual(authoring.swap({ program: 'sky', source: 'x' }).swaps, {});
  assert.equal(authoring.scrub(0.5, 4).state, 'disposed');
  assert.equal(authoring.setTier('low').state, 'disposed');
  assert.equal(authoring.setSettings({ scrubTime: 2 }).state, 'disposed');
});

test('the authoring module gates on dev and hot-swaps shader source', () => {
  assert.equal(authoringSettings({ tier: 'low' }).dev, false);
  assert.equal(authoringSettings({ tier: 'low' }).productionBytes, 0);
  assert.equal(authoringSettings({ dev: false }).productionBytes, 0);

  const first = shaderHotSwap({ program: 'sky', source: 'void main() {}' });
  assert.equal(first.swapped, true);
  const again = shaderHotSwap({ program: 'sky', previous: 'void main() {}', source: 'void main() {}' });
  assert.equal(again.swapped, false);
  assert.equal(again.source, 'void main() {}');

  for (const name of [
    'resolveAuthoringTier',
    'authoringSettings',
    'panelDescriptor',
    'shaderHotSwap',
    'scrubOverSeek',
    'createAuthoring',
  ]) {
    assert.equal(typeof authoringModule[name], 'function', `${name} is exported`);
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default import`);
  }
  assert.equal('default' in authoringModule, false);

  const text = source();
  assert.doesNotMatch(text, /from ['"]three['"]/);
  assert.doesNotMatch(text, /\b(document|window)\b|addEventListener|querySelector|getContext/);
  assert.doesNotMatch(text, /require\(/);
});
