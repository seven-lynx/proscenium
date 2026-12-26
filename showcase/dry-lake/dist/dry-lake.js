var O=e=>{throw new TypeError(e)},ne=e=>((e===null||typeof e!="object"||Array.isArray(e))&&O("object"),e),fe=e=>((typeof e!="number"||!Number.isFinite(e))&&O("number"),e),le=e=>{let t=fe(e);return t<0&&O("nonnegative"),t},re=e=>(typeof e!="boolean"&&O("boolean"),e),oe=e=>((typeof e!="string"||e.trim()==="")&&O("string"),e),_e=(e,t,n)=>Math.min(n,Math.max(t,e));var Le=["no-preference","more","less"],$e=["none","active"],Ie=["slow-2g","2g","3g","4g"];var it=Object.freeze(["reducedMotion","reducedTransparency","contrast","forcedColors","saveData","deviceMemoryGB","hardwareConcurrency","battery","connection"]);function de(e={}){let t=ne(e),n=(f,m=!1)=>t[f]===void 0?m:re(t[f]),o=t.contrast===void 0?"no-preference":oe(t.contrast);Le.includes(o)||O("contrast");let r="none";t.forcedColors!==void 0&&(typeof t.forcedColors=="boolean"?r=t.forcedColors?"active":"none":(r=oe(t.forcedColors),$e.includes(r)||O("forcedColors")));let c=null;if(t.battery!==void 0&&t.battery!==null){let f=ne(t.battery);c={charging:f.charging===void 0?!1:re(f.charging),level:f.level===void 0?1:_e(fe(f.level),0,1)}}let u=null;if(t.connection!==void 0&&t.connection!==null){let f=ne(t.connection),m=f.effectiveType===void 0?"4g":oe(f.effectiveType);Ie.includes(m)||O("effectiveType"),u={effectiveType:m,saveData:f.saveData===void 0?!1:re(f.saveData)}}return{reducedMotion:n("reducedMotion"),reducedTransparency:n("reducedTransparency"),contrast:o,forcedColors:r,saveData:n("saveData"),deviceMemoryGB:t.deviceMemoryGB===void 0?0:le(t.deviceMemoryGB),hardwareConcurrency:t.hardwareConcurrency===void 0?0:Math.floor(le(t.hardwareConcurrency)),battery:c,connection:u}}var q=e=>new TypeError(e),X=e=>typeof e=="number"&&Number.isFinite(e),Ne=e=>Math.min(1,Math.max(0,e));function pe(e,t){if(!e||typeof e!="object")throw q(`${t} must be an object with x, y and z`);if(!X(e.x)||!X(e.y)||!X(e.z))throw q(`${t} must carry finite x, y and z`);return{x:e.x,y:e.y,z:e.z}}var ie={linear:e=>e,smooth:e=>e*e*(3-2*e)};function Oe(e){if(e===void 0)return ie.linear;if(typeof e=="function")return e;if(typeof e=="string"&&ie[e])return ie[e];throw q('createCameraPath: key ease must be "linear", "smooth" or a function')}var H=(e,t,n)=>e+(t-e)*n;function qe(e,t,n){return{position:{x:H(e.position.x,t.position.x,n),y:H(e.position.y,t.position.y,n),z:H(e.position.z,t.position.z,n)},target:{x:H(e.target.x,t.target.x,n),y:H(e.target.y,t.target.y,n),z:H(e.target.z,t.target.z,n)}}}function he(e,t={}){if(!Array.isArray(e)||e.length===0)throw q("createCameraPath: keys must be a non-empty array");if(t===null||typeof t!="object")throw q("createCameraPath: options must be an object");let n=!!t.loop,o=e.map((u,f)=>{if(!u||typeof u!="object")throw q(`createCameraPath: key ${f} must be an object`);if(!X(u.at)||u.at<0)throw q(`createCameraPath: key ${f} at must be a finite number >= 0`);return{at:u.at,position:pe(u.position,`createCameraPath: key ${f} position`),target:u.target===void 0?{x:0,y:0,z:0}:pe(u.target,`createCameraPath: key ${f} target`),ease:Oe(u.ease)}}).sort((u,f)=>u.at-f.at),r=o[o.length-1].at;function c(u=0){if(!X(u))throw q("createCameraPath sample: time must be a finite number");let f=u;n&&r>0?f=(f%r+r)%r:f=Math.min(r,Math.max(0,f));let m=0;for(;m<o.length-1&&o[m+1].at<=f;)m+=1;let p=o[m],T=o[Math.min(m+1,o.length-1)],B=T.at-p.at,N=B>0?Ne((f-p.at)/B):0,P=qe(p,T,p.ease(N));return{position:P.position,target:P.target,at:f}}return{duration:r,loop:n,sample:c}}var V=e=>new TypeError(e),je=e=>typeof e=="number"&&Number.isFinite(e),Fe=(e,t,n)=>Math.min(n,Math.max(t,e));function ke(e,t){if(!je(e))throw V(`${t} must be a finite number`);return e}function Z(e,t,n,o){return ke(e,o),Fe(e,t,n)}function me(e,t){if(typeof e!="boolean")throw V(`${t} must be a boolean`);return e}function He(e,t){if(e===null||typeof e!="object"||Array.isArray(e))throw V(`${t}: options must be an object`);return e}function ge(e={}){let t=He(e,"probeSettings"),n=t.intensity===void 0?1:Z(t.intensity,0,4,"probeSettings: intensity"),o=t.roughness===void 0?.5:Z(t.roughness,0,1,"probeSettings: roughness"),r=t.resolution===void 0?256:Z(t.resolution,16,1024,"probeSettings: resolution"),c=t.near===void 0?.1:Z(t.near,0,1e3,"probeSettings: near"),u=t.far===void 0?100:Z(t.far,0,1e4,"probeSettings: far");if(u<=c)throw V("probeSettings: far must be greater than near");let f=t.capture===void 0?!0:me(t.capture,"probeSettings: capture"),m=t.update===void 0?!0:me(t.update,"probeSettings: update");return{intensity:n,roughness:o,resolution:r,near:c,far:u,capture:f,update:m}}var Ue={high:{steps:64,epsilon:.001,maxDistance:64,resolutionScale:1},medium:{steps:40,epsilon:.002,maxDistance:48,resolutionScale:.75},low:{steps:20,epsilon:.004,maxDistance:32,resolutionScale:.5}};function Ye(e){let t=typeof e=="string"?e:e?.quality??e?.tier;return t==="medium"||t==="low"?t:t==="static"||t==="paused"||t==="unavailable"?"low":"high"}function be(e="high"){let t=Ye(e),{steps:n,epsilon:o,maxDistance:r,resolutionScale:c}=Ue[t];return{quality:t,steps:n,epsilon:o,maxDistance:r,resolutionScale:c,enabled:!0}}var ut=String.raw`// Proscenium SDF raymarch helper - MIT License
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
}`;var ft=Math.PI*(3-Math.sqrt(5)),Ge={high:{taps:16,blurTaps:8,radius:.75,resolutionScale:.5},medium:{taps:8,blurTaps:4,radius:.6,resolutionScale:.375},low:{taps:4,blurTaps:2,radius:.45,resolutionScale:.25}};function We(e){let t=typeof e=="string"?e:e?.quality??e?.tier;return t==="medium"||t==="low"?t:t==="static"||t==="paused"||t==="unavailable"?"low":"high"}function ye(e="high"){let t=We(e),{taps:n,blurTaps:o,radius:r,resolutionScale:c}=Ge[t];return{quality:t,taps:n,blurTaps:o,radius:r,resolutionScale:c,enabled:!0}}var dt=String.raw`// Proscenium ambient occlusion helper - MIT License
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
}`;var Xe=Object.freeze(["high","mid","low"]),ae=/swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|warp/i;function xe({renderer:e="",maxTexture:t=16384,dpr:n=1}={}){return!e||ae.test(e)?"none":!(t>=4096)||!(n>0)||n>2?"low":"high"}function ve(e="high"){let t=Xe.includes(e)?e:"low",n=be(t==="high"?"high":t==="mid"?"medium":"low"),o=ye(t==="high"?"high":t==="mid"?"medium":"low");return{tier:t,steps:t==="high"?96:t==="mid"?64:40,epsilon:n.epsilon,maxDistance:n.maxDistance,aoTaps:o.taps??0,shadow:t==="high",grain:t==="high",passes:1,dprCap:t==="high"?1.75:t==="mid"?1.5:1.25}}var y=.001,Ze=[.969,.961,.937];function Ke(e){let t=e.yaw*Math.PI/180,n=e.pitch*Math.PI/180,o=e.target??[0,0,0];return[o[0]+Math.sin(t)*Math.cos(n)*e.distance,o[1]+Math.sin(n)*e.distance,o[2]+Math.cos(t)*Math.cos(n)*e.distance]}var Re=Object.freeze({front:Object.freeze({yaw:35,pitch:0,distance:1.35,target:[0,0,0]}),side:Object.freeze({yaw:90,pitch:0,distance:1.35,target:[0,0,0]}),"three-quarter":Object.freeze({yaw:-35,pitch:12,distance:1.45,target:[0,0,0]}),rear:Object.freeze({yaw:180,pitch:8,distance:1.35,target:[0,0,0]}),top:Object.freeze({yaw:0,pitch:89,distance:1.55,target:[0,0,0],rotX:Math.PI/2})});function ce(e){let t=e.height*y/2-e.bezel*y/2-10*y,n=e.width*y/2-35*y,o=-e.height*y/2+e.travel*y/2,r=(c,u,f,m,p)=>({at:c,position:we(Ke({yaw:u,pitch:f,distance:m,target:p})),target:we(p)});return he([r(0,-35,0,1.4,[0,0,0]),r(.2,0,0,1.55,[0,0,0]),r(.42,6,2,.62,[0,t,e.depth*y/2]),r(.62,12,3,.6,[-.05,-.1,e.depth*y/2]),r(.78,18,2,.62,[n,o+.06,e.depth*y/2]),r(1,-35,0,1.9,[0,0,0])])}function we([e,t,n]){return{x:e,y:t,z:n}}function Ve(e){return`#version 300 es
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

const vec3 PAPER = vec3(${Ze.map(t=>t.toFixed(4)).join(", ")});
const vec3 IRON = vec3(0.16, 0.165, 0.162);
const vec3 PATCH = vec3(0.105, 0.085, 0.072);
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
float sdCylZ(vec3 p, float halfDepth, float radius) {
  vec2 d = vec2(length(p.xy) - radius, abs(p.z) - halfDepth);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}
float sdTorusZ(vec3 p, float major, float minor) {
  vec2 q = vec2(length(p.xy) - major, p.z);
  return length(q) - minor;
}
vec2 opU(vec2 a, vec2 b) { return a.x < b.x ? a : b; }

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
  // The scale slot is a shallow subtraction on the face, not a hole through the body.
  float slot = sdBox(p - vec3(-halfWidth + 0.024, -0.10, halfDepth), vec3(0.009, 0.15, 0.0016));
  res.x = max(res.x, -slot);

  // The bezel ring: an outer cylinder minus an inner one, 22 mm proud of the face.
  vec3 bezel = p - vec3(0.0, u_bezelY, halfDepth + 0.011);
  float ring = max(sdCylZ(bezel, 0.011, 0.084), -sdCylZ(bezel, 0.016, 0.074));
  res = opU(res, vec2(ring, 4.0));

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
  res = opU(res, vec2(sdCylY(p - vec3(0.145, -0.160, 0.004), 0.120, 0.004), 5.0));

  // Three patches where the coat has lifted, at the sizes the condition table prints.
  res = opU(res, vec2(sdBox(p - u_patchA, vec3(0.0205, 0.0095, 0.0008)), 4.0));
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
    float key = max(dot(n, light), 0.0);
    float fill = u_fill * (0.5 + 0.5 * n.y);
    vec3 albedo = material > 4.5 ? BRASS : material > 3.5 ? PATCH : material > 1.5 ? DIAL : IRON;
    colour = albedo * (0.55 + 0.55 * key + fill);
    if (material > 1.5 && material < 2.5) {
      colour = mix(colour, PAPER, 0.75);
      float angle = atan(p.y - u_bezelY, p.x) / 6.2831853 + 0.5;
      float radius = length(p.xy - vec2(0.0, u_bezelY));
      float tick = step(0.86, fract(angle * 30.0)) * step(0.052, radius) * step(radius, 0.070);
      colour = mix(colour, DIAL * 0.25, tick * 0.8);
      vec3 halfDir = normalize(light + (-ray));
      colour += vec3(0.30) * pow(max(dot(n, halfDir), 0.0), 64.0);
    }
#if SHADOW
    colour *= shadowAt(p + n * 0.002, light);
#endif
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
}`}function Se(e,t,n,o){let r=e.createShader(t);return e.shaderSource(r,n),e.compileShader(r),e.getShaderParameter(r,e.COMPILE_STATUS)?r:(o(String(e.getShaderInfoLog(r)||"shader compile failed")),e.deleteShader(r),null)}function Qe(e,t,n,o){let r=Se(e,e.VERTEX_SHADER,t,o),c=Se(e,e.FRAGMENT_SHADER,n,o);if(!r||!c)return null;let u=e.createProgram();return e.attachShader(u,r),e.attachShader(u,c),e.linkProgram(u),e.deleteShader(r),e.deleteShader(c),e.getProgramParameter(u,e.LINK_STATUS)?u:(o(String(e.getProgramInfoLog(u)||"program link failed")),e.deleteProgram(u),null)}var Je=`#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;function Ce(e,{record:t,tier:n="high",onError:o=()=>{}}={}){let r=ve(n),c=Qe(e,Je,Ve(r),o);if(!c)return null;let u=e.createBuffer();e.bindBuffer(e.ARRAY_BUFFER,u),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW);let f=e.getAttribLocation(c,"a_pos");e.enableVertexAttribArray(f),e.vertexAttribPointer(f,2,e.FLOAT,!1,0,0);let m=["res","rect","eye","target","light","fill","near","far","fov","exam","dim","patchA","patchB","patchC","bezelY","rotX"],p={};for(let b of m)p[b]=e.getUniformLocation(c,`u_${b}`);let T=(ge({tier:r.tier==="high"?"high":r.tier==="mid"?"medium":"low"}).intensity??1)*.22,B=t.height*y/2-t.bezel*y/2-10*y,N=t.width*y/2-35*y,P=-(t.height*y)/2+t.travel*y/2,_=[-.0559,B+.0559,t.depth*y/2+.0228],s=[-.0559,B-.0559,t.depth*y/2+.0228],g=[N,-(t.height*y)/2+.045,t.depth*y/2+.0268],x=[t.width*y,t.height*y,t.depth*y];function A(b,w){e.uniform2f(p.res,e.drawingBufferWidth,e.drawingBufferHeight),e.uniform4f(p.rect,b.x,b.y,b.w,b.h),e.uniform3f(p.eye,w.eye[0],w.eye[1],w.eye[2]),e.uniform3f(p.target,w.target[0],w.target[1],w.target[2]),e.uniform3f(p.light,.42,.52,.74),e.uniform1f(p.fill,T),e.uniform1f(p.near,.05),e.uniform1f(p.far,40),e.uniform1f(p.fov,28),e.uniform1f(p.exam,0),e.uniform3f(p.dim,x[0],x[1],x[2]),e.uniform3f(p.patchA,_[0],_[1],_[2]),e.uniform3f(p.patchB,s[0],s[1],s[2]),e.uniform3f(p.patchC,g[0],g[1],g[2]),e.uniform1f(p.bezelY,B),e.uniform1f(p.rotX,w.rotX??0)}function v(b,w){e.enable(e.SCISSOR_TEST),e.scissor(Math.round(b.x),Math.round(b.y),Math.round(b.w),Math.round(b.h)),w(),e.disable(e.SCISSOR_TEST)}function I({rect:b,view:w}){e.useProgram(c),A(b,w),v(b,()=>e.drawArrays(e.TRIANGLES,0,3))}function F(b,w){let M=ce(t).sample(w);e.useProgram(c),A(b,{eye:[M.position.x,M.position.y,M.position.z],target:[M.target.x,M.target.y,M.target.z]}),e.uniform1f(p.exam,1),v(b,()=>e.drawArrays(e.TRIANGLES,0,3))}function G(b,w,M,K){let L=b.eye,k=b.target,W=Me([k[0]-L[0],k[1]-L[1],k[2]-L[2]]),l=Math.abs(W[1])>.98?[0,0,-1]:[0,1,0],a=Me(Ae(W,l)),d=Ae(a,W),h=[w[0]-L[0],w[1]-L[1],w[2]-L[2]],S=se(h,W);if(S<=0)return null;let E=M/K,R=Math.tan(28*Math.PI/360),C=se(h,a)/(S*R*E),D=se(h,d)/(S*R);return{x:(C*.5+.5)*M,y:(1-(D*.5+.5))*K}}return{plan:r,draw:I,drawExamination:F,project:G,dispose(){e.deleteProgram(c),e.deleteBuffer(u)}}}function Me(e){let t=Math.hypot(e[0],e[1],e[2])||1;return[e[0]/t,e[1]/t,e[2]/t]}function Ae(e,t){return[e[1]*t[2]-e[2]*t[1],e[2]*t[0]-e[0]*t[2],e[0]*t[1]-e[1]*t[0]]}function se(e,t){return e[0]*t[0]+e[1]*t[1]+e[2]*t[2]}function Te({top:e,height:t,scrollY:n,viewport:o}){let r=n+o*.5,c=Math.max(1,t-o),u=Math.min(1,Math.max(0,(r-e)/c));return{active:r>=e&&r<=e+t,p:u}}function et(e,t={A:.34,B:.56,C:.72}){return Object.entries(t).map(([n,o])=>({id:n,on:e>=o}))}function Pe(){return{p:.2,chips:et(1)}}function Ee(e){let n=e.height*.001/2-e.bezel*.001/2-.01;return{A:[-.0559,n+.0559,e.depth*.001/2+.0228],B:[-.0559,n-.0559,e.depth*.001/2+.0228],C:[e.width*.001/2-35*.001,-(e.height*.001)/2+.045,e.depth*.001/2+.0268]}}var Y=document.documentElement,Q=document.getElementById("stage"),De=document.getElementById("live"),J=document.getElementById("pause"),ee=document.getElementById("failure"),z=["lot","provenance","condition","measurements","sale"],ue=["Lot","Provenance","Condition","Measurements","Sale"],i={canvasCreated:!1,renderer:"",tier:"none",reducedMotion:!1,fallback:"",firstFrameMs:0,frames:0,draws:0,chapter:0,ready:!1,paused:!1,error:""};window.__DL__=i;var j=Y.getAttribute("data-reduced-motion")==="true"||typeof window.matchMedia=="function"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;i.reducedMotion=j;var tt=de({reducedMotion:j,contrast:"no-preference",forcedColors:!1});i.prefs=tt;function nt(e){let t={provenance:e.provenance.map(n=>[n.date,n.holder,n.change]),condition:e.condition.map(n=>[n.mark,n.part,n.state,n.size]),measurements:e.measurements.map(n=>[n.label,n.value,n.unit,n.instrument]),sale:e.sale.map(n=>[n.label,n.value])};for(let[n,o]of Object.entries(t)){let c=document.querySelector(`table[data-table="${n}"]`)?.querySelector("tbody");c&&c.replaceChildren(...o.map(u=>{let f=document.createElement("tr");return u.forEach((m,p)=>{let T=document.createElement(p===0?"th":"td");p===0&&T.setAttribute("scope","row"),p>0&&/^[\d,.]+$/.test(String(m))&&(T.className="value"),(p===2||n==="sale"&&p===1)&&(T.className="value"),T.textContent=String(m),f.appendChild(T)}),f}))}}function ze(e,t="front",n={w:420,h:560}){let o=e.width,r=e.height,c=e.depth,u=e.bezel,f=e.dial,m=e.bore,p=e.travel,T=t==="side",B=t==="top",N=18,P=(n.w-N*2)/(T?c+60:o+40),_=(n.h-N*2)/(B?o+40:r+40),s=Math.min(P,_),g=n.w/2,x=n.h/2,A=(I,F,G,b)=>`<rect x="${I}" y="${F}" width="${G}" height="${b}" />`,v=[];return B?(v.push(A(g-o*s/2,x-c*s/2,o*s,c*s)),v.push(`<circle cx="${g}" cy="${x+c*s/2-30*s}" r="${u/2*s}" />`),v.push(`<circle cx="${g}" cy="${x+c*s/2-30*s}" r="${f/2*s}" />`),v.push(`<circle cx="${g+(o/2-35)*s}" cy="${x+c*s/2-60*s}" r="${m/2*s}" />`)):T?(v.push(A(g-c*s/2,x-r*s/2,c*s,r*s)),v.push(A(g+c*s/2,x-r*s/2+30*s,22*s,u*s)),v.push(A(g+c*s/2,x+r*s/2-(p+60)*s,m*s,p*s))):(v.push(A(g-o*s/2,x-r*s/2,o*s,r*s)),v.push(`<circle cx="${g}" cy="${x-(r/2-u/2-10)*s}" r="${u/2*s}" />`),v.push(`<circle cx="${g}" cy="${x-(r/2-u/2-10)*s}" r="${f/2*s}" />`),v.push(A(g+(o/2-35-m/2)*s,x+(r/2-p-60)*s,m*s,p*s)),v.push(A(g-(o/2-30)*s,x-(r/2-30)*s,60*s,34*s)),v.push(A(g+(o/2-60)*s,x-(r/2-30)*s,60*s,34*s))),`<svg viewBox="0 0 ${n.w} ${n.h}" role="presentation" focusable="false" fill="none" stroke="#1B1D1E" stroke-width="1.4">${v.join("")}</svg>`}function U(e,t){i.fallback=t,Y.classList.remove("gl"),Y.classList.add("no-gl");let n=[...document.querySelectorAll("[data-plate]")];for(let r of n){let c=r.getBoundingClientRect();r.innerHTML=ze(e,r.getAttribute("data-view")??"front",{w:Math.max(120,Math.round(c.width)),h:Math.max(120,Math.round(c.height))})}let o=document.querySelector(".moment-frame");if(o){let r=document.createElement("div");r.style.cssText="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;",r.innerHTML=ze(e,"three-quarter",{w:Math.round(innerWidth),h:Math.round(innerHeight)}),o.prepend(r)}for(let r of document.querySelectorAll(".chip"))r.setAttribute("data-on","true");Be(),i.state=()=>({chapter:i.chapter,progress:0,canvas:[0,0],dpr:1,tier:i.tier,draws:0,paused:i.paused,renderer:i.renderer}),i.setChapter=r=>{let c=z[Math.max(0,Math.min(z.length-1,Number(r)||0))],u=document.getElementById(c);return u&&window.scrollTo({top:u.getBoundingClientRect().top+window.scrollY,behavior:"instant"}),i.chapter=z.indexOf(c),i.state()},i.setExamination=(r=.5)=>{let c=document.getElementById("moment");if(!c)return i.state();let u=c.getBoundingClientRect(),f=u.top+window.scrollY,m=Math.max(1,u.height-innerHeight),p=f+Math.max(0,Math.min(1,Number(r)||0))*m-innerHeight/2;return window.scrollTo({top:Math.max(0,p),behavior:"instant"}),{...i.state(),p:Number(r)}},i.settle=()=>i.state(),i.targets=()=>[...document.querySelectorAll(".skip, .contents a, .rail a, button, summary, .out a")].filter(r=>r.getBoundingClientRect().width>0).map(r=>{let c=r.getBoundingClientRect();return{name:r.id||r.textContent.trim().slice(0,32),w:Math.round(c.width),h:Math.round(c.height),ok:c.width>=44&&c.height>=44}}),i.firstFrameMs=i.firstFrameMs||Number(performance.now().toFixed(3)),i.ready=!0}function Be(){let e=z.map(c=>{let u=document.getElementById(c);return u?u.getBoundingClientRect().top+window.scrollY:0}),t=[...document.querySelectorAll(".rail a")],n=document.getElementById("rail-foot"),o=-1,r=()=>{let c=window.scrollY+innerHeight*.4,u=0;for(let f=0;f<e.length;f+=1)c>=e[f]&&(u=f);u!==o&&(o=u,Y.setAttribute("data-chapter",String(u)),t.forEach((f,m)=>f.setAttribute("aria-current",m===u?"true":"false")),n&&(n.textContent=`0${u+1} / 05 ${ue[u]}`))};r(),window.addEventListener("scroll",r,{passive:!0}),window.addEventListener("resize",r,{passive:!0})}function rt(e){let t=document.createElement("canvas");t.setAttribute("aria-hidden","true"),Q.appendChild(t);let n={alpha:!1,antialias:!1,depth:!1,stencil:!1,powerPreference:"high-performance",preserveDrawingBuffer:!1},o=t.getContext("webgl2",n);if(!o){U(e,"no-webgl2");return}i.canvasCreated=!0;let r=o.getExtension("WEBGL_debug_renderer_info");i.renderer=String(r?o.getParameter(r.UNMASKED_RENDERER_WEBGL):o.getParameter(o.RENDERER));let c=xe({renderer:i.renderer,maxTexture:o.getParameter(o.MAX_TEXTURE_SIZE),dpr:window.devicePixelRatio||1});if(i.tier=c,c==="none"||ae.test(i.renderer)){U(e,"software-gl");return}let u=performance.now(),f=Ce(o,{record:e,tier:c,onError:l=>{i.error=l}});if(i.compileMs=Number((performance.now()-u).toFixed(3)),!f){U(e,`no-program: ${i.error}`);return}let m=[...document.querySelectorAll("[data-plate]")].map(l=>({node:l,view:l.getAttribute("data-view")??"front"})),p=document.getElementById("moment"),T=[...document.querySelectorAll(".chip")],B=ce(e),N=Ee(e),P=1,_=1,s=1,g=!1,x=0,A=-1,v="",I=new Set;function F(){_=Math.max(1,Q.clientWidth),s=Math.max(1,Q.clientHeight),P=Math.min(window.devicePixelRatio||1,f.plan.dprCap);let l=Math.max(1,Math.round(_*P)),a=Math.max(1,Math.round(s*P));(t.width!==l||t.height!==a)&&(t.width=l,t.height=a),o.viewport(0,0,t.width,t.height)}function G(l){let a=l.getBoundingClientRect();return a.width<=0||a.height<=0||a.bottom<0||a.top>s?null:{x:a.left*P,y:(s-a.bottom)*P,w:a.width*P,h:a.height*P,css:{left:a.left,top:a.top,w:a.width,h:a.height}}}function b(){if(!p)return{active:!1,p:0};let l=p.getBoundingClientRect();return Te({top:l.top+window.scrollY,height:l.height,scrollY:window.scrollY,viewport:s})}function w(l,a){let d=N[l.getAttribute("data-chip")];if(!d)return!1;let h=f.project({eye:[a.position.x,a.position.y,a.position.z],target:[a.target.x,a.target.y,a.target.z]},d,_,s);return!h||h.x<8||h.x>_-8||h.y<8||h.y>s-8?!1:(l.style.left=`${Math.round(Math.min(_-140,Math.max(12,h.x)))}px`,l.style.top=`${Math.round(Math.min(s-48,Math.max(12,h.y)))}px`,!0)}function M(){if(g)return;o.clearColor(.969,.961,.937,1),o.clear(o.COLOR_BUFFER_BIT);let l=b();if(l.active){let a=j?Pe():null,d=a?a.p:l.p;f.drawExamination({x:0,y:0,w:t.width,h:t.height},d);let h=B.sample(d);for(let S of T){let E=Number(S.getAttribute("data-show")??1),C=(a?!0:d>=E)?w(S,h):!1;S.setAttribute("data-on",C?"true":"false")}i.draws+=1,i.frames=i.draws,j&&(I.add(l.active?"exam":`chapter:${i.chapter}`),i.staticFrames=I.size);return}for(let a of m){let d=G(a.node);if(!d)continue;let h=Re[a.view];f.draw({rect:d,view:{eye:K(h),target:h.target,rotX:h.rotX??0}})}i.draws+=1,i.frames=i.draws,j&&(I.add(`chapter:${i.chapter}`),i.staticFrames=I.size)}function K(l){let a=l.yaw*Math.PI/180,d=l.pitch*Math.PI/180;return[l.target[0]+Math.sin(a)*Math.cos(d)*l.distance,l.target[1]+Math.sin(d)*l.distance,l.target[2]+Math.cos(a)*Math.cos(d)*l.distance]}function L(){if(!g){if(j){let a=b().active?"exam":`chapter:${A}`;if(a===v)return;v=a,M();return}x||(x=requestAnimationFrame(()=>{x=0,M()}))}}function k(){if(g)return;let l=window.scrollY+s*.4,a=0;for(let d=0;d<z.length;d+=1){let h=document.getElementById(z[d]);h&&l>=h.getBoundingClientRect().top+window.scrollY&&(a=d)}if(a!==A){A=a,i.chapter=a,Y.setAttribute("data-chapter",String(a)),document.querySelectorAll(".rail a").forEach((S,E)=>S.setAttribute("aria-current",E===a?"true":"false"));let h=document.getElementById("rail-foot");h&&(h.textContent=`0${a+1} / 05 ${ue[a]}`)}L()}J?.addEventListener("click",()=>{g=!g,i.paused=g,J.setAttribute("aria-pressed",g?"true":"false"),J.textContent=g?"Plates paused":"Pause plates",J.setAttribute("aria-label",g?"Plates paused":"Pause plates"),g||L()}),document.addEventListener("click",l=>{let a=l.target instanceof Element?l.target.closest('a[href^="#"]'):null;if(!a)return;let d=String(a.getAttribute("href")??"").slice(1);if(!z.includes(d))return;l.preventDefault();let h=document.getElementById(d);if(!h)return;window.scrollTo({top:h.getBoundingClientRect().top+window.scrollY,behavior:j?"auto":"smooth"});let S=h.querySelector("h1, h2");S&&S.focus({preventScroll:!0}),De&&(De.textContent=`Lot 1184, ${ue[z.indexOf(d)]}`)}),t.addEventListener("webglcontextlost",l=>{l.preventDefault(),U(e,"context-lost"),ee&&(ee.hidden=!1)}),document.getElementById("reload")?.addEventListener("click",()=>window.location.reload()),new ResizeObserver(()=>{F(),L()}).observe(Q),window.addEventListener("scroll",k,{passive:!0}),window.visualViewport?.addEventListener("resize",()=>{F(),L()},{passive:!0}),F(),M(),v=j?"chapter:0":"",t.classList.add("on"),i.chapter=0,Be(),i.state=()=>({chapter:i.chapter,progress:b().p,canvas:[t.width,t.height],dpr:P,tier:i.tier,draws:i.draws,paused:g,renderer:i.renderer,shimmer:0,tilt:0}),i.setChapter=l=>{let a=z[Math.max(0,Math.min(z.length-1,Number(l)||0))],d=document.getElementById(a);return d&&window.scrollTo({top:d.getBoundingClientRect().top+window.scrollY,behavior:"instant"}),i.chapter=z.indexOf(a),A=i.chapter,M(),i.state()},i.setExamination=(l=.5)=>{if(!p)return i.state();let a=p.getBoundingClientRect(),d=a.top+window.scrollY,h=Math.max(1,a.height-s),S=d+Math.max(0,Math.min(1,Number(l)||0))*h-s/2;return window.scrollTo({top:Math.max(0,S),behavior:"instant"}),k(),{...i.state(),p:b().p}},i.settle=()=>(x=0,M(),i.frames=i.draws,i.state()),i.plates=()=>m.map(l=>{let a=l.node.getBoundingClientRect();return{view:l.view,x:Math.round(a.left),y:Math.round(a.top),w:Math.round(a.width),h:Math.round(a.height)}}),i.targets=()=>[...document.querySelectorAll(".skip, .contents a, .rail a, button, summary, .out a")].filter(l=>l.getBoundingClientRect().width>0).map(l=>{let a=l.getBoundingClientRect();return{name:l.id||l.textContent.trim().slice(0,32),w:Math.round(a.width),h:Math.round(a.height),ok:a.width>=44&&a.height>=44}}),i.posters=()=>I.size,i.measureChapters=(l=60,a=10)=>{let d=[],h=[],S=i.chapter;for(let R=0;R<z.length;R+=1){i.setChapter(R);for(let $=0;$<a;$+=1)M();let C=[];for(let $=0;$<l;$+=1){let te=performance.now();M(),o.finish(),C.push(performance.now()-te)}C.sort(($,te)=>$-te);let D=$=>C[Math.min(C.length-1,Math.floor(C.length*$))];d.push({chapter:R,p50:Number(D(.5).toFixed(3)),p95:Number(D(.95).toFixed(3)),max:Number(C[C.length-1].toFixed(3))}),h.push(...C)}i.setChapter(S),h.sort((R,C)=>R-C);let E=R=>h[Math.min(h.length-1,Math.floor(h.length*R))];return{value:Number(E(.95).toFixed(3)),p50:Number(E(.5).toFixed(3)),p95:Number(E(.95).toFixed(3)),max:Number(h[h.length-1].toFixed(3)),frames:h.length,chapters:d,canvas:[t.width,t.height],dpr:P,renderer:i.renderer}},i.sampleIdle=(l=5e3)=>new Promise(a=>{let d=[],h=0,S=performance.now()+l,E=R=>{if(h>0&&d.push(R-h),h=R,R<S)requestAnimationFrame(E);else{d.sort((D,$)=>D-$);let C=D=>d[Math.min(d.length-1,Math.floor(d.length*D))];a({samples:d.length,over33:d.filter(D=>D>33).length,over50:d.filter(D=>D>50).length,max:d.length>0?d[d.length-1]:0,p95:d.length>0?C(.95):0})}};requestAnimationFrame(E)}),i.firstFrameMs=Number(performance.now().toFixed(3)),i.ready=!0}async function ot(){let e;try{e=await(await fetch(new URL("content/record.json",document.baseURI).href)).json()}catch(t){i.error=String(t),ee&&(ee.hidden=!1);return}if(nt(e),!Y.classList.contains("gl")){U(e,"no-webgl2");return}try{rt(e)}catch(t){i.error=String(t?.message??t),U(e,`boot-failed: ${i.error}`)}}ot();
