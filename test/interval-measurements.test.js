import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const RECORD = path.join(ROOT, 'showcase', 'interval', 'measurements.json');
const TOOL = path.join(ROOT, 'tools', 'verify-site.mjs');

const record = JSON.parse(readFileSync(RECORD, 'utf8'));
const TIMED = ['first-frame', 'lcp', 'cls', 'inp', 'idle-p95', 'long-frames', 'memory'];

test('the record is one pinned-GPU run with a renderer, a viewport and a bundle hash', () => {
  assert.equal(record.site, 'interval');
  assert.equal(record.environment.kind, 'pinned-gpu');
  assert.ok(record.environment.renderer.length > 10);
  assert.equal(/swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|warp/i.test(record.environment.renderer), false);
  assert.equal(record.environment.viewport, '1440x900 @ DPR 1.75');
  assert.match(record.environment.measuredAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.match(record.environment.bundleSha256, /^[0-9a-f]{64}$/);
});

test('all twelve rows are present and every timed row carries the renderer string', () => {
  const expected = ['first-frame', 'lcp', 'cls', 'inp', 'idle-p95', 'long-frames', 'bundle',
    'accessibility', 'reduced-motion', 'tier-fallback', 'memory', 'audio'];
  assert.deepEqual(Object.keys(record.rows).sort(), [...expected].sort());
  for (const id of TIMED) {
    assert.equal(typeof record.rows[id].renderer, 'string', `${id} has no renderer`);
    assert.ok(record.rows[id].renderer.length > 10, `${id} renderer is empty`);
  }
});

test('the numbers are at the bar, not merely present', () => {
  assert.ok(record.rows['first-frame'].value <= 1600);
  assert.ok(record.rows.lcp.value <= 2.5);
  assert.ok(record.rows.cls.value <= 0.1);
  assert.ok(record.rows.inp.value <= 200);
  assert.ok(record.rows['idle-p95'].value <= 4);
  assert.equal(record.rows['long-frames'].over33, 0);
  assert.equal(record.rows['long-frames'].over50, 0);
  assert.ok(record.rows.bundle.bytes <= 250000);
  assert.equal(record.rows.accessibility.axe.critical, 0);
  assert.equal(record.rows.accessibility.axe.serious, 0);
  assert.equal(record.rows.accessibility.keyboardParity, true);
  assert.equal(record.rows.accessibility.targets44, true);
  assert.equal(record.rows['reduced-motion'].idleRaf, 0);
  assert.ok(record.rows['reduced-motion'].staticFrames >= 1);
  assert.equal(record.rows['tier-fallback'].redirect, false);
  assert.ok(record.rows['tier-fallback'].canvas === 0);
  assert.equal(record.rows.memory.minutes, 10);
  assert.equal(record.rows.memory.pass, true);
  assert.equal(record.rows.audio.audioContextBeforeGesture, false);
  assert.equal(record.rows.audio.muteAriaPressed, true);
});

test('the checker reads the record as twelve green rows', () => {
  const result = spawnSync(process.execPath, [TOOL, '--check', 'interval'], {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /ok - verify-site --check interval \(12 rows\)/);
  assert.match(result.stdout, /first-frame\s+\d/);
  assert.equal(result.stdout.replace(/[^\x00-\x7f]/g, ''), result.stdout);
});
