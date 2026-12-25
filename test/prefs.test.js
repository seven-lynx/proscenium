import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  PREF_KEYS,
  createPrefsWatcher,
  prefsSettings,
  prefsSignals,
  readPrefs,
  resolvePrefsTier,
} from '../src/prefs/index.js';

const source = () => readFileSync(new URL('../src/prefs/index.js', import.meta.url), 'utf8');

test('resolvePrefsTier maps tiers to signal, subscription and override budgets', () => {
  assert.deepEqual(PREF_KEYS, [
    'reducedMotion', 'reducedTransparency', 'contrast', 'forcedColors', 'saveData',
    'deviceMemoryGB', 'hardwareConcurrency', 'battery', 'connection',
  ]);
  assert.ok(Object.isFrozen(PREF_KEYS));
  assert.deepEqual(resolvePrefsTier(), {
    quality: 'high',
    maxSignals: 12,
    maxSubscriptions: 4,
    maxOverrides: 8,
    enabled: true,
  });
  assert.deepEqual(resolvePrefsTier('medium'), {
    quality: 'medium',
    maxSignals: 8,
    maxSubscriptions: 2,
    maxOverrides: 4,
    enabled: true,
  });
  assert.deepEqual(resolvePrefsTier('low'), {
    quality: 'low',
    maxSignals: 4,
    maxSubscriptions: 1,
    maxOverrides: 2,
    enabled: true,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolvePrefsTier(tier).quality, 'low');
    assert.equal(resolvePrefsTier(tier).maxSignals, 4);
  }
  assert.equal(resolvePrefsTier({ quality: 'medium' }).maxSubscriptions, 2);
  assert.equal(resolvePrefsTier({ tier: 'low' }).maxOverrides, 2);
  assert.equal(resolvePrefsTier('unknown').quality, 'high');
  assert.equal(resolvePrefsTier(null).quality, 'high');
  assert.notEqual(resolvePrefsTier('high'), resolvePrefsTier('high'));
});

test('prefsSettings validates and clamps the preference descriptor', () => {
  assert.deepEqual(prefsSettings(), {
    reducedMotion: false,
    saveData: false,
    lowBattery: 0.2,
    minMemoryGB: 2,
    minCores: 2,
    respectSaveData: true,
    staticOnReducedMotion: true,
  });
  assert.deepEqual(prefsSettings({
    reducedMotion: true,
    saveData: true,
    lowBattery: 0.35,
    minMemoryGB: 4,
    minCores: 4,
    respectSaveData: false,
    staticOnReducedMotion: false,
  }), {
    reducedMotion: true,
    saveData: true,
    lowBattery: 0.35,
    minMemoryGB: 4,
    minCores: 4,
    respectSaveData: false,
    staticOnReducedMotion: false,
  });
  assert.equal(prefsSettings({ lowBattery: -1 }).lowBattery, 0);
  assert.equal(prefsSettings({ lowBattery: 9 }).lowBattery, 1);
  assert.equal(prefsSettings({ minMemoryGB: -1 }).minMemoryGB, 0);
  assert.equal(prefsSettings({ minMemoryGB: 999 }).minMemoryGB, 64);
  assert.equal(prefsSettings({ minCores: 0 }).minCores, 1);
  assert.equal(prefsSettings({ minCores: 999 }).minCores, 64);
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => prefsSettings(bad), TypeError);
  }
  for (const key of ['lowBattery', 'minMemoryGB', 'minCores']) {
    for (const bad of [null, '2', Number.NaN, Infinity, true]) {
      assert.throws(() => prefsSettings({ [key]: bad }), TypeError);
    }
  }
  for (const key of ['reducedMotion', 'saveData', 'respectSaveData', 'staticOnReducedMotion']) {
    for (const bad of [null, 1, 'yes']) {
      assert.throws(() => prefsSettings({ [key]: bad }), TypeError);
    }
  }
});

