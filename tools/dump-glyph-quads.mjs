#!/usr/bin/env node
// Row H's two quad sets: chapter 3 composed in the v1 tree and in this one.
//
// A bitmap has no glyph identity, so a pixel formulation cannot tell a collision from a
// ligature or tight tracking. The composition can: both builds emit one box per glyph, and
// the v1 tree is the collision itself rather than a drawing of it. This script walks the v1
// checkout's own modules (familyWall, joinForms, transliterationPlate) and this tree's
// composeChapter, and writes each glyph box as { char, x, y, w, h } to test/fixtures.
//
// The v1 tree is a worktree, not a tracked tree: the fixtures are the tracked product, and the
// test reads only them. Regenerate with the default when .rundown/wt-v1 is checked out, or
// name a checkout with --v1.
//
//   node tools/dump-glyph-quads.mjs [--v1 DIR] [--out DIR]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const argv = process.argv.slice(2);

function argument(name, fallback) {
  const at = argv.indexOf(name);
  return at >= 0 && at + 1 < argv.length ? argv[at + 1] : fallback;
}

const V1 = path.resolve(argument('--v1', path.join(ROOT, '.rundown', 'wt-v1')));
const OUT = path.resolve(argument('--out', path.join(ROOT, 'test', 'fixtures')));
const V3_SITE = path.join(ROOT, 'showcase', 'counterform');
const V1_SITE = path.join(V1, 'showcase', 'counterform');

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function round3(value) {
  return Number(Number(value).toFixed(3));
}

function box(entry) {
  return {
    char: entry.char,
    x: round3(entry.x),
    y: round3(entry.y),
    w: round3(entry.w),
    h: round3(entry.h),
  };
}

/**
 * One glyph's cell: the advance box it occupies, with the ink's vertical band. A cell is what a
 * compositor lays out, so two cells that share space are two glyphs in one place; an ink box is
 * wider than its cell on an `f` and would name every `fi` in the page.
 */
function cellOf({ char, drawnX, y, h, atlas, size }) {
  const glyph = atlas.glyphs.find((entry) => entry.unicode === char.codePointAt(0));
  if (!glyph) throw new Error(`dump-glyph-quads: ${char} is not in the atlas`);
  const scale = size / atlas.metrics.emSize;
  const left = glyph.planeBounds ? glyph.planeBounds.left : 0;
  return box({
    char,
    x: drawnX - left * scale,
    y,
    w: glyph.advance * scale,
    h,
  });
}

function writeFixture(name, build, quads, note) {
  const data = {
    site: 'counterform',
    build,
    chapter: 3,
    viewport: 'desktop',
    note,
    quads,
  };
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name);
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  console.log(`dump-glyph-quads  ${name}  ${quads.length} quads  ${path.relative(ROOT, file).split(path.sep).join('/')}`);
}

if (!existsSync(V1_SITE)) {
  console.error(`dump-glyph-quads: no v1 checkout at ${V1_SITE}; pass --v1 <dir>`);
  process.exit(2);
}

// ---- v1: the chapter the collision lives in ---------------------------------
const v1Atlas = await import(pathToFileURL(path.join(V1_SITE, 'atlas.js')).href);
const v1Weight = await import(pathToFileURL(path.join(V1_SITE, 'weight.js')).href);
const v1Ligature = await import(pathToFileURL(path.join(V1_SITE, 'ligature.js')).href);

const v1Read = v1Atlas.readAtlas(readJson(path.join(V1_SITE, 'assets', 'atlas.json')));
const wall = v1Weight.familyWall(v1Read, { size: 300, z: -3700 });
const join = v1Ligature.joinForms({ size: 420, z: -3750 });
const left = v1Atlas.layoutFor(v1Read, join.left.char, { size: join.left.size });
const right = v1Atlas.layoutFor(v1Read, join.right.char, { size: join.right.size });
const plate = v1Ligature.transliterationPlate({ size: 46 });
const plateLayout = v1Atlas.layoutFor(v1Read, plate.text, { size: plate.size });

const v1Quads = [];
for (const column of wall.columns) {
  for (const glyph of column.quads) {
    v1Quads.push(cellOf({ char: glyph.char, drawnX: glyph.x, y: glyph.y, h: glyph.h, atlas: v1Read, size: 300 }));
  }
}
for (const side of ['left', 'right']) {
  const anchor = join[side];
  const laid = side === 'left' ? left : right;
  for (const glyph of laid.glyphs) {
    v1Quads.push(cellOf({ char: glyph.char, drawnX: anchor.x + glyph.x, y: anchor.y + glyph.y, h: glyph.h, atlas: v1Read, size: anchor.size }));
  }
}
for (const glyph of plateLayout.glyphs) {
  v1Quads.push(cellOf({ char: glyph.char, drawnX: plate.x + glyph.x, y: plate.y + glyph.y, h: glyph.h, atlas: v1Read, size: plate.size }));
}
writeFixture('glyph-quads-v1.json', 'v1', v1Quads,
  'Counterform v1 chapter 3, composed by the v1 checkout: the five-weight wall, the A/V join and the transliteration plate.');

// ---- v3: the same chapter, composed by this tree --------------------------
const v3Atlas = await import(pathToFileURL(path.join(V3_SITE, 'atlas.js')).href);
const v3Layout = await import(pathToFileURL(path.join(V3_SITE, 'layout.js')).href);

const ids = ['atlas', 'atlas-text', 'atlas-cut-200', 'atlas-cut-300', 'atlas-cut-400', 'atlas-cut-600', 'atlas-cut-800'];
const atlases = new Map();
for (const id of ids) {
  atlases.set(id, v3Atlas.readAtlas(readJson(path.join(V3_SITE, 'assets', `${id}.json`))));
}
const specimen = readJson(path.join(V3_SITE, 'content', 'specimen.json'));
const counters = readJson(path.join(V3_SITE, 'counters.json'));

const composed = v3Layout.composeChapter({
  data: specimen,
  layouts: (id, value, options) => {
    const atlas = atlases.get(id);
    if (!atlas) throw new Error(`dump-glyph-quads: chapter 3 asks for ${id}, which is not loaded`);
    return v3Atlas.layoutFor(atlas, value, options);
  },
  chapter: 2,
  viewport: 'desktop',
  state: { pairMaster: 0, measure: 1 },
  counters,
});

const v3Quads = composed.glyphs.map((glyph) => cellOf({
  char: glyph.char,
  drawnX: glyph.x,
  y: glyph.y,
  h: glyph.h,
  atlas: atlases.get(glyph.atlas),
  size: glyph.size,
}));
writeFixture('glyph-quads-v3.json', 'v3', v3Quads,
  'Counterform v3 chapter 3, composed by this tree: five cuts of the word at 76 px, each row labelled.');

console.log('dump-glyph-quads  ok');
