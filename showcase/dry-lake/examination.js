// The examination's arithmetic, separate from the renderer.
//
// One moment, in Condition, driven by native scroll. The record steps aside for 220 vh (200 svh on
// a phone); the stage's own rect becomes the camera's box, and progress is one cached rect and one
// scroll position. The chips are labels, not controls: each appears at its threshold and stays
// through the pull-back. Under reduced motion the moment is one still at 0.20 with all three chips
// on; nothing travels, and no rAF is requested.

export const STILL_PROGRESS = 0.20;

/** Where the moment is and how far through it, from one rect and one scroll position. */
export function examinationProgress({ top, height, scrollY, viewport }) {
  const centre = scrollY + viewport * 0.5;
  const span = Math.max(1, height - viewport);
  const p = Math.min(1, Math.max(0, (centre - top) / span));
  return { active: centre >= top && centre <= top + height, p };
}

/** The chips visible at a progress, in the condition report's order. */
export function chipsAt(p, thresholds = { A: 0.34, B: 0.56, C: 0.72 }) {
  return Object.entries(thresholds).map(([id, at]) => ({ id, on: p >= at }));
}

/** One still frame for reduced motion: p 0.20 with the three chips on. */
export function reducedMotionFrame() {
  return { p: STILL_PROGRESS, chips: chipsAt(1) };
}

/**
 * The three patches the condition table lists, in object space. The chip's string and the table's
 * size cell are the same record values; this is only where the point sits.
 */
export function patchPoints(record) {
  const MM = 0.001;
  const bezelY = (record.height * MM) / 2 - (record.bezel * MM) / 2 - 10 * MM;
  return {
    A: [-0.0559, bezelY + 0.0559, (record.depth * MM) / 2 + 0.0228],
    B: [-0.0559, bezelY - 0.0559, (record.depth * MM) / 2 + 0.0228],
    C: [(record.width * MM) / 2 - 35 * MM, -(record.height * MM) / 2 + 0.045, (record.depth * MM) / 2 + 0.0268],
  };
}

/** The section's own top, cached by the caller; this only states the reading. */
export function momentTop(element) {
  const box = element.getBoundingClientRect();
  return { top: box.top + window.scrollY, height: box.height };
}
