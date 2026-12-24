// Opt-in runtime budget ledger module: tier pass, window, target, max, idle
// and drift budgets; validated and clamped target, max, drift, window, idle
// and pass-cap descriptors; per-pass cost attribution with shares and a pass
// cap; thresholded tier drift alerts; a reduced-motion idle budget; and a
// bounded frame ledger with per-pass totals, frame headroom and status, alert
// history, visibility freeze, tier and settings switching and reset. Plain
// data only: no three import, no GL calls and no DOM listeners.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { passCap: 16, sampleWindow: 60, targetMs: 8, maxMs: 12, idleMs: 0.5, driftMargin: 0.15 },
  medium: { passCap: 8, sampleWindow: 45, targetMs: 10, maxMs: 15, idleMs: 0.25, driftMargin: 0.2 },
  low: { passCap: 4, sampleWindow: 30, targetMs: 12, maxMs: 18, idleMs: 0.1, driftMargin: 0.25 },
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
  if (!finite(value) || value < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
  }
  return value;
}

function range(value, min, max, name) {
  return clamp(number(value, name), min, max);
}

function integer(value, min, max, name) {
  return Math.round(range(value, min, max, name));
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

function mergedSettings(tier, overrides) {
  const opts = optionsOf(overrides, 'settings');
  const merged = {
    targetMs: tier.targetMs,
    maxMs: tier.maxMs,
    driftMargin: tier.driftMargin,
    window: tier.sampleWindow,
    idleMs: tier.idleMs,
    maxPasses: tier.passCap,
  };
  for (const key of Object.keys(merged)) {
    if (opts[key] !== undefined) merged[key] = opts[key];
  }
  const cfg = budgetSettings(merged);
  return {
    ...cfg,
    window: Math.min(tier.sampleWindow, cfg.window),
    maxPasses: Math.min(tier.passCap, cfg.maxPasses),
  };
}

/** Resolve tier budgets for the runtime ledger; unknown tiers fall back to high. */
export function resolveBudgetTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { passCap, sampleWindow, targetMs, maxMs, idleMs, driftMargin } = TIERS[quality];
  return {
    quality,
    passCap,
    sampleWindow,
    targetMs,
    maxMs,
    idleMs,
    driftMargin,
    enabled: true,
  };
}

/**
 * Validated ledger descriptor: target and max frame time, drift margin, ring
 * window, reduced-motion idle budget and per-frame pass cap. Numeric fields
 * clamp to safe ranges, window and maxPasses round to whole counts and maxMs
 * is lifted to targetMs; non-finite or non-number values throw.
 */
export function budgetSettings(options = {}) {
  const opts = optionsOf(options, 'budgetSettings');
  const targetMs = opts.targetMs === undefined
    ? 8
    : range(opts.targetMs, 1, 50, 'budgetSettings: targetMs');
  const requestedMax = opts.maxMs === undefined
    ? 12
    : range(opts.maxMs, 1, 100, 'budgetSettings: maxMs');
  const maxMs = Math.max(targetMs, requestedMax);
  const driftMargin = opts.driftMargin === undefined
    ? 0.15
    : range(opts.driftMargin, 0, 1, 'budgetSettings: driftMargin');
  const window = opts.window === undefined
    ? 60
    : integer(opts.window, 4, 240, 'budgetSettings: window');
  const idleMs = opts.idleMs === undefined
    ? 0.5
    : range(opts.idleMs, 0, 10, 'budgetSettings: idleMs');
  const maxPasses = opts.maxPasses === undefined
    ? 16
    : integer(opts.maxPasses, 1, 64, 'budgetSettings: maxPasses');
  return { targetMs, maxMs, driftMargin, window, idleMs, maxPasses };
}

/**
 * Per-pass cost attribution: validates every pass name and millisecond value,
 * sums the frame cost, computes each pass share (0 when the total is 0) and
 * flags when the pass count exceeds the configured cap.
 */
