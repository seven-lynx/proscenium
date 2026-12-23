import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const LINE_CEILING = 250;
const WRAPPER = /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material)\b/g;

function jsFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...jsFiles(full));
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

test('src constructs no THREE.Scene, Mesh or Material wrapper', () => {
  const offenders = [];
  for (const file of jsFiles(SRC)) {
    const text = readFileSync(file, 'utf8');
    for (const hit of text.matchAll(WRAPPER)) {
      offenders.push(`${path.relative(SRC, file).replace(/\\/g, '/')}: ${hit[0]}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('src/stage.js stays within the 250-line glue ceiling', () => {
  const text = readFileSync(new URL('../src/stage.js', import.meta.url), 'utf8');
  const lines = text.replace(/\r\n|\r/g, '\n').split('\n').length;
  assert.ok(lines <= LINE_CEILING, `src/stage.js is ${lines} lines; the glue ceiling is ${LINE_CEILING}`);
});
