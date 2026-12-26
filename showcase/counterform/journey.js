// Counterform M2: five camera sections on one master progress.
//
// Progress is a single number in [0, chapters.length - 1]; a chapter is the
// nearest whole number. Navigation only moves the target, and the tween runs on
// a fixed 4 ms substep fed by an integer microsecond accumulator, so the same
// elapsed time lands on the same progress at 60 Hz and at 120 Hz. Ambient drift
// is a separate clock that never touches progress and is zero under reduced
// motion. Readiness is a weighted registry of real tasks: no call to
// `advanceTime` can open the first-frame gate, which is what makes it readiness
// rather than a timer.

export const SUBSTEP_MS = 4;
export const SUBSTEP_NS = SUBSTEP_MS * 1000000;
// v3: 300 ms of travel, the top of the published 200 to 300 ms band for a substantial screen
// change (direction section 2.3). The step is one gesture, one chapter; the camera holds the
// sheet's ground while it moves and no readable type is drawn until it stops.
export const TWEEN_MS = 300;
export const DRIFT = Object.freeze({ amplitude: 0.045, periodMs: 24000 });

// The wheel contract from
// reports\2026-12-25-proscenium-research-16-scroll-wheel-input.md section 2: a full notch steps at
// once, a stream accumulates to one step of 120 px, one gesture yields one step under a 500 ms
// lock, and a 120 ms quiet ends a gesture. Time is the journey's own clock, so no wall clock is
// read and the same sequence of deltas always lands on the same chapter.
export const WHEEL = Object.freeze({
  notchPx: 90,
  notchGapMs: 60,
  floorPx: 120,
  settleMs: 120,
  // The lock equals the settle: 300 ms of travel, the stagger, the arrive and the accent, so a
  // second deliberate notch cannot step while the first chapter is still arriving (direction 6.1).
  lockMs: 660,
  clampPx: 200,
});

export const CHAPTERS = Object.freeze([
  Object.freeze({
    id: 'sheet',
    title: 'The sheet',
    camera: Object.freeze({ position: Object.freeze([0, 0, 4200]), lookAt: Object.freeze([0, 0, 0]), fov: 40 }),
  }),
  Object.freeze({
    id: 'size',
    title: 'Size',
    camera: Object.freeze({ position: Object.freeze([0, 0, 2000]), lookAt: Object.freeze([0, 0, -6500]), fov: 46 }),
  }),
  Object.freeze({
    id: 'weight',
    title: 'Weight',
    camera: Object.freeze({ position: Object.freeze([900, 120, -1800]), lookAt: Object.freeze([0, 0, -4200]), fov: 44 }),
  }),
  Object.freeze({
    id: 'measure',
    title: 'Measure',
    camera: Object.freeze({ position: Object.freeze([0, 0, -3800]), lookAt: Object.freeze([0, 0, -5200]), fov: 42 }),
  }),
  Object.freeze({
    id: 'direction',
    title: 'Direction',
    camera: Object.freeze({ position: Object.freeze([0, 0, -5200]), lookAt: Object.freeze([0, 0, -8200]), fov: 38 }),
  }),
]);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clamp01 = (value) => clamp(value, 0, 1);
const smooth = (value) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};

/** Even chapter sections on the one master progress, as [start, end) pairs. */
export function chapterRanges(count = CHAPTERS.length) {
  const step = 1 / count;
  return Array.from({ length: count }, (_, index) => ({
    index,
    start: index * step,
    end: (index + 1) * step,
    center: index,
  }));
}

/** The chapter nearest a continuous progress value. */
export function chapterAt(progress) {
  return clamp(Math.round(progress), 0, CHAPTERS.length - 1);
}

export function createJourney(options = {}) {
  const reducedMotion = options.reducedMotion === true;
  const chapters = options.chapters ?? CHAPTERS;
  const drift = { ...DRIFT, ...(options.drift ?? {}) };
  return {
    chapters,
    reducedMotion,
    drift,
    progress: 0,
    target: 0,
    from: 0,
    tweenMs: 0,
    elapsedUs: 0,
    pendingNs: 0,
    steps: 0,
    driftMs: 0,
    chapter: 0,
    wheel: { acc: 0, lastAtMs: null, lockUntilMs: 0 },
  };
}

function beginTween(state, target) {
  const next = clamp(target, 0, state.chapters.length - 1);
  if (next === state.target && state.tweenMs === 0) return;
  state.from = state.progress;
  state.target = next;
  state.tweenMs = 0;
}

/** Move one chapter forward or back; the master progress tweens to it. */
export function stepChapter(state, direction) {
  beginTween(state, chapterAt(state.target) + Math.sign(direction));
  return state;
}

