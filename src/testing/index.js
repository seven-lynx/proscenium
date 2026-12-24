// Opt-in scene test kit: deterministic seams and structural checks for headless scene tests.
// Plain data and bookkeeping only: no three imports, no DOM construction, no scene objects.

const TYPE = (message) => new TypeError(message);

function normaliseSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0;
  if (typeof seed === 'string' && seed.trim() !== '') {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }
  throw TYPE('createSeededRandom: seed must be a finite number or a non-empty string');
}

/**
 * Deterministic mulberry32 PRNG returning values in [0, 1), with a reset() that replays the
 * same sequence and a seed property for diagnostics.
 */
export function createSeededRandom(seed = 1) {
  const initial = normaliseSeed(seed);
  let state = initial;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.reset = () => { state = initial; return next; };
  next.seed = initial;
  return next;
}

function checkNumber(value, name, { min = -Infinity, exclusiveMin = false } = {}) {
  if (!Number.isFinite(value) || (exclusiveMin ? value <= min : value < min)) {
    throw TYPE(`createFixedClock: ${name} must be a finite number${exclusiveMin ? ' above ' : ' at least '}${min}`);
  }
  return value;
}

/**
 * Deterministic fixed-step clock: now(), step(seconds), tick(count), reset() and frames().
 * Defaults to 1/60 s steps starting at 0.
 */
export function createFixedClock(options = {}) {
  if (options === null || typeof options !== 'object') {
    throw TYPE('createFixedClock: options must be an object');
  }
  const stepSize = options.step ?? 1 / 60;
  const start = options.start ?? 0;
  checkNumber(stepSize, 'step', { min: 0, exclusiveMin: true });
  checkNumber(start, 'start');
  let time = start;
  let frames = 0;
  return {
    now: () => time,
    frames: () => frames,
    step(seconds = stepSize) {
      checkNumber(seconds, 'step amount', { min: 0 });
      time += seconds;
      frames += 1;
      return time;
    },
    tick(count = 1) {
      if (!Number.isInteger(count) || count < 0) {
        throw TYPE('createFixedClock: tick count must be a non-negative integer');
      }
      for (let i = 0; i < count; i += 1) {
        time += stepSize;
        frames += 1;
      }
      return time;
    },
    reset() {
      time = start;
      frames = 0;
      return time;
    },
  };
}

/**
 * Minimal fake canvas for lifecycle tests: records attributes, context requests and
 * addEventListener/removeEventListener bookkeeping, and can emit events to its listeners.
 */
export function createFakeCanvas({ context = null } = {}) {
  if (context !== null && typeof context !== 'object') {
    throw TYPE('createFakeCanvas: context must be an object or null');
  }
  const listeners = new Map();
  const attributes = {};
  const calls = { contexts: [], added: 0, removed: 0 };
  const canvas = {
    attributes,
    calls,
    parentNode: null,
    setAttribute(name, value) {
      attributes[String(name)] = String(value);
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null;
    },
    getContext(type, attrs) {
      calls.contexts.push({ type, attrs });
      return context;
    },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
      calls.added += 1;
    },
    removeEventListener(type, handler) {
      if (listeners.get(type)?.delete(handler)) calls.removed += 1;
    },
    listenerCount(type) {
      if (type === undefined) {
        let total = 0;
        for (const set of listeners.values()) total += set.size;
        return total;
      }
      return listeners.get(type)?.size ?? 0;
    },
    emit(type, event = {}) {
      for (const handler of [...(listeners.get(type) ?? [])]) handler(event);
    },
    remove() {
      canvas.parentNode?.removeChild?.(canvas);
    },
  };
  return canvas;
}

/**
 * Minimal fake renderer: records render, setPixelRatio, setSize, dispose and
 * forceContextLoss calls in order, and exposes info.render.calls for stage stats.
 */
export function createFakeRenderer({ calls = 1 } = {}) {
  if (!Number.isInteger(calls) || calls < 0) {
    throw TYPE('createFakeRenderer: calls must be a non-negative integer');
  }
  const log = [];
  const renderer = {
    log,
    frames: 0,
    info: { render: { calls } },
    render() {
      renderer.frames += 1;
      log.push('render');
    },
    setPixelRatio(value) {
      log.push(`pixelRatio:${value}`);
    },
    setSize(width, height) {
      log.push(`size:${width}x${height}`);
    },
    getContext() {
      return null;
    },
    dispose() {
      log.push('dispose');
    },
    forceContextLoss() {
      log.push('forceContextLoss');
    },
    disposed() {
      return log.includes('dispose');
    },
    contextLost() {
      return log.includes('forceContextLoss');
    },
  };
  return renderer;
}

const RANGE_KEYS = new Set(['framesRendered', 'drawCalls', 'frameMsP95']);
const VALUE_KEYS = new Set(['tier', 'paused', 'hidden', 'contextLost', 'destroyed']);

function within(actual, expected) {
  if (typeof expected === 'number') {
    return { ok: actual === expected, label: `== ${expected}` };
  }
  if (expected !== null && typeof expected === 'object') {
    const { min = -Infinity, max = Infinity } = expected;
    return { ok: actual >= min && actual <= max, label: `in [${min}, ${max}]` };
  }
  return { ok: false, label: 'invalid expectation' };
}

/**
 * Structural assertion rows over a stage stats object. Each expectation is either a number
 * (exact for counts, { min, max } for ranges) or an exact tier/boolean value. Returns
 * { ok, rows, failures } and never throws on a failing row.
 */
export function checkStageStats(stats, expected = {}) {
  if (stats === null || typeof stats !== 'object') {
    throw TYPE('checkStageStats: stats must be an object');
  }
  if (expected === null || typeof expected !== 'object') {
    throw TYPE('checkStageStats: expected must be an object');
  }
  const rows = [];
  for (const [name, want] of Object.entries(expected)) {
    if (RANGE_KEYS.has(name)) {
      const actual = Number(stats[name]);
      const value = Number.isFinite(actual) ? actual : NaN;
      const check = Number.isFinite(value) ? within(value, want) : { ok: false, label: 'invalid expectation' };
      rows.push({ name, ok: check.ok, actual, expected: want, detail: `${name}=${stats[name]} ${check.label}` });
    } else if (VALUE_KEYS.has(name)) {
      const ok = stats[name] === want;
      rows.push({ name, ok, actual: stats[name], expected: want, detail: `${name}=${String(stats[name])} expected ${String(want)}` });
    } else {
      throw TYPE(`checkStageStats: unsupported expectation "${name}"`);
    }
  }
  const failures = rows.filter((row) => !row.ok).map((row) => row.detail);
  return { ok: failures.length === 0, rows, failures };
}
