import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ROW_IDS, parseParityTable, targetFor } from '../tools/verify-site.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TOOL = path.join(ROOT, 'tools', 'verify-site.mjs');
const PARITY = path.join(ROOT, 'docs', 'site-parity.md');
const BUNDLE = path.join(ROOT, 'showcase', 'dry-lake', 'dist', 'dry-lake.js');

/** The bundle the record must name: the one this checkout would serve. */
const builtBundleSha256 = () => createHash('sha256').update(readFileSync(BUNDLE)).digest('hex');

function run(args) {
  const result = spawnSync(process.execPath, [TOOL, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
  });
  return {
    code: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    all: `${result.stdout ?? ''}${result.stderr ?? ''}`,
  };
}

/** The dry-lake column at the bar: eleven applicable rows plus the five pixel-layer rows it does not yet carry. */
function measured(overrides = {}) {
  return {
    'first-frame': { value: 1500, unit: 'ms' },
    lcp: { value: 2.2, unit: 's' },
    cls: { value: 0.02 },
    inp: { value: 60, unit: 'ms' },
    'idle-p95': { value: 0.02, unit: 'ms' },
    'long-frames': { over33: 0, over50: 0, sampleSeconds: 5 },
    bundle: { bytes: 16411 },
    accessibility: {
      audit: { pass: true },
      axe: { critical: 0, serious: 0 },
      keyboardParity: true,
      targets44: true,
    },
    'reduced-motion': { pass: true, idleRaf: 0, staticFrames: 1, travel: false },
    'tier-fallback': { pass: true, redirect: false, backdrop: 3 },
    memory: { pass: true, minutes: 10, growthMb: 1 },
    ...overrides,
  };
}

function fixture({ rows = {}, environment = {} } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'proscenium-dry-lake-'));
  const file = path.join(dir, 'measurements.json');
  writeFileSync(file, `${JSON.stringify({
    site: 'dry-lake',
    environment: {
      kind: 'pinned-gpu',
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti, D3D11)',
      measuredAt: '2026-12-25T00:00:00.000Z',
      viewport: '1440x900 @ DPR 1.75',
      bundleSha256: builtBundleSha256(),
      ...environment,
    },
    rows: measured(rows),
  }, null, 2)}\n`, 'utf8');
  return { dir, file, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

const ascii = (text) => text.replace(/[^\x00-\x7f]/g, '');

test('dry-lake reads eleven hybrid rows and skips the canvas-only and shape rows', () => {
  const rows = parseParityTable(readFileSync(PARITY, 'utf8'));
  assert.equal(rows.length, 23, 'the page gained seven rows: ink structure, contrast on surface, canvas visibility, glyph overlap, frame pacing, asset bytes and chapter text fallback');
  const ids = rows.map((row) => row.id);
  assert.deepEqual(ids, ROW_IDS);
  const hybrid = ids.filter((id) => !['audio', 'shell-twin', 'stage-pinned', 'wheel-step', 'touch-step', 'ink-structure', 'contrast-on-surface', 'frame-pacing', 'canvas-visibility', 'glyph-overlap', 'asset-bytes', 'chapter-text-fallback'].includes(id));
  assert.equal(hybrid.length, 11);
  assert.deepEqual(hybrid, [
    'first-frame', 'lcp', 'cls', 'inp', 'idle-p95', 'long-frames',
    'bundle', 'accessibility', 'reduced-motion', 'tier-fallback', 'memory',
  ]);
});

test('every dry-lake target is read from the hybrid column, not from a constant', () => {
  const rows = parseParityTable(readFileSync(PARITY, 'utf8'));
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.deepEqual(targetFor(byId['first-frame'], 'dry-lake'), { kind: 'time', value: 1600, unit: 'ms' });
  assert.deepEqual(targetFor(byId.lcp, 'dry-lake'), { kind: 'time', value: 2500, unit: 'ms' });
  assert.deepEqual(targetFor(byId.cls, 'dry-lake'), { kind: 'number', value: 0.1 });
  assert.deepEqual(targetFor(byId.inp, 'dry-lake'), { kind: 'time', value: 200, unit: 'ms' });
  assert.deepEqual(targetFor(byId['idle-p95'], 'dry-lake'), { kind: 'time', value: 4, unit: 'ms' });
  assert.deepEqual(targetFor(byId['long-frames'], 'dry-lake'), { kind: 'long', over33: 33, over50: 50 });
  assert.deepEqual(targetFor(byId.bundle, 'dry-lake'), { kind: 'bytes', bytes: 250000 });
});

test('a dry-lake fixture at the bar exits 0 over eleven rows and prints ASCII', () => {
  const data = fixture();
  try {
    const result = run(['--check', 'dry-lake', '--measurements', data.file]);
    assert.equal(result.code, 0, result.all);
    assert.match(result.stdout, /first-frame\s+1500 ms\s+<= 1600 ms\s+ok/);
    assert.match(result.stdout, /idle-p95\s+0\.02 ms\s+<= 4 ms\s+ok/);
    assert.match(result.stdout, /bundle\s+16411 B\s+<= 250000 B\s+ok/);
    assert.match(result.stdout, /reduced-motion\s+idle rAF 0, static 1, travel false\s+0 idle rAF, 1 static frame, no travel\s+ok/);
    assert.match(result.stdout, /tier-fallback\s+redirect false, 3 line plate\(s\)\s+downgrade, never eject\s+ok/);
    assert.match(result.stdout, /ok - verify-site --check dry-lake \(11 rows\)/);
    assert.equal(ascii(result.all), result.all, 'the checker prints ASCII only');
  } finally {
    data.remove();
  }
});

test('with no dry-lake measurement the tree exits 1 naming the first row', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'proscenium-dry-lake-absent-'));
  const absent = path.join(dir, 'measurements.json');
  try {
    const result = run(['--check', 'dry-lake', '--measurements', absent]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /first unmet row: first-frame/);
    assert.match(result.all, /no measurement for first-frame/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a record whose bundle hash is not the built bundle fails, and names both', () => {
  const stale = fixture({ environment: { bundleSha256: '0'.repeat(64) } });
  try {
    const result = run(['--check', 'dry-lake', '--measurements', stale.file]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /record bundle 00000000 is not the built bundle/);
    assert.match(result.all, new RegExp(`built bundle ${builtBundleSha256().slice(0, 8)}`));
  } finally {
    stale.remove();
  }
});

