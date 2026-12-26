// Timeline driver: time and passive-scroll playback over a pure timeline. Advances by a
// clamped delta, stops while the stage tier is paused or static, fires each marker once and
// exposes fresh target params for createDirector. No three and no DOM reads outside scroll.
import { clampDelta, lerpAlpha } from "../director.js";

const finite = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const clone = (value) => {
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = clone(item);
    return out;
  }
  return value;
};

function stageTier(stage) {
  if (!stage) return "high";
  const stats = typeof stage.stats === "function" ? stage.stats() : null;
  const tier = stats?.tier ?? stage.tier;
  if (typeof tier === "function") return tier();
  return tier;
}

function stoppedByStage(stage) {
  if (!stage) return false;
  const stats = typeof stage.stats === "function" ? stage.stats() : null;
  const tier = stageTier(stage);
  return tier === "paused" || tier === "static"
    || stats?.paused === true || stage.paused === true;
}

function scrollProgress(root) {
  if (!root) return 0;
  const doc = root.documentElement ?? root.ownerDocument?.documentElement ?? null;
  const body = root.body ?? root.ownerDocument?.body ?? null;
  const top = finite(root.scrollTop ?? root.pageYOffset ?? root.scrollY ?? doc?.scrollTop ?? 0, 0);
  const height = finite(root.scrollHeight ?? doc?.scrollHeight ?? body?.scrollHeight ?? 0, 0);
  const client = finite(root.clientHeight ?? doc?.clientHeight ?? body?.clientHeight ?? 0, 0);
  const range = height - client;
  if (!(range > 0)) return 0;
  return Math.min(1, Math.max(0, top / range));
}

/**
 * A pinned region's own scroll range, as `{ start, length }` or a function returning one.
 * `start` is the document offset at which the region begins to travel and `length` the pixels
 * it travels before it ends, so a stage pinned at the first pixel reports 0 there and 1 when
 * its track has passed. Returns null for anything unusable, and the document range then stands.
 */
function readRange(range) {
  const value = typeof range === 'function' ? range() : range;
  if (!value || typeof value !== 'object') return null;
  const start = Number(value.start);
  const length = Number(value.length);
  if (!Number.isFinite(start) || !Number.isFinite(length) || length <= 0) return null;
  return { start, length };
}

function topOf(root) {
  if (!root) return 0;
  const doc = root.documentElement ?? root.ownerDocument?.documentElement ?? null;
  return finite(root.scrollTop ?? root.pageYOffset ?? root.scrollY ?? doc?.scrollTop ?? 0, 0);
}

/**
 * Drive `timeline` from frames (`mode: "time"`) or root scroll progress (`mode: "scroll"`).
 * `update(delta)` returns the fresh sampled params; an optional `director` receives them via
 * `select`, and `onMarker(marker)` observes each marker at most once.
 */
