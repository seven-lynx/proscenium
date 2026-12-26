// Opt-in wheel normalization shared by the scroll modules and the shipped sites: one event's
// deltaMode is read per event, a line is 40 CSS px, a page is the scroll port, one event is
// clamped to 200 px, and a ctrl-wheel is a pinch-zoom rather than a scroll.
//
// The 40 px line is the constant the long-lived normalizeWheel vendor code has carried since
// 2015, and this repo measured one Chromium notch at 100 px against 120 px for a three-line
// notch (reports\2026-12-25-proscenium-research-16-scroll-wheel-input.md). Proscenium used 16 px
// per line, which is a 2.5x cross-browser gap in the same page; this module replaces it.

export const WHEEL_LINE_PX = 40;
export const WHEEL_PAGE_PX = 800;
export const WHEEL_CLAMP_PX = 200;

/** Clamp one event's pixel travel, keeping its sign. */
export function clampWheelPixels(delta) {
  const value = Number(delta);
  if (!Number.isFinite(value)) return 0;
  return Math.min(WHEEL_CLAMP_PX, Math.max(-WHEEL_CLAMP_PX, value));
}

/**
 * One wheel event as clamped CSS pixels per axis, or null for a pinch-zoom. `viewport` is the
 * scroll port height, used for a page-mode delta when the caller has one; `linePx` and `pagePx`
 * stay overridable so a module with its own convention can keep it and say so.
 */
export function normalizeWheel(event, options = {}) {
  if (!event) return null;
  if (event.ctrlKey === true) return null;
  const { viewport = WHEEL_PAGE_PX, linePx = WHEEL_LINE_PX, pagePx = WHEEL_PAGE_PX } = options;
  const mode = Number(event.deltaMode) || 0;
  const height = Number(viewport);
  const scale = mode === 1
    ? linePx
    : mode === 2
      ? (Number.isFinite(height) && height > 0 ? height : pagePx)
      : 1;
  return {
    mode,
    x: clampWheelPixels((Number(event.deltaX) || 0) * scale),
    y: clampWheelPixels((Number(event.deltaY) || 0) * scale),
  };
}
