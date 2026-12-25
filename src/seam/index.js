// Opt-in route seam contract: a 280 ms asset-deadline seam hold at its
// midpoint, latest-intent-wins interruption, readable loading status, a
// failed-asset retry message, DOM-only route completion and focus return.
// Plain data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const A = (v) => { const x = N(v); if (x < 0) T('nonnegative'); return x; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));
const TIERS = {
  high: { maxHoldMs: 1200, maxDeadlineMs: 600, maxRetries: 3 },
  medium: { maxHoldMs: 600, maxDeadlineMs: 400, maxRetries: 2 },
  low: { maxHoldMs: 200, maxDeadlineMs: 120, maxRetries: 1 },
};
const BEATS = [
  ['intent', 'intentMs', 'linear'],
  ['leave', 'leaveMs', 'easeOutCubic'],
  ['seam', 'seamMs', 'easeInOutCubic'],
  ['arrive', 'arriveMs', 'easeOutQuint'],
  ['settle', 'settleMs', 'easeOutCubic'],
];
const EASE = {
  linear: (t) => t,
  easeOutCubic: (t) => 1 - (1 - t) ** 3,
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - ((-2 * t + 2) ** 3) / 2),
  easeOutQuint: (t) => 1 - (1 - t) ** 5,
};

export const SEAM_BEATS = Object.freeze(BEATS.map((beat) => beat[0]));
export const SEAM_LOADING_COPY = 'Loading the visual layer';
export const SEAM_FAIL_COPY = 'The visual layer could not load. The text experience is still available.';

export function resolveSeamTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality], enabled: true };
}

export function seamSettings(options = {}) {
  const o = O(options);
  const budget = resolveSeamTier(o.tier === undefined ? 'high' : o.tier);
  const bool = (k, d) => (o[k] === undefined ? d : B(o[k]));
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  const ms = (k, d) => Math.round(num(k, d, 0, 5000));
  const reducedMotion = bool('reducedMotion', false);
  const settings = {
    intentMs: ms('intentMs', 80),
    leaveMs: ms('leaveMs', 200),
    seamMs: ms('seamMs', 240),
    arriveMs: ms('arriveMs', 240),
    settleMs: ms('settleMs', 140),
    deadlineMs: Math.round(num('deadlineMs', Math.min(280, budget.maxDeadlineMs), 0, budget.maxDeadlineMs)),
    holdPosition: num('holdPosition', 0.5, 0, 1),
    maxRetries: Math.floor(num('maxRetries', Math.min(3, budget.maxRetries), 0, budget.maxRetries)),
    reducedMotion,
    reducedMotionMs: Math.round(num('reducedMotionMs', 120, 0, 1000)),
  };
  const totalMs = reducedMotion
    ? settings.reducedMotionMs
    : settings.intentMs + settings.leaveMs + settings.seamMs + settings.arriveMs + settings.settleMs;
  return { ...settings, totalMs, tier: budget.quality };
}

export function seamBeats(options = {}) {
  const s = seamSettings(options);
  if (s.reducedMotion) {
    return [{
      id: 'cut', start: 0, end: s.reducedMotionMs, duration: s.reducedMotionMs, easing: 'linear',
    }];
  }
  const rows = [];
  let at = 0;
  for (const [id, key, easing] of BEATS) {
    const duration = s[key];
    rows.push({ id, start: at, end: at + duration, duration, easing });
    at += duration;
  }
  return rows;
}

export function seamProgress(elapsedMs = 0, options = {}) {
  const s = seamSettings(options);
  const rows = seamBeats(s);
  const elapsed = C(N(elapsedMs), 0, s.totalMs);
  let index = rows.length - 1;
  for (let i = 0; i < rows.length; i += 1) {
    if (elapsed < rows[i].end) { index = i; break; }
  }
  const row = rows[index];
  const local = row.duration > 0 ? C((elapsed - row.start) / row.duration, 0, 1) : 1;
  const eased = local === 0 || local === 1 ? local : EASE[row.easing](local);
  return {
    elapsed,
    total: s.totalMs,
    beat: row.id,
    index,
    local,
    eased,
    progress: s.totalMs > 0 ? C(elapsed / s.totalMs, 0, 1) : 1,
    done: elapsed >= s.totalMs,
    reducedMotion: s.reducedMotion,
  };
}

export function seamHold(state = {}, options = {}) {
  const st = O(state);
  const s = seamSettings(options);
  const ready = st.ready === undefined ? false : B(st.ready);
  const at = seamProgress(st.elapsed === undefined ? 0 : A(st.elapsed), s);
  const done = ready && at.done;
  const message = done || ready ? '' : SEAM_LOADING_COPY;
  if (s.reducedMotion) {
    return {
      holding: false,
      position: 1,
      beat: 'cut',
      elapsed: at.elapsed,
      status: done ? 'done' : ready ? 'ready' : 'running',
      message,
    };
  }
  if (!ready && at.elapsed >= s.deadlineMs) {
    return {
      holding: true,
      position: s.holdPosition,
      beat: 'seam',
      elapsed: at.elapsed,
      status: 'holding',
      message: SEAM_LOADING_COPY,
    };
  }
  const sweep = at.beat === 'intent' || at.beat === 'leave' ? 0 : at.beat === 'seam' ? at.local : 1;
  return {
    holding: false,
    position: sweep,
    beat: at.beat,
    elapsed: at.elapsed,
    status: done ? 'done' : ready ? 'ready' : 'running',
    message,
  };
}

