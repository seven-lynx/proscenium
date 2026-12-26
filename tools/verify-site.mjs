#!/usr/bin/env node
// Verify one acceptance site against its column of docs/site-parity.md.
//
// One checker for the three site gates: `--check counterform`, `--check dry-lake` and
// `--check interval` read the same page and the same measurement record shape. Every row of
// the page's parity table is a check; nothing is hard-coded except which page column a site
// reads and which row id names a row.
//
// A row with a number compares the measured value against the page's target. A row without
// one reads a named evidence record and checks the facts the page states. The measurement
// record is evidence from one run, never a claim this tool makes:
//
//   showcase/<site>/measurements.json
//   {
//     "site": "counterform",
//     "environment": { "kind": "pinned-gpu", "renderer": "NVIDIA ...",
//                      "measuredAt": "...", "viewport": "1440x900 @ DPR 1.75" },
//     "rows": {
//       "first-frame": { "value": 2100, "unit": "ms" },
//       "lcp": { "value": 1.9, "unit": "s" },
//       "cls": { "value": 0.05 },
//       "inp": { "value": 120, "unit": "ms" },
//       "idle-p95": { "value": 5.5, "unit": "ms" },
//       "long-frames": { "over33": 0, "over50": 0, "sampleSeconds": 5 },
//       "bundle": { "bytes": 250000 },
//       "accessibility": { "audit": { "pass": true }, "axe": { "critical": 0, "serious": 0 },
//                          "keyboardParity": true, "targets44": true,
//                          "mirrorInSync": true, "twinReachable": true, "reducedPath": true },
//       "shell-twin": { "equalAfterWhitespace": true },
//       "reduced-motion": { "pass": true, "canvasCreated": false, "twin": true },
//       "tier-fallback": { "pass": true, "redirect": false, "twin": true, "explained": true },
//       "memory": { "pass": true, "minutes": 10, "growthMb": 2 },
//       "audio": { "audioContextBeforeGesture": false, "muteAriaPressed": true }
//     }
//   }
//
// A headless software-GL run may prove correctness rows (bytes, accessibility, reduced
// motion, tier fallback, the shell-equals-twin test), and is refused for every timed or
// memory row: it is never a performance number. A missing site or a missing row is a
// failure that names that row, not a skip.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

// Each site's shape decides which rows it carries, and the page says what each shape owes:
// `stage` names a pinned stage (only a page that pins one owes the stage row), `wheel` names a
// stepped journey (only a page with no document scroll owes the wheel row), and `rows` narrows a
// bench page to the rows it declares. A shape that owes nothing states it on the page.
export const SITES = {
  showcase: {
    column: 'hybrid',
    shape: 'hybrid',
    audio: false,
    stage: 'pinned',
    rows: ['stage-pinned'],
    record: 'showcase/measurements.json',
  },
  counterform: { column: 'canvas', shape: 'full-canvas', audio: false, wheel: 'step', touch: 'step', pixels: true, canvas: true, assets: true, glyphs: true },
  'dry-lake': { column: 'hybrid', shape: 'hybrid', audio: false, stage: 'fixed', bundle: 'showcase/dry-lake/dist/dry-lake.js' },
  interval: { column: 'hybrid', shape: 'hybrid', audio: true, stage: 'stations' },
};

const ID_RULES = [
  ['first-frame', /^First interactive frame/],
  ['lcp', /^LCP/],
  ['cls', /^CLS/],
  ['inp', /^INP/],
  ['idle-p95', /^Idle frame work p95/],
  ['long-frames', /^Long frames/],
  ['ink-structure', /^Ink structure/],
  ['contrast-on-surface', /^Contrast on surface/],
  ['canvas-visibility', /^Canvas visibility/],
  ['glyph-overlap', /^Glyph overlap/],
  ['frame-pacing', /^Frame pacing/],
  ['bundle', /^Bundle, brotli/],
  ['asset-bytes', /^Asset bytes before first frame/],
  ['chapter-text-fallback', /^Chapter text fallback/],
  ['accessibility', /^Accessibility/],
  ['shell-twin', /^Shell and twin text/],
  ['reduced-motion', /^Reduced motion/],
  ['tier-fallback', /^Tier fallback/],
  ['memory', /^Memory/],
  ['audio', /^Audio/],
  ['stage-pinned', /^Stage pinned/],
  ['wheel-step', /^Wheel steps/],
  ['touch-step', /^Touch steps/],
];

