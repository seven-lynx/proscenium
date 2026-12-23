# Proscenium

Stage 5 Shape for the seven-lynx WebGL toolkit. Name chosen by the owner 2026-12-23: **Proscenium**.

User: the seven-lynx owner and fleet agents building standalone web surfaces (interactive project
dossiers, microsites, creative prototypes) that need a live visual layer.
Problem: every scene re-solves the same browser lifecycle - tiers, pause, reduced motion, hidden
tab, lost context - so scenes either ship a runaway loop or skip the accessibility rules. Outcome
test: a new scene mounts with one call and passes the same mechanical checks without writing
lifecycle code of its own.
Appetite: two days of agent work on one repo lane (10 working hours). Scope moves; the clock does
not. If the kit is not demoable inside it, cut to the first slice and stop.

Inputs: `reports\2026-12-22-webgl-toolkit-research.md`, `-design.md`, `-redteam.md` (verdict SPIKE
and required changes); the merged caustic-bench spike on seven-lynx-dot-com PR #35 / main `f02e4a4`,
measured in `seven-lynx-dot-com/docs/flagship-bench.md` (caustic.js 118,050 B brotli; route
120,907 B brotli; desktop p50 0.200 ms / p95 0.400 ms at 1440x900 DPR 1.75; mobile viewport p50
0.200 ms; 2D control arm p50 3.100 ms desktop; reduced motion 1 frame idle and 2 after one
`ns:select`; pause and visibility verified; 3 full-screen passes).

## Non-goals
- Not imported into the current seven-lynx-dot-com shell - because that site stays CSS/SVG plus its route-scoped caustic bench exception and a <= 6 KB raw 2D fallback.
- No scene-graph wrapper over `THREE.Scene`, `Mesh`, `Material` or `Renderer` - because the app calls three.js directly and the red team's wrapper-gravity ceiling is <= 250 lines of glue.
- No WebGL text, UI or raycast hit-testing, no scroll hijacking, no timeline engine (GSAP, Theatre.js, Lenis, anime.js) - because the DOM stays the source of truth for text, focus and links.
- No asset loader, KTX2/glTF or multi-moment timeline in the first release - because the spike is a procedural scene and assets wait for a named caller.
- No physics or post-processing stack (Rapier, bloom, DoF) - because that is scene-specific, not the toolkit's job.
- No runtime dependency besides peer `three@0.188.0`, and shaders only from vendored `ashima/webgl-noise` (MIT, header and pinned hash) - because the kit must stay tiny and licence-clean; `lygia` stays blocked until per-file licence headers exist.
- No npm publish in this slice - because the public API must be stable and owner-reviewed first.
- Not the default for every page - because where motion does not need depth, CSS/SVG or the 2D canvas is the right choice.

## Data
No server data. In-memory stage state: `tier`, `paused`, `hidden`, `params`, `pointer`, frame
counters and stats. Configuration is read from the DOM (root element and caller-named CSS custom
properties). Paused state per scene is kept in `sessionStorage` only (tab lifetime). Consumer
scenes own their data; nothing is stored or deleted by the kit. The vendored noise source records
its commit hash and MIT header in `src/noise.js`.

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

## Done
- Acceptance: a fresh empty checkout runs `npm test` and `node tools/verify-demo.mjs --check`; the
  demo mounts with one `mountStage` call and one `sceneFor`/`setup`; no lifecycle code lives in
  the app.
- Definition of done: code merged; tests green; verify-demo and measure-demo pass by hand once;
  README runs from an empty checkout; licence/vendor record present; no runtime dependency besides
  peer three; the site shell still does not import it.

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
| budget-1 | `tools/verify-demo.mjs --check` | local build | total <= 150 KB br; glue <= 4.5 KB br |
| perf-1 | `tools/measure-demo.mjs --check` | local Chromium | p50/p95 per viewport |
| glue-1 | `test/glue.test.js` | local Node | no wrapper, glue <= 250 lines |
| vendor-1 | `test/vendor.test.js` | local Node | MIT header and pinned hash |
| shell-1 | `git grep "@seven-lynx/proscenium"` in seven-lynx-dot-com | local | no matches |

## First slice
One standalone repository (`seven-lynx/proscenium`, package `@seven-lynx/proscenium`, MIT) with the
lifecycle harness and the smallest demo: `mountStage` + `readCssTokens`, one procedural point-field
scene and a 2D canvas control arm on the same DOM, an esbuild build, and one verification script
that proves the budgets and accessibility rows. Walking skeleton, not the finished library.

## Roadmap
### Phase 1: lifecycle harness
- Create the standalone repo with `package.json` (name `@seven-lynx/proscenium`, MIT, peer `three@0.188.0`, zero runtime dependencies), LICENSE, README boundary, and node test runner.
- Implement `src/stage.js` (`mountStage`, tier resolution, pause, visibility, reduced-motion single frame, context-loss fallback, stats) and `src/tokens.js` (`readCssTokens`); tests in `test/stage.test.js` and `test/tokens.test.js`.
- Vendor `ashima/webgl-noise` with its MIT header and pinned commit hash in `src/noise.js`; `test/vendor.test.js` guards both.
- Add the art baseline under `docs/branding/` (README, mark.svg, mark-mono.svg, logo.svg, favicon.svg, icon-512.png, social-card.png): Designer concept and Calotype renders, then `node scripts\art-baseline-check.mjs --repo proscenium` passes once the repo is mapped.

### Phase 2: demo bench and verification
- Implement the director/lerp and a procedural demo bench (`demo/bench.js`, `demo/bench-2d.js`) on the same DOM; esbuild build in `tools/build-demo.mjs`.
- Write `tools/verify-demo.mjs --check` (bytes, reduced motion, pause, visibility, context loss) and `tools/measure-demo.mjs --check` (frame timings); README demo instructions.

## Release note / version impact
New MIT repository and package, version 0.1.0 after first slice; zero runtime dependencies (peer
three only); no effect on any existing repo or the seven-lynx-dot-com shell.
