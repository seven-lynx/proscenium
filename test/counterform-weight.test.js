import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
import {
  WEIGHTS,
  WEIGHT_AXIS,
  familyWall,
  interpolateWeight,
  weightShift,
  weightSteps,
} from '../showcase/counterform/weight.js';
import {
  RTL_LINE,
  joinForms,
  rtlLine,
  seamAt,
  seamLight,
  transliterationPlate,
} from '../showcase/counterform/ligature.js';

const SITE = new URL('../showcase/counterform/', import.meta.url);
const atlas = readAtlas(JSON.parse(readFileSync(new URL('assets/atlas.json', SITE), 'utf8')));
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');

const faceMetrics = {
  unitsPerEm: atlas.metrics.emSize,
  ascender: atlas.metrics.ascender,
  descender: atlas.metrics.descender,
  lineGap: atlas.metrics.lineHeight - (atlas.metrics.ascender - atlas.metrics.descender),
};

test('the subset manifest names one face, one page and one axis', () => {
  assert.equal(SUBSET.family, 'Cascadia Code');
  assert.match(SUBSET.license, /SIL Open Font License/);
  assert.equal(SUBSET.variable, true);
  assert.equal(SUBSET.axes.wght.min, 200);
  assert.equal(SUBSET.axes.wght.max, 900);
  assert.deepEqual(SUBSET.ranges, [[0x20, 0x7e]]);
  assert.equal(inSubset('A'.codePointAt(0)), true);
  assert.equal(inSubset(0x05e9), false, 'the RTL line belongs to the document, not the atlas subset');
  assert.equal(SUBSET.atlas.emSize, atlas.metrics.emSize);
  assert.match(main, /assets\/atlas\.json/);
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
  assert.match(css, /local\("Consolas"\)/);
  assert.match(html, /line-height: 1\.65/, 'the twin reserves its line boxes before a face can swap');
});

test('five weight states run on one continuous axis, on one atlas', () => {
  assert.equal(WEIGHTS.length, 5);
  const steps = weightSteps(5);
  assert.equal(steps.length, 5);
  assert.deepEqual(steps.map((step) => step.axis), [200, 375, 550, 725, 900]);
  for (let index = 1; index < steps.length; index += 1) {
    assert.ok(steps[index].axis > steps[index - 1].axis, 'the axis rises');
    assert.ok(steps[index].shift > steps[index - 1].shift, 'the shift rises with it');
  }
  assert.equal(weightShift(400), 0, 'the atlas instance sits at zero');
  assert.equal(weightShift(200) < 0, true);
  assert.equal(weightShift(900) > 0, true);
  assert.ok(interpolateWeight(0.5) > interpolateWeight(0.25));
  const monotone = Array.from({ length: 11 }, (_, index) => interpolateWeight(index / 10));
  for (let index = 1; index < monotone.length; index += 1) {
    assert.ok(monotone[index] > monotone[index - 1], 'the settle never steps back');
  }
  const wall = familyWall(atlas, { size: 300, z: -3700 });
  assert.equal(wall.columns.length, 5);
  assert.equal(wall.steps.length, 5);
  const chars = new Set(wall.columns.flatMap((column) => column.quads.map((quad) => quad.char)));
  assert.deepEqual([...chars], ['A'], 'one glyph, five weights');
  for (const column of wall.columns) {
    assert.ok(column.quads.length > 0);
    for (const quad of column.quads) {
      assert.ok(quad.u0 >= 0 && quad.u1 <= 1 && quad.v0 >= 0 && quad.v1 <= 1);
      assert.equal(quad.z, -3700);
    }
  }
  const first = wall.columns[0].quads[0];
  const last = wall.columns[4].quads[0];
  assert.equal(first.w, last.w, 'the atlas geometry does not change with weight');
  assert.equal(first.h, last.h);
  assert.ok(last.x > first.x, 'the wall steps across');
  assert.match(main, /a_weight/);
  assert.match(main, /familyWall/);
  assert.equal(/createTexture\(\)[\s\S]*createTexture\(\)/.test(main), false, 'one atlas texture, not two');
});

test('the seam crosses the join and peaks where the forms meet', () => {
  const join = joinForms();
  assert.ok(join.left.x < join.joinAt);
  assert.ok(join.right.x >= join.joinAt - join.seam.width);
  assert.equal(seamAt(0), -420);
  assert.equal(seamAt(1), 420);
  assert.equal(seamAt(0.5), 0);
  assert.equal(seamLight(0), 0);
  assert.equal(seamLight(0.5), 1);
  assert.equal(seamLight(1), 0);
  const samples = [0, 0.25, 0.5, 0.75, 1].map((t) => seamAt(t));
  for (let index = 1; index < samples.length; index += 1) {
    assert.ok(samples[index] > samples[index - 1], 'the seam travels in one direction');
  }
  assert.match(main, /seamAt|seamLight/);
});

test('the RTL line is the document\'s; the canvas shows the Latin transliteration', () => {
  assert.equal(RTL_LINE.dir, 'rtl');
  assert.equal(RTL_LINE.lang, 'he');
  assert.equal(/^[\x20-\x7e]+$/.test(RTL_LINE.transliteration), true);
  assert.equal(/^[\x20-\x7e]+$/.test(RTL_LINE.text), false, 'the document text is real Hebrew');
  const line = rtlLine();
  assert.equal(line.shapedBy, 'document');
  assert.equal(line.canvasIsAscii, true);
  assert.equal(line.canvas, 'shalom');
  assert.equal(transliterationPlate().ascii, true);
  const entities = Array.from(RTL_LINE.text).map((char) => `&#${char.codePointAt(0)};`).join('');
  assert.ok(html.includes(entities), 'the shell and the twin carry the Hebrew line as real text');
  assert.match(html, /dir="rtl" lang="he"|lang="he" dir="rtl"/);
  const paragraphs = html.split(entities).length - 1;
  assert.equal(paragraphs, 2, 'the shell and the twin both carry it');
  assert.equal(html.includes('shalom'), false, 'the transliteration is drawn, not written into the document');
  assert.match(main, /transliterationPlate|RTL_LINE/);
});
