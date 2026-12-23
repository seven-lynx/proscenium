import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const plan = () => readFileSync(new URL('../docs/plan.md', import.meta.url), 'utf8');

test('the plan doc is in the repository', () => {
  const text = plan();
  assert.match(text, /^# \S/m, "the plan doc opens with a title");
  assert.ok(text.split(/\r?\n/).some((line) => /^### /.test(line)), "the plan doc names phases");
});

test('the plan doc stays on one page', () => {
  const lines = plan().replace(/\r\n|\r/g, '\n').split('\n').length;
  assert.ok(lines <= 120, `docs/plan.md is ${lines} lines; the one-page target is at most 120`);
});

test('the plan doc keeps its required sections', () => {
  const headings = plan().replace(/\r\n|\r/g, '\n').split('\n');
  for (const name of ['Non-goals', 'Data', 'Interfaces', 'Risks', 'Done', 'Verification', 'First slice']) {
    assert.ok(
      headings.some((line) => line === `## ${name}`),
      `docs/plan.md keeps the ## ${name} section`,
    );
  }
});
