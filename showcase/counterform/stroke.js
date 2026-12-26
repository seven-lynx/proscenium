// Counterform M3: hundreds of glyph quads recede past the camera and resolve
// from outline to fill. Each cell is a real atlas layout, scaled by its distance
// so it stays 40 CSS px on screen at the focal plane; the resolve value is the
// only thing the shader mixes, so outline and fill are one draw, not a crossfade
// of two pictures.

import { glyphQuads, layoutFor } from './atlas.js';

// The focal plane is where the viewport maps one world unit to one CSS pixel:
// 450 px half-height at a 46 degree vertical field of view is 1060 px away.
export const CAMERA_Z = 2000;
export const FOCAL_DISTANCE = 450 / Math.tan((46 * Math.PI) / 360);
export const FOCAL_Z = CAMERA_Z - FOCAL_DISTANCE;
export const FIELD = Object.freeze({
  columns: 10,
  rows: 12,
  zStart: -2400,
  zStep: -520,
  spreadX: 132,
  spreadY: 128,
  size: 40,
  seed: 7,
});

const POOL = 'COUNTERFORMabcdefghijkmnopqrstuvwxyz0123456789';

const clamp01 = (value) => Math.min(1, Math.max(0, value));

/**
 * The scale that keeps a glyph's apparent size constant away from the focal
 * plane. One world unit is one pixel at the focal plane, so a 40 px glyph at a
 * greater depth must grow by the depth ratio to stay 40 px on screen.
 */
export function apparentScale(z, focalZ = FOCAL_Z, cameraZ = CAMERA_Z) {
  const focalDistance = cameraZ - focalZ;
  const distance = cameraZ - z;
  if (!(distance > 0)) throw new RangeError('apparentScale: the quad is behind the camera');
  return distance / focalDistance;
}

/** Outline (0) to fill (1) as a glyph arrives from the far end of the field. */
export function resolveAt(z, zStart = FIELD.zStart, zStep = FIELD.zStep, rows = FIELD.rows, columns = FIELD.columns) {
  const zEnd = zStart + zStep * (columns - 1);
  return clamp01(1 - (z - zStart) / (zEnd - zStart));
}

/**
 * Build the whole field as world-space glyph quads. Deterministic: the same
 * atlas and options return the same quads, character for character.
 */
export function fieldGlyphs(atlas, options = {}) {
  const config = { ...FIELD, ...options };
  const quads = [];
  let seed = config.seed >>> 0;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let column = 0; column < config.columns; column += 1) {
    for (let row = 0; row < config.rows; row += 1) {
      const char = POOL[Math.floor(random() * POOL.length)];
      const tail = POOL[Math.floor(random() * POOL.length)] + POOL[Math.floor(random() * POOL.length)];
      const layout = layoutFor(atlas, char + tail, { size: config.size });
      const z = config.zStart + column * config.zStep;
      const scale = apparentScale(z);
      const x = ((row - (config.rows - 1) / 2) * config.spreadX + (column % 2 === 0 ? 18 : -18)) * scale;
      const y = ((column % 4) - 1.5) * config.spreadY * scale;
      const resolve = resolveAt(z, config.zStart, config.zStep, config.rows, config.columns);
      for (const quad of glyphQuads(layout, { x, y, z, scale })) {
        quads.push({ ...quad, resolve, column, row });
      }
    }
  }
  return quads;
}

/** Outline pass alpha: the same quads, drawn as an edge band. */
export function outlineFill(quad) {
  return quad.resolve >= 1 ? 1 : quad.resolve;
}

/** The field's depth span, for the camera section and for tests. */
export function fieldDepth(options = {}) {
  const config = { ...FIELD, ...options };
  return {
    near: config.zStart,
    far: config.zStart + config.zStep * (config.columns - 1),
    count: config.columns * config.rows,
  };
}
