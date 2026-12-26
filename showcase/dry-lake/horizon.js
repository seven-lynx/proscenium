// Dry Lake horizon: one line at mid-height that takes a small tilt from scroll
// velocity and settles in 140 ms. The settle is the toolkit spring, critically
// damped, so it cannot overshoot at 60 or 120 Hz pacing. Under reduced motion
// the line is level and stays level.

import { springSettings, stepSpring } from '../../src/spring/index.js';

export const MAX_TILT_DEG = 1.2;
export const SETTLE_MS = 140;
export const DEG = Math.PI / 180;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Velocity (px/s) to a tilt in degrees. Downward scroll tips the line a
 * fraction; the cap keeps the horizon a horizon.
 */
export function tiltTarget(velocity, options = {}) {
  const scale = options.scale === undefined ? 0.12 : Number(options.scale);
  const max = options.maxDeg === undefined ? MAX_TILT_DEG : Math.abs(Number(options.maxDeg));
  const v = Number(velocity);
  if (!Number.isFinite(v)) return 0;
  return clamp(v * scale, -max, max);
}

export function createHorizon(options = {}) {
  const reducedMotion = options.reducedMotion === true;
  const settings = springSettings({
    settleTime: SETTLE_MS / 1000,
    epsilon: 1e-3,
    reducedMotion,
  });
  let state = { value: 0, velocity: 0 };

  return {
    get value() {
      return state.value;
    },
    get velocity() {
      return state.velocity;
    },
    get moving() {
      return !reducedMotion && (Math.abs(state.value) > 0.0005 || Math.abs(state.velocity) > 0.0005);
    },
    step(dt, target) {
      if (reducedMotion) {
        state = { value: 0, velocity: 0 };
        return 0;
      }
      state = stepSpring(state, clamp(Number(target) || 0, -MAX_TILT_DEG, MAX_TILT_DEG), dt, settings);
      return state.value;
    },
    reset() {
      state = { value: 0, velocity: 0 };
    },
  };
}

/**
 * Degrees to the normalized rise a fragment shader adds across the viewport.
 * One definition, so the document and the canvas agree on the slope.
 */
export function tiltSlope(degrees) {
  return Math.tan(clamp(Number(degrees) || 0, -MAX_TILT_DEG, MAX_TILT_DEG) * DEG);
}
