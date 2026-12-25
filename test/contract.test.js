import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  CONTRACT_CHECKS,
  auditCanvas,
  auditFallback,
  auditFocus,
  auditLiveRegions,
  auditMotion,
  auditText,
  contractAudit,
  contractRow,
  contractRows,
  contractSettings,
  createContractProbe,
  resolveContractTier,
} from '../src/contract/index.js';

const source = () => readFileSync(new URL('../src/contract/index.js', import.meta.url), 'utf8');
const codes = (result) => result.issues.map((issue) => issue.code);
const goodSnapshot = (overrides = {}) => ({
  id: 'home',
  canvas: { ariaHidden: true, tabIndex: -1, pointerEvents: 'none', width: 1440, height: 900 },
  focusables: [
    { id: 'cta', tag: 'a', label: 'Explore', target: { width: 120, height: 44 } },
    { id: 'mute', tag: 'button', label: 'Mute', target: { width: 44, height: 44 } },
  ],
  text: { chars: 120, selectable: true, hidden: false },
  liveRegions: [{ id: 'status', ariaLive: 'polite', atomic: true }],
  fallback: { webgl2: true, contextLost: false, canvasPresent: true, domTextPresent: true },
  motion: { reducedMotion: true, idleFrames: 0, selectionFrames: 1, rAFActive: false, transitionMs: 0 },
  ...overrides,
});
const target = (width = 44, height = 44) => ({ width, height });

test('resolveContractTier maps tiers to element, target and violation budgets', () => {
  assert.deepEqual(CONTRACT_CHECKS, ['canvas', 'focus', 'text', 'live', 'motion', 'fallback']);
  assert.ok(Object.isFrozen(CONTRACT_CHECKS));
  assert.deepEqual(resolveContractTier(), {
    quality: 'high',
    maxElements: 256,
    maxTargets: 128,
    maxViolations: 64,
    minTargetPx: 44,
    enabled: true,
  });
  assert.deepEqual(resolveContractTier('medium'), {
    quality: 'medium',
    maxElements: 128,
    maxTargets: 64,
    maxViolations: 32,
    minTargetPx: 44,
    enabled: true,
  });
  assert.deepEqual(resolveContractTier('low'), {
    quality: 'low',
    maxElements: 64,
    maxTargets: 32,
    maxViolations: 16,
    minTargetPx: 44,
    enabled: true,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveContractTier(tier).quality, 'low');
    assert.equal(resolveContractTier(tier).maxElements, 64);
  }
  assert.equal(resolveContractTier({ quality: 'medium' }).maxTargets, 64);
  assert.equal(resolveContractTier({ tier: 'low' }).maxViolations, 16);
  assert.equal(resolveContractTier('unknown').quality, 'high');
  assert.equal(resolveContractTier(null).quality, 'high');
  assert.notEqual(resolveContractTier('high'), resolveContractTier('high'));
});

test('contractSettings validates and clamps the probe settings', () => {
  assert.deepEqual(contractSettings(), { minTargetPx: 44, reducedMotion: false });
  assert.deepEqual(contractSettings({ minTargetPx: 50, reducedMotion: true }), {
    minTargetPx: 50,
    reducedMotion: true,
  });
  assert.equal(contractSettings({ minTargetPx: 1 }).minTargetPx, 24);
  assert.equal(contractSettings({ minTargetPx: 100 }).minTargetPx, 64);
  assert.equal(contractSettings({ reducedMotion: true }).reducedMotion, true);
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => contractSettings(bad), TypeError);
  }
  for (const bad of [null, '44', Number.NaN, Infinity, true]) {
    assert.throws(() => contractSettings({ minTargetPx: bad }), TypeError);
  }
  for (const bad of [null, 1, 'yes']) {
    assert.throws(() => contractSettings({ reducedMotion: bad }), TypeError);
  }
});

