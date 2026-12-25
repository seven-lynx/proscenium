import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  PASSIVE_EVENTS,
  PASSIVE_VIOLATIONS,
  createPassive,
  passiveAudit,
  passiveIntent,
  passiveListener,
  passivePointer,
  passiveSettings,
  resolvePassiveTier,
} from '../src/passive/index.js';

const source = () => readFileSync(new URL('../src/passive/index.js', import.meta.url), 'utf8');

test('resolvePassiveTier maps tiers to listener, target, sample and violation budgets', () => {
  assert.deepEqual(PASSIVE_EVENTS, [
    'wheel', 'touchstart', 'touchmove', 'touchend', 'scroll',
    'pointerdown', 'pointermove', 'pointerup', 'keydown', 'keyup',
  ]);
  assert.ok(Object.isFrozen(PASSIVE_EVENTS));
  assert.deepEqual(PASSIVE_VIOLATIONS, [
    'non-passive', 'prevent-default', 'unknown-event', 'duplicate', 'budget', 'coarse-cursor', 'focusable-canvas',
  ]);
  assert.ok(Object.isFrozen(PASSIVE_VIOLATIONS));
  assert.deepEqual(resolvePassiveTier(), {
    quality: 'high', maxListeners: 16, maxTargets: 64, maxSamples: 120, maxViolations: 0, enabled: true,
  });
  assert.deepEqual(resolvePassiveTier('medium'), {
    quality: 'medium', maxListeners: 12, maxTargets: 32, maxSamples: 90, maxViolations: 0, enabled: true,
  });
  assert.deepEqual(resolvePassiveTier('low'), {
    quality: 'low', maxListeners: 8, maxTargets: 16, maxSamples: 60, maxViolations: 0, enabled: true,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolvePassiveTier(tier).quality, 'low');
  }
  assert.equal(resolvePassiveTier({ quality: 'medium' }).quality, 'medium');
  assert.equal(resolvePassiveTier('bogus').quality, 'high');
});

test('passiveSettings validates and clamps the passive descriptor', () => {
  const s = passiveSettings();
  assert.deepEqual(s, {
    capture: false,
    maxListeners: 16,
    maxTargets: 64,
    maxSamples: 120,
    reducedMotion: false,
    reducedMotionMs: 120,
    tier: 'high',
  });
  const low = passiveSettings({
    tier: 'low', capture: true, maxListeners: 999, maxTargets: 999, maxSamples: 9999,
    reducedMotion: true, reducedMotionMs: 9999,
  });
  assert.equal(low.capture, true);
  assert.equal(low.maxListeners, 8);
  assert.equal(low.maxTargets, 16);
  assert.equal(low.maxSamples, 60);
  assert.equal(low.reducedMotion, true);
  assert.equal(low.reducedMotionMs, 1000);
  assert.equal(low.tier, 'low');
  assert.equal(passiveSettings({ maxListeners: 0 }).maxListeners, 1);
  assert.equal(passiveSettings({ reducedMotionMs: -5 }).reducedMotionMs, 0);
  assert.throws(() => passiveSettings({ capture: 'yes' }), TypeError);
  assert.throws(() => passiveSettings({ maxListeners: Number.NaN }), TypeError);
  assert.throws(() => passiveSettings({ reducedMotion: 1 }), TypeError);
  assert.throws(() => passiveSettings(null), TypeError);
});

test('passiveListener returns a passive descriptor and refuses preventDefault', () => {
  assert.deepEqual(passiveListener('wheel'), {
    type: 'wheel',
    passive: true,
    capture: false,
    once: false,
    priority: 'high',
    preventDefault: false,
    allowed: true,
    motion: true,
  });
  const key = passiveListener('KEYDOWN', { capture: true, once: true, priority: 'low' });
  assert.equal(key.type, 'keydown');
  assert.equal(key.capture, true);
  assert.equal(key.once, true);
  assert.equal(key.priority, 'low');
  assert.equal(key.motion, false);
  assert.equal(passiveListener('touchend').priority, 'normal');
  assert.equal(passiveListener('pointermove').priority, 'normal');
  assert.throws(() => passiveListener('wheel', { preventDefault: true }), TypeError);
  assert.throws(() => passiveListener('click'), TypeError);
  assert.throws(() => passiveListener(''), TypeError);
  assert.throws(() => passiveListener('wheel', { priority: 'urgent' }), TypeError);
  assert.throws(() => passiveListener('wheel', { capture: 'yes' }), TypeError);
  assert.throws(() => passiveListener('wheel', null), TypeError);
});

