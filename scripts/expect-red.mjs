#!/usr/bin/env node
// A gate nobody has seen red is a gate nobody trusts. `expect-red` runs a command and requires it
// to fail for the reason the caller names:
//
//   node scripts\expect-red.mjs --exit 1 --has contrast-on-surface --has 2.12:1 -- <command>...
//
// Exit 0 when the command's exit code is the expected one and every `--has` token appears in its
// combined output, 1 when it does not, 2 on a usage error. The matched lines are printed so the
// evidence is the run's own words, not this script's summary.

import { spawnSync } from 'node:child_process';
import path from 'node:path';

const argv = process.argv.slice(2);
const split = argv.indexOf('--');
if (split < 0 || split === argv.length - 1) {
  process.stderr.write('usage: node scripts/expect-red.mjs --exit <code> [--has <token>]... -- <command> [args]\n');
  process.exit(2);
}
const options = argv.slice(0, split);
const command = argv.slice(split + 1);
let expected = 1;
const wanted = [];
for (let index = 0; index < options.length; index += 1) {
  if (options[index] === '--exit') {
    expected = Number(options[index + 1]);
    index += 1;
  } else if (options[index] === '--has') {
    wanted.push(String(options[index + 1]));
    index += 1;
  } else {
    process.stderr.write(`expect-red: unknown argument ${options[index]}\n`);
    process.exit(2);
  }
}
if (command.length === 0) {
  process.stderr.write('expect-red: no command after --\n');
  process.exit(2);
}

// `node` is the running interpreter, which is the one the caller meant; anything else is run as
// given, through the shell so a .cmd or a built-in resolves the way the caller expects.
const useNode = command[0] === 'node';
const result = useNode
  ? spawnSync(process.execPath, command.slice(1), { encoding: 'utf8', cwd: process.cwd() })
  : spawnSync(command[0], command.slice(1), { encoding: 'utf8', cwd: process.cwd(), shell: true });

if (result.error) {
  process.stderr.write(`expect-red: cannot run ${command[0]}: ${result.error.message}\n`);
  process.exit(2);
}
const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
const lines = [ascii(`expect-red  ${command.join(' ')}`), ascii(`exit ${result.status} (expected ${expected})`)];
const missing = [];
for (const token of wanted) {
  const hit = output.split(/\r?\n/).find((line) => line.includes(token));
  if (hit) lines.push(ascii(`has  ${token}: ${hit.trim().slice(0, 160)}`));
  else missing.push(token);
}
if (result.status !== expected) missing.unshift(`exit ${result.status}, expected ${expected}`);
if (missing.length > 0) {
  lines.push(ascii(`not red for the reason asked: ${missing.join(', ')}`));
  process.stdout.write(`${lines.join('\n')}\n`);
  process.exit(1);
}
lines.push(`red for the reason asked (${wanted.length} token(s) matched)`);
process.stdout.write(`${lines.join('\n')}\n`);
void path;
process.exit(0);

function ascii(text) {
  return String(text).replace(/[^\x00-\x7f]/g, '');
}
