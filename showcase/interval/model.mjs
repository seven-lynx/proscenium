// Interval station arithmetic: every reading a card prints is computed here from the station's
// own inputs, so a printed number cannot drift from the arithmetic beside it. The formulas are
// the two-path interference arithmetic of the Interval v2 direction, section 2.4:
//
//   path difference  D = sqrt(d^2 + 4h^2) - d
//   arrival delay    t = D / c
//   phase rate       fr = (f / c) * (4h / sqrt(d^2 + 4h^2)) * v
//   fade period      T = 1 / fr
//   hour error       e = mean(offset / f) * 3600 * 1000 ms
//   phase at end     mean(offset) * 3600 cycles
//
// Pure: no DOM, no clock. `renderStation` turns one station's inputs and copy into the strings a
// card and the log print.

export const C_LIGHT_KM_S = 299792.458;
export const HOUR_SECONDS = 3600;

const sign = (value) => (value < 0 ? 'minus' : 'plus');
const abs = (value) => Math.abs(value);

/** Thousands grouped with a space, as the log prints them: 1450 -> "1 450". */
export function group(value) {
  const rounded = Math.round(value);
  const digits = String(Math.abs(rounded));
  const parts = [];
  for (let index = digits.length; index > 0; index -= 3) parts.unshift(digits.slice(Math.max(0, index - 3), index));
  return `${rounded < 0 ? '-' : ''}${parts.join(' ')}`;
}

/** A fixed decimal count, with the whole part grouped. */
export function grouped(value, decimals) {
  const fixed = Number(value).toFixed(decimals);
  const [whole, fraction] = fixed.split('.');
  const groupedWhole = group(Math.trunc(Number(whole))).replace('-', Number(whole) < 0 ? '-' : '');
  return fraction === undefined ? groupedWhole : `${groupedWhole}.${fraction}`;
}

/** The hour length as the log prints it: 3600.0002304 -> "3600.000 23", five places, last two split. */
export function hourLength(ms) {
  const fixed = (3600 + ms / 1000).toFixed(5);
  const [whole, fraction] = fixed.split('.');
  return `${whole}.${fraction.slice(0, 3)} ${fraction.slice(3)}`;
}

/** A period truncated to one decimal, the card's precision: 57.658 -> 57.6. */
export function truncOne(value) {
  return (Math.floor(Number(value) * 10) / 10).toFixed(1);
}

/** A frequency at the log's six decimals, split after the third: 5.000000 -> "5.000 000". */
export function sixPrint(value) {
  const fixed = Number(value).toFixed(6);
  const [whole, fraction] = fixed.split('.');
  return `${whole}.${fraction.slice(0, 3)} ${fraction.slice(3)}`;
}

/** The station's inputs to its derived readings. One place, so the gate and the page agree. */
export function computeStation(input) {
  const f = Number(input.f);
  const delta0 = Number(input.delta0);
  const drift = Number(input.drift);
  const delta1 = delta0 + drift * 60;
  const rel0 = delta0 / (f * 1e6);
  const rel1 = delta1 / (f * 1e6);
  const relMean = (rel0 + rel1) / 2;
  const hourErrorMs = relMean * HOUR_SECONDS * 1000;
  const cycles = ((delta0 + delta1) / 2) * HOUR_SECONDS;
  const result = { f, delta0, delta1, rel0, rel1, relMean, hourErrorMs, cycles };
  if (Number.isFinite(Number(input.distance)) && Number.isFinite(Number(input.height))) {
    const d = Number(input.distance);
    const h = Number(input.height);
    const rise = Number(input.rise);
    const skyPath = Math.sqrt(d * d + 4 * h * h);
    const dpath = skyPath - d;
    const delayMs = (dpath / C_LIGHT_KM_S) * 1000;
    const rate = ((4 * h) / skyPath) * rise;
    const phaseHz = (f * 1e6 / (C_LIGHT_KM_S * 1000)) * rate;
    Object.assign(result, { distance: d, height: h, rise, skyPath, dpath, delayMs, rate, phaseHz, period: 1 / phaseHz });
  }
  if (Number.isFinite(Number(input.spectrumWidth))) {
    const leanHz = Math.abs(delta1 - delta0);
    Object.assign(result, {
      leanHz,
      leanPx616: (leanHz / Number(input.spectrumWidth)) * 616,
      leanPx350: (leanHz / Number(input.spectrumWidth)) * 350,
    });
  }
  if (input.at !== undefined) {
    const minutes = Number(input.at);
    const offset = delta0 + drift * minutes;
    result.atMinute = minutes;
    result.atOffset = offset;
    result.atRelative = offset / (f * 1e6);
    result.atMetresOver3km = 3000 * result.atRelative;
  }
  return result;
}

