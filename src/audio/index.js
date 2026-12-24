// Opt-in audio and AV-sync module: a Web Audio clock with a wall-clock fallback, one-shot
// gesture unlock, tier-aware pause/mute and an audio-driven timeline player. No three
// import, no AudioContext construction and no DOM globals at import time; the caller owns
// the context and the timeline.

const finite = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const isObject = (value) => value !== null && typeof value === 'object';

const qualityName = (tier) => {
  if (typeof tier === 'string') return tier;
  const name = tier?.quality ?? tier?.tier;
  return typeof name === 'string' ? name : 'high';
};

function stageTier(stage) {
  if (!stage) return 'high';
  const stats = typeof stage.stats === 'function' ? stage.stats() : null;
  const tier = stats?.tier ?? stage.tier;
  return typeof tier === 'function' ? tier() : tier;
}

function stoppedByStage(stage) {
  if (!stage) return false;
  const stats = typeof stage.stats === 'function' ? stage.stats() : null;
  const tier = stageTier(stage);
  return tier === 'paused' || tier === 'static' || tier === 'unavailable'
    || stats?.paused === true || stage.paused === true;
}

/** Pure tier audio posture: paused, static and unavailable pause and mute; live tiers stay audible. */
export function tierAudioState(tier) {
  const name = qualityName(tier);
  const paused = name === 'paused' || name === 'static' || name === 'unavailable';
  return { tier: name, paused, muted: paused };
}

/**
 * A monotonic clock over a caller-owned AudioContext. Reads `context.currentTime` when the
 * context reports a finite time and falls back to `now()` (wall seconds) otherwise.
 * `resume()`/`suspend()` forward to the context and resolve whether the call succeeded
 * without throwing.
 */
export function createAudioClock(context = null, { now = null } = {}) {
  const wallNow = typeof now === 'function' ? now : () => Date.now() / 1000;
  const read = () => {
    const contextTime = finite(context?.currentTime, NaN);
    return Number.isFinite(contextTime) ? contextTime : finite(wallNow(), 0);
  };
  const call = (method) => {
    if (typeof context?.[method] !== 'function') return Promise.resolve(false);
    try {
      return Promise.resolve(context[method]()).then(() => true, () => false);
    } catch {
      return Promise.resolve(false);
    }
  };
  let last = 0;
  return {
    now() {
      const current = read();
      if (current > last) last = current;
      return last;
    },
    get state() {
      return typeof context?.state === 'string' ? context.state : 'absent';
    },
    get context() {
      return context;
    },
    resume() {
      if (context?.state === 'running') return Promise.resolve(true);
      return call('resume');
    },
    suspend() {
      if (context && context.state !== 'running') return Promise.resolve(true);
      return call('suspend');
    },
  };
}

/**
 * Unlock a suspended AudioContext on the first user gesture. Registers passive listeners on
 * `root` unless the context is already running; `ready` resolves true once unlocked or
 * false when disposed first, and a rejected `resume()` leaves the listeners armed for the
 * next gesture. `dispose()` removes the listeners.
 */
export function createGestureUnlock(context = null, options = {}) {
  const { root = null, events = ['pointerdown', 'keydown', 'touchend'], onUnlock = null } = options;
  const types = (Array.isArray(events) ? events : [events])
    .filter((type) => typeof type === 'string' && type !== '');
  let unlocked = context?.state === 'running';
  let disposed = false;
  let settled = false;
  let resolveReady;
  const ready = new Promise((resolve) => { resolveReady = resolve; });
  const settle = (value) => {
    if (settled) return;
    settled = true;
    resolveReady(value);
  };
  const detach = () => {
    if (root && typeof root.removeEventListener === 'function') {
      for (const type of types) root.removeEventListener(type, onGesture);
    }
  };
  const finish = () => {
    unlocked = true;
    detach();
    settle(true);
    if (typeof onUnlock === 'function') onUnlock();
    return true;
  };
  const unlock = () => {
    if (unlocked || disposed) return Promise.resolve(unlocked);
    if (typeof context?.resume !== 'function') return Promise.resolve(finish());
    let pending;
    try {
      pending = Promise.resolve(context.resume());
    } catch {
      return Promise.resolve(false);
    }
    return pending.then(() => {
      if (disposed) return false;
      return finish();
    }, () => false);
  };
  const onGesture = () => {
    unlock();
  };
  if (unlocked) {
    settle(true);
  } else {
    if (!root || typeof root.addEventListener !== 'function'
      || typeof root.removeEventListener !== 'function') {
      throw new TypeError('createGestureUnlock: root must provide addEventListener and removeEventListener');
    }
    for (const type of types) root.addEventListener(type, onGesture, { passive: true });
  }
  return {
    get unlocked() {
      return unlocked;
    },
    ready,
    unlock,
    dispose() {
      if (disposed) return;
      disposed = true;
      detach();
      settle(false);
    },
  };
}