test('auditCanvas catches exposed, focusable, pointer-catching and unsized canvases', () => {
  const good = auditCanvas(goodSnapshot().canvas);
  assert.equal(good.ok, true);
  assert.deepEqual(good.issues, []);
  assert.deepEqual(auditCanvas({ ...goodSnapshot().canvas, ariaHidden: false }).ok, false);
  assert.equal(codes(auditCanvas({ ariaHidden: false, tabIndex: 0, pointerEvents: 'auto' })).join(','),
    'canvas-exposed,canvas-focusable,canvas-pointer-events,canvas-size-missing');
  assert.deepEqual(codes(auditCanvas({ ariaHidden: true, tabIndex: -1, pointerEvents: 'none' })),
    ['canvas-size-missing']);
  assert.deepEqual(codes(auditCanvas({ ...goodSnapshot().canvas, width: undefined })), ['canvas-size-missing']);
  for (const bad of [null, [], 'canvas']) {
    assert.throws(() => auditCanvas(bad), TypeError);
  }
  assert.throws(() => auditCanvas({ ...goodSnapshot().canvas, tabIndex: 1.5 }), TypeError);
  assert.throws(() => auditCanvas({ ...goodSnapshot().canvas, pointerEvents: 5 }), TypeError);
  for (const bad of [0, -1, '44', Number.NaN, Infinity]) {
    assert.throws(() => auditCanvas({ ...goodSnapshot().canvas, width: bad }), TypeError);
    assert.throws(() => auditCanvas({ ...goodSnapshot().canvas, height: bad }), TypeError);
  }
});

test('auditFocus orders focus stops, ignores hidden controls and checks 44px targets', () => {
  const elements = [
    { id: 'cta', tag: 'a', label: 'Explore', target: target(120) },
    { id: 'second', tag: 'button', label: 'Second', tabIndex: 1, target: target() },
    { id: 'first', tag: 'button', label: 'First', tabIndex: 2, target: target() },
    { id: 'hidden', tag: 'a', label: 'Hidden', hidden: true },
    { id: 'disabled', tag: 'button', label: 'Disabled', disabled: true },
  ];
  const result = auditFocus(elements);
  assert.equal(result.ok, true);
  assert.equal(result.count, 3);
  assert.deepEqual(result.tabOrder, ['second', 'first', 'cta']);
  assert.equal(result.overflow, 0);

  const hiddenAria = auditFocus([
    { id: 'decoy', tag: 'button', label: 'Decoy', ariaHidden: true, target: target() },
  ]);
  assert.deepEqual(codes(hiddenAria), ['aria-hidden-focusable']);

  const failures = auditFocus([
    { id: 'tiny', tag: 'button', label: 'Tiny', target: target(43) },
    { id: 'small', tag: 'a', label: 'Small', target: target(24, 23) },
    { id: 'unlabeled', tag: 'button', target: target() },
    { id: 'missing', tag: 'a', label: 'Missing' },
    { id: 'plain', tag: 'div', label: 'Plain' },
    { id: 'zero', tag: 'div', tabIndex: 0, target: target() },
  ]);
  assert.deepEqual(codes(failures), [
    'target-too-small', 'target-too-small', 'unlabeled-control', 'target-missing',
  ]);

  assert.equal(auditFocus([{ id: 'forty', tag: 'a', label: 'Forty', target: target(40) }]).ok, false);
  assert.equal(
    auditFocus([{ id: 'forty', tag: 'a', label: 'Forty', target: target(40) }], { minTargetPx: 40 }).ok,
    true,
  );
  const overflow = auditFocus(elements, { maxTargets: 1 });
  assert.equal(overflow.ok, false);
  assert.equal(overflow.overflow, 2);
  assert.ok(codes(overflow).includes('target-budget-overflow'));
  assert.equal(auditFocus([], { maxTargets: 1 }).ok, true);

  for (const bad of [null, {}, 'x']) {
    assert.throws(() => auditFocus(bad), TypeError);
  }
  assert.throws(() => auditFocus([null]), TypeError);
  assert.throws(() => auditFocus([{ id: '', tag: 'a' }]), TypeError);
  assert.throws(() => auditFocus([{ id: 'x', tag: 'input', tabIndex: 1.5 }]), TypeError);
  assert.throws(() => auditFocus([{ id: 'x', tag: 'a', label: 'X', target: null }]), TypeError);
  assert.throws(() => auditFocus([{ id: 'x', tag: 'a', label: 'X', target: target(0) }]), TypeError);
  for (const bad of [null, '44', Number.NaN, Infinity]) {
    assert.throws(() => auditFocus([], { minTargetPx: bad }), TypeError);
  }
  for (const bad of [null, 0, -1, 1.5]) {
    assert.throws(() => auditFocus([], { maxTargets: bad }), TypeError);
  }
});