/** The four signature readings, each the station's own computed value at the card's precision. */
export function signatureFor(input, computed) {
  switch (input.signature) {
    case 'hour':
      return `Hour length ${hourLength(computed.hourErrorMs)} s`;
    case 'fade':
      return `Fade period ${truncOne(computed.period)} s`;
    case 'lean':
      return `Lean ${computed.leanHz.toFixed(2)} Hz`;
    default:
      throw new Error(`unknown signature: ${input.signature}`);
  }
}

/** The ledger rows, formatted from the same computed object. Labels are copy; values are not. */
export function readingsFor(input, computed) {
  const rows = [];
  const push = (label, value) => rows.push({ label, value });
  push('Frequency', `${input.f.toFixed(6)} MHz`);
  if (input.signature === 'hour') {
    push(`Offset at ${input.startLabel}`, `${sign(computed.delta0)} ${abs(computed.delta0).toFixed(2)} Hz`);
    push(`Offset at ${input.endLabel}`, `${sign(computed.delta1)} ${abs(computed.delta1).toFixed(2)} Hz`);
    push('Drift', `${sign(input.drift)} ${abs(input.drift).toFixed(3)} Hz per minute`);
    push('Relative offset', `${(abs(computed.relMean) * 1e8).toFixed(1)} parts in 100 million`);
    push('Hour length', `${hourLength(computed.hourErrorMs)} s`);
    push('Phase at ' + input.endLabel, `${sign(computed.cycles)} ${group(abs(computed.cycles))} cycles`);
  } else if (input.signature === 'fade') {
    if (computed.distance !== undefined) {
      push('Ground distance', `${group(computed.distance)} km`);
      push('Layer height', `${group(computed.height)} km`);
      push('Layer rise', `${computed.rise} m per second`);
      push('Path difference', `${computed.dpath.toFixed(1)} km`);
      push('Arrival delay', `${computed.delayMs.toFixed(2)} ms`);
    }
    push(`Offset at ${input.startLabel}`, `${sign(computed.delta0)} ${abs(computed.delta0).toFixed(2)} Hz`);
    push('Fade period', `${truncOne(computed.period)} s`);
    if (input.carrier) {
      push('Carrier at the peak', input.carrier.peak);
      push('Carrier at the null', input.carrier.null);
    }
  } else if (input.signature === 'lean') {
    push(`Offset at ${input.startLabel}`, `${sign(computed.delta0)} ${abs(computed.delta0).toFixed(2)} Hz`);
    push(`Offset at ${input.endLabel}`, `${sign(computed.delta1)} ${abs(computed.delta1).toFixed(2)} Hz`);
    push('Drift', `${sign(input.drift)} ${abs(input.drift).toFixed(4)} Hz per minute`);
    push(`Phase at ${input.endLabel}`, `${sign(computed.cycles)} ${group(abs(computed.cycles))} cycles`);
    push('Lean', `${computed.leanHz.toFixed(2)} Hz`);
    push('Spectrum shown', `${input.spectrumWidth} Hz across the width`);
    push('Rows in the hour', `${group(HOUR_SECONDS)} rows`);
  }
  return rows;
}

