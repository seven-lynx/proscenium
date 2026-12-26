import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  DISTORTION_PASSES,
  PAN_HORIZON,
  SHIMMER_BOUND,
  SHIMMER_MAX,
  groundBands,
  panLayout,
  passCount,
  shimmerOffset,
  shimmerStrength,
} from '../showcase/dry-lake/pan.js';
import {
  MIRAGE_DEPTH,
  MIRAGE_HORIZON,
  bandWeight,
  mirageBand,
  mirrorCoord,
  waterMix,
} from '../showcase/dry-lake/mirage.js';

const SITE = new URL('../showcase/dry-lake/', import.meta.url);
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');

test('the shimmer is one bounded pass and is dead at rest', () => {
  assert.equal(passCount(), 1);
  assert.equal(DISTORTION_PASSES, 1);
  assert.equal((main.match(/gl\.linkProgram/g) ?? []).length, 1, 'one program carries every scene');
  assert.equal(shimmerStrength(0), 0);
  assert.equal(shimmerStrength(Number.NaN), 0);
  const slow = shimmerStrength(300);
  const fast = shimmerStrength(2400);
  const beyond = shimmerStrength(20000);
  assert.ok(slow > 0 && slow < fast);
  assert.equal(fast, SHIMMER_MAX);
  assert.ok(beyond <= SHIMMER_MAX);
  for (const velocity of [0, 10, 200, 900, 2400, 9000]) {
    const strength = shimmerStrength(velocity);
    for (let step = 0; step <= 40; step += 1) {
      const offset = shimmerOffset(step / 40, PAN_HORIZON - 0.1 + step / 400, strength, 3.3);
      assert.ok(Math.abs(offset) <= SHIMMER_BOUND, `offset ${offset} stays bounded`);
    }
  }
});

test('the ground field has perspective bands below a low horizon', () => {
  assert.equal(PAN_HORIZON, 0.62);
  const bands = groundBands(7);
  assert.equal(bands.length, 7);
  assert.equal(bands[0].y > PAN_HORIZON, true);
  for (let index = 1; index < bands.length; index += 1) {
    assert.ok(bands[index].y > bands[index - 1].y, 'bands get lower down the field');
    assert.ok(bands[index].alpha > bands[index - 1].alpha, 'bands get darker with distance');
    assert.ok(bands[index].alpha <= 0.14);
  }
  const layout = panLayout();
  assert.equal(layout.passes, 1);
  assert.equal(layout.horizon, PAN_HORIZON);
});

test('the mirage band inverts without a seam and stays inside the viewport', () => {
  assert.equal(MIRAGE_HORIZON, 0.52);
  const band = mirageBand();
  assert.ok(Math.abs(band.top - (0.52 - MIRAGE_DEPTH)) < 1e-9);
  assert.equal(band.seam, 0.52);
  assert.ok(band.top >= 0 && band.seam <= 1);

  assert.equal(mirrorCoord(0.52), 0.52);
  assert.ok(Math.abs(mirrorCoord(0.62) - 0.42) < 1e-9);
  assert.equal(mirrorCoord(-2), 1, 'clamped at the top of the viewport');
  assert.equal(mirrorCoord(9), 0, 'clamped at the bottom');

  assert.equal(bandWeight(band.top - 0.001), 0);
  assert.equal(bandWeight(band.top), 0);
  assert.equal(bandWeight(band.top + 0.03), 1);
  assert.equal(bandWeight(band.seam), 1, 'the copy meets the real ground');
  assert.equal(bandWeight(band.seam + 0.001), 0, 'nothing below the horizon');
  assert.equal(bandWeight(0.9), 0);
  let previous = -1;
  for (let step = 0; step <= 30; step += 1) {
    const y = band.top + (band.seam - band.top) * (step / 30);
    const weight = bandWeight(y);
    assert.ok(weight >= previous, 'the band weight eases in from the top');
    previous = weight;
  }
});

test('the water grey appears only in the mirage chapter', () => {
  const mixes = [0, 1, 2, 3, 4].map((index) => waterMix(index));
  assert.deepEqual(mixes, [0, 0, 0, 1, 0]);
  assert.equal(waterMix(3.9), 1, 'the whole mirage chapter carries it');
  assert.equal(waterMix(2.99), 0);
  assert.match(html, /--water: #C8D6D8/, 'the grey is a token');
  assert.match(html, /water grey/);
});

test('the page narrows the column for the pan and keeps the canvas decorative', () => {
  assert.match(html, /<div class="narrow">/, 'the pan column is one narrow measure');
  assert.match(html, /id="mirage"[\s\S]{0,1400}Inversion held 11:10 to 11:14/);
  assert.match(main, /u_shimmer/, 'the shimmer is a uniform, not a second program');
  assert.match(main, /u_phase/, 'the shimmer follows the scroll, not a clock');
});


