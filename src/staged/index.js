// Opt-in staged loading module: a four-phase hero-first readiness machine
// (establish, hero, handoff, idle), weighted readiness descriptors, polite
// milestone-only announcements and an idle prefetch queue with cancel and
// timeout fallback. Plain data only: no three import, no DOM access and no DOM writes.

const TYPE = (message) => new TypeError(message);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const PRIORITIES = ['hero', 'secondary', 'idle'];
const STATES = ['pending', 'ready', 'failed'];

export const STAGED_PHASES = Object.freeze(['establish', 'hero', 'handoff', 'idle']);

const TIERS = {
  high: { maxTasks: 32, maxHero: 8, maxIdleTasks: 16, maxMilestones: 6 },
  medium: { maxTasks: 16, maxHero: 4, maxIdleTasks: 8, maxMilestones: 4 },
  low: { maxTasks: 8, maxHero: 2, maxIdleTasks: 4, maxMilestones: 3 },
};

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function number(value, name) {
  if (!finite(value)) throw TYPE(`${name} must be a finite number`);
  return value;
}

function nonNegative(value, name) {
  const numeric = number(value, name);
  if (numeric < 0) throw TYPE(`${name} must be 0 or more`);
  return numeric;
}

function positive(value, name) {
  const numeric = number(value, name);
  if (!(numeric > 0)) throw TYPE(`${name} must be greater than 0`);
  return numeric;
}

function boolean(value, name) {
  if (typeof value !== 'boolean') throw TYPE(`${name} must be a boolean`);
  return value;
}

function taskId(value, name) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw TYPE(`${name} must be a non-empty string`);
  }
  return value;
}

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

/** Resolve tier budgets for staged loading; unknown tiers fall back to high. */
export function resolveStagedTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxTasks, maxHero, maxIdleTasks, maxMilestones } = TIERS[quality];
  return { quality, maxTasks, maxHero, maxIdleTasks, maxMilestones, enabled: true };
}

/**
 * Validated and clamped staged loading descriptor: hero deadline, idle
 * timeout, reduced motion and milestone announcements.
 */
export function stagedSettings(options = {}) {
  const opts = optionsOf(options, 'stagedSettings');
  const clampField = (key, fallback, min, max) => {
    if (opts[key] === undefined) return fallback;
    return clamp(number(opts[key], `stagedSettings: ${key}`), min, max);
  };
  return {
    heroDeadlineMs: clampField('heroDeadlineMs', 900, 0, 5000),
    idleTimeoutMs: clampField('idleTimeoutMs', 2000, 0, 10000),
    reducedMotion: opts.reducedMotion === undefined
      ? false
      : boolean(opts.reducedMotion, 'stagedSettings: reducedMotion'),
    announceMilestones: opts.announceMilestones === undefined
      ? true
      : boolean(opts.announceMilestones, 'stagedSettings: announceMilestones'),
  };
}

/**
 * Plan tasks in priority order (hero, then secondary, then idle) and apply
 * the tier task, hero and idle caps. Extra tasks are deferred by id.
 */
export function planStagedTasks(tasks, options = {}) {
  if (!Array.isArray(tasks)) throw TYPE('planStagedTasks: tasks must be an array');
  const opts = optionsOf(options, 'planStagedTasks');
  const tier = resolveStagedTier(opts.tier);
  const entries = tasks.map((task, index) => {
    const item = optionsOf(task, `planStagedTasks: task ${index}`);
    const id = taskId(item.id, `planStagedTasks: task ${index} id`);
    const priority = item.priority === undefined ? 'secondary' : item.priority;
    if (!PRIORITIES.includes(priority)) {
      throw TYPE(`planStagedTasks: task ${id} priority must be hero, secondary or idle`);
    }
    const weight = item.weight === undefined ? 1 : positive(item.weight, `planStagedTasks: task ${id} weight`);
    return { id, priority, weight, index };
  });
  const seen = new Set();
  for (const entry of entries) {
    if (seen.has(entry.id)) throw TYPE(`planStagedTasks: duplicate task id ${entry.id}`);
    seen.add(entry.id);
  }
  const ordered = [...entries].sort((a, b) => PRIORITIES.indexOf(a.priority)
    - PRIORITIES.indexOf(b.priority) || a.index - b.index);
  const counts = { hero: 0, secondary: 0, idle: 0 };
  const accepted = [];
  const deferred = [];
  for (const entry of ordered) {
    let fits = accepted.length < tier.maxTasks;
    if (entry.priority === 'hero') fits = fits && counts.hero < tier.maxHero;
    if (entry.priority === 'idle') fits = fits && counts.idle < tier.maxIdleTasks;
    if (fits) {
      accepted.push({ id: entry.id, priority: entry.priority, weight: entry.weight });
      counts[entry.priority] += 1;
    } else {
      deferred.push(entry.id);
    }
  }
  return {
    quality: tier.quality,
    tasks: accepted,
    deferred,
    counts: {
      total: entries.length,
      accepted: accepted.length,
      hero: counts.hero,
      secondary: counts.secondary,
      idle: counts.idle,
      deferred: deferred.length,
    },
  };
}

