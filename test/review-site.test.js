import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  LIMITS,
  ROWS,
  contrastRatio,
  canvasSkipRects,
  contrastRow,
  cropFrame,
  canvasRow,
  frameOf,
  hashDistance,
  inkMask,
  inkRow,
  inkVerdict,
  paceRow,
  pHash,
  routeStepRow,
  scrollStepRow,
  shimmerRow,
  ssim,
  stepRow,
  textLines,
} from '../tools/review-site.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const RECORD = path.join(ROOT, 'showcase', 'counterform', 'review.json');
const EVIDENCE = path.join(ROOT, '.rundown', 'evidence', 'counterform', 'review');
const DRY_RECORD = path.join(ROOT, 'showcase', 'dry-lake', 'review.json');
const INTERVAL_RECORD = path.join(ROOT, 'showcase', 'interval', 'review.harness.json');
const INTERVAL_STATES = path.join(ROOT, 'showcase', 'interval', 'review.states.json');
const CANVAS_FIXTURE = path.join(ROOT, 'test', 'fixtures', 'interval-contrast-canvas.json');
const V1_CAPTURE = path.join(ROOT, '.rundown', 'wt-v1', '.rundown', 'evidence', 'counterform', 'review', 'desktop', 'chapter-3.png');
const DRY_CRUST = path.join(ROOT, '.rundown', 'evidence', 'dry-lake', 'review', 'desktop', 'crust.png');
const NO_CAPTURE = 'the capture is git-ignored local evidence; run tools/review-site.mjs on the pinned GPU';
const NO_EVIDENCE = 'the captures are git-ignored local evidence; run tools/review-site.mjs --site counterform on the pinned GPU';

const GROUND = [8, 9, 12];
const DIM = [0x45, 0x46, 0x4c];
const PAPER = [242, 239, 230];

/** A glyph-like stroke pattern: half the columns inked, so a line box is not a solid shape. */
const stroke = (x) => x % 4 < 2;

/** The 8-bit RGBA of a PNG, decoded through the same inflate the atlas builder reads. */
function pngFrame(buffer) {
  let at = 8;
  let width = 0;
  let height = 0;
  let color = 0;
  const chunks = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString('ascii', at + 4, at + 8);
    const body = buffer.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      color = body[9];
    } else if (type === 'IDAT') {
      chunks.push(body);
    }
    at += length + 12;
  }
  const channels = color === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const data = Buffer.alloc(width * height * 4);
  const prior = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = Buffer.alloc(stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? out[x - channels] : 0;
      const up = prior[x];
      const upLeft = x >= channels ? prior[x - channels] : 0;
      const value = row[x];
      out[x] = filter === 0 ? value
        : filter === 1 ? (value + left) & 0xff
          : filter === 2 ? (value + up) & 0xff
            : filter === 3 ? (value + ((left + up) >> 1)) & 0xff
              : filter === 4 ? (value + paethByte(left, up, upLeft)) & 0xff
                : (() => { throw new Error(`pngFrame: unknown filter ${filter}`); })();
    }
    prior.set(out);
    for (let x = 0; x < width; x += 1) {
      const src = x * channels;
      const dst = (y * width + x) * 4;
      data[dst] = out[src];
      data[dst + 1] = out[src + 1];
      data[dst + 2] = out[src + 2];
      data[dst + 3] = channels === 4 ? out[src + 3] : 255;
    }
  }
  return frameOf({ width, height, data });
}

function paethByte(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** A synthetic frame: `paint(x, y)` returns the RGB triple at that pixel. */
function frame(width, height, paint) {
  const data = Buffer.alloc(width * height * 4, 0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const rgb = paint(x, y);
      const at = (y * width + x) * 4;
      data[at] = rgb[0];
      data[at + 1] = rgb[1];
      data[at + 2] = rgb[2];
      data[at + 3] = 255;
    }
  }
  return frameOf({ width, height, data });
}

test('the contrast rule reproduces the 2.12:1 label the report measured with axe blind to it', () => {
  const ratio = contrastRatio(DIM, GROUND);
  assert.equal(Number(ratio.toFixed(2)), 2.12, '0x45464c on 0x08090c is 2.12:1');
  assert.ok(ratio < LIMITS.contrastText, 'and it is under the 4.5:1 text threshold');
  assert.ok(contrastRatio([250, 250, 250], GROUND) > 19, 'the active label is 19.08:1');
});

