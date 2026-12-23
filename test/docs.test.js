import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const rules = readFileSync(new URL('../docs/lane-rules.md', import.meta.url), 'utf8');
const flat = rules.replace(/\s+/g, ' ');

test('lane rules state the branch-first rule', () => {
  assert.match(rules, /## Branch first/);
  assert.match(flat, /feature branch for the segment before the first step/i);
  assert.match(flat, /Never record a step `done` on `main`/i);
});

test('lane rules require one writer per checkout', () => {
  assert.match(rules, /## One checkout per session/);
  assert.match(flat, /One writer per checkout/i);
  assert.match(flat, /git worktree/);
});

test('lane rules require verifying before recording done', () => {
  assert.match(rules, /## Verify before you record done/);
  assert.match(flat, /rundown done <id> --verify/);
  assert.match(flat, /Stop on the first red Verify/i);
});

test('lane rules ask for measured claims and real file names', () => {
  assert.match(rules, /## Measured claims/);
  assert.match(flat, /only after measuring it in this tree/i);
  assert.match(flat, /instead of guessing a filename/i);
  assert.match(flat, /Say "unknown" when a value was not measured/);
});

test('lane rules state the Windows command rules', () => {
  assert.match(rules, /^## Windows commands$/m);
  assert.match(flat, /node rundown\.mjs <verb>/);
  assert.match(flat, /a bare `rundown` is not on `PATH`/);
  assert.match(flat, /Single-quote notes and messages that contain `\$`, backticks or quotes/);
  assert.match(flat, /Do not chain commands with `&&` in PowerShell 5\.1/);
  assert.match(flat, /UTF-8 without a byte-order mark/);
  assert.match(flat, /never `Set-Content -Encoding utf8`/);
  assert.match(flat, /Keep each `Verify:` line one plain command/);
  assert.match(flat, /no backticks and no prose/);
});

test('lane rules keep step scope and never commit the show', () => {
  assert.match(flat, /Touch only the step's `Owns:` files/);
  assert.match(rules, /## Never commit the show/);
  assert.match(flat, /Never stage or commit it/);
});
