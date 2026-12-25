import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  createDevtoolsRig,
  createErrorWatch,
  devtoolsSettings,
  gpuTimerDiagnostics,
  hudDescriptor,
  resolveDevtoolsTier,
  statsSnapshot,
} from '../src/devtools/index.js';

const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

const STATS = {
  tier: 'high',
  framesRendered: 120,
  frameMsP50: 8,
  frameMsP95: 12,
  drawCalls: 4,
  paused: false,
  hidden: false,
  contextLost: false,
};

test('resolveDevtoolsTier maps tiers to stable sample, error and timer budgets', () => {
  assert.deepEqual(resolveDevtoolsTier(), {
    quality: 'high',
    sampleWindow: 120,
    maxErrors: 32,
    maxTimers: 16,
    enabled: true,
  });
  assert.deepEqual(resolveDevtoolsTier('medium'), {
    quality: 'medium',
    sampleWindow: 60,
    maxErrors: 16,
    maxTimers: 8,
    enabled: true,
  });
  assert.deepEqual(resolveDevtoolsTier('low'), {
    quality: 'low',
    sampleWindow: 24,
    maxErrors: 8,
    maxTimers: 0,
    enabled: true,
  });
  assert.equal(resolveDevtoolsTier({ tier: 'medium' }).sampleWindow, 60);
  assert.equal(resolveDevtoolsTier({ quality: 'low' }).maxErrors, 8);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveDevtoolsTier(tier).quality, 'low');
    assert.equal(resolveDevtoolsTier(tier).maxTimers, 0);
  }
  assert.equal(resolveDevtoolsTier('unknown').quality, 'high');
  assert.notEqual(resolveDevtoolsTier('high'), resolveDevtoolsTier('high'));
});

test('devtoolsSettings validates and clamps the devtools descriptors', () => {
  assert.deepEqual(devtoolsSettings(), {
    hud: true,
    budgetMs: 16.7,
    alpha: 0.85,
    gpuTimers: false,
    errorCapacity: 16,
  });
  assert.deepEqual(devtoolsSettings({
    hud: false,
    budgetMs: 30,
    alpha: 0.5,
    gpuTimers: true,
    errorCapacity: 8,
  }), {
    hud: false,
    budgetMs: 30,
    alpha: 0.5,
    gpuTimers: true,
    errorCapacity: 8,
  });
  assert.equal(devtoolsSettings({ budgetMs: -1 }).budgetMs, 4);
  assert.equal(devtoolsSettings({ budgetMs: 999 }).budgetMs, 50);
  assert.equal(devtoolsSettings({ alpha: -1 }).alpha, 0);
  assert.equal(devtoolsSettings({ alpha: 99 }).alpha, 1);
  assert.equal(devtoolsSettings({ errorCapacity: 0 }).errorCapacity, 1);
  assert.equal(devtoolsSettings({ errorCapacity: 999 }).errorCapacity, 256);
  assert.equal(devtoolsSettings({ errorCapacity: 5.9 }).errorCapacity, 5);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => devtoolsSettings(bad), TypeError);
  }
  for (const key of ['budgetMs', 'alpha', 'errorCapacity']) {
    assert.throws(() => devtoolsSettings({ [key]: '1' }), TypeError);
    assert.throws(() => devtoolsSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => devtoolsSettings({ [key]: Infinity }), TypeError);
  }
  for (const key of ['hud', 'gpuTimers']) {
    assert.throws(() => devtoolsSettings({ [key]: 1 }), TypeError);
    assert.throws(() => devtoolsSettings({ [key]: 'true' }), TypeError);
  }
});