test('auditLiveRegions requires one polite atomic status region', () => {
  const good = auditLiveRegions([{ id: 'status', ariaLive: 'polite', atomic: true }]);
  assert.equal(good.ok, true);
  assert.equal(good.count, 1);
  assert.deepEqual(codes(auditLiveRegions([])), ['live-region-missing']);
  assert.deepEqual(codes(auditLiveRegions([
    { id: 'one', ariaLive: 'polite', atomic: true },
    { id: 'two', ariaLive: 'polite', atomic: true },
  ])), ['live-region-too-many']);
  assert.deepEqual(codes(auditLiveRegions([{ id: 'alert', ariaLive: 'assertive', atomic: true }])),
    ['live-region-not-polite']);
  assert.deepEqual(codes(auditLiveRegions([{ id: 'status', ariaLive: 'polite', atomic: false }])),
    ['live-region-not-atomic']);
  const defaults = auditLiveRegions([{}]);
  assert.equal(defaults.ok, false);
  assert.deepEqual(defaults.issues, [{ code: 'live-region-not-atomic', id: 'live-region-0' }]);
  for (const bad of [null, {}, 'x']) {
    assert.throws(() => auditLiveRegions(bad), TypeError);
  }
  assert.throws(() => auditLiveRegions([null]), TypeError);
  assert.throws(() => auditLiveRegions([{ id: 'x', atomic: 'yes' }]), TypeError);
});

test('auditText keeps DOM text present, selectable and visible', () => {
  const good = auditText({ chars: 42, selectable: true, hidden: false });
  assert.equal(good.ok, true);
  assert.equal(good.chars, 42);
  assert.deepEqual(codes(auditText({ chars: 0, selectable: true })), ['text-empty']);
  assert.deepEqual(codes(auditText({ chars: 5, selectable: true, hidden: true })), ['text-hidden']);
  assert.deepEqual(codes(auditText({ chars: 5, selectable: false })), ['text-not-selectable']);
  for (const bad of [null, [], 'text']) {
    assert.throws(() => auditText(bad), TypeError);
  }
  for (const bad of [-1, 1.5, '5', null]) {
    assert.throws(() => auditText({ chars: bad, selectable: true }), TypeError);
  }
  assert.throws(() => auditText({ chars: 1, selectable: 1 }), TypeError);
  assert.throws(() => auditText({ chars: 1, selectable: true, hidden: 'no' }), TypeError);
});

test('auditFallback keeps the DOM readable and removes the canvas after loss', () => {
  assert.equal(auditFallback({}).ok, true);
  assert.equal(auditFallback({ webgl2: false }).ok, true);
  assert.equal(auditFallback({ contextLost: true, canvasPresent: false }).ok, true);
  const broken = auditFallback({
    webgl2: false,
    contextLost: true,
    canvasPresent: true,
    domTextPresent: false,
    redirected: true,
    threw: true,
  });
  assert.deepEqual(codes(broken), [
    'fallback-redirected', 'fallback-threw', 'fallback-dom-missing', 'fallback-canvas-retained',
  ]);
  assert.deepEqual(codes(auditFallback({ contextLost: true, canvasPresent: true })),
    ['fallback-canvas-retained']);
  for (const bad of [null, [], 'x']) {
    assert.throws(() => auditFallback(bad), TypeError);
  }
  for (const bad of [1, 'yes', null]) {
    assert.throws(() => auditFallback({ webgl2: bad }), TypeError);
    assert.throws(() => auditFallback({ contextLost: bad }), TypeError);
    assert.throws(() => auditFallback({ canvasPresent: bad }), TypeError);
    assert.throws(() => auditFallback({ domTextPresent: bad }), TypeError);
    assert.throws(() => auditFallback({ redirected: bad }), TypeError);
    assert.throws(() => auditFallback({ threw: bad }), TypeError);
  }
});

