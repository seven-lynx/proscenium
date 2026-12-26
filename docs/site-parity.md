# Proscenium site parity

Date: 2026-12-25. Settled from `reports\2026-12-25-proscenium-demo-sites-art-direction.md` (Designer,
same day) unless a line names another report. This page is the acceptance bar and the finish rule;
`docs\site-build-order.md` is the ordered phase list, and `docs\plan.md` carries its first fifteen
phases only.

## The goal

The owner's goal, stated 2026-12-25: Proscenium must be fully capable of building sites of the same
quality as activetheory.net, in BOTH shapes below, and three demo sites are the acceptance proof.
The toolkit is a means; the three sites are the test.

- **Full-canvas.** The canvas carries the experience: one fixed screen, one bundle, no document text
  visible. What it still ships is a visually hidden semantic shell (headings, prose, links, one
  polite live region) and a build-time static twin page at the same URL.
- **Hybrid (DOM over canvas).** Real DOM text, links, focus order and native scroll stay the
  document; the canvas is a decorative layer behind or beside it, `aria-hidden`, never a hit target.

Nothing here takes asset, shader, code or copy from a reference site. Reference behavior is used
only as observed, per `reports\2026-12-25-proscenium-research-11-reference-teardown.md` and
`reports\2026-12-25-proscenium-research-15-activetheory-architecture.md`.

## The three acceptance sites

| Site | Shape | What it proves | Source |
| --- | --- | --- | --- |
| Counterform | Full-canvas, one fixed screen, five chapters, one camera journey, no routes | GL-native text and UI, canvas hit testing and keyboard focus, accessibility mirror that stays in sync, tier downgrade and static twin where there is no DOM page to fall back to | Designer report section 2 |
| Dry Lake | Hybrid, one long native scroll, five chapters | DOM authority under a real document: seek and framing, CLS and INP discipline, a page that is still at rest, instruments behind a reading column | Designer report section 3 |
| Interval | Hybrid, four routed fixed-screen stations | Transition and seam machinery, shared-element naming, focus handoff, gesture-gated audio, route failure recovery, interrupted navigation where last intent wins | Designer report section 4 |

Each site is the worst case for a different claim: accessibility of a GL-native surface, performance
of a text-heavy document, correctness of a route state machine. Three variations of one idea would
prove nothing extra, so the triad is fixed and not negotiable per site.

## The parity bar

Per site, measured on a pinned local GPU, with a headless software-GL pass for correctness only - the
split `docs\showcase.md` already documents. A figure with a named measurement sets the bar; a figure
with no source is a proposal and says so.

