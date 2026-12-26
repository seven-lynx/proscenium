import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// The first viewport was empty on the left with the headline low because the plate, which comes
// first in the document, took row 1 of the section grid and pushed the sheet to row 2. Both items
// must name the same row. This reads the shipped page, so a clone without a browser can hold it.
const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGE = readFileSync(process.env.DRY_LAKE_HTML || path.join(ROOT, 'showcase', 'dry-lake', 'index.html'), 'utf8');

function rule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = PAGE.match(new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`));
  return match ? match[2] : '';
}

test('the sheet and the plate share the first grid row on desktop', () => {
  assert.match(rule('.sheet'), /grid-row:\s*1/, 'the sheet must name row 1, or it falls under the plate');
  assert.match(rule('.plate-box'), /grid-row:\s*1/, 'the plate must name row 1');
  assert.match(rule('.section'), /grid-template-columns:\s*608px 96px 420px/, 'the text column, gutter and plate box are the direction\'s constants');
});

test('the plate box keeps the direction\'s reserved size', () => {
  assert.match(rule('.plate'), /width:\s*420px;\s*height:\s*560px/, 'the desktop plate is 420 x 560');
});

test('the phone stacks the plate above the sheet, full width', () => {
  const mobile = PAGE.slice(PAGE.indexOf('@media (max-width: 980px)'));
  assert.match(mobile, /\.plate \{ width: 100%; height: 300px; \}/);
  assert.match(mobile, /\.section \{ display: block;/);
});
