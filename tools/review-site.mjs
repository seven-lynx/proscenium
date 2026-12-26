#!/usr/bin/env node
// The visual review harness: one PNG per chapter or route state at two viewports, and the
// computable rows of docs/site-parity.md measured from those pixels. Specification:
// reports\2026-12-25-proscenium-research-18-judging-visual-quality.md section 6.
//
//   node tools\review-site.mjs --site counterform [--rows A,B,C,D,E,F,G] [--update]
//                              [--viewports desktop,phone] [--record-only] [--states FILE]
//
// Rows, all computed from the captured frame, never from the DOM:
//   A ink-structure        ink share, ink on the frame edge, bands in the nav column, run widths
//                          sampled across the x-height midline band of the densest line, and what
//                          the chrome band does across states.
//   B contrast-on-surface  brightest text pixel against the median backdrop inside the same line
//                          box, WCAG relative luminance. Sees GL-drawn text, which axe cannot.
//   C frame-pacing         rAF deltas sampled DURING a chapter change, plus Long Animation Frames.
//   D shimmer-at-rest      pixels that change inside a text box between two captures 250 ms apart.
//   E visual-regression    pHash and SSIM against a stored baseline; --update writes it.
//   F gesture-step         a wheel burst, a notch, the recorded flick and a reversal.
//
// Exit 0 every selected row within its threshold; 1 the first unmet row is named; 2 usage or
// configuration; 3 the renderer is software or there is no GPU context, and no measurement is
// written; 4 a baseline is missing and --update was not given.
//
// The pixels reach this file without an image library: the page decodes its own PNG through
// createImageBitmap, reads it back from an OffscreenCanvas and posts the raw RGBA to the local
// server, so the metric code below is ordinary Node and every row can be tested without a GPU.

import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launch } from './lib/browser.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|warp/i;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** Row letter to the parity row id `tools/verify-site.mjs` also knows. */
export const ROWS = Object.freeze({
  A: 'ink-structure',
  B: 'contrast-on-surface',
  C: 'frame-pacing',
  D: 'shimmer-at-rest',
  E: 'visual-regression',
  F: 'gesture-step',
  G: 'canvas-visibility',
  H: 'glyph-overlap',
});

export const VIEWPORTS = Object.freeze({
  desktop: { width: 1440, height: 900, dpr: 1.75, mobile: false },
  phone: { width: 390, height: 844, dpr: 1.75, mobile: true },
});

// What each site calls a step, and how it is driven. Counterform steps a chapter on a wheel;
// Dry Lake is a native document where a chapter is a scroll position; Interval steps a route on
// a link. The row letters are the same; only the accessor and the gesture change.
const DRIVERS = Object.freeze({
  counterform: {
    ready: 'Boolean(window.__CF__ && (window.__CF__.fallback || window.__CF__.firstFrameMs > 0))',
    step: 'window.__CF__ && window.__CF__.state ? window.__CF__.state().chapter : -1',
    reset: 'window.__CF__.home(); window.__CF__.settle()',
    gesture: 'chapters',
    glyphs: 'window.__CF__ && window.__CF__.glyphs ? window.__CF__.glyphs() : null',
  },
  'dry-lake': {
    ready: 'Boolean(window.__DL__ && window.__DL__.ready && window.__DL__.firstFrameMs > 0)',
    step: 'window.__DL__ ? window.__DL__.state().chapter : -1',
    reset: 'window.__DL__.setChapter(0); window.__DL__.settle()',
    gesture: 'native',
  },
  interval: {
    ready: 'Boolean(window.__IV__ && window.__IV__.ready && window.__IV__.firstFrameMs > 0)',
    step: 'window.__IV__ ? window.__IV__.route : ""',
    reset: "window.__IV__.navigate('log')",
    gesture: 'routes',
  },
});

const ROUTE_ORDER = Object.freeze(['log', 'one', 'two', 'three', 'four']);

/** A route name as its index in the strip, so a step is a number on every site. */
function routeIndex(route) {
  return ROUTE_ORDER.indexOf(String(route));
}

