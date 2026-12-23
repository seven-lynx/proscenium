import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const doc = () => readFileSync(new URL('../docs/full-toolkit-scope.md', import.meta.url), 'utf8');

const AREAS = [
  'Assets',
  'Materials and post',
  'Animation and timeline',
  'Interaction and input',
  'Particles and physics',
  'Multi-scene handoff',
  'Showcase',
];

test('the full toolkit scope doc is in the repository', () => {
  const text = doc();
  assert.match(text, /^# \S/m, 'the scope doc opens with a title');
});

test('the scope doc names every capability area', () => {
  const text = doc();
  for (const area of AREAS) {
    assert.ok(text.includes(area), `docs/full-toolkit-scope.md names ${area}`);
  }
});
