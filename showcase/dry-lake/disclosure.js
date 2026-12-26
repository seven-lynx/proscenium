// Dry Lake disclosure: a native <details> owns the state. The canvas panel is a
// mirror that opens on the same 180 ms clock, and aria-expanded is never ours to
// set: it is the element's own, so it cannot disagree at any frame.

export const DISCLOSURE_MS = 180;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Cubic ease-out from 0 to 1 over the clock. */
export function openFraction(elapsedMs, duration = DISCLOSURE_MS) {
  const d = Math.max(1, Number(duration));
  const t = clamp(Number(elapsedMs) / d, 0, 1);
  return Number((1 - Math.pow(1 - t, 3)).toFixed(6));
}

/**
 * One mirror clock per details element. `sync(nativeOpen)` reads the element's
 * state; `frame(dt)` advances the height. Reduced motion opens and closes on
 * the same frame: there is no clock to watch.
 */
export function createMirrorClock(options = {}) {
  const duration = options.duration === undefined ? DISCLOSURE_MS : Number(options.duration);
  const reducedMotion = options.reducedMotion === true;
  let open = false;
  let elapsed = 0;
  let from = 0;
  let height = 0;
  let initialized = false;

  const target = () => (open ? 1 : 0);
  return {
    get open() {
      return open;
    },
    get height() {
      return Number(height.toFixed(6));
    },
    get ariaExpanded() {
      return open;
    },
    get moving() {
      return Math.abs(height - target()) > 0.001;
    },
    sync(nativeOpen) {
      const next = nativeOpen === true;
      if (!initialized) {
        initialized = true;
        open = next;
        elapsed = duration;
        from = next ? 1 : 0;
        height = from;
        return this.snapshot();
      }
      if (next !== open) {
        // Reverse from where the panel is, never from an assumed end, so an
        // interrupted open does not jump.
        open = next;
        from = height;
        elapsed = 0;
        if (reducedMotion) {
          elapsed = duration;
          height = target();
        }
      }
      return this.snapshot();
    },
    frame(dtMs) {
      if (reducedMotion) {
        height = target();
        return this.snapshot();
      }
      elapsed = Math.min(duration, elapsed + Math.max(0, Number(dtMs) || 0));
      const eased = openFraction(elapsed, duration);
      height = from + (target() - from) * eased;
      return this.snapshot();
    },
    snapshot() {
      return {
        open,
        height: Number(height.toFixed(6)),
        ariaExpanded: open,
        elapsed: Number(elapsed.toFixed(3)),
      };
    },
  };
}

/**
 * The invariant the page is measured on: the mirror says what the element says,
 * and aria-expanded says what both say. A frame that breaks it is a failure.
 */
export function parity(clock, nativeOpen) {
  const snap = clock.snapshot();
  return {
    pass: snap.ariaExpanded === (nativeOpen === true) && snap.open === (nativeOpen === true),
    ...snap,
  };
}
