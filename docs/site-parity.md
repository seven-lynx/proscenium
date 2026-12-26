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
| Bundle, brotli | 200 KB JS per route, 250 KB total per site | 260 KB total [proposal] | Showcase total 183,748 B brotli, of which 164,106 B is JS, `docs\showcase.md`; 250 KB is this repo's own ceiling |
| Accessibility | WCAG 2.2 AA, zero serious or critical axe findings, keyboard parity on every control, 44 x 44 CSS px targets | same, plus the semantic mirror in sync, the twin reachable, and the twin as the reduced-motion page | Design contract, not a scan result |
| Reduced motion | zero idle rAF, one static frame per selection, no travel, no idle vignette | the twin becomes the page (ruling pending), or one static frame per chapter | `reports\2026-12-25-proscenium-research-10-a11y-resilience.md` section 2 |
| Tier fallback | downgrade to a static frame, never redirect, DOM always readable | downgrade to a static frame; on no usable context the twin at the same URL with one line of explanation | Inverts the reference hard eject, `reports\2026-12-25-proscenium-research-11-reference-teardown.md` section 7 |
| Memory | flat over a 10 minute session on the hybrid routes | flat over a 10 minute journey with chapter switching | Proposal; low-end and integrated-GPU cost is unknown, as `docs\showcase.md` states for the showcase |
| Audio | Interval only: no AudioContext before a gesture, mute state with `aria-pressed` | none | `reports\2026-12-25-proscenium-research-09-audio.md` unlock pattern |

A site meets the bar when every row in its column is met on the pinned measurement and the
accessibility row passes its audit. One passed row does not carry a site.

## Finish rule

Proscenium is done when the three sites are built and meet the bar above. Every phase that no site
needs is deferred to after that: extend-plan steps, new effect phases, and every capability the
site list does not name wait until Counterform, Dry Lake and Interval pass. The lowest-numbered
module-map walk is retired in favor of `docs\site-build-order.md`; if a site turns out to need a
capability that no phase names, the capability becomes a phase row first, then a step.

## Owner rulings this page plans under (all PROVISIONAL)

The Designer's report raises three questions it will not answer. Each is marked PROVISIONAL here
with the recommended answer, so a site segment can be carved; none is decided by this page.

1. **Reduced motion for Counterform.** PROVISIONAL: option (a), the static twin becomes the page at
   the same URL and the canvas is not created. If the owner rules (b), one static frame per chapter
   with the shell hidden: Counterform's reduced-motion step changes, the twin becomes a separate
   artifact with its own reduced-motion row, and the parity bar's reduced-motion row changes with
   it. The tier-fallback step does not change.
2. **Does a shipped static twin satisfy downgrade-never-eject?** PROVISIONAL: yes, when the twin is
   at the same URL, there is no redirect, one line of explanation is shown, and every word of the
   journey is reachable there. If the owner says no: Counterform cannot be full-canvas under the
   existing boundary, the site becomes hybrid, and Counterform's fallback and margin steps change
   while the parity bar's tier-fallback row is rewritten.
3. **Is a visually hidden semantic shell plus a live mirror acceptable?** PROVISIONAL: yes, provided
   the document shell is the content source of truth (the canvas renders from the same content,
   the shell is not a transcript of canvas state) and the build-time twin ships. If the owner says
   no: research 02's rejection stands, no full-canvas site is buildable, and Counterform's margin,
   controls, status and twin steps are withdrawn.

## Conflicts kept on the page as an owner ruling

The 2026-12-25 owner ruling requires a real full-canvas build. It contradicts three recorded
decisions. Both sides stay visible; this page does not pick silently.

| Earlier decision | What it said | What the ruling says | Standing |
| --- | --- | --- | --- |
| `reports\2026-12-25-proscenium-research-02-gl-text-mirror.md` | Rendering text only in GL and hiding the DOM is rejected outright: it breaks selectability, copy, screen readers and SEO | Counterform draws its text in GL and keeps a hidden semantic shell | Owner ruling 2026-12-25 supersedes for this one site; research 02 still governs every hybrid site |
| `reports\2026-12-25-proscenium-research-10-a11y-resilience.md` section 3 | The empty-body full-canvas app is the anti-pattern Proscenium exists to avoid, rejected permanently | One site is full-canvas, with a shell, a live region and a twin - not an empty body | Owner ruling narrows the rejection to empty-body apps and keeps the shell requirement |
| `reports\2026-12-23-proscenium-research-synthesis.md` item 6 | The route-handoff contract is never an empty-body full-canvas page | Counterform never changes route and never has an empty body | Compatible only if rulings 1 to 3 above land as provisionally planned |

If the owner rules any of the three the other way, the row it governs is rewritten and the affected
Counterform step is re-cut before it is built. The three documents above then need a dated supersede
note or a dated narrow note; that edit is not made here.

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

It builds nothing, measures nothing, and decides none of the three open rulings. No frame time,
first-frame time or bundle size for any of the three sites has been measured; every such figure
here is a proposal or a reference run on other content.
