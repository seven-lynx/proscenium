// Opt-in staged loading: four-phase hero-first readiness, weighted readiness
// descriptors, milestone-only polite announcements and an idle prefetch queue.
// Plain data only, no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const A = (v) => { const x = N(v); if (x < 0) T('nonnegative'); return x; };
const P = (v) => { const x = N(v); if (!(x > 0)) T('positive'); return x; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const I = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));
const PRIORITIES = ['hero', 'secondary', 'idle'];
const STATES = ['pending', 'ready', 'failed'];
const TIERS = {
  high: { maxTasks: 32, maxHero: 8, maxIdleTasks: 16, maxMilestones: 6 },
  medium: { maxTasks: 16, maxHero: 4, maxIdleTasks: 8, maxMilestones: 4 },
  low: { maxTasks: 8, maxHero: 2, maxIdleTasks: 4, maxMilestones: 3 },
};
const TEXTS = {
  start: 'Loading started', hero: 'Loading hero assets', 'hero-ready': 'Hero ready',
  timeout: 'Load timed out', handoff: 'Handing off to the page', idle: 'Prefetching remaining assets',
  done: 'All assets ready', ready: 'Ready',
};

export const STAGED_PHASES = Object.freeze(['establish', 'hero', 'handoff', 'idle']);

export function resolveStagedTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality], enabled: true };
}

export function stagedSettings(options = {}) {
  const o = O(options);
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    heroDeadlineMs: num('heroDeadlineMs', 900, 0, 5000),
    idleTimeoutMs: num('idleTimeoutMs', 2000, 0, 10000),
    reducedMotion: o.reducedMotion === undefined ? false : B(o.reducedMotion),
    announceMilestones: o.announceMilestones === undefined ? true : B(o.announceMilestones),
  };
}

export function planStagedTasks(tasks, options = {}) {
  if (!Array.isArray(tasks)) T('array');
  const tier = resolveStagedTier(O(options).tier);
  const entries = tasks.map((task, i) => {
    const x = O(task);
    const id = I(x.id);
    const priority = x.priority === undefined ? 'secondary' : x.priority;
    if (!PRIORITIES.includes(priority)) T('priority');
    return { id, priority, weight: x.weight === undefined ? 1 : P(x.weight), i };
  });
  const seen = new Set();
  for (const e of entries) { if (seen.has(e.id)) T('duplicate'); seen.add(e.id); }
  entries.sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || a.i - b.i);
  const counts = { hero: 0, secondary: 0, idle: 0 };
  const accepted = [];
  const deferred = [];
  for (const e of entries) {
    const fits = accepted.length < tier.maxTasks
      && (e.priority !== 'hero' || counts.hero < tier.maxHero)
      && (e.priority !== 'idle' || counts.idle < tier.maxIdleTasks);
    if (fits) {
      accepted.push({ id: e.id, priority: e.priority, weight: e.weight });
      counts[e.priority] += 1;
    } else deferred.push(e.id);
  }
  return {
    quality: tier.quality, tasks: accepted, deferred,
    counts: {
      total: entries.length, accepted: accepted.length, hero: counts.hero,
      secondary: counts.secondary, idle: counts.idle, deferred: deferred.length,
    },
  };
}

export function stagedReadiness(plan, states = {}) {
  const p = O(plan);
  if (!Array.isArray(p.tasks)) T('plan');
  const g = O(states);
  for (const [id, state] of Object.entries(g)) {
    if (typeof state !== 'string' || !STATES.includes(state)) T(`state ${id}`);
  }
  let ready = 0, failed = 0, pending = 0, totalWeight = 0, readyWeight = 0;
  let heroTotal = 0, heroReady = 0, heroFailed = 0, heroPending = 0, heroWeight = 0, heroReadyWeight = 0;
  for (const raw of p.tasks) {
    const t = O(raw);
    const s = g[t.id] === undefined ? 'pending' : g[t.id];
    totalWeight += t.weight;
    if (s === 'ready') { ready += 1; readyWeight += t.weight; }
    else if (s === 'failed') failed += 1;
    else pending += 1;
    if (t.priority === 'hero') {
      heroTotal += 1; heroWeight += t.weight;
      if (s === 'ready') { heroReady += 1; heroReadyWeight += t.weight; }
      else if (s === 'failed') heroFailed += 1;
      else heroPending += 1;
    }
  }
  const heroResolved = heroPending === 0;
  return {
    total: p.tasks.length, ready, failed, pending, heroTotal, heroReady, heroFailed, heroPending,
    heroResolved, heroDone: heroResolved && heroFailed === 0, allReady: ready === p.tasks.length,
    readyRatio: totalWeight === 0 ? 1 : readyWeight / totalWeight,
    heroRatio: heroWeight === 0 ? 1 : heroReadyWeight / heroWeight,
  };
}

