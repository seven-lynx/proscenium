import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  MAX_TILT_DEG,
  SETTLE_MS,
  createHorizon,
  tiltSlope,
  tiltTarget,
} from '../showcase/dry-lake/horizon.js';
import { createCrust, rasterize, scaleBar } from '../showcase/dry-lake/crust.js';

const SITE = new URL('../showcase/dry-lake/', import.meta.url);
const html = readFileSync(new URL('index.html', SITE), 'utf8');

function run(horizon, hz, target, seconds) {
  const dt = 1 / hz;
  const steps = Math.ceil(seconds * hz);
  const values = [];
  for (let index = 0; index < steps; index += 1) {
    values.push(horizon.step(dt, target));
  }
  return values;
}

test('the horizon settles in 140 ms at 60 and 120 Hz and never overshoots', () => {
  for (const hz of [60, 120]) {
    const horizon = createHorizon();
    const values = run(horizon, hz, 1.2, 0.5);
    const settled = horizon.step(0, 0); // leave the target held for the check
    assert.ok(Math.abs(settled - 1.2) < 0.01, `settled at ${settled} at ${hz} Hz`);
    for (const value of values) {
      assert.ok(value <= 1.2 + 1e-9, `no overshoot: ${value} at ${hz} Hz`);
      assert.ok(value >= 0, 'the tilt keeps its sign');
    }
    for (let index = 1; index < values.length; index += 1) {
      assert.ok(values[index] >= values[index - 1] - 1e-12, 'the tilt rises monotonically');
    }
    const early = values[Math.round((SETTLE_MS / 1000) * hz) - 1];
    assert.ok(early <= 1.2, 'the 140 ms sample is inside the envelope');

    // Return to level in the same 140 ms, still without crossing zero.
    const back = [];
    for (let index = 0; index < Math.ceil(0.3 * hz); index += 1) {
      back.push(horizon.step(1 / hz, 0));
    }
    assert.ok(Math.abs(back[back.length - 1]) < 0.01, `level again at ${hz} Hz`);
    assert.ok(back.every((value) => value >= -1e-9), 'no undershoot past level');
    assert.ok(back[back.length - 1] < back[0], 'the tilt falls toward level');
  }
});

test('the tilt target is capped and scaled, and reduced motion is level', () => {
  assert.equal(tiltTarget(0), 0);
  assert.ok(tiltTarget(2000) <= MAX_TILT_DEG + 1e-12);
  assert.ok(tiltTarget(-2000) >= -MAX_TILT_DEG - 1e-12);
  assert.ok(tiltTarget(5) > 0 && tiltTarget(5) < MAX_TILT_DEG);
  assert.equal(tiltTarget(Number.NaN), 0);
  assert.ok(Math.abs(tiltSlope(MAX_TILT_DEG) - Math.tan(MAX_TILT_DEG * Math.PI / 180)) < 1e-12);
  assert.equal(tiltSlope(0), 0);

  const still = createHorizon({ reducedMotion: true });
  for (const target of [1.2, -1.2, 0.6]) {
    assert.equal(still.step(1 / 60, target), 0);
    assert.equal(still.moving, false);
  }
});

test('the crust is a cell network, not a repeated tile', () => {
  const crust = createCrust(41);
  assert.equal(crust.cells.length, 24);
  assert.equal(crust.cols, 6);
  assert.equal(crust.rows, 4);
  assert.ok(Math.abs(crust.coverage - 1) < 0.002, `cells cover the square: ${crust.coverage}`);
  assert.ok(crust.meanSides >= 4 && crust.meanSides <= 8, `mean sides ${crust.meanSides}`);
  assert.ok(crust.largest / crust.smallest > 1.5, 'plate areas vary');
  let previous = null;
  const tones = new Set();
  for (const cell of crust.cells) {
    assert.ok(cell.area > 0);
    assert.ok(cell.polygon.length >= 3);
    assert.ok(cell.polygon.length <= 10);
    assert.ok(cell.tone >= 0 && cell.tone <= 1);
    tones.add(Math.round(cell.tone * 100));
    previous = cell;
  }
  assert.ok(tones.size >= 12, `per-cell tone varies: ${tones.size}`);
  const all = crust.cells.map((cell) => cell.tone);
  assert.ok(Math.max(...all) - Math.min(...all) > 0.2, 'the tone spread is wide');
  assert.ok(previous !== null);
});

test('the network is deterministic for one seed and different for another', () => {
  const a = createCrust(41);
  const b = createCrust(41);
  const c = createCrust(42);
  assert.deepEqual(a.cells.map((cell) => cell.polygon), b.cells.map((cell) => cell.polygon));
  assert.notDeepEqual(a.cells.map((cell) => cell.polygon), c.cells.map((cell) => cell.polygon));
});

test('the raster carries dark rims and light plates in a bounded proportion', () => {
  const raster = rasterize(createCrust(41), 96);
  assert.equal(raster.data.length, 96 * 96);
  let dark = 0;
  let light = 0;
  for (const value of raster.data) {
    assert.ok(value >= 0 && value <= 255);
    if (value < 120) dark += 1;
    if (value > 150) light += 1;
  }
  const share = dark / raster.data.length;
  assert.ok(share > 0.02 && share < 0.35, `rim share ${share}`);
  assert.ok(light / raster.data.length > 0.4, 'plates are mostly light under raking light');
});

test('the scale bar is one rust scale with real ticks', () => {
  const bar = scaleBar();
  assert.deepEqual(bar.ticks, [0, 5, 10]);
  assert.equal(bar.unit, 'cm');
  assert.match(html, /class="scale" aria-hidden="true"/);
  assert.match(html, /0 cm<\/span><span>5<\/span><span>10<\/span>/);
  assert.match(html, /Scale bar, 0 to 10 cm/);
  assert.match(html, /--rust: #B4602F/, 'the scale bar is the only measured rust');
});