test('readPrefs normalizes plain sources with defaults and validation', () => {
  assert.deepEqual(readPrefs(), {
    reducedMotion: false,
    reducedTransparency: false,
    contrast: 'no-preference',
    forcedColors: 'none',
    saveData: false,
    deviceMemoryGB: 0,
    hardwareConcurrency: 0,
    battery: null,
    connection: null,
  });
  assert.deepEqual(readPrefs({
    reducedMotion: true,
    reducedTransparency: true,
    contrast: 'more',
    forcedColors: true,
    saveData: true,
    deviceMemoryGB: 4,
    hardwareConcurrency: 8,
    battery: { charging: false, level: 0.15 },
    connection: { effectiveType: '3g', saveData: true },
  }), {
    reducedMotion: true,
    reducedTransparency: true,
    contrast: 'more',
    forcedColors: 'active',
    saveData: true,
    deviceMemoryGB: 4,
    hardwareConcurrency: 8,
    battery: { charging: false, level: 0.15 },
    connection: { effectiveType: '3g', saveData: true },
  });
  assert.equal(readPrefs({ forcedColors: 'active' }).forcedColors, 'active');
  assert.equal(readPrefs({ forcedColors: false }).forcedColors, 'none');
  assert.deepEqual(readPrefs({ battery: { level: 9 } }).battery, { charging: false, level: 1 });
  assert.deepEqual(readPrefs({ battery: {} }).battery, { charging: false, level: 1 });
  assert.deepEqual(readPrefs({ connection: {} }).connection, { effectiveType: '4g', saveData: false });
  assert.equal(readPrefs({ hardwareConcurrency: 3.9 }).hardwareConcurrency, 3);
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => readPrefs(bad), TypeError);
  }
  for (const key of ['reducedMotion', 'reducedTransparency', 'saveData']) {
    assert.throws(() => readPrefs({ [key]: 1 }), TypeError);
  }
  for (const bad of ['', 'auto', 'high']) {
    assert.throws(() => readPrefs({ contrast: bad }), TypeError);
  }
  for (const bad of ['', 'on', 1]) {
    assert.throws(() => readPrefs({ forcedColors: bad }), TypeError);
  }
  for (const bad of [-1, '4', Number.NaN]) {
    assert.throws(() => readPrefs({ deviceMemoryGB: bad }), TypeError);
    assert.throws(() => readPrefs({ hardwareConcurrency: bad }), TypeError);
  }
  assert.throws(() => readPrefs({ battery: [] }), TypeError);
  assert.throws(() => readPrefs({ battery: { level: 'x' } }), TypeError);
  assert.throws(() => readPrefs({ connection: [] }), TypeError);
  assert.throws(() => readPrefs({ connection: { effectiveType: '5g' } }), TypeError);
  assert.throws(() => readPrefs({ connection: { saveData: 'yes' } }), TypeError);
});

