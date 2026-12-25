# Proscenium user guide

Proscenium is the standalone WebGL2 lifecycle harness for the seven-lynx toolkit. A caller
supplies a scene and a setup function; Proscenium owns one decorative canvas, one WebGL2
renderer and the loop, including tier resolution, pause, visibility, reduced motion, context
loss and teardown. It never wraps `THREE.Scene`, `Mesh` or `Material`.

## Install

```
npm install            # exact peer three@0.188.0 plus esbuild for the demo only
npm test               # node --test; no browser needed
```

Requires Node 22 or newer (`package.json` `engines`). The package has zero runtime
dependencies: `three@0.188.0` is an exact peer, and the demo bundles tree-shaken `three` into
`demo/dist/` only. See `README.md` for the full boundary list.

## Quick start

```js
import { mountStage } from '@seven-lynx/proscenium';
// in this checkout: import { mountStage } from './src/index.js';

const handle = mountStage(document.querySelector('[data-stage-root]'), {
  sceneFor: (tier, initialParams) => ({ scene, camera }),
  setup: ({ scene, tier, renderer, gl }) => ({
    update(delta) { /* step the scene; delta is clamped seconds */ },
    dispose() { /* free geometry, materials and render targets you own */ },
  }),
  selectEvent: 'ns:select',
});
```

The root element is the mount boundary and must exist. The stage creates one
`<canvas aria-hidden="true" tabindex="-1">` inside it; the DOM stays the readable surface.
`setup` may also return `render({ renderer, scene, camera })` for a multi-pass draw; otherwise
the stage calls `renderer.render(scene, camera)` once per frame.

## Mounting a scene

`mountStage(root, options)` accepts:

- `root` - the container element; a missing root throws a `TypeError`.
- `sceneFor(tier, initialParams)` - returns `{ scene, camera }` for the current tier.
  Alternatively pass `scene` and `camera` directly.
- `setup({ scene, tier, initialParams, renderer, gl })` - returns `{ update, render?, dispose }`.
  `update(delta)` receives the clamped delta in seconds.
- `selectEvent` - one event name or an array of names dispatched on `root`; a selection
  repaints one frame under reduced motion, otherwise it resumes the loop.
- `initialParams` - the plain starting params passed to `sceneFor` and `setup`.
- Optional seams: `createRenderer`, `renderer`, `gl`, `THREE`, `document`, `window`, `width`,
  `height`, `reducedMotion`, `intersectionObserver`, `camera`.

The returned handle exposes `canvas`, `renderer`, `gl`, `scene`, `camera`, `render()`,
`destroy()` and `stats()`. `stats()` returns the read-only counters `tier`, `quality`, `dpr`,
`framesRendered`, `frameMsP50`, `frameMsP95`, `drawCalls`, `paused`, `hidden`, `offscreen`,
`reducedMotion`, `lastDelta`, `contextLost`, `destroyed` and `reason`. The demo exposes the
same object as `window.__PROSCENIUM_STATS__`.

`destroy()` cancels the pending frame, calls `setup().dispose()`, `renderer.dispose()` and
`renderer.forceContextLoss()`, disconnects observers and listeners, and removes the canvas.

## Lifecycle and tiers

Tiers are resolved downgrade-only with hysteresis, from reduced motion, hidden/offscreen and
pause state, viewport/DPR, frame cost, and the context's `MAX_TEXTURE_SIZE` and texture-unit
limits. The tiers are `static` (reduced motion: one frame at mount and one per selection, no
idle requestAnimationFrame loop), `paused` (hidden, offscreen or the
`[data-stage-pause]` button), `high`, `medium`, `low`, and `unavailable` when WebGL2 is absent
or the context is lost. `unavailable` removes the canvas and leaves the DOM readable with no
uncaught error.

- `resolveTier(signals)` is the pure downgrade-only resolver; pass the previous quality/DPR and
  current signals to get `{ tier, quality, dpr }`.
- `contextLimits(gl)` reads the context's `MAX_TEXTURE_SIZE` and texture units and falls back
  to conservative defaults when the context is missing.
- `pageshow` with `persisted` re-reads context limits and re-validates the tier; visibility and
  intersection changes pause and resume without a delta jump.

## CSS tokens

`readCssTokens(names, root)` reads computed CSS custom properties from `root` (default
`document.documentElement`). `names` is a string or array; keys are returned as requested and
a missing property is `''`, never a throw. A leading `--` is optional.

```js
import { readCssTokens } from '@seven-lynx/proscenium';
const tokens = readCssTokens(['--stage-ink', 'webgl-cyan'], root);
```

## Director

The director keeps a pure `sceneFor(data, tier)` target and eases toward it with a 60 Hz
normalized, delta-capped lerp. It has no three or DOM dependency.

- `createDirector({ sceneFor, tier, data, initialParams, smoothing })` requires `sceneFor` and
  returns `{ tier, params(), target(), select(data), update(delta), snap() }`.
- `clampDelta(delta)` caps a delta in seconds at `MAX_DELTA` (0.05 s; three 60 Hz frames) and
  treats non-finite or negative input as 0.
- `lerpAlpha(delta, smoothing)` returns the frame-normalized alpha; the default smoothing is
  `SMOOTHING` (0.18) and the frame rate is `FRAME_HZ` (60).
- `stepParams(current, target, alpha)` eases numeric fields, copies all other values, and
  returns a fresh object without mutating its inputs.

## Demo and verification

```
npm run build:demo                              # writes demo/dist/*.js
node tools/verify-demo.mjs --check --headless   # CI correctness; SwiftShader, not perf
node tools/measure-demo.mjs --check             # local GPU only; never a CI gate
node scripts/badges.mjs --check                 # docs/badges must match docs/platforms.json
```

