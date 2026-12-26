import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { readAtlas } from '../showcase/counterform/atlas.js';
import {
  SUBSET,
  adjustedFallback,
  fallbackAdjust,
  fallbackCss,
  inSubset,
  lineBox,
  zeroShift,
} from '../showcase/counterform/fonts.js';

const SITE = new URL('../showcase/counterform/', import.meta.url);
const atlas = readAtlas(JSON.parse(readFileSync(new URL('assets/atlas.json', SITE), 'utf8')));
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('assets/manifest.json', SITE), 'utf8'));

const faceMetrics = {
  unitsPerEm: atlas.metrics.emSize,
  ascender: atlas.metrics.ascender,
  descender: atlas.metrics.descender,
  lineGap: atlas.metrics.lineHeight - (atlas.metrics.ascender - atlas.metrics.descender),
};

test('the subset manifest names one face, one page and the two axes the file carries', () => {
  assert.equal(SUBSET.family, 'Newsreader');
  assert.match(SUBSET.license, /SIL Open Font License/);
  assert.equal(SUBSET.variable, true);
  assert.equal(SUBSET.axes.wght.min, 200);
  assert.equal(SUBSET.axes.wght.max, 800);
  assert.equal(SUBSET.axes.opsz.max, 72);
  assert.deepEqual(SUBSET.ranges, [[0x20, 0x7e]]);
  assert.equal(inSubset('A'.codePointAt(0)), true);
  assert.equal(inSubset(0x05e9), true, 'the Hebrew block is a second atlas in the same manifest');
  assert.equal(SUBSET.atlas.emSize, atlas.metrics.emSize);
  assert.match(main, /assets\/\$\{id\}\.json|\$\{id\}\.json/);
  assert.doesNotMatch(main, /fonts\.googleapis|fonts\.gstatic|@font-face/, 'nothing is fetched from a font service');
});

test('the fallback face fills the same line box at every size', () => {
  const rows = zeroShift(faceMetrics);
  for (const row of rows) {
    assert.ok(row.heightDelta < 1e-9, `size ${row.size}: height moves by ${row.heightDelta}`);
    assert.ok(row.ascentDelta < 1e-9, `size ${row.size}: baseline moves by ${row.ascentDelta}`);
  }
  const adjust = fallbackAdjust(faceMetrics);
  const adjusted = adjustedFallback(faceMetrics);
  assert.ok(adjust > 50 && adjust < 160, `size-adjust ${adjust}%`);
  assert.equal(lineBox(adjusted, 16).height.toFixed(9), lineBox(faceMetrics, 16).height.toFixed(9));
  const css = fallbackCss(faceMetrics);
  assert.match(css, /size-adjust:/);
  assert.match(css, /ascent-override:/);
  assert.match(css, /local\("Georgia"\)/);
  assert.match(html, /line-height: 1\.65/, 'the twin reserves its line boxes before a face can swap');
});

test('the ladder is five baked cut instances, not a distance shift', () => {
  const cuts = manifest.assets.filter((asset) => asset.id.startsWith('atlas-cut-'));
  assert.equal(cuts.length, 5);
  assert.deepEqual(cuts.map((asset) => asset.instance.wght), [200, 300, 400, 600, 800]);
  for (const cut of cuts) {
    assert.equal(cut.instance.opsz, 72);
    assert.ok(existsSync(new URL(cut.path.replace('showcase/counterform/', ''), SITE)), `${cut.id} ships`);
    assert.ok(existsSync(new URL(cut.licenseTextPath.replace('showcase/counterform/', ''), SITE)), `${cut.id} carries its licence`);
  }
  assert.doesNotMatch(main, /weightShift|familyWall|a_weight/, 'no synthetic weight and no wall of one atlas');
  const fonts = readFileSync(new URL('fonts.js', SITE), 'utf8');
  assert.match(fonts, /atlas-cut-\$\{cut\}/, 'the cut atlas is chosen by its cut');
  const chapter = readFileSync(new URL('layout.js', SITE), 'utf8');
  assert.match(chapter, /atlas-cut-\$\{cut\}/, 'each row draws the file that was baked for it');
});

test('the Hebrew column is a second atlas and the gloss is a third draw', () => {
  const hebrew = manifest.assets.find((asset) => asset.id === 'atlas-hebrew');
  assert.ok(hebrew, 'the Hebrew master is a shipped file');
  assert.equal(hebrew.title, 'Frank Ruhl Libre');
  assert.match(hebrew.modifications, /subset/);
  assert.equal(hebrew.instance.opsz, null);
  const layout = readFileSync(new URL('layout.js', SITE), 'utf8');
  assert.match(layout, /atlas-hebrew/, 'the chapter sets the run from its own page');
  assert.match(layout, /atlas-text/, 'and the gloss from the Latin text master');
  assert.match(main, /atlas-hebrew|atlasesFor/, 'the page pages the Hebrew master in for chapter 5');
});

test('every shipped atlas has a licence text and a manifest row with a hash', () => {
  for (const asset of manifest.assets) {
    const png = readFileSync(new URL(asset.path.replace('showcase/counterform/', ''), SITE));
    assert.equal(createHash('sha256').update(png).digest('hex'), asset.sha256, `${asset.id} hash`);
    assert.equal(png.length, asset.bytes);
    const licence = readFileSync(new URL(asset.licenseTextPath.replace('showcase/counterform/', ''), SITE), 'utf8');
    assert.match(licence, /SIL Open Font License, Version 1\.1/, `${asset.id} ships the full OFL`);
    assert.match(licence, /Modified Version/, `${asset.id} records the modification`);
    assert.match(licence, /subset/, `${asset.id} says it is a subset`);
  }
});
