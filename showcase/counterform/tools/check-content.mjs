#!/usr/bin/env node
// The Counterform content gate (v3 W3). Every string on the sheet comes from
// showcase/counterform/content/specimen.json, and this file is what stops the copy describing the
// machinery instead of the type.
//
//   C1 machinery words   - no visible string describes the canvas, the engine, the toolkit, the
//                          browser or a reader's needs. The status strip and the colophon's licence
//                          and honesty lines may name what they are, because they are the sheet's
//                          own instruments.
//   C2 numeral provenance - every numeral inside a content string is a number the layout emits and
//                          records in `numbers`. A number typed by hand fails here.
//   C3 label completeness - every specimen line carries a cut, a master and a size. A line a reader
//                          cannot attribute is not a specimen, it is a poster.
//   C4 filler and placeholders - no lorem, ipsum, TBD or TODO, and no content slot whose longest
//                          token is a three-character run.
//
// Exit 0 when all four are clean, 1 with a count and one line per hit, 2 when the file cannot be
// read. The gate is red on the copy the site ships today, which is the point: it was built before
// the v3 copy landed so that the copy could be checked rather than admired.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DATA_PATH = path.join(HERE, '..', 'content', 'specimen.json');

// A word list cannot tell the typographic page from the web page, so every term here describes the
// rendering rather than the type: "device pixel" is banned and the plain "px" of a measurement is
// not, "this page" and "page load" are banned and "the page" of a printed sheet is not.
export const BANNED = [
  'canvas', 'renderer', 'shader', 'webgl', 'draw call', 'texture atlas', 'buffer', 'gpu', 'atlas',
  'accessibility mirror', 'tier', 'readiness', 'ready when', 'live region', 'focus ring', 'this demo',
  'this site', 'this page', 'the web page', 'page load', 'scroll', 'hover', 'animation',
  'transition', 'asset', 'component', 'device pixel', 'pixel ratio', 'responsive', 'breakpoint',
  'accessible', 'accessibility', 'screen reader', 'contrast', 'reduced motion', 'muted by default',
  'generative', 'procedural', 'algorithm', 'proscenium', 'toolkit', 'showcase', 'decorative',
  'atmosphere', 'mood', 'journey', 'immersive', 'experience', 'machinery', 'graphics context',
  'density', 'keyboard', 'pointer', 'caret',
];

export const FILLER = ['lorem', 'ipsum', 'tbd', 'todo'];

// Slots that may name their own instrument: the status strip and skip link, and the colophon's
// licence, honesty and reduced-motion lines, which exist to say what the sheet is.
const ALLOWED = [/^chrome\.(status|skip)$/, /^colophon\.(licences|invented|reduced)$/, /^twin\.note$/];

/** Prose is where a filler slot would hide; labels and controls are allowed to be short. */
const PROSE = /^(cover\.deck|chapters\.[^.]+(\.deck|\.body\.\d+|\.headline|\.footnote|\.pairCaption)|\.|colophon\.|twin\.note|hebrew\.translation)/;

/** Every visible string, with the id a reader would need to find it. */
export function collectStrings(data) {
  const strings = [];
  const add = (name, text, prose = false) => {
    if (typeof text !== 'string' || text === '') return;
    strings.push({ name, text, prose, allowed: ALLOWED.some((rule) => rule.test(name)) });
  };
  add('title', data.title);
  add('meta', data.meta);
  for (const [key, value] of Object.entries(data.chrome ?? {})) {
    if (Array.isArray(value)) value.forEach((item) => add(`chrome.${key}`, item));
    else add(`chrome.${key}`, value);
  }
  const cover = data.cover ?? {};
  add('cover.kicker', cover.kicker);
  add('cover.title', cover.title);
  add('cover.deck', cover.deck, true);
  for (const [index, line] of (cover.provenance ?? []).entries()) add(`cover.provenance.${index}`, line);
  add('cover.mark.label', cover.mark?.label);
  add('cover.mark.value', cover.mark?.value);
  add('cover.fit.label', cover.fit?.label);
  add('cover.glyphset.label', cover.glyphset?.label);
  add('cover.glyphset.value', cover.glyphset?.value);
  add('cover.glyphset.phoneLabel', cover.glyphset?.phoneLabel);
  for (const chapter of data.chapters ?? []) {
    add(`chapters.${chapter.id}.title`, chapter.title);
    add(`chapters.${chapter.id}.kicker`, chapter.kicker);
    add(`chapters.${chapter.id}.headline`, chapter.headline, true);
    add(`chapters.${chapter.id}.deck`, chapter.deck, true);
    add(`chapters.${chapter.id}.sentence`, chapter.sentence, true);
    add(`chapters.${chapter.id}.pairTitle`, chapter.pairTitle);
    add(`chapters.${chapter.id}.pairLabelA`, chapter.pairLabelA);
    add(`chapters.${chapter.id}.pairLabelB`, chapter.pairLabelB);
    add(`chapters.${chapter.id}.pairCaption`, chapter.pairCaption, true);
    add(`chapters.${chapter.id}.footnote`, chapter.footnote, true);
    add(`chapters.${chapter.id}.extremes`, chapter.extremes);
    add(`chapters.${chapter.id}.bracketLabel`, chapter.bracketLabel);
    add(`chapters.${chapter.id}.beat`, chapter.beat, true);
    add(`chapters.${chapter.id}.word`, chapter.word);
    for (const [index, line] of (chapter.body ?? []).entries()) add(`chapters.${chapter.id}.body.${index}`, line, true);
    for (const [key, value] of Object.entries(chapter.control ?? {})) {
      if (Array.isArray(value)) value.forEach((item) => add(`chapters.${chapter.id}.control.${key}`, item));
      else add(`chapters.${chapter.id}.control.${key}`, value);
    }
    for (const [index, note] of (chapter.margin ?? []).entries()) {
      add(`chapters.${chapter.id}.margin.${index}.label`, note.label);
      add(`chapters.${chapter.id}.margin.${index}.value`, note.value);
    }
    add(`chapters.${chapter.id}.measure.label`, chapter.measure?.label);
    add(`chapters.${chapter.id}.measure.value`, chapter.measure?.value);
    add(`chapters.${chapter.id}.back`, chapter.back);
  }
  add('hebrew.sentence', data.hebrew?.sentence);
  for (const [index, line] of (data.hebrew?.lines ?? []).entries()) add(`hebrew.lines.${index}`, line);
  add('hebrew.transliteration', data.hebrew?.transliteration);
  add('hebrew.transliterationLabel', data.chapters?.find((chapter) => chapter.transliterationLabel)?.transliterationLabel);
  add('hebrew.translation', data.chapters?.find((chapter) => chapter.translation)?.translation, true);
  add('twin.note', data.twin?.note, true);
  for (const [key, value] of Object.entries(data.colophon ?? {})) {
    if (Array.isArray(value)) value.forEach((item) => add(`colophon.${key}`, item, true));
    else add(`colophon.${key}`, value, true);
  }
  for (const line of data.specimen ?? []) {
    add(`specimen.${line.id}.text`, line.text, true);
    add(`specimen.${line.id}.label`, line.label);
    add(`specimen.${line.id}.phone.label`, line.phone?.label);
  }
  return strings;
}

