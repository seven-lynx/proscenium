import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { readAtlas } from '../showcase/counterform/atlas.js';
import {
  PROSE,
  caretAt,
  glyphRange,
  layerStyle,
  proseLayout,
  selectedText,
} from '../showcase/counterform/margin.js';

const SITE = new URL('../showcase/counterform/', import.meta.url);
const atlas = readAtlas(JSON.parse(readFileSync(new URL('assets/atlas-text.json', SITE), 'utf8')));
const data = JSON.parse(readFileSync(new URL('content/specimen.json', SITE), 'utf8'));
const main = readFileSync(new URL('main.js', SITE), 'utf8');

const paragraphs = data.chapters[3].body;

test('the prose column is laid out in GL at reading size', () => {
  const prose = proseLayout(atlas, paragraphs);
  assert.equal(prose.size, 17);
  assert.equal(prose.leading, 28);
  assert.equal(prose.width, PROSE.maxWidth);
  assert.ok(prose.lineCount >= 8, `the column wraps to ${prose.lineCount} lines`);
  assert.ok(prose.quads.length >= 400, `the column carries ${prose.quads.length} glyph quads`);
  assert.ok(prose.inkWidth <= PROSE.maxWidth);
  assert.ok(prose.height > 200);
  for (const quad of prose.quads) {
    assert.ok(quad.w > 0 && quad.h > 0);
    assert.ok(quad.u0 >= 0 && quad.u1 <= 1 && quad.v0 >= 0 && quad.v1 <= 1);
  }
});

test('the caret is gone: nothing moves beside a column being read', () => {
  const still = caretAt(0.8, proseLayout(atlas, paragraphs));
  assert.equal(still.alpha, 0);
  assert.equal(still.moving, false);
  assert.doesNotMatch(main, /caretAt\(|selectionRects.*caret/);
});

test('the selection layer is the same box, width and leading as the drawn column (V5)', () => {
  for (const [maxWidth, leading] of [[425, 28], [510, 28], [612, 28]]) {
    const prose = proseLayout(atlas, paragraphs, { maxWidth });
    const layer = layerStyle({
      x: prose.x,
      top: prose.top,
      width: prose.width,
      height: prose.height,
      size: prose.size,
      leading: prose.leading,
      text: prose.text,
    });
    assert.equal(layer.width, Math.round(prose.width));
    assert.equal(layer.height, Math.round(prose.height));
    assert.equal(layer.fontSize, prose.size);
    assert.equal(layer.lineHeight, prose.leading);
    assert.equal(layer.left, prose.x);
    assert.equal(layer.top, prose.top);
    assert.match(layer.fontFamily, /Newsreader/);
    assert.equal(layer.text, paragraphs.join('\n'));
  }
  assert.match(main, /layerStyle/, 'the page owns the selection layer');
  assert.match(main, /text-layer/);
});

test('a character range selects the same characters the copy yields', () => {
  const prose = proseLayout(atlas, paragraphs);
  const range = glyphRange(prose, 0, 12);
  assert.equal(range.length, 12);
  assert.equal(selectedText(prose, 0, 12), paragraphs[0].slice(0, 12));
  assert.equal(selectedText(prose, 0, prose.text.length), prose.text);
  assert.equal(glyphRange(prose, 0, 0).length, 0);
});

test('the margin note counts what the layout holds', () => {
  const prose = proseLayout(atlas, paragraphs, { maxWidth: 510 });
  const chars = paragraphs.reduce((sum, paragraph) => sum + paragraph.replace(/\s+/g, ' ').trim().length, 0);
  assert.ok(chars > 600, `${chars} characters`);
  assert.equal(prose.width, 510);
  assert.ok(prose.lineCount * prose.leading === prose.height);
});