| Target | Dry Lake and Interval (hybrid) | Counterform (full-canvas) | Source or basis |
| --- | --- | --- | --- |
| First interactive frame, mid-tier laptop, cold cache | at or under 1600 ms [proposal] | at or under 2200 ms [proposal: no DOM hero to lean on, more programs to compile] | Reference first paint 5504 ms, first contentful paint 5936 ms on an RTX 3060 Ti, measured 2026-12-25 in `reports\2026-12-25-proscenium-research-11-reference-teardown.md`; beat it, do not match it |
| LCP | at or under 2.5 s, DOM hero text is the LCP element | not applicable to the experience; the static twin is measured instead, at or under 2.0 s [proposal] | web.dev good threshold as quoted in `reports\2026-12-25-proscenium-research-10-a11y-resilience.md` |
| CLS | at or under 0.1 | at or under 0.1 on the twin | Same threshold; the canvas box is reserved before paint |
| INP | at or under 200 ms | at or under 200 ms on the twin and on the shell | Same threshold |
| Idle frame work p95, 1440x900 at DPR 1.75 | at or under 4.0 ms [proposal: headroom under a 16.7 ms interval] | at or under 6.0 ms [proposal: more post stages] | Reference idle interval p95 16.8 ms at 60 fps, measured 2026-12-25; showcase work p95 1.9 ms desktop, `docs\showcase.md` |
| Long frames | no frame over 33 ms in a 5 s idle sample, none over 50 ms across a full route set | same, across the five chapters | Proposal |
| Ink structure | at or under 0 px of ink in the outer 1% band, ink share between 1.5 and 14%, a nav-column band at or under 1.35x its median and a run at or under 3x its median, read from `showcase/<site>/review.json` at 1440x900 and 390x844 [proposal]; the run is sampled in the x-height midline band of the densest line, not on the densest row (ruling 2026-12-26), and a flagged run must stay wide on at least eight consecutive scanlines so that a cap arm or crossbar is a stroke and not two fused glyphs (ruling R-20261226-01) | same, and it sees GL text because it reads pixels | `reports\2026-12-25-proscenium-research-18-judging-visual-quality.md` section 4 checks 1, 2, 4, 5, 6 and 8, measured on Counterform v1 at 1984 px of edge ink (cmd: node tools\review-site.mjs --site counterform --rows A,B, 2026-12-26) |
| Contrast on surface | every line box at or above 4.5:1 against its own backdrop, large text at or above 3:1, sampled from the capture rather than the DOM; a canvas box is subtracted only when it sits inside the type crop, because a canvas that covers the whole crop is the page's backdrop and swallowing every line with it is not a measurement | same, and it is the only row that can see a GL-drawn label | WCAG 1.4.3 via `reports\2026-12-25-proscenium-research-18-judging-visual-quality.md`; Counterform v1 measured 2.12:1 on seven line boxes while axe reported zero violations (cmd: node tools\review-site.mjs --site counterform --rows A,B, 2026-12-26); Dry Lake v2's stage canvas skipped all 208 line boxes until the rule was fixed, and the row now reads min 6.00:1 over those boxes (cmd: node tools\review-site.mjs --site dry-lake --rows B, 2026-12-26) |
| Canvas visibility | the canvas changes at or above 1.5 percent of the viewport at 3:1 or more, measured by hiding every canvas in the same settled frame and differencing the two captures | same | research 18 section 4 check 5 (a screen under 1.5% ink is "mostly empty") and check 3 (3:1 is the floor at which a mark is legible on its surface; WCAG 1.4.11 non-text); measured 2026-12-26 on the pinned GPU after the shading pass: Dry Lake v2 2.73-8.01% over ten states (min desktop 2.73, min phone 3.06), Interval 0.00-9.30%, Counterform 2.15% (cmd: node tools\review-site.mjs --site <site> --rows G, 2026-12-26) |
| Glyph overlap | not applicable: the document text is composed by the browser, and a DOM line has no glyph cells to compare; the row is recorded as skipped rather than green | a pair of glyph advance cells that share at or above 8 percent of the smaller cell is two glyphs in one place; the row reads the composition's cells, not the capture, at both viewports | Row H. 120's seven pixel formulations could not separate a collision from legitimate type, because a bitmap has no glyph identity; the text layer does. The v1 chapter-3 set is red at 90.96 percent (an A in the weight wall and the V in the join share a cell); the v3 set is green with a worst pair of 0.04 percent. The fixtures are `test/fixtures/glyph-quads-v1.json` and `-v3.json`, composed by `tools/dump-glyph-quads.mjs`; the red control is a synthetic 24 px pair 2 px into one another at 8.33 percent (cmd: node --test test\glyph-overlap.test.js, 2026-12-26) |
| Frame pacing across transitions | no frame over 33 ms and Long Animation Frame blocking at or under 100 ms [proposal], sampled during a chapter or route change rather than in an idle window | same, across the five chapters | `reports\2026-12-25-proscenium-research-18-judging-visual-quality.md` section 5 row C and https://web.dev/articles/smoothness (accessed 2026-12-25) |
| Bundle, brotli | 200 KB JS per route, 250 KB total per site | 260 KB total [proposal] | Showcase total 183,748 B brotli, of which 164,106 B is JS, `docs\showcase.md`; 250 KB is this repo's own ceiling |
| Asset bytes before first frame | at or under 1500000 B before the first interactive frame and at or under 9000000 B fully paged [proposal], counted from the resource list; the 260 KB above is a code ceiling and cannot see a texture | same, and the four-guarantee paging rule below is the other half of the row | `reports\2026-12-25-proscenium-research-21-crossbrowser-lowend.md` section 6, which states the asset ceiling beside the code one; Counterform ships 221280 B of atlas today (cmd: (Get-Item showcase\counterform\assets\atlas.png).Length, 2026-12-26) |
| Chapter text fallback | a chapter whose atlas page has not arrived draws its DOM text or the shell's text, never a blank band and never a missing-glyph box | same, where the shell is the only text | `reports\2026-12-25-proscenium-research-21-crossbrowser-lowend.md` section 6 guarantee 3, measured by blocking the atlas request in Chrome and reading the frame |
| Accessibility | WCAG 2.2 AA, zero serious or critical axe findings, keyboard parity on every control, 44 x 44 CSS px targets | same, plus the semantic mirror in sync, the twin reachable, and the twin as the reduced-motion page | Design contract, not a scan result |
| Shell and twin text | not applicable: the DOM is the document | every character of the shell matches the twin after whitespace normalization, gated by a test, so the crawler indexes what a person can read (R-20261225-05) | Owner ruling 2026-12-25 |
| Reduced motion | zero idle rAF, one static frame per selection, no travel, no idle vignette | the static twin IS the page and the canvas is not created (R-20261225-03) | `reports\2026-12-25-proscenium-research-10-a11y-resilience.md` section 2, ruled 2026-12-25 |
| Tier fallback | downgrade tier by tier, never redirect, DOM always readable | downgrade tier by tier; with no usable GL context serve the shipped static twin at the same URL with one line of explanation; never redirect to a Not Supported page (R-20261225-04) | Inverts the reference hard eject, `reports\2026-12-25-proscenium-research-11-reference-teardown.md` section 7; ruled 2026-12-25 |
| Memory | flat over a 10 minute session on the hybrid routes | flat over a 10 minute journey with chapter switching | Proposal; low-end and integrated-GPU cost is unknown, as `docs\showcase.md` states for the showcase |
| Audio | Interval only: no AudioContext before a gesture, mute state with `aria-pressed` | none | `reports\2026-12-25-proscenium-research-09-audio.md` unlock pattern |
| Stage pinned | where a page pins a stage: stage top constant across scroll at 1440x900, at 390x844 with mobile and touch emulation, and under `prefers-reduced-motion: reduce`, where the showcase is a static poster and the row reads the pin's geometric progress; progress 0 at the first pixel and 1 at the end of the pinned range's own scroll range, with the renderer string recorded on every run | not applicable: the canvas is fixed for the whole site, so nothing travels before a pin | Owner report 2026-12-25 (the showcase slid 262 px before pinning) and `reports\2026-12-25-proscenium-research-16-scroll-wheel-input.md` sections 1 and 3 |
| Wheel steps | not applicable: the document scrolls natively, so there is no journey for a wheel to step | four 8 px events move 0 chapters, a 120 px notch moves 1, the recorded 31-event 400 px flick moves at most 1, a direction change resets, and a held repeat steps no faster than the 500 ms lock, measured through CDP `Input.dispatchMouseEvent` in Chrome on the pinned GPU | Owner report 2026-12-25 (four 8 px events took chapter 1 to 5) and research 16 section 2 |
| Touch steps | not applicable: the document scrolls natively, so a drag scrolls or selects and steps no journey | a horizontal touch drag of 90 px or more steps one chapter, a shorter drag steps none, and a vertical drag steps none and leaves the page scroll at 0, measured through CDP `Input.dispatchTouchEvent` in Chrome on the pinned GPU | Owner report 2026-12-25 and research 16 sections 2 and "Accessibility impact" |

