import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { RETRY_LIMIT, backdropLayers, failureStage, retryState, signatureCell } from '../showcase/interval/failure.js';
import { chooseTier, tierLadder, tierReport } from '../showcase/interval/tiers.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const MAIN = readFileSync(path.join(ROOT, 'showcase', 'interval', 'main.js'), 'utf8');
const CSS = readFileSync(path.join(ROOT, 'showcase', 'interval', 'styles.css'), 'utf8');
const SHADER = readFileSync(path.join(ROOT, 'showcase', 'interval', 'field.glsl.js'), 'utf8');

test('the retry budget is three presses, then the card keeps only the log link', () => {
  assert.equal(RETRY_LIMIT, 3);
  assert.deepEqual(retryState(0), { used: 0, remaining: 3, canRetry: true, showRetry: true, exhausted: false });
  assert.deepEqual(retryState(2), { used: 2, remaining: 1, canRetry: true, showRetry: true, exhausted: false });
  assert.deepEqual(retryState(3), { used: 3, remaining: 0, canRetry: false, showRetry: false, exhausted: true });
  assert.deepEqual(retryState(9), { used: 9, remaining: 0, canRetry: false, showRetry: false, exhausted: true });
});

test('an unreadable signature is printed unknown, never dropped', () => {
  assert.equal(signatureCell('Fade period 36.5 s'), 'Fade period 36.5 s');
  assert.equal(signatureCell(null), 'unknown');
  assert.equal(signatureCell('   '), 'unknown');
  const rows = [...MAIN.matchAll(/signatureCell\(/g)];
  assert.ok(rows.length >= 1, 'the log table runs through signatureCell');
});

test('the failure stages are ordered: no context is a backdrop, a lost context is a restore', () => {
  assert.equal(failureStage({ noContext: true, contextLost: true }), 'backdrop');
  assert.equal(failureStage({ contextLost: true }), 'restore');
  assert.equal(failureStage({ programFailed: true }), 'retry');
  assert.equal(failureStage({}), 'none');
  assert.deepEqual([backdropLayers('one'), backdropLayers('two'), backdropLayers('three'), backdropLayers('four'), backdropLayers('log')], [3, 3, 3, 4, 4]);
});

test('the failure card is real DOM with a heading, a retry and the log link, and focus lands on it', () => {
  assert.match(MAIN, /readings\.failure\.title/);
  assert.match(MAIN, /readings\.failure\.body/);
  assert.match(MAIN, /readings\.failure\.retry/);
  assert.match(MAIN, /readings\.failure\.log/);
  assert.match(MAIN, /handoff\(failureCard\.querySelector\('h2'\)\)/);
  assert.match(MAIN, /field\.onLost\(\(\) => showFailure\(\)\)/);
  assert.match(MAIN, /forceContextRestore/);
  assert.match(MAIN, /class: 'failure'/);
});

test('a missing figure leaves the ledger readable behind a designed backdrop, not an empty canvas', () => {
  assert.match(MAIN, /dataset\.field = 'backdrop'/);
  assert.match(MAIN, /backdrop\.hidden = false/);
  assert.match(CSS, /body\[data-field="backdrop"\]\[data-route="one"\] \.backdrop/);
  assert.match(CSS, /body\[data-field="backdrop"\]\[data-route="log"\] \.backdrop/);
  assert.equal((CSS.match(/rgba\(111, 211, 232/g) ?? []).length >= 2, true);
});

test('the tier ladder cuts grain first, then the waterfall rows, then the echoes', () => {
  assert.equal(chooseTier({ memory: 4, cores: 8 }), 'low');
  assert.equal(chooseTier({ memory: 2, cores: 2 }), 'low');
  assert.equal(chooseTier({ memory: 16, cores: 12 }), 'high');
  assert.deepEqual(tierLadder('low'), { tier: 'low', grainScale: 0.5, waterfallRows: 1800, hairlineEchoes: 2 });
  assert.deepEqual(tierReport('high'), { tier: 'high', grainScale: 1, rows: 3600, echoes: 4 });
  assert.match(SHADER, /float echoes = mix\(2\.0, 4\.0, uTier\)/);
  assert.match(SHADER, /float rows = mix\(1800\.0, 3600\.0, uTier\)/);
  assert.match(MAIN, /field\.setTier\(tier\)/);
});
