// The sound bed. One AudioContext, created inside a press or the first gesture after a stored
// `on`, never at load; the station's graph is torn down and rebuilt on a route change, the
// context and its clock are not. The choice is stored; reduced motion starts off; a hidden tab
// suspends the context and zeroes the gain.

import { bedFor, nextTick, stateWord, storedChoice } from './sound-plan.js';

export const SOUND_PREF = 'interval.sound';

export function createSound({
  rendered,
  currentStation,
  reducedMotion = false,
  win = typeof window === 'undefined' ? null : window,
  storage = typeof window === 'undefined' ? null : window.localStorage,
  doc = typeof document === 'undefined' ? null : document,
  onChange = null,
  level = 0.06,
} = {}) {
  const read = () => {
    try {
      return storedChoice(storage?.getItem(SOUND_PREF));
    } catch {
      return 'unset';
    }
  };
  const write = (value) => {
    try {
      storage?.setItem(SOUND_PREF, value);
    } catch {
      // A blocked store is a reader who will be asked again; nothing else changes.
    }
  };

  let context = null;
  let master = null;
  let bed = null;
  let graph = [];
  let tickTimer = 0;
  let nextTickAt = 0;
  let ticks = 0;
  let on = false;
  let contexts = 0;
  let suspended = false;
  let pendingGesture = null;

  const isReduced = () => (typeof reducedMotion === 'function' ? reducedMotion() : Boolean(reducedMotion));
  const stationId = () => (typeof currentStation === 'function' ? currentStation() : 'log');

  function notify() {
    if (typeof onChange === 'function') {
      onChange({
        on,
        word: stateWord(on),
        pressed: on,
        station: stationId(),
        contexts,
        running: context?.state === 'running',
        gain: master?.gain?.value ?? 0,
        clockSource: context && context.state === 'running' ? 'audio' : 'frame',
        ticks,
      });
    }
  }

  function ensureContext() {
    if (context) return context;
    const Ctor = win?.AudioContext ?? win?.webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
    contexts += 1;
    master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);
    return context;
  }

  function stopGraph() {
    for (const node of graph) {
      try { node.stop?.(); } catch { /* already stopped */ }
      try { node.disconnect?.(); } catch { /* already detached */ }
    }
    graph = [];
    bed = null;
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = 0;
    }
  }

  function click(at) {
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1400;
    gain.gain.setValueAtTime(0.035, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.006);
    osc.connect(gain).connect(master);
    osc.start(at);
    osc.stop(at + 0.008);
    graph.push(osc, gain);
    ticks += 1;
  }

  function scheduleTicks() {
    if (!context || !bed || !bed.tickMs) return;
    const horizon = context.currentTime + 0.3;
    while (nextTickAt < horizon) {
      click(Math.max(nextTickAt, context.currentTime));
      nextTickAt += bed.tickMs / 1000;
    }
  }

  function buildGraph() {
    if (!context || !on) return;
    stopGraph();
    const station = rendered?.get?.(stationId()) ?? null;
    bed = bedFor(station);
    const now = context.currentTime;

    const bedGain = context.createGain();
    bedGain.gain.value = level;
    bedGain.connect(master);

    const tone = context.createOscillator();
    const toneGain = context.createGain();
    tone.type = 'sine';
    tone.frequency.value = bed.tone;
    toneGain.gain.value = 0.5;
    tone.connect(toneGain).connect(bedGain);
    tone.start(now);
    graph.push(tone, toneGain, bedGain);

    if (bed.detuneStart !== null && bed.detuneEnd !== null) {
      const second = context.createOscillator();
      const secondGain = context.createGain();
      second.type = 'sine';
      secondGain.gain.value = 0.5;
      second.frequency.setValueAtTime(bed.tone + bed.detuneStart, now);
      if (bed.rampSeconds > 0) {
        second.frequency.linearRampToValueAtTime(bed.tone + bed.detuneEnd, now + bed.rampSeconds);
      }
      second.connect(secondGain).connect(bedGain);
      second.start(now);
      graph.push(second, secondGain);
    }

    if (bed.tremoloHz) {
      const lfo = context.createOscillator();
      const depth = context.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = bed.tremoloHz;
      depth.gain.value = level * 0.45;
      lfo.connect(depth).connect(bedGain.gain);
      lfo.start(now);
      graph.push(lfo, depth);
    }

    if (bed.noise > 0) {
      const source = context.createBufferSource();
      const frames = context.sampleRate * 2;
      const buffer = context.createBuffer(1, frames, context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let index = 0; index < frames; index += 1) data[index] = Math.random() * 2 - 1;
      source.buffer = buffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      const noiseGain = context.createGain();
      noiseGain.gain.value = bed.noise * 0.4;
      source.connect(filter).connect(noiseGain).connect(bedGain);
      source.start(now);
      graph.push(source, filter, noiseGain);
    }

    if (bed.tickMs) {
      nextTickAt = nextTick(context.currentTime);
      scheduleTicks();
      tickTimer = setInterval(scheduleTicks, 250);
    }
  }

  function ramp(to, seconds = 0.04) {
    if (!master) return;
    const now = context.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(to, now + seconds);
  }

  function startAudio() {
    if (!ensureContext()) return false;
    on = true;
    if (pendingGesture) {
      pendingGesture();
      pendingGesture = null;
    }
    const resumed = context.resume();
    Promise.resolve(resumed).then(() => {
      if (!on) return;
      buildGraph();
      ramp(1);
      notify();
    }, () => {
      on = false;
      notify();
    });
    return true;
  }

  function stopAudio({ store = true } = {}) {
    on = false;
    ramp(0, 0.03);
    const contextNow = context;
    setTimeout(() => {
      if (!on && context) stopGraph();
    }, 60);
    if (store) write('off');
    notify();
    return contextNow;
  }

  function toggle() {
    if (on) {
      stopAudio();
      return false;
    }
    write('on');
    return startAudio();
  }

  function setStation() {
    if (!on || !context) {
      notify();
      return;
    }
    buildGraph();
    notify();
  }

  function applyVisibility() {
    if (!context) return;
    if (doc?.visibilityState === 'hidden') {
      suspended = on;
      ramp(0, 0.02);
      try { context.suspend(); } catch { /* a context that cannot suspend stays as it is */ }
    } else if (suspended && on) {
      suspended = false;
      try { context.resume(); } catch { /* the driver re-anchors from the clock */ }
      ramp(1, 0.1);
    }
    notify();
  }

  const armGesture = () => {
    if (!win?.addEventListener || on) return;
    const unlock = (event) => {
      // A press on the control is the control's own gesture; let its click decide.
      if (event?.target?.closest?.('.sound')) return;
      win.removeEventListener('pointerdown', unlock);
      win.removeEventListener('keydown', unlock);
      if (read() === 'on' && !isReduced()) startAudio();
    };
    win.addEventListener('pointerdown', unlock, { passive: true });
    win.addEventListener('keydown', unlock, { passive: true });
    pendingGesture = () => {
      win.removeEventListener('pointerdown', unlock);
      win.removeEventListener('keydown', unlock);
    };
  };

  doc?.addEventListener?.('visibilitychange', applyVisibility);

  const remembered = read();
  if (remembered === 'on' && !isReduced()) {
    // Enabled and remembered, but nothing plays and no context exists until the reader touches
    // the page; the control tells the truth until then.
    armGesture();
  }

  return {
    get state() {
      return {
        on,
        word: stateWord(on),
        pressed: on,
        station: stationId(),
        contexts,
        running: context?.state === 'running',
        gain: master?.gain?.value ?? 0,
        remembered: read(),
        clockSource: context && context.state === 'running' ? 'audio' : 'frame',
        ticks,
        mediaRequests: 0,
      };
    },
    toggle,
    setStation,
    attach(button) {
      if (!button) return;
      const sync = (state) => {
        button.setAttribute('aria-pressed', String(state.pressed));
        const word = button.querySelector('.state');
        if (word) word.textContent = state.word;
      };
      button.addEventListener('click', () => {
        toggle();
      });
      onChange = ((previous) => (state) => {
        sync(state);
        previous?.(state);
      })(onChange);
      sync(this.state);
      notify();
    },
    destroy() {
      stopGraph();
      try { context?.close(); } catch { /* already closed */ }
      context = null;
    },
  };
}
