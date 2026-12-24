# Proscenium full toolkit scope

Owner direction (2026-12-23): Proscenium grows from a lifecycle harness into a full WebGL2
toolkit for sites at activetheory-class craft. The v0.1 story in `docs/plan.md` excludes asset
loading, timelines, physics and post-processing; those capabilities return as opt-in modules
so the default import and its 4.5 KB glue budget stay untouched. This page records the gap
audit, the seven capability areas, the boundaries that stay, the module map with budgets and
the phase plan (phases 11-18). Source audit: coordinator report
`2026-12-23-proscenium-full-toolkit-scope.md`.

## Gap audit: what v0.1 ships today

| File | What ships today | Gap |
| --- | --- | --- |
| `src/stage.js` | `mountStage(root, { sceneFor, setup, selectEvent })`: one `<canvas aria-hidden="true" tabindex="-1">`, WebGL2 context, `THREE.WebGLRenderer`, one rAF loop, pause button `[data-stage-pause]`, visibility and IntersectionObserver pause, reduced-motion single-frame mode, context-loss teardown, `stats()`, `destroy()`. | No asset loading, no material or post pipeline, no timeline driver, no pointer/pick state, no particles, no multi-scene handoff. Scenes load assets and build materials themselves. |
| `src/tier.js` | Downgrade-only `resolveTier` with frame-cost hysteresis (30 samples, 12/22 ms thresholds, 4M pixel DPR budget) and `contextLimits` reading `MAX_TEXTURE_SIZE` and texture units. | No asset-quality or texture-tier decision; no module consumes the limits yet. |
| `src/tokens.js` | `readCssTokens(names, root?)` returns computed CSS custom properties and `''` for missing names. | No token-to-scene binding beyond the caller. |
| `src/director.js` | Pure `sceneFor(data, tier)` target params, `createDirector`, `stepParams`, `clampDelta` (0.05 s cap), `lerpAlpha` (60 Hz-normalized). | Numeric param lerp only: no keyframe tracks, easing library, scroll driver or reduced-motion pose map. |
| `src/noise.js` | Vendored `ashima/webgl-noise` `noise3D.glsl`, MIT header, commit `6abed1e7` and pinned SHA-256 `bf18982b`. | The only shader source; no material factory, post passes or particle seeds. |

## Seven capability areas

1. **Assets** - loaders (glTF, KTX2, HDR/EXR, images) and a resource registry that ties GPU
   resources to the stage lifecycle, with progress, failure and disposal states.
2. **Materials and post** - a `RawShaderMaterial` factory, environment/IBL helper, render
   targets and a post pipeline with bloom, grain and colour-grade passes.
3. **Animation and timeline** - keyframe tracks, easing, timeline driver, scroll mapping and a
   reduced-motion pose map.
4. **Interaction and input** - pointer state, pick and hover, and an orbit camera controller
   that respects the DOM focus rules.
5. **Particles and physics** - float target helpers, a GPGPU particle system, a spring
   integrator and an instancing helper.
6. **Multi-scene handoff** - a route/scene registry, render-target cross-fade and route history
   with bfcache handling.
7. **Showcase** - a hero/demo surface with routes, timeline and picking, a loader and
   fallback, and a verify/measure path that proves the total budget.

## Boundaries that stay

- DOM owns text, UI and focus; no WebGL text, UI or focus hijacking.
- WebGL2 only; without WebGL2 there is no canvas and the DOM stays readable.
- Exact peer `three@0.188.0`, zero runtime dependencies, and no `three/addons/*` imports in
  `src/`.
- MIT only; vendored shaders keep their header and pinned content hashes. `lygia` is excluded
  permanently (Prosperity Public License 3.0.0, noncommercial).
- No scene-graph wrapper over `THREE.Scene`, `Mesh`, `Material` or `Renderer`.
- Lifecycle glue stays <= 4.5 KB brotli; opt-in modules never enter the default import.

## v0.1 non-goals that become opt-in modules

The v0.1 non-goals stay true for the default entry and return only behind opt-in subpaths:

