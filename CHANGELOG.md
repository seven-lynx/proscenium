# Changelog

All notable changes to Proscenium are recorded here. This slice stays private (`private: true`)
and is not published to npm.

## [0.2.0] - 2026-12-23

### Added

- The in-repo `showcase/` page: one stage and two routes (hero, project) with a PBR hero loaded
  through an app-side `GLTFLoader` and the environment helper, a procedural `RawShaderMaterial`
  backdrop, post through `passesFor(tier)` (bloom, grain/vignette and grade), a passive scroll
  timeline through `createTimelineDriver`, hover/select picking with focusable DOM proxies
  (`aria-pressed`, keyboard Enter/Space), a GPGPU particle field on the hero route, asset
  registry progress and tier variants, upcoming-route preload, a reduced-motion static
  variant and a no-WebGL2 DOM fallback.
- `tools/build-showcase.mjs` (esbuild, prints the bytes table and fails over the 250 KB
  brotli budget), `tools/verify-showcase.mjs --check --headless` (17 correctness checks) and
  `tools/measure-showcase.mjs --check` (local GPU only, never a CI gate).
- [docs/showcase.md](docs/showcase.md) with the measured byte and frame tables.
- The opt-in capability modules (`./assets`, `./materials`, `./post`, `./timeline`, `./input`,
  `./particles`, `./scenes`) and their demo bench arms: `?arm=assets` with an app-side
  `GLTFLoader` and the asset registry, `?arm=post` through `passesFor(tier)`, and
  `?arm=particles` through `createParticles`.

### Measured

- Demo bench built bytes: WebGL 120,416 B, 2D 2,679 B (total 123,095 B brotli <= 150 KB), glue
  3,530 B brotli <= 4.5 KB, assets 135,289 B, post 123,099 B, particles 119,766 B.
  `node tools/verify-demo.mjs --check --headless` passes 24 checks.

- Showcase shipped bytes: 167,994 B brotli total <= 250 KB (`showcase/dist/showcase.js`
  149,871 B, `showcase/index.html` 1,949 B, `showcase/assets/hero.gltf` 16,174 B).
- Local GPU (RTX 3060 Ti, ANGLE D3D11): 1440x900 DPR 1.75 p50 0.200 ms / p95 0.400 ms, 6 draw
  calls and 3 passes; 390x844 DPR 1.25 p50 0.200 ms / p95 0.500 ms, 5 draw calls and 2 passes.
  Low-end or integrated GPU frame cost is unknown.
- `node tools/verify-showcase.mjs --check --headless` passes 17 checks; `npm test` passes.

### Boundaries

- Same boundaries as 0.1.0: WebGL2 only with a readable DOM fallback, exact peer
  `three@0.188.0`, zero runtime dependencies, MIT licence, private and never imported into the
  seven-lynx-dot-com 25 KB shell.

## [0.1.0] - 2026-12-23

### Added

- The lifecycle harness: `mountStage(root, options)` owns one decorative canvas, one WebGL2
  renderer and the loop: tier resolution, pause, visibility, reduced motion (one frame at mount,
  one per selection, no idle rAF), context-loss fallback and ordered teardown.
- `readCssTokens(names, root)` for computed CSS custom properties.
- The pure scene director: `createDirector`, `clampDelta`, `lerpAlpha` and `stepParams`.
- Vendored `ashima/webgl-noise` in `src/noise.js` (MIT header, pinned commit
  `6abed1e77ed1e18b181627c35f688eb30c9fe75e`, SHA-256
  `bf18982b8edd25218b5096cba6f7838a0508416be51acd1fd88d0ba8acb5169e`), guarded by
  `test/vendor.test.js`.
- The shared-DOM demo bench: `demo/bench.js` (WebGL2, three full-screen `RawShaderMaterial`
  passes) and `demo/bench-2d.js` (2D canvas control arm), built by `tools/build-demo.mjs`.
- `tools/verify-demo.mjs --check --headless` (11 correctness checks: bytes, shader path,
  network, reduced motion, pause, visibility, context loss) and
  `tools/measure-demo.mjs --check` (local GPU only, never a CI gate).
- The art baseline under `docs/branding/` and badges under `docs/platforms.json`.
- Lane rules in `docs/lane-rules.md` and the CI workflow `.github/workflows/ci.yml`.

### Measured

- Demo total 123,046 B brotli (bench.js 120,367 + bench-2d.js 2,679); library glue 3,440 B
  brotli <= 4.5 KB; reference floor 118,050 B brotli for the caustic bench.
- Local GPU (RTX 3060 Ti): 1440x900 DPR 1.75 p50 0.200 ms / p95 0.400 ms; 390x844 DPR 1.25
  p50 0.200 ms / p95 0.300 ms; 3 draw calls per frame. Low-end or integrated GPU frame cost is
  unknown.
- `node tools/verify-demo.mjs --check --headless` passes 11 checks; `npm test` passes.

### Boundaries

- WebGL2 only: no WebGL2 means no canvas and the DOM stays readable.
- Private: no npm publish in this slice; MIT licence; exact peer `three@0.188.0`; zero runtime
  dependencies.
- Never imported into the seven-lynx-dot-com 25 KB shell.
