// Opt-in intro curtain module: a weighted, monotonic loading progress state
// machine (idle, loading, ready, revealing, done) with a minimum display time,
// a timeout that reveals anyway, a skip control, an instant reveal under
// reduced motion, progress-arc and curtain-panel descriptors and a pure DOM
// reveal handoff. Plain data only: no three import, no scene objects and no DOM
// writes.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const REVEAL_DURATION = 500;
const DIRECTIONS = ['up', 'down', 'left', 'right'];

function number(value, name) {
  if (!finite(value)) {
    throw TYPE(`${name} must be a finite number`);
  }
  return value;
}

function nonNegative(value, name) {
  const numeric = number(value, name);
  if (numeric < 0) {
    throw TYPE(`${name} must be at least 0`);
  }
  return numeric;
}

function positive(value, name) {
  const numeric = number(value, name);
  if (!(numeric > 0)) {
    throw TYPE(`${name} must be greater than 0`);
  }
  return numeric;
}

function positiveInteger(value, name) {
  if (!Number.isInteger(value) || value <= 0) {
    throw TYPE(`${name} must be a positive integer`);
  }
  return value;
}

function booleanOf(value, name) {
  if (typeof value !== 'boolean') {
    throw TYPE(`${name} must be a boolean`);
  }
  return value;
}

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function taskIdOf(value, name) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw TYPE(`${name} must be a non-empty string`);
  }
  return value;
}

/**
 * Intro controller. `addTask(id, weight)` registers a weighted task and starts
 * loading; `progressTask` and `completeTask` advance it without ever letting
 * the weighted progress decrease; `tick(dt)` advances time in milliseconds;
 * `skip()` reveals instantly. Once every task is complete and minDuration has
 * elapsed the state becomes ready, then revealing for the curtain animation,
 * then done. The timeout marks timedOut and reveals anyway, and reduced motion
 * reveals instantly as soon as the intro can reveal.
 */
export function createIntro(options = {}) {
  const opts = optionsOf(options, 'createIntro');
  const minDuration = opts.minDuration === undefined
    ? 600
    : nonNegative(opts.minDuration, 'createIntro: minDuration');
  const timeout = opts.timeout === undefined
    ? 5000
    : nonNegative(opts.timeout, 'createIntro: timeout');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createIntro: reducedMotion');
  const tasks = new Map();
  let state = 'idle';
  let progress = 0;
  let elapsed = 0;
  let revealElapsed = 0;
  let timedOut = false;
  let skipped = false;

  function allComplete() {
    if (tasks.size === 0) return false;
    for (const task of tasks.values()) {
      if (task.ratio < 1) return false;
    }
    return true;
  }

  function recalc() {
    let total = 0;
    let weighted = 0;
    for (const task of tasks.values()) {
      total += task.weight;
      weighted += task.weight * task.ratio;
    }
    const raw = total === 0 ? 0 : weighted / total;
    progress = Math.max(progress, clamp(raw, 0, 1));
  }

  function finish() {
    state = 'done';
    revealElapsed = REVEAL_DURATION;
  }

  function checkComplete() {
    if (state !== 'loading' || !allComplete()) return;
    if (reducedMotion) {
      finish();
    } else if (elapsed >= minDuration) {
      state = 'ready';
      revealElapsed = 0;
    }
  }

  function snapshot() {
    const reveal = state === 'done'
      ? 1
      : state === 'revealing'
        ? clamp(revealElapsed / REVEAL_DURATION, 0, 1)
        : 0;
    return {
      state,
      progress,
      timedOut,
      skipped,
      reducedMotion,
      elapsed,
      minDuration,
      timeout,
      reveal,
      tasks: [...tasks.values()].map((task) => ({
        id: task.id,
        weight: task.weight,
        ratio: task.ratio,
        done: task.ratio >= 1,
      })),
      taskCount: tasks.size,
    };
  }

  function addTask(id, weight) {
    const taskId = taskIdOf(id, 'createIntro.addTask: id');
    if (tasks.has(taskId)) {
      throw TYPE(`createIntro.addTask: duplicate task ${taskId}`);
    }
    const taskWeight = positive(weight, 'createIntro.addTask: weight');
    if (state !== 'idle' && state !== 'loading') {
      throw TYPE(`createIntro.addTask: cannot add a task while ${state}`);
    }
    tasks.set(taskId, { id: taskId, weight: taskWeight, ratio: 0 });
    if (state === 'idle') state = 'loading';
    recalc();
    checkComplete();
    return snapshot();
  }

  function progressTask(id, ratio) {
    const taskId = taskIdOf(id, 'createIntro.progressTask: id');
    const task = tasks.get(taskId);
    if (task === undefined) {
      throw TYPE(`createIntro.progressTask: unknown task ${taskId}`);
    }
    const value = clamp(number(ratio, 'createIntro.progressTask: ratio'), 0, 1);
    task.ratio = Math.max(task.ratio, value);
    recalc();
    checkComplete();
    return snapshot();
  }

  function completeTask(id) {
    const taskId = taskIdOf(id, 'createIntro.completeTask: id');
    const task = tasks.get(taskId);
    if (task === undefined) {
      throw TYPE(`createIntro.completeTask: unknown task ${taskId}`);
    }
    task.ratio = 1;
    recalc();
    checkComplete();
    return snapshot();
  }

  function tick(dt) {
    const delta = nonNegative(dt, 'createIntro.tick: dt');
    if (state === 'done') return snapshot();
    elapsed += delta;
    if (state === 'loading') {
      if (allComplete()) {
        if (reducedMotion) {
          finish();
        } else if (elapsed >= minDuration) {
          state = 'ready';
          revealElapsed = 0;
        }
      } else if (elapsed >= timeout) {
        timedOut = true;
        if (reducedMotion) {
          finish();
        } else {
          state = 'ready';
          revealElapsed = 0;
        }
      }
      return snapshot();
    }
    if (state === 'ready') {
      state = 'revealing';
      revealElapsed = delta;
      if (revealElapsed >= REVEAL_DURATION) finish();
      return snapshot();
    }
    if (state === 'revealing') {
      revealElapsed += delta;
      if (revealElapsed >= REVEAL_DURATION) finish();
      return snapshot();
    }
    return snapshot();
  }

  function skip() {
    if (state === 'done') return snapshot();
    skipped = true;
    finish();
    return snapshot();
  }

  return {
    addTask,
    progressTask,
    completeTask,
    tick,
    skip,
    snapshot,
    get state() { return state; },
    get progress() { return progress; },
    get timedOut() { return timedOut; },
    get skipped() { return skipped; },
    get reducedMotion() { return reducedMotion; },
    get reveal() {
      if (state === 'done') return 1;
      if (state === 'revealing') return clamp(revealElapsed / REVEAL_DURATION, 0, 1);
      return 0;
    },
  };
}

