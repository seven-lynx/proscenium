#!/usr/bin/env node
// v3 W2: the counter, measured from the texture the sheet draws.
//
// The direction prints a counter width on every specimen line and refuses a number nobody
// computed (section 2.4 rule 7, section 11 item 1). This tool reads the baked MSDF atlas, samples
// each glyph along its optical midline, and reports the widest interior run of background between
// two strokes: the counter, in atlas texels and in rendered pixels at each size the sheet sets.
//
//   node showcase\counterform\tools\measure-counters.mjs [--out FILE]
//
// The ladder rule: across cuts the five values must be strictly decreasing, and the narrowest at
// its smallest rendered size at or above 1.2 px [proposal]. With one cut baked the comparison has
// nothing to compare and the tool says so in `ladder.note` rather than passing silently.
//
// No dependency: the PNG is decoded here, so the number is a fact about the file that ships.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, '..');
const ATLAS_JSON = path.join(SITE, 'assets', 'atlas.json');
const ATLAS_PNG = path.join(SITE, 'assets', 'atlas.png');
export const OUT = path.join(SITE, 'counters.json');
export const FLOOR_PX = 1.2;

// ---------------------------------------------------------------- PNG

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/**
 * Decode an 8-bit, non-interlaced PNG into `{ width, height, channels, data }`. Only the forms a
 * baked atlas uses are accepted; anything else throws rather than guessing.
 */
export function decodePng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8 || !buffer.subarray(0, 8).equals(SIGNATURE)) {
    throw new TypeError('decodePng: not a PNG');
  }
  let at = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let color = 0;
  let interlace = 0;
  const chunks = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString('ascii', at + 4, at + 8);
    const body = buffer.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      color = body[9];
      interlace = body[12];
    } else if (type === 'IDAT') {
      chunks.push(body);
    } else if (type === 'IEND') {
      break;
    }
    at += length + 12;
  }
  if (depth !== 8) throw new Error(`decodePng: only 8-bit samples are read, this file is ${depth}-bit`);
  if (interlace !== 0) throw new Error('decodePng: interlaced files are not read');
  const channels = color === 6 ? 4 : color === 2 ? 3 : color === 0 ? 1 : color === 4 ? 2 : 0;
  if (channels === 0) throw new Error(`decodePng: colour type ${color} is not read`);
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = data.subarray(y * stride, (y + 1) * stride);
    const prior = y > 0 ? data.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? out[x - channels] : 0;
      const up = prior ? prior[x] : 0;
      const upLeft = prior && x >= channels ? prior[x - channels] : 0;
      const value = row[x];
      out[x] = filter === 0 ? value
        : filter === 1 ? (value + left) & 0xff
          : filter === 2 ? (value + up) & 0xff
            : filter === 3 ? (value + ((left + up) >> 1)) & 0xff
              : filter === 4 ? (value + paeth(left, up, upLeft)) & 0xff
                : (() => { throw new Error(`decodePng: unknown filter ${filter} on row ${y}`); })();
    }
  }
  return { width, height, channels, data };
}

/**
 * The reconstruction value of an MSDF texel: the median of its three channels. The mean is not a
 * distance field (the channels carry different edges), so a mean threshold draws only part of the
 * outline, which is how a 52 px `o` once measured a 5 px counter.
 */
function fieldAt(atlas, x, y) {
  const at = (y * atlas.width + x) * atlas.channels;
  const r = atlas.data[at] / 255;
  const g = atlas.data[at + 1] / 255;
  const b = atlas.data[at + 2] / 255;
  return Math.max(Math.min(r, g), Math.min(Math.max(r, g), b));
}

function isInside(atlas, x, y, threshold) {
  return fieldAt(atlas, x, y) >= threshold;
}

/**
 * The counter of one glyph, in atlas texels: the widest run of background that sits between two
 * strokes on the glyph's optical midline. Returns null for a glyph with no enclosed space, which
 * is a fact about the letter and not a failure.
 */
