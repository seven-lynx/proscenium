import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  GOLDEN_CHANNELS,
  resolveGoldenTier,
  goldenSettings,
  captureFrame,
  goldenRow,
  compareGolden,
  diffReport,
} from '../src/golden/index.js';
import * as defaultEntry from '../src/index.js';

const BASE = [
  10, 20, 30, 255,
  10, 20, 30, 255,
  10, 20, 30, 255,
  10, 20, 30, 255,
];

function fnv(width, height, channels, pixels) {
  let hash = 0x811c9dc5;
  const mix = (byte) => {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  };
  mix(width & 255);
  mix((width >>> 8) & 255);
  mix(height & 255);
  mix((height >>> 8) & 255);
  mix(channels === 'rgba' ? 4 : 3);
  for (const byte of pixels) mix(byte);
  return hash.toString(16).padStart(8, '0');
}

test('resolveGoldenTier maps tiers to frame and count budgets', () => {
  assert.deepEqual(resolveGoldenTier(), {
    quality: 'high', maxWidth: 1920, maxHeight: 1080, maxPixels: 2073600, maxFrames: 24, enabled: true,
  });
  assert.deepEqual(resolveGoldenTier('medium'), {
    quality: 'medium', maxWidth: 1280, maxHeight: 720, maxPixels: 921600, maxFrames: 12, enabled: true,
  });
  assert.deepEqual(resolveGoldenTier('low'), {
    quality: 'low', maxWidth: 640, maxHeight: 360, maxPixels: 230400, maxFrames: 6, enabled: true,
  });
  assert.equal(resolveGoldenTier('static').quality, 'low');
  assert.equal(resolveGoldenTier('paused').quality, 'low');
  assert.equal(resolveGoldenTier('unavailable').quality, 'low');
  assert.equal(resolveGoldenTier('ultra').quality, 'high');
  assert.equal(resolveGoldenTier(null).quality, 'high');
  assert.equal(resolveGoldenTier({ quality: 'medium' }).quality, 'medium');
  assert.equal(resolveGoldenTier({ tier: 'low' }).quality, 'low');
});

test('goldenSettings validates and clamps the visual-regression descriptor', () => {
  assert.deepEqual(goldenSettings(), {
    tolerance: 2, maxRatio: 0, maxDiffPixels: null, includeAlpha: true, diffMask: true,
  });
  assert.deepEqual(goldenSettings({
    tolerance: 999,
    maxRatio: 2,
    maxDiffPixels: -5.5,
    includeAlpha: false,
    diffMask: false,
  }), {
    tolerance: 255, maxRatio: 1, maxDiffPixels: 0, includeAlpha: false, diffMask: false,
  });
  assert.deepEqual(goldenSettings({ tolerance: -4, maxRatio: -1, maxDiffPixels: 7.9 }), {
    tolerance: 0, maxRatio: 0, maxDiffPixels: 7, includeAlpha: true, diffMask: true,
  });
  assert.equal(goldenSettings({ maxDiffPixels: null }).maxDiffPixels, null);
  for (const bad of [null, 5, 'x', []]) {
    assert.throws(() => goldenSettings(bad), TypeError);
  }
  for (const key of ['tolerance', 'maxRatio', 'maxDiffPixels']) {
    for (const bad of ['2', NaN, Infinity, true]) {
      assert.throws(() => goldenSettings({ [key]: bad }), TypeError, `${key} rejects ${String(bad)}`);
    }
  }
  for (const key of ['includeAlpha', 'diffMask']) {
    assert.throws(() => goldenSettings({ [key]: 1 }), TypeError);
  }
});

test('captureFrame captures a golden frame with a stable hash and a pixel copy', () => {
  const frame = captureFrame(BASE, 2, 2);
  assert.equal(frame.width, 2);
  assert.equal(frame.height, 2);
  assert.equal(frame.channels, 'rgba');
  assert.equal(frame.bytes, 16);
  assert.equal(frame.pixels.length, 16);
  assert.ok(frame.pixels instanceof Uint8Array);
  assert.equal(frame.hash, fnv(2, 2, 'rgba', BASE));
  assert.match(frame.hash, /^[0-9a-f]{8}$/);
  assert.deepEqual([...frame.pixels], BASE);

  BASE[0] = 99;
  assert.equal(frame.pixels[0], 10, 'the captured frame keeps its own pixels copy');
  BASE[0] = 10;
  assert.equal(captureFrame(BASE, 2, 2).hash, frame.hash, 'the same pixels hash the same');
  const changed = [...BASE];
  changed[0] = 11;
  assert.notEqual(captureFrame(changed, 2, 2).hash, frame.hash, 'a changed pixel changes the hash');

  const rgb = captureFrame(new Uint8ClampedArray([1, 2, 3, 4, 5, 6]), 2, 1);
  assert.equal(rgb.channels, 'rgb');
  assert.equal(rgb.bytes, 6);
  assert.equal(rgb.hash, fnv(2, 1, 'rgb', [1, 2, 3, 4, 5, 6]));

  const plain = captureFrame([1, 2, 3], 1, 1, { tier: 'low' });
  assert.equal(plain.channels, 'rgb');
  assert.equal(plain.hash, fnv(1, 1, 'rgb', [1, 2, 3]));
});

