var F=e=>{throw new TypeError(e)},oe=e=>((e===null||typeof e!="object"||Array.isArray(e))&&F("object"),e),de=e=>((typeof e!="number"||!Number.isFinite(e))&&F("number"),e),he=e=>{let t=de(e);return t<0&&F("nonnegative"),t},ae=e=>(typeof e!="boolean"&&F("boolean"),e),ie=e=>((typeof e!="string"||e.trim()==="")&&F("string"),e),$e=(e,t,n)=>Math.min(n,Math.max(t,e));var Ie=["no-preference","more","less"],Ne=["none","active"],qe=["slow-2g","2g","3g","4g"];var it=Object.freeze(["reducedMotion","reducedTransparency","contrast","forcedColors","saveData","deviceMemoryGB","hardwareConcurrency","battery","connection"]);function pe(e={}){let t=oe(e),n=(l,m=!1)=>t[l]===void 0?m:ae(t[l]),r=t.contrast===void 0?"no-preference":ie(t.contrast);Ie.includes(r)||F("contrast");let a="none";t.forcedColors!==void 0&&(typeof t.forcedColors=="boolean"?a=t.forcedColors?"active":"none":(a=ie(t.forcedColors),Ne.includes(a)||F("forcedColors")));let f=null;if(t.battery!==void 0&&t.battery!==null){let l=oe(t.battery);f={charging:l.charging===void 0?!1:ae(l.charging),level:l.level===void 0?1:$e(de(l.level),0,1)}}let u=null;if(t.connection!==void 0&&t.connection!==null){let l=oe(t.connection),m=l.effectiveType===void 0?"4g":ie(l.effectiveType);qe.includes(m)||F("effectiveType"),u={effectiveType:m,saveData:l.saveData===void 0?!1:ae(l.saveData)}}return{reducedMotion:n("reducedMotion"),reducedTransparency:n("reducedTransparency"),contrast:r,forcedColors:a,saveData:n("saveData"),deviceMemoryGB:t.deviceMemoryGB===void 0?0:he(t.deviceMemoryGB),hardwareConcurrency:t.hardwareConcurrency===void 0?0:Math.floor(he(t.hardwareConcurrency)),battery:f,connection:u}}var k=e=>new TypeError(e),Z=e=>typeof e=="number"&&Number.isFinite(e),Oe=e=>Math.min(1,Math.max(0,e));function me(e,t){if(!e||typeof e!="object")throw k(`${t} must be an object with x, y and z`);if(!Z(e.x)||!Z(e.y)||!Z(e.z))throw k(`${t} must carry finite x, y and z`);return{x:e.x,y:e.y,z:e.z}}var se={linear:e=>e,smooth:e=>e*e*(3-2*e)};function Fe(e){if(e===void 0)return se.linear;if(typeof e=="function")return e;if(typeof e=="string"&&se[e])return se[e];throw k('createCameraPath: key ease must be "linear", "smooth" or a function')}var Y=(e,t,n)=>e+(t-e)*n;function ke(e,t,n){return{position:{x:Y(e.position.x,t.position.x,n),y:Y(e.position.y,t.position.y,n),z:Y(e.position.z,t.position.z,n)},target:{x:Y(e.target.x,t.target.x,n),y:Y(e.target.y,t.target.y,n),z:Y(e.target.z,t.target.z,n)}}}function ge(e,t={}){if(!Array.isArray(e)||e.length===0)throw k("createCameraPath: keys must be a non-empty array");if(t===null||typeof t!="object")throw k("createCameraPath: options must be an object");let n=!!t.loop,r=e.map((u,l)=>{if(!u||typeof u!="object")throw k(`createCameraPath: key ${l} must be an object`);if(!Z(u.at)||u.at<0)throw k(`createCameraPath: key ${l} at must be a finite number >= 0`);return{at:u.at,position:me(u.position,`createCameraPath: key ${l} position`),target:u.target===void 0?{x:0,y:0,z:0}:me(u.target,`createCameraPath: key ${l} target`),ease:Fe(u.ease)}}).sort((u,l)=>u.at-l.at),a=r[r.length-1].at;function f(u=0){if(!Z(u))throw k("createCameraPath sample: time must be a finite number");let l=u;n&&a>0?l=(l%a+a)%a:l=Math.min(a,Math.max(0,l));let m=0;for(;m<r.length-1&&r[m+1].at<=l;)m+=1;let p=r[m],P=r[Math.min(m+1,r.length-1)],$=P.at-p.at,O=$>0?Oe((l-p.at)/$):0,E=ke(p,P,p.ease(O));return{position:E.position,target:E.target,at:l}}return{duration:a,loop:n,sample:f}}var Q=e=>new TypeError(e),je=e=>typeof e=="number"&&Number.isFinite(e),He=(e,t,n)=>Math.min(n,Math.max(t,e));function Ue(e,t){if(!je(e))throw Q(`${t} must be a finite number`);return e}function K(e,t,n,r){return Ue(e,r),He(e,t,n)}function be(e,t){if(typeof e!="boolean")throw Q(`${t} must be a boolean`);return e}function Ye(e,t){if(e===null||typeof e!="object"||Array.isArray(e))throw Q(`${t}: options must be an object`);return e}function ye(e={}){let t=Ye(e,"probeSettings"),n=t.intensity===void 0?1:K(t.intensity,0,4,"probeSettings: intensity"),r=t.roughness===void 0?.5:K(t.roughness,0,1,"probeSettings: roughness"),a=t.resolution===void 0?256:K(t.resolution,16,1024,"probeSettings: resolution"),f=t.near===void 0?.1:K(t.near,0,1e3,"probeSettings: near"),u=t.far===void 0?100:K(t.far,0,1e4,"probeSettings: far");if(u<=f)throw Q("probeSettings: far must be greater than near");let l=t.capture===void 0?!0:be(t.capture,"probeSettings: capture"),m=t.update===void 0?!0:be(t.update,"probeSettings: update");return{intensity:n,roughness:r,resolution:a,near:f,far:u,capture:l,update:m}}var We={high:{steps:64,epsilon:.001,maxDistance:64,resolutionScale:1},medium:{steps:40,epsilon:.002,maxDistance:48,resolutionScale:.75},low:{steps:20,epsilon:.004,maxDistance:32,resolutionScale:.5}};function Ge(e){let t=typeof e=="string"?e:e?.quality??e?.tier;return t==="medium"||t==="low"?t:t==="static"||t==="paused"||t==="unavailable"?"low":"high"}function xe(e="high"){let t=Ge(e),{steps:n,epsilon:r,maxDistance:a,resolutionScale:f}=We[t];return{quality:t,steps:n,epsilon:r,maxDistance:a,resolutionScale:f,enabled:!0}}var lt=String.raw`// Proscenium SDF raymarch helper - MIT License
// Sphere tracing for a smooth-unioned sphere and box; wire uniforms and defines from the descriptor.
precision highp float;
uniform vec2 uResolution;
uniform vec3 uCameraPos;
uniform vec3 uLightDir;
uniform vec3 uColor;
uniform float uSmoothness;
varying vec2 vUv;
float opSphere(vec3 p, float radius) {
  return length(p) - radius;
}
float opBox(vec3 p, vec3 halfExtents) {
  vec3 q = abs(p) - halfExtents;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
float opSmoothUnion(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.0001), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float map(vec3 p) {
  float sphere = opSphere(p - vec3(-0.6, 0.0, 0.0), 0.8);
  float box = opBox(p - vec3(0.6, 0.0, 0.0), vec3(0.6));
  return opSmoothUnion(sphere, box, uSmoothness);
}
vec3 estimateNormal(vec3 p) {
  vec2 e = vec2(EPSILON, 0.0);
  return normalize(vec3(
    map(p + e.xyy) - map(p - e.xyy),
    map(p + e.yxy) - map(p - e.yxy),
    map(p + e.yyx) - map(p - e.yyx)
  ));
}
void main() {
  vec3 ro = uCameraPos;
  vec3 rd = normalize(vec3(vUv * 2.0 - 1.0, -1.5));
  float t = 0.0;
  float hit = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float d = map(ro + rd * t);
    if (d < EPSILON) {
      hit = 1.0;
      break;
    }
    t += d;
    if (t > MAX_DISTANCE) break;
  }
  vec3 color = uColor * 0.2;
  if (hit > 0.5) {
    vec3 p = ro + rd * t;
    vec3 n = estimateNormal(p);
    float light = max(dot(n, normalize(uLightDir)), 0.0);
    color = uColor * (0.25 + 0.75 * light);
  }
  gl_FragColor = vec4(color, 1.0);
}`;var ht=Math.PI*(3-Math.sqrt(5)),Xe={high:{taps:16,blurTaps:8,radius:.75,resolutionScale:.5},medium:{taps:8,blurTaps:4,radius:.6,resolutionScale:.375},low:{taps:4,blurTaps:2,radius:.45,resolutionScale:.25}};function Ze(e){let t=typeof e=="string"?e:e?.quality??e?.tier;return t==="medium"||t==="low"?t:t==="static"||t==="paused"||t==="unavailable"?"low":"high"}function ve(e="high"){let t=Ze(e),{taps:n,blurTaps:r,radius:a,resolutionScale:f}=Xe[t];return{quality:t,taps:n,blurTaps:r,radius:a,resolutionScale:f,enabled:!0}}var dt=String.raw`// Proscenium ambient occlusion helper - MIT License
// Depth-aware ambient occlusion fragment: compares depth taps around the pixel.
precision highp float;
uniform sampler2D uDepth;
uniform vec2 uTexelSize;
uniform float uIntensity;
uniform float uRadius;
uniform float uSharpness;
uniform float uBias;
uniform float uSoftness;
varying vec2 vUv;
float depthAt(vec2 uv) {
  return texture2D(uDepth, uv).r;
}
float occlusion(vec2 uv) {
  float centre = depthAt(uv);
  float total = 0.0;
  float weight = 0.0;
  for (int i = 0; i < TAPS; i += 1) {
    float angle = float(i) * 2.39996323;
    vec2 offset = vec2(cos(angle), sin(angle)) * uTexelSize * uRadius;
    float sampleDepth = depthAt(uv + offset);
    float delta = max(sampleDepth - centre - uBias, 0.0);
    float w = exp(-delta * uSharpness);
    total += clamp(delta / max(uSoftness, 1e-4), 0.0, 1.0) * w;
    weight += w;
  }
  return clamp(total / max(weight, 1e-4) * uIntensity, 0.0, 1.0);
}
float blur(vec2 uv, float centre) {
  float total = 0.0;
  float weight = 0.0;
  for (int i = 0; i < BLUR_TAPS; i += 1) {
    float offset = (float(i) + 0.5) / float(BLUR_TAPS) - 0.5;
    float sampleDepth = depthAt(uv + vec2(offset, 0.0) * uTexelSize * uRadius);
    float w = exp(-abs(sampleDepth - centre) * uSharpness);
    total += sampleDepth * w;
    weight += w;
  }
  return total / max(weight, 1e-4);
}
float contactShadow(float rayDistance, float occluderDistance) {
  float delta = max(occluderDistance - rayDistance - uBias, 0.0);
  return clamp(1.0 - delta / max(uSoftness, 1e-4), 0.0, 1.0);
}
void main() {
  float ao = occlusion(vUv);
  gl_FragColor = vec4(vec3(1.0 - ao), 1.0);
}`;var Ke=Object.freeze(["high","mid","low"]),ce=/swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|warp/i;function we({renderer:e="",maxTexture:t=16384,dpr:n=1}={}){return!e||ce.test(e)?"none":!(t>=4096)||!(n>0)||n>2?"low":"high"}function Se(e="high"){let t=Ke.includes(e)?e:"low",n=xe(t==="high"?"high":t==="mid"?"medium":"low"),r=ve(t==="high"?"high":t==="mid"?"medium":"low");return{tier:t,steps:t==="high"?96:t==="mid"?64:40,epsilon:n.epsilon,maxDistance:n.maxDistance,aoTaps:r.taps??0,shadow:t==="high",grain:t==="high",passes:1,dprCap:t==="high"?1.75:t==="mid"?1.5:1.25}}var v=.001,Ve=[.969,.961,.937];function Qe(e){let t=e.yaw*Math.PI/180,n=e.pitch*Math.PI/180,r=e.target??[0,0,0];return[r[0]+Math.sin(t)*Math.cos(n)*e.distance,r[1]+Math.sin(n)*e.distance,r[2]+Math.cos(t)*Math.cos(n)*e.distance]}var Ce=Object.freeze({front:Object.freeze({yaw:35,pitch:0,distance:1.35,target:[0,0,0]}),side:Object.freeze({yaw:90,pitch:0,distance:1.35,target:[0,0,0]}),"three-quarter":Object.freeze({yaw:-35,pitch:12,distance:1.45,target:[0,0,0]}),rear:Object.freeze({yaw:180,pitch:8,distance:1.35,target:[0,0,0]}),top:Object.freeze({yaw:0,pitch:89,distance:1.55,target:[0,0,0],rotX:Math.PI/2})});function le(e){let t=e.height*v/2-e.bezel*v/2-10*v,n=e.width*v/2-35*v,r=-e.height*v/2+e.travel*v/2,a=(f,u,l,m,p)=>({at:f,position:Me(Qe({yaw:u,pitch:l,distance:m,target:p})),target:Me(p)});return ge([a(0,-35,0,1.4,[0,0,0]),a(.2,0,0,1.55,[0,0,0]),a(.42,6,2,.62,[0,t,e.depth*v/2]),a(.62,12,3,.6,[-.05,-.1,e.depth*v/2]),a(.78,18,2,.62,[n,r+.06,e.depth*v/2]),a(1,-35,0,1.9,[0,0,0])])}function Me([e,t,n]){return{x:e,y:t,z:n}}function Je(e){return`#version 300 es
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

#define STEPS ${e.steps}
#define EPSILON ${e.epsilon.toFixed(5)}
#define SHADOW ${e.shadow?1:0}
#define GRAIN ${e.grain?1:0}
#define MAX_DISTANCE 4.0

const vec3 PAPER = vec3(${Ve.map(t=>t.toFixed(4)).join(", ")});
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
}`}function Ae(e,t,n,r){let a=e.createShader(t);return e.shaderSource(a,n),e.compileShader(a),e.getShaderParameter(a,e.COMPILE_STATUS)?a:(r(String(e.getShaderInfoLog(a)||"shader compile failed")),e.deleteShader(a),null)}function et(e,t,n,r){let a=Ae(e,e.VERTEX_SHADER,t,r),f=Ae(e,e.FRAGMENT_SHADER,n,r);if(!a||!f)return null;let u=e.createProgram();return e.attachShader(u,a),e.attachShader(u,f),e.linkProgram(u),e.deleteShader(a),e.deleteShader(f),e.getProgramParameter(u,e.LINK_STATUS)?u:(r(String(e.getProgramInfoLog(u)||"program link failed")),e.deleteProgram(u),null)}var tt=`#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;function Re(e,{record:t,tier:n="high",onError:r=()=>{}}={}){let a=Se(n),f=et(e,tt,Je(a),r);if(!f)return null;let u=e.createBuffer();e.bindBuffer(e.ARRAY_BUFFER,u),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW);let l=e.getAttribLocation(f,"a_pos");e.enableVertexAttribArray(l),e.vertexAttribPointer(l,2,e.FLOAT,!1,0,0);let m=["res","rect","eye","target","light","fill","near","far","fov","exam","dim","patchA","patchB","patchC","bezelY","rotX"],p={};for(let b of m)p[b]=e.getUniformLocation(f,`u_${b}`);let P=(ye({tier:a.tier==="high"?"high":a.tier==="mid"?"medium":"low"}).intensity??1)*.22,$=t.height*v/2-t.bezel*v/2-10*v,O=t.width*v/2-35*v,E=-(t.height*v)/2+t.travel*v/2,L=[-.0559,$+.0559,t.depth*v/2+.0228],s=[-.045,-.1,t.depth*v/2+8e-4],g=[O,-(t.height*v)/2+.045,t.depth*v/2+8e-4],S=[t.width*v,t.height*v,t.depth*v];function C(b,y){e.uniform2f(p.res,e.drawingBufferWidth,e.drawingBufferHeight),e.uniform4f(p.rect,b.x,b.y,b.w,b.h),e.uniform3f(p.eye,y.eye[0],y.eye[1],y.eye[2]),e.uniform3f(p.target,y.target[0],y.target[1],y.target[2]);let x=V([y.target[0]-y.eye[0],y.target[1]-y.eye[1],y.target[2]-y.eye[2]]),U=Math.abs(x[1])>.98?[0,0,-1]:[0,1,0],R=V(J(x,U)),I=J(R,x),q=V([-.42*R[0]+.55*I[0]-.72*x[0],-.42*R[1]+.55*I[1]-.72*x[1],-.42*R[2]+.55*I[2]-.72*x[2]]);e.uniform3f(p.light,q[0],q[1],q[2]),e.uniform1f(p.fill,P),e.uniform1f(p.near,.05),e.uniform1f(p.far,40),e.uniform1f(p.fov,28),e.uniform1f(p.exam,0),e.uniform3f(p.dim,S[0],S[1],S[2]),e.uniform3f(p.patchA,L[0],L[1],L[2]),e.uniform3f(p.patchB,s[0],s[1],s[2]),e.uniform3f(p.patchC,g[0],g[1],g[2]),e.uniform1f(p.bezelY,$),e.uniform1f(p.rotX,y.rotX??0)}function w(b,y){e.enable(e.SCISSOR_TEST),e.scissor(Math.round(b.x),Math.round(b.y),Math.round(b.w),Math.round(b.h)),y(),e.disable(e.SCISSOR_TEST)}function N({rect:b,view:y}){e.useProgram(f),C(b,y),w(b,()=>e.drawArrays(e.TRIANGLES,0,3))}function H(b,y){let x=le(t).sample(y);e.useProgram(f),C(b,{eye:[x.position.x,x.position.y,x.position.z],target:[x.target.x,x.target.y,x.target.z]}),e.uniform1f(p.exam,1),w(b,()=>e.drawArrays(e.TRIANGLES,0,3))}function X(b,y,x,U){let R=b.eye,I=b.target,q=V([I[0]-R[0],I[1]-R[1],I[2]-R[2]]),c=Math.abs(q[1])>.98?[0,0,-1]:[0,1,0],i=V(J(q,c)),h=J(i,q),d=[y[0]-R[0],y[1]-R[1],y[2]-R[2]],M=ue(d,q);if(M<=0)return null;let D=x/U,T=Math.tan(28*Math.PI/360),A=ue(d,i)/(M*T*D),z=ue(d,h)/(M*T);return{x:(A*.5+.5)*x,y:(1-(z*.5+.5))*U}}return{plan:a,draw:N,drawExamination:H,project:X,dispose(){e.deleteProgram(f),e.deleteBuffer(u)}}}function V(e){let t=Math.hypot(e[0],e[1],e[2])||1;return[e[0]/t,e[1]/t,e[2]/t]}function J(e,t){return[e[1]*t[2]-e[2]*t[1],e[2]*t[0]-e[0]*t[2],e[0]*t[1]-e[1]*t[0]]}function ue(e,t){return e[0]*t[0]+e[1]*t[1]+e[2]*t[2]}function Te({top:e,height:t,scrollY:n,viewport:r}){let a=n+r*.5,f=Math.max(1,t-r),u=Math.min(1,Math.max(0,(a-e)/f));return{active:a>=e&&a<=e+t,p:u}}function nt(e,t={A:.34,B:.56,C:.72}){return Object.entries(t).map(([n,r])=>({id:n,on:e>=r}))}function Pe(){return{p:.2,chips:nt(1)}}function Ee(e){let n=e.height*.001/2-e.bezel*.001/2-.01;return{A:[-.0559,n+.0559,e.depth*.001/2+.0228],B:[-.0559,n-.0559,e.depth*.001/2+.0228],C:[e.width*.001/2-35*.001,-(e.height*.001)/2+.045,e.depth*.001/2+.0268]}}var G=document.documentElement,ee=document.getElementById("stage"),De=document.getElementById("live"),te=document.getElementById("pause"),ne=document.getElementById("failure"),B=["lot","provenance","condition","measurements","sale"],fe=["Lot","Provenance","Condition","Measurements","Sale"],o={canvasCreated:!1,renderer:"",tier:"none",reducedMotion:!1,fallback:"",firstFrameMs:0,frames:0,draws:0,chapter:0,ready:!1,paused:!1,error:""};window.__DL__=o;var j=G.getAttribute("data-reduced-motion")==="true"||typeof window.matchMedia=="function"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;o.reducedMotion=j;var rt=pe({reducedMotion:j,contrast:"no-preference",forcedColors:!1});o.prefs=rt;function ot(e){let t={provenance:e.provenance.map(n=>[n.date,n.holder,n.change]),condition:e.condition.map(n=>[n.mark,n.part,n.state,n.size]),measurements:e.measurements.map(n=>[n.label,n.value,n.unit,n.instrument]),sale:e.sale.map(n=>[n.label,n.value])};for(let[n,r]of Object.entries(t)){let f=document.querySelector(`table[data-table="${n}"]`)?.querySelector("tbody");f&&f.replaceChildren(...r.map(u=>{let l=document.createElement("tr");return u.forEach((m,p)=>{let P=document.createElement(p===0?"th":"td");p===0&&P.setAttribute("scope","row"),p>0&&/^[\d,.]+$/.test(String(m))&&(P.className="value"),(p===2||n==="sale"&&p===1)&&(P.className="value"),P.textContent=String(m),l.appendChild(P)}),l}))}}function ze(e,t="front",n={w:420,h:560}){let r=e.width,a=e.height,f=e.depth,u=e.bezel,l=e.dial,m=e.bore,p=e.travel,P=t==="side",$=t==="top",O=18,E=(n.w-O*2)/(P?f+60:r+40),L=(n.h-O*2)/($?r+40:a+40),s=Math.min(E,L),g=n.w/2,S=n.h/2,C=(N,H,X,b)=>`<rect x="${N}" y="${H}" width="${X}" height="${b}" />`,w=[];return $?(w.push(C(g-r*s/2,S-f*s/2,r*s,f*s)),w.push(`<circle cx="${g}" cy="${S+f*s/2-30*s}" r="${u/2*s}" />`),w.push(`<circle cx="${g}" cy="${S+f*s/2-30*s}" r="${l/2*s}" />`),w.push(`<circle cx="${g+(r/2-35)*s}" cy="${S+f*s/2-60*s}" r="${m/2*s}" />`)):P?(w.push(C(g-f*s/2,S-a*s/2,f*s,a*s)),w.push(C(g+f*s/2,S-a*s/2+30*s,22*s,u*s)),w.push(C(g+f*s/2,S+a*s/2-(p+60)*s,m*s,p*s))):(w.push(C(g-r*s/2,S-a*s/2,r*s,a*s)),w.push(`<circle cx="${g}" cy="${S-(a/2-u/2-10)*s}" r="${u/2*s}" />`),w.push(`<circle cx="${g}" cy="${S-(a/2-u/2-10)*s}" r="${l/2*s}" />`),w.push(C(g+(r/2-35-m/2)*s,S+(a/2-p-60)*s,m*s,p*s)),w.push(C(g-(r/2-30)*s,S-(a/2-30)*s,60*s,34*s)),w.push(C(g+(r/2-60)*s,S-(a/2-30)*s,60*s,34*s))),`<svg viewBox="0 0 ${n.w} ${n.h}" role="presentation" focusable="false" fill="none" stroke="#1B1D1E" stroke-width="1.4">${w.join("")}</svg>`}function Be(e){let t=[...document.querySelectorAll("[data-plate]")];for(let n of t){let r=n.getBoundingClientRect();n.innerHTML=ze(e,n.getAttribute("data-view")??"front",{w:Math.max(120,Math.round(r.width)),h:Math.max(120,Math.round(r.height))})}return t.length}function W(e,t){o.fallback=t,G.classList.remove("gl"),G.classList.add("no-gl"),Be(e);let n=document.querySelector(".moment-frame");if(n){let r=document.createElement("div");r.style.cssText="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;",r.innerHTML=ze(e,"three-quarter",{w:Math.round(innerWidth),h:Math.round(innerHeight)}),n.prepend(r)}for(let r of document.querySelectorAll(".chip"))r.setAttribute("data-on","true");Le(),o.state=()=>({chapter:o.chapter,progress:0,canvas:[0,0],dpr:1,tier:o.tier,draws:0,paused:o.paused,renderer:o.renderer}),o.setChapter=r=>{let a=B[Math.max(0,Math.min(B.length-1,Number(r)||0))],f=document.getElementById(a);return f&&window.scrollTo({top:f.getBoundingClientRect().top+window.scrollY,behavior:"instant"}),o.chapter=B.indexOf(a),o.state()},o.setExamination=(r=.5)=>{let a=document.getElementById("moment");if(!a)return o.state();let f=a.getBoundingClientRect(),u=f.top+window.scrollY,l=Math.max(1,f.height-innerHeight),m=u+Math.max(0,Math.min(1,Number(r)||0))*l-innerHeight/2;return window.scrollTo({top:Math.max(0,m),behavior:"instant"}),{...o.state(),p:Number(r)}},o.settle=()=>o.state(),o.targets=()=>[...document.querySelectorAll(".skip, .contents a, .rail a, button, summary, .out a")].filter(r=>r.getBoundingClientRect().width>0).map(r=>{let a=r.getBoundingClientRect();return{name:r.id||r.textContent.trim().slice(0,32),w:Math.round(a.width),h:Math.round(a.height),ok:a.width>=44&&a.height>=44}}),o.firstFrameMs=o.firstFrameMs||Number(performance.now().toFixed(3)),o.ready=!0}function Le(){let e=B.map(f=>{let u=document.getElementById(f);return u?u.getBoundingClientRect().top+window.scrollY:0}),t=[...document.querySelectorAll(".rail a")],n=document.getElementById("rail-foot"),r=-1,a=()=>{let f=window.scrollY+innerHeight*.4,u=0;for(let l=0;l<e.length;l+=1)f>=e[l]&&(u=l);u!==r&&(r=u,G.setAttribute("data-chapter",String(u)),t.forEach((l,m)=>l.setAttribute("aria-current",m===u?"true":"false")),n&&(n.textContent=`0${u+1} / 05 ${fe[u]}`))};a(),window.addEventListener("scroll",a,{passive:!0}),window.addEventListener("resize",a,{passive:!0})}function _e(e){let t=o.canvas??document.createElement("canvas");o.canvas||(t.setAttribute("aria-hidden","true"),ee.appendChild(t),o.canvas=t);let n={alpha:!1,antialias:!1,depth:!1,stencil:!1,powerPreference:"high-performance",preserveDrawingBuffer:!1},r=o.gl??t.getContext("webgl2",n);if(o.gl=r,!r){W(e,"no-webgl2");return}o.canvasCreated=!0;let a=r.getExtension("WEBGL_debug_renderer_info");o.renderer=String(a?r.getParameter(a.UNMASKED_RENDERER_WEBGL):r.getParameter(r.RENDERER));let f=we({renderer:o.renderer,maxTexture:r.getParameter(r.MAX_TEXTURE_SIZE),dpr:window.devicePixelRatio||1});if(o.tier=f,f==="none"||ce.test(o.renderer)){W(e,"software-gl");return}if(!o.deferred){o.deferred=!0,Be(e),requestAnimationFrame(()=>{o.firstFrameMs=Number(performance.now().toFixed(3)),requestAnimationFrame(()=>_e(e))});return}let u=performance.now(),l=Re(r,{record:e,tier:f,onError:c=>{o.error=c}});if(o.compileMs=Number((performance.now()-u).toFixed(3)),!l){W(e,`no-program: ${o.error}`);return}let m=[...document.querySelectorAll("[data-plate]")].map(c=>({node:c,view:c.getAttribute("data-view")??"front"})),p=document.getElementById("moment"),P=[...document.querySelectorAll(".chip")],$=le(e),O=Ee(e),E=1,L=1,s=1,g=!1,S=0,C=-1,w="",N=new Set;function H(){L=Math.max(1,ee.clientWidth),s=Math.max(1,ee.clientHeight),E=Math.min(window.devicePixelRatio||1,l.plan.dprCap);let c=Math.max(1,Math.round(L*E)),i=Math.max(1,Math.round(s*E));(t.width!==c||t.height!==i)&&(t.width=c,t.height=i),r.viewport(0,0,t.width,t.height)}function X(c){let i=c.getBoundingClientRect();return i.width<=0||i.height<=0||i.bottom<0||i.top>s?null:{x:i.left*E,y:(s-i.bottom)*E,w:i.width*E,h:i.height*E,css:{left:i.left,top:i.top,w:i.width,h:i.height}}}function b(){if(!p)return{active:!1,p:0};let c=p.getBoundingClientRect();return Te({top:c.top+window.scrollY,height:c.height,scrollY:window.scrollY,viewport:s})}function y(c,i){let h=O[c.getAttribute("data-chip")];if(!h)return!1;let d=l.project({eye:[i.position.x,i.position.y,i.position.z],target:[i.target.x,i.target.y,i.target.z]},h,L,s);return!d||d.x<8||d.x>L-8||d.y<8||d.y>s-8?!1:(c.style.left=`${Math.round(Math.min(L-140,Math.max(12,d.x)))}px`,c.style.top=`${Math.round(Math.min(s-48,Math.max(12,d.y)))}px`,!0)}function x(){if(g)return;r.clearColor(.969,.961,.937,1),r.clear(r.COLOR_BUFFER_BIT);let c=b();if(c.active){let i=j?Pe():null,h=i?i.p:c.p;l.drawExamination({x:0,y:0,w:t.width,h:t.height},h);let d=$.sample(h);for(let M of P){let D=Number(M.getAttribute("data-show")??1),A=(i?!0:h>=D)?y(M,d):!1;M.setAttribute("data-on",A?"true":"false")}o.draws+=1,o.frames=o.draws,j&&(N.add(c.active?"exam":`chapter:${o.chapter}`),o.staticFrames=N.size,w=c.active?"exam":`chapter:${o.chapter}`);return}for(let i of m){let h=X(i.node);if(!h)continue;let d=Ce[i.view];l.draw({rect:h,view:{eye:U(d),target:d.target,rotX:d.rotX??0}})}o.draws+=1,o.frames=o.draws,j&&(N.add(`chapter:${o.chapter}`),o.staticFrames=N.size,w=`chapter:${o.chapter}`)}function U(c){let i=c.yaw*Math.PI/180,h=c.pitch*Math.PI/180;return[c.target[0]+Math.sin(i)*Math.cos(h)*c.distance,c.target[1]+Math.sin(h)*c.distance,c.target[2]+Math.cos(i)*Math.cos(h)*c.distance]}function R(){if(!g){if(j){let i=b().active?"exam":`chapter:${C}`;if(i===w)return;w=i,x();return}S||(S=requestAnimationFrame(()=>{S=0,x()}))}}function I(){if(g)return;let c=window.scrollY+s*.4,i=0;for(let h=0;h<B.length;h+=1){let d=document.getElementById(B[h]);d&&c>=d.getBoundingClientRect().top+window.scrollY&&(i=h)}if(i!==C){C=i,o.chapter=i,G.setAttribute("data-chapter",String(i)),document.querySelectorAll(".rail a").forEach((M,D)=>M.setAttribute("aria-current",D===i?"true":"false"));let d=document.getElementById("rail-foot");d&&(d.textContent=`0${i+1} / 05 ${fe[i]}`)}R()}te?.addEventListener("click",()=>{g=!g,o.paused=g,te.setAttribute("aria-pressed",g?"true":"false"),te.textContent=g?"Plates paused":"Pause plates",te.setAttribute("aria-label",g?"Plates paused":"Pause plates"),g||R()}),document.addEventListener("click",c=>{let i=c.target instanceof Element?c.target.closest('a[href^="#"]'):null;if(!i)return;let h=String(i.getAttribute("href")??"").slice(1);if(!B.includes(h))return;c.preventDefault();let d=document.getElementById(h);if(!d)return;window.scrollTo({top:d.getBoundingClientRect().top+window.scrollY,behavior:j?"auto":"smooth"});let M=d.querySelector("h1, h2");M&&M.focus({preventScroll:!0}),De&&(De.textContent=`Lot 1184, ${fe[B.indexOf(h)]}`)}),t.addEventListener("webglcontextlost",c=>{c.preventDefault(),W(e,"context-lost"),ne&&(ne.hidden=!1)}),document.getElementById("reload")?.addEventListener("click",()=>window.location.reload()),new ResizeObserver(()=>{H(),R()}).observe(ee),window.addEventListener("scroll",I,{passive:!0}),window.visualViewport?.addEventListener("resize",()=>{H(),R()},{passive:!0}),H(),x(),w=j?"chapter:0":"",t.classList.add("on"),o.chapter=0,Le(),o.state=()=>({chapter:o.chapter,progress:b().p,canvas:[t.width,t.height],dpr:E,tier:o.tier,draws:o.draws,paused:g,renderer:o.renderer,shimmer:0,tilt:0}),o.setChapter=c=>{let i=B[Math.max(0,Math.min(B.length-1,Number(c)||0))],h=document.getElementById(i);return h&&window.scrollTo({top:h.getBoundingClientRect().top+window.scrollY,behavior:"instant"}),o.chapter=B.indexOf(i),C=o.chapter,x(),o.state()},o.setExamination=(c=.5)=>{if(!p)return o.state();let i=p.getBoundingClientRect(),h=i.top+window.scrollY,d=Math.max(1,i.height-s),M=h+Math.max(0,Math.min(1,Number(c)||0))*d-s/2;return window.scrollTo({top:Math.max(0,M),behavior:"instant"}),I(),{...o.state(),p:b().p}},o.settle=()=>(S=0,x(),o.frames=o.draws,o.state()),o.plates=()=>m.map(c=>{let i=c.node.getBoundingClientRect();return{view:c.view,x:Math.round(i.left),y:Math.round(i.top),w:Math.round(i.width),h:Math.round(i.height)}}),o.targets=()=>[...document.querySelectorAll(".skip, .contents a, .rail a, button, summary, .out a")].filter(c=>c.getBoundingClientRect().width>0).map(c=>{let i=c.getBoundingClientRect();return{name:c.id||c.textContent.trim().slice(0,32),w:Math.round(i.width),h:Math.round(i.height),ok:i.width>=44&&i.height>=44}}),o.posters=()=>N.size,o.measureChapters=(c=60,i=10)=>{let h=[],d=[],M=o.chapter;for(let T=0;T<B.length;T+=1){o.setChapter(T);for(let _=0;_<i;_+=1)x();let A=[];for(let _=0;_<c;_+=1){let re=performance.now();x(),r.finish(),A.push(performance.now()-re)}A.sort((_,re)=>_-re);let z=_=>A[Math.min(A.length-1,Math.floor(A.length*_))];h.push({chapter:T,p50:Number(z(.5).toFixed(3)),p95:Number(z(.95).toFixed(3)),max:Number(A[A.length-1].toFixed(3)),drawP95:Number(z(.95).toFixed(3)),drawMax:Number(A[A.length-1].toFixed(3))}),d.push(...A)}o.setChapter(M),d.sort((T,A)=>T-A);let D=T=>d[Math.min(d.length-1,Math.floor(d.length*T))];return{value:Number(D(.95).toFixed(3)),p50:Number(D(.5).toFixed(3)),p95:Number(D(.95).toFixed(3)),max:Number(d[d.length-1].toFixed(3)),drawP95:Number(D(.95).toFixed(3)),drawMax:Number(d[d.length-1].toFixed(3)),frames:d.length,chapters:h,canvas:[t.width,t.height],dpr:E,renderer:o.renderer}},o.sampleIdle=(c=5e3)=>new Promise(i=>{let h=[],d=0,M=performance.now()+c,D=T=>{if(d>0&&h.push(T-d),d=T,T<M)requestAnimationFrame(D);else{h.sort((z,_)=>z-_);let A=z=>h[Math.min(h.length-1,Math.floor(h.length*z))];i({samples:h.length,over33:h.filter(z=>z>33).length,over50:h.filter(z=>z>50).length,max:h.length>0?h[h.length-1]:0,p95:h.length>0?A(.95):0})}};requestAnimationFrame(D)});for(let c of document.querySelectorAll("[data-plate]"))c.innerHTML="";o.interactiveMs=Number(performance.now().toFixed(3)),o.ready=!0}async function at(){let e;try{e=await(await fetch(new URL("content/record.json",document.baseURI).href)).json()}catch(t){o.error=String(t),ne&&(ne.hidden=!1);return}if(ot(e),!G.classList.contains("gl")){W(e,"no-webgl2");return}try{_e(e)}catch(t){o.error=String(t?.message??t),W(e,`boot-failed: ${o.error}`)}}at();
