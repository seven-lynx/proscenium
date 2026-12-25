import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  POSTER_FORMATS,
  a11ySettings,
  focusAudit,
  pauseAudit,
  posterDescriptor,
  posterSize,
  resolveA11yTier,
} from '../src/a11y/index.js';

const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

const codes = (result) => result.issues.map((issue) => issue.code);

test('resolveA11yTier maps tiers to stable poster and focus budgets', () => {
  assert.deepEqual(resolveA11yTier(), {
    quality: 'high',
    maxPosterWidth: 1280,
    maxPosterHeight: 720,
    maxPosters: 16,
    maxFocusStops: 64,
    enabled: true,
  });
  assert.deepEqual(resolveA11yTier('medium'), {
    quality: 'medium',
    maxPosterWidth: 960,
    maxPosterHeight: 540,
    maxPosters: 8,
    maxFocusStops: 32,
    enabled: true,
  });
  assert.deepEqual(resolveA11yTier('low'), {
    quality: 'low',
    maxPosterWidth: 640,
    maxPosterHeight: 360,
    maxPosters: 4,
    maxFocusStops: 16,
    enabled: true,
  });
  assert.equal(resolveA11yTier({ tier: 'medium' }).maxPosterWidth, 960);
  assert.equal(resolveA11yTier({ quality: 'low' }).maxPosters, 4);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveA11yTier(tier).quality, 'low');
    assert.equal(resolveA11yTier(tier).maxPosterHeight, 360);
  }
  assert.equal(resolveA11yTier('unknown').quality, 'high');
  assert.notEqual(resolveA11yTier('high'), resolveA11yTier('high'));
});

test('a11ySettings validates and clamps the accessibility descriptor', () => {
  assert.deepEqual(a11ySettings(), {
    reducedMotion: false,
    poster: true,
    format: 'image/webp',
    quality: 0.8,
    scale: 1,
    focusRing: true,
    auditPaused: true,
  });
  assert.deepEqual(a11ySettings({
    reducedMotion: true,
    poster: false,
    format: ' IMAGE/PNG ',
    quality: 2,
    scale: 10,
    focusRing: false,
    auditPaused: false,
  }), {
    reducedMotion: true,
    poster: false,
    format: 'image/png',
    quality: 1,
    scale: 2,
    focusRing: false,
    auditPaused: false,
  });
  assert.deepEqual(a11ySettings({ quality: -1, scale: 0.01, format: 'image/jpeg' }), {
    reducedMotion: false,
    poster: true,
    format: 'image/jpeg',
    quality: 0,
    scale: 0.25,
    focusRing: true,
    auditPaused: true,
  });
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => a11ySettings(bad), TypeError);
  }
  for (const bad of ['yes', 1, null]) {
    assert.throws(() => a11ySettings({ reducedMotion: bad }), TypeError);
    assert.throws(() => a11ySettings({ poster: bad }), TypeError);
    assert.throws(() => a11ySettings({ focusRing: bad }), TypeError);
    assert.throws(() => a11ySettings({ auditPaused: bad }), TypeError);
  }
  for (const bad of [null, 'x', Number.NaN, Infinity]) {
    assert.throws(() => a11ySettings({ quality: bad }), TypeError);
    assert.throws(() => a11ySettings({ scale: bad }), TypeError);
  }
  for (const bad of [null, '', 'image/gif', 'svg', 5]) {
    assert.throws(() => a11ySettings({ format: bad }), TypeError);
  }
});