test('captureFrame enforces tier budgets and input types', () => {
  assert.throws(() => captureFrame(new Array(1280 * 720 * 4).fill(0), 1280, 720, { tier: 'low' }), RangeError);
  assert.throws(() => captureFrame([1, 2, 3], 1921, 1), RangeError, 'high tier caps maxWidth at 1920');
  assert.throws(() => captureFrame([1, 2, 3], 1, 1081), RangeError, 'high tier caps maxHeight at 1080');
  assert.throws(() => captureFrame([1, 2, 3], 2, 1), RangeError, 'pixel length must fit rgb or rgba');
  for (const bad of [0, -1, 1.5, '2', null]) {
    assert.throws(() => captureFrame([1, 2, 3], bad, 1), TypeError);
    assert.throws(() => captureFrame([1, 2, 3], 1, bad), TypeError);
  }
  for (const bad of ['abc', null, 5, {}, [1, 2, 300], [1, 2, 3.5]]) {
    assert.throws(() => captureFrame(bad, 1, 1), TypeError);
  }
  for (const bad of [null, [], 'x']) {
    assert.throws(() => captureFrame([1, 2, 3], 1, 1, bad), TypeError);
  }
});

test('goldenRow and diffReport rows are the golden rows verify and measure print', () => {
  const frame = captureFrame(BASE, 2, 2);
  assert.equal(goldenRow(frame), `golden 2x2 rgba 16 B hash ${fnv(2, 2, 'rgba', BASE)}`);
  assert.equal(goldenRow({ width: 2, height: 2, pixels: BASE }), goldenRow(frame));
  assert.throws(() => goldenRow(null), TypeError);
  assert.throws(() => goldenRow({ width: 2, height: 2 }), TypeError);
  assert.throws(() => goldenRow({ width: 2, height: 2, pixels: [1, 2, 3] }), RangeError);
});

test('compareGolden passes identical frames and within-tolerance differences', () => {
  const expected = captureFrame(BASE, 2, 2);
  const identical = compareGolden(captureFrame(BASE, 2, 2), expected);
  assert.equal(identical.pass, true);
  assert.equal(identical.shapeMismatch, false);
  assert.equal(identical.width, 2);
  assert.equal(identical.height, 2);
  assert.equal(identical.channels, 'rgba');
  assert.equal(identical.expectedWidth, 2);
  assert.equal(identical.expectedHeight, 2);
  assert.equal(identical.expectedChannels, 'rgba');
  assert.equal(identical.totalPixels, 4);
  assert.equal(identical.changedPixels, 0);
  assert.equal(identical.ratio, 0);
  assert.equal(identical.maxDelta, 0);
  assert.equal(identical.meanDelta, 0);
  assert.equal(identical.bbox, null);
  assert.equal(identical.tolerance, 2);
  assert.equal(identical.maxRatio, 0);
  assert.equal(identical.maxDiffPixels, null);
  assert.equal(identical.includeAlpha, true);
  assert.ok(identical.diffMask instanceof Uint8Array);
  assert.deepEqual([...identical.diffMask], [0, 0, 0, 0]);

  const within = [...BASE];
  within[0] = 12;
  const close = compareGolden(captureFrame(within, 2, 2), expected);
  assert.equal(close.pass, true);
  assert.equal(close.changedPixels, 0);
  assert.equal(close.maxDelta, 2);
  assert.equal(close.meanDelta, 2 / 16);
  assert.equal(close.bbox, null);
});