// Thresholds. Every one research 18 proposed is marked [proposal] there and here; the contrast
// thresholds are WCAG 1.4.3 and the ink-share band is the report's 1.5 to 14 percent.
export const LIMITS = Object.freeze({
  inkShareMin: 0.015,
  inkShareMax: 0.14,
  edgePixels: 0,
  bandRatio: 1.35,
  runRatio: 3.0,
  // Row H. Two glyph cells that share at least this share of the smaller cell are two glyphs in
  // one place. A ligature or a kern shares an edge, which is zero area; the v1 chapter-3 wall and
  // join share 90.96 percent, and v3's tightest kern shares 0.04 percent, so the line is far from
  // both sides of the evidence.
  glyphOverlapRatio: 0.08,
  contrastText: 4.5,
  contrastLarge: 3.0,
  largeTextPx: 24,
  paceOver33: 0,
  paceBlockingMs: 100,
  shimmerPixels: 0,
  // Row G. Research 18 section 4 check 5 calls a screen with under 1.5 percent ink "mostly
  // empty"; check 3 sets 3:1 as the floor at which a mark is legible on its surface. A canvas
  // pixel below 3:1 is not an image on a same-value sheet, so the area floor is the report's own
  // 1.5 percent and the visibility floor is its own 3:1, not a number taken from this build.
  canvasShareMin: 0.015,
  canvasContrast: 3.0,
  pHashDistance: 0.06,
  ssimMin: 0.99,
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ascii = (text) => String(text).replace(/[^\x00-\x7f]/g, '');
const round = (value, places = 3) => Number(Number(value).toFixed(places));

// ---------------------------------------------------------------- pixel metrics

function srgbChannel(byte) {
  const value = byte / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of an RGB triple, 0 to 1. */
export function relativeLuminance([r, g, b]) {
  return 0.2126 * srgbChannel(r) + 0.7152 * srgbChannel(g) + 0.0722 * srgbChannel(b);
}

/** WCAG contrast ratio between two RGB triples. */
export function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const light = Math.max(la, lb);
  const dark = Math.min(la, lb);
  return (light + 0.05) / (dark + 0.05);
}

/** A frame of RGBA bytes with a cached perceptual luminance channel, 0 to 1. */
export function frameOf({ width, height, data }) {
  const lum = new Float32Array(width * height);
  for (let index = 0, at = 0; index < lum.length; index += 1, at += 4) {
    lum[index] = (0.2126 * data[at] + 0.7152 * data[at + 1] + 0.0722 * data[at + 2]) / 255;
  }
  return { width, height, data, lum };
}

/** The frame's ground: the most common luminance bucket, in perceptual units. */
export function groundOf(frame) {
  const buckets = new Uint32Array(64);
  for (let index = 0; index < frame.lum.length; index += 1) {
    buckets[Math.min(63, Math.floor(frame.lum[index] * 64))] += 1;
  }
  let best = 0;
  for (let index = 1; index < buckets.length; index += 1) {
    if (buckets[index] > buckets[best]) best = index;
  }
  return (best + 0.5) / 64;
}

/** Ink is a pixel far enough from the ground to be drawn; a 1.41:1 hairline is not ink. */
export function inkMask(frame, ground = groundOf(frame), tolerance = 0.18) {
  const mask = new Uint8Array(frame.lum.length);
  let count = 0;
  for (let index = 0; index < mask.length; index += 1) {
    if (Math.abs(frame.lum[index] - ground) > tolerance) {
      mask[index] = 1;
      count += 1;
    }
  }
  return { mask, count, ground };
}

/** Contiguous runs of a per-axis count, as `{ start, length, count }`. */
export function runsOf(counts, minimum = 1) {
  const runs = [];
  let start = -1;
  for (let index = 0; index <= counts.length; index += 1) {
    const inside = index < counts.length && counts[index] >= minimum;
    if (inside && start < 0) start = index;
    if (!inside && start >= 0) {
      let sum = 0;
      for (let at = start; at < index; at += 1) sum += counts[at];
      runs.push({ start, length: index - start, count: sum });
      start = -1;
    }
  }
  return runs;
}

export function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

/**
 * Row A's run sample. The densest row is the baseline of serif type, where the feet widen every
 * stem, so a run read there is a serif and not a fused glyph. The sample is the middle half of
 * the vertical extent of the tallest stem at that row, the x-height midline band: the top
 * quarter carries the cap-height and ascender joins, the bottom quarter the baseline feet, and
 * neither is measured. Runs are read across the densest line's own span, so a parallel column of
 * smaller text cannot set the median for a display line.
 */
export function runBandOf(mask, width, height, densest) {
  const runs = runsOf(Array.from({ length: width }, (_, x) => (mask[densest * width + x] ? 1 : 0)));
  if (runs.length === 0) return { longestRun: 0, medianRun: 0, runs: 0, sampleBand: [densest, densest], span: [0, width - 1] };
  let tallest = runs[0];
  for (const run of runs) if (run.length > tallest.length) tallest = run;
  let top = densest;
  let bottom = densest;
  for (let x = tallest.start; x < tallest.start + tallest.length; x += 1) {
    let above = densest;
    let below = densest;
    while (above > 0 && mask[(above - 1) * width + x]) above -= 1;
    while (below < height - 1 && mask[(below + 1) * width + x]) below += 1;
    top = Math.min(top, above);
    bottom = Math.max(bottom, below);
  }
  const lineHeight = bottom - top + 1;
  const index = runs.indexOf(tallest);
  let first = index;
  let last = index;
  while (first > 0 && runs[first].start - (runs[first - 1].start + runs[first - 1].length) <= 2.5 * lineHeight) first -= 1;
  while (last < runs.length - 1 && runs[last + 1].start - (runs[last].start + runs[last].length) <= 2.5 * lineHeight) last += 1;
  const span = [runs[first].start, runs[last].start + runs[last].length - 1];
  const band = [
    Math.round(top + (bottom - top) * 0.25),
    Math.round(bottom - (bottom - top) * 0.25),
  ];
  const rows = [];
  const medians = [];
  let sampleRuns = null;
  let centre = Math.round((band[0] + band[1]) / 2);
  for (let y = band[0]; y <= band[1]; y += 1) {
    const row = runsOf(Array.from({ length: span[1] - span[0] + 1 }, (_, x) => (mask[y * width + span[0] + x] ? 1 : 0)))
      .map((run) => ({ start: run.start + span[0], length: run.length }));
    rows.push(row);
    if (row.length === 0) continue;
    const widths = row.map((run) => run.length);
    medians.push(median(widths));
    if (y === centre) sampleRuns = widths.length;
  }
  if (medians.length === 0) return { longestRun: 0, medianRun: 0, runs: 0, sampleBand: band, span };
  const med = median(medians);
  // A run is only a fused pair when it stays wide on several consecutive scanlines. A cap
  // arm or a crossbar is a horizontal stroke a few scanlines thick: the Archivo cap bars in
  // the Interval plates measure 3 to 6 px, while two glyphs drawn into one place stay wide
  // through the x-height. So the row reads the widest run that persists for at least eight
  // scanlines (a fifth of a taller band), not the median of each row's widest run, and a bar
  // that spans a few rows cannot set the number on its own.
  const bandHeight = band[1] - band[0] + 1;
  const minRows = Math.min(bandHeight, Math.max(8, Math.ceil(bandHeight * 0.2)));
  const lengths = [...new Set(rows.flat().map((run) => run.length))].sort((a, b) => b - a);
  let longestRun = 0;
  for (const length of lengths) {
    let found = false;
    for (const row of rows) {
      for (const run of row) {
        if (run.length !== length) continue;
        let best = 0;
        let streak = 0;
        for (const other of rows) {
          const overlapped = other.some((entry) => entry.length >= 0.8 * length
            && Math.min(run.start + length, entry.start + entry.length) - Math.max(run.start, entry.start) >= 0.8 * length);
          streak = overlapped ? streak + 1 : 0;
          if (streak > best) best = streak;
        }
        if (best >= minRows) {
          found = true;
          break;
        }
      }
      if (found) break;
    }
    if (found) {
      longestRun = length;
      break;
    }
  }
  return {
    longestRun,
    medianRun: round(med, 1),
    runs: sampleRuns ?? median(runs.map((run) => run.length)),
    sampleBand: band,
    span,
  };
}

/** A row that is one long horizontal stroke is a rule or a table line, not a line of type. */
function isRuleRow(mask, width, y) {
  const runs = runsOf(Array.from({ length: width }, (_, x) => (mask[y * width + x] ? 1 : 0)));
  return runs.length > 0 && runs.length <= 2 && runs.reduce((sum, run) => sum + run.length, 0) >= width * 0.7;
}

/**
 * Row A. `navColumn` is a CSS-px rect on the page (`[x, width]`), scaled here by the capture's
 * own dpr: the nav column belongs to the layout, and the pixels do not know about it.
 */
export function inkRow(frame, { dpr = 1, navColumn = null, edgeSides = 'all', skipRules = false } = {}) {
  const { width, height } = frame;
  const ink = inkMask(frame);
  const rowCounts = new Uint32Array(height);
  const columnCounts = new Uint32Array(width);
  for (let y = 0; y < height; y += 1) {
    let sum = 0;
    for (let x = 0; x < width; x += 1) {
      if (ink.mask[y * width + x]) {
        sum += 1;
        columnCounts[x] += 1;
      }
    }
    rowCounts[y] = sum;
  }
  const bandX = Math.max(1, Math.round(width * 0.01));
  const bandY = Math.max(1, Math.round(height * 0.01));
  let edgePixels = 0;
  const edges = { left: 0, right: 0, top: 0, bottom: 0 };
  if (edgeSides !== 'none') {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (!ink.mask[y * width + x]) continue;
        if (x < bandX) edges.left += 1;
        else if (x >= width - bandX) edges.right += 1;
        if (edgeSides === 'all') {
          if (y < bandY) edges.top += 1;
          else if (y >= height - bandY) edges.bottom += 1;
        }
      }
    }
  }
  edgePixels = edges.left + edges.right + edges.top + edges.bottom;
  let densest = 0;
  if (skipRules) {
    let found = -1;
    let most = -1;
    for (let y = 0; y < height; y += 1) {
      if (isRuleRow(ink.mask, width, y)) continue;
      if (rowCounts[y] > most) {
        most = rowCounts[y];
        found = y;
      }
    }
    if (found >= 0) densest = found;
  } else {
    for (let y = 1; y < height; y += 1) if (rowCounts[y] > rowCounts[densest]) densest = y;
  }
  const band = runBandOf(ink.mask, width, height, densest);
  const bandHeights = [];
  if (navColumn) {
    const x0 = Math.max(0, Math.round(navColumn[0] * dpr));
    const x1 = Math.min(width, Math.round((navColumn[0] + navColumn[1]) * dpr));
    const column = new Uint32Array(height);
    for (let y = 0; y < height; y += 1) {
      let sum = 0;
      for (let x = x0; x < x1; x += 1) if (ink.mask[y * width + x]) sum += 1;
      column[y] = sum;
    }
    for (const band of runsOf(Array.from(column))) bandHeights.push(band.length);
  }
  const medianBand = median(bandHeights);
  const maxBand = bandHeights.length > 0 ? Math.max(...bandHeights) : 0;
  return {
    inkShare: round(ink.count / (width * height), 4),
    inkPixels: ink.count,
    ground: round(ink.ground, 4),
    edgePixels,
    edges,
    densestRow: densest,
    sampleBand: band.sampleBand,
    runSpan: band.span,
    runs: band.runs,
    longestRun: band.longestRun,
    medianRun: band.medianRun,
    navBands: bandHeights,
    maxBand,
    medianBand,
    bandRatio: medianBand > 0 ? round(maxBand / medianBand, 2) : 0,
    columns: width,
  };
}

/** Whether one state's ink row meets the report's thresholds; the detail names each fault. */
export function inkVerdict(row) {
  const fails = [];
  if (row.inkShare < LIMITS.inkShareMin || row.inkShare > LIMITS.inkShareMax) {
    fails.push(`ink share ${(row.inkShare * 100).toFixed(2)}% outside 1.5 to 14%`);
  }
  if (row.edgePixels > LIMITS.edgePixels) {
    fails.push(`${row.edgePixels} px of ink on the frame edge (${row.edges.right} right, ${row.edges.bottom} bottom)`);
  }
  if (row.navBands.length > 0 && row.bandRatio > LIMITS.bandRatio) {
    fails.push(`nav band ${row.maxBand} px at ${row.bandRatio}x the ${row.medianBand} px median`);
  }
  if (row.medianRun > 0 && row.longestRun > LIMITS.runRatio * row.medianRun) {
    fails.push(`run ${row.longestRun} px at ${(row.longestRun / row.medianRun).toFixed(2)}x the ${row.medianRun} px median`);
  }
  return { pass: fails.length === 0, detail: fails.join('; ') };
}

/**
 * Row H: a pairwise glyph overlap over the composition's own cells.
 *
 * A bitmap has no glyph identity, so a pixel formulation cannot separate a collision from a
 * ligature or a tight kern. The text layer can. Each glyph carries the advance cell it was laid
 * out in, with the ink's vertical band; two cells that share at least `ratio` of the smaller
 * cell's area are two glyphs in one place. A ligature or a kern shares an edge, not a counter,
 * and an `f`'s overhanging ink is inside its own cell.
 *
 * `quads` is a list of `{ char, x, y, w, h }`, the shape the Chapter 3 composition and the v1
 * fixture both expose. The function is pure: no frame, no browser, no atlas.
 */