test('ink is a pixel far from the ground, so a 1.41:1 hairline is not type', () => {
  const withRule = frame(200, 100, (x, y) => (y === 50 ? [0x2a, 0x2c, 0x2f] : GROUND));
  assert.equal(inkMask(withRule).count, 0, 'a rule at 1.41:1 is below the ink tolerance');
  const withType = frame(200, 100, (x, y) => (y >= 40 && y < 52 && x >= 20 && x < 120 ? PAPER : GROUND));
  assert.equal(inkMask(withType).count, 12 * 100, 'paper on ink is ink');
});

test('row A names edge ink, a nav band and a run that two glyphs fused into', () => {
  const clipped = frame(400, 200, (x, y) => (x >= 380 && y >= 20 && y < 30 ? PAPER : GROUND));
  const row = inkRow(clipped, { dpr: 1 });
  assert.equal(row.edgePixels, 4 * 10, 'four columns inside the 1% right band, ten rows');
  assert.equal(row.edges.right, 40);
  assert.equal(row.edges.left, 0);
  const verdict = inkVerdict(row);
  assert.equal(verdict.pass, false);
  assert.match(verdict.detail, /px of ink on the frame edge/);

  const bands = frame(400, 200, (x, y) => {
    const inColumn = x >= 10 && x < 60;
    const band = (y >= 20 && y < 28) || (y >= 60 && y < 68) || (y >= 100 && y < 130);
    return inColumn && band ? PAPER : GROUND;
  });
  const bandRow = inkRow(bands, { dpr: 1, navColumn: [10, 50] });
  assert.deepEqual(bandRow.navBands, [8, 8, 30]);
  assert.equal(bandRow.maxBand, 30);
  assert.equal(bandRow.medianBand, 8);
  assert.ok(bandRow.bandRatio > LIMITS.bandRatio);

  const fused = frame(400, 200, (x, y) => {
    if (y < 100 || y >= 112) return GROUND;
    if (x < 40 || (x >= 44 && x < 48) || (x >= 52 && x < 58) || (x >= 80 && x < 84)) return PAPER;
    return GROUND;
  });
  const fusedRow = inkRow(fused, { dpr: 1 });
  assert.equal(fusedRow.runs, 4);
  assert.equal(fusedRow.longestRun, 40);
  assert.equal(fusedRow.medianRun, 5);

  const runVerdict = inkVerdict({ inkShare: 0.05, edgePixels: 0, navBands: [], bandRatio: 0, longestRun: 40, medianRun: 4 });
  assert.equal(runVerdict.pass, false, 'a run 8x the median is two or more glyphs fused');
  assert.match(runVerdict.detail, /40 px at 10\.00x the 4 px median/);

  const glyphs = frame(400, 200, (x, y) => {
    if (y < 100 || y >= 112) return GROUND;
    return x % 10 < 5 ? PAPER : GROUND;
  });
  const glyphRow = inkRow(glyphs, { dpr: 1 });
  assert.equal(glyphRow.medianRun, 5);
  assert.equal(glyphRow.longestRun, 5);
  assert.equal(glyphRow.runs, 40);
});