test('passiveAudit counts passive, non-passive, preventDefault, unknown and duplicate registrations', () => {
  const clean = passiveAudit([
    { type: 'wheel', target: 'window' },
    { type: 'touchmove', target: 'stage' },
    { type: 'keydown', target: 'document' },
  ]);
  assert.equal(clean.total, 3);
  assert.equal(clean.passive, 3);
  assert.equal(clean.nonPassive, 0);
  assert.equal(clean.preventDefaultCalls, 0);
  assert.equal(clean.unknown, 0);
  assert.equal(clean.duplicates, 0);
  assert.deepEqual(clean.violations, []);
  assert.equal(clean.withinBudget, true);
  assert.equal(clean.nativeScrollPreserved, true);
  assert.equal(clean.hijack, false);
  assert.equal(clean.allowed, true);
  assert.equal(clean.dropped, 0);
  assert.equal(clean.active, 3);
  assert.equal(clean.static, false);
  assert.equal(clean.tier, 'high');

  const bad = passiveAudit([
    { type: 'wheel', passive: false },
    { type: 'touchmove', preventDefault: true },
    { type: 'click' },
    { type: 'wheel' },
  ]);
  assert.equal(bad.total, 4);
  assert.equal(bad.passive, 2);
  assert.equal(bad.nonPassive, 1);
  assert.equal(bad.preventDefaultCalls, 1);
  assert.equal(bad.unknown, 1);
  assert.equal(bad.duplicates, 1);
  assert.equal(bad.nativeScrollPreserved, false);
  assert.equal(bad.hijack, true);
  assert.equal(bad.allowed, false);
  assert.equal(bad.withinBudget, false);
  const reasons = bad.violations.map((v) => v.reason);
  assert.deepEqual(reasons, ['non-passive', 'prevent-default', 'unknown-event', 'duplicate']);
  assert.equal(bad.violations[0].index, 0);
  assert.equal(bad.violations[2].type, 'click');

  const over = passiveAudit(Array.from({ length: 17 }, (_, i) => ({ type: 'keydown', target: `t${i}` })));
  assert.equal(over.withinBudget, false);
  assert.equal(over.violations.at(-1).reason, 'budget');
  assert.equal(over.nativeScrollPreserved, true);
  assert.equal(over.allowed, false);
  assert.throws(() => passiveAudit('wheel'), TypeError);
  assert.throws(() => passiveAudit([null]), TypeError);
});

test('passiveAudit drops motion listeners under reduced motion and keeps key listeners', () => {
  const audit = passiveAudit([
    { type: 'wheel' },
    { type: 'touchmove' },
    { type: 'pointermove' },
    { type: 'scroll' },
    { type: 'keydown' },
  ], { reducedMotion: true });
  assert.equal(audit.total, 5);
  assert.equal(audit.dropped, 4);
  assert.deepEqual(audit.droppedTypes, ['wheel', 'touchmove', 'pointermove', 'scroll']);
  assert.equal(audit.active, 1);
  assert.equal(audit.static, true);
  assert.equal(audit.allowed, true);
});

