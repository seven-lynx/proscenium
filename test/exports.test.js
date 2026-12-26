import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SRC = fileURLToPath(new URL('../src', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const MODULES = {
  './assets': 'src/assets/index.js',
  './materials': 'src/materials/index.js',
  './post': 'src/post/index.js',
  './timeline': 'src/timeline/index.js',
  './audio': 'src/audio/index.js',
  './input': 'src/input/index.js',
  './particles': 'src/particles/index.js',
  './scenes': 'src/scenes/index.js',
  './geometry': 'src/geometry/index.js',
  './recipes': 'src/recipes/index.js',
  './shaders': 'src/shaders/index.js',
  './testing': 'src/testing/index.js',
  './camera': 'src/camera/index.js',
  './focus': 'src/focus/index.js',
  './volumetric': 'src/volumetric/index.js',
  './decal': 'src/decal/index.js',
  './skeleton': 'src/skeleton/index.js',
  './sdf': 'src/sdf/index.js',
  './fur': 'src/fur/index.js',
  './ao': 'src/ao/index.js',
  './outline': 'src/outline/index.js',
  './toon': 'src/toon/index.js',
  './weather': 'src/weather/index.js',
  './softparticles': 'src/softparticles/index.js',
  './cookie': 'src/cookie/index.js',
  './fluid': 'src/fluid/index.js',
  './lines': 'src/lines/index.js',
  './lut': 'src/lut/index.js',
  './echo': 'src/echo/index.js',
  './clouds': 'src/clouds/index.js',
  './depth': 'src/depth/index.js',
  './vector': 'src/vector/index.js',
  './resolution': 'src/resolution/index.js',
  './video': 'src/video/index.js',
  './gesture': 'src/gesture/index.js',
  './probe': 'src/probe/index.js',
  './budget': 'src/budget/index.js',
  './reaction': 'src/reaction/index.js',
  './panorama': 'src/panorama/index.js',
  './type': 'src/type/index.js',
  './rope': 'src/rope/index.js',
  './sort': 'src/sort/index.js',
  './dataviz': 'src/dataviz/index.js',
  './kaleido': 'src/kaleido/index.js',
  './metaballs': 'src/metaballs/index.js',
  './cursor': 'src/cursor/index.js',
  './tilt': 'src/tilt/index.js',
  './fire': 'src/fire/index.js',
  './jelly': 'src/jelly/index.js',
  './ferrofluid': 'src/ferrofluid/index.js',
  './thermal': 'src/thermal/index.js',
  './origami': 'src/origami/index.js',
  './moss': 'src/moss/index.js',
  './foam': 'src/foam/index.js',
  './gossamer': 'src/gossamer/index.js',
  './wood': 'src/wood/index.js',
  './plasma': 'src/plasma/index.js',
  './clockwork': 'src/clockwork/index.js',
  './mycelium': 'src/mycelium/index.js',
  './bridge': 'src/bridge/index.js',
  './text': 'src/text/index.js',
  './transitions': 'src/transitions/index.js',
  './intro': 'src/intro/index.js',
  './precompile': 'src/precompile/index.js',
  './caps': 'src/caps/index.js',
  './devtools': 'src/devtools/index.js',
  './a11y': 'src/a11y/index.js',
  './workers': 'src/workers/index.js',
  './golden': 'src/golden/index.js',
  './color': 'src/color/index.js',
  './framing': 'src/framing/index.js',
  './contract': 'src/contract/index.js',
  './staged': 'src/staged/index.js',
  './prefs': 'src/prefs/index.js',
  './seek': 'src/seek/index.js',
  './seam': 'src/seam/index.js',
  './warp': 'src/warp/index.js',
  './viewname': 'src/viewname/index.js',
  './workerrender': 'src/workerrender/index.js',
  './passive': 'src/passive/index.js',
  './packer': 'src/packer/index.js',
  './spring': 'src/spring/index.js',
  './scrollpath': 'src/scrollpath/index.js',
  './authoring': 'src/authoring/index.js',
  './degrade': 'src/degrade/index.js',
  './pipeline': 'src/pipeline/index.js',
  './targets': 'src/targets/index.js',
};
const MODULE_DIRS = new Set(
  Object.values(MODULES).map((file) => path.dirname(path.resolve(REPO, file))),
);

function staticSpecifiers(file) {
  const text = readFileSync(file, 'utf8');
  const found = [];
  for (const match of text.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) found.push(match[1]);
  for (const match of text.matchAll(/\bimport\s*\(?\s*['"]([^'"]+)['"]/g)) found.push(match[1]);
  return found;
}

function importGraph(entry) {
  const seen = new Set();
  const stack = [path.resolve(entry)];
  while (stack.length > 0) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of staticSpecifiers(file)) {
      if (!specifier.startsWith('.')) continue;
      const target = path.resolve(path.dirname(file), specifier);
      assert.ok(existsSync(target), `${path.relative(REPO, file)} imports a real file: ${specifier}`);
      stack.push(target);
    }
  }
  return [...seen];
}

test('package.json exports each opt-in subpath to its own entry file', () => {
  const seen = new Set();
  for (const [subpath, file] of Object.entries(MODULES)) {
    assert.equal(pkg.exports?.[subpath], `./${file}`, `package.json exports ${subpath}`);
    assert.ok(existsSync(path.join(REPO, file)), `${file} exists`);
    assert.ok(!seen.has(file), `${subpath} has its own entry`);
    seen.add(file);
  }
});

test('each opt-in subpath resolves to its own entry file', async () => {
  for (const [subpath, file] of Object.entries(MODULES)) {
    const specifier = `@seven-lynx/proscenium/${subpath.slice(2)}`;
    const resolved = fileURLToPath(import.meta.resolve(specifier));
    assert.equal(path.resolve(resolved), path.resolve(REPO, file), `${specifier} resolves to ${file}`);
    const namespace = await import(specifier);
    assert.ok(namespace && typeof namespace === 'object', `${specifier} imports`);
  }
});

test('the particles subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/particles');
  const names = [
    'createParticles',
    'curl',
    'createPingPongTargets',
    'detectFloatTargets',
    'createSpring',
    'createVerlet',
    'createInstanced',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./particles`);
  }
});

test('the geometry subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/geometry');
  const names = [
    'createCurve',
    'createTube',
    'createRibbon',
    'createDisplacedPlane',
    'disposeGeometry',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./geometry`);
  }
});

