import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  HORIZON_Y,
  READINGS,
  liftFor,
  markerFor,
  markerLabel,
  readingsText,
  rowAttributes,
  tableText,
} from '../showcase/dry-lake/readings.js';
import {
  DISCLOSURE_MS,
  createMirrorClock,
  openFraction,
  parity,
} from '../showcase/dry-lake/disclosure.js';

const SITE = new URL('../showcase/dry-lake/', import.meta.url);
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');

test('the table is the seven readings, in text, with the canvas out of it', () => {
  assert.equal(READINGS.length, 7);
  const ids = new Set(READINGS.map((row) => row.id));
  assert.equal(ids.size, 7);
  const text = readingsText();
  for (const row of READINGS) {
    assert.ok(text.includes(row.label));
    assert.ok(text.includes(`${row.value} | ${row.unit}`));
    assert.ok(text.includes(row.note));
    assert.ok(Number.isFinite(Number(row.value)));
  }
  assert.ok(text.startsWith('Reading | Value | Unit | Note'));
  assert.equal(tableText(READINGS), text);
});

test('seven markers spread along the horizon and only the focused one lifts', () => {
  const markers = READINGS.map((row, index) => markerFor(index));
  assert.equal(markers.length, 7);
  assert.equal(markers[0].x >= 0.5, true);
  assert.equal(markers[6].x <= 0.95, true);
  for (let index = 1; index < markers.length; index += 1) {
    assert.ok(markers[index].x > markers[index - 1].x, 'markers do not stack');
  }
  for (const marker of markers) {
    assert.equal(marker.y, HORIZON_Y);
    assert.equal(marker.lift, 0);
    assert.ok(marker.label.includes(marker.id === 'water' ? '0 mm' : ''));
  }
  assert.equal(markerLabel(READINGS[1]), 'Crust thickness: 3.6 cm');
  for (let index = 0; index < READINGS.length; index += 1) {
    assert.equal(liftFor(2, index), index === 2 ? 1 : 0);
  }
  const attributes = rowAttributes(READINGS[0]);
  assert.equal(attributes.tabindex, '0');
  assert.equal(attributes['data-reading'], 'elevation');
  assert.equal(attributes['data-value'], '1184.2');
  assert.equal(attributes['data-unit'], 'm');
});

test('the details clock opens in 180 ms and aria-expanded never disagrees', () => {
  assert.equal(DISCLOSURE_MS, 180);
  assert.equal(openFraction(0), 0);
  assert.equal(openFraction(90), 0.875);
  assert.equal(openFraction(180), 1);
  assert.equal(openFraction(999), 1);

  const clock = createMirrorClock();
  const closed = clock.sync(false);
  assert.equal(closed.height, 0);
  assert.equal(closed.ariaExpanded, false);

  const opened = clock.sync(true);
  assert.equal(opened.open, true);
  assert.equal(opened.ariaExpanded, true);
  assert.equal(opened.height, 0, 'the height starts from the closed frame');
  let previous = 0;
  for (let step = 0; step < 11; step += 1) {
    const frame = clock.frame(16.666);
    assert.equal(frame.ariaExpanded, true);
    assert.ok(frame.height >= previous, 'the mirror opens monotonically');
    previous = frame.height;
    assert.equal(parity(clock, true).pass, true, 'parity holds on every frame');
  }
  assert.equal(clock.height, 1);

  const closing = clock.sync(false);
  assert.equal(closing.open, false);
  assert.equal(closing.ariaExpanded, false);
  previous = 1;
  for (let step = 0; step < 12; step += 1) {
    const frame = clock.frame(16.666);
    assert.equal(parity(clock, false).pass, true);
    assert.ok(frame.height <= previous, 'the mirror closes monotonically');
    previous = frame.height;
  }
  assert.equal(clock.height, 0);
});

test('an interrupted disclosure keeps its state and reduced motion is instant', () => {
  const clock = createMirrorClock();
  clock.sync(false);
  clock.sync(true);
  clock.frame(60);
  assert.ok(clock.height > 0.5 && clock.height < 1);
  clock.sync(false);
  assert.equal(parity(clock, false).pass, true);
  assert.ok(clock.frame(16).height < 0.6, 'a reversal starts from where the panel is');
  for (let step = 0; step < 12; step += 1) clock.frame(16.666);
  assert.equal(clock.height, 0);

  const still = createMirrorClock({ reducedMotion: true });
  still.sync(false);
  assert.equal(still.sync(true).height, 1);
  assert.equal(still.moving, false);
  assert.equal(still.sync(false).height, 0);
  assert.equal(still.moving, false);
});

test('the page carries the real table, four details and a decorative marker layer', () => {
  assert.match(html, /<table>[\s\S]*<caption>Table 1\./);
  assert.match(html, /<th scope="col">Reading<\/th>/);
  assert.match(html, /<th scope="row">Surface elevation<\/th>/);
  assert.equal((html.match(/<tr tabindex="0" data-reading=/g) ?? []).length, 7, 'seven focusable rows');
  assert.equal((html.match(/<details>/g) ?? []).length, 4, 'four details disclosures');
  assert.equal((html.match(/<summary>/g) ?? []).length, 4);
  assert.match(html, /id="markers"[^>]*aria-hidden="true"/);
  assert.equal((html.match(/data-marker="/g) ?? []).length, 7);
  assert.match(html, /Focus a row to lift its marker/);
  assert.match(main, /focusin/, 'the table owns focus');
  assert.match(main, /createMirrorClock/);
  assert.match(main, /data-mirror-open/);
});