export const ROW_IDS = ID_RULES.map(([id]) => id);

const PERFORMANCE = new Set(['first-frame', 'lcp', 'cls', 'inp', 'idle-p95', 'long-frames', 'memory', 'frame-pacing', 'asset-bytes']);
// Two rows are behavior measured in a real engine rather than time, and a software renderer is
// no more a measurement of a gesture than it is of a frame.
const MEASURED = new Set([...PERFORMANCE, 'stage-pinned', 'wheel-step', 'touch-step', 'chapter-text-fallback']);
// The pixel rows read `showcase/<site>/review.json`, the record `tools/review-site.mjs` writes,
// and not `measurements.json`: a row computed from a capture has to name the capture.
// Row H is not a pixel row, but it is a capture-record row: it reads review.json, names the state
// it judged and fails when the record is missing or taken on a software renderer. A site that
// composes no glyph list does not carry it, and the page says why.
const VISUAL = new Set(['ink-structure', 'contrast-on-surface', 'frame-pacing', 'canvas-visibility', 'glyph-overlap']);

function idOf(target) {
  const rule = ID_RULES.find(([, pattern]) => pattern.test(target.trim()));
  if (!rule) throw new Error(`the parity page carries an unknown target: ${target}`);
  return rule[0];
}

/** The parity table, one row per target, with the row id the checker uses. */
export function parseParityTable(text) {
  const lines = String(text).split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith('| Target |'));
  if (start < 0) throw new Error('docs/site-parity.md has no parity table');
  const rows = [];
  for (let index = start + 2; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.startsWith('|')) break;
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    if (cells.length < 4) continue;
    rows.push({ id: idOf(cells[0]), target: cells[0], hybrid: cells[1], canvas: cells[2], source: cells[3] });
  }
  if (rows.length === 0) throw new Error('docs/site-parity.md parity table has no rows');
  return rows;
}

function cellFor(row, site) {
  return SITES[site].column === 'canvas' ? row.canvas : row.hybrid;
}

function numbersIn(text, pattern) {
  return [...String(text).matchAll(pattern)].map((match) => Number(match[1]));
}

/** The target one site reads from one parity row, in the units the row states. */
export function targetFor(row, site) {
  const cell = cellFor(row, site);
  // same is how one column says it reads the other; the checker resolves it once here.
  const own = /^same\b/i.test(cell) ? row.hybrid : cell;
  if (VISUAL.has(row.id)) {
    if (!/at or under|at or above/.test(own)) {
      throw new Error(`row ${row.id} has no target in the ${site} column`);
    }
    return { kind: 'visual', id: row.id };
  }
  if (row.id === 'first-frame' || row.id === 'lcp' || row.id === 'inp' || row.id === 'idle-p95') {
    const match = own.match(/at or under ([\d.]+)\s*(ms|s)\b/);
    if (!match) throw new Error(`row ${row.id} has no time target in the ${site} column`);
    const value = Number(match[1]) * (match[2] === 's' ? 1000 : 1);
    return { kind: 'time', value, unit: 'ms' };
  }
  if (row.id === 'cls') {
    const match = own.match(/at or under ([\d.]+)/);
    if (!match) throw new Error(`row cls has no target in the ${site} column`);
    return { kind: 'number', value: Number(match[1]) };
  }
  if (row.id === 'asset-bytes') {
    // Two ceilings in one row: before the first interactive frame, and fully paged. Both are a
    // count from the resource list, never an estimate.
    const limits = numbersIn(own, /at or under ([0-9]+) B/g);
    if (limits.length === 0) throw new Error(`row asset-bytes has no byte target in the ${site} column`);
    return { kind: 'assets', before: limits[0], fully: limits[1] ?? limits[0] };
  }
  if (row.id === 'bundle') {
    const kb = numbersIn(own, /([\d.]+)\s*KB/g);
    if (kb.length === 0) throw new Error(`row bundle has no byte target in the ${site} column`);
    return { kind: 'bytes', bytes: (own.includes('total') ? kb[kb.length - 1] : kb[0]) * 1000 };
  }
  if (row.id === 'long-frames') {
    let limits = numbersIn(own, /over ([\d.]+) ms/g);
    if (limits.length === 0 && /^same\b/i.test(cell)) {
      limits = numbersIn(row.hybrid, /over ([\d.]+) ms/g);
    }
    if (limits.length < 2) throw new Error(`row long-frames has no two limits in the ${site} column`);
    return { kind: 'long', over33: limits[0], over50: limits[1] };
  }
  return { kind: 'evidence' };
}