export function stagedMilestones(plan, current, previous = null, options = {}) {
  const p = O(plan);
  if (!Array.isArray(p.tasks)) T('plan');
  const now = O(current);
  const prev = previous === null || previous === undefined ? null : O(previous);
  const o = O(options);
  const tier = resolveStagedTier(o.tier);
  const settings = stagedSettings(o.settings === undefined ? {} : o.settings);
  const phase = now.phase === undefined ? 'establish' : now.phase;
  if (!STAGED_PHASES.includes(phase)) T('phase');
  const readiness = now.readiness === undefined
    ? stagedReadiness(p, now.states === undefined ? {} : now.states)
    : O(now.readiness);
  const timedOut = now.timedOut === true;
  const handedOff = now.handedOff === true;
  const result = { live: 'polite', atomic: true, milestones: [], overflow: 0 };
  if (!settings.announceMilestones) return result;
  const same = prev !== null && prev.phase === phase && Boolean(prev.timedOut) === timedOut
    && Boolean(prev.handedOff) === handedOff && Boolean(prev.heroDone) === Boolean(readiness.heroDone)
    && Boolean(prev.allReady) === Boolean(readiness.allReady) && (prev.failed ?? 0) === readiness.failed;
  if (same) return result;
  const textFor = (id) => (id === 'failure' ? `Asset load failed: ${readiness.failed}` : (TEXTS[id] ?? id));
  if (settings.reducedMotion) {
    const id = timedOut ? 'timeout' : ((readiness.heroDone || phase === 'idle' || readiness.allReady) ? 'ready' : 'start');
    result.milestones.push({ id, phase, text: textFor(id), live: 'polite', atomic: true });
    return result;
  }
  const events = [];
  if (prev === null) events.push(['start', 'establish']);
  if (prev !== null && prev.phase !== phase) events.push([phase, phase]);
  if (readiness.heroDone && !(prev && prev.heroDone)) events.push(['hero-ready', phase]);
  if (readiness.failed > ((prev && prev.failed) || 0)) events.push(['failure', phase]);
  if (timedOut && !(prev && prev.timedOut)) events.push(['timeout', phase]);
  if (readiness.allReady && phase === 'idle' && !(prev && prev.allReady)) events.push(['done', phase]);
  const unique = [];
  for (const [id, at] of events) if (!unique.some((e) => e.id === id)) unique.push({ id, phase: at });
  result.overflow = Math.max(0, unique.length - tier.maxMilestones);
  result.milestones = unique.slice(0, tier.maxMilestones).map((e) => ({
    id: e.id, phase: e.phase, text: textFor(e.id), live: 'polite', atomic: true,
  }));
  return result;
}