export function glyphOverlapRow(quads, { ratio = LIMITS.glyphOverlapRatio } = {}) {
  if (!Array.isArray(quads)) throw new TypeError('glyphOverlapRow: quads must be an array');
  if (!(ratio > 0) || !(ratio <= 1)) throw new TypeError('glyphOverlapRow: ratio must be in (0, 1]');
  const boxes = quads.map((entry, index) => {
    if (entry === null || typeof entry !== 'object') throw new TypeError(`glyphOverlapRow: box ${index} is not an object`);
    const { char, x, y, w, h } = entry;
    for (const [name, value] of Object.entries({ x, y, w, h })) {
      if (!Number.isFinite(Number(value))) throw new TypeError(`glyphOverlapRow: box ${index} has a non-numeric ${name}`);
    }
    if (!(Number(w) > 0) || !(Number(h) > 0)) throw new TypeError(`glyphOverlapRow: box ${index} has no area`);
    return {
      char: typeof char === 'string' && char !== '' ? char : '?',
      x: Number(x),
      y: Number(y),
      w: Number(w),
      h: Number(h),
    };
  });

  let pairs = 0;
  let worst = null;
  for (let a = 0; a < boxes.length; a += 1) {
    for (let b = a + 1; b < boxes.length; b += 1) {
      const one = boxes[a];
      const two = boxes[b];
      const overlapX = Math.max(0, Math.min(one.x + one.w, two.x + two.w) - Math.max(one.x, two.x));
      const overlapY = Math.max(0, Math.min(one.y + one.h, two.y + two.h) - Math.max(one.y, two.y));
      const area = overlapX * overlapY;
      if (area <= 0) continue;
      const smaller = Math.min(one.w * one.h, two.w * two.h);
      const share = area / smaller;
      if (share < ratio) continue;
      pairs += 1;
      if (worst === null || share > worst.share) {
        worst = {
          a: one.char,
          b: two.char,
          chars: `${one.char}/${two.char}`,
          share: round(share, 4),
          area: round(area, 2),
          boxes: [one, two],
        };
      }
    }
  }

  const target = `no pair at or above ${(ratio * 100).toFixed(0)}% of the smaller cell`;
  return {
    compared: boxes.length,
    pairs,
    worst,
    pass: pairs === 0,
    measured: `${pairs} pair(s) at or above ${(ratio * 100).toFixed(0)}% in ${boxes.length} cell(s)`,
    target,
    detail: worst
      ? `${worst.chars} share ${(worst.share * 100).toFixed(2)}% of the smaller cell, ${worst.area} px2, in ${boxes.length} cells`
      : '',
  };
}

/**
 * The lines of text in a frame: a band of rows with ink, split where the gap between ink columns
 * is wider than 2.5 line heights. Each box is one visual line, which is the box contrast needs.
 */
export function textLines(frame, { minimumPixels = 24, minimumHeight = 6, ground } = {}) {
  const { width, height } = frame;
  const ink = inkMask(frame, ground ?? groundOf(frame));
  const rowCounts = new Uint32Array(height);
  for (let y = 0; y < height; y += 1) {
    let sum = 0;
    for (let x = 0; x < width; x += 1) if (ink.mask[y * width + x]) sum += 1;
    rowCounts[y] = sum;
  }
  const lines = [];
  for (const band of runsOf(Array.from(rowCounts), 2)) {
    if (band.length < minimumHeight) continue;
    const columns = new Uint32Array(width);
    for (let y = band.start; y < band.start + band.length; y += 1) {
      for (let x = 0; x < width; x += 1) if (ink.mask[y * width + x]) columns[x] += 1;
    }
    const groups = [];
    let group = null;
    for (const block of runsOf(Array.from(columns))) {
      if (!group) group = { start: block.start, end: block.start + block.length, count: block.count };
      else if (block.start - group.end <= band.length * 2.5) {
        group.end = block.start + block.length;
        group.count += block.count;
      } else {
        groups.push(group);
        group = { start: block.start, end: block.start + block.length, count: block.count };
      }
    }
    if (group) groups.push(group);
    for (const entry of groups) {
      const box = { x: entry.start, y: band.start, w: entry.end - entry.start, h: band.length, ink: entry.count };
      if (box.ink < minimumPixels || box.w < 8) continue;
      box.fill = round(box.ink / (box.w * box.h), 3);
      if (box.fill > 0.6) continue;
      lines.push(box);
    }
  }
  return { lines, mask: ink.mask, ground: ink.ground };
}

/**
 * Row B: for every line, the brightest text pixel against the median backdrop pixel inside the
 * line's own box. This is the row that sees a GL label that axe structurally cannot.
 *
 * `canvasRects` are frame-pixel rects the row must not judge: the boxes a textless canvas paints.
 * A box is skipped only when it lies wholly inside such a rect. A box that straddles the edge
 * holds type as well as paint, so it is still measured, and a canvas the page keeps in the
 * accessibility tree is not passed here at all: it may carry text.
 */
export function contrastRow(frame, { dpr = 1, lines = null, ground = null, canvasRects = [] } = {}) {
  const found = textLines(frame, { ground: ground ?? undefined });
  const rects = Array.isArray(canvasRects) ? canvasRects : [];
  const measured = lines ?? found.lines;
  const boxes = measured.filter((box) => !insideAnyRect(box, rects));
  const base = ground ?? found.ground;
  const measurements = [];
  for (const box of boxes) {
    let best = -1;
    let bestAt = 0;
    const backdrop = [];
    for (let y = box.y; y < box.y + box.h; y += 1) {
      for (let x = box.x; x < box.x + box.w; x += 1) {
        const at = y * frame.width + x;
        const lum = frame.lum[at];
        const away = Math.abs(lum - base);
        if (away > 0.18) {
          // The text pixel is the one farthest from the surface, whichever way the polarity runs:
          // Counterform draws light type on a dark ground, a document draws dark type on paper.
          if (away > best) {
            best = away;
            bestAt = at;
          }
        } else {
          backdrop.push(at);
        }
      }
    }
    if (best < 0 || backdrop.length === 0) continue;
    const channelMedian = (indices, channel) => {
      const values = indices.map((at) => frame.data[at * 4 + channel]).sort((a, b) => a - b);
      return values[Math.floor(values.length / 2)];
    };
    const text = [0, 1, 2].map((channel) => frame.data[bestAt * 4 + channel]);
    const surface = [0, 1, 2].map((channel) => channelMedian(backdrop, channel));
    const ratio = contrastRatio(text, surface);
    const large = box.h / dpr >= LIMITS.largeTextPx;
    measurements.push({
      box,
      cssHeight: round(box.h / dpr, 1),
      large,
      ratio: round(ratio, 2),
      text,
      surface,
      min: large ? LIMITS.contrastLarge : LIMITS.contrastText,
      pass: ratio >= (large ? LIMITS.contrastLarge : LIMITS.contrastText),
    });
  }
  const worst = measurements.reduce((low, entry) => (low === null || entry.ratio < low.ratio ? entry : low), null);
  const failing = measurements.filter((entry) => !entry.pass);
  return {
    lines: measurements.length,
    skipped: measured.length - boxes.length,
    worst: worst ? { ratio: worst.ratio, box: worst.box, text: worst.text, surface: worst.surface, large: worst.large } : null,
    failing: failing.length,
    failingBoxes: failing.slice(0, 6).map((entry) => ({ ratio: entry.ratio, box: entry.box, min: entry.min })),
    min: worst ? worst.ratio : null,
    pass: measurements.length > 0 && failing.length === 0,
    detail: failing.length > 0
      ? `${failing[0].ratio}:1 on a line ${failing[0].cssHeight} px tall, under ${failing[0].min}:1 (${failing.length} of ${measurements.length})`
      : '',
  };
}

/** Whether a box lies wholly inside one of the rects; a box across the edge is type as well. */
function insideAnyRect(box, rects) {
  for (const [x, y, width, height] of rects) {
    const values = [x, y, width, height].map(Number);
    if (!values.every((value) => Number.isFinite(value))) continue;
    if (box.x >= values[0] && box.y >= values[1] && box.x + box.w <= values[0] + values[2] && box.y + box.h <= values[1] + values[3]) return true;
  }
  return false;
}

/**
 * The rects a row must not judge: canvases that carry no text, in the frame's own pixels.
 *
 * A hybrid page paints a field plot with a canvas. The plot has line boxes and a contrast of its
 * own, but it is not type, and row B is a row about type. A canvas is textless when the page keeps
 * it out of the accessibility tree (`aria-hidden`, or a presentational role), which is the only
 * claim a bitmap can make about its own text; a canvas a reader can reach is still measured.
 * `boxes` are `[left, top, width, height, text]` in CSS px on the page, `region` is the CSS-px crop
 * the frame was taken from (null for the viewport), and `dpr` is the capture's scale.
 *
 * A canvas that covers the whole crop is a backdrop, not a plot in the type column: Dry Lake's
 * stage canvas is the viewport behind an opaque sheet, and subtracting it skipped every line of
 * the page, which left the row with no number at all. Only a canvas that sits inside the crop can
 * own a line box.
 */
