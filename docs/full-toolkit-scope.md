# Proscenium full toolkit scope

Owner direction (2026-12-23): Proscenium grows from a lifecycle harness into a full WebGL2
toolkit for sites at activetheory-class craft. The v0.1 story in `docs/plan.md` excludes asset
loading, timelines, physics and post-processing; those capabilities return as opt-in modules
so the default import and its 4.5 KB glue budget stay untouched. This page records the gap
audit, the seven capability areas, the boundaries that stay, the module map with budgets and
the phase plan (phases 11-327). Source audit: coordinator report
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

- DOM stays the source of truth for text, UI, focus and links; no focus or link hijacking. Ruled by
  the owner 2026-12-24: the GL layer may draw a decorative mirror of DOM content (image planes,
  MSDF text replicas) that is aria-hidden, never takes focus or pointer events from the DOM
  element, leaves the DOM text real and selectable, and falls back to the plain DOM on low tiers
  and under reduced motion.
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
| metaballs | `./metaballs` | <= 3 KB brotli |
| cursor | `./cursor` | <= 3 KB brotli |
| tilt | `./tilt` | <= 3 KB brotli |
| surf | `./surf` | <= 3 KB brotli |
| biolum | `./biolum` | <= 3 KB brotli |
| pollen | `./pollen` | <= 3 KB brotli |
| ash | `./ash` | <= 3 KB brotli |
| lantern | `./lantern` | <= 3 KB brotli |
| fire | `./fire` | <= 3 KB brotli |
| cymatics | `./cymatics` | <= 3 KB brotli |
| starfield | `./starfield` | <= 3 KB brotli |
| lensing | `./lensing` | <= 3 KB brotli |
| jelly | `./jelly` | <= 3 KB brotli |
| prism | `./prism` | <= 3 KB brotli |
| ferrofluid | `./ferrofluid` | <= 3 KB brotli |
| lava | `./lava` | <= 3 KB brotli |
| fireworks | `./fireworks` | <= 3 KB brotli |
| physarum | `./physarum` | <= 3 KB brotli |
| lasers | `./lasers` | <= 3 KB brotli |
| thermal | `./thermal` | <= 3 KB brotli |
| vortex | `./vortex` | <= 3 KB brotli |
| meteor | `./meteor` | <= 3 KB brotli |
| marbling | `./marbling` | <= 3 KB brotli |
| neon | `./neon` | <= 3 KB brotli |
| origami | `./origami` | <= 3 KB brotli |
| kintsugi | `./kintsugi` | <= 3 KB brotli |
| tornado | `./tornado` | <= 3 KB brotli |
| blossom | `./blossom` | <= 3 KB brotli |
| tide | `./tide` | <= 3 KB brotli |
| moss | `./moss` | <= 3 KB brotli |
| frost | `./frost` | <= 3 KB brotli |
| ribbon | `./ribbon` | <= 3 KB brotli |
| coral | `./coral` | <= 3 KB brotli |
| eclipse | `./eclipse` | <= 3 KB brotli |
| foam | `./foam` | <= 3 KB brotli |
| gossamer | `./gossamer` | <= 3 KB brotli |
| wood | `./wood` | <= 3 KB brotli |
| plasma | `./plasma` | <= 3 KB brotli |
| clockwork | `./clockwork` | <= 3 KB brotli |
| sequin | `./sequin` | <= 3 KB brotli |
| mycelium | `./mycelium` | <= 3 KB brotli |
| bridge | `./bridge` | <= 3 KB brotli |
| text | `./text` | <= 3 KB brotli |
| transitions | `./transitions` | <= 3 KB brotli |
| intro | `./intro` | <= 3 KB brotli |
| precompile | `./precompile` | <= 3 KB brotli |
| caps | `./caps` | <= 3 KB brotli |
| devtools | `./devtools` | <= 3 KB brotli |
| a11y | `./a11y` | <= 3 KB brotli |
| workers | `./workers` | <= 3 KB brotli |
| golden | `./golden` | <= 3 KB brotli |
| color | `./color` | <= 3 KB brotli |
| framing | `./framing` | <= 3 KB brotli |
| crackle | `./crackle` | <= 3 KB brotli |
| plumage | `./plumage` | <= 3 KB brotli |
| leadlight | `./leadlight` | <= 3 KB brotli |
| dunes | `./dunes` | <= 3 KB brotli |
| nacre | `./nacre` | <= 3 KB brotli |
| watercolor | `./watercolor` | <= 3 KB brotli |
| incense | `./incense` | <= 3 KB brotli |
| fountain | `./fountain` | <= 3 KB brotli |
| honeycomb | `./honeycomb` | <= 3 KB brotli |
| lenticular | `./lenticular` | <= 3 KB brotli |
| terrazzo | `./terrazzo` | <= 3 KB brotli |
| smokering | `./smokering` | <= 3 KB brotli |
| pinwheel | `./pinwheel` | <= 3 KB brotli |
| candle | `./candle` | <= 3 KB brotli |
| saltcrystal | `./saltcrystal` | <= 3 KB brotli |
| phyllotaxis | `./phyllotaxis` | <= 3 KB brotli |
| glacier | `./glacier` | <= 3 KB brotli |
| moth | `./moth` | <= 3 KB brotli |
| wheat | `./wheat` | <= 3 KB brotli |
| firefly | `./firefly` | <= 3 KB brotli |
| motes | `./motes` | <= 3 KB brotli |
| knot | `./knot` | <= 3 KB brotli |
| shibori | `./shibori` | <= 3 KB brotli |
| spring | `./spring` | <= 3 KB brotli |
| scrollpath | `./scrollpath` | <= 3 KB brotli |
| authoring | `./authoring` | <= 3 KB brotli |
| degrade | `./degrade` | <= 3 KB brotli |
| streak | `./streak` | <= 3 KB brotli |
| contract | `./contract` | <= 3 KB brotli |
| pipeline | `./pipeline` | <= 3 KB brotli |
| targets | `./targets` | <= 3 KB brotli |
| perf | `./perf` | <= 3 KB brotli |
| staged | `./staged` | <= 3 KB brotli |
| journey | `./journey` | <= 3 KB brotli |
| ambient | `./ambient` | <= 3 KB brotli |
| gpustate | `./gpustate` | <= 3 KB brotli |
| pacing | `./pacing` | <= 3 KB brotli |
| prefs | `./prefs` | <= 3 KB brotli |
| bidi | `./bidi` | <= 3 KB brotli |
| recorder | `./recorder` | <= 3 KB brotli |
| consent | `./consent` | <= 3 KB brotli |
| sharecard | `./sharecard` | <= 3 KB brotli |
| seek | `./seek` | <= 3 KB brotli |
| magnetic | `./magnetic` | <= 3 KB brotli |
| warmup | `./warmup` | <= 3 KB brotli |
| vitals | `./vitals` | <= 3 KB brotli |
| panes | `./panes` | <= 3 KB brotli |
| seam | `./seam` | <= 3 KB brotli |
| vignette | `./vignette` | <= 3 KB brotli |
| choreo | `./choreo` | <= 3 KB brotli |
| chapters | `./chapters` | <= 3 KB brotli |
| payload | `./payload` | <= 3 KB brotli |
| afterimage | `./afterimage` | <= 3 KB brotli |
| framemap | `./framemap` | <= 3 KB brotli |
| routecheck | `./routecheck` | <= 3 KB brotli |
| lowperf | `./lowperf` | <= 3 KB brotli |
| ring | `./ring` | <= 3 KB brotli |
| warp | `./warp` | <= 3 KB brotli |
| fonts | `./fonts` | <= 3 KB brotli |
| rail | `./rail` | <= 3 KB brotli |
| disclosure | `./disclosure` | <= 3 KB brotli |
| backdrop | `./backdrop` | <= 3 KB brotli |
| viewname | `./viewname` | <= 3 KB brotli |
| restore | `./restore` | <= 3 KB brotli |
| spline | `./spline` | <= 3 KB brotli |
| track | `./track` | <= 3 KB brotli |
| contain | `./contain` | <= 3 KB brotli |
| workerrender | `./workerrender` | <= 3 KB brotli |
| prefetch | `./prefetch` | <= 3 KB brotli |
| contrast | `./contrast` | <= 3 KB brotli |
| hitch | `./hitch` | <= 3 KB brotli |
| boundary | `./boundary` | <= 3 KB brotli |
| passive | `./passive` | <= 3 KB brotli |
| limits | `./limits` | <= 3 KB brotli |
| readiness | `./readiness` | <= 3 KB brotli |
| codecs | `./codecs` | <= 3 KB brotli |
| screenmode | `./screenmode` | <= 3 KB brotli |
| packer | `./packer` | <= 3 KB brotli |
| trim | `./trim` | <= 3 KB brotli |
| ladder | `./ladder` | <= 3 KB brotli |
| cast | `./cast` | <= 3 KB brotli |
| crossdoc | `./crossdoc` | <= 3 KB brotli |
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

## Phases 19-195