/**
 * Apply the tier audio posture to a caller-owned audio handle: suspend and mute on a
 * paused, static or unavailable tier, resume and unmute on a live tier. Accepts an
 * AudioContext-like `{ state, suspend(), resume() }`, an optional `gain` node (or `{ value }`
 * object) set to 0 muted and `level` live, and records `muted`. Never throws. Returns the
 * tier posture.
 */
export function applyAudioTier(audio, tier, { level = 1 } = {}) {
  const state = tierAudioState(tier);
  if (isObject(audio)) {
    const method = state.paused ? 'suspend' : 'resume';
    if (typeof audio[method] === 'function') {
      try {
        const result = audio[method]();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch {
        // An audio handle that cannot change state keeps whatever state it has.
      }
    }
    const gain = audio.gain;
    if (gain && typeof gain === 'object' && 'value' in gain) {
      gain.value = state.muted ? 0 : finite(level, 1);
    }
    try {
      audio.muted = state.muted;
    } catch {
      // Frozen handles keep their own state.
    }
  }
  return state;
}

/**
 * Drive a timeline from an audio clock rather than frame deltas: `update()` seeks to
 * `anchorTime + (clock.now() - anchorClock) * speed`, so visuals follow the audio device
 * clock. A paused/static/unavailable stage or a paused driver freezes the timeline and
 * re-anchors on resume without a jump, applies tier pause/mute to `audio`, fires each
 * timeline marker once (wrapping through the loop boundary), and feeds `director`/`onTarget`.
 */
export function createAudioDriver(timeline, options = {}) {
  if (!timeline || typeof timeline.seek !== 'function' || typeof timeline.sample !== 'function') {
    throw new TypeError('createAudioDriver(timeline, options): timeline must provide seek and sample');
  }
  const {
    stage = null,
    audio = null,
    director = null,
    onMarker = null,
    onTarget = null,
  } = options;
  const clock = options.clock && typeof options.clock.now === 'function'
    ? options.clock
    : { now: typeof options.now === 'function' ? options.now : () => Date.now() / 1000 };
  const duration = Math.max(0, finite(timeline.duration, 1));
  let speed = Math.max(0, finite(options.speed, 1));
  let loop = options.loop ?? timeline.loop ?? false;
  let playing = options.playing !== false;
  let running = false;
  let anchorClock = 0;
  let anchorTime = 0;
  let appliedPosture = '';
  const fired = new Set();

  const markerList = () => (typeof timeline.markers === 'function' ? timeline.markers() : []);

  function fire(from, to) {
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    const list = markerList();
    for (let index = 0; index < list.length; index += 1) {
      if (fired.has(index)) continue;
      const at = finite(list[index].at, NaN);
      if (!Number.isFinite(at) || at < low || at > high) continue;
      fired.add(index);
      if (typeof onMarker === 'function') onMarker(list[index]);
    }
  }

  function syncAudio(posture) {
    if (!audio || appliedPosture === posture) return;
    appliedPosture = posture;
    applyAudioTier(audio, posture);
  }

  function deliver() {
    const target = timeline.sample();
    if (director && typeof director.select === 'function') director.select(target);
    if (typeof onTarget === 'function') onTarget(target);
    return target;
  }

  return {
    get playing() {
      return playing;
    },
    get loop() {
      return loop;
    },
    set loop(value) {
      loop = Boolean(value);
    },
    get speed() {
      return speed;
    },
    set speed(value) {
      const next = Number(value);
      if (!Number.isFinite(next)) return;
      const capped = Math.max(0, next);
      if (running && capped !== speed) {
        anchorClock = finite(clock.now(), anchorClock);
        anchorTime = timeline.time;
      }
      speed = capped;
    },
    get time() {
      return timeline.time;
    },
    get progress() {
      return duration > 0 ? timeline.time / duration : 0;
    },
    play() {
      playing = true;
      return this;
    },
    pause() {
      playing = false;
      return this;
    },
    target() {
      return timeline.sample();
    },
    sample() {
      return timeline.sample();
    },
    update() {
      const tier = stageTier(stage);
      const stopped = stoppedByStage(stage) || !playing;
      syncAudio(stopped ? 'paused' : tier);
      if (stopped) {
        running = false;
      } else {
        const now = finite(clock.now(), 0);
        if (!running) {
          running = true;
          anchorClock = now;
          anchorTime = timeline.time;
        }
        const start = anchorTime;
        const elapsed = Math.max(0, now - anchorClock);
        let next = start + elapsed * speed;
        const wrapped = loop && duration > 0 && next >= duration;
        if (loop && duration > 0) {
          next %= duration;
          if (next < 0) next = 0;
        } else {
          next = Math.min(duration, Math.max(0, next));
        }
        timeline.seek(next);
        if (wrapped) {
          fire(start, duration);
          fire(0, next);
        } else {
          fire(start, next);
        }
        if (!loop && next >= duration) playing = false;
      }
      return deliver();
    },
    destroy() {
      playing = false;
      running = false;
    },
  };
}