/**
 * Progress-arc descriptor for an SVG circle of the given radius:
 * `circumference`, visible `dash` length, remaining `gap` and stroke `offset`.
 */
export function arcDescriptor(progress, options = {}) {
  const value = clamp(number(progress, 'arcDescriptor: progress'), 0, 1);
  const opts = optionsOf(options, 'arcDescriptor');
  const radius = opts.radius === undefined ? 24 : positive(opts.radius, 'arcDescriptor: radius');
  const circumference = 2 * Math.PI * radius;
  return {
    progress: value,
    radius,
    circumference,
    dash: circumference * value,
    gap: circumference * (1 - value),
    offset: circumference * (1 - value),
  };
}

/**
 * Curtain descriptor: divides `t` across `panels` with a per-panel smoothstep
 * slice and returns signed normalized scroll offsets (0 closed to -1 for
 * up/left, +1 for down/right).
 */
export function curtainDescriptor(t, options = {}) {
  const value = clamp(number(t, 'curtainDescriptor: t'), 0, 1);
  const opts = optionsOf(options, 'curtainDescriptor');
  const panels = opts.panels === undefined
    ? 5
    : positiveInteger(opts.panels, 'curtainDescriptor: panels');
  const direction = opts.direction === undefined ? 'up' : opts.direction;
  if (!DIRECTIONS.includes(direction)) {
    throw TYPE('curtainDescriptor: direction must be up, down, left or right');
  }
  const sign = direction === 'up' || direction === 'left' ? -1 : 1;
  const offsets = [];
  for (let index = 0; index < panels; index += 1) {
    const local = clamp(value * panels - index, 0, 1);
    const eased = local * local * (3 - 2 * local);
    offsets.push(eased === 0 ? 0 : sign * eased);
  }
  return { t: value, panels, direction, sign, offsets };
}

/** DOM handoff for the reveal: the page is no longer busy or inert. */
export function domHandoff() {
  return { ariaBusy: false, inert: false };
}