### Phases 19-25: production toolkit (owner direction, 2026-12-23)
- Phase 19 asset pipeline upgrades: per-asset timeout, retry, progress events and caller-supplied KTX2/glTF/Draco/meshopt loader seams with worker limits and tier variants; proof `test/assets*.test.js` plus the assets demo arm;
- Phase 20 audio and AV sync: Web Audio clock, gesture unlock, audio-driven timeline playback and pause/mute on tier; proof `test/audio*.test.js` plus an audio demo arm.
- Phase 21 DOM-to-WebGL bridge: DOM anchor projection, CSS token-to-uniform binding and canvas rect sync behind readable DOM; proof `test/bridge*.test.js` plus DOM-proxy verify rows;
- Phase 22 devtools and performance: stats snapshot, HUD overlay, GL error watch and opt-in GPU timer diagnostics; proof `test/devtools*.test.js` plus zero-error HUD rows in verify-demo.
- Phase 23 lighting and reflections: tiered shadow rig, planar reflection/refraction pass and environment intensity binding; proof `test/lighting*.test.js` plus pass-count rows;
- Phase 24 in-world text: opt-in MSDF/SDF atlas text helper with DOM fallback and no default-import cost; proof `test/text*.test.js` plus a showcase fallback row.
- Phase 25 accessibility and posters: reduced-motion static poster per scene and focus/pause audit helpers; proof `test/a11y*.test.js` plus verify-demo poster and static-frame rows.
### Phases 26-30: production toolkit II (owner direction, 2026-12-23)
- Phase 26 procedural geometry: opt-in `./geometry` builders (curve, tube, ribbon, noise-displaced plane) with tier LOD and dispose; proof `test/geometry*.test.js` plus a geometry demo arm;
- Phase 27 media textures: opt-in `./media` video and image-sequence textures synced to pause, visibility and reduced-motion poster; proof `test/media*.test.js` plus a media demo arm.
- Phase 28 capability probes: extension matrix (float targets, anisotropic filtering, parallel compile, compressed formats) feeding tier resolution; proof `test/caps*.test.js`;
- Phase 29 capture and posters: deterministic still poster and gesture-gated sequence capture; proof `test/capture*.test.js` plus verify-demo poster rows.
- Phase 30 types and API reference: generated `.d.ts` declarations for every subpath, API reference and cookbook; proof `test/types*.test.js`.
### Phases 31-35: production toolkit III (owner direction, 2026-12-23)
- Phase 31 scene recipes and starters: opt-in `./recipes` catalog of proven scene descriptors with tier hints and reduced-motion poses, never a scene-graph wrapper; proof `test/recipes*.test.js` plus a showcase recipe row;
- Phase 32 worker offload: opt-in `./workers` pool for decode and simulation with transfer lists and main-thread fallback; proof `test/workers*.test.js` plus a worker-fallback demo arm.
- Phase 33 seamless view transitions: canvas snapshot to DOM route transition helper using the View Transitions API with a reduced-motion cut; proof `test/transitions*.test.js` plus showcase route rows;
- Phase 34 visual regression: golden-frame capture, tolerance compare and deterministic diff reports wired into verify and measure; proof `test/golden*.test.js` plus golden rows.
- Phase 35 publish and API stability: owner-reviewed API freeze, tarball install smoke, provenance and SBOM checks; proof `test/publish*.test.js`.
### Phases 36-40: production toolkit IV (owner direction, 2026-12-23)
- Phase 36 shader library: opt-in `./shaders` catalog of project-authored MIT GLSL granules (2D signed-distance shapes, caustics, grain, gradient) with MIT headers, pinned SHA-256 and tier defaults; proof `test/shaders*.test.js` plus a shader demo arm.
- Phase 37 LOD and batching: opt-in `./lod` distance LOD selection, static batch merge descriptors and culling hints with tier thresholds; proof `test/lod*.test.js` plus a LOD demo arm.
- Phase 38 offline and prefetch: opt-in `./offline` manifest-driven precache, route/variant prefetch, a service-worker seam and an offline poster fallback; proof `test/offline*.test.js` plus a showcase offline row.
- Phase 39 device matrix and soak: cross-browser and software-GL conformance matrix, sustained soak measurement and published device frame tables; proof `test/soak*.test.js` plus measure rows;
- Phase 40 custom element embed: opt-in `./element` `<proscenium-stage>` custom element with attribute and CSS-token binding, disconnect destroy and CSP-safe build; proof `test/element*.test.js` plus a showcase embed row.
### Phases 41-45: production toolkit V (owner direction, 2026-12-23)
- Phase 41 scene test kit: opt-in `./testing` deterministic seeded PRNG, fixed-step clock, fake canvas/renderer seams and structural assertion rows (frame counts, draw calls, zero GL errors, listener teardown) for scene CI; proof `test/testing*.test.js` plus headless verify rows;
- Phase 42 camera rig and paths: opt-in `./camera` keyframed camera path, look-at framing, pointer parallax and reduced-motion static framing without wrapping three cameras; proof `test/camera*.test.js` plus a showcase camera row.
- Phase 43 color and contrast: opt-in `./color` sRGB/linear conversion, CSS-token palette merge, exposure/tone-mapping descriptors and WCAG contrast checks for DOM-on-canvas pairs; proof `test/color*.test.js` plus contrast rows;
- Phase 44 shader precompile: opt-in `./precompile` KHR_parallel_shader_compile polling, mount-time warmup with timeout, shader source hash manifest and a GL error ring buffer; proof `test/precompile*.test.js` plus zero-error verify rows;
- Phase 45 docs cookbook: generated API reference from the subpath exports plus per-module cookbook recipes and a docs build check; proof `test/docs*.test.js` plus docs build rows.
### Phases 46-50: production toolkit VI (owner direction, 2026-12-23)
- Phase 46 depth of field and focus: opt-in `./focus` focus distance and aperture descriptors, circle-of-confusion math and tiered bokeh pass; proof `test/focus*.test.js` plus post pass rows;
- Phase 47 anti-aliasing and jitter: opt-in `./sampling` MSAA/FXAA descriptors, Halton jitter sequence and tier sample counts; proof `test/sampling*.test.js` plus verify rows.
- Phase 48 motion blur and shutter: opt-in `./motion` shutter interval, previous-view matrices and reduced-motion blur freeze; proof `test/motion*.test.js` plus pass rows;
- Phase 49 sprite atlases and flipbooks: opt-in `./atlas` atlas packing descriptors, frame lookup, tier frame caps and reduced-motion poster frame; proof `test/atlas*.test.js` plus an atlas demo arm.
- Phase 50 render graph and budgets: opt-in `./graph` pass-graph validation, target aliasing and per-frame pass/draw budget ledger; proof `test/graph*.test.js` plus verify rows.
### Phases 51-55: production toolkit VII (owner direction, 2026-12-23)
- Phase 51 volumetric fog and light shafts: opt-in `./volumetric` height fog density and phase descriptors, raymarch post pass and reduced-motion static density; proof `test/volumetric*.test.js` plus pass rows;
- Phase 52 screen-space reflections and decals: opt-in `./decal` projected decal descriptors, reflection blur weights and tier budgets; proof `test/decal*.test.js` plus pass rows.
- Phase 53 water and fluid surfaces: opt-in `./water` wave spectrum, ripple state and tier resolution budgets; proof `test/water*.test.js` plus a water demo arm;
- Phase 54 trails and ribbons: opt-in `./trails` history ring buffer, fade curve and tier point caps; proof `test/trails*.test.js` plus pass rows.
- Phase 55 terrain and heightfields: opt-in `./terrain` heightfield chunk LOD, splat weight normalisation and tier radius; proof `test/terrain*.test.js` plus LOD demo rows.
### Phases 56-60: production toolkit VIII (owner direction, 2026-12-23)
- Phase 56 skeletal animation and morph targets: opt-in `./skeleton` joint palette packing, skin-weight normalisation, morph weight blending and tier bone caps; proof `test/skeleton*.test.js` plus a skinned demo arm;
- Phase 57 sky and atmosphere with time of day: opt-in `./sky` analytic scattering gradient, sun and moon placement, time-of-day keyframes and reduced-motion static sky; proof `test/sky*.test.js` plus sky demo rows.
- Phase 58 gaussian splats and point clouds: opt-in `./splat` splat descriptor validation, depth-sorted draw order, tier splat caps and reduced-motion poster; proof `test/splat*.test.js` plus a splat demo arm.
- Phase 59 global illumination probes and lightmaps: opt-in `./gi` lightmap UV descriptors, spherical-harmonics irradiance probes, tier probe counts and fixed reduced-motion blend; proof `test/gi*.test.js` plus GI verify rows;
- Phase 60 cloth and soft-body surfaces: opt-in `./cloth` deterministic verlet grid, pinned vertices, wind and gravity forces, tier resolution and reduced-motion rest pose; proof `test/cloth*.test.js` plus cloth demo rows.
### Phases 61-65: production toolkit IX (owner direction, 2026-12-23)
- Phase 61 raymarching and SDF: opt-in `./sdf` signed-distance primitives, smooth union, sphere-trace GLSL snippet, tier step budgets and reduced-motion static frame; proof `test/sdf*.test.js` plus raymarch pass rows;
- Phase 62 lens and film effects: opt-in `./lens` chromatic aberration, lens distortion, vignette and film gate descriptors with tier tap budgets; proof `test/lens*.test.js` plus post pass rows.
- Phase 63 foliage and wind: opt-in `./foliage` wind field, foliage card descriptors, tier density and reduced-motion rest pose; proof `test/foliage*.test.js` plus foliage demo rows.
- Phase 64 skinned crowds: opt-in `./crowd` instanced skinned crowd descriptors, phase offsets, tier crowd caps and reduced-motion freeze; proof `test/crowd*.test.js` plus crowd demo rows;
- Phase 65 inverse kinematics: opt-in `./ik` analytic two-bone IK, look-at constraints, spring-bone secondary motion and tier iteration budgets; proof `test/ik*.test.js` plus pose rows.
### Phases 66-70: production toolkit X (owner direction, 2026-12-23)
- Phase 66 hair and fur shells: opt-in `./fur` shell-layer descriptors, strand comb noise, tier shell counts and reduced-motion rest pose; proof `test/fur*.test.js` plus fur demo rows;
- Phase 67 subsurface scattering and translucency: opt-in `./sss` wrap-diffuse and thickness attenuation descriptors, tier sample budgets and reduced-motion static; proof `test/sss*.test.js` plus pass rows.
- Phase 68 thin-film iridescence and glass: opt-in `./iridescence` dispersion and thin-film interference descriptors with tier tap budgets; proof `test/iridescence*.test.js` plus material demo rows.
- Phase 69 holograms and scanline fields: opt-in `./holo` fresnel rim, scanline sweep and glitch-slice descriptors with reduced-motion static hologram; proof `test/holo*.test.js` plus holo demo rows;
- Phase 70 flow fields and advection: opt-in `./flow` curl-noise field, advected particle descriptors, tier step caps and reduced-motion poster; proof `test/flow*.test.js` plus flow demo rows.
### Phases 71-75: production toolkit XI (owner direction, 2026-12-23)
- Phase 71 occlusion and contact shadows: opt-in `./ao` hemisphere-kernel ambient occlusion, depth-aware blur, tier tap budgets and reduced-motion static AO; proof `test/ao*.test.js` plus post pass rows;
- Phase 72 clustered lighting: opt-in `./lights` tile and cluster light lists, froxel depth slicing, tier light and cluster caps; proof `test/lights*.test.js` plus pass rows.
- Phase 73 order-independent transparency: opt-in `./transparency` weighted-blend accumulation descriptors, depth-peel layers and tier layer caps; proof `test/transparency*.test.js` plus pass rows.
- Phase 74 deterministic simulation replay: opt-in `./replay` seeded fixed-step snapshot ring, seek and tier bake stride; proof `test/replay*.test.js` plus demo rows;
- Phase 75 stereoscopic and XR views: opt-in `./stereo` per-eye projection offsets, multiview capability probe and tier render-scale caps; proof `test/stereo*.test.js` plus verify rows.
### Phases 76-80: production toolkit XII (owner direction, 2026-12-23)
- Phase 76 outlines and stylized edges: opt-in `./outline` depth-edge silhouette and crease outline descriptors, inverted-hull extrusion, tier tap and thickness budgets and reduced-motion static outline; proof `test/outline*.test.js` plus post pass rows.
- Phase 77 temporal accumulation and reprojection: opt-in `./taa` jittered history reprojection, neighbourhood variance clipping, tier history caps and reduced-motion history reset; proof `test/taa*.test.js` plus verify rows.
- Phase 78 rigid-body collision and constraints: opt-in `./rigid` broadphase pair sweeps, sequential-impulse contact solver, tier substep budgets and reduced-motion rest pose; proof `test/rigid*.test.js` plus demo rows;
- Phase 79 portals and recursive views: opt-in `./portal` portal view descriptors, oblique near-plane clipping, recursion depth caps and tier view budgets; proof `test/portal*.test.js` plus pass rows.
- Phase 80 volume rendering: opt-in `./volume` 3D transfer-function descriptors, ray-integration steps and tier step budgets; proof `test/volume*.test.js` plus volume demo rows.
### Phases 81-85: production toolkit XIII (owner direction, 2026-12-23)
- Phase 81 cel and toon shading: opt-in `./toon` banded light ramps, rim highlight, tier band budgets and reduced-motion static tone; proof `test/toon*.test.js` plus material demo rows.
- Phase 82 depth prepass and overdraw: opt-in `./prepass` depth-only prepass descriptors, overdraw ledger and tier pass caps; proof `test/prepass*.test.js` plus pass rows.
- Phase 83 cascaded shadows and bias: opt-in `./shadow` cascade split descriptors, bias and normal offsets and tier cascade caps; proof `test/shadow*.test.js` plus pass rows.
- Phase 84 impostors and billboards: opt-in `./billboard` camera-facing billboard descriptors, impostor atlas frame selection and tier swap distances; proof `test/billboard*.test.js` plus demo rows.
- Phase 85 texture streaming and virtual tiles: opt-in `./vtex` tile residency descriptors, mip streaming budget and tier memory caps; proof `test/vtex*.test.js` plus verify rows.
### Phases 86-90: production toolkit XIV (owner direction, 2026-12-23)
- Phase 86 weather and precipitation: opt-in `./weather` rain and snow particle descriptors, wind coupling, tier drop counts and reduced-motion static weather sheet; proof `test/weather*.test.js` plus weather demo rows.
- Phase 87 caustics and underwater: opt-in `./caustics` tiling caustic pattern descriptors, depth absorption and refraction offsets with tier tap budgets; proof `test/caustics*.test.js` plus pass rows.
- Phase 88 GPU occlusion culling and indirect draws: opt-in `./culling` frustum and hierarchical depth cull descriptors, indirect draw batching and tier instance caps; proof `test/culling*.test.js` plus pass rows.
- Phase 89 procedural textures and patterns: opt-in `./textures` noise and pattern descriptors, seed and repeat transforms with tier resolution and mip budgets; proof `test/textures*.test.js` plus material demo rows.
- Phase 90 audio analysis and beat reactivity: opt-in `./spectrum` FFT band envelopes, beat detection, smoothing and tier sample budgets; proof `test/spectrum*.test.js` plus audio demo rows.
### Phases 91-95: production toolkit XV (owner direction, 2026-12-24)
- Phase 91 soft particles and depth fades: opt-in `./softparticles` depth-intersection fade descriptors, near-camera fade, tier particle caps and reduced-motion static fade; proof `test/softparticles*.test.js` plus pass rows.
- Phase 92 light cookies and gobo projection: opt-in `./cookie` projector cone descriptors, cookie matrix, attenuation falloff and tier tap budgets; proof `test/cookie*.test.js` plus pass rows.
- Phase 93 lens flares and screen-space ghosts: opt-in `./flare` occlusion probe descriptors, ghost offsets, chromatic tint and tier ghost caps; proof `test/flare*.test.js` plus post rows.
- Phase 94 parallax occlusion mapping and self-shadow: opt-in `./parallax` heightfield layer steps, self-shadow march and tier step budgets; proof `test/parallax*.test.js` plus material rows.
- Phase 95 camera shake and trauma: opt-in `./shake` trauma decay, noise-driven rotational and positional offsets, tier sample caps and reduced-motion static framing; proof `test/shake*.test.js` plus camera rows.
### Phases 96-190: production toolkit XVI (owner direction, 2026-12-24)
- Phase 96 smoke and fluid simulation: opt-in `./fluid` stable-fluids velocity and density grid descriptors, semi-Lagrangian advection, tier grid budgets and reduced-motion static plume; proof `test/fluid*.test.js` plus pass rows.
- Phase 97 auto-exposure and luminance: opt-in `./exposure` luminance histogram descriptors, eye-adaptation time constants, tier sample budgets and reduced-motion locked exposure; proof `test/exposure*.test.js` plus post rows.
- Phase 98 heat haze and refraction distortion: opt-in `./distort` screen-space distortion descriptors, scrolling noise offsets, tier tap budgets and reduced-motion frozen distortion; proof `test/distort*.test.js` plus post rows.
- Phase 99 fracture and destruction shards: opt-in `./fracture` Voronoi shard descriptors, impulse spread, tier shard caps and reduced-motion rest pose; proof `test/fracture*.test.js` plus demo rows.
- Phase 100 animation clip blending and events: opt-in `./blend` clip weight crossfade, normalized blend weights, marker events, tier sample caps and reduced-motion snap; proof `test/blend*.test.js` plus demo rows.
- Phase 101 fat lines and polyline rendering: opt-in `./lines` screen-space polyline quad expansion with miter-limited joins, dash pattern spans, tier segment, width and resolution budgets and reduced-motion static line; proof `test/lines*.test.js` plus lines demo rows.
- Phase 102 mesh decimation and LOD simplification: opt-in `./decimate` quadric edge-collapse descriptors, tier triangle ratio budgets, seam-preserving attribute reduction and reduced-motion static mesh; proof `test/decimate*.test.js` plus LOD demo rows.
- Phase 103 painterly and stylized post: opt-in `./painterly` Kuwahara and halftone descriptors, brush-stroke and sketch modes, tier tap budgets and reduced-motion static frame; proof `test/painterly*.test.js` plus post rows.
- Phase 104 blue-noise dithering and debanding: opt-in `./dither` blue-noise threshold matrix, ordered dithering descriptors, tier pattern budgets and reduced-motion static grain; proof `test/dither*.test.js` plus post rows.
- Phase 105 spatial audio and panner fields: opt-in `./spatialaudio` listener and source descriptors, distance attenuation and cone panning, tier source caps and reduced-motion muted state; proof `test/spatialaudio*.test.js` plus audio rows.
- Phase 106 LUT color grading and film emulation: opt-in `./lut` grade descriptors, trilinear 3D LUT sampling, film stock presets, tier cube budgets and reduced-motion static grade; proof `test/lut*.test.js` plus post rows.
- Phase 107 feedback echo and trail post: opt-in `./echo` ping-pong feedback buffers, decay and tint descriptors, tier resolution budgets and reduced-motion static echo; proof `test/echo*.test.js` plus pass rows.
- Phase 108 procedural cloud deck and scattering: opt-in `./clouds` noise-based cloud layer descriptors, sun scattering, tier octave budgets and reduced-motion static sky; proof `test/clouds*.test.js` plus sky demo rows.
- Phase 109 depth-map displacement and parallax cards: opt-in `./depth` depth displacement mesh descriptors, camera parallax layers, tier mesh budgets and reduced-motion static frame; proof `test/depth*.test.js` plus demo rows.
- Phase 110 vector path fill tessellation and stroke outlines: opt-in `./vector` path flattening, fill triangulation, stroke expansion and tier tolerance budgets; proof `test/vector*.test.js` plus demo rows.
- Phase 111 adaptive resolution scaling: opt-in `./resolution` dynamic render-scale governor, frame-time budget descriptors, tier scale caps and reduced-motion locked scale; proof `test/resolution*.test.js` plus pass rows.
- Phase 112 video texture playback: opt-in `./video` video texture descriptors, playback sync to tier, visibility and reduced-motion poster frame, tier frame caps; proof `test/video*.test.js` plus media demo rows.
- Phase 113 drag and gesture input: opt-in `./gesture` pointer drag, pinch and wheel gesture descriptors, inertia decay, tier sample caps and reduced-motion static state; proof `test/gesture*.test.js` plus input rows.
- Phase 114 reflection probes and capture: opt-in `./probe` environment cube-capture descriptors, roughness mip filtering, tier probe caps and reduced-motion static probe; proof `test/probe*.test.js` plus pass rows.
- Phase 115 runtime budget ledger: opt-in `./budget` frame-time budget ledger, per-pass cost attribution, tier drift alerts and reduced-motion idle budget; proof `test/budget*.test.js` plus verify rows.
- Phase 116 reaction-diffusion and cellular patterns: opt-in `./reaction` ping-pong reaction-diffusion grid descriptors, feed and kill rates, tier grid and iteration budgets and reduced-motion static pattern; proof `test/reaction*.test.js` plus pass rows.
- Phase 117 panoramic and 360 viewing: opt-in `./panorama` equirectangular projection descriptors, hotspot bearing projection, inertia decay, tier resolution budgets and reduced-motion static view; proof `test/panorama*.test.js` plus demo rows.
- Phase 118 kinetic type and glyph stagger: opt-in `./type` glyph layout descriptors, tracking and stagger controls, tier glyph caps and reduced-motion static line; proof `test/type*.test.js` plus DOM-proxy rows.
- Phase 119 rope and cable simulation: opt-in `./rope` deterministic verlet rope solver, pinned endpoints, wind and gravity, tier segment budgets and reduced-motion rest pose; proof `test/rope*.test.js` plus demo rows.
- Phase 120 GPU sort and draw ordering: opt-in `./sort` radix sort key descriptors for transparent instances and splats, tier key budgets and reduced-motion stable order; proof `test/sort*.test.js` plus pass rows.
- Phase 121 data-visualization layers: opt-in `./dataviz` bar, series and node-link mark descriptors, tier mark budgets and reduced-motion static chart; proof `test/dataviz*.test.js` plus dataviz demo rows.
- Phase 122 procedural architecture and city massing: opt-in `./city` lot footprint, extruded building massing and facade window-grid descriptors, tier instance budgets and reduced-motion static skyline; proof `test/city*.test.js` plus city demo rows.
- Phase 123 path extrusion and bevels: opt-in `./extrude` contour extrusion, bevel profile and cap descriptors, tier segment budgets and reduced-motion static mesh; proof `test/extrude*.test.js` plus material demo rows.
- Phase 124 grid and scatter layout: opt-in `./layout` seeded Poisson-disk scatter, grid snapping, jitter and exclusion descriptors, tier placement budgets and reduced-motion stable layout; proof `test/layout*.test.js` plus demo rows.
- Phase 125 mesh boolean and CSG: opt-in `./csg` box and sphere union, subtract and intersect descriptors, seam remap, tier triangle budgets and reduced-motion static mesh; proof `test/csg*.test.js` plus demo rows.
- Phase 126 globe and map projections: opt-in `./globe` orthographic and equirectangular globe descriptors, lat-long marker and arc placement, tier marker budgets and reduced-motion static globe; proof `test/globe*.test.js` plus demo rows.
- Phase 127 mesh subdivision and smoothing: opt-in `./subdiv` Catmull-Clark and Loop subdivision descriptors, crease weights, tier level budgets and reduced-motion static mesh; proof `test/subdiv*.test.js` plus material rows.
- Phase 128 SVG path morphing and interpolation: opt-in `./morphpath` resampled path morph descriptors, winding checks, tier tolerance budgets and reduced-motion static path; proof `test/morphpath*.test.js` plus demo rows.
- Phase 129 gradient mesh backdrops: opt-in `./gradient` bilinear colour-field mesh descriptors, banding and grain controls, tier band budgets and reduced-motion static backdrop; proof `test/gradient*.test.js` plus demo rows.
- Phase 130 texture transitions and wipes: opt-in `./wipe` mask-driven dissolve, wipe and displacement transition descriptors, eased progress, tier resolution budgets and reduced-motion cut; proof `test/wipe*.test.js` plus post rows.
- Phase 131 raster and pixelation post: opt-in `./pixelate` block pixelation, mosaic cells and CRT scanline masks with tier cell budgets and reduced-motion static frame; proof `test/pixelate*.test.js` plus post rows.
- Phase 132 sparks and ember fields: opt-in `./spark` ember and spark particle descriptors, buoyancy and turbulence, tier spark caps and reduced-motion static field; proof `test/spark*.test.js` plus demo rows.
- Phase 133 clipping planes and cutaway sections: opt-in `./clip` clip-plane descriptors, section cap fills and tier slice budgets with reduced-motion static cut; proof `test/clip*.test.js` plus material rows.
- Phase 134 mesh welding and normal repair: opt-in `./weld` vertex welding, normal and tangent recomputation, degenerate triangle cleanup, tier budget and reduced-motion static mesh; proof `test/weld*.test.js` plus geometry rows.
- Phase 135 clearcoat and anisotropic shading: opt-in `./brdf` clearcoat, anisotropic and sheen lobe descriptors, tier sample budgets and reduced-motion static shading; proof `test/brdf*.test.js` plus material rows.
- Phase 136 voxel volumes and marching cubes: opt-in `./voxel` occupancy grid, marching-cubes surface extraction, tier voxel budgets and reduced-motion static mesh; proof `test/voxel*.test.js` plus voxel demo rows.
- Phase 137 Voronoi and Delaunay tessellation: opt-in `./voronoi` seeded site sets, Voronoi cell clipping and Delaunay triangulation descriptors, tier site budgets and reduced-motion static tessellation; proof `test/voronoi*.test.js` plus demo rows.
- Phase 138 boids flocking and swarms: opt-in `./flock` separation, alignment and cohesion steering descriptors, spatial-hash neighbourhoods, tier agent caps and reduced-motion static flock; proof `test/flock*.test.js` plus demo rows.
- Phase 139 procedural branching and growth: opt-in `./branch` L-system grammar descriptors, deterministic seeded branching, taper and wind pose, tier branch budgets and reduced-motion rest pose; proof `test/branch*.test.js` plus demo rows.
- Phase 140 ASCII and character-cell post: opt-in `./ascii` luminance-to-glyph cell mapping descriptors, cell size and contrast controls, tier cell budgets and reduced-motion static frame; proof `test/ascii*.test.js` plus post rows.
- Phase 141 procedural weathering masks: opt-in `./weathering` rust, edge-wear and dirt-accumulation mask descriptors, noise and curvature mixing, tier octave budgets and reduced-motion static mask; proof `test/weathering*.test.js` plus material rows.
- Phase 142 hydraulic and thermal terrain erosion: opt-in `./erosion` droplet and talus erosion descriptors, flow accumulation, tier iteration budgets and reduced-motion static heightfield; proof `test/erosion*.test.js` plus terrain demo rows.
- Phase 143 material layer stacks: opt-in `./layers` base, wear, moss and snow layer descriptors, height and slope blend masks, tier layer budgets and reduced-motion static blend; proof `test/layers*.test.js` plus material rows.
- Phase 144 fabric weave and micro-detail: opt-in `./weave` warp and weft pattern descriptors, thread sheen and normal perturbation, tier sample budgets and reduced-motion static weave; proof `test/weave*.test.js` plus material rows.
- Phase 145 multi-viewport and inset views: opt-in `./views` scissor viewport descriptors, inset view layout, per-view tier budgets and reduced-motion static layout; proof `test/views*.test.js` plus pass rows.
- Phase 146 GPU picking and ID buffer: opt-in `./pickbuffer` render-target ID encoding, hover readback throttling, tier readback budgets and reduced-motion static pick; proof `test/pickbuffer*.test.js` plus pick rows.
- Phase 147 screen-door transparency and dithered cutouts: opt-in `./screendoor` ordered-dither threshold descriptors, alpha-to-coverage style masks, tier sample budgets and reduced-motion static cutout; proof `test/screendoor*.test.js` plus material rows.
- Phase 148 unsharp masking and local contrast: opt-in `./sharpen` unsharp-mask and detail-enhance descriptors, tier tap budgets and reduced-motion static frame; proof `test/sharpen*.test.js` plus post rows.
- Phase 149 GPU timer queries and async readback: opt-in `./gpuquery` disjoint timer-query descriptors, asynchronous readback ring, tier query caps and reduced-motion disabled queries; proof `test/gpuquery*.test.js` plus verify rows.
- Phase 150 scene inspector overlays: opt-in `./inspect` wireframe, normals and overdraw debug view descriptors, tier overlay budgets and reduced-motion static overlay; proof `test/inspect*.test.js` plus devtools rows.
- Phase 151 triplanar world-space material projection: opt-in `./triplanar` triplanar blend weights, scale and sharpness descriptors, world-space UV lookup, tier tap budgets and reduced-motion static mapping; proof `test/triplanar*.test.js` plus material rows.
- Phase 152 screen-space global illumination: opt-in `./ssgi` screen-space diffuse bounce descriptors, depth-aware radius, tier step budgets and reduced-motion static bounce; proof `test/ssgi*.test.js` plus post rows.
- Phase 153 pixel-sort and glitch post: opt-in `./glitch` block displacement, RGB split and pixel-sort descriptors, tier tap budgets and reduced-motion static frame; proof `test/glitch*.test.js` plus post rows.
- Phase 154 flowmap-warped sprite advection: opt-in `./flowmap` flowmap texture descriptors, vector-field sprite warping, tier sample budgets and reduced-motion static frame; proof `test/flowmap*.test.js` plus demo rows.
- Phase 155 granular sand and dune simulation: opt-in `./sand` granular cell and topple descriptors, slope thresholds, tier cell budgets and reduced-motion static dune; proof `test/sand*.test.js` plus demo rows.
- Phase 156 atmospheric scattering and aerial perspective: opt-in `./atmosphere` Rayleigh and Mie sky-view descriptors, aerial-perspective depth tint and sun-transmittance controls, tier sample budgets and reduced-motion static horizon; proof `test/atmosphere*.test.js` plus post rows.
- Phase 157 procedural lightning and electric arcs: opt-in `./lightning` seeded bolt paths, branching forks, flicker envelope descriptors, tier segment budgets and reduced-motion static sheet; proof `test/lightning*.test.js` plus demo rows.
- Phase 158 topographic contour lines and isolines: opt-in `./contour` heightfield isoline extraction, interval and index-contour descriptors, tier segment budgets and reduced-motion static map; proof `test/contour*.test.js` plus terrain demo rows.
- Phase 159 volume slicing and cross-sections: opt-in `./slice` volume slice plane descriptors, transfer-window remap and section overlays, tier sample budgets and reduced-motion static section; proof `test/slice*.test.js` plus pass rows.
- Phase 160 reverb zones and convolution: opt-in `./reverb` impulse-response zone descriptors, wet/dry mix and occlusion rolloff, tier tap budgets and reduced-motion muted state; proof `test/reverb*.test.js` plus audio rows.
- Phase 161 progressive path tracing and denoising: opt-in `./pathtrace` progressive sample accumulation descriptors, light and BSDF sampling weights, tier sample budgets and reduced-motion static converged frame; proof `test/pathtrace*.test.js` plus pass rows.
- Phase 162 temporal upscaling and sharpening: opt-in `./upscale` internal render-scale ratio descriptors, jittered history reprojection, edge-aware sharpen controls, tier ratio budgets and reduced-motion native locked scale; proof `test/upscale*.test.js` plus pass rows.
- Phase 163 URL state and permalink presets: opt-in `./permalink` validated state schema descriptors, query and hash round-trip serialization, preset diff and fallback defaults, tier-safe payload caps and reduced-motion static preset; proof `test/permalink*.test.js` plus showcase row.
- Phase 164 pressure-sensitive brush strokes and wet blending: opt-in `./brush` pressure-tapered stroke descriptors, bristle scatter, wet-edge blend accumulation, tier stroke caps and reduced-motion static painting; proof `test/brush*.test.js` plus demo rows.
- Phase 165 gamepad polling and input mapping: opt-in `./gamepad` button and axis mapping descriptors, deadzone and smoothing, tier poll budgets and reduced-motion static input state; proof `test/gamepad*.test.js` plus input rows.
- Phase 166 motion capture retargeting: opt-in `./retarget` clip bone remapping descriptors, root-motion extraction, tier retarget budgets and reduced-motion static pose; proof `test/retarget*.test.js` plus pose rows.
- Phase 167 procedural audio synthesis and sequencing: opt-in `./synth` oscillator, envelope and step-sequencer descriptors, tier voice budgets and reduced-motion muted state; proof `test/synth*.test.js` plus audio rows.
- Phase 168 density heatmaps and contour overlays: opt-in `./heatmap` weighted point-density grid, colour-ramp and kernel-radius descriptors, tier cell budgets and reduced-motion static map; proof `test/heatmap*.test.js` plus dataviz rows.
- Phase 169 SVG snapshot export: opt-in `./snapshot` deterministic canvas serialization, SVG vector export and tier resolution caps; proof `test/snapshot*.test.js` plus capture rows.
- Phase 170 navigation grids and path finding: opt-in `./nav` cost-grid descriptors, A* path smoothing, tier node budgets and reduced-motion static route; proof `test/nav*.test.js` plus demo rows.
- Phase 171 procedural hatching and engraving shading: opt-in `./hatch` directional hatch-line and cross-hatch layering descriptors, tonal density and stroke taper, tier stroke budgets and reduced-motion static hatch; proof `test/hatch*.test.js` plus material rows.
- Phase 172 stipple and pointillism shading: opt-in `./stipple` seeded blue-noise dot scatter, tonal density and radius descriptors, tier dot budgets and reduced-motion static stipple; proof `test/stipple*.test.js` plus post rows.
- Phase 173 ink wash and bleeding pigment: opt-in `./ink` paper granulation, bleeding edge spread and pigment pooling descriptors, tier step and resolution budgets and reduced-motion static wash; proof `test/ink*.test.js` plus post rows.
- Phase 174 wave interference and ripple fields: opt-in `./interference` analytic point-source ripple superposition, phase and amplitude descriptors, tier tap budgets and reduced-motion static field; proof `test/interference*.test.js` plus pass rows.
- Phase 175 anchored annotations and dimension callouts: opt-in `./annotate` world-to-screen callout anchors, leader lines and dimension arrows, tier label and anchor caps and reduced-motion static annotation; proof `test/annotate*.test.js` plus DOM-proxy rows.
- Phase 176 image palette extraction and CSS token sync: opt-in `./palette` seeded colour quantization from image pixels, dominant swatch roles and CSS custom-property sync descriptors, tier sample budgets and reduced-motion static palette; proof `test/palette*.test.js` plus tokens rows.
- Phase 177 mesh-to-particle morphing: opt-in `./morph` deterministic surface-sampled particle morph descriptors between two shapes, tier particle caps and reduced-motion static pose; proof `test/morph*.test.js` plus demo rows.
- Phase 178 responsive focal framing and safe areas: opt-in `./framing` aspect-ratio focal-point, crop-anchor and DOM safe-area framing descriptors with tier resolution budgets and reduced-motion static framing; proof `test/framing*.test.js` plus camera rows.
- Phase 179 seamless marquee and treadmill motion: opt-in `./marquee` wrap-around offset, speed and direction descriptors with pause-aware stepping and reduced-motion static frame; proof `test/marquee*.test.js` plus demo rows.
- Phase 180 loupe and magnifier inspection: opt-in `./loupe` lens centre, zoom, edge falloff and sampler descriptors with tier tap budgets and reduced-motion static lens; proof `test/loupe*.test.js` plus post rows.
- Phase 181 risograph print and misregistration: opt-in `./riso` seeded ink-layer offset, duotone overprint blend and halftone grain descriptors, tier ink-layer and resolution budgets and reduced-motion static print; proof `test/riso*.test.js` plus post rows.
- Phase 182 frosted glass and backdrop blur: opt-in `./frosted` screen-space backdrop blur, panel rect, tint and grain descriptors, tier tap budgets and reduced-motion static blur; proof `test/frosted*.test.js` plus post rows.
- Phase 183 comic speed lines and focus bursts: opt-in `./speedlines` radial focus-line and motion-streak descriptors, seeded density and vanishing point, tier line budgets and reduced-motion static burst; proof `test/speedlines*.test.js` plus demo rows.
- Phase 184 isometric tilemap and grid blocks: opt-in `./tilemap` tile index grid, isometric projection and depth sort, elevation and tint descriptors, tier tile budgets and reduced-motion static map; proof `test/tilemap*.test.js` plus demo rows.
- Phase 185 soap bubbles and thin-film drift: opt-in `./bubbles` bubble cluster spawn, wobble and drift descriptors, thin-film tint and refraction offsets, tier bubble caps and reduced-motion static cluster; proof `test/bubbles*.test.js` plus demo rows.
- Phase 186 kaleidoscope symmetry folding: opt-in `./kaleido` mirror-fold sectors, radial symmetry order, spin and zoom descriptors, tier sector and resolution budgets and reduced-motion static frame; proof `test/kaleido*.test.js` plus post rows.
- Phase 187 Truchet tile pattern fields: opt-in `./truchet` arc and diagonal tile descriptors, seeded tile rotations and palette pairs, tier tile budgets and reduced-motion static pattern; proof `test/truchet*.test.js` plus material rows.
- Phase 188 guilloche and spirograph rosettes: opt-in `./guilloche` hypotrochoid curve parameters, pen offsets and stroke layering, tier segment budgets and reduced-motion static rosette; proof `test/guilloche*.test.js` plus demo rows.
- Phase 189 confetti burst and paper tumbling: opt-in `./confetti` seeded burst spawn, gravity, drag and flutter spin descriptors, tier piece caps and reduced-motion rest scatter; proof `test/confetti*.test.js` plus demo rows.
- Phase 190 paper-cut shadowbox layers: opt-in `./papercut` stacked cutout layer parallax, drop-shadow and rim descriptors, tier layer budgets and reduced-motion static stack; proof `test/papercut*.test.js` plus demo rows.
### Phases 191-195: production toolkit XVII (owner direction, 2026-12-24)
- Phase 191 metaballs and liquid blobs: opt-in `./metaballs` implicit sphere blob field, smooth-union threshold, noise wobble and marching-squares contour descriptors, tier blob, candidate and resolution budgets and reduced-motion static blob; proof `test/metaballs*.test.js` plus pass rows.
- Phase 192 strange attractors and chaotic curls: opt-in `./attractor` seeded strange-attractor point integration, parameter presets and trail density descriptors, tier point budgets and reduced-motion static attractor; proof `test/attractor*.test.js` plus pass rows.
- Phase 193 escape-time fractals and Julia sets: opt-in `./fractal` Mandelbrot and Julia iteration descriptors, orbit-trap colouring and zoom-to-cursor controls, tier iteration and resolution budgets and reduced-motion static frame; proof `test/fractal*.test.js` plus post rows.
- Phase 194 cellular automata and Game of Life fields: opt-in `./life` rule-table and neighbourhood descriptors, seeded initial soup and wrap edges, tier grid budgets and reduced-motion static generation; proof `test/life*.test.js` plus pass rows.
- Phase 195 rain droplets and condensation on glass: opt-in `./droplets` seeded droplet spawn, gravity streaks and coalescence descriptors, refraction offsets, tier droplet budgets and reduced-motion static glass; proof `test/droplets*.test.js` plus post rows.
### Phases 196-200: production toolkit XVIII (owner direction, 2026-12-24)
- Phase 196 spotlight cursor and magnetic fields: opt-in `./cursor` pointer halo and spotlight descriptors, nearest-magnet attraction and pull vectors, capped trail samples and fade weights, tier sample and magnet budgets and reduced-motion static cursor; proof `test/cursor*.test.js` plus cursor demo rows.
- Phase 197 intro curtains and asset wait: opt-in `./intro` mount-to-ready progress state machine, progress arc and curtain reveal descriptors, skip and timeout controls, DOM reveal handoff and reduced-motion instant reveal; proof `test/intro*.test.js` plus intro rows.
- Phase 198 aurora and drapery curtains: opt-in `./aurora` noise-driven curtain band descriptors, colour ramp and sun-facing intensity, tier band and octave budgets and reduced-motion static aurora; proof `test/aurora*.test.js` plus sky demo rows.
- Phase 199 crystal growth and faceted minerals: opt-in `./crystal` seeded facet nucleation, planar growth front descriptors, internal refraction tint, tier facet budgets and reduced-motion static cluster; proof `test/crystal*.test.js` plus material demo rows.
- Phase 200 blueprint and drafting overlays: opt-in `./blueprint` drafting grid, dimension tick, section hatch and leader anchor descriptors, tier line budgets and reduced-motion static sheet; proof `test/blueprint*.test.js` plus DOM-proxy rows.
### Phases 201-205: production toolkit XIX (owner direction, 2026-12-24)
- Phase 201 device tilt and gyro parallax: opt-in `./tilt` calibrated beta and gamma offset with dead zone and range descriptors, depth-scaled parallax capped by the tier tilt budget, smoothed tilt rig with reduced-motion static framing and visibility freeze; proof `test/tilt*.test.js` plus tilt demo rows.
- Phase 202 fire and flame plumes: opt-in `./fire` seeded flame-tongue advection, buoyancy and cooling colour-ramp descriptors, tier particle and step budgets and reduced-motion static ember sheet; proof `test/fire*.test.js` plus fire demo rows.
- Phase 203 Chladni cymatics and resonance patterns: opt-in `./cymatics` modal plate resonance, nodal-line threshold and frequency descriptors, tier grid and mode budgets and reduced-motion static pattern; proof `test/cymatics*.test.js` plus pass rows.
- Phase 204 starfield and nebula depth: opt-in `./starfield` seeded star distribution, twinkle and parallax layer descriptors, tier star budgets and reduced-motion static sky; proof `test/starfield*.test.js` plus sky demo rows.
- Phase 205 gravitational lensing and accretion glow: opt-in `./lensing` deflection strength, Einstein-ring radius and photon-ring descriptors, tier tap budgets and reduced-motion static lens; proof `test/lensing*.test.js` plus post rows.
### Phases 206-210: production toolkit XX (owner direction, 2026-12-24)
- Phase 206 phosphorescent surf and shoreline foam: opt-in `./surf` wave-swell advection, foam-crest and wet-sand sheen descriptors, tier wave and foam budgets and reduced-motion static shoreline; proof `test/surf*.test.js` plus surf demo rows.
- Phase 207 bioluminescent plankton and deep-sea glow: opt-in `./biolum` glow-pulse and depth-falloff descriptors, drift-cluster field, tier cluster and pulse budgets and reduced-motion static glow; proof `test/biolum*.test.js` plus pass rows.
- Phase 208 dandelion seeds and pollen drift: opt-in `./pollen` seeded seed-tuft advection, wind-lift and landing descriptors, tier seed budgets and reduced-motion static drift; proof `test/pollen*.test.js` plus pass rows.
- Phase 209 volcanic ash and smoke column: opt-in `./ash` buoyant plume advection, ash-fall and ember-lead descriptors, tier plume and step budgets and reduced-motion static column; proof `test/ash*.test.js` plus pass rows.
- Phase 210 floating paper lanterns and light fields: opt-in `./lantern` seeded lantern drift, glow-falloff and rise descriptors, tier lantern budgets and reduced-motion static field; proof `test/lantern*.test.js` plus pass rows.
### Phases 211-215: production toolkit XXI (owner direction, 2026-12-24)
- Phase 211 jellyfish bell pulses and tentacle drift: opt-in `./jelly` bell pulse contraction and radius descriptors, seeded tentacle segment sway and drift, glow colour ramp, tier pulse, tentacle and resolution budgets and reduced-motion static bell; proof `test/jelly*.test.js` plus demo rows.
- Phase 212 prism dispersion and spectral caustics: opt-in `./prism` wavelength-split dispersion and refraction descriptors, prism angle and caustic band controls, tier spectral and tap budgets and reduced-motion static spectrum; proof `test/prism*.test.js` plus post rows.
- Phase 213 moth swarm and lamp orbit: opt-in `./moth` seeded orbit and flutter descriptors, lamp attraction and wing-beat controls, tier moth budgets and reduced-motion static swarm; proof `test/moth*.test.js` plus demo rows.
- Phase 214 wheat field wind waves: opt-in `./wheat` stalk bend and gust-wave descriptors, seeded field density and sway, tier stalk budgets and reduced-motion static field; proof `test/wheat*.test.js` plus terrain rows.
- Phase 215 fireflies and night meadow: opt-in `./firefly` blink-phase and hover-drift descriptors, seeded meadow density, tier firefly budgets and reduced-motion static glow; proof `test/firefly*.test.js` plus demo rows.
### Phases 216-220: production toolkit XXII (owner direction, 2026-12-24)
- Phase 216 ferrofluid magnetic spikes and crown sheen: opt-in `./ferrofluid` radial spike field, taper falloff and sheen colour ramp descriptors, tier spike, ring and resolution budgets and reduced-motion static crown; proof `test/ferrofluid*.test.js` plus pass rows.
- Phase 217 molten lava flow and cooling basalt crust: opt-in `./lava` molten cell advection and cooling-crust descriptors, seeded glow hotspots, tier cell, step and resolution budgets and reduced-motion static flow; proof `test/lava*.test.js` plus pass rows.
- Phase 218 firework shell bursts and trails: opt-in `./fireworks` seeded shell launch, burst trail, gravity and drag descriptors, tier shell, spark and resolution budgets and reduced-motion static bloom; proof `test/fireworks*.test.js` plus demo rows.
- Phase 219 slime-mold transport networks: opt-in `./physarum` seeded agent trails, deposit and diffusion descriptors, tier agent, grid and resolution budgets and reduced-motion static network; proof `test/physarum*.test.js` plus pass rows.
- Phase 220 laser fan and galvanometer beams: opt-in `./lasers` beam fan and mirror-sweep descriptors, haze-scattering falloff, tier beam and tap budgets and reduced-motion static fan; proof `test/lasers*.test.js` plus pass rows.
### Phases 221-225: production toolkit XXIII (owner direction, 2026-12-24)
- Phase 221 thermal imaging and infrared hotspots: opt-in `./thermal` heat-sample field, hotspot peak and false-colour ramp descriptors, tier sample, hotspot and resolution budgets and reduced-motion static thermograph; proof `test/thermal*.test.js` plus post rows.
- Phase 222 vortex and whirlpool spiral filaments: opt-in `./vortex` seeded spiral arm and vortex core descriptors, angular velocity and inward drag, tier spiral, particle and resolution budgets and reduced-motion static vortex; proof `test/vortex*.test.js` plus pass rows.
- Phase 223 meteor shower and comet streaks: opt-in `./meteor` seeded meteor launch trajectories, trail fade and gravity and drag descriptors, tier meteor and trail budgets and reduced-motion static shower; proof `test/meteor*.test.js` plus demo rows.
- Phase 224 marbled ink and suminagashi bands: opt-in `./marbling` pigment band advection and swirl descriptors, seeded colour bands, tier band and step budgets and reduced-motion static marbling; proof `test/marbling*.test.js` plus pass rows.
- Phase 225 neon tube glow and hum flicker: opt-in `./neon` neon tube path, glow falloff and hum flicker descriptors, tier tube and tap budgets and reduced-motion static sign; proof `test/neon*.test.js` plus pass rows.
### Phases 226-230: production toolkit XXIV (owner direction, 2026-12-24)
- Phase 226 origami paper folds and crease patterns: opt-in `./origami` seeded crease line, fold angle and paper sheen descriptors, tier fold, facet and resolution budgets and reduced-motion static folded form; proof `test/origami*.test.js` plus material rows.
- Phase 227 kintsugi gilded repair seams and lacquer sheen: opt-in `./kintsugi` seeded fracture seam, gold fill and lacquer gloss descriptors, tier seam, fill and resolution budgets and reduced-motion static repair; proof `test/kintsugi*.test.js` plus material rows.
- Phase 228 storm funnel and dust-devil vortex: opt-in `./tornado` seeded funnel wall, debris orbit and suction-lift descriptors, tier funnel, debris and resolution budgets and reduced-motion static funnel; proof `test/tornado*.test.js` plus demo rows.
- Phase 229 blossom unfurl and petal scatter: opt-in `./blossom` seeded petal unfurl, breeze drift and fall descriptors, tier petal, cluster and resolution budgets and reduced-motion static bloom; proof `test/blossom*.test.js` plus demo rows.
- Phase 230 tide pool ripples and layered shallows: opt-in `./tide` seeded ripple ring, depth tint and foam-edge descriptors, tier ripple, layer and resolution budgets and reduced-motion static pool; proof `test/tide*.test.js` plus pass rows.
### Phases 231-235: production toolkit XXV (owner direction, 2026-12-24)
- Phase 231 moss and lichen cushions: opt-in `./moss` seeded spore colonization, humid-growth and moss cushion descriptors, tier tuft, cell and resolution budgets and reduced-motion static patch; proof `test/moss*.test.js` plus material rows.
- Phase 232 frost ferns and window ice: opt-in `./frost` seeded dendrite nucleation, frost-front spread and melt-drip descriptors, tier crystal, tendril and resolution budgets and reduced-motion static frost; proof `test/frost*.test.js` plus post rows.
- Phase 233 silk ribbon dance and aerial trails: opt-in `./ribbon` seeded ribbon path waves, twist and aerial-gymnast descriptors, tier ribbon, sample and resolution budgets and reduced-motion static ribbon; proof `test/ribbon*.test.js` plus demo rows.
- Phase 234 coral reef growth and polyp fields: opt-in `./coral` seeded polyp branching, current sway and pigment descriptors, tier polyp, branch and resolution budgets and reduced-motion static reef; proof `test/coral*.test.js` plus material rows.
- Phase 235 eclipse corona and diamond-ring flare: opt-in `./eclipse` seeded corona streamers, diamond-ring flare and sky-dimming descriptors, tier ray, streamer and resolution budgets and reduced-motion static corona; proof `test/eclipse*.test.js` plus sky rows.
### Phases 236-240: production toolkit XXVI (owner direction, 2026-12-24)
- Phase 236 soap foam and bubble rafts: opt-in `./foam` seeded packed bubble cells, film-thickness iridescent rim and rupture descriptors, tier cell, rim and resolution budgets and reduced-motion static raft; proof `test/foam*.test.js` plus pass rows.
- Phase 237 spider web strands and dew beads: opt-in `./gossamer` seeded radial and spiral web strands, sag and dew-bead descriptors, tier strand, bead and resolution budgets and reduced-motion static web; proof `test/gossamer*.test.js` plus demo rows.
- Phase 238 wood grain growth rings and knots: opt-in `./wood` seeded growth-ring field, knot-warp and pore descriptors, tier ring, pore and resolution budgets and reduced-motion static grain; proof `test/wood*.test.js` plus material rows.
- Phase 239 plasma globe filaments: opt-in `./plasma` seeded discharge filaments, wander and flicker descriptors, tier filament, tap and resolution budgets and reduced-motion static globe; proof `test/plasma*.test.js` plus pass rows.
- Phase 240 clockwork escapement and gear train: opt-in `./clockwork` seeded gear-train ratios, tooth phase and escapement descriptors, tier tooth, gear and resolution budgets and reduced-motion static train; proof `test/clockwork*.test.js` plus demo rows.