test('a pinned record that names no bundle hash cannot be told from a stale one', () => {
  const silent = fixture({ environment: { bundleSha256: '' } });
  try {
    const result = run(['--check', 'dry-lake', '--measurements', silent.file]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /names no bundle sha256/);
  } finally {
    silent.remove();
  }
});

test('a software renderer is refused for a dry-lake timed row but not for bytes', () => {
  const data = fixture({
    environment: { kind: 'software-gl', renderer: 'Google SwiftShader' },
    rows: { 'idle-p95': { value: 0.1, unit: 'ms' } },
  });
  try {
    const timed = run(['--check', 'dry-lake', '--row', 'idle-p95', '--measurements', data.file]);
    assert.equal(timed.code, 1, timed.all);
    assert.match(timed.all, /software GL is not a performance number/);
    const bytes = run(['--check', 'dry-lake', '--row', 'bundle', '--measurements', data.file]);
    assert.equal(bytes.code, 0, bytes.all);
  } finally {
    data.remove();
  }
});

test('hybrid evidence is the hybrid evidence: rAF, travel, redirect all fail the row', () => {
  const cases = [
    [{ 'reduced-motion': { pass: true, idleRaf: 1, staticFrames: 1, travel: false } }, 'reduced-motion'],
    [{ 'reduced-motion': { pass: true, idleRaf: 0, staticFrames: 0, travel: false } }, 'reduced-motion'],
    [{ 'reduced-motion': { pass: true, idleRaf: 0, staticFrames: 1, travel: true } }, 'reduced-motion'],
    [{ 'tier-fallback': { pass: true, redirect: true, backdrop: 3 } }, 'tier-fallback'],
    [{ accessibility: { audit: { pass: true }, axe: { critical: 0, serious: 0 }, keyboardParity: false, targets44: true } }, 'accessibility'],
    [{ inp: { value: 201, unit: 'ms' } }, 'inp'],
    [{ bundle: { bytes: 250001 } }, 'bundle'],
  ];
  for (const [override, row] of cases) {
    const data = fixture({ rows: override });
    try {
      const result = run(['--check', 'dry-lake', '--measurements', data.file]);
      assert.equal(result.code, 1, result.all);
      assert.match(result.all, new RegExp(`first unmet row: ${row}`));
    } finally {
      data.remove();
    }
  }
});