export function canvasSkipRects(boxes, region = null, dpr = 1) {
  const originX = region ? Number(region[0]) : 0;
  const originY = region ? Number(region[1]) : 0;
  const rects = [];
  for (const box of Array.isArray(boxes) ? boxes : []) {
    const [left, top, width, height, text] = box;
    if (text === true || Number(text) === 1) continue;
    if (!(Number(width) > 0) || !(Number(height) > 0)) continue;
    const frame = [
      (Number(left) - originX) * dpr,
      (Number(top) - originY) * dpr,
      Number(width) * dpr,
      Number(height) * dpr,
    ];
    if (region) {
      const covers = frame[0] <= 0 && frame[1] <= 0
        && frame[0] + frame[2] >= Number(region[2]) * dpr
        && frame[1] + frame[3] >= Number(region[3]) * dpr;
      if (covers) continue;
    }
    rects.push(frame);
  }
  return rects;
}

/** A frame cropped to a CSS-px box, which is how a hybrid site's type column is judged. */
export function cropFrame(frame, [x, y, width, height], dpr = 1) {
  const left = Math.max(0, Math.min(frame.width - 1, Math.round(x * dpr)));
  const top = Math.max(0, Math.min(frame.height - 1, Math.round(y * dpr)));
  const right = Math.max(left + 1, Math.min(frame.width, Math.round((x + width) * dpr)));
  const bottom = Math.max(top + 1, Math.min(frame.height, Math.round((y + height) * dpr)));
  const box = { width: right - left, height: bottom - top };
  const data = Buffer.alloc(box.width * box.height * 4);
  for (let row = 0; row < box.height; row += 1) {
    const from = ((top + row) * frame.width + left) * 4;
    frame.data.copy(data, row * box.width * 4, from, from + box.width * 4);
  }
  return frameOf({ ...box, data });
}

/**
 * Row G: the share of the viewport the canvas actually changes. `withCanvas` and `without` are two
 * captures of the same settled state, the second with every canvas hidden by `visibility` so no
 * layout moves. A pixel counts only when its two colours reach the 3:1 floor, so a same-value
 * texture on paper contributes nothing however many pixels it touches. Boxes are CSS px.
 */
export function canvasRow(withCanvas, without, boxes, { dpr = 1, floor = LIMITS.canvasShareMin } = {}) {
  if (withCanvas.width !== without.width || withCanvas.height !== without.height) {
    return { pass: false, share: 0, boxShare: 0, visible: 0, detail: 'the two captures are different sizes' };
  }
  const marks = new Uint8Array(withCanvas.width * withCanvas.height);
  let boxPixels = 0;
  for (const [x, y, width, height] of boxes) {
    const left = Math.max(0, Math.min(withCanvas.width - 1, Math.round(x * dpr)));
    const top = Math.max(0, Math.min(withCanvas.height - 1, Math.round(y * dpr)));
    const right = Math.max(left + 1, Math.min(withCanvas.width, Math.round((x + width) * dpr)));
    const bottom = Math.max(top + 1, Math.min(withCanvas.height, Math.round((y + height) * dpr)));
    for (let row = top; row < bottom; row += 1) {
      for (let column = left; column < right; column += 1) {
        const at = row * withCanvas.width + column;
        if (marks[at] === 2) continue;
        marks[at] = 2;
        boxPixels += 1;
        const a = [withCanvas.data[at * 4], withCanvas.data[at * 4 + 1], withCanvas.data[at * 4 + 2]];
        const b = [without.data[at * 4], without.data[at * 4 + 1], without.data[at * 4 + 2]];
        if (contrastRatio(a, b) >= LIMITS.canvasContrast) marks[at] = 1;
      }
    }
  }
  let visible = 0;
  for (let index = 0; index < marks.length; index += 1) if (marks[index] === 1) visible += 1;
  const share = visible / (withCanvas.width * withCanvas.height);
  const boxShare = boxPixels > 0 ? visible / boxPixels : 0;
  const detail = share < floor
    ? `the canvas changes ${(share * 100).toFixed(2)}% of the viewport at 3:1, under the ${(floor * 100).toFixed(1)}% floor`
    : '';
  return {
    share: round(share, 4),
    boxShare: round(boxShare, 4),
    visible,
    boxes: boxes.length,
    pass: boxes.length > 0 && share >= floor,
    detail: boxes.length === 0 ? 'no canvas in the frame' : detail,
  };
}

/** Row D: pixels that changed inside a line box between two captures of a static state. */
export function shimmerRow(before, after, lines) {
  if (before.width !== after.width || before.height !== after.height) {
    return { pass: false, changed: -1, boxes: 0, detail: 'the two captures are different sizes' };
  }
  let changed = 0;
  const boxes = [];
  for (const box of lines) {
    let boxChanged = 0;
    for (let y = box.y; y < box.y + box.h; y += 1) {
      for (let x = box.x; x < box.x + box.w; x += 1) {
        const at = (y * before.width + x) * 4;
        const delta = Math.abs(before.data[at] - after.data[at])
          + Math.abs(before.data[at + 1] - after.data[at + 1])
          + Math.abs(before.data[at + 2] - after.data[at + 2]);
        if (delta > 24) boxChanged += 1;
      }
    }
    if (boxChanged > 0) boxes.push({ box, changed: boxChanged });
    changed += boxChanged;
  }
  return {
    changed,
    boxes: boxes.length,
    worst: boxes.sort((a, b) => b.changed - a.changed).slice(0, 4),
    pass: changed <= LIMITS.shimmerPixels,
    detail: changed > 0 ? `${changed} px changed inside ${boxes.length} line box(es) at rest` : '',
  };
}

/** A square box-average grayscale of a frame, 0 to 255. */
function thumbnail(frame, size = 32) {
  const out = new Float64Array(size * size);
  for (let ty = 0; ty < size; ty += 1) {
    const y0 = Math.floor((ty * frame.height) / size);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * frame.height) / size));
    for (let tx = 0; tx < size; tx += 1) {
      const x0 = Math.floor((tx * frame.width) / size);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * frame.width) / size));
      let sum = 0;
      let count = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) {
          sum += frame.lum[y * frame.width + x];
          count += 1;
        }
      }
      out[ty * size + tx] = (sum / Math.max(1, count)) * 255;
    }
  }
  return out;
}

/** Row E: pHash over a 32 x 32 DCT, 16 x 16 low-frequency coefficients, as hex digits. */
export function pHash(frame) {
  const size = 32;
  const gray = thumbnail(frame, size);
  const cos = Array.from({ length: size }, (_, x) => Array.from({ length: size }, (_, u) => Math.cos((((2 * x + 1) * u * Math.PI) / (2 * size)))));
  const coefficients = [];
  for (let v = 0; v < 16; v += 1) {
    for (let u = 0; u < 16; u += 1) {
      if (u === 0 && v === 0) continue;
      let sum = 0;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) sum += gray[y * size + x] * cos[y][u] * cos[x][v];
      }
      coefficients.push(sum);
    }
  }
  const sorted = [...coefficients].sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)];
  let bits = '';
  for (const value of coefficients) bits += value > middle ? '1' : '0';
  let hex = '';
  for (let index = 0; index < bits.length; index += 4) {
    hex += parseInt(bits.slice(index, index + 4).padEnd(4, '0'), 2).toString(16);
  }
  return hex;
}

/** Hamming distance between two pHashes, as a fraction of their length. */
export function hashDistance(a, b) {
  if (!a || !b || a.length !== b.length || a.length === 0) return 1;
  let distance = 0;
  for (let index = 0; index < a.length; index += 1) {
    let left = parseInt(a[index], 16);
    let right = parseInt(b[index], 16);
    for (let bit = 0; bit < 4; bit += 1) {
      if ((left & 1) !== (right & 1)) distance += 1;
      left >>= 1;
      right >>= 1;
    }
  }
  return distance / (a.length * 4);
}

/** Row E: SSIM over 8 x 8 windows of a 64 x 64 grayscale, mean over windows. */
export function ssim(a, b) {
  if (a.width !== b.width || a.height !== b.height) return 0;
  const size = 64;
  const left = thumbnail(a, size);
  const right = thumbnail(b, size);
  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  let total = 0;
  let windows = 0;
  for (let y = 0; y + 8 <= size; y += 4) {
    for (let x = 0; x + 8 <= size; x += 4) {
      let meanLeft = 0;
      let meanRight = 0;
      for (let dy = 0; dy < 8; dy += 1) {
        for (let dx = 0; dx < 8; dx += 1) {
          meanLeft += left[(y + dy) * size + x + dx];
          meanRight += right[(y + dy) * size + x + dx];
        }
      }
      meanLeft /= 64;
      meanRight /= 64;
      let varLeft = 0;
      let varRight = 0;
      let covariance = 0;
      for (let dy = 0; dy < 8; dy += 1) {
        for (let dx = 0; dx < 8; dx += 1) {
          const l = left[(y + dy) * size + x + dx] - meanLeft;
          const r = right[(y + dy) * size + x + dx] - meanRight;
          varLeft += l * l;
          varRight += r * r;
          covariance += l * r;
        }
      }
      varLeft /= 64;
      varRight /= 64;
      covariance /= 64;
      total += ((2 * meanLeft * meanRight + C1) * (2 * covariance + C2))
        / ((meanLeft ** 2 + meanRight ** 2 + C1) * (varLeft + varRight + C2));
      windows += 1;
    }
  }
  return windows === 0 ? 0 : total / windows;
}

