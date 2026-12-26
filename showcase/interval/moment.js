// The moment, as arithmetic a test can hold: one 1600 ms sequence on a first arrival, the figure
// written inside 1120 ms, the plates returning in 300 ms, and nothing at all under reduced motion.

export const MOMENT = Object.freeze({
  leave: 120,
  seam: 240,
  write: 1120,
  hold: 1600,
  plates: 300,
  stagger: 96,
  reduced: 120,
  repeat: 756,
  first: 2356,
});

/** The tune's total length from the press: the first arrival is longer by the moment. */
export function tuneLength({ firstArrival = false, reduced = false } = {}) {
  if (reduced) return MOMENT.reduced;
  return firstArrival ? MOMENT.first : MOMENT.repeat;
}

/** The writing progress for a time since the press; 0 before the moment opens at 360 ms. */
export function writingAt(ms) {
  const start = MOMENT.leave + MOMENT.seam;
  return Math.max(0, Math.min(1, (Number(ms) - start) / MOMENT.write));
}

/** The moment is open from 360 ms to 1960 ms on a first arrival. */
export function momentOpen(ms) {
  const start = MOMENT.leave + MOMENT.seam;
  return Number(ms) >= start && Number(ms) < start + MOMENT.hold;
}

/** Sixty hairlines, stamped left to right; the last one lands at the end of the write. */
export function hairlinesAt(ms) {
  return Math.round(writingAt(ms) * 60);
}

/** The station's figure, as the field's mode index. The log is a composite of all four. */
export const FIGURES = Object.freeze({ one: 0, two: 1, three: 2, four: 3, log: 4 });

export function figureFor(id) {
  return FIGURES[id] ?? FIGURES.log;
}

/** The tier ladder's first lever is grain resolution: half the samples before anything else. */
export function grainScale(tier) {
  return tier === 'low' ? 0.5 : 1;
}

/** The waterfall's lean in CSS pixels over a field of `width`, from 0.09 Hz over 0.5 Hz. */
export function leanPixels(width, leanHz = 0.09, span = 0.5) {
  return (leanHz / span) * Number(width);
}

/** The moment's test rows (a) and (c), as numbers the review can compare against. */
export function momentTest({ framesOver33 = [], settledAt = 0 } = {}) {
  return {
    worstFrame: framesOver33.length ? Math.max(...framesOver33) : 0,
    settledWithin120: Math.abs(settledAt - MOMENT.hold) <= 120,
  };
}