test('row A samples runs at the x-height midline, so a serif foot is not a fused glyph', () => {
  // Five stems 5 px wide, four 5 px gaps: at the baseline two stems grow a serif foot 20 px
  // wide, which makes the baseline the densest row. A serif foot is legitimate ink, so the
  // run row must not sample it: the x-height midline band holds only the stems.
  const serif = frame(200, 120, (x, y) => {
    const stem = (x >= 20 && x < 25) || (x >= 35 && x < 40) || (x >= 50 && x < 55) || (x >= 65 && x < 70) || (x >= 80 && x < 85);
    const foot = y >= 78 && y < 81 && ((x >= 12 && x < 32) || (x >= 57 && x < 77));
    const body = y >= 40 && y < 81 && stem;
    return body || foot ? PAPER : GROUND;
  });
  const serifRow = inkRow(serif, { dpr: 1 });
  assert.ok(serifRow.densestRow >= 78, 'the serif feet make the baseline region the densest row');
  assert.equal(serifRow.longestRun, 5, 'the baseline row is not sampled');
  assert.equal(serifRow.medianRun, 5);
  assert.deepEqual(serifRow.sampleBand, [50, 70], 'the band is the middle half of the stem extent');
  assert.equal(inkVerdict(serifRow).pass, true, 'a 20 px foot at the baseline is not a fused glyph');

  // The same line with two glyphs fused through the x-height: the run is still caught.
  const fused = frame(200, 120, (x, y) => {
    const solid = x >= 50 && x < 110;
    const stem = (x >= 20 && x < 25) || (x >= 35 && x < 40) || (x >= 120 && x < 125) || (x >= 135 && x < 140);
    return y >= 40 && y < 81 && (solid || stem) ? PAPER : GROUND;
  });
  const fusedRow = inkRow(fused, { dpr: 1 });
  assert.equal(fusedRow.longestRun, 60);
  assert.equal(fusedRow.medianRun, 5);
  const fusedVerdict = inkVerdict(fusedRow);
  assert.equal(fusedVerdict.pass, false, 'a 60 px run through the x-height is fused glyphs');
  assert.match(fusedVerdict.detail, /run 60 px at 12\.00x the 5 px median/);
});

test('a crossbar wide on a few scanlines is one stroke, not a fused pair', () => {
  // Six 4 px stems carry a 15 px cap bar each, the bars staggered so that eight of the
  // eleven sampled scanlines hold a 15 px run. A horizontal arm is wide on only the three
  // scanlines of its own thickness; two fused glyphs stay wide through the x-height. The
  // line is the shape that made Interval's cap F read 15 px at 3.75x the 4 px median.
  const stems = [20, 40, 60, 80, 100, 120];
  const bars = [
    [0, 15, 18], [1, 16, 19], [2, 17, 20], [3, 18, 21], [4, 19, 22], [5, 20, 23],
  ];
  const line = frame(200, 60, (x, y) => {
    const stem = stems.some((s) => x >= s && x < s + 4);
    const body = y >= 10 && y < 31 && stem;
    const foot = y >= 29 && y < 31 && stems.some((s) => x >= s - 2 && x < s + 6);
    const bar = bars.some(([index, y0, y1]) => y >= y0 && y < y1 && x >= stems[index] && x < stems[index] + 15);
    return body || foot || bar ? PAPER : GROUND;
  });
  const row = inkRow(line, { dpr: 1 });
  assert.equal(row.medianRun, 4);
  const verdict = inkVerdict(row);
  assert.equal(verdict.pass, true, `one 15 px arm is not two glyphs: ${verdict.detail}`);
});

test('the Counterform v1 overlapped-A capture still fails row A', { skip: !existsSync(V1_CAPTURE) && NO_CAPTURE }, () => {
  // The v1 chapter-3 plate is a row of A glyphs drawn into one another. Its merged crossbar
  // is wide across dozens of consecutive scanlines, so it is a fused pair and row A must keep
  // naming it, not pass it as a single stroke.
  const row = inkRow(pngFrame(readFileSync(V1_CAPTURE)), { dpr: 1.75 });
  assert.ok(row.medianRun > 0, 'the v1 plate has type');
  assert.ok(row.longestRun > LIMITS.runRatio * row.medianRun, `run ${row.longestRun} px against a ${row.medianRun} px median is not a stroke`);
  const verdict = inkVerdict(row);
  assert.equal(verdict.pass, false);
  assert.match(verdict.detail, /run \d+ px at [\d.]+x the [\d.]+ px median/);
});

test('Dry Lake v2 no longer carries the 3.67x capital C run', { skip: !existsSync(DRY_CRUST) && NO_CAPTURE }, () => {
  // The v1 Crust heading named an 11 px run at 3.67x the 3 px median on the densest row. The
  // v2 rebuild replaced the type; this capture is the check that the run is gone rather than
  // hidden by the new sampling.
  const row = inkRow(pngFrame(readFileSync(DRY_CRUST)), { dpr: 1.75 });
  const ratio = row.medianRun > 0 ? row.longestRun / row.medianRun : 0;
  assert.ok(ratio <= LIMITS.runRatio, `the Crust capture reads run ${row.longestRun} px at ${ratio.toFixed(2)}x the ${row.medianRun} px median`);
});

