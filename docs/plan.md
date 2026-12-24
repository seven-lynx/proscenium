# Proscenium
Stage 5 Shape for the seven-lynx WebGL toolkit. Name chosen by the owner 2026-12-23: **Proscenium**.
User: the seven-lynx owner and fleet agents building standalone web surfaces (interactive project dossiers, microsites, creative prototypes) that need a live visual layer.
Problem: every scene re-solves the same browser lifecycle - tiers, pause, reduced motion, hidden tab, lost context - so scenes either ship a runaway loop or skip the accessibility rules.
Outcome test: a new scene mounts with one call and passes the same mechanical checks without writing lifecycle code of its own.
Appetite: two days of agent work on one repo lane (10 working hours). Scope moves; the clock does not. If the kit is not demoable inside it, cut to the first slice and stop.

Inputs: `reports\2026-12-22-webgl-toolkit-research.md`, `-design.md`, `-redteam.md` (verdict SPIKE and required changes); the merged caustic-bench spike on seven-lynx-dot-com PR #35 / main `f02e4a4`, measured in `seven-lynx-dot-com/docs/flagship-bench.md` (caustic.js 118,050 B brotli; route 120,907 B brotli; desktop p50 0.200 ms / p95 0.400 ms at 1440x900 DPR 1.75; mobile viewport p50 0.200 ms; 2D control arm p50 3.100 ms desktop; reduced motion 1 frame idle and 2 after one `ns:select`; pause and visibility verified; 3 full-screen passes).

## Non-goals
- Not imported into the current seven-lynx-dot-com shell - because that site stays CSS/SVG plus its route-scoped caustic bench exception and a <= 6 KB raw 2D fallback.
- No scene-graph wrapper over `THREE.Scene`, `Mesh`, `Material` or `Renderer` - because the app calls three.js directly and the red team's wrapper-gravity ceiling is <= 250 lines of glue.
- No WebGL text, UI or raycast hit-testing, no scroll hijacking, no timeline engine (GSAP, Theatre.js, Lenis, anime.js) - because the DOM stays the source of truth for text, focus and links.
- No asset loader, KTX2/glTF or multi-moment timeline in the first release - because the spike is a procedural scene and assets wait for a named caller.
- No physics or post-processing stack (Rapier, bloom, DoF) - because that is scene-specific, not the toolkit's job.
- No runtime dependency besides exact-pin peer `three@0.188.0`; `RawShaderMaterial` is the default shader path and shaders come only from vendored `ashima/webgl-noise` (MIT, header and pinned content hash) - because the kit must stay tiny and licence-clean; `lygia` is excluded permanently because its licence is Prosperity Public License 3.0.0 (noncommercial) plus a paid Patron licence.
- No WebGL1 path - because `three@0.188.0` is WebGL2-only; without WebGL2 there is no canvas and the DOM stays readable.
- No GPGPU particles, raymarching/SDF, multi-pass post-processing or in-world text - because those are scene code; the harness only manages the lifecycle and the base stage.
- No npm publish in this slice - because the public API must be stable and owner-reviewed first.
- Not the default for every page - because where motion does not need depth, CSS/SVG or the 2D canvas is the right choice.

## Data
No server data. In-memory stage state: `tier`, `paused`, `hidden`, `params`, `pointer`, frame counters and stats. Configuration is read from the DOM (root element and caller-named CSS custom properties). Paused state per scene is kept in `sessionStorage` only (tab lifetime). Consumer scenes own their data; nothing is stored or deleted by the kit. The vendored noise source records its commit hash and MIT header in `src/noise.js`.