A site meets the bar when every row in its column is met on the pinned measurement and the
accessibility row passes its audit. One passed row does not carry a site.

**Where the run is measured.** Research 18 section 4 check 5 proposed the run threshold: a
horizontal run longer than 3x the median run is two or more glyphs fused. The first harness read
the run widths on the frame's densest row. On a serif face that row is the baseline, where every
stem grows a foot, so a serif reads as a fusion: Counterform v3's 48 px heading measured 21 px at
4.20x the 5 px median, and the 21 px runs were the feet. Coordinator ruling, 2026-12-26: the 3x
threshold stands and the sample moves, not the threshold. The run is read in the x-height midline
band of the densest line: the middle half of the vertical extent of the longest run at the
densest row. The top quarter is excluded because it carries the cap-height and ascender joins, the
bottom quarter because it carries the baseline feet, and a serif foot is legitimate ink rather
than a fused glyph. The band is sampled row by row across that line's own horizontal span, and the
row reports the median of the per-row longest runs and the median of the per-row median runs, so a
horizontal stroke that exists on one row is not called a fusion. A fused or colliding pair runs
through the whole band and is still named: the synthetic fused fixture fails at 12x, and the v1
capture set is still red on the changed harness (1984 px of edge ink and a 33 px run at 4.40x).