test('row B measures the line box against its own backdrop, not the page ground', () => {
  const dim = frame(400, 200, (x, y) => (y >= 40 && y < 52 && x >= 20 && x < 220 && stroke(x) ? DIM : GROUND));
  const lines = textLines(dim).lines;
  assert.equal(lines.length, 1, 'one line box');
  assert.equal(lines[0].h, 12);
  const row = contrastRow(dim, { dpr: 1, lines });
  assert.equal(row.failing, 1);
  assert.equal(row.min, 2.12);
  assert.equal(row.pass, false);
  assert.match(row.detail, /2\.12:1/);

  const bright = frame(400, 200, (x, y) => (y >= 40 && y < 52 && x >= 20 && x < 220 && stroke(x) ? [250, 250, 250] : GROUND));
  const litLines = textLines(bright).lines;
  assert.equal(contrastRow(bright, { dpr: 1, lines: litLines }).pass, true, '19:1 passes');
});

test('row D counts only the pixels that move inside a line box', () => {
  const before = frame(400, 200, (x, y) => (y >= 40 && y < 52 && x >= 20 && x < 220 && stroke(x) ? PAPER : GROUND));
  const same = frame(400, 200, (x, y) => (y >= 40 && y < 52 && x >= 20 && x < 220 && stroke(x) ? PAPER : GROUND));
  const lines = textLines(before).lines;
  assert.deepEqual(shimmerRow(before, same, lines).pass, true);
  assert.equal(shimmerRow(before, same, lines).changed, 0);
  const moved = frame(400, 200, (x, y) => (y >= 41 && y < 53 && x >= 20 && x < 220 && stroke(x) ? PAPER : GROUND));
  const changed = shimmerRow(before, moved, lines);
  assert.equal(changed.pass, false);
  assert.ok(changed.changed > 0);
});

test('row E separates a still frame from a changed one', () => {
  const a = frame(320, 180, (x, y) => (x < 40 && y < 30 ? PAPER : GROUND));
  const b = frame(320, 180, (x, y) => (x < 40 && y < 30 ? PAPER : GROUND));
  assert.equal(hashDistance(pHash(a), pHash(b)), 0);
  assert.equal(ssim(a, b), 1);
  const c = frame(320, 180, (x, y) => ((x + y) % 2 === 0 ? PAPER : GROUND));
  assert.ok(hashDistance(pHash(a), pHash(c)) > LIMITS.pHashDistance);
  assert.ok(ssim(a, c) < LIMITS.ssimMin);
  assert.equal(hashDistance('', ''), 1, 'a missing hash never passes');
});

test('row C reports the transition distribution and refuses a stall', () => {
  const smooth = paceRow(Array.from({ length: 54 }, () => 16.7), []);
  assert.equal(smooth.over33, 0);
  assert.equal(smooth.pass, true);
  const stalled = paceRow([...Array.from({ length: 53 }, () => 16.7), 41], []);
  assert.equal(stalled.over33, 1);
  assert.equal(stalled.pass, false);
  const blocked = paceRow(Array.from({ length: 54 }, () => 16.7), [
    { duration: 90, blockingDuration: 60 },
    { duration: 70, blockingDuration: 60 },
  ]);
  assert.equal(blocked.loaf, 2);
  assert.equal(blocked.loafOver50, 2);
  assert.equal(blocked.pass, false, 'a 120 ms of blocking is a long frame the row must name');
});

test('row F holds one gesture to one chapter', () => {
  const good = { burst: 0, notch: 1, flick: 1, reverse: 1, repeat: 2, ceiling: 3 };
  assert.equal(stepRow(good).pass, true);
  const bursty = { ...good, burst: 4 };
  assert.equal(stepRow(bursty).pass, false);
  assert.match(stepRow(bursty).detail, /burst of four 8 px events stepped 4/);
  assert.equal(stepRow({ ...good, notch: 2 }).pass, false);
  assert.equal(stepRow({ ...good, repeat: 6 }).pass, false);
});