test('the audio subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/audio');
  const names = [
    'createAudioClock',
    'createGestureUnlock',
    'tierAudioState',
    'applyAudioTier',
    'createAudioDriver',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./audio`);
  }
});

test('the recipes subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/recipes');
  const names = ['listRecipes', 'getRecipe', 'resolveRecipePose'];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./recipes`);
  }
});

test('the shaders subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/shaders');
  const names = ['listShaders', 'getShader', 'resolveShaderDefaults'];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./shaders`);
  }
});

test('the testing subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/testing');
  const names = [
    'createSeededRandom',
    'createFixedClock',
    'createFakeCanvas',
    'createFakeRenderer',
    'checkStageStats',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./testing`);
  }
});

test('the camera subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/camera');
  const names = ['createCameraPath', 'applyLookAt', 'resolveParallax', 'createCameraRig'];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./camera`);
  }
});

test('the focus subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/focus');
  const names = ['resolveFocusTier', 'circleOfConfusion', 'createFocusRig', 'dofPass'];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./focus`);
  }
});

test('the volumetric subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/volumetric');
  const names = [
    'resolveVolumetricTier',
    'fogDensity',
    'phaseFactor',
    'createVolumetricRig',
    'volumetricPass',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./volumetric`);
  }
});

test('the decal subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/decal');
  const names = [
    'resolveDecalTier',
    'projectDecal',
    'sampleDecal',
    'reflectionBlurWeight',
    'reflectionPass',
    'createDecalRig',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./decal`);
  }
});

test('the skeleton subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/skeleton');
  const names = [
    'resolveSkeletonTier',
    'normalizeSkinWeights',
    'blendMorphWeights',
    'blendMorphTargets',
    'packJointPalette',
    'createSkeletonRig',
    'skinningSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./skeleton`);
  }
});

test('the sdf subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/sdf');
  const names = [
    'resolveSdfTier',
    'sdSphere',
    'sdBox',
    'sdTorus',
    'smoothUnion',
    'estimateNormal',
    'sphereTrace',
    'createSdfRig',
    'raymarchSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./sdf`);
  }
});

test('the fur subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/fur');
  const names = [
    'resolveFurTier',
    'shellOffsets',
    'combStrand',
    'createFurRig',
    'furSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./fur`);
  }
});

test('the ao subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/ao');
  const names = [
    'resolveAoTier',
    'hemisphereKernel',
    'depthAwareBlur',
    'contactShadow',
    'createAoRig',
    'aoSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./ao`);
  }
});