test('compareGolden fails beyond tolerance and reports pixels, deltas, bbox and mask', () => {
  const expected = captureFrame(BASE, 2, 2);
  const one = [...BASE];
  one[0] = 13;
  const single = compareGolden(captureFrame(one, 2, 2), expected);
  assert.equal(single.pass, false);
  assert.equal(single.changedPixels, 1);
  assert.equal(single.totalPixels, 4);
  assert.equal(single.ratio, 0.25);
  assert.equal(single.maxDelta, 3);
  assert.equal(single.meanDelta, 3 / 16);
  assert.deepEqual(single.bbox, { minX: 0, minY: 0, maxX: 0, maxY: 0 });
  assert.deepEqual([...single.diffMask], [1, 0, 0, 0]);

  const two = [...BASE];
  two[0] = 14;
  two[12] = 20;
  const pair = compareGolden(captureFrame(two, 2, 2), expected);
  assert.equal(pair.changedPixels, 2);
  assert.equal(pair.ratio, 0.5);
  assert.equal(pair.maxDelta, 10);
  assert.equal(pair.meanDelta, 14 / 16);
  assert.deepEqual(pair.bbox, { minX: 0, minY: 0, maxX: 1, maxY: 1 });
  assert.deepEqual([...pair.diffMask], [1, 0, 0, 1]);

  const rgbExpected = captureFrame([1, 2, 3, 4, 5, 6], 2, 1);
  const rgbActual = captureFrame([1, 2, 3, 4, 5, 9], 2, 1);
  const rgb = compareGolden(rgbActual, rgbExpected);
  assert.equal(rgb.pass, false);
  assert.equal(rgb.channels, 'rgb');
  assert.equal(rgb.changedPixels, 1);
  assert.equal(rgb.maxDelta, 3);
  assert.equal(rgb.meanDelta, 3 / 6);
  assert.deepEqual(rgb.bbox, { minX: 1, minY: 0, maxX: 1, maxY: 0 });
});

test('compareGolden honours tolerance, ratio, pixel and alpha budgets', () => {
  const expected = captureFrame(BASE, 2, 2);
  const one = [...BASE];
  one[0] = 13;
  const actual = captureFrame(one, 2, 2);

  assert.equal(compareGolden(actual, expected, { tolerance: 3 }).pass, true);
  assert.equal(compareGolden(actual, expected, { tolerance: 2 }).pass, false);
  const deltaOne = [...BASE];
  deltaOne[0] = 11;
  assert.equal(compareGolden(captureFrame(deltaOne, 2, 2), expected, { tolerance: 0 }).pass, false);
  assert.equal(compareGolden(captureFrame(deltaOne, 2, 2), expected, { tolerance: 1 }).pass, true);

  assert.equal(compareGolden(actual, expected, { maxRatio: 0.25 }).pass, true);
  assert.equal(compareGolden(actual, expected, { maxRatio: 0.2 }).pass, false);
  assert.equal(compareGolden(actual, expected, { maxRatio: 0.25, maxDiffPixels: 1 }).pass, true);
  assert.equal(compareGolden(actual, expected, { maxRatio: 0.25, maxDiffPixels: 0 }).pass, false);
  assert.equal(compareGolden(actual, expected, { maxRatio: 1, maxDiffPixels: 0 }).pass, false);

  const alpha = [...BASE];
  alpha[7] = 200;
  const alphaFrame = captureFrame(alpha, 2, 2);
  assert.equal(compareGolden(alphaFrame, expected).pass, false);
  assert.equal(compareGolden(alphaFrame, expected).maxDelta, 55);
  const ignored = compareGolden(alphaFrame, expected, { includeAlpha: false });
  assert.equal(ignored.pass, true);
  assert.equal(ignored.changedPixels, 0);
  assert.equal(ignored.maxDelta, 0);
  assert.equal(ignored.meanDelta, 0);

  const noMask = compareGolden(actual, expected, { diffMask: false });
  assert.equal(noMask.diffMask, null);
  assert.equal(noMask.pass, false);
});

test('compareGolden reports shape mismatches as deterministic failures', () => {
  const expected = captureFrame(BASE, 2, 2);
  const smaller = captureFrame([10, 20, 30, 255], 1, 1);
  const size = compareGolden(smaller, expected);
  assert.equal(size.pass, false);
  assert.equal(size.shapeMismatch, true);
  assert.equal(size.width, 1);
  assert.equal(size.height, 1);
  assert.equal(size.expectedWidth, 2);
  assert.equal(size.expectedHeight, 2);
  assert.equal(size.totalPixels, 1);
  assert.equal(size.changedPixels, 1);
  assert.equal(size.ratio, 1);
  assert.equal(size.maxDelta, 255);
  assert.equal(size.meanDelta, 255);
  assert.equal(size.bbox, null);
  assert.equal(size.diffMask, null);

  const rgb = captureFrame([10, 20, 30, 10, 20, 30], 2, 1);
  const rgba = captureFrame([10, 20, 30, 255, 10, 20, 30, 255], 2, 1);
  const channels = compareGolden(rgb, rgba);
  assert.equal(channels.pass, false);
  assert.equal(channels.shapeMismatch, true);
  assert.equal(channels.channels, 'rgb');
  assert.equal(channels.expectedChannels, 'rgba');
});