test('row F reads a native document as scroll positions, not chapters on a wheel', () => {
  const scrolled = { burst: 0, notch: 0, flick: 1, reverse: 0, ceiling: 1 };
  assert.equal(scrollStepRow(scrolled).pass, true);
  assert.equal(scrollStepRow({ ...scrolled, burst: 1 }).pass, false);
  assert.equal(scrollStepRow({ ...scrolled, notch: 1 }).pass, false);
  assert.equal(scrollStepRow({ ...scrolled, reverse: 1 }).pass, false);
  assert.equal(scrollStepRow({ ...scrolled, flick: 2 }).pass, false);
});

test('row F reads a routed site as one link click per route, and Back undoes it', () => {
  const routed = { burst: 0, notch: 0, flick: 0, click: 1, back: 1, repeat: 3, ceiling: 4 };
  assert.equal(routeStepRow(routed).pass, true);
  assert.equal(routeStepRow({ ...routed, click: 0 }).pass, false, 'a click on a disabled link is not a step');
  assert.equal(routeStepRow({ ...routed, back: 0 }).pass, false);
  assert.equal(routeStepRow({ ...routed, notch: 1 }).pass, false);
});

test('a hybrid site judges its type column, cropped from the capture, not the whole viewport', () => {
  const full = frame(400, 200, (x, y) => (x >= 40 && x < 240 && y >= 20 && y < 40 ? PAPER : GROUND));
  const cropped = cropFrame(full, [40, 10, 200, 40], 1);
  assert.equal(cropped.width, 200);
  assert.equal(cropped.height, 40);
  assert.equal(inkRow(cropped, { dpr: 1, edgeSides: 'none' }).inkPixels, 200 * 20, 'the paper block inside the crop, not the sheet outside it');
  assert.equal(inkRow(full, { dpr: 1, edgeSides: 'none' }).edgePixels, 0, 'no edge row means no edge ink');
  const atEdge = frame(100, 50, (x, y) => (x >= 99 && y >= 10 && y < 20 ? PAPER : GROUND));
  assert.equal(inkRow(atEdge, { dpr: 1, edgeSides: 'sides' }).edges.right, 10);
  assert.equal(inkRow(atEdge, { dpr: 1, edgeSides: 'none' }).edgePixels, 0);
});

test('row B skips a canvas that carries no text, and still fails DOM text outside it', () => {
  // The 2026-12-26 Interval review: the worst line on the desktop log capture was a 10x6 px
  // segment of the field plot's trace at 2.37:1, and every failing box sat inside the rect of a
  // canvas the page marks aria-hidden. The plot is not type; the deck paragraph beside it is.
  const plan = JSON.parse(readFileSync(CANVAS_FIXTURE, 'utf8'));
  const [width, height] = plan.size;
  const [cx, cy, cw, ch] = plan.canvas.rect;
  const [tx, ty, tw, th] = plan.canvas.traceRect;
  const [ox, oy, ow, oh] = plan.outside.rect;
  const fixtureFrame = frame(width, height, (x, y) => {
    if (x >= cx && x < cx + cw && y >= cy && y < cy + ch) {
      const column = x - tx;
      return column >= 0 && column < tw && y === ty + Math.floor((column / tw) * th)
        ? plan.canvas.trace
        : plan.canvas.backdrop;
    }
    return y >= oy && y < oy + oh && x >= ox && x < ox + ow && stroke(x) ? plan.outside.ink : plan.ground;
  });
  const found = textLines(fixtureFrame).lines;
  assert.equal(found.length, plan.expect.textLines, 'the plot trace and the outside line are two boxes');

  const unsorted = contrastRow(fixtureFrame, { dpr: plan.dpr, lines: found });
  assert.equal(unsorted.failing, 2, 'without scoping the plot trace is judged as a line of type');
  assert.equal(unsorted.min, plan.expect.outsideRatio);

  const rects = canvasSkipRects([[...plan.canvas.rect, plan.canvas.text]], null, plan.dpr);
  assert.deepEqual(rects, [plan.canvas.rect], 'a textless canvas is a rect in the frame, in its own pixels');
  const row = contrastRow(fixtureFrame, { dpr: plan.dpr, lines: found, canvasRects: rects });
  assert.equal(row.skipped, plan.expect.skipped, 'the plot trace is not a line of type');
  assert.equal(row.lines, 1);
  assert.equal(row.failing, 1, 'a canvas rect is not an exemption for the type beside it');
  assert.equal(row.min, plan.expect.outsideRatio, 'the outside line still reads 2.12:1');
  assert.equal(row.pass, false, 'and it still fails the unchanged 4.5:1 threshold');
  assert.match(row.detail, /2\.12:1/);

  const bearing = canvasSkipRects([[...plan.canvas.rect, true]], null, plan.dpr);
  assert.deepEqual(bearing, [], 'a canvas that carries text is not skipped');
  const textCanvas = contrastRow(fixtureFrame, { dpr: plan.dpr, lines: found, canvasRects: bearing });
  assert.equal(textCanvas.failing, 2, 'a canvas that carries text still counts');
});

