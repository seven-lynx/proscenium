// Dry Lake mirage: the horizon duplicates and inverts above itself, and the
// water grey appears for the only time. The band is analytic, so it has no
// texture seam at either viewport edge; it meets the real horizon exactly and
// fades at its far edge. Under reduced motion there is no mirage: the poster is
// the plain horizon.

export const MIRAGE_HORIZON = 0.52;
export const MIRAGE_DEPTH = 0.12;
export const MIRAGE_SCENE = 3;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** The inverted copy of a point below the horizon, reflected about the seam. */
export function mirrorCoord(y, seam = MIRAGE_HORIZON) {
  const s = clamp(Number(seam) || 0, 0, 1);
  return clamp(2 * s - (Number(y) || 0), 0, 1);
}

/** The band the inverted copy occupies, top to seam. */
export function mirageBand(seam = MIRAGE_HORIZON, depth = MIRAGE_DEPTH) {
  const s = clamp(Number(seam) || 0, 0, 1);
  const d = clamp(Number(depth) || 0, 0, s);
  return { top: Number((s - d).toFixed(6)), seam: s, depth: d, height: d };
}

/** Water grey is a chapter, not a palette: it mixes only on the mirage scene. */
export function waterMix(sceneIndex) {
  const index = Number(sceneIndex);
  if (!Number.isFinite(index)) return 0;
  return Math.floor(clamp(index, 0, 4) + 0.0001) === MIRAGE_SCENE ? 1 : 0;
}

/**
 * The shader's band weight at one vertical position: zero above the band, and
 * one from a hairline inside its top down to the seam, so the copy meets the
 * real ground without a step.
 */
export function bandWeight(y, seam = MIRAGE_HORIZON, depth = MIRAGE_DEPTH) {
  const band = mirageBand(seam, depth);
  const v = Number(y);
  if (!Number.isFinite(v) || v > band.seam || v < band.top) return 0;
  const ramp = (v - band.top) / 0.03;
  return Number(Math.min(1, Math.max(0, ramp)).toFixed(6));
}

