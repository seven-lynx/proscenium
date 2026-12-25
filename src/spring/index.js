// Opt-in interaction springs for phase 268: tier substep and active-spring budgets, a
// settle-time or stiffness knob resolved into a critically damped stiffness and damping
// pair, a closed-form integrator, settle-time estimates, cursor and scroll follow
// descriptors and a multi-spring controller. The integrator solves the critically damped
// ODE exactly rather than taking an Euler step, so one step of dt and n steps of dt/n
// agree to within 1e-6 on position and velocity for a 1/60 s horizon; the test states the
// same tolerance. A state that would cross the target is pinned to the target with zero
// velocity, so a spring never overshoots it. Pure numbers only: no three import and no
// DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const I = (v) => { if (!Number.isInteger(v) || v < 1) T('integer'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const TIERS = {
  high: { maxSubsteps: 8, maxSprings: 64 },
  medium: { maxSubsteps: 4, maxSprings: 32 },
  low: { maxSubsteps: 2, maxSprings: 8 },
};

const AXES = ['x', 'y', 'xy'];
const SETTLE_MIN = 0.01;
const SETTLE_MAX = 10;
const STIFFNESS_MIN = 0.05;
const STIFFNESS_MAX = 1e6;
const MAX_DT_MIN = 1 / 240;
const MAX_DT_MAX = 0.1;
const EPSILON_MIN = 1e-9;
const EPSILON_MAX = 1;
const DEFAULT_SETTLE = 0.3;

export function resolveSpringTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality] };
}