test('the outline subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/outline');
  const names = [
    'resolveOutlineTier',
    'edgeStrength',
    'invertedHullOffset',
    'createOutlineRig',
    'outlineSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./outline`);
  }
});

test('the toon subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/toon');
  const names = [
    'resolveToonTier',
    'toonRamp',
    'rimLight',
    'createToonRig',
    'toonSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./toon`);
  }
});

test('the weather subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/weather');
  const names = [
    'resolveWeatherTier',
    'precipitationMix',
    'gustAt',
    'createWeatherRig',
    'weatherSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./weather`);
  }
});

test('the softparticles subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/softparticles');
  const names = [
    'resolveSoftTier',
    'softFade',
    'nearFade',
    'createSoftRig',
    'softSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./softparticles`);
  }
});

test('the cookie subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/cookie');
  const names = [
    'resolveCookieTier',
    'projectorCone',
    'coneAttenuation',
    'cookieMatrix',
    'createCookieRig',
    'cookieSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./cookie`);
  }
});

test('the fluid subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/fluid');
  const names = [
    'resolveFluidTier',
    'fluidGrid',
    'advect',
    'createFluidRig',
    'fluidSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./fluid`);
  }
});

test('the lines subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/lines');
  const names = [
    'resolveLinesTier',
    'lineStyle',
    'expandPolyline',
    'dashIntervals',
    'createLineRig',
    'linesSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./lines`);
  }
});

test('the lut subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/lut');
  const names = [
    'resolveLutTier',
    'filmGrade',
    'filmPreset',
    'buildLut',
    'sampleLut',
    'createLutRig',
    'lutSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./lut`);
  }
});

test('the echo subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/echo');
  const names = [
    'resolveEchoTier',
    'echoSettings',
    'feedbackBlend',
    'createEchoRig',
    'echoSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./echo`);
  }
});

test('the clouds subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/clouds');
  const names = [
    'resolveCloudsTier',
    'cloudSettings',
    'cloudDensity',
    'sunScatter',
    'createCloudRig',
    'cloudsSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./clouds`);
  }
});

test('the depth subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/depth');
  const names = [
    'resolveDepthTier',
    'depthSettings',
    'depthDisplace',
    'parallaxLayer',
    'createDepthRig',
    'depthSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./depth`);
  }
});

test('the vector subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/vector');
  const names = [
    'resolveVectorTier',
    'vectorStyle',
    'flattenPath',
    'fillTriangles',
    'expandStroke',
    'createVectorRig',
    'vectorSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./vector`);
  }
});

test('the resolution subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/resolution');
  const names = [
    'resolveResolutionTier',
    'resolutionSettings',
    'frameBudget',
    'adaptScale',
    'scaledSize',
    'createResolutionRig',
    'resolutionSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./resolution`);
  }
});

test('the video subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/video');
  const names = [
    'resolveVideoTier',
    'videoSettings',
    'posterFrame',
    'playbackState',
    'createVideoRig',
    'videoSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./video`);
  }
});

test('the gesture subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/gesture');
  const names = [
    'resolveGestureTier',
    'gestureSettings',
    'dragDelta',
    'pinchScale',
    'wheelDelta',
    'inertiaStep',
    'createGestureRig',
    'gestureSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./gesture`);
  }
});

test('the probe subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/probe');
  const names = [
    'resolveProbeTier',
    'probeSettings',
    'cubeCaptureFace',
    'roughnessMip',
    'createProbeRig',
    'probePass',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./probe`);
  }
});

test('the budget subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/budget');
  const names = [
    'resolveBudgetTier',
    'budgetSettings',
    'passCost',
    'driftAlert',
    'idleBudget',
    'createBudgetLedger',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./budget`);
  }
});

test('the reaction subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/reaction');
  const names = [
    'resolveReactionTier',
    'reactionSettings',
    'reactionGrid',
    'seedReaction',
    'stepReaction',
    'patternMask',
    'createReactionRig',
    'reactionSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./reaction`);
  }
});

test('the panorama subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/panorama');
  const names = [
    'resolvePanoramaTier',
    'panoramaSettings',
    'panoramaSize',
    'equirectUV',
    'hotspotBearing',
    'panoramaInertia',
    'createPanoramaRig',
    'panoramaSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./panorama`);
  }
});

