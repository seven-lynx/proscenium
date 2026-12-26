// Dry Lake motion: there is no idle loop and no ambient drift. Under reduced
// motion the page is one still frame per chapter, chosen at selection, with no
// scroll-linked motion at all. The pause control stops the drawing by hand and
// reports its state with aria-pressed.

export const CHAPTER_COUNT = 5;
export const SETTLE_MS = 140;
export const CONTROL_EASE_MS = 180;

/**
 * The whole motion contract for one visitor, in one object. `idleRaf` is zero in
 * every mode: the loop only runs while something is actually moving.
 */
export function motionPolicy(options = {}) {
  const reducedMotion = options.reducedMotion === true;
  const paused = options.paused === true;
  return {
    reducedMotion,
    paused,
    idleRaf: 0,
    scrollLinked: !reducedMotion && !paused,
    posters: reducedMotion ? CHAPTER_COUNT : 0,
    travel: false,
    settleMs: reducedMotion ? 0 : SETTLE_MS,
    controlEaseMs: reducedMotion ? 0 : CONTROL_EASE_MS,
    pauseControl: true,
  };
}

/** The static frame for a chapter: level horizon, no shimmer, no panel. */
export function posterFor(index) {
  const chapter = Math.min(CHAPTER_COUNT - 1, Math.max(0, Math.floor(Number(index) || 0)));
  return {
    chapter,
    scene: chapter,
    tilt: 0,
    shimmer: 0,
    phase: 0,
    panel: 0,
    dim: chapter === CHAPTER_COUNT - 1 ? 1 : 0,
  };
}

export function pauseState(pressed) {
  const on = pressed === true;
  return {
    pressed: on,
    label: on ? 'Resume drawing' : 'Pause drawing',
    ariaPressed: on ? 'true' : 'false',
  };
}