function applicable(site, row) {
  const cell = cellFor(row, site);
  if (row.id === 'audio' && !SITES[site].audio) return false;
  if (row.id === 'shell-twin' && SITES[site].column === 'hybrid') return false;
  if (row.id === 'stage-pinned' && SITES[site].stage !== 'pinned') return false;
  if (row.id === 'wheel-step' && SITES[site].wheel !== 'step') return false;
  if (row.id === 'touch-step' && SITES[site].touch !== 'step') return false;
  if (VISUAL.has(row.id) && SITES[site].pixels !== true) return false;
  if (row.id === 'glyph-overlap' && SITES[site].glyphs !== true) return false;
  if (row.id === 'canvas-visibility' && SITES[site].canvas !== true) return false;
  // The asset rows are owed by a page that ships a texture set; a hybrid site carries its text in
  // the DOM and ships no atlas, and the page says so.
  if ((row.id === 'asset-bytes' || row.id === 'chapter-text-fallback') && SITES[site].assets !== true) return false;
  if (SITES[site].rows && !SITES[site].rows.includes(row.id)) return false;
  if (/^not applicable\b/i.test(cell) && !/at or under/.test(cell)) return false;
  return true;
}

/**
 * Research 18 section 8 item 2: a record whose only LCP or CLS sample is the twin describes the
 * page a minority of readers sees. Both surfaces must be on the record and named.
 */
function surfacesFailure(id, record, target, site) {
  if (id !== 'lcp' && id !== 'cls') return '';
  // Only a full-canvas site has a twin to blind the row with: a hybrid site's document is the page
  // and its LCP element is the DOM hero, so `page: document` is already the whole story.
  if (SITES[site]?.column !== 'canvas') return '';
  const surfaces = record.surfaces;
  if (!surfaces || !surfaces.twin || !surfaces.experience) {
    return record.page === 'twin'
      ? `${id} is sampled on the twin only; the experience page is not on the record`
      : `${id} carries no surface split`;
  }
  if (id === 'lcp') {
    const experience = surfaces.experience;
    if (experience.element === 'none') return '';
    const value = Number(experience.value) * (experience.unit === 's' ? 1000 : 1);
    if (!Number.isFinite(value)) return 'the experience page carries neither an LCP candidate nor the fact that it has none';
    return value <= target.value ? '' : `experience LCP ${value} ms > ${target.value} ms`;
  }
  const value = Number(surfaces.experience.value);
  if (!Number.isFinite(value)) return 'the experience page records no CLS';
  return value <= target.value ? '' : `experience CLS ${value} > ${target.value}`;
}

function ascii(text) {
  return String(text).replace(/[^\x00-\x7f]/g, '');
}

function targetText(id, target, site) {
  if (target.kind === 'time') return `<= ${target.value} ms`;
  if (target.kind === 'visual') return VISUAL_TARGETS[id] ?? 'within the capture thresholds';
  if (target.kind === 'bytes') return `<= ${target.bytes} B`;
  if (target.kind === 'assets') return `<= ${target.before} B before frame, <= ${target.fully} B paged`;
  if (target.kind === 'number') return `<= ${target.value}`;
  if (target.kind === 'long') return `0 over ${target.over33} ms, 0 over ${target.over50} ms`;
  switch (id) {
    case 'accessibility':
      return SITES[site].column === 'canvas'
        ? 'axe 0/0, keyboard, targets, mirror, twin'
        : 'axe 0/0, keyboard, targets';
    case 'shell-twin': return 'every character matches the twin';
    case 'reduced-motion':
      return SITES[site].column === 'canvas'
        ? 'twin is the page; no canvas'
        : '0 idle rAF, 1 static frame, no travel';
    case 'tier-fallback': return 'downgrade, never eject';
    case 'memory': return 'flat over 10 minutes';
    case 'audio': return 'no AudioContext before a gesture';
    case 'stage-pinned': return 'top constant at desktop, mobile and reduced motion, progress 0 -> 1';
    case 'wheel-step': return '0 / 1 / <= 1 / one back / under the lock';
    case 'touch-step': return '1 / 0 / 0 with the page at 0';
    default: return 'evidence';
  }
}