export function setChapter(state, index, { animate = false } = {}) {
  const next = clamp(Math.round(index), 0, state.chapters.length - 1);
  if (!animate) {
    state.progress = next;
    state.from = next;
    state.target = next;
    state.tweenMs = 0;
    state.chapter = next;
    return state;
  }
  beginTween(state, next);
  return state;
}

export function home(state) {
  return setChapter(state, 0, { animate: true });
}

export function end(state) {
  return setChapter(state, state.chapters.length - 1, { animate: true });
}

/**
 * One wheel event of clamped CSS pixels, at the journey's own clock. A notch of 90 px or more
 * after a 60 ms gap steps immediately; anything else accumulates and steps once at 120 px; the
 * 500 ms lock covers the step, and the intent it banks is spent rather than saved, so one gesture
 * yields one step and a held repeat steps no faster than the lock. Returns the signed step taken.
 */
export function wheel(state, deltaY) {
  const raw = Number(deltaY) || 0;
  const px = Math.min(WHEEL.clampPx, Math.max(-WHEEL.clampPx, raw));
  const at = state.elapsedUs / 1000;
  const w = state.wheel ?? (state.wheel = { acc: 0, lastAtMs: null, lockUntilMs: 0 });
  const gap = w.lastAtMs === null ? Infinity : at - w.lastAtMs;
  w.lastAtMs = at;

  // A 120 ms quiet ends the gesture, and what it left behind is not carried into the next one.
  if (gap >= WHEEL.settleMs) w.acc = 0;
  // A lock that has run out takes its banked intent with it.
  if (w.lockUntilMs > 0 && at >= w.lockUntilMs) {
    w.acc = 0;
    w.lockUntilMs = 0;
  }
  if (at < w.lockUntilMs) {
    w.acc += px;
    return 0;
  }
  if (Math.abs(px) >= WHEEL.notchPx && gap >= WHEEL.notchGapMs) {
    return stepFromWheel(state, px > 0 ? 1 : -1, at);
  }
  if (w.acc !== 0 && Math.sign(px) !== Math.sign(w.acc)) w.acc = 0;
  w.acc += px;
  if (Math.abs(w.acc) >= WHEEL.floorPx) {
    return stepFromWheel(state, w.acc > 0 ? 1 : -1, at);
  }
  return 0;
}

function stepFromWheel(state, direction, at) {
  const before = state.target;
  stepChapter(state, direction);
  if (state.target === before) return 0;
  state.wheel.acc = 0;
  state.wheel.lockUntilMs = at + WHEEL.lockMs;
  return direction;
}

/** Touch drag steps one chapter per 90 CSS px of horizontal travel. */
export function drag(state, deltaX) {
  const travel = Number(deltaX) || 0;
  if (Math.abs(travel) < 90) return 0;
  const direction = travel < 0 ? 1 : -1;
  const before = state.target;
  stepChapter(state, direction);
  return state.target === before ? 0 : direction;
}

const NEXT_KEYS = new Set(['ArrowDown', 'ArrowRight', 'PageDown', ' ']);
const PREV_KEYS = new Set(['ArrowUp', 'ArrowLeft', 'PageUp']);

/**
 * Keyboard contract: arrows and page keys step, Home and End go to the ends. A stepping key is a
 * deliberate notch on the same stepper as the wheel, so it is spent inside the 500 ms lock;
 * when it steps it clears the wheel accumulator, ends the gesture and takes the lock itself.
 * Home and End are destination jumps: they end the gesture and clear the bank, never wait.
 */
export function key(state, name) {
  const at = state.elapsedUs / 1000;
  const w = state.wheel ?? (state.wheel = { acc: 0, lastAtMs: null, lockUntilMs: 0 });
  if (NEXT_KEYS.has(name) || PREV_KEYS.has(name)) {
    if (w.lockUntilMs > 0 && at < w.lockUntilMs) {
      w.acc = 0;
      return 0;
    }
    if (w.lockUntilMs > 0 && at >= w.lockUntilMs) w.lockUntilMs = 0;
    w.acc = 0;
    w.lastAtMs = at;
    return stepFromWheel(state, NEXT_KEYS.has(name) ? 1 : -1, at);
  }
  if (name === 'Home') {
    w.acc = 0;
    w.lastAtMs = at;
    home(state);
    return -1;
  }
  if (name === 'End') {
    w.acc = 0;
    w.lastAtMs = at;
    end(state);
    return 1;
  }
  return 0;
}