test('posterSize aspect-fits even pixels within the tier poster budget', () => {
  const high = posterSize({ width: 1440, height: 900 });
  assert.equal(high.width, 1152);
  assert.equal(high.height, 720);
  close(high.scale, 0.8);
  assert.equal(high.maxWidth, 1280);
  assert.equal(high.maxHeight, 720);
  assert.equal(high.quality, 'high');

  const low = posterSize({ width: 390, height: 844 }, { tier: 'low' });
  assert.equal(low.width, 166);
  assert.equal(low.height, 360);
  assert.equal(low.width % 2, 0);
  assert.equal(low.height % 2, 0);
  assert.ok(low.width <= 640 && low.height <= 360);
  close(low.width / low.height, 390 / 844, 0.01);
  assert.equal(low.quality, 'low');

  const half = posterSize({ width: 400, height: 300 }, { scale: 0.5 });
  assert.equal(half.width, 200);
  assert.equal(half.height, 150);
  close(half.scale, 0.5);

  const small = posterSize({ width: 200, height: 100 }, { tier: 'medium' });
  assert.equal(small.width, 200);
  assert.equal(small.height, 100);
  close(small.scale, 1);

  const up = posterSize({ width: 400, height: 300 }, { scale: 10 });
  assert.equal(up.width, 800);
  assert.equal(up.height, 600);
  assert.ok(up.width <= 1280 && up.height <= 720);

  const odd = posterSize({ width: 1001, height: 333 });
  assert.equal(odd.width, 1000);
  assert.equal(odd.height, 332);

  for (const bad of [{}, { width: 0, height: 10 }, { width: 10, height: -1 }, null, []]) {
    assert.throws(() => posterSize(bad), TypeError);
  }
  assert.throws(() => posterSize({ width: Number.NaN, height: 10 }), TypeError);
  assert.throws(() => posterSize({ width: 10, height: 10 }, null), TypeError);
  assert.throws(() => posterSize({ width: 10, height: 10 }, { scale: '1' }), TypeError);
});

test('posterDescriptor builds a static accessible poster per scene', () => {
  const poster = posterDescriptor('hero', { width: 1440, height: 900 }, {
    tier: 'high',
    reducedMotion: true,
    format: 'image/png',
    quality: 0.9,
    label: 'Hero poster',
  });
  assert.deepEqual(poster, {
    sceneId: 'hero',
    kind: 'poster',
    label: 'Hero poster',
    static: true,
    frozen: true,
    reducedMotion: true,
    ariaHidden: true,
    pointerEvents: 'none',
    tabIndex: -1,
    width: 1152,
    height: 720,
    format: 'image/png',
    quality: 0.9,
  });

  const defaults = posterDescriptor('intro', { width: 390, height: 844 }, { tier: 'low' });
  assert.equal(defaults.label, 'Static poster for intro');
  assert.equal(defaults.reducedMotion, false);
  assert.equal(defaults.format, 'image/webp');
  assert.equal(defaults.quality, 0.8);
  assert.equal(defaults.width, 166);
  assert.equal(defaults.height, 360);
  assert.equal(defaults.ariaHidden, true);
  assert.equal(defaults.tabIndex, -1);
  assert.equal(defaults.pointerEvents, 'none');

  for (const bad of ['', '  ', null, 5]) {
    assert.throws(() => posterDescriptor(bad, { width: 1440, height: 900 }), TypeError);
  }
  assert.throws(() => posterDescriptor('hero', null), TypeError);
  assert.throws(() => posterDescriptor('hero', { width: 1440, height: 900 }, null), TypeError);
  assert.throws(() => posterDescriptor('hero', { width: 1440, height: 900 }, { label: '' }), TypeError);
  assert.throws(() => posterDescriptor('hero', { width: 1440, height: 900 }, { label: 5 }), TypeError);
  assert.throws(
    () => posterDescriptor('hero', { width: 1440, height: 900 }, { format: 'image/gif' }),
    TypeError,
  );
});

