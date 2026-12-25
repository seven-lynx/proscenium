// Opt-in view transitions module: View Transitions API support probe, an
// interruptible leave-load-enter state machine with per-state progress and
// named easings, a runner with a reduced-motion cut that never hangs when the
// update throws, shared-element rect handoffs, and a route-history transition
// router that resets to idle on a persisted pageshow. Plain data only: no three
// import, no scene objects and no DOM writes.

import { createRouteHistory } from '../scenes/history.js';

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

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

function routeOf(value, name) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw TYPE(`${name} must be a non-empty string`);
  }
  return value;
}

const EASE = {
  linear: (value) => value,
  easeInCubic: (value) => value * value * value,
  easeOutCubic: (value) => 1 - (1 - value) ** 3,
};

const STATE_EASING = {
  idle: 'linear',
  leaving: 'easeInCubic',
  loading: 'linear',
  entering: 'easeOutCubic',
};

const DEFAULT_DURATIONS = {
  leaving: 240,
  loading: 0,
  entering: 280,
};

/** Whether the injected document exposes the View Transitions API. */
export function supportsViewTransitions(doc) {
  if (doc === null || doc === undefined) return false;
  if (typeof doc !== 'object' && typeof doc !== 'function') {
    throw TYPE('supportsViewTransitions: doc must be an object');
  }
  return typeof doc.startViewTransition === 'function';
}

/**
 * Interruptible leave-load-enter transition machine. `start(route)` begins
 * leaving (restarting with the latest route on interruption), `tick(dt)`
 * advances the timed states in milliseconds, `loaded()` marks content ready,
 * `done()` completes the transition and `cancel()` returns to idle. Each
 * snapshot carries the state, linear progress 0-1, eased progress and the name
 * of the state easing.
 */
export function createTransitionMachine(options = {}) {
  const opts = optionsOf(options, 'createTransitionMachine');
  const rawDurations = opts.durations === undefined
    ? {}
    : optionsOf(opts.durations, 'createTransitionMachine: durations');
  const durations = {
    leaving: rawDurations.leaving === undefined
      ? DEFAULT_DURATIONS.leaving
      : nonNegative(rawDurations.leaving, 'createTransitionMachine: durations.leaving'),
    loading: rawDurations.loading === undefined
      ? DEFAULT_DURATIONS.loading
      : nonNegative(rawDurations.loading, 'createTransitionMachine: durations.loading'),
    entering: rawDurations.entering === undefined
      ? DEFAULT_DURATIONS.entering
      : nonNegative(rawDurations.entering, 'createTransitionMachine: durations.entering'),
  };
  const initial = opts.initialRoute === undefined ? opts.route : opts.initialRoute;
  let active = initial === undefined ? null : routeOf(initial, 'createTransitionMachine: initialRoute');
  let state = 'idle';
  let target = null;
  let from = null;
  let elapsed = 0;
  let ready = false;
  let generation = 0;

  function progressOf() {
    if (state === 'idle') return 0;
    const duration = durations[state];
    if (duration <= 0) {
      return state === 'loading' ? (ready ? 1 : 0) : 1;
    }
    return clamp(elapsed / duration, 0, 1);
  }

  function snapshot() {
    const progress = progressOf();
    const easing = STATE_EASING[state];
    return {
      state,
      route: state === 'idle' ? null : target,
      active,
      from: state === 'idle' ? null : from,
      progress,
      eased: EASE[easing](progress),
      easing,
      elapsed: state === 'idle' ? 0 : elapsed,
      duration: state === 'idle' ? 0 : durations[state],
      loaded: ready,
      generation,
    };
  }

  function settle() {
    for (let guard = 0; guard < 8; guard += 1) {
      if (state === 'leaving' && elapsed >= durations.leaving) {
        state = 'loading';
        elapsed = 0;
        continue;
      }
      if (state === 'loading' && ready && elapsed >= durations.loading) {
        state = 'entering';
        elapsed = 0;
        continue;
      }
      if (state === 'entering' && elapsed >= durations.entering) {
        active = target;
        target = null;
        from = null;
        state = 'idle';
        elapsed = 0;
        ready = false;
        continue;
      }
      break;
    }
  }

  function start(route) {
    const next = routeOf(route, 'createTransitionMachine.start: route');
    generation += 1;
    from = active;
    target = next;
    state = 'leaving';
    elapsed = 0;
    ready = false;
    settle();
    return snapshot();
  }

  function loaded() {
    if (state === 'leaving' || state === 'loading') {
      ready = true;
      settle();
    }
    return snapshot();
  }

  function done() {
    if (state !== 'idle') {
      active = target;
      target = null;
      from = null;
      state = 'idle';
      elapsed = 0;
      ready = false;
    }
    return snapshot();
  }

  function cancel() {
    if (state !== 'idle') {
      state = 'idle';
      target = null;
      from = null;
      elapsed = 0;
      ready = false;
    }
    return snapshot();
  }

  function tick(dt) {
    const delta = nonNegative(dt, 'createTransitionMachine.tick: dt');
    if (state !== 'idle') {
      elapsed += delta;
      settle();
    }
    return snapshot();
  }

  return {
    start,
    loaded,
    done,
    cancel,
    tick,
    advance: tick,
    snapshot,
    get state() { return state; },
    get route() { return state === 'idle' ? null : target; },
    get active() { return active; },
    get progress() { return progressOf(); },
    get eased() { return EASE[STATE_EASING[state]](progressOf()); },
    get easing() { return STATE_EASING[state]; },
    get generation() { return generation; },
  };
}

