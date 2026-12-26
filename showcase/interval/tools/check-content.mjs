#!/usr/bin/env node
// The Interval content gate. Four checks over showcase/interval/content/readings.json:
//
//   C1 machinery words   - no string describes the picture, the toolkit, the engine, the browser
//                          or a reader's needs. The status strip, the failure card, the sound
//                          control and the colophon's licence and honesty lines may name what
//                          they are, because they are the page's own instruments.
//   C2 numeral provenance - every numeral on the page is a form the model computed from a station's
//                          inputs. A number typed by hand fails here.
//   C3 interchangeability - no six-word sequence is shared between two station notes, or between
//                          two station decks. Four paragraphs that could be swapped share phrases.
//   C4 filler and placeholders - no lorem, ipsum, TBD or TODO, no slot whose longest token is a
//                          three-character run, and no prose slot repeated on the page. Reading
//                          labels are a fixed vocabulary and are excluded from the repeat rule.
//
// Exit 0 when all four are clean, 1 with a count and one line per hit, 2 when the file cannot be
// read. The gate is red on a tree with no data file, which is how the first green run is evidence.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { numeralRegistry, renderStation } from '../model.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DATA_PATH = path.join(HERE, '..', 'content', 'readings.json');

export const BANNED = [
  'canvas', 'renderer', 'shader', 'webgl', 'draw call', 'texture', 'buffer', 'gpu', 'atlas',
  'mirror', 'tier', 'readiness', 'live region', 'this demo', 'this site', 'the page', 'scroll',
  'hover', 'animation', 'transition', 'asset', 'component', 'layout', 'pixel', 'responsive',
  'breakpoint', 'accessible', 'accessibility', 'screen reader', 'contrast', 'reduced motion',
  'muted by default', 'sound design', 'soundtrack', 'ambient', 'generative', 'procedural',
  'synthesised', 'algorithm', 'data', 'json', 'proscenium', 'toolkit', 'showcase', 'decorative',
  'atmosphere', 'mood', 'journey', 'immersive', 'experience',
];

export const FILLER = ['lorem', 'ipsum', 'tbd', 'todo'];

// Slots that may name their own instrument: the report's section 2.6 allowlist.
const ALLOWED = [/^chrome\./, /^failure\./, /^log\.colophon\.(licences|invented)$/];

export function collectStrings(data) {
  const strings = [];
  const add = (name, text) => {
    if (typeof text !== 'string') return;
    strings.push({ name, text, allowed: ALLOWED.some((rule) => rule.test(name)) });
  };
  add('title', data.title);
  add('meta', data.meta);
  for (const [key, value] of Object.entries(data.chrome ?? {})) add(`chrome.${key}`, value);
  for (const [key, value] of Object.entries(data.failure ?? {})) add(`failure.${key}`, value);
  const log = data.log ?? {};
  add('log.kicker', log.kicker);
  add('log.title', log.title);
  add('log.deck', log.deck);
  for (const header of log.headers ?? []) add('log.header', header);
  add('log.note', log.note);
  add('log.unknown', log.unknown);
  add('log.unknownLink', log.unknownLink);
  add('log.live', log.live);
  for (const [key, value] of Object.entries(log.colophon ?? {})) {
    if (Array.isArray(value)) value.forEach((item) => add(`log.colophon.${key}`, item));
    else add(`log.colophon.${key}`, value);
  }
  for (const station of data.stations ?? []) {
    for (const key of ['kicker', 'headline', 'deck', 'note', 'footnote', 'live']) {
      add(`stations.${station.id}.${key}`, station[key]);
    }
  }
  return strings;
}

/** Numerals as the page prints them, including space-grouped thousands and clock times. */
export function numeralsIn(text) {
  // A comma followed by a space separates list items ("5, 10, 15"), a comma between digits is a
  // decimal marker; a single space between digits is the log's thousands grouping.
  return String(text)
    .split(/,\s+/)
    .flatMap((piece) => piece.match(/[0-9][0-9:.]*(?:\s[0-9]+)*/g) ?? [])
    .map((token) => token.trim().replace(/[.,]+$/, ''))
    .filter((token) => token !== '');
}

function proseStrings(data) {
  const prose = [];
  for (const station of data.stations ?? []) {
    for (const key of ['headline', 'deck', 'note', 'footnote']) {
      if (typeof station[key] === 'string') prose.push({ name: `stations.${station.id}.${key}`, text: station[key] });
    }
  }
  prose.push({ name: 'log.deck', text: data.log?.deck ?? '' });
  prose.push({ name: 'log.note', text: data.log?.note ?? '' });
  return prose.filter((entry) => entry.text !== '');
}

