import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  LADDER,
  LEVERS,
  chooseTier,
  degrade,
  ladderFrom,
  planFor,
  startTier,
  usesCanvas,
} from '../showcase/counterform/tiers.js';
import {
  applyTwin,
  compareShellTwin,
  normalizeText,
  rebuilt,
  shellInner,
  twinFromShell,
  twinInner,
  twinSections,
} from '../showcase/counterform/twin.mjs';

const SITE = new URL('../showcase/counterform/', import.meta.url);
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');
const parity = readFileSync(new URL('../docs/site-parity.md', import.meta.url), 'utf8');

test('the twin is emitted from the shell and every character matches', () => {
  const comparison = compareShellTwin(html);
  assert.equal(comparison.equal, true, `difference at ${JSON.stringify(comparison.firstDifference)}`);
  assert.ok(comparison.shellLength > 900);
  assert.equal(comparison.firstDifference, null);
  assert.equal(comparison.shell, comparison.twin);
  assert.equal(twinSections(html), 5, 'the twin carries all five chapters');
  assert.equal(applyTwin(html), html, 'the shipped twin is what the build would emit now');
  assert.equal(rebuilt(html), html);
  assert.equal(twinFromShell(shellInner(html)), twinInner(html));
  assert.equal(normalizeText('<p>a &amp; b &#1513;&#1500;&#1493;&#1501;</p>'), 'a & b \u05e9\u05dc\u05d5\u05dd');
});

test('a one character drift is caught and named', () => {
  const inner = twinInner(html);
  const drifted = inner.replace('A letter is mostly hole.', 'A letter is mostly hole!');
  assert.notEqual(drifted, inner);
  const page = html.replace(inner, drifted);
  const comparison = compareShellTwin(page);
  assert.equal(comparison.equal, false);
  assert.ok(comparison.firstDifference);
  assert.ok(comparison.firstDifference.index > 0);
  assert.equal(comparison.firstDifference.shell[0], '.');
  assert.equal(comparison.firstDifference.twin[0], '!');
});

test('the twin is the page with JS off and the canvas is not created under reduced motion', () => {
  assert.match(html, /\.twin \{/, 'the twin is a visible reading page by default');
  assert.match(html, /html\.gl \.twin \{ display: none; \}/);
  assert.doesNotMatch(html, /http-equiv="refresh"/i, 'no redirect');
  assert.doesNotMatch(html, /meta[^>]+refresh/i);
  const head = html.slice(0, html.indexOf('<body'));
  assert.match(head, /if \(reduced\) \{\s*root\.classList\.add\('twin-mode'\);\s*return;/);
  assert.match(head, /classList\.add\(gl \? 'gl' : 'twin-mode'\)/);
  assert.match(main, /canvasCreated: false/);
  assert.equal(/if \(reducedMotion\)/.test(main), true);
  const fonts = readFileSync(new URL('../showcase/counterform/fonts.js', import.meta.url), 'utf8');
  assert.equal(/new Image\(\)/.test(fonts) && /getContext\('webgl2'/.test(main), true);
});

test('the ladder is the one the parity page rules: tier by tier, never eject', () => {
  assert.deepEqual([...LADDER], ['high', 'medium', 'low', 'twin']);
  assert.deepEqual([...LEVERS], ['dprCap', 'glyphBudget', 'postStages', 'ambient']);
  assert.equal(degrade('high'), 'medium');
  assert.equal(degrade('medium'), 'low');
  assert.equal(degrade('low'), 'twin');
  assert.equal(degrade('twin'), 'twin');
  assert.deepEqual(ladderFrom('medium'), ['medium', 'low', 'twin']);
  assert.deepEqual(ladderFrom('twin'), ['twin']);
  assert.equal(usesCanvas('high'), true);
  assert.equal(usesCanvas('low'), true);
  assert.equal(usesCanvas('twin'), false);
  assert.ok(planFor('high').dprCap > planFor('medium').dprCap);
  assert.ok(planFor('medium').dprCap > planFor('low').dprCap);
  assert.equal(planFor('low').ambient, false, 'ambient motion goes at the low rung');
  assert.equal(planFor('low').postStages, 0);
  assert.match(parity, /downgrade tier by tier/);
  assert.match(parity, /never redirect/);
  assert.match(parity, /static twin at the same URL/);
});

test('a software renderer or a small context starts at the twin, never a fake tier', () => {
  assert.equal(chooseTier({ maxTextureSize: 8192, renderer: 'ANGLE (NVIDIA RTX 3060 Ti)' }), 'high');
  assert.equal(chooseTier({ maxTextureSize: 3000 }), 'medium');
  assert.equal(chooseTier({ maxTextureSize: 1500 }), 'low');
  assert.equal(chooseTier({ maxTextureSize: 0 }), 'twin');
  assert.equal(chooseTier({ maxTextureSize: 8192, renderer: 'Google SwiftShader' }), 'twin');
  assert.equal(chooseTier({ maxTextureSize: 8192, software: true }), 'twin');
  const start = startTier({ maxTextureSize: 3000 });
  assert.equal(start.tier, 'medium');
  assert.deepEqual(start.ladder, ['medium', 'low', 'twin']);
  assert.throws(() => planFor('ultra'), RangeError);
  assert.throws(() => degrade('ultra'), RangeError);
  assert.match(main, /chooseTier|startTier/);
  assert.match(main, /MAX_TEXTURE_SIZE/);
  assert.match(main, /dprCap/);
});
