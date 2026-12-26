// Counterform M7: a column of prose drawn in GL at reading size, with a caret
// that follows progress and then recedes.
//
// The prose is the document's: the paragraphs are read from the shell, laid out
// against the atlas in CSS pixels, and a transparent DOM layer with the same
// text and metrics sits over the quads so selection and copy are the browser's
// own. This module is the geometry both sides read, so a test can hold them
// together.

import { layoutFor } from './atlas.js';

export const PROSE = Object.freeze({
  size: 15,
  lineHeight: 1.65,
  maxWidth: 520,
  x: -260,
  y: 300,
  z: -5000,
});

/**
 * Lay the paragraphs out as one wrapped column. `layoutText` supplies the
 * deterministic line breaks and quads; the paragraph boundaries are kept so
 * the DOM layer can reproduce them exactly.
 */
export function proseLayout(atlas, paragraphs, options = {}) {
  const config = { ...PROSE, ...options };
  const text = paragraphs.join('\n');
  const layout = layoutFor(atlas, text, {
    size: config.size,
    maxWidth: config.maxWidth,
    lineHeight: config.lineHeight,
    align: 'left',
  });
  return {
    layout,
    paragraphs: [...paragraphs],
    text,
    size: config.size,
    lineHeight: layout.lineHeight,
    width: layout.width,
    height: layout.height,
    lineCount: layout.lineCount,
    quads: layout.glyphs.map((glyph) => ({
      char: glyph.char,
      x: config.x + glyph.x,
      y: config.y + glyph.y,
      z: config.z,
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
 * The caret follows the chapter's progress down the column, then recedes once
 * the column is read. Under reduced motion it does not travel at all.
 */
export function caretAt(progress, prose, { reducedMotion = false, recede = 1 } = {}) {
  const clamped = Math.min(1, Math.max(0, Number(progress) || 0));
  const travel = reducedMotion ? 0 : prose.height * clamped;
  const fade = reducedMotion ? 0 : Math.max(0, Math.min(1, 1 - clamped * recede));
  return {
    x: prose.width + 8,
    y: PROSE.y - travel,
    height: prose.lineHeight,
    width: 2,
    alpha: 0.9 * fade,
    moving: !reducedMotion,
  };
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
 * The transparent DOM layer over the GL column: same width, same line height,
 * same text. `color: transparent` keeps the text real for selection and copy
 * while the canvas supplies the visible glyphs.
 */
export function layerStyle(prose, origin = { left: 24, top: 120 }) {
  return {
    left: origin.left,
    top: origin.top,
    width: prose.width,
    height: prose.height,
    fontFamily: '"Cascadia Code", Consolas, monospace',
    fontSize: prose.size,
    lineHeight: prose.lineHeight,
    letterSpacing: 0,
    color: 'transparent',
    userSelect: 'text',
    text: prose.paragraphs.join('\n'),
  };
}