test('prefsSignals yields downgrade-only quality hints and capped reasons', () => {
  const plain = prefsSignals(readPrefs());
  assert.equal(plain.static, false);
  assert.equal(plain.quality, 'high');
  assert.equal(plain.tier, 'high');
  assert.equal(plain.downgrade, false);
  assert.equal(plain.contrast, 'no-preference');
  assert.equal(plain.forcedColors, false);
  assert.equal(plain.reducedTransparency, false);
  assert.equal(plain.saveData, false);
  assert.equal(plain.batteryLow, false);
  assert.deepEqual(plain.reasons, []);
  assert.equal(plain.overflow, 0);

  const reduced = prefsSignals(readPrefs({ reducedMotion: true }));
  assert.equal(reduced.static, true);
  assert.equal(reduced.tier, 'static');
  assert.equal(reduced.quality, 'low');
  assert.equal(reduced.downgrade, true);
  assert.deepEqual(reduced.reasons, ['reduced-motion']);

  const appReduced = prefsSignals(readPrefs(), { settings: { reducedMotion: true } });
  assert.equal(appReduced.static, true);
  assert.equal(appReduced.tier, 'static');
  assert.deepEqual(appReduced.reasons, ['app-reduced-motion']);

  const noStatic = prefsSignals(readPrefs({ reducedMotion: true }), {
    settings: { staticOnReducedMotion: false },
  });
  assert.equal(noStatic.static, false);
  assert.equal(noStatic.tier, 'high');

  const saveData = prefsSignals(readPrefs({ saveData: true }));
  assert.equal(saveData.quality, 'low');
  assert.equal(saveData.saveData, true);
  assert.deepEqual(saveData.reasons, ['save-data']);
  assert.equal(prefsSignals(readPrefs({ saveData: true }), {
    settings: { respectSaveData: false },
  }).quality, 'low');
  assert.equal(prefsSignals(readPrefs(), { settings: { saveData: true } }).quality, 'low');
  assert.equal(prefsSignals(readPrefs(), {
    settings: { saveData: true, respectSaveData: false },
  }).quality, 'high');

  assert.equal(prefsSignals(readPrefs({ deviceMemoryGB: 1 })).quality, 'low');
  assert.deepEqual(prefsSignals(readPrefs({ deviceMemoryGB: 1 })).reasons, ['memory']);
  assert.equal(prefsSignals(readPrefs({ deviceMemoryGB: 4 })).quality, 'high');
  assert.equal(prefsSignals(readPrefs({ hardwareConcurrency: 1 })).quality, 'low');
  assert.deepEqual(prefsSignals(readPrefs({ hardwareConcurrency: 1 })).reasons, ['cores']);
  assert.equal(prefsSignals(readPrefs({ hardwareConcurrency: 8 })).quality, 'high');

  const battery = prefsSignals(readPrefs({ battery: { charging: false, level: 0.1 } }));
  assert.equal(battery.quality, 'medium');
  assert.equal(battery.batteryLow, true);
  assert.deepEqual(battery.reasons, ['battery']);
  assert.equal(prefsSignals(readPrefs({ battery: { charging: true, level: 0.05 } })).quality, 'high');
  assert.equal(prefsSignals(readPrefs({ battery: { charging: false, level: 0.5 } })).quality, 'high');

  const threeG = prefsSignals(readPrefs({ connection: { effectiveType: '3g' } }));
  assert.equal(threeG.quality, 'medium');
  assert.deepEqual(threeG.reasons, ['connection-medium']);
  const twoG = prefsSignals(readPrefs({ connection: { effectiveType: '2g' } }));
  assert.equal(twoG.quality, 'low');
  assert.deepEqual(twoG.reasons, ['connection']);
  assert.equal(prefsSignals(readPrefs({ connection: { effectiveType: '4g' } })).quality, 'high');

  const contrast = prefsSignals(readPrefs({ contrast: 'more', forcedColors: true, reducedTransparency: true }));
  assert.equal(contrast.contrast, 'more');
  assert.equal(contrast.forcedColors, true);
  assert.equal(contrast.reducedTransparency, true);
  assert.equal(contrast.quality, 'high');
  const less = prefsSignals(readPrefs({ contrast: 'less' }));
  assert.equal(less.contrast, 'less');
  assert.equal(prefsSignals(readPrefs({ forcedColors: 'active' })).contrast, 'more');

  const mediumBase = prefsSignals(readPrefs({ saveData: true }), { baseTier: 'medium' });
  assert.equal(mediumBase.quality, 'low');
  assert.equal(mediumBase.downgrade, true);
  const lowBase = prefsSignals(readPrefs(), { baseTier: 'low' });
  assert.equal(lowBase.quality, 'low');
  assert.equal(lowBase.downgrade, false);
  const held = prefsSignals(readPrefs({ saveData: true }), { baseTier: 'low' });
  assert.equal(held.quality, 'low');
  assert.equal(held.downgrade, false);

  const many = prefsSignals(readPrefs({
    reducedMotion: true,
    saveData: true,
    deviceMemoryGB: 1,
    hardwareConcurrency: 1,
    battery: { charging: false, level: 0.1 },
    connection: { effectiveType: '2g' },
  }), { tier: 'low', settings: { saveData: true } });
  assert.deepEqual(many.reasons, ['reduced-motion', 'save-data', 'app-save-data', 'memory']);
  assert.equal(many.overflow, 3);
  assert.equal(many.static, true);
  assert.equal(many.tier, 'static');

  for (const bad of [null, [], 'x']) {
    assert.throws(() => prefsSignals(bad), TypeError);
    assert.throws(() => prefsSignals(readPrefs(), bad), TypeError);
  }
  assert.throws(() => prefsSignals(readPrefs(), { settings: null }), TypeError);
});

