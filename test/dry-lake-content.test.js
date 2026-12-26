import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkContent, PAGE_PATH, visibleText } from '../showcase/dry-lake/tools/check-content.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TOOL = path.join(ROOT, 'showcase', 'dry-lake', 'tools', 'check-content.mjs');

test('the Dry Lake content gate is green on the shipped page and prints ASCII', () => {
  const result = spawnSync(process.execPath, [TOOL], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /C1 hits 0/);
  assert.equal(result.stdout.replace(/[^\x00-\x7f]/g, ''), result.stdout);
});

test('the gate is red on the demo-describing strings the built page carried', () => {
  const old = checkContent('<p>The network is generated, not photographed. The table reads the same with the canvas off.</p>');
  assert.equal(old.hits.length, 2, JSON.stringify(old.hits));
  assert.ok(old.hits.some((hit) => hit.word === 'generated'));
  assert.ok(old.hits.some((hit) => hit.word === 'canvas'));
  const narrow = checkContent('<p>The column narrows here so the field can be read.</p>');
  assert.equal(narrow.hits.length, 0, 'layout words are not machinery words; the sentence is still removed by hand');
});

test('the Access panel and the colophon may name the canvas, as research 19 allows', () => {
  const allowed = checkContent('<details><summary>Access</summary><p>The canvas is decorative and reduced motion draws one frame.</p></details><footer><p>The canvas is decorative.</p></footer><p>The lakebed is flat.</p>');
  assert.equal(allowed.hits.length, 0, JSON.stringify(allowed.hits));
});

test('the shipped prose names the subject and never the machinery', () => {
  const html = readFileSync(PAGE_PATH, 'utf8');
  const text = visibleText(html);
  assert.match(text, /Dry Lake/);
  assert.doesNotMatch(text, /\bcanvas\b/i);
  assert.doesNotMatch(text, /witness/i, 'the standfirst no longer calls the field a witness');
  assert.doesNotMatch(text, /generated/i);
  assert.match(text, /The notes are the record\./);
});
