import assert from 'node:assert/strict';
import test from 'node:test';
import {
  budgetSettings,
  createBudgetLedger,
  driftAlert,
  idleBudget,
  passCost,
  resolveBudgetTier,
} from '../src/budget/index.js';

const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveBudgetTier maps tiers to stable pass, window, frame, idle and drift budgets', () => {
  assert.deepEqual(resolveBudgetTier(), {
    quality: 'high',
    passCap: 16,
    sampleWindow: 60,
    targetMs: 8,
    maxMs: 12,
    idleMs: 0.5,
    driftMargin: 0.15,
    enabled: true,
  });
  assert.deepEqual(resolveBudgetTier('medium'), {
    quality: 'medium',
    passCap: 8,
    sampleWindow: 45,
    targetMs: 10,
    maxMs: 15,
    idleMs: 0.25,
    driftMargin: 0.2,
    enabled: true,
  });
  assert.deepEqual(resolveBudgetTier('low'), {
    quality: 'low',
    passCap: 4,
    sampleWindow: 30,
    targetMs: 12,
    maxMs: 18,
    idleMs: 0.1,
    driftMargin: 0.25,
    enabled: true,
  });
  assert.equal(resolveBudgetTier({ tier: 'medium' }).passCap, 8);
  assert.equal(resolveBudgetTier({ quality: 'low' }).sampleWindow, 30);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveBudgetTier(tier).quality, 'low');
    assert.equal(resolveBudgetTier(tier).passCap, 4);
  }
  assert.equal(resolveBudgetTier('unknown').quality, 'high');
  assert.notEqual(resolveBudgetTier('high'), resolveBudgetTier('high'));
});