test('the type subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/type');
  const names = [
    'resolveTypeTier',
    'typeSettings',
    'layoutGlyphs',
    'glyphStagger',
    'createTypeRig',
    'typeSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./type`);
  }
});

test('the rope subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/rope');
  const names = [
    'resolveRopeTier',
    'ropeSettings',
    'ropeRest',
    'stepRope',
    'createRopeRig',
    'ropeSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./rope`);
  }
  assert.equal(typeof namespace.ROPE_GLSL, 'string');
  assert.equal(typeof namespace.ROPE_GLSL_SHA256, 'string');
});

test('the sort subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/sort');
  const names = [
    'resolveSortTier',
    'sortSettings',
    'packSortKey',
    'radixSort',
    'drawOrder',
    'createSortRig',
    'sortSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./sort`);
  }
  assert.equal(typeof namespace.SORT_GLSL, 'string');
  assert.equal(typeof namespace.SORT_GLSL_SHA256, 'string');
});

test('the dataviz subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/dataviz');
  const names = [
    'resolveDatavizTier',
    'datavizSettings',
    'barMarks',
    'seriesMarks',
    'nodeLinkMarks',
    'createDatavizRig',
    'datavizSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./dataviz`);
  }
  assert.equal(typeof namespace.DATAVIZ_GLSL, 'string');
  assert.equal(typeof namespace.DATAVIZ_GLSL_SHA256, 'string');
});

test('the kaleido subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/kaleido');
  const names = [
    'resolveKaleidoTier',
    'kaleidoSettings',
    'mirrorFold',
    'foldPoints',
    'createKaleidoRig',
    'kaleidoSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./kaleido`);
  }
  assert.equal(typeof namespace.KALEIDO_GLSL, 'string');
  assert.equal(typeof namespace.KALEIDO_GLSL_SHA256, 'string');
});

test('the metaballs subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/metaballs');
  const names = [
    'resolveMetaballsTier',
    'metaballsSettings',
    'metaballField',
    'blobSurface',
    'createMetaballsRig',
    'metaballsSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./metaballs`);
  }
  assert.equal(typeof namespace.METABALLS_GLSL, 'string');
  assert.equal(typeof namespace.METABALLS_GLSL_SHA256, 'string');
});

test('the cursor subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/cursor');
  const names = [
    'resolveCursorTier',
    'cursorSettings',
    'magneticPull',
    'cursorTrail',
    'createCursorRig',
    'cursorSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./cursor`);
  }
  assert.equal(typeof namespace.CURSOR_GLSL, 'string');
  assert.equal(typeof namespace.CURSOR_GLSL_SHA256, 'string');
});

test('the tilt subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/tilt');
  const names = [
    'resolveTiltTier',
    'tiltSettings',
    'tiltOffset',
    'tiltParallax',
    'createTiltRig',
    'tiltSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./tilt`);
  }
  assert.equal(typeof namespace.TILT_GLSL, 'string');
  assert.equal(typeof namespace.TILT_GLSL_SHA256, 'string');
});

test('the fire subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/fire');
  const names = [
    'resolveFireTier',
    'fireSettings',
    'flameTongues',
    'flameAdvect',
    'coolingRamp',
    'createFireRig',
    'fireSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./fire`);
  }
  assert.equal(typeof namespace.FIRE_GLSL, 'string');
  assert.equal(typeof namespace.FIRE_GLSL_SHA256, 'string');
});

test('the jelly subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/jelly');
  const names = [
    'resolveJellyTier',
    'jellySettings',
    'bellPulse',
    'tentacleSway',
    'glowRamp',
    'createJellyRig',
    'jellySnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./jelly`);
  }
  assert.equal(typeof namespace.JELLY_GLSL, 'string');
  assert.equal(typeof namespace.JELLY_GLSL_SHA256, 'string');
});

test('the ferrofluid subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/ferrofluid');
  const names = [
    'resolveFerrofluidTier',
    'ferrofluidSettings',
    'spikeField',
    'ringContour',
    'sheenRamp',
    'createFerrofluidRig',
    'ferrofluidSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./ferrofluid`);
  }
  assert.equal(typeof namespace.FERROFLUID_GLSL, 'string');
  assert.equal(typeof namespace.FERROFLUID_GLSL_SHA256, 'string');
});

test('the thermal subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/thermal');
  const names = [
    'resolveThermalTier',
    'thermalSettings',
    'temperatureField',
    'hotspotPeaks',
    'thermalRamp',
    'createThermalRig',
    'thermalSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./thermal`);
  }
  assert.equal(typeof namespace.THERMAL_GLSL, 'string');
  assert.equal(typeof namespace.THERMAL_GLSL_SHA256, 'string');
});

