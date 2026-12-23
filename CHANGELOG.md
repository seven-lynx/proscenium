# Changelog

All notable changes to Proscenium are recorded here. This slice stays private (`private: true`)
and is not published to npm.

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
