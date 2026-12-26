# The phase backlog: what the cap should count

The 2026-12-24 roadmap cap counted phases ahead as the highest phase named in
`docs/full-toolkit-scope.md` minus the highest phase whose subpath exported a built module. On
2026-12-26 that is 327 - 323 = 4, while 173 named phases outside the site order have no built module
at all. The cap never binds because a subtraction cannot see an unbuilt phase below the highest
build.

This page re-measures the backlog, names the count the cap should use, tables the low-numbered
phases that are superseded or should be cut, and reads the two phases the owner's 2026-12-25 note
called half built. The rulings below were proposals when this page was written; the owner approved
both on 2026-12-26, and the applied layout is recorded under "Applied 2026-12-26" at the end.

## The count the cap should use

Command, run in `C:\Users\Seito\Github\proscenium` on 2026-12-26:

```
node scripts\phase-backlog.mjs
phases named 323
named with a subpath 300
built 84
unbuilt 216 (site-ordered 43, cap set 173)
no subpath 23
half built 0
cap 20, recorded high-water 173
over cap by 153
```

The cap should use **173**: every phase row whose opt-in subpath is not both exported from
`package.json` and present under `src/`, and that `docs/site-build-order.md` does not order. The
site rows add 43 unbuilt phases, but the cap has always left them to the three-site finish rule;
counting them here would report 216.

Definitions: built means `src/<subpath>/index.js` (or `src/<subpath>.js`) exists and `package.json`
exports the subpath. A test file counts for a phase only when its name is the phase's proof glob
with an optional `-suffix`, not a bare prefix. The command is `scripts/phase-backlog.mjs`; it is
plain Node, reads only the tracked docs and `src/`, and prints the same counts with `--json`.

| Set | Named | Built | Unbuilt | Note |
| --- | --- | --- | --- | --- |
| All phase rows | 323 | 84 | 216 | 23 rows name no subpath |
| Outside the site order | 280 | 84 | 173 | the cap's set |
| Phases 263-327 | 65 | 23 | 42 | 32 of the 42 are site rows; 10 are the cap's |

The owner's 2026-12-25 note measured 17 exported and 48 unbuilt in 263-327; today the counts are 23
and 42. Six phases moved across between the two readings, and the built list is auditable:
263, 264, 265, 266, 267, 268, 269, 270, 271, 273, 274, 275, 276, 278, 283, 288, 293, 298, 303, 308,
313, 318 and 323. The subpath-row figure moved too: 216 distinct subpaths have no `src/` today,
against 218 of 294 on 2026-12-25.

One stale reading is worth naming: `.rundown/unbuilt.txt` (2026-12-25) still lists
`43 color and contrast -> ./color`, but `src/color/index.js` exists and `package.json` exports
`./color`. That file is a reading, not a record; `scripts/phase-backlog.mjs` is the repeatable one.

## Why 80 and 194 are not half built

The 2026-12-25 note said phases 80 `./volume` and 194 `./life` have a test file but no src or export.
Both matches are a prefix collision, not a proof. The proof globs `test/volume*.test.js` and
`test/life*.test.js` also match two tests that belong to other phases:

| Phase | Subpath | File that matched | What the file imports |
| --- | --- | --- | --- |
| 80 | `./volume` | `test/volumetric.test.js` | `src/volumetric` - phase 51, volumetric fog |
| 194 | `./life` | `test/lifecycle.test.js` | `src/stage.js` - phase 1, the lifecycle harness |
| 62 | `./lens` | `test/lensing.test.js` | `src/lensing` - phase 205, gravitational lensing |

`git ls-files test` lists no `volume.test.js`, `life.test.js` or `lens.test.js`. Neither 80 nor 194 is
half built: both have no `src/volume` or `src/life`, no `./volume` or `./life` export, and no
dedicated test. They are unbuilt phases, and the cap counts them.

Recommendation: **cut both**. Phase 80's product, 3D transfer-function volume rendering, is not
named by any of the 43 site rows, and phase 51's built volumetric fog covers the atmospheric case
the sites use. Phase 194's cellular automata are an effect no site row names. Phase 62 is the
opposite case: the test collision is not proof of a duplicate, because film-lens effects and
gravitational lensing are different products. Keep 62 named; the collision is a reason to rename a
test, not to cut a phase.

## Proposed rulings on low-numbered phases

Six rows are superseded by a built module or by a site row that already owns the product. Each row
was checked for `src/<subpath>`, the `package.json` export and a dedicated proof file; all three are
absent unless the evidence column says otherwise.