export function seamFailure(options = {}) {
  const o = O(options);
  const source = o.source === undefined ? '' : S(o.source);
  const route = o.route === undefined ? '' : S(o.route);
  const retries = o.retries === undefined ? 0 : Math.floor(A(o.retries));
  const maxRetries = o.maxRetries === undefined ? 3 : Math.floor(A(o.maxRetries));
  return {
    copy: SEAM_FAIL_COPY,
    status: 'failed',
    route,
    source,
    focus: source !== '' ? source : route,
    domOnly: true,
    retry: retries < maxRetries,
    retries,
    maxRetries,
  };
}

export function createSeam(options = {}) {
  const o = O(options);
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = seamSettings({ ...(o.settings === undefined ? {} : O(o.settings)), tier });
  let active = o.route === undefined ? '' : S(o.route);
  let source = o.source === undefined ? '' : S(o.source);
  let ready = o.ready === undefined ? false : B(o.ready);
  let elapsed = 0;
  let heldMs = 0;
  let failed = false;
  let reason = '';
  let holding = false;
  let superseded = 0;
  let retries = 0;
  let revision = 0;
  let destroyed = false;

  const maxRetries = () => Math.min(settings.maxRetries, resolveSeamTier(tier).maxRetries);
  const holdAt = () => settings.intentMs + settings.leaveMs + settings.holdPosition * settings.seamMs;
  const snapshot = () => {
    const hold = seamHold({ elapsed, ready }, settings);
    const max = maxRetries();
    const phase = active === '' ? 'idle'
      : failed ? 'failed'
        : hold.holding ? 'holding'
          : hold.status === 'done' ? 'complete' : 'running';
    const broke = phase === 'failed';
    const fail = broke ? seamFailure({ route: active, source, retries, maxRetries: max }) : null;
    return {
      phase,
      beat: broke ? 'failed' : hold.beat,
      elapsed: hold.elapsed,
      total: settings.totalMs,
      progress: settings.totalMs > 0 ? C(hold.elapsed / settings.totalMs, 0, 1) : 1,
      position: hold.position,
      holding: phase === 'holding',
      route: active,
      source,
      ready,
      failed,
      reason,
      focus: broke ? fail.focus : phase === 'complete' ? active : '',
      domOnly: broke,
      retry: broke ? fail.retry : false,
      retries,
      maxRetries: max,
      superseded,
      message: broke ? fail.copy : hold.message,
      copy: broke ? fail.copy : '',
      tier: resolveSeamTier(tier),
      settings: { ...settings },
      revision,
      destroyed,
    };
  };
  const bump = () => { revision += 1; return snapshot(); };
  const reset = () => {
    elapsed = 0;
    heldMs = 0;
    ready = false;
    failed = false;
    reason = '';
    holding = false;
    retries = 0;
  };

  return {
    begin(route, beginOptions = {}) {
      const next = S(route);
      const bo = beginOptions === undefined ? {} : O(beginOptions);
      if (destroyed) return snapshot();
      if (active !== '') superseded += 1;
      active = next;
      source = bo.source === undefined ? source : S(bo.source);
      reset();
      ready = bo.ready === undefined ? false : B(bo.ready);
      return bump();
    },
    tick(dt) {
      const d = A(dt);
      if (destroyed || active === '' || failed) return snapshot();
      if (!(holding && !ready)) elapsed += d;
      const hold = seamHold({ elapsed, ready }, settings);
      if (hold.holding) {
        elapsed = Math.max(holdAt(), settings.deadlineMs);
        heldMs += d;
        holding = true;
        if (heldMs > resolveSeamTier(tier).maxHoldMs) {
          failed = true;
          reason = 'hold-budget';
          holding = false;
        }
        return bump();
      }
      holding = false;
      heldMs = 0;
      return bump();
    },
    assetsReady() {
      if (destroyed) return snapshot();
      ready = true;
      return bump();
    },
    assetsFailed(why = 'asset') {
      if (destroyed || active === '') return snapshot();
      failed = true;
      reason = S(why);
      holding = false;
      return bump();
    },
    retry() {
      if (destroyed || !failed || retries >= maxRetries()) return snapshot();
      retries += 1;
      failed = false;
      reason = '';
      elapsed = 0;
      heldMs = 0;
      ready = false;
      holding = false;
      return bump();
    },
    cancel() {
      if (destroyed) return snapshot();
      active = '';
      source = '';
      reset();
      return bump();
    },
    setTier(next) {
      tier = next;
      settings = seamSettings({ ...settings, tier });
      return bump();
    },
    setSettings(next) {
      const n = O(next);
      settings = seamSettings({ ...settings, ...n, tier });
      return bump();
    },
    snapshot,
    destroy() {
      if (destroyed) return snapshot();
      destroyed = true;
      holding = false;
      return bump();
    },
  };
}
