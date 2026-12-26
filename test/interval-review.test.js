import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const RECORD = path.join(ROOT, 'showcase', 'interval', 'review.json');

function pngSize(file) {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString('ascii', 1, 4), 'PNG', `${file} is a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test('the review record answers all fifteen items, with two named judgments', () => {
  assert.ok(existsSync(RECORD), 'run tools/review-interval.mjs --write first');
  const record = JSON.parse(readFileSync(RECORD, 'utf8'));
  assert.equal(record.site, 'interval');
  assert.ok(record.environment.renderer.length > 10);
  assert.deepEqual(record.environment.viewports, ['1440x900', '390x844']);
  for (const index of [1, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15]) {
    assert.ok(record.items[index], `item ${index} is present`);
    assert.equal(record.items[index].pass, true, `item ${index}: ${record.items[index].rule}`);
  }
  for (const index of [2, 8]) {
    assert.ok(record.judgments[index], `judgment ${index} is answered`);
    assert.equal(record.judgments[index].pass, true, `judgment ${index}`);
    assert.ok(record.judgments[index].note.length > 40);
  }
});

test('every capture named by the record exists at its stated viewport', () => {
  const record = JSON.parse(readFileSync(RECORD, 'utf8'));
  for (const file of record.files) {
    const full = path.join(ROOT, file.split('/').join(path.sep));
    assert.ok(existsSync(full), file);
    const size = pngSize(full);
    if (file.includes('/phone/')) {
      assert.deepEqual(size, { width: 390, height: 844 }, file);
    } else {
      assert.deepEqual(size, { width: 1440, height: 900 }, file);
    }
  }
});

test('the two settled captures are byte-identical, so the still is a still', () => {
  const a = path.join(ROOT, '.rundown', 'evidence', 'interval', 'screens', 'desktop', 'one-still-a.png');
  const b = path.join(ROOT, '.rundown', 'evidence', 'interval', 'screens', 'desktop', 'one-still-b.png');
  const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
  assert.equal(hash(a), hash(b));
});
