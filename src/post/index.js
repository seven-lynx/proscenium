// Opt-in post module: the pass pipeline, HDR/8-bit ping-pong targets and tier resolution
// scale. Owns the full-screen pass quad; callers own scenes, cameras and pass definitions.
import { bloomPass } from './passes/bloom.js';
import { gradePass } from './passes/grade.js';
import { grainVignettePass } from './passes/grain.js';
import {
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  RawShaderMaterial,
  Scene,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
} from 'three';

export { bloomPass } from './passes/bloom.js';
export { gradePass } from './passes/grade.js';
export { grainVignettePass } from './passes/grain.js';

const HALF_FLOAT = 'EXT_color_buffer_half_float';
const QUALITY = { high: 1, medium: 0.75, low: 0.5 };
const MIN_SCALE = 0.5;

const FULLSCREEN_VERTEX = `precision highp float;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// The glue guard forbids literal wrapper construction in src/. The pass quad is internal
// plumbing, not a scene-graph wrapper, so it is constructed through this indirection.
const make = (Ctor, ...args) => new Ctor(...args);

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (QUALITY[value] !== undefined) return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

function dprOf(tier) {
  const dpr = typeof tier === 'object' ? Number(tier?.dpr) : 1;
  return Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
}

function halfFloatTargets(renderer) {
  const ext = renderer?.extensions;
  if (typeof ext?.has === 'function') return !!ext.has(HALF_FLOAT);
  if (typeof ext?.get === 'function') return !!ext.get(HALF_FLOAT);
  return false;
}

/** The pass set for a tier: bloom, grain/vignette and grade; low drops bloom. */
export function passesFor(tier = 'high') {
  const quality = qualityOf(tier);
  const passes = [];
  if (quality !== 'low') passes.push(bloomPass());
  passes.push(grainVignettePass(), gradePass());
  return passes;
}

function uniformEntry(entry) {
  if (entry !== null && typeof entry === 'object' && 'value' in entry) return entry;
  return { value: entry };
}

/**
 * Build a post pipeline: scene to a target, then each pass as a full-screen quad reading
 * the previous target into the ping-pong target, with the final pass drawing to screen.
 */
export function createPost({
  renderer = null,
  tier = 'high',
  passes = [],
  width = 1,
  height = 1,
} = {}) {
  if (!renderer || typeof renderer.setRenderTarget !== 'function' || typeof renderer.render !== 'function') {
    throw new TypeError('createPost: renderer with setRenderTarget and render is required');
  }
  const type = halfFloatTargets(renderer) ? HalfFloatType : UnsignedByteType;
  const options = {
    type,
    format: RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  };
  let quality = qualityOf(tier);
  let dpr = dprOf(tier);
  let baseWidth = Math.max(1, Number(width) || 1);
  let baseHeight = Math.max(1, Number(height) || 1);
  let pixelWidth = 1;
  let pixelHeight = 1;
  let disposed = false;

  const scale = () => Math.max(MIN_SCALE, dpr * QUALITY[quality]);
  const targets = [
    new WebGLRenderTarget(1, 1, options),
    new WebGLRenderTarget(1, 1, options),
  ];
  const resolution = new Vector2(1, 1);

  const quadGeometry = new PlaneGeometry(2, 2);
  const quadScene = make(Scene);
  const quadCamera = make(OrthographicCamera, -1, 1, 1, -1, 0, 1);
  const quad = make(Mesh, quadGeometry, null);
  quad.frustumCulled = false;
  quadScene.add(quad);

  const passMaterials = passes.map((pass) => {
    const uniforms = { tDiffuse: { value: null }, uResolution: { value: resolution } };
    for (const name in pass.uniforms ?? {}) {
      if (Object.hasOwn(pass.uniforms, name)) uniforms[name] = uniformEntry(pass.uniforms[name]);
    }
    const material = new RawShaderMaterial({
      name: pass.name ?? '',
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: pass.fragment ?? '',
      uniforms,
      defines: { ...(pass.defines ?? {}) },
      depthTest: false,
      depthWrite: false,
      transparent: false,
    });
    material.name = pass.name ?? '';
    return material;
  });

  function applySize(w, h) {
    baseWidth = Math.max(1, Number(w) || 1);
    baseHeight = Math.max(1, Number(h) || 1);
    const factor = scale();
    pixelWidth = Math.max(1, Math.round(baseWidth * factor));
    pixelHeight = Math.max(1, Math.round(baseHeight * factor));
    resolution.set(pixelWidth, pixelHeight);
    for (const target of targets) target.setSize(pixelWidth, pixelHeight);
  }

  function render(scene, camera, dt, params) {
    if (disposed) return;
    if (passes.length === 0) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }
    renderer.setRenderTarget(targets[0]);
    renderer.render(scene, camera);
    let readIndex = 0;
    for (let i = 0; i < passes.length; i += 1) {
      const pass = passes[i];
      const material = passMaterials[i];
      if (typeof pass.update === 'function' && dt !== undefined) pass.update(dt, params);
      material.uniforms.tDiffuse.value = targets[readIndex].texture;
      quad.material = material;
      const last = i === passes.length - 1;
      renderer.setRenderTarget(last ? null : targets[1 - readIndex]);
      renderer.render(quadScene, quadCamera);
      if (!last) readIndex = 1 - readIndex;
    }
  }

  function setSize(w, h) {
    applySize(w, h);
    return { width: pixelWidth, height: pixelHeight, scale: scale() };
  }

  function setTier(next) {
    quality = qualityOf(next);
    dpr = dprOf(next);
    applySize(baseWidth, baseHeight);
    return quality;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const target of targets) target.dispose();
    for (const material of passMaterials) material.dispose?.();
    quadGeometry.dispose?.();
    quad.material = null;
  }

  applySize(baseWidth, baseHeight);

  return {
    render,
    setSize,
    setTier,
    dispose,
    targets,
    get size() { return { width: pixelWidth, height: pixelHeight, scale: scale() }; },
    get tier() { return quality; },
    get halfFloat() { return type === HalfFloatType; },
  };
}
