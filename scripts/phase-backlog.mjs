// What the roadmap has named and not built.
//
// `docs/plan.md` caps the roadmap at 20 phases ahead of the built modules. The 2026-12-24
// wording counted that as the highest named phase minus the highest built phase, which is 4
// while hundreds of named phases sit unbuilt below the highest build. This command counts the
// thing the cap is about: every phase row in the numbered roadmap of `docs/full-toolkit-scope.md`
// whose opt-in subpath is not both exported and present in `src/`.
//
// A phase is built only when one of its subpaths resolves to `src/<subpath>/index.js` (or
// `src/<subpath>.js`) and `package.json` exports that subpath. It is unbuilt otherwise. The cap
// set leaves out the phases `docs/site-build-order.md` orders, which the three-site finish rule
// caps instead.
//
// Owner ruling A (2026-12-26) moved the unbuilt non-site phase rows to the `## Deferred phases`
// appendix. Those rows still count as named and unbuilt, but they are outside the cap set, so a
// promotion is a deliberate move back into the numbered roadmap. Ruling B cut six duplicate rows
// into the `## Cut phases` table; a cut row no longer counts at all.
//
// A test file counts for a phase only when its name is the phase's proof glob with an optional
// `-suffix`; a bare prefix match is not evidence, which is what made phase 80 (./volume) and
// phase 194 (./life) look half built when `volumetric.test.js` and `lifecycle.test.js` are
// phase 51 and phase 1.
//
// usage: node scripts\phase-backlog.mjs [--check] [--json] [--list]
//   --check  exit 1 when the cap set rises above the count `docs/plan.md` records, or when
//            that count is missing
//   --list   one row per unbuilt phase, marking the deferred rows

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CAP = 20;
const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

function read(file, root) {
  return readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
}

export function recordedHighWater(planText) {
  const match = planText.match(/On 2026-12-26 that count was (\d+)/);
  return match ? Number(match[1]) : null;
}

export function backlog(root = ROOT) {
  const scope = read(path.join('docs', 'full-toolkit-scope.md'), root);
  const pkg = JSON.parse(read(path.join('package.json'), root));
  const exportsMap = pkg.exports ?? {};
  const siteText = read(path.join('docs', 'site-build-order.md'), root);
  const sitePhases = new Set(
    [...siteText.matchAll(/^\| \d+ \| \d+ \| `[A-Za-z0-9]+` [^|]*\| (\d+) \|/gm)].map((row) => Number(row[1])),
  );
  const testFiles = readdirSync(path.join(root, 'test'));

  const rows = [];
  let section = '';
  let cut = 0;
  for (const line of scope.split('\n')) {
    const heading = line.match(/^## (.+)$/);
    if (heading) {
      section = heading[1].trim();
      continue;
    }
    if (/^Cut phases/i.test(section) && /^\| \d+ \| `\.\/[a-z0-9-]+` \| /.test(line)) {
      cut += 1;
      continue;
    }
    const head = line.match(/^- Phase (\d+)\b/);
    if (!head) continue;
    const phase = Number(head[1]);
    const subpaths = [...line.matchAll(/`\.\/([a-z0-9-]+)`/g)].map((hit) => hit[1]);
    const proof = line.match(/proof `test\/([a-z0-9*-]+)\.test\.js`/);
    const srcHit = subpaths.filter((name) => {
      const file = path.join(root, 'src', name + '.js');
      return existsSync(path.join(root, 'src', name, 'index.js')) || existsSync(file);
    });
    const exportHit = subpaths.filter((name) => Object.hasOwn(exportsMap, './' + name));
    let proofFiles = [];
    if (proof) {
      const base = proof[1].replace(/\*$/, '');
      const exact = new RegExp('^' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(-.*)?\\.test\\.js$');
      proofFiles = testFiles.filter((file) => exact.test(file));
    }
    const built = subpaths.length > 0 && srcHit.length > 0 && exportHit.length > 0;
    rows.push({
      phase,
      subpaths,
      src: srcHit,
      exported: exportHit,
      proof: proofFiles,
      site: sitePhases.has(phase),
      built,
      unbuilt: subpaths.length > 0 && !built,
      half: subpaths.length > 0 && !built
        && (srcHit.length > 0 || exportHit.length > 0 || proofFiles.length > 0),
      deferred: /^Deferred phases/i.test(section),
    });
  }

  const capRows = rows.filter((row) => row.unbuilt && !row.site && !row.deferred);
  return {
    counts: {
      named: rows.length,
      withSubpath: rows.filter((row) => row.subpaths.length > 0).length,
      built: rows.filter((row) => row.built).length,
      unbuilt: rows.filter((row) => row.unbuilt).length,
      siteUnbuilt: rows.filter((row) => row.unbuilt && row.site).length,
      deferred: rows.filter((row) => row.unbuilt && row.deferred).length,
      capSet: capRows.length,
      half: rows.filter((row) => row.half).length,
      noSubpath: rows.filter((row) => row.subpaths.length === 0).length,
      cut,
    },
    rows,
    capRows,
  };
}

function main(argv) {
  const result = backlog();
  const plan = read(path.join('docs', 'plan.md'), ROOT);
  const recorded = recordedHighWater(plan);
  const counts = result.counts;

  if (argv.includes('--json')) {
    process.stdout.write(JSON.stringify({ counts, recorded, cap: CAP }, null, 2) + '\n');
    return check(argv, counts.capSet, recorded);
  }

  process.stdout.write('phases named ' + counts.named + '\n');
  process.stdout.write('named with a subpath ' + counts.withSubpath + '\n');
  process.stdout.write('built ' + counts.built + '\n');
  process.stdout.write('unbuilt ' + counts.unbuilt + ' (site-ordered ' + counts.siteUnbuilt
    + ', deferred ' + counts.deferred + ', cap set ' + counts.capSet + ')\n');
  process.stdout.write('no subpath ' + counts.noSubpath + '\n');
  process.stdout.write('half built ' + counts.half + '\n');
  process.stdout.write('cut ' + counts.cut + '\n');
  process.stdout.write('cap ' + CAP + ', recorded high-water ' + (recorded === null ? 'missing' : recorded) + '\n');
  if (recorded !== null) {
    process.stdout.write('over cap by ' + Math.max(0, counts.capSet - CAP) + '\n');
  }

  if (argv.includes('--list')) {
    for (const row of result.rows.filter((row) => row.unbuilt)) {
      process.stdout.write('  ' + row.phase + ' ./' + row.subpaths.join(' ./')
        + (row.deferred ? ' (deferred)' : '') + '\n');
    }
  }

  return check(argv, counts.capSet, recorded);
}

function check(argv, live, recorded) {
  if (!argv.includes('--check')) return 0;
  if (recorded === null) {
    process.stderr.write('phase-backlog: docs/plan.md has no "On 2026-12-26 that count was N" line\n');
    return 1;
  }
  if (live > recorded) {
    process.stderr.write('phase-backlog: the cap set is ' + live + ', above the recorded high-water '
      + recorded + '; a rise above the recorded count takes an owner ruling, never above ' + CAP + '\n');
    return 1;
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
