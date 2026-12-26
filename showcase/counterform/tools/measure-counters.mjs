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

/** The median of an MSDF texel's three channels: above 0.5 is inside the letter. */
function isInside(atlas, x, y, threshold) {
  const at = (y * atlas.width + x) * atlas.channels;
  const value = (atlas.data[at] + atlas.data[at + 1] + atlas.data[at + 2]) / 3 / 255;
  return value >= threshold;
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
  // The midline of a letter is not the middle of its box: the x-height sits above the descender,
  // so the row with the most strokes is the one that crosses the bowl. Sampling the middle of the
  // ink extent instead would cut a lowercase counter a third too high.
  let row = Math.round((top + bottom) / 2);
  let best = -1;
  for (let y = top; y <= bottom; y += 1) {
    let strokes = 0;
    let inside = false;
    for (let x = left; x <= right; x += 1) {
      const now = isInside(atlas, x, y, threshold);
      if (now && !inside) strokes += 1;
      inside = now;
    }
    if (strokes > best) {
      best = strokes;
      row = y;
    }
  }
  let first = -1;
  let last = -1;
  for (let x = left; x <= right; x += 1) {
    if (isInside(atlas, x, row, threshold)) {
      if (first < 0) first = x;
      last = x;
    }
  }
  if (first < 0 || last <= first) return null;
  let widest = 0;
  let start = -1;
  for (let x = first; x <= last; x += 1) {
    const solid = isInside(atlas, x, row, threshold);
    if (!solid && start < 0) start = x;
    if (solid && start >= 0) {
      widest = Math.max(widest, x - start);
      start = -1;
    }
  }
  // A glyph with no background between its strokes has no counter: the row was a solid bar, and a
  // measured zero would be a claim about a letter that has no enclosed space.
  if (widest === 0) return null;
  return {
    row,
    strokes: best,
    counterTexels: widest,
    span: last - first,
    ratio: Number((widest / Math.max(1, last - first)).toFixed(3)),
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

const SIZES = [96, 72, 48, 32, 22, 15, 11];
const WORD = 'aperture';

function main() {
  const json = JSON.parse(readFileSync(ATLAS_JSON, 'utf8'));
  const atlas = decodePng(readFileSync(ATLAS_PNG));
  const emSize = Number(json.metrics?.emSize ?? 0);
  const byChar = new Map();
  for (const glyph of json.glyphs ?? []) {
    byChar.set(String.fromCodePoint(glyph.unicode), glyph);
  }
  const glyphs = {};
  for (const char of [...new Set([...WORD, 'o', 'e', 'a'])]) {
    const glyph = byChar.get(char);
    if (!glyph?.atlasBounds) continue;
    const measured = counterAtMidline(atlas, glyph.atlasBounds);
    if (!measured) {
      glyphs[char] = { present: true, counter: null, note: 'no enclosed space on the optical midline' };
      continue;
    }
    glyphs[char] = {
      present: true,
      ...measured,
      advance: glyph.advance,
      px: Object.fromEntries(SIZES.map((size) => [size, renderedPx(measured.counterTexels, size, emSize)])),
    };
  }
  const word = [...WORD].map((char) => glyphs[char]?.counterTexels).filter((value) => Number.isFinite(value));
  const narrowest = word.length > 0 ? Math.min(...word) : 0;
  const ladder = {
    cuts: [{ name: '400', atlas: 'assets/atlas.png', order: 400 }],
    // One cut baked means one value; the five instances arrive with the bake, and until then the
    // ladder is a single row that says so.
    values: [renderedPx(narrowest, 11, emSize)],
  };
  const verdict = ladderVerdict(ladder.values);
  const record = {
    face: json.face?.family ?? 'unknown',
    emSize,
    atlas: { width: atlas.width, height: atlas.height },
    threshold: 0.5,
    sizes: SIZES,
    glyphs,
    ladder: { ...ladder, ...verdict },
    method: 'widest interior background run on the glyph optical midline of the baked MSDF atlas, in texels, scaled by size / emSize',
  };
  const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : OUT;
  writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  console.log(`measure-counters  ${record.face}  ${atlas.width}x${atlas.height}  em ${emSize}`);
  for (const [char, glyph] of Object.entries(glyphs)) {
    if (glyph.counter === null) console.log(`  ${char}  no counter`);
    else console.log(`  ${char}  counter ${glyph.counterTexels} texels  ${glyph.px[11]} px at 11  ${glyph.px[96]} px at 96`);
  }
  console.log(`ladder  ${ladder.values.join(' > ')}  ${verdict.pass ? 'ok' : 'FAIL'}${verdict.note ? `  (${verdict.note})` : ''}`);
  if (!verdict.pass) {
    console.log(`  ${verdict.detail}`);
    process.exitCode = 1;
  }
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (invoked) main();