/** Row C: the frame-state distribution of one transition, in the framing web.dev argues for. */
export function paceRow(deltas, loaf = [], interval = 1000 / 60) {
  const sorted = [...deltas].sort((a, b) => a - b);
  const at = (fraction) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
  const over = (limit) => sorted.filter((value) => value > limit).length;
  const dropped = sorted.filter((value) => value > interval * 1.5);
  const blocking = loaf.reduce((sum, entry) => sum + Number(entry.blockingDuration ?? 0), 0);
  const loafOver50 = loaf.filter((entry) => Number(entry.duration ?? 0) > 50).length;
  return {
    samples: sorted.length,
    p50: round(at(0.5), 2),
    p95: round(at(0.95), 2),
    max: round(sorted[sorted.length - 1] ?? 0, 2),
    over33: over(33),
    over50: over(50),
    percentDropped: round((dropped.length / Math.max(1, sorted.length)) * 100, 1),
    loaf: loaf.length,
    loafOver50,
    blockingMs: round(blocking, 1),
    pass: over(33) <= LIMITS.paceOver33 && blocking <= LIMITS.paceBlockingMs,
  };
}

/** Row F on a native document: a chapter is a scroll position, so the targets are its own. */
export function scrollStepRow(measured) {
  const fails = [];
  if (Number(measured.burst) !== 0) fails.push(`a burst of four 8 px events crossed ${measured.burst} chapter(s)`);
  if (Number(measured.notch) !== 0) fails.push(`a 120 px notch crossed ${measured.notch} chapter(s)`);
  if (Number(measured.flick) > 1) fails.push(`the 31-event flick crossed ${measured.flick} chapters`);
  if (Number(measured.reverse) !== 0) fails.push(`a direction change ended ${measured.reverse} chapter(s) away`);
  return { pass: fails.length === 0, detail: fails.join('; ') };
}

/** Row F on a routed site: a wheel does nothing, one link click steps one route, Back undoes it. */
export function routeStepRow(measured) {
  const fails = [];
  if (Number(measured.burst) !== 0) fails.push(`a burst of four 8 px events stepped ${measured.burst} route(s)`);
  if (Number(measured.notch) !== 0) fails.push(`a 120 px notch stepped ${measured.notch} route(s)`);
  if (Number(measured.flick) !== 0) fails.push(`the 31-event flick stepped ${measured.flick} route(s)`);
  if (Number(measured.click) !== 1) fails.push(`one link click stepped ${measured.click} route(s)`);
  if (Number(measured.back) !== 1) fails.push(`Back returned ${measured.back} route(s)`);
  if (Number(measured.repeat) > Number(measured.ceiling)) {
    fails.push(`nine rapid clicks stepped ${measured.repeat} over ${measured.ceiling}`);
  }
  return { pass: fails.length === 0, detail: fails.join('; ') };
}

/** Row F: what the site did with a burst, a notch, a flick and a reversal. */
export function stepRow(measured) {
  const fails = [];
  if (Number(measured.burst) !== 0) fails.push(`a burst of four 8 px events stepped ${measured.burst}`);
  if (Number(measured.notch) !== 1) fails.push(`a 120 px notch stepped ${measured.notch}`);
  if (Number(measured.flick) > 1) fails.push(`the 31-event flick stepped ${measured.flick}`);
  if (Number(measured.reverse) !== 1) fails.push(`a direction change stepped ${measured.reverse}`);
  if (Number(measured.repeat) > Number(measured.ceiling)) {
    fails.push(`a held repeat stepped ${measured.repeat} over ${measured.ceiling}`);
  }
  return { pass: fails.length === 0, detail: fails.join('; ') };
}

// ---------------------------------------------------------------- usage

function usage(message) {
  return {
    code: 2,
    text: `${message}\nusage: node tools/review-site.mjs --site <counterform|dry-lake|interval> [--rows A,B,C,D,E,F,G] [--update] [--viewports desktop,phone] [--record-only] [--states FILE]`,
  };
}

function argument(argv, name) {
  const at = argv.indexOf(`--${name}`);
  if (at < 0) return '';
  const value = argv[at + 1];
  return value === undefined || value.startsWith('--') ? '' : value;
}

// ---------------------------------------------------------------- the page's own decode

const DECODE = `async (url, key) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('decode: ' + response.status + ' for ' + url);
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  const posted = await fetch('/__pixels?key=' + encodeURIComponent(key), { method: 'POST', body: pixels });
  if (!posted.ok) throw new Error('decode: pixel post failed');
  return { width: bitmap.width, height: bitmap.height };
}`;

const LOAF_SAMPLER = `(() => {
  window.__REVIEW_LOAF__ = [];
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__REVIEW_LOAF__.push({ duration: entry.duration, blockingDuration: entry.blockingDuration });
      }
    });
    observer.observe({ type: 'long-animation-frame', buffered: true });
    window.__REVIEW_LOAF_OBSERVER__ = observer;
  } catch (error) {
    window.__REVIEW_LOAF__ = [];
  }
})()`;

// ---------------------------------------------------------------- capture

function startServer() {
  const incoming = new Map();
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/__pixels' && request.method === 'POST') {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        incoming.set(url.searchParams.get('key') ?? '', Buffer.concat(chunks));
        response.writeHead(204);
        response.end();
      });
      return;
    }
    try {
      const file = path.resolve(ROOT, decodeURIComponent(url.pathname).replace(/^\/+/, ''));
      if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
        response.writeHead(403);
        response.end('forbidden');
        return;
      }
      const body = readFileSync(file);
      response.writeHead(200, {
        'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end('not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, pixels: incoming }));
  });
}

async function waitFor(cdp, expression, timeout, label) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await cdp.evaluate(expression)) return true;
    await sleep(60);
  }
  throw new Error(`timeout waiting for ${label}`);
}

/** Capture the page as it stands, write the PNG, and hand its pixels back to Node. */
async function shoot(browser, file, key, pixels) {
  mkdirSync(path.dirname(file), { recursive: true });
  const { data } = await browser.cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(file, Buffer.from(data, 'base64'));
  const relative = `/${path.relative(ROOT, file).split(path.sep).join('/')}`;
  const size = await browser.cdp.evaluate(`(${DECODE})(${JSON.stringify(relative)}, ${JSON.stringify(key)})`);
  const buffer = pixels.get(key);
  pixels.delete(key);
  if (!buffer) throw new Error(`decode: no pixels for ${key}`);
  if (buffer.length !== size.width * size.height * 4) {
    throw new Error(`decode: ${buffer.length} bytes for ${size.width} x ${size.height}`);
  }
  return frameOf({ width: size.width, height: size.height, data: buffer });
}

async function runActions(cdp, actions = []) {
  for (const action of actions) {
    if (action.type === 'wait') await sleep(Number(action.ms ?? 300));
    else if (action.type === 'eval') await cdp.evaluate(action.expression);
    else if (action.type === 'key') {
      const code = Number(action.code ?? 0);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: action.key, code: action.key, windowsVirtualKeyCode: code });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: action.key, code: action.key, windowsVirtualKeyCode: code });
    } else if (action.type === 'wheel') {
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: Number(action.x ?? 720),
        y: Number(action.y ?? 450),
        deltaX: 0,
        // CDP reports device pixels: at DPR 1.75 a dispatched 120 arrives as 68.57 without the
        // scale, which is under this page's 90 px notch and its 120 px floor (cmd: node
        // tools\measure-scroll.mjs, quoted in research 16). The action stays in CSS pixels.
        deltaY: Math.round(Number(action.delta ?? 100) * VIEWPORTS.desktop.dpr),
        modifiers: 0,
        pointerType: 'mouse',
      });
    } else {
      throw new Error(`unknown action: ${action.type}`);
    }
  }
}

// ---------------------------------------------------------------- rows that need the live page