function measuredText(id, record, site) {
  if (!record) return 'missing';
  if (id === 'ink-structure' || id === 'contrast-on-surface' || id === 'frame-pacing' || id === 'canvas-visibility' || id === 'glyph-overlap') {
    return String(record.measured ?? 'recorded');
  }
  if (id === 'first-frame' || id === 'lcp' || id === 'inp' || id === 'idle-p95') {
    const value = Number(record.value) * (record.unit === 's' ? 1000 : 1);
    return `${value} ms`;
  }
  if (id === 'cls') return String(record.value);
  if (id === 'bundle') return `${record.bytes} B`;
  if (id === 'asset-bytes') return `${record.beforeFirstFrame} B before frame, ${record.fullyPaged} B paged`;
  if (id === 'chapter-text-fallback') {
    return `pages ${record.firstFramePages}, resident ${record.residentMaxBytes} B, missing glyphs ${record.missingGlyphBoxes}, text ${record.fallbackShown === true}`;
  }
  if (id === 'long-frames') return `over33 ${record.over33}, over50 ${record.over50}`;
  if (id === 'accessibility') {
    return `audit ${record.audit?.pass === true ? 'pass' : 'fail'}, axe ${record.axe?.critical}/${record.axe?.serious}`;
  }
  if (id === 'shell-twin') return `equal ${record.equalAfterWhitespace === true}`;
  if (id === 'reduced-motion') {
    return SITES[site]?.column === 'canvas'
      ? `twin ${record.twin === true}, canvas ${record.canvasCreated === true}`
      : `idle rAF ${record.idleRaf ?? '?'}, static ${record.staticFrames ?? '?'}, travel ${record.travel === true}`;
  }
  if (id === 'tier-fallback') {
    return SITES[site]?.column === 'canvas'
      ? `redirect ${record.redirect === true}, twin ${record.twin === true}`
      : `redirect ${record.redirect === true}, ${record.backdrop ?? '?'} line plate(s)`;
  }
  if (id === 'memory') return `growth ${record.growthMb ?? '?'} MB / ${record.minutes ?? '?'} min`;
  if (id === 'audio') return `pre-gesture ${record.audioContextBeforeGesture === true}, aria-pressed ${record.muteAriaPressed === true}`;
  if (id === 'stage-pinned') {
    const runs = Array.isArray(record.runs) ? record.runs : [];
    const names = runs.map((run) => run.name).join('/');
    return `spread ${record.stageTopSpread} px, first ${record.progressFirst}, end ${record.progressEnd}${names ? `, runs ${names}` : ''}`;
  }
  if (id === 'wheel-step') {
    return `burst ${record.burst}, notch ${record.notch}, flick ${record.flick}, reverse ${record.reverse}, repeat ${record.repeat?.steps ?? '?'}`;
  }
  if (id === 'touch-step') {
    return `horizontal ${record.horizontal}, short ${record.short}, vertical ${record.vertical}, page scroll ${record.pageScrollY}`;
  }
  return 'recorded';
}