**What axe can and cannot see.** The accessibility row's `axe 0/0` is a statement about the DOM.
On a full-canvas site the type is GL geometry and never enters the accessibility tree, so axe
reported zero critical and zero serious violations on a build whose chapter labels sat at 2.12:1
(`Contrast on surface`, measured 2026-12-26). The pixel rows above are the ones that cover GL text;
the accessibility row covers the shell, the twin and the controls. Neither replaces the other, and
no page may read `axe 0/0` as a claim about how the sheet looks.

**Asset bytes are a second budget, not a wider one.** The 60 kB row above counts
brotli-compressed code and has never counted a texture. Counterform v3 plans eight atlas files,
about 14 MB if all were resident, and a per-site byte ceiling that excludes the assets is a number
that cannot fail the thing it was written to prevent. So the asset ceiling sits beside it and both
are read from the resource list.

### The four-guarantee paging rule

The first chapter's assets are the only ones that block first paint; later chapters page in. Stated
as four guarantees a test can fail (`reports\2026-12-25-proscenium-research-21-crossbrowser-lowend.md`
section 6):

1. **The first frame depends on at most one atlas page, and that page is a 512x512 master**
   (1,048,576 B as raw RGBA). Nothing else may be fetched before the first interactive frame.
2. **A chapter's resident set is at most 2 MB until that chapter is one gesture away.** Paging by
   master, so only the master the current line draws is resident, keeps a chapter under it; a
   worst case of six files resident at once is what the rule forbids, not what it allows.
3. **A missed page degrades to text, never to blank and never to a missing-glyph box.** If a page has
   not arrived by the chapter's deadline the chapter draws its DOM text, or the shell's text on the
   full-canvas site, until the page lands. The atlas is never the only source of a readable line.
4. **A stated connection floor.** At 1.5 Mbps one 512x512 page is 1,048,576 B / 187,500 B/s = 5.6 s
   (arithmetic on the rate we assume, not a measurement), which is why guarantee 3 is not optional:
   guarantee 1 and a 2200 ms first frame cannot both hold on a slow link unless the cover's text is
   drawn from the DOM or the shell while the page streams.

`Asset bytes before first frame` and `Chapter text fallback` are the two rows those guarantees become.
Both are carried by a page that ships a texture set: Counterform does, and the two hybrid sites carry
their text in the DOM and ship no atlas, so their asset count is their bundle and their fallback is
the document. If either ships a texture set the row applies, and `SITES` in `tools\verify-site.mjs`
is where that is said.