test('passivePointer drops the custom cursor on coarse pointers and under reduced motion', () => {
  const mouse = passivePointer({ type: 'mouse' });
  assert.deepEqual(mouse, {
    pointerType: 'mouse',
    fine: true,
    coarse: false,
    customCursor: true,
    magnetic: true,
    trail: true,
    nativeCursor: false,
    drop: false,
    static: false,
    reason: 'fine-pointer',
  });
  const touch = passivePointer({ pointerType: 'touch' });
  assert.equal(touch.fine, false);
  assert.equal(touch.coarse, true);
  assert.equal(touch.customCursor, false);
  assert.equal(touch.magnetic, false);
  assert.equal(touch.trail, false);
  assert.equal(touch.nativeCursor, true);
  assert.equal(touch.drop, true);
  assert.equal(touch.reason, 'coarse-pointer');
  const pen = passivePointer({ type: 'pen' });
  assert.equal(pen.fine, true);
  assert.equal(pen.customCursor, true);
  const explicitCoarse = passivePointer({ type: 'mouse', coarse: true });
  assert.equal(explicitCoarse.fine, false);
  assert.equal(explicitCoarse.drop, true);
  const explicitFine = passivePointer({ type: 'touch', fine: true });
  assert.equal(explicitFine.coarse, false);
  assert.equal(explicitFine.customCursor, true);
  const reduced = passivePointer({ type: 'mouse' }, { reducedMotion: true });
  assert.equal(reduced.customCursor, false);
  assert.equal(reduced.nativeCursor, true);
  assert.equal(reduced.drop, true);
  assert.equal(reduced.static, true);
  assert.equal(reduced.reason, 'reduced-motion');
  assert.throws(() => passivePointer({ type: 'stylus' }), TypeError);
  assert.throws(() => passivePointer({ type: 'mouse', fine: 'yes' }), TypeError);
  assert.throws(() => passivePointer(null), TypeError);
});

test('passiveIntent normalizes wheel, touch, scroll and key events without hijack', () => {
  const wheel = passiveIntent({ type: 'wheel', deltaX: 2, deltaY: -10 });
  assert.equal(wheel.intent, 'scroll');
  assert.equal(wheel.deltaX, 2);
  assert.equal(wheel.deltaY, -10);
  assert.deepEqual(wheel.normalized, { x: 2, y: -10, mode: 0 });
  assert.equal(wheel.passive, true);
  assert.equal(wheel.preventDefault, false);
  assert.equal(wheel.hijack, false);
  assert.equal(wheel.native, true);
  assert.equal(wheel.apply, true);
  assert.equal(wheel.static, false);
  const lines = passiveIntent({ type: 'wheel', deltaY: 3, deltaMode: 1 });
  assert.equal(lines.deltaY, 48);
  const pages = passiveIntent({ type: 'wheel', deltaY: 1, deltaMode: 2 });
  assert.equal(pages.deltaY, 400);
  const zoom = passiveIntent({ type: 'wheel', deltaY: 5, ctrlKey: true });
  assert.equal(zoom.intent, 'zoom');
  assert.equal(zoom.preventDefault, false);
  const touch = passiveIntent({ type: 'touchmove' });
  assert.equal(touch.intent, 'gesture');
  const scroll = passiveIntent({ type: 'scroll', deltaY: 12 });
  assert.equal(scroll.intent, 'scroll');
  const key = passiveIntent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(key.intent, 'key');
  assert.equal(key.key, 'ArrowDown');
  const pointer = passiveIntent({ type: 'pointermove' });
  assert.equal(pointer.intent, 'pointer');
  const reduced = passiveIntent({ type: 'wheel', deltaY: 4 }, { reducedMotion: true });
  assert.equal(reduced.apply, false);
  assert.equal(reduced.static, true);
  assert.throws(() => passiveIntent({ type: 'click' }), TypeError);
  assert.throws(() => passiveIntent({ type: 'wheel', deltaY: 'down' }), TypeError);
  assert.throws(() => passiveIntent({ type: 'wheel', deltaMode: 3 }), TypeError);
  assert.throws(() => passiveIntent(null), TypeError);
});