test('a canvas rect is translated from page pixels into the crop the row judged', () => {
  const boxes = [[700, 300, 400, 200, 0], [10, 20, 30, 40, 1]];
  assert.deepEqual(canvasSkipRects(boxes, [64, 64, 424, 748], 1.75), [
    [(700 - 64) * 1.75, (300 - 64) * 1.75, 700, 350],
  ], 'the plate crop moves the origin and the dpr scales the rect');
  assert.deepEqual(canvasSkipRects(boxes, null, 1), [[700, 300, 400, 200]], 'no crop is the viewport, and a zero rect is nothing');
  assert.deepEqual(canvasSkipRects([[0, 0, 0, 40, 0], [0, 0, 40, 0, 0]], null, 1), [], 'an unpainted canvas has no rect');
});

test('a canvas that covers the whole type crop is a backdrop, not a plot', () => {
  const region = [96, 0, 608, 900];
  assert.deepEqual(canvasSkipRects([[0, 0, 1440, 900, 0]], region, 1.75), [],
    'the stage canvas behind the sheet must not swallow every line of the page');
  assert.deepEqual(canvasSkipRects([[700, 300, 300, 200, 0]], region, 1.75), [[(700 - 96) * 1.75, 300 * 1.75, 300 * 1.75, 200 * 1.75]],
    'a plot that only partly overlaps the crop is still a rect, and the row decides by the line box');
  assert.deepEqual(canvasSkipRects([[120, 200, 300, 200, 0]], region, 1.75), [[24 * 1.75, 200 * 1.75, 300 * 1.75, 200 * 1.75]],
    'a plot inside the type crop is still skipped');
});

test('contrast on paper measures the dark glyph, not its bright anti-aliased halo', () => {
  // A document draws dark type on a light sheet. The row must pick the pixel farthest from the
  // ground in either direction; picking the brightest ink pixel would compare the halo with the
  // sheet and report 1.57:1 for text that is actually 10:1.
  const paper = frame(240, 120, (x, y) => {
    const stroke = x % 4 < 2;
    return y >= 40 && y < 52 && x >= 20 && x < 200 && stroke ? GROUND : PAPER;
  });
  const row = contrastRow(paper, { dpr: 1, lines: [{ x: 20, y: 40, w: 180, h: 12, ink: 180 * 6, fill: 0.5 }] });
  assert.equal(row.lines, 1);
  assert.ok(row.min > 10, `dark on paper is ${row.min}:1`);
  assert.equal(row.pass, true);
});

test('a record names the two hybrid sites and every row it judged', { skip: !existsSync(DRY_RECORD) && 'no dry-lake record yet; run tools/review-site.mjs --site dry-lake on the pinned GPU' }, () => {
  for (const file of [DRY_RECORD, INTERVAL_RECORD]) {
    if (!existsSync(file)) continue;
    const record = JSON.parse(readFileSync(file, 'utf8'));
    assert.ok(['dry-lake', 'interval'].includes(record.site));
    assert.equal(/swiftshader|llvmpipe|warp/i.test(record.environment.renderer), false);
    for (const [id, row] of Object.entries(record.rows)) {
      assert.ok(Object.values(ROWS).includes(id), `${record.site}: unknown row ${id}`);
      assert.equal(typeof row.pass, 'boolean', `${record.site}: row ${id} states its verdict`);
    }
    // A partial run writes a partial record; five states is one viewport. Ten is both, and a full
    // run must carry the two pixel rows research 18 called the smallest proof.
    const states = Object.keys(record.states).length;
    assert.ok(states >= 5, `${record.site}: at least one viewport of states`);
  }
});