test('auditMotion proves the reduced-motion static state', () => {
  assert.deepEqual(auditMotion({ idleFrames: 9, selectionFrames: 9, rAFActive: true, transitionMs: 200 }),
    { ok: true, issues: [], reduced: false });
  assert.deepEqual(auditMotion({ reducedMotion: true, selectionFrames: 1 }), {
    ok: true,
    issues: [],
    reduced: true,
    idleFrames: 0,
    selectionFrames: 1,
  });
  assert.equal(auditMotion({}, { reducedMotion: true }).ok, true);
  const broken = auditMotion({
    reducedMotion: true,
    idleFrames: 1,
    selectionFrames: 2,
    rAFActive: true,
    transitionMs: 120,
  });
  assert.equal(broken.ok, false);
  assert.deepEqual(codes(broken), [
    'reduced-motion-idle-frames',
    'reduced-motion-selection-frames',
    'reduced-motion-raf-active',
    'reduced-motion-transition',
  ]);
  for (const bad of [null, [], 'x']) {
    assert.throws(() => auditMotion(bad), TypeError);
  }
  for (const bad of [-1, 1.5, '1', null]) {
    assert.throws(() => auditMotion({ idleFrames: bad }), TypeError);
    assert.throws(() => auditMotion({ selectionFrames: bad }), TypeError);
  }
  assert.throws(() => auditMotion({ transitionMs: -1 }), TypeError);
  assert.throws(() => auditMotion({ rAFActive: 'yes' }), TypeError);
  assert.throws(() => auditMotion({ reducedMotion: true }, null), TypeError);
});

test('contractAudit combines every check and reports scoped issues', () => {
  const good = contractAudit(goodSnapshot());
  assert.equal(good.ok, true);
  assert.equal(good.id, 'home');
  assert.equal(good.quality, 'high');
  assert.deepEqual(good.issues, []);
  assert.deepEqual(good.tabOrder, ['cta', 'mute']);
  assert.deepEqual(good.settings, { minTargetPx: 44, reducedMotion: false });
  assert.equal(good.tier.maxElements, 256);
  assert.equal(good.counts.elements, 5);
  assert.equal(good.counts.focusables, 2);
  assert.equal(good.counts.liveRegions, 1);
  assert.equal(good.counts.violations, 0);
  assert.deepEqual(good.overflow, { elements: 0, targets: 0, violations: 0 });
  for (const check of CONTRACT_CHECKS) {
    assert.equal(good.checks[check].ok, true, `the ${check} check passes`);
  }

  const broken = contractAudit({
    id: 'broken',
    canvas: { ariaHidden: false, tabIndex: 0, pointerEvents: 'auto' },
    focusables: [{ id: 'tiny', tag: 'button', label: '', ariaHidden: true, target: target(20) }],
    text: { chars: 0, selectable: false, hidden: true },
    liveRegions: [],
    motion: { reducedMotion: true, idleFrames: 1, selectionFrames: 2, rAFActive: true, transitionMs: 120 },
    fallback: { webgl2: false, contextLost: true, canvasPresent: true, domTextPresent: false, redirected: true, threw: true },
  });
  assert.equal(broken.ok, false);
  assert.deepEqual(broken.issues, [
    { scope: 'canvas', code: 'canvas-exposed' },
    { scope: 'canvas', code: 'canvas-focusable' },
    { scope: 'canvas', code: 'canvas-pointer-events' },
    { scope: 'canvas', code: 'canvas-size-missing' },
    { scope: 'focus', code: 'aria-hidden-focusable', id: 'tiny' },
    { scope: 'focus', code: 'unlabeled-control', id: 'tiny' },
    { scope: 'focus', code: 'target-too-small', id: 'tiny' },
    { scope: 'text', code: 'text-empty' },
    { scope: 'text', code: 'text-hidden' },
    { scope: 'text', code: 'text-not-selectable' },
    { scope: 'live', code: 'live-region-missing' },
    { scope: 'motion', code: 'reduced-motion-idle-frames' },
    { scope: 'motion', code: 'reduced-motion-selection-frames' },
    { scope: 'motion', code: 'reduced-motion-raf-active' },
    { scope: 'motion', code: 'reduced-motion-transition' },
    { scope: 'fallback', code: 'fallback-redirected' },
    { scope: 'fallback', code: 'fallback-threw' },
    { scope: 'fallback', code: 'fallback-dom-missing' },
    { scope: 'fallback', code: 'fallback-canvas-retained' },
  ]);
  assert.equal(broken.counts.violations, 19);
  assert.equal(broken.checks.focus.ok, false);
  assert.equal(broken.checks.motion.reduced, true);

  const empty = contractAudit({});
  assert.equal(empty.id, 'page');
  assert.deepEqual(codes(empty), ['canvas-missing', 'text-missing', 'live-region-missing']);
  assert.equal(empty.checks.focus.ok, true);
});

