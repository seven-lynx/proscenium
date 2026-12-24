import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n');
const ci = read('ci.yml');
const badges = read('badges.yml');

const PINNED = {
  'actions/checkout': '11d5960a326750d5838078e36cf38b85af677262',
  'actions/setup-node': '49933ea5288caeca8642d1e84afbd3f7d6820020',
};
const uses = (text) => [...text.matchAll(/uses:\s+([^\s#]+)/g)].map((match) => match[1]);

test('workflows pin actions to v4.4.0 commit SHAs, never a floating tag', () => {
  for (const [name, workflow] of [['ci.yml', ci], ['badges.yml', badges]]) {
    const refs = uses(workflow);
    assert.equal(refs.length, 2, `${name} uses checkout and setup-node once each`);
    for (const ref of refs) {
      const [action, pin] = ref.split('@');
      assert.equal(PINNED[action], pin, `${name} pins ${action} to its v4.4.0 commit`);
      assert.ok(workflow.includes(`${ref} # v4.4.0`), `${name} names the pinned release`);
    }
  }
});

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
  assert.match(ci, /actions\/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4\.4\.0/);
  assert.match(ci, /actions\/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4\.4\.0/);
  assert.match(ci, /node-version: 22/);
  assert.match(ci, /run: npm ci/);
  assert.match(ci, /run: npm test/);
  assert.match(ci, /run: npm run build:demo/);
  assert.match(ci, /run: node tools\/verify-demo\.mjs --check --headless/);
  assert.match(ci, /run: node tools\/build-showcase\.mjs --check/);
  assert.match(ci, /run: node tools\/verify-showcase\.mjs --check --headless/);
  assert.match(ci, /run: node scripts\/badges\.mjs --check/);
});

test('ci workflow never runs the local-GPU perf measure', () => {
  assert.ok(!/measure-demo/.test(ci), 'measure-demo is local GPU only, never a CI gate');
  assert.ok(!/measure-showcase/.test(ci), 'measure-showcase is local GPU only, never a CI gate');
});
