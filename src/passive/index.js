// Opt-in passive-only input contract and coarse-pointer audit: passive wheel,
// touch, scroll and key listener descriptors, a no-preventDefault audit,
// coarse-pointer custom-cursor drop, native scroll preservation, gesture
// intent normalization, tier listener and target budgets and a reduced-motion
// static pose.
// Plain data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const EVENTS = [
  'wheel', 'touchstart', 'touchmove', 'touchend', 'scroll',
  'pointerdown', 'pointermove', 'pointerup', 'keydown', 'keyup',
];
const MOTION = ['wheel', 'touchstart', 'touchmove', 'scroll', 'pointerdown', 'pointermove', 'pointerup'];
const VIOLATIONS = ['non-passive', 'prevent-default', 'unknown-event', 'duplicate', 'budget', 'coarse-cursor', 'focusable-canvas'];
const PRIORITY = {
  wheel: 'high', touchstart: 'high', touchmove: 'high', touchend: 'normal', scroll: 'high',
  pointerdown: 'high', pointermove: 'normal', pointerup: 'normal', keydown: 'high', keyup: 'normal',
};
const TIERS = {
  high: { maxListeners: 16, maxTargets: 64, maxSamples: 120, maxViolations: 0 },
  medium: { maxListeners: 12, maxTargets: 32, maxSamples: 90, maxViolations: 0 },
  low: { maxListeners: 8, maxTargets: 16, maxSamples: 60, maxViolations: 0 },
};
const KEYS = ['capture', 'maxListeners', 'maxTargets', 'maxSamples', 'reducedMotion', 'reducedMotionMs'];

export const PASSIVE_EVENTS = Object.freeze([...EVENTS]);
export const PASSIVE_VIOLATIONS = Object.freeze([...VIOLATIONS]);

export function resolvePassiveTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality], enabled: true };
}

export function passiveSettings(options = {}) {
  const o = O(options);
  const budget = resolvePassiveTier(o.tier === undefined ? 'high' : o.tier);
  const bool = (k, d) => (o[k] === undefined ? d : B(o[k]));
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    capture: bool('capture', false),
    maxListeners: Math.round(num('maxListeners', budget.maxListeners, 1, budget.maxListeners)),
    maxTargets: Math.round(num('maxTargets', budget.maxTargets, 1, budget.maxTargets)),
    maxSamples: Math.round(num('maxSamples', budget.maxSamples, 1, budget.maxSamples)),
    reducedMotion: bool('reducedMotion', false),
    reducedMotionMs: Math.round(num('reducedMotionMs', 120, 0, 1000)),
    tier: budget.quality,
  };
}

export function passiveListener(type, options = {}) {
  const t = S(type).toLowerCase();
  if (!EVENTS.includes(t)) T('event');
  const o = options === undefined ? {} : O(options);
  if (o.preventDefault === true) T('preventDefault');
  const capture = o.capture === undefined ? false : B(o.capture);
  const once = o.once === undefined ? false : B(o.once);
  const priority = o.priority === undefined ? PRIORITY[t] : S(o.priority).toLowerCase();
  if (!['high', 'normal', 'low'].includes(priority)) T('priority');
  return {
    type: t,
    passive: true,
    capture,
    once,
    priority,
    preventDefault: false,
    allowed: true,
    motion: MOTION.includes(t),
  };
}

export function passiveAudit(registrations = [], options = {}) {
  if (!Array.isArray(registrations)) T('registrations');
  const s = passiveSettings(options);
  const violations = [];
  const seen = new Set();
  const dropped = [];
  let passiveCount = 0;
  let nonPassive = 0;
  let preventDefaultCalls = 0;
  let unknown = 0;
  let duplicates = 0;
  let active = 0;
  registrations.forEach((raw, index) => {
    const r = O(raw);
    const type = typeof r.type === 'string' ? r.type.toLowerCase() : '';
    if (!EVENTS.includes(type)) {
      unknown += 1;
      violations.push({ index, type: type || 'unknown', reason: 'unknown-event' });
      return;
    }
    const passive = r.passive === undefined ? true : B(r.passive);
    const pd = r.preventDefault === undefined ? false : B(r.preventDefault);
    const target = r.target === undefined ? 'window' : String(r.target);
    const key = `${type}:${target}`;
    if (seen.has(key)) {
      duplicates += 1;
      violations.push({ index, type, reason: 'duplicate' });
    }
    seen.add(key);
    if (!passive) {
      nonPassive += 1;
      violations.push({ index, type, reason: 'non-passive' });
    } else {
      passiveCount += 1;
    }
    if (pd) {
      preventDefaultCalls += 1;
      violations.push({ index, type, reason: 'prevent-default' });
    }
    if (s.reducedMotion && MOTION.includes(type)) {
      dropped.push(type);
    } else {
      active += 1;
    }
  });
  if (registrations.length > s.maxListeners) {
    violations.push({ index: -1, type: 'all', reason: 'budget' });
  }
  const nativeScrollPreserved = nonPassive === 0 && preventDefaultCalls === 0;
  const withinBudget = registrations.length <= s.maxListeners
    && violations.length <= resolvePassiveTier(s.tier).maxViolations;
  return {
    total: registrations.length,
    passive: passiveCount,
    nonPassive,
    preventDefaultCalls,
    unknown,
    duplicates,
    violations,
    withinBudget,
    nativeScrollPreserved,
    hijack: !nativeScrollPreserved,
    allowed: withinBudget && nativeScrollPreserved,
    dropped: dropped.length,
    droppedTypes: dropped,
    active,
    static: s.reducedMotion,
    tier: s.tier,
  };
}

