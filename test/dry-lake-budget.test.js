import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  CEILING_BYTES,
  ROUTES,
  TARGETS,
  budgetReport,
  budgetRows,
  hitchRow,
} from '../showcase/dry-lake/budget.mjs';
import {
  TOKENS,
  backdropCss,
  backdropFor,
  contrastPairs,
  pairText,
  tokenLine,
} from '../showcase/dry-lake/backdrop.js';

const SITE = new URL('../showcase/dry-lake/', import.meta.url);
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');

function record(overrides = {}) {
  return {
    site: 'dry-lake',
    environment: {
      kind: 'pinned-gpu',
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti, D3D11)',
      viewport: '1440x900 @ DPR 1.75',
    },
    rows: {
      'first-frame': { value: 1200, unit: 'ms' },
      'idle-p95': { value: 0.02, drawP95: 0.03 },
      bundle: { bytes: 15000 },
      cls: { value: 0 },
      inp: { value: 40, unit: 'ms' },
      'long-frames': { over33: 0, over50: 0 },
      ...(overrides.rows ?? {}),
    },
    samples: {
      lowTier: { dpr: 1, idleP95: 0.02, drawP95: 0.02 },
      hitch: { renderer: 'ANGLE (NVIDIA)', compileMs: 12, firstFrameMs: 1200, attributed: 'compile' },
      ...(overrides.samples ?? {}),
    },
  };
}

test('the budget is asserted per route with a low-tier row', () => {
  const rows = budgetRows(record());
  assert.equal(ROUTES.length, 1);
  assert.equal(rows.length, 2, 'one route at the high tier and one sampled low');
  assert.equal(rows[0].route, ROUTES[0]);
  assert.equal(rows[0].tier, 'high');
  assert.equal(rows[0].dpr, 1.75);
  assert.equal(rows[0].ok, true);
  assert.equal(rows[1].tier, 'low');
  assert.equal(rows[1].dpr, 1);
  assert.equal(rows[1].sampled, true);
  assert.equal(rows[1].idleP95Ms, 0.02);
  const report = budgetReport(record());
  assert.equal(report.ok, true);
  assert.ok(report.lines.some((line) => line.includes(ROUTES[0])));
  assert.ok(report.lines.some((line) => line.includes('tier low')));
  assert.ok(report.lines.some((line) => line.includes('attributed compile')));
});

test('the budget fails on the value that crossed its ceiling, not on prose', () => {
  assert.equal(budgetRows(record({ rows: { bundle: { bytes: CEILING_BYTES + 1 } } }))[0].ok, false);
  assert.equal(budgetRows(record({ rows: { 'idle-p95': { value: 4.5 } } }))[0].ok, false);
  assert.equal(budgetRows(record({ rows: { 'first-frame': { value: 1601 } } }))[0].ok, false);
  assert.equal(budgetRows(record({ rows: { cls: { value: 0.11 } } }))[0].ok, false);
  assert.equal(budgetRows(record({ rows: { inp: { value: 201 } } }))[0].ok, false);
  assert.equal(budgetRows(record({ rows: { 'long-frames': { over33: 1, over50: 0 } } }))[0].ok, false);
  const noHitch = budgetReport(record({ samples: { hitch: undefined } }));
  assert.equal(noHitch.ok, false);
  assert.equal(hitchRow(record()).attributed, 'compile');
  assert.equal(budgetRows({}).length, 0);
  assert.equal(TARGETS.bundleBytes, CEILING_BYTES);
});

test('the no-WebGL2 backdrop is five designed compositions from tokens', () => {
  const seen = new Set();
  for (let index = 0; index < 5; index += 1) {
    const backdrop = backdropFor(index);
    assert.ok(backdrop.layers.length >= 3, `chapter ${index} has ${backdrop.layers.length} layers`);
    assert.equal(backdrop.backgroundImage.includes('url('), false, 'no image is fetched');
    assert.equal(backdrop.backgroundImage, backdropCss(index));
    assert.ok(backdrop.backgroundImage.includes(TOKENS.chalk));
    assert.equal(backdrop.water, index === 3, 'water grey is chapter four only');
    assert.equal(backdrop.horizon, index === 2 ? 62 : 52);
    seen.add(backdrop.backgroundImage);
  }
  assert.equal(seen.size, 5, 'every chapter has its own composition');
  assert.match(html, /<div class="backdrop" id="backdrop"><\/div>/);
  assert.match(html, /html\.no-gl \.backdrop \{ display: block; \}/);
  assert.match(main, /backdropFor\(/, 'the fallback draws the designed surface');
});

test('every text pair clears its ratio on the page tokens', () => {
  const pairs = contrastPairs();
  const ink = pairs.find((pair) => pair.name === 'ink on chalk');
  assert.ok(ink.ratio >= 15);
  for (const pair of pairs) {
    assert.equal(pair.ok, true, pairText(pair));
  }
  assert.equal(TOKENS.chalk, '#F7F5EF');
  assert.equal(TOKENS.water, '#C8D6D8');
  assert.ok(tokenLine().includes('rust #B4602F'));
  assert.match(html, /--chalk: #F7F5EF/);
});

test('forced colors swaps to system colors and drops the canvas', () => {
  assert.match(html, /@media \(forced-colors: active\)/);
  assert.match(html, /forced-colors: active[\s\S]{0,400}background: Canvas/);
  assert.match(html, /forced-colors: active[\s\S]{0,900}\.sheet/);
  assert.match(html, /CanvasText/);
});
