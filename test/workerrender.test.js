import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  WORKERRENDER_MESSAGES,
  createWorkerRender,
  resolveWorkerRenderTier,
  workerrenderFallback,
  workerrenderMessage,
  workerrenderMirror,
  workerrenderPlan,
  workerrenderSettings,
  workerrenderSize,
} from '../src/workerrender/index.js';

const source = () => readFileSync(new URL('../src/workerrender/index.js', import.meta.url), 'utf8');

test('resolveWorkerRenderTier maps tiers to pixel, dimension, message and queue budgets', () => {
  assert.deepEqual(WORKERRENDER_MESSAGES, ['init', 'resize', 'pause', 'resume', 'contextlost', 'dispose']);
  assert.ok(Object.isFrozen(WORKERRENDER_MESSAGES));
  assert.deepEqual(resolveWorkerRenderTier(), {
    quality: 'high', maxPixels: 8000000, maxDimension: 4096, maxMessages: 64, maxQueue: 16, enabled: true,
  });
  assert.deepEqual(resolveWorkerRenderTier('medium'), {
    quality: 'medium', maxPixels: 4000000, maxDimension: 3072, maxMessages: 32, maxQueue: 8, enabled: true,
  });
  assert.deepEqual(resolveWorkerRenderTier('low'), {
    quality: 'low', maxPixels: 2000000, maxDimension: 2048, maxMessages: 16, maxQueue: 4, enabled: true,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveWorkerRenderTier(tier).quality, 'low');
  }
  assert.equal(resolveWorkerRenderTier({ quality: 'medium' }).quality, 'medium');
  assert.equal(resolveWorkerRenderTier('bogus').quality, 'high');
});