test('contractAudit enforces tier target, element and violation budgets', () => {
  const many = (count) => Array.from({ length: count }, (_, index) => ({
    id: `f${index}`,
    tag: 'button',
    label: 'Action',
    target: target(),
  }));
  const lowTargets = contractAudit(goodSnapshot({
    id: 'work',
    focusables: many(33),
  }), { tier: 'low' });
  assert.equal(lowTargets.quality, 'low');
  assert.equal(lowTargets.ok, false);
  assert.equal(lowTargets.overflow.targets, 1);
  assert.ok(codes(lowTargets).includes('target-budget-overflow'));
  assert.equal(lowTargets.checks.focus.count, 33);

  const lowElements = contractAudit(goodSnapshot({ focusables: many(64) }), { tier: 'low' });
  assert.ok(codes(lowElements).includes('element-budget-overflow'));
  assert.equal(lowElements.counts.elements, 67);
  assert.equal(lowElements.overflow.elements, 3);

  const small = Array.from({ length: 17 }, (_, index) => ({
    id: `s${index}`,
    tag: 'a',
    label: '',
    target: target(20),
  }));
  const lowViolations = contractAudit(goodSnapshot({ focusables: small }), { tier: 'low' });
  assert.ok(codes(lowViolations).includes('violation-budget-overflow'));
  assert.ok(lowViolations.overflow.violations > 0);
  assert.equal(lowViolations.counts.violations, lowViolations.issues.length);

  const customTarget = contractAudit(goodSnapshot(), { tier: 'medium', settings: { minTargetPx: 48 } });
  assert.equal(customTarget.quality, 'medium');
  assert.equal(customTarget.ok, false);
  assert.deepEqual(customTarget.issues, [
    { scope: 'focus', code: 'target-too-small', id: 'cta' },
    { scope: 'focus', code: 'target-too-small', id: 'mute' },
  ]);
  assert.equal(customTarget.settings.minTargetPx, 48);
  assert.equal(contractAudit(goodSnapshot(), { minTargetPx: 48 }).settings.minTargetPx, 48);

  const reduced = contractAudit(goodSnapshot({ motion: undefined }), { reducedMotion: true });
  assert.equal(reduced.checks.motion.reduced, true);
  assert.equal(reduced.ok, true);

  for (const bad of [null, [], 'x']) {
    assert.throws(() => contractAudit(bad), TypeError);
    assert.throws(() => contractAudit(goodSnapshot(), bad), TypeError);
  }
  assert.throws(() => contractAudit(goodSnapshot({ id: '' })), TypeError);
  assert.throws(() => contractAudit(goodSnapshot(), { settings: null }), TypeError);
  assert.throws(() => contractAudit(goodSnapshot(), { settings: { minTargetPx: '44' } }), TypeError);
});

