// Dry Lake budget: first frame, idle p95 and the byte ceiling, asserted per
// route on the pinned GPU, with the low-tier sample and the compile-hitch
// attribution beside them. The report prints; the test gates.
//
//   node showcase/dry-lake/budget.mjs [path-to-measurements.json]

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROUTES = Object.freeze(['/showcase/dry-lake/index.html']);
export const CEILING_BYTES = 250000;
export const TARGETS = Object.freeze({
  firstFrameMs: 1600,
  idleP95Ms: 4,
  bundleBytes: CEILING_BYTES,
  cls: 0.1,
  inpMs: 200,
  over33: 0,
  over50: 0,
});

const SITE = path.dirname(fileURLToPath(import.meta.url));

const finiteOr = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

/** One row per route, plus the low-tier sample as its own row. */
export function budgetRows(record) {
  const rows = [];
  if (!record || typeof record !== 'object' || !record.rows) return rows;
  for (const route of ROUTES) {
    const rowsRecord = record.rows;
    const first = finiteOr(rowsRecord['first-frame']?.value);
    const idle = finiteOr(rowsRecord['idle-p95']?.value);
    const draw = finiteOr(rowsRecord['idle-p95']?.drawP95);
    const bytes = finiteOr(rowsRecord.bundle?.bytes);
    const cls = finiteOr(rowsRecord.cls?.value);
    const inp = finiteOr(rowsRecord.inp?.value);
    const over33 = finiteOr(rowsRecord['long-frames']?.over33);
    const over50 = finiteOr(rowsRecord['long-frames']?.over50);
    const checks = {
      firstFrame: first > 0 && first <= TARGETS.firstFrameMs,
      idle: idle >= 0 && idle <= TARGETS.idleP95Ms,
      bundle: bytes > 0 && bytes <= TARGETS.bundleBytes,
      cls: cls <= TARGETS.cls,
      inp: inp <= TARGETS.inpMs,
      longFrames: over33 === TARGETS.over33 && over50 === TARGETS.over50,
    };
    const ok = Object.values(checks).every(Boolean);
    rows.push({
      route,
      tier: 'high',
      dpr: finiteOr(record.environment?.viewport?.match(/DPR ([\d.]+)/)?.[1]),
      firstFrameMs: first,
      idleP95Ms: idle,
      drawP95Ms: draw,
      bundleBytes: bytes,
      cls,
      inpMs: inp,
      over33,
      over50,
      checks,
      ok,
    });
  }
  const low = record.samples?.lowTier;
  if (low) {
    const idle = finiteOr(low.idleP95);
    const draw = finiteOr(low.drawP95);
    rows.push({
      route: ROUTES[0],
      tier: 'low',
      dpr: finiteOr(low.dpr, 1),
      firstFrameMs: 0,
      idleP95Ms: idle,
      drawP95Ms: draw,
      bundleBytes: finiteOr(record.rows?.bundle?.bytes),
      cls: finiteOr(record.rows?.cls?.value),
      inpMs: finiteOr(record.rows?.inp?.value),
      over33: finiteOr(record.rows?.['long-frames']?.over33),
      over50: finiteOr(record.rows?.['long-frames']?.over50),
      checks: { idle: idle >= 0 && idle <= TARGETS.idleP95Ms, sampled: true },
      ok: idle >= 0 && idle <= TARGETS.idleP95Ms,
      sampled: true,
    });
  }
  return rows;
}

export function hitchRow(record) {
  const hitch = record?.samples?.hitch;
  if (!hitch) return null;
  return {
    renderer: hitch.renderer || record?.environment?.renderer || '',
    compileMs: finiteOr(hitch.compileMs),
    firstFrameMs: finiteOr(hitch.firstFrameMs),
    attributed: hitch.attributed || 'unattributed',
  };
}

/** The report a person reads: one line per route and tier, then the hitch. */
export function budgetReport(record) {
  const rows = budgetRows(record);
  const lines = [];
  lines.push('dry-lake budget  route by route');
  for (const row of rows) {
    lines.push(
      `  ${row.route}  tier ${row.tier}  DPR ${row.dpr || '?'}  first ${row.firstFrameMs || 'n/a'} ms  `
      + `idle ${row.idleP95Ms} ms  draw ${row.drawP95Ms} ms  ${row.bundleBytes} B  ${row.ok ? 'ok' : 'FAIL'}`,
    );
  }
  const hitch = hitchRow(record);
  if (hitch) {
    lines.push(`  hitch: compile ${hitch.compileMs} ms of a ${hitch.firstFrameMs} ms first frame, attributed ${hitch.attributed}`);
  } else {
    lines.push('  hitch: no attribution recorded');
  }
  const ok = rows.length > 0 && rows.every((row) => row.ok) && hitch !== null;
  lines.push(`  ${ok ? 'ok' : 'fail'} - ${rows.length} row(s), ceiling ${CEILING_BYTES} B`);
  return { ok, rows, lines };
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (invoked) {
  const file = process.argv[2] || path.join(SITE, 'measurements.json');
  if (!existsSync(file)) {
    console.error(`budget-dry-lake: no measurement at ${file}`);
    process.exit(1);
  }
  const report = budgetReport(JSON.parse(readFileSync(file, 'utf8')));
  console.log(report.lines.join('\n'));
  process.exitCode = report.ok ? 0 : 1;
}
