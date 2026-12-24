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
  assert.match(flat, /Write multi-line commit messages and rundown notes to a UTF-8 no-BOM file/);
  assert.match(flat, /git commit -F <file>/);
  assert.match(flat, /Never wrap a `Verify:` or node command in `cmd \/c` from PowerShell/);
  assert.match(flat, /Do not chain commands with `&&` in PowerShell 5\.1/);
  assert.match(flat, /read `\$LASTEXITCODE`/);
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

const showcaseDoc = () => readFileSync(new URL('../docs/showcase.md', import.meta.url), 'utf8');
const changelog = () => readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
const readme = () => readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const guide = () => readFileSync(new URL('../docs/user-guide.md', import.meta.url), 'utf8');

test('docs/showcase.md records the measured byte and frame rows', () => {
  const text = showcaseDoc();
  assert.match(text, /^# Proscenium showcase$/m);
  assert.match(text, /167,994 B brotli/);
  assert.match(text, /149,871/);
  assert.match(text, /1,949/);
  assert.match(text, /16,174/);
  assert.match(text, /250 KB/);
  assert.match(text, /1440x900 @ DPR 1\.75/);
  assert.match(text, /390x844 @ DPR 1\.25/);
  assert.match(text, /work p50 \| work p95/);
  assert.match(text, /0\.200 ms/);
  assert.match(text, /0\.400 ms/);
  assert.match(text, /0\.500 ms/);
  assert.match(text, /bloom -> grain -> grade/);
  assert.match(text, /grain -> grade/);
  assert.match(text, /WebGL2/);
  assert.match(text, /reduced-motion/i);
});

test('CHANGELOG.md records the 0.2.0 showcase entry', () => {
  const text = changelog();
  assert.match(text, /^## \[0\.2\.0\] - 2026-12-23$/m);
  const flatText = text.replace(/\s+/g, ' ');
  assert.match(flatText, /showcase\/.*page/i);
  assert.match(flatText, /167,994 B brotli/);
  assert.match(flatText, /tools\/measure-showcase\.mjs/);
});

test('README and the user guide link the showcase doc and record the numbers', () => {
  const text = readme();
  assert.match(text, /^## Showcase$/m);
  assert.match(text, /\[docs\/showcase\.md\]\(docs\/showcase\.md\)/);
  assert.match(text, /167,994 B brotli/);
  const userGuide = guide();
  assert.match(userGuide, /^## Modules$/m);
  assert.match(userGuide, /^## Showcase$/m);
  assert.match(userGuide, /\[docs\/showcase\.md\]\(showcase\.md\)/);
  assert.match(userGuide, /167,994 B brotli/);
});