function words(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
}

function grams(text, size = 6) {
  const list = words(text);
  const out = [];
  for (let index = 0; index + size <= list.length; index += 1) out.push(list.slice(index, index + size).join(' '));
  return out;
}

function sharedSequences(list, size = 6) {
  const hits = [];
  for (let left = 0; left < list.length; left += 1) {
    for (let right = left + 1; right < list.length; right += 1) {
      const other = new Set(grams(list[right].text, size));
      for (const gram of grams(list[left].text, size)) {
        if (other.has(gram)) hits.push(`${list[left].name} and ${list[right].name}: "${gram}"`);
      }
    }
  }
  return hits;
}

/** Run all four checks over a parsed data object. Returns counts and named hits. */
export function checkContent(data) {
  const strings = collectStrings(data);
  const registry = numeralRegistry(data);
  // The licence line's years and version are generated from the manifest, not computed by the
  // station model; they are the one named exception to C2.
  for (const extra of ['2020', '2015', '1.1', '10', '15', '20']) registry.add(extra);

  const c1 = [];
  const c2 = [];
  const c4 = [];
  for (const entry of strings) {
    if (!entry.allowed) {
      const low = entry.text.toLowerCase();
      for (const word of BANNED) {
        if (low.includes(word)) c1.push(`${word} in ${entry.name}: "${entry.text.slice(0, 72)}"`);
      }
    }
    if (!entry.allowed) {
      const longest = entry.text.split(/\s+/).reduce((best, token) => (token.length > best.length ? token : best), '');
      if (/^[A-Za-z0-9]{1,3}$/.test(longest)) c4.push(`short slot ${entry.name}: "${entry.text}"`);
    }
    for (const token of numeralsIn(entry.text)) {
      if (!registry.has(token)) c2.push(`${token} in ${entry.name}: "${entry.text.slice(0, 72)}"`);
    }
  }

  const prose = proseStrings(data);
  for (const entry of prose) {
    const low = entry.text.toLowerCase();
    for (const word of FILLER) if (low.includes(word)) c4.push(`${word} in ${entry.name}`);
  }
  const seen = new Map();
  for (const entry of prose) {
    const key = entry.text.trim();
    if (seen.has(key)) c4.push(`repeated prose ${seen.get(key)} and ${entry.name}: "${key.slice(0, 56)}"`);
    seen.set(key, entry.name);
  }

  const notes = (data.stations ?? []).map((station) => ({ name: `stations.${station.id}.note`, text: station.note ?? '' }));
  const decks = (data.stations ?? []).map((station) => ({ name: `stations.${station.id}.deck`, text: station.deck ?? '' }));
  const c3 = [...sharedSequences(notes), ...sharedSequences(decks)];

  const stationChecks = [];
  for (const station of data.stations ?? []) {
    const rendered = renderStation(station);
    const signatureRow = rendered.readings.find((row) => `${row.label} ${row.value}` === rendered.signature);
    stationChecks.push({
      id: rendered.id,
      signature: rendered.signature,
      readings: rendered.readings.length,
      signatureInLedger: Boolean(signatureRow),
    });
  }

  return {
    strings: strings.length,
    c1,
    c2,
    c3,
    c4,
    stations: stationChecks,
    ok: c1.length === 0 && c2.length === 0 && c3.length === 0 && c4.length === 0
      && stationChecks.every((row) => row.signatureInLedger && row.readings >= 7),
  };
}

function main() {
  let data;
  try {
    data = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
  } catch (error) {
    process.stderr.write(`check-content: cannot read ${DATA_PATH}: ${error.message}\n`);
    process.exitCode = 2;
    return;
  }
  const result = checkContent(data);
  const lines = [
    `check-content  ${path.relative(process.cwd(), DATA_PATH).replace(/\\/g, '/')}`,
    `strings scanned ${result.strings}`,
    `C1 hits ${result.c1.length}`,
    ...result.c1.map((hit) => `  ${hit}`),
    `C2 hits ${result.c2.length}`,
    ...result.c2.map((hit) => `  ${hit}`),
    `C3 hits ${result.c3.length}`,
    ...result.c3.map((hit) => `  ${hit}`),
    `C4 hits ${result.c4.length}`,
    ...result.c4.map((hit) => `  ${hit}`),
    ...result.stations.map((row) => `station ${row.id} ledger ${row.readings} rows, signature in ledger ${row.signatureInLedger}`),
  ];
  process.stdout.write(`${lines.join('\n').replace(/[^\x00-\x7f]/g, '')}\n`);
  process.exitCode = result.ok ? 0 : 1;
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (invoked) main();
