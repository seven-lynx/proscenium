// Timeline core: pure keyframe tracks, easings and marker registration. No DOM and no three,
// so the same seek/sample result runs in node:test and in the browser driver.
const clamp01 = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : 0;
};

/** Linear easing, clamped to [0, 1]. */
export function linear(value) {
  return clamp01(value);
}

/** Ease in, quadratic. */
export function inQuad(value) {
  const t = clamp01(value);
  return t * t;
}

/** Cubic ease in and out. */
export function inOutCubic(value) {
  const t = clamp01(value);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** Exponential ease out. */
export function outExpo(value) {
  const t = clamp01(value);
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/**
 * A CSS-style cubic-bezier easing between (0, 0) and (1, 1) with the two control points.
 * x is solved by bisection; y may overshoot, as a cubic-bezier curve allows.
 */
export function cubicBezier(p1x = 0, p1y = 0, p2x = 1, p2y = 1) {
  const number = (value, fallback) => {
    const requested = Number(value);
    return Number.isFinite(requested) ? requested : fallback;
  };
  const x1 = clamp01(number(p1x, 0));
  const y1 = number(p1y, 0);
  const x2 = clamp01(number(p2x, 1));
  const y2 = number(p2y, 1);
  const curve = (a, b, t) => {
    const inv = 1 - t;
    return 3 * inv * inv * t * a + 3 * inv * t * t * b + t * t * t;
  };
  return (value) => {
    const x = clamp01(value);
    if (x === 0 || x === 1) return x;
    let low = 0;
    let high = 1;
    for (let index = 0; index < 24; index += 1) {
      const middle = (low + high) / 2;
      if (curve(x1, x2, middle) < x) low = middle;
      else high = middle;
    }
    return curve(y1, y2, (low + high) / 2);
  };
}

const EASINGS = { linear, inQuad, inOutCubic, outExpo };

function resolveEase(ease) {
  if (typeof ease === "function") return ease;
  if (Array.isArray(ease) && ease.length === 4) return cubicBezier(...ease);
  if (typeof ease === "string" && EASINGS[ease]) return EASINGS[ease];
  return linear;
}

const isPlainObject = (value) => (
  value !== null && typeof value === "object" && !Array.isArray(value)
);

function copy(value) {
  if (Array.isArray(value)) return value.map(copy);
  if (isPlainObject(value)) {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = copy(item);
    return out;
  }
  return value;
}

function mix(from, to, t) {
  if (typeof from === "number" && typeof to === "number" && Number.isFinite(from) && Number.isFinite(to)) {
    return from + (to - from) * t;
  }
  if (Array.isArray(from) && Array.isArray(to) && from.length === to.length) {
    return from.map((item, index) => mix(item, to[index], t));
  }
  if (isPlainObject(from) && isPlainObject(to)) {
    const out = {};
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
      out[key] = key in from && key in to ? mix(from[key], to[key], t) : copy(to[key] ?? from[key]);
    }
    return out;
  }
  return copy(to);
}

function normaliseTracks(tracks) {
  if (!Array.isArray(tracks)) return [];
  const out = [];
  for (const track of tracks) {
    if (!track || typeof track !== "object" || typeof track.key !== "string") continue;
    if (!Array.isArray(track.keys)) continue;
    const keys = [];
    for (const key of track.keys) {
      if (!key || typeof key !== "object" || !Number.isFinite(Number(key.at))) continue;
      keys.push({ at: Number(key.at), value: key.value, ease: key.ease });
    }
    if (keys.length === 0) continue;
    keys.sort((left, right) => left.at - right.at);
    out.push({ key: track.key, keys });
  }
  return out;
}

function valueAt(track, time) {
  const keys = track.keys;
  if (time <= keys[0].at) return copy(keys[0].value);
  const last = keys[keys.length - 1];
  if (time >= last.at) return copy(last.value);
  let left = keys[0];
  let right = last;
  for (let index = 1; index < keys.length; index += 1) {
    if (time <= keys[index].at) {
      left = keys[index - 1];
      right = keys[index];
      break;
    }
  }
  const span = right.at - left.at;
  const t = span > 0 ? (time - left.at) / span : 1;
  const ease = resolveEase(left.ease ?? right.ease);
  const eased = ease(clamp01(t));
  return mix(left.value, right.value, Number.isFinite(eased) ? eased : t);
}

/**
 * Build a timeline over `tracks` with a clamped `seek(t)`. `sample(base)` copies `base` and
 * overlays each track's value into a fresh object; `markers(def)` registers sorted markers
 * (or returns the registered list when called with no definitions).
 */
export function createTimeline({ tracks = [], duration = 1, loop = false } = {}) {
  const requested = Number(duration);
  const total = Number.isFinite(requested) && requested >= 0 ? requested : 1;
  const list = normaliseTracks(tracks);
  const markerList = [];
  let now = 0;

  return {
    get time() {
      return now;
    },
    get duration() {
      return total;
    },
    get loop() {
      return Boolean(loop);
    },
    seek(value) {
      const requestedTime = Number(value);
      now = Number.isFinite(requestedTime) ? Math.min(total, Math.max(0, requestedTime)) : 0;
      return now;
    },
    sample(params = {}) {
      const out = isPlainObject(params) ? copy(params) : {};
      for (const track of list) out[track.key] = valueAt(track, now);
      return out;
    },
    keyTimes() {
      const times = new Set();
      for (const track of list) for (const key of track.keys) times.add(key.at);
      return [...times].sort((left, right) => left - right);
    },
    markers(...defs) {
      const items = defs.length === 1 && Array.isArray(defs[0]) ? defs[0] : defs;
      for (const def of items) {
        if (!def || typeof def !== "object") continue;
        const at = Number(def.at);
        if (!Number.isFinite(at)) continue;
        markerList.push({
          at: Math.min(total, Math.max(0, at)),
          name: String(def.name ?? ""),
        });
      }
      return markerList.map(copy).sort((left, right) => left.at - right.at);
    },
  };
}
