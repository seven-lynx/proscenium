// Counterform M6: two forms meet, a seam of light crosses the join, and a short
// right-to-left line appears.
//
// The RTL line is the document's: the shell and the twin carry the Hebrew text
// with dir="rtl" and lang="he". The canvas cannot shape bidi (research 02), so
// it draws the documented Latin transliteration instead - never a mirrored
// picture of the DOM line, which would be wrong for the reader.

export const RTL_LINE = Object.freeze({
  text: '\u05e9\u05dc\u05d5\u05dd',
  transliteration: 'shalom',
  dir: 'rtl',
  lang: 'he',
  label: 'A line from right to left, set in the document and transliterated in the canvas.',
});

/** The line as the document carries it: real text, real direction. */
export function rtlLine() {
  return {
    text: RTL_LINE.text,
    dir: RTL_LINE.dir,
    lang: RTL_LINE.lang,
    canvas: RTL_LINE.transliteration,
    canvasIsAscii: /^[\x20-\x7e]+$/.test(RTL_LINE.transliteration),
    shapedBy: 'document',
  };
}

/**
 * The seam of light: position of the crossing, left to right, and its
 * brightness peaking when the two forms are fully joined at t = 0.5.
 */
export function seamAt(t, { from = -420, to = 420 } = {}) {
  const clamped = Math.min(1, Math.max(0, Number(t) || 0));
  return from + (to - from) * clamped;
}

export function seamLight(t) {
  const clamped = Math.min(1, Math.max(0, Number(t) || 0));
  return Math.max(0, 1 - Math.abs(clamped - 0.5) * 2);
}

/** Two forms and the seam where they meet, in world pixels. */
export function joinForms({ left = 'A', right = 'V', gap = 26, z = -3750, size = 420 } = {}) {
  return {
    left: { char: left, x: -size * 0.52 - gap / 2, y: -size * 0.5, z, size },
    right: { char: right, x: gap / 2, y: -size * 0.5, z, size },
    seam: { x: gap / 2, y: 0, z: z + 4, height: size, width: 4 },
    joinAt: gap / 2,
  };
}

/**
 * The transliteration plate: one line, left aligned under the join, drawn only
 * from the ASCII the atlas carries.
 */
export function transliterationPlate({ z = -3700, size = 46 } = {}) {
  return {
    text: RTL_LINE.transliteration,
    x: -180,
    y: -300,
    z,
    size,
    ascii: /^[\x20-\x7e]+$/.test(RTL_LINE.transliteration),
  };
}
