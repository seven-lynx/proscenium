import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { readAtlas } from '../showcase/counterform/atlas.js';
import { layoutText } from '../src/text/index.js';
import { composeChapter } from '../showcase/counterform/layout.js';
import { atlasesFor, cutAtlas, firstFrameAtlas } from '../showcase/counterform/fonts.js';

const SITE = new URL('../showcase/counterform/', import.meta.url);
const data = JSON.parse(readFileSync(new URL('content/specimen.json', SITE), 'utf8'));
const counters = JSON.parse(readFileSync(new URL('counters.json', SITE), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('assets/manifest.json', SITE), 'utf8'));
const main = readFileSync(new URL('main.js', SITE), 'utf8');
const layout = readFileSync(new URL('layout.js', SITE), 'utf8');
const stroke = readFileSync(new URL('stroke.js', SITE), 'utf8');

const atlases = new Map(manifest.assets.map((asset) => [
  asset.id,
  readAtlas(JSON.parse(readFileSync(new URL(asset.metrics.replace('showcase/counterform/', ''), SITE), 'utf8'))),
]));
const display = atlases.get('atlas');

test('the site lays every chapter out through text and through nothing else (W4)', () => {
  assert.doesNotMatch(main, /layoutGlyphs/, 'the fixed-advance layout is gone from the page');
  assert.doesNotMatch(main, /from '\.\/type|type\/index\.js/, 'the page does not import type');
  assert.match(main, /from '\.\.\/\.\.\/src\/text\/index\.js'/, 'the page imports text');
  assert.match(main, /layoutText\(atlas, value, options\)/);
  assert.match(layout, /layouts\(idAtlas|\blayouts\(/, 'every chapter is laid out through the same call');
  assert.doesNotMatch(layout, /layoutGlyphs/);
  // The old field of receding glyphs is not on the page either: v3 keeps the sheet still.
  assert.doesNotMatch(main, /fieldGlyphs|resolveAt/, 'no receding field remains');
  assert.match(stroke, /fieldGlyphs/, 'the old module keeps its own record, but the page does not use it');
});

test('the site measures i and W with different advances from the shipped display master', () => {
  const layoutOf = layoutText(display, 'iiiiWWWW', { size: 40, letterSpacing: 0 });
  assert.equal(layoutOf.count, 8);
  const x = layoutOf.glyphs.map((glyph) => glyph.x);
  const iAdvance = x[1] - x[0];
  const wAdvance = x[5] - x[4];
  assert.ok(iAdvance > 0 && wAdvance > 0);
  assert.notEqual(iAdvance.toFixed(3), wAdvance.toFixed(3), 'i and W do not share a cell');
  assert.ok(wAdvance > iAdvance * 2.5, `W advances ${wAdvance.toFixed(2)} px against i's ${iAdvance.toFixed(2)}`);
  const widths = layoutOf.glyphs.map((glyph) => glyph.w);
  assert.ok(widths[0] < widths[4] * 0.5, 'the i is narrower than the W');
});

test('a glyph is a box from the atlas, not a fixed cell', () => {
  const one = layoutText(display, 'o', { size: 96 });
  const glyph = one.glyphs[0];
  assert.ok(glyph.u1 > glyph.u0 && glyph.v1 > glyph.v0, 'the quad carries a real atlas rectangle');
  const advance = display.glyphs.find((entry) => entry.unicode === 'o'.codePointAt(0)).advance;
  assert.ok(Math.abs(glyph.w - (advance - 2)) < 6, 'the drawn width follows the atlas advance, not 0.6 em');
  assert.ok(glyph.w < display.metrics.emSize * 0.9, 'the letter is not a full-width cell');
});

test('the cover draws its wordmark from the display master and the labels from the text master', () => {
  assert.equal(firstFrameAtlas()[0], 'atlas');
  assert.deepEqual(atlasesFor(4), ['atlas-hebrew', 'atlas-text']);
  const composed = composeChapter({
    data,
    layouts: (id, value, options) => (atlases.has(id) ? layoutText(atlases.get(id), value, options) : null),
    chapter: 0,
    viewport: 'desktop',
    state: {},
    counters,
  });
  const wordmark = composed.blocks.find((block) => block.role === 'wordmark');
  assert.ok(wordmark, 'the masthead is a block');
  assert.ok(wordmark.size > 100, `the fit produced ${wordmark.size.toFixed(1)} px`);
  assert.ok(composed.glyphs.some((glyph) => glyph.atlas === 'atlas'));
  assert.ok(composed.glyphs.some((glyph) => glyph.atlas === 'atlas-text'));
  assert.equal(cutAtlas(800).id, 'atlas-cut-800');
});
