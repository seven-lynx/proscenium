// Opt-in input module: pointer state, pick/hover and orbit camera controller scope; budget <= 3 KB brotli.
// Pointer state tracks position, drag, velocity, wheel and two-pointer pinch. The DOM stays
// the accessible control surface: wheel and pointer listeners are passive and never prevent default.

import { WHEEL_LINE_PX, WHEEL_PAGE_PX } from "./wheel.js";

const DRAG_THRESHOLD = 3;
const LINE_PIXELS = WHEEL_LINE_PX;
const PAGE_FALLBACK = WHEEL_PAGE_PX;

const finite = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const clamp = (value) => Math.min(1, Math.max(-1, value));

const pointOf = (event) => ({
  x: finite(event.clientX ?? event.x ?? event.offsetX, 0),
  y: finite(event.clientY ?? event.y ?? event.offsetY, 0),
});

const stampOf = (event) => {
  const stamp = Number(event.timeStamp);
  if (Number.isFinite(stamp)) return stamp;
  return typeof performance !== "undefined" ? performance.now() : 0;
};

function rectOf(target) {
  if (typeof target.getBoundingClientRect === "function") {
    const rect = target.getBoundingClientRect();
    if (rect) {
      return {
        left: finite(rect.left, 0),
        top: finite(rect.top, 0),
        width: finite(rect.width, 0),
        height: finite(rect.height, 0),
      };
    }
  }
  return {
    left: finite(target.clientLeft, 0),
    top: finite(target.clientTop, 0),
    width: finite(target.clientWidth ?? target.width, 0),
    height: finite(target.clientHeight ?? target.height, 0),
  };
}

function isIgnored(target) {
  if (target.style && target.style.pointerEvents === "none") return true;
  try {
    const view = target.ownerDocument?.defaultView ?? (typeof getComputedStyle === "function" ? globalThis : null);
    return view?.getComputedStyle?.(target)?.pointerEvents === "none";
  } catch {
    return false;
  }
}

/**
 * Create tracked pointer state over `target`.
 *
 * Returned fields are stable objects updated in place: `position` and `delta` are pixels
 * relative to the target, `normalized` is the clamped [-1, 1] pair, `velocity` is pixels per
 * second, `wheel` is normalized pixel deltas and `pinch` is the distance between two active
 * pointers (0 when fewer than two are down).
 */
export function createPointer(target) {
  if (!target || typeof target.addEventListener !== "function") {
    throw new TypeError("createPointer(target): target must provide addEventListener");
  }
  const position = { x: 0, y: 0 };
  const normalized = { x: 0, y: 0 };
  const delta = { x: 0, y: 0 };
  const velocity = { x: 0, y: 0 };
  const wheel = { deltaX: 0, deltaY: 0, deltaZ: 0 };
  const active = new Map();
  const VIEW = { passive: true };
  let pointerId = null;
  let lastX = 0;
  let lastY = 0;
  let lastTime = null;
  let destroyed = false;

  const state = {
    position,
    normalized,
    down: false,
    dragging: false,
    delta,
    velocity,
    wheel,
    pinch: 0,
    destroy,
  };

  function updatePosition(event) {
    const point = pointOf(event);
    const rect = rectOf(target);
    position.x = point.x - rect.left;
    position.y = point.y - rect.top;
    normalized.x = rect.width > 0 ? clamp((position.x / rect.width) * 2 - 1) : 0;
    normalized.y = rect.height > 0 ? clamp(1 - (position.y / rect.height) * 2) : 0;
    const time = stampOf(event);
    if (lastTime === null) {
      delta.x = 0;
      delta.y = 0;
      velocity.x = 0;
      velocity.y = 0;
    } else {
      delta.x = point.x - lastX;
      delta.y = point.y - lastY;
      const elapsed = (time - lastTime) / 1000;
      if (elapsed > 0) {
        velocity.x = delta.x / elapsed;
        velocity.y = delta.y / elapsed;
      }
    }
    lastX = point.x;
    lastY = point.y;
    lastTime = time;
  }

  function updatePinch() {
    if (active.size < 2) {
      state.pinch = 0;
      return;
    }
    const [first, second] = active.values();
    state.pinch = Math.hypot(first.x - second.x, first.y - second.y);
  }

  function updateDrag() {
    if (pointerId === null || !active.has(pointerId)) {
      state.dragging = false;
      return;
    }
    const entry = active.get(pointerId);
    state.dragging = Math.hypot(entry.x - entry.startX, entry.y - entry.startY) > DRAG_THRESHOLD;
  }

  function onDown(event) {
    if (destroyed || isIgnored(target)) return;
    const id = event.pointerId ?? 1;
    const point = pointOf(event);
    active.set(id, { x: point.x, y: point.y, startX: point.x, startY: point.y });
    if (pointerId === null) pointerId = id;
    state.down = true;
    if (id === pointerId) updatePosition(event);
    try {
      target.setPointerCapture?.(id);
    } catch {
      // Capture is best-effort; a detached target or synthetic event may refuse it.
    }
    updatePinch();
  }

  function onMove(event) {
    if (destroyed || isIgnored(target)) return;
    const id = event.pointerId ?? 1;
    const point = pointOf(event);
    const entry = active.get(id);
    if (entry) {
      entry.x = point.x;
      entry.y = point.y;
    }
    if (pointerId === null) pointerId = id;
    if (id === pointerId) {
      updatePosition(event);
      updateDrag();
    }
    updatePinch();
  }

  function onUp(event) {
    if (destroyed || isIgnored(target)) return;
    const id = event.pointerId ?? 1;
    active.delete(id);
    try {
      target.releasePointerCapture?.(id);
    } catch {
      // Release is best-effort, matching capture.
    }
    if (id === pointerId) {
      const next = active.keys().next();
      pointerId = next.done ? null : next.value;
    }
    state.down = active.size > 0;
    updateDrag();
    updatePinch();
  }

  function onWheel(event) {
    if (destroyed || isIgnored(target)) return;
    const mode = finite(event.deltaMode, 0);
    const scale = mode === 1 ? LINE_PIXELS : mode === 2 ? rectOf(target).height || PAGE_FALLBACK : 1;
    wheel.deltaX = finite(event.deltaX, 0) * scale;
    wheel.deltaY = finite(event.deltaY, 0) * scale;
    wheel.deltaZ = finite(event.deltaZ, 0) * scale;
  }

  target.addEventListener("pointerdown", onDown, VIEW);
  target.addEventListener("pointermove", onMove, VIEW);
  target.addEventListener("pointerup", onUp, VIEW);
  target.addEventListener("pointercancel", onUp, VIEW);
  target.addEventListener("wheel", onWheel, VIEW);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    target.removeEventListener("pointerdown", onDown);
    target.removeEventListener("pointermove", onMove);
    target.removeEventListener("pointerup", onUp);
    target.removeEventListener("pointercancel", onUp);
    target.removeEventListener("wheel", onWheel);
    for (const id of active.keys()) {
      try {
        target.releasePointerCapture?.(id);
      } catch {
        // Ignore a target that cannot release a capture.
      }
    }
    active.clear();
    pointerId = null;
    state.down = false;
    state.dragging = false;
    state.pinch = 0;
  }

  return state;
}
