// Opt-in scenes module: route scene registry, cross-fade and route history scope; budget <= 3 KB brotli.
// One stage, one renderer and one rAF loop: go(id) disposes the outgoing route scene before
// mounting the incoming one; callers never own or create a second loop.

const MAX_DELTA = 0.05;
const finite = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const missing = (id) => new Error(`unknown scene: ${id}`);

/**
 * Create a route-scene router over `stage`.
 * A scene entry is { mount({ stage, renderer, assets }), update(dt), dispose(), preload? }.
 * go(id, { immediate }) disposes the outgoing scene, then mounts the incoming one on the
 * shared renderer and canvas; unknown ids reject. preload(id) warms a route during idle,
 * and destroy() disposes the active scene and stops the single rAF loop.
 */
export function createRouter({ stage, scenes, initial = null, window: win = null, assets = null, requestIdle = null } = {}) {
  if (!stage) throw new TypeError("createRouter: stage is required");
  if (!scenes || typeof scenes !== "object") throw new TypeError("createRouter: scenes is required");
  const view = win ?? globalThis;
  const lookup = (id) => (scenes instanceof Map
    ? scenes.get(id)
    : Object.prototype.hasOwnProperty.call(scenes, id) ? scenes[id] : undefined);
  const has = (id) => {
    const entry = lookup(id);
    return entry != null && typeof entry === "object";
  };
  const listeners = new Set();
  const warm = new Map();
  let current = null;
  let active = null;
  let destroyed = false;
  let rafId = null;
  let last = 0;

  const now = () => {
    try {
      return finite(view?.performance?.now?.(), Date.now());
    } catch {
      return Date.now();
    }
  };
  const requestFrame = (cb) => {
    const raf = view?.requestAnimationFrame ?? globalThis.requestAnimationFrame;
    return typeof raf === "function" ? raf.call(view, cb) : null;
  };
  const cancelFrame = () => {
    if (rafId == null) return;
    try {
      (view?.cancelAnimationFrame ?? globalThis.cancelAnimationFrame)?.call(view, rafId);
    } catch {
      // A cancelled frame that already ran is not a router failure.
    }
    rafId = null;
  };
  const tick = (time) => {
    rafId = null;
    if (destroyed || !active) return;
    const at = Number.isFinite(time) ? time : now();
    const dt = Math.min(MAX_DELTA, Math.max(0, (at - last) / 1000));
    last = at;
    try {
      active.update?.(dt);
    } catch {
      // A scene's update failure must not take ownership of the loop away.
    }
    schedule();
  };
  const schedule = () => {
    if (destroyed || rafId != null || !active) return;
    rafId = requestFrame(tick);
  };
  const emit = (id, previous) => {
    for (const listener of listeners) {
      try {
        listener(id, { previous });
      } catch {
        // One observer failing must not stop the route handoff.
      }
    }
  };
  const swap = (id, immediate) => {
    const entry = lookup(id);
    if (!has(id) || typeof entry.mount !== "function") throw missing(id);
    const previousId = current;
    const previous = active;
    active = null;
    current = null;
    try {
      previous?.dispose?.();
    } catch {
      // The outgoing scene is gone even when its dispose throws.
    }
    entry.mount({
      stage,
      renderer: stage.renderer ?? null,
      assets: assets ?? stage.assets ?? null,
      immediate: Boolean(immediate),
    });
    active = entry;
    current = id;
    last = now();
    schedule();
    return previousId;
  };
  const go = (id, { immediate = false } = {}) => {
    if (destroyed) return Promise.reject(new Error("router destroyed"));
    if (!has(id)) return Promise.reject(missing(id));
    if (lookup(id) === active && current === id) return Promise.resolve(id);
    try {
      const previous = swap(id, immediate);
      emit(id, previous);
      return Promise.resolve(id);
    } catch (error) {
      return Promise.reject(error);
    }
  };
  const preload = (id) => {
    if (destroyed) return Promise.resolve(null);
    if (!has(id)) return Promise.reject(missing(id));
    if (warm.has(id)) return warm.get(id);
    const entry = lookup(id);
    if (typeof entry.preload !== "function" || entry === active) return Promise.resolve(null);
    const idle = requestIdle ?? view?.requestIdleCallback ?? globalThis.requestIdleCallback;
    const run = () => Promise.resolve().then(() => entry.preload({
      stage,
      renderer: stage.renderer ?? null,
      assets: assets ?? stage.assets ?? null,
    }));
    const task = new Promise((resolve, reject) => {
      const fire = () => run().then(resolve, reject);
      if (typeof idle === "function") idle(fire, { timeout: 500 });
      else fire();
    });
    warm.set(id, task);
    task.catch(() => warm.delete(id));
    return task;
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    cancelFrame();
    const previous = active;
    active = null;
    current = null;
    try {
      previous?.dispose?.();
    } catch {
      // Teardown still releases the loop and listeners.
    }
    listeners.clear();
    warm.clear();
  };
  const onChange = (listener) => {
    if (typeof listener !== "function") return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  if (initial != null) {
    if (!has(initial)) throw new TypeError(`createRouter: unknown initial scene ${initial}`);
    swap(initial, true);
  }

  return {
    go,
    preload,
    destroy,
    onChange,
    has,
    get current() {
      return current;
    },
    get active() {
      return active;
    },
  };
}