- Asset loader, KTX2/glTF and multi-moment timeline -> `./assets` and `./timeline`.
- Physics and post-processing stack -> `./particles` and `./post`.
- GPGPU particles, multi-pass post-processing -> `./particles` and `./post`.
- Raycast hit-testing -> `./input` (opt-in only; DOM stays the source of truth for links and
  focus).
- Multi-scene route handoff -> `./scenes`.

Text/UI/focus stays DOM-owned and the no-scene-graph-wrapper boundary is unchanged.

## Module map

| Module | Subpath | Budget |
| --- | --- | --- |
| harness | `.` | <= 4.5 KB brotli |
| noise | `./noise` | vendored GLSL, shared with harness (<= 4.5 KB brotli) |
| assets | `./assets` | <= 3 KB brotli |
| materials | `./materials` | <= 3 KB brotli |
| post | `./post` | <= 6 KB brotli |
| timeline | `./timeline` | <= 3 KB brotli |
| audio | `./audio` | <= 3 KB brotli |
| input | `./input` | <= 3 KB brotli |
| particles | `./particles` | <= 5 KB brotli |
| scenes | `./scenes` | <= 3 KB brotli |
| geometry | `./geometry` | <= 3 KB brotli |
| recipes | `./recipes` | <= 3 KB brotli |
| shaders | `./shaders` | <= 3 KB brotli |
| testing | `./testing` | <= 3 KB brotli |
| camera | `./camera` | <= 3 KB brotli |
| focus | `./focus` | <= 3 KB brotli |
| volumetric | `./volumetric` | <= 3 KB brotli |
| decal | `./decal` | <= 3 KB brotli |
| skeleton | `./skeleton` | <= 3 KB brotli |
| sdf | `./sdf` | <= 3 KB brotli |
| fur | `./fur` | <= 3 KB brotli |
| ao | `./ao` | <= 3 KB brotli |
| outline | `./outline` | <= 3 KB brotli |
| toon | `./toon` | <= 3 KB brotli |
| weather | `./weather` | <= 3 KB brotli |
| softparticles | `./softparticles` | <= 3 KB brotli |
| cookie | `./cookie` | <= 3 KB brotli |
| fluid | `./fluid` | <= 3 KB brotli |
| lines | `./lines` | <= 3 KB brotli |
| lut | `./lut` | <= 3 KB brotli |
| echo | `./echo` | <= 3 KB brotli |
| clouds | `./clouds` | <= 3 KB brotli |
| depth | `./depth` | <= 3 KB brotli |
| vector | `./vector` | <= 3 KB brotli |
| resolution | `./resolution` | <= 3 KB brotli |
| video | `./video` | <= 3 KB brotli |
| gesture | `./gesture` | <= 3 KB brotli |
| probe | `./probe` | <= 3 KB brotli |
| budget | `./budget` | <= 3 KB brotli |
| reaction | `./reaction` | <= 3 KB brotli |
| panorama | `./panorama` | <= 3 KB brotli |
| type | `./type` | <= 3 KB brotli |
| rope | `./rope` | <= 3 KB brotli |
| sort | `./sort` | <= 3 KB brotli |
| dataviz | `./dataviz` | <= 3 KB brotli |
| kaleido | `./kaleido` | <= 3 KB brotli |
| showcase | `demo/` (no subpath) | <= 250 KB total |

## Phases 11-18

- Phase 11: toolkit scope - scope doc, opt-in subpath exports and the guards.
- Phase 12: assets and resources - resource registry, stage lifecycle binding, assets demo arm.
- Phase 13: materials and post - shader material factory, environment/IBL helper, post
  pipeline and targets, bloom/grain/grade passes, post demo arm.
- Phase 14: animation and timeline - track and easing, timeline driver and scroll,
  reduced-motion pose mapping.
- Phase 15: interaction and input - pointer state, pick and hover, orbit camera controller.
- Phase 16: particles and physics - float target helpers, GPGPU particle system, spring
  integrator, instancing helper.
- Phase 17: multi-scene handoff - route scene registry, render-target cross-fade, route history
  and bfcache.
- Phase 18: showcase - showcase hero and routes, timeline and picking, loader and fallback,
  showcase verify and measure.
