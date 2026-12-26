import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ROW_IDS, parseParityTable, targetFor } from '../tools/verify-site.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TOOL = path.join(ROOT, 'tools', 'verify-site.mjs');
const PARITY = path.join(ROOT, 'docs', 'site-parity.md');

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

function measured(overrides = {}) {
  return {
    'first-frame': { value: 2100, unit: 'ms' },
    lcp: { value: 1.9, unit: 's' },
    cls: { value: 0.05 },
    inp: { value: 120, unit: 'ms' },
    'idle-p95': { value: 5.5, unit: 'ms' },
    'long-frames': { over33: 0, over50: 0, sampleSeconds: 5 },
    bundle: { bytes: 250000 },
    accessibility: {
      audit: { pass: true },
      axe: { critical: 0, serious: 0 },
      keyboardParity: true,
      targets44: true,
      mirrorInSync: true,
      twinReachable: true,
      reducedPath: true,
    },
    'shell-twin': { equalAfterWhitespace: true },
    'reduced-motion': { pass: true, canvasCreated: false, twin: true },
    'tier-fallback': { pass: true, redirect: false, twin: true, explained: true },
    memory: { pass: true, minutes: 10, growthMb: 2 },
    audio: { audioContextBeforeGesture: false, muteAriaPressed: true },
    'stage-pinned': {
      pass: true,
      stageTopSpread: 0,
      progressFirst: 0,
      progressEnd: 1,
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x00002489) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      runs: [
        { name: 'desktop', mobile: false, reducedMotion: false, viewport: '1440x900 @ DPR 1.75', renderer: 'NVIDIA GeForce RTX 3060 Ti', pass: true, stageTopSpread: 0, progressFirst: 0, progressEnd: 1 },
        { name: 'mobile', mobile: true, reducedMotion: false, viewport: '390x844 @ DPR 3', renderer: 'NVIDIA GeForce RTX 3060 Ti', pass: true, stageTopSpread: 0, progressFirst: 0, progressEnd: 1 },
        { name: 'reduced', mobile: false, reducedMotion: true, viewport: '1440x900 @ DPR 1.75 reduce', renderer: 'NVIDIA GeForce RTX 3060 Ti', pass: true, stageTopSpread: 0, progressFirst: 0, progressEnd: 1 },
      ],
    },
    'wheel-step': {
      pass: true,
      burst: 0,
      notch: 1,
      flick: 1,
      reverse: 1,
      repeat: { steps: 2, ceiling: 4 },
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x00002489) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    },
    'touch-step': {
      pass: true,
      horizontal: 1,
      short: 0,
      vertical: 0,
      pageScrollY: 0,
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x00002489) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    },
    ...overrides,
  };
}