test('focusAudit orders tab stops and flags canvas, label and active issues', () => {
  const elements = [
    { id: 'stage-canvas', tag: 'canvas', ariaHidden: true, tabIndex: -1 },
    { id: 'skip', tag: 'a', label: 'Skip to content', tabIndex: 1 },
    { id: 'pause', tag: 'button', label: 'Pause motion' },
    { id: 'docs', tag: 'a', label: 'Docs' },
    { id: 'second', tag: 'button', label: 'Later', tabIndex: 2 },
    { id: 'hidden', tag: 'button', label: 'Hidden', hidden: true },
    { id: 'off', tag: 'button', label: 'Disabled', disabled: true },
    { id: 'panel', tag: 'div', label: 'Panel' },
  ];
  const result = focusAudit(elements, { activeId: 'docs', requireFocusable: true });
  assert.equal(result.ok, true);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.tabOrder, ['skip', 'second', 'pause', 'docs']);
  assert.equal(result.count, 4);
  assert.equal(result.overflow, 0);
  assert.equal(result.quality, 'high');

  const inactive = focusAudit(elements, { activeId: 'panel' });
  assert.equal(inactive.ok, false);
  assert.deepEqual(inactive.issues, [{ code: 'active-not-focusable', id: 'panel' }]);
  assert.deepEqual(codes(focusAudit(elements, { activeId: 'missing' })), ['active-not-focusable']);

  const canvas = focusAudit([{ id: 'cv', tag: 'canvas', tabIndex: 0 }]);
  assert.equal(canvas.ok, false);
  assert.deepEqual(codes(canvas), ['canvas-focusable', 'canvas-exposed']);
  assert.deepEqual(canvas.tabOrder, ['cv']);

  const hiddenCanvas = focusAudit([
    { id: 'cv', tag: 'canvas', ariaHidden: true, tabIndex: 0 },
  ]);
  assert.deepEqual(codes(hiddenCanvas), ['canvas-focusable', 'aria-hidden-focusable']);

  const ariaHidden = focusAudit([{ id: 'ghost', tag: 'button', label: 'Ghost', ariaHidden: true }]);
  assert.deepEqual(ariaHidden.issues, [{ code: 'aria-hidden-focusable', id: 'ghost' }]);
  assert.deepEqual(ariaHidden.tabOrder, ['ghost']);

  const unlabeled = focusAudit([{ id: 'btn', tag: 'button' }]);
  assert.deepEqual(unlabeled.issues, [{ code: 'unlabeled-control', id: 'btn' }]);

  const duplicate = focusAudit([
    { id: 'dup', tag: 'button', label: 'One' },
    { id: 'dup', tag: 'button', label: 'Two' },
  ]);
  assert.deepEqual(duplicate.issues, [{ code: 'duplicate-id', id: 'dup' }]);
  assert.deepEqual(duplicate.tabOrder, ['dup', 'dup']);

  const quiet = focusAudit([{ id: 'stage-canvas', tag: 'canvas', ariaHidden: true, tabIndex: -1 }]);
  assert.equal(quiet.ok, true);
  const required = focusAudit(
    [{ id: 'stage-canvas', tag: 'canvas', ariaHidden: true, tabIndex: -1 }],
    { requireFocusable: true },
  );
  assert.deepEqual(required.issues, [{ code: 'no-focusable' }]);

  const crowded = Array.from({ length: 17 }, (_, index) => ({
    id: `b${index}`,
    tag: 'button',
    label: `Control ${index}`,
  }));
  const budget = focusAudit(crowded, { tier: 'low' });
  assert.equal(budget.ok, false);
  assert.equal(budget.count, 17);
  assert.equal(budget.overflow, 1);
  assert.equal(budget.quality, 'low');
  assert.deepEqual(budget.issues, [{ code: 'focus-budget-overflow' }]);

  for (const bad of [null, {}, 'x', 5]) {
    assert.throws(() => focusAudit(bad), TypeError);
  }
  assert.throws(() => focusAudit([null]), TypeError);
  assert.throws(() => focusAudit([{ tag: 'button', label: 'x' }]), TypeError);
  assert.throws(() => focusAudit([{ id: 'x', tag: '' }]), TypeError);
  assert.throws(() => focusAudit([{ id: 'x', tag: 'button', label: 'x', hidden: 'yes' }]), TypeError);
  assert.throws(() => focusAudit([{ id: 'x', tag: 'button', label: 5 }]), TypeError);
  assert.throws(() => focusAudit([{ id: 'x', tag: 'button', label: 'x', tabIndex: 1.5 }]), TypeError);
  assert.throws(() => focusAudit([], null), TypeError);
  assert.throws(() => focusAudit([], { activeId: '' }), TypeError);
  assert.throws(() => focusAudit([], { activeId: 5 }), TypeError);
  assert.throws(() => focusAudit([], { requireFocusable: 'yes' }), TypeError);
});