test('statsSnapshot normalises stats with fps, budget health and defaults', () => {
  const snapshot = statsSnapshot(STATS);
  assert.deepEqual(snapshot, {
    tier: 'high',
    framesRendered: 120,
    frameMsP50: 8,
    frameMsP95: 12,
    drawCalls: 4,
    paused: false,
    hidden: false,
    contextLost: false,
    fps: 125,
    budgetMs: 16.7,
    withinBudget: true,
    health: 'ok',
  });
  assert.deepEqual(statsSnapshot({}), {
    tier: 'high',
    framesRendered: 0,
    frameMsP50: 0,
    frameMsP95: 0,
    drawCalls: 0,
    paused: false,
    hidden: false,
    contextLost: false,
    fps: 0,
    budgetMs: 16.7,
    withinBudget: true,
    health: 'ok',
  });
  assert.equal(statsSnapshot({ ...STATS, paused: true }).health, 'paused');
  assert.equal(statsSnapshot({ ...STATS, hidden: true }).health, 'hidden');
  assert.equal(statsSnapshot({ ...STATS, contextLost: true }).health, 'lost');
  assert.equal(statsSnapshot({ ...STATS, contextLost: true, hidden: true, paused: true }).health, 'lost');
  assert.equal(statsSnapshot({ ...STATS, frameMsP95: 20 }).health, 'over');
  assert.equal(statsSnapshot({ ...STATS, frameMsP95: 20 }).withinBudget, false);
  assert.equal(statsSnapshot({ ...STATS, frameMsP95: 16.7 }).withinBudget, true);
  assert.equal(statsSnapshot(STATS, { budgetMs: 10 }).budgetMs, 10);
  assert.equal(statsSnapshot(STATS, { budgetMs: 10 }).health, 'over');
  assert.equal(statsSnapshot(STATS, { settings: { budgetMs: 10 } }).budgetMs, 10);
  close(statsSnapshot({ ...STATS, frameMsP50: 16 }).fps, 62.5);

  for (const bad of [null, undefined, [], 'x', 3]) {
    assert.throws(() => statsSnapshot(bad), TypeError);
  }
  for (const key of ['framesRendered', 'frameMsP50', 'frameMsP95', 'drawCalls']) {
    assert.throws(() => statsSnapshot({ ...STATS, [key]: -1 }), TypeError);
    assert.throws(() => statsSnapshot({ ...STATS, [key]: '1' }), TypeError);
    assert.throws(() => statsSnapshot({ ...STATS, [key]: Number.NaN }), TypeError);
  }
  for (const key of ['paused', 'hidden', 'contextLost']) {
    assert.throws(() => statsSnapshot({ ...STATS, [key]: 1 }), TypeError);
  }
  assert.throws(() => statsSnapshot({ ...STATS, tier: '' }), TypeError);
  assert.throws(() => statsSnapshot({ ...STATS, tier: 4 }), TypeError);
  assert.throws(() => statsSnapshot(STATS, null), TypeError);
});

test('hudDescriptor builds a DOM-safe overlay descriptor with lines and tone', () => {
  const hud = hudDescriptor(STATS);
  assert.equal(hud.ariaHidden, true);
  assert.equal(hud.pointerEvents, 'none');
  assert.equal(hud.role, 'presentation');
  assert.equal(hud.visible, true);
  assert.equal(hud.alpha, 0.85);
  assert.equal(hud.tone, 'ok');
  assert.equal(hud.zeroErrors, true);
  assert.equal(hud.errorCount, 0);
  assert.deepEqual(hud.lines, [
    'tier high',
    'frames 120',
    'frame 8.0/12.0 ms',
    'draws 4',
    'running',
    'errors 0',
  ]);
  assert.equal(hud.text, hud.lines.join('\n'));
  assert.deepEqual(hud.snapshot, statsSnapshot(STATS));

  const withErrors = hudDescriptor(STATS, { errorCount: 2 });
  assert.equal(withErrors.tone, 'warn');
  assert.equal(withErrors.zeroErrors, false);
  assert.equal(withErrors.lines[5], 'errors 2');

  const paused = hudDescriptor({ ...STATS, paused: true });
  assert.equal(paused.tone, 'idle');
  assert.equal(paused.lines[4], 'paused');

  const hidden = hudDescriptor({ ...STATS, hidden: true });
  assert.equal(hidden.tone, 'idle');
  assert.equal(hidden.lines[4], 'hidden');

  const over = hudDescriptor({ ...STATS, frameMsP95: 30 });
  assert.equal(over.tone, 'warn');
  assert.equal(over.snapshot.withinBudget, false);

  const lost = hudDescriptor({ ...STATS, contextLost: true });
  assert.equal(lost.tone, 'error');

  const quiet = hudDescriptor(STATS, { hud: false, alpha: 0.4 });
  assert.equal(quiet.visible, false);
  assert.equal(quiet.alpha, 0.4);

  assert.throws(() => hudDescriptor(STATS, { errorCount: -1 }), TypeError);
  assert.throws(() => hudDescriptor(STATS, { errorCount: 'x' }), TypeError);
  assert.throws(() => hudDescriptor(null), TypeError);
  assert.throws(() => hudDescriptor(STATS, null), TypeError);
});

