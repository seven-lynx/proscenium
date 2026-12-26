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
const BUNDLES = {
  showcase: 'showcase/dist/showcase.js',
  counterform: 'showcase/counterform/dist/counterform.js',
  'dry-lake': 'showcase/dry-lake/dist/dry-lake.js',
  interval: 'showcase/interval/dist/interval.js',
};

/** The bundle a fixture claims to have measured: the one this checkout would serve. */
function bundleSha256(site) {
  return createHash('sha256').update(readFileSync(path.join(ROOT, ...BUNDLES[site].split('/')))).digest('hex');
}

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
    lcp: { value: 1.9, unit: 's', page: 'twin', surfaces: { twin: { value: 1.9, unit: 's', page: 'twin' }, experience: { value: null, unit: 's', element: 'none', reason: 'a canvas is not an LCP candidate' } } },
    cls: { value: 0.05, page: 'twin', surfaces: { twin: { value: 0.05, page: 'twin' }, experience: { value: 0.05, page: 'experience' } } },
    inp: { value: 120, unit: 'ms' },
    'idle-p95': { value: 5.5, unit: 'ms' },
    'long-frames': { over33: 0, over50: 0, sampleSeconds: 5 },
    bundle: { bytes: 250000 },
    'asset-bytes': { beforeFirstFrame: 221280, fullyPaged: 237958 },
    'chapter-text-fallback': { pass: true, firstFramePages: 1, residentMaxBytes: 1048576, missingGlyphBoxes: 0, fallbackShown: true },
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

