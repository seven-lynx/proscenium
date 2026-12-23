import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const doc = () => readFileSync(new URL('../docs/full-toolkit-scope.md', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const AREAS = [
  'Assets',
  'Materials and post',
  'Animation and timeline',
  'Interaction and input',
  'Particles and physics',
  'Multi-scene handoff',
  'Showcase',
];

const BUDGETS = [
  ['harness', '<= 4.5 KB'],
  ['assets', '<= 3 KB'],
  ['materials', '<= 3 KB'],
  ['post', '<= 6 KB'],
  ['timeline', '<= 3 KB'],
  ['input', '<= 3 KB'],
  ['particles', '<= 5 KB'],
  ['scenes', '<= 3 KB'],
  ['showcase', '<= 250 KB total'],
];

const PHASES = [
  'Phase 11',
  'Phase 12',
  'Phase 13',
  'Phase 14',
  'Phase 15',
  'Phase 16',
  'Phase 17',
  'Phase 18',
];

function moduleMap(text) {
  const start = text.indexOf('## Module map');
  assert.notEqual(start, -1, 'docs/full-toolkit-scope.md keeps the ## Module map section');
  const rest = text.slice(start);
  const next = rest.indexOf('\n## ', 1);
  return next === -1 ? rest : rest.slice(0, next);
}

function mapRows(text) {
  return moduleMap(text)
    .replace(/\r\n|\r/g, '\n')
    .split('\n')
    .filter((line) => line.startsWith('|') && !/^\|\s*[-: ]+\|/.test(line));
}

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

test('the module map gives every exported subpath a budget row', () => {
  const rows = mapRows(doc());
  for (const subpath of Object.keys(pkg.exports ?? {})) {
    const token = subpath === '.' ? '`.`' : subpath;
    const row = rows.find((line) => line.includes(token));
    assert.ok(row, `the module map has a row for exported subpath ${subpath}`);
    assert.ok(row.includes('<= ') && row.includes('KB'), `the ${subpath} row carries a budget`);
  }
});

test('the module map holds every module budget target', () => {
  const rows = mapRows(doc());
  for (const [module, target] of BUDGETS) {
    const row = rows.find((line) => line.includes(module) && line.includes(target));
    assert.ok(row, `the module map has ${module} ${target}`);
  }
});

test('the scope doc lists phases 11-18', () => {
  const text = doc();
  for (const phase of PHASES) {
    assert.ok(text.includes(phase), `docs/full-toolkit-scope.md lists ${phase}`);
  }
});