**The three visual rows are second-layer rows, and a site carries them when it ships a capture set.**
They read `showcase/<site>/review.json`, the record `tools\review-site.mjs` writes, because a row
computed from a capture is only as good as the capture it names: every row stores the PNG it judged,
and a page that carries the row fails without a record or with a record taken on a software renderer
rather than skipping either. Counterform carries all three today. Dry Lake v2 and Interval now ship a
capture set each at both viewports (`showcase/dry-lake/review.json`,
`showcase/interval/review.harness.json`). Dry Lake v2 is green on all seven rows the harness measures:
ink 1.85 to 13.32 percent, contrast min 6.00:1, canvas visibility min 2.44 percent (2.77 on the phone),
0 px at rest, and the gesture row at zero. After the 2026-12-26 shading and composition pass the
seven rows read ink 2.33 to 13.18 percent, contrast min 6.00:1 over 208 line boxes, canvas
visibility 2.73 to 8.01 percent over ten states, pacing p95 16.7 ms, 0 px at rest, and visual
regression 10 of 10 against the new baseline. Interval's phone card still carries a 613 px rule and
2.37:1 muted lines, and is red on the pixel rows for the reasons recorded there. They are not yet
wired into `verify-site.mjs`, because the scoping questions below are the owner's; a red record that
is quoted is not the same as a row a page can pass. Counterform carries canvas-visibility as a gated
row today (2.15 percent, green).

**How the pixel rows read a hybrid page.** A hybrid site's type is a DOM column, not GL geometry, so
rows A and B read the text column (Dry Lake's sheet, Interval's plate) rather than the viewport; row G
is the row that judges the canvas. The frame-edge sub-check of A is off for Dry Lake because a
scrolling document's type cannot be clipped by the viewport edge without a horizontal scrollbar,
which the phone row of `verify-site.mjs` already measures; the bottom of a sheet is continuation, not
clipping. Rules and table lines are excluded from the run sample with `ignoreRules` (dry-lake) so a
1 px rule is not read as a fused glyph. One scoping question remains for the owner: whether row A's
run and edge sub-checks should apply to a DOM card at all (Interval's phone plate reports a 613 px
rule as a run). Dry Lake's field value is answered by the 2026-12-26 v2 rebuild: the plate boxes
reserve 18.15 percent of the desktop viewport and 35.51 percent of the phone one, so visibility is a
property of the layout (research 19 section 7, Pattern 2), not a shader constant. The canvas changes
2.44 to 8.17 percent of the viewport at 3:1.

The three scroll rows are carried by shape, not by column: `stage-pinned` is owed by a page that pins
a stage, which today is the showcase page of the mini-site bench, and `wheel-step` and `touch-step`
by a page with no document scroll, which today is Counterform. Dry Lake's canvas is fixed to the
viewport, so it has no travel before a pin and cannot fail the first row; Interval steps between
four routed fixed-screen stations over native scroll, so it owes none. `SITES` in
`tools\verify-site.mjs` names each page's shape and the checker reads that as the page states it
here; a page that declares rows is a bench page on the bar only for those rows.

## Finish rule

Proscenium is done when the three sites are built and meet the bar above. Every phase that no site
needs is deferred to after that: extend-plan steps, new effect phases, and every capability the
site list does not name wait until Counterform, Dry Lake and Interval pass. The lowest-numbered
module-map walk is retired in favor of `docs\site-build-order.md`; if a site turns out to need a
capability that no phase names, the capability becomes a phase row first, then a step.

## Owner rulings, decided 2026-12-25

The Designer's report raised three questions and would not answer them. The owner ruled all three on
2026-12-25, approved as recommended. They are decided here, not provisional.

1. **Reduced motion for Counterform (R-20261225-03).** Under reduced motion the static twin IS the
   page at the same URL, and the canvas is not created. One static frame per chapter with the shell
   hidden was considered and rejected: it fails WCAG 2.2.2 in spirit, because the reader who asked
   for less motion still gets a canvas they cannot read at their own pace.
2. **Downgrade, never eject (R-20261225-04).** A shipped build-time static twin does satisfy the rule
   for a full-canvas site. The rule stands as: downgrade tier by tier; with no usable GL context
   serve the shipped static twin at the same URL; never redirect to a Not Supported page.