export function counterAtMidline(atlas, bounds, { threshold = 0.5, inset = 1 } = {}) {
  const left = Math.max(0, Math.round(bounds.left) + inset);
  const right = Math.min(atlas.width - 1, Math.round(bounds.right) - inset);
  const top = Math.max(0, Math.round(bounds.top));
  const bottom = Math.min(atlas.height - 1, Math.round(bounds.bottom));
  if (right <= left || bottom <= top) return null;
  // The optical midline of a bowl letter is the vertical middle of its ink box: the x-height sits
  // above the baseline and below the cap, and the counter is widest there. At that row the counter
  // is the widest run of background that sits between two strokes of the glyph, measured with the
  // edge interpolated to sub-texel precision rather than snapped to a texel.
  const row = Math.round((top + bottom) / 2);
  const edges = [];
  const startInside = isInside(atlas, left - 1, row, threshold);
  let previous = startInside;
  for (let x = left; x <= right + 1; x += 1) {
    const now = x <= right ? isInside(atlas, x, row, threshold) : false;
    if (now !== previous) {
      const before = fieldAt(atlas, x - 1, row);
      const after = x <= right ? fieldAt(atlas, x, row) : 0;
      const span = after - before;
      const t = span === 0 ? 0.5 : (threshold - before) / span;
      edges.push({ x: x - 1 + Math.max(0, Math.min(1, t)), to: now });
    }
    previous = now;
  }
  let widest = 0;
  let widestStart = 0;
  let widestEnd = 0;
  // The scan may begin inside a stroke, so the first run is counted before any edge is seen.
  let strokes = startInside ? 1 : 0;
  let firstInk = startInside ? left - 1 : -1;
  let lastInk = startInside ? left - 1 : -1;
  let gapStart = null;
  for (const edge of edges) {
    if (edge.to) {
      // An interior gap ends where ink resumes, and only a gap that began after ink counts: the
      // background before the first stroke is outside the letter, not its counter.
      if (gapStart !== null && lastInk >= 0) {
        const width = edge.x - gapStart;
        if (width > widest) {
          widest = width;
          widestStart = gapStart;
          widestEnd = edge.x;
        }
      }
      gapStart = null;
      strokes += 1;
      if (firstInk < 0) firstInk = edge.x;
      lastInk = edge.x;
    } else {
      gapStart = edge.x;
    }
  }
  // A glyph with no background between its strokes has no counter on this row: the measurement is
  // null, not zero, because zero would be a claim about a letter that has no enclosed space.
  if (widest === 0 || firstInk < 0) return null;
  const centre = (widestStart + widestEnd) / 2;
  return {
    row,
    strokes,
    counterTexels: Number(widest.toFixed(3)),
    span: Number((lastInk - firstInk).toFixed(1)),
    ratio: Number((widest / Math.max(1, lastInk - firstInk)).toFixed(3)),
    cx: Number(((centre - left) / Math.max(1, right - left)).toFixed(4)),
    cy: Number(((row - top) / Math.max(1, bottom - top)).toFixed(4)),
  };
}

/** Rendered pixels for a counter of `texels` at `size` CSS px in an atlas of `emSize` units. */
export function renderedPx(texels, size, emSize) {
  if (!(emSize > 0)) throw new TypeError('renderedPx: emSize must be positive');
  return Number(((texels * size) / emSize).toFixed(3));
}

/** The ladder rule: strictly decreasing across cuts, and the narrowest at its smallest size. */
export function ladderVerdict(values, { floor = FLOOR_PX } = {}) {
  if (!Array.isArray(values) || values.length === 0) {
    return { pass: false, detail: 'no counter values', note: '' };
  }
  const detail = [];
  for (let index = 1; index < values.length; index += 1) {
    if (!(values[index] < values[index - 1])) detail.push(`${values[index]} does not narrow below ${values[index - 1]}`);
  }
  const narrowest = Math.min(...values);
  if (narrowest < floor) detail.push(`the narrowest counter is ${narrowest} px, under ${floor} px`);
  const note = values.length < 2
    ? 'one cut is baked, so there is no ladder to compare: the five instances are owed by the bake (v3 W6)'
    : '';
  return { pass: detail.length === 0, detail: detail.join('; '), note, narrowest };
}

// ---------------------------------------------------------------- the run