Measured in this tree: the built WebGL arm is 120,416 B brotli, the 2D control arm is 2,679 B
brotli (total 123,095 B <= 150 KB), and the library glue is 3,530 B brotli <= 4.5 KB. The
assets arm is 135,289 B, the post arm 123,099 B and the particles arm 119,766 B brotli. The
verify script runs 24 checks: bytes, shader path, network, reduced motion, pause, visibility,
forced `WEBGL_lose_context`, asset progress and disposal, post pass counts, particle caps and
destroys. `demo/index.html` is the shared DOM; `/demo/index.html?arm=2d` runs the 2D control
arm, with `?arm=assets`, `?arm=post` and `?arm=particles` the capability arms. The local GPU
reference (RTX 3060 Ti) was p50 0.200 ms / p95 0.400 ms at 1440x900 DPR 1.75 and p50 0.200 ms /
p95 0.300 ms at 390x844 DPR 1.25; low-end or integrated GPU cost is unknown.

## Modules

The default import stays the lifecycle harness, CSS tokens and director. The capability
modules ship behind opt-in subpaths, and the showcase page brings them together:

- `./assets` - `createAssetRegistry` with tier variants, progress, abort and disposal.
- `./materials` - `shaderMaterial`, `createEnvironment`, `halfFloatTargets` and `bindUniforms`.
- `./post` - `createPost`, `passesFor(tier)`, `bloomPass`, `grainVignettePass` and `gradePass`.
- `./timeline` - `createTimeline`, the easings and `createTimelineDriver` (scroll mode uses a
  passive listener and never hijacks scrolling).
- `./audio` - `createAudioClock`, `createGestureUnlock`, `tierAudioState`, `applyAudioTier`
  and `createAudioDriver`: a Web Audio clock with wall-clock fallback, one-shot gesture
  unlock, pause/mute on a stopped tier and audio-clock-driven timeline playback.
- `./input` - `createPointer`, `pick`, `createIdPicker`, `bindHoverSelect` and the orbit camera
  controller; the DOM remains the accessible control surface.
- `./particles` - `createParticles`, float-target helpers, the spring/verlet integrators and
  `createInstanced`.
- `./scenes` - `createRouter`, `createCrossFade` and `createRouteHistory` for route handoff and
  bfcache re-validation.