## Interfaces
### `mountStage(root, { sceneFor, setup, selectEvent }) -> StageHandle`
- req-1: MUST throw a named `TypeError` before creating a canvas or starting a loop when `root` is missing or `sceneFor`/`setup` is absent.
- req-2: MUST create exactly one `<canvas aria-hidden="true" tabindex="-1">` inside a valid root and one requestAnimationFrame loop.
- req-3: MUST take `sceneFor(data, tier)` as a pure function returning plain target params and own a clamped lerp (delta capped at 0.05 s, 60 Hz-normalized).
- req-4: MUST accept `setup({ scene, tier, initialParams })` returning `{ update(params, pointer, dt), dispose() }` and MUST NOT wrap `THREE.Scene`, `Mesh`, `Material` or the renderer.
- req-5: MUST use `tier-0-static` (one frame at mount, one per selection event, no idle rAF loop) when `prefers-reduced-motion: reduce` matches, at boot or live.
- req-6: MUST flip `aria-pressed` on `[data-stage-pause]` and stop frame counting within one frame; MUST stop the loop when the document is hidden or the root is offscreen (<5%) and resume without a delta jump.
- req-7: MUST remove the canvas and leave the DOM readable with no uncaught error when a WebGL context is lost or unavailable.
- req-8: MUST have `handle.destroy()` cancel rAF, disconnect observers, remove listeners and remove the canvas.

### `readCssTokens(names, root?) -> Record<string, string>`
- req-9: MUST read computed CSS custom properties and return `''` for a missing name, never throwing.

### `handle.stats() -> { tier, framesRendered, frameMsP50, frameMsP95, drawCalls, paused, hidden, contextLost }`
- req-10: MUST return the read-only stats object; the demo exposes it as `window.__PROSCENIUM_STATS__`.
- req-11: MUST create the `THREE.WebGLRenderer` from its own canvas and hand `{ renderer, gl }` into `setup()`; `handle.destroy()` MUST call `setup().dispose()`, `renderer.dispose()`, `renderer.forceContextLoss()`, then remove the canvas.
- req-12: MUST resolve tiers downgrade-only with hysteresis (reduced-motion, hidden/offscreen/pause, viewport/DPR, frame cost), read `MAX_TEXTURE_SIZE` and texture-unit limits from the context, and re-validate on `pageshow` (persisted).

## Risks
| Risk | Assumption | Impact | Cheapest test | Timebox |
|---|---|---|---|---|
| Wrapper gravity | Glue stays a lifecycle harness | Kit becomes a framework | `test/glue.test.js`: no Scene/Mesh/Material construction in src; line count <= 250 | first slice |
| Bundle bloat | three + glue + bench stay <= 150 KB br; glue <= 4.5 KB br | Budget breach on small sites | `tools/build-demo.mjs` + `tools/verify-demo.mjs --check` byte rows; glue measured alone | first slice |
| Frame cost | desktop p50 <= 2.0 ms / p95 <= 3.0 ms; mobile viewport <= 3.5 ms | Jank on weak GPUs | `node tools/measure-demo.mjs --check` (1440x900 DPR 1.75 and 390x844 DPR 1.25) | first slice |
| Low-end GPU unknown | Only RTX 3060 Ti measured so far | Overpromise | one integrated/software GL run or a stated "unknown" in README | before release |
| Accessibility lifecycle regressions | Reduced motion, pause, visibility, context loss each covered | Motion against user setting | `tools/verify-demo.mjs --check`: frame counts per state, canvas removal on forced `WEBGL_lose_context` | first slice |
| Licence / vendored shader | Only ashima, header and hash kept | Licence breach | `test/vendor.test.js` checks header/hash; vendor record in README | first slice |
| Shell import | Site build never references the package | Scope creep/regression | README boundary + `git grep` on seven-lynx-dot-com returns no Proscenium import | first slice |
| SwiftShader cost | Headless SwiftShader is for correctness, not perf | Budget misjudged in CI | `verify-demo.mjs --headless` is CI; `measure-demo.mjs` local GPU only, never a gate | first slice |
| No WebGL2 | Old iOS/pre-WebGL2 devices | No canvas, DOM only | context-creation-failure test plus README boundary line | first slice |