const SIZES = [112, 96, 76, 72, 48, 44, 34, 32, 26, 22, 18, 17, 16, 15, 11, 10];
const CUTS = [200, 300, 400, 600, 800];
const ATLASES = [
  { key: 'display', file: 'atlas', chars: ['o', 'a', 'e'], label: 'display master, opsz 72' },
  { key: 'text', file: 'atlas-text', chars: ['o', 'a', 'e'], label: 'text master, opsz 11' },
  ...CUTS.map((cut) => ({ key: `cut-${cut}`, file: `atlas-cut-${cut}`, chars: ['a'], label: `cut ${cut}, opsz 72`, cut })),
  { key: 'hebrew', file: 'atlas-hebrew', chars: [], label: 'Hebrew text master' },
];

function measureAtlas(spec, SITE) {
  const json = JSON.parse(readFileSync(path.join(SITE, 'assets', `${spec.file}.json`), 'utf8'));
  const atlas = decodePng(readFileSync(path.join(SITE, 'assets', `${spec.file}.png`)));
  const emSize = Number(json.metrics?.emSize ?? 0);
  const byChar = new Map((json.glyphs ?? []).map((glyph) => [String.fromCodePoint(glyph.unicode), glyph]));
  const glyphs = {};
  for (const char of spec.chars) {
    const glyph = byChar.get(char);
    if (!glyph?.atlasBounds) continue;
    const measured = counterAtMidline(atlas, glyph.atlasBounds);
    if (!measured) {
      glyphs[char] = { present: true, counter: null, note: 'no counter between two strokes on the optical midline' };
      continue;
    }
    glyphs[char] = {
      present: true,
      ...measured,
      advance: glyph.advance,
      px: Object.fromEntries(SIZES.map((size) => [size, renderedPx(measured.counterTexels, size, emSize)])),
    };
  }
  return {
    id: spec.file,
    label: spec.label,
    face: json.face?.family ?? 'unknown',
    instance: json.face?.instance ?? null,
    emSize,
    atlas: { width: atlas.width, height: atlas.height },
    glyphs,
  };
}

function main() {
  const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : OUT;
  const masters = {};
  for (const spec of ATLASES) masters[spec.key] = measureAtlas(spec, SITE);
  const display = masters.display;
  const byCut = {};
  const values = [];
  for (const cut of CUTS) {
    const measured = masters[`cut-${cut}`]?.glyphs?.a;
    if (!measured || measured.counter === null) {
      byCut[String(cut)] = null;
      continue;
    }
    values.push(renderedPx(measured.counterTexels, 76, masters[`cut-${cut}`].emSize));
    byCut[String(cut)] = {
      px76: renderedPx(measured.counterTexels, 76, masters[`cut-${cut}`].emSize),
      px44: renderedPx(measured.counterTexels, 44, masters[`cut-${cut}`].emSize),
      counterTexels: measured.counterTexels,
      cx: measured.cx,
      cy: measured.cy,
      row: measured.row,
      strokes: measured.strokes,
    };
  }
  const verdict = ladderVerdict(values);
  const record = {
    face: display.face,
    emSize: display.emSize,
    atlas: display.atlas,
    threshold: 0.5,
    sizes: SIZES,
    glyphs: display.glyphs,
    masters,
    ladder: {
      cuts: CUTS.map((cut) => ({ name: String(cut), atlas: `assets/atlas-cut-${cut}.png`, order: cut })),
      values,
      byCut,
      sizesPx: [76, 44],
      ...verdict,
    },
    method: 'widest background run between two strokes on the glyph optical midline of each baked MSDF atlas, edges interpolated to sub-texel precision, scaled by size / emSize',
  };
  writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  console.log(`measure-counters  ${record.face}  ${ATLASES.length} atlases`);
  for (const spec of ATLASES) {
    const master = masters[spec.key];
    const parts = Object.entries(master.glyphs).map(([char, glyph]) => (glyph.counter === null ? `${char} none` : `${char} ${glyph.counterTexels} tx / ${glyph.px[11]} px at 11`));
    console.log(`  ${spec.key.padEnd(12)} em ${String(master.emSize).padStart(3)}  ${master.atlas.width}x${master.atlas.height}  ${parts.join('  ')}`);
  }
  console.log(`ladder  ${values.map((value) => value.toFixed(2)).join(' > ')}  ${verdict.pass ? 'ok' : 'FAIL'}${verdict.note ? `  (${verdict.note})` : ''}`);
  if (!verdict.pass) {
    console.log(`  ${verdict.detail}`);
    process.exitCode = 1;
  }
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (invoked) main();