/** Row C: rAF deltas sampled while a chapter change runs, not in an idle window. */
async function paceTransition(browser, page, ready, transition = null) {
  // The capture loop leaves the browser at the last viewport it shot (the phone). A wheel at the
  // desktop centre is then outside the viewport and never reaches the page, which would measure an
  // idle window and call it a transition. Both rows are defined at 1440 x 900; restore it.
  const desktop = VIEWPORTS.desktop;
  await browser.cdp.send('Emulation.setDeviceMetricsOverride', {
    width: desktop.width, height: desktop.height, deviceScaleFactor: desktop.dpr, mobile: false,
  });
  await browser.cdp.send('Page.navigate', { url: `${page}?review=pace-${Date.now()}` });
  await waitFor(browser.cdp, 'document.readyState === "complete"', 20000, 'document complete');
  await waitFor(browser.cdp, ready, 25000, 'first frame');
  await browser.cdp.evaluate(LOAF_SAMPLER);
  await browser.cdp.evaluate(`
    window.__REVIEW_RAF__ = null;
    (() => {
      const deltas = [];
      let last = performance.now();
      const deadline = last + 900;
      const tick = (now) => {
        deltas.push(now - last);
        last = now;
        if (now < deadline) requestAnimationFrame(tick);
        else window.__REVIEW_RAF__ = deltas;
      };
      requestAnimationFrame(tick);
    })();
    'started'`);
  await sleep(Number(transition?.wait ?? 90));
  if (transition?.actions) await runActions(browser.cdp, transition.actions);
  else await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 720, y: 450, deltaX: 0, deltaY: 100 });
  const started = Date.now();
  let deltas = null;
  while (Date.now() - started < 5000) {
    deltas = await browser.cdp.evaluate('window.__REVIEW_RAF__');
    if (deltas) break;
    await sleep(80);
  }
  const loaf = (await browser.cdp.evaluate('window.__REVIEW_LOAF__')) ?? [];
  if (!deltas) throw new Error('row C: the rAF sampler never finished');
  const pacing = paceRow(deltas.slice(1), loaf);
  return {
    ...pacing,
    measured: `p95 ${pacing.p95} ms, max ${pacing.max} ms, ${pacing.over33} over 33 ms, ${pacing.loaf} LoAF / ${pacing.blockingMs} ms`,
    target: `0 over 33 ms, blocking <= ${LIMITS.paceBlockingMs} ms`,
    detail: pacing.pass ? '' : `${pacing.over33} frame(s) over 33 ms during the transition`,
  };
}