test('contractRow and contractRows produce deterministic route rows', () => {
  const row = contractRow(goodSnapshot());
  assert.deepEqual(row, {
    id: 'home',
    check: 'dom-contract',
    ok: true,
    quality: 'high',
    tabOrder: ['cta', 'mute'],
    issues: [],
    counts: { focusables: 2, liveRegions: 1, violations: 0 },
    overflow: { elements: 0, targets: 0, violations: 0 },
  });
  assert.deepEqual(contractRow(goodSnapshot()), row);
  assert.equal(JSON.stringify(contractRow(goodSnapshot())), JSON.stringify(row));
  assert.equal(contractRow({}).id, 'page');

  const rows = contractRows([
    goodSnapshot(),
    goodSnapshot({ id: 'work', canvas: null }),
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].ok, true);
  assert.equal(rows[1].id, 'work');
  assert.equal(rows[1].ok, false);
  assert.deepEqual(rows[1].issues, ['canvas-missing']);
  assert.equal(contractRows(goodSnapshot() && []).length, 0);
  for (const bad of [null, {}, 'x']) {
    assert.throws(() => contractRows(bad), TypeError);
  }
});

test('createContractProbe tracks tier, settings and the last static row', () => {
  const probe = createContractProbe();
  assert.deepEqual(probe.snapshot(), {
    routeId: 'page',
    tier: resolveContractTier(),
    settings: { minTargetPx: 44, reducedMotion: false },
    row: null,
  });
  assert.throws(() => probe.row(), TypeError);

  const noId = goodSnapshot();
  delete noId.id;
  const first = probe.audit(noId);
  assert.equal(first.id, 'page');
  assert.equal(first.ok, true);
  assert.deepEqual(probe.row(), contractRow(noId));
  assert.deepEqual(probe.snapshot().row, probe.row());
  assert.equal(probe.snapshot().row.ok, true);

  const work = createContractProbe({ routeId: '/work', tier: 'low' });
  const routeSnap = goodSnapshot();
  delete routeSnap.id;
  const low = work.audit(routeSnap);
  assert.equal(low.id, '/work');
  assert.equal(low.quality, 'low');
  assert.equal(work.snapshot().tier.quality, 'low');
  assert.equal(work.row().id, '/work');

  assert.equal(work.setTier('medium').quality, 'medium');
  assert.equal(work.snapshot().tier.quality, 'medium');
  const settings = work.setSettings({ minTargetPx: 50, reducedMotion: true });
  assert.deepEqual(settings, { minTargetPx: 50, reducedMotion: true });
  assert.deepEqual(work.snapshot().settings, settings);
  const tight = work.audit(goodSnapshot());
  assert.deepEqual(codes(tight), ['target-too-small', 'target-too-small']);
  assert.equal(work.row().ok, false);

  const staticReport = work.audit(goodSnapshot({
    focusables: [{ id: 'cta', tag: 'a', label: 'Explore', target: target(50, 50) }],
  }));
  assert.equal(staticReport.ok, true);
  assert.equal(work.snapshot().row.ok, true);

  work.reset();
  assert.equal(work.snapshot().row, null);
  assert.throws(() => work.row(), TypeError);

  assert.equal(createContractProbe({ routeId: 'home' }).snapshot().routeId, 'home');
  assert.equal(createContractProbe({ reducedMotion: true }).snapshot().settings.reducedMotion, true);
  assert.equal(createContractProbe({ settings: { minTargetPx: 30 } }).snapshot().settings.minTargetPx, 30);
  for (const bad of [null, [], 'x']) {
    assert.throws(() => createContractProbe(bad), TypeError);
  }
  assert.throws(() => createContractProbe({ routeId: '' }), TypeError);
  assert.throws(() => probe.audit(null), TypeError);
  assert.throws(() => probe.setSettings(null), TypeError);
  assert.throws(() => probe.setSettings({ reducedMotion: 1 }), TypeError);
});

test('the contract helpers stay off the default import and out of three', () => {
  const names = [
    'CONTRACT_CHECKS',
    'resolveContractTier',
    'contractSettings',
    'auditCanvas',
    'auditFocus',
    'auditLiveRegions',
    'auditText',
    'auditFallback',
    'auditMotion',
    'contractAudit',
    'contractRow',
    'contractRows',
    'createContractProbe',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /contract/);
  assert.doesNotMatch(source(), /from\s+['"]three['"]/);
  assert.doesNotMatch(source(), /\b(document|window)\b/);
});