## Done
- Acceptance: a fresh empty checkout runs `npm test` and `node tools/verify-demo.mjs --check`; the demo mounts with one `mountStage` call and one `sceneFor`/`setup`; no lifecycle code lives in the app.
- Definition of done: code merged; tests green; verify-demo and measure-demo pass by hand once; README runs from an empty checkout; licence/vendor record present; no runtime dependency besides peer three; the site shell still does not import it.

## Verification
| Req | Test or command | Environment | Evidence |
|---|---|---|---|
| req-1 | `test/stage.test.js` | local Node | pass line |
| req-2 | `test/stage.test.js` | local Node | pass line |
| req-3 | `test/director.test.js` | local Node | pass line |
| req-4 | `test/glue.test.js` | local Node | pass line (no Scene/Mesh/Material wrapper) |
| req-5 | `tools/verify-demo.mjs --check` | local Chromium | framesRendered rows |
| req-6 | `tools/verify-demo.mjs --check` | local Chromium | frame count + lastDelta rows |
| req-7 | `test/stage.test.js` + `tools/verify-demo.mjs --check` | local | pass line and canvas removal |
| req-8 | `test/stage.test.js` | local Node | pass line |
| req-9 | `test/tokens.test.js` | local Node | pass line |
| req-10 | `test/stage.test.js` | local Node | stats object shape |
| req-11 | `test/lifecycle.test.js` | local Node | dispose order and forced loss |
| req-12 | `test/tiers.test.js` | local Node | downgrade only, hysteresis, context limits |
| budget-1 | `tools/verify-demo.mjs --check` | local build | total <= 150 KB br; glue <= 4.5 KB br |
| perf-1 | `tools/measure-demo.mjs --check` | local Chromium | p50/p95 per viewport |
| glue-1 | `test/glue.test.js` | local Node | no wrapper, glue <= 250 lines |
| vendor-1 | `test/vendor.test.js` | local Node | MIT header and pinned hash |
| shell-1 | `git grep "@seven-lynx/proscenium"` in seven-lynx-dot-com | local | no matches |