export function passivePointer(pointer = {}, options = {}) {
  const p = pointer === undefined ? {} : O(pointer);
  const s = passiveSettings(options);
  const raw = typeof p.type === 'string' ? p.type.toLowerCase()
    : typeof p.pointerType === 'string' ? p.pointerType.toLowerCase() : 'mouse';
  if (!['mouse', 'pen', 'touch'].includes(raw)) T('pointer');
  let fine;
  let coarse;
  if (p.fine !== undefined) fine = B(p.fine);
  if (p.coarse !== undefined) coarse = B(p.coarse);
  if (fine === undefined && coarse === undefined) {
    fine = raw !== 'touch';
    coarse = raw === 'touch';
  } else if (fine === undefined) {
    fine = !coarse;
  } else if (coarse === undefined) {
    coarse = !fine;
  }
  const custom = fine && !coarse && !s.reducedMotion;
  const reason = s.reducedMotion ? 'reduced-motion' : (coarse || !fine) ? 'coarse-pointer' : 'fine-pointer';
  return {
    pointerType: raw,
    fine,
    coarse,
    customCursor: custom,
    magnetic: custom,
    trail: custom,
    nativeCursor: !custom,
    drop: !custom,
    static: s.reducedMotion,
    reason,
  };
}

export function passiveIntent(event = {}, options = {}) {
  const e = O(event);
  const s = passiveSettings(options);
  const type = S(e.type).toLowerCase();
  if (!EVENTS.includes(type)) T('event');
  const num = (v) => (v === undefined ? 0 : N(v));
  const mode = e.deltaMode === undefined ? 0 : N(e.deltaMode);
  if (![0, 1, 2].includes(mode)) T('deltaMode');
  const scale = mode === 1 ? 16 : mode === 2 ? 400 : 1;
  const dx = num(e.deltaX) * scale;
  const dy = num(e.deltaY) * scale;
  let intent;
  if (type === 'wheel') intent = e.ctrlKey === true ? 'zoom' : 'scroll';
  else if (type === 'touchstart' || type === 'touchmove' || type === 'touchend') intent = 'gesture';
  else if (type === 'scroll') intent = 'scroll';
  else if (type === 'keydown' || type === 'keyup') intent = 'key';
  else intent = 'pointer';
  const key = typeof e.key === 'string' ? e.key : '';
  return {
    type,
    intent,
    deltaX: dx,
    deltaY: dy,
    normalized: { x: dx, y: dy, mode },
    key,
    passive: true,
    preventDefault: false,
    hijack: false,
    native: true,
    apply: !s.reducedMotion,
    static: s.reducedMotion,
  };
}

export function createPassive(options = {}) {
  const o = O(options);
  const rawSettings = o.settings === undefined ? {} : O(o.settings);
  const top = {};
  for (const key of KEYS) if (o[key] !== undefined) top[key] = o[key];
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = passiveSettings({ ...rawSettings, ...top, tier });
  let listeners = [];
  let dropped = 0;
  let overflow = 0;
  let disposed = false;
  let revision = 0;

  const loop = () => !disposed && !settings.reducedMotion;
  const rows = () => listeners.map((l) => ({
    type: l.type, target: l.target, passive: l.passive, preventDefault: l.preventDefault,
  }));
  const snapshot = () => ({
    state: disposed ? 'disposed' : 'active',
    tier: resolvePassiveTier(tier),
    settings: { ...settings },
    listeners: listeners.map((l) => ({ ...l })),
    count: listeners.length,
    dropped,
    overflow,
    audit: passiveAudit(rows(), settings),
    static: settings.reducedMotion,
    loop: loop(),
    revision,
    disposed,
  });
  const bump = () => { revision += 1; return snapshot(); };
  const trim = () => {
    if (listeners.length > settings.maxListeners) {
      overflow += listeners.length - settings.maxListeners;
      listeners = listeners.slice(0, settings.maxListeners);
    }
  };

  return {
    register(type, opts = {}) {
      if (disposed) return snapshot();
      const o2 = opts === undefined ? {} : O(opts);
      const l = passiveListener(type, o2);
      const target = o2.target === undefined ? 'window' : S(o2.target);
      if (settings.reducedMotion && l.motion) {
        dropped += 1;
        return bump();
      }
      if (listeners.length >= settings.maxListeners) {
        overflow += 1;
        return bump();
      }
      listeners.push({ ...l, target });
      return bump();
    },
    unregister(type, target = 'window') {
      if (disposed) return snapshot();
      const t = S(type).toLowerCase();
      const idx = listeners.findIndex((l) => l.type === t && l.target === target);
      if (idx !== -1) listeners.splice(idx, 1);
      return bump();
    },
    audit(raw) {
      if (raw === undefined) return passiveAudit(rows(), settings);
      if (!Array.isArray(raw)) T('registrations');
      return passiveAudit([...rows(), ...raw], settings);
    },
    pointer(pointer) { return passivePointer(pointer, settings); },
    intent(event) { return passiveIntent(event, settings); },
    setTier(next) {
      if (disposed) return snapshot();
      tier = next;
      settings = passiveSettings({ ...settings, tier });
      trim();
      return bump();
    },
    setSettings(next) {
      if (disposed) return snapshot();
      const n = O(next);
      settings = passiveSettings({ ...settings, ...n, tier });
      trim();
      return bump();
    },
    snapshot,
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      listeners = [];
      return bump();
    },
  };
}