### Phases 241-245: production toolkit XXVII (owner direction, 2026-12-24)
- Phase 241 sequin shimmer and paillette fields: opt-in `./sequin` stitched paillette grid, tilt glint and colour-flip descriptors, tier sequin, glint and resolution budgets and reduced-motion static shimmer; proof `test/sequin*.test.js` plus demo rows.
- Phase 242 mycelium networks and hyphal threads: opt-in `./mycelium` seeded hyphal growth tips, branch and tip-fusion descriptors, tier hypha, node and resolution budgets and reduced-motion static network; proof `test/mycelium*.test.js` plus pass rows.
- Phase 243 crackle glaze and craquelure cells: opt-in `./crackle` seeded craze crack network, cell shrink and glaze sheen descriptors, tier crack, cell and resolution budgets and reduced-motion static glaze; proof `test/crackle*.test.js` plus material rows.
- Phase 244 feather plumage and barb ridges: opt-in `./plumage` seeded feather vane, barb-ridge and wind-ruffle descriptors, tier feather, barb and resolution budgets and reduced-motion static plumage; proof `test/plumage*.test.js` plus demo rows.
- Phase 245 stained glass and leaded came: opt-in `./leadlight` seeded glass shard tessellation, lead came and light-transmission descriptors, tier pane, came and resolution budgets and reduced-motion static window; proof `test/leadlight*.test.js` plus post rows.

