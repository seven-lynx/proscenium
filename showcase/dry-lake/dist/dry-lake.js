var O=e=>{throw new TypeError(e)},ne=e=>((e===null||typeof e!="object"||Array.isArray(e))&&O("object"),e),fe=e=>((typeof e!="number"||!Number.isFinite(e))&&O("number"),e),le=e=>{let t=fe(e);return t<0&&O("nonnegative"),t},re=e=>(typeof e!="boolean"&&O("boolean"),e),oe=e=>((typeof e!="string"||e.trim()==="")&&O("string"),e),$e=(e,t,n)=>Math.min(n,Math.max(t,e));var Ie=["no-preference","more","less"],Ne=["none","active"],Oe=["slow-2g","2g","3g","4g"];var at=Object.freeze(["reducedMotion","reducedTransparency","contrast","forcedColors","saveData","deviceMemoryGB","hardwareConcurrency","battery","connection"]);function de(e={}){let t=ne(e),n=(l,m=!1)=>t[l]===void 0?m:re(t[l]),r=t.contrast===void 0?"no-preference":oe(t.contrast);Ie.includes(r)||O("contrast");let i="none";t.forcedColors!==void 0&&(typeof t.forcedColors=="boolean"?i=t.forcedColors?"active":"none":(i=oe(t.forcedColors),Ne.includes(i)||O("forcedColors")));let f=null;if(t.battery!==void 0&&t.battery!==null){let l=ne(t.battery);f={charging:l.charging===void 0?!1:re(l.charging),level:l.level===void 0?1:$e(fe(l.level),0,1)}}let u=null;if(t.connection!==void 0&&t.connection!==null){let l=ne(t.connection),m=l.effectiveType===void 0?"4g":oe(l.effectiveType);Oe.includes(m)||O("effectiveType"),u={effectiveType:m,saveData:l.saveData===void 0?!1:re(l.saveData)}}return{reducedMotion:n("reducedMotion"),reducedTransparency:n("reducedTransparency"),contrast:r,forcedColors:i,saveData:n("saveData"),deviceMemoryGB:t.deviceMemoryGB===void 0?0:le(t.deviceMemoryGB),hardwareConcurrency:t.hardwareConcurrency===void 0?0:Math.floor(le(t.hardwareConcurrency)),battery:f,connection:u}}var q=e=>new TypeError(e),X=e=>typeof e=="number"&&Number.isFinite(e),qe=e=>Math.min(1,Math.max(0,e));function pe(e,t){if(!e||typeof e!="object")throw q(`${t} must be an object with x, y and z`);if(!X(e.x)||!X(e.y)||!X(e.z))throw q(`${t} must carry finite x, y and z`);return{x:e.x,y:e.y,z:e.z}}var ie={linear:e=>e,smooth:e=>e*e*(3-2*e)};function Fe(e){if(e===void 0)return ie.linear;if(typeof e=="function")return e;if(typeof e=="string"&&ie[e])return ie[e];throw q('createCameraPath: key ease must be "linear", "smooth" or a function')}var H=(e,t,n)=>e+(t-e)*n;function je(e,t,n){return{position:{x:H(e.position.x,t.position.x,n),y:H(e.position.y,t.position.y,n),z:H(e.position.z,t.position.z,n)},target:{x:H(e.target.x,t.target.x,n),y:H(e.target.y,t.target.y,n),z:H(e.target.z,t.target.z,n)}}}function he(e,t={}){if(!Array.isArray(e)||e.length===0)throw q("createCameraPath: keys must be a non-empty array");if(t===null||typeof t!="object")throw q("createCameraPath: options must be an object");let n=!!t.loop,r=e.map((u,l)=>{if(!u||typeof u!="object")throw q(`createCameraPath: key ${l} must be an object`);if(!X(u.at)||u.at<0)throw q(`createCameraPath: key ${l} at must be a finite number >= 0`);return{at:u.at,position:pe(u.position,`createCameraPath: key ${l} position`),target:u.target===void 0?{x:0,y:0,z:0}:pe(u.target,`createCameraPath: key ${l} target`),ease:Fe(u.ease)}}).sort((u,l)=>u.at-l.at),i=r[r.length-1].at;function f(u=0){if(!X(u))throw q("createCameraPath sample: time must be a finite number");let l=u;n&&i>0?l=(l%i+i)%i:l=Math.min(i,Math.max(0,l));let m=0;for(;m<r.length-1&&r[m+1].at<=l;)m+=1;let h=r[m],P=r[Math.min(m+1,r.length-1)],B=P.at-h.at,N=B>0?qe((l-h.at)/B):0,T=je(h,P,h.ease(N));return{position:T.position,target:T.target,at:l}}return{duration:i,loop:n,sample:f}}var V=e=>new TypeError(e),ke=e=>typeof e=="number"&&Number.isFinite(e),He=(e,t,n)=>Math.min(n,Math.max(t,e));function Ue(e,t){if(!ke(e))throw V(`${t} must be a finite number`);return e}function Z(e,t,n,r){return Ue(e,r),He(e,t,n)}function me(e,t){if(typeof e!="boolean")throw V(`${t} must be a boolean`);return e}function Ye(e,t){if(e===null||typeof e!="object"||Array.isArray(e))throw V(`${t}: options must be an object`);return e}function ge(e={}){let t=Ye(e,"probeSettings"),n=t.intensity===void 0?1:Z(t.intensity,0,4,"probeSettings: intensity"),r=t.roughness===void 0?.5:Z(t.roughness,0,1,"probeSettings: roughness"),i=t.resolution===void 0?256:Z(t.resolution,16,1024,"probeSettings: resolution"),f=t.near===void 0?.1:Z(t.near,0,1e3,"probeSettings: near"),u=t.far===void 0?100:Z(t.far,0,1e4,"probeSettings: far");if(u<=f)throw V("probeSettings: far must be greater than near");let l=t.capture===void 0?!0:me(t.capture,"probeSettings: capture"),m=t.update===void 0?!0:me(t.update,"probeSettings: update");return{intensity:n,roughness:r,resolution:i,near:f,far:u,capture:l,update:m}}var Ge={high:{steps:64,epsilon:.001,maxDistance:64,resolutionScale:1},medium:{steps:40,epsilon:.002,maxDistance:48,resolutionScale:.75},low:{steps:20,epsilon:.004,maxDistance:32,resolutionScale:.5}};function We(e){let t=typeof e=="string"?e:e?.quality??e?.tier;return t==="medium"||t==="low"?t:t==="static"||t==="paused"||t==="unavailable"?"low":"high"}function be(e="high"){let t=We(e),{steps:n,epsilon:r,maxDistance:i,resolutionScale:f}=Ge[t];return{quality:t,steps:n,epsilon:r,maxDistance:i,resolutionScale:f,enabled:!0}}var lt=String.raw`// Proscenium SDF raymarch helper - MIT License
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
}`;var dt=Math.PI*(3-Math.sqrt(5)),Xe={high:{taps:16,blurTaps:8,radius:.75,resolutionScale:.5},medium:{taps:8,blurTaps:4,radius:.6,resolutionScale:.375},low:{taps:4,blurTaps:2,radius:.45,resolutionScale:.25}};function Ze(e){let t=typeof e=="string"?e:e?.quality??e?.tier;return t==="medium"||t==="low"?t:t==="static"||t==="paused"||t==="unavailable"?"low":"high"}function ye(e="high"){let t=Ze(e),{taps:n,blurTaps:r,radius:i,resolutionScale:f}=Xe[t];return{quality:t,taps:n,blurTaps:r,radius:i,resolutionScale:f,enabled:!0}}var pt=String.raw`// Proscenium ambient occlusion helper - MIT License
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
}`;var Ke=Object.freeze(["high","mid","low"]),ae=/swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|warp/i;function xe({renderer:e="",maxTexture:t=16384,dpr:n=1}={}){return!e||ae.test(e)?"none":!(t>=4096)||!(n>0)||n>2?"low":"high"}function ve(e="high"){let t=Ke.includes(e)?e:"low",n=be(t==="high"?"high":t==="mid"?"medium":"low"),r=ye(t==="high"?"high":t==="mid"?"medium":"low");return{tier:t,steps:t==="high"?96:t==="mid"?64:40,epsilon:n.epsilon,maxDistance:n.maxDistance,aoTaps:r.taps??0,shadow:t==="high",grain:t==="high",passes:1,dprCap:t==="high"?1.75:t==="mid"?1.5:1.25}}var y=.001,Ve=[.969,.961,.937];function Qe(e){let t=e.yaw*Math.PI/180,n=e.pitch*Math.PI/180,r=e.target??[0,0,0];return[r[0]+Math.sin(t)*Math.cos(n)*e.distance,r[1]+Math.sin(n)*e.distance,r[2]+Math.cos(t)*Math.cos(n)*e.distance]}var Re=Object.freeze({front:Object.freeze({yaw:35,pitch:0,distance:1.35,target:[0,0,0]}),side:Object.freeze({yaw:90,pitch:0,distance:1.35,target:[0,0,0]}),"three-quarter":Object.freeze({yaw:-35,pitch:12,distance:1.45,target:[0,0,0]}),rear:Object.freeze({yaw:180,pitch:8,distance:1.35,target:[0,0,0]}),top:Object.freeze({yaw:0,pitch:89,distance:1.55,target:[0,0,0],rotX:Math.PI/2})});function ce(e){let t=e.height*y/2-e.bezel*y/2-10*y,n=e.width*y/2-35*y,r=-e.height*y/2+e.travel*y/2,i=(f,u,l,m,h)=>({at:f,position:we(Qe({yaw:u,pitch:l,distance:m,target:h})),target:we(h)});return he([i(0,-35,0,1.4,[0,0,0]),i(.2,0,0,1.55,[0,0,0]),i(.42,6,2,.62,[0,t,e.depth*y/2]),i(.62,12,3,.6,[-.05,-.1,e.depth*y/2]),i(.78,18,2,.62,[n,r+.06,e.depth*y/2]),i(1,-35,0,1.9,[0,0,0])])}function we([e,t,n]){return{x:e,y:t,z:n}}function Je(e){return`#version 300 es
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
}`}function Se(e,t,n,r){let i=e.createShader(t);return e.shaderSource(i,n),e.compileShader(i),e.getShaderParameter(i,e.COMPILE_STATUS)?i:(r(String(e.getShaderInfoLog(i)||"shader compile failed")),e.deleteShader(i),null)}function et(e,t,n,r){let i=Se(e,e.VERTEX_SHADER,t,r),f=Se(e,e.FRAGMENT_SHADER,n,r);if(!i||!f)return null;let u=e.createProgram();return e.attachShader(u,i),e.attachShader(u,f),e.linkProgram(u),e.deleteShader(i),e.deleteShader(f),e.getProgramParameter(u,e.LINK_STATUS)?u:(r(String(e.getProgramInfoLog(u)||"program link failed")),e.deleteProgram(u),null)}var tt=`#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;function Ce(e,{record:t,tier:n="high",onError:r=()=>{}}={}){let i=ve(n),f=et(e,tt,Je(i),r);if(!f)return null;let u=e.createBuffer();e.bindBuffer(e.ARRAY_BUFFER,u),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),e.STATIC_DRAW);let l=e.getAttribLocation(f,"a_pos");e.enableVertexAttribArray(l),e.vertexAttribPointer(l,2,e.FLOAT,!1,0,0);let m=["res","rect","eye","target","light","fill","near","far","fov","exam","dim","patchA","patchB","patchC","bezelY","rotX"],h={};for(let b of m)h[b]=e.getUniformLocation(f,`u_${b}`);let P=(ge({tier:i.tier==="high"?"high":i.tier==="mid"?"medium":"low"}).intensity??1)*.22,B=t.height*y/2-t.bezel*y/2-10*y,N=t.width*y/2-35*y,T=-(t.height*y)/2+t.travel*y/2,L=[-.0559,B+.0559,t.depth*y/2+.0228],s=[-.0559,B-.0559,t.depth*y/2+.0228],g=[N,-(t.height*y)/2+.045,t.depth*y/2+.0268],v=[t.width*y,t.height*y,t.depth*y];function R(b,w){e.uniform2f(h.res,e.drawingBufferWidth,e.drawingBufferHeight),e.uniform4f(h.rect,b.x,b.y,b.w,b.h),e.uniform3f(h.eye,w.eye[0],w.eye[1],w.eye[2]),e.uniform3f(h.target,w.target[0],w.target[1],w.target[2]),e.uniform3f(h.light,.42,.52,.74),e.uniform1f(h.fill,P),e.uniform1f(h.near,.05),e.uniform1f(h.far,40),e.uniform1f(h.fov,28),e.uniform1f(h.exam,0),e.uniform3f(h.dim,v[0],v[1],v[2]),e.uniform3f(h.patchA,L[0],L[1],L[2]),e.uniform3f(h.patchB,s[0],s[1],s[2]),e.uniform3f(h.patchC,g[0],g[1],g[2]),e.uniform1f(h.bezelY,B),e.uniform1f(h.rotX,w.rotX??0)}function x(b,w){e.enable(e.SCISSOR_TEST),e.scissor(Math.round(b.x),Math.round(b.y),Math.round(b.w),Math.round(b.h)),w(),e.disable(e.SCISSOR_TEST)}function I({rect:b,view:w}){e.useProgram(f),R(b,w),x(b,()=>e.drawArrays(e.TRIANGLES,0,3))}function j(b,w){let A=ce(t).sample(w);e.useProgram(f),R(b,{eye:[A.position.x,A.position.y,A.position.z],target:[A.target.x,A.target.y,A.target.z]}),e.uniform1f(h.exam,1),x(b,()=>e.drawArrays(e.TRIANGLES,0,3))}function G(b,w,A,K){let _=b.eye,k=b.target,W=Me([k[0]-_[0],k[1]-_[1],k[2]-_[2]]),c=Math.abs(W[1])>.98?[0,0,-1]:[0,1,0],a=Me(Ae(W,c)),d=Ae(a,W),p=[w[0]-_[0],w[1]-_[1],w[2]-_[2]],S=se(p,W);if(S<=0)return null;let E=A/K,C=Math.tan(28*Math.PI/360),M=se(p,a)/(S*C*E),D=se(p,d)/(S*C);return{x:(M*.5+.5)*A,y:(1-(D*.5+.5))*K}}return{plan:i,draw:I,drawExamination:j,project:G,dispose(){e.deleteProgram(f),e.deleteBuffer(u)}}}function Me(e){let t=Math.hypot(e[0],e[1],e[2])||1;return[e[0]/t,e[1]/t,e[2]/t]}function Ae(e,t){return[e[1]*t[2]-e[2]*t[1],e[2]*t[0]-e[0]*t[2],e[0]*t[1]-e[1]*t[0]]}function se(e,t){return e[0]*t[0]+e[1]*t[1]+e[2]*t[2]}function Pe({top:e,height:t,scrollY:n,viewport:r}){let i=n+r*.5,f=Math.max(1,t-r),u=Math.min(1,Math.max(0,(i-e)/f));return{active:i>=e&&i<=e+t,p:u}}function nt(e,t={A:.34,B:.56,C:.72}){return Object.entries(t).map(([n,r])=>({id:n,on:e>=r}))}function Te(){return{p:.2,chips:nt(1)}}function Ee(e){let n=e.height*.001/2-e.bezel*.001/2-.01;return{A:[-.0559,n+.0559,e.depth*.001/2+.0228],B:[-.0559,n-.0559,e.depth*.001/2+.0228],C:[e.width*.001/2-35*.001,-(e.height*.001)/2+.045,e.depth*.001/2+.0268]}}var Y=document.documentElement,Q=document.getElementById("stage"),De=document.getElementById("live"),J=document.getElementById("pause"),ee=document.getElementById("failure"),z=["lot","provenance","condition","measurements","sale"],ue=["Lot","Provenance","Condition","Measurements","Sale"],o={canvasCreated:!1,renderer:"",tier:"none",reducedMotion:!1,fallback:"",firstFrameMs:0,frames:0,draws:0,chapter:0,ready:!1,paused:!1,error:""};window.__DL__=o;var F=Y.getAttribute("data-reduced-motion")==="true"||typeof window.matchMedia=="function"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;o.reducedMotion=F;var rt=de({reducedMotion:F,contrast:"no-preference",forcedColors:!1});o.prefs=rt;function ot(e){let t={provenance:e.provenance.map(n=>[n.date,n.holder,n.change]),condition:e.condition.map(n=>[n.mark,n.part,n.state,n.size]),measurements:e.measurements.map(n=>[n.label,n.value,n.unit,n.instrument]),sale:e.sale.map(n=>[n.label,n.value])};for(let[n,r]of Object.entries(t)){let f=document.querySelector(`table[data-table="${n}"]`)?.querySelector("tbody");f&&f.replaceChildren(...r.map(u=>{let l=document.createElement("tr");return u.forEach((m,h)=>{let P=document.createElement(h===0?"th":"td");h===0&&P.setAttribute("scope","row"),h>0&&/^[\d,.]+$/.test(String(m))&&(P.className="value"),(h===2||n==="sale"&&h===1)&&(P.className="value"),P.textContent=String(m),l.appendChild(P)}),l}))}}function ze(e,t="front",n={w:420,h:560}){let r=e.width,i=e.height,f=e.depth,u=e.bezel,l=e.dial,m=e.bore,h=e.travel,P=t==="side",B=t==="top",N=18,T=(n.w-N*2)/(P?f+60:r+40),L=(n.h-N*2)/(B?r+40:i+40),s=Math.min(T,L),g=n.w/2,v=n.h/2,R=(I,j,G,b)=>`<rect x="${I}" y="${j}" width="${G}" height="${b}" />`,x=[];return B?(x.push(R(g-r*s/2,v-f*s/2,r*s,f*s)),x.push(`<circle cx="${g}" cy="${v+f*s/2-30*s}" r="${u/2*s}" />`),x.push(`<circle cx="${g}" cy="${v+f*s/2-30*s}" r="${l/2*s}" />`),x.push(`<circle cx="${g+(r/2-35)*s}" cy="${v+f*s/2-60*s}" r="${m/2*s}" />`)):P?(x.push(R(g-f*s/2,v-i*s/2,f*s,i*s)),x.push(R(g+f*s/2,v-i*s/2+30*s,22*s,u*s)),x.push(R(g+f*s/2,v+i*s/2-(h+60)*s,m*s,h*s))):(x.push(R(g-r*s/2,v-i*s/2,r*s,i*s)),x.push(`<circle cx="${g}" cy="${v-(i/2-u/2-10)*s}" r="${u/2*s}" />`),x.push(`<circle cx="${g}" cy="${v-(i/2-u/2-10)*s}" r="${l/2*s}" />`),x.push(R(g+(r/2-35-m/2)*s,v+(i/2-h-60)*s,m*s,h*s)),x.push(R(g-(r/2-30)*s,v-(i/2-30)*s,60*s,34*s)),x.push(R(g+(r/2-60)*s,v-(i/2-30)*s,60*s,34*s))),`<svg viewBox="0 0 ${n.w} ${n.h}" role="presentation" focusable="false" fill="none" stroke="#1B1D1E" stroke-width="1.4">${x.join("")}</svg>`}function Be(e){let t=[...document.querySelectorAll("[data-plate]")];for(let n of t){let r=n.getBoundingClientRect();n.innerHTML=ze(e,n.getAttribute("data-view")??"front",{w:Math.max(120,Math.round(r.width)),h:Math.max(120,Math.round(r.height))})}return t.length}function U(e,t){o.fallback=t,Y.classList.remove("gl"),Y.classList.add("no-gl"),Be(e);let n=document.querySelector(".moment-frame");if(n){let r=document.createElement("div");r.style.cssText="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;",r.innerHTML=ze(e,"three-quarter",{w:Math.round(innerWidth),h:Math.round(innerHeight)}),n.prepend(r)}for(let r of document.querySelectorAll(".chip"))r.setAttribute("data-on","true");Le(),o.state=()=>({chapter:o.chapter,progress:0,canvas:[0,0],dpr:1,tier:o.tier,draws:0,paused:o.paused,renderer:o.renderer}),o.setChapter=r=>{let i=z[Math.max(0,Math.min(z.length-1,Number(r)||0))],f=document.getElementById(i);return f&&window.scrollTo({top:f.getBoundingClientRect().top+window.scrollY,behavior:"instant"}),o.chapter=z.indexOf(i),o.state()},o.setExamination=(r=.5)=>{let i=document.getElementById("moment");if(!i)return o.state();let f=i.getBoundingClientRect(),u=f.top+window.scrollY,l=Math.max(1,f.height-innerHeight),m=u+Math.max(0,Math.min(1,Number(r)||0))*l-innerHeight/2;return window.scrollTo({top:Math.max(0,m),behavior:"instant"}),{...o.state(),p:Number(r)}},o.settle=()=>o.state(),o.targets=()=>[...document.querySelectorAll(".skip, .contents a, .rail a, button, summary, .out a")].filter(r=>r.getBoundingClientRect().width>0).map(r=>{let i=r.getBoundingClientRect();return{name:r.id||r.textContent.trim().slice(0,32),w:Math.round(i.width),h:Math.round(i.height),ok:i.width>=44&&i.height>=44}}),o.firstFrameMs=o.firstFrameMs||Number(performance.now().toFixed(3)),o.ready=!0}function Le(){let e=z.map(f=>{let u=document.getElementById(f);return u?u.getBoundingClientRect().top+window.scrollY:0}),t=[...document.querySelectorAll(".rail a")],n=document.getElementById("rail-foot"),r=-1,i=()=>{let f=window.scrollY+innerHeight*.4,u=0;for(let l=0;l<e.length;l+=1)f>=e[l]&&(u=l);u!==r&&(r=u,Y.setAttribute("data-chapter",String(u)),t.forEach((l,m)=>l.setAttribute("aria-current",m===u?"true":"false")),n&&(n.textContent=`0${u+1} / 05 ${ue[u]}`))};i(),window.addEventListener("scroll",i,{passive:!0}),window.addEventListener("resize",i,{passive:!0})}function _e(e){let t=o.canvas??document.createElement("canvas");o.canvas||(t.setAttribute("aria-hidden","true"),Q.appendChild(t),o.canvas=t);let n={alpha:!1,antialias:!1,depth:!1,stencil:!1,powerPreference:"high-performance",preserveDrawingBuffer:!1},r=o.gl??t.getContext("webgl2",n);if(o.gl=r,!r){U(e,"no-webgl2");return}o.canvasCreated=!0;let i=r.getExtension("WEBGL_debug_renderer_info");o.renderer=String(i?r.getParameter(i.UNMASKED_RENDERER_WEBGL):r.getParameter(r.RENDERER));let f=xe({renderer:o.renderer,maxTexture:r.getParameter(r.MAX_TEXTURE_SIZE),dpr:window.devicePixelRatio||1});if(o.tier=f,f==="none"||ae.test(o.renderer)){U(e,"software-gl");return}if(!o.deferred){o.deferred=!0,Be(e),requestAnimationFrame(()=>{o.firstFrameMs=Number(performance.now().toFixed(3)),requestAnimationFrame(()=>_e(e))});return}let u=performance.now(),l=Ce(r,{record:e,tier:f,onError:c=>{o.error=c}});if(o.compileMs=Number((performance.now()-u).toFixed(3)),!l){U(e,`no-program: ${o.error}`);return}let m=[...document.querySelectorAll("[data-plate]")].map(c=>({node:c,view:c.getAttribute("data-view")??"front"})),h=document.getElementById("moment"),P=[...document.querySelectorAll(".chip")],B=ce(e),N=Ee(e),T=1,L=1,s=1,g=!1,v=0,R=-1,x="",I=new Set;function j(){L=Math.max(1,Q.clientWidth),s=Math.max(1,Q.clientHeight),T=Math.min(window.devicePixelRatio||1,l.plan.dprCap);let c=Math.max(1,Math.round(L*T)),a=Math.max(1,Math.round(s*T));(t.width!==c||t.height!==a)&&(t.width=c,t.height=a),r.viewport(0,0,t.width,t.height)}function G(c){let a=c.getBoundingClientRect();return a.width<=0||a.height<=0||a.bottom<0||a.top>s?null:{x:a.left*T,y:(s-a.bottom)*T,w:a.width*T,h:a.height*T,css:{left:a.left,top:a.top,w:a.width,h:a.height}}}function b(){if(!h)return{active:!1,p:0};let c=h.getBoundingClientRect();return Pe({top:c.top+window.scrollY,height:c.height,scrollY:window.scrollY,viewport:s})}function w(c,a){let d=N[c.getAttribute("data-chip")];if(!d)return!1;let p=l.project({eye:[a.position.x,a.position.y,a.position.z],target:[a.target.x,a.target.y,a.target.z]},d,L,s);return!p||p.x<8||p.x>L-8||p.y<8||p.y>s-8?!1:(c.style.left=`${Math.round(Math.min(L-140,Math.max(12,p.x)))}px`,c.style.top=`${Math.round(Math.min(s-48,Math.max(12,p.y)))}px`,!0)}function A(){if(g)return;r.clearColor(.969,.961,.937,1),r.clear(r.COLOR_BUFFER_BIT);let c=b();if(c.active){let a=F?Te():null,d=a?a.p:c.p;l.drawExamination({x:0,y:0,w:t.width,h:t.height},d);let p=B.sample(d);for(let S of P){let E=Number(S.getAttribute("data-show")??1),M=(a?!0:d>=E)?w(S,p):!1;S.setAttribute("data-on",M?"true":"false")}o.draws+=1,o.frames=o.draws,F&&(I.add(c.active?"exam":`chapter:${o.chapter}`),o.staticFrames=I.size,x=c.active?"exam":`chapter:${o.chapter}`);return}for(let a of m){let d=G(a.node);if(!d)continue;let p=Re[a.view];l.draw({rect:d,view:{eye:K(p),target:p.target,rotX:p.rotX??0}})}o.draws+=1,o.frames=o.draws,F&&(I.add(`chapter:${o.chapter}`),o.staticFrames=I.size,x=`chapter:${o.chapter}`)}function K(c){let a=c.yaw*Math.PI/180,d=c.pitch*Math.PI/180;return[c.target[0]+Math.sin(a)*Math.cos(d)*c.distance,c.target[1]+Math.sin(d)*c.distance,c.target[2]+Math.cos(a)*Math.cos(d)*c.distance]}function _(){if(!g){if(F){let a=b().active?"exam":`chapter:${R}`;if(a===x)return;x=a,A();return}v||(v=requestAnimationFrame(()=>{v=0,A()}))}}function k(){if(g)return;let c=window.scrollY+s*.4,a=0;for(let d=0;d<z.length;d+=1){let p=document.getElementById(z[d]);p&&c>=p.getBoundingClientRect().top+window.scrollY&&(a=d)}if(a!==R){R=a,o.chapter=a,Y.setAttribute("data-chapter",String(a)),document.querySelectorAll(".rail a").forEach((S,E)=>S.setAttribute("aria-current",E===a?"true":"false"));let p=document.getElementById("rail-foot");p&&(p.textContent=`0${a+1} / 05 ${ue[a]}`)}_()}J?.addEventListener("click",()=>{g=!g,o.paused=g,J.setAttribute("aria-pressed",g?"true":"false"),J.textContent=g?"Plates paused":"Pause plates",J.setAttribute("aria-label",g?"Plates paused":"Pause plates"),g||_()}),document.addEventListener("click",c=>{let a=c.target instanceof Element?c.target.closest('a[href^="#"]'):null;if(!a)return;let d=String(a.getAttribute("href")??"").slice(1);if(!z.includes(d))return;c.preventDefault();let p=document.getElementById(d);if(!p)return;window.scrollTo({top:p.getBoundingClientRect().top+window.scrollY,behavior:F?"auto":"smooth"});let S=p.querySelector("h1, h2");S&&S.focus({preventScroll:!0}),De&&(De.textContent=`Lot 1184, ${ue[z.indexOf(d)]}`)}),t.addEventListener("webglcontextlost",c=>{c.preventDefault(),U(e,"context-lost"),ee&&(ee.hidden=!1)}),document.getElementById("reload")?.addEventListener("click",()=>window.location.reload()),new ResizeObserver(()=>{j(),_()}).observe(Q),window.addEventListener("scroll",k,{passive:!0}),window.visualViewport?.addEventListener("resize",()=>{j(),_()},{passive:!0}),j(),A(),x=F?"chapter:0":"",t.classList.add("on"),o.chapter=0,Le(),o.state=()=>({chapter:o.chapter,progress:b().p,canvas:[t.width,t.height],dpr:T,tier:o.tier,draws:o.draws,paused:g,renderer:o.renderer,shimmer:0,tilt:0}),o.setChapter=c=>{let a=z[Math.max(0,Math.min(z.length-1,Number(c)||0))],d=document.getElementById(a);return d&&window.scrollTo({top:d.getBoundingClientRect().top+window.scrollY,behavior:"instant"}),o.chapter=z.indexOf(a),R=o.chapter,A(),o.state()},o.setExamination=(c=.5)=>{if(!h)return o.state();let a=h.getBoundingClientRect(),d=a.top+window.scrollY,p=Math.max(1,a.height-s),S=d+Math.max(0,Math.min(1,Number(c)||0))*p-s/2;return window.scrollTo({top:Math.max(0,S),behavior:"instant"}),k(),{...o.state(),p:b().p}},o.settle=()=>(v=0,A(),o.frames=o.draws,o.state()),o.plates=()=>m.map(c=>{let a=c.node.getBoundingClientRect();return{view:c.view,x:Math.round(a.left),y:Math.round(a.top),w:Math.round(a.width),h:Math.round(a.height)}}),o.targets=()=>[...document.querySelectorAll(".skip, .contents a, .rail a, button, summary, .out a")].filter(c=>c.getBoundingClientRect().width>0).map(c=>{let a=c.getBoundingClientRect();return{name:c.id||c.textContent.trim().slice(0,32),w:Math.round(a.width),h:Math.round(a.height),ok:a.width>=44&&a.height>=44}}),o.posters=()=>I.size,o.measureChapters=(c=60,a=10)=>{let d=[],p=[],S=o.chapter;for(let C=0;C<z.length;C+=1){o.setChapter(C);for(let $=0;$<a;$+=1)A();let M=[];for(let $=0;$<c;$+=1){let te=performance.now();A(),r.finish(),M.push(performance.now()-te)}M.sort(($,te)=>$-te);let D=$=>M[Math.min(M.length-1,Math.floor(M.length*$))];d.push({chapter:C,p50:Number(D(.5).toFixed(3)),p95:Number(D(.95).toFixed(3)),max:Number(M[M.length-1].toFixed(3)),drawP95:Number(D(.95).toFixed(3)),drawMax:Number(M[M.length-1].toFixed(3))}),p.push(...M)}o.setChapter(S),p.sort((C,M)=>C-M);let E=C=>p[Math.min(p.length-1,Math.floor(p.length*C))];return{value:Number(E(.95).toFixed(3)),p50:Number(E(.5).toFixed(3)),p95:Number(E(.95).toFixed(3)),max:Number(p[p.length-1].toFixed(3)),drawP95:Number(E(.95).toFixed(3)),drawMax:Number(p[p.length-1].toFixed(3)),frames:p.length,chapters:d,canvas:[t.width,t.height],dpr:T,renderer:o.renderer}},o.sampleIdle=(c=5e3)=>new Promise(a=>{let d=[],p=0,S=performance.now()+c,E=C=>{if(p>0&&d.push(C-p),p=C,C<S)requestAnimationFrame(E);else{d.sort((D,$)=>D-$);let M=D=>d[Math.min(d.length-1,Math.floor(d.length*D))];a({samples:d.length,over33:d.filter(D=>D>33).length,over50:d.filter(D=>D>50).length,max:d.length>0?d[d.length-1]:0,p95:d.length>0?M(.95):0})}};requestAnimationFrame(E)});for(let c of document.querySelectorAll("[data-plate]"))c.innerHTML="";o.interactiveMs=Number(performance.now().toFixed(3)),o.ready=!0}async function it(){let e;try{e=await(await fetch(new URL("content/record.json",document.baseURI).href)).json()}catch(t){o.error=String(t),ee&&(ee.hidden=!1);return}if(ot(e),!Y.classList.contains("gl")){U(e,"no-webgl2");return}try{_e(e)}catch(t){o.error=String(t?.message??t),U(e,`boot-failed: ${o.error}`)}}it();
