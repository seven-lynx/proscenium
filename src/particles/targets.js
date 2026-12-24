// Float render-target helpers for particles: detect float colour buffers, pair ping-pong
// targets and report a CPU fallback when neither extension exists.
import { FloatType, HalfFloatType, LinearFilter, RGBAFormat, WebGLRenderTarget } from 'three';

const FLOAT = 'EXT_color_buffer_float';
const HALF_FLOAT = 'EXT_color_buffer_half_float';
const make = (Ctor, ...args) => new Ctor(...args);

/** Which float colour-buffer extensions `gl` exposes; both false when there is no gl. */
export function detectFloatTargets(gl) {
  const has = (name) => {
    if (typeof gl?.getExtension === 'function') return !!gl.getExtension(name);
    const ext = gl?.extensions;
    if (typeof ext?.has === 'function') return !!ext.has(name);
    return false;
  };
  return { float: has(FLOAT), halfFloat: has(HALF_FLOAT) };
}

function cpuPair() {
  const pair = {
    cpu: true,
    targets: [],
    resize() { return pair; },
    swap() { return pair; },
    dispose() {},
  };
  return pair;
}

/**
 * Allocate two render targets and swap them read/write. When `gl` has neither float
 * extension the pair reports `{ cpu: true }` so callers drop to CPU points.
 */
export function createPingPongTargets({
  gl,
  width = 1,
  height = 1,
  type,
  format = RGBAFormat,
} = {}) {
  const found = detectFloatTargets(gl);
  if (!found.float && !found.halfFloat) return cpuPair();
  const requested = type ?? (found.float ? FloatType : HalfFloatType);
  const targetType = requested === FloatType && !found.float ? HalfFloatType : requested;
  const options = {
    type: targetType,
    format,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  };
  const targets = [
    make(WebGLRenderTarget, 1, 1, options),
    make(WebGLRenderTarget, 1, 1, options),
  ];
  let index = 0;
  let disposed = false;

  const pair = {
    cpu: false,
    targets,
    get read() { return targets[index]; },
    get write() { return targets[1 - index]; },
    resize(w, h) {
      const nextWidth = Math.max(1, Math.floor(Number(w) || 1));
      const nextHeight = Math.max(1, Math.floor(Number(h) || 1));
      for (const target of targets) target.setSize(nextWidth, nextHeight);
      return pair;
    },
    swap() {
      index = 1 - index;
      return pair;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const target of targets) target.dispose();
    },
  };
  pair.resize(width, height);
  return pair;
}