test('budgetSettings validates, clamps and rounds the descriptor', () => {
  assert.deepEqual(budgetSettings(), {
    targetMs: 8,
    maxMs: 12,
    driftMargin: 0.15,
    window: 60,
    idleMs: 0.5,
    maxPasses: 16,
  });
  assert.deepEqual(budgetSettings({
    targetMs: -5,
    maxMs: 500,
    driftMargin: 2,
    window: 1.4,
    idleMs: -1,
    maxPasses: 0,
  }), {
    targetMs: 1,
    maxMs: 100,
    driftMargin: 1,
    window: 4,
    idleMs: 0,
    maxPasses: 1,
  });
  assert.deepEqual(budgetSettings({
    targetMs: 100,
    maxMs: 2,
    driftMargin: -0.5,
    window: 999,
    idleMs: 99,
    maxPasses: 999,
  }), {
    targetMs: 50,
    maxMs: 50,
    driftMargin: 0,
    window: 240,
    idleMs: 10,
    maxPasses: 64,
  });
  assert.deepEqual(budgetSettings({
    targetMs: 60.6,
    maxMs: 70,
    window: 61.6,
    maxPasses: 9.5,
  }), {
    targetMs: 50,
    maxMs: 70,
    driftMargin: 0.15,
    window: 62,
    idleMs: 0.5,
    maxPasses: 10,
  });
  assert.equal(budgetSettings({ targetMs: 20, maxMs: 5 }).maxMs, 20);
  assert.equal(budgetSettings({ targetMs: 10, maxMs: 15 }).maxMs, 15);

  assert.throws(() => budgetSettings(null), TypeError);
  assert.throws(() => budgetSettings([]), TypeError);
  assert.throws(() => budgetSettings({ targetMs: '8' }), TypeError);
  assert.throws(() => budgetSettings({ maxMs: Number.NaN }), TypeError);
  assert.throws(() => budgetSettings({ driftMargin: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => budgetSettings({ window: '60' }), TypeError);
  assert.throws(() => budgetSettings({ idleMs: '0.5' }), TypeError);
  assert.throws(() => budgetSettings({ maxPasses: Number.NaN }), TypeError);
});

test('passCost attributes per-pass shares, totals and the pass cap', () => {
  assert.deepEqual(passCost([
    { name: 'opaque', ms: 2 },
    { name: 'post', ms: 1 },
    { name: 'ui', ms: 1 },
  ]), {
    count: 3,
    totalMs: 4,
    maxPasses: 16,
    overCap: false,
    passes: [
      { name: 'opaque', ms: 2, share: 0.5 },
      { name: 'post', ms: 1, share: 0.25 },
      { name: 'ui', ms: 1, share: 0.25 },
    ],
  });
  assert.deepEqual(passCost([], { maxPasses: 2 }), {
    count: 0,
    totalMs: 0,
    maxPasses: 2,
    overCap: false,
    passes: [],
  });
  assert.deepEqual(passCost([
    { name: 'a', ms: 0 },
    { name: 'b', ms: 0 },
    { name: 'c', ms: 0 },
  ], { maxPasses: 2 }), {
    count: 3,
    totalMs: 0,
    maxPasses: 2,
    overCap: true,
    passes: [
      { name: 'a', ms: 0, share: 0 },
      { name: 'b', ms: 0, share: 0 },
      { name: 'c', ms: 0, share: 0 },
    ],
  });
  assert.equal(passCost([{ name: 'one', ms: 2 }], { maxPasses: 1 }).overCap, false);
  assert.equal(passCost([{ name: 'one', ms: 2 }, { name: 'two', ms: 1 }], { maxPasses: 1 }).overCap, true);

  assert.throws(() => passCost(null), TypeError);
  assert.throws(() => passCost('opaque'), TypeError);
  assert.throws(() => passCost({}), TypeError);
  assert.throws(() => passCost([null]), TypeError);
  assert.throws(() => passCost([[]]), TypeError);
  assert.throws(() => passCost([{ name: '', ms: 1 }]), TypeError);
  assert.throws(() => passCost([{ name: '  ', ms: 1 }]), TypeError);
  assert.throws(() => passCost([{ name: 'opaque', ms: -1 }]), TypeError);
  assert.throws(() => passCost([{ name: 'opaque', ms: Number.NaN }]), TypeError);
  assert.throws(() => passCost([{ name: 'opaque', ms: 1 }], null), TypeError);
});

test('driftAlert classifies ok, drift and over frames against baseline and max', () => {
  assert.deepEqual(driftAlert(8, 9), {
    baselineMs: 8,
    recentMs: 9,
    drift: 1,
    ratio: 1.125,
    threshold: 9.2,
    driftMargin: 0.15,
    targetMs: 8,
    maxMs: 12,
    status: 'ok',
    alert: false,
  });
  const edge = driftAlert(8, 9.2);
  close(edge.threshold, 9.2);
  assert.equal(edge.status, 'ok');
  assert.equal(edge.alert, false);
  assert.equal(driftAlert(8, 9.3).status, 'drift');
  assert.equal(driftAlert(8, 9.3).alert, true);
  assert.equal(driftAlert(8, 12).status, 'drift');
  const over = driftAlert(8, 12.1);
  assert.equal(over.status, 'over');
  assert.equal(over.alert, true);
  assert.equal(over.threshold, 9.2);
  assert.equal(driftAlert(0, 0).ratio, 1);
  assert.equal(driftAlert(0, 0).status, 'ok');
  assert.equal(driftAlert(0, 1).ratio, Number.POSITIVE_INFINITY);
  assert.equal(driftAlert(0, 1).status, 'drift');
  assert.equal(driftAlert(0, 50).status, 'over');

  const custom = { targetMs: 10, maxMs: 20, driftMargin: 0.25 };
  assert.equal(driftAlert(10, 12.5, custom).status, 'ok');
  assert.equal(driftAlert(10, 12.6, custom).status, 'drift');
  assert.equal(driftAlert(10, 20, custom).status, 'drift');
  assert.equal(driftAlert(10, 20.1, custom).status, 'over');
  assert.equal(driftAlert(10, 12.6, custom).threshold, 12.5);
  assert.equal(driftAlert(10, 12.6, custom).maxMs, 20);

  assert.throws(() => driftAlert(-1, 8), TypeError);
  assert.throws(() => driftAlert(8, -1), TypeError);
  assert.throws(() => driftAlert('8', 8), TypeError);
  assert.throws(() => driftAlert(8, Number.NaN), TypeError);
  assert.throws(() => driftAlert(8, 8, null), TypeError);
});

test('idleBudget gives a single static frame budget or the moving tier target', () => {
  assert.deepEqual(idleBudget(), {
    tier: 'high',
    reducedMotion: false,
    idle: false,
    idleMs: 0.5,
    targetMs: 8,
    maxMs: 12,
    budgetMs: 8,
    maxFrames: 60,
    maxPasses: 16,
    enabled: true,
  });
  assert.deepEqual(idleBudget({ reducedMotion: true, tier: 'high' }), {
    tier: 'high',
    reducedMotion: true,
    idle: true,
    idleMs: 0.5,
    targetMs: 8,
    maxMs: 12,
    budgetMs: 0.5,
    maxFrames: 1,
    maxPasses: 16,
    enabled: true,
  });
  assert.equal(idleBudget({ tier: 'medium' }).budgetMs, 10);
  assert.equal(idleBudget({ tier: 'medium' }).maxFrames, 45);
  assert.equal(idleBudget({ tier: 'low', reducedMotion: true }).budgetMs, 0.1);
  assert.equal(idleBudget({ tier: 'low', reducedMotion: true }).maxFrames, 1);
  assert.equal(idleBudget({ idleMs: -5, reducedMotion: true }).budgetMs, 0);
  assert.equal(idleBudget({ idleMs: 99, reducedMotion: true }).budgetMs, 10);
  assert.equal(idleBudget({ window: 999 }).maxFrames, 60);
  assert.equal(idleBudget({ tier: 'low', window: 999 }).maxFrames, 30);
  assert.equal(idleBudget({ tier: 'unknown' }).tier, 'high');
  assert.equal(idleBudget({ tier: 'static' }).tier, 'low');

  assert.throws(() => idleBudget(null), TypeError);
  assert.throws(() => idleBudget([]), TypeError);
  assert.throws(() => idleBudget({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => idleBudget({ idleMs: '0.5' }), TypeError);
  assert.throws(() => idleBudget({ window: Number.NaN }), TypeError);
});

test('createBudgetLedger records frames, frames attribution and alerts', () => {
  const ledger = createBudgetLedger();
  const initial = ledger.snapshot();
  assert.equal(initial.tier, 'high');
  assert.equal(initial.status, 'idle');
  assert.equal(initial.frameMs, 0);
  assert.equal(initial.baselineMs, null);
  assert.equal(initial.recorded, 0);
  assert.equal(initial.frames, 0);
  assert.equal(initial.totalPassMs, 0);
  assert.deepEqual(initial.passes, []);
  assert.equal(initial.alert, null);
  assert.equal(initial.idle.budgetMs, 8);

  const first = ledger.record(6, [
    { name: 'opaque', ms: 2 },
    { name: 'post', ms: 1 },
  ]);
  assert.equal(first.index, 1);
  assert.equal(first.frameMs, 6);
  assert.equal(first.budgetMs, 8);
  assert.equal(first.status, 'under');
  close(first.headroom, 0.25);
  assert.equal(first.totalPassMs, 3);
  assert.equal(first.count, 2);
  assert.equal(first.overCap, false);
  assert.equal(first.alert, null);
  assert.equal(first.drift.status, 'ok');
  assert.equal(first.recorded, true);
  assert.equal(ledger.baselineMs, 6);

  const second = ledger.record(8, [{ name: 'opaque', ms: 3 }]);
  assert.equal(second.index, 2);
  assert.equal(second.status, 'ok');
  assert.equal(second.headroom, 0);
  assert.equal(second.alert, 'drift');
  assert.equal(second.drift.status, 'drift');
  assert.equal(second.drift.baselineMs, 6);
  assert.equal(ledger.alerts.length, 1);
  assert.deepEqual(ledger.alerts[0], { index: 2, frameMs: 8, status: 'drift' });

  const third = ledger.record(13, [{ name: 'post', ms: 4 }]);
  assert.equal(third.index, 3);
  assert.equal(third.status, 'over');
  close(third.headroom, -0.625);
  assert.equal(third.alert, 'over');
  assert.equal(third.drift.status, 'over');
  assert.equal(ledger.overFrames, 1);
  assert.equal(ledger.alerts.length, 2);

  const snap = ledger.snapshot();
  assert.equal(snap.frames, 3);
  assert.equal(snap.recorded, 3);
  assert.equal(snap.status, 'over');
  assert.equal(snap.alert, 'over');
  assert.equal(snap.frameMs, 13);
  close(snap.headroom, -0.625);
  assert.equal(snap.baselineMs, 6);
  assert.equal(snap.overFrames, 1);
  assert.equal(snap.alertCount, 2);
  assert.equal(snap.totalPassMs, 10);

  const totals = ledger.attribution();
  assert.equal(totals.totalMs, 10);
  assert.deepEqual(totals.passes, [
    { name: 'opaque', ms: 5, count: 2, avgMs: 2.5, share: 0.5 },
    { name: 'post', ms: 5, count: 2, avgMs: 2.5, share: 0.5 },
  ]);
  assert.deepEqual(ledger.passes(), totals.passes);
  assert.equal(snap.passes.length, 2);

  const copy = ledger.snapshot();
  copy.passes[0].ms = 99;
  copy.alerts[0].frameMs = 99;
  assert.equal(ledger.attribution().passes[0].ms, 5);
  assert.equal(ledger.alerts[0].frameMs, 8);
  assert.notEqual(ledger.snapshot(), ledger.snapshot());
});

test('createBudgetLedger bounds its window and trims stale pass totals', () => {
  const ledger = createBudgetLedger({ settings: { window: 4 } });
  assert.equal(ledger.window, 4);
  ledger.record(6, [{ name: 'p0', ms: 1 }]);
  ledger.record(6, [{ name: 'p1', ms: 1 }]);
  ledger.record(6, [{ name: 'p2', ms: 1 }]);
  ledger.record(6, [{ name: 'p3', ms: 1 }]);
  assert.equal(ledger.snapshot().recorded, 4);
  ledger.record(6, [{ name: 'p4', ms: 1 }]);
  const snap = ledger.snapshot();
  assert.equal(snap.frames, 5);
  assert.equal(snap.recorded, 4);
  assert.deepEqual(snap.passes.map((row) => row.name), ['p1', 'p2', 'p3', 'p4']);
  for (const row of snap.passes) {
    assert.equal(row.ms, 1);
    assert.equal(row.count, 1);
    assert.equal(row.avgMs, 1);
    assert.equal(row.share, 0.25);
  }
  assert.equal(snap.totalPassMs, 4);
});

test('createBudgetLedger records passes through beginFrame, addPass and endFrame', () => {
  const ledger = createBudgetLedger({ baselineMs: 8 });
  assert.equal(ledger.beginFrame(), true);
  assert.deepEqual(ledger.addPass('opaque', 2), { name: 'opaque', ms: 2 });
  assert.deepEqual(ledger.addPass('post', 1.5), { name: 'post', ms: 1.5 });
  const frame = ledger.endFrame(7);
  assert.equal(frame.index, 1);
  assert.equal(frame.status, 'under');
  assert.equal(frame.totalPassMs, 3.5);
  assert.equal(frame.count, 2);
  assert.equal(frame.baselineMs, undefined);
  assert.equal(frame.drift.baselineMs, 8);
  assert.equal(frame.alert, null);
  assert.equal(ledger.beginFrame(), true);
  assert.deepEqual(ledger.addPass('post', 1), { name: 'post', ms: 1 });
  assert.equal(ledger.endFrame(8).drift.status, 'ok');

  assert.throws(() => ledger.addPass('opaque', 1), TypeError);
  assert.throws(() => ledger.endFrame(8), TypeError);
  ledger.beginFrame();
  assert.throws(() => ledger.addPass('', 1), TypeError);
  assert.throws(() => ledger.addPass('opaque', -1), TypeError);
  assert.throws(() => ledger.addPass('opaque', Number.NaN), TypeError);
  assert.throws(() => ledger.endFrame(-1), TypeError);
  ledger.beginFrame();
  ledger.endFrame(8);
});

test('createBudgetLedger flags over-cap pass lists and validates record input', () => {
  const ledger = createBudgetLedger({ settings: { maxPasses: 2 } });
  const frame = ledger.record(6, [
    { name: 'a', ms: 1 },
    { name: 'b', ms: 1 },
    { name: 'c', ms: 1 },
  ]);
  assert.equal(frame.count, 3);
  assert.equal(frame.overCap, true);
  assert.equal(frame.totalPassMs, 3);
  assert.equal(ledger.maxPasses, 2);

  assert.throws(() => ledger.record('6', []), TypeError);
  assert.throws(() => ledger.record(-1, []), TypeError);
  assert.throws(() => ledger.record(6, null), TypeError);
  assert.throws(() => ledger.record(6, {}), TypeError);
  assert.throws(() => ledger.record(6, [{ name: 'a', ms: -1 }]), TypeError);
  assert.throws(() => createBudgetLedger(null), TypeError);
  assert.throws(() => createBudgetLedger([]), TypeError);
  assert.throws(() => createBudgetLedger({ baselineMs: -1 }), TypeError);
  assert.throws(() => createBudgetLedger({ settings: [] }), TypeError);
});

test('createBudgetLedger handles reduced motion idle budgets and alerts', () => {
  const ledger = createBudgetLedger({ reducedMotion: true });
  const idle = ledger.idle();
  assert.deepEqual(idle, {
    tier: 'high',
    reducedMotion: true,
    idle: true,
    idleMs: 0.5,
    targetMs: 8,
    maxMs: 12,
    budgetMs: 0.5,
    maxFrames: 1,
    maxPasses: 16,
    enabled: true,
  });
  const staticFrame = ledger.record(0.4, [{ name: 'opaque', ms: 0.3 }]);
  assert.equal(staticFrame.status, 'idle');
  assert.equal(staticFrame.budgetMs, 0.5);
  close(staticFrame.headroom, 0.2);
  assert.equal(staticFrame.alert, null);
  assert.equal(staticFrame.drift, null);
  assert.equal(staticFrame.recorded, true);
  assert.equal(ledger.baselineMs, 0.4);

  const over = ledger.record(0.6);
  assert.equal(over.status, 'over');
  assert.equal(over.budgetMs, 0.5);
  close(over.headroom, -0.2);
  assert.equal(over.alert, 'over');
  assert.equal(over.drift, null);
  assert.equal(ledger.alerts.length, 1);
  assert.equal(ledger.alerts[0].status, 'over');
  assert.equal(ledger.snapshot().overFrames, 1);
  assert.equal(ledger.snapshot().idle.budgetMs, 0.5);

  ledger.update(0.016, { reducedMotion: false });
  const moving = ledger.record(6);
  assert.equal(moving.status, 'under');
  assert.equal(moving.budgetMs, 8);
  assert.equal(moving.alert, null);
  const drift = ledger.record(9.5);
  assert.equal(drift.status, 'ok');
  assert.equal(drift.alert, 'drift');
});

test('createBudgetLedger freezes recording while hidden and resumes the baseline', () => {
  const ledger = createBudgetLedger();
  ledger.record(6, [{ name: 'opaque', ms: 2 }]);
  const hidden = ledger.update(0.016, { visible: false });
  assert.equal(hidden.visible, false);
  assert.equal(hidden.status, 'hidden');
  const paused = ledger.record(20, [{ name: 'opaque', ms: 9 }]);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.recorded, false);
  assert.equal(paused.alert, null);
  assert.equal(paused.budgetMs, 8);
  assert.equal(paused.headroom, 0);
  assert.equal(ledger.frames, 1);
  assert.equal(ledger.baselineMs, 6);
  assert.equal(ledger.alerts.length, 0);
  assert.equal(ledger.snapshot().recorded, 1);
  assert.equal(ledger.snapshot().status, 'hidden');

  const resumed = ledger.update(0.016, { visible: true });
  assert.equal(resumed.status, 'under');
  assert.equal(ledger.record(6).index, 2);
  assert.equal(ledger.baselineMs, 6);
});

test('createBudgetLedger switches tiers and settings, sets baselines and resets', () => {
  const ledger = createBudgetLedger({ baselineMs: 8 });
  assert.equal(ledger.baselineMs, 8);
  assert.equal(ledger.record(9.5).alert, 'drift');

  const low = ledger.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    passCap: 4,
    sampleWindow: 30,
    targetMs: 12,
    maxMs: 18,
    idleMs: 0.1,
    driftMargin: 0.25,
    enabled: true,
  });
  assert.equal(ledger.tier, 'low');
  assert.equal(ledger.passCap, 4);
  assert.equal(ledger.sampleWindow, 30);
  assert.equal(ledger.targetMs, 12);
  assert.equal(ledger.maxMs, 18);
  assert.equal(ledger.driftMargin, 0.25);
  assert.equal(ledger.idleMs, 0.1);
  assert.equal(ledger.window, 30);
  assert.equal(ledger.maxPasses, 4);
  const lowFrame = ledger.record(15);
  assert.equal(lowFrame.status, 'ok');
  assert.equal(lowFrame.budgetMs, 12);
  assert.equal(lowFrame.alert, 'drift');
  assert.equal(lowFrame.drift.baselineMs, 8);
  close(lowFrame.drift.threshold, 10);

  const cfg = ledger.setSettings({ targetMs: 5, maxMs: 5, driftMargin: 0.5, window: 6, idleMs: 1, maxPasses: 2 });
  assert.deepEqual(cfg, {
    targetMs: 5,
    maxMs: 5,
    driftMargin: 0.5,
    window: 6,
    idleMs: 1,
    maxPasses: 2,
  });
  assert.equal(ledger.targetMs, 5);
  assert.equal(ledger.maxMs, 5);
  assert.equal(ledger.window, 6);
  assert.equal(ledger.maxPasses, 2);
  assert.equal(ledger.idleMs, 1);
  assert.equal(ledger.record(5).status, 'ok');
  assert.equal(ledger.record(5.1).status, 'over');

  assert.equal(ledger.setBaseline(10), 10);
  assert.equal(ledger.record(10).alert, 'over');
  assert.equal(ledger.setBaseline(null), null);
  assert.equal(ledger.baselineMs, null);
  ledger.record(4);
  assert.equal(ledger.baselineMs, 4);

  const before = ledger.snapshot();
  assert.ok(before.frames > 0);
  assert.ok(before.alerts.length > 0);
  const reset = ledger.reset();
  assert.equal(reset.frames, 0);
  assert.equal(reset.recorded, 0);
  assert.equal(reset.frameMs, 0);
  assert.equal(reset.baselineMs, 8);
  assert.equal(reset.alertCount, 0);
  assert.deepEqual(reset.passes, []);
  assert.equal(ledger.record(8).index, 1);

  const switched = ledger.update(0.016, {
    tier: 'medium',
    settings: {},
    reducedMotion: true,
    visible: false,
  });
  assert.equal(switched.tier, 'medium');
  assert.equal(switched.targetMs, 10);
  assert.equal(switched.maxMs, 15);
  assert.equal(switched.reducedMotion, true);
  assert.equal(switched.visible, false);
  assert.equal(switched.status, 'hidden');

  assert.throws(() => ledger.update(-0.016), TypeError);
  assert.throws(() => ledger.update(0.016, null), TypeError);
  assert.throws(() => ledger.update(0.016, { reducedMotion: 'yes' }), TypeError);
  assert.throws(() => ledger.update(0.016, { visible: 1 }), TypeError);
  assert.throws(() => ledger.setSettings(null), TypeError);
  assert.throws(() => ledger.setSettings([]), TypeError);
  assert.throws(() => ledger.setBaseline(-1), TypeError);
});