test('workerrenderSettings validates and clamps the workerrender descriptor', () => {
  const s = workerrenderSettings();
  assert.equal(s.dpr, 1);
  assert.equal(s.maxDpr, 2);
  assert.equal(s.pixelBudget, 8000000);
  assert.equal(s.maxMessages, 64);
  assert.equal(s.maxQueue, 16);
  assert.equal(s.reducedMotion, false);
  assert.equal(s.reducedMotionMs, 120);
  assert.equal(s.tier, 'high');
  const low = workerrenderSettings({
    tier: 'low', dpr: 9, maxDpr: 1, pixelBudget: 99999999, maxMessages: 999, maxQueue: 99,
    reducedMotion: true, reducedMotionMs: 9999,
  });
  assert.equal(low.maxDpr, 1);
  assert.equal(low.dpr, 1);
  assert.equal(low.pixelBudget, 2000000);
  assert.equal(low.maxMessages, 16);
  assert.equal(low.maxQueue, 4);
  assert.equal(low.reducedMotion, true);
  assert.equal(low.reducedMotionMs, 1000);
  assert.equal(low.tier, 'low');
  assert.throws(() => workerrenderSettings({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => workerrenderSettings({ dpr: Number.NaN }), TypeError);
  assert.throws(() => workerrenderSettings({ maxMessages: 'many' }), TypeError);
});

test('workerrenderSize scales by DPR and caps against the pixel and dimension budgets', () => {
  const exact = workerrenderSize({ width: 800, height: 600, dpr: 1.5 });
  assert.deepEqual(exact, {
    width: 1200,
    height: 900,
    dpr: 1.5,
    scale: 1,
    cssWidth: 800,
    cssHeight: 600,
    pixels: 1080000,
    transferBytes: 4320000,
    capped: false,
  });
  const pixels = workerrenderSize({ width: 2000, height: 2000, dpr: 2 }, { tier: 'medium' });
  assert.equal(pixels.capped, true);
  assert.ok(pixels.pixels <= 4000000);
  assert.equal(pixels.width, 2000);
  assert.equal(pixels.height, 2000);
  assert.equal(pixels.transferBytes, pixels.pixels * 4);
  const wide = workerrenderSize({ width: 5000, height: 10, dpr: 1 }, { tier: 'low' });
  assert.equal(wide.capped, true);
  assert.equal(wide.width, 2048);
  assert.equal(wide.height, 4);
  const clampedDpr = workerrenderSize({ width: 100, height: 100, dpr: 4 }, { maxDpr: 2 });
  assert.equal(clampedDpr.dpr, 2);
  assert.equal(clampedDpr.width, 200);
  assert.throws(() => workerrenderSize({ width: 0, height: 10 }), TypeError);
  assert.throws(() => workerrenderSize({ width: 10, height: -1 }), TypeError);
  assert.throws(() => workerrenderSize({ width: 10, height: 10, dpr: 0 }), TypeError);
  assert.throws(() => workerrenderSize(null), TypeError);
});

test('workerrenderPlan resolves worker, main and fallback states with static and loop flags', () => {
  const worker = workerrenderPlan({ webgl2: true, offscreenCanvas: true, worker: true });
  assert.deepEqual(worker, {
    state: 'worker',
    mode: 'worker',
    reason: 'transfer',
    canvas: 'transfer',
    transfer: true,
    worker: true,
    fallback: false,
    readableDom: true,
    static: false,
    loop: true,
  });
  const noOffscreen = workerrenderPlan({ webgl2: true, offscreenCanvas: false, worker: true });
  assert.equal(noOffscreen.state, 'main');
  assert.equal(noOffscreen.reason, 'no-offscreen');
  assert.equal(noOffscreen.transfer, false);
  const noWorker = workerrenderPlan({ webgl2: true, offscreenCanvas: true, worker: false });
  assert.equal(noWorker.state, 'main');
  assert.equal(noWorker.reason, 'worker-disabled');
  const noWebgl = workerrenderPlan({ webgl2: false });
  assert.equal(noWebgl.state, 'fallback');
  assert.equal(noWebgl.mode, 'dom');
  assert.equal(noWebgl.reason, 'no-webgl2');
  assert.equal(noWebgl.canvas, 'removed');
  assert.equal(noWebgl.fallback, true);
  assert.equal(noWebgl.loop, false);
  const lost = workerrenderPlan({ webgl2: true, offscreenCanvas: true, worker: true, contextLost: true });
  assert.equal(lost.state, 'fallback');
  assert.equal(lost.mode, 'main');
  assert.equal(lost.reason, 'context-lost');
  assert.equal(lost.canvas, 'main');
  assert.equal(lost.loop, true);
  const still = workerrenderPlan({ webgl2: true, offscreenCanvas: true, worker: true }, { reducedMotion: true });
  assert.equal(still.static, true);
  assert.equal(still.loop, false);
  assert.throws(() => workerrenderPlan({ webgl2: 'yes' }), TypeError);
});

test('workerrenderMessage validates typed messages and normalizes payloads', () => {
  assert.deepEqual(
    workerrenderMessage('init', { width: 800, height: 600, dpr: 1.5 }, { seq: 3 }),
    { type: 'init', seq: 3, priority: 'high', payload: { width: 800, height: 600, dpr: 1.5, static: false } },
  );
  assert.deepEqual(
    workerrenderMessage('resize', { width: 100, height: 50, dpr: 1 }),
    { type: 'resize', seq: 0, priority: 'high', payload: { width: 100, height: 50, dpr: 1 } },
  );
  assert.deepEqual(
    workerrenderMessage('contextlost', { reason: 'context-lost' }),
    { type: 'contextlost', seq: 0, priority: 'urgent', payload: { reason: 'context-lost' } },
  );
  assert.deepEqual(workerrenderMessage('pause'), {
    type: 'pause', seq: 0, priority: 'normal', payload: {},
  });
  assert.deepEqual(workerrenderMessage('resume'), {
    type: 'resume', seq: 0, priority: 'normal', payload: {},
  });
  assert.deepEqual(workerrenderMessage('dispose'), {
    type: 'dispose', seq: 0, priority: 'normal', payload: {},
  });
  assert.throws(() => workerrenderMessage('nope'), TypeError);
  assert.throws(() => workerrenderMessage('init', { height: 10, dpr: 1 }), TypeError);
  assert.throws(() => workerrenderMessage('init', { width: 10, height: 10, dpr: 0 }), TypeError);
  assert.throws(() => workerrenderMessage('resize', { width: 10, height: 10, dpr: 1 }, { seq: -1 }), TypeError);
});

test('workerrenderMirror merges main-thread lifecycle stats with worker frame counters', () => {
  const mirrored = workerrenderMirror(
    { tier: 'high', framesRendered: 5, paused: true, hidden: false, contextLost: false, frameMsP50: 9 },
    { tier: 'medium', framesRendered: 120, frameMsP50: 0.4, frameMsP95: 0.9, drawCalls: 12 },
  );
  assert.deepEqual(mirrored, {
    tier: 'medium',
    framesRendered: 120,
    frameMsP50: 0.4,
    frameMsP95: 0.9,
    drawCalls: 12,
    paused: true,
    hidden: false,
    contextLost: false,
    workerFrames: 120,
    mainFrames: 5,
    source: 'worker',
    mirrored: true,
  });
  const mainOnly = workerrenderMirror({ tier: 'high', framesRendered: 5 }, {});
  assert.equal(mainOnly.source, 'main');
  assert.equal(mainOnly.framesRendered, 5);
  assert.equal(mainOnly.workerFrames, 0);
  assert.equal(mainOnly.tier, 'high');
  assert.equal(workerrenderMirror().mirrored, true);
  assert.throws(() => workerrenderMirror({ framesRendered: 'five' }), TypeError);
});

test('workerrenderFallback maps reasons to main-thread, DOM-only or removed-canvas plans', () => {
  assert.deepEqual(workerrenderFallback('context-lost'), {
    reason: 'context-lost',
    state: 'fallback',
    mode: 'main',
    canvas: 'main',
    worker: false,
    readableDom: true,
    retry: true,
    static: false,
    loop: true,
  });
  const dom = workerrenderFallback('no-webgl2');
  assert.equal(dom.mode, 'dom');
  assert.equal(dom.canvas, 'removed');
  assert.equal(dom.retry, false);
  assert.equal(dom.loop, false);
  const error = workerrenderFallback('error', { reducedMotion: true });
  assert.equal(error.mode, 'dom');
  assert.equal(error.retry, true);
  assert.equal(error.static, true);
  assert.equal(error.loop, false);
  assert.equal(workerrenderFallback('no-offscreen').mode, 'main');
  assert.throws(() => workerrenderFallback('unknown'), TypeError);
});

test('createWorkerRender starts in worker state, queues init and mirrors tick stats', () => {
  const render = createWorkerRender({ viewport: { width: 800, height: 600, dpr: 1 } });
  const before = render.snapshot();
  assert.equal(before.state, 'worker');
  assert.equal(before.size, null);
  assert.equal(before.frames, 0);
  assert.equal(before.revision, 0);
  const started = render.start();
  assert.equal(started.state, 'worker');
  assert.equal(started.size.width, 800);
  assert.equal(started.size.height, 600);
  assert.equal(started.messages.length, 1);
  assert.equal(started.messages[0].type, 'init');
  assert.equal(started.messages[0].seq, 0);
  assert.deepEqual(started.messages[0].payload, { width: 800, height: 600, dpr: 1, static: false });
  assert.equal(started.queue.length, 1);
  assert.equal(started.loop, true);
  assert.equal(started.revision, 1);
  const resized = render.resize({ width: 400, height: 300 });
  assert.equal(resized.size.width, 400);
  assert.equal(resized.messages[1].type, 'resize');
  assert.equal(resized.seq, 2);
  const paused = render.pause();
  assert.equal(paused.paused, true);
  assert.equal(paused.loop, false);
  assert.equal(paused.messages[2].type, 'pause');
  const resumed = render.resume();
  assert.equal(resumed.paused, false);
  assert.equal(resumed.loop, true);
  assert.equal(resumed.messages[3].type, 'resume');
  const ticked = render.tick({ framesRendered: 10, frameMsP50: 0.3, frameMsP95: 0.7, drawCalls: 5 });
  assert.equal(ticked.frames, 1);
  assert.equal(ticked.mirror.framesRendered, 10);
  assert.equal(ticked.mirror.workerFrames, 10);
  assert.equal(ticked.mirror.source, 'worker');
  assert.equal(ticked.mirror.drawCalls, 5);
  assert.equal(ticked.mirror.tier, 'high');
  assert.equal(render.tick().frames, 2);
});

test('createWorkerRender enforces message and queue budgets and reports overflow', () => {
  const render = createWorkerRender({ viewport: { width: 100, height: 100 }, maxMessages: 2, maxQueue: 1 });
  render.start();
  const blocked = render.resize({ width: 120, height: 120 });
  assert.equal(blocked.messages.length, 1);
  assert.equal(blocked.overflow, 1);
  assert.equal(blocked.seq, 1);
  const again = render.resize({ width: 130, height: 130 });
  assert.equal(again.overflow, 2);
  assert.equal(again.seq, 1);
});

test('createWorkerRender holds a reduced-motion static first frame', () => {
  const render = createWorkerRender({
    viewport: { width: 800, height: 600 },
    reducedMotion: true,
  });
  const started = render.start();
  assert.equal(started.static, true);
  assert.equal(started.loop, false);
  assert.equal(started.frames, 1);
  assert.equal(started.messages[0].payload.static, true);
  assert.equal(render.tick().frames, 1);
  const resumed = render.resume();
  assert.equal(resumed.loop, false);
  assert.equal(resumed.frames, 1);
  const switched = render.setSettings({ reducedMotion: false });
  assert.equal(switched.static, false);
  assert.equal(switched.loop, true);
  assert.equal(render.tick().frames, 2);
});

test('createWorkerRender falls back to the main canvas on context loss and recomputes on tier change', () => {
  const render = createWorkerRender({ viewport: { width: 2000, height: 2000, dpr: 2 }, tier: 'high' });
  const high = render.start();
  assert.equal(high.size.pixels <= 8000000, true);
  assert.equal(high.size.width, 2828);
  const low = render.setTier('low');
  assert.equal(low.tier.quality, 'low');
  assert.equal(low.settings.pixelBudget, 2000000);
  assert.ok(low.size.pixels <= 2000000);
  assert.ok(low.size.width < high.size.width);
  const lost = render.contextLost();
  assert.equal(lost.state, 'fallback');
  assert.equal(lost.mode, 'main');
  assert.equal(lost.canvas, 'main');
  assert.equal(lost.reason, 'context-lost');
  assert.equal(lost.retry, true);
  assert.equal(lost.worker, false);
  assert.equal(lost.loop, true);
  assert.deepEqual(lost.queue, []);
  assert.equal(lost.mirror.contextLost, true);
  assert.equal(render.pause().messages.some((m) => m.type === 'pause'), false);
  const noWebgl = createWorkerRender({ viewport: { width: 100, height: 100 }, capabilities: { webgl2: false } });
  const started = noWebgl.start();
  assert.equal(started.state, 'fallback');
  assert.equal(started.mode, 'dom');
  assert.equal(started.canvas, 'removed');
  assert.equal(started.frames, 1);
  assert.equal(started.loop, false);
  assert.equal(started.messages.length, 0);
  const mainOnly = createWorkerRender({ viewport: { width: 100, height: 100 }, capabilities: { offscreenCanvas: false } });
  assert.equal(mainOnly.start().state, 'main');
});

test('createWorkerRender disposes idempotently and keeps a frozen snapshot afterwards', () => {
  const render = createWorkerRender({ viewport: { width: 100, height: 100 } });
  render.start();
  const before = render.snapshot();
  const disposed = render.dispose();
  assert.equal(disposed.disposed, true);
  assert.equal(disposed.state, 'disposed');
  assert.equal(disposed.loop, false);
  assert.equal(disposed.revision, before.revision + 1);
  assert.deepEqual(disposed.queue, []);
  const once = render.dispose();
  assert.equal(once.revision, disposed.revision);
  assert.equal(render.start().revision, once.revision);
  assert.equal(render.resize({ width: 50, height: 50 }).revision, once.revision);
  assert.equal(render.pause().revision, once.revision);
  assert.equal(render.resume().revision, once.revision);
  assert.equal(render.tick().revision, once.revision);
  assert.equal(render.contextLost().revision, once.revision);
  assert.equal(render.setTier('low').revision, once.revision);
  assert.equal(render.setSettings({ dpr: 1 }).revision, once.revision);
  assert.equal(render.snapshot().disposed, true);
  assert.throws(() => createWorkerRender({ viewport: { width: 0, height: 0 } }).start(), TypeError);
  assert.throws(() => createWorkerRender().start(), TypeError);
  assert.throws(() => createWorkerRender({ maxMessages: 'x' }), TypeError);
});

test('the workerrender helpers stay off the default import and out of three', () => {
  const names = [
    'WORKERRENDER_MESSAGES',
    'resolveWorkerRenderTier',
    'workerrenderSettings',
    'workerrenderSize',
    'workerrenderPlan',
    'workerrenderMessage',
    'workerrenderMirror',
    'workerrenderFallback',
    'createWorkerRender',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /workerrender/);
  assert.doesNotMatch(source(), /from\s+['"]three['"]/);
  assert.doesNotMatch(source(), /globalThis|ownerDocument|defaultView|querySelector|getElementById|createElement|addEventListener/);
});