/**
 * Advance by wall-clock milliseconds on a fixed substep. Fractional time is
 * kept in integer microseconds, so a 60 Hz and a 120 Hz sequence that cover the
 * same elapsed time run exactly the same substeps.
 */
export function advance(state, deltaMs) {
  const delta = Number(deltaMs);
  if (!Number.isFinite(delta) || delta <= 0) return state;
  state.pendingNs += Math.round(delta * 1000000);
  while (state.pendingNs >= SUBSTEP_NS) {
    state.pendingNs -= SUBSTEP_NS;
    state.elapsedUs += SUBSTEP_MS * 1000;
    state.steps += 1;
    if (state.tweenMs < TWEEN_MS) {
      state.tweenMs = Math.min(TWEEN_MS, state.tweenMs + SUBSTEP_MS);
      state.progress = state.from + (state.target - state.from) * smooth(state.tweenMs / TWEEN_MS);
      if (state.tweenMs === TWEEN_MS) state.progress = state.target;
    }
    if (!state.reducedMotion) {
      state.driftMs = (state.driftMs + SUBSTEP_MS) % state.drift.periodMs;
    }
  }
  state.chapter = chapterAt(state.progress);
  return state;
}

/** Ambient drift in world units. Exactly zero under reduced motion. */
export function driftOffset(state) {
  if (state.reducedMotion) return { x: 0, y: 0 };
  const phase = (state.driftMs / state.drift.periodMs) * Math.PI * 2;
  return {
    x: Math.sin(phase) * state.drift.amplitude,
    y: Math.cos(phase * 0.7) * state.drift.amplitude * 0.5,
  };
}

/** The camera at the current progress: keyframes lerped, drift added. */
export function cameraAt(state) {
  const chapters = state.chapters;
  const progress = clamp(state.progress, 0, chapters.length - 1);
  const low = Math.floor(progress);
  const high = Math.min(chapters.length - 1, low + 1);
  const blend = smooth(progress - low);
  const a = chapters[low].camera;
  const b = chapters[high].camera;
  const mix = (left, right) => left + (right - left) * blend;
  const drift = driftOffset(state);
  return {
    position: [
      mix(a.position[0], b.position[0]) + drift.x,
      mix(a.position[1], b.position[1]) + drift.y,
      mix(a.position[2], b.position[2]),
    ],
    lookAt: [
      mix(a.lookAt[0], b.lookAt[0]),
      mix(a.lookAt[1], b.lookAt[1]),
      mix(a.lookAt[2], b.lookAt[2]),
    ],
    fov: mix(a.fov, b.fov),
  };
}

/** The five chapter ticks drawn in GL, with the active one marked. */
export function chapterTicks(state, { width = 120, gap = 14 } = {}) {
  const count = state.chapters.length;
  const origin = -((count - 1) * gap) / 2;
  return state.chapters.map((chapter, index) => ({
    id: chapter.id,
    title: chapter.title,
    x: origin + index * gap,
    width: 8,
    active: index === state.chapter,
    reached: index <= state.chapter,
    total: width,
  }));
}

/**
 * A weighted readiness registry. `resolve` moves one real task; time passing
 * never does, which is the difference between readiness and a timer.
 */
export function createReadiness(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    throw new TypeError('createReadiness: tasks must be a non-empty array');
  }
  const entries = tasks.map((task, index) => {
    const id = typeof task === 'string' ? task : task.id;
    if (typeof id !== 'string' || id === '') throw new TypeError(`createReadiness: task ${index} has no id`);
    const weight = typeof task === 'string' ? 1 : Number(task.weight ?? 1);
    if (!Number.isFinite(weight) || weight <= 0) throw new TypeError(`createReadiness: task ${id} has no weight`);
    return { id, weight, value: 0 };
  });
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  const state = {
    entries,
    total,
    get progress() {
      return entries.reduce((sum, entry) => sum + (entry.value * entry.weight), 0) / total;
    },
    get ready() {
      return entries.every((entry) => entry.value >= 1);
    },
    pending() {
      return entries.filter((entry) => entry.value < 1).map((entry) => entry.id);
    },
  };
  return state;
}

export function resolveTask(readiness, id, value = 1) {
  const entry = readiness.entries.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`resolveTask: unknown task ${id}`);
  entry.value = clamp01(Number(value));
  return readiness;
}

/**
 * The first frame may draw only when every real task is ready and motion is
 * allowed. A clock is not an argument to this function on purpose.
 */
export function mayDrawFirstFrame({ readiness, reducedMotion = false, contextLost = false }) {
  if (reducedMotion || contextLost) return false;
  return readiness.ready === true;
}

export function introProgress(readiness) {
  return clamp01(readiness.progress);
}
