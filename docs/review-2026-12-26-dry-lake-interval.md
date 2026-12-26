# Review: Dry Lake and Interval, 2026-12-26

The visual review harness (`tools/review-site.mjs`) run over Dry Lake and Interval at 1440x900 and
390x844, DPR 1.75, with the renderer string on every number. This page answers research 18's
fourteen checks from the captures, names what the rows cannot see, and lists the open owner calls.
It is a review note, not a parity pass. Dry Lake was rebuilt to the Designer's 2026-12-26 catalog
direction and is now green on every row the harness measures; Interval is still red on the rows
named below.

## Environment

- Renderer, every run: `ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x00002489) Direct3D11 vs_5_0 ps_5_0, D3D11)`.
- Tool: `node tools\review-site.mjs --site <dry-lake|interval> --viewports desktop,phone --update`.
- Records: `showcase/dry-lake/review.json`, `showcase/interval/review.harness.json` (Interval's
  `review.json` is its fifteen-item checklist record and is not overwritten).
- Captures, Dry Lake (10): `.rundown/evidence/dry-lake/review/desktop/{horizon,crust,pan,mirage,survey}.png`
  and the same five under `phone/`, plus `no-canvas-<state>.png` per state.
- Captures, Interval (10): `.rundown/evidence/interval/review/desktop/{log,station-1..4}.png` and the
  same five under `phone/`, plus `no-canvas-<state>.png` per state.
- Red output as printed: `.rundown/evidence/dry-lake-final-red.txt`,
  `.rundown/evidence/interval-final-red.txt`.

## Numbers the rows printed

Dry Lake v2, ink 1.85 to 13.32 percent, edge 0 px, nav band within 1.35x, run inside 3x; contrast min
6.00:1 on every state, 0 line boxes under; canvas visibility 2.44 to 8.17 percent (desktop min 2.38,
phone min 2.77); pacing p95 16.8 to 18.5 ms across runs, 0 over 33 ms; shimmer 0 px; visual regression 10 of
10; gesture burst 0, notch 0, flick 0, reverse 0. The v1 numbers this paragraph used to carry (canvas
0.00 to 0.06 percent, contrast 4.06 to 4.09 on 12 px lines) are in the 2026-12-26 v1 record and are
superseded, not deleted: `showcase/dry-lake/review.json` is the v2 capture.

Interval, ink 2.47 to 15.09 percent, run 15 px at 3.75x (desktop), a 613 px rule and 8270 px of edge
ink on the phone plates; contrast 3.06:1 on a 4 px line (5 of 35) and 2.64:1 on a 5.1 px line (3 of 33),
min 2.37:1; canvas visibility 0.00 to 9.30 percent; pacing p95 18.1 ms, max 88.8 ms, 1 over 33 ms in
the route transition; shimmer 0 px; visual regression 10 of 10; gesture 0 wheel, 1 click, 1 back.

## The fourteen checks, answered

### Dry Lake

| # | Check | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | No type clipped by the frame | pass | `verify-site --check dry-lake` phone row: no horizontal scroll, no clipped reading; the edge sub-check is off for a scrolling document by design |
| 2 | The margin column belongs to the margin | pass | nav band ratio 1.27-1.35x in every state (row A, `bandRatio`) |
| 3 | Text meets contrast on its surface | pass | min 6.00:1 on every line box in all ten states; the sheet is opaque and the scale bar is gone (row B) |
| 4 | Letterforms do not fuse | pass | row A names no run past 3x in any state; Counterform's row H (the cell pairwise check) is the cross-site instrument and is green on its own record |
| 5 | No screen is mostly empty | pass | ink 1.85 to 13.32 percent, inside 1.5 to 14 |
| 6 | The sequence holds one weight | pass | 13.32 / 1.85 = 7.20 across the two viewports; within a viewport the desktop spread is 1.85 to 2.12 (1.15x), the phone 7.86 to 13.32 (1.70x) |
| 7 | Body text sits on a stated axis | pass | every sheet's left edge is the same 96 px in all ten captures; body blocks share it |
| 8 | The chrome does not move | pass | the rail and the pause control hold their boxes in all ten captures |
| 9 | The active state is not color-only | pass | the rail's active chapter carries a rust right border and a marker, not brightness alone |
| 10 | The backdrop behind text is uniform | pass | the sheet is opaque `#F7F5EF`; the caption and body lines sit on it, and the drawing no longer shows through |
| 11 | One accent, one meaning | pass | `#964B22` is the only rust in words (links, rail border label); `#B4602F` is rules and marks only |
| 12 | Nothing is cut by a shape it does not belong to | pass | no hard luminance step inside a text band; the sheet edge is the sheet's own |
| 13 | Words are real copy or a labeled specimen | pass | content gate C1 0, C2 0 over 119 numeral tokens, C3 0 shared six-word runs, C4 0 over 62 sentences; every string is the catalog record's own |
| 14 | A first-time viewer can say what it is | pass | "an auction record for a cast-iron tide gauge": the cover carries Lot 1184, the deck, the estimate and the plate |

### Dry Lake v2, the rebuild that answers row G

The v1 page put a field notebook on a 94 percent sheet over a same-value ground. This rebuild
changes the document to a catalog record and the drawing to one object, a cast-iron tide gauge, seen
from five reserved plate boxes plus one full-bleed examination (the Designer's 2026-12-26 direction,
research 19 Pattern 2). The visibility row is answered by the layout before the shader:

- **The cheap proof first.** With a flat tone at linear 0.10 filling each plate box and no object,
  row G read **18.15 percent** on desktop (floor 15) and **35.48 to 35.55 percent** on the phone
  (floor 30), on the pinned RTX 3060 Ti. The boxes alone reserve 18.15 and 35.51 percent; the block
  was deleted before the object was drawn (evidence: `.rundown/evidence/dl-122-flat-proof.txt`).
