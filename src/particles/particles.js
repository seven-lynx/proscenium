// GPGPU particle system: curl-noise advection through ping-pong position and velocity
// textures, attractor and pointer uniforms, point sprites with size attenuation and a CPU
// point fallback when float targets are absent.
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  Vector3,
  Vector4,
} from 'three';
import { NOISE_GLSL } from '../noise.js';
import { createPingPongTargets } from './targets.js';

const CAPS = { high: 65536, medium: 24576, low: 8192 };
const MAX_DT = 0.05;
const MAX_ATTRACTORS = 4;
const make = (Ctor, ...args) => new Ctor(...args);

const FULLSCREEN_VERTEX = `precision highp float;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const VELOCITY_FRAGMENT = `precision highp float;
uniform sampler2D uPosition;
uniform sampler2D uVelocity;
uniform float uDt;
uniform float uTime;
uniform float uFlow;
uniform vec3 uPointer;
uniform vec4 uAttractors[${MAX_ATTRACTORS}];
uniform int uAttractorCount;
varying vec2 vUv;
${NOISE_GLSL}
vec3 curlNoise(vec3 p) {
  float e = 0.1;
  float s = uTime * 0.15;
  vec3 q = p + vec3(0.0, 0.0, s);
  float n1 = snoise(vec3(q.x, q.y + e, q.z));
  float n2 = snoise(vec3(q.x, q.y - e, q.z));
  float n3 = snoise(vec3(q.x, q.y, q.z + e));
  float n4 = snoise(vec3(q.x, q.y, q.z - e));
  float n5 = snoise(vec3(q.x + e, q.y, q.z));
  float n6 = snoise(vec3(q.x - e, q.y, q.z));
  return vec3((n1 - n2) - (n3 - n4), (n3 - n4) - (n5 - n6), (n5 - n6) - (n1 - n2)) / (2.0 * e);
}
void main() {
  vec4 pos = texture2D(uPosition, vUv);
  vec3 vel = texture2D(uVelocity, vUv).xyz;
  vel += curlNoise(pos.xyz * 0.7) * uFlow * uDt;
  for (int i = 0; i < ${MAX_ATTRACTORS}; i++) {
    if (i >= uAttractorCount) break;
    vec4 a = uAttractors[i];
    vec3 d = a.xyz - pos.xyz;
    float len = max(length(d), 0.001);
    vel += (d / len) * a.w * uDt / (0.2 + len);
  }
  vec3 dp = uPointer - pos.xyz;
  float pl = max(length(dp), 0.001);
  vel += (dp / pl) * 0.6 * uDt;
  vel *= exp(-1.2 * uDt);
  gl_FragColor = vec4(vel, 1.0);
}`;

const POSITION_FRAGMENT = `precision highp float;
uniform sampler2D uPosition;
uniform sampler2D uVelocity;
uniform float uDt;
varying vec2 vUv;
void main() {
  vec4 pos = texture2D(uPosition, vUv);
  vec3 vel = texture2D(uVelocity, vUv).xyz;
  vec3 next = pos.xyz + vel * uDt;
  next = mod(next + 2.0, 4.0) - 2.0;
  gl_FragColor = vec4(next, pos.w > 0.0 ? pos.w : 1.0);
}`;

const POINT_VERTEX = `precision highp float;
attribute vec3 position;
attribute vec2 aUv;
uniform sampler2D uPosition;
uniform float uSize;
uniform float uHeight;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
varying float vLife;
void main() {
  vec4 p = texture2D(uPosition, aUv);
  vec4 mv = modelViewMatrix * vec4(p.xyz, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uHeight / max(-mv.z, 0.1);
  vLife = p.w;
}`;

const POINT_FRAGMENT = `precision highp float;
uniform vec3 uColor;
varying float vLife;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = dot(c, c);
  if (r > 0.25) discard;
  gl_FragColor = vec4(uColor, smoothstep(0.25, 0.0, r) * clamp(vLife, 0.0, 1.0));
}`;

const hash = (n) => {
  const value = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

const qualityOf = (tier) => {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
};

/** Deterministic curl flow used by the CPU point fallback. */
export function curl(x, y, z, t = 0) {
  const px = x * 0.7 + t * 0.2;
  const py = y * 0.7;
  const pz = z * 0.7;
  return [
    Math.cos(py * 1.7) - Math.sin(pz * 2.1),
    Math.sin(pz * 1.9) - Math.cos(px * 1.5),
    Math.cos(px * 2.3) - Math.sin(py * 1.3),
  ];
}

function dataTexture(data, size) {
  const texture = make(DataTexture, data, size, size, RGBAFormat, FloatType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

function readAttractor(attractor, fallbackStrength = 1) {
  const source = attractor && typeof attractor === 'object' ? attractor : {};
  const position = source.position && typeof source.position === 'object' ? source.position : source;
  const number = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  return [
    number(position.x ?? source[0], 0),
    number(position.y ?? source[1], 0),
    number(position.z ?? source[2], 0),
    number(source.strength ?? source.w ?? source[3], fallbackStrength),
  ];
}

function readPointer(pointer, fallback) {
  const source = pointer?.normalized ?? pointer ?? {};
  const number = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  fallback.set(number(source.x) * 2.5, number(source.y) * 2.5, number(source.z) * 2.5);
}

function cpuPositions(count, flow, attractors, pointer) {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (hash(i * 3 + 1) * 2 - 1) * 1.4;
    positions[i * 3 + 1] = (hash(i * 3 + 2) * 2 - 1) * 1.4;
    positions[i * 3 + 2] = (hash(i * 3 + 3) * 2 - 1) * 1.4;
  }
  const geometry = make(BufferGeometry);
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  const material = make(PointsMaterial, { size: 0.05, sizeAttenuation: true });
  const points = make(Points, geometry, material);
  const scratch = [0, 0, 0];
  const field = typeof flow === 'function' ? flow : curl;
  let time = 0;

  function update(dt) {
    if (dt > 0) time += dt;
    const list = Array.isArray(attractors) ? attractors : [];
    const px = Number(pointer?.normalized?.x ?? pointer?.x ?? 0) || 0;
    const py = Number(pointer?.normalized?.y ?? pointer?.y ?? 0) || 0;
    const pz = Number(pointer?.normalized?.z ?? pointer?.z ?? 0) || 0;
    for (let i = 0; i < count; i += 1) {
      const index = i * 3;
      const x = positions[index];
      const y = positions[index + 1];
      const z = positions[index + 2];
      const flowValue = field(x, y, z, time);
      let vx = Array.isArray(flowValue) ? flowValue[0] || 0 : flowValue?.x || 0;
      let vy = Array.isArray(flowValue) ? flowValue[1] || 0 : flowValue?.y || 0;
      let vz = Array.isArray(flowValue) ? flowValue[2] || 0 : flowValue?.z || 0;
      for (const attractor of list) {
        const [ax, ay, az, strength] = readAttractor(attractor);
        const dx = ax - x;
        const dy = ay - y;
        const dz = az - z;
        const len = Math.max(0.001, Math.hypot(dx, dy, dz));
        vx += (dx / len) * strength / (0.2 + len);
        vy += (dy / len) * strength / (0.2 + len);
        vz += (dz / len) * strength / (0.2 + len);
      }
      const dx = px * 2.5 - x;
      const dy = py * 2.5 - y;
      const dz = pz * 2.5 - z;
      const pl = Math.max(0.001, Math.hypot(dx, dy, dz));
      vx += (dx / pl) * 0.6;
      vy += (dy / pl) * 0.6;
      vz += (dz / pl) * 0.6;
      scratch[0] = x + vx * dt;
      scratch[1] = y + vy * dt;
      scratch[2] = z + vz * dt;
      for (let axis = 0; axis < 3; axis += 1) {
        const wrapped = ((scratch[axis] + 2) % 4 + 4) % 4 - 2;
        positions[index + axis] = wrapped;
      }
    }
    geometry.attributes.position.needsUpdate = true;
  }

  return { points, update, geometry, material };
}

/**
 * Create a particle system. GPU particles advect through ping-pong position/velocity targets
 * with curl noise; when float targets are absent they fall back to CPU points.
 */
export function createParticles({
  renderer,
  count,
  tier = 'high',
  flow = curl,
  attractors = [],
  pointer = null,
} = {}) {
  if (!renderer || typeof renderer.setRenderTarget !== 'function' || typeof renderer.render !== 'function') {
    throw new TypeError('createParticles: renderer with setRenderTarget and render is required');
  }
  const quality = qualityOf(tier);
  const cap = CAPS[quality];
  const requested = Number.isFinite(Number(count)) && Number(count) > 0 ? Math.floor(Number(count)) : cap;
  const effective = Math.min(requested, cap);
  const textureSize = Math.max(1, Math.ceil(Math.sqrt(effective)));
  const gl = renderer.getContext?.() ?? renderer.gl ?? renderer;
  const positionTargets = createPingPongTargets({ gl, width: textureSize, height: textureSize });
  const cpu = positionTargets.cpu === true;
  const uniformPointer = { value: new Vector3() };
  const uniformAttractors = { value: Array.from({ length: MAX_ATTRACTORS }, () => new Vector4()) };
  const uniformAttractorCount = { value: 0 };
  const uniforms = {
    uDt: { value: 1 / 60 },
    uTime: { value: 0 },
    uFlow: { value: 1 },
    uPointer: uniformPointer,
    uAttractors: uniformAttractors,
    uAttractorCount: uniformAttractorCount,
    uSize: { value: 0.09 },
    uHeight: { value: 720 },
    uColor: { value: new Vector3(0.75, 0.85, 1) },
  };
  let disposed = false;
  let cpuParts = null;

  function sync() {
    const list = Array.isArray(attractors) ? attractors.slice(0, MAX_ATTRACTORS) : [];
    uniformAttractorCount.value = list.length;
    for (let i = 0; i < MAX_ATTRACTORS; i += 1) {
      const [x, y, z, strength] = list[i] ? readAttractor(list[i]) : [0, 0, 0, 0];
      uniformAttractors.value[i].set(x, y, z, strength);
    }
    readPointer(pointer, uniformPointer.value);
  }

  if (cpu) {
    cpuParts = cpuPositions(effective, flow, attractors, pointer);
    const cpuMaterial = cpuParts.material;
    return {
      cpu: true,
      tier: quality,
      cap,
      count: effective,
      textureSize,
      points: cpuParts.points,
      uniforms,
      materials: { points: cpuMaterial },
      targets: { position: positionTargets, velocity: null },
      update(dt = 0) {
        if (disposed) return;
        const step = Math.min(MAX_DT, Math.max(0, Number(dt) || 0));
        uniforms.uDt.value = step;
        uniforms.uTime.value += step;
        sync();
        cpuParts.update(step);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        cpuParts.geometry.dispose?.();
        cpuMaterial.dispose?.();
      },
      get time() { return uniforms.uTime.value; },
    };
  }

  const initialPositions = new Float32Array(textureSize * textureSize * 4);
  const initialVelocities = new Float32Array(textureSize * textureSize * 4);
  for (let i = 0; i < textureSize * textureSize; i += 1) {
    const offset = i * 4;
    initialPositions[offset] = (hash(i * 4 + 1) * 2 - 1) * 1.4;
    initialPositions[offset + 1] = (hash(i * 4 + 2) * 2 - 1) * 1.4;
    initialPositions[offset + 2] = (hash(i * 4 + 3) * 2 - 1) * 1.4;
    initialPositions[offset + 3] = 1;
    initialVelocities[offset + 3] = 1;
  }
  const initialPositionTexture = dataTexture(initialPositions, textureSize);
  const initialVelocityTexture = dataTexture(initialVelocities, textureSize);
  const velocityTargets = createPingPongTargets({ gl, width: textureSize, height: textureSize });
  let positionTexture = initialPositionTexture;
  let velocityTexture = initialVelocityTexture;

  const velocityMaterial = make(RawShaderMaterial, {
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: VELOCITY_FRAGMENT,
    uniforms: {
      uPosition: { value: positionTexture },
      uVelocity: { value: velocityTexture },
      uDt: uniforms.uDt,
      uTime: uniforms.uTime,
      uFlow: uniforms.uFlow,
      uPointer: uniforms.uPointer,
      uAttractors: uniforms.uAttractors,
      uAttractorCount: uniforms.uAttractorCount,
    },
    depthTest: false,
    depthWrite: false,
  });
  const positionMaterial = make(RawShaderMaterial, {
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: POSITION_FRAGMENT,
    uniforms: {
      uPosition: { value: positionTexture },
      uVelocity: { value: velocityTexture },
      uDt: uniforms.uDt,
    },
    depthTest: false,
    depthWrite: false,
  });
  const passGeometry = make(PlaneGeometry, 2, 2);
  const passScene = make(Scene);
  const passCamera = make(OrthographicCamera, -1, 1, 1, -1, 0, 1);
  const passMesh = make(Mesh, passGeometry, velocityMaterial);
  passMesh.frustumCulled = false;
  passScene.add(passMesh);

  const uvs = new Float32Array(effective * 2);
  for (let i = 0; i < effective; i += 1) {
    uvs[i * 2] = ((i % textureSize) + 0.5) / textureSize;
    uvs[i * 2 + 1] = (Math.floor(i / textureSize) + 0.5) / textureSize;
  }
  const pointGeometry = make(BufferGeometry);
  pointGeometry.setAttribute('position', new BufferAttribute(new Float32Array(effective * 3), 3));
  pointGeometry.setAttribute('aUv', new BufferAttribute(uvs, 2));
  const pointsMaterial = make(RawShaderMaterial, {
    vertexShader: POINT_VERTEX,
    fragmentShader: POINT_FRAGMENT,
    uniforms: {
      uPosition: { value: positionTexture },
      uSize: uniforms.uSize,
      uHeight: uniforms.uHeight,
      uColor: uniforms.uColor,
    },
    transparent: true,
    depthWrite: false,
  });
  const points = make(Points, pointGeometry, pointsMaterial);
  points.frustumCulled = false;

  sync();

  const makeMaterials = { velocity: velocityMaterial, position: positionMaterial, points: pointsMaterial };

  function update(dt = 0) {
    if (disposed) return;
    const step = Math.min(MAX_DT, Math.max(0, Number(dt) || 0));
    uniforms.uDt.value = step;
    uniforms.uTime.value += step;
    sync();
    const previous = renderer.getRenderTarget?.() ?? null;
    velocityMaterial.uniforms.uPosition.value = positionTexture;
    velocityMaterial.uniforms.uVelocity.value = velocityTexture;
    passMesh.material = velocityMaterial;
    renderer.setRenderTarget(velocityTargets.write);
    renderer.render(passScene, passCamera);
    velocityTargets.swap();
    velocityTexture = velocityTargets.read.texture;

    positionMaterial.uniforms.uPosition.value = positionTexture;
    positionMaterial.uniforms.uVelocity.value = velocityTexture;
    passMesh.material = positionMaterial;
    renderer.setRenderTarget(positionTargets.write);
    renderer.render(passScene, passCamera);
    positionTargets.swap();
    positionTexture = positionTargets.read.texture;
    pointsMaterial.uniforms.uPosition.value = positionTexture;
    renderer.setRenderTarget(previous);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    positionTargets.dispose();
    velocityTargets.dispose();
    initialPositionTexture.dispose?.();
    initialVelocityTexture.dispose?.();
    passGeometry.dispose?.();
    velocityMaterial.dispose?.();
    positionMaterial.dispose?.();
    pointGeometry.dispose?.();
    pointsMaterial.dispose?.();
  }

  return {
    cpu: false,
    tier: quality,
    cap,
    count: effective,
    textureSize,
    points,
    uniforms,
    materials: makeMaterials,
    targets: { position: positionTargets, velocity: velocityTargets },
    update,
    dispose,
    get time() { return uniforms.uTime.value; },
  };
}