function fixture(site, { rows = {}, environment = {}, visual = null, reviewEnvironment = {} } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'proscenium-verify-site-'));
  const file = path.join(dir, 'measurements.json');
  writeFileSync(file, `${JSON.stringify({
    site,
    environment: {
      kind: 'pinned-gpu',
      renderer: 'NVIDIA GeForce RTX 3060 Ti',
      measuredAt: '2026-12-25T00:00:00.000Z',
      viewport: '1440x900 @ DPR 1.75',
      bundleSha256: bundleSha256(site),
      ...environment,
    },
    rows: measured(rows),
  }, null, 2)}\n`, 'utf8');
  const reviewFile = path.join(dir, 'review.json');
  writeFileSync(reviewFile, `${JSON.stringify({
    site,
    environment: {
      kind: 'pinned-gpu',
      renderer: 'NVIDIA GeForce RTX 3060 Ti',
      measuredAt: '2026-12-25T00:00:00.000Z',
      viewports: ['desktop', 'phone'],
      ...reviewEnvironment,
    },
    rows: visual ?? {
      'ink-structure': { pass: true, measured: 'ink 4.20-6.17%, edge 0 px', target: '1.5-14% ink, 0 edge' },
      'contrast-on-surface': { pass: true, measured: 'min 19.08:1', target: '>= 4.5:1' },
      'frame-pacing': { pass: true, measured: 'p95 17.1 ms, max 22.4 ms', target: '0 over 33 ms' },
      'canvas-visibility': { pass: true, measured: 'min 2.15% of viewport (10 states)', target: '>= 1.5% of viewport at 3:1' },
      'glyph-overlap': { pass: true, measured: '0 pair(s) across 10 states, worst 0.00%', target: 'no pair at or above 8% of the smaller cell' },
    },
    states: {},
    files: [],
  }, null, 2)}\n`, 'utf8');
  return { dir, file, reviewFile, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

const ascii = (text) => text.replace(/[^\x00-\x7f]/g, '');

test('the parity page carries the twenty-three rows and both columns', () => {
  const rows = parseParityTable(readFileSync(PARITY, 'utf8'));
  assert.equal(rows.length, 23, 'twenty-three target rows');
  assert.equal(rows[0].target, 'First interactive frame, mid-tier laptop, cold cache');
  assert.equal(rows[6].target, 'Ink structure');
  assert.equal(rows[7].target, 'Contrast on surface');
  assert.equal(rows[8].target, 'Canvas visibility');
  assert.equal(rows[9].target, 'Glyph overlap');
  assert.equal(rows[10].target, 'Frame pacing across transitions');
  assert.equal(rows[12].target, 'Asset bytes before first frame');
  assert.equal(rows[13].target, 'Chapter text fallback');
  assert.equal(rows[19].target, 'Audio');
  assert.equal(rows[20].target, 'Stage pinned');
  assert.equal(rows[21].target, 'Wheel steps');
  assert.equal(rows[22].target, 'Touch steps');
  assert.deepEqual(rows.map((row) => row.id), ROW_IDS);
  assert.match(rows[0].hybrid, /1600 ms/);
  assert.match(rows[0].canvas, /2200 ms/);
  assert.match(rows.find((row) => row.id === 'bundle').hybrid, /250 KB total/);
  assert.match(rows.find((row) => row.id === 'bundle').canvas, /260 KB total/);
  assert.match(rows[6].hybrid, /outer 1% band/);
  assert.match(rows[7].hybrid, /4\.5:1/);
  assert.match(rows[8].hybrid, /1\.5 percent/);
  assert.match(rows[9].hybrid, /not applicable/);
  assert.match(rows[9].canvas, /at or above 8 percent/);
  assert.match(rows[10].hybrid, /over 33 ms/);
  assert.match(rows.find((row) => row.id === 'stage-pinned').hybrid, /stage top constant/);
  assert.match(rows.find((row) => row.id === 'wheel-step').canvas, /at most 1/);
  assert.match(rows.find((row) => row.id === 'touch-step').canvas, /90 px or more/);
});

test('the checker reads a target from the page instead of a constant', () => {
  const text = readFileSync(PARITY, 'utf8');
  const rows = parseParityTable(text);
  const first = targetFor(rows[0], 'counterform');
  assert.deepEqual(first, { kind: 'time', value: 2200, unit: 'ms' });
  const bundle = targetFor(rows.find((row) => row.id === 'bundle'), 'counterform');
  assert.deepEqual(bundle, { kind: 'bytes', bytes: 260000 });
  const hybridBundle = targetFor(rows.find((row) => row.id === 'bundle'), 'dry-lake');
  assert.deepEqual(hybridBundle, { kind: 'bytes', bytes: 250000 });
  const longFrames = targetFor(rows.find((row) => row.id === 'long-frames'), 'counterform');
  assert.deepEqual(longFrames, { kind: 'long', over33: 33, over50: 50 });
  const ink = targetFor(rows.find((row) => row.id === 'ink-structure'), 'counterform');
  assert.deepEqual(ink, { kind: 'visual', id: 'ink-structure' });
});

test('a counterform fixture at the bar exits 0 and prints values against targets', () => {
  const data = fixture('counterform');
  try {
    const result = run(['--check', 'counterform', '--measurements', data.file, '--review', data.reviewFile]);
    assert.equal(result.code, 0, result.all);
    assert.match(result.stdout, /first-frame\s+2100 ms\s+<= 2200 ms\s+ok/);
    assert.match(result.stdout, /bundle\s+250000 B\s+<= 260000 B\s+ok/);
    assert.match(result.stdout, /ok - verify-site --check counterform \(21 rows\)/);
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
    const result = run(['--check', 'counterform', '--measurements', data.file, '--review', data.reviewFile]);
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
    const result = run(['--check', 'counterform', '--measurements', data.file, '--review', data.reviewFile]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /first unmet row: first-frame/);
    assert.match(result.all, /software GL is not a performance number/);
    const bytes = run(['--check', 'counterform', '--row', 'bundle', '--measurements', data.file, '--review', data.reviewFile]);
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
    const strict = run(['--check', 'counterform', '--measurements', data.file, '--review', data.reviewFile, '--parity', page]);
    assert.equal(strict.code, 1, strict.all);
    assert.match(strict.all, /first unmet row: first-frame/);
    assert.match(strict.all, /2100 ms > 1000 ms/);
    const normal = run(['--check', 'counterform', '--measurements', data.file, '--review', data.reviewFile]);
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
    const one = run(['--check', 'counterform', '--row', 'bundle', '--measurements', data.file, '--review', data.reviewFile]);
    assert.equal(one.code, 0, one.all);
    assert.equal(one.stdout.includes('first-frame'), false, 'only the named row runs');
    const missing = run(['--check', 'counterform', '--row', 'accessibility', '--measurements', data.file, '--review', data.reviewFile]);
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
    const row = run(['--check', 'counterform', '--row', 'nonesuch', '--measurements', data.file, '--review', data.reviewFile]);
    assert.equal(row.code, 2, row.all);
    assert.match(row.all, /unknown row: nonesuch/);
    const notApplicable = run(['--check', 'counterform', '--row', 'audio', '--measurements', data.file, '--review', data.reviewFile]);
    assert.equal(notApplicable.code, 2, notApplicable.all);
    assert.match(notApplicable.all, /audio is not applicable to counterform/);
  } finally {
    data.remove();
  }
});


test('the three pixel rows read the review record, not the measurement record', () => {
  // A fixture at the bar passes all three when the review record says so.
  const good = fixture('counterform');
  try {
    for (const id of ['ink-structure', 'contrast-on-surface', 'frame-pacing']) {
      const result = run(['--check', 'counterform', '--row', id, '--measurements', good.file, '--review', good.reviewFile]);
      assert.equal(result.code, 0, `${id}: ${result.all}`);
      assert.match(result.stdout, new RegExp(`${id}\\b`));
    }
    // No review row for the id: the row is missing, and the missing row is named.
    const noRow = fixture('counterform', { visual: { 'ink-structure': { pass: true, measured: 'x' } } });
    try {
      const result = run(['--check', 'counterform', '--row', 'contrast-on-surface', '--measurements', noRow.file, '--review', noRow.reviewFile]);
      assert.equal(result.code, 1, result.all);
      assert.match(result.all, /contrast-on-surface row in the review record/);
    } finally {
      noRow.remove();
    }
    // A review record taken on a software renderer is refused, and the refusal says why.
    const softwareReview = fixture('counterform', { reviewEnvironment: { kind: 'software-gl' } });
    try {
      const result = run(['--check', 'counterform', '--row', 'frame-pacing', '--measurements', softwareReview.file, '--review', softwareReview.reviewFile]);
      assert.equal(result.code, 1, result.all);
      assert.match(result.all, /software renderer is never a measurement/);
    } finally {
      softwareReview.remove();
    }
    // A failing row names its measured value and its own detail.
    const red = fixture('counterform', {
      visual: {
        'ink-structure': { pass: false, measured: 'ink 0.80-5.42%, edge 1984 px', detail: '1984 px of ink on the frame edge (826 right, 0 bottom)' },
        'contrast-on-surface': { pass: true, measured: 'min 19.08:1' },
        'frame-pacing': { pass: true, measured: 'p95 17.1 ms' },
      },
    });
    try {
      const result = run(['--check', 'counterform', '--row', 'ink-structure', '--measurements', red.file, '--review', red.reviewFile]);
      assert.equal(result.code, 1, result.all);
      assert.match(result.all, /edge 1984 px/);
      assert.match(result.all, /826 right/);
    } finally {
      red.remove();
    }
  } finally {
    good.remove();
  }
});

test('the pixel rows are carried by a page that ships a capture set', () => {
  // Dry Lake and Interval do not carry them yet, and the page says so rather than the checker
  // passing them by accident.
  const page = readFileSync(PARITY, 'utf8');
  assert.match(page, /Counterform carries all three today/);
  assert.match(page, /Counterform carries canvas-visibility/);
  const lake = fixture('dry-lake', { rows: { 'first-frame': { value: 1500, unit: 'ms' }, 'idle-p95': { value: 3.5, unit: 'ms' }, 'reduced-motion': { pass: true, idleRaf: 0, staticFrames: 1, travel: false } } });
  try {
    const result = run(['--check', 'dry-lake', '--measurements', lake.file]);
    assert.equal(result.code, 0, result.all);
    assert.equal(/ink-structure/.test(result.stdout), false, 'no pixel row is printed for a site that does not carry it');
  } finally {
    lake.remove();
  }
});

test('the asset row reads two ceilings from the page and the paging rule from the record', () => {
  const rows = parseParityTable(readFileSync(PARITY, 'utf8'));
  const asset = rows.find((row) => row.id === 'asset-bytes');
  assert.ok(asset, 'the asset row is on the page');
  assert.deepEqual(targetFor(asset, 'counterform'), { kind: 'assets', before: 1500000, fully: 9000000 });
  const page = readFileSync(PARITY, 'utf8');
  assert.match(page, /260 KB above is a code ceiling/);
  assert.match(page, /at most one atlas page/);
  assert.match(page, /never to blank and never to a missing-glyph box/);
  assert.match(page, /5\.6 s/);

  const atBar = fixture('counterform');
  try {
    const pass = run(['--check', 'counterform', '--row', 'asset-bytes', '--measurements', atBar.file, '--review', atBar.reviewFile]);
    assert.equal(pass.code, 0, pass.all);
    assert.match(pass.stdout, /221280 B before frame, 237958 B paged/);
    assert.match(pass.stdout, /<= 1500000 B before frame, <= 9000000 B paged/);

    const heavy = fixture('counterform', { rows: { 'asset-bytes': { beforeFirstFrame: 4194304, fullyPaged: 14000000 } } });
    try {
      const fail = run(['--check', 'counterform', '--row', 'asset-bytes', '--measurements', heavy.file, '--review', heavy.reviewFile]);
      assert.equal(fail.code, 1, fail.all);
      assert.match(fail.all, /4194304 B before first frame > 1500000 B/);
    } finally {
      heavy.remove();
    }

    const noText = fixture('counterform', { rows: { 'chapter-text-fallback': { pass: false, firstFramePages: 1, residentMaxBytes: 1048576, missingGlyphBoxes: 12, fallbackShown: false } } });
    try {
      const fail = run(['--check', 'counterform', '--row', 'chapter-text-fallback', '--measurements', noText.file, '--review', noText.reviewFile]);
      assert.equal(fail.code, 1, fail.all);
      assert.match(fail.all, /evidence record does not meet the row/);
    } finally {
      noText.remove();
    }
  } finally {
    atBar.remove();
  }
});

test('the two blind rows are re-scoped to both surfaces on the canvas column', () => {
  // A record whose only LCP sample is the twin fails: 64 ms describes the static page a minority
  // of readers sees, and research 18 section 8 item 2 is the reason the row now refuses it.
  const twinOnly = fixture('counterform', { rows: { lcp: { value: 0.064, unit: 's', page: 'twin' } } });
  try {
    const result = run(['--check', 'counterform', '--row', 'lcp', '--measurements', twinOnly.file, '--review', twinOnly.reviewFile]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /sampled on the twin only/);
  } finally {
    twinOnly.remove();
  }
  // Neither surface measured, but the record says so: it passes, because a canvas emits no
  // candidate and the row states that fact rather than inventing a number.
  const none = fixture('counterform', {
    rows: { lcp: { value: 0.064, unit: 's', page: 'twin', surfaces: { twin: { value: 0.064, unit: 's' }, experience: { value: null, element: 'none' } } } },
  });
  try {
    const result = run(['--check', 'counterform', '--row', 'lcp', '--measurements', none.file, '--review', none.reviewFile]);
    assert.equal(result.code, 0, result.all);
  } finally {
    none.remove();
  }
  // A hybrid site's document is the page, so the same shape is not asked of it.
  const lake = fixture('dry-lake', {
    rows: {
      'first-frame': { value: 1500, unit: 'ms' },
      'idle-p95': { value: 3.5, unit: 'ms' },
      'reduced-motion': { pass: true, idleRaf: 0, staticFrames: 1, travel: false },
      lcp: { value: 0.27, unit: 's', page: 'document', element: 'p "..."' },
      cls: { value: 0, page: 'document' },
    },
  });
  try {
    const result = run(['--check', 'dry-lake', '--measurements', lake.file]);
    assert.equal(result.code, 0, result.all);
  } finally {
    lake.remove();
  }
});

test('the long-frames row says where it sampled', () => {
  const data = fixture('counterform', { rows: { 'long-frames': { over33: 0, over50: 0, sampleSeconds: 2, acrossTransition: true } } });
  try {
    const result = run(['--check', 'counterform', '--row', 'long-frames', '--measurements', data.file, '--review', data.reviewFile]);
    assert.equal(result.code, 0, result.all);
  } finally {
    data.remove();
  }
  const idle = fixture('counterform', { rows: { 'long-frames': { over33: 2, over50: 0, sampleSeconds: 2, acrossTransition: true } } });
  try {
    const result = run(['--check', 'counterform', '--row', 'long-frames', '--measurements', idle.file, '--review', idle.reviewFile]);
    assert.equal(result.code, 1, result.all);
    assert.match(result.all, /2 over 33 ms/);
  } finally {
    idle.remove();
  }
});