/**
 * Run a view transition when the document supports it and motion is allowed;
 * otherwise run the update as a cut. An update that throws rejects without
 * leaving a transition hanging (a started transition is skipped).
 */
export function runViewTransition(doc, update, options = {}) {
  if (doc !== null && doc !== undefined && typeof doc !== 'object' && typeof doc !== 'function') {
    throw TYPE('runViewTransition: doc must be an object');
  }
  if (typeof update !== 'function') {
    throw TYPE('runViewTransition: update must be a function');
  }
  const opts = optionsOf(options, 'runViewTransition');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'runViewTransition: reducedMotion');
  const viaView = !reducedMotion && supportsViewTransitions(doc);

  return (async () => {
    if (!viaView) {
      const result = await update();
      return { mode: 'cut', transition: null, result };
    }
    let updatePromise = null;
    let updateResult;
    let called = false;
    const invoke = () => {
      if (updatePromise === null) {
        updatePromise = Promise.resolve().then(() => update()).then((value) => {
          updateResult = value;
          return value;
        });
      }
      return updatePromise;
    };
    let transition;
    try {
      transition = doc.startViewTransition(() => {
        called = true;
        return invoke();
      });
    } catch (error) {
      if (called) throw error;
      const result = await update();
      return { mode: 'cut', transition: null, result };
    }
    try {
      const awaited = transition !== null && typeof transition === 'object'
        && transition.updateCallbackDone !== undefined
        ? transition.updateCallbackDone
        : invoke();
      await awaited;
      await invoke();
    } catch (error) {
      try {
        if (typeof transition?.skipTransition === 'function') transition.skipTransition();
      } catch {
        // Skipping a transition is best effort; the update error still wins.
      }
      throw error;
    }
    return { mode: 'view-transition', transition, result: updateResult };
  })();
}

function rectOf(value, name) {
  const rect = optionsOf(value, name);
  const left = rect.left === undefined ? rect.x : rect.left;
  const top = rect.top === undefined ? rect.y : rect.top;
  const rawWidth = rect.width === undefined ? rect.w : rect.width;
  const rawHeight = rect.height === undefined ? rect.h : rect.height;
  const width = rawWidth === undefined && rect.right !== undefined ? rect.right - left : rawWidth;
  const height = rawHeight === undefined && rect.bottom !== undefined ? rect.bottom - top : rawHeight;
  const l = number(left, `${name}: left`);
  const t = number(top, `${name}: top`);
  const w = number(width, `${name}: width`);
  const h = number(height, `${name}: height`);
  if (w < 0 || h < 0) {
    throw TYPE(`${name}: width and height must be at least 0`);
  }
  return { left: l, top: t, width: w, height: h };
}

function rectListOf(value, name) {
  if (Array.isArray(value)) {
    const list = [];
    const seen = new Set();
    for (let index = 0; index < value.length; index += 1) {
      const item = optionsOf(value[index], `${name}[${index}]`);
      const id = item.id;
      if (typeof id !== 'string' || id.trim() === '') {
        throw TYPE(`${name}[${index}].id must be a non-empty string`);
      }
      if (seen.has(id)) {
        throw TYPE(`${name}: duplicate id ${id}`);
      }
      seen.add(id);
      const source = item.rect === undefined ? item : item.rect;
      list.push({ id, rect: rectOf(source, `${name}[${index}]`) });
    }
    return list;
  }
  const record = optionsOf(value, name);
  const list = [];
  for (const [id, item] of Object.entries(record)) {
    if (id.trim() === '') {
      throw TYPE(`${name}: ids must be non-empty strings`);
    }
    const source = item !== null && typeof item === 'object' && !Array.isArray(item)
      && item.rect !== undefined
      ? item.rect
      : item;
    list.push({ id, rect: rectOf(source, `${name}.${id}`) });
  }
  return list;
}

