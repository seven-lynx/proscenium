// Optional Rapier seam. Rapier is an app dependency (Apache-2.0) and is never bundled or
// imported here: the adapter only calls methods on the caller-supplied world object.

/**
 * Wrap a caller-created Rapier world. `step(dt)` advances it, `addBody`/`removeBody` forward
 * to the world when it exposes them, and `dispose()` only stops this adapter. Nothing is
 * imported and no world is created.
 */
export function createRapierWorldAdapter({ world } = {}) {
  if (!world || typeof world !== 'object') {
    throw new TypeError('createRapierWorldAdapter: a caller-supplied world is required');
  }
  let disposed = false;

  function step(dt = 1 / 60) {
    if (disposed) return false;
    const span = Number.isFinite(Number(dt)) ? Math.max(0, Number(dt)) : 1 / 60;
    if (typeof world.step === 'function') {
      world.step(span);
      return true;
    }
    if (typeof world.tick === 'function') {
      world.tick(span);
      return true;
    }
    return false;
  }

  return {
    world,
    get disposed() { return disposed; },
    step,
    addBody(body) {
      if (!disposed) world.addBody?.(body);
      return body;
    },
    removeBody(body) {
      if (!disposed) world.removeBody?.(body);
      return body;
    },
    dispose() {
      disposed = true;
    },
  };
}
