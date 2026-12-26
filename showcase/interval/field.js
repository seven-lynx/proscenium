// The field: one WebGL2 surface between the plates, drawing one still per station. A draw
// happens on a route change, a resize, a replay, a context restore or a redraw request - never
// on a loop - so an idle station issues zero animation frames.

import { FRAGMENT, VERTEX } from './field.glsl.js';
import { figureFor, grainScale } from './moment.js';

const PALETTE = {
  cab: [0x06 / 255, 0x09 / 255, 0x0e / 255],
  rule: [0x22 / 255, 0x30 / 255, 0x3a / 255],
};

function rendererInfo(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) return gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '';
  } catch {
    // A browser that hides the extension reports nothing.
  }
  return '';
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`field shader: ${log}`);
  }
  return shader;
}

export function createField(canvas) {
  let surface = canvas;
  let gl = null;
  try {
    gl = surface.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
  } catch {
    gl = null;
  }
  const renderer = gl ? rendererInfo(gl) : '';
  let program = null;
  let uniforms = null;
  let lost = false;
  let draws = 0;
  let lastStation = 4;
  let lastProgress = 1;
  let lastId = 'log';
  let tier = 'high';

  function build() {
    if (!gl) return false;
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      program = null;
      throw new Error(`field program: ${log}`);
    }
    uniforms = {
      res: gl.getUniformLocation(program, 'uRes'),
      station: gl.getUniformLocation(program, 'uStation'),
      progress: gl.getUniformLocation(program, 'uProgress'),
      tier: gl.getUniformLocation(program, 'uTier'),
    };
    gl.useProgram(program);
    gl.bindVertexArray(gl.createVertexArray());
    return true;
  }

  try {
    build();
  } catch (error) {
    program = null;
    console.error(error.message);
  }

  surface.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
    onLost?.();
  });
  surface.addEventListener('webglcontextrestored', () => {
    lost = false;
    try {
      build();
      draw({ station: null, stationId: 'log', progress: 1 });
    } catch {
      program = null;
    }
    onRestore?.();
  });

  let onLost = null;
  let onRestore = null;

  function resize() {
    if (!gl) return { width: 0, height: 0, dpr: 1 };
    const rect = surface.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (surface.width !== width || surface.height !== height) {
      surface.width = width;
      surface.height = height;
    }
    gl.viewport(0, 0, width, height);
    return { width, height, dpr };
  }

  function draw({ station = null, stationId = 'log', progress = 1 } = {}) {
    if (!gl) return false;
    lastStation = figureFor(stationId);
    lastProgress = Math.max(0, Math.min(1, Number(progress)));
    lastId = stationId;
    const { width, height } = resize();
    if (!program) {
      gl.clearColor(PALETTE.cab[0], PALETTE.cab[1], PALETTE.cab[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return false;
    }
    gl.useProgram(program);
    gl.uniform2f(uniforms.res, width, height);
    gl.uniform1i(uniforms.station, lastStation);
    gl.uniform1f(uniforms.progress, lastProgress);
    gl.uniform1f(uniforms.tier, grainScale(tier));
    gl.clearColor(PALETTE.cab[0], PALETTE.cab[1], PALETTE.cab[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    draws += 1;
    return true;
  }

  function setTier(next) {
    tier = next;
  }

  function forceContextLoss() {
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }

  function forceContextRestore() {
    // The rebuild path: a fresh surface and a fresh context, in the same station and at the same
    // still. A driver that never fires `webglcontextrestored` cannot strand the card.
    const fresh = surface.cloneNode(false);
    surface.replaceWith(fresh);
    surface = fresh;
    surface.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      lost = true;
      onLost?.();
    });
    gl = surface.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      lost = true;
      onLost?.();
      return false;
    }
    lost = false;
    try {
      build();
      draw({ stationId: lastId, progress: lastProgress });
      onRestore?.();
      return true;
    } catch {
      program = null;
      onLost?.();
      return false;
    }
  }

  function redraw() {
    draw({ stationId: ['one', 'two', 'three', 'four', 'log'][lastStation] ?? 'log', progress: lastProgress });
  }

  window.addEventListener('resize', redraw, { passive: true });

  return {
    ok: Boolean(gl && program),
    get hasContext() { return Boolean(gl); },
    renderer,
    get draws() { return draws; },
    get lost() { return lost; },
    get tier() { return tier; },
    get state() { return { stationId: lastId, mode: lastStation, progress: lastProgress, size: [surface.width, surface.height] }; },
    get debug() {
      if (!gl || !program) return null;
      gl.useProgram(program);
      return {
        res: uniforms.res !== null,
        station: uniforms.station !== null,
        progress: uniforms.progress !== null,
        value: gl.getUniform(program, uniforms.res),
      };
    },
    resize,
    draw,
    redraw,
    setTier,
    forceContextLoss,
    forceContextRestore,
    onLost(handler) { onLost = handler; },
    onRestore(handler) { onRestore = handler; },
    destroy() {
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
