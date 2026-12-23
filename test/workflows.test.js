import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const DIR = new URL('../.github/workflows/', import.meta.url);
const workflows = readdirSync(DIR)
  .filter((name) => /\.ya?ml$/.test(name))
  .sort()
  .map((name) => ({
    name,
    text: readFileSync(new URL(name, DIR), 'utf8').replace(/\r\n/g, '\n'),
  }));

test('every workflow action is a full commit SHA or a local action', () => {
  assert.ok(workflows.length >= 2, 'ci.yml and badges.yml are present');
  for (const { name, text } of workflows) {
    const refs = [...text.matchAll(/^\s*-?\s*uses:\s+([^\s#]+)/gm)].map((match) => match[1]);
    assert.ok(refs.length > 0, `${name} names at least one action`);
    for (const ref of refs) {
      if (ref.startsWith('./')) continue;
      assert.match(ref, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/, `${name} pins ${ref}`);
    }
  }
});

test('workflows stay read-only and never run under pull_request_target', () => {
  for (const { name, text } of workflows) {
    assert.match(text, /^permissions:\n  contents: read$/m, `${name} keeps contents read-only`);
    assert.ok(!/pull_request_target/.test(text), `${name} must not use pull_request_target`);
    assert.ok(!/\bwrite\b/i.test(text), `${name} must not request write permissions`);
  }
});

test('checkout drops persisted credentials and every job has a bounded timeout', () => {
  for (const { name, text } of workflows) {
    const lines = text.split('\n');
    const checkouts = lines
      .map((line, index) => (/^\s*- uses:\s+actions\/checkout@/.test(line) ? index : -1))
      .filter((index) => index >= 0);
    assert.ok(checkouts.length > 0, `${name} checks out the repository`);
    for (const index of checkouts) {
      const block = lines.slice(index, index + 4).join('\n');
      assert.match(block, /^\s+with:\s*$/m, `${name} checkout sets with`);
      assert.match(block, /persist-credentials:\s*false/, `${name} checkout drops persisted credentials`);
    }
    const jobsAt = lines.indexOf('jobs:');
    assert.ok(jobsAt >= 0, `${name} declares jobs`);
    const jobs = [];
    for (let i = jobsAt + 1; i < lines.length; i += 1) {
      if (/^\S/.test(lines[i])) break;
      const match = /^  ([A-Za-z0-9_-]+):\s*$/.exec(lines[i]);
      if (match) jobs.push({ id: match[1], at: i });
    }
    assert.ok(jobs.length > 0, `${name} has at least one job`);
    for (let j = 0; j < jobs.length; j += 1) {
      const end = j + 1 < jobs.length ? jobs[j + 1].at : lines.length;
      const block = lines.slice(jobs[j].at, end).join('\n');
      const match = /^    timeout-minutes: (\d+)\s*$/m.exec(block);
      assert.ok(match, `${name}.${jobs[j].id} sets timeout-minutes`);
      const minutes = Number(match[1]);
      assert.ok(minutes >= 1 && minutes <= 15, `${name}.${jobs[j].id} timeout ${minutes} <= 15`);
    }
  }
});