/** Row F: a burst that must not step, a notch that must step once, and the recorded flick. */
async function gestureSteps(browser, page, ready, driver, { kind = driver.gesture, ceiling = 4 } = {}) {
  const desktop = VIEWPORTS.desktop;
  await browser.cdp.send('Emulation.setDeviceMetricsOverride', {
    width: desktop.width, height: desktop.height, deviceScaleFactor: desktop.dpr, mobile: false,
  });
  const stepOf = async () => browser.cdp.evaluate(driver.step);
  const chapterOf = async () => {
    const value = await stepOf();
    return kind === 'routes' ? routeIndex(value) : Number(value);
  };
  const wheel = async (delta) => browser.cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseWheel', x: 720, y: 450, deltaX: 0,
    deltaY: Math.round(delta * VIEWPORTS.desktop.dpr),
    modifiers: 0,
    pointerType: 'mouse',
  });
  const reset = async () => {
    await browser.cdp.evaluate(driver.reset);
    await sleep(500);
  };
  await browser.cdp.send('Page.navigate', { url: `${page}?review=gesture-${Date.now()}` });
  await waitFor(browser.cdp, ready, 25000, 'first frame');
  const measured = {};

  if (kind === 'routes') {
    const click = async (selector) => {
      const box = await browser.cdp.evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return null; const rect = node.getBoundingClientRect(); return [rect.left + rect.width / 2, rect.top + rect.height / 2]; })()`);
      if (!box) throw new Error(`row F: no ${selector}`);
      await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box[0], y: box[1], button: 'left', clickCount: 1 });
      await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box[0], y: box[1], button: 'left', clickCount: 1 });
    };

    await reset();
    const burstBefore = await chapterOf();
    for (let index = 0; index < 4; index += 1) { await wheel(8); await sleep(60); }
    await sleep(800);
    measured.burst = (await chapterOf()) - burstBefore;

    await reset();
    const notchBefore = await chapterOf();
    await wheel(120);
    await sleep(900);
    measured.notch = (await chapterOf()) - notchBefore;

    await reset();
    const flickBefore = await chapterOf();
    const flickSent = [];
    for (let index = 0; index < 31; index += 1) { flickSent.push(wheel(13)); await sleep(12); }
    await Promise.all(flickSent);
    await sleep(1000);
    measured.flick = (await chapterOf()) - flickBefore;

    // The log's own Next link is disabled, so the click and repeat rows start on a station.
    await reset();
    await browser.cdp.evaluate("window.__IV__.navigate('one')");
    await sleep(900);
    const clickBefore = await chapterOf();
    await click('a[data-nav="next"]');
    await sleep(1000);
    const clickAfter = await chapterOf();
    measured.click = clickAfter - clickBefore;

    await browser.cdp.evaluate('history.back()');
    await sleep(1000);
    measured.back = clickAfter - (await chapterOf());

    await browser.cdp.evaluate("window.__IV__.navigate('one')");
    await sleep(900);
    const repeatBefore = await chapterOf();
    for (let index = 0; index < 9; index += 1) { await click('a[data-nav="next"]'); await sleep(80); }
    await sleep(1000);
    measured.repeat = (await chapterOf()) - repeatBefore;
    measured.ceiling = ceiling;
    return { ...measured, ...routeStepRow(measured) };
  }

  if (kind === 'native') {
    await reset();
    const burstBefore = await chapterOf();
    for (let index = 0; index < 4; index += 1) { await wheel(8); await sleep(60); }
    await sleep(800);
    measured.burst = (await chapterOf()) - burstBefore;

    await reset();
    const notchBefore = await chapterOf();
    await wheel(120);
    await sleep(900);
    measured.notch = (await chapterOf()) - notchBefore;

    await reset();
    const flickBefore = await chapterOf();
    const flickSent = [];
    for (let index = 0; index < 31; index += 1) { flickSent.push(wheel(13)); await sleep(12); }
    await Promise.all(flickSent);
    await sleep(1000);
    measured.flick = (await chapterOf()) - flickBefore;

    await reset();
    const reverseBefore = await chapterOf();
    await wheel(420);
    await sleep(200);
    await wheel(-420);
    await sleep(900);
    measured.reverse = (await chapterOf()) - reverseBefore;
    measured.ceiling = ceiling;
    return { ...measured, ...scrollStepRow(measured) };
  }

  await reset();
  const burstBefore = await chapterOf();
  for (let index = 0; index < 4; index += 1) {
    await wheel(8);
    await sleep(60);
  }
  await sleep(800);
  measured.burst = (await chapterOf()) - burstBefore;

  await reset();
  const notchBefore = await chapterOf();
  await wheel(120);
  await sleep(1000);
  measured.notch = (await chapterOf()) - notchBefore;

  await reset();
  const flickBefore = await chapterOf();
  // The flick is one gesture: 31 events about 16 ms apart. Awaiting each CDP round trip turns it
  // into a 1.2 s held repeat, which is a different shape and a different row (the repeat row).
  // The socket keeps its order, so the events still arrive newest-last at the sent cadence.
  const flickSent = [];
  for (let index = 0; index < 31; index += 1) {
    flickSent.push(wheel(13));
    await sleep(12);
  }
  await Promise.all(flickSent);
  await sleep(1000);
  measured.flick = (await chapterOf()) - flickBefore;

  await reset();
  const reverseBefore = await chapterOf();
  await wheel(120);
  await sleep(120);
  await wheel(-120);
  await sleep(1000);
  measured.reverse = (await chapterOf()) - reverseBefore;

  await reset();
  const repeatBefore = await chapterOf();
  for (let index = 0; index < 9; index += 1) {
    await wheel(120);
    await sleep(80);
  }
  await sleep(1000);
  measured.repeat = (await chapterOf()) - repeatBefore;
  measured.ceiling = ceiling;
  return { ...measured, ...stepRow(measured) };
}

// ---------------------------------------------------------------- the run

function measuredSummary(id, entries) {
  if (id === ROWS.A) {
    const shares = entries.map((entry) => entry.inkShare);
    return `ink ${(Math.min(...shares) * 100).toFixed(2)}-${(Math.max(...shares) * 100).toFixed(2)}%, edge ${Math.max(...entries.map((entry) => entry.edgePixels))} px`;
  }
  if (id === ROWS.B) {
    const ratios = entries.map((entry) => entry.min).filter((value) => typeof value === 'number');
    const skipped = entries.reduce((sum, entry) => sum + Number(entry.skipped ?? 0), 0);
    const plotted = skipped > 0 ? `, ${skipped} line(s) on a textless canvas skipped` : '';
    return `min ${ratios.length ? Math.min(...ratios).toFixed(2) : '?'}:1, ${entries.reduce((sum, entry) => sum + entry.failing, 0)} line(s) under${plotted}`;
  }
  if (id === ROWS.D) return `${entries.reduce((sum, entry) => sum + entry.changed, 0)} px changed across ${entries.length} states`;
  if (id === ROWS.G) {
    const shares = entries.map((entry) => entry.share);
    return `min ${(Math.min(...shares) * 100).toFixed(2)}% of viewport (${entries.length} states)`;
  }
  if (id === ROWS.H) {
    const pairs = entries.reduce((sum, entry) => sum + Number(entry.pairs ?? 0), 0);
    const worst = Math.max(0, ...entries.map((entry) => Number(entry.worst?.share ?? 0)));
    return `${pairs} pair(s) across ${entries.length} states, worst ${(worst * 100).toFixed(2)}%`;
  }
  if (id === ROWS.E) return `${entries.filter((entry) => entry.pass).length} of ${entries.length} states within tolerance`;
  return 'recorded';
}

function targetSummary(id) {
  if (id === ROWS.A) return '1.5-14% ink, 0 edge, 1.35x band, 3x run';
  if (id === ROWS.B) return `>= ${LIMITS.contrastText}:1 text, >= ${LIMITS.contrastLarge}:1 large`;
  if (id === ROWS.D) return '0 px changed at rest';
  if (id === ROWS.G) return `>= ${(LIMITS.canvasShareMin * 100).toFixed(1)}% of viewport at ${LIMITS.canvasContrast}:1`;
  if (id === ROWS.H) return `no pair at or above ${(LIMITS.glyphOverlapRatio * 100).toFixed(0)}% of the smaller cell`;
  if (id === ROWS.E) return `<= ${LIMITS.pHashDistance} pHash, >= ${LIMITS.ssimMin} SSIM`;
  return 'evidence';
}

export function rowLines(record) {
  const lines = [];
  for (const id of Object.values(ROWS)) {
    const row = record.rows[id];
    if (!row) continue;
    lines.push(`${id.padEnd(22)}  ${String(row.measured ?? '').padEnd(44)}  ${String(row.target ?? '').padEnd(30)}  ${row.pass ? 'ok' : 'FAIL'}`);
    if (!row.pass && row.detail) lines.push(`  ${id}: ${row.detail}`);
  }
  return lines;
}

async function main(argv) {
  const site = argument(argv, 'site');
  if (site === '' || !/^[a-z][a-z-]*$/.test(site)) return usage('no --site');
  const siteDir = path.join(ROOT, 'showcase', site);
  if (!existsSync(siteDir)) return usage(`no site directory at showcase/${site}`);
  const statesFile = argument(argv, 'states') || path.join(siteDir, 'review.states.json');
  if (!existsSync(statesFile)) return usage(`no states file at ${statesFile}`);
  let plan;
  try {
    plan = JSON.parse(readFileSync(statesFile, 'utf8'));
  } catch (error) {
    return usage(`cannot read ${statesFile}: ${error.message}`);
  }
  const requested = (argument(argv, 'rows') || 'A,B,C,D,E,F,G').split(',').map((row) => row.trim().toUpperCase()).filter(Boolean);
  for (const letter of requested) if (!ROWS[letter]) return usage(`unknown row: ${letter}`);
  const wanted = (argument(argv, 'viewports') || 'desktop,phone').split(',').map((name) => name.trim()).filter(Boolean);
  for (const name of wanted) if (!VIEWPORTS[name]) return usage(`unknown viewport: ${name}`);
  const driver = DRIVERS[site] ?? DRIVERS.counterform;
  const update = argv.includes('--update');
  const recordOnly = argv.includes('--record-only');
  const evidence = path.join(ROOT, '.rundown', 'evidence', site, 'review');
  const recordPath = path.join(siteDir, plan.record || 'review.json');
  const ready = plan.ready || driver.ready || 'Boolean(window.__CF__ && (window.__CF__.fallback || window.__CF__.firstFrameMs > 0))';

  const { server, port, pixels } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const page = `${base}${plan.page ?? `/showcase/${site}/index.html`}`;
  const states = {};
  const rowState = {};
  let renderer = '';
  let browser = null;
  try {
    browser = await launch({ width: VIEWPORTS.desktop.width, height: VIEWPORTS.desktop.height, dpr: VIEWPORTS.desktop.dpr });
    renderer = await browser.cdp.evaluate(`(() => {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2');
      if (!gl) return '';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    })()`);
    if (!renderer) return { code: 3, text: 'review-site: no GPU context, so there is nothing to measure\n' };
    if (SOFTWARE.test(renderer)) {
      return { code: 3, text: `review-site: a software renderer is not a measurement: ${renderer}\n` };
    }
    const baselines = path.join(evidence, 'baseline');
    if (requested.includes('E') && !update) {
      const missing = (plan.states ?? []).filter((state) => !existsSync(path.join(baselines, `${state.viewport ?? 'desktop'}-${state.id}.png`)));
      if (missing.length > 0) {
        return { code: 4, text: `review-site: no baseline for ${missing.map((state) => state.id).join(', ')}; run with --update\n` };
      }
    }

    for (const viewportName of wanted) {
      const viewport = VIEWPORTS[viewportName];
      if (viewport.mobile !== VIEWPORTS.desktop.mobile || viewport.width !== VIEWPORTS.desktop.width) {
        await browser.close();
        browser = await launch({ width: viewport.width, height: viewport.height, dpr: viewport.dpr });
      }
      await browser.cdp.send('Emulation.setDeviceMetricsOverride', {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: viewport.dpr,
        mobile: viewport.mobile,
        screenWidth: viewport.width,
        screenHeight: viewport.height,
      });
      for (const state of plan.states ?? []) {
        if ((state.viewport ?? 'desktop') !== viewportName) continue;
        const id = String(state.id);
        // A routed site captures each route at its own address, because a client-side navigation
        // is a different frame from a first load and the row must name the frame it judged.
        const location = state.url ?? plan.page ?? `/showcase/${site}/index.html`;
        const url = `${base}${location}?review=${viewportName}-${id}-${Date.now()}`;
        await browser.cdp.send('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-reduced-motion', value: state.reducedMotion ? 'reduce' : 'no-preference' }],
        });
        await browser.cdp.send('Page.navigate', { url });
        await waitFor(browser.cdp, 'document.readyState === "complete"', 20000, 'document complete');
        await waitFor(browser.cdp, ready, 25000, `ready for ${id}`);
        await browser.cdp.evaluate(LOAF_SAMPLER);
        await runActions(browser.cdp, state.actions ?? []);
        if (state.settleWhen) await waitFor(browser.cdp, state.settleWhen, Number(state.settleTimeout ?? 6000), `settle for ${id}`);
        await sleep(Number(state.settle ?? 700));
        const file = path.join(evidence, viewportName, `${id}.png`);
        const frame = await shoot(browser, file, `${viewportName}-${id}-a`, pixels);
        const record = {
          id,
          viewport: viewportName,
          size: `${viewport.width}x${viewport.height} at DPR ${viewport.dpr}`,
          file: path.relative(ROOT, file).split(path.sep).join('/'),
          chapter: await browser.cdp.evaluate('window.__CF__ && window.__CF__.state ? window.__CF__.state().chapter : (window.__DL__ ? window.__DL__.state().chapter : (window.__IV__ ? window.__IV__.route : null))'),
          rows: {},
        };
        const dpr = viewport.dpr;
        // On a hybrid site the type rows judge the column the type is set in, not the viewport:
        // the canvas is row G's subject, and a document's bottom edge is continuation, not clipping.
        let region = null;
        if (typeof plan.region === 'string') {
          const box = await browser.cdp.evaluate(plan.region);
          if (Array.isArray(box) && box.length === 4 && box.every((value) => Number.isFinite(Number(value)))) {
            region = box.map(Number);
          }
          record.region = region;
        }
        const typeFrame = region ? cropFrame(frame, region, dpr) : frame;
        const edgeSides = plan.edgeSides === 'sides' ? 'sides' : plan.edgeSides === 'none' ? 'none' : 'all';
        if (requested.includes('A')) {
          let navColumn = Array.isArray(state.navColumn) ? state.navColumn : null;
          if (!navColumn && typeof plan.navColumn === 'string') {
            navColumn = await browser.cdp.evaluate(plan.navColumn);
            if (!Array.isArray(navColumn)) navColumn = null;
          }
          const row = inkRow(typeFrame, { dpr, navColumn, edgeSides, skipRules: plan.ignoreRules === true });
          record.rows[ROWS.A] = { ...row, ...inkVerdict(row) };
        }
        const lines = textLines(typeFrame).lines;
        if (requested.includes('B')) {
          // A canvas the page hides from the accessibility tree draws a plot, not type: its own
          // rect is subtracted before the row judges a line box. This is a hybrid site's rule: the
          // row already cropped to the type column, and the plot sits in that crop. On a full-canvas
          // frame nothing is subtracted, because there the canvas draws the very type it is judged
          // on and an aria-hidden bitmap is no claim about its own glyphs.
          let canvasRects = [];
          if (region) {
            const boxes = await browser.cdp.evaluate(`Array.from(document.querySelectorAll('canvas')).map((node) => { const box = node.getBoundingClientRect(); const reachable = node.getAttribute('aria-hidden') === 'true' || node.getAttribute('role') === 'presentation' || node.getAttribute('role') === 'none' ? 0 : 1; return [box.left, box.top, box.width, box.height, reachable]; })`);
            canvasRects = canvasSkipRects(Array.isArray(boxes) ? boxes : [], region, dpr);
          }
          record.rows[ROWS.B] = contrastRow(typeFrame, { dpr, lines, canvasRects });
        }
        if (requested.includes('D')) {
          await sleep(250);
          const still = await shoot(browser, path.join(evidence, viewportName, `still-${id}.png`), `${viewportName}-${id}-b`, pixels);
          record.rows[ROWS.D] = shimmerRow(typeFrame, region ? cropFrame(still, region, dpr) : still, lines);
        }
        if (requested.includes('G')) {
          // The canvas's own contribution: the same settled frame with every canvas hidden. Text
          // and chrome are identical in both captures, so only canvas pixels move.
          const boxes = await browser.cdp.evaluate(`Array.from(document.querySelectorAll('canvas')).map((node) => { const box = node.getBoundingClientRect(); return [box.left, box.top, box.width, box.height]; }).filter((box) => box[2] > 0 && box[3] > 0)`);
          await browser.cdp.evaluate(`document.querySelectorAll('canvas').forEach((node) => { node.style.visibility = 'hidden'; })`);
          let without = null;
          try {
            without = await shoot(browser, path.join(evidence, viewportName, `no-canvas-${id}.png`), `${viewportName}-${id}-g`, pixels);
          } finally {
            await browser.cdp.evaluate(`document.querySelectorAll('canvas').forEach((node) => { node.style.removeProperty('visibility'); })`);
          }
          record.rows[ROWS.G] = canvasRow(frame, without, Array.isArray(boxes) ? boxes : [], { dpr });
        }
        if (requested.includes('H')) {
          // Row H reads the composition, not the frame: the site's own accessor returns one cell
          // per glyph it drew for this state. A site without one records the row as skipped
          // rather than pretending to a green it did not measure.
          const expression = plan.glyphs ?? driver.glyphs ?? null;
          if (!expression) {
            record.rows[ROWS.H] = {
              skipped: true,
              pass: null,
              measured: 'skipped: the site composes no glyph list',
              target: `no pair at or above ${(LIMITS.glyphOverlapRatio * 100).toFixed(0)}% of the smaller cell`,
              detail: 'skipped: no glyph accessor',
            };
          } else {
            const quads = await browser.cdp.evaluate(expression);
            if (!Array.isArray(quads)) {
              record.rows[ROWS.H] = {
                skipped: true,
                pass: null,
                measured: 'skipped: the glyph accessor returned no list',
                target: `no pair at or above ${(LIMITS.glyphOverlapRatio * 100).toFixed(0)}% of the smaller cell`,
                detail: 'skipped: accessor returned null',
              };
            } else {
              record.rows[ROWS.H] = glyphOverlapRow(quads, { ratio: LIMITS.glyphOverlapRatio });
            }
          }
        }
        if (requested.includes('E')) {
          // The state ids repeat across viewports; a baseline keyed by the id alone is the phone
          // shot compared against a desktop frame, which reads as an unrelated image (SSIM 0).
          const baselineFile = path.join(baselines, `${viewportName}-${id}.png`);
          const hash = pHash(frame);
          if (update) {
            mkdirSync(baselines, { recursive: true });
            writeFileSync(baselineFile, readFileSync(file));
            writeFileSync(path.join(baselines, `${viewportName}-${id}.hash`), `${hash}\n`);
            record.rows[ROWS.E] = { pass: true, measured: 'baseline written', baseline: hash, target: 'baseline', detail: '' };
          } else {
            const size = await browser.cdp.evaluate(`(${DECODE})(${JSON.stringify(`/${path.relative(ROOT, baselineFile).split(path.sep).join('/')}`)}, ${JSON.stringify(`${viewportName}-${id}-base`)})`);
            const buffer = pixels.get(`${viewportName}-${id}-base`);
            pixels.delete(`${viewportName}-${id}-base`);
            const baseFrame = frameOf({ width: size.width, height: size.height, data: buffer });
            const distance = hashDistance(hash, pHash(baseFrame));
            const score = ssim(frame, baseFrame);
            record.rows[ROWS.E] = {
              pHash: hash,
              distance: round(distance, 4),
              ssim: round(score, 4),
              pass: distance <= LIMITS.pHashDistance && score >= LIMITS.ssimMin,
              measured: `pHash ${round(distance, 3)} away, SSIM ${round(score, 4)}`,
              target: `<= ${LIMITS.pHashDistance} pHash, >= ${LIMITS.ssimMin} SSIM`,
              detail: distance > LIMITS.pHashDistance || score < LIMITS.ssimMin
                ? `drifted from the baseline: ${round(distance, 3)} pHash, ${round(score, 4)} SSIM`
                : '',
            };
          }
        }
        states[`${viewportName}/${id}`] = record;
      }
    }

    if (requested.includes('C')) rowState[ROWS.C] = await paceTransition(browser, page, ready, plan.transition ?? null);
    if (requested.includes('F')) {
      const steps = await gestureSteps(browser, page, ready, driver, plan.gesture ?? {});
      const measuredText = driver.gesture === 'routes'
        ? `burst ${steps.burst}, notch ${steps.notch}, flick ${steps.flick}, click ${steps.click}, back ${steps.back}, repeat ${steps.repeat}`
        : driver.gesture === 'native'
          ? `burst ${steps.burst}, notch ${steps.notch}, flick ${steps.flick}, reverse ${steps.reverse}`
          : `burst ${steps.burst}, notch ${steps.notch}, flick ${steps.flick}, reverse ${steps.reverse}, repeat ${steps.repeat}`;
      const targetText = driver.gesture === 'routes'
        ? '0 wheel / 1 click / 1 back / under the lock'
        : driver.gesture === 'native'
          ? '0 / 0 / <= 1 / 0 chapters'
          : '0 / 1 / <= 1 / 1 / under the lock';
      rowState[ROWS.F] = { ...steps, measured: measuredText, target: targetText };
    }
  } finally {
    await browser?.close();
    server.close();
  }

  const rows = { ...rowState };
  for (const id of Object.values(ROWS)) {
    // A skipped row is not a failing row: a site with no glyph list records that it has none.
    const entries = Object.values(states).map((state) => state.rows[id]).filter((entry) => entry && entry.skipped !== true);
    if (entries.length === 0) continue;
    const failing = entries.filter((entry) => !entry.pass);
    rows[id] = {
      ...(rows[id] ?? {}),
      states: entries.length,
      failing: failing.length,
      pass: failing.length === 0,
      detail: failing.length > 0
        ? failing.map((entry) => entry.detail).filter(Boolean).slice(0, 3).join('; ')
        : '',
      measured: rows[id]?.measured ?? measuredSummary(id, entries),
      target: rows[id]?.target ?? targetSummary(id),
    };
  }

  // `--record-only --rows H` adds a row beside the rest: a partial run of one row must not erase
  // the rows the last full run proved, and a state keeps the rows it already carried. The record
  // stays one file per site, so a reader sees row H and rows A to G together.
  if (recordOnly && existsSync(recordPath)) {
    try {
      const previous = JSON.parse(readFileSync(recordPath, 'utf8'));
      if (previous.site === site && previous.rows && previous.states) {
        for (const [key, state] of Object.entries(states)) {
          if (previous.states[key]?.rows) state.rows = { ...previous.states[key].rows, ...state.rows };
        }
        for (const id of Object.values(ROWS)) {
          if (!rows[id] && previous.rows[id]) rows[id] = previous.rows[id];
        }
      }
    } catch (error) {
      // A record that cannot be read is not a record to merge into; the new run still writes its
      // own rows and says so by omission.
    }
  }

  const record = {
    site,
    environment: {
      kind: 'pinned-gpu',
      renderer,
      measuredAt: new Date().toISOString(),
      viewports: Object.keys(VIEWPORTS).filter((name) => wanted.includes(name)),
      dpr: VIEWPORTS.desktop.dpr,
      browser: 'Chrome headless=new, ANGLE D3D11, fresh profile per viewport',
      tool: 'tools/review-site.mjs',
    },
    rows,
    states,
    files: Object.values(states).map((state) => state.file),
  };
  mkdirSync(path.dirname(recordPath), { recursive: true });
  writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');

  const lines = [
    `review-site  ${site}  ${renderer}`,
    `states ${Object.keys(states).length}  rows ${Object.keys(rows).length}  viewports ${record.environment.viewports.join(',')}`,
    `${'row'.padEnd(22)}  ${'measured'.padEnd(44)}  ${'target'.padEnd(30)}  state`,
    ...rowLines(record),
  ];
  const firstUnmet = Object.entries(rows).find(([, row]) => row.pass !== true);
  if (firstUnmet) {
    lines.push(`first unmet row: ${firstUnmet[0]} - ${firstUnmet[1].detail || firstUnmet[1].measured || 'not met'}`);
    if (recordOnly) {
      lines.push('--record-only: the record is written and the exit code is 0');
      return { code: 0, text: ascii(lines.join('\n')) };
    }
    return { code: 1, text: ascii(lines.join('\n')) };
  }
  lines.push(`ok - review-site --site ${site}`);
  return { code: 0, text: ascii(lines.join('\n')) };
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (invoked) {
  const result = await main(process.argv.slice(2));
  if (result.code === 2 || result.code === 3 || result.code === 4) process.stderr.write(`${result.text}\n`);
  else process.stdout.write(`${result.text}\n`);
  process.exitCode = result.code;
}