export function createTimelineDriver(timeline, options = {}) {
  if (!timeline || typeof timeline.seek !== "function" || typeof timeline.sample !== "function") {
    throw new TypeError("createTimelineDriver(timeline, options): timeline must provide seek and sample");
  }
  const {
    mode = "time",
    root = null,
    stage = null,
    director = null,
    onMarker = null,
    onTarget = null,
    scrollRange = null,
    smoothing = 0.18,
  } = options;
  const duration = finite(timeline.duration, 1);
  const keyTimes = typeof timeline.keyTimes === "function" ? timeline.keyTimes() : [];
  const requestedSelect = options.selectEvent == null ? []
    : Array.isArray(options.selectEvent) ? options.selectEvent : [options.selectEvent];
  const selectTypes = requestedSelect.filter((type) => typeof type === "string" && type !== "");
  let speed = Math.max(0, finite(options.speed, 1));
  let loop = options.loop ?? timeline.loop ?? false;
  let playing = options.playing !== false;
  let destroyed = false;
  let staticIndex = 0;
  let progress = 0;
  let targetProgress = 0;
  let onScroll = null;
  const fired = new Set();

  const markerList = () => (typeof timeline.markers === "function" ? timeline.markers() : []);

  // Progress over the pinned region's own range when one is given, and over the document
  // otherwise. The range is read per scroll event but measured by the caller on load and
  // resize, so no frame calls getBoundingClientRect.
  function progressNow() {
    const range = readRange(scrollRange);
    if (!range) return scrollProgress(root);
    return Math.min(1, Math.max(0, (topOf(root) - range.start) / range.length));
  }

  function fire(from, to) {
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    const list = markerList();
    for (let index = 0; index < list.length; index += 1) {
      if (fired.has(index)) continue;
      const at = list[index].at;
      if (at < low || at > high) continue;
      fired.add(index);
      if (typeof onMarker === "function") onMarker(list[index]);
    }
  }

  function poseAt(time) {
    const previous = timeline.time;
    timeline.seek(time);
    const value = timeline.sample();
    timeline.seek(previous);
    return value;
  }

  function staticPose() {
    if (options.reducedMotionPose !== undefined) return clone(options.reducedMotionPose);
    if (keyTimes.length === 0) return poseAt(0);
    return poseAt(keyTimes[Math.min(staticIndex, keyTimes.length - 1)]);
  }

  function pose() {
    return stageTier(stage) === "static" ? staticPose() : timeline.sample();
  }

  function select() {
    if (stageTier(stage) !== "static") return pose();
    if (keyTimes.length > 0) {
      staticIndex = loop
        ? (staticIndex + 1) % keyTimes.length
        : Math.min(keyTimes.length - 1, staticIndex + 1);
    }
    return pose();
  }

  const onSelect = () => {
    select();
  };

  function deliver() {
    const target = pose();
    if (director && typeof director.select === "function") director.select(target);
    if (typeof onTarget === "function") onTarget(target);
    return target;
  }

  function advance(delta) {
    const from = timeline.time;
    const step = clampDelta(delta) * speed;
    let next = from + step;
    let wrapped = false;
    if (loop && duration > 0 && next >= duration) {
      next %= duration;
      wrapped = true;
    } else {
      next = Math.min(duration, Math.max(0, next));
    }
    timeline.seek(next);
    if (wrapped) {
      fire(from, duration);
      fire(0, next);
    } else {
      fire(from, next);
    }
    if (!loop && next >= duration) playing = false;
  }

  function followScroll(delta) {
    if (!onScroll) targetProgress = progressNow();
    const alpha = lerpAlpha(delta, smoothing);
    const next = progress + (targetProgress - progress) * alpha;
    progress = Math.abs(next - targetProgress) < 1e-6 ? targetProgress : next;
    const from = timeline.time;
    const time = progress * duration;
    timeline.seek(time);
    fire(from, time);
  }

  function update(delta = 0) {
    if (!destroyed) {
      if (mode === "scroll") {
        if (!stoppedByStage(stage)) followScroll(delta);
      } else if (playing && !stoppedByStage(stage)) {
        advance(delta);
      }
    }
    return deliver();
  }

  if (mode === "scroll") {
    progress = progressNow();
    targetProgress = progress;
    timeline.seek(progress * duration);
    if (root && typeof root.addEventListener === "function") {
      onScroll = () => {
        targetProgress = progressNow();
      };
      root.addEventListener("scroll", onScroll, { passive: true });
    }
  }
  if (root && typeof root.addEventListener === "function") {
    for (const type of selectTypes) root.addEventListener(type, onSelect);
  }

  return {
    get mode() {
      return mode;
    },
    get playing() {
      return playing;
    },
    get loop() {
      return loop;
    },
    set loop(value) {
      loop = Boolean(value);
    },
    get speed() {
      return speed;
    },
    set speed(value) {
      const next = Number(value);
      if (Number.isFinite(next)) speed = Math.max(0, next);
    },
    get progress() {
      if (mode === "scroll") return progress;
      return duration > 0 ? timeline.time / duration : 0;
    },
    get time() {
      return timeline.time;
    },
    play() {
      playing = true;
      return this;
    },
    pause() {
      playing = false;
      return this;
    },
    select,
    target() {
      return pose();
    },
    sample() {
      return pose();
    },
    update,
    destroy() {
      if (onScroll && root && typeof root.removeEventListener === "function") {
        root.removeEventListener("scroll", onScroll, { passive: true });
      }
      if (root && typeof root.removeEventListener === "function") {
        for (const type of selectTypes) root.removeEventListener(type, onSelect);
      }
      onScroll = null;
      destroyed = true;
    },
  };
}