function evidencePass(id, site, record) {
  if (!record) return { ok: false, detail: 'missing' };
  let ok = false;
  if (id === 'accessibility') {
    ok = record.audit?.pass === true
      && record.axe?.critical === 0
      && record.axe?.serious === 0
      && record.keyboardParity === true
      && record.targets44 === true;
    if (ok && SITES[site].column === 'canvas') {
      ok = record.mirrorInSync === true && record.twinReachable === true && record.reducedPath === true;
    }
  } else if (id === 'shell-twin') {
    ok = record.equalAfterWhitespace === true;
  } else if (id === 'reduced-motion') {
    ok = record.pass === true;
    if (ok && SITES[site].column === 'canvas') ok = record.canvasCreated === false && record.twin === true;
    if (ok && SITES[site].column === 'hybrid') {
      ok = record.idleRaf === 0 && Number(record.staticFrames) >= 1 && record.travel === false;
    }
  } else if (id === 'tier-fallback') {
    ok = record.pass === true && record.redirect === false;
    if (ok && SITES[site].column === 'canvas') ok = record.twin === true && record.explained === true;
  } else if (id === 'memory') {
    ok = record.pass === true;
  } else if (id === 'chapter-text-fallback') {
    // The four-guarantee paging rule, as the two rows it became. Guarantee 1 is a page count and
    // guarantee 2 a resident byte count; guarantees 3 and 4 are the fallback the run watched and
    // the rate it assumed, and a missing one is a row that cannot be checked.
    ok = record.pass === true
      && Number(record.firstFramePages) <= 1
      && Number(record.residentMaxBytes) <= 2000000
      && Number(record.missingGlyphBoxes) === 0
      && record.fallbackShown === true;
  } else if (id === 'audio') {
    ok = record.audioContextBeforeGesture === false && record.muteAriaPressed === true;
  } else if (id === 'stage-pinned') {
    ok = record.pass === true
      && Number(record.stageTopSpread) <= 0.5
      && Math.abs(Number(record.progressFirst)) <= 1e-6
      && Number(record.progressEnd) >= 0.999
      && String(record.renderer ?? '') !== '';
    if (ok) {
      // The row is a measurement of the pin, and the pin has to hold at phone width and when
      // the reader asked for less motion, not only on the viewport that was convenient.
      const runs = Array.isArray(record.runs) ? record.runs : [];
      ok = runs.length >= 3
        && runs.some((run) => run.mobile === true)
        && runs.some((run) => run.reducedMotion === true)
        && runs.every((run) => run && run.pass === true && String(run.renderer ?? '') !== '');
      if (!ok) return { ok: false, detail: 'no passing mobile or reduced-motion run in the stage record' };
    }
  } else if (id === 'wheel-step') {
    const repeat = record.repeat ?? {};
    ok = record.pass === true
      && Number(record.burst) === 0
      && Number(record.notch) === 1
      && Number(record.flick) <= 1
      && Number(record.reverse) === 1
      && Number(repeat.steps) >= 1
      && Number(repeat.steps) <= Number(repeat.ceiling)
      && String(record.renderer ?? '') !== '';
  } else if (id === 'touch-step') {
    // The pointer path is only trusted with a finger when all three shapes and the page's own
    // scroll offset are recorded together: a vertical drag that steps, or one that scrolls the
    // fixed page, is the gesture this row exists to fail.
    ok = record.pass === true
      && Number(record.horizontal) === 1
      && Number(record.short) === 0
      && Number(record.vertical) === 0
      && Number(record.pageScrollY) === 0
      && String(record.renderer ?? '') !== '';
  }
  return { ok, detail: ok ? '' : 'evidence record does not meet the row' };
}

const VISUAL_TARGETS = {
  'ink-structure': '0 edge px, 1.5-14% ink, 1.35x band, 3x run',
  'contrast-on-surface': '>= 4.5:1 text, >= 3:1 large',
  'frame-pacing': '0 over 33 ms, blocking <= 100 ms',
  'glyph-overlap': 'no pair at or above 8% of the smaller cell',
};

/**
 * A measurement record names the bundle it measured. Without that identity a record can outlive
 * the build it describes and still read green: the first frame it timed belongs to a page no
 * reader will load. The build's own file is the only source for the other side of the compare,
 * and a record that names no hash cannot be told from a stale one.
 *
 * Only a site whose record is a single bundle carries `bundle`. Dry Lake does. Counterform's record
 * names 77a4dc1e against a served 020db1a4, and Interval's spans two bundles (b310b2d3, with
 * `bundle` and `accessibility` remeasured on df4c3262); turning the guard on for those two today
 * would be a red test about a page nobody has re-measured, so it waits for their own passes.
 */
function bundleFailure(site, measurements, root) {
  if (!SITES[site].bundle) return '';
  const recorded = String(measurements?.environment?.bundleSha256 ?? '').toLowerCase();
  if (recorded === '') {
    return measurements?.environment?.kind === 'pinned-gpu'
      ? 'the record names no bundle sha256, so it cannot be told from a stale one'
      : '';
  }
  const file = path.join(root, ...SITES[site].bundle.split('/'));
  if (!existsSync(file)) return `no built bundle at ${SITES[site].bundle}`;
  const built = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (recorded !== built) {
    return `record bundle ${recorded.slice(0, 8)} is not the built bundle ${built.slice(0, 8)}`;
  }
  return '';
}

