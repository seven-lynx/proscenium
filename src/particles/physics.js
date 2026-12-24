// Small deterministic physics integrators: a damped spring with a fixed substep cap and a
// position-based verlet chain. No engine is bundled; nothing here allocates inside step().

const MAX_SUBSTEPS = 4;
const SUBSTEP_RATE = 120;

const finite = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const substepsFor = (dt) => Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(dt * SUBSTEP_RATE)));

/**
 * A damped spring: `step(state, target, dt)` updates `{ position, velocity }` in place.
 * State and target are either scalars or `{ x, y, z }` vectors. dt is split into at most
 * four equal deterministic substeps, and the same inputs always produce the same state.
 */
export function createSpring({ stiffness = 40, damping = 4, mass = 1 } = {}) {
  const k = Math.max(0, finite(stiffness, 40));
  const c = Math.max(0, finite(damping, 4));
  const m = Math.max(1e-9, finite(mass, 1));

  function step(state, target, dt) {
    if (!state || typeof state !== 'object') {
      throw new TypeError('spring.step(state, target, dt): state must be an object');
    }
    const span = Math.max(0, finite(dt, 0));
    if (span === 0) return state;
    const steps = substepsFor(span);
    const h = span / steps;
    if (typeof state.position === 'number') {
      let x = finite(state.position, 0);
      let v = finite(state.velocity, 0);
      const goal = finite(target, 0);
      for (let index = 0; index < steps; index += 1) {
        v += ((-k * (x - goal) - c * v) / m) * h;
        x += v * h;
      }
      state.position = x;
      state.velocity = v;
      return state;
    }
    const position = state.position;
    const velocity = state.velocity;
    if (!position || typeof position !== 'object' || !velocity || typeof velocity !== 'object') {
      throw new TypeError('spring.step(state, target, dt): state needs position and velocity');
    }
    if (typeof target === 'number' || target == null) {
      throw new TypeError('spring.step(state, target, dt): a vector state needs a vector target');
    }
    let x = finite(position.x, 0);
    let y = finite(position.y, 0);
    let z = finite(position.z, 0);
    let vx = finite(velocity.x, 0);
    let vy = finite(velocity.y, 0);
    let vz = finite(velocity.z, 0);
    const tx = finite(target.x, 0);
    const ty = finite(target.y, 0);
    const tz = finite(target.z, 0);
    for (let index = 0; index < steps; index += 1) {
      vx += ((-k * (x - tx) - c * vx) / m) * h;
      vy += ((-k * (y - ty) - c * vy) / m) * h;
      vz += ((-k * (z - tz) - c * vz) / m) * h;
      x += vx * h;
      y += vy * h;
      z += vz * h;
    }
    position.x = x;
    position.y = y;
    position.z = z;
    velocity.x = vx;
    velocity.y = vy;
    velocity.z = vz;
    return state;
  }

  return { stiffness: k, damping: c, mass: m, step };
}

/**
 * Position-based verlet chain. `nodes` are `{ x, y, z, px, py, pz }` points whose first node
 * stays pinned to `anchor`; `step(dt)` integrates gravity/damping and relaxes every segment
 * back to `restLength` with up to `iterations` constraint passes.
 */
export function createVerlet({
  count = 4,
  restLength = 0.25,
  iterations = 6,
  gravity = { x: 0, y: -9.8, z: 0 },
  damping = 0.99,
  anchor = { x: 0, y: 0, z: 0 },
} = {}) {
  const total = Math.max(2, Math.floor(finite(count, 4)));
  const length = Math.max(0, finite(restLength, 0.25));
  const passes = Math.max(1, Math.floor(finite(iterations, 6)));
  const drag = Math.min(1, Math.max(0, finite(damping, 0.99)));
  const gx = finite(gravity?.x, 0);
  const gy = finite(gravity?.y, -9.8);
  const gz = finite(gravity?.z, 0);
  const pin = { x: finite(anchor?.x, 0), y: finite(anchor?.y, 0), z: finite(anchor?.z, 0) };
  const nodes = [];
  for (let index = 0; index < total; index += 1) {
    const x = pin.x + index * length;
    nodes.push({ x, y: pin.y, z: pin.z, px: x, py: pin.y, pz: pin.z });
  }

  function step(dt) {
    const span = Math.min(0.05, Math.max(0, finite(dt, 0)));
    if (span === 0) return nodes;
    const energy = span * span;
    for (let index = 1; index < total; index += 1) {
      const node = nodes[index];
      const vx = (node.x - node.px) * drag;
      const vy = (node.y - node.py) * drag;
      const vz = (node.z - node.pz) * drag;
      node.px = node.x;
      node.py = node.y;
      node.pz = node.z;
      node.x += vx + gx * energy;
      node.y += vy + gy * energy;
      node.z += vz + gz * energy;
    }
    const first = nodes[0];
    first.x = pin.x;
    first.y = pin.y;
    first.z = pin.z;
    first.px = pin.x;
    first.py = pin.y;
    first.pz = pin.z;

    for (let pass = 0; pass < passes; pass += 1) {
      first.x = pin.x;
      first.y = pin.y;
      first.z = pin.z;
      for (let index = 0; index < total - 1; index += 1) {
        const a = nodes[index];
        const b = nodes[index + 1];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dz = b.z - a.z;
        const distance = Math.hypot(dx, dy, dz);
        if (distance <= 1e-9) continue;
        const correction = (distance - length) / distance;
        if (index === 0) {
          b.x -= dx * correction;
          b.y -= dy * correction;
          b.z -= dz * correction;
        } else {
          dx *= correction * 0.5;
          dy *= correction * 0.5;
          dz *= correction * 0.5;
          a.x += dx;
          a.y += dy;
          a.z += dz;
          b.x -= dx;
          b.y -= dy;
          b.z -= dz;
        }
      }
    }
    return nodes;
  }

  return { nodes, restLength: length, iterations: passes, step };
}