### Phases 246-250: production toolkit XXVIII (owner direction, 2026-12-24)
- Phase 246 sand ripples and dune carving: opt-in `./dunes` seeded ripple crest field, wind-blown saltation and slip-face shelter descriptors, tier ripple, grain and resolution budgets and reduced-motion static dune; proof `test/dunes*.test.js` plus material rows.
- Phase 247 opal and mother-of-pearl nacre: opt-in `./nacre` seeded platelet layer stack, thin-film interference and play-of-colour descriptors, tier layer, tap and resolution budgets and reduced-motion static shell; proof `test/nacre*.test.js` plus material rows.
- Phase 248 watercolour blooms and wet-on-wet wicking: opt-in `./watercolor` seeded pigment bloom expansion, edge darkening and granulation descriptors, tier pigment, cell and resolution budgets and reduced-motion static wash; proof `test/watercolor*.test.js` plus pass rows.
- Phase 249 incense smoke wisps and curl drapery: opt-in `./incense` seeded smoke filament advection, curl turbulence and dissolve descriptors, tier filament, step and resolution budgets and reduced-motion static plume; proof `test/incense*.test.js` plus pass rows.
- Phase 250 fountain jets and splash crowns: opt-in `./fountain` seeded jet arc, droplet breakup and crown-rim descriptors, tier jet, droplet and resolution budgets and reduced-motion static fountain; proof `test/fountain*.test.js` plus demo rows.