// Both knobs share one root: a critically damped spring displaced by d settles to the
// envelope (1 + u) e^-u * d at u = w * t, so u solves (1 + u) e^-u = epsilon / d once.
function settleUnits(ratio) {
  let lo = 0;
  let hi = 1;
  while ((1 + hi) * Math.exp(-hi) > ratio && hi < 4e3) hi *= 2;
  for (let i = 0; i < 200; i += 1) {
    const mid = (lo + hi) / 2;
    if ((1 + mid) * Math.exp(-mid) > ratio) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function springSettings(options = {}) {
  const o = O(options);
  const budget = resolveSpringTier(o.tier === undefined ? 'high' : o.tier);
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  const epsilon = num('epsilon', 1e-3, EPSILON_MIN, EPSILON_MAX);
  const maxDt = num('maxDt', 1 / 30, MAX_DT_MIN, MAX_DT_MAX);
  const capSubsteps = budget.maxSubsteps;
  const capSprings = budget.maxSprings;
  const maxSubsteps = C(o.maxSubsteps === undefined ? capSubsteps : I(o.maxSubsteps), 1, capSubsteps);
  const maxSprings = C(o.maxSprings === undefined ? capSprings : I(o.maxSprings), 1, capSprings);
  const reducedMotion = o.reducedMotion === undefined ? false : B(o.reducedMotion);
  let stiffness;
  if (o.stiffness !== undefined) {
    stiffness = C(N(o.stiffness), STIFFNESS_MIN, STIFFNESS_MAX);
  } else {
    const settle = num('settleTime', DEFAULT_SETTLE, SETTLE_MIN, SETTLE_MAX);
    const w = settleUnits(epsilon) / settle;
    stiffness = C(w * w, STIFFNESS_MIN, STIFFNESS_MAX);
  }
  return {
    stiffness,
    damping: 2 * Math.sqrt(stiffness),
    settleTime: settleUnits(epsilon) / Math.sqrt(stiffness),
    epsilon,
    maxDt,
    maxSubsteps,
    maxSprings,
    reducedMotion,
    tier: budget.quality,
  };
}

export function stepSpring(state, target, dt, settings = {}) {
  const s = O(state);
  const set = springSettings(settings);
  const value = N(s.value);
  const velocity = s.velocity === undefined ? 0 : N(s.velocity);
  const goal = N(target);
  const time = N(dt);
  if (time < 0) T('dt');
  if (set.reducedMotion) return { value: goal, velocity: 0 };
  const h = Math.min(time, set.maxDt);
  const gap = value - goal;
  if (h === 0 || (gap === 0 && velocity === 0)) return { value, velocity };
  const w = Math.sqrt(set.stiffness);
  const slope = velocity + w * gap;
  const crossing = slope === 0 ? -1 : -gap / slope;
  if (gap !== 0 && crossing > 0 && crossing <= h) return { value: goal, velocity: 0 };
  const envelope = (gap + slope * h) * Math.exp(-w * h);
  return {
    value: goal + envelope,
    velocity: (slope - w * (gap + slope * h)) * Math.exp(-w * h),
  };
}

export function settleTime(settings = {}, distance = 1) {
  const set = springSettings(settings);
  const offset = N(distance);
  if (offset < 0) T('distance');
  if (set.reducedMotion || offset === 0) return 0;
  return settleUnits(Math.min(1, set.epsilon / offset)) / Math.sqrt(set.stiffness);
}

export function followDescriptor(kind, options = {}) {
  const o = O(options);
  const name = S(kind);
  if (name !== 'cursor' && name !== 'scroll') T('kind');
  const axis = o.axis === undefined ? (name === 'cursor' ? 'x' : 'y') : S(o.axis);
  if (!AXES.includes(axis)) T('axis');
  return { kind: name, axis, ...springSettings(o) };
}

export function createSpring(options = {}) {
  const o = O(options);
  const raw = o.settings === undefined ? {} : O(o.settings);
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = springSettings({ ...raw, ...o, tier });
  const springs = new Map();
  let disposed = false;

  const trim = () => {
    while (springs.size > settings.maxSprings) springs.delete(springs.keys().next().value);
  };
  const snapshot = () => {
    const out = {};
    for (const [id, item] of springs) {
      out[id] = { value: item.value, velocity: item.velocity, target: item.target };
    }
    return {
      state: disposed ? 'disposed' : 'active',
      tier: resolveSpringTier(tier),
      settings: { ...settings },
      count: springs.size,
      springs: out,
      static: settings.reducedMotion,
    };
  };

  return {
    add(id, value = 0) {
      const key = S(id);
      const start = N(value);
      if (disposed) return snapshot();
      springs.set(key, { value: start, velocity: 0, target: start });
      trim();
      return snapshot();
    },
    setTarget(id, target) {
      const key = S(id);
      const goal = N(target);
      if (disposed) return snapshot();
      if (!springs.has(key)) T('id');
      springs.set(key, { ...springs.get(key), target: goal });
      return snapshot();
    },
    step(dt) {
      const time = N(dt);
      if (time < 0) T('dt');
      if (disposed) return snapshot();
      const budget = settings.maxSubsteps * settings.maxDt;
      const span = Math.min(time, budget);
      if (span > 0) {
        const count = Math.min(settings.maxSubsteps, Math.max(1, Math.ceil(span / settings.maxDt - 1e-9)));
        const slice = span / count;
        for (const [id, item] of springs) {
          let state = item;
          for (let i = 0; i < count; i += 1) {
            const from = { value: state.value, velocity: state.velocity };
            const next = stepSpring(from, item.target, slice, settings);
            state = { value: next.value, velocity: next.velocity, target: item.target };
          }
          springs.set(id, state);
        }
      }
      return snapshot();
    },
    snap(id) {
      if (disposed) return snapshot();
      const keys = id === undefined ? [...springs.keys()] : [S(id)];
      for (const key of keys) {
        if (!springs.has(key)) T('id');
      }
      for (const key of keys) {
        const item = springs.get(key);
        springs.set(key, { value: item.target, velocity: 0, target: item.target });
      }
      return snapshot();
    },
    setTier(next) {
      if (typeof next !== 'string'
        && (next === null || typeof next !== 'object' || Array.isArray(next))) T('tier');
      if (disposed) return snapshot();
      tier = next;
      // A tier switch restores that tier's step and spring budgets and keeps the spring
      // knobs as they are.
      settings = springSettings({
        stiffness: settings.stiffness,
        settleTime: settings.settleTime,
        epsilon: settings.epsilon,
        maxDt: settings.maxDt,
        reducedMotion: settings.reducedMotion,
        tier,
      });
      trim();
      return snapshot();
    },
    setSettings(next) {
      const patch = O(next);
      if (disposed) return snapshot();
      settings = springSettings({ ...settings, ...patch, tier });
      trim();
      return snapshot();
    },
    snapshot,
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      springs.clear();
      return snapshot();
    },
  };
}
