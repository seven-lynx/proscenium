#!/usr/bin/env node
// The Dry Lake content gate, after research 19 section 1, the Interval gate C1 and the Designer's
// 2026-12-26 direction section 5.
//
// Four checks over the page's visible words, each a failure rather than a warning:
//
//   C1 machinery words - no string describes the picture, the engine, the browser or a reader's
//      needs, outside the three places a reader expects them: the Access panel, the failure card
//      and the colophon.
//   C2 numeral provenance - every numeral on the page is a value in content/record.json, compared
//      as printed, so `1,800` and `1800` are not interchangeable.
//   C3 interchangeability - no six-word sequence is shared between two sections' prose, which is
//      the mechanical form of "these paragraphs could swap".
//   C4 filler - no lorem, no placeholder, no random run standing in for a sentence.
//
// The gate reads the shipped HTML and the record. Exit 0 clean, 1 with one line per hit, 2 when a
// file cannot be read.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PAGE_PATH = path.join(HERE, '..', 'index.html');
export const RECORD_PATH = path.join(HERE, '..', 'content', 'record.json');

export const BANNED = [
  'canvas', 'renderer', 'shader', 'webgl', 'draw call', 'texture', 'gpu', 'atlas',
  'this demo', 'this site', 'the page', 'generated', 'procedural', 'decorative',
  'browser', 'scrollbar', 'live region', 'screen reader', 'accessibility', 'accessible',
  'reduced motion', 'responsive', 'breakpoint', 'pixel', 'component', 'layout',
  'animation', 'transition', 'asset', 'data', 'json', 'toolkit', 'showcase', 'proscenium',
];

const FILLER = ['lorem', 'ipsum', 'tbd', 'todo', 'xxx', 'placeholder'];
const ALLOWED = [
  /<details[\s\S]*?<\/details>/gi,
  /<footer[\s\S]*?<\/footer>/gi,
  /<([a-z]+)[^>]*data-machinery[^>]*>[\s\S]*?<\/\1>/gi,
];

/** The page's visible prose: the words a reader meets with no machinery panel open. */
export function visibleText(html) {
  let text = String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  for (const rule of ALLOWED) text = text.replace(rule, ' ');
  text = text
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&rsquo;|&#8217;/g, "'")
    .replace(/&mdash;|&#8212;/g, '-')
    .replace(/&middot;|&#183;/g, '.')
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

/** Every numeral token, as printed. Times stay one token; `1,800` keeps its comma. */
export function numeralsIn(text) {
  return [...String(text).matchAll(/\d[\d,]*(?:\.\d+)?(?::\d{2})?/g)].map((match) => match[0]);
}

/** Every numeral the record can produce, from a number or from the printed string that carries it. */
export function recordNumerals(record, set = new Set()) {
  if (typeof record === 'number' && Number.isFinite(record)) {
    set.add(String(record));
  } else if (typeof record === 'string') {
    for (const token of numeralsIn(record)) set.add(token);
  } else if (Array.isArray(record)) {
    for (const entry of record) recordNumerals(entry, set);
  } else if (record && typeof record === 'object') {
    for (const value of Object.values(record)) recordNumerals(value, set);
  }
  return set;
}

/** Every banned word in the visible prose, as `{ word, sentence }`. */
export function checkContent(html) {
  const text = visibleText(html);
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const hits = [];
  for (const word of BANNED) {
    const pattern = new RegExp(`\\b${word.replace(/ /g, '\\s+')}\\b`, 'i');
    for (const sentence of sentences) {
      if (pattern.test(sentence)) hits.push({ word, sentence: sentence.slice(0, 120) });
    }
  }
  return { text, sentences: sentences.length, words: text.split(/\s+/).length, hits };
}

/** C2: numerals on the page that the record cannot print. */
export function numeralHits(html, record) {
  const allowed = recordNumerals(record);
  const hits = [];
  for (const token of numeralsIn(visibleText(html))) {
    if (!allowed.has(token)) hits.push(token);
  }
  return { hits, allowed: allowed.size, tokens: numeralsIn(visibleText(html)).length };
}

function proseOf(section) {
  let text = String(section);
  text = text.replace(/<table[\s\S]*?<\/table>/gi, ' ')
    .replace(/<details[\s\S]*?<\/details>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<figure[\s\S]*?<\/figure>/gi, ' ');
  const out = [];
  for (const match of text.matchAll(/<(p|h1|h2)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const attrs = match[2] ?? '';
    if (/class="[^"]*(kicker|caption|meta|estimate|reading-line|sr)\b/.test(attrs)) continue;
    out.push(match[3].replace(/<[^>]+>/g, ' '));
  }
  return out.join(' ');
}

/** C3: a six-word sequence two sections share, normalized to lowercase words. */
export function sharedRuns(html) {
  const sections = [];
  for (const match of String(html).matchAll(/<section\b[^>]*data-section="([a-z]+)"[^>]*>([\s\S]*?)<\/section>/gi)) {
    sections.push({ id: match[1], words: proseOf(match[2]).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean) });
  }
  const seen = new Map();
  const hits = [];
  for (const section of sections) {
    const local = new Set();
    for (let index = 0; index + 6 <= section.words.length; index += 1) {
      const run = section.words.slice(index, index + 6).join(' ');
      if (local.has(run)) continue;
      local.add(run);
      const first = seen.get(run);
      if (first && first !== section.id) hits.push({ run, sections: `${first}/${section.id}` });
      else if (!first) seen.set(run, section.id);
    }
  }
  return { sections: sections.map((section) => section.id), hits };
}

/** C4: filler and placeholders. */
export function fillerHits(html) {
  const text = visibleText(html);
  const hits = [];
  for (const word of FILLER) {
    const pattern = new RegExp(`\\b${word}\\b`, 'i');
    if (pattern.test(text)) hits.push(word);
  }
  if (/[{}\[\]]/.test(text.replace(/\.\.\./g, ''))) hits.push('placeholder brackets');
  return hits;
}

/** All four checks, as one result. `record` defaults to the shipped file beside the page. */
export function checkPage(html, record) {
  const content = checkContent(html);
  const numerals = numeralHits(html, record);
  const runs = sharedRuns(html);
  const filler = fillerHits(html);
  return { content, numerals, runs, filler };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let html;
  let record;
  try {
    html = readFileSync(PAGE_PATH, 'utf8');
    record = JSON.parse(readFileSync(RECORD_PATH, 'utf8'));
  } catch (error) {
    console.error(`dry-lake content: cannot read the page or its record: ${error.message}`);
    process.exit(2);
  }
  const result = checkPage(html, record);
  console.log(`dry-lake content  ${result.content.sentences} sentence(s), ${result.content.words} word(s)`);
  console.log(`C1 machinery hits ${result.content.hits.length}`);
  for (const hit of result.content.hits) console.log(`  ${hit.word}: ${hit.sentence}`);
  console.log(`C2 numeral hits ${result.numerals.hits.length} (${result.numerals.tokens} token(s), ${result.numerals.allowed} allowed)`);
  for (const hit of result.numerals.hits) console.log(`  not in the record: ${hit}`);
  console.log(`C3 shared six-word runs ${result.runs.hits.length} (${result.runs.sections.length} section(s))`);
  for (const hit of result.runs.hits) console.log(`  ${hit.sections}: ${hit.run}`);
  console.log(`C4 filler hits ${result.filler.length}`);
  for (const hit of result.filler) console.log(`  ${hit}`);
  const failed = result.content.hits.length + result.numerals.hits.length + result.runs.hits.length + result.filler.length;
  process.exit(failed === 0 ? 0 : 1);
}