/**
 * Weighted readiness for a plan. States map task ids to pending, ready or
 * failed; missing ids are pending. Ratios are 1 for empty subsets.
 */
export function stagedReadiness(plan, states = {}) {
  const p = optionsOf(plan, 'stagedReadiness: plan');
  if (!Array.isArray(p.tasks)) throw TYPE('stagedReadiness: plan must carry tasks');
  const given = optionsOf(states, 'stagedReadiness: states');
  for (const [id, state] of Object.entries(given)) {
    if (typeof state !== 'string' || !STATES.includes(state)) {
      throw TYPE(`stagedReadiness: state for ${id} must be pending, ready or failed`);
    }
  }
  let ready = 0;
  let failed = 0;
  let pending = 0;
  let totalWeight = 0;
  let readyWeight = 0;
  let heroTotal = 0;
  let heroReady = 0;
  let heroFailed = 0;
  let heroPending = 0;
  let heroWeight = 0;
  let heroReadyWeight = 0;
  for (const raw of p.tasks) {
    const task = optionsOf(raw, 'stagedReadiness: task');
    const state = given[task.id] === undefined ? 'pending' : given[task.id];
    totalWeight += task.weight;
    if (state === 'ready') {
      ready += 1;
      readyWeight += task.weight;
    } else if (state === 'failed') {
      failed += 1;
    } else {
      pending += 1;
    }
    if (task.priority === 'hero') {
      heroTotal += 1;
      heroWeight += task.weight;
      if (state === 'ready') {
        heroReady += 1;
        heroReadyWeight += task.weight;
      } else if (state === 'failed') {
        heroFailed += 1;
      } else {
        heroPending += 1;
      }
    }
  }
  const total = p.tasks.length;
  const heroResolved = heroPending === 0;
  return {
    total,
    ready,
    failed,
    pending,
    heroTotal,
    heroReady,
    heroFailed,
    heroPending,
    heroResolved,
    heroDone: heroResolved && heroFailed === 0,
    allReady: ready === total,
    readyRatio: totalWeight === 0 ? 1 : readyWeight / totalWeight,
    heroRatio: heroWeight === 0 ? 1 : heroReadyWeight / heroWeight,
  };
}

const TEXTS = {
  start: 'Loading started',
  hero: 'Loading hero assets',
  'hero-ready': 'Hero ready',
  timeout: 'Load timed out',
  handoff: 'Handing off to the page',
  idle: 'Prefetching remaining assets',
  done: 'All assets ready',
  ready: 'Ready',
};

function textFor(id, readiness) {
  if (id === 'failure') return `Asset load failed: ${readiness.failed}`;
  return TEXTS[id] ?? id;
}

/**
 * Milestone-only polite atomic announcements. Compares the current snapshot
 * against the previous one and emits only phase or readiness transitions;
 * progress changes alone announce nothing.
 */
