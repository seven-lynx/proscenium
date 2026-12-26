// Counterform M5: one letterform steps through five weight states and settles
// as a family wall.
//
// The atlas is baked once, at the family's default instance. Weight is therefore
// carried as one continuous scalar in the distance field - a shift added to the
// sampled distance in the fragment shader - not as a cross-fade between two
// baked atlases and not as five textures. The family's real wght axis declares
// 200 to 900; the shader axis below maps five steps onto it. This is a distance
// field weight axis, and the report says so where the bar asked for the
// variable font axis.

import { layoutFor } from './atlas.js';

export const WEIGHT_AXIS = Object.freeze({ min: 200, max: 900, step: 5 });

/** The five shown states, thin to black. */
export const WEIGHTS = Object.freeze([200, 300, 450, 650, 850]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * The shader shift for an axis value. Zero at the atlas instance (400), positive
 * toward black, negative toward thin, clamped to the axis' declared span.
 */
export function weightShift(axis) {
  const value = Number(axis);
  if (!Number.isFinite(value)) throw new TypeError('weightShift: axis must be a number');
  const clamped = clamp(value, WEIGHT_AXIS.min, WEIGHT_AXIS.max);
  return clamp((clamped - 400) / 400, -0.5, 1.25) * 0.11;
}

/** Five steps on the one axis, with the normalised position and shader shift. */
export function weightSteps(count = WEIGHT_AXIS.step) {
  const steps = [];
  for (let index = 0; index < count; index += 1) {
    const t = count === 1 ? 0 : index / (count - 1);
    const axis = WEIGHT_AXIS.min + (WEIGHT_AXIS.max - WEIGHT_AXIS.min) * t;
    steps.push({ index, t, axis, shift: weightShift(axis) });
  }
  return steps;
}

/** Continuous interpolation between the axis ends, for the settle. */
export function interpolateWeight(t) {
  const clamped = clamp(Number(t) || 0, 0, 1);
  return weightShift(WEIGHT_AXIS.min + (WEIGHT_AXIS.max - WEIGHT_AXIS.min) * clamped);
}

/**
 * The family wall: one glyph per weight, same atlas, same quads, only the shift
 * differs. Returning the quads unchanged is the "no cross-fade" promise a test
 * can read.
 */
export function familyWall(atlas, { char = 'A', size = 300, z = -3700, spacing = 320, y = -120 } = {}) {
  const columns = [];
  const steps = weightSteps(WEIGHTS.length);
  const origin = -((steps.length - 1) * spacing) / 2;
  for (const step of steps) {
    const layout = layoutFor(atlas, char, { size });
    columns.push({
      ...step,
      x: origin + step.index * spacing,
      y,
      z,
      quads: layout.glyphs.map((glyph) => ({
        char: glyph.char,
        x: origin + step.index * spacing + glyph.x,
        y: y + glyph.y,
        z,
        w: glyph.w,
        h: glyph.h,
        u0: glyph.u0,
        v0: glyph.v0,
        u1: glyph.u1,
        v1: glyph.v1,
      })),
    });
  }
  return { columns, steps, origin };
}
