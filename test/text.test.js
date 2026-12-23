import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = /\.(md|js|mjs|json|yml|yaml|svg|html|css|txt)$/i;

function tracked() {
  const run = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'buffer' });
  assert.equal(run.status, 0, 'git ls-files succeeds');
  return run.stdout.toString('utf8').split('\0').filter(Boolean);
}

test('tracked text files carry no UTF-8 byte-order mark', () => {
  const files = tracked().filter((file) => TEXT.test(file));
  assert.ok(files.length > 0, 'the tracked tree has text files to scan');
  const offenders = [];
  for (const file of files) {
    const bytes = readFileSync(path.join(root, file));
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      offenders.push(file);
    }
  }
  assert.deepEqual(offenders, [], `tracked text files must not start with a UTF-8 BOM: ${offenders.join(', ')}`);
});
