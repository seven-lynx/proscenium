# Proscenium Brand Guidelines

**Concept**: A brass **proscenium arch** framing a deep stage, **velvet curtains** drawn back, and a **cyan WebGL2 frame** holding a warm spotlight diamond. A proscenium is the architectural opening a performance plays inside; Proscenium is the opening a WebGL2 scene plays inside, owning the lifecycle around it.

## Why It Fits

`proscenium` is the standalone lifecycle harness for the seven-lynx WebGL toolkit. The arch is the mount boundary (`mountStage`), the drawn curtains are the paused or reduced-motion frame, and the cyan outline is the live WebGL2 canvas. It never wraps `THREE.Scene`, `Mesh` or `Material`; it frames them. The mark stays readable at favicon size because it has three shapes only: an arch, two curtain wedges, and one rectangular stage aperture.

## Palette

| Token | Hex | Role | Contrast / Notes |
| --- | --- | --- | --- |
| `--stage-ink` | `#0B1020` | Auditorium Ink - icon tile, dark surfaces, primary wordmark on light | 17.28:1 against `#FFF4D6` (WCAG AAA) |
| `--stage-wall` | `#141B33` | Recessed Stage Indigo - inner wall and social-card panel | Structural dark surface |
| `--velvet-curtain` | `#B23A48` | Velvet Curtain Red - drawn curtain panels | Decorative on dark; 5.34:1 against `#FFF4D6` |
| `--curtain-shadow` | `#7A2330` | Curtain Fold Burgundy - curtain folds and subtitle ink on light | 9.08:1 against `#FFF4D6` (WCAG AAA) |
| `--brass-arch` | `#E0B45C` | Proscenium Brass - the arch frame, rules and registration ticks | 9.78:1 against `#0B1020` (WCAG AAA) |
| `--spotlight-ivory` | `#FFF4D6` | Spotlight Ivory - stage diamond, wordmark on dark, light surface | 17.28:1 against `#0B1020` (WCAG AAA) |
| `--webgl-cyan` | `#4CC9F0` | WebGL2 Cyan - active stage frame and technical captions | 9.85:1 against `#0B1020` (WCAG AAA) |

## Typography

- **Wordmark**: `IBM Plex Sans SemiBold` (fallback `Segoe UI Semibold`, `Inter`, system-ui), lowercase `proscenium` with `-0.02em` tracking.
- **Subtitle & technical captions**: `IBM Plex Mono Medium` (fallback `Cascadia Mono`, `Consolas`), uppercase with wide tracking for lifecycle and budget lines.
- **Minimum sizes**: wordmark 24 px; mono caption 11 px with at least 1.2 tracking.

## Clear Space & Sizing

- Maintain clear space around the icon tile of at least `1/8` of the mark's width (`64px` on the `512px` master canvas).
- Use `favicon.svg` at `16px-32px`; the 2 px cyan frame and 2 px diamond stay crisp at `16x16`.
- Use `mark.svg` from `24px` to `512px`; do not add a stroke around the rounded charcoal tile.
- Use `mark-mono.svg` (`currentColor`) for single-ink stamps, terminal headers, and theme overrides.
- Use `icon-512.png` for app/avatar surfaces with at least 64 px safe margin; use `social-card.png` (`1200x630`) for link previews.

## Do / Don't

- **Do** keep the frame-within-a-frame hierarchy: brass arch outside, curtains at the sides, cyan WebGL2 aperture centered on the stage.
- **Do** keep the cyan outline as the active-stage cue; pair it with text or shape so color is never the only signal.
- **Don't** replace the stage aperture with a camera lens, film reel or coffee cup (those belong to sibling marks).
- **Don't** add gradients, drop shadows, 3D bevels, or glow blur to the flat plates; the mark is flat vector geometry.
- **Don't** set the wordmark in all caps or change the lowercase `proscenium` spelling.

## Canonical Assets

- [`mark.svg`](mark.svg) - primary vector mark (`512x512` viewBox, transparent outside the rounded tile)
- [`mark-mono.svg`](mark-mono.svg) - single-ink `currentColor` vector mark
- [`logo.svg`](logo.svg) - horizontal mark + wordmark lockup (`680x160` viewBox)
- [`favicon.svg`](favicon.svg) - small-size `32x32` icon optimized for 16 px legibility
- [`icon-512.png`](icon-512.png) - `512x512` PNG product icon
- [`social-card.png`](social-card.png) - `1200x630` PNG link preview card
- [`social-card.svg`](social-card.svg) - source art for the social card
