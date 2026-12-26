import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { FRAGMENT, VERTEX } from '../showcase/interval/field.glsl.js';
import {
  MOMENT,
  figureFor,
  grainScale,
  hairlinesAt,
  leanPixels,
  momentOpen,
  momentTest,
  tuneLength,
  writingAt,
} from '../showcase/interval/moment.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const FIELD = readFileSync(path.join(ROOT, 'showcase', 'interval', 'field.js'), 'utf8');
const MAIN = readFileSync(path.join(ROOT, 'showcase', 'interval', 'main.js'), 'utf8');

test('the moment is 1600 ms, the figure is written in 1120, and the plates return after it', () => {
  assert.equal(MOMENT.hold, 1600);
  assert.equal(MOMENT.write, 1120);
  assert.equal(MOMENT.leave + MOMENT.seam, 360);
  assert.equal(tuneLength({ firstArrival: true }), 2356);
  assert.equal(tuneLength({ firstArrival: false }), 756);
  assert.equal(tuneLength({ reduced: true }), 120);
  assert.equal(momentOpen(359), false);
  assert.equal(momentOpen(360), true);
  assert.equal(momentOpen(1959), true);
  assert.equal(momentOpen(1960), false);
});

test('the writing is monotonic, sixty lines land at the write end, and nothing overshoots', () => {
  let previous = -1;
  for (let ms = 0; ms <= 2400; ms += 20) {
    const value = writingAt(ms);
    assert.ok(value >= previous, `writing went backwards at ${ms}`);
    assert.ok(value >= 0 && value <= 1);
    previous = value;
  }
  assert.equal(writingAt(360), 0);
  assert.equal(hairlinesAt(360), 0);
  assert.equal(hairlinesAt(1920), 60);
  assert.equal(hairlinesAt(4000), 60);
  const test = momentTest({ framesOver33: [12, 31, 8], settledAt: 1600 });
  assert.equal(test.worstFrame, 31);
  assert.equal(test.settledWithin120, true);
  assert.equal(momentTest({ settledAt: 1750 }).settledWithin120, false);
});

test('the four figures map to four modes, the log to the composite, and the tier cuts grain first', () => {
  assert.deepEqual([figureFor('one'), figureFor('two'), figureFor('three'), figureFor('four'), figureFor('log')], [0, 1, 2, 3, 4]);
  assert.equal(grainScale('low'), 0.5);
  assert.equal(grainScale('high'), 1);
  assert.ok(Math.abs(leanPixels(616) - 110.9) < 0.5);
  assert.ok(Math.abs(leanPixels(350) - 63.0) < 0.5);
});

test('the shader draws four distinct figures and no image, texture or glyph', () => {
  assert.match(VERTEX, /#version 300 es/);
  assert.match(FRAGMENT, /vec3 stationOne/);
  assert.match(FRAGMENT, /vec3 stationTwo/);
  assert.match(FRAGMENT, /vec3 stationThree/);
  assert.match(FRAGMENT, /vec3 stationFour/);
  assert.match(FRAGMENT, /vec3 logField/);
  assert.match(FRAGMENT, /for \(int i = -1; i <= 1; i\+\+\)/);
  assert.match(FRAGMENT, /float reveal = uProgress \* 60\.0/);
  assert.match(FRAGMENT, /float rows = mix\(1800\.0, 3600\.0, uTier\)/);
  assert.match(FRAGMENT, /float lineX = 1\.0 \/ 3\.0/);
  assert.match(FRAGMENT, /uniform float uProgress/);
  assert.equal(/sampler2D|texture\(/.test(FRAGMENT), false);
});

test('the echo decay is clamped before exp, so the figure\'s ground never goes black', () => {
  // exp(-dx * 95.0) overflows float32 once dx is past -0.94, and 0 * Inf is NaN, which the GPU
  // writes as black. Station one's echo loop did exactly that over the left 35 px of the canvas,
  // which is the dark band that read as a gap between the plate and the figure.
  assert.match(FRAGMENT, /float dx = max\(0\.0, p\.x - x\);/, 'the decay distance is clamped at zero');
  assert.match(FRAGMENT, /col \+= AMBER \* exp\(-dx \* 95\.0\) \* above \* 0\.42;/);
  assert.equal(/step\(0\.0, dx\) \* exp\(-dx \* 95\.0\)/.test(FRAGMENT), false, 'no zero times an overflow');
});

test('the field draws on events only: no animation loop, no interval, no idle work', () => {
  assert.equal(/requestAnimationFrame/.test(FIELD), false);
  assert.equal(/setInterval|setTimeout/.test(FIELD), false);
  assert.match(FIELD, /addEventListener\('webglcontextlost'/);
  assert.match(FIELD, /WEBGL_debug_renderer_info/);
  assert.match(MAIN, /momentOpen\(t\)/);
  assert.match(MAIN, /field\.draw\(\{ stationId: target, progress: 1 \}\)/);
});

test('under reduced motion there is no moment and the still is the only frame', () => {
  assert.match(MAIN, /reducedQuery\.matches/);
  const reducedBranch = MAIN.slice(MAIN.indexOf('if (reducedQuery.matches)'), MAIN.indexOf('if (reducedQuery.matches)') + 200);
  assert.match(reducedBranch, /render\(target/);
  assert.match(reducedBranch, /settle\(target\)/);
  assert.equal(/classList\.add\('moment'\)/.test(reducedBranch), false);
});