## First slice
One standalone repository (`seven-lynx/proscenium`, package `@seven-lynx/proscenium`, MIT) with the lifecycle harness and the smallest demo: `mountStage` + `readCssTokens`, one procedural point-field scene and a 2D canvas control arm on the same DOM, an esbuild build, and one verification script that proves the budgets and accessibility rows. Walking skeleton, not the finished library.
## Roadmap
Phases 11-18 and the opt-in module map are in [docs/full-toolkit-scope.md](full-toolkit-scope.md).
### Phases 19-25: production toolkit (owner direction, 2026-12-23)
- Phase 19 asset pipeline upgrades: per-asset timeout, retry, progress events and caller-supplied KTX2/glTF/Draco/meshopt loader seams with worker limits and tier variants; proof `test/assets*.test.js` plus the assets demo arm; Phase 20 audio and AV sync: Web Audio clock, gesture unlock, audio-driven timeline playback and pause/mute on tier; proof `test/audio*.test.js` plus an audio demo arm. Phase 21 DOM-to-WebGL bridge: DOM anchor projection, CSS token-to-uniform binding and canvas rect sync behind readable DOM; proof `test/bridge*.test.js` plus DOM-proxy verify rows; Phase 22 devtools and performance: stats snapshot, HUD overlay, GL error watch and opt-in GPU timer diagnostics; proof `test/devtools*.test.js` plus zero-error HUD rows in verify-demo.
- Phase 23 lighting and reflections: tiered shadow rig, planar reflection/refraction pass and environment intensity binding; proof `test/lighting*.test.js` plus pass-count rows; Phase 24 in-world text: opt-in MSDF/SDF atlas text helper with DOM fallback and no default-import cost; proof `test/text*.test.js` plus a showcase fallback row. Phase 25 accessibility and posters: reduced-motion static poster per scene and focus/pause audit helpers; proof `test/a11y*.test.js` plus verify-demo poster and static-frame rows.
### Phases 26-30: production toolkit II (owner direction, 2026-12-23)
- Phase 26 procedural geometry: opt-in `./geometry` builders (curve, tube, ribbon, noise-displaced plane) with tier LOD and dispose; proof `test/geometry*.test.js` plus a geometry demo arm; Phase 27 media textures: opt-in `./media` video and image-sequence textures synced to pause, visibility and reduced-motion poster; proof `test/media*.test.js` plus a media demo arm. Phase 28 capability probes: extension matrix (float targets, anisotropic filtering, parallel compile, compressed formats) feeding tier resolution; proof `test/caps*.test.js`; Phase 29 capture and posters: deterministic still poster and gesture-gated sequence capture; proof `test/capture*.test.js` plus verify-demo poster rows. Phase 30 types and API reference: generated `.d.ts` declarations for every subpath, API reference and cookbook; proof `test/types*.test.js`.
### Phases 31-35: production toolkit III (owner direction, 2026-12-23)
- Phase 31 scene recipes and starters: opt-in `./recipes` catalog of proven scene descriptors with tier hints and reduced-motion poses, never a scene-graph wrapper; proof `test/recipes*.test.js` plus a showcase recipe row; Phase 32 worker offload: opt-in `./workers` pool for decode and simulation with transfer lists and main-thread fallback; proof `test/workers*.test.js` plus a worker-fallback demo arm. Phase 33 seamless view transitions: canvas snapshot to DOM route transition helper using the View Transitions API with a reduced-motion cut; proof `test/transitions*.test.js` plus showcase route rows; Phase 34 visual regression: golden-frame capture, tolerance compare and deterministic diff reports wired into verify and measure; proof `test/golden*.test.js` plus golden rows. Phase 35 publish and API stability: owner-reviewed API freeze, tarball install smoke, provenance and SBOM checks; proof `test/publish*.test.js`.
### Phases 36-40: production toolkit IV (owner direction, 2026-12-23)
- Phase 36 shader library: opt-in `./shaders` catalog of project-authored MIT GLSL granules (2D signed-distance shapes, caustics, grain, gradient) with MIT headers, pinned SHA-256 and tier defaults; proof `test/shaders*.test.js` plus a shader demo arm.
- Phase 37 LOD and batching: opt-in `./lod` distance LOD selection, static batch merge descriptors and culling hints with tier thresholds; proof `test/lod*.test.js` plus a LOD demo arm.
- Phase 38 offline and prefetch: opt-in `./offline` manifest-driven precache, route/variant prefetch, a service-worker seam and an offline poster fallback; proof `test/offline*.test.js` plus a showcase offline row.
- Phase 39 device matrix and soak: cross-browser and software-GL conformance matrix, sustained soak measurement and published device frame tables; proof `test/soak*.test.js` plus measure rows; Phase 40 custom element embed: opt-in `./element` `<proscenium-stage>` custom element with attribute and CSS-token binding, disconnect destroy and CSP-safe build; proof `test/element*.test.js` plus a showcase embed row.
- Phases 1-2 (first slice): lifecycle harness (`src/stage.js`, `src/tokens.js`, vendored `src/noise.js`, `docs/branding/` art baseline) and demo bench (`demo/bench.js`, `demo/bench-2d.js`, `tools/build-demo.mjs`, `tools/verify-demo.mjs`, `tools/measure-demo.mjs`).
### Phases 41-45: production toolkit V (owner direction, 2026-12-23)
- Phase 41 scene test kit: opt-in `./testing` deterministic seeded PRNG, fixed-step clock, fake canvas/renderer seams and structural assertion rows (frame counts, draw calls, zero GL errors, listener teardown) for scene CI; proof `test/testing*.test.js` plus headless verify rows; Phase 42 camera rig and paths: opt-in `./camera` keyframed camera path, look-at framing, pointer parallax and reduced-motion static framing without wrapping three cameras; proof `test/camera*.test.js` plus a showcase camera row.
- Phase 43 color and contrast: opt-in `./color` sRGB/linear conversion, CSS-token palette merge, exposure/tone-mapping descriptors and WCAG contrast checks for DOM-on-canvas pairs; proof `test/color*.test.js` plus contrast rows; Phase 44 shader precompile: opt-in `./precompile` KHR_parallel_shader_compile polling, mount-time warmup with timeout, shader source hash manifest and a GL error ring buffer; proof `test/precompile*.test.js` plus zero-error verify rows; Phase 45 docs cookbook: generated API reference from the subpath exports plus per-module cookbook recipes and a docs build check; proof `test/docs*.test.js` plus docs build rows.
### Phases 46-50: production toolkit VI (owner direction, 2026-12-23)
- Phase 46 depth of field and focus: opt-in `./focus` focus distance and aperture descriptors, circle-of-confusion math and tiered bokeh pass; proof `test/focus*.test.js` plus post pass rows; Phase 47 anti-aliasing and jitter: opt-in `./sampling` MSAA/FXAA descriptors, Halton jitter sequence and tier sample counts; proof `test/sampling*.test.js` plus verify rows. Phase 48 motion blur and shutter: opt-in `./motion` shutter interval, previous-view matrices and reduced-motion blur freeze; proof `test/motion*.test.js` plus pass rows; Phase 49 sprite atlases and flipbooks: opt-in `./atlas` atlas packing descriptors, frame lookup, tier frame caps and reduced-motion poster frame; proof `test/atlas*.test.js` plus an atlas demo arm. Phase 50 render graph and budgets: opt-in `./graph` pass-graph validation, target aliasing and per-frame pass/draw budget ledger; proof `test/graph*.test.js` plus verify rows.
### Phases 51-55: production toolkit VII (owner direction, 2026-12-23)
- Phase 51 volumetric fog and light shafts: opt-in `./volumetric` height fog density and phase descriptors, raymarch post pass and reduced-motion static density; proof `test/volumetric*.test.js` plus pass rows; Phase 52 screen-space reflections and decals: opt-in `./decal` projected decal descriptors, reflection blur weights and tier budgets; proof `test/decal*.test.js` plus pass rows. Phase 53 water and fluid surfaces: opt-in `./water` wave spectrum, ripple state and tier resolution budgets; proof `test/water*.test.js` plus a water demo arm; Phase 54 trails and ribbons: opt-in `./trails` history ring buffer, fade curve and tier point caps; proof `test/trails*.test.js` plus pass rows. Phase 55 terrain and heightfields: opt-in `./terrain` heightfield chunk LOD, splat weight normalisation and tier radius; proof `test/terrain*.test.js` plus LOD demo rows.
### Phases 56-60: production toolkit VIII (owner direction, 2026-12-23)
- Phase 56 skeletal animation and morph targets: opt-in `./skeleton` joint palette packing, skin-weight normalisation, morph weight blending and tier bone caps; proof `test/skeleton*.test.js` plus a skinned demo arm; Phase 57 sky and atmosphere with time of day: opt-in `./sky` analytic scattering gradient, sun and moon placement, time-of-day keyframes and reduced-motion static sky; proof `test/sky*.test.js` plus sky demo rows. Phase 58 gaussian splats and point clouds: opt-in `./splat` splat descriptor validation, depth-sorted draw order, tier splat caps and reduced-motion poster; proof `test/splat*.test.js` plus a splat demo arm. Phase 59 global illumination probes and lightmaps: opt-in `./gi` lightmap UV descriptors, spherical-harmonics irradiance probes, tier probe counts and fixed reduced-motion blend; proof `test/gi*.test.js` plus GI verify rows; Phase 60 cloth and soft-body surfaces: opt-in `./cloth` deterministic verlet grid, pinned vertices, wind and gravity forces, tier resolution and reduced-motion rest pose; proof `test/cloth*.test.js` plus cloth demo rows.
### Phases 61-65: production toolkit IX (owner direction, 2026-12-23)
- Phase 61 raymarching and SDF: opt-in `./sdf` signed-distance primitives, smooth union, sphere-trace GLSL snippet, tier step budgets and reduced-motion static frame; proof `test/sdf*.test.js` plus raymarch pass rows; Phase 62 lens and film effects: opt-in `./lens` chromatic aberration, lens distortion, vignette and film gate descriptors with tier tap budgets; proof `test/lens*.test.js` plus post pass rows. Phase 63 foliage and wind: opt-in `./foliage` wind field, foliage card descriptors, tier density and reduced-motion rest pose; proof `test/foliage*.test.js` plus foliage demo rows. Phase 64 skinned crowds: opt-in `./crowd` instanced skinned crowd descriptors, phase offsets, tier crowd caps and reduced-motion freeze; proof `test/crowd*.test.js` plus crowd demo rows; Phase 65 inverse kinematics: opt-in `./ik` analytic two-bone IK, look-at constraints, spring-bone secondary motion and tier iteration budgets; proof `test/ik*.test.js` plus pose rows.
### Phases 66-70: production toolkit X (owner direction, 2026-12-23)
- Phase 66 hair and fur shells: opt-in `./fur` shell-layer descriptors, strand comb noise, tier shell counts and reduced-motion rest pose; proof `test/fur*.test.js` plus fur demo rows; Phase 67 subsurface scattering and translucency: opt-in `./sss` wrap-diffuse and thickness attenuation descriptors, tier sample budgets and reduced-motion static; proof `test/sss*.test.js` plus pass rows. Phase 68 thin-film iridescence and glass: opt-in `./iridescence` dispersion and thin-film interference descriptors with tier tap budgets; proof `test/iridescence*.test.js` plus material demo rows. Phase 69 holograms and scanline fields: opt-in `./holo` fresnel rim, scanline sweep and glitch-slice descriptors with reduced-motion static hologram; proof `test/holo*.test.js` plus holo demo rows; Phase 70 flow fields and advection: opt-in `./flow` curl-noise field, advected particle descriptors, tier step caps and reduced-motion poster; proof `test/flow*.test.js` plus flow demo rows.
### Phases 71-75: production toolkit XI (owner direction, 2026-12-23)
- Phase 71 occlusion and contact shadows: opt-in `./ao` hemisphere-kernel ambient occlusion, depth-aware blur, tier tap budgets and reduced-motion static AO; proof `test/ao*.test.js` plus post pass rows; Phase 72 clustered lighting: opt-in `./lights` tile and cluster light lists, froxel depth slicing, tier light and cluster caps; proof `test/lights*.test.js` plus pass rows. Phase 73 order-independent transparency: opt-in `./transparency` weighted-blend accumulation descriptors, depth-peel layers and tier layer caps; proof `test/transparency*.test.js` plus pass rows. Phase 74 deterministic simulation replay: opt-in `./replay` seeded fixed-step snapshot ring, seek and tier bake stride; proof `test/replay*.test.js` plus demo rows; Phase 75 stereoscopic and XR views: opt-in `./stereo` per-eye projection offsets, multiview capability probe and tier render-scale caps; proof `test/stereo*.test.js` plus verify rows.

## Research update (2026-12-23)
Three deep dives (`reports\2026-12-23-proscenium-research-robustness.md`, `-craft.md`, `-assets.md`, synthesised in `-synthesis.md`) add: WebGL2 only; renderer dispose order (req-11); downgrade-only tiers with hysteresis, `MAX_TEXTURE_SIZE` and `pageshow` (req-12); headless CI verify vs local GPU measure; v0.2 route handoff with dispose-on-route and RT cross-fade, never an empty-body full-canvas page; `RawShaderMaterial` default, exact peer `three@0.188.0`, no `three/addons/*`, SHA-256 vendor test, app-side loaders, lygia excluded; README records the 118,050 B brotli floor and reduced-motion headline.

## Release note / version impact
New MIT repository and package, version 0.1.0 after first slice; zero runtime dependencies (peer three only); no effect on any existing repo or the seven-lynx-dot-com shell.