### Phase 260: production toolkit XXXI (owner direction, 2026-12-24)
- Phase 260 dust motes and sunbeam drift: opt-in `./motes` seeded mote drift, sunbeam scintillation and buoyant turbulence descriptors, tier mote, tap and resolution budgets and reduced-motion static motes; proof `test/motes*.test.js` plus demo rows.

### Phases 251-255: production toolkit XXIX (owner direction, 2026-12-24)
- Phase 251 honeycomb wax cells and honey flow: opt-in `./honeycomb` seeded hexagonal cell lattice, wax-cap and honey-ripple descriptors, tier cell, cap and resolution budgets and reduced-motion static comb; proof `test/honeycomb*.test.js` plus material rows.
- Phase 252 lenticular ridge-lens flips: opt-in `./lenticular` interlace stripe remap, viewing-angle tilt and frame-flip descriptors, tier ridge, frame and resolution budgets and reduced-motion static print; proof `test/lenticular*.test.js` plus post rows.
- Phase 253 terrazzo aggregate and polished slabs: opt-in `./terrazzo` seeded chip scatter, binder mix and polish sheen descriptors, tier chip, binder and resolution budgets and reduced-motion static slab; proof `test/terrazzo*.test.js` plus material rows.
- Phase 254 smoke rings and toroidal vortices: opt-in `./smokering` seeded torus advection, expansion and dissipation descriptors, tier ring, sample and resolution budgets and reduced-motion static ring; proof `test/smokering*.test.js` plus pass rows.
- Phase 255 paper windmills and pinwheel gusts: opt-in `./pinwheel` seeded rotor spokes, wind gust and spin phase descriptors, tier rotor, spoke and resolution budgets and reduced-motion static pinwheel; proof `test/pinwheel*.test.js` plus demo rows.