- **The object then measured, not asserted.** Ten states at both viewports: min **2.44 percent**
  desktop, **2.77 percent** phone, max **8.17 percent**. Every state clears 1.5 percent; the worst
  is the side view, where a 34 mm depth is the smallest face the object has.
- **The record is the print source.** `showcase/dry-lake/content/record.json` holds every numeral;
  the gate reads the shipped HTML against it (C1 0, C2 0, C3 0, C4 0). The tables render from the
  record, and the static rows are the no-script twin.
- **The measurement's own red number.** The repo's measure tool printed first interactive frame
  **1730 to 1764 ms** in three runs, with a 533 ms shader compile, on the pinned GPU. That is over
  the 1600 ms hybrid target. Lowering the raymarch to 64 steps did not move the compile (543 ms), so
  the cost is program compilation, not the loop; the direction's 96 steps stand and this row is red.
  LCP measured 0.072 s and CLS 0 on the DOM hero. `measurements.json` was not rewritten because the
  rest of that tool still asserts the notebook's markers and disclosure mirror; the review harness
  record is the measured evidence this page carries.

### Interval

| # | Check | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | No type clipped by the frame | pass | `verify-site --check interval` phone row: no horizontal scroll, no clipped reading |
| 2 | The margin column belongs to the margin | not applicable | the station card has no nav column; the route strip is a separate fixed bar |
| 3 | Text meets contrast on its surface | FAIL | 2.37:1 to 3.06:1 on five to eight small muted lines per state |
| 4 | Letterforms do not fuse | FAIL | row A names a 15 px run at 3.75x the 4 px median on the desktop card (condensed kicker and mono readings kern close) |
| 5 | No screen is mostly empty | FAIL on phone | ink 15.09 percent on station-1 phone, over the 14 percent ceiling; desktop 2.47 to 8.57 pass |
| 6 | The sequence holds one weight | FAIL | desktop max / min = 8.57 / 2.47 = 3.47, over 3 |
| 7 | Body text sits on a stated axis | pass | every plate shares its left edge; the deck and the notes are flush with the heading |
| 8 | The chrome does not move | pass | the status strip and the sound control hold their boxes on every station |
| 9 | The active state is not color-only | pass | the strip prints "Interval / 02 of 04" and the index, not a colour change alone |
| 10 | The backdrop behind text is uniform | pass | the plate is a flat `#0b1015`; the figure sits outside it on every station |
| 11 | One accent, one meaning | FAIL | amber chips and cyan figure marks share the frame |
| 12 | Nothing is cut by a shape it does not belong to | pass | no hard step inside a text band |
| 13 | Words are real copy or a labeled specimen | pass | the Interval content gate reports C1-C4 at 0 |
| 14 | A first-time viewer can say what it is | pass | "a station log in four frequencies": the kicker, the headline and the readings carry it |

## What the rows cannot see

- Row A's run and edge sub-checks are calibrated on a full-canvas frame. On a hybrid page a table
  rule is a long run and a right-aligned value sits near the column edge; the phone plate's 613 px
  run and 8270 px of edge ink are rules and cell edges, not fused letters. The scoping is written in
  `docs/site-parity.md` and is an owner question, not a threshold change.
- Row G can say the canvas is invisible; it cannot say what the field should be. On v2 it says the
  opposite failure from v1: the object clears the floor by area and tone, but the row cannot say
  whether the object reads as a tide gauge to a person. That is the sixteen-item screenshot
  checklist's job, not the row's.
- Checks 13 and 14 are judgments; the passes above cite the content gate and the capture, not a
  vision model.
- Reduced motion was not captured for either hybrid site in this run; their twin/static rows are
  carried by `verify-site.mjs`, which reports both green.

## Row H: the collision, named by the text layer

Check 4 is listed as unresolved for a reason that is now retired rather than pending. 120 tried
seven pixel formulations of a glyph-overlap row and skipped it: a bitmap has no glyph identity, so
each formulation either named legitimate type or missed the v1 chapter-3 collision. The text layer
has the identity. Counterform composes one advance cell per glyph, and `glyphOverlapRow`
(`tools/review-site.mjs`) compares those cells: a pair that shares at or above 8 percent of the
smaller cell is two glyphs in one place, while a ligature or a kern shares an edge. The v1 chapter-3
fixture is red at 90.96 percent -- an A in the weight wall and the V in the join occupy one cell --
and the v3 composition is green at a worst pair of 0.04 percent. The synthetic red control is two
24 px cells 2 px into one another at 8.33 percent.

The record now carries row H on ten states at both viewports (`showcase/counterform/review.json`,
`pinned-gpu`, `ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti ...)`): 0 pairs, worst 0.00 percent, beside
rows A to G which read what they read before. Row H is a new row, not a threshold: row A's 3x run
threshold and the 120 record's gaps are unchanged. A hybrid site has no glyph cells to compare, so
Dry Lake and Interval record the row as skipped, not green (`docs/site-parity.md`, Row H).

## Owner rulings this review asks for

1. Dry Lake's field value: keep the near-invisible witness (the row stays red), or commission the
   Pattern 2 catalog record with one full-bleed moment (research 19 section 7).
2. Whether row A's run and edge sub-checks apply to a DOM card (Interval) or only to GL type
   (Counterform), and whether the 3x run threshold should stay for a condensed/mono card.
3. The small muted Interval lines at 2.37:1: lighten the muted token to 4.5:1 (changes the card's
   hierarchy) or accept the lines as decoration.