test('the origami subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/origami');
  const names = [
    'resolveOrigamiTier',
    'origamiSettings',
    'creasePattern',
    'foldPose',
    'paperSheen',
    'createOrigamiRig',
    'origamiSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./origami`);
  }
  assert.equal(typeof namespace.ORIGAMI_GLSL, 'string');
  assert.equal(typeof namespace.ORIGAMI_GLSL_SHA256, 'string');
});

test('the moss subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/moss');
  const names = [
    'resolveMossTier',
    'mossSettings',
    'sporeSites',
    'cushionGrowth',
    'mossRamp',
    'createMossRig',
    'mossSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./moss`);
  }
  assert.equal(typeof namespace.MOSS_GLSL, 'string');
  assert.equal(typeof namespace.MOSS_GLSL_SHA256, 'string');
});

test('the foam subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/foam');
  const names = [
    'resolveFoamTier',
    'foamSettings',
    'bubbleCells',
    'rimFilms',
    'foamRamp',
    'createFoamRig',
    'foamSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./foam`);
  }
  assert.equal(typeof namespace.FOAM_GLSL, 'string');
  assert.equal(typeof namespace.FOAM_GLSL_SHA256, 'string');
});

test('the gossamer subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/gossamer');
  const names = [
    'resolveGossamerTier',
    'gossamerSettings',
    'webStrands',
    'dewBeads',
    'gossamerRamp',
    'createGossamerRig',
    'gossamerSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./gossamer`);
  }
  assert.equal(typeof namespace.GOSSAMER_GLSL, 'string');
  assert.equal(typeof namespace.GOSSAMER_GLSL_SHA256, 'string');
});

test('the wood subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/wood');
  const names = [
    'resolveWoodTier',
    'woodSettings',
    'growthRings',
    'knotPores',
    'woodRamp',
    'createWoodRig',
    'woodSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./wood`);
  }
  assert.equal(typeof namespace.WOOD_GLSL, 'string');
  assert.equal(typeof namespace.WOOD_GLSL_SHA256, 'string');
});

test('the plasma subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/plasma');
  const names = [
    'resolvePlasmaTier',
    'plasmaSettings',
    'dischargeFilaments',
    'globeTaps',
    'plasmaRamp',
    'createPlasmaRig',
    'plasmaSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./plasma`);
  }
  assert.equal(typeof namespace.PLASMA_GLSL, 'string');
  assert.equal(typeof namespace.PLASMA_GLSL_SHA256, 'string');
});

test('the clockwork subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/clockwork');
  const names = [
    'resolveClockworkTier',
    'clockworkSettings',
    'gearTrain',
    'escapementTicks',
    'clockworkRamp',
    'createClockworkRig',
    'clockworkSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./clockwork`);
  }
  assert.equal(typeof namespace.CLOCKWORK_GLSL, 'string');
  assert.equal(typeof namespace.CLOCKWORK_GLSL_SHA256, 'string');
});

test('the default entry and src/stage.js import no opt-in module directory', () => {
  const files = importGraph(path.join(SRC, 'index.js'));
  assert.ok(files.length > 1, 'the graph reaches the stage modules');
  const offenders = files
    .filter((file) => MODULE_DIRS.has(path.dirname(file)))
    .map((file) => path.relative(REPO, file).replace(/\\/g, '/'));
  assert.deepEqual(offenders, []);
  for (const file of files) {
    for (const specifier of staticSpecifiers(file)) {
      assert.ok(
        !Object.keys(MODULES).some((subpath) => specifier === subpath
          || specifier.includes(`/${subpath.slice(2)}/`)),
        `${path.relative(REPO, file)} does not import ${specifier}`,
      );
    }
  }
});

test('the sequin subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/sequin');
  const names = [
    'resolveSequinTier',
    'sequinSettings',
    'pailletteGrid',
    'glintField',
    'sequinRamp',
    'createSequinRig',
    'sequinSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./sequin`);
  }
  assert.equal(typeof namespace.SEQUIN_GLSL, 'string');
  assert.equal(typeof namespace.SEQUIN_GLSL_SHA256, 'string');
});