3. **Visually hidden semantic shell plus a live mirror (R-20261225-05).** Acceptable on a full-canvas
   site, with one gate: a test that the shell's text matches the twin's text, so the crawler indexes
   what a person can read. That gate is a row of the parity bar above, not a promise.

`docs\site-build-order.md` and the three site segments are read against these rulings.

## Conflicts kept on the page, and what settles them

The 2026-12-25 owner ruling requires a real full-canvas build. It contradicts three recorded
decisions. Both sides stay visible, and the ruling that settles each is named; nothing is dropped
silently.

| Earlier decision | What it said | What the ruling says | Standing |
| --- | --- | --- | --- |
| `reports\2026-12-25-proscenium-research-02-gl-text-mirror.md` | Rendering text only in GL and hiding the DOM is rejected outright: it breaks selectability, copy, screen readers and SEO | Counterform draws its text in GL and keeps a hidden semantic shell | Superseded on this point by R-20261225-05 for the full-canvas site; research 02 still governs every hybrid site |
| `reports\2026-12-25-proscenium-research-10-a11y-resilience.md` section 3 | The empty-body full-canvas app is the anti-pattern Proscenium exists to avoid, rejected permanently | One site is full-canvas, with a shell, a live region and a twin - not an empty body | Superseded on this point by R-20261225-03 and R-20261225-05; the rejection now covers an empty body with no shell and no twin |
| `reports\2026-12-23-proscenium-research-synthesis.md` item 6 | The route-handoff contract is never an empty-body full-canvas page | Counterform never changes route and never has an empty body | Superseded on this point by R-20261225-03, R-20261225-04 and R-20261225-05 |

Those three documents are superseded on these points as of 2026-12-25:
`reports\2026-12-25-proscenium-research-02-gl-text-mirror.md`,
`reports\2026-12-25-proscenium-research-10-a11y-resilience.md` section 3, and
`reports\2026-12-23-proscenium-research-synthesis.md` item 6. A dated supersede note inside each report
is still owed; this page records the ruling and names the three rather than editing them.

## Which report settled which decision

- The three site directions, the moment to module tables, the parity bar and the full-canvas column:
  Designer report sections 1 to 6, with the six MISSING capabilities flagged there.
- The goal, the two shapes and the finish rule: the owner's 2026-12-25 statement as recorded in the
  Designer report outcome and section 0.
- Ranked gaps by dependent moments: Designer report section 5, ranked with the method of
  `reports\2026-12-25-proscenium-research-12-capability-map.md` and re-checked against phase rows.
- BUILT-UNDER-ANOTHER-NAME readings (`magnetic` in `cursor`, `warmup` in `precompile`, `readiness`
  across `staged` and `intro`, `limits` in `caps`): `reports\2026-12-25-proscenium-phase-triage.md`.
- Reference measurements and the eject inversion: `-research-11-reference-teardown.md`;
  full-canvas behavior only: `-research-14-activetheory-descriptions.md` and
  `-15-activetheory-architecture.md`.
- Reduced motion, keyboard, screen reader and Core Web Vitals: `-research-10-a11y-resilience.md`.
- Text pipeline limits (kerning only, no ligature substitution, no bidi shaping, skipped glyphs):
  `-research-02-gl-text-mirror.md`.
- The token contract, spacing scale, focus ring and motion tokens shared by the three sites:
  `reports\2026-12-25-proscenium-minisite-art-direction.md` section 6.
- The payload and lifecycle discipline this bar inherits: `2026-12-22-webgl-toolkit-research.md`,
  `-design.md`, `-redteam.md`, and `2026-12-23-proscenium-research-synthesis.md`.

## What this page does not do

It builds nothing and measures nothing. No frame time, first-frame time or bundle size for any of
the three sites has been measured; every such figure here is a proposal or a reference run on other
content.