- `./geometry` - `createCurve`, `createTube`, `createRibbon`, `createDisplacedPlane` and `disposeGeometry` with tier detail caps.
- `./recipes` - `listRecipes`, `getRecipe` and `resolveRecipePose`: frozen plain scene descriptors with tier hints and reduced-motion poses, never a scene-graph wrapper.
- `./shaders` - `listShaders`, `getShader` and `resolveShaderDefaults`: frozen project-authored MIT GLSL granules (2D signed-distance shapes, caustics, grain, gradient) with MIT headers, pinned SHA-256 hashes and tier defaults.
- `./testing` - `createSeededRandom`, `createFixedClock`, `createFakeCanvas`, `createFakeRenderer` and `checkStageStats`: deterministic PRNG and clock, lifecycle-recording fake canvas/renderer seams and pure structural stats rows for headless scene tests.
- `./camera` - `createCameraPath`, `applyLookAt`, `resolveParallax` and `createCameraRig`: a keyframed camera path, look-at framing, pointer parallax and reduced-motion static framing over plain numeric poses, without wrapping three cameras.
- `./focus` - `resolveFocusTier`, `circleOfConfusion`, `createFocusRig` and `dofPass`: tier tap and blur budgets, clamped circle-of-confusion math, an eased focus rig with reduced-motion fixed focus and a hash-pinned MIT depth-of-field post pass descriptor.
- `./volumetric` - `resolveVolumetricTier`, `fogDensity`, `phaseFactor`, `createVolumetricRig` and `volumetricPass`: tier step and distance budgets, clamped exponential height fog, Henyey-Greenstein light-shaft phase, an eased density rig with reduced-motion static density and a hash-pinned MIT raymarch post pass descriptor.
- `./decal` - `resolveDecalTier`, `projectDecal`, `sampleDecal`, `reflectionBlurWeight`, `reflectionPass` and `createDecalRig`: tier decal and blur-tap budgets, validated projected decal descriptors with a local box matrix, world-point decal sampling, clamped reflection blur weights, an eased reduced-motion opacity rig and a hash-pinned MIT reflection and decal post pass descriptor.
- `./skeleton` - `resolveSkeletonTier`, `normalizeSkinWeights`, `blendMorphWeights`, `blendMorphTargets`, `packJointPalette`, `createSkeletonRig` and `skinningSnippet`: tier joint, morph and weight budgets, four-weight normalisation, clamped morph weights, morph delta blending, palette packing, an eased morph rig with reduced-motion static weights and a hash-pinned MIT skinning GLSL snippet.
- `./sdf` - `resolveSdfTier`, `sdSphere`, `sdBox`, `sdTorus`, `smoothUnion`, `estimateNormal`, `sphereTrace`, `createSdfRig` and `raymarchSnippet`: tier step, epsilon and distance budgets, validated signed-distance primitives, polynomial smooth union, central-difference normals, a tier-capped sphere trace, an eased shape-blend rig with reduced-motion static blend and a hash-pinned MIT sphere-trace GLSL snippet.
- `./fur` - `resolveFurTier`, `shellOffsets`, `combStrand`, `createFurRig` and `furSnippet`: tier shell, segment and strand budgets, normalized shell layer heights, a deterministic comb-bent strand from root to tip, an eased wind-bend rig with a reduced-motion rest pose and a hash-pinned MIT shell-layer fur GLSL snippet.
- `./ao` - `resolveAoTier`, `hemisphereKernel`, `depthAwareBlur`, `contactShadow`, `createAoRig` and `aoSnippet`: tier tap, blur and radius budgets, a deterministic cosine-weighted upper-hemisphere kernel, normalized depth-aware blur weights, distance-faded contact shadows, an eased intensity rig with a reduced-motion static pose and a hash-pinned MIT depth-aware ambient-occlusion GLSL snippet.
- `./outline` - `resolveOutlineTier`, `edgeStrength`, `invertedHullOffset`, `createOutlineRig` and `outlineSnippet`: tier tap, thickness and threshold budgets, clamped depth-edge strength, normalized inverted-hull normal extrusion, an eased thickness rig with a reduced-motion static pose and a hash-pinned MIT depth-edge outline GLSL snippet.
- `./toon` - `resolveToonTier`, `toonRamp`, `rimLight`, `createToonRig` and `toonSnippet`: tier band, rim power, rim strength and shadow-threshold budgets, clamped banded diffuse ramps, normalized fresnel rim highlights, an eased rim rig with a reduced-motion static tone and a hash-pinned MIT cel shading GLSL snippet.
- `./weather` - `resolveWeatherTier`, `precipitationMix`, `gustAt`, `createWeatherRig` and `weatherSnippet`: tier drop, streak, wind-scale and resolution budgets, clamped rain and snow weights by intensity and temperature, a deterministic bounded gust envelope, an eased intensity rig with a reduced-motion static intensity and wind drift, and a hash-pinned MIT precipitation GLSL snippet.
- `./softparticles` - `resolveSoftTier`, `softFade`, `nearFade`, `createSoftRig` and `softSnippet`: tier particle, softness, near-fade and resolution budgets, clamped depth-intersection fade against scene depth, clamped near-camera fade, an eased softness rig with a reduced-motion static softness and tier switching, and a hash-pinned MIT depth-fade GLSL snippet.
- `./cookie` - `resolveCookieTier`, `projectorCone`, `coneAttenuation`, `cookieMatrix`, `createCookieRig` and `cookieSnippet`: tier tap, resolution and falloff budgets, validated projector cone descriptors, clamped angular and distance attenuation, a column-major projector view-projection matrix, an eased intensity rig with a reduced-motion static state and tier switching, and a hash-pinned MIT light cookie GLSL snippet.
- `./fluid` - `resolveFluidTier`, `fluidGrid`, `advect`, `createFluidRig` and `fluidSnippet`: tier grid, iteration, dissipation and resolution budgets, validated velocity and density grid descriptors, clamped semi-Lagrangian advection with dissipation, an eased plume rig with a reduced-motion static plume and tier switching, and a hash-pinned MIT fluid GLSL snippet.
- `./lines` - `resolveLinesTier`, `lineStyle`, `expandPolyline`, `dashIntervals`, `createLineRig` and `linesSnippet`: tier segment, width, miter and resolution budgets, validated color, width, opacity, dash and closed style descriptors, screen-space miter-limited polyline quad expansion with capped joins, clipped dash and gap spans, an eased opacity rig with a reduced-motion static line and tier switching, and a hash-pinned MIT line GLSL snippet.
- `./lut` - `resolveLutTier`, `filmGrade`, `filmPreset`, `buildLut`, `sampleLut`, `createLutRig` and `lutSnippet`: tier cube, entry and resolution budgets, validated exposure, contrast, saturation, temperature, tint, lift, gamma and gain grade descriptors, named neutral, warm, cool, vintage and mono film presets, a deterministic RGB cube build, clamped trilinear 3D LUT sampling, an eased grade rig with a reduced-motion static grade and tier switching, and a hash-pinned MIT LUT GLSL snippet.
- `./echo` - `resolveEchoTier`, `echoSettings`, `feedbackBlend`, `createEchoRig` and `echoSnippet`: tier buffer, tap and resolution budgets, validated decay, tint, offset, threshold and strength descriptors, a decay-weighted ping-pong feedback blend with clamped tint, an eased strength rig with a reduced-motion static echo and tier switching, and a hash-pinned MIT feedback echo GLSL snippet.
- `./clouds` - `resolveCloudsTier`, `cloudSettings`, `cloudDensity`, `sunScatter`, `createCloudRig` and `cloudsSnippet`: tier octave, layer, step and resolution budgets, validated coverage, density, scale, speed, offset, sun and brightness descriptors, a deterministic layered cloud density field, clamped forward sun scatter, an eased coverage rig with a reduced-motion static sky and tier switching, and a hash-pinned MIT procedural cloud deck GLSL snippet.
- `./depth` - `resolveDepthTier`, `depthSettings`, `depthDisplace`, `parallaxLayer`, `createDepthRig` and `depthSnippet`: tier layer, segment, step and resolution budgets, validated depth, strength, focus, offset, invert and parallax descriptors, deterministic clamped depth-map displacement, clamped pointer-driven parallax layers, an eased strength rig with a reduced-motion static frame and tier switching, and a hash-pinned MIT depth displacement and parallax card GLSL snippet.
- `./vector` - `resolveVectorTier`, `vectorStyle`, `flattenPath`, `fillTriangles`, `expandStroke`, `createVectorRig` and `vectorSnippet`: tier tolerance, point, stroke segment and resolution budgets, validated fill, stroke, color, opacity, width, miter, tolerance, fill-rule, join and closed style descriptors, adaptive quadratic and cubic Bezier flattening bounded by tolerance and max points, deterministic ear-clipped simple polygon fill triangulation with winding and area, miter-limited stroke outline expansion with join modes and closed rings, an eased progress rig with reduced-motion static progress and tier switching, and a hash-pinned MIT vector fill and stroke GLSL snippet.
- `./resolution` - `resolveResolutionTier`, `resolutionSettings`, `frameBudget`, `adaptScale`, `scaledSize`, `createResolutionRig` and `resolutionSnippet`: tier min and max scale, target and max frame time, window, step and max pixel budgets, validated scale bounds, target and max frame time, hysteresis and step descriptors, frame-time budget status and headroom, hysteretic scale step-down and step-up clamped to the bounds, scale-aware pixel sizes capped by max pixels, an eased scale rig with a reduced-motion locked scale and tier switching, and a hash-pinned MIT resolution GLSL snippet.
- `./video` - `resolveVideoTier`, `videoSettings`, `posterFrame`, `playbackState`, `createVideoRig` and `videoSnippet`: tier frame, dimension, poster dimension and playback-rate budgets, validated playback rate, poster time, loop, muted, playsInline and autoplay descriptors, a clamped deterministic poster frame, a pure tier/visibility/hidden/ready/reduced-motion playback decision, an eased poster-to-video rig with tier-synced playback, reduced-motion poster hold, visibility pause and tier switching, and a hash-pinned MIT video GLSL snippet.
- `./gesture` - `resolveGestureTier`, `gestureSettings`, `dragDelta`, `pinchScale`, `wheelDelta`, `inertiaStep`, `createGestureRig` and `gestureSnippet`: tier sample, pointer and wheel-scale budgets, validated drag, pinch, wheel and inertia descriptors, a thresholded pointer-drag delta, a two-pointer pinch scale ratio, a clamped tier-scaled wheel delta, exponential inertia decay with a stop threshold, a capped-sample rig with accumulated drag offset and pinch scale, reduced-motion static state, visibility freeze and tier switching, and a hash-pinned MIT gesture GLSL snippet.
- `./probe` - `resolveProbeTier`, `probeSettings`, `cubeCaptureFace`, `roughnessMip`, `createProbeRig` and `probePass`: tier probe, mip and resolution budgets, validated intensity, roughness, resolution and clipping descriptors, deterministic six-face cube capture coordinates, clamped roughness mip filtering and filtered resolution, a capped-probe rig with eased intensity, reduced-motion static probe, visibility freeze and tier switching, and a six-face capture pass descriptor.
- `./budget` - `resolveBudgetTier`, `budgetSettings`, `passCost`, `driftAlert`, `idleBudget` and `createBudgetLedger`: tier pass, window, target, max, idle and drift budgets, validated target, max, drift, window, idle and pass-cap descriptors, per-pass cost attribution with shares and pass cap, thresholded tier drift alerts, a reduced-motion idle budget, and a bounded frame ledger with per-pass totals, headroom, alert history, visibility freeze, tier and settings switching and reset.
- `./reaction` - `resolveReactionTier`, `reactionSettings`, `reactionGrid`, `seedReaction`, `stepReaction`, `patternMask`, `createReactionRig` and `reactionSnippet`: tier grid, iteration and resolution budgets, validated feed, kill, diffusion, dt and threshold descriptors, deterministic seeded ping-pong A/B fields, a Gray-Scott step with a 9-point Laplacian and clamped states, thresholded cellular masks with active coverage, a rig with reduced-motion frozen static pattern, tier switching and reset, and a hash-pinned MIT reaction-diffusion GLSL snippet.
- `./panorama` - `resolvePanoramaTier`, `panoramaSettings`, `panoramaSize`, `equirectUV`, `hotspotBearing`, `panoramaInertia`, `createPanoramaRig` and `panoramaSnippet`: tier width, height, pixel and hotspot budgets, validated yaw, pitch, fov and inertia descriptors, aspect-fit tier resolutions, wrapped equirectangular UV and unit direction, bearing hotspot projection into the view frustum with behind and visible flags, exponential angular inertia decay, a capped-hotspot rig with reduced-motion static view, visibility freeze and tier switching, and a hash-pinned MIT panorama GLSL snippet.
- `./type` - `resolveTypeTier`, `typeSettings`, `layoutGlyphs`, `glyphStagger`, `createTypeRig` and `typeSnippet`: tier glyph, line, tracking and resolution budgets, validated and clamped size, tracking, lineHeight, stagger, duration, offset, speed and amplitude descriptors, deterministic glyph placement for lines of text with tracking and line height capped by the tier glyph budget, per-glyph eased stagger progress and positional and opacity offsets with a reduced-motion static line, a capped-glyph rig with visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT type GLSL snippet.
- `./rope` - `resolveRopeTier`, `ropeSettings`, `ropeRest`, `stepRope`, `createRopeRig` and `ropeSnippet`: tier segment, point, iteration and resolution budgets, validated and clamped segments, length, gravity, wind, damping, iterations, stiffness, thickness, pinStart and pinEnd descriptors, deterministic rest points spaced along x with pinned endpoints capped by the tier segment budget, a deterministic verlet step with gravity, wind, damping and pinned-endpoint distance-constraint relaxation capped by the tier point and iteration budgets, a rig with reduced-motion rest pose, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT rope GLSL snippet.
- `./sort` - `resolveSortTier`, `sortSettings`, `packSortKey`, `radixSort`, `drawOrder`, `createSortRig` and `sortSnippet`: tier key, pass, radix and resolution budgets, validated and clamped key bits, radix, passes, depth range, stable and frontToBack descriptors, deterministic depth-and-tie key packing, a stable LSD radix sort over integer keys capped by the tier key budget, depth-ordered transparent draw lists with a stable reduced-motion order, a rig with visibility freeze, reduced motion, tier and settings switching, reset and snapshot, and a hash-pinned MIT sort GLSL snippet.
- `./dataviz` - `resolveDatavizTier`, `datavizSettings`, `barMarks`, `seriesMarks`, `nodeLinkMarks`, `createDatavizRig` and `datavizSnippet`: tier mark, series, node, link and resolution budgets, validated and clamped gap, padding, height, baseline, width, link curve and curved descriptors, normalized bar marks around a zero baseline capped by the tier mark budget, shared-budget polyline series with global normalization, deterministic circular node-link marks with validated links and degree counts, a rig with reduced-motion static chart, visibility freeze, eased progress, tier and settings switching, reset and snapshot, and a hash-pinned MIT dataviz GLSL snippet.
- `./kaleido` - `resolveKaleidoTier`, `kaleidoSettings`, `mirrorFold`, `foldPoints`, `createKaleidoRig` and `kaleidoSnippet`: tier sector, segment and resolution budgets, validated and clamped sectors, rotation, spin, zoom, center, twist and mirror descriptors, fundamental-wedge mirror folding with radial twist and cap, folded polyline point sets capped by the tier segment budget, a rig with reduced-motion static frame, visibility freeze, spin animation, tier and settings switching, reset and snapshot, and a hash-pinned MIT kaleido GLSL snippet.
- `./metaballs` - `resolveMetaballsTier`, `metaballsSettings`, `metaballField`, `blobSurface`, `createMetaballsRig` and `metaballsSnippet`: tier blob, candidate, grid and resolution budgets, validated and clamped threshold, stiffness, radius, smoothing, wobble, speed and seed descriptors, a deterministic implicit blob field with threshold inside test and smoothed alpha coverage, marching-squares contour extraction capped by the tier candidate budget, a seeded orbiting-blob rig with reduced-motion static pose, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT metaballs GLSL snippet.
- `./cursor` - `resolveCursorTier`, `cursorSettings`, `magneticPull`, `cursorTrail`, `createCursorRig` and `cursorSnippet`: tier sample, magnet and resolution budgets, validated and clamped radius, strength, damping, trail and snap descriptors, nearest-magnet pull resolution capped by the tier magnet budget with influence, strength and clamped pull vectors, capped trail samples with fade weights, a pointer-follow rig with reduced-motion static pose, visibility freeze, tier and settings switching, history trimming, reset and snapshot, and a hash-pinned MIT cursor GLSL snippet.
- `./tilt` - `resolveTiltTier`, `tiltSettings`, `tiltOffset`, `tiltParallax`, `createTiltRig` and `tiltSnippet`: tier sample, tilt and resolution budgets, validated and clamped range, strength, damping, dead-zone and depth descriptors, calibrated beta and gamma offset with dead-zone and range clamping, depth-scaled parallax capped by the tier tilt budget, a smoothed tilt rig with reduced-motion rest pose, visibility freeze, tier and settings switching, history trimming, reset and snapshot, and a hash-pinned MIT tilt GLSL snippet.
- `./fire` - `resolveFireTier`, `fireSettings`, `flameTongues`, `flameAdvect`, `coolingRamp`, `createFireRig` and `fireSnippet`: tier particle, step and resolution budgets, validated and clamped speed, buoyancy, cooling, turbulence and seed descriptors, seeded flame-tongue emitters capped by the tier particle budget, buoyant advection with sway and linear cooling capped at the tier step budget, ash-to-white cooling colour-ramp interpolation, a plume rig with base respawn, reduced-motion static ember sheet, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT fire GLSL snippet.
- `./jelly` - `resolveJellyTier`, `jellySettings`, `bellPulse`, `tentacleSway`, `glowRamp`, `createJellyRig` and `jellySnippet`: tier pulse, tentacle and resolution budgets, validated and clamped pulse, drift, tentacle, glow and seed descriptors, seeded bell pulses with pulse-clamped contraction and radius capped by the tier pulse budget, seeded tentacle segments with sway and tip offsets capped by the tier tentacle budget, dark-to-bioluminescent glow colour-ramp interpolation, a jelly rig with reduced-motion static pose, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT jelly GLSL snippet.
- `./ferrofluid` - `resolveFerrofluidTier`, `ferrofluidSettings`, `spikeField`, `ringContour`, `sheenRamp`, `createFerrofluidRig` and `ferrofluidSnippet`: tier spike, ring and resolution budgets, validated and clamped strength, spike, falloff, sheen and seed descriptors, seeded radial spikes on concentric rings with taper falloff and wave height capped by the tier spike budget, per-ring contour counts and mean and peak heights capped by the tier ring budget, shadow-to-glint sheen colour-ramp interpolation, a rig with reduced-motion static crown, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT ferrofluid GLSL snippet.
- `./thermal` - `resolveThermalTier`, `thermalSettings`, `temperatureField`, `hotspotPeaks`, `thermalRamp`, `createThermalRig` and `thermalSnippet`: tier sample, hotspot and resolution budgets, validated and clamped gain, bias, range, contrast, noise and seed descriptors, seeded temperature samples capped by the tier sample budget, ranked hotspot peaks capped by the tier hotspot budget, cold-to-white false-colour ramp interpolation, a rig with reduced-motion static thermograph, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT thermal GLSL snippet.
- `./origami` - `resolveOrigamiTier`, `origamiSettings`, `creasePattern`, `foldPose`, `paperSheen`, `createOrigamiRig` and `origamiSnippet`: tier fold, facet and resolution budgets, validated and clamped crease, fold, thickness, sheen and seed descriptors, seeded crease lines capped by the tier fold budget, fold poses with mountain and valley angles across a capped facet pair, washi-paper shadow-to-gloss sheen ramp interpolation, an origami rig with reduced-motion static folded form, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT origami GLSL snippet.
- `./moss` - `resolveMossTier`, `mossSettings`, `sporeSites`, `cushionGrowth`, `mossRamp`, `createMossRig` and `mossSnippet`: tier tuft, cell and resolution budgets, validated and clamped moisture, growth, cushion, tone and seed descriptors, seeded spore sites capped by the tier tuft budget, humid cushion growth with coverage and height across ring cells capped by the tier cell budget, shadow-to-lichen-tip moss colour-ramp interpolation, a moss rig with reduced-motion static patch, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT moss GLSL snippet.
- `./foam` - `resolveFoamTier`, `foamSettings`, `bubbleCells`, `rimFilms`, `foamRamp`, `createFoamRig` and `foamSnippet`: tier cell, rim and resolution budgets, validated and clamped thickness, density, burst, sheen and seed descriptors, seeded packed bubble cells capped by the tier cell budget, film-thickness iridescent rims with rupture state capped by the tier rim budget, deep-water-to-highlight foam colour-ramp interpolation, a foam rig with reduced-motion static raft, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT foam GLSL snippet.
- `./gossamer` - `resolveGossamerTier`, `gossamerSettings`, `webStrands`, `dewBeads`, `gossamerRamp`, `createGossamerRig` and `gossamerSnippet`: tier strand, bead and resolution budgets, validated and clamped sag, tension, dew, sheen and seed descriptors, seeded radial and spiral web strands capped by the tier strand budget, sagging dew beads with glint and refraction capped by the tier bead budget, shadow-to-glint silk colour-ramp interpolation, a gossamer rig with reduced-motion static web, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT gossamer GLSL snippet.
- `./sequin` - `resolveSequinTier`, `sequinSettings`, `pailletteGrid`, `glintField`, `sequinRamp`, `createSequinRig` and `sequinSnippet`: tier sequin, glint and resolution budgets, validated and clamped pitch, tilt, glint, flip and seed descriptors, seeded stitched paillette grids capped by the tier sequin budget, tilt glints with colour flip capped by the tier glint budget, plum-to-rose-to-gold-to-cyan sequin colour-flip ramp interpolation, a sequin rig with reduced-motion static shimmer, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT sequin GLSL snippet.
- `./mycelium` - `resolveMyceliumTier`, `myceliumSettings`, `hyphalTips`, `branchNodes`, `myceliumRamp`, `createMyceliumRig` and `myceliumSnippet`: tier hypha, node and resolution budgets, validated and clamped spread, branch, fusion, glow and seed descriptors, seeded hyphal growth tips capped by the tier hypha budget, seeded branch nodes capped by the tier node budget, spore-to-hypha-to-moss-to-glow colour ramp interpolation, a mycelium rig with reduced-motion static network, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT mycelium GLSL snippet.
- `./bridge` - `resolveBridgeTier`, `bridgeSettings`, `projectRect`, `fitCameraDistance`, `tokenUniforms` and `createBridge`: tier plane and cadence budgets, clamped overscan and smoothing, centered y-up pixel-space rect projection, pixel-true camera distance, CSS token parsing to numbers and linear rgb triples, tracked DOM element bridge with one batched rect read per element, viewport-plus-overscan culling, nearest-to-center plane caps, resize, tier switching, reduced-motion freeze with explicit refresh, snapshot and destroy, while every tracked element stays readable DOM.
- `./text` - `resolveTextTier`, `parseAtlas`, `layoutText`, `mirrorText`, `textFallback` and `msdfSnippet`: tier glyph budgets, validated msdf-atlas-gen atlas size, distance range, metrics, glyph advances and plane and atlas bounds plus kerning, deterministic kerning and word-wrapped glyph quads capped by the tier glyph budget, decorative mirror flags that leave DOM text real and selectable with no pointer events, a tier and reduced-motion fallback matrix returning dom, mirror or static-mirror, and a hash-pinned MIT MSDF snippet using median-of-three reconstruction and screen-pixel-range anti-aliasing.
- `./transitions` - `supportsViewTransitions`, `createTransitionMachine`, `runViewTransition`, `sharedElementPairs` and `createTransitionRouter`: a View Transitions API support probe, an interruptible leave-load-enter state machine with latest-wins interruption and per-state progress and named easings, a runner using the API with a reduced-motion cut and error skip so updates cannot hang, shared-element rect handoffs matched by id, and a route-history transition router that loads before each route change and resets to idle on a persisted pageshow.
- `./intro` - `createIntro`, `arcDescriptor`, `curtainDescriptor` and `domHandoff`: a weighted, monotonic loading progress state machine with idle, loading, ready, revealing and done states, a minimum display time, a timeout that reveals anyway and reports timedOut, a skip control and an instant reveal under reduced motion, progress-arc dash and offset descriptors, staggered per-panel curtain offsets with direction, and the half-open DOM reveal handoff flags.
- `./precompile` - `COMPLETION_STATUS_KHR`, `pollCompile`, `warmup`, `shaderManifest`, `createErrorRing` and `watchGlErrors`: KHR_parallel_shader_compile completion polling through an injected GL object with immediate done without the extension, a mount-time warm-up with a timeout and `{ done, timedOut, ms }`, stable id-sorted FNV-1a shader source manifest rows, a bounded GL error ring with push, drain and snapshot, and a non-throwing once-per-call GL error watcher.
- `./caps` - `CAP_EXTENSIONS`, `probeCaps`, `capsTierSignals`, `resolveCapsTier` and `capsFallbacks`: one extension matrix over float render targets, anisotropic filtering with its clamped maximum, parallel compile and compressed texture formats plus the context limits maxTextureSize, maxTextureUnits and maxSamples with conservative defaults for a missing or throwing context, limit signals for `resolveTier`, downgrade-only tier resolution with the caps limits injected, and GPU path, compile mode, anisotropy and compression fallbacks.
- `./devtools` - `resolveDevtoolsTier`, `devtoolsSettings`, `statsSnapshot`, `hudDescriptor`, `createErrorWatch`, `gpuTimerDiagnostics` and `createDevtoolsRig`: tier sample, error and timer budgets, validated and clamped HUD, budget, alpha, error capacity and opt-in GPU timer descriptors, a read-only stats snapshot with fps, budget flag and health, a DOM-safe aria-hidden pointer-events-none HUD overlay descriptor with lines and tone, a bounded GL error ring, injected-gl GPU timer diagnostics with fallbacks, and a devtools rig with reduced-motion freeze, visibility hold, tier and settings switching, reset and snapshot.
- `./a11y` - `resolveA11yTier`, `a11ySettings`, `posterSize`, `posterDescriptor`, `focusAudit` and `pauseAudit`: tier poster and focus budgets, validated and clamped reduced-motion, poster, format, quality, scale, focus-ring and pause-audit descriptors, aspect-fit even-pixel static poster dimensions within the tier budget, one decorative aria-hidden unfocusable static poster per scene with a label, a focus audit covering tab order with positive indices first, duplicate ids, canvas out of the tab order and accessibility tree, aria-hidden-focusable controls, unlabeled controls, active focus and focus budget overflow, and a pause audit covering stopped frames, aria-pressed sync, canvas flags and the clamped delta.
- `./workers` - `WORKER_KINDS`, `DECODE_FORMATS`, `resolveWorkersTier`, `workersSettings`, `transferList`, `decodeJob`, `simulationJob`, `decodePixels`, `simulateSteps`, `serveWorker` and `createWorkerPool`: tier worker, queue, decode-byte and simulation-step budgets, validated and clamped enabled, poolSize, maxQueue, timeout, transfer and fallback descriptors, cycle-safe deduplicated ArrayBuffer transfer lists that skip shared buffers, validated decode and simulation job descriptors with explicit transfer lists and budget RangeErrors, rgba8, gray8 and little-endian rgb565 expansion to fresh RGBA8 pixels, deterministic gravity and linear-drag Euler simulation on cloned Float32Array or Float64Array state, a worker-side message protocol with transferred results, and a capped pool with lazy spawn, FIFO queue, per-job timeout, worker error replacement, main-thread fallback when workers are disabled, absent or fail to spawn, stats and destroy.
- `./wood` - `resolveWoodTier`, `woodSettings`, `growthRings`, `knotPores`, `woodRamp`, `createWoodRig` and `woodSnippet`: tier ring, pore and resolution budgets, validated and clamped ring, knot, pore, sheen and seed descriptors, seeded growth-ring fields capped by the tier ring budget, knot-warped pore samples capped by the tier pore budget, sapwood-to-heartwood colour-ramp interpolation, a wood rig with reduced-motion static grain, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT wood GLSL snippet.
- `./plasma` - `resolvePlasmaTier`, `plasmaSettings`, `dischargeFilaments`, `globeTaps`, `plasmaRamp`, `createPlasmaRig` and `plasmaSnippet`: tier filament, tap and resolution budgets, validated and clamped filament, wander, flicker, glow and seed descriptors, seeded discharge filaments capped by the tier filament budget, flickering globe contact taps capped by the tier tap budget, core-to-halo plasma colour-ramp interpolation, a plasma rig with reduced-motion static globe, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT plasma GLSL snippet.
- `./clockwork` - `resolveClockworkTier`, `clockworkSettings`, `gearTrain`, `escapementTicks`, `clockworkRamp`, `createClockworkRig` and `clockworkSnippet`: tier gear, tooth and resolution budgets, validated and clamped gear, tooth, escapement, sheen and seed descriptors, seeded gear-train ratios capped by the tier gear budget, tooth phases and pallet escapement ticks capped by the tier tooth budget, brass-to-steel clockwork colour-ramp interpolation, a clockwork rig with reduced-motion static train, visibility freeze, tier and settings switching, reset and snapshot, and a hash-pinned MIT clockwork GLSL snippet.