export function stagedMilestones(plan, current, previous = null, options = {}) {
  const p = optionsOf(plan, 'stagedMilestones: plan');
  if (!Array.isArray(p.tasks)) throw TYPE('stagedMilestones: plan must carry tasks');
  const now = optionsOf(current, 'stagedMilestones: current');
  const prev = previous === null || previous === undefined
    ? null
    : optionsOf(previous, 'stagedMilestones: previous');
  const opts = optionsOf(options, 'stagedMilestones');
  const tier = resolveStagedTier(opts.tier);
  const settings = stagedSettings(opts.settings === undefined ? {} : opts.settings);
  const phase = now.phase === undefined ? 'establish' : now.phase;
  if (!STAGED_PHASES.includes(phase)) {
    throw TYPE(`stagedMilestones: phase must be one of ${STAGED_PHASES.join(', ')}`);
  }
  const readiness = now.readiness === undefined
    ? stagedReadiness(p, now.states === undefined ? {} : optionsOf(now.states, 'stagedMilestones: states'))
    : optionsOf(now.readiness, 'stagedMilestones: readiness');
  const timedOut = now.timedOut === true;
  const handedOff = now.handedOff === true;
  const result = { live: 'polite', atomic: true, milestones: [], overflow: 0 };
  if (!settings.announceMilestones) return result;

  const same = (other) => other !== null
    && other.phase === phase
    && Boolean(other.timedOut) === timedOut
    && Boolean(other.handedOff) === handedOff
    && Boolean(other.heroDone) === Boolean(readiness.heroDone)
    && Boolean(other.allReady) === Boolean(readiness.allReady)
    && (other.failed ?? 0) === readiness.failed;
  if (same(prev)) return result;

  if (settings.reducedMotion) {
    const id = timedOut ? 'timeout' : ((readiness.heroDone || phase === 'idle' || readiness.allReady) ? 'ready' : 'start');
    result.milestones.push({ id, phase, text: textFor(id, readiness), live: 'polite', atomic: true });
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
  for (const [id, at] of events) {
    if (!unique.some((entry) => entry.id === id)) unique.push({ id, phase: at });
  }
  result.overflow = Math.max(0, unique.length - tier.maxMilestones);
  result.milestones = unique.slice(0, tier.maxMilestones).map((entry) => ({
    id: entry.id,
    phase: entry.phase,
    text: textFor(entry.id, readiness),
    live: 'polite',
    atomic: true,
  }));
  return result;
}

/**
 * Hero-first staged loader: establish -> hero -> handoff -> idle. Hero
 * resolution proceeds to handoff or straight to idle under reduced motion;
 * tick(dt) advances the hero deadline and idle timeout.
 */
export function createStagedLoader(options = {}) {
  const opts = optionsOf(options, 'createStagedLoader');
  let tierValue = opts.tier;
  let settings = stagedSettings(opts.settings === undefined ? opts : optionsOf(opts.settings, 'createStagedLoader: settings'));
  const rawTasks = opts.tasks === undefined ? [] : opts.tasks;
  let plan = planStagedTasks(rawTasks, { tier: tierValue });
  let states = {};
  let phase = 'establish';
  let elapsed = 0;
  let idleElapsed = 0;
  let timedOut = false;
  let idleTimedOut = false;
  let handedOff = false;
  let previous = null;

  function readiness() {
    return stagedReadiness(plan, states);
  }

  function snapshot() {
    return {
      phase,
      tier: resolveStagedTier(tierValue),
      settings: { ...settings },
      plan: {
        quality: plan.quality,
        tasks: plan.tasks.map((task) => ({ ...task })),
        deferred: [...plan.deferred],
        counts: { ...plan.counts },
      },
      states: { ...states },
      readiness: readiness(),
      elapsed,
      idleElapsed,
      timedOut,
      idleTimedOut,
      handedOff,
    };
  }

  function sync() {
    if (phase === 'establish') return;
    const ready = readiness();
    if (phase === 'hero' && ready.heroResolved) {
      if (settings.reducedMotion) {
        phase = 'idle';
        handedOff = true;
      } else {
        phase = 'handoff';
      }
    } else if (phase === 'handoff' && settings.reducedMotion) {
      phase = 'idle';
      handedOff = true;
    }
  }

  function mark(id, state) {
    taskId(id, 'createStagedLoader: task id');
    if (!plan.tasks.some((task) => task.id === id)) {
      throw TYPE(`createStagedLoader: unknown task ${id}`);
    }
    if (!STATES.includes(state)) throw TYPE(`createStagedLoader: unknown state ${state}`);
    states[id] = state;
    sync();
    return snapshot();
  }

  return {
    begin() {
      if (phase === 'establish') phase = 'hero';
      sync();
      return snapshot();
    },
    markReady(id) {
      return mark(id, 'ready');
    },
    markFailed(id) {
      return mark(id, 'failed');
    },
    tick(dt) {
      const delta = nonNegative(dt, 'createStagedLoader: tick delta');
      if (phase === 'establish') {
        phase = 'hero';
        sync();
        return snapshot();
      }
      if (phase === 'hero') {
        elapsed += delta;
        const ready = readiness();
        if (!ready.heroResolved && elapsed >= settings.heroDeadlineMs) {
          timedOut = true;
          if (settings.reducedMotion) {
            phase = 'idle';
            handedOff = true;
          } else {
            phase = 'handoff';
          }
        } else {
          sync();
        }
        return snapshot();
      }
      if (phase === 'idle') {
        const ready = readiness();
        if (!ready.allReady) {
          idleElapsed += delta;
          if (idleElapsed >= settings.idleTimeoutMs) idleTimedOut = true;
        }
      }
      sync();
      return snapshot();
    },
    handoff() {
      const ready = readiness();
      if (phase === 'hero' && !ready.heroResolved && !timedOut) {
        throw new Error('createStagedLoader: handoff before the hero is resolved');
      }
      phase = 'idle';
      handedOff = true;
      return snapshot();
    },
    announcement() {
      const snap = snapshot();
      const result = stagedMilestones(plan, snap, previous, { tier: tierValue, settings });
      previous = {
        phase: snap.phase,
        timedOut: snap.timedOut,
        handedOff: snap.handedOff,
        heroDone: snap.readiness.heroDone,
        allReady: snap.readiness.allReady,
        failed: snap.readiness.failed,
      };
      return result;
    },
    idleTasks() {
      return plan.tasks
        .filter((task) => task.priority !== 'hero' && states[task.id] === undefined)
        .map((task) => ({ ...task }));
    },
    setTier(tier) {
      tierValue = tier;
      plan = planStagedTasks(rawTasks, { tier: tierValue });
      states = {};
      phase = 'establish';
      elapsed = 0;
      idleElapsed = 0;
      timedOut = false;
      idleTimedOut = false;
      handedOff = false;
      previous = null;
      return resolveStagedTier(tierValue);
    },
    setSettings(next) {
      const patch = optionsOf(next, 'createStagedLoader: setSettings');
      settings = stagedSettings({ ...settings, ...patch });
      sync();
      return { ...settings };
    },
    reset() {
      states = {};
      phase = 'establish';
      elapsed = 0;
      idleElapsed = 0;
      timedOut = false;
      idleTimedOut = false;
      handedOff = false;
      previous = null;
      return snapshot();
    },
    snapshot,
  };
}

/**
 * Idle prefetch queue: runs each non-hero task on its own idle callback,
 * falling back to the injected timeout scheduler when idle is missing, and
 * supports cancel and clear with error capture.
 */
export function createIdleQueue(plan, options = {}) {
  const p = optionsOf(plan, 'createIdleQueue: plan');
  if (!Array.isArray(p.tasks)) throw TYPE('createIdleQueue: plan must carry tasks');
  const opts = optionsOf(options, 'createIdleQueue');
  const run = opts.run;
  if (typeof run !== 'function') throw TYPE('createIdleQueue: run function expected');
  const callbacks = ['idle', 'cancel', 'timeout', 'clear'];
  for (const key of callbacks) {
    if (opts[key] !== undefined && typeof opts[key] !== 'function') {
      throw TYPE(`createIdleQueue: ${key} must be a function`);
    }
  }
  if (opts.idle === undefined && opts.timeout === undefined) {
    throw TYPE('createIdleQueue: idle or timeout scheduler expected');
  }
  const tier = resolveStagedTier(opts.tier);
  let maxTasks = tier.maxIdleTasks;
  if (opts.maxTasks !== undefined) {
    if (!Number.isInteger(opts.maxTasks) || opts.maxTasks <= 0) {
      throw TYPE('createIdleQueue: maxTasks must be a positive integer');
    }
    maxTasks = opts.maxTasks;
  }
  const tasks = p.tasks
    .filter((task) => optionsOf(task, 'createIdleQueue: task').priority !== 'hero')
    .slice(0, maxTasks);
  const fallback = opts.idle === undefined;
  let index = 0;
  let handle = null;
  let hasHandle = false;
  let started = false;
  let running = false;
  let cancelled = false;
  let batches = 0;
  const completed = [];
  const errors = [];

  function snapshot() {
    return {
      tasks: tasks.map((task) => task.id),
      pending: tasks.length - index,
      completed: [...completed],
      errors: errors.map((error) => ({ ...error })),
      batches,
      started,
      running,
      cancelled,
      done: index >= tasks.length,
      fallback,
    };
  }

  function schedule() {
    if (cancelled || index >= tasks.length) return;
    running = true;
    hasHandle = true;
    handle = fallback ? opts.timeout(step) : opts.idle(step);
  }

  function step() {
    handle = null;
    hasHandle = false;
    if (cancelled) {
      running = false;
      return;
    }
    batches += 1;
    const task = tasks[index];
    if (task) {
      index += 1;
      try {
        run({ id: task.id, priority: task.priority, weight: task.weight });
        completed.push(task.id);
      } catch (error) {
        errors.push({ id: task.id, message: error && error.message ? String(error.message) : String(error) });
      }
    }
    if (index >= tasks.length) {
      running = false;
      return;
    }
    schedule();
  }

  return {
    start() {
      if (started || cancelled) return snapshot();
      started = true;
      if (tasks.length === 0) return snapshot();
      schedule();
      return snapshot();
    },
    stop() {
      if (cancelled) return snapshot();
      cancelled = true;
      running = false;
      if (hasHandle) {
        try {
          if (fallback) {
            if (typeof opts.clear === 'function') opts.clear(handle);
          } else if (typeof opts.cancel === 'function') {
            opts.cancel(handle);
          }
        } catch (error) {
          errors.push({ id: 'cancel', message: error && error.message ? String(error.message) : String(error) });
        }
        handle = null;
        hasHandle = false;
      }
      return snapshot();
    },
    snapshot,
  };
}
