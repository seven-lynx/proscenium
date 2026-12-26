#!/usr/bin/env node
// The Dry Lake content gate, after research 19 section 1 and the Interval gate C1.
//
// One check over the page's visible words: no string describes the picture, the toolkit, the engine,
// the browser or a reader's needs. Three places may name the machinery, because a reader expects it
// there and research 19 allows exactly these: the Access panel (the twin and reduced-motion note),
// the failure text, and the colophon. Everything else is a subject.
//
// The gate reads the shipped HTML, strips script, style, the Access details and the footer, then
// scans the remaining text. Exit 0 clean, 1 with one line per hit, 2 when the file cannot be read.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PAGE_PATH = path.join(HERE, '..', 'index.html');

export const BANNED = [
  'canvas', 'renderer', 'shader', 'webgl', 'draw call', 'texture', 'gpu', 'atlas',
  'this demo', 'this site', 'the page', 'generated', 'procedural', 'decorative',
  'browser', 'scrollbar', 'live region', 'screen reader', 'accessibility', 'accessible',
  'reduced motion', 'responsive', 'breakpoint', 'pixel', 'component', 'layout',
  'animation', 'transition', 'asset', 'data', 'json', 'toolkit', 'showcase', 'proscenium',
];

const ALLOWED = [/<details[\s\S]*?<\/details>/gi, /<footer[\s\S]*?<\/footer>/gi];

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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let html;
  try {
    html = readFileSync(PAGE_PATH, 'utf8');
  } catch (error) {
    console.error(`dry-lake content: cannot read ${PAGE_PATH}: ${error.message}`);
    process.exit(2);
  }
  const result = checkContent(html);
  console.log(`dry-lake content  ${result.sentences} sentence(s), ${result.words} word(s)`);
  console.log(`C1 hits ${result.hits.length}`);
  for (const hit of result.hits) console.log(`  ${hit.word}: ${hit.sentence}`);
  process.exit(result.hits.length === 0 ? 0 : 1);
}
