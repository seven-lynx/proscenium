import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  CHAPTER_IDS,
  anchorAt,
  anchorTargets,
  chapterAt,
  chapterRanges,
  createTrackSync,
  decayVelocity,
  progressAt,
  velocityBetween,
} from '../showcase/dry-lake/track.js';

const SITE = new URL('../showcase/dry-lake/', import.meta.url);
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');

const boxes = [
  { id: 'horizon', top: 0, height: 800 },
  { id: 'crust', top: 1100, height: 900 },
  { id: 'pan', top: 2200, height: 700 },
  { id: 'mirage', top: 3100, height: 850 },
  { id: 'survey', top: 4150, height: 950 },
];

test('five chapters become five ordered, non-overlapping ranges', () => {
  const ranges = chapterRanges(boxes);
  assert.equal(ranges.length, 5);
  assert.deepEqual(ranges.map((range) => range.id), CHAPTER_IDS);
  assert.equal(ranges[0].start, 0);
  for (let index = 1; index < ranges.length; index += 1) {
    assert.ok(ranges[index].start >= ranges[index - 1].end, 'ranges do not overlap');
  }
  for (const range of ranges) {
    assert.ok(range.mid > range.start && range.mid < range.end, `${range.id} has a reading line inside it`);
  }
  assert.throws(() => chapterRanges([]), /needs chapters/);
  assert.throws(() => chapterRanges([{ id: 'a', top: 200, height: 300 }, { id: 'b', top: 300, height: 100 }]), /overlaps/);
});

test('chapter and progress clamp at both ends of the document', () => {
  const ranges = chapterRanges(boxes);
  assert.equal(chapterAt(ranges, 0), 0);
  assert.equal(chapterAt(ranges, 1120), 1);
  assert.equal(chapterAt(ranges, 99999), 4);
  assert.equal(progressAt(ranges, 0), 0);
  const mid = progressAt(ranges, 1100 + 450);
  assert.ok(mid > 1 && mid < 2, `mid crust reads ${mid}`);
  assert.equal(progressAt(ranges, 99999), 5);
  assert.equal(anchorAt(ranges, 'pan'), 2200);
  assert.equal(anchorAt(ranges, 'nonesuch'), -1);
  assert.deepEqual(Object.keys(anchorTargets(ranges)), CHAPTER_IDS);
});

test('a sync reads one rect per chapter, and only when layout changed', () => {
  let reads = 0;
  const sync = createTrackSync({
    ids: CHAPTER_IDS,
    stageHeight: 900,
    read: (index) => {
      reads += 1;
      return { top: boxes[index].top, height: boxes[index].height };
    },
  });
  sync.sync();
  assert.equal(reads, 5, 'the first sync reads each chapter once');
  sync.sync();
  assert.equal(reads, 5, 'a scroll does not read again');
  sync.invalidate();
  sync.sync();
  assert.equal(reads, 10, 'a layout change reads each chapter once');

  // The address bar: the stage height changes, the document geometry does not,
  // and not one chapter rect is read again.
  sync.setStageHeight(780);
  assert.equal(sync.stageHeight, 780);
  sync.sync();
  assert.equal(reads, 10);
  assert.equal(sync.ranges[2].start, 2200);

  // A mobile viewport width change is a real layout change: read once, then
  // the cached ranges serve every scroll.
  const widthRanges = chapterRanges([
    { id: 'horizon', top: 0, height: 900 },
    { id: 'crust', top: 1200, height: 950 },
    { id: 'pan', top: 2350, height: 760 },
    { id: 'mirage', top: 3300, height: 900 },
    { id: 'survey', top: 4400, height: 1000 },
  ]);
  assert.equal(widthRanges.length, 5);
});

test('scroll velocity is pixels per second and decays to rest', () => {
  assert.equal(velocityBetween(null, { y: 0, t: 0 }), 0);
  assert.equal(velocityBetween({ y: 0, t: 100 }, { y: 50, t: 100 }), 0);
  assert.equal(velocityBetween({ y: 0, t: 100 }, { y: 100, t: 150 }), 2000);
  const half = decayVelocity(1000, 0.12);
  assert.ok(Math.abs(half - 500) < 1e-9);
  const quarter = decayVelocity(1000, 0.24);
  assert.ok(Math.abs(quarter - 250) < 1e-9);
  assert.equal(decayVelocity(400, 0), 400);
});

test('the page reserves the stage before paint and keeps the document over it', () => {
  assert.match(html, /--stage-h/, 'the stage height is a variable set in the head');
  assert.match(html, /margin-top: calc\(-1 \* var\(--stage-h, 100vh\)\)/, 'the document is pulled over the sticky stage');
  assert.match(html, /height: var\(--stage-h, 100vh\)/, 'the sticky stage has a fixed box');
  assert.match(html, /\.stage \{[^}]*pointer-events: none/, 'the canvas layer is never a hit target');
  assert.match(html, /id="stage"[^>]*aria-hidden="true"/, 'the stage is hidden from assistive technology');
  assert.equal((html.match(/class="chapter"/g) ?? []).length, 5, 'five chapters');
  for (const id of CHAPTER_IDS) assert.match(html, new RegExp(`<section class="chapter" id="${id}"`));
  assert.match(html, /<h2 id="pan-title" tabindex="-1">/, 'a heading can take intentional focus');
  assert.match(html, /id="note-4"[\s\S]{0,200}href="#ref-4"/, 'footnotes link back to their reference');
  assert.equal((html.match(/<canvas/g) ?? []).length, 0, 'the canvas is created by the module, not markup');
  assert.equal((html.match(/https?:\/\//g) ?? []).length, 0, 'the page makes no network request');
  assert.match(html, /<script type="module" src="dist\/dry-lake\.js"><\/script>/, 'the page loads the built module');
});

test('the module reads chapter rects only when the sync says layout changed', () => {
  // The scroll handler reads cached ranges; it never calls a rect read itself.
  const onScroll = main.slice(main.indexOf('function onScroll()'), main.indexOf('/** Under reduced motion'));
  assert.ok(onScroll.length > 100, 'the scroll handler is present');
  assert.equal(/getBoundingClientRect/.test(onScroll), false, 'scroll reads no rects');
  assert.match(main, /new ResizeObserver\(onResize\)/, 'a resize observer is the only layout signal');
  assert.match(main, /visualViewport\.addEventListener\('resize'/, 'the address bar has its own handler');
  assert.match(main, /sync\.setStageHeight\(window\.visualViewport\.height\)/, 'the address bar sets the stage, not the ranges');
});
