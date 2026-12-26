// Counterform v3 V5: one layout object for the reading column and the selection layer.
//
// The column is drawn in GL and read by the browser: a transparent DOM layer with the same text,
// the same measure and the same line height sits exactly over the quads, so selection and copy are
// the document's own. Both sides read this module, which is why the box equality in the test is a
// fact about one object rather than two numbers that happen to agree.
//
// v3 dropped the travelling caret: nothing moves at rest beside a column being read, and the
// direction's motion table has no entry for one.

import { layoutText } from '../../src/text/index.js';

/** The desktop default: seventeen on twenty-eight, 30 em. The phone and the stepper pass their own. */
export const PROSE = Object.freeze({
  size: 17,
  leading: 28,
  maxWidth: 510,
  x: 320,
  top: 272,
  z: 0,
});

/**
 * Lay the paragraphs out as one wrapped column. `layoutText` supplies the deterministic breaks and
 * the quads; the paragraph boundaries are kept so the DOM layer reproduces them exactly.
 */
export function proseLayout(atlas, paragraphs, options = {}) {
  const config = { ...PROSE, ...options };
  const text = paragraphs.join('\n');
  const layout = layoutText(atlas, text, {
    size: config.size,
    maxWidth: config.maxWidth,
    lineHeight: config.leading / config.size,
    align: 'left',
  });
  return {
    layout,
    paragraphs: [...paragraphs],
    text,
    size: config.size,
    lineHeight: layout.lineHeight,
    leading: config.leading,
    width: layout.maxWidth,
    inkWidth: layout.width,
    height: layout.lineCount * layout.lineHeight,
    lineCount: layout.lineCount,
    x: config.x,
    top: config.top,
    quads: layout.glyphs.map((glyph) => ({
      char: glyph.char,
      x: config.x + glyph.x,
      y: config.top + (layout.lineCount * layout.lineHeight) - glyph.y - glyph.h,
      w: glyph.w,
      h: glyph.h,
      u0: glyph.u0,
      v0: glyph.v0,
      u1: glyph.u1,
      v1: glyph.v1,
    })),
  };
}

/**
 * The caret is gone. A column a reader is following must not travel, and v3 removed the only
 * motion the column had. The function stays because the page still asks for its state in one
 * place, and the answer is always "nothing moves".
 */
export function caretAt() {
  return { x: 0, y: 0, width: 0, height: 0, alpha: 0, moving: false };
}

/** Glyph indices covered by a character range, for a selection highlight. */
export function glyphRange(prose, start, end) {
  const indices = [];
  let index = 0;
  for (const quad of prose.quads) {
    if (quad.char === '\n') continue;
    if (index >= start && index < end) indices.push(quad);
    index += 1;
  }
  return indices;
}

/** The text a copy of a character range yields. */
export function selectedText(prose, start, end) {
  return prose.text.slice(start, end);
}

/**
 * The transparent DOM layer over the GL column: same box, same width, same line height, same text.
 * `color: transparent` keeps the text real for selection and copy while the canvas supplies the
 * visible glyphs.
 */
export function layerStyle(column) {
  return {
    left: column.x,
    top: column.top,
    width: Math.round(column.width),
    height: Math.round(column.height),
    fontFamily: '"Newsreader", Georgia, serif',
    fontSize: column.size,
    lineHeight: column.leading,
    letterSpacing: 0,
    color: 'transparent',
    userSelect: 'text',
    text: column.text ?? '',
  };
}
