// Opt-in devtools module: tier HUD, error and timer budgets; validated and
// clamped HUD, budget, alpha, error capacity and opt-in GPU timer descriptors;
// a read-only stats snapshot with fps and budget health; a DOM-safe HUD
// overlay descriptor; a bounded GL error ring; injected-gl GPU timer
// diagnostics; and a devtools rig with reduced-motion freeze, visibility hold,
// tier and settings switching, reset and snapshot. Plain data only: no three
// import, no scene objects and no DOM writes.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { sampleWindow: 120, maxErrors: 32, maxTimers: 16 },
  medium: { sampleWindow: 60, maxErrors: 16, maxTimers: 8 },
  low: { sampleWindow: 24, maxErrors: 8, maxTimers: 0 },
};

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

function number(value, name) {
  if (!finite(value)) {
    throw TYPE(`${name} must be a finite number`);
  }
  return value;
}

function nonNegative(value, name) {
  const numeric = number(value, name);
  if (numeric < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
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

function statsOf(value, name) {
  return optionsOf(value, name);
}

function settingsOf(options, name) {
  const raw = options.settings === undefined
    ? options
    : optionsOf(options.settings, `${name}: settings`);
  return devtoolsSettings(raw);
}

function statsNumber(stats, key, fallback, name) {
  const value = stats[key];
  if (value === undefined) return fallback;
  return nonNegative(value, `${name}: stats.${key}`);
}

function statsBoolean(stats, key, fallback, name) {
  const value = stats[key];
  if (value === undefined) return fallback;
  return booleanOf(value, `${name}: stats.${key}`);
}

function statsTier(stats, name) {
  const value = stats.tier;
  if (value === undefined) return 'high';
  if (typeof value !== 'string' || value.trim() === '') {
    throw TYPE(`${name}: stats.tier must be a non-empty string`);
  }
  return value;
}

/** Resolve tier budgets for the devtools module; unknown tiers fall back to high. */
export function resolveDevtoolsTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { sampleWindow, maxErrors, maxTimers } = TIERS[quality];
  return {
    quality,
    sampleWindow,
    maxErrors,
    maxTimers,
    enabled: true,
  };
}

/**
 * Validated and clamped devtools descriptor: HUD visibility, frame budget in
 * ms, HUD alpha, opt-in GPU timer diagnostics and the GL error ring capacity.
 */
export function devtoolsSettings(options = {}) {
  const opts = optionsOf(options, 'devtoolsSettings');
  const errorCapacity = opts.errorCapacity === undefined
    ? 16
    : Math.floor(clamp(number(opts.errorCapacity, 'devtoolsSettings: errorCapacity'), 1, 256));
  return {
    hud: opts.hud === undefined ? true : booleanOf(opts.hud, 'devtoolsSettings: hud'),
    budgetMs: opts.budgetMs === undefined
      ? 16.7
      : clamp(number(opts.budgetMs, 'devtoolsSettings: budgetMs'), 4, 50),
    alpha: opts.alpha === undefined
      ? 0.85
      : clamp(number(opts.alpha, 'devtoolsSettings: alpha'), 0, 1),
    gpuTimers: opts.gpuTimers === undefined
      ? false
      : booleanOf(opts.gpuTimers, 'devtoolsSettings: gpuTimers'),
    errorCapacity,
  };
}

/**
 * Read-only normalised view of handle.stats(): frame counters, per-frame cost,
 * draw calls, lifecycle flags, fps, budget flag and a single health word.
 */
export function statsSnapshot(stats, options = {}) {
  const raw = statsOf(stats, 'statsSnapshot');
  const opts = optionsOf(options, 'statsSnapshot');
  const cfg = settingsOf(opts, 'statsSnapshot');
  const tier = statsTier(raw, 'statsSnapshot');
  const framesRendered = statsNumber(raw, 'framesRendered', 0, 'statsSnapshot');
  const frameMsP50 = statsNumber(raw, 'frameMsP50', 0, 'statsSnapshot');
  const frameMsP95 = statsNumber(raw, 'frameMsP95', 0, 'statsSnapshot');
  const drawCalls = statsNumber(raw, 'drawCalls', 0, 'statsSnapshot');
  const paused = statsBoolean(raw, 'paused', false, 'statsSnapshot');
  const hidden = statsBoolean(raw, 'hidden', false, 'statsSnapshot');
  const contextLost = statsBoolean(raw, 'contextLost', false, 'statsSnapshot');
  const fps = frameMsP50 > 0 ? 1000 / frameMsP50 : 0;
  const withinBudget = frameMsP95 <= cfg.budgetMs;
  const health = contextLost
    ? 'lost'
    : hidden
      ? 'hidden'
      : paused
        ? 'paused'
        : withinBudget
          ? 'ok'
          : 'over';
  return {
    tier,
    framesRendered,
    frameMsP50,
    frameMsP95,
    drawCalls,
    paused,
    hidden,
    contextLost,
    fps,
    budgetMs: cfg.budgetMs,
    withinBudget,
    health,
  };
}

/**
 * DOM-safe HUD overlay descriptor built from the stats snapshot: aria-hidden,
 * pointer-events none, presentation role, text lines, tone, zero-error flag
 * and the snapshot it was built from.
 */
export function hudDescriptor(stats, options = {}) {
  const opts = optionsOf(options, 'hudDescriptor');
  const cfg = settingsOf(opts, 'hudDescriptor');
  const snapshot = statsSnapshot(stats, { settings: cfg });
  const errorCount = opts.errorCount === undefined
    ? 0
    : Math.floor(nonNegative(opts.errorCount, 'hudDescriptor: errorCount'));
  const zeroErrors = errorCount === 0;
  const tone = snapshot.health === 'lost'
    ? 'error'
    : !zeroErrors || snapshot.health === 'over'
      ? 'warn'
      : snapshot.health === 'paused' || snapshot.health === 'hidden'
        ? 'idle'
        : 'ok';
  const lines = [
    `tier ${snapshot.tier}`,
    `frames ${snapshot.framesRendered}`,
    `frame ${snapshot.frameMsP50.toFixed(1)}/${snapshot.frameMsP95.toFixed(1)} ms`,
    `draws ${snapshot.drawCalls}`,
    snapshot.paused ? 'paused' : snapshot.hidden ? 'hidden' : 'running',
    `errors ${errorCount}`,
  ];
  return {
    ariaHidden: true,
    pointerEvents: 'none',
    role: 'presentation',
    visible: cfg.hud,
    lines,
    text: lines.join('\n'),
    tone,
    zeroErrors,
    errorCount,
    alpha: cfg.alpha,
    snapshot,
  };
}

/**
 * Bounded non-throwing GL error ring: push a where/code/message record, keep
 * the newest capacity records, and read list, last, count, total, zero,
 * clear and snapshot.
 */
export function createErrorWatch(options = {}) {
  const opts = optionsOf(options, 'createErrorWatch');
  const capacity = opts.capacity === undefined
    ? 16
    : Math.floor(clamp(number(opts.capacity, 'createErrorWatch: capacity'), 1, 256));
  const entries = [];
  let total = 0;

  function push(where, code, message = '') {
    if (typeof where !== 'string' || where.trim() === '') {
      throw TYPE('createErrorWatch.push: where must be a non-empty string');
    }
    const numeric = number(code, 'createErrorWatch.push: code');
    if (!Number.isInteger(numeric) || numeric < 0) {
      throw TYPE('createErrorWatch.push: code must be a non-negative integer');
    }
    if (typeof message !== 'string') {
      throw TYPE('createErrorWatch.push: message must be a string');
    }
    total += 1;
    const entry = { index: total, where, code: numeric, message };
    entries.push(entry);
    while (entries.length > capacity) entries.shift();
    return { ...entry };
  }

  function list() {
    return entries.map((entry) => ({ ...entry }));
  }

  function last() {
    return entries.length === 0 ? null : { ...entries[entries.length - 1] };
  }

  function clear() {
    entries.length = 0;
    return { count: 0 };
  }

  function snapshot() {
    return {
      capacity,
      count: entries.length,
      total,
      zero: entries.length === 0,
      last: last(),
      entries: list(),
    };
  }

  return {
    push,
    list,
    last,
    clear,
    snapshot,
    get capacity() { return capacity; },
    get count() { return entries.length; },
    get total() { return total; },
    get zero() { return entries.length === 0; },
  };
}

/**
 * Injected-gl GPU timer diagnostics: reports EXT_disjoint_timer_query_webgl2
 * support, the disjoint flag, the tier timer budget and the opt-in enabled
 * state, with conservative defaults when gl is missing, throws or lacks the
 * extension.
 */
export function gpuTimerDiagnostics(gl, options = {}) {
  const opts = optionsOf(options, 'gpuTimerDiagnostics');
  const cfg = settingsOf(opts, 'gpuTimerDiagnostics');
  const tier = resolveDevtoolsTier(opts.tier === undefined ? 'high' : opts.tier);
  let supported = false;
  let disjoint = false;
  let extension = null;
  if (gl !== null && gl !== undefined) {
    try {
      if (typeof gl.getExtension !== 'function') {
        throw TYPE('gpuTimerDiagnostics: gl.getExtension must be a function');
      }
      const found = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      if (found !== null && found !== undefined) {
        extension = found;
        supported = true;
        if (typeof gl.getParameter === 'function'
          && extension
          && typeof extension.GPU_DISJOINT_EXT === 'number') {
          disjoint = Boolean(gl.getParameter(extension.GPU_DISJOINT_EXT));
        }
      }
    } catch {
      supported = false;
      disjoint = false;
      extension = null;
    }
  }
  const enabled = supported && cfg.gpuTimers && tier.maxTimers > 0;
  return {
    supported,
    enabled,
    disjoint,
    tier: tier.quality,
    maxTimers: tier.maxTimers,
    sampleWindow: tier.sampleWindow,
    extension: extension ? 'EXT_disjoint_timer_query_webgl2' : null,
  };
}

/**
 * Devtools rig: follows the stage stats, owns the GL error ring, reports the
 * HUD and GPU timer diagnostics, freezes under reduced motion or while hidden,
 * switches tier and settings, and exposes reset, update, state, errors, hud
 * and diagnostics.
 */
export function createDevtoolsRig(options = {}) {
  const opts = optionsOf(options, 'createDevtoolsRig');
  let tier = resolveDevtoolsTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = devtoolsSettings(
    opts.settings === undefined
      ? {}
      : optionsOf(opts.settings, 'createDevtoolsRig: settings'),
  );
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createDevtoolsRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createDevtoolsRig: visible');
  let watch = createErrorWatch({ capacity: cfg.errorCapacity });
  let latestStats = null;
  let updates = 0;

  function snapshot() {
    return {
      tier: tier.quality,
      sampleWindow: tier.sampleWindow,
      maxErrors: tier.maxErrors,
      maxTimers: tier.maxTimers,
      hud: cfg.hud,
      budgetMs: cfg.budgetMs,
      alpha: cfg.alpha,
      gpuTimers: cfg.gpuTimers,
      errorCapacity: cfg.errorCapacity,
      updates,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      errorCount: watch.count,
      zeroErrors: watch.zero,
      lastError: watch.last(),
      stats: latestStats === null ? null : { ...latestStats },
    };
  }

  function setTier(nextTier) {
    tier = resolveDevtoolsTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    const settings = optionsOf(next, 'createDevtoolsRig.setSettings');
    const previous = cfg.errorCapacity;
    cfg = devtoolsSettings(settings);
    if (cfg.errorCapacity !== previous) {
      watch = createErrorWatch({ capacity: cfg.errorCapacity });
    }
    return { ...cfg };
  }

  function reset() {
    updates = 0;
    latestStats = null;
    watch = createErrorWatch({ capacity: cfg.errorCapacity });
    return snapshot();
  }

  function update(stats, dt = 0, state = {}) {
    nonNegative(dt, 'createDevtoolsRig.update: dt');
    const states = optionsOf(state, 'createDevtoolsRig.update');
    if (states.tier !== undefined) {
      tier = resolveDevtoolsTier(states.tier);
    }
    if (states.settings !== undefined) {
      setSettings(states.settings);
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createDevtoolsRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createDevtoolsRig.update: visible');
    }
    const snap = statsSnapshot(stats, { settings: cfg });
    latestStats = snap;
    if (reducedMotion || !visible) {
      return snapshot();
    }
    updates += 1;
    return snapshot();
  }

  function hud(statsInput = latestStats) {
    if (statsInput === null || statsInput === undefined) {
      throw TYPE('createDevtoolsRig.hud: stats are required before a HUD read');
    }
    return hudDescriptor(statsInput, { settings: cfg, errorCount: watch.count });
  }

  function error(where, code, message = '') {
    watch.push(where, code, message);
    return snapshot();
  }

  function errors() {
    return watch.list();
  }

  function clearErrors() {
    watch.clear();
    return snapshot();
  }

  function diagnostics(gl) {
    return gpuTimerDiagnostics(gl, { tier: tier.quality, settings: cfg });
  }

  return {
    setTier,
    setSettings,
    reset,
    update,
    record: update,
    hud,
    error,
    errors,
    clearErrors,
    diagnostics,
    snapshot,
    state: snapshot,
    get tier() { return tier.quality; },
    get sampleWindow() { return tier.sampleWindow; },
    get maxErrors() { return tier.maxErrors; },
    get maxTimers() { return tier.maxTimers; },
    get hudEnabled() { return cfg.hud; },
    get budgetMs() { return cfg.budgetMs; },
    get alpha() { return cfg.alpha; },
    get gpuTimers() { return cfg.gpuTimers; },
    get errorCapacity() { return cfg.errorCapacity; },
    get updates() { return updates; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
    get errorCount() { return watch.count; },
    get zeroErrors() { return watch.zero; },
  };
}
