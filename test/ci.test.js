import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');

test('ci workflow runs on pull requests and main pushes with read-only permissions', () => {
  assert.match(ci, /^name: ci$/m);
  assert.match(ci, /^on:/m);
  assert.match(ci, /^  pull_request:/m);
  assert.match(ci, /^    branches: \[main\]$/m);
  assert.match(ci, /^permissions:\n  contents: read$/m);
  assert.ok(!/write/i.test(ci), 'ci must not request write permissions');
  assert.ok(!/pull_request_target/.test(ci), 'ci must not run under pull_request_target');
});

test('ci workflow installs, tests, builds and verifies the demo headless', () => {
  assert.match(ci, /actions\/checkout@v4/);
  assert.match(ci, /actions\/setup-node@v4/);
  assert.match(ci, /node-version: 22/);
  assert.match(ci, /run: npm ci/);
  assert.match(ci, /run: npm test/);
  assert.match(ci, /run: npm run build:demo/);
  assert.match(ci, /run: node tools\/verify-demo\.mjs --check --headless/);
  assert.match(ci, /run: node scripts\/badges\.mjs --check/);
});

test('ci workflow never runs the local-GPU perf measure', () => {
  assert.ok(!/measure-demo/.test(ci), 'measure-demo is local GPU only, never a CI gate');
});
