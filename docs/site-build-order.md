# Proscenium site build order

Date: 2026-12-25. Derived from section 5 of
`reports\2026-12-25-proscenium-demo-sites-art-direction.md` (Designer, same day), whose moment
tables are the corpus: 38 moment rows (Counterform 13, Dry Lake 12, Interval 13), 96 capabilities
referenced, 53 built, 43 gaps. The gap count was printed by the report's own counter over that file,
not recounted here. The parity bar and the finish rule live in `docs\site-parity.md`.

This page is the ordered list the plan and the site segments obey. The lowest-numbered module-map
walk is retired: a phase is queued here because a named site moment depends on it, not because its
number is small.

## How the order is made

Each capability is scored by the number of moment rows that name it, across all three sites. Ties at
the same dependent-moment count are ordered by reach (a capability two sites need before one that a
single site needs) and then alphabetically, which is the method the report states.

The table below keeps the report's printed order. One point of difference is recorded rather than
silently fixed: the printed order is alphabetical within each count group, so `chapters`, `fonts`
and `GLUI` appear before `ladder` even though all five depend on two moments and only `chapters` is
hybrid-only. The printed order is kept because it is the artifact every earlier count was taken from;
re-sorting would change the first fifteen phases the plan names. A later triage can settle it with a
rank for each row.

## Shape tags

- `full-canvas`: only Counterform needs it, so it is on the full-canvas acceptance bar.
- `hybrid`: only Dry Lake or Interval needs it.
- `both`: two or more sites need it, so it is on both columns of the bar.

Six rows were `MISSING`: no phase row and no export covered the capability. They are written in
capitals because their subpaths are proposed names. Their phase rows were added 2026-12-25 as phases
328-333 at the end of the phase list in `docs\full-toolkit-scope.md`, one row each with a proof line.
Their module-map budget rows arrive with each build, not with this phase row, which is why this table
carries a phase number for them and `docs\full-toolkit-scope.md` module map does not.

## The order