test('createErrorWatch keeps a bounded non-throwing ring with snapshots', () => {
  const watch = createErrorWatch();
  assert.equal(watch.capacity, 16);
  assert.equal(watch.count, 0);
  assert.equal(watch.total, 0);
  assert.equal(watch.zero, true);
  assert.equal(watch.last(), null);
  assert.deepEqual(watch.list(), []);

  const first = watch.push('draw', 1282, 'bad draw');
  assert.deepEqual(first, { index: 1, where: 'draw', code: 1282, message: 'bad draw' });
  assert.equal(watch.count, 1);
  assert.equal(watch.zero, false);
  assert.equal(watch.last().index, 1);
  first.where = 'mutated';
  assert.equal(watch.list()[0].where, 'draw');
  watch.push('bind', 0);
  assert.equal(watch.last().message, '');

  const small = createErrorWatch({ capacity: 3 });
  assert.equal(small.capacity, 3);
  for (let index = 0; index < 5; index += 1) {
    small.push('loop', index, `error ${index}`);
  }
  assert.equal(small.count, 3);
  assert.equal(small.total, 5);
  assert.deepEqual(small.list().map((entry) => entry.index), [3, 4, 5]);
  assert.deepEqual(small.snapshot(), {
    capacity: 3,
    count: 3,
    total: 5,
    zero: false,
    last: { index: 5, where: 'loop', code: 4, message: 'error 4' },
    entries: [
      { index: 3, where: 'loop', code: 2, message: 'error 2' },
      { index: 4, where: 'loop', code: 3, message: 'error 3' },
      { index: 5, where: 'loop', code: 4, message: 'error 4' },
    ],
  });

  const entries = small.list();
  entries[0].where = 'mutated';
  assert.equal(small.list()[0].where, 'loop');

  assert.deepEqual(small.clear(), { count: 0 });
  assert.equal(small.count, 0);
  assert.equal(small.zero, true);
  assert.equal(small.total, 5);
  assert.equal(small.last(), null);

  assert.equal(createErrorWatch({ capacity: 0 }).capacity, 1);
  assert.equal(createErrorWatch({ capacity: 999 }).capacity, 256);
  assert.equal(createErrorWatch({ capacity: 4.9 }).capacity, 4);
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => createErrorWatch(bad), TypeError);
  }
  assert.throws(() => createErrorWatch({ capacity: 'x' }), TypeError);
  assert.throws(() => watch.push('', 1), TypeError);
  assert.throws(() => watch.push('   ', 1), TypeError);
  assert.throws(() => watch.push(1, 1), TypeError);
  assert.throws(() => watch.push('loop', -1), TypeError);
  assert.throws(() => watch.push('loop', 1.5), TypeError);
  assert.throws(() => watch.push('loop', '1'), TypeError);
  assert.throws(() => watch.push('loop', 1, 4), TypeError);
});