test('pauseAudit checks stopped frames, pause sync, canvas flags and delta clamps', () => {
  const clean = pauseAudit({
    paused: true,
    framesDelta: 0,
    pausePressed: true,
    canvas: { ariaHidden: true, tabIndex: -1 },
    lastDelta: 0.05,
  });
  assert.equal(clean.ok, true);
  assert.deepEqual(clean.issues, []);
  assert.equal(clean.stopped, true);
  assert.equal(clean.framesDelta, 0);

  for (const key of ['paused', 'hidden', 'reducedMotion', 'contextLost']) {
    const result = pauseAudit({ [key]: true, framesDelta: 1 });
    assert.equal(result.stopped, true);
    assert.deepEqual(result.issues, [{ code: 'frames-advanced-while-stopped' }]);
  }
  const running = pauseAudit({ framesDelta: 12 });
  assert.equal(running.ok, true);
  assert.equal(running.stopped, false);

  assert.deepEqual(codes(pauseAudit({ paused: true, pausePressed: false })), ['pause-control-desync']);
  assert.deepEqual(codes(pauseAudit({ paused: false, pausePressed: true })), ['pause-control-desync']);
  assert.equal(pauseAudit({ paused: false, pausePressed: false }).ok, true);

  const exposed = pauseAudit({ canvas: { ariaHidden: false, tabIndex: 0 } });
  assert.deepEqual(codes(exposed), ['canvas-exposed', 'canvas-focusable']);
  assert.equal(pauseAudit({ canvas: {} }).ok, true);
  assert.deepEqual(codes(pauseAudit({ canvas: { ariaHidden: true, tabIndex: 0 } })), ['canvas-focusable']);

  assert.deepEqual(codes(pauseAudit({ lastDelta: 0.051 })), ['delta-unclamped']);
  assert.deepEqual(codes(pauseAudit({ lastDelta: -1 })), ['delta-invalid']);
  assert.deepEqual(codes(pauseAudit({ lastDelta: Number.NaN })), ['delta-invalid']);
  assert.deepEqual(codes(pauseAudit({ lastDelta: Infinity })), ['delta-invalid']);
  assert.deepEqual(codes(pauseAudit({ lastDelta: '0.01' })), ['delta-invalid']);

  for (const bad of [null, [], 'x', 5]) {
    assert.throws(() => pauseAudit(bad), TypeError);
  }
  for (const key of ['paused', 'hidden', 'reducedMotion', 'contextLost', 'pausePressed']) {
    assert.throws(() => pauseAudit({ [key]: 'yes' }), TypeError);
  }
  for (const bad of [-1, Number.NaN, '1', null]) {
    assert.throws(() => pauseAudit({ framesDelta: bad }), TypeError);
  }
  assert.throws(() => pauseAudit({ canvas: null }), TypeError);
  assert.throws(() => pauseAudit({ canvas: { ariaHidden: 1 } }), TypeError);
  assert.throws(() => pauseAudit({ canvas: { tabIndex: 1.5 } }), TypeError);
});

test('the a11y module exports its helpers, imports no three and writes no DOM', () => {
  const source = readFileSync(new URL('../src/a11y/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.doesNotMatch(source, /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|Renderer|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /setAttribute|removeAttribute|innerHTML|textContent\s*=|appendChild|removeChild|createElement|\.style\b/);
  assert.match(source, /export const POSTER_FORMATS = Object\.freeze/);
  assert.match(source, /export function resolveA11yTier/);
  assert.match(source, /export function a11ySettings/);
  assert.match(source, /export function posterSize/);
  assert.match(source, /export function posterDescriptor/);
  assert.match(source, /export function focusAudit/);
  assert.match(source, /export function pauseAudit/);
  assert.ok(Object.isFrozen(POSTER_FORMATS));
  assert.deepEqual([...POSTER_FORMATS], ['image/webp', 'image/png', 'image/jpeg']);
  assert.equal(defaultEntry.resolveA11yTier, undefined);
  assert.equal(defaultEntry.a11ySettings, undefined);
  assert.equal(defaultEntry.posterSize, undefined);
  assert.equal(defaultEntry.posterDescriptor, undefined);
  assert.equal(defaultEntry.focusAudit, undefined);
  assert.equal(defaultEntry.pauseAudit, undefined);
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /a11y/);
});