test('the mycelium subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/mycelium');
  const names = [
    'resolveMyceliumTier',
    'myceliumSettings',
    'hyphalTips',
    'branchNodes',
    'myceliumRamp',
    'createMyceliumRig',
    'myceliumSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./mycelium`);
  }
  assert.equal(typeof namespace.MYCELIUM_GLSL, 'string');
  assert.equal(typeof namespace.MYCELIUM_GLSL_SHA256, 'string');
});

test('the bridge subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/bridge');
  const names = [
    'resolveBridgeTier',
    'bridgeSettings',
    'projectRect',
    'fitCameraDistance',
    'tokenUniforms',
    'createBridge',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./bridge`);
  }
});

test('the text subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/text');
  const names = [
    'resolveTextTier',
    'parseAtlas',
    'layoutText',
    'mirrorText',
    'textFallback',
    'msdfSnippet',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./text`);
  }
  assert.equal(typeof namespace.TEXT_GLSL, 'string');
  assert.equal(typeof namespace.TEXT_GLSL_SHA256, 'string');
});

test('the transitions subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/transitions');
  const names = [
    'supportsViewTransitions',
    'createTransitionMachine',
    'runViewTransition',
    'sharedElementPairs',
    'createTransitionRouter',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./transitions`);
  }
});

test('the intro subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/intro');
  const names = [
    'createIntro',
    'arcDescriptor',
    'curtainDescriptor',
    'domHandoff',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./intro`);
  }
});

test('the precompile subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/precompile');
  const names = [
    'pollCompile',
    'warmup',
    'shaderManifest',
    'createErrorRing',
    'watchGlErrors',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./precompile`);
  }
  assert.equal(namespace.COMPLETION_STATUS_KHR, 0x91b1);
});

test('the caps subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/caps');
  const names = [
    'probeCaps',
    'capsTierSignals',
    'resolveCapsTier',
    'capsFallbacks',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./caps`);
  }
  assert.equal(typeof namespace.CAP_EXTENSIONS, 'object');
  assert.ok(Object.isFrozen(namespace.CAP_EXTENSIONS));
});

test('the devtools subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/devtools');
  const names = [
    'resolveDevtoolsTier',
    'devtoolsSettings',
    'statsSnapshot',
    'hudDescriptor',
    'createErrorWatch',
    'gpuTimerDiagnostics',
    'createDevtoolsRig',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./devtools`);
  }
});

test('the a11y subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/a11y');
  const names = [
    'resolveA11yTier',
    'a11ySettings',
    'posterSize',
    'posterDescriptor',
    'focusAudit',
    'pauseAudit',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./a11y`);
  }
  assert.equal(typeof namespace.POSTER_FORMATS, 'object');
  assert.ok(Object.isFrozen(namespace.POSTER_FORMATS));
});

test('the workers subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/workers');
  const names = [
    'resolveWorkersTier',
    'workersSettings',
    'transferList',
    'decodeJob',
    'simulationJob',
    'decodePixels',
    'simulateSteps',
    'serveWorker',
    'createWorkerPool',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./workers`);
  }
  assert.ok(Object.isFrozen(namespace.WORKER_KINDS));
  assert.ok(Object.isFrozen(namespace.DECODE_FORMATS));
});

test('the golden subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/golden');
  const names = [
    'resolveGoldenTier',
    'goldenSettings',
    'captureFrame',
    'goldenRow',
    'compareGolden',
    'diffReport',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./golden`);
  }
  assert.ok(Array.isArray(namespace.GOLDEN_CHANNELS));
  assert.ok(Object.isFrozen(namespace.GOLDEN_CHANNELS));
});

test('the color subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/color');
  const names = [
    'resolveColorTier',
    'colorSettings',
    'srgbToLinear',
    'linearToSrgb',
    'srgbColorToLinear',
    'linearColorToSrgb',
    'parseCssColor',
    'colorOf',
    'colorToHex',
    'mergePalette',
    'exposureDescriptor',
    'toneMap',
    'relativeLuminance',
    'contrastRatio',
    'contrastRow',
    'contrastRows',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./color`);
  }
  assert.ok(Array.isArray(namespace.COLOR_SPACES));
  assert.ok(Object.isFrozen(namespace.COLOR_SPACES));
  assert.ok(Array.isArray(namespace.TONE_MAPPINGS));
  assert.ok(Object.isFrozen(namespace.TONE_MAPPINGS));
});

test('the framing subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/framing');
  const names = [
    'resolveFramingTier',
    'framingSettings',
    'parseAspect',
    'cropRect',
    'safeArea',
    'frameCamera',
    'framingRow',
    'createFramingRig',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./framing`);
  }
  assert.ok(Array.isArray(namespace.FRAMING_ANCHORS));
  assert.ok(Object.isFrozen(namespace.FRAMING_ANCHORS));
});