export function passCost(passes, options = {}) {
  if (!Array.isArray(passes)) {
    throw TYPE('passCost: passes must be an array');
  }
  const opts = optionsOf(options, 'passCost');
  const cfg = budgetSettings(opts);
  const list = passes.map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw TYPE(`passCost: passes[${index}] must be an object`);
    }
    if (typeof entry.name !== 'string' || entry.name.trim() === '') {
      throw TYPE(`passCost: passes[${index}].name must be a non-empty string`);
    }
    const ms = nonNegative(entry.ms, `passCost: passes[${index}].ms`);
    return { name: entry.name, ms };
  });
  const totalMs = list.reduce((sum, entry) => sum + entry.ms, 0);
  return {
    count: list.length,
    totalMs,
    maxPasses: cfg.maxPasses,
    overCap: list.length > cfg.maxPasses,
    passes: list.map((entry) => ({
      name: entry.name,
      ms: entry.ms,
      share: totalMs > 0 ? entry.ms / totalMs : 0,
    })),
  };
}

/**
 * Tier drift alert: compares a recent frame time with the baseline frame
 * time. A recent time above maxMs is over; a recent time above the baseline
 * plus the drift margin is drift; everything else is ok. Zero baselines
 * report an infinite ratio when the recent time is positive.
 */
export function driftAlert(baselineMs, recentMs, options = {}) {
  const baseline = nonNegative(baselineMs, 'driftAlert: baselineMs');
  const recent = nonNegative(recentMs, 'driftAlert: recentMs');
  const cfg = budgetSettings(optionsOf(options, 'driftAlert'));
  const threshold = baseline * (1 + cfg.driftMargin);
  const drift = recent - baseline;
  const ratio = baseline > 0
    ? recent / baseline
    : recent > 0
      ? Number.POSITIVE_INFINITY
      : 1;
  const status = recent > cfg.maxMs
    ? 'over'
    : recent > threshold
      ? 'drift'
      : 'ok';
  return {
    baselineMs: baseline,
    recentMs: recent,
    drift,
    ratio,
    threshold,
    driftMargin: cfg.driftMargin,
    targetMs: cfg.targetMs,
    maxMs: cfg.maxMs,
    status,
    alert: status !== 'ok',
  };
}

/**
 * Reduced-motion idle budget: a static frame gets the tier idle budget and a
 * single max frame, while a moving scene gets the tier target time and the
 * ring window. Tier values are defaults and flat overrides clamp through
 * budgetSettings.
 */
export function idleBudget(options = {}) {
  const opts = optionsOf(options, 'idleBudget');
  const tier = resolveBudgetTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = mergedSettings(tier, opts);
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'idleBudget: reducedMotion');
  const budgetMs = reducedMotion ? cfg.idleMs : cfg.targetMs;
  return {
    tier: tier.quality,
    reducedMotion,
    idle: reducedMotion,
    idleMs: cfg.idleMs,
    targetMs: cfg.targetMs,
    maxMs: cfg.maxMs,
    budgetMs,
    maxFrames: reducedMotion ? 1 : cfg.window,
    maxPasses: cfg.maxPasses,
    enabled: tier.enabled,
  };
}

function cloneFrame(frame) {
  if (frame === null) return null;
  return {
    ...frame,
    passes: frame.passes.map((entry) => ({ ...entry })),
    drift: frame.drift === null ? null : { ...frame.drift },
  };
}

/**
 * Runtime budget ledger: a bounded window of recorded frames with per-pass
 * attribution, frame status and headroom, drift alerts, reduced-motion idle
 * budget, visibility freeze, tier and settings switching, baseline control
 * and reset. Callers record plain frame and pass timings; GL and DOM stay
 * outside the module.
 */