test('gpuTimerDiagnostics probes support, disjoint flag and opt-in budgets', () => {
  assert.deepEqual(gpuTimerDiagnostics(null), {
    supported: false,
    enabled: false,
    disjoint: false,
    tier: 'high',
    maxTimers: 16,
    sampleWindow: 120,
    extension: null,
  });

  const missing = { getExtension: () => null };
  assert.equal(gpuTimerDiagnostics(missing).supported, false);

  const extension = { GPU_DISJOINT_EXT: 0x8fbb };
  const supported = {
    getExtension(name) {
      return name === 'EXT_disjoint_timer_query_webgl2' ? extension : null;
    },
    getParameter(param) {
      assert.equal(param, extension.GPU_DISJOINT_EXT);
      return true;
    },
  };
  assert.deepEqual(gpuTimerDiagnostics(supported), {
    supported: true,
    enabled: false,
    disjoint: true,
    tier: 'high',
    maxTimers: 16,
    sampleWindow: 120,
    extension: 'EXT_disjoint_timer_query_webgl2',
  });
  assert.equal(gpuTimerDiagnostics(supported, { gpuTimers: true }).enabled, true);
  assert.equal(gpuTimerDiagnostics(supported, { settings: { gpuTimers: true } }).enabled, true);
  assert.equal(gpuTimerDiagnostics(supported, { tier: 'medium', gpuTimers: true }).maxTimers, 8);
  assert.equal(gpuTimerDiagnostics(supported, { tier: 'medium', gpuTimers: true }).enabled, true);
  assert.equal(gpuTimerDiagnostics(supported, { tier: 'low', gpuTimers: true }).maxTimers, 0);
  assert.equal(gpuTimerDiagnostics(supported, { tier: 'low', gpuTimers: true }).enabled, false);
  assert.equal(gpuTimerDiagnostics(missing, { gpuTimers: true }).enabled, false);

  const quiet = { getExtension: () => ({}) };
  assert.equal(gpuTimerDiagnostics(quiet).supported, true);
  assert.equal(gpuTimerDiagnostics(quiet).disjoint, false);

  const throwing = {
    getExtension() {
      throw new Error('denied');
    },
  };
  assert.equal(gpuTimerDiagnostics(throwing).supported, false);
  assert.equal(gpuTimerDiagnostics(throwing).disjoint, false);
  assert.equal(gpuTimerDiagnostics({}).supported, false);

  const disjointThrows = {
    getExtension: () => ({ GPU_DISJOINT_EXT: 0x8fbb }),
    getParameter() {
      throw new Error('lost');
    },
  };
  assert.equal(gpuTimerDiagnostics(disjointThrows).supported, false);
  assert.throws(() => gpuTimerDiagnostics(null, null), TypeError);
  assert.throws(() => gpuTimerDiagnostics(null, { gpuTimers: 1 }), TypeError);
});