test('the contract subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/contract');
  const names = [
    'resolveContractTier',
    'contractSettings',
    'auditCanvas',
    'auditFocus',
    'auditLiveRegions',
    'auditText',
    'auditFallback',
    'auditMotion',
    'contractAudit',
    'contractRow',
    'contractRows',
    'createContractProbe',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./contract`);
  }
  assert.ok(Array.isArray(namespace.CONTRACT_CHECKS));
  assert.ok(Object.isFrozen(namespace.CONTRACT_CHECKS));
});



test('the staged subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/staged');
  const names = [
    'resolveStagedTier',
    'stagedSettings',
    'planStagedTasks',
    'stagedReadiness',
    'stagedMilestones',
    'createStagedLoader',
    'createIdleQueue',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./staged`);
  }
  assert.ok(Array.isArray(namespace.STAGED_PHASES));
  assert.ok(Object.isFrozen(namespace.STAGED_PHASES));
});

test('the prefs subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/prefs');
  const names = [
    'resolvePrefsTier',
    'prefsSettings',
    'readPrefs',
    'prefsSignals',
    'createPrefsWatcher',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./prefs`);
  }
  assert.ok(Array.isArray(namespace.PREF_KEYS));
  assert.ok(Object.isFrozen(namespace.PREF_KEYS));
});

test('the seek subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/seek');
  const names = [
    'resolveSeekTier',
    'seekSettings',
    'chapterRanges',
    'seekProgress',
    'seekChapters',
    'seekAnchor',
    'seekStep',
    'createSeek',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./seek`);
  }
  assert.ok(Array.isArray(namespace.SEEK_SOURCES));
  assert.ok(Object.isFrozen(namespace.SEEK_SOURCES));
});

test('the seam subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/seam');
  const names = [
    'resolveSeamTier',
    'seamSettings',
    'seamBeats',
    'seamProgress',
    'seamHold',
    'seamFailure',
    'createSeam',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./seam`);
  }
  assert.ok(Array.isArray(namespace.SEAM_BEATS));
  assert.ok(Object.isFrozen(namespace.SEAM_BEATS));
  assert.equal(typeof namespace.SEAM_LOADING_COPY, 'string');
  assert.equal(typeof namespace.SEAM_FAIL_COPY, 'string');
});

test('the afterimage subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/afterimage');
  const names = [
    'resolveAfterimageTier',
    'afterimageSettings',
    'afterimagePose',
    'afterimageCore',
    'afterimageStrands',
    'afterimageEcho',
    'createAfterimage',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./afterimage`);
  }
  assert.ok(Array.isArray(namespace.AFTERIMAGE_CHAPTERS));
  assert.ok(Object.isFrozen(namespace.AFTERIMAGE_CHAPTERS));
});

test('the warp subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/warp');
  const names = [
    'resolveWarpTier',
    'warpSettings',
    'warpProgress',
    'warpTransition',
    'warpOffset',
    'createWarp',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./warp`);
  }
  assert.ok(Array.isArray(namespace.WARP_CHAPTERS));
  assert.ok(Object.isFrozen(namespace.WARP_CHAPTERS));
});

test('the viewname subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/viewname');
  const names = [
    'resolveViewnameTier',
    'viewnameSettings',
    'viewnameRegistry',
    'viewnamePairs',
    'viewnameApply',
    'createViewname',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./viewname`);
  }
  assert.ok(Array.isArray(namespace.VIEWNAME_SCOPES));
  assert.ok(Object.isFrozen(namespace.VIEWNAME_SCOPES));
});

test('the workerrender subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/workerrender');
  const names = [
    'resolveWorkerRenderTier',
    'workerrenderSettings',
    'workerrenderSize',
    'workerrenderPlan',
    'workerrenderMessage',
    'workerrenderMirror',
    'workerrenderFallback',
    'createWorkerRender',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./workerrender`);
  }
  assert.ok(Array.isArray(namespace.WORKERRENDER_MESSAGES));
  assert.ok(Object.isFrozen(namespace.WORKERRENDER_MESSAGES));
});

test('the passive subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/passive');
  const names = [
    'resolvePassiveTier',
    'passiveSettings',
    'passiveListener',
    'passiveAudit',
    'passivePointer',
    'passiveIntent',
    'createPassive',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./passive`);
  }
  assert.ok(Array.isArray(namespace.PASSIVE_EVENTS));
  assert.ok(Object.isFrozen(namespace.PASSIVE_EVENTS));
  assert.ok(Array.isArray(namespace.PASSIVE_VIOLATIONS));
  assert.ok(Object.isFrozen(namespace.PASSIVE_VIOLATIONS));
});