test('createPassive registers listeners within budget and drops motion listeners under reduced motion', () => {
  const c = createPassive();
  let snap = c.register('wheel');
  assert.equal(snap.count, 1);
  assert.equal(snap.listeners[0].type, 'wheel');
  assert.equal(snap.listeners[0].target, 'window');
  assert.equal(snap.listeners[0].passive, true);
  assert.equal(snap.loop, true);
  assert.equal(snap.static, false);
  snap = c.register('keydown', { target: 'document', once: true });
  assert.equal(snap.count, 2);
  assert.equal(snap.listeners[1].target, 'document');
  assert.equal(snap.listeners[1].once, true);
  assert.equal(snap.audit.total, 2);
  assert.equal(snap.audit.allowed, true);
  snap = c.unregister('wheel');
  assert.equal(snap.count, 1);
  assert.equal(snap.listeners[0].type, 'keydown');
  snap = c.unregister('wheel');
  assert.equal(snap.count, 1);
  assert.throws(() => c.register('click'), TypeError);
  assert.throws(() => c.register('wheel', { preventDefault: true }), TypeError);
  assert.throws(() => c.register('wheel', { target: '' }), TypeError);

  const reduced = createPassive({ reducedMotion: true });
  let r = reduced.register('wheel');
  assert.equal(r.count, 0);
  assert.equal(r.dropped, 1);
  assert.equal(r.static, true);
  assert.equal(r.loop, false);
  r = reduced.register('keydown');
  assert.equal(r.count, 1);
  assert.equal(r.dropped, 1);
  r = reduced.register('pointermove');
  assert.equal(r.count, 1);
  assert.equal(r.dropped, 2);
});

test('createPassive enforces the listener budget and trims on tier and settings changes', () => {
  const c = createPassive({ tier: 'low' });
  for (let i = 0; i < 8; i += 1) c.register('keydown', { target: `t${i}` });
  let snap = c.snapshot();
  assert.equal(snap.count, 8);
  assert.equal(snap.overflow, 0);
  snap = c.register('keyup');
  assert.equal(snap.count, 8);
  assert.equal(snap.overflow, 1);
  snap = c.setSettings({ maxListeners: 4 });
  assert.equal(snap.count, 4);
  assert.equal(snap.overflow, 5);
  assert.equal(snap.settings.maxListeners, 4);
  snap = c.setTier('high');
  assert.equal(snap.tier.quality, 'high');
  assert.equal(snap.settings.maxListeners, 4);
  snap = c.setSettings({ maxListeners: 999 });
  assert.equal(snap.settings.maxListeners, 16);
  assert.equal(snap.count, 4);
});

test('createPassive audits raw registrations, answers pointer and intent, and disposes idempotently', () => {
  const c = createPassive({ tier: 'medium', reducedMotion: false });
  c.register('wheel');
  const audit = c.audit([{ type: 'touchmove', preventDefault: true }]);
  assert.equal(audit.total, 2);
  assert.equal(audit.preventDefaultCalls, 1);
  assert.equal(audit.nativeScrollPreserved, false);
  assert.equal(audit.allowed, false);
  assert.equal(c.pointer({ type: 'touch' }).drop, true);
  assert.equal(c.pointer({ type: 'mouse' }).customCursor, true);
  assert.equal(c.intent({ type: 'wheel', deltaY: 2, deltaMode: 1 }).deltaY, 32);
  assert.throws(() => c.audit('wheel'), TypeError);
  const before = c.snapshot();
  assert.equal(before.state, 'active');
  assert.equal(before.disposed, false);
  const disposed = c.dispose();
  assert.equal(disposed.state, 'disposed');
  assert.equal(disposed.disposed, true);
  assert.equal(disposed.count, 0);
  assert.equal(disposed.loop, false);
  const again = c.dispose();
  assert.equal(again.revision, disposed.revision);
  assert.equal(c.register('wheel').count, 0);
  assert.equal(c.setTier('low').state, 'disposed');
  assert.equal(c.setSettings({ reducedMotion: true }).state, 'disposed');
  assert.equal(c.unregister('wheel').state, 'disposed');
});

test('the passive helpers stay off the default import and the module stays plain data', () => {
  for (const name of [
    'PASSIVE_EVENTS', 'PASSIVE_VIOLATIONS', 'resolvePassiveTier', 'passiveSettings', 'passiveListener',
    'passiveAudit', 'passivePointer', 'passiveIntent', 'createPassive',
  ]) {
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default import`);
  }
  const text = source();
  assert.doesNotMatch(text, /from ['"]three['"]/);
  assert.doesNotMatch(text, /from ['"]three['"]|addEventListener|querySelector|getContext/);
});
