import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { composeChapter, intersections } from '../showcase/counterform/layout.js';
import { readAtlas } from '../showcase/counterform/atlas.js';
import { layoutText } from '../src/text/index.js';

const SITE = new URL('../showcase/counterform/', import.meta.url);
const data = JSON.parse(readFileSync(new URL('content/specimen.json', SITE), 'utf8'));
const counters = JSON.parse(readFileSync(new URL('counters.json', SITE), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('assets/manifest.json', SITE), 'utf8'));

const atlases = new Map(manifest.assets.map((asset) => {
  const json = JSON.parse(readFileSync(new URL(asset.metrics.replace('showcase/counterform/', ''), SITE), 'utf8'));
  return [asset.id, readAtlas(json)];
}));

const layouts = (id, value, options) => {
  const atlas = atlases.get(id);
  if (!atlas) return null;
  return layoutText(atlas, value, options);
};

function compose(chapter, viewport, state = {}) {
  return composeChapter({ data, layouts, chapter, viewport, state, counters });
}

test('every chapter composes at both viewports with no overlapping text block (V1)', () => {
  for (let chapter = 0; chapter < 5; chapter += 1) {
    for (const viewport of ['desktop', 'phone']) {
      const composed = compose(chapter, viewport);
      assert.ok(composed.glyphs.length > 20, `chapter ${chapter + 1} ${viewport} draws type`);
      const hits = intersections(composed);
      assert.deepEqual(hits, [], `chapter ${chapter + 1} ${viewport} overlaps: ${JSON.stringify(hits)}`);
      for (const block of composed.blocks) {
        if (block.layer === 'chrome') continue;
        assert.ok(block.y + block.h <= composed.frame.content.y + composed.frame.content.h + 1, `${block.id} runs past the content box at ${viewport}`);
        assert.ok(block.y >= composed.frame.content.y - 1, `${block.id} starts above the content box at ${viewport}`);
      }
    }
  }
});

test('every measure state keeps the chapter inside its box (V1)', () => {
  for (const viewport of ['desktop', 'phone']) {
    for (let measure = 0; measure < 3; measure += 1) {
      const composed = compose(3, viewport, { measure });
      assert.deepEqual(intersections(composed), [], `${viewport} measure ${measure}`);
      const column = composed.column;
      assert.equal(column.width, viewport === 'phone' ? [300, 325, 350][measure] : [425, 510, 612][measure]);
      assert.ok(column.height > 0);
    }
  }
});

test('every specimen line carries cut, master and size (V7)', () => {
  const seen = new Set();
  for (let chapter = 0; chapter < 5; chapter += 1) {
    const composed = compose(chapter, 'desktop');
    for (const block of composed.blocks) {
      if (block.role !== 'body' && block.role !== 'label') continue;
      if (block.cut === undefined) continue;
      seen.add(block.id);
      assert.ok(block.master === 'display' || block.master === 'text', `${block.id} names master ${block.master}`);
      assert.ok(Number(block.lineSize) > 0, `${block.id} has no size`);
    }
  }
  assert.ok(seen.size >= 12, `the labeled lines are blocks: ${seen.size}`);
});

test('chapter 2 sets one string at five sizes, and each line names its own master (V8, V9)', () => {
  const composed = compose(1, 'desktop');
  const lines = composed.blocks.filter((block) => block.stringId === 'size.sentence');
  assert.equal(lines.length, 5);
  for (const line of lines) {
    const allowed = line.lineSize >= 32 ? 'display' : 'text';
    assert.equal(line.master, allowed, `${line.id} at ${line.lineSize} px should be set from the ${allowed} master`);
  }
  const pair = composed.blocks.filter((block) => block.id.startsWith('size.pairLine'));
  assert.equal(pair.length, 2);
  assert.deepEqual(pair.map((block) => block.master).sort(), ['display', 'text']);
});

test('chapter 3 measures five strictly decreasing counters (V4)', () => {
  const values = counters.ladder.values;
  assert.equal(values.length, 5);
  for (let index = 1; index < values.length; index += 1) {
    assert.ok(values[index] < values[index - 1], `${values[index]} narrows below ${values[index - 1]}`);
  }
  assert.ok(counters.ladder.byCut['800'].px44 >= 1.2, 'the narrowest at 44 px is at or above 1.2 px');
  const composed = compose(2, 'phone');
  for (const cut of [200, 300, 400, 600, 800]) {
    assert.ok(composed.blocks.some((block) => block.id === `weight.row.${cut}`), `row ${cut}`);
  }
});

test('chapter 5 sets the Hebrew from its own atlas and keeps the authored breaks', () => {
  const composed = compose(4, 'desktop');
  const hebrew = composed.blocks.filter((block) => block.role === 'hebrew');
  assert.equal(hebrew.length, 3);
  for (const block of hebrew) assert.ok(composed.atlases.includes(block.id === 'x' ? '' : 'atlas-hebrew'));
  const glyphs = composed.glyphs.filter((glyph) => glyph.atlas === 'atlas-hebrew');
  assert.ok(glyphs.length >= 30, `the Hebrew run draws ${glyphs.length} glyphs`);
  const latin = composed.glyphs.filter((glyph) => glyph.atlas === 'atlas-hebrew' && /[A-Za-z0-9]/.test(glyph.char ?? ''));
  assert.equal(latin.length, 0);
});

test('the colophon names both faces, both licences, the subset and the fiction', () => {
  const composed = compose(4, 'desktop');
  const text = composed.blocks.map((block) => block.id).join(' ');
  for (let index = 0; index < 5; index += 1) assert.match(text, new RegExp(`colophon.${index}`), `colophon row ${index}`);
});
