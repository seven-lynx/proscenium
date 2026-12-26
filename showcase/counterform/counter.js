// Counterform M4: one glyph's counter reads as a solid lit volume the camera
// orbits, while letterforms behind it are occluded by the depth buffer.
//
// The volume is a billboarded disk whose light is a function of the orbit angle
// and a fixed key direction; the occlusion test is the same rule the depth
// buffer enforces, stated in world space so a Node test can hold it.

export const COUNTER = Object.freeze({
  center: Object.freeze([-240, 40, -3320]),
  radius: 520,
  orbitMs: 16000,
  elevation: 0.22,
  key: Object.freeze([-0.55, 0.62, 0.56]),
});

const clamp01 = (value) => Math.min(1, Math.max(0, value));

export function createCounter(options = {}) {
  return {
    center: [...(options.center ?? COUNTER.center)],
    radius: options.radius ?? COUNTER.radius,
    orbitMs: options.orbitMs ?? COUNTER.orbitMs,
    elevation: options.elevation ?? COUNTER.elevation,
    key: [...(options.key ?? COUNTER.key)],
  };
}

/** The orbit pose at a time: a circle in x/y with a slow depth breath. */
export function counterPose(counter, timeMs) {
  const phase = ((timeMs % counter.orbitMs) / counter.orbitMs) * Math.PI * 2;
  const swing = Math.sin(phase);
  const lift = Math.cos(phase);
  return {
    center: [
      counter.center[0] + swing * counter.radius * 0.45,
      counter.center[1] + lift * counter.radius * counter.elevation,
      counter.center[2] + Math.sin(phase * 2) * 40,
    ],
    radius: counter.radius * (1 + 0.06 * Math.cos(phase)),
    phase,
    light: lambert(counter, [swing * 0.4, lift * 0.5, 0.75]),
    orbitComplete: phase === 0,
  };
}

/** A diffuse term for a surface point, from the key direction. */
export function lambert(counter, normal) {
  const length = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const dot = (normal[0] * counter.key[0] + normal[1] * counter.key[1] + normal[2] * counter.key[2]) / length;
  return clamp01(0.18 + 0.82 * Math.max(0, dot));
}

/**
 * True when the counter hides a glyph quad: the quad is farther from the
 * camera and its box overlaps the disk on screen.
 */
export function occludes(counter, pose, glyph) {
  if (glyph.z >= pose.center[2]) return false;
  const dx = glyph.x + glyph.w / 2 - pose.center[0];
  const dy = glyph.y + glyph.h / 2 - pose.center[1];
  return Math.hypot(dx, dy) <= pose.radius + Math.min(glyph.w, glyph.h) / 2;
}

/** Occlusion count over a quad list, the fact the test asserts. */
export function occludedQuads(counter, pose, quads) {
  return quads.filter((quad) => occludes(counter, pose, quad)).length;
}

/**
 * The counter as a circle of triangles (a fan) in world space, with the lit
 * colour carried per vertex. This is what the page draws in front of the wall.
 */
export function counterFan(counter, pose, segments = 48) {
  const vertices = [];
  const light = pose.light;
  const [cx, cy, cz] = pose.center;
  for (let index = 0; index < segments; index += 1) {
    const a0 = (index / segments) * Math.PI * 2;
    const a1 = ((index + 1) / segments) * Math.PI * 2;
    const shade0 = lambert(counter, [Math.cos(a0), Math.sin(a0), 0.6]);
    const shade1 = lambert(counter, [Math.cos(a1), Math.sin(a1), 0.6]);
    vertices.push(
      [cx, cy, cz, light],
      [cx + Math.cos(a0) * pose.radius, cy + Math.sin(a0) * pose.radius, cz, shade0],
      [cx + Math.cos(a1) * pose.radius, cy + Math.sin(a1) * pose.radius, cz, shade1],
    );
  }
  return vertices;
}