test('row G counts only canvas pixels that reach 3:1 against the surface beneath them', () => {
  const width = 200;
  const height = 100;
  const base = frame(width, height, () => GROUND);
  const inked = frame(width, height, (x, y) => (x < 100 && y < 100 ? PAPER : GROUND));
  const row = canvasRow(inked, base, [[0, 0, 100, 100]], { dpr: 1 });
  assert.equal(row.visible, 100 * 100);
  assert.equal(row.boxShare, 1);
  assert.equal(row.share, 0.5);
  assert.equal(row.pass, true);

  const faint = frame(width, height, (x, y) => (x < 100 ? [9, 10, 13] : GROUND));
  const invisible = canvasRow(faint, base, [[0, 0, 100, 100]], { dpr: 1 });
  assert.equal(invisible.visible, 0, 'a same-value texture is not a visible canvas');
  assert.equal(invisible.share, 0);
  assert.equal(invisible.pass, false);
  assert.match(invisible.detail, /under the 1\.5% floor/);

  assert.equal(canvasRow(inked, base, [], { dpr: 1 }).pass, false, 'no canvas is not a pass');
});

test('a routed station capture waits the page\'s first-arrival tune', { skip: !existsSync(INTERVAL_STATES) && 'no interval states file' }, () => {
  const plan = JSON.parse(readFileSync(INTERVAL_STATES, 'utf8'));
  for (const state of plan.states) {
    if (!state.actions || state.actions.length === 0) continue;
    assert.ok(Number(state.settle) >= 2400, `${state.id}/${state.viewport}: settle ${state.settle} ms is shorter than the 2356 ms moment`);
    assert.equal(state.settleWhen, undefined, 'a class check evaluated before the moment opens does not wait for it');
  }
});

test('Interval\'s record judges the type column and not the field plot', { skip: !existsSync(INTERVAL_RECORD) && 'no interval record yet; run tools/review-site.mjs --site interval on the pinned GPU' }, () => {
  const record = JSON.parse(readFileSync(INTERVAL_RECORD, 'utf8'));
  const row = record.rows[ROWS.B];
  assert.ok(row, 'the record carries row B');
  assert.equal(row.target, `>= ${LIMITS.contrastText}:1 text, >= ${LIMITS.contrastLarge}:1 large`);
  assert.equal(row.pass, true, row.detail);
  assert.match(row.measured, /line\(s\) on a textless canvas skipped/, 'the record names what it did not judge');
  const measured = Object.values(record.states).map((state) => state.rows?.[ROWS.B]);
  for (const [index, state] of Object.entries(record.states)) {
    const entry = state.rows?.[ROWS.B];
    assert.ok(entry, `${index}: row B is on every captured state`);
    assert.equal(entry.pass, true, `${index}: ${entry.detail}`);
  }
  const ratios = measured.map((entry) => entry.min);
  assert.ok(ratios.every((value) => value >= LIMITS.contrastText), `every state meets the 4.5:1 text threshold: ${ratios.join(', ')}`);
});

test('Interval\'s record keeps row A green on all ten states at both viewports', { skip: !existsSync(INTERVAL_RECORD) && 'no interval record yet; run tools/review-site.mjs --site interval --rows A,B on the pinned GPU' }, () => {
  const record = JSON.parse(readFileSync(INTERVAL_RECORD, 'utf8'));
  const row = record.rows[ROWS.A];
  assert.ok(row, 'the record carries row A');
  assert.equal(row.target, '1.5-14% ink, 0 edge, 1.35x band, 3x run', 'the 3x run and the edge targets are unchanged');
  assert.equal(row.pass, true, row.detail);
  assert.match(record.environment.renderer, /NVIDIA GeForce RTX 3060 Ti/, 'every number names the real GPU');
  const states = Object.entries(record.states).filter(([, state]) => state.rows?.[ROWS.A]);
  assert.equal(states.length, 10, 'five states at each of the two viewports');
  for (const [key, state] of states) {
    const entry = state.rows[ROWS.A];
    assert.equal(entry.pass, true, `${key}: ${entry.detail}`);
    assert.equal(entry.edgePixels, 0, `${key}: no ink on the frame edge`);
    assert.ok(entry.longestRun <= LIMITS.runRatio * entry.medianRun, `${key}: run ${entry.longestRun} px at ${(entry.longestRun / entry.medianRun).toFixed(2)}x the ${entry.medianRun} px median`);
  }
});

