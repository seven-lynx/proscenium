// Proscenium director: a pure `sceneFor(data, tier)` -> plain target params function and the
// 60 Hz-normalized, delta-capped lerp that eases the stage toward those targets. No three and
// no DOM live here, so node:test can prove the clamp and the purity without a browser.

export const MAX_DELTA = 0.05;
export const FRAME_HZ = 60;
export const SMOOTHING = 0.18;

/** Clamp a delta in seconds to [0, 0.05]; non-finite values become 0. */
export function clampDelta(delta) {
  const value = Number(delta);
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_DELTA, Math.max(0, value));
}

/**
 * The per-step lerp alpha for a delta, normalized to 60 Hz: at 1/60 s the alpha is the
 * smoothing value, and a delta cap of 0.05 s covers at most three 60 Hz frames.
 */
export function lerpAlpha(delta, smoothing = SMOOTHING) {
  const requested = Number(smoothing);
  const rate = Number.isFinite(requested) ? Math.min(1, Math.max(0, requested)) : SMOOTHING;
  return 1 - Math.pow(1 - rate, clampDelta(delta) * FRAME_HZ);
}

const copy = (value) => {
  if (Array.isArray(value)) return value.map(copy);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = copy(item);
    return out;
  }
  return value;
};

/**
 * Pure parameter step: numeric fields ease from `current` to `target` by `alpha`, every other
 * field snaps to the target, and the result is a fresh object (nested objects/arrays copied).
 */
export function stepParams(current = {}, target = {}, alpha = 0) {
  const from = current && typeof current === 'object' ? current : {};
  const to = target && typeof target === 'object' ? target : {};
  const requested = Number(alpha);
  const t = Number.isFinite(requested) ? Math.min(1, Math.max(0, requested)) : 0;
  const next = {};
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    const a = from[key];
    const b = to[key];
    if (typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)) {
      next[key] = a + (b - a) * t;
    } else if (b !== undefined) {
      next[key] = copy(b);
    } else if (a !== undefined) {
      next[key] = copy(a);
    }
  }
  return next;
}

/**
 * Create a director over a pure `sceneFor(data, tier)` function. The director owns the target
 * params, a copy of the current params and the clamped lerp; `select(data)` re-reads the pure
 * target, `update(delta)` returns the new params, and `snap()` jumps to the target.
 */
export function createDirector({ sceneFor, tier = 'high', data, initialParams, smoothing = SMOOTHING } = {}) {
  if (typeof sceneFor !== 'function') {
    throw new TypeError('createDirector({ sceneFor }): sceneFor(data, tier) must be a function');
  }
  const initial = initialParams === undefined ? {} : copy(initialParams);
  const read = (nextData) => {
    const built = sceneFor(nextData, tier);
    return built && typeof built === 'object' ? copy(built) : {};
  };
  let current;
  let target;
  if (data === undefined) {
    target = initial;
    current = copy(initial);
  } else {
    target = read(data);
    current = initialParams === undefined ? copy(target) : Object.assign(copy(target), initial);
  }
  return {
    get tier() {
      return tier;
    },
    params: () => copy(current),
    target: () => copy(target),
    select(nextData) {
      target = read(nextData);
      return copy(target);
    },
    update(delta) {
      current = stepParams(current, target, lerpAlpha(delta, smoothing));
      return copy(current);
    },
    snap() {
      current = copy(target);
      return copy(current);
    },
  };
}