test('createPrefsWatcher survives subscribe, refresh, settings, tier and destroy', () => {
  let handler = null;
  let offCalls = 0;
  const seen = [];
  const watcher = createPrefsWatcher({
    source: { deviceMemoryGB: 8 },
    tier: 'high',
    subscribe: (callback) => {
      handler = callback;
      return () => { offCalls += 1; };
    },
    onChange: (snap) => { seen.push(snap.revision); },
  });
  let snap = watcher.snapshot();
  assert.equal(snap.prefs.deviceMemoryGB, 8);
  assert.equal(snap.signals.quality, 'high');
  assert.equal(snap.tierBudget.quality, 'high');
  assert.equal(snap.revision, 0);
  assert.equal(snap.subscribed, true);
  assert.equal(snap.destroyed, false);
  assert.equal(typeof handler, 'function');

  handler();
  snap = watcher.snapshot();
  assert.equal(snap.revision, 1);
  assert.deepEqual(seen, [1]);

  snap = watcher.refresh({ deviceMemoryGB: 1, reducedMotion: true });
  assert.equal(snap.revision, 2);
  assert.equal(snap.prefs.reducedMotion, true);
  assert.equal(snap.signals.tier, 'static');
  assert.equal(snap.signals.quality, 'low');
  assert.deepEqual(snap.signals.reasons, ['reduced-motion', 'memory']);
  assert.deepEqual(seen, [1, 2]);

  snap = watcher.setSettings({ lowBattery: 0.5 });
  assert.equal(snap.settings.lowBattery, 0.5);
  assert.equal(snap.revision, 3);
  snap = watcher.setTier('low');
  assert.equal(snap.tierBudget.quality, 'low');
  assert.equal(snap.tierBudget.maxSignals, 4);
  assert.equal(snap.revision, 4);

  snap.signals.reasons.push('mutated');
  snap.settings.lowBattery = 9;
  snap = watcher.snapshot();
  assert.deepEqual(snap.signals.reasons, ['reduced-motion', 'memory']);
  assert.equal(snap.settings.lowBattery, 0.5);

  snap = watcher.destroy();
  assert.equal(snap.destroyed, true);
  assert.equal(snap.subscribed, false);
  assert.equal(offCalls, 1);
  const frozen = watcher.refresh();
  assert.equal(frozen.revision, snap.revision);
  assert.equal(frozen.destroyed, true);
  assert.equal(watcher.destroy().destroyed, true);
  assert.equal(offCalls, 1);

  let unusedOff = 0;
  const noOff = createPrefsWatcher({ subscribe: () => undefined });
  assert.equal(noOff.snapshot().subscribed, true);
  assert.equal(noOff.destroy().subscribed, false);
  assert.equal(unusedOff, 0);

  const plain = createPrefsWatcher();
  assert.equal(plain.snapshot().subscribed, false);
  assert.equal(plain.snapshot().revision, 0);
  assert.equal(plain.destroy().destroyed, true);
  assert.equal(unusedOff, 0);

  for (const bad of [null, [], 'x']) {
    assert.throws(() => createPrefsWatcher(bad), TypeError);
  }
  assert.throws(() => createPrefsWatcher({ source: null }), TypeError);
  assert.throws(() => createPrefsWatcher({ subscribe: 'x' }), TypeError);
  assert.throws(() => createPrefsWatcher({ onChange: 'x' }), TypeError);
  assert.throws(() => createPrefsWatcher({ settings: null }), TypeError);

  const badSource = createPrefsWatcher();
  assert.throws(() => badSource.refresh({ contrast: 'auto' }), TypeError);
});

test('the prefs helpers stay off the default import and out of three', () => {
  const names = [
    'PREF_KEYS',
    'resolvePrefsTier',
    'prefsSettings',
    'readPrefs',
    'prefsSignals',
    'createPrefsWatcher',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /prefs/);
  assert.doesNotMatch(source(), /from\s+['"]three['"]/);
  assert.doesNotMatch(source(), /\b(document|window)\b/);
});