- `./golden` - `GOLDEN_CHANNELS`, `resolveGoldenTier`, `goldenSettings`, `captureFrame`, `goldenRow`, `compareGolden` and `diffReport`: tier frame-width, height, pixel and count budgets, validated and clamped tolerance, maxRatio, maxDiffPixels, includeAlpha and diffMask descriptors, golden-frame capture with byte validation, an independent pixels copy and a stable FNV-1a hash over dimensions, channels and pixels, one deterministic golden row for verify and measure output, tolerance compare with per-pixel maximum channel delta, changed pixels, ratio, maxDelta, meanDelta, an inclusive changed-pixel bbox and an optional diff mask, shape mismatch reporting, and deterministic golden diff rows and report lines.
- `./color` - `COLOR_SPACES`, `TONE_MAPPINGS`, `resolveColorTier`, `colorSettings`, `srgbToLinear`, `linearToSrgb`, `srgbColorToLinear`, `linearColorToSrgb`, `parseCssColor`, `colorOf`, `colorToHex`, `mergePalette`, `exposureDescriptor`, `toneMap`, `relativeLuminance`, `contrastRatio`, `contrastRow` and `contrastRows`: tier palette, stop and contrast-pair budgets, validated and clamped space, exposure, contrast, saturation, gamma, toneMapping, preserveAlpha, tokenPrefix and strict descriptors, sRGB and linear-light scalar and triple conversion, hex, rgb/rgba, hsl/hsla and transparent CSS color parsing, color normalization and hex formatting, CSS-token palette merge with defaults, prefix, per-entry source, used, missing and invalid lists and a palette budget RangeError, linear exposure scale, exposure, contrast, saturation, gamma and linear, reinhard, aces and filmic tone-map curves, WCAG relative luminance and contrast ratio, and deterministic AA and AAA normal and large-text contrast rows capped by the tier contrast-pair budget.
- `./framing` - `FRAMING_ANCHORS`, `resolveFramingTier`, `framingSettings`, `parseAspect`, `cropRect`, `safeArea`, `frameCamera`, `framingRow` and `createFramingRig`: tier aspect, safe-area, inset and resolution budgets, validated and clamped aspect, focal, anchor, zoom, safe-inset and minimum-target descriptors, aspect parsing for W:H, W/H, WxH and numeric forms, cover crop around the focal point or anchor with zoom and bounds clamping, a DOM safe-area rect capped by the tier inset budget with a minimum-target flag, camera fit axis with horizontal FOV and distance, a deterministic framing row, and a framing rig with reduced-motion static framing, visibility freeze, tier and settings switching, reset and snapshot.
- `./contract` - `CONTRACT_CHECKS`, `resolveContractTier`, `contractSettings`, `auditCanvas`, `auditFocus`, `auditLiveRegions`, `auditText`, `auditFallback`, `auditMotion`, `contractAudit`, `contractRow`, `contractRows` and `createContractProbe`: tier element, target and violation budgets, validated and clamped minimum-target and reduced-motion settings, canvas aria-hidden, tabindex, pointer-events and size audit, keyboard focus order with hidden and disabled controls skipped and 44px target checks, a single polite atomic live-region audit, selectable non-empty DOM text audit, fallback retention without redirect or throw, reduced-motion zero idle frames and rAF with one selection frame and instant swap, a combined scoped issue report with counts and overflow, deterministic rows per page, and a probe with tier and settings switching, reset and a static reduced-motion snapshot.
- `./staged` - `STAGED_PHASES`, `resolveStagedTier`, `stagedSettings`, `planStagedTasks`, `stagedReadiness`, `stagedMilestones`, `createStagedLoader` and `createIdleQueue`: tier task, hero, idle-task and milestone budgets, validated and clamped hero deadline, idle timeout, reduced-motion and announcement settings, priority-ordered task planning with weights and deferred ids, weighted hero and total readiness with failed and pending counts, milestone-only polite atomic announcements with tier overflow and a reduced-motion collapse, and a four-phase establish, hero, handoff and idle loader with hero deadlines, idle timeouts, failure handling, reduced-motion instant handoff, tier and settings switching, reset and snapshot, plus an idle prefetch queue with one task per idle callback, timeout fallback, cancel, clear and error capture.
- `./prefs` - `PREF_KEYS`, `resolvePrefsTier`, `prefsSettings`, `readPrefs`, `prefsSignals` and `createPrefsWatcher`: tier signal, subscription and override budgets, validated and clamped reduced-motion, save-data, battery, memory, core, transparency and respect settings, normalized reduced-motion, reduced-transparency, contrast, forced-colors, save-data, memory, core, battery and connection descriptors read from plain injected sources with defaults and TypeErrors, downgrade-only preference tier hints with static motion, contrast boost, reason caps, overflow and downgrade flags, and a watcher with injected subscribe notification, refresh, settings and tier switching, revision, snapshot and idempotent destroy.
- `./seek` - `SEEK_SOURCES`, `resolveSeekTier`, `seekSettings`, `chapterRanges`, `seekProgress`, `seekChapters`, `seekAnchor`, `seekStep` and `createSeek`: tier sample, chapter and anchor budgets, validated and clamped stiffness, damping, settle, idle, threshold, delta, sample and reduced-motion settings, ordered in-bounds chapter ranges capped by the tier chapter budget, native scroll position mapped to a clamped 0-1 master progress with maxScroll and clamped flags, active chapter, local progress and adjacent blend, anchor id lookup to a clamped progress target, a closed-form critically damped, under-damped and over-damped spring step with the delta cap, progress clamp and settled flag, and a continuous seek controller with native sampling, stepping, anchor seeking, interruption, tier and settings switching, idle cancellation, reset, snapshot and idempotent destroy.
- `./seam` - `SEAM_BEATS`, `SEAM_LOADING_COPY`, `SEAM_FAIL_COPY`, `resolveSeamTier`, `seamSettings`, `seamBeats`, `seamProgress`, `seamHold`, `seamFailure` and `createSeam`: tier hold, deadline and retry budgets, validated and clamped intent, leave, seam, arrive, settle, deadline, hold, retry and reduced-motion settings, an ordered beat schedule with named easings and a 120 ms cut under reduced motion, elapsed time mapped to the active beat, local progress, eased value, overall progress and done, a seam sweep position that holds at its midpoint past the deadline with the readable loading copy, the failed-asset copy with a retry flag, DOM-only completion and focus return to the initiating link, and a seam controller with latest-intent-wins begin, ticking, asset ready and failed events, retry, cancel, tier and settings switching, snapshot and idempotent destroy.
- `./afterimage` - `AFTERIMAGE_CHAPTERS`, `resolveAfterimageTier`, `afterimageSettings`, `afterimagePose`, `afterimageCore`, `afterimageStrands`, `afterimageEcho` and `createAfterimage`: tier strand, particle, resolution and echo budgets, validated and clamped chapter, progress, strand, particle, resolution, echo and reduced-motion settings capped by the tier, the signal, drift, fracture and return base poses, a spindle-to-cloud morph with weights, spread, radius and a frozen reduced-motion pose, deterministic golden-angle strand offsets, twist and weight clamped by the tier strand budget, a residual afterimage strength and decay time that holds static under reduced motion, and an afterimage controller with chapter and progress switching, echo pulses, tick decay, tier and settings switching, snapshot and idempotent destroy.
- `./warp` - `WARP_CHAPTERS`, `resolveWarpTier`, `warpSettings`, `warpProgress`, `warpTransition`, `warpOffset` and `createWarp`: tier pass, resolution, distortion and velocity budgets, validated and clamped chapter pair, progress, velocity, angle, ratio, distortion, resolution, reduced-motion and duration settings capped by the tier, eased cross-fade progress with an instant reduced-motion cut and warp or dissolve mode selection, a transition descriptor with weighted texture slots, offset and distortion amount, a deterministic velocity, angle and ratio offset, and a warp controller with transition, progress and velocity switching, ticking, tier and settings switching, snapshot and idempotent destroy.
Each opt-in module has its own budget in `docs/full-toolkit-scope.md`; the default import
never reaches them.