### Phases 256-259: production toolkit XXX (owner direction, 2026-12-24)
- Phase 256 candle flame and wax pool: opt-in `./candle` seeded flame sway, wax-pool melt and wick glow descriptors, tier flame, wax and resolution budgets and reduced-motion static flame; proof `test/candle*.test.js` plus pass rows.
- Phase 257 salt crystal growth and brine evaporation: opt-in `./saltcrystal` seeded nucleation sites, hopper-face growth and brine shimmer descriptors, tier crystal, face and resolution budgets and reduced-motion static crust; proof `test/saltcrystal*.test.js` plus material rows.
- Phase 258 sunflower phyllotaxis and seed spiral: opt-in `./phyllotaxis` seeded golden-angle seed packing, head tilt and unfurl descriptors, tier seed, spiral and resolution budgets and reduced-motion static bloom; proof `test/phyllotaxis*.test.js` plus demo rows.
- Phase 259 glacier crevasse and blue ice: opt-in `./glacier` seeded crevasse field, blue-ice absorption and calving shard descriptors, tier crevasse, shard and resolution budgets and reduced-motion static ice; proof `test/glacier*.test.js` plus material rows.

### Phases 261-262: production toolkit XXXII (owner delegated ruling, 2026-12-24)
- Phase 261 celtic knotwork and interlace braids: opt-in `./knot` seeded over-under strand crossings, braid twist and ribbon shading descriptors, tier strand, crossing and resolution budgets and reduced-motion static knot; proof `test/knot*.test.js` plus demo rows.
- Phase 262 shibori tie-dye and bound-resist folds: opt-in `./shibori` seeded fold-binding placements, dye diffusion and resist-ring descriptors, tier band, ring and resolution budgets and reduced-motion static resist; proof `test/shibori*.test.js` plus material rows.

### Phases 263-267: production toolkit XXXIII (research briefs, 2026-12-25)
- Phase 263 viewport-aware DOM sync: opt-in `./bridge` size-gated rect reads, visualViewport-aware resize and sticky/fixed anchor tracking descriptors, tier sync and resolution budgets and reduced-motion static sync; proof `test/viewport*.test.js` plus bridge rows.
- Phase 264 decorative text mirror handoff: opt-in `./text` missing-glyph skip diagnostics, shared-clock DOM and mirror crossfade and reduced-motion and low-tier fallback ladder descriptors, tier glyph budgets and reduced-motion static mirror; proof `test/mirror*.test.js` plus text rows.
- Phase 265 transition overlay and focus handoff: opt-in `./transitions` render-to-texture last-frame overlay canvas, shared eased clock, destination focus and aria-live handoff descriptors, tier layer budgets and reduced-motion instant cut; proof `test/overlay*.test.js` plus transitions rows.
- Phase 266 input capture and deterministic replay: opt-in `./testing` timestamped pointer, wheel and key event log, seeded replay through input and director and tier sample budgets with reduced-motion static state; proof `test/record*.test.js` plus input rows.
- Phase 267 live motion and memory governor: opt-in `./budget` and `./resolution` texture memory ledger, reduced-motion media-query change hook, hysteresis and thermal guard descriptors, tier memory budgets and reduced-motion locked scale; proof `test/governor*.test.js` plus budget rows.