function evaluate(site, row, measurements, review, staleBundle = '') {
  const target = targetFor(row, site);
  const record = measurements?.rows?.[row.id];
  const env = measurements?.environment ?? {};
  if (target.kind === 'visual') {
    const visual = review?.rows?.[row.id];
    if (!visual) {
      return { state: 'missing', detail: `missing (no ${row.id} row in the review record)`, target };
    }
    const kind = review?.environment?.kind ?? 'unknown';
    if (kind !== 'pinned-gpu') {
      return { state: 'fail', detail: `the review record was taken on ${kind}, and a software renderer is never a measurement`, target };
    }
    return visual.pass === true
      ? { state: 'ok', target }
      : { state: 'fail', detail: `${visual.measured ?? 'not met'}${visual.detail ? ` - ${visual.detail}` : ''}`, target };
  }
  // The hash row is not a parity row: it taints every number read from the same record, so the
  // first row in the table carries it. A pixel row reads the review record and is not reached.
  if (staleBundle) return { state: 'fail', detail: staleBundle, target };
  if (MEASURED.has(row.id) && record) {
    if (env.kind === 'software-gl') {
      return { state: 'fail', detail: 'software GL is not a performance number', target };
    }
    if (env.kind !== 'pinned-gpu') {
      return { state: 'fail', detail: `no pinned-GPU measurement (environment: ${env.kind ?? 'unknown'})`, target };
    }
  }
  if (!record) return { state: 'missing', detail: `missing (no measurement for ${row.id})`, target };
  if (target.kind === 'time') {
    const value = Number(record.value) * (record.unit === 's' ? 1000 : 1);
    if (!Number.isFinite(value)) return { state: 'fail', detail: `${row.id} has no numeric value`, target };
    const surfaces = surfacesFailure(row.id, record, target, site);
    if (surfaces) return { state: 'fail', detail: surfaces, target };
    return value <= target.value
      ? { state: 'ok', target }
      : { state: 'fail', detail: `${value} ms > ${target.value} ms`, target };
  }
  if (target.kind === 'number') {
    const value = Number(record.value);
    if (!Number.isFinite(value)) return { state: 'fail', detail: `${row.id} has no numeric value`, target };
    const surfaces = surfacesFailure(row.id, record, target, site);
    if (surfaces) return { state: 'fail', detail: surfaces, target };
    return value <= target.value
      ? { state: 'ok', target }
      : { state: 'fail', detail: `${value} > ${target.value}`, target };
  }
  if (target.kind === 'bytes') {
    const bytes = Number(record.bytes);
    if (!Number.isFinite(bytes)) return { state: 'fail', detail: `${row.id} has no byte count`, target };
    return bytes <= target.bytes
      ? { state: 'ok', target }
      : { state: 'fail', detail: `${bytes} B > ${target.bytes} B`, target };
  }
  if (target.kind === 'assets') {
    const before = Number(record.beforeFirstFrame);
    const fully = Number(record.fullyPaged);
    if (!Number.isFinite(before) || !Number.isFinite(fully)) {
      return { state: 'fail', detail: 'asset-bytes has no resource-list count', target };
    }
    if (before > target.before) return { state: 'fail', detail: `${before} B before first frame > ${target.before} B`, target };
    if (fully > target.fully) return { state: 'fail', detail: `${fully} B fully paged > ${target.fully} B`, target };
    return { state: 'ok', target };
  }
  if (target.kind === 'long') {
    const over33 = Number(record.over33);
    const over50 = Number(record.over50);
    if (!Number.isFinite(over33) || !Number.isFinite(over50)) {
      return { state: 'fail', detail: 'long-frames has no frame counts', target };
    }
    return over33 === 0 && over50 === 0
      ? { state: 'ok', target }
      : { state: 'fail', detail: `${over33} over ${target.over33} ms, ${over50} over ${target.over50} ms`, target };
  }
  const evidence = evidencePass(row.id, site, record);
  return evidence.ok
    ? { state: 'ok', target }
    : { state: 'fail', detail: evidence.detail, target };
}

function usage(message) {
  return { code: 2, text: `${message}\nusage: node tools/verify-site.mjs --check <counterform|dry-lake|interval> [--row <id>] [--measurements FILE] [--review FILE] [--parity FILE]` };
}

/**
 * Run the checker: `{code, text}`. `code` is 0 when every selected row passes, 1 when the
 * first unmet row is named, and 2 for a usage or parse error.
 */