test('a usage error exits 2 and names the flag', () => {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'review-site.mjs'), '--site', 'nope'], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /no site directory/);
});

test('the review record names its renderer and every row it judged', { skip: !existsSync(RECORD) && 'no review record yet; run tools/review-site.mjs --site counterform on the pinned GPU' }, () => {  const record = JSON.parse(readFileSync(RECORD, 'utf8'));
  assert.equal(record.site, 'counterform');
  assert.equal(record.environment.kind, 'pinned-gpu');
  assert.ok(record.environment.renderer.length > 10);
  assert.equal(/swiftshader|llvmpipe|warp/i.test(record.environment.renderer), false);
  assert.deepEqual(record.environment.viewports, ['desktop', 'phone']);
  // Every row the record names must be a known row with a verdict. A partial run writes a partial
  // record, and that is honest: `rows A` is a claim about one row and not a way to erase the rest.
  // The two rows research 18 called the smallest proof are always required.
  for (const [id, row] of Object.entries(record.rows)) {
    assert.ok(Object.values(ROWS).includes(id), `unknown row in the record: ${id}`);
    assert.equal(typeof row.pass, 'boolean', `row ${id} states its verdict`);
  }
  for (const id of [ROWS.A, ROWS.B]) {
    assert.ok(record.rows[id], `row ${id} is in the record`);
  }
  assert.ok(Object.keys(record.states).length >= 10, 'every chapter at both viewports');
});

test('every capture named by the record exists at the size it states', { skip: (!existsSync(RECORD) || !existsSync(EVIDENCE)) && NO_EVIDENCE }, () => {
  const record = JSON.parse(readFileSync(RECORD, 'utf8'));
  for (const file of record.files) {
    const full = path.join(ROOT, file.split('/').join(path.sep));
    assert.ok(existsSync(full), file);
    const bytes = readFileSync(full);
    assert.equal(bytes.toString('ascii', 1, 4), 'PNG', `${file} is a PNG`);
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    assert.ok(width === Math.round(1440 * 1.75) || width === Math.round(390 * 1.75), `${file} is ${width}x${height}`);
    assert.ok(height === Math.round(900 * 1.75) || height === Math.round(844 * 1.75), `${file} is ${width}x${height}`);
  }
});

test('row H is a named row, and Counterform names the glyph accessor it reads', () => {
  assert.equal(ROWS.H, 'glyph-overlap');
  const plan = JSON.parse(readFileSync(path.join(ROOT, 'showcase', 'counterform', 'review.states.json'), 'utf8'));
  assert.match(plan.glyphs, /__CF__\.glyphs/, 'the state plan names the glyphs accessor');
  const main = readFileSync(path.join(ROOT, 'showcase', 'counterform', 'main.js'), 'utf8');
  assert.match(main, /hooks\.glyphs\s*=/, 'the page exposes the composition it drew');
  if (existsSync(RECORD)) {
    const record = JSON.parse(readFileSync(RECORD, 'utf8'));
    const row = record.rows[ROWS.H];
    if (row) {
      assert.equal(typeof row.pass, 'boolean');
      assert.equal(row.pass, true, row.detail);
      const states = Object.entries(record.states).filter(([, state]) => state.rows?.[ROWS.H]);
      assert.equal(states.length, Object.keys(record.states).length, 'row H is on every captured state');
      for (const [key, state] of states) {
        assert.equal(state.rows[ROWS.H].pass, true, `${key}: ${state.rows[ROWS.H].detail}`);
        assert.ok(state.rows[ROWS.H].compared >= 10, `${key}: ${state.rows[ROWS.H].compared} cells compared`);
      }
      // Row H adds to the record; it does not replace the rows the last full run proved.
      for (const id of [ROWS.A, ROWS.B, ROWS.G]) assert.ok(record.rows[id], `${id} is still beside row H`);
    }
  }
});