### Phases 268-272: production toolkit XXXIV (research briefs, 2026-12-25)
- Phase 268 critically damped interaction springs: opt-in `./spring` framerate-independent critically damped spring integrator, settle-time stiffness and damping knobs, cursor and scroll follow descriptors, tier step budgets and reduced-motion snap; proof `test/spring*.test.js` plus input rows.
- Phase 269 scroll-to-camera path and wheel inertia: opt-in `./scrollpath` ordered camera target segments, normalized progress smoothstep edge easing, per-section lerp speed, wheel normalization multipliers and inertia decay descriptors, tier segment budgets and reduced-motion static framing; proof `test/scrollpath*.test.js` plus camera rows.
- Phase 270 authoring overlay and shader hot-reload: opt-in `./authoring` dev-only tweak-panel descriptors, shader source hot-swap and timeline scrub over seek with zero production bytes, tier dev budgets and reduced-motion paused scrub; proof `test/authoring*.test.js` plus docs rows.
- Phase 271 software-GL downgrade and canvas reserve: opt-in `./degrade` failIfMajorPerformanceCaveat probe, DPR cap ladder, CSS canvas-box reserve descriptors and readable DOM fallback without eject, tier caps and reduced-motion static reserve; proof `test/degrade*.test.js` plus verify rows.
- Phase 272 multi-mip bloom and anamorphic streak: opt-in `./streak` threshold/downsample/upsample bloom chain and anamorphic lens streak post at reduced scale, tier tap budgets and reduced-motion static glow; proof `test/streak*.test.js` plus post rows.

### Phases 273-277: production toolkit XXXV (research briefs, 2026-12-25)
- Phase 273 DOM-first accessibility contract probes: opt-in `./contract` keyboard focus-order, selectable-text, canvas `aria-hidden` plus tabindex and pointer-events, 44px target, single polite atomic live-region and reduced-motion and fallback retention audit descriptors, tier element, target and violation budgets and reduced-motion static report; proof `test/contract*.test.js` plus a11y rows.
- Phase 274 gesture-gated procedural ambience: opt-in `./audio` lazy AudioContext on first gesture, DOM mute toggle with `aria-pressed`, director-eased oscillator, gain and pan bed, reduced-motion and paused-tier mute and audio-clock timeline sync descriptors, tier voice and step budgets and reduced-motion muted state; proof `test/ambience*.test.js` plus audio rows.
- Phase 275 shader program cache and batch queue: opt-in `./pipeline` keyed program variants from shader source, defines and blend state, material dedupe, same-program draw ordering and instanced batch descriptors, tier draw-call and program budgets and reduced-motion static batching; proof `test/pipeline*.test.js` plus shader rows.
- Phase 276 transient render-target pool and mip chain budget: opt-in `./targets` ordered render-target descriptors, halving bloom mip chain sizes, transient acquire and release reuse and dispose ledger, tier memory and resolution budgets and reduced-motion static target plan; proof `test/targets*.test.js` plus post rows.
- Phase 277 per-route performance probe and budget gate: opt-in `./perf` first-paint, first-frame, idle p95, LCP, CLS and INP samples per route with warm-up discard, tier acceptance budgets, local-GPU-only gating and reduced-motion zero-idle-rAF report; proof `test/perf*.test.js` plus verify/measure rows.

### Phases 278-282: production toolkit XXXVI (research briefs, 2026-12-25)
- Phase 278 hero-first staged loading and idle stream: opt-in `./staged` four-phase establish, hero, handoff and idle readiness state machine, hero-subset and weighted readiness descriptors, milestone-only polite atomic announcements, idle-time prefetch queue with cancel and setTimeout fallback, tier task, hero, idle and milestone budgets and reduced-motion instant handoff; proof `test/staged*.test.js` plus intro/assets rows.
- Phase 279 camera-journey scene data contract: opt-in `./journey` validated named-section camera position, lookAt, fov, per-section lerp and parallax schema, virtual progress to active section and adjacent blend, anchor seeking, tier section and sample budgets and reduced-motion static section; proof `test/journey*.test.js` plus camera/scenes rows.
- Phase 280 always-on ambient life: opt-in `./ambient` time-driven camera wobble, pointer-velocity roll, curl-noise flow bias and looping creature drift descriptors, tier wobble and particle budgets, hidden/offscreen pause and reduced-motion still frame; proof `test/ambient*.test.js` plus camera/particles rows.
- Phase 281 texture-held particle state: opt-in `./gpustate` spawn, velocity and life state texture descriptors, deterministic seeded initial state, spawn and recycle lifecycle policy, tier texel and particle budgets and reduced-motion poster state; proof `test/gpustate*.test.js` plus particles rows.
- Phase 282 refresh-rate normalized pacing: opt-in `./pacing` refresh-rate estimate, frame-rate-normalized lerp, fixed-step accumulator, hitch and catch-up caps, tier step budgets and reduced-motion zero idle steps; proof `test/pacing*.test.js` plus clockwork rows.

