// Counterform v3: the beat, chapter 3's one long move.
//
// One letter, the `a` at 200, extruded from the contour beside its cut atlas. The camera starts on
// the counter's own centre line, pushes through the hole the heavy cut fills, and pulls back; the
// cut to row 1 is the transition. It runs once per session, never loops, and any input ends it.
// Under reduced motion it does not exist (the twin is the page).
//
// The mesh is built once, before the chapter is reachable: the walls are one quad per contour
// segment with a baked normal shade, and the two caps are the atlas glyph itself, so the counter
// is the hole the texture already carries.

export const BEAT_MS = 1200;

const norm = (x, y) => {
  const length = Math.hypot(x, y) || 1;
  return [x / length, y / length];
};

function smoothstep(t) {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped * clamped * (3 - 2 * clamped);
}

/**
 * Build the mesh from the contour path and the cut's measured counter centre.
 * `path` is in em units, y up, baseline 0. `counter` is `{ cx, cy }` as fractions of the glyph's
 * ink box, which is what the counter tool measured on the atlas.
 */
export function buildBeat({ path, em = 96, counter = null, depth = 0.22, bevel = 0.012 }) {
  if (!Array.isArray(path) || path.length < 3) throw new TypeError('buildBeat: a contour path is required');
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of path) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const cx = minX + (maxX - minX) * (counter?.cx ?? 0.5);
  const cy = minY + (maxY - minY) * (counter?.cy ?? 0.55);
  // Centre the letter on the counter so the camera's axis is the hole's axis.
  const local = path.map(([x, y]) => [x - cx, y - cy]);

  // Per-vertex outward normals: the average of the two segments that meet there.
  const count = local.length;
  const normals = local.map((point, index) => {
    const prev = local[(index - 1 + count) % count];
    const next = local[(index + 1) % count];
    const a = norm(point[0] - prev[0], point[1] - prev[1]);
    const b = norm(next[0] - point[0], next[1] - point[1]);
    const n = norm(a[0] + b[0], a[1] + b[1]);
    return [n[1], -n[0]];
  });

  const half = depth / 2;
  const faces = [];
  const LIGHT = [-0.42, 0.58, 0.7];
  const lightLength = Math.hypot(...LIGHT);
  const shade = (normal) => {
    const dot = (normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2]) / lightLength;
    return 0.34 + 0.52 * Math.max(0, dot) + 0.1 * Math.max(0, normal[2]);
  };

  for (let index = 0; index < count; index += 1) {
    const p = local[index];
    const q = local[(index + 1) % count];
    const nx = normals[index][0] + normals[(index + 1) % count][0];
    const ny = normals[index][1] + normals[(index + 1) % count][1];
    const n = norm(nx, ny);
    const side = norm(p[0] - q[0], p[1] - q[1]);
    const normal = [side[1], -side[0], 0];
    const tone = shade(normal);
    const colour = [0.93 * tone, 0.89 * tone, 0.82 * tone];
    // The side wall, from the back rim to the front rim.
    faces.push({
      points: [[p[0], p[1], -half], [q[0], q[1], -half], [q[0], q[1], half], [p[0], p[1], half]],
      colour,
    });
    // The chamfer ring: the rim is pulled in along its normal, so the edge catches the light.
    const pin = [p[0] - normals[index][0] * bevel, p[1] - normals[index][1] * bevel];
    const qin = [q[0] - normals[(index + 1) % count][0] * bevel, q[1] - normals[(index + 1) % count][1] * bevel];
    const rim = shade([normal[0] * 0.4, normal[1] * 0.4, 0.92]);
    const rimColour = [0.96 * rim, 0.93 * rim, 0.88 * rim];
    faces.push({ points: [[p[0], p[1], half], [q[0], q[1], half], [qin[0], qin[1], half], [pin[0], pin[1], half]], colour: rimColour });
    faces.push({ points: [[pin[0], pin[1], -half], [qin[0], qin[1], -half], [q[0], q[1], -half], [p[0], p[1], -half]], colour: [colour[0] * 0.7, colour[1] * 0.7, colour[2] * 0.7] });
  }

  const mesh = [];
  for (const face of faces) {
    const [a, b, c, d] = face.points;
    for (const point of [a, b, c, a, c, d]) {
      mesh.push(point[0], point[1], point[2], face.colour[0], face.colour[1], face.colour[2], 1);
    }
  }

  // The two caps: the atlas glyph, placed so its ink box matches the contour's.
  const capScale = 1;
  const capX = (minX - cx) * capScale;
  const capY = (minY - cy) * capScale;
  const capW = (maxX - minX) * capScale;
  const capH = (maxY - minY) * capScale;
  const caps = [
    { z: half * 0.999, x: capX, y: capY, w: capW, h: capH, colour: [0.96, 0.94, 0.9], alpha: 1 },
    { z: -half * 0.999, x: capX, y: capY, w: capW, h: capH, colour: [0.62, 0.6, 0.56], alpha: 1 },
  ];

  return {
    faces: faces.length,
    triangles: mesh.length / 7 / 3,
    caps,
    counter: { x: 0, y: 0 },
    box: { x: capX, y: capY, w: capW, h: capH },
    /** The camera at t in [0, 1]: approach, pass through the counter, pull back. */
    pose(t) {
      const clamped = Math.min(1, Math.max(0, t));
      if (clamped < 0.333) {
        const k = smoothstep(clamped / 0.333);
        return {
          eye: [lerp(1.18, 0.22, k), lerp(0.3, 0.06, k), lerp(2.35, 0.92, k)],
          target: [0, 0, 0],
          fov: 40,
        };
      }
      if (clamped < 0.75) {
        const k = smoothstep((clamped - 0.333) / 0.417);
        return {
          eye: [lerp(0.22, 0, k), lerp(0.06, 0, k), lerp(0.92, -0.95, k)],
          target: [0, 0, lerp(0, -1.8, k)],
          fov: 40 + 2 * k,
        };
      }
      const k = smoothstep((clamped - 0.75) / 0.25);
      return {
        eye: [lerp(0, 0.08, k), lerp(0, 0.02, k), lerp(-0.95, -2.6, k)],
        target: [0, 0, 0],
        fov: 42,
      };
    },
    /** World-space vertices, shaded once; the pose moves the camera, never the mesh. */
    vertices() {
      return mesh;
    },
    capGlyphs(u0, v0, u1, v1) {
      return caps.map((cap) => ({
        atlas: 'atlas-cut-200',
        x: cap.x, y: cap.y, z: cap.z, w: cap.w, h: cap.h,
        u0, v0, u1, v1, color: cap.colour, alpha: cap.alpha, size: em,
      }));
    },
  };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** The beat is over at 1200 ms; the cut is the transition. */
export function beatDone(t) {
  return Number(t) >= BEAT_MS;
}