| # | Moments | Capability | Phase | Shape | Cost if it stays missing |
| --- | --- | --- | --- | --- | --- |
| 1 | 4 | `choreo` motion-token beats | 295 | both | Every transition in Interval and every chapter move in Counterform is hand-timed per site; the 520/280/900 ms beats become three private timelines that drift apart |
| 2 | 3 | `ambient` always-on ambient life | 280 | both | Counterform cannot hold a still frame that is alive, and Interval cannot carry a hum-driven idle without a private loop |
| 3 | 2 | `boundary` setup/asset/context error boundary | 317 | both | A failed station or a lost context is an uncaught throw instead of a readable card with retry |
| 4 | 2 | `chapters` intentional navigation and focus sync | 296 | hybrid | Deep links and in-page jumps work but do not move focus predictably on Dry Lake and Interval |
| 5 | 2 | `fonts` self-hosted subset manifest | 304 | full-canvas | Counterform's text weight, metrics and layout shift are unmanaged; the specimen depends on it more than any hybrid site does |
| 6 | 2 | `GLUI` in-GL UI layout and focus ring | 328 | full-canvas | No phase and no export: canvas-drawn labels, buttons, progress and the focus ring have no owner |
| 7 | 2 | `ladder` cheapest-lever-first degradation | 325 | both | Tier steps are ad hoc per site; `degrade` and `resolution` pick their own order |
| 8 | 2 | `magnetic` DOM-target magnetic pull | 289 | both | The pull resolver is in `cursor` (built); the DOM-target read is the only missing half, and two sites need it |
| 9 | 2 | `pacing` refresh-rate normalized pacing | 282 | both | 60 and 120 Hz feel diverges in Counterform's camera and Dry Lake's horizon settle |
| 10 | 2 | `permalink` URL state | 163 | both | A chapter cannot be linked; Counterform's deep links and Interval's station links both fall back to history-only |
| 11 | 2 | `restore` context restore and rebuild | 309 | both | Context loss ends the experience instead of rebuilding it |
| 12 | 2 | `screenmode` fixed-screen vs native-scroll contract | 322 | both | The one document that would say which chapter is a fixed moment and which is scroll-synced does not exist |
| 13 | 2 | `vitals` canvas box reserve and Core Web Vitals | 291 | both | CLS and LCP discipline is per-site guesswork, and Counterform has no DOM LCP to lean on |
| 14 | 2 | `warmup` hero shader warm-up and time to first frame | 290 | both | `precompile` warms up but no module reports time-to-first-frame, so the parity bar below cannot be measured |
| 15 | 1 | `A11YMIRROR` live hidden document mirror | 329 | full-canvas | The screen-reader document is a static shell that does not track canvas state |
| 16 | 1 | `AXIS` variable-font axis instancing | 330 | full-canvas | Counterform's weight chapter is a cross-fade between baked atlases, not an axis |
| 17 | 1 | `FOCUSMODEL` canvas keyboard focus model | 331 | full-canvas | Tab, Enter and Space have no defined behaviour on a canvas surface |
| 18 | 1 | `GLSELECT` text selection and copy in GL | 332 | full-canvas | The reading chapter cannot be selected or copied |
| 19 | 1 | `SEOTWIN` build-time static twin emit | 333 | full-canvas | The crawler document and the reduced-motion document must be maintained by hand |
| 20 | 1 | `annotate` anchored annotations | 175 | hybrid | Dry Lake's readings markers are hand-placed in screen space |
| 21 | 1 | `backdrop` no-WebGL2 CSS backdrop | 307 | hybrid | The no-WebGL2 fallback is a flat colour, not a designed one |
| 22 | 1 | `bidi` bidi-aware mirror layout | 284 | full-canvas | Counterform's RTL moment cannot be mirrored in GL |
| 23 | 1 | `consent` media and sensor consent gate | 286 | hybrid | Interval's audio unlock is bespoke and not remembered |
| 24 | 1 | `contain` containment and content-visibility guards | 312 | hybrid | Dry Lake's long scroll pays layout cost it does not need to |
| 25 | 1 | `contrast` contrast and forced-colors adaptation | 315 | hybrid | DOM text over canvas has no audited contrast pair in forced-colors mode |
| 26 | 1 | `crackle` craze cell network | 243 | hybrid | Dry Lake's crust falls back to `reaction`, which is the wrong generator |
| 27 | 1 | `disclosure` details mirror sync | 306 | hybrid | The disclosure panel opens while the mirrored panel cuts |
| 28 | 1 | `distort` screen-space distortion | 98 | hybrid | Heat shimmer is a private shader in the site, not a toolkit granule |
| 29 | 1 | `framemap` chapter golden-frame matrix | 299 | hybrid | `golden` captures frames but no per-chapter matrix pins them |
| 30 | 1 | `hitch` long-task and compile telemetry | 316 | hybrid | Dry Lake cannot attribute a compile stall to a route |
| 31 | 1 | `journey` camera-journey data contract | 279 | full-canvas | Counterform's five sections are a bespoke schema |
| 32 | 1 | `limits` context-limit tier gates | 319 | full-canvas | `caps` reads most limits but not the renderbuffer or varying limits Counterform's text quads depend on |
| 33 | 1 | `lowperf` low-tier sample | 301 | hybrid | No representative low-tier frame number exists for Dry Lake |
| 34 | 1 | `payload` procedural-first payload gate | 297 | hybrid | The byte ceiling is enforced by a build script, not by a contract |
| 35 | 1 | `perf` per-route performance probe | 277 | hybrid | First-paint and idle p95 are not sampled per route |
| 36 | 1 | `prefetch` route-intent prefetch | 314 | hybrid | Interval's hover prefetch is a private fetch call |
| 37 | 1 | `rail` DOM chapter progress rail | 305 | hybrid | Dry Lake's margin rail is hand-rolled |
| 38 | 1 | `readiness` hero-subset readiness registry | 320 | hybrid | `staged` and `intro` carry weights, but no per-resource 0..1 readiness |
| 39 | 1 | `ring` cursor press and trail contract | 302 | hybrid | The 8, 32 and 24 px ring states are informal |
| 40 | 1 | `routecheck` route-by-route assertions | 300 | hybrid | Interval's assertions per route are ad hoc |
| 41 | 1 | `track` sticky scroll-track geometry | 311 | hybrid | Dry Lake's sticky offsets are recomputed by hand on resize |
| 42 | 1 | `trim` idle GPU resource trim | 324 | hybrid | Hidden-tab memory holding is unbounded |
| 43 | 1 | `wipe` texture transition wipes | 130 | hybrid | Interval's seam is a geometric sweep only |

## How a lane reads it

- Take the first row whose phase is not built. Do not skip to a smaller phase number.
- Do not take a row because a module is missing from the table: a capability no site needs is not on
  this page and waits behind the finish rule in `docs\site-parity.md`.
- A row that turns out to be unneeded by every site is removed from this page in the same commit that
  establishes it, with the moment that dropped it named in the note.
- The first fifteen rows are the only ones `docs\plan.md` repeats; the rest stay here.

## Segments carved from this order

Step 04 of `113-site-parity-plan` carves one segment per acceptance site and nothing else:
`114-site-counterform` (8 steps), `115-site-dry-lake` (7 steps) and `116-site-interval` (9 steps).
Each starts with a parity-gate step, and each Gate runs `tools/verify-site.mjs` for its own site,
so all three are red until that site meets the bar in `docs/site-parity.md`. Counterform and Dry
Lake are built; Interval is open.

`116-site-interval` was re-carved on 2026-12-26 against
`reports\2026-12-25-interval-v2-art-direction.md` sections 8 and 11, which supersedes the Interval
section of the demo-sites report the first pages were cut from. Its nine steps are: 01 the parity
gate; 02 the station data file and the content gate; 03 the document and its five routes; 04 the
two subset faces and the manifest; 05 the four figures and the 1600 ms moment; 06 the procedural
sound bed and its gesture gate; 07 failure, retry, restore and the degraded paths; 08 the pinned
record; 09 the screenshot review. The step count grew by two because the v2 direction makes the
fonts and the review separate work, and the old pages named modules that are not built
(`ambient`, `ladder`, `consent`) or that the hybrid shape removes (`glui`, `focusmodel`).