test('the packer subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/packer');
  const names = [
    'resolvePackerTier',
    'packerSettings',
    'packAtlas',
    'contentHash',
    'packerManifest',
    'packerAudit',
    'createPacker',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./packer`);
  }
});

test('the spring subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/spring');
  const names = [
    'resolveSpringTier',
    'springSettings',
    'stepSpring',
    'settleTime',
    'followDescriptor',
    'createSpring',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./spring`);
  }
});

test('the scrollpath subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/scrollpath');
  const names = [
    'resolveScrollpathTier',
    'scrollpathSettings',
    'scrollSegments',
    'scrollProgress',
    'wheelInertia',
    'createScrollpath',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./scrollpath`);
  }
});

test('the authoring subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/authoring');
  const names = [
    'resolveAuthoringTier',
    'authoringSettings',
    'panelDescriptor',
    'shaderHotSwap',
    'scrubOverSeek',
    'createAuthoring',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./authoring`);
  }
  const entry = await import('../src/index.js');
  for (const name of names) {
    assert.equal(Object.hasOwn(entry, name), false, `${name} stays off the default entry`);
  }
});

test('the degrade subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/degrade');
  const names = [
    'resolveDegradeTier',
    'degradeSettings',
    'caveatProbe',
    'dprLadder',
    'reserveDescriptor',
    'fallbackPlan',
    'createDegrade',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./degrade`);
  }
  const entry = await import('../src/index.js');
  for (const name of names) {
    assert.equal(Object.hasOwn(entry, name), false, `${name} stays off the default entry`);
  }
});

test('the pipeline subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/pipeline');
  const names = [
    'resolvePipelineTier',
    'pipelineSettings',
    'programKey',
    'materialDedupe',
    'drawQueue',
    'createPipeline',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./pipeline`);
  }
  const entry = await import('../src/index.js');
  for (const name of names) {
    assert.equal(Object.hasOwn(entry, name), false, `${name} stays off the default entry`);
  }
});

test('the targets subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/targets');
  const names = [
    'resolveTargetsTier',
    'targetsSettings',
    'targetDescriptor',
    'mipChain',
    'createTargetPool',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./targets`);
  }
  const entry = await import('../src/index.js');
  for (const name of names) {
    assert.equal(Object.hasOwn(entry, name), false, `${name} stays off the default entry`);
  }
});

test('the cymatics subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/cymatics');
  const names = [
    'resolveCymaticsTier',
    'cymaticsSettings',
    'chladniField',
    'nodalContours',
    'createCymaticsRig',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./cymatics`);
  }
  const entry = await import('../src/index.js');
  for (const name of names) {
    assert.equal(Object.hasOwn(entry, name), false, `${name} stays off the default entry`);
  }
});

test('the starfield subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/starfield');
  const names = [
    'resolveStarfieldTier',
    'starfieldSettings',
    'starDistribution',
    'parallaxLayers',
    'createStarfieldRig',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./starfield`);
  }
  const entry = await import('../src/index.js');
  for (const name of names) {
    assert.equal(Object.hasOwn(entry, name), false, `${name} stays off the default entry`);
  }
});

test('the lensing subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/lensing');
  const names = [
    'resolveLensingTier',
    'lensingSettings',
    'lensField',
    'ringGeometry',
    'createLensingRig',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./lensing`);
  }
  const entry = await import('../src/index.js');
  for (const name of names) {
    assert.equal(Object.hasOwn(entry, name), false, `${name} stays off the default entry`);
  }
});

test('the surf subpath exports the documented helpers', async () => {
  const namespace = await import('@seven-lynx/proscenium/surf');
  const names = [
    'resolveSurfTier',
    'surfSettings',
    'waveField',
    'foamCrest',
    'createSurfRig',
  ];
  for (const name of names) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported from ./surf`);
  }
  const entry = await import('../src/index.js');
  for (const name of names) {
    assert.equal(Object.hasOwn(entry, name), false, `${name} stays off the default entry`);
  }
});
