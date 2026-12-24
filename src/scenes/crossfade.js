// Cross-fade between two route scenes: the outgoing scene renders to a target, the incoming
// scene renders to the screen, then a full-screen pass blends the outgoing texture over it.
// A zero duration or a static, paused or unavailable tier cuts directly to the incoming scene.
import {
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  RawShaderMaterial,
  SRGBColorSpace,
  Scene,
  WebGLRenderTarget,
} from "three";

const FULLSCREEN_VERTEX = `precision highp float;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const BLEND_FRAGMENT = `precision highp float;
varying vec2 vUv;
uniform sampler2D tFrom;
uniform float uMix;
void main() {
  vec4 outgoing = texture2D(tFrom, vUv);
  gl_FragColor = vec4(outgoing.rgb, uMix);
}`;

const CUT_TIERS = new Set(["static", "paused", "unavailable"]);
const finite = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const tierValue = (tier) => (
  typeof tier === "string" ? tier : tier?.tier ?? tier?.quality ?? "high"
);
const make = (Ctor, ...args) => new Ctor(...args);

/**
 * Create a cross-fade over `renderer`.
 * `render(outgoing, incoming, dt)` takes `{ scene, camera }` pairs, advances the fade and
 * returns progress in [0, 1]. A duration of 0 or a static, paused or unavailable tier
 * renders the incoming scene directly without allocating a target. `reset()` starts a new
 * fade, and `dispose()` frees the target and the full-screen pass.
 */
export function createCrossFade({
  renderer = null,
  duration = 0.5,
  tier = "high",
  createTarget = null,
} = {}) {
  if (!renderer || typeof renderer.setRenderTarget !== "function" || typeof renderer.render !== "function") {
    throw new TypeError("createCrossFade: renderer with setRenderTarget and render is required");
  }
  const baseDuration = Math.max(0, finite(duration, 0.5));
  let currentTier = tierValue(tier);
  let target = null;
  let progress = 0;
  let pass = null;
  let disposed = false;

  const cut = () => baseDuration <= 0 || CUT_TIERS.has(currentTier);
  const size = { x: 1, y: 1, set(w, h) { this.x = w; this.y = h; return this; } };
  const readSize = () => {
    try {
      if (typeof renderer.getDrawingBufferSize === "function") renderer.getDrawingBufferSize(size);
      else if (typeof renderer.getSize === "function") renderer.getSize(size);
    } catch {
      // A renderer without a readable size falls back to the default target size.
    }
    return [Math.max(1, Math.floor(finite(size.x, 1))), Math.max(1, Math.floor(finite(size.y, 1)))];
  };
  const ensurePass = () => {
    if (pass) return pass;
    const geometry = new PlaneGeometry(2, 2);
    const material = new RawShaderMaterial({
      name: "crossfade",
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: BLEND_FRAGMENT,
      uniforms: { tFrom: { value: null }, uMix: { value: 1 } },
      depthTest: false,
      depthWrite: false,
      transparent: true,
    });
    const scene = make(Scene);
    scene.name = "crossfade";
    const camera = make(OrthographicCamera, -1, 1, 1, -1, 0, 1);
    const mesh = make(Mesh, geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    pass = { geometry, material, scene, camera, mesh };
    return pass;
  };
  const ensureTarget = () => {
    if (target) return target;
    const [width, height] = readSize();
    if (typeof createTarget === "function") {
      target = createTarget(width, height);
    } else {
      target = new WebGLRenderTarget(width, height, {
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        format: RGBAFormat,
        depthBuffer: true,
        stencilBuffer: false,
      });
      if (target.texture) target.texture.colorSpace = renderer.outputColorSpace ?? SRGBColorSpace;
    }
    return target;
  };
  const disposeTarget = () => {
    if (!target) return;
    const old = target;
    target = null;
    try {
      old.dispose?.();
    } catch {
      // A target that fails to dispose is still released by the fade.
    }
  };
  const render = (outgoing, incoming, dt = 0) => {
    if (disposed) return 1;
    if (cut() || progress >= 1) {
      progress = 1;
      disposeTarget();
      renderer.setRenderTarget(null);
      renderer.render(incoming?.scene ?? incoming, incoming?.camera ?? null);
      return 1;
    }
    const stepped = Math.max(0, finite(dt, 0));
    progress = Math.min(1, progress + stepped / baseDuration);
    const eased = progress * progress * (3 - 2 * progress);
    const activeTarget = ensureTarget();
    renderer.setRenderTarget(activeTarget);
    renderer.render(outgoing?.scene ?? outgoing, outgoing?.camera ?? null);
    renderer.setRenderTarget(null);
    renderer.render(incoming?.scene ?? incoming, incoming?.camera ?? null);
    const overlay = ensurePass();
    overlay.material.uniforms.tFrom.value = activeTarget.texture ?? null;
    overlay.material.uniforms.uMix.value = 1 - eased;
    renderer.render(overlay.scene, overlay.camera);
    if (progress >= 1) {
      disposeTarget();
      return 1;
    }
    return progress;
  };
  const reset = () => {
    progress = 0;
    disposeTarget();
  };
  const setTier = (next) => {
    currentTier = tierValue(next);
    if (cut()) disposeTarget();
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    disposeTarget();
    if (pass) {
      try {
        pass.scene.remove?.(pass.mesh);
        pass.geometry.dispose?.();
        pass.material.dispose?.();
      } catch {
        // The pass handles are best-effort after the target is gone.
      }
      pass = null;
    }
  };

  return {
    render,
    reset,
    setTier,
    dispose,
    get duration() {
      return cut() ? 0 : baseDuration;
    },
    get progress() {
      return progress;
    },
    get active() {
      return progress > 0 && progress < 1;
    },
    get target() {
      return target;
    },
  };
}
