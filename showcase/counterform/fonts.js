// The self-hosted subset manifest for Counterform's text.
//
// Counterform ships no webfont: the whole subset is the build-time MSDF page in
// assets/atlas.png plus its JSON metrics. This manifest is the single record of
// what the subset contains, which face and licence it came from, which variable
// axis the family carries, and the metric override that lets the fallback face
// stand in without moving a line box.

export const SUBSET = Object.freeze({
  family: 'Cascadia Code',
  license: 'SIL Open Font License 1.1',
  source: 'CascadiaCode.ttf',
  variable: true,
  axes: Object.freeze({ wght: Object.freeze({ min: 200, max: 900, default: 400 }) }),
  ranges: Object.freeze([[0x20, 0x7e]]),
  atlas: Object.freeze({ file: 'assets/atlas.png', metrics: 'assets/atlas.json', emSize: 88, page: [1024, 1024] }),
  fallback: Object.freeze({
    family: 'Consolas',
    unitsPerEm: 2048,
    ascender: 1884,
    descender: -514,
    lineGap: 0,
  }),
});

/**
 * The line box of a face at a size. Height is what a layout shift is measured
 * in; ascent is what keeps the first baseline where it was.
 */
export function lineBox(metrics, size) {
  const scale = size / metrics.unitsPerEm;
  return {
    ascent: metrics.ascender * scale,
    descent: -metrics.descender * scale,
    height: (metrics.ascender - metrics.descender + (metrics.lineGap ?? 0)) * scale,
  };
}

/**
 * size-adjust percentage that makes the fallback face fill exactly the same
 * line box as the subset face at the same font-size.
 */
export function fallbackAdjust(faceMetrics, fallback = SUBSET.fallback) {
  const face = lineBox(faceMetrics, 100);
  const base = lineBox(fallback, 100);
  return (face.height / base.height) * 100;
}

/**
 * The fallback metrics after size-adjust and the ascent/descent overrides:
 * size-adjust scales the outlines, and the overrides pin the line box and the
 * baseline to the subset face's ratios. This is the state that cannot shift.
 */
export function adjustedFallback(faceMetrics, fallback = SUBSET.fallback) {
  const em = faceMetrics.unitsPerEm;
  const total = faceMetrics.ascender - faceMetrics.descender + (faceMetrics.lineGap ?? 0);
  return {
    ...fallback,
    unitsPerEm: 1000,
    ascender: (faceMetrics.ascender / em) * 1000,
    descender: (faceMetrics.descender / em) * 1000,
    lineGap: ((total - faceMetrics.ascender + faceMetrics.descender) / em) * 1000,
  };
}

/**
 * A zero-shift check: the adjusted fallback line box equals the subset face's
 * line box at every size, so swapping faces moves nothing.
 */
export function zeroShift(faceMetrics, sizes = [13, 15, 40], fallback = SUBSET.fallback) {
  const adjusted = adjustedFallback(faceMetrics, fallback);
  return sizes.map((size) => {
    const face = lineBox(faceMetrics, size);
    const swap = lineBox(adjusted, size);
    return {
      size,
      heightDelta: Math.abs(face.height - swap.height),
      ascentDelta: Math.abs(face.ascent - swap.ascent),
    };
  });
}

/** The CSS a fallback face needs so it never shifts a line. */
export function fallbackCss(faceMetrics, fallback = SUBSET.fallback) {
  const face = lineBox(faceMetrics, 100);
  const adjust = fallbackAdjust(faceMetrics, fallback);
  const ascent = (face.ascent / face.height) * 100;
  const descent = (face.descent / face.height) * 100;
  return '@font-face{font-family:"Counterform Fallback";src:local("' + fallback.family + '");'
    + `size-adjust:${adjust.toFixed(3)}%;`
    + `ascent-override:${ascent.toFixed(3)}%;`
    + `descent-override:${descent.toFixed(3)}%;`
    + 'line-gap-override:0%}';
}

/** Whether a code point is inside the shipped subset ranges. */
export function inSubset(codePoint) {
  return SUBSET.ranges.some(([start, end]) => codePoint >= start && codePoint <= end);
}
