# Proscenium
Stage 5 Shape for the seven-lynx WebGL toolkit. Name chosen by the owner 2026-12-23: **Proscenium**.
User: the seven-lynx owner and fleet agents building standalone web surfaces (interactive project dossiers, microsites, creative prototypes) that need a live visual layer.
Problem: every scene re-solves the same browser lifecycle - tiers, pause, reduced motion, hidden tab, lost context - so scenes either ship a runaway loop or skip the accessibility rules.
Outcome test: a new scene mounts with one call and passes the same mechanical checks without writing lifecycle code of its own.
Appetite: two days of agent work on one repo lane (10 working hours). Scope moves; the clock does not. If the kit is not demoable inside it, cut to the first slice and stop.

Inputs: `reports\2026-12-22-webgl-toolkit-research.md`, `-design.md`, `-redteam.md` (verdict SPIKE and required changes); the merged caustic-bench spike on seven-lynx-dot-com PR #35 / main `f02e4a4`,
measured in `seven-lynx-dot-com/docs/flagship-bench.md` (caustic.js 118,050 B brotli; route 120,907 B brotli; desktop p50 0.200 ms / p95 0.400 ms at 1440x900 DPR 1.75; mobile viewport p50 0.200 ms; 2D control arm p50 3.100 ms desktop; reduced motion 1 frame idle and 2 after one `ns:select`; pause and visibility verified; 3 full-screen passes).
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
No server data. In-memory stage state: `tier`, `paused`, `hidden`, `params`, `pointer`, frame counters and stats. Configuration is read from the DOM (root element and caller-named CSS custom properties).
Paused state per scene is kept in `sessionStorage` only (tab lifetime). Consumer scenes own their data; nothing is stored or deleted by the kit. The vendored noise source records its commit hash and MIT header in `src/noise.js`.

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
Phases 11-322 and the opt-in module map are in [docs/full-toolkit-scope.md](full-toolkit-scope.md). Phases 1-2 (first slice): lifecycle harness (`src/stage.js`, `src/tokens.js`, vendored `src/noise.js`, `docs/branding/` art baseline) and demo bench (`demo/bench.js`, `demo/bench-2d.js`, `tools/build-demo.mjs`, `tools/verify-demo.mjs`, `tools/measure-demo.mjs`).
Roadmap cap (owner delegated 2026-12-24): the plan runs at most 20 phases ahead of the built modules.
Ahead is counted as the highest phase number named in [docs/full-toolkit-scope.md](full-toolkit-scope.md) minus the highest phase number whose opt-in subpath exports a built module in `package.json`; an extend-plan step stops when the plan is 20 phases ahead.
Research update and release note (2026-12-23): Three deep dives (`reports\2026-12-23-proscenium-research-robustness.md`, `-craft.md`, `-assets.md`, synthesised in `-synthesis.md`) add: WebGL2 only; renderer dispose order (req-11); downgrade-only tiers with hysteresis, `MAX_TEXTURE_SIZE` and `pageshow` (req-12); headless CI verify vs local GPU measure;
v0.2 route handoff with dispose-on-route and RT cross-fade, never an empty-body full-canvas page; `RawShaderMaterial` default, exact peer `three@0.188.0`, no `three/addons/*`, SHA-256 vendor test, app-side loaders, lygia excluded; README records the 118,050 B brotli floor and reduced-motion headline.
Release note: new MIT repository and package, version 0.1.0 after first slice; zero runtime dependencies (peer three only); no effect on any existing repo or the seven-lynx-dot-com shell.
Phase 260 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) adds dust motes and sunbeam drift to the toolkit.
Phases 261-262 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add celtic knotwork and interlace braids, and shibori tie-dye and bound-resist folds to the toolkit.
Phases 263-267 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add viewport-aware DOM sync, decorative text mirror handoff, transition overlay and focus handoff, input capture and deterministic replay, and a live motion and memory governor to the toolkit.
Phases 268-272 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add critically damped interaction springs, a scroll-to-camera path with wheel inertia, a dev-only authoring overlay and shader hot-reload, software-GL downgrade with a reserved canvas box, and multi-mip bloom with an anamorphic streak to the toolkit.
Phases 273-277 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add DOM-first accessibility contract probes, gesture-gated procedural ambience, a shader program cache and batch queue, a transient render-target pool with mip-chain budgets, and a per-route performance probe and budget gate to the toolkit.
Phases 278-282 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add hero-first staged loading and an idle prefetch stream, a camera-journey scene data contract, always-on ambient life, texture-held particle state, and refresh-rate normalized pacing to the toolkit.
Phases 283-287 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add a user-preference and device-environment matrix, bidi and ligature-aware text mirror layout, gesture-gated canvas clip recording, a media and sensor consent gate, and deterministic share-card composition to the toolkit.
Phases 288-292 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add a continuous seek contract, cursor magnetic pull and spring follow, hero shader warm-up and time-to-first-frame, canvas box reserve and Core Web Vitals, and link pane spiral orbit to the toolkit.
Phases 293-297 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add route seam hold and DOM-only recovery, per-chapter idle vignettes, motion-token choreography beats, intentional chapter navigation and focus sync, and a procedural-first payload ceiling gate to the toolkit.
Phases 298-302 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add afterimage core morph and strand condensation, a chapter golden-frame matrix, route-by-route verification assertions, a low-tier performance sample and long-session soak, and a cursor ring press and trail contract to the toolkit.
Phases 303-307 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add scroll-velocity transition warp, self-hosted font subset manifest and fallback metrics, a DOM chapter progress rail, native details disclosure mirror sync, and a no-WebGL2 static CSS backdrop to the toolkit.
Phases 308-312 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add a DOM view-transition name registry, WebGL context restore and renderer rebuild, looping ambient creature splines, sticky scroll-track chapter geometry, and CSS containment and content-visibility guards to the toolkit.
Phases 313-317 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add offscreen canvas worker render handoff, route-intent prefetch and request priority, contrast and forced-colors canvas adaptation, long-task and shader-compile hitch telemetry, and a scene setup error boundary with readable DOM retry to the toolkit.
Phases 318-322 of [docs/full-toolkit-scope.md](full-toolkit-scope.md) add a passive-only input contract and coarse-pointer audit, context-limit tier gates and renderer-hint policy, a hero-subset readiness registry, a codec deferral and loader-boundary manifest, and a fixed-screen and native-scroll chapter mode contract to the toolkit.

## Site-grade build order
Decided by the owner 2026-12-24: extend-plan steps and new effect phases are paused until every listed phase is built.
A lane builds the lowest-numbered unbuilt phase on the list before any phase not on it:
- Phase 21 bridge: proof `test/bridge*.test.js`.
- Phase 24 text: proof `test/text*.test.js`.
- Phase 33 transitions: proof `test/transitions*.test.js`.
- Phase 197 intro: proof `test/intro*.test.js`.
- Phase 44 precompile: proof `test/precompile*.test.js`.
- Phase 28 caps: proof `test/caps*.test.js`.
- Phase 43 color: proof `test/color*.test.js`.
- Phase 25 a11y: proof `test/a11y*.test.js`.
- Phase 22 devtools: proof `test/devtools*.test.js`.
- Phase 34 golden: proof `test/golden*.test.js`.
- Phase 178 framing: proof `test/framing*.test.js`.
- Phase 32 workers: proof `test/workers*.test.js`.