export function createStagedLoader(options = {}) {
  const o = O(options);
  let tierValue = o.tier;
  let settings = stagedSettings(o.settings === undefined ? o : o.settings);
  const rawTasks = o.tasks === undefined ? [] : o.tasks;
  let plan = planStagedTasks(rawTasks, { tier: tierValue });
  let states = {};
  let phase = 'establish';
  let elapsed = 0, idleElapsed = 0, timedOut = false, idleTimedOut = false, handedOff = false;
  let previous = null;

  const snapshot = () => ({
    phase, tier: resolveStagedTier(tierValue), settings: { ...settings }, plan,
    states: { ...states }, readiness: stagedReadiness(plan, states),
    elapsed, idleElapsed, timedOut, idleTimedOut, handedOff,
  });
  const sync = () => {
    if (phase === 'establish') return;
    if (phase === 'hero' && stagedReadiness(plan, states).heroResolved) {
      if (settings.reducedMotion) { phase = 'idle'; handedOff = true; } else phase = 'handoff';
    } else if (phase === 'handoff' && settings.reducedMotion) {
      phase = 'idle';
      handedOff = true;
    }
  };
  const mark = (id, state) => {
    I(id);
    if (!plan.tasks.some((t) => t.id === id)) T('task');
    if (!STATES.includes(state)) T('state');
    states[id] = state;
    sync();
    return snapshot();
  };
  const wipe = () => {
    states = {}; phase = 'establish'; elapsed = 0; idleElapsed = 0;
    timedOut = false; idleTimedOut = false; handedOff = false; previous = null;
  };

  return {
    begin() { if (phase === 'establish') phase = 'hero'; sync(); return snapshot(); },
    markReady: (id) => mark(id, 'ready'),
    markFailed: (id) => mark(id, 'failed'),
    tick(dt) {
      const delta = A(dt);
      if (phase === 'establish') phase = 'hero';
      else if (phase === 'hero') {
        elapsed += delta;
        if (!stagedReadiness(plan, states).heroResolved && elapsed >= settings.heroDeadlineMs) {
          timedOut = true;
          if (settings.reducedMotion) { phase = 'idle'; handedOff = true; } else phase = 'handoff';
        }
      } else if (phase === 'idle' && !stagedReadiness(plan, states).allReady) {
        idleElapsed += delta;
        if (idleElapsed >= settings.idleTimeoutMs) idleTimedOut = true;
      }
      sync();
      return snapshot();
    },
    handoff() {
      if (phase === 'hero' && !stagedReadiness(plan, states).heroResolved && !timedOut) T('early');
      phase = 'idle';
      handedOff = true;
      return snapshot();
    },
    announcement() {
      const snap = snapshot();
      const result = stagedMilestones(plan, snap, previous, { tier: tierValue, settings });
      previous = {
        phase: snap.phase, timedOut: snap.timedOut, handedOff: snap.handedOff,
        heroDone: snap.readiness.heroDone, allReady: snap.readiness.allReady, failed: snap.readiness.failed,
      };
      return result;
    },
    idleTasks() {
      return plan.tasks.filter((t) => t.priority !== 'hero' && states[t.id] === undefined)
        .map((t) => ({ ...t }));
    },
    setTier(tier) {
      tierValue = tier;
      plan = planStagedTasks(rawTasks, { tier: tierValue });
      wipe();
      return resolveStagedTier(tierValue);
    },
    setSettings(next) {
      settings = stagedSettings({ ...settings, ...O(next) });
      sync();
      return { ...settings };
    },
    reset() { wipe(); return snapshot(); },
    snapshot,
  };
}

export function createIdleQueue(plan, options = {}) {
  const p = O(plan);
  if (!Array.isArray(p.tasks)) T('plan');
  const o = O(options);
  if (typeof o.run !== 'function') T('run');
  for (const key of ['idle', 'cancel', 'timeout', 'clear']) {
    if (o[key] !== undefined && typeof o[key] !== 'function') T(key);
  }
  if (o.idle === undefined && o.timeout === undefined) T('scheduler');
  const tier = resolveStagedTier(o.tier);
  let maxTasks = tier.maxIdleTasks;
  if (o.maxTasks !== undefined) {
    if (!Number.isInteger(o.maxTasks) || o.maxTasks <= 0) T('maxTasks');
    maxTasks = o.maxTasks;
  }
  const tasks = p.tasks.filter((task) => O(task).priority !== 'hero').slice(0, maxTasks);
  const fallback = o.idle === undefined;
  let index = 0, handle = null, hasHandle = false, started = false, running = false, cancelled = false;
  let batches = 0;
  const completed = [], errors = [];
  const snapshot = () => ({
    tasks: tasks.map((t) => t.id), pending: tasks.length - index, completed: [...completed],
    errors: errors.map((e) => ({ ...e })), batches, started, running, cancelled,
    done: index >= tasks.length, fallback,
  });
  const schedule = () => {
    if (cancelled || index >= tasks.length) return;
    running = true;
    hasHandle = true;
    handle = fallback ? o.timeout(step) : o.idle(step);
  };
  const step = () => {
    handle = null; hasHandle = false;
    if (cancelled) { running = false; return; }
    batches += 1;
    const task = tasks[index];
    if (task) {
      index += 1;
      try { o.run({ id: task.id, priority: task.priority, weight: task.weight }); completed.push(task.id); }
      catch (error) { errors.push({ id: task.id, message: error && error.message ? String(error.message) : String(error) }); }
    }
    if (index >= tasks.length) { running = false; return; }
    schedule();
  };
  const cancelWith = (error) => errors.push({
    id: 'cancel', message: error && error.message ? String(error.message) : String(error),
  });
  return {
    start() {
      if (started || cancelled) return snapshot();
      started = true;
      if (tasks.length > 0) schedule();
      return snapshot();
    },
    stop() {
      if (cancelled) return snapshot();
      cancelled = true;
      running = false;
      if (hasHandle) {
        try {
          if (fallback) { if (typeof o.clear === 'function') o.clear(handle); }
          else if (typeof o.cancel === 'function') o.cancel(handle);
        } catch (error) { cancelWith(error); }
        handle = null;
        hasHandle = false;
      }
      return snapshot();
    },
    snapshot,
  };
}