| Phase | Subpath | Evidence (src / test / export) | Recommendation |
| --- | --- | --- | --- |
| 27 | `./media` | no `src/media`, no `./media`, no `test/media*.test.js`; phase 112 `./video` is built (`src/video/index.js`, `./video`, `test/video.test.js`) | Cut 27; 112 owns video and image-sequence playback |
| 38 | `./offline` | no `src/offline`, no `./offline`, no test; site row 36 is `prefetch` phase 314, unbuilt, which owns route-intent prefetch for the sites | Merge 38 into 314; cut the duplicate row |
| 49 | `./atlas` | no `src/atlas`, no `./atlas`, no test; phase 323 `./packer` is built (`src/packer/index.js`, `./packer`, `test/packer.test.js`) and covers build-time atlas packing and its manifest | Cut 49; 323 owns packing, 112 owns frame playback |
| 50 | `./graph` | no `src/graph`, no `./graph`, no test; phase 275 `./pipeline` and phase 276 `./targets` are built, and phase 115 `./budget` is built | Cut 50; the pass budget lives in 115, 275 and 276 |
| 80 | `./volume` | no `src/volume`, no `./volume`, no `test/volume*.test.js`; the matching test is phase 51's | Cut 80; 51 owns the atmospheric volume and no site row names volume data |
| 194 | `./life` | no `src/life`, no `./life`, no `test/life*.test.js`; the matching test is phase 1's | Cut 194; no site row names cellular automata |

The other 167 low-numbered rows have no `src/`, no export and no dedicated test either. They are
not duplicates one by one; they are the deferred tail the three-site rule already describes. The
same command counts them by phase band:

| Phase band | Unbuilt rows outside the site order |
| --- | --- |
| 20-39 | 3 |
| 40-59 | 11 |
| 60-79 | 16 |
| 80-99 | 14 |
| 100-119 | 5 |
| 120-139 | 17 |
| 140-159 | 20 |
| 160-179 | 17 |
| 180-199 | 16 |
| 200-219 | 12 |
| 220-239 | 13 |
| 240-259 | 16 |
| 260 and up | 13 |
| Total | 173 |

The six cuts above fall in the 20-39, 40-59, 80-99 and 180-199 bands; every other row in the
table is a deferral, not a cut.

Ruling A, for the owner: move every unbuilt non-site phase to a `## Deferred phases` appendix,
unnumbered. The numbered plan then carries 84 built phases and the 43 site rows, the cap's set is 0,
and any future extend-plan step may add at most 20 unbuilt phases. The capability text survives; the
number stops promising a build nobody scheduled. Ruling B, the six cuts above, is a subset that can
land first if the appendix move waits.

## The plan.md change that makes the cap bind

Applied in commit `03c3412`; `test/plan.test.js` imports the counter and fails when the cap set rises
above the recorded 173.

Before:

```
Roadmap cap (owner delegated 2026-12-24): the plan runs at most 20 phases ahead of the built modules.
Ahead counts only phases [docs/site-build-order.md](site-build-order.md) does not order: the highest phase number named in [docs/full-toolkit-scope.md](full-toolkit-scope.md) among them, minus the highest of those whose opt-in subpath exports a built module. Site phases are capped by the three-site finish rule instead, and an extend-plan step stops at 20.
```

After:

```
Roadmap cap (owner delegated 2026-12-24, counted 2026-12-26): the plan names at most 20 unbuilt phases ahead of the built modules.
Ahead is a count, not a subtraction: every phase [docs/full-toolkit-scope.md](full-toolkit-scope.md) names that [docs/site-build-order.md](site-build-order.md) does not order and whose opt-in subpath is not an exported `src/` module counts one.
On 2026-12-26 that count was 173, so the plan is 153 over its cap and an extend-plan step that leaves it above 20 is refused. The count may fall and never rise; `node scripts/phase-backlog.mjs --check` is the gate. Site phases are capped by the three-site finish rule instead.
```

## Limits, and what was not verified

- Built is a module test, not a completion record. Phases 266, 267 and 274 extend modules that
  phases 41, 115/111 and 20 already built, so they count as built although their new behavior is
  not in the tree. The count is a floor on the backlog, not an exact one.
- Phases 12-25 name no subpath, so the counter cannot see them. They are module work delivered
  without a phase-row subpath (assets, materials, timeline, input, particles, scenes) plus the docs
  and publish phases. The 23 no-subpath rows are outside the cap's set by construction.
- No site row is built: 0 of the 43 rows in `docs/site-build-order.md` has a module export. They are
  counted separately and are not in the 173.
- I did not cut any scope row and did not open the capability text of the 167 deferred rows one by
  one; the six cut rows and the three collision rows were opened and are quoted above.
- I did not run the browser suites or `tools/measure-demo.mjs`; this slice changes a doc, a counter
  and a doc test only. The suite, the cap check and `node rundown.mjs guard` are the gates that ran.

## Applied 2026-12-26

Owner rulings A and B moved 167 unbuilt non-site phase rows into the `## Deferred phases` appendix of
`docs/full-toolkit-scope.md` and recorded the six cut rows in its `## Cut phases` table. `docs/plan.md`
now records the counted cap set, and `test/plan.test.js` asserts the layout. Command:

```
node scripts\phase-backlog.mjs
phases named 317
named with a subpath 294
built 84
unbuilt 210 (site-ordered 43, deferred 167, cap set 0)
no subpath 23
half built 0
cut 6
cap 20, recorded high-water 0
over cap by 0
```

The count moved only by the six cuts (216 unbuilt to 210) and the cap set fell from 173 to 0; no site
row changed.

