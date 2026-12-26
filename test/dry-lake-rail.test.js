import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  RAIL_TITLES,
  createRailModel,
  focusIntent,
  railState,
  railText,
} from '../showcase/dry-lake/rail.js';
import {
  CHAPTER_COUNT,
  CONTROL_EASE_MS,
  SETTLE_MS,
  motionPolicy,
  pauseState,
  posterFor,
} from '../showcase/dry-lake/motion.js';

const SITE = new URL('../showcase/dry-lake/', import.meta.url);
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');

test('the rail names the chapter and a percent that only rises', () => {
  assert.equal(RAIL_TITLES.length, 5);
  assert.deepEqual(railState(0), {
    index: 0,
    percent: 0,
    title: 'Horizon',
    label: 'Chapter 1 of 5: Horizon',
  });
  assert.equal(railState(2.5).index, 2);
  assert.equal(railState(2.5).percent, 50);
  assert.equal(railState(5).percent, 100);
  assert.equal(railState(99).percent, 100);
  assert.equal(railState(-4).percent, 0);
  assert.equal(railState(Number.NaN).percent, 0);
  let previous = -1;
  for (let step = 0; step <= 1000; step += 1) {
    const state = railState((step / 1000) * 5);
    assert.ok(state.percent >= previous, 'percent is monotonic');
    previous = state.percent;
  }
  assert.ok(railText(railState(3)).includes('60%'));
});

test('the rail writes once per percent and once per chapter', () => {
  const values = [];
  const currents = [];
  const model = createRailModel({
    setValue: (text) => values.push(text),
    setCurrent: (index) => currents.push(index),
  });
  model.update(0);
  assert.equal(values.length, 1);
  assert.equal(currents.length, 1);
  for (let step = 1; step <= 400; step += 1) model.update(0.001);
  assert.equal(values.length, 1, 'a scroll inside one percent writes nothing');
  assert.equal(currents.length, 1);
  model.update(0.5);
  assert.equal(values.length, 2);
  assert.equal(currents.length, 1);
  model.update(1.2);
  assert.equal(values.length, 3);
  assert.equal(currents.length, 2);
  assert.equal(currents[1], 1);
  assert.ok(model.writes >= 4);
});

test('focus moves for a link, never for a scroll or a cold hash', () => {
  assert.equal(focusIntent('link'), 'heading');
  assert.equal(focusIntent('scroll'), null);
  assert.equal(focusIntent('hash'), null);
  assert.equal(focusIntent(''), null);
  assert.match(main, /focusIntent/, 'the page asks the same question');
  assert.ok(main.includes("closest('a[href^=\"#\"]')"), 'only in-page chapter links are intercepted');
  assert.match(main, /heading\.focus\(\{ preventScroll: true \}\)/);
});

test('reduced motion is five posters, zero idle rAF and no travel', () => {
  const still = motionPolicy({ reducedMotion: true });
  assert.equal(still.idleRaf, 0);
  assert.equal(still.scrollLinked, false);
  assert.equal(still.posters, CHAPTER_COUNT);
  assert.equal(still.travel, false);
  assert.equal(still.settleMs, 0);
  const moving = motionPolicy();
  assert.equal(moving.scrollLinked, true);
  assert.equal(moving.settleMs, SETTLE_MS);
  assert.equal(moving.controlEaseMs, CONTROL_EASE_MS);
  const paused = motionPolicy({ paused: true });
  assert.equal(paused.scrollLinked, false);
  assert.equal(paused.paused, true);
  for (let index = 0; index < CHAPTER_COUNT; index += 1) {
    const poster = posterFor(index);
    assert.equal(poster.tilt, 0);
    assert.equal(poster.shimmer, 0);
    assert.equal(poster.phase, 0);
    assert.equal(poster.scene, index);
    assert.equal(poster.dim, index === 4 ? 1 : 0);
  }
});

test('the pause control reports its own state', () => {
  assert.deepEqual(pauseState(false), { pressed: false, label: 'Pause drawing', ariaPressed: 'false' });
  assert.deepEqual(pauseState(true), { pressed: true, label: 'Resume drawing', ariaPressed: 'true' });
  assert.match(html, /<button type="button" id="pause" aria-pressed="false">Pause drawing<\/button>/);
});

test('the rail is DOM with aria-current, not a canvas bar', () => {
  assert.match(html, /<nav class="rail" aria-label="Chapter progress">/);
  assert.equal((html.match(/class="rail-link"/g) ?? []).length, 5);
  assert.equal((html.match(/aria-current="false"/g) ?? []).length, 5);
  assert.match(html, /id="rail-percent">0%/);
  assert.match(html, /id="rail-chapter">Chapter 1 of 5: Horizon/);
  assert.match(main, /aria-current/);
  assert.match(main, /createRailModel/);
  assert.equal((main.match(/requestAnimationFrame\(frame\)/g) ?? []).length, 2, 'one self-scheduling rAF chain');
});