### Phases 283-287: production toolkit XXXVII (research briefs and gap audit, 2026-12-25)
- Phase 283 user-preference and device-environment matrix: opt-in `./prefs` validated reduced-motion, reduced-transparency, contrast, forced-colors, save-data, memory, cores, battery and connection descriptors read from plain injected sources, downgrade-only preference tier hints, change subscriptions and reduced-motion static pose; proof `test/prefs*.test.js` plus tier/prefs rows.
- Phase 284 bidi and ligature-aware text mirror layout: opt-in `./bidi` paragraph direction detection, bidi run splitting, ligature fallback and missing-glyph skip descriptors that keep DOM text authoritative, tier run and glyph budgets and reduced-motion static mirror; proof `test/bidi*.test.js` plus text rows.
- Phase 285 gesture-gated canvas clip recording: opt-in `./recorder` MediaRecorder codec negotiation, chunk and duration caps, gesture unlock, visibility pause and reduced-motion poster fallback descriptors, tier clip and byte budgets and reduced-motion static poster; proof `test/recorder*.test.js` plus capture rows.
- Phase 286 media and sensor consent gate: opt-in `./consent` per-capability permission state, gesture-gated ask and remember, denied and unavailable fallback descriptors, no auto-ask before interaction, tier request and storage budgets and reduced-motion static gate; proof `test/consent*.test.js` plus audio/caps rows.
- Phase 287 deterministic share-card composition: opt-in `./sharecard` aspect presets, safe margins, title and logo slot validation and deterministic poster render descriptors, tier fill and resolution budgets and reduced-motion static card; proof `test/sharecard*.test.js` plus golden/capture rows.
### Phases 288-292: production toolkit XXXVIII (art direction gap 4 and research briefs, 2026-12-25)
- Phase 288 continuous seek contract: opt-in `./seek` native scroll sampling, chapter range mapping, anchor seeking, critically damped spring progress, interruption and idle cancellation descriptors, tier sample, chapter and anchor budgets and reduced-motion static seek; proof `test/seek*.test.js` plus timeline/camera rows.
- Phase 289 cursor magnetic pull and spring follow: opt-in `./magnetic` DOM target hover and focus reading, 18 px magnet pull inside a 64 px radius, critically damped follow state, coarse-pointer drop and focus return descriptors, tier target and step budgets and reduced-motion static pose; proof `test/magnetic*.test.js` plus cursor/input rows.
- Phase 290 hero shader warm-up and time-to-first-frame: opt-in `./warmup` hero program list compile, parallel shader compile poll with timeout, synchronous fallback and timeToFirstFrame sampling descriptors, tier program and step budgets and reduced-motion one static frame; proof `test/warmup*.test.js` plus precompile/stage rows.
- Phase 291 canvas box reserve and Core Web Vitals: opt-in `./vitals` pre-paint canvas box reserve, hero-text LCP, layout-shift and long-task descriptors, tier element and sample budgets and reduced-motion static reserve; proof `test/vitals*.test.js` plus measure/a11y rows.
- Phase 292 link pane spiral orbit: opt-in `./panes` spiral pane placement around the core, DOM link authority, aria-hidden, pointer-events none and 44 px target descriptors, tier pane and step budgets and reduced-motion static pane; proof `test/panes*.test.js` plus bridge/text rows.
### Phases 293-297: production toolkit XXXIX (art direction gaps and research briefs, 2026-12-25)
- Phase 293 route seam hold and DOM-only recovery: opt-in `./seam` asset-deadline seam hold at its midpoint, latest-intent-wins interruption, readable loading status, failed-asset retry message, DOM-only route completion and focus return to the initiating link descriptors, tier hold, deadline and retry budgets and reduced-motion instant cut; proof `test/seam*.test.js` plus transitions/staged rows.
- Phase 294 per-chapter idle vignettes: opt-in `./vignette` 240 ms sub-threshold scroll idle entry, one vignette and at most two micro-behaviours per chapter, 2.5 s settle to a loop or held pose, next-frame-boundary cancel and 120 ms blend back to the deterministic scroll pose descriptors, tier vignette and step budgets and reduced-motion static pose; proof `test/vignette*.test.js` plus seek/ambient rows.
- Phase 295 motion-token choreography beats: opt-in `./choreo` validated fast, control, route, settle, seam and staged motion tokens from injected values, intent to settle beat timeline, shared eased progress and a 120 ms opacity-only reduced-motion collapse descriptors, tier beat and token budgets and reduced-motion static cut; proof `test/choreo*.test.js` plus transitions rows.
- Phase 296 intentional chapter navigation and focus sync: opt-in `./chapters` hash, anchor, keyboard and click intent classification, native chapter seek without scroll hijack, heading focus only for intentional navigation, ordinary-scroll focus silence and focus return on failed seek descriptors, tier intent and step budgets and reduced-motion static chapter; proof `test/chapters*.test.js` plus focus/seek rows.
- Phase 297 procedural-first payload ceiling gate: opt-in `./payload` per-subpath brotli byte manifest, pinned ceiling under the measured reference floor, texture, audio and WASM absence checks, per-tier byte budgets and a release report descriptors, tier byte budgets and reduced-motion static gate; proof `test/payload*.test.js` plus budget/release rows.
### Phases 298-302: production toolkit XL (art direction gaps and research briefs, 2026-12-25)
- Phase 298 afterimage core morph and strand condensation: opt-in `./afterimage` one afterimage core morphing between a threaded spindle and a luminous cloud with chapter progress, deterministic golden-angle strand offsets and twist, a residual afterimage echo, tier strand, particle and resolution budgets and a static reduced-motion core; proof `test/afterimage*.test.js` plus particles/geometry/echo rows.
- Phase 299 chapter golden-frame matrix: opt-in `./framemap` one golden frame per chapter at desktop and narrow widths, reduced-motion and DOM-fallback frame pairs, per-pixel diff tolerance and a tier frame budget; proof `test/framemap*.test.js` plus golden rows.
- Phase 300 route-by-route verification assertions: opt-in `./routecheck` per-route preload, keyboard selection, passive scroll, reduced-motion, fallback and zero-console-error assertions with tier assertion budgets; proof `test/routecheck*.test.js` plus verify rows.
- Phase 301 low-tier performance sample and long-session soak: opt-in `./lowperf` low-tier representative-hardware sample, warm-up discard, p50/p95 acceptance, long-session drift and memory-ledger descriptors, tier sample budgets and reduced-motion zero-idle report; proof `test/lowperf*.test.js` plus measure rows.
- Phase 302 cursor ring press and trail contract: opt-in `./ring` 8 px point with 1 px ring, 32 px actionable expansion, 24 px press contraction, 70 ms trail lag, coarse-pointer drop and persistent focus ring descriptors, tier step budgets and reduced-motion static point; proof `test/ring*.test.js` plus cursor rows.
### Phases 303-307: production toolkit XLI (art direction gaps and research briefs, 2026-12-25)
- Phase 303 scroll-velocity transition warp: opt-in `./warp` two-scene render-target chapter cross-fade driven by transition progress with clamped velocity magnitude, direction angle, source-to-destination aspect ratio and normal-map distortion strength, tier pass and resolution budgets and an instant reduced-motion cut; proof `test/warp*.test.js` plus transitions/scrollpath rows.
- Phase 304 self-hosted font subset manifest: opt-in `./fonts` validated family, weight, unicode-range and byte-size descriptors, display-strategy and fallback-metric overrides for zero layout shift, missing-glyph coverage diagnostics, no network font dependency, tier byte budgets and reduced-motion static text; proof `test/fonts*.test.js` plus text/contract rows.
- Phase 305 DOM chapter progress rail: opt-in `./rail` sticky reading-progress fill, chapter markers, active aria-current chapter, percent aria-valuenow, 44 px marker link targets, pointer-events none on the decorative fill and a static reduced-motion fill; proof `test/rail*.test.js` plus chapters/a11y rows.
- Phase 306 native details disclosure mirror sync: opt-in `./disclosure` DOM details and summary authoritative open state, toggle and focus events, mirrored panel cross-fade on the same clock, aria-expanded parity, focus return and an instant reduced-motion open; proof `test/disclosure*.test.js` plus text/transitions rows.
- Phase 307 no-WebGL2 static CSS backdrop: opt-in `./backdrop` deterministic CSS gradient and grain rule from shared colour tokens, palette contrast compliance, zero canvas bytes when WebGL2 is unavailable, tier stop budgets and reduced-motion static rule; proof `test/backdrop*.test.js` plus a11y/color rows.
### Phases 308-312: production toolkit XLII (art direction gaps and research briefs, 2026-12-25)
- Phase 308 DOM view-transition name registry: opt-in `./viewname` validated and sanitized `view-transition-name` assignment, unique name and `view-transition-class` plus `view-transition-scope` descriptor registry, shared-element pair mapping and ownership conflict resolution, cleanup on dispose, tier entry budgets and an instant reduced-motion cut; proof `test/viewname*.test.js` plus transitions/bridge rows.
- Phase 309 WebGL context restore and renderer rebuild: opt-in `./restore` ordered `webglcontextrestored` rebuild plan for renderer, program cache, textures and render targets, tier revalidation, deterministic first frame, DOM-readable fallback when restore fails and a reduced-motion static frame; proof `test/restore*.test.js` plus stage/caps rows.
- Phase 310 looping ambient creature splines: opt-in `./spline` deterministic looping spline paths for one or two ambient creatures, enter and leave envelopes, bell and tentacle pulse weights, pointer-velocity bias, hidden and offscreen pause, tier path and sample budgets and a reduced-motion still pose; proof `test/spline*.test.js` plus ambient/panes rows.
- Phase 311 sticky scroll-track chapter geometry: opt-in `./track` tall native scroll-track layout descriptors, sticky full-viewport canvas box, chapter section offsets and anchor targets, overlapping progress mapping, resize and visualViewport recompute and reduced-motion static framing; proof `test/track*.test.js` plus seek/rail rows.
- Phase 312 CSS containment and content-visibility guards: opt-in `./contain` per-chapter `contain` and `content-visibility` policy descriptors, IntersectionObserver activation, layout-scope and scroll-anchor stability, offscreen deactivation, tier element budgets and a reduced-motion static policy; proof `test/contain*.test.js` plus bridge/vitals rows.
### Phases 313-317: production toolkit XLIII (research briefs, 2026-12-25)
- Phase 313 offscreen canvas worker render handoff: opt-in `./workerrender` OffscreenCanvas transfer and DPR-scaled size descriptors, worker render-loop lease, main-thread stats mirror and pause/resume messages, context-loss fallback to the main-thread canvas, tier worker, size and message budgets and a reduced-motion static first frame; proof `test/workerrender*.test.js` plus workers/verify rows.
- Phase 314 route-intent prefetch and request priority: opt-in `./prefetch` hover and focus intent preload, urgent hero and secondary queues, in-flight dedupe, leave and intent-change cancellation, save-data skip and timeout fallback, tier request and intent budgets and a reduced-motion static schedule; proof `test/prefetch*.test.js` plus staged/assets rows.
- Phase 315 contrast and forced-colors canvas adaptation: opt-in `./contrast` CSS-token contrast audit, prefers-contrast palette boost and forced-colors poster swap descriptors, shader uniform palette remap, no-WebGL2 readable rule, tier palette and remap budgets and a reduced-motion static palette; proof `test/contrast*.test.js` plus color/prefs rows.
- Phase 316 long-task and shader-compile hitch telemetry: opt-in `./hitch` long-task attribution, per-program compile and link duration rows, frame-overrun classification, warm-up versus steady-state split, tier sample budgets and a reduced-motion zero-idle report; proof `test/hitch*.test.js` plus precompile/perf rows.
- Phase 317 scene setup error boundary and readable DOM retry: opt-in `./boundary` setup, asset and context error classification, canvas removal and DOM fallback plan, retry budget with backoff and operator copy, reduced-motion static fallback and no-uncaught rethrow; proof `test/boundary*.test.js` plus stage/seam rows.
### Phases 318-322: production toolkit XLIV (research briefs, 2026-12-25)
- Phase 318 passive-only input contract and coarse-pointer audit: opt-in `./passive` passive wheel, touch, scroll and key listener descriptors, no preventDefault in the input path, coarse-pointer custom-cursor drop, native scroll and overscroll preservation, gesture intent classification without hijack, tier listener and target budgets and a reduced-motion static pose; proof `test/passive*.test.js` plus input/cursor rows.
- Phase 319 context-limit tier gates and renderer-hint policy: opt-in `./limits` MAX_TEXTURE_SIZE, MAX_TEXTURE_IMAGE_UNITS, MAX_RENDERBUFFER_SIZE, MAX_SAMPLES and MAX_VARYING_VECTORS context-limit descriptors, downgrade-only tier mapping from limits, anonymous renderer-string hint that never gates, software-GL hint policy, restore revalidation, tier limit budgets and a reduced-motion static tier; proof `test/limits*.test.js` plus caps/tier rows.
- Phase 320 hero-subset readiness registry: opt-in `./readiness` per-resource readiness 0..1, weighted hero and secondary progress, minimum-viable release threshold, first-frame ready flag, timeout and failure states, milestone-only status, tier resource and sample budgets and a reduced-motion instant ready; proof `test/readiness*.test.js` plus staged/assets rows.
- Phase 321 codec deferral and loader-boundary manifest: opt-in `./codecs` build-time codec manifest with meshopt-over-Draco rationale, KTX2/Basis transcode flags, decoder byte budget, banned `three/addons/*` loader import audit, tier decoder budgets and a reduced-motion static manifest; proof `test/codecs*.test.js` plus assets/payload rows.
- Phase 322 fixed-screen and native-scroll chapter mode contract: opt-in `./screenmode` per-page fixed single-screen or native-scroll mode selection, chapter moment boundaries, scroll-synced decorative param mapping without hijack, intent chapter jumps, hash parity, resize and visualViewport recompute, tier element budgets and a reduced-motion static mode; proof `test/screenmode*.test.js` plus track/seek rows.
### Phases 323-327: production toolkit XLV (research briefs and art direction, 2026-12-25)
- Phase 323 build-time texture atlas packing and content-hash manifest: opt-in `./packer` shelf-packed atlas descriptors with cell size, padding, bleed, power-of-two and rotation, deterministic content-hash manifest rows, orphan and unlisted-asset audit, zero runtime bytes, tier page, asset and byte budgets and a reduced-motion static manifest; proof `test/packer*.test.js` plus codecs/payload rows.
- Phase 324 idle GPU resource trim and wake rehydration: opt-in `./trim` hidden and offscreen idle grace descriptors, byte-cost ordered trim candidates, release and rehydrate plan, warm hysteresis across short absences, tier idle and byte budgets and a reduced-motion immediate trim; proof `test/trim*.test.js` plus budget/boundary rows.
- Phase 325 cheapest-lever-first tier degradation ladder: opt-in `./ladder` ordered DPR, particle and instance count, post-effect and 30 fps lever descriptors, one-way hysteretic step, cooldown and thermal guard handoff, tier lever budgets and a reduced-motion static tier; proof `test/ladder*.test.js` plus resolution/tier rows.
- Phase 326 deterministic ambient cast schedule: opt-in `./cast` per-chapter cast windows for one or two autonomous creatures, enter and leave envelopes, max concurrent cast per tier, hidden and offscreen pause and a reduced-motion still pose; proof `test/cast*.test.js` plus spline/ambient rows.
- Phase 327 cross-document view-transition manifest: opt-in `./crossdoc` `@view-transition { navigation: auto }` descriptor generator, route-pair `view-transition-name` parity audit, persisted-pageshow reset and reduced-motion instant cut, no GL seam across documents, tier bytes and a reduced-motion static route; proof `test/crossdoc*.test.js` plus viewname/transitions rows.

### Phases 328-333: production toolkit XLVI (full-canvas gaps, 2026-12-25)
- Phase 328 in-GL UI layout and focus ring: opt-in `./glui` canvas-drawn labels, buttons, progress and one visible focus ring in CSS-pixel space, 44 x 44 CSS px targets, focus-visible state, ordered hit and focus ids handed to `input`, tier label and target budgets and a reduced-motion static ring; proof `test/glui*.test.js` plus input/text rows.
- Phase 329 live hidden document mirror: opt-in `./a11ymirror` semantic shell kept in sync with the current chapter, the focused control and one polite status, DOM as the content source of truth, no cloaking because every mirrored string is already in the document, tier update budgets and a reduced-motion static mirror; proof `test/a11ymirror*.test.js` plus a11y/contract rows.
- Phase 330 variable-font axis instancing: opt-in `./axis` variable typeface axis instancing for weight and width steps, one MSDF atlas per named instance with a validated manifest, axis-range clamp, missing-instance fallback to the nearest baked atlas, tier instance budgets and a reduced-motion static instance; proof `test/axis*.test.js` plus text/fonts rows.
- Phase 331 canvas keyboard focus model: opt-in `./focusmodel` ordered roving focus over canvas targets, Tab, Shift+Tab, arrow, Home, End, Enter and Space semantics mapped to the same actions as the document links, visible focus ring, focus return on dismiss and no focus trap, tier target and step budgets and a reduced-motion static focus order; proof `test/focusmodel*.test.js` plus input/a11y rows.
- Phase 332 text selection and copy in GL: opt-in `./glselect` drag selection over MSDF text with word and line granularity, selection model kept in the mirror, copy and cut through the document selection, caret and highlight geometry in CSS-pixel space, tier selection budgets and a reduced-motion static selection; proof `test/glselect*.test.js` plus text/input rows.
- Phase 333 build-time static twin emit: opt-in `./seotwin` build-time emit of one static twin page per full-canvas site from the same content source as the shell, chapter anchors, real links, a no-JS reading path, twin byte budget and a reduced-motion twin route; proof `test/seotwin*.test.js` plus staged/vitals rows.