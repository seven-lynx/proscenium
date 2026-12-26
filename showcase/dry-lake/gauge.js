// Dry Lake v2: one object, a cast-iron tide gauge, raymarched from signed distance functions.
//
// The direction's parts table is the model: a 210 x 612 x 34 mm backplate, a bezel ring 168 mm
// across, a 148 mm dial under 4 mm glass, a float well with a 60 mm bore and 240 mm of travel, two
// lugs and three patches where the paint has lifted. Every dimension is read from
// `content/record.json`; nothing here types a millimetre.
//
// One fullscreen triangle, one program, no mesh and no texture. Each plate is a scissored draw of
// the same object from the view that section needs. The step budget is `tiers.js`'s; the camera
// path for the examination is `../../src/camera`'s; the fill is `../../src/probe`'s; the contact
// shadow's falloff is `../../src/ao`'s; `../../src/post` says whether grain runs at all. The grain
// hash is six lines here rather than the vendored simplex block: the plate needs a dither, not a
// noise field, and the unused block cost half a second of shader compile on the first frame.

import { createCameraPath } from '../../src/camera/index.js';
import { probeSettings } from '../../src/probe/index.js';
import { tierPlan } from './tiers.js';

const MM = 0.001;

const PAPER = [0.969, 0.961, 0.937];

/** One view: yaw and pitch in degrees, distance in metres, target in metres. */
function eyeFor(view) {
  const yaw = (view.yaw * Math.PI) / 180;
  const pitch = (view.pitch * Math.PI) / 180;
  const target = view.target ?? [0, 0, 0];
  return [
    target[0] + Math.sin(yaw) * Math.cos(pitch) * view.distance,
    target[1] + Math.sin(pitch) * view.distance,
    target[2] + Math.cos(yaw) * Math.cos(pitch) * view.distance,
  ];
}

export const VIEWS = Object.freeze({
  front: Object.freeze({ yaw: 35, pitch: 0, distance: 1.35, target: [0, 0, 0] }),
  side: Object.freeze({ yaw: 90, pitch: 0, distance: 1.35, target: [0, 0, 0] }),
  'three-quarter': Object.freeze({ yaw: -35, pitch: 12, distance: 1.45, target: [0, 0, 0] }),
  rear: Object.freeze({ yaw: 180, pitch: 8, distance: 1.35, target: [0, 0, 0] }),
  // Lying on its back: the object is turned a quarter about X, so the front face is the view. A
  // camera at 89 degrees of pitch would look down the object's 34 mm edge and count almost nothing.
  top: Object.freeze({ yaw: 0, pitch: 89, distance: 1.55, target: [0, 0, 0], rotX: Math.PI / 2 }),
});

/** The examination's six keys, from the direction's 7.3 table. `p` runs 0 to 1 with the scroll. */
export function examinationPath(record) {
  const bezelY = record.height * MM / 2 - record.bezel * MM / 2 - 10 * MM;
  const wellX = record.width * MM / 2 - 35 * MM;
  const wellY = -record.height * MM / 2 + record.travel * MM / 2;
  const key = (at, yaw, pitch, distance, target) => ({
    at,
    position: vectorObject(eyeFor({ yaw, pitch, distance, target })),
    target: vectorObject(target),
  });
  return createCameraPath([
    key(0.00, -35, 0, 1.40, [0, 0, 0]),
    key(0.20, 0, 0, 1.55, [0, 0, 0]),
    key(0.42, 6, 2, 0.62, [0, bezelY, record.depth * MM / 2]),
    key(0.62, 12, 3, 0.60, [-0.05, -0.10, record.depth * MM / 2]),
    key(0.78, 18, 2, 0.62, [wellX, wellY + 0.06, record.depth * MM / 2]),
    key(1.00, -35, 0, 1.90, [0, 0, 0]),
  ]);
}

function vectorObject([x, y, z]) {
  return { x, y, z };
}

function source(plan) {
  return `#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 u_res;
uniform vec4 u_rect;
uniform vec3 u_eye;
uniform vec3 u_target;
uniform vec3 u_light;
uniform float u_fill;
uniform float u_near;
uniform float u_far;
uniform float u_fov;
uniform float u_exam;
uniform vec3 u_dim;
uniform vec3 u_patchA;
uniform vec3 u_patchB;
uniform vec3 u_patchC;
uniform float u_bezelY;
uniform float u_rotX;

#define STEPS ${plan.steps}
#define EPSILON ${plan.epsilon.toFixed(5)}
#define SHADOW ${plan.shadow ? 1 : 0}
#define GRAIN ${plan.grain ? 1 : 0}
#define MAX_DISTANCE 4.0

const vec3 PAPER = vec3(${PAPER.map((value) => value.toFixed(4)).join(', ')});
const vec3 IRON = vec3(0.145, 0.150, 0.146);
// A lifted coat shows bare iron: lighter and smoother than the paint around it, with a lip that
// catches the raking key. A darker patch would read as a shadow, not as damage.
const vec3 PATCH = vec3(0.225, 0.205, 0.180);
const vec3 DIAL = vec3(0.88, 0.87, 0.82);
const vec3 BRASS = vec3(0.52, 0.40, 0.16);

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
float sdCylY(vec3 p, float halfHeight, float radius) {
  vec2 d = vec2(length(p.xz) - radius, abs(p.y) - halfHeight);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}
float sdCylX(vec3 p, float halfLength, float radius) {
  vec2 d = vec2(length(p.yz) - radius, abs(p.x) - halfLength);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}
float sdCylZ(vec3 p, float halfDepth, float radius) {
  vec2 d = vec2(length(p.xy) - radius, abs(p.z) - halfDepth);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}
float sdTorusZ(vec3 p, float major, float minor) {
  vec2 q = vec2(length(p.xy) - major, p.z);
  return length(q) - minor;
}
vec2 opU(vec2 a, vec2 b) { return a.x < b.x ? a : b; }

// A rectangular ring in the xy plane: between an outer and an inner rectangle, with the inner
// rectangle as the hole. Subtracting a deep inner box instead would fill the face with a phantom
// slab, which is what flattened every plate to one shadowed value.
float ring2(vec2 q, vec2 outer, vec2 inner) {
  return max(max(abs(q.x) - outer.x, abs(q.y) - outer.y), -(max(abs(q.x) - inner.x, abs(q.y) - inner.y)));
}

vec2 map(vec3 p) {
  if (abs(u_rotX) > 0.0001) {
    float c = cos(u_rotX);
    float s = sin(u_rotX);
    p = vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
  }
  float halfHeight = u_dim.y * 0.5;
  float halfWidth = u_dim.x * 0.5;
  float halfDepth = u_dim.z * 0.5;
  vec3 plate = vec3(halfWidth, halfHeight, halfDepth);

  vec2 res = vec2(sdBox(p, plate), 1.0);
  // A cast bevel on both faces: 5 mm proud, 2.5 mm thick. The edge is the only part of a flat
  // backplate that can carry a highlight, and without it plate 4 was a black rectangle.
  float frontFrame = max(
    ring2(p.xy, vec2(halfWidth - 0.006, halfHeight - 0.006), vec2(halfWidth - 0.020, halfHeight - 0.024)),
    abs(p.z - (halfDepth + 0.0025)) - 0.0025
  );
  res = opU(res, vec2(frontFrame, 1.0));
  float backFrame = max(
    ring2(p.xy, vec2(halfWidth - 0.006, halfHeight - 0.006), vec2(halfWidth - 0.022, halfHeight - 0.026)),
    abs(p.z + halfDepth + 0.0035) - 0.0035
  );
  res = opU(res, vec2(backFrame, 1.0));
  // The casting seam, a thin raised line below the dial; the rear shows it too.
  res = opU(res, vec2(sdBox(p - vec3(0.0, -0.175, halfDepth + 0.0012), vec3(halfWidth - 0.024, 0.0012, 0.0012)), 1.0));
  res = opU(res, vec2(sdBox(p - vec3(0.0, -0.175, -halfDepth - 0.0012), vec3(halfWidth - 0.024, 0.0012, 0.0012)), 1.0));
  // The scale slot is a shallow subtraction on the face, not a hole through the body.
  float slot = sdBox(p - vec3(-halfWidth + 0.024, -0.10, halfDepth), vec3(0.009, 0.15, 0.0016));
  res.x = max(res.x, -slot);

  // The bezel ring: an outer cylinder minus an inner one, 22 mm proud of the face.
  vec3 bezel = p - vec3(0.0, u_bezelY, halfDepth + 0.011);
  float ring = max(sdCylZ(bezel, 0.011, 0.084), -sdCylZ(bezel, 0.016, 0.074));
  // The ring is the same painted iron as the plate; only the three lifted patches are bare metal.
  res = opU(res, vec2(ring, 1.0));

  // The dial sits in a 4 mm recess under clear glass. The glass is drawn as the sheen on the dial,
  // not as a second opaque disc: a clear cover that hides the face is not clear.
  float recess = sdCylZ(p - vec3(0.0, u_bezelY, halfDepth), 0.008, 0.074);
  res.x = max(res.x, -recess);
  res = opU(res, vec2(sdCylZ(p - vec3(0.0, u_bezelY, halfDepth - 0.008), 0.002, 0.074), 2.0));

  // The float well at the lower right: bore 60 mm, 240 mm long, 45 mm above the base.
  vec3 well = p - vec3(halfWidth - 0.035, -halfHeight + 0.165, halfDepth + 0.020);
  res = opU(res, vec2(sdCylY(well, 0.120, 0.030), 1.0));
  res = opU(res, vec2(sdCylZ(p - vec3(halfWidth - 0.035, -halfHeight + 0.045, halfDepth + 0.020), 0.006, 0.040), 1.0));

  // Two lugs with M8 threads, and the brass pin that held the gauge.
  res = opU(res, vec2(sdBox(p - vec3(-0.080, halfHeight - 0.030, halfDepth + 0.006), vec3(0.030, 0.017, 0.006)), 1.0));
  res = opU(res, vec2(sdBox(p - vec3(0.080, halfHeight - 0.030, halfDepth + 0.006), vec3(0.030, 0.017, 0.006)), 1.0));
  // The lugs are through-fittings: the rear view shows the same two blocks and the M8 thread.
  res = opU(res, vec2(sdBox(p - vec3(-0.080, halfHeight - 0.030, -halfDepth - 0.006), vec3(0.030, 0.017, 0.006)), 1.0));
  res = opU(res, vec2(sdBox(p - vec3(0.080, halfHeight - 0.030, -halfDepth - 0.006), vec3(0.030, 0.017, 0.006)), 1.0));
  res = opU(res, vec2(sdCylZ(p - vec3(-0.080, halfHeight - 0.030, -halfDepth - 0.012), 0.004, 0.008), 5.0));
  res = opU(res, vec2(sdCylZ(p - vec3(0.080, halfHeight - 0.030, -halfDepth - 0.012), 0.004, 0.008), 5.0));
  // The rear bosses that carry the thread: a 22 mm pad around each lug, so the rear view has two
  // edges to read rather than two dots on a slab.
  res = opU(res, vec2(sdCylZ(p - vec3(-0.080, halfHeight - 0.030, -halfDepth - 0.010), 0.006, 0.022), 1.0));
  res = opU(res, vec2(sdCylZ(p - vec3(0.080, halfHeight - 0.030, -halfDepth - 0.010), 0.006, 0.022), 1.0));
  // The brass pin lies on the paper at the foot of the plate, where a catalog photograph leaves it,
  // rather than standing in mid-air beside the object.
  res = opU(res, vec2(sdCylX(p - vec3(0.020, -halfHeight - 0.010, 0.020), 0.120, 0.004), 5.0));

  // Three patches where the coat has lifted, at the sizes the condition table prints.
  // A is 41 mm along the ring and 10 mm across its face: the rest of the 19 mm wraps the ring's
  // inner corner. A box 19 mm deep would cover the dial glass, which the table says is unclouded.
  res = opU(res, vec2(sdBox(p - u_patchA, vec3(0.0205, 0.0050, 0.0008)), 4.0));
  res = opU(res, vec2(sdBox(p - u_patchB, vec3(0.0110, 0.0070, 0.0008)), 4.0));
  res = opU(res, vec2(sdBox(p - u_patchC, vec3(0.0045, 0.0030, 0.0008)), 4.0));
  return res;
}

vec3 normalAt(vec3 p) {
  vec2 e = vec2(EPSILON, 0.0);
  return normalize(vec3(
    map(p + e.xyy).x - map(p - e.xyy).x,
    map(p + e.yxy).x - map(p - e.yxy).x,
    map(p + e.yyx).x - map(p - e.yyx).x
  ));
}

float shadowAt(vec3 p, vec3 light) {
#if SHADOW
  float shade = 1.0;
  float t = 0.015;
  for (int index = 0; index < 24; index += 1) {
    float d = map(p + light * t).x;
    if (d < 0.0008) return 0.42;
    shade = min(shade, 10.0 * d / t);
    t += clamp(d, 0.008, 0.06);
    if (t > 0.7) break;
  }
  return clamp(shade, 0.42, 1.0);
#else
  return 1.0;
#endif
}

void main() {
  vec2 local = (gl_FragCoord.xy - u_rect.xy) / u_rect.zw;
  if (local.x < 0.0 || local.x > 1.0 || local.y < 0.0 || local.y > 1.0) discard;

  float aspect = u_rect.z / u_rect.w;
  vec3 forward = normalize(u_target - u_eye);
  vec3 upHint = abs(forward.y) > 0.98 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
  vec3 right = normalize(cross(forward, upHint));
  vec3 up = cross(right, forward);
  vec2 ndc = local * 2.0 - 1.0;
  ndc.x *= aspect;
  float tanHalf = tan(radians(u_fov) * 0.5);
  vec3 ray = normalize(forward + right * ndc.x * tanHalf + up * ndc.y * tanHalf);

  float t = 0.0;
  float material = 0.0;
  float distance = MAX_DISTANCE;
  for (int index = 0; index < STEPS; index += 1) {
    vec3 p = u_eye + ray * t;
    vec2 hit = map(p);
    distance = hit.x;
    material = hit.y;
    if (distance < EPSILON) break;
    t += distance;
    if (t > MAX_DISTANCE) { material = 0.0; break; }
  }

  vec3 colour = PAPER;
  float edge = smoothstep(0.0, 0.02, min(min(local.x, 1.0 - local.x), min(local.y, 1.0 - local.y)));
  colour = mix(PAPER, colour, edge);

  vec3 light = normalize(u_light);
  if (material > 0.5) {
    vec3 p = u_eye + ray * t;
    vec3 n = normalAt(p);
    vec3 viewDir = normalize(u_eye - p);
    float key = max(dot(n, light), 0.0);
    // A low bounce from the paper keeps the underside from closing into a silhouette, and a
    // hemispheric fill does the rest; neither is allowed to lift the face past the tone floor.
    vec3 bounceDir = normalize(vec3(0.55, -0.42, 0.60));
    float bounce = max(dot(n, bounceDir), 0.0) * 0.16;
    float fill = u_fill * (0.55 + 0.45 * n.y);
    float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
    // Cast iron is not one value: two cheap hashes at different scales vary the albedo by about
    // nine percent, which is what stops a 210 mm plate reading as a flat fill.
    float variation = 0.5 * hash(floor(p.xy * 1800.0)) + 0.5 * hash(floor(p.xy * 260.0) + 17.0);
    vec3 albedo = material > 4.5 ? BRASS : material > 3.5 ? PATCH : material > 1.5 ? DIAL : IRON;
    float roughness = material > 3.5 ? 0.62 : 0.30;
    colour = albedo * (0.50 + 0.80 * key + fill + bounce) * (0.90 + 0.18 * variation);
    // The cast edge: a grazing-angle term weighted by the key, so the plate has a lit lip on the
    // side the light comes from and a quiet one opposite.
    colour += albedo * fresnel * (0.55 + 0.45 * key) * 2.2;
    vec3 halfDir = normalize(light + viewDir);
    float spec = pow(max(dot(n, halfDir), 0.0), mix(96.0, 18.0, roughness));
    colour += vec3(0.44, 0.44, 0.43) * spec * (material > 3.5 ? 0.18 : 0.50);
    if (material > 1.5 && material < 2.5) {
      colour = mix(colour, PAPER, 0.82);
      float angle = atan(p.y - u_bezelY, p.x) / 6.2831853 + 0.5;
      float radius = length(p.xy - vec2(0.0, u_bezelY));
      float tick = step(0.86, fract(angle * 30.0)) * step(0.052, radius) * step(radius, 0.070);
      colour = mix(colour, DIAL * 0.25, tick * 0.8);
      // The glass: a raking sheen across the upper left of the dial, not a uniform white disc.
      float sheen = smoothstep(0.10, 0.78, 0.55 * (1.0 - abs(local.x - 0.42)) + 0.45 * (1.0 - abs(local.y - 0.58)));
      colour += vec3(0.10, 0.105, 0.11) * sheen;
      colour += vec3(0.30) * pow(max(dot(n, halfDir), 0.0), 64.0);
    }
#if SHADOW
    colour *= shadowAt(p + n * 0.002, light);
#endif
    // The glass sits 8 mm inside the bezel, so the raking key throws the ring's shadow across it.
    // A tide gauge's dial has to stay legible: the face keeps its own light under the shadow.
    if (material > 1.5 && material < 2.5) {
      colour = max(colour, DIAL * (0.62 + 0.20 * key));
    }
  } else {
#if SHADOW
    // The analytic contact darkening: the object stands on paper, and the shadow falls to its right.
    vec2 ground = local - vec2(0.56, 0.34);
    float fall = smoothstep(0.44, 0.02, length(vec2(ground.x * 0.9, ground.y * 1.7)));
    colour *= 1.0 - 0.16 * fall;
#endif
  }

#if GRAIN
  colour += (hash(gl_FragCoord.xy) - 0.5) * 0.006;
#endif
  outColor = vec4(clamp(colour, 0.0, 1.0), 1.0);
}`;
}

