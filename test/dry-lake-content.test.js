import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  PAGE_PATH,
  RECORD_PATH,
  checkContent,
  checkPage,
  fillerHits,
  numeralHits,
  recordNumerals,
  sharedRuns,
  visibleText,
} from '../showcase/dry-lake/tools/check-content.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TOOL = path.join(ROOT, 'showcase', 'dry-lake', 'tools', 'check-content.mjs');
const html = readFileSync(PAGE_PATH, 'utf8');
const record = JSON.parse(readFileSync(RECORD_PATH, 'utf8'));

test('the Dry Lake content gate is green on the shipped page and prints ASCII', () => {
  const result = spawnSync(process.execPath, [TOOL], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /C1 machinery hits 0/);
  assert.match(result.stdout, /C2 numeral hits 0/);
  assert.match(result.stdout, /C3 shared six-word runs 0/);
  assert.match(result.stdout, /C4 filler hits 0/);
  assert.equal(result.stdout.replace(/[^\x00-\x7f]/g, ''), result.stdout);
});

test('every numeral on the page is a value in the record, compared as printed', () => {
  const result = numeralHits(html, record);
  assert.equal(result.hits.length, 0, result.hits.join(', '));
  assert.ok(result.allowed > 40, `${result.allowed} allowed numeral(s)`);
  // Grouping is not interchangeable: the record prints 1,800 and 2,400 in the copy.
  assert.equal(numeralHits('<p>Estimate 1,800.</p>', record).hits.length, 0);
  assert.deepEqual(numeralHits('<p>Estimate 1800.</p>', record).hits, ['1800']);
});

test('every table row the record carries is on the page it renders', () => {
  for (const [key, rows] of Object.entries({
    provenance: record.provenance,
    condition: record.condition,
    measurements: record.measurements,
    sale: record.sale,
  })) {
    assert.ok(rows.length >= 3, `${key} has rows`);
    for (const row of rows) {
      for (const value of Object.values(row)) {
        if (String(value).trim() === '-' || String(value).trim() === '') continue;
        assert.ok(html.includes(String(value)), `${key} row value is on the page: ${value}`);
      }
    }
  }
});

test('C3 names a six-word run two sections share', () => {
  const sample = '<section data-section="a"><p>The case is sound and the bezel is not sound at all.</p></section><section data-section="b"><p>Later, the case is sound and the bezel is not sound.</p></section>';
  const result = sharedRuns(sample);
  assert.ok(result.hits.length >= 1, 'the shared run is named');
  assert.match(result.hits[0].run, /the case is sound/);
  assert.equal(sharedRuns(html).hits.length, 0);
});

test('the gate is red on the demo-describing strings the built page carried', () => {
  const old = checkContent('<p>The network is generated, not photographed. The table reads the same with the canvas off.</p>');
  assert.equal(old.hits.length, 2, JSON.stringify(old.hits));
  assert.ok(old.hits.some((hit) => hit.word === 'generated'));
  assert.ok(old.hits.some((hit) => hit.word === 'canvas'));
  const narrow = checkContent('<p>The column narrows here so the field can be read.</p>');
  assert.equal(narrow.hits.length, 0, 'layout words are not machinery words; the sentence is still removed by hand');
});

test('the old notebook readings fail the numeral check before the record replaces them', () => {
  const old = '<section data-section="lot"><p>Surface 41.8 C and water 0 mm at 09:40.</p></section>';
  const result = numeralHits(old, record);
  assert.ok(result.hits.includes('41.8'), '41.8 C is not a value the record prints');
  assert.equal(fillerHits('<p>TBD for the next survey.</p>').length, 1);
});

test('the Access panel, the failure card and the colophon may name the machinery', () => {
  const allowed = checkContent('<details><summary>Access</summary><p>The canvas is decorative and reduced motion draws one frame.</p></details><div id="failure" data-machinery><p>The plates did not open. Reload.</p></div><footer><p>Set in the system serif; no font file is shipped.</p></footer><p>The lakebed is flat.</p>');
  assert.equal(allowed.hits.length, 0, JSON.stringify(allowed.hits));
});

test('the shipped prose names the subject and never the machinery', () => {
  const text = visibleText(html);
  assert.match(text, /Lot 1184/);
  assert.match(text, /The case is sound\. The bezel is not\./);
  assert.doesNotMatch(text, /\bcanvas\b/i);
  assert.doesNotMatch(text, /witness/i);
  assert.doesNotMatch(text, /generated/i);
  assert.match(text, /no page reports water/);
  assert.equal(recordNumerals(record).has('2,583'), true);
});
