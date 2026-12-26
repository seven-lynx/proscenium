#!/usr/bin/env node
// Run the suite over the tracked files only: the view a fresh clone gets.
//
// CI clones the repository, so `.rundown/` and every other ignored path are absent there, and a
// test that reads one of them fails on GitHub while it passes on the machine that produced the
// evidence. The rule is that such a test skips with a reason instead. This script is that rule as
// a command: it copies the content of every `git ls-files` entry (from the worktree, not HEAD, so
// an uncommitted fix is included) into a temp tree, initializes the git index `test/text.test.js`
// reads, links the checkout's node_modules, runs `node --test` there and exits with its code.
//
// usage: node scripts\ci-tracked-only.mjs [--keep]

import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const keep = process.argv.includes('--keep');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  return result;
}

const listed = run('git', ['ls-files', '-z']);
if (listed.status !== 0) {
  console.error('ci-tracked-only: git ls-files failed');
  console.error(listed.stderr.trim());
  process.exit(2);
}
const files = listed.stdout.split('\0').filter(Boolean);
const temp = mkdtempSync(path.join(tmpdir(), 'proscenium-tracked-'));
let code = 2;

try {
  for (const file of files) {
    const target = path.join(temp, file);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(ROOT, file), target);
  }
  // test/text.test.js reads the tracked list, so the temp tree needs an index of its own.
  for (const args of [['init', '--quiet'], ['add', '--all']]) {
    const step = run('git', args, { cwd: temp });
    if (step.status !== 0) throw new Error(`git ${args[0]} failed: ${step.stderr.trim()}`);
  }
  // One link, not a copy: the suite only needs to resolve the packages it imports.
  try {
    symlinkSync(path.join(ROOT, 'node_modules'), path.join(temp, 'node_modules'), 'junction');
  } catch (error) {
    console.error(`ci-tracked-only: could not link node_modules: ${error.message}`);
    process.exit(2);
  }

  console.log(`ci-tracked-only  ${files.length} tracked file(s), no ignored path, ${temp}`);
  // TAP, not the default reporter: the counts have to be the same lines on every Node version.
  const suite = spawnSync(process.execPath, ['--test', '--test-reporter=tap'], { cwd: temp, encoding: 'utf8' });
  const output = `${suite.stdout}${suite.stderr}`;
  const summary = output.split(/\r?\n/).filter((line) => /^# (tests|suites|pass|fail|skipped|todo|duration_ms) /.test(line));
  for (const line of summary) console.log(line);
  code = suite.status ?? 1;
  if (code !== 0) {
    const failing = output.split(/\r?\n/).filter((line) => /^not ok /.test(line));
    for (const line of failing) console.log(line);
  }
  console.log(code === 0
    ? 'ok - the suite passes over the tracked files, as a fresh clone would'
    : `failed - ${summary.find((line) => line.startsWith('# fail ')) ?? 'the suite failed'} over the tracked files`);
} finally {
  if (keep) console.log(`kept ${temp}`);
  else rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
process.exit(code);
