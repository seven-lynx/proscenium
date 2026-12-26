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
  const short = checkContent(copy({ chapters: [{ id: 'four', title: 'Measure', body: ['abc'] }] }));
  assert.ok(short.c4.some((hit) => hit.startsWith('short slot chapters.four.body.0')), 'a slot that is only a placeholder is refused');
});

test('the gate was red on the copy it replaced, and is clean on the copy it now holds', () => {
  // The strings the site shipped before v3, kept here as the red proof: v3 W3 was built and seen
  // red on 28 strings with C1 20 and C2 2 (rundown note, step 09).
  const shipped = {
    title: 'Counterform',
    meta: 'Counterform: a five chapter specimen drawn on one canvas, with a static reading twin at the same address.',
    chrome: { status: 'Loading' },
    cover: { title: 'Counterform', deck: 'A specimen in five chapters on one canvas. There is no page to scroll; the camera is the page.' },
    chapters: [
      { id: 'one', title: 'One glyph', body: ['Every letter starts as a set of strokes that have not yet agreed to become a shape. This one assembles while the machinery behind it reports what is actually ready, not what a timer hopes is ready.'] },
      { id: 'two', title: 'The field', body: ['one world unit is one pixel at the focal plane, so a 40 pixel letter'] },
    ],
    numbers: {},
    specimen: [{ id: 'cover-wordmark', text: 'Counterform', cut: '400', master: 'display', size: 96 }],
  };
  const red = checkContent(shipped);
  assert.equal(red.ok, false);
  assert.ok(red.c1.length >= 4, `C1 hits ${red.c1.length}`);
  assert.ok(red.c1.some((hit) => hit.startsWith('canvas in meta')));
  assert.ok(red.c1.some((hit) => hit.includes('machinery')));
  assert.ok(red.c2.some((hit) => hit.startsWith('40 in chapters.two.body.0')), 'the typed 40 pixel fails C2');

  const data = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
  const result = checkContent(data);
  assert.deepEqual(result.c1, []);
  assert.deepEqual(result.c2, []);
  assert.deepEqual(result.c3, []);
  assert.deepEqual(result.c4, []);
  assert.equal(result.ok, true, 'the v3 copy describes the type');
  assert.ok(result.strings > 90, `strings scanned ${result.strings}`);
  assert.equal(result.specimen, 14, 'five size lines, five cut rows, the pair, the wordmark and the column');
});

test('every string the gate reads comes from the data file', () => {
  const data = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
  const names = collectStrings(data).map((entry) => entry.name);
  assert.ok(names.includes('title'));
  assert.ok(names.includes('cover.deck'));
  assert.ok(names.some((name) => name.startsWith('chapters.')));
  assert.ok(names.includes('colophon.licences'));
  assert.ok(names.includes('hebrew.sentence'), 'the Hebrew run is data, not markup');
  assert.ok(!existsSync(path.join(ROOT, 'showcase', 'counterform', 'content', 'readings.json')), 'there is one content file, not two');
  assert.equal(BANNED.includes('pixel'), false, 'the plain px of a measurement is not a banned word');
  assert.ok(BANNED.includes('device pixel'), 'the rendering term is what C1 refuses');
});