export function createBudgetLedger(options = {}) {
  const opts = optionsOf(options, 'createBudgetLedger');
  let tier = resolveBudgetTier(opts.tier === undefined ? 'high' : opts.tier);
  let overrides = opts.settings === undefined
    ? {}
    : optionsOf(opts.settings, 'createBudgetLedger: settings');
  let cfg = mergedSettings(tier, overrides);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createBudgetLedger: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createBudgetLedger: visible');
  const initialBaseline = opts.baselineMs === undefined || opts.baselineMs === null
    ? null
    : nonNegative(opts.baselineMs, 'createBudgetLedger: baselineMs');
  let baselineMs = initialBaseline;
  let entries = [];
  let alerts = [];
  let frames = 0;
  let open = false;
  let currentPasses = [];
  let lastFrame = null;

  function trim() {
    if (entries.length > cfg.window) entries = entries.slice(-cfg.window);
    if (alerts.length > cfg.window) alerts = alerts.slice(-cfg.window);
  }

  function frameStatus(frameMs) {
    if (reducedMotion) {
      const budgetMs = cfg.idleMs;
      const status = frameMs <= budgetMs ? 'idle' : 'over';
      const headroom = clamp((budgetMs - frameMs) / Math.max(budgetMs, 1e-9), -1, 1);
      return { budgetMs, status, headroom };
    }
    const status = frameMs > cfg.maxMs ? 'over' : frameMs < cfg.targetMs ? 'under' : 'ok';
    const headroom = clamp((cfg.targetMs - frameMs) / cfg.targetMs, -1, 1);
    return { budgetMs: cfg.targetMs, status, headroom };
  }

  function passTotals() {
    const totals = new Map();
    for (const entry of entries) {
      for (const pass of entry.passes) {
        const row = totals.get(pass.name) ?? { name: pass.name, ms: 0, count: 0 };
        row.ms += pass.ms;
        row.count += 1;
        totals.set(pass.name, row);
      }
    }
    const list = [...totals.values()].map((row) => ({
      ...row,
      avgMs: row.count > 0 ? row.ms / row.count : 0,
    }));
    const totalMs = list.reduce((sum, row) => sum + row.ms, 0);
    for (const row of list) {
      row.share = totalMs > 0 ? row.ms / totalMs : 0;
    }
    list.sort((a, b) => b.ms - a.ms || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return { totalMs, passes: list };
  }

  function recordFrame(frameMs, passes) {
    const ms = nonNegative(frameMs, 'createBudgetLedger: frameMs');
    const attribution = passCost(passes, cfg);
    const budget = frameStatus(ms);
    if (!visible) {
      return {
        index: frames + 1,
        frameMs: ms,
        budgetMs: cfg.targetMs,
        status: 'paused',
        headroom: 0,
        totalPassMs: attribution.totalMs,
        passes: attribution.passes,
        count: attribution.count,
        overCap: attribution.overCap,
        drift: null,
        alert: null,
        recorded: false,
      };
    }
    if (baselineMs === null) baselineMs = ms;
    let drift = null;
    let alert = null;
    if (reducedMotion) {
      alert = budget.status === 'over' ? 'over' : null;
    } else {
      drift = driftAlert(baselineMs, ms, cfg);
      alert = drift.alert ? drift.status : null;
    }
    const frame = {
      index: frames + 1,
      frameMs: ms,
      budgetMs: budget.budgetMs,
      status: budget.status,
      headroom: budget.headroom,
      totalPassMs: attribution.totalMs,
      passes: attribution.passes,
      count: attribution.count,
      overCap: attribution.overCap,
      drift,
      alert,
      recorded: true,
    };
    entries.push(frame);
    frames += 1;
    if (alert !== null) {
      alerts.push({ index: frames, frameMs: ms, status: alert });
    }
    trim();
    lastFrame = frame;
    return cloneFrame(frame);
  }

  function snapshot() {
    const totals = passTotals();
    const last = lastFrame === null ? null : cloneFrame(lastFrame);
    return {
      tier: tier.quality,
      passCap: tier.passCap,
      sampleWindow: tier.sampleWindow,
      targetMs: cfg.targetMs,
      maxMs: cfg.maxMs,
      driftMargin: cfg.driftMargin,
      window: cfg.window,
      idleMs: cfg.idleMs,
      maxPasses: cfg.maxPasses,
      reducedMotion,
      visible,
      baselineMs,
      frames,
      recorded: entries.length,
      overFrames: entries.filter((entry) => entry.status === 'over').length,
      alertCount: alerts.length,
      status: !visible ? 'hidden' : last === null ? 'idle' : last.status,
      alert: last === null ? null : last.alert,
      frameMs: last === null ? 0 : last.frameMs,
      headroom: last === null ? 0 : last.headroom,
      totalPassMs: totals.totalMs,
      passes: totals.passes,
      lastFrame: last,
      alerts: alerts.map((entry) => ({ ...entry })),
      idle: idleBudget({ ...cfg, tier: tier.quality, reducedMotion }),
      enabled: tier.enabled,
    };
  }

  function setTier(nextTier) {
    tier = resolveBudgetTier(nextTier);
    cfg = mergedSettings(tier, overrides);
    trim();
    return { ...tier };
  }

  function setSettings(next) {
    overrides = optionsOf(next, 'createBudgetLedger.setSettings');
    cfg = mergedSettings(tier, overrides);
    trim();
    return { ...cfg };
  }

  function setBaseline(value) {
    baselineMs = value === null || value === undefined
      ? null
      : nonNegative(value, 'createBudgetLedger.setBaseline: baselineMs');
    return baselineMs;
  }

  function beginFrame() {
    open = true;
    currentPasses = [];
    return open;
  }

  function addPass(name, ms) {
    if (!open) {
      throw TYPE('createBudgetLedger.addPass: call beginFrame before adding passes');
    }
    if (typeof name !== 'string' || name.trim() === '') {
      throw TYPE('createBudgetLedger.addPass: name must be a non-empty string');
    }
    const value = nonNegative(ms, 'createBudgetLedger.addPass: ms');
    currentPasses.push({ name, ms: value });
    return { name, ms: value };
  }

  function endFrame(frameMs) {
    if (!open) {
      throw TYPE('createBudgetLedger.endFrame: call beginFrame before ending a frame');
    }
    const passes = currentPasses;
    open = false;
    currentPasses = [];
    return recordFrame(frameMs, passes);
  }

  function record(frameMs, passes = []) {
    if (!Array.isArray(passes)) {
      throw TYPE('createBudgetLedger.record: passes must be an array');
    }
    return recordFrame(frameMs, passes);
  }

  function attribution() {
    return passTotals();
  }

  function passes() {
    return passTotals().passes;
  }

  function idle() {
    return idleBudget({ ...cfg, tier: tier.quality, reducedMotion });
  }

  function reset() {
    entries = [];
    alerts = [];
    frames = 0;
    open = false;
    currentPasses = [];
    lastFrame = null;
    baselineMs = initialBaseline;
    return snapshot();
  }

  function update(dt, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createBudgetLedger.update: dt must be a finite number at least 0');
    }
    const states = optionsOf(state, 'createBudgetLedger.update');
    if (states.tier !== undefined) setTier(states.tier);
    if (states.settings !== undefined) setSettings(states.settings);
    if (states.reducedMotion !== undefined) {
      const next = booleanOf(states.reducedMotion, 'createBudgetLedger.update: reducedMotion');
      if (next !== reducedMotion) baselineMs = null;
      reducedMotion = next;
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createBudgetLedger.update: visible');
    }
    return snapshot();
  }

  return {
    setTier,
    setSettings,
    setBaseline,
    beginFrame,
    addPass,
    endFrame,
    record,
    attribution,
    passes,
    idle,
    reset,
    update,
    snapshot,
    state: snapshot,
    get tier() { return tier.quality; },
    get passCap() { return tier.passCap; },
    get sampleWindow() { return tier.sampleWindow; },
    get targetMs() { return cfg.targetMs; },
    get maxMs() { return cfg.maxMs; },
    get driftMargin() { return cfg.driftMargin; },
    get window() { return cfg.window; },
    get idleMs() { return cfg.idleMs; },
    get maxPasses() { return cfg.maxPasses; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get baselineMs() { return baselineMs; },
    get frames() { return frames; },
    get overFrames() { return entries.filter((entry) => entry.status === 'over').length; },
    get alerts() { return alerts.map((entry) => ({ ...entry })); },
    get lastFrame() { return lastFrame === null ? null : cloneFrame(lastFrame); },
    get enabled() { return tier.enabled; },
  };
}
