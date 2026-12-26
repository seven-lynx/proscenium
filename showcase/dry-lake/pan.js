// Dry Lake pan: a wide ground field with heat shimmer above it. The shimmer is
// one screen-space distortion of the ground band, driven by scroll distance, so
// it moves when the page moves and freezes when the page is still. Its strength
// is bounded: a distortion you can measure is one you can keep.

export const PAN_HORIZON = 0.62;
export const SHIMMER_MAX = 0.0035;
export const SHIMMER_BOUND = 0.005;
export const DISTORTION_PASSES = 1;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Scroll velocity (px/s) to a distortion amplitude in normalized UV units. */
export function shimmerStrength(velocity, options = {}) {
  const max = options.max === undefined ? SHIMMER_MAX : clamp(Number(options.max) || 0, 0, SHIMMER_BOUND);
  const v = Number(velocity);
  if (!Number.isFinite(v)) return 0;
  const ramp = clamp(Math.abs(v) / 2400, 0, 1);
  return Number((ramp * max).toFixed(6));
}

/** The exact offset the shader applies, so the bound is a tested fact. */
export function shimmerOffset(x, y, strength, phase = 0) {
  const s = clamp(Number(strength) || 0, 0, SHIMMER_BOUND);
  const ax = Number(x) || 0;
  const ay = Number(y) || 0;
  const ph = Number(phase) || 0;
  const band = clamp((ay - (PAN_HORIZON - 0.2)) / 0.22, 0, 1);
  return s * band * (Math.sin(ay * 80 + ph) + 0.5 * Math.sin(ay * 31 - ax * 17 + ph));
}

/** Ground bands below the horizon: perspective rows, each a little darker. */
export function groundBands(count = 7) {
  const n = Math.max(2, Math.floor(count));
  const bands = [];
  for (let index = 0; index < n; index += 1) {
    const t = (index + 1) / n;
    bands.push({
      y: PAN_HORIZON + (1 - PAN_HORIZON) * t * t,
      alpha: Number((0.04 + 0.10 * t).toFixed(4)),
    });
  }
  return bands;
}

/** One distortion pass, not a chain of them. */
export function passCount() {
  return DISTORTION_PASSES;
}

export function panLayout() {
  return {
    horizon: PAN_HORIZON,
    shimmerMax: SHIMMER_MAX,
    passes: DISTORTION_PASSES,
    ground: groundBands(),
  };
}
