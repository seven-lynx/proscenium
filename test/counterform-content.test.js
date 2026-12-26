import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { BANNED, DATA_PATH, checkContent, collectStrings, numeralsIn } from '../showcase/counterform/tools/check-content.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

function copy(overrides = {}) {
  return {
    title: 'Counterform',
    meta: 'A specimen sheet for Newsreader, set in five chapters.',
    face: { family: 'Newsreader', cuts: '200 to 800', licence: 'SIL OFL 1.1' },
    chrome: { status: '01 / 05', rail: ['The sheet', 'Size', 'Weight', 'Measure', 'Direction'] },
    cover: {
      title: 'Counterform',
      deck: 'Newsreader, five cuts, 200 to 800. Set by a studio that did not draw it.',
    },
    chapters: [
      { id: 'one', title: 'The sheet', body: ['The counter is the room inside a letter.'] },
      { id: 'two', title: 'Size', body: ['A caption and a masthead are not the same drawing of the same letter.'] },
    ],
    hebrew: { sentence: '\u05e9\u05dc\u05d5\u05dd', transliteration: 'shalom' },
    twin: { note: 'The reading page at the same address. It is used when the moving sheet cannot run.' },
    colophon: {
      licences: 'Newsreader and Frank Ruhl Libre, both SIL Open Font License 1.1, subset to the characters on this sheet.',
      invented: 'The studio is invented and the sentences are written for this sheet; the faces are not.',
    },
    numbers: { counterNarrowest: '1.4 px', words: '184', cutMin: 200, cutMax: 800 },
    specimen: [
      { id: 'size-48', text: 'A caption and a masthead.', cut: '400', master: 'display', size: 48 },
      { id: 'size-11', text: 'A caption and a masthead.', cut: '400', master: 'text', size: 11 },
    ],
    ...overrides,
  };
}

test('a specimen sheet that describes its type passes every check', () => {
  const result = checkContent(copy());
  assert.deepEqual(result.c1, []);
  assert.deepEqual(result.c2, []);
  assert.deepEqual(result.c3, []);
  assert.deepEqual(result.c4, []);
  assert.equal(result.ok, true);
});

test('C1 refuses a string that describes the rendering instead of the type', () => {
  const result = checkContent(copy({
    cover: { title: 'Counterform', deck: 'Drawn on one canvas, with no page to scroll.' },
  }));
  assert.equal(result.ok, false);
  assert.ok(result.c1.some((hit) => hit.startsWith('canvas in cover.deck')));
  assert.ok(result.c1.some((hit) => hit.includes('scroll')));
  // The status strip and the colophon may name their own instrument.
  const allowed = checkContent(copy({ chrome: { status: '01 / 05' }, colophon: copy().colophon }));
  assert.deepEqual(allowed.c1, []);
});

test('C2 refuses a number nobody emitted', () => {
  const result = checkContent(copy({
    chapters: [{ id: 'two', title: 'Size', body: ['The column sets 31 characters at its widest.'] }],
  }));
  assert.ok(result.c2.some((hit) => hit.startsWith('31 in chapters.two.body.0')));
  // A number the layout emits and records is fine.
  const passed = checkContent(copy({
    chapters: [{ id: 'two', title: 'Size', body: ['The column sets 184 words.'] }],
  }));
  assert.deepEqual(passed.c2, []);
  assert.deepEqual(numeralsIn('184 words, 1.4 px'), ['184', '1.4']);
});

test('C3 refuses a line a reader cannot attribute', () => {
  const missing = checkContent(copy({
    specimen: [{ id: 'size-48', text: 'A caption.', cut: '400', master: 'display' }],
  }));
  assert.ok(missing.c3.some((hit) => hit === 'size-48 has no size'));
  const wrongMaster = checkContent(copy({
    specimen: [{ id: 'size-48', text: 'A caption.', cut: '400', master: 'optical', size: 48 }],
  }));
  assert.ok(wrongMaster.c3.some((hit) => hit.includes('neither display nor text')));
});

test('C4 refuses filler and a slot that is only a placeholder', () => {
  const filler = checkContent(copy({
    chapters: [{ id: 'four', title: 'Measure', body: ['Lorem ipsum dolor sit amet.'] }],
  }));
  assert.ok(filler.c4.some((hit) => hit.startsWith('lorem')));
  const short = checkContent(copy({ hebrew: { sentence: '\u05e9\u05dc\u05d5\u05dd', transliteration: 'shl' } }));
  assert.ok(short.c4.some((hit) => hit.startsWith('short slot hebrew.transliteration')));
});

test('the gate is red on the copy the site ships today, which is why it was built first', () => {
  const data = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
  const result = checkContent(data);
  assert.equal(result.ok, false, 'the shipped copy still describes the machinery');
  assert.ok(result.c1.length > 0);
  const strings = collectStrings(data).map((entry) => entry.text).join(' ');
  assert.ok(BANNED.filter((word) => strings.toLowerCase().includes(word)).length > 0);
});

test('every string the gate reads comes from the data file', () => {
  const data = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
  const names = collectStrings(data).map((entry) => entry.name);
  assert.ok(names.includes('title'));
  assert.ok(names.includes('cover.deck'));
  assert.ok(names.some((name) => name.startsWith('chapters.')));
  assert.ok(names.includes('colophon.licences'));
  assert.ok(!existsSync(path.join(ROOT, 'showcase', 'counterform', 'content', 'readings.json')), 'there is one content file, not two');
});
