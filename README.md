# Proscenium

Proscenium is the standalone WebGL2 lifecycle harness for the seven-lynx toolkit: one place
that owns tier resolution, pause, visibility, reduced motion, context loss and teardown so a
scene does not have to re-solve the browser lifecycle.

## Boundaries

- Standalone only, never imported into the seven-lynx-dot-com 25 KB shell.
- WebGL2 only. No WebGL2 = no canvas, DOM stays readable.
- Reduced-motion is a first-class tier and the headline: one frame at mount, one per selection
  event, and no idle rAF.
- Procedural-first default; loaders stay app-side, so callers bring `three/addons/loaders/*`.
- Shaders: `RawShaderMaterial` is the default shader path; it avoids three's ShaderChunk/lighting
  path and keeps the lifecycle glue small.
- Measured floor: 118,050 B brotli for the caustic bench (three + scene); the Proscenium glue
  target is <= 4.5 KB brotli.
- Exact peer `three@0.188.0`, zero runtime dependencies, MIT.

## Plan and record

The plan is `docs/plan.md`. The record is `node rundown.mjs brief`, and every verb reads
the show in `.rundown/`, which is local to this clone and never committed.

## Badges

![progress](docs/badges/progress.svg)

`docs/platforms.json` is the entry; `docs/badges/` is rendered from it and never edited by hand.

```
node scripts/badges.mjs          # write every image the entry asks for
node scripts/badges.mjs --check  # exit 1 when one is stale, missing or orphaned
```