test('diffReport returns one deterministic row, stable lines and the result', () => {
  const expected = captureFrame(BASE, 2, 2);
  const one = [...BASE];
  one[0] = 13;
  const actual = captureFrame(one, 2, 2);
  const report = diffReport(actual, expected);
  assert.equal(report.pass, false);
  assert.equal(report.row, 'golden diff 1/4 ratio 0.250000 maxDelta 3 meanDelta 0.188 bbox 0,0-0,0 fail');
  assert.deepEqual(report.lines, [
    'frame actual 2x2 rgba vs expected 2x2 rgba',
    'settings tolerance 2 maxRatio 0 maxDiffPixels none includeAlpha true',
    'changed 1/4 ratio 0.250000',
    'deltas max 3 mean 0.188',
    'bbox 0,0-0,0',
    'verdict fail',
  ]);
  assert.equal(report.text, report.lines.join('\n'));
  assert.deepEqual(diffReport(actual, expected), report, 'the report is deterministic');

  const ok = diffReport(captureFrame(BASE, 2, 2), expected);
  assert.equal(ok.pass, true);
  assert.equal(ok.row, 'golden diff 0/4 ratio 0.000000 maxDelta 0 meanDelta 0.000 bbox none pass');
  assert.equal(ok.lines[4], 'bbox none');
  assert.equal(ok.lines[5], 'verdict pass');

  const mismatch = diffReport(captureFrame([10, 20, 30, 255], 1, 1), expected);
  assert.equal(mismatch.row, 'golden diff 1/1 ratio 1.000000 maxDelta 255 meanDelta 255.000 bbox none fail');
  assert.equal(mismatch.lines[0], 'frame actual 1x1 rgba vs expected 2x2 rgba');
  assert.equal(mismatch.lines[5], 'verdict fail shape-mismatch');
  assert.deepEqual(diffReport(captureFrame([10, 20, 30, 255], 1, 1), expected), mismatch);
});

test('compareGolden and diffReport validate frames and options', () => {
  const expected = captureFrame(BASE, 2, 2);
  for (const bad of [null, 5, 'x', []]) {
    assert.throws(() => compareGolden(bad, expected), TypeError);
    assert.throws(() => compareGolden(expected, bad), TypeError);
    assert.throws(() => diffReport(bad, expected), TypeError);
  }
  assert.throws(() => compareGolden({ width: 2, height: 2 }, expected), TypeError);
  assert.throws(() => compareGolden({ width: 0, height: 2, pixels: BASE }, expected), TypeError);
  assert.throws(() => compareGolden({ width: 2, height: 2, pixels: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 300] }, expected), TypeError);
  assert.throws(() => compareGolden({ width: 2, height: 1, channels: 'cmyk', pixels: [1, 2, 3, 4, 5, 6, 7, 8] }, expected), TypeError);
  assert.throws(() => compareGolden({ width: 2, height: 1, channels: 'rgb', pixels: [1, 2, 3, 4, 5, 6, 7, 8] }, expected), RangeError);
  assert.throws(() => compareGolden(expected, expected, null), TypeError);
  assert.throws(() => compareGolden(expected, expected, []), TypeError);
  assert.throws(() => compareGolden(expected, expected, { tolerance: '2' }), TypeError);
});

test('the golden module exports its helpers, imports no three and writes no DOM', () => {
  const source = readFileSync(new URL('../src/golden/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.doesNotMatch(source, /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|Renderer|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /setAttribute|removeAttribute|innerHTML|textContent\s*=|appendChild|removeChild|createElement|\.style\b|document\.|window\./);
  assert.match(source, /export const GOLDEN_CHANNELS = Object\.freeze/);
  assert.match(source, /export function resolveGoldenTier/);
  assert.match(source, /export function goldenSettings/);
  assert.match(source, /export function captureFrame/);
  assert.match(source, /export function goldenRow/);
  assert.match(source, /export function compareGolden/);
  assert.match(source, /export function diffReport/);
  assert.deepEqual(GOLDEN_CHANNELS, ['rgb', 'rgba']);
  assert.ok(Object.isFrozen(GOLDEN_CHANNELS));
  for (const name of [
    'resolveGoldenTier', 'goldenSettings', 'captureFrame', 'goldenRow', 'compareGolden', 'diffReport',
  ]) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /golden/);
});
