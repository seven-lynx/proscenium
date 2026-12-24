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

## User guide

See the [user guide](docs/user-guide.md) for the `mountStage` contract, tiers and lifecycle,
CSS tokens, the director helpers, and the demo and verification commands.

## Demo bench

`demo/index.html` is one DOM with two arms: `demo/bench.js` is the WebGL2 arm (a procedural
point field in three full-screen `RawShaderMaterial` passes, built with esbuild; tree-shaken
`three` is bundled only into the demo) and `demo/bench-2d.js` is the 2D canvas control arm.
Both mount on the same page and share the pause button, selection event and status line.
`demo/bench-2d.js` is a comparison baseline, not a library path.

From an empty checkout:

```
npm install
npm run build:demo          # node tools/build-demo.mjs; writes demo/dist/*.js
node tools/verify-demo.mjs --check --headless
node tools/measure-demo.mjs --check
```

- `npm install` installs the exact peer `three@0.188.0` for the demo and `esbuild@0.28.2` as
dev dependencies only; the runtime package still has zero dependencies. `esbuild` may print
an install-script notice on npm 12; its platform binary is already installed.
- `tools/build-demo.mjs` prints the built bytes: the demo arms are 120,416 B (WebGL) and
  2,679 B (2D) brotli; the library glue (`demo/dist/proscenium.js`) is 3,530 B brotli.
- `node tools/verify-demo.mjs --check --headless` is the CI correctness check, 24 checks:
  bundle bytes (total <= 150 KB brotli, glue <= 4.5 KB brotli), reduced-motion frames (1 idle,
  2 after one select), pause, visibility, forced `WEBGL_lose_context` loss, asset progress and
  disposal, post pass counts, particle caps and destroys, and no external or asset requests.
  `--headless` uses SwiftShader for correctness only, never performance.
- `node tools/measure-demo.mjs --check` runs on the local GPU only and is never a CI gate.
  On the RTX 3060 Ti reference run at 1440x900 DPR 1.75 the work was p50 0.200 ms / p95
  0.400 ms; at 390x844 DPR 1.25 it was p50 0.200 ms / p95 0.300 ms, with 3 draw calls per
  frame. Low-end or integrated GPU frame cost is still unknown; SwiftShader is not a
  performance measurement. The reference floor is the 118,050 B brotli caustic bench.
- The scripts find Chrome/Chromium on the usual paths; set `CHROME_PATH` to point at another
  binary.
- The post arm (`?arm=post`, with `&tier=low` forcing the low pass set) runs the point field
  through `passesFor(tier)`: bloom, grain/vignette and grade on high; grain/vignette and grade
  on low; reduced-motion static paints one post frame. Its built bundle `demo/dist/post.js` is
  123,099 B brotli. On the RTX 3060 Ti reference run at 1440x900 DPR 1.75 the work was p50
  0.200 ms / p95 0.400 ms; at 390x844 DPR 1.25 it was p50 0.200 ms / p95 0.300 ms, with 4
  draw calls (scene plus three passes). `verify-demo.mjs --check` asserts the high pass count
  (3), the low pass count (2) and the single static post frame.
- The assets arm (`?arm=assets`) loads the committed glTF through an app-side `GLTFLoader` and
  the asset registry; its built bundle `demo/dist/assets.js` is 135,289 B brotli and the verify
  run records progress 0/0 -> 0/1 -> 1/1 then disposal.
- The particles arm (`?arm=particles`) runs the GPGPU particle field through `createParticles`;
  its built bundle `demo/dist/particles.js` is 119,766 B brotli, with the low tier capped at
  8,192 and the system disposed on destroy.

To view the bench by hand, serve the repository root with any static server and open
`/demo/index.html` (the WebGL2 arm), `/demo/index.html?arm=2d` (the 2D control arm),
`/demo/index.html?arm=assets`, `/demo/index.html?arm=post` or `/demo/index.html?arm=particles`.
Vendored shader source is `src/noise.js`, ashima/webgl-noise at commit
`6abed1e77ed1e18b181627c35f688eb30c9fe75e`, with its MIT header and pinned SHA-256
`bf18982b8edd25218b5096cba6f7838a0508416be51acd1fd88d0ba8acb5169e` guarded by
`test/vendor.test.js`.

## Showcase

`showcase/index.html` is the in-repo showcase page (version 0.2.0): two routes (hero and
project) on one stage, a PBR hero loaded through an app-side `GLTFLoader`, the environment
helper, a procedural shader backdrop, `passesFor(tier)` post, a passive scroll timeline,
hover/select picking with focusable DOM proxies, a GPGPU particle field, asset progress and
tier variants, a reduced-motion static variant and a no-WebGL2 DOM fallback.

```
node tools/build-showcase.mjs --check
node tools/verify-showcase.mjs --check --headless   # CI correctness; SwiftShader, not perf
node tools/measure-showcase.mjs --check             # local GPU only; never a CI gate
```

Measured in this tree: the showcase ships 167,994 B brotli <= 250 KB (`showcase/dist/showcase.js`
149,871 B, `showcase/index.html` 1,949 B, `showcase/assets/hero.gltf` 16,174 B). On the local
GPU (RTX 3060 Ti, ANGLE D3D11): 1440x900 DPR 1.75 p50 0.200 ms / p95 0.400 ms with 6 draw
calls and 3 passes; 390x844 DPR 1.25 p50 0.200 ms / p95 0.500 ms with 5 draw calls and 2
passes. Low-end or integrated GPU cost is unknown. The full row table and verify rows live in
[docs/showcase.md](docs/showcase.md).

## Release and version

The current version is `0.2.0` (MIT, `private: true`; not published to npm in this slice).
Release notes live in [CHANGELOG.md](CHANGELOG.md). The package stays zero-runtime-dependency
with the exact peer `three@0.188.0`; the release tag is cut from a green `main` at gate time.
`node scripts/badges.mjs --check` and `.github/workflows/ci.yml` guard the tree.

## Plan and record

The plan is `docs/plan.md`. The full toolkit scope (phases 11-18, opt-in modules and budgets)
is [docs/full-toolkit-scope.md](docs/full-toolkit-scope.md). The record is
`node rundown.mjs brief`, and every verb reads the show in `.rundown/`, which is local to
this clone and never committed.

## Badges

![progress](docs/badges/progress.svg)

`docs/platforms.json` is the entry; `docs/badges/` is rendered from it and never edited by hand.

```
node scripts/badges.mjs          # write every image the entry asks for
node scripts/badges.mjs --check  # exit 1 when one is stale, missing or orphaned
```