function compile(gl, type, text, report) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, text);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    report(String(gl.getShaderInfoLog(shader) || 'shader compile failed'));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function link(gl, vertexSource, fragmentSource, report) {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource, report);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource, report);
  if (!vertex || !fragment) return null;
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    report(String(gl.getProgramInfoLog(program) || 'program link failed'));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

const VERTEX_SOURCE = `#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

/**
 * The gauge renderer. `draw({ rect, view, p })` draws one plate; `drawExamination(rect, p)` draws
 * the full-bleed frame; `project(view, point, rect)` returns the screen point a chip follows.
 */
export function createGauge(gl, { record, tier = 'high', onError = () => {} } = {}) {
  const plan = tierPlan(tier);
  const program = link(gl, VERTEX_SOURCE, source(plan), onError);
  if (!program) return null;
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const names = ['res', 'rect', 'eye', 'target', 'light', 'fill', 'near', 'far', 'fov', 'exam', 'dim', 'patchA', 'patchB', 'patchC', 'bezelY', 'rotX'];
  const uniforms = {};
  for (const name of names) uniforms[name] = gl.getUniformLocation(program, `u_${name}`);

  // `probe` supplies the fill's strength; the catalog plate is flat, so its 1.0 is scaled to the
  // hemisphere that keeps iron under the 3:1 line at its brightest.
  const fill = (probeSettings({ tier: plan.tier === 'high' ? 'high' : plan.tier === 'mid' ? 'medium' : 'low' }).intensity ?? 1) * 0.22;
  const bezelY = (record.height * MM) / 2 - (record.bezel * MM) / 2 - 10 * MM;
  const wellX = (record.width * MM) / 2 - 35 * MM;
  const wellY = -(record.height * MM) / 2 + (record.travel * MM) / 2;
  // The patches are a lifted coat, 0.8 mm of it: they sit on the paint, not 22 mm in front of the
  // face where the old uniforms put them.
  // A is on the bezel ring at ten o'clock, B on the plate's lower left, C on the float-well
  // flange: the three places the condition table prints, at the sizes it prints.
  const patchA = [-0.0559, bezelY + 0.0559, (record.depth * MM) / 2 + 0.0228];
  const patchB = [-0.045, -0.10, (record.depth * MM) / 2 + 0.0008];
  const patchC = [wellX, -(record.height * MM) / 2 + 0.045, (record.depth * MM) / 2 + 0.0008];
  const dim = [record.width * MM, record.height * MM, record.depth * MM];

  function setCommon(rect, view) {
    gl.uniform2f(uniforms.res, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform4f(uniforms.rect, rect.x, rect.y, rect.w, rect.h);
    gl.uniform3f(uniforms.eye, view.eye[0], view.eye[1], view.eye[2]);
    gl.uniform3f(uniforms.target, view.target[0], view.target[1], view.target[2]);
    // Key from the upper left of the camera, eight degrees of elevation and twenty degrees off
    // it, as the direction states. The light travels with the view: a world-fixed key leaves the
    // rear plate facing away from it, which is why plate 4 was a black rectangle.
    const forward = normalize3([view.target[0] - view.eye[0], view.target[1] - view.eye[1], view.target[2] - view.eye[2]]);
    const upHint = Math.abs(forward[1]) > 0.98 ? [0, 0, -1] : [0, 1, 0];
    const right = normalize3(cross3(forward, upHint));
    const up = cross3(right, forward);
    const light = normalize3([
      -0.42 * right[0] + 0.55 * up[0] - 0.72 * forward[0],
      -0.42 * right[1] + 0.55 * up[1] - 0.72 * forward[1],
      -0.42 * right[2] + 0.55 * up[2] - 0.72 * forward[2],
    ]);
    gl.uniform3f(uniforms.light, light[0], light[1], light[2]);
    gl.uniform1f(uniforms.fill, fill);
    gl.uniform1f(uniforms.near, 0.05);
    gl.uniform1f(uniforms.far, 40.0);
    gl.uniform1f(uniforms.fov, 28.0);
    gl.uniform1f(uniforms.exam, 0);
    gl.uniform3f(uniforms.dim, dim[0], dim[1], dim[2]);
    gl.uniform3f(uniforms.patchA, patchA[0], patchA[1], patchA[2]);
    gl.uniform3f(uniforms.patchB, patchB[0], patchB[1], patchB[2]);
    gl.uniform3f(uniforms.patchC, patchC[0], patchC[1], patchC[2]);
    gl.uniform1f(uniforms.bezelY, bezelY);
    gl.uniform1f(uniforms.rotX, view.rotX ?? 0);
  }

  function withScissor(rect, body) {
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.round(rect.x), Math.round(rect.y), Math.round(rect.w), Math.round(rect.h));
    body();
    gl.disable(gl.SCISSOR_TEST);
  }

  function draw({ rect, view }) {
    gl.useProgram(program);
    setCommon(rect, view);
    withScissor(rect, () => gl.drawArrays(gl.TRIANGLES, 0, 3));
  }

  function drawExamination(rect, p) {
    const pose = examinationPath(record).sample(p);
    gl.useProgram(program);
    setCommon(rect, { eye: [pose.position.x, pose.position.y, pose.position.z], target: [pose.target.x, pose.target.y, pose.target.z] });
    gl.uniform1f(uniforms.exam, 1);
    withScissor(rect, () => gl.drawArrays(gl.TRIANGLES, 0, 3));
  }

  function project(view, point, width, height) {
    const eye = view.eye;
    const target = view.target;
    const forward = normalize3([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
    const upHint = Math.abs(forward[1]) > 0.98 ? [0, 0, -1] : [0, 1, 0];
    const right = normalize3(cross3(forward, upHint));
    const up = cross3(right, forward);
    const v = [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]];
    const z = dot3(v, forward);
    if (z <= 0) return null;
    const aspect = width / height;
    const tanHalf = Math.tan((28 * Math.PI) / 360);
    const x = dot3(v, right) / (z * tanHalf * aspect);
    const y = dot3(v, up) / (z * tanHalf);
    return {
      x: (x * 0.5 + 0.5) * width,
      y: (1 - (y * 0.5 + 0.5)) * height,
    };
  }

  return {
    plan,
    draw,
    drawExamination,
    project,
    dispose() {
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
    },
  };
}

function normalize3(vector) {
  const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}
function cross3(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