/**
 * Match shared elements by id between the outgoing and incoming rect lists and
 * return `{ id, from, to }` handoffs in the outgoing order.
 */
export function sharedElementPairs(prevRects, nextRects) {
  const previous = rectListOf(prevRects, 'sharedElementPairs: prevRects');
  const next = rectListOf(nextRects, 'sharedElementPairs: nextRects');
  const byId = new Map(next.map((entry) => [entry.id, entry.rect]));
  const pairs = [];
  for (const entry of previous) {
    const to = byId.get(entry.id);
    if (to === undefined) continue;
    pairs.push({
      id: entry.id,
      from: { ...entry.rect },
      to: { ...to },
    });
  }
  return pairs;
}

/**
 * Bind a transition machine to a route history (an existing history handle or
 * the options for createRouteHistory). Each navigate starts the machine, loads
 * the incoming route, applies the history change, and marks the transition
 * loaded then done; a failed load or route change cancels back to idle. The
 * latest navigate wins, and a persisted pageshow resets the machine to idle.
 */
export function createTransitionRouter(options = {}) {
  const opts = optionsOf(options, 'createTransitionRouter');
  const machine = opts.machine;
  if (machine === null || typeof machine !== 'object') {
    throw TYPE('createTransitionRouter: machine is required');
  }
  for (const name of ['start', 'loaded', 'done', 'cancel']) {
    if (typeof machine[name] !== 'function') {
      throw TYPE(`createTransitionRouter: machine.${name} must be a function`);
    }
  }
  const load = opts.load === undefined ? (id) => id : opts.load;
  if (typeof load !== 'function') {
    throw TYPE('createTransitionRouter: load must be a function');
  }
  if (opts.history === null || opts.history === undefined) {
    throw TYPE('createTransitionRouter: history is required');
  }
  const historyOptions = typeof opts.history === 'object'
    && !Array.isArray(opts.history)
    && typeof opts.history.navigate !== 'function'
    ? opts.history
    : null;
  const routeHistory = historyOptions === null ? opts.history : createRouteHistory(historyOptions);
  if (routeHistory === null || typeof routeHistory !== 'object'
    || typeof routeHistory.navigate !== 'function') {
    throw TYPE('createTransitionRouter: history must expose navigate');
  }
  const originalNavigate = routeHistory.navigate;
  const win = opts.window
    ?? routeHistory.window
    ?? routeHistory.win
    ?? historyOptions?.window
    ?? globalThis.window
    ?? null;
  if (win !== null && win !== undefined && typeof win !== 'object' && typeof win !== 'function') {
    throw TYPE('createTransitionRouter: window must be an object');
  }
  let destroyed = false;
  let sequence = 0;
  let listening = false;

  async function navigate(id, navigateOptions) {
    if (destroyed) {
      throw TYPE('createTransitionRouter.navigate: router has been destroyed');
    }
    const route = routeOf(id, 'createTransitionRouter.navigate: id');
    const token = ++sequence;
    machine.start(route);
    let loadedValue;
    try {
      loadedValue = await load(route);
    } catch (error) {
      if (token === sequence) machine.cancel();
      throw error;
    }
    if (destroyed || token !== sequence) return null;
    machine.loaded();
    let result;
    try {
      result = await originalNavigate.call(routeHistory, route, navigateOptions);
    } catch (error) {
      if (token === sequence) machine.cancel();
      throw error;
    }
    if (destroyed || token !== sequence) return null;
    machine.done();
    return result === undefined ? route : result;
  }

  routeHistory.navigate = function navigateWithTransition(id, navigateOptions) {
    return navigate(id, navigateOptions);
  };

  const onPageShow = (event) => {
    if (event?.persisted) {
      sequence += 1;
      machine.cancel();
    }
  };
  if (win !== null && typeof win.addEventListener === 'function') {
    win.addEventListener('pageshow', onPageShow);
    listening = true;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    sequence += 1;
    if (listening && typeof win?.removeEventListener === 'function') {
      win.removeEventListener('pageshow', onPageShow);
      listening = false;
    }
    routeHistory.navigate = originalNavigate;
    try {
      machine.cancel();
    } catch {
      // A machine that refuses cancel still leaves the router detached.
    }
    if (historyOptions !== null && typeof routeHistory.destroy === 'function') {
      try {
        routeHistory.destroy();
      } catch {
        // Teardown of an owned history is best effort.
      }
    }
  }

  return {
    navigate,
    destroy,
    get route() { return routeHistory.route; },
    get state() {
      if (typeof machine.snapshot === 'function') return machine.snapshot().state;
      return machine.state;
    },
    get history() { return routeHistory; },
    get machine() { return machine; },
  };
}