## Showcase

`showcase/index.html` is the in-repo page that exercises every module together (version
0.2.0): two routes with a cross-fade, PBR hero with the environment helper, procedural shader
backdrop, post through `passesFor`, scroll timeline, picking with DOM proxies, GPGPU particles,
asset progress and tier variants, reduced-motion static frames and the no-WebGL2 DOM fallback.

```
node tools/build-showcase.mjs --check
node tools/verify-showcase.mjs --check --headless
node tools/measure-showcase.mjs --check
```

The showcase ships 167,994 B brotli <= 250 KB; the local GPU (RTX 3060 Ti) frame table and the
17 verify rows live in [docs/showcase.md](showcase.md).

## Release and boundaries

The package is `@seven-lynx/proscenium` version `0.2.0`, MIT, `private: true`, not published to
npm in this slice. Release notes and measured numbers live in `CHANGELOG.md`; the release tag
is cut from a green `main` at gate time. It is never imported into the seven-lynx-dot-com
25 KB shell, there is no WebGL2 fallback, the core ships only the vendored
`ashima/webgl-noise` in `src/noise.js` (MIT header and pinned SHA-256 guarded by
`test/vendor.test.js`), opt-in `./shaders` adds project-authored MIT granules behind its own
subpath, and `RawShaderMaterial` is the default shader path. Loaders stay app-side. `lygia`
is excluded permanently for its noncommercial licence.