test('createDevtoolsRig follows stats, errors, HUD, diagnostics, tier and freeze state', () => {
  const rig = createDevtoolsRig();
  assert.deepEqual(rig.snapshot(), {
    tier: 'high',
    sampleWindow: 120,
    maxErrors: 32,
    maxTimers: 16,
    hud: true,
    budgetMs: 16.7,
    alpha: 0.85,
    gpuTimers: false,
    errorCapacity: 16,
    updates: 0,
    reducedMotion: false,
    visible: true,
    frozen: false,
    errorCount: 0,
    zeroErrors: true,
    lastError: null,
    stats: null,
  });
  assert.throws(() => rig.hud(), TypeError);

  const afterUpdate = rig.update(STATS, 0.016);
  assert.equal(afterUpdate.updates, 1);
  assert.deepEqual(afterUpdate.stats, statsSnapshot(STATS));
  assert.equal(rig.hud().text.includes('frame 8.0/12.0 ms'), true);

  const afterError = rig.error('draw', 1282, 'bad draw');
  assert.equal(afterError.errorCount, 1);
  assert.equal(afterError.zeroErrors, false);
  assert.deepEqual(afterError.lastError, {
    index: 1,
    where: 'draw',
    code: 1282,
    message: 'bad draw',
  });
  assert.equal(rig.errors().length, 1);
  assert.equal(rig.hud().tone, 'warn');
  assert.equal(rig.hud().lines[5], 'errors 1');
  rig.clearErrors();
  assert.equal(rig.errorCount, 0);
  assert.equal(rig.zeroErrors, true);

  assert.equal(rig.update(STATS, 0.016).updates, 2);
  assert.equal(rig.update(STATS, 0.016, { reducedMotion: true }).frozen, true);
  assert.equal(rig.updates, 2);
  assert.equal(rig.update(STATS, 0.016).updates, 2);
  assert.equal(rig.update(STATS, 0.016, { reducedMotion: false, visible: false }).frozen, true);
  assert.equal(rig.updates, 2);
  assert.equal(rig.update(STATS, 0.016, { visible: true }).updates, 3);

  assert.throws(() => rig.update(null, 0.016), TypeError);
  assert.throws(() => rig.update(STATS, -1), TypeError);
  assert.throws(() => rig.update(STATS, 0.016, null), TypeError);
  assert.throws(() => rig.update(STATS, 0.016, { reducedMotion: 1 }), TypeError);
  assert.throws(() => rig.update(STATS, 0.016, { visible: 'yes' }), TypeError);
  assert.throws(() => rig.error('', 1), TypeError);

  assert.equal(rig.setTier('low').maxTimers, 0);
  assert.equal(rig.tier, 'low');
  assert.equal(rig.update(STATS, 0.016).updates, 4);
  assert.equal(rig.setTier({ quality: 'medium' }).maxTimers, 8);
  assert.equal(rig.sampleWindow, 60);

  assert.deepEqual(rig.setSettings({ hud: false, budgetMs: 10, alpha: 0.2, errorCapacity: 2, gpuTimers: true }), {
    hud: false,
    budgetMs: 10,
    alpha: 0.2,
    gpuTimers: true,
    errorCapacity: 2,
  });
  rig.error('a', 1);
  rig.error('b', 2);
  rig.error('c', 3);
  assert.equal(rig.errors().length, 2);
  assert.equal(rig.errors()[0].where, 'b');
  assert.equal(rig.errorCapacity, 2);
  assert.equal(rig.hud().visible, false);
  assert.equal(rig.hud().alpha, 0.2);
  assert.equal(rig.hud().snapshot.budgetMs, 10);

  const extension = { GPU_DISJOINT_EXT: 0x8fbb };
  const gl = {
    getExtension: () => extension,
    getParameter: () => false,
  };
  assert.deepEqual(rig.diagnostics(gl), {
    supported: true,
    enabled: true,
    disjoint: false,
    tier: 'medium',
    maxTimers: 8,
    sampleWindow: 60,
    extension: 'EXT_disjoint_timer_query_webgl2',
  });
  assert.equal(rig.diagnostics(null).enabled, false);

  const reset = rig.reset();
  assert.equal(reset.updates, 0);
  assert.equal(reset.errorCount, 0);
  assert.equal(reset.stats, null);
  assert.equal(reset.tier, 'medium');
  assert.equal(reset.hud, false);
  assert.equal(reset.budgetMs, 10);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.setSettings({ bad: 1, budgetMs: 'x' }), TypeError);
});

test('createDevtoolsRig validates constructor options and supports direct settings', () => {
  const rig = createDevtoolsRig({
    tier: 'medium',
    settings: { budgetMs: 20, alpha: 0.6, errorCapacity: 4 },
    reducedMotion: true,
    visible: false,
  });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.sampleWindow, 60);
  assert.equal(rig.budgetMs, 20);
  assert.equal(rig.alpha, 0.6);
  assert.equal(rig.errorCapacity, 4);
  assert.equal(rig.reducedMotion, true);
  assert.equal(rig.visible, false);
  assert.equal(rig.frozen, true);
  const state = rig.update(STATS, 0.016);
  assert.equal(state.updates, 0);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => createDevtoolsRig(bad), TypeError);
  }
  assert.throws(() => createDevtoolsRig({ reducedMotion: 1 }), TypeError);
  assert.throws(() => createDevtoolsRig({ visible: 'yes' }), TypeError);
  assert.throws(() => createDevtoolsRig({ settings: null }), TypeError);
  assert.throws(() => createDevtoolsRig({ settings: { budgetMs: 'x' } }), TypeError);
});

test('the devtools module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/devtools/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveDevtoolsTier/);
  assert.match(source, /export function devtoolsSettings/);
  assert.match(source, /export function statsSnapshot/);
  assert.match(source, /export function hudDescriptor/);
  assert.match(source, /export function createErrorWatch/);
  assert.match(source, /export function gpuTimerDiagnostics/);
  assert.match(source, /export function createDevtoolsRig/);
});
