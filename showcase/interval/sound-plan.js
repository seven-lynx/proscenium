// What each station sounds like, as data the audio graph reads. Every audible parameter is a
// number the card prints: the offset that makes the beat, the phase rate that makes the swell,
// and the one-second tick that is the signal's own period. No files, no samples.

export const TONE_HZ = 196;
export const TICK_MS = 1000;

/** The bed for one station. `computed` is the model's output for the same card. */
export function bedFor(station) {
  if (!station) {
    return { id: 'log', tone: TONE_HZ, detuneStart: null, detuneEnd: null, tremoloHz: null, noise: 0, tickMs: 0, rampSeconds: 0 };
  }
  const computed = station.computed;
  const base = { id: station.id, tone: TONE_HZ, detuneStart: null, detuneEnd: null, tremoloHz: null, noise: 0, tickMs: TICK_MS, rampSeconds: 0 };
  if (station.id === 'one') {
    // The pair beats at the card's own offset, widening from 0.20 to 0.44 Hz across the hour.
    return { ...base, detuneStart: computed.delta0, detuneEnd: computed.delta1, rampSeconds: 3600 };
  }
  if (station.id === 'two') {
    // The swell and the figure share the phase rate the card prints as a fade period.
    return { ...base, tremoloHz: computed.phaseHz };
  }
  if (station.id === 'three') {
    // The carrier alone: no throb, no tremolo, the tick the only event.
    return base;
  }
  if (station.id === 'four') {
    return { ...base, tremoloHz: computed.phaseHz, noise: 0.03 };
  }
  return base;
}

/** The next tick after a clock reading: the signal's period, not the frame's. */
export function nextTick(after, period = TICK_MS / 1000) {
  return Math.floor(after / period) * period + period;
}

/** The stored sound choice, as the three states the control can be in. */
export function storedChoice(value) {
  return value === 'on' || value === 'off' ? value : 'unset';
}

/** The state word: visible without colour, and the same word is not used for two states. */
export function stateWord(on) {
  return on ? 'on' : 'off';
}
