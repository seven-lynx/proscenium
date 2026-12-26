import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { backlog, recordedHighWater } from '../scripts/phase-backlog.mjs';

const plan = () => readFileSync(new URL('../docs/plan.md', import.meta.url), 'utf8');
const scope = () => readFileSync(new URL('../docs/full-toolkit-scope.md', import.meta.url), 'utf8');

function scopeSection(name) {
  const text = scope().replace(/\r\n|\r/g, '\n');
  const start = text.indexOf(`## ${name}`);
  assert.notEqual(start, -1, `docs/full-toolkit-scope.md keeps the ## ${name} section`);
  const rest = text.slice(start);
  const next = rest.indexOf('\n## ', 1);
  return next === -1 ? rest : rest.slice(0, next);
}

const cutRow = (phase) => new RegExp(`^\\| ${phase} \\| \`\\./[a-z0-9-]+\` \\| `, 'm');

test('the plan doc is in the repository', () => {
  const text = plan();
  assert.match(text, /^# \S/m, "the plan doc opens with a title");
  assert.ok(text.split(/\r?\n/).some((line) => /^### /.test(line)), "the plan doc names phases");
});

test('the plan doc stays on one page', () => {
  const lines = plan().replace(/\r\n|\r/g, '\n').split('\n').length;
  assert.ok(lines <= 120, `docs/plan.md is ${lines} lines; the one-page target is at most 120`);
});

test('the plan page caps line width', () => {
  const text = plan();
  const lines = text.replace(/\r\n|\r/g, '\n').split('\n');
  for (const [index, line] of lines.entries()) {
    assert.ok(
      line.length <= 400,
      `docs/plan.md line ${index + 1} is ${line.length} characters; the line cap is 400`,
    );
  }
  const bytes = Buffer.byteLength(text);
  assert.ok(bytes <= 24000, `docs/plan.md is ${bytes} bytes; the page cap is 24000`);
});

test('the roadmap doc lists the production toolkit phases 19-25 with delivery and proof', () => {
  const text = scope();
  for (let phase = 19; phase <= 25; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 19 asset pipeline upgrades.*proof `test\/assets\*\.test\.js`/);
  assert.match(text, /Phase 20 audio and AV sync.*proof `test\/audio\*\.test\.js`/);
  assert.match(text, /Phase 21 DOM-to-WebGL bridge.*proof `test\/bridge\*\.test\.js`/);
  assert.match(text, /Phase 22 devtools and performance.*proof `test\/devtools\*\.test\.js`/);
  assert.match(text, /Phase 23 lighting and reflections.*proof `test\/lighting\*\.test\.js`/);
  assert.match(text, /Phase 24 in-world text.*proof `test\/text\*\.test\.js`/);
  assert.match(text, /Phase 25 accessibility and posters.*proof `test\/a11y\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 26-30 with delivery and proof', () => {
  const text = scope();
  for (const phase of [26, 28, 29, 30]) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 26 procedural geometry.*proof `test\/geometry\*\.test\.js`/);
  assert.match(text, /Phase 28 capability probes.*proof `test\/caps\*\.test\.js`/);
  assert.match(text, /Phase 29 capture and posters.*proof `test\/capture\*\.test\.js`/);
  assert.match(text, /Phase 30 types and API reference.*proof `test\/types\*\.test\.js`/);
  assert.doesNotMatch(text, /^- Phase 27 /m, 'phase 27 left the numbered roadmap');
  assert.match(scopeSection('Cut phases'), cutRow(27), 'the cut list records phase 27');
});

test('the roadmap doc lists the next toolkit phases 31-35 with delivery and proof', () => {
  const text = scope();
  for (let phase = 31; phase <= 35; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 31 scene recipes and starters.*proof `test\/recipes\*\.test\.js`/);
  assert.match(text, /Phase 32 worker offload.*proof `test\/workers\*\.test\.js`/);
  assert.match(text, /Phase 33 seamless view transitions.*proof `test\/transitions\*\.test\.js`/);
  assert.match(text, /Phase 34 visual regression.*proof `test\/golden\*\.test\.js`/);
  assert.match(text, /Phase 35 publish and API stability.*proof `test\/publish\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 36-40 with delivery and proof', () => {
  const text = scope();
  for (const phase of [36, 37, 39, 40]) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 36 shader library.*proof `test\/shaders\*\.test\.js`/);
  assert.match(text, /Phase 37 LOD and batching.*proof `test\/lod\*\.test\.js`/);
  assert.match(text, /Phase 39 device matrix and soak.*proof `test\/soak\*\.test\.js`/);
  assert.match(text, /Phase 40 custom element embed.*proof `test\/element\*\.test\.js`/);
  assert.doesNotMatch(text, /^- Phase 38 /m, 'phase 38 left the numbered roadmap');
  assert.match(scopeSection('Cut phases'), cutRow(38), 'the cut list records phase 38');
});

test('the roadmap doc lists the next toolkit phases 41-45 with delivery and proof', () => {
  const text = scope();
  for (let phase = 41; phase <= 45; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 41 scene test kit.*proof `test\/testing\*\.test\.js`/);
  assert.match(text, /Phase 42 camera rig and paths.*proof `test\/camera\*\.test\.js`/);
  assert.match(text, /Phase 43 color and contrast.*proof `test\/color\*\.test\.js`/);
  assert.match(text, /Phase 44 shader precompile.*proof `test\/precompile\*\.test\.js`/);
  assert.match(text, /Phase 45 docs cookbook.*proof `test\/docs\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 46-50 with delivery and proof', () => {
  const text = scope();
  for (const phase of [46, 47, 48]) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 46 depth of field and focus.*proof `test\/focus\*\.test\.js`/);
  assert.match(text, /Phase 47 anti-aliasing and jitter.*proof `test\/sampling\*\.test\.js`/);
  assert.match(text, /Phase 48 motion blur and shutter.*proof `test\/motion\*\.test\.js`/);
  assert.doesNotMatch(text, /^- Phase 49 /m, 'phase 49 left the numbered roadmap');
  assert.doesNotMatch(text, /^- Phase 50 /m, 'phase 50 left the numbered roadmap');
  const cut = scopeSection('Cut phases');
  assert.match(cut, cutRow(49), 'the cut list records phase 49');
  assert.match(cut, cutRow(50), 'the cut list records phase 50');
});

test('the roadmap doc lists the next toolkit phases 51-55 with delivery and proof', () => {
  const text = scope();
  for (let phase = 51; phase <= 55; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 51 volumetric fog and light shafts.*proof `test\/volumetric\*\.test\.js`/);
  assert.match(text, /Phase 52 screen-space reflections and decals.*proof `test\/decal\*\.test\.js`/);
  assert.match(text, /Phase 53 water and fluid surfaces.*proof `test\/water\*\.test\.js`/);
  assert.match(text, /Phase 54 trails and ribbons.*proof `test\/trails\*\.test\.js`/);
  assert.match(text, /Phase 55 terrain and heightfields.*proof `test\/terrain\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 56-60 with delivery and proof', () => {
  const text = scope();
  for (let phase = 56; phase <= 60; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 56 skeletal animation and morph targets.*proof `test\/skeleton\*\.test\.js`/);
  assert.match(text, /Phase 57 sky and atmosphere with time of day.*proof `test\/sky\*\.test\.js`/);
  assert.match(text, /Phase 58 gaussian splats and point clouds.*proof `test\/splat\*\.test\.js`/);
  assert.match(text, /Phase 59 global illumination probes and lightmaps.*proof `test\/gi\*\.test\.js`/);
  assert.match(text, /Phase 60 cloth and soft-body surfaces.*proof `test\/cloth\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 61-65 with delivery and proof', () => {
  const text = scope();
  for (let phase = 61; phase <= 65; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 61 raymarching and SDF.*proof `test\/sdf\*\.test\.js`/);
  assert.match(text, /Phase 62 lens and film effects.*proof `test\/lens\*\.test\.js`/);
  assert.match(text, /Phase 63 foliage and wind.*proof `test\/foliage\*\.test\.js`/);
  assert.match(text, /Phase 64 skinned crowds.*proof `test\/crowd\*\.test\.js`/);
  assert.match(text, /Phase 65 inverse kinematics.*proof `test\/ik\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 66-70 with delivery and proof', () => {
  const text = scope();
  for (let phase = 66; phase <= 70; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 66 hair and fur shells.*proof `test\/fur\*\.test\.js`/);
  assert.match(text, /Phase 67 subsurface scattering and translucency.*proof `test\/sss\*\.test\.js`/);
  assert.match(text, /Phase 68 thin-film iridescence and glass.*proof `test\/iridescence\*\.test\.js`/);
  assert.match(text, /Phase 69 holograms and scanline fields.*proof `test\/holo\*\.test\.js`/);
  assert.match(text, /Phase 70 flow fields and advection.*proof `test\/flow\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 71-75 with delivery and proof', () => {
  const text = scope();
  for (let phase = 71; phase <= 75; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 71 occlusion and contact shadows.*proof `test\/ao\*\.test\.js`/);
  assert.match(text, /Phase 72 clustered lighting.*proof `test\/lights\*\.test\.js`/);
  assert.match(text, /Phase 73 order-independent transparency.*proof `test\/transparency\*\.test\.js`/);
  assert.match(text, /Phase 74 deterministic simulation replay.*proof `test\/replay\*\.test\.js`/);
  assert.match(text, /Phase 75 stereoscopic and XR views.*proof `test\/stereo\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 76-80 with delivery and proof', () => {
  const text = scope();
  for (const phase of [76, 77, 78, 79]) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 76 outlines and stylized edges.*proof `test\/outline\*\.test\.js`/);
  assert.match(text, /Phase 77 temporal accumulation and reprojection.*proof `test\/taa\*\.test\.js`/);
  assert.match(text, /Phase 78 rigid-body collision and constraints.*proof `test\/rigid\*\.test\.js`/);
  assert.match(text, /Phase 79 portals and recursive views.*proof `test\/portal\*\.test\.js`/);
  assert.doesNotMatch(text, /^- Phase 80 /m, 'phase 80 left the numbered roadmap');
  assert.match(scopeSection('Cut phases'), cutRow(80), 'the cut list records phase 80');
});

test('the roadmap doc lists the next toolkit phases 81-85 with delivery and proof', () => {
  const text = scope();
  for (let phase = 81; phase <= 85; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 81 cel and toon shading.*proof `test\/toon\*\.test\.js`/);
  assert.match(text, /Phase 82 depth prepass and overdraw.*proof `test\/prepass\*\.test\.js`/);
  assert.match(text, /Phase 83 cascaded shadows and bias.*proof `test\/shadow\*\.test\.js`/);
  assert.match(text, /Phase 84 impostors and billboards.*proof `test\/billboard\*\.test\.js`/);
  assert.match(text, /Phase 85 texture streaming and virtual tiles.*proof `test\/vtex\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 86-90 with delivery and proof', () => {
  const text = scope();
  for (let phase = 86; phase <= 90; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 86 weather and precipitation.*proof `test\/weather\*\.test\.js`/);
  assert.match(text, /Phase 87 caustics and underwater.*proof `test\/caustics\*\.test\.js`/);
  assert.match(text, /Phase 88 GPU occlusion culling and indirect draws.*proof `test\/culling\*\.test\.js`/);
  assert.match(text, /Phase 89 procedural textures and patterns.*proof `test\/textures\*\.test\.js`/);
  assert.match(text, /Phase 90 audio analysis and beat reactivity.*proof `test\/spectrum\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 91-95 with delivery and proof', () => {
  const text = scope();
  for (let phase = 91; phase <= 95; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 91 soft particles and depth fades.*proof `test\/softparticles\*\.test\.js`/);
  assert.match(text, /Phase 92 light cookies and gobo projection.*proof `test\/cookie\*\.test\.js`/);
  assert.match(text, /Phase 93 lens flares and screen-space ghosts.*proof `test\/flare\*\.test\.js`/);
  assert.match(text, /Phase 94 parallax occlusion mapping and self-shadow.*proof `test\/parallax\*\.test\.js`/);
  assert.match(text, /Phase 95 camera shake and trauma.*proof `test\/shake\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 96-100 with delivery and proof', () => {
  const text = scope();
  for (let phase = 96; phase <= 100; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 96 smoke and fluid simulation.*proof `test\/fluid\*\.test\.js`/);
  assert.match(text, /Phase 97 auto-exposure and luminance.*proof `test\/exposure\*\.test\.js`/);
  assert.match(text, /Phase 98 heat haze and refraction distortion.*proof `test\/distort\*\.test\.js`/);
  assert.match(text, /Phase 99 fracture and destruction shards.*proof `test\/fracture\*\.test\.js`/);
  assert.match(text, /Phase 100 animation clip blending and events.*proof `test\/blend\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 101-105 with delivery and proof', () => {
  const text = scope();
  for (let phase = 101; phase <= 105; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 101 fat lines and polyline rendering.*proof `test\/lines\*\.test\.js`/);
  assert.match(text, /Phase 102 mesh decimation and LOD simplification.*proof `test\/decimate\*\.test\.js`/);
  assert.match(text, /Phase 103 painterly and stylized post.*proof `test\/painterly\*\.test\.js`/);
  assert.match(text, /Phase 104 blue-noise dithering and debanding.*proof `test\/dither\*\.test\.js`/);
  assert.match(text, /Phase 105 spatial audio and panner fields.*proof `test\/spatialaudio\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 106-110 with delivery and proof', () => {
  const text = scope();
  for (let phase = 106; phase <= 110; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 106 LUT color grading and film emulation.*proof `test\/lut\*\.test\.js`/);
  assert.match(text, /Phase 107 feedback echo and trail post.*proof `test\/echo\*\.test\.js`/);
  assert.match(text, /Phase 108 procedural cloud deck and scattering.*proof `test\/clouds\*\.test\.js`/);
  assert.match(text, /Phase 109 depth-map displacement and parallax cards.*proof `test\/depth\*\.test\.js`/);
  assert.match(text, /Phase 110 vector path fill tessellation and stroke outlines.*proof `test\/vector\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 111-115 with delivery and proof', () => {
  const text = scope();
  for (let phase = 111; phase <= 115; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 111 adaptive resolution scaling.*proof `test\/resolution\*\.test\.js`/);
  assert.match(text, /Phase 112 video texture playback.*proof `test\/video\*\.test\.js`/);
  assert.match(text, /Phase 113 drag and gesture input.*proof `test\/gesture\*\.test\.js`/);
  assert.match(text, /Phase 114 reflection probes and capture.*proof `test\/probe\*\.test\.js`/);
  assert.match(text, /Phase 115 runtime budget ledger.*proof `test\/budget\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 116-120 with delivery and proof', () => {
  const text = scope();
  for (let phase = 116; phase <= 120; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 116 reaction-diffusion and cellular patterns.*proof `test\/reaction\*\.test\.js`/);
  assert.match(text, /Phase 117 panoramic and 360 viewing.*proof `test\/panorama\*\.test\.js`/);
  assert.match(text, /Phase 118 kinetic type and glyph stagger.*proof `test\/type\*\.test\.js`/);
  assert.match(text, /Phase 119 rope and cable simulation.*proof `test\/rope\*\.test\.js`/);
  assert.match(text, /Phase 120 GPU sort and draw ordering.*proof `test\/sort\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 121-125 with delivery and proof', () => {
  const text = scope();
  for (let phase = 121; phase <= 125; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 121 data-visualization layers.*proof `test\/dataviz\*\.test\.js`/);
  assert.match(text, /Phase 122 procedural architecture and city massing.*proof `test\/city\*\.test\.js`/);
  assert.match(text, /Phase 123 path extrusion and bevels.*proof `test\/extrude\*\.test\.js`/);
  assert.match(text, /Phase 124 grid and scatter layout.*proof `test\/layout\*\.test\.js`/);
  assert.match(text, /Phase 125 mesh boolean and CSG.*proof `test\/csg\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 126-130 with delivery and proof', () => {
  const text = scope();
  for (let phase = 126; phase <= 130; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 126 globe and map projections.*proof `test\/globe\*\.test\.js`/);
  assert.match(text, /Phase 127 mesh subdivision and smoothing.*proof `test\/subdiv\*\.test\.js`/);
  assert.match(text, /Phase 128 SVG path morphing and interpolation.*proof `test\/morphpath\*\.test\.js`/);
  assert.match(text, /Phase 129 gradient mesh backdrops.*proof `test\/gradient\*\.test\.js`/);
  assert.match(text, /Phase 130 texture transitions and wipes.*proof `test\/wipe\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 131-135 with delivery and proof', () => {
  const text = scope();
  for (let phase = 131; phase <= 135; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 131 raster and pixelation post.*proof `test\/pixelate\*\.test\.js`/);
  assert.match(text, /Phase 132 sparks and ember fields.*proof `test\/spark\*\.test\.js`/);
  assert.match(text, /Phase 133 clipping planes and cutaway sections.*proof `test\/clip\*\.test\.js`/);
  assert.match(text, /Phase 134 mesh welding and normal repair.*proof `test\/weld\*\.test\.js`/);
  assert.match(text, /Phase 135 clearcoat and anisotropic shading.*proof `test\/brdf\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 136-140 with delivery and proof', () => {
  const text = scope();
  for (let phase = 136; phase <= 140; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 136 voxel volumes and marching cubes.*proof `test\/voxel\*\.test\.js`/);
  assert.match(text, /Phase 137 Voronoi and Delaunay tessellation.*proof `test\/voronoi\*\.test\.js`/);
  assert.match(text, /Phase 138 boids flocking and swarms.*proof `test\/flock\*\.test\.js`/);
  assert.match(text, /Phase 139 procedural branching and growth.*proof `test\/branch\*\.test\.js`/);
  assert.match(text, /Phase 140 ASCII and character-cell post.*proof `test\/ascii\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 141-145 with delivery and proof', () => {
  const text = scope();
  for (let phase = 141; phase <= 145; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 141 procedural weathering masks.*proof `test\/weathering\*\.test\.js`/);
  assert.match(text, /Phase 142 hydraulic and thermal terrain erosion.*proof `test\/erosion\*\.test\.js`/);
  assert.match(text, /Phase 143 material layer stacks.*proof `test\/layers\*\.test\.js`/);
  assert.match(text, /Phase 144 fabric weave and micro-detail.*proof `test\/weave\*\.test\.js`/);
  assert.match(text, /Phase 145 multi-viewport and inset views.*proof `test\/views\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 146-150 with delivery and proof', () => {
  const text = scope();
  for (let phase = 146; phase <= 150; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 146 GPU picking and ID buffer.*proof `test\/pickbuffer\*\.test\.js`/);
  assert.match(text, /Phase 147 screen-door transparency and dithered cutouts.*proof `test\/screendoor\*\.test\.js`/);
  assert.match(text, /Phase 148 unsharp masking and local contrast.*proof `test\/sharpen\*\.test\.js`/);
  assert.match(text, /Phase 149 GPU timer queries and async readback.*proof `test\/gpuquery\*\.test\.js`/);
  assert.match(text, /Phase 150 scene inspector overlays.*proof `test\/inspect\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 151-155 with delivery and proof', () => {
  const text = scope();
  for (let phase = 151; phase <= 155; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 151 triplanar world-space material projection.*proof `test\/triplanar\*\.test\.js`/);
  assert.match(text, /Phase 152 screen-space global illumination.*proof `test\/ssgi\*\.test\.js`/);
  assert.match(text, /Phase 153 pixel-sort and glitch post.*proof `test\/glitch\*\.test\.js`/);
  assert.match(text, /Phase 154 flowmap-warped sprite advection.*proof `test\/flowmap\*\.test\.js`/);
  assert.match(text, /Phase 155 granular sand and dune simulation.*proof `test\/sand\*\.test\.js`/);
});

 test('the roadmap doc lists the next toolkit phases 156-160 with delivery and proof', () => {
  const text = scope();
  for (let phase = 156; phase <= 160; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 156 atmospheric scattering and aerial perspective.*proof `test\/atmosphere\*\.test\.js`/);
  assert.match(text, /Phase 157 procedural lightning and electric arcs.*proof `test\/lightning\*\.test\.js`/);
  assert.match(text, /Phase 158 topographic contour lines and isolines.*proof `test\/contour\*\.test\.js`/);
  assert.match(text, /Phase 159 volume slicing and cross-sections.*proof `test\/slice\*\.test\.js`/);
  assert.match(text, /Phase 160 reverb zones and convolution.*proof `test\/reverb\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 161-165 with delivery and proof', () => {
  const text = scope();
  for (let phase = 161; phase <= 165; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 161 progressive path tracing and denoising.*proof `test\/pathtrace\*\.test\.js`/);
  assert.match(text, /Phase 162 temporal upscaling and sharpening.*proof `test\/upscale\*\.test\.js`/);
  assert.match(text, /Phase 163 URL state and permalink presets.*proof `test\/permalink\*\.test\.js`/);
  assert.match(text, /Phase 164 pressure-sensitive brush strokes and wet blending.*proof `test\/brush\*\.test\.js`/);
  assert.match(text, /Phase 165 gamepad polling and input mapping.*proof `test\/gamepad\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 166-170 with delivery and proof', () => {
  const text = scope();
  for (let phase = 166; phase <= 170; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 166 motion capture retargeting.*proof `test\/retarget\*\.test\.js`/);
  assert.match(text, /Phase 167 procedural audio synthesis and sequencing.*proof `test\/synth\*\.test\.js`/);
  assert.match(text, /Phase 168 density heatmaps and contour overlays.*proof `test\/heatmap\*\.test\.js`/);
  assert.match(text, /Phase 169 SVG snapshot export.*proof `test\/snapshot\*\.test\.js`/);
  assert.match(text, /Phase 170 navigation grids and path finding.*proof `test\/nav\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 171-175 with delivery and proof', () => {
  const text = scope();
  for (let phase = 171; phase <= 175; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 171 procedural hatching and engraving shading.*proof `test\/hatch\*\.test\.js`/);
  assert.match(text, /Phase 172 stipple and pointillism shading.*proof `test\/stipple\*\.test\.js`/);
  assert.match(text, /Phase 173 ink wash and bleeding pigment.*proof `test\/ink\*\.test\.js`/);
  assert.match(text, /Phase 174 wave interference and ripple fields.*proof `test\/interference\*\.test\.js`/);
  assert.match(text, /Phase 175 anchored annotations and dimension callouts.*proof `test\/annotate\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 176-180 with delivery and proof', () => {
  const text = scope();
  for (let phase = 176; phase <= 180; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 176 image palette extraction and CSS token sync.*proof `test\/palette\*\.test\.js`/);
  assert.match(text, /Phase 177 mesh-to-particle morphing.*proof `test\/morph\*\.test\.js`/);
  assert.match(text, /Phase 178 responsive focal framing and safe areas.*proof `test\/framing\*\.test\.js`/);
  assert.match(text, /Phase 179 seamless marquee and treadmill motion.*proof `test\/marquee\*\.test\.js`/);
  assert.match(text, /Phase 180 loupe and magnifier inspection.*proof `test\/loupe\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 181-185 with delivery and proof', () => {
  const text = scope();
  for (let phase = 181; phase <= 185; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 181 risograph print and misregistration.*proof `test\/riso\*\.test\.js`/);
  assert.match(text, /Phase 182 frosted glass and backdrop blur.*proof `test\/frosted\*\.test\.js`/);
  assert.match(text, /Phase 183 comic speed lines and focus bursts.*proof `test\/speedlines\*\.test\.js`/);
  assert.match(text, /Phase 184 isometric tilemap and grid blocks.*proof `test\/tilemap\*\.test\.js`/);
  assert.match(text, /Phase 185 soap bubbles and thin-film drift.*proof `test\/bubbles\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 186-190 with delivery and proof', () => {
  const text = scope();
  for (let phase = 186; phase <= 190; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 186 kaleidoscope symmetry folding.*proof `test\/kaleido\*\.test\.js`/);
  assert.match(text, /Phase 187 Truchet tile pattern fields.*proof `test\/truchet\*\.test\.js`/);
  assert.match(text, /Phase 188 guilloche and spirograph rosettes.*proof `test\/guilloche\*\.test\.js`/);
  assert.match(text, /Phase 189 confetti burst and paper tumbling.*proof `test\/confetti\*\.test\.js`/);
  assert.match(text, /Phase 190 paper-cut shadowbox layers.*proof `test\/papercut\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 191-195 with delivery and proof', () => {
  const text = scope();
  for (const phase of [191, 192, 193, 195]) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 191 metaballs and liquid blobs.*proof `test\/metaballs\*\.test\.js`/);
  assert.match(text, /Phase 192 strange attractors and chaotic curls.*proof `test\/attractor\*\.test\.js`/);
  assert.match(text, /Phase 193 escape-time fractals and Julia sets.*proof `test\/fractal\*\.test\.js`/);
  assert.match(text, /Phase 195 rain droplets and condensation on glass.*proof `test\/droplets\*\.test\.js`/);
  assert.doesNotMatch(text, /^- Phase 194 /m, 'phase 194 left the numbered roadmap');
  assert.match(scopeSection('Cut phases'), cutRow(194), 'the cut list records phase 194');
});

test('the roadmap doc lists the next toolkit phases 196-200 with delivery and proof', () => {
  const text = scope();
  for (let phase = 196; phase <= 200; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 196 spotlight cursor and magnetic fields.*proof `test\/cursor\*\.test\.js`/);
  assert.match(text, /Phase 197 intro curtains and asset wait.*proof `test\/intro\*\.test\.js`/);
  assert.match(text, /Phase 198 aurora and drapery curtains.*proof `test\/aurora\*\.test\.js`/);
  assert.match(text, /Phase 199 crystal growth and faceted minerals.*proof `test\/crystal\*\.test\.js`/);
  assert.match(text, /Phase 200 blueprint and drafting overlays.*proof `test\/blueprint\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 201-205 with delivery and proof', () => {
  const text = scope();
  for (let phase = 201; phase <= 205; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 201 device tilt and gyro parallax.*proof `test\/tilt\*\.test\.js`/);
  assert.match(text, /Phase 202 fire and flame plumes.*proof `test\/fire\*\.test\.js`/);
  assert.match(text, /Phase 203 Chladni cymatics and resonance patterns.*proof `test\/cymatics\*\.test\.js`/);
  assert.match(text, /Phase 204 starfield and nebula depth.*proof `test\/starfield\*\.test\.js`/);
  assert.match(text, /Phase 205 gravitational lensing and accretion glow.*proof `test\/lensing\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 206-210 with delivery and proof', () => {
  const text = scope();
  for (let phase = 206; phase <= 210; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 206 phosphorescent surf and shoreline foam.*proof `test\/surf\*\.test\.js`/);
  assert.match(text, /Phase 207 bioluminescent plankton and deep-sea glow.*proof `test\/biolum\*\.test\.js`/);
  assert.match(text, /Phase 208 dandelion seeds and pollen drift.*proof `test\/pollen\*\.test\.js`/);
  assert.match(text, /Phase 209 volcanic ash and smoke column.*proof `test\/ash\*\.test\.js`/);
  assert.match(text, /Phase 210 floating paper lanterns and light fields.*proof `test\/lantern\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 211-215 with delivery and proof', () => {
  const text = scope();
  for (let phase = 211; phase <= 215; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 211 jellyfish bell pulses and tentacle drift.*proof `test\/jelly\*\.test\.js`/);
  assert.match(text, /Phase 212 prism dispersion and spectral caustics.*proof `test\/prism\*\.test\.js`/);
  assert.match(text, /Phase 213 moth swarm and lamp orbit.*proof `test\/moth\*\.test\.js`/);
  assert.match(text, /Phase 214 wheat field wind waves.*proof `test\/wheat\*\.test\.js`/);
  assert.match(text, /Phase 215 fireflies and night meadow.*proof `test\/firefly\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 216-220 with delivery and proof', () => {
  const text = scope();
  for (let phase = 216; phase <= 220; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 216 ferrofluid magnetic spikes and crown sheen.*proof `test\/ferrofluid\*\.test\.js`/);
  assert.match(text, /Phase 217 molten lava flow and cooling basalt crust.*proof `test\/lava\*\.test\.js`/);
  assert.match(text, /Phase 218 firework shell bursts and trails.*proof `test\/fireworks\*\.test\.js`/);
  assert.match(text, /Phase 219 slime-mold transport networks.*proof `test\/physarum\*\.test\.js`/);
  assert.match(text, /Phase 220 laser fan and galvanometer beams.*proof `test\/lasers\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 221-225 with delivery and proof', () => {
  const text = scope();
  for (let phase = 221; phase <= 225; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 221 thermal imaging and infrared hotspots.*proof `test\/thermal\*\.test\.js`/);
  assert.match(text, /Phase 222 vortex and whirlpool spiral filaments.*proof `test\/vortex\*\.test\.js`/);
  assert.match(text, /Phase 223 meteor shower and comet streaks.*proof `test\/meteor\*\.test\.js`/);
  assert.match(text, /Phase 224 marbled ink and suminagashi bands.*proof `test\/marbling\*\.test\.js`/);
  assert.match(text, /Phase 225 neon tube glow and hum flicker.*proof `test\/neon\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 226-230 with delivery and proof', () => {
  const text = scope();
  for (let phase = 226; phase <= 230; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 226 origami paper folds and crease patterns.*proof `test\/origami\*\.test\.js`/);
  assert.match(text, /Phase 227 kintsugi gilded repair seams and lacquer sheen.*proof `test\/kintsugi\*\.test\.js`/);
  assert.match(text, /Phase 228 storm funnel and dust-devil vortex.*proof `test\/tornado\*\.test\.js`/);
  assert.match(text, /Phase 229 blossom unfurl and petal scatter.*proof `test\/blossom\*\.test\.js`/);
  assert.match(text, /Phase 230 tide pool ripples and layered shallows.*proof `test\/tide\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 231-235 with delivery and proof', () => {
  const text = scope();
  for (let phase = 231; phase <= 235; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 231 moss and lichen cushions.*proof `test\/moss\*\.test\.js`/);
  assert.match(text, /Phase 232 frost ferns and window ice.*proof `test\/frost\*\.test\.js`/);
  assert.match(text, /Phase 233 silk ribbon dance and aerial trails.*proof `test\/ribbon\*\.test\.js`/);
  assert.match(text, /Phase 234 coral reef growth and polyp fields.*proof `test\/coral\*\.test\.js`/);
  assert.match(text, /Phase 235 eclipse corona and diamond-ring flare.*proof `test\/eclipse\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 236-240 with delivery and proof', () => {
  const text = scope();
  for (let phase = 236; phase <= 240; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 236 soap foam and bubble rafts.*proof `test\/foam\*\.test\.js`/);
  assert.match(text, /Phase 237 spider web strands and dew beads.*proof `test\/gossamer\*\.test\.js`/);
  assert.match(text, /Phase 238 wood grain growth rings and knots.*proof `test\/wood\*\.test\.js`/);
  assert.match(text, /Phase 239 plasma globe filaments.*proof `test\/plasma\*\.test\.js`/);
  assert.match(text, /Phase 240 clockwork escapement and gear train.*proof `test\/clockwork\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 241-245 with delivery and proof', () => {
  const text = scope();
  for (let phase = 241; phase <= 245; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 241 sequin shimmer and paillette fields.*proof `test\/sequin\*\.test\.js`/);
  assert.match(text, /Phase 242 mycelium networks and hyphal threads.*proof `test\/mycelium\*\.test\.js`/);
  assert.match(text, /Phase 243 crackle glaze and craquelure cells.*proof `test\/crackle\*\.test\.js`/);
  assert.match(text, /Phase 244 feather plumage and barb ridges.*proof `test\/plumage\*\.test\.js`/);
  assert.match(text, /Phase 245 stained glass and leaded came.*proof `test\/leadlight\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 246-250 with delivery and proof', () => {
  const text = scope();
  for (let phase = 246; phase <= 250; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 246 sand ripples and dune carving.*proof `test\/dunes\*\.test\.js`/);
  assert.match(text, /Phase 247 opal and mother-of-pearl nacre.*proof `test\/nacre\*\.test\.js`/);
  assert.match(text, /Phase 248 watercolour blooms and wet-on-wet wicking.*proof `test\/watercolor\*\.test\.js`/);
  assert.match(text, /Phase 249 incense smoke wisps and curl drapery.*proof `test\/incense\*\.test\.js`/);
  assert.match(text, /Phase 250 fountain jets and splash crowns.*proof `test\/fountain\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 251-255 with delivery and proof', () => {
  const text = scope();
  for (let phase = 251; phase <= 255; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 251 honeycomb wax cells and honey flow.*proof `test\/honeycomb\*\.test\.js`/);
  assert.match(text, /Phase 252 lenticular ridge-lens flips.*proof `test\/lenticular\*\.test\.js`/);
  assert.match(text, /Phase 253 terrazzo aggregate and polished slabs.*proof `test\/terrazzo\*\.test\.js`/);
  assert.match(text, /Phase 254 smoke rings and toroidal vortices.*proof `test\/smokering\*\.test\.js`/);
  assert.match(text, /Phase 255 paper windmills and pinwheel gusts.*proof `test\/pinwheel\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 256-259 with delivery and proof', () => {
  const text = scope();
  for (let phase = 256; phase <= 259; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 256 candle flame and wax pool.*proof `test\/candle\*\.test\.js`/);
  assert.match(text, /Phase 257 salt crystal growth and brine evaporation.*proof `test\/saltcrystal\*\.test\.js`/);
  assert.match(text, /Phase 258 sunflower phyllotaxis and seed spiral.*proof `test\/phyllotaxis\*\.test\.js`/);
  assert.match(text, /Phase 259 glacier crevasse and blue ice.*proof `test\/glacier\*\.test\.js`/);
});

test('the plan runs at most 20 phases ahead of the built modules', () => {
  const page = plan();
  assert.match(page, /at most 20 unbuilt phases ahead of the built modules/, 'the plan states the 20-phase cap');
  assert.match(page, /Ahead is a count, not a subtraction/, 'the plan counts unbuilt phases instead of subtracting numbers');
  assert.match(page, /Site phases are capped by the three-site finish rule instead/, 'the plan separates the site order from the cap');
  assert.match(page, /extend-plan step/, 'the plan stops extend-plan steps at the cap');
  const recorded = recordedHighWater(page);
  assert.notEqual(recorded, null, 'the plan records the 2026-12-26 count');
  const { counts } = backlog();
  assert.ok(counts.named >= 300, `the scope doc names phases (${counts.named})`);
  assert.ok(counts.built >= 50, `at least fifty phase modules are built (${counts.built})`);
  assert.equal(counts.capSet, 0, 'the numbered roadmap carries no unbuilt non-site phase after ruling A');
  assert.ok(counts.deferred > 0, 'the deferred appendix carries the unbuilt non-site rows');
  assert.equal(counts.cut, 6, 'the cut list records the six rows of ruling B');
  assert.equal(
    counts.unbuilt,
    counts.siteUnbuilt + counts.deferred,
    'the unbuilt count is the site rows plus the deferred rows',
  );
  assert.ok(
    counts.capSet <= recorded,
    `the cap set is ${counts.capSet} unbuilt phases since the 2026-12-26 count of ${recorded}; a rise takes an owner ruling`,
  );
});

test('the unbuilt non-site phases sit in the unnumbered deferred appendix', () => {
  const appendix = scopeSection('Deferred phases');
  assert.doesNotMatch(appendix, /^### /m, 'the appendix carries no numbered phase section');
  assert.match(appendix, /^- Phase \d+ /m, 'the appendix keeps the phase rows, numbers and proof globs');
  assert.equal(backlog().capRows.length, 0, 'the numbered roadmap has no unbuilt non-site phase');
});

test('the cut list keeps the six rows ruling B removed', () => {
  const cut = scopeSection('Cut phases');
  for (const phase of [27, 38, 49, 50, 80, 194]) {
    assert.match(cut, cutRow(phase), `the cut list records phase ${phase} with its subpath`);
  }
  assert.equal(backlog().counts.cut, 6, 'the cut table holds six rows');
});

function siteGradeSection() {
  const text = plan().replace(/\r\n|\r/g, '\n');
  const start = text.indexOf('## Site-grade build order');
  assert.notEqual(start, -1, 'docs/plan.md keeps the ## Site-grade build order section');
  const rest = text.slice(start);
  const next = rest.indexOf('\n## ', 1);
  return next === -1 ? rest : rest.slice(0, next);
}

test('the plan builds site-grade phases before effect phases', () => {
  const section = siteGradeSection();
  assert.match(section, /owner 2026-12-24/i, 'the section records the owner decision date');
  assert.match(section, /extend-plan steps and new effect phases are paused/, 'the section pauses new phases');
  assert.match(section, /lowest-numbered module-map walk is retired/, 'the section retires the module-map walk');
  assert.match(section, /\[docs\/site-build-order\.md\]\(site-build-order\.md\)/, 'the section points at the site order');
  const rows = [...readFileSync(new URL('../docs/site-build-order.md', import.meta.url), 'utf8')
    .matchAll(/^\| (\d+) \| (\d+) \| `([A-Za-z0-9]+)` [^|]*\| (\d+|MISSING) \| (both|full-canvas|hybrid) \|/gm)]
    .map(([, , , capability, phase]) => ({ capability, phase }));
  assert.equal(rows.length, 43, 'docs/site-build-order.md lists the 43 ranked gaps');
  const listed = [...section.matchAll(/^- Phase (\d+|pending) ([A-Za-z0-9]+): /gm)]
    .map(([, phase, capability]) => ({ phase: phase === 'pending' ? 'MISSING' : phase, capability }));
  assert.equal(listed.length, 15, 'the section lists the next fifteen phases and no more');
  listed.forEach((entry, index) => {
    assert.equal(entry.capability, rows[index].capability, `plan line ${index + 1} is row ${index + 1} of the site order`);
    assert.equal(entry.phase, rows[index].phase, `plan line ${index + 1} carries the phase of row ${index + 1}`);
  });
});

test('the plan doc keeps its required sections', () => {
  const headings = plan().replace(/\r\n|\r/g, '\n').split('\n');
  for (const name of ['Non-goals', 'Data', 'Interfaces', 'Risks', 'Done', 'Verification', 'First slice']) {
    assert.ok(
      headings.some((line) => line === `## ${name}`),
      `docs/plan.md keeps the ## ${name} section`,
    );
  }
});

test('the roadmap doc lists the next toolkit phase 260 with delivery and proof', () => {
  const text = scope();
  assert.match(text, /^- Phase 260 dust motes and sunbeam drift.*proof `test\/motes\*\.test\.js`/m, 'the plan names phase 260');
});

test('the roadmap doc lists the next toolkit phases 261-262 with delivery and proof', () => {
  const text = scope();
  for (let phase = 261; phase <= 262; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 261 celtic knotwork and interlace braids.*proof `test\/knot\*\.test\.js`/);
  assert.match(text, /Phase 262 shibori tie-dye and bound-resist folds.*proof `test\/shibori\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 263-267 with delivery and proof', () => {
  const text = scope();
  for (let phase = 263; phase <= 267; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 263 viewport-aware DOM sync.*proof `test\/viewport\*\.test\.js`/);
  assert.match(text, /Phase 264 decorative text mirror handoff.*proof `test\/mirror\*\.test\.js`/);
  assert.match(text, /Phase 265 transition overlay and focus handoff.*proof `test\/overlay\*\.test\.js`/);
  assert.match(text, /Phase 266 input capture and deterministic replay.*proof `test\/record\*\.test\.js`/);
  assert.match(text, /Phase 267 live motion and memory governor.*proof `test\/governor\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 268-272 with delivery and proof', () => {
  const text = scope();
  for (let phase = 268; phase <= 272; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 268 critically damped interaction springs.*proof `test\/spring\*\.test\.js`/);
  assert.match(text, /Phase 269 scroll-to-camera path and wheel inertia.*proof `test\/scrollpath\*\.test\.js`/);
  assert.match(text, /Phase 270 authoring overlay and shader hot-reload.*proof `test\/authoring\*\.test\.js`/);
  assert.match(text, /Phase 271 software-GL downgrade and canvas reserve.*proof `test\/degrade\*\.test\.js`/);
  assert.match(text, /Phase 272 multi-mip bloom and anamorphic streak.*proof `test\/streak\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 273-277 with delivery and proof', () => {
  const text = scope();
  for (let phase = 273; phase <= 277; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 273 DOM-first accessibility contract probes.*proof `test\/contract\*\.test\.js`/);
  assert.match(text, /Phase 274 gesture-gated procedural ambience.*proof `test\/ambience\*\.test\.js`/);
  assert.match(text, /Phase 275 shader program cache and batch queue.*proof `test\/pipeline\*\.test\.js`/);
  assert.match(text, /Phase 276 transient render-target pool and mip chain budget.*proof `test\/targets\*\.test\.js`/);
  assert.match(text, /Phase 277 per-route performance probe and budget gate.*proof `test\/perf\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 278-282 with delivery and proof', () => {
  const text = scope();
  for (let phase = 278; phase <= 282; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 278 hero-first staged loading and idle stream.*proof `test\/staged\*\.test\.js`/);
  assert.match(text, /Phase 279 camera-journey scene data contract.*proof `test\/journey\*\.test\.js`/);
  assert.match(text, /Phase 280 always-on ambient life.*proof `test\/ambient\*\.test\.js`/);
  assert.match(text, /Phase 281 texture-held particle state.*proof `test\/gpustate\*\.test\.js`/);
  assert.match(text, /Phase 282 refresh-rate normalized pacing.*proof `test\/pacing\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 283-287 with delivery and proof', () => {
  const text = scope();
  for (let phase = 283; phase <= 287; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 283 user-preference and device-environment matrix.*proof `test\/prefs\*\.test\.js`/);
  assert.match(text, /Phase 284 bidi and ligature-aware text mirror layout.*proof `test\/bidi\*\.test\.js`/);
  assert.match(text, /Phase 285 gesture-gated canvas clip recording.*proof `test\/recorder\*\.test\.js`/);
  assert.match(text, /Phase 286 media and sensor consent gate.*proof `test\/consent\*\.test\.js`/);
  assert.match(text, /Phase 287 deterministic share-card composition.*proof `test\/sharecard\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 288-292 with delivery and proof', () => {
  const text = scope();
  for (let phase = 288; phase <= 292; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 288 continuous seek contract.*proof `test\/seek\*\.test\.js`/);
  assert.match(text, /Phase 289 cursor magnetic pull and spring follow.*proof `test\/magnetic\*\.test\.js`/);
  assert.match(text, /Phase 290 hero shader warm-up and time-to-first-frame.*proof `test\/warmup\*\.test\.js`/);
  assert.match(text, /Phase 291 canvas box reserve and Core Web Vitals.*proof `test\/vitals\*\.test\.js`/);
  assert.match(text, /Phase 292 link pane spiral orbit.*proof `test\/panes\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 293-297 with delivery and proof', () => {
  const text = scope();
  for (let phase = 293; phase <= 297; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 293 route seam hold and DOM-only recovery.*proof `test\/seam\*\.test\.js`/);
  assert.match(text, /Phase 294 per-chapter idle vignettes.*proof `test\/vignette\*\.test\.js`/);
  assert.match(text, /Phase 295 motion-token choreography beats.*proof `test\/choreo\*\.test\.js`/);
  assert.match(text, /Phase 296 intentional chapter navigation and focus sync.*proof `test\/chapters\*\.test\.js`/);
  assert.match(text, /Phase 297 procedural-first payload ceiling gate.*proof `test\/payload\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 298-302 with delivery and proof', () => {
  const text = scope();
  for (let phase = 298; phase <= 302; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 298 afterimage core morph and strand condensation.*proof `test\/afterimage\*\.test\.js`/);
  assert.match(text, /Phase 299 chapter golden-frame matrix.*proof `test\/framemap\*\.test\.js`/);
  assert.match(text, /Phase 300 route-by-route verification assertions.*proof `test\/routecheck\*\.test\.js`/);
  assert.match(text, /Phase 301 low-tier performance sample and long-session soak.*proof `test\/lowperf\*\.test\.js`/);
  assert.match(text, /Phase 302 cursor ring press and trail contract.*proof `test\/ring\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 303-307 with delivery and proof', () => {
  const text = scope();
  for (let phase = 303; phase <= 307; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 303 scroll-velocity transition warp.*proof `test\/warp\*\.test\.js`/);
  assert.match(text, /Phase 304 self-hosted font subset manifest.*proof `test\/fonts\*\.test\.js`/);
  assert.match(text, /Phase 305 DOM chapter progress rail.*proof `test\/rail\*\.test\.js`/);
  assert.match(text, /Phase 306 native details disclosure mirror sync.*proof `test\/disclosure\*\.test\.js`/);
  assert.match(text, /Phase 307 no-WebGL2 static CSS backdrop.*proof `test\/backdrop\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 308-312 with delivery and proof', () => {
  const text = scope();
  for (let phase = 308; phase <= 312; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 308 DOM view-transition name registry.*proof `test\/viewname\*\.test\.js`/);
  assert.match(text, /Phase 309 WebGL context restore and renderer rebuild.*proof `test\/restore\*\.test\.js`/);
  assert.match(text, /Phase 310 looping ambient creature splines.*proof `test\/spline\*\.test\.js`/);
  assert.match(text, /Phase 311 sticky scroll-track chapter geometry.*proof `test\/track\*\.test\.js`/);
  assert.match(text, /Phase 312 CSS containment and content-visibility guards.*proof `test\/contain\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 313-317 with delivery and proof', () => {
  const text = scope();
  for (let phase = 313; phase <= 317; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 313 offscreen canvas worker render handoff.*proof `test\/workerrender\*\.test\.js`/);
  assert.match(text, /Phase 314 route-intent prefetch and request priority.*proof `test\/prefetch\*\.test\.js`/);
  assert.match(text, /Phase 315 contrast and forced-colors canvas adaptation.*proof `test\/contrast\*\.test\.js`/);
  assert.match(text, /Phase 316 long-task and shader-compile hitch telemetry.*proof `test\/hitch\*\.test\.js`/);
  assert.match(text, /Phase 317 scene setup error boundary and readable DOM retry.*proof `test\/boundary\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 318-322 with delivery and proof', () => {
  const text = scope();
  for (let phase = 318; phase <= 322; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 318 passive-only input contract and coarse-pointer audit.*proof `test\/passive\*\.test\.js`/);
  assert.match(text, /Phase 319 context-limit tier gates and renderer-hint policy.*proof `test\/limits\*\.test\.js`/);
  assert.match(text, /Phase 320 hero-subset readiness registry.*proof `test\/readiness\*\.test\.js`/);
  assert.match(text, /Phase 321 codec deferral and loader-boundary manifest.*proof `test\/codecs\*\.test\.js`/);
  assert.match(text, /Phase 322 fixed-screen and native-scroll chapter mode contract.*proof `test\/screenmode\*\.test\.js`/);
});

test('the roadmap doc lists the next toolkit phases 323-327 with delivery and proof', () => {
  const text = scope();
  for (let phase = 323; phase <= 327; phase += 1) {
    assert.match(text, new RegExp(`Phase ${phase} `), `the plan names phase ${phase}`);
  }
  assert.match(text, /Phase 323 build-time texture atlas packing and content-hash manifest.*proof `test\/packer\*\.test\.js`/);
  assert.match(text, /Phase 324 idle GPU resource trim and wake rehydration.*proof `test\/trim\*\.test\.js`/);
  assert.match(text, /Phase 325 cheapest-lever-first tier degradation ladder.*proof `test\/ladder\*\.test\.js`/);
  assert.match(text, /Phase 326 deterministic ambient cast schedule.*proof `test\/cast\*\.test\.js`/);
  assert.match(text, /Phase 327 cross-document view-transition manifest.*proof `test\/crossdoc\*\.test\.js`/);
});
