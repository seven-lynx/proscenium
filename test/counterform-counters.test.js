import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

import {
  FLOOR_PX,
  counterAtMidline,
  decodePng,
  ladderVerdict,
  renderedPx,
} from '../showcase/counterform/tools/measure-counters.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const COUNTERS = path.join(ROOT, 'showcase', 'counterform', 'counters.json');

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) value = CRC[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function chunk(type, body) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length, 0);
  const name = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, body])), 0);
  return Buffer.concat([length, name, body, crc]);
}

/** A minimal 8-bit RGBA PNG, filter 0 on every row: enough to prove the decoder. */
function encodePng(width, height, pixel) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 4);
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = pixel(x, y);
      row[1 + x * 4] = r;
      row[2 + x * 4] = g;
      row[3 + x * 4] = b;
      row[4 + x * 4] = a;
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const WHITE = [255, 255, 255, 255];
const TRANSPARENT = [0, 0, 0, 0];

test('the decoder reads an 8-bit RGBA PNG back to its pixels', () => {
  const png = encodePng(4, 3, (x, y) => (x === 1 && y === 2 ? [10, 20, 30, 255] : TRANSPARENT));
  const image = decodePng(png);
  assert.equal(image.width, 4);
  assert.equal(image.height, 3);
  assert.equal(image.channels, 4);
  const at = (1 + 2 * 4) * 4;
  assert.deepEqual([...image.data.subarray(at, at + 4)], [10, 20, 30, 255]);
  assert.throws(() => decodePng(Buffer.from('not a png')), /not a PNG/);
});

test('a counter is the background run between two strokes on the optical midline', () => {
  // A ring: 12 px wide, 12 tall, with a 4 px hole, at x 4..15, y 4..15.
  const png = encodePng(20, 20, (x, y) => {
    const insideRing = x >= 4 && x <= 15 && y >= 4 && y <= 15;
    const inHole = x >= 8 && x <= 11 && y >= 8 && y <= 11;
    return insideRing && !inHole ? WHITE : TRANSPARENT;
  });
  const atlas = decodePng(png);
  const measured = counterAtMidline(atlas, { left: 4, top: 4, right: 15, bottom: 15 });
  assert.ok(measured, 'the ring encloses a counter');
  assert.equal(measured.counterTexels, 4);
  assert.ok(measured.row >= 8 && measured.row <= 11, 'the row with the most strokes crosses the hole');
  assert.equal(measured.strokes, 2);

  const solid = decodePng(encodePng(20, 20, (x, y) => (x >= 4 && x <= 15 && y >= 4 && y <= 15 ? WHITE : TRANSPARENT)));
  assert.equal(counterAtMidline(solid, { left: 4, top: 4, right: 15, bottom: 15 }), null, 'a solid block has no counter');
});

test('the counter is scaled by the size the sheet sets, not by the texture', () => {
  assert.equal(renderedPx(8, 11, 88), 1);
  assert.equal(renderedPx(8, 96, 88), 8.727);
  assert.throws(() => renderedPx(8, 11, 0), /positive/);
});

test('the ladder rule is strictly decreasing and never under the floor', () => {
  assert.equal(ladderVerdict([3.2, 4.1, 5.0]).pass, false, 'widening down the ladder fails');
  assert.equal(ladderVerdict([5.0, 4.1, 3.2]).pass, true);
  assert.equal(ladderVerdict([5.0, 4.1, 3.2]).note, '');
  assert.equal(ladderVerdict([0.9]).pass, false, 'one value under the floor still fails');
  assert.match(ladderVerdict([0.9]).detail, new RegExp(`under ${FLOOR_PX} px`));
  assert.match(ladderVerdict([2.4]).note, /one cut is baked/);
  assert.equal(ladderVerdict([]).pass, false);
});

test('the shipped counters are measured from the shipped atlas', { skip: !existsSync(COUNTERS) && 'run node showcase\\counterform\\tools\\measure-counters.mjs first' }, () => {
  const record = JSON.parse(readFileSync(COUNTERS, 'utf8'));
  assert.ok(record.face.length > 3);
  assert.ok(record.emSize > 0);
  assert.equal(record.atlas.width, 1024);
  assert.match(record.method, /optical midline/);
  assert.ok(record.glyphs.o || record.glyphs.a, 'at least one bowl letter is measured');
  for (const glyph of Object.values(record.glyphs)) {
    if (glyph.counter === null) continue;
    assert.equal(glyph.px[11], renderedPx(glyph.counterTexels, 11, record.emSize));
  }
});
