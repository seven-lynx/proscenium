// Row H: the glyph boxes of chapter 3, compared as boxes.
//
// The v1 fixture is the collision the pixel formulations could not name, composed from the v1
// checkout itself; the v3 fixture is the same chapter after the rebuild. A bitmap cannot tell a
// deliberate ligature from a collision, so the row reads the text layer the composition already
// carries. The synthetic pair is the red control: two boxes 2 px into one another, which is
// 8.33 percent of the smaller box at 24 px and clears the 8 percent line by design.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { glyphOverlapRow } from '../tools/review-site.mjs';

const RATIO = 0.08;
const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

function fixture(name) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}

test('the v1 chapter-3 quad set is red and names the A pair', () => {
  const set = fixture('glyph-quads-v1.json');
  assert.ok(set.quads.length >= 10, `the v1 fixture names ${set.quads.length} quads`);
  const row = glyphOverlapRow(set.quads, { ratio: RATIO });
  assert.equal(row.pass, false, 'the v1 collision is named');
  assert.ok(row.pairs >= 1, `${row.pairs} pair(s) at or above the ratio`);
  assert.ok(row.worst, 'the row names a worst pair');
  assert.ok(row.worst.chars.includes('A'), `the worst pair carries an A: ${row.worst.chars}`);
  assert.ok(row.worst.share >= RATIO, `the worst share ${row.worst.share} clears ${RATIO}`);
  assert.match(row.detail, /A/);
});

test('the v3 chapter-3 quad set is green', () => {
  const set = fixture('glyph-quads-v3.json');
  assert.ok(set.quads.length >= 30, `the v3 fixture names ${set.quads.length} quads`);
  const row = glyphOverlapRow(set.quads, { ratio: RATIO });
  assert.equal(row.pass, true, row.detail || 'no pair at or above the ratio');
  assert.equal(row.pairs, 0);
});

test('a synthetic pair 2 px into one another is red', () => {
  const row = glyphOverlapRow([
    { char: 'x', x: 0, y: 0, w: 24, h: 24 },
    { char: 'y', x: 22, y: 0, w: 24, h: 24 },
  ], { ratio: RATIO });
  assert.equal(row.pass, false);
  assert.equal(row.pairs, 1);
  assert.equal(row.worst.chars, 'x/y');
  assert.equal(Number(row.worst.share.toFixed(4)), 0.0833);
});

test('a pair that touches at one edge is green', () => {
  const row = glyphOverlapRow([
    { char: 'x', x: 0, y: 0, w: 24, h: 24 },
    { char: 'y', x: 24, y: 0, w: 24, h: 24 },
  ], { ratio: RATIO });
  assert.equal(row.pass, true);
  assert.equal(row.pairs, 0);
});

test('the row rejects a malformed box instead of guessing', () => {
  assert.throws(() => glyphOverlapRow([{ char: 'x', x: 0, y: 0, w: -1, h: 24 }], { ratio: RATIO }), /box/);
});

test('verify-site prints row H for Counterform with a verdict', () => {
  const result = spawnSync(process.execPath, [
    path.join(ROOT, 'tools', 'verify-site.mjs'),
    '--check', 'counterform',
    '--row', 'glyph-overlap',
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /glyph-overlap/);
  assert.match(result.stdout, /ok$/m);
});