/** Numerals as the page prints them, including space-grouped thousands. */
export function numeralsIn(text) {
  return String(text)
    .split(/,\s+/)
    .flatMap((piece) => piece.match(/[0-9][0-9:.]*(?:\s[0-9]+)*/g) ?? [])
    .map((token) => token.trim().replace(/[.,]+$/, ''))
    .filter((token) => token !== '');
}

/** Run all four checks over a parsed data object. Returns counts and named hits. */
export function checkContent(data) {
  const strings = collectStrings(data);
  const registry = new Set(Object.values(data.numbers ?? {}).flatMap((value) => numeralsIn(String(value))));
  for (const key of Object.keys(data.numbers ?? {})) registry.add(String(key));

  const c1 = [];
  const c2 = [];
  const c4 = [];
  for (const entry of strings) {
    if (!entry.allowed) {
      const low = entry.text.toLowerCase();
      for (const word of BANNED) {
        if (low.includes(word)) c1.push(`${word} in ${entry.name}: "${entry.text.slice(0, 64)}"`);
      }
    }
    if (!entry.allowed) {
      for (const token of numeralsIn(entry.text)) {
        if (!registry.has(token)) c2.push(`${token} in ${entry.name}: "${entry.text.slice(0, 64)}"`);
      }
    }
    if (entry.prose) {
      const longest = entry.text.split(/\s+/).reduce((best, token) => (token.length > best.length ? token : best), '');
      if (/^[A-Za-z0-9]{1,3}$/.test(longest)) c4.push(`short slot ${entry.name}: "${entry.text}"`);
    }
    if (!entry.allowed) {
      const low = entry.text.toLowerCase();
      for (const word of FILLER) if (low.includes(word)) c4.push(`${word} in ${entry.name}`);
    }
  }

  const c3 = [];
  for (const line of data.specimen ?? []) {
    for (const [suffix, entry] of [['', line], ['.phone', line.phone]]) {
      if (!entry) continue;
      for (const field of ['cut', 'master', 'size']) {
        const value = entry[field];
        if (value === undefined || value === null || String(value).trim() === '') {
          c3.push(`${line.id ?? '(no id)'}${suffix} has no ${field}`);
        }
      }
      if (entry.master !== undefined && entry.master !== 'display' && entry.master !== 'text') {
        c3.push(`${line.id ?? '(no id)'}${suffix} names master "${entry.master}", which is neither display nor text`);
      }
      if (entry.size !== undefined && !(Number(entry.size) > 0)) {
        c3.push(`${line.id ?? '(no id)'}${suffix} has size ${entry.size}`);
      }
    }
  }

  return {
    strings: strings.length,
    specimen: (data.specimen ?? []).length,
    c1,
    c2,
    c3,
    c4,
    ok: c1.length === 0 && c2.length === 0 && c3.length === 0 && c4.length === 0,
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
    'check-content  showcase/counterform/content/specimen.json',
    `strings scanned ${result.strings}, specimen lines ${result.specimen}`,
    `C1 hits ${result.c1.length}`,
    ...result.c1.map((hit) => `  ${hit}`),
    `C2 hits ${result.c2.length}`,
    ...result.c2.map((hit) => `  ${hit}`),
    `C3 hits ${result.c3.length}`,
    ...result.c3.map((hit) => `  ${hit}`),
    `C4 hits ${result.c4.length}`,
    ...result.c4.map((hit) => `  ${hit}`),
    result.ok ? 'ok - the copy describes the type' : `first unmet check: ${result.c1.length > 0 ? 'C1' : result.c2.length > 0 ? 'C2' : result.c3.length > 0 ? 'C3' : 'C4'}`,
  ];
  process.stdout.write(`${lines.join('\n').replace(/[^\x00-\x7f]/g, '')}\n`);
  process.exitCode = result.ok ? 0 : 1;
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (invoked) main();
