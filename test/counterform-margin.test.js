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
import {
  INK,
  LABELS,
  PAPER,
  SIGNAL,
  activation,
  contrastRatio,
  controlsLayout,
  focusRing,
  focusStep,
  pick,
  targets44,
  walk,
} from '../showcase/counterform/controls.js';

const SITE = new URL('../showcase/counterform/', import.meta.url);
const atlas = readAtlas(JSON.parse(readFileSync(new URL('assets/atlas.json', SITE), 'utf8')));
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');

const paragraphs = [
  'Reading is the hard part. This column is drawn in the same canvas as everything else, and it is still text: selectable, copyable, and announced by a live region when the chapter changes.',
  'A caret follows the chapter progress and then recedes. Five labels along the margin take a pointer, a keyboard walk, and one focus ring that meets contrast against the ink.',
];

test('the prose column is laid out in GL at reading size', () => {
  const prose = proseLayout(atlas, paragraphs);
  assert.equal(prose.size, 15);
  assert.ok(prose.lineCount >= 5, `the column wraps to ${prose.lineCount} lines`);
  assert.ok(prose.quads.length >= 280, `the column carries ${prose.quads.length} glyph quads`);
  assert.ok(prose.width <= PROSE.maxWidth);
  assert.ok(prose.height > 150);
  for (const quad of prose.quads) {
    assert.ok(quad.w > 0 && quad.h > 0);
    assert.equal(quad.z, PROSE.z);
    assert.ok(quad.u0 >= 0 && quad.u1 <= 1 && quad.v0 >= 0 && quad.v1 <= 1);
  }
});

test('the caret follows progress, recedes, and stops under reduced motion', () => {
  const prose = proseLayout(atlas, paragraphs);
  const start = caretAt(0, prose);
  const middle = caretAt(0.5, prose);
  const end = caretAt(1, prose);
  assert.ok(middle.y < start.y, 'the caret travels down the column');
  assert.ok(end.y < middle.y);
  assert.ok(end.alpha <= start.alpha, 'the caret recedes');
  assert.equal(start.moving, true);
  const still = caretAt(0.8, prose, { reducedMotion: true });
  assert.equal(still.moving, false);
  assert.equal(still.alpha, 0);
  assert.equal(still.y, start.y, 'the caret does not travel');
});

test('the transparent text layer carries the same text and metrics as the GL column', () => {
  const prose = proseLayout(atlas, paragraphs);
  const layer = layerStyle(prose);
  assert.equal(layer.text, paragraphs.join('\n'));
  assert.equal(layer.width, prose.width);
  assert.equal(layer.height, prose.height);
  assert.equal(layer.fontSize, prose.size);
  assert.equal(layer.lineHeight, prose.lineHeight);
  assert.equal(layer.color, 'transparent');
  assert.equal(layer.userSelect, 'text');
  assert.match(main, /text-layer|layerStyle/, 'the page owns the selection layer');
  assert.match(main, /selectstart|selectionchange/, 'selection is tracked, not disabled');
});

test('a character range maps to glyphs and copies as the same text', () => {
  const prose = proseLayout(atlas, paragraphs);
  const range = glyphRange(prose, 0, 12);
  assert.equal(range.length <= 12, true);
  assert.ok(range.length > 0);
  assert.equal(selectedText(prose, 0, 12), paragraphs[0].slice(0, 12));
  assert.equal(selectedText(prose, 0, prose.text.length), prose.text);
  assert.equal(glyphRange(prose, 0, 0).length, 0);
});

test('five GL labels are 44 px targets in document order', () => {
  const boxes = controlsLayout();
  assert.equal(boxes.length, 5);
  assert.deepEqual(boxes.map((box) => box.title), LABELS.map((label) => label.title));
  assert.equal(targets44(boxes), true);
  for (let index = 1; index < boxes.length; index += 1) {
    assert.ok(boxes[index].y > boxes[index - 1].y, 'the walk runs downward');
  }
  assert.equal(pick(boxes, boxes[2].x + 2, boxes[2].y + 2), 2);
  assert.equal(pick(boxes, boxes[2].x - 30, boxes[2].y - 30), -1, 'a click between labels picks nothing');
  assert.equal(pick(boxes, boxes[0].x + 1, boxes[0].y + boxes[0].h - 1), 0);
});

test('the keyboard walk visits the five labels in order and wraps', () => {
  const boxes = controlsLayout();
  assert.deepEqual(walk(boxes, 5), [0, 1, 2, 3, 4]);
  assert.equal(focusStep(4, 1), 0);
  assert.equal(focusStep(0, -1), 4);
  assert.equal(activation(2).chapter, 2);
  assert.equal(activation(2).hash, '#chapter-3');
  assert.equal(activation(9).chapter, 4);
});

test('one focus ring meets contrast and every label is a real document link', () => {
  const boxes = controlsLayout();
  const ring = focusRing(boxes[1]);
  assert.equal(ring.width, 3);
  assert.ok(ring.contrast >= 3, `ring contrast ${ring.contrast}`);
  assert.equal(ring.meets, true);
  assert.ok(contrastRatio(PAPER, INK) >= 4.5, 'text contrast');
  assert.match(main, /focusRing/, 'the ring is drawn');
  for (let index = 1; index <= 5; index += 1) {
    assert.match(html, new RegExp(`href="#chapter-${index}" id="chapter-link-${index}"`), `chapter ${index} is a real link`);
  }
  assert.match(html, /id="stage-box"[^>]*tabindex="0"/, 'the canvas surface takes focus');
  assert.match(main, /aria-current/);
  assert.match(main, /Enter| /);
});