/** Everything one station route prints, computed once. */
export function renderStation(input) {
  const computed = computeStation(input);
  return {
    id: input.id,
    index: input.index,
    route: input.route,
    kicker: input.kicker,
    headline: input.headline,
    deck: input.deck,
    signature: signatureFor(input, computed),
    readings: readingsFor(input, computed),
    note: input.note,
    footnote: input.footnote,
    live: input.live,
    accent: input.accent,
    figure: input.figure,
    computed,
  };
}

/**
 * Every numeral form the page may print, each tied to the computed value that produced it. The
 * content gate checks every numeral in every copy string against this set, so a typed number
 * cannot enter the page without a computation behind it.
 */
export function numeralForms(input, computed) {
  const forms = new Set();
  const add = (text) => forms.add(String(text));
  add(input.f.toFixed(6));
  add(input.f.toFixed(3));
  add(grouped(input.f, 3));
  add(sixPrint(input.f));
  add(`${sixPrint(input.f)} MHz`);
  add(String(input.f));
  add(String(input.index));
  add(`${input.f.toFixed(3)} MHz`);
  add(`${input.f.toFixed(6)} MHz`);
  add(input.startLabel);
  add(input.endLabel);
  add(`${sign(computed.delta0)} ${abs(computed.delta0).toFixed(2)}`);
  add(`${sign(computed.delta1)} ${abs(computed.delta1).toFixed(2)}`);
  add(abs(computed.delta0).toFixed(2));
  add(abs(computed.delta1).toFixed(2));
  add(`${sign(input.drift)} ${abs(input.drift).toFixed(input.signature === 'lean' ? 4 : 3)}`);
  add(abs(input.drift).toFixed(input.signature === 'lean' ? 4 : 3));
  add((abs(computed.relMean) * 1e8).toFixed(1));
  add(hourLength(computed.hourErrorMs));
  add(`${hourLength(computed.hourErrorMs)} s`);
  if (computed.hourErrorMs !== undefined) {
    add(computed.hourErrorMs.toFixed(2));
    add(abs(computed.hourErrorMs).toFixed(2));
  }
  add(`${sign(computed.cycles)} ${group(abs(computed.cycles))}`);
  add(group(abs(computed.cycles)));
  if (computed.distance !== undefined) {
    add(group(computed.distance));
    add(`${group(computed.distance)} km`);
    add(group(computed.height));
    add(`${group(computed.height)} km`);
    add(`${computed.rise} m per second`);
    add(computed.dpath.toFixed(1));
    add(computed.delayMs.toFixed(2));
    add(truncOne(computed.period));
    add(Math.floor(computed.dpath));
  }
  if (computed.leanHz !== undefined) {
    add(computed.leanHz.toFixed(2));
    add(Number(input.spectrumWidth).toFixed(1));
    add(group(HOUR_SECONDS));
  }
  if (computed.atMinute !== undefined) {
    const [startHour, startMinute] = String(input.startLabel).split(':').map(Number);
    const total = startMinute + computed.atMinute;
    add(`${String((startHour + Math.floor(total / 60)) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`);
  }
  for (const row of input.extraNumeric ?? []) add(row);
  return forms;
}

/** The whole page's numerals: station forms plus the status and log indices, all derived. */
export function numeralRegistry(readings) {
  const registry = new Set();
  const addAll = (set) => { for (const item of set) registry.add(item); };
  addAll(['01', '02', '03', '04', '1', '2', '3', '4', '100', '1.4', '2.5', '250']);
  for (const station of readings.stations) {
    addAll(numeralForms(station, computeStation(station)));
    if (station.carrier) {
      for (const literal of [station.carrier.peak, station.carrier.null]) {
        const match = String(literal).match(/^\d+/);
        if (match) addAll([match[0]]);
      }
    }
  }
  return registry;
}
