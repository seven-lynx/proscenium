import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// The shipped record is a tracked file, so this test runs in the tracked-only clone: it reads the
// bundle beside it, never an ignored capture.
const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const RECORD = path.join(ROOT, 'showcase', 'dry-lake', 'measurements.json');
const BUNDLE = path.join(ROOT, 'showcase', 'dry-lake', 'dist', 'dry-lake.js');

test('the dry-lake record names the bundle this checkout serves', () => {
  const record = JSON.parse(readFileSync(RECORD, 'utf8'));
  const built = createHash('sha256').update(readFileSync(BUNDLE)).digest('hex');
  assert.equal(record.environment.bundleSha256, built,
    'a record that names another bundle measured a page no reader loads');
});

test('every timed dry-lake number was taken on the pinned NVIDIA renderer', () => {
  const record = JSON.parse(readFileSync(RECORD, 'utf8'));
  const renderer = String(record.environment.renderer ?? '');
  assert.match(renderer, /NVIDIA GeForce RTX 3060 Ti/, 'the record must name the renderer it measured on');
  assert.equal(record.environment.kind, 'pinned-gpu');
  for (const id of ['first-frame', 'lcp', 'inp', 'idle-p95']) {
    const row = record.rows[id];
    assert.ok(row, `the record is missing the ${id} row`);
    assert.equal(row.renderer ?? renderer, renderer, `${id} must be on the same renderer as the record`);
  }
  const first = record.rows['first-frame'];
  assert.equal(first.runs.length, 3, 'the first frame is a median of three fresh-profile runs');
  assert.equal(first.value, [...first.runs].sort((a, b) => a - b)[1]);
  assert.ok(Number.isFinite(first.interactive), 'the raymarch upgrade time is reported beside the first plate');
});