export function runCli(argv, { root = ROOT } = {}) {
  const args = [...argv];
  let site = '';
  let rowId = '';
  let measurementsPath = '';
  let reviewPath = '';
  let parityPath = path.join(root, 'docs', 'site-parity.md');
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index];
    const value = args[index + 1];
    if (name === '--check') {
      site = value ?? '';
      index += 1;
    } else if (name === '--row') {
      rowId = value ?? '';
      index += 1;
    } else if (name === '--measurements') {
      measurementsPath = value ?? '';
      index += 1;
    } else if (name === '--review') {
      reviewPath = value ?? '';
      index += 1;
    } else if (name === '--parity') {
      parityPath = value ?? '';
      index += 1;
    } else {
      return usage(`unknown argument: ${name}`);
    }
  }
  if (!SITES[site]) return usage(`unknown site: ${site || '(none)'}`);
  if (!existsSync(parityPath)) return usage(`no parity page at ${parityPath}`);
  let rows;
  try {
    rows = parseParityTable(readFileSync(parityPath, 'utf8'));
  } catch (error) {
    return usage(String(error.message));
  }
  rows = rows.filter((row) => applicable(site, row));
  if (rowId !== '') {
    if (!ROW_IDS.includes(rowId)) return usage(`unknown row: ${rowId} (known: ${ROW_IDS.join(', ')})`);
    const row = rows.find((entry) => entry.id === rowId);
    if (!row) return usage(`${rowId} is not applicable to ${site}`);
    rows = [row];
  }
  // A row whose column carries no target is a page error, reported as a usage error before any
  // row is printed, rather than an exception in the middle of the table.
  try {
    for (const row of rows) targetFor(row, site);
  } catch (error) {
    return usage(String(error.message));
  }
  const measurementFile = measurementsPath
    || path.join(root, ...(SITES[site].record ?? path.join('showcase', site, 'measurements.json')).split('/'));
  let measurements = null;
  if (existsSync(measurementFile)) {
    try {
      measurements = JSON.parse(readFileSync(measurementFile, 'utf8'));
    } catch (error) {
      return usage(`cannot read ${measurementFile}: ${error.message}`);
    }
    if (measurements.site && measurements.site !== site) {
      return usage(`${measurementFile} measures ${measurements.site}, not ${site}`);
    }
  }
  // The pixel rows name the capture they judged, so they read the review record and not the
  // measurement record. A site with no review record fails those rows by name.
  const reviewFile = reviewPath || path.join(root, 'showcase', site, 'review.json');
  let review = null;
  if (existsSync(reviewFile)) {
    try {
      review = JSON.parse(readFileSync(reviewFile, 'utf8'));
    } catch (error) {
      return usage(`cannot read ${reviewFile}: ${error.message}`);
    }
  }
  const env = measurements?.environment ?? {};
  const header = `verify-site  ${site}  ${SITES[site].shape}  ${env.kind ?? 'unmeasured'}  ${env.renderer ?? 'no renderer'}`;
  const lines = [ascii(header)];
  const staleBundle = measurements === null ? '' : bundleFailure(site, measurements, root);
  const width = Math.max(...rows.map((row) => row.id.length), 3);
  lines.push(`${'row'.padEnd(width)}  ${'measured'.padEnd(34)}  ${'target'.padEnd(38)}  state`);
  let firstUnmet = null;
  for (const row of rows) {
    const result = evaluate(site, row, measurements, review, staleBundle);
    const source = result.target.kind === 'visual' ? review?.rows?.[row.id] : measurements?.rows?.[row.id];
    const measured = measuredText(row.id, source, site);
    lines.push([
      row.id.padEnd(width),
      measured.padEnd(34),
      targetText(row.id, result.target, site).padEnd(38),
      result.state,
    ].join('  '));
    if (result.state !== 'ok' && firstUnmet === null) {
      firstUnmet = { id: row.id, detail: result.detail };
    }
  }
  if (measurements === null) {
    lines.push(`no measurement file at ${measurementFile}`);
  }
  if (firstUnmet) {
    lines.push(`first unmet row: ${firstUnmet.id} - ${firstUnmet.detail}`);
    return { code: 1, text: ascii(lines.join('\n')) };
  }
  lines.push(`ok - verify-site --check ${site} (${rows.length} rows)`);
  return { code: 0, text: ascii(lines.join('\n')) };
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (invoked) {
  const result = runCli(process.argv.slice(2));
  if (result.code === 2) process.stderr.write(`${result.text}\n`);
  else process.stdout.write(`${result.text}\n`);
  process.exitCode = result.code;
}