function fixture(site, { rows = {}, environment = {} } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'proscenium-verify-site-'));
  const file = path.join(dir, 'measurements.json');
  writeFileSync(file, `${JSON.stringify({
    site,
    environment: {
      kind: 'pinned-gpu',
      renderer: 'NVIDIA GeForce RTX 3060 Ti',
      measuredAt: '2026-12-25T00:00:00.000Z',
      viewport: '1440x900 @ DPR 1.75',
      ...environment,
    },
    rows: measured(rows),
  }, null, 2)}\n`, 'utf8');
  return { dir, file, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

const ascii = (text) => text.replace(/[^\x00-\x7f]/g, '');

test('the parity page carries the sixteen rows and both columns', () => {
  const rows = parseParityTable(readFileSync(PARITY, 'utf8'));
  assert.equal(rows.length, 16, 'sixteen target rows');
  assert.equal(rows[0].target, 'First interactive frame, mid-tier laptop, cold cache');
  assert.equal(rows[12].target, 'Audio');
  assert.equal(rows[13].target, 'Stage pinned');
  assert.equal(rows[14].target, 'Wheel steps');
  assert.equal(rows[15].target, 'Touch steps');
  assert.deepEqual(rows.map((row) => row.id), ROW_IDS);
  assert.match(rows[0].hybrid, /1600 ms/);
  assert.match(rows[0].canvas, /2200 ms/);
  assert.match(rows[6].hybrid, /250 KB total/);
  assert.match(rows[6].canvas, /260 KB total/);
  assert.match(rows[13].hybrid, /stage top constant/);
  assert.match(rows[14].canvas, /at most 1/);
  assert.match(rows[15].canvas, /90 px or more/);
});

test('the checker reads a target from the page instead of a constant', () => {
  const text = readFileSync(PARITY, 'utf8');
  const rows = parseParityTable(text);
  const first = targetFor(rows[0], 'counterform');
  assert.deepEqual(first, { kind: 'time', value: 2200, unit: 'ms' });
  const bundle = targetFor(rows[6], 'counterform');
  assert.deepEqual(bundle, { kind: 'bytes', bytes: 260000 });
  const hybridBundle = targetFor(rows[6], 'dry-lake');
  assert.deepEqual(hybridBundle, { kind: 'bytes', bytes: 250000 });
  const longFrames = targetFor(rows[5], 'counterform');
  assert.deepEqual(longFrames, { kind: 'long', over33: 33, over50: 50 });
});

test('a counterform fixture at the bar exits 0 and prints values against targets', () => {
  const data = fixture('counterform');
  try {
    const result = run(['--check', 'counterform', '--measurements', data.file]);
    assert.equal(result.code, 0, result.all);
    assert.match(result.stdout, /first-frame\s+2100 ms\s+<= 2200 ms\s+ok/);
    assert.match(result.stdout, /bundle\s+250000 B\s+<= 260000 B\s+ok/);
    assert.match(result.stdout, /ok - verify-site --check counterform \(14 rows\)/);
    assert.equal(ascii(result.all), result.all, 'the checker prints ASCII only');
  } finally {
    data.remove();
  }
});

test('with no counterform measurement the tree exits 1 naming the first row', () => {
  // Point at an absent record explicitly: the site's own evidence file now
  // exists, and this test is about the checker's missing-row verdict, not about
  // whether the tree has been measured yet.
  const dir = mkdtempSync(path.join(tmpdir(), 'proscenium-verify-site-absent-'));
  const absent = path.join(dir, 'measurements.json');
  try {
    const result = run(['--check', 'counterform', '--measurements', absent]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /first unmet row: first-frame/);
    assert.match(result.all, /missing/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a row two percent over its target exits 1 naming that row', () => {
  const data = fixture('counterform', { rows: { bundle: { bytes: 265200 } } });
  try {
    const result = run(['--check', 'counterform', '--measurements', data.file]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /first unmet row: bundle/);
    assert.match(result.all, /265200 B > 260000 B/);
  } finally {
    data.remove();
  }
});

test('a software-GL run is never a performance number', () => {
  const data = fixture('counterform', {
    environment: { kind: 'software-gl', renderer: 'Google SwiftShader' },
    rows: { 'first-frame': { value: 1000, unit: 'ms' } },
  });
  try {
    const result = run(['--check', 'counterform', '--measurements', data.file]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /first unmet row: first-frame/);
    assert.match(result.all, /software GL is not a performance number/);
    const bytes = run(['--check', 'counterform', '--row', 'bundle', '--measurements', data.file]);
    assert.equal(bytes.code, 0, bytes.all);
  } finally {
    data.remove();
  }
});

test('the one checker serves dry-lake and interval with their own columns', () => {
  const hybrid = {
    'first-frame': { value: 1500, unit: 'ms' },
    lcp: { value: 2.2, unit: 's' },
    'idle-p95': { value: 3.5, unit: 'ms' },
    'reduced-motion': { pass: true, idleRaf: 0, staticFrames: 1, travel: false },
  };
  const interval = fixture('interval', { rows: { ...hybrid, audio: undefined } });
  const dryLake = fixture('dry-lake', { rows: { ...hybrid, audio: undefined } });
  try {
    const missing = run(['--check', 'interval', '--measurements', interval.file]);
    assert.equal(missing.code, 1, missing.all);
    assert.match(missing.all, /first unmet row: audio/);

    const withAudio = fixture('interval', { rows: hybrid });
    try {
      const result = run(['--check', 'interval', '--measurements', withAudio.file]);
      assert.equal(result.code, 0, result.all);
      assert.match(result.stdout, /ok - verify-site --check interval \(12 rows\)/);
    } finally {
      withAudio.remove();
    }

    const lake = run(['--check', 'dry-lake', '--measurements', dryLake.file]);
    assert.equal(lake.code, 0, lake.all);
    assert.match(lake.stdout, /ok - verify-site --check dry-lake \(11 rows\)/);
  } finally {
    interval.remove();
    dryLake.remove();
  }
});

test('the showcase carries the stage row alone, and a sliding stage fails it', () => {
  const bench = fixture('showcase');
  try {
    const result = run(['--check', 'showcase', '--measurements', bench.file]);
    assert.equal(result.code, 0, result.all);
    assert.match(result.stdout, /stage-pinned\s+spread 0 px, first 0, end 1/);
    assert.match(result.stdout, /runs desktop\/mobile\/reduced/);
    assert.match(result.stdout, /ok - verify-site --check showcase \(1 rows\)/);
    assert.equal(result.stdout.includes('first-frame'), false, 'a bench page is not on the bar for timing');
  } finally {
    bench.remove();
  }

  const sliding = fixture('showcase', {
    rows: { 'stage-pinned': { pass: true, stageTopSpread: 262, progressFirst: 0, progressEnd: 1, renderer: 'NVIDIA' } },
  });
  try {
    const result = run(['--check', 'showcase', '--measurements', sliding.file]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /first unmet row: stage-pinned/);
    assert.match(result.all, /evidence record does not meet the row/);
  } finally {
    sliding.remove();
  }

  const desktopOnly = fixture('showcase', {
    rows: {
      'stage-pinned': {
        pass: true,
        stageTopSpread: 0,
        progressFirst: 0,
        progressEnd: 1,
        renderer: 'NVIDIA',
        runs: [{ name: 'desktop', mobile: false, reducedMotion: false, renderer: 'NVIDIA', pass: true, stageTopSpread: 0, progressFirst: 0, progressEnd: 1 }],
      },
    },
  });
  try {
    const result = run(['--check', 'showcase', '--measurements', desktopOnly.file]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /first unmet row: stage-pinned/);
    assert.match(result.all, /mobile or reduced-motion run/);
  } finally {
    desktopOnly.remove();
  }
});

test('a touch row passes only one chapter, no short step and no page scroll', () => {
  const passing = fixture('counterform');
  try {
    const result = run(['--check', 'counterform', '--row', 'touch-step', '--measurements', passing.file]);
    assert.equal(result.code, 0, result.all);
    assert.match(result.stdout, /horizontal 1, short 0, vertical 0, page scroll 0/);
  } finally {
    passing.remove();
  }

  const vertical = fixture('counterform', {
    rows: { 'touch-step': { pass: true, horizontal: 1, short: 0, vertical: 1, pageScrollY: 0, renderer: 'NVIDIA' } },
  });
  try {
    const result = run(['--check', 'counterform', '--row', 'touch-step', '--measurements', vertical.file]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /first unmet row: touch-step/);
  } finally {
    vertical.remove();
  }

  const scrolled = fixture('counterform', {
    rows: { 'touch-step': { pass: true, horizontal: 1, short: 0, vertical: 0, pageScrollY: 120, renderer: 'NVIDIA' } },
  });
  try {
    const result = run(['--check', 'counterform', '--row', 'touch-step', '--measurements', scrolled.file]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /first unmet row: touch-step/);
  } finally {
    scrolled.remove();
  }
});

test('a wheel row fails on a flick of two chapters and on a software renderer', () => {
  const twoChapters = fixture('counterform', {
    rows: { 'wheel-step': { pass: true, burst: 0, notch: 1, flick: 2, reverse: 1, repeat: { steps: 2, ceiling: 4 }, renderer: 'NVIDIA' } },
  });
  try {
    const result = run(['--check', 'counterform', '--row', 'wheel-step', '--measurements', twoChapters.file]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /first unmet row: wheel-step/);
  } finally {
    twoChapters.remove();
  }

  const software = fixture('counterform', {
    environment: { kind: 'software-gl', renderer: 'Google SwiftShader' },
  });
  try {
    const result = run(['--check', 'counterform', '--row', 'wheel-step', '--measurements', software.file]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /software GL is not a performance number/);
  } finally {
    software.remove();
  }
});

test('the scroll rows are not owed by a fixed canvas or by routed stations', () => {
  const hybrid = {
    'first-frame': { value: 1500, unit: 'ms' },
    lcp: { value: 2.2, unit: 's' },
    'idle-p95': { value: 3.5, unit: 'ms' },
    'reduced-motion': { pass: true, idleRaf: 0, staticFrames: 1, travel: false },
  };
  const lake = fixture('dry-lake', { rows: hybrid });
  const interval = fixture('interval', { rows: hybrid });
  try {
    const lakeResult = run(['--check', 'dry-lake', '--measurements', lake.file]);
    assert.equal(lakeResult.code, 0, lakeResult.all);
    assert.match(lakeResult.stdout, /\(11 rows\)/);
    assert.equal(lakeResult.stdout.includes('stage-pinned'), false, 'a fixed canvas owes no stage row');
    const intervalResult = run(['--check', 'interval', '--measurements', interval.file]);
    assert.equal(intervalResult.code, 0, intervalResult.all);
    assert.equal(intervalResult.stdout.includes('wheel-step'), false, 'a routed site owes no wheel row');
    const stage = run(['--check', 'dry-lake', '--row', 'stage-pinned', '--measurements', lake.file]);
    assert.equal(stage.code, 2, stage.all);
    assert.match(stage.all, /stage-pinned is not applicable to dry-lake/);
  } finally {
    lake.remove();
    interval.remove();
  }
});

test('a changed parity page changes the verdict for the same measurement', () => {
  const data = fixture('counterform');
  const dir = mkdtempSync(path.join(tmpdir(), 'proscenium-verify-site-page-'));
  const page = path.join(dir, 'site-parity.md');
  const text = readFileSync(PARITY, 'utf8').replace('at or under 2200 ms', 'at or under 1000 ms');
  writeFileSync(page, text, 'utf8');
  try {
    const strict = run(['--check', 'counterform', '--measurements', data.file, '--parity', page]);
    assert.equal(strict.code, 1, strict.all);
    assert.match(strict.all, /first unmet row: first-frame/);
    assert.match(strict.all, /2100 ms > 1000 ms/);
    const normal = run(['--check', 'counterform', '--measurements', data.file]);
    assert.equal(normal.code, 0, normal.all);
  } finally {
    data.remove();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--row runs exactly the named row', () => {
  const data = fixture('counterform', {
    rows: {
      'first-frame': undefined,
      accessibility: undefined,
    },
  });
  try {
    const one = run(['--check', 'counterform', '--row', 'bundle', '--measurements', data.file]);
    assert.equal(one.code, 0, one.all);
    assert.equal(one.stdout.includes('first-frame'), false, 'only the named row runs');
    const missing = run(['--check', 'counterform', '--row', 'accessibility', '--measurements', data.file]);
    assert.equal(missing.code, 1, missing.all);
    assert.match(missing.all, /first unmet row: accessibility/);
  } finally {
    data.remove();
  }
});

test('usage errors exit 2 and name the site or row', () => {
  assert.equal(run([]).code, 2);
  assert.equal(run(['--check', 'nonesuch']).code, 2);
  const data = fixture('counterform');
  try {
    const row = run(['--check', 'counterform', '--row', 'nonesuch', '--measurements', data.file]);
    assert.equal(row.code, 2, row.all);
    assert.match(row.all, /unknown row: nonesuch/);
    const notApplicable = run(['--check', 'counterform', '--row', 'audio', '--measurements', data.file]);
    assert.equal(notApplicable.code, 2, notApplicable.all);
    assert.match(notApplicable.all, /audio is not applicable to counterform/);
  } finally {
    data.remove();
  }
});
