// Counterform entry: one canvas, one camera journey, readiness before the first
// frame. This module owns the GL program, the fixed-step loop and the input
// contract; the journey math lives in journey.js and is tested in Node.

import {
  CHAPTERS,
  advance,
  cameraAt,
  chapterTicks,
  createJourney,
  createReadiness,
  drag,
  end,
  home,
  key as journeyKey,
  mayDrawFirstFrame,
  resolveTask,
  setChapter,
  wheel,
} from './journey.js';

const root = document.documentElement;
const stageBox = document.getElementById('stage-box');
const skip = document.getElementById('skip-intro');
const status = document.getElementById('status');
const live = document.getElementById('live');

const hooks = {
  canvasCreated: false,
  reducedMotion: false,
  fallback: '',
  renderer: '',
  rendererVendor: '',
  firstFrameMs: 0,
  frames: 0,
  error: '',
};
window.__CF__ = hooks;

const reducedMotion = root.getAttribute('data-reduced-motion') === 'true'
  || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

function twinMode(reason) {
  hooks.fallback = reason;
  hooks.reducedMotion = reason === 'reduced-motion';
  root.classList.remove('gl');
  root.classList.add('twin-mode');
  if (status) {
    status.textContent = '';
    status.hidden = true;
  }
  if (skip) skip.hidden = true;
  if (live) live.textContent = '';
}

if (reducedMotion) {
  twinMode('reduced-motion');
} else if (!root.classList.contains('gl')) {
  twinMode('no-webgl2');
} else {
  boot();
}

function hashChapter() {
  const match = /^#chapter-([1-5])$/.exec(window.location.hash);
  return match ? Number(match[1]) - 1 : 0;
}

function boot() {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  stageBox.appendChild(canvas);
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: true,
    depth: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  if (!gl) {
    twinMode('no-webgl2');
    return;
  }
  hooks.canvasCreated = true;

  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  hooks.renderer = String(debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  hooks.rendererVendor = String(debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR));

  const readiness = createReadiness([
    { id: 'context', weight: 1 },
    { id: 'program', weight: 2 },
    { id: 'buffer', weight: 1 },
  ]);
  resolveTask(readiness, 'context');

  const vertexSource = `#version 300 es
    in vec3 a_position;
    in vec4 a_color;
    uniform mat4 u_viewProj;
    out vec4 v_color;
    void main() {
      v_color = a_color;
      gl_Position = u_viewProj * vec4(a_position, 1.0);
    }
  `;
  const fragmentSource = `#version 300 es
    precision mediump float;
    in vec4 v_color;
    out vec4 outColor;
    void main() {
      outColor = v_color;
    }
  `;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'shader compile failed';
      gl.deleteShader(shader);
      throw new Error(log);
    }
    return shader;
  }

  let program;
  try {
    program = gl.createProgram();
    const vertex = compile(gl.VERTEX_SHADER, vertexSource);
    const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'program link failed');
    }
  } catch (error) {
    hooks.error = String(error.message ?? error);
    twinMode('setup-error');
    return;
  }
  resolveTask(readiness, 'program');

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, 1024 * 1024, gl.DYNAMIC_DRAW);
  resolveTask(readiness, 'buffer');

  const positionLocation = gl.getAttribLocation(program, 'a_position');
  const colorLocation = gl.getAttribLocation(program, 'a_color');
  const viewProjLocation = gl.getUniformLocation(program, 'u_viewProj');
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0.031, 0.035, 0.047, 1);

  const journey = createJourney({ reducedMotion: false });
  setChapter(journey, hashChapter());
  let introMs = 0;
  let lastFrame = performance.now();
  let firstDrawn = false;
  let cssWidth = 1;
  let cssHeight = 1;
  let dpr = 1;

  if (status) status.textContent = 'Ready';

  // ---- geometry -----------------------------------------------------------
  const PAPER = [0.95, 0.94, 0.9];
  const SIGNAL = [1.0, 0.35, 0.24];
  const DIM = [0.42, 0.42, 0.45];

  function quad(out, x, y, z, w, h, color, alpha = 1) {
    const [r, g, b] = color;
    const x1 = x + w;
    const y1 = y + h;
    const corners = [
      [x, y], [x1, y], [x1, y1],
      [x, y], [x1, y1], [x, y1],
    ];
    for (const [px, py] of corners) {
      out.push(px, py, z, r, g, b, alpha);
    }
  }

  function line(out, x1, y1, z, x2, y2, width, color, alpha = 1) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.hypot(dx, dy) || 1;
    const nx = (-dy / length) * (width / 2);
    const ny = (dx / length) * (width / 2);
    const [r, g, b] = color;
    const points = [
      [x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny],
      [x1 + nx, y1 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny],
    ];
    for (const [px, py] of points) out.push(px, py, z, r, g, b, alpha);
  }

  function outline(out, x, y, z, w, h, width, color, alpha) {
    line(out, x, y, z, x + w, y, width, color, alpha);
    line(out, x + w, y, z, x + w, y + h, width, color, alpha);
    line(out, x + w, y + h, z, x, y + h, width, color, alpha);
    line(out, x, y + h, z, x, y, width, color, alpha);
  }

  // A "C" built from nine strokes, in a local box of side 1, y up. The intro
  // reveals strokes in order, so the glyph assembles from real geometry.
  const STROKES = [
    [0.78, 0.86, 0.18, 0.86],
    [0.18, 0.86, 0.18, -0.86],
    [0.18, -0.86, 0.78, -0.86],
    [0.78, 0.86, 0.62, 0.7],
    [0.18, 0.86, 0.34, 0.7],
    [0.18, -0.86, 0.34, -0.7],
    [0.78, -0.86, 0.62, -0.7],
    [0.34, 0.7, 0.34, -0.7],
    [0.62, 0.7, 0.62, -0.7],
  ];

  function introGlyph(out, progress, alpha) {
    const shown = Math.min(STROKES.length, Math.ceil(progress * STROKES.length));
    for (let index = 0; index < shown; index += 1) {
      const [x1, y1, x2, y2] = STROKES[index];
      const local = (index + 1) / STROKES.length <= progress ? 1 : (progress * STROKES.length) - index;
      const endX = x1 + (x2 - x1) * Math.max(0, Math.min(1, local));
      const endY = y1 + (y2 - y1) * Math.max(0, Math.min(1, local));
      line(out, x1 * 1400, y1 * 1400, 0, endX * 1400, endY * 1400, 64, PAPER, alpha);
    }
  }

  function sceneQuads(state) {
    const out = [];
    const intro = Math.min(1, introMs / 900);
    const introAlpha = Math.max(0, Math.min(1, 1 - state.progress / 0.55));
    introGlyph(out, intro, introAlpha);
    const near = (index) => Math.max(0, Math.min(1, 1 - Math.abs(state.progress - index) / 0.6));

    const fieldAlpha = near(1);
    for (let column = 0; column < 7; column += 1) {
      for (let row = 0; row < 6; row += 1) {
        const z = -2600 - column * 780;
        const x = (row - 2.5) * 240 + (column % 2 === 0 ? 40 : -40);
        const y = (column % 3 - 1) * 210;
        const width = 150 + ((column * 7 + row * 3) % 5) * 26;
        const alpha = fieldAlpha * Math.max(0.12, 0.6 - column * 0.06);
        outline(out, x, y, z, width, width * 1.35, 3, column % 4 === 0 ? SIGNAL : DIM, alpha);
      }
    }

    const weightAlpha = near(2);
    for (let index = 0; index < 5; index += 1) {
      const width = 26 + index * 26;
      quad(out, -720 + index * 290, -380, -3600, width, 760, index === 4 ? SIGNAL : PAPER, weightAlpha * (0.55 + index * 0.08));
    }

    const marginAlpha = near(3);
    for (let index = 0; index < 12; index += 1) {
      const alpha = 0.18 + (index % 4) * 0.1;
      quad(out, -460, 330 - index * 58, -5000, 920 - (index % 5) * 120, 4, PAPER, marginAlpha * alpha);
    }
    quad(out, -470, 330 - 11 * 58, -5000, 4, 640, SIGNAL, marginAlpha * 0.9);

    const contextAlpha = near(4);
    outline(out, -760, -430, -7000, 1520, 860, 4, PAPER, contextAlpha * 0.5);
    line(out, -200, 0, -7000, 200, 0, 3, SIGNAL, contextAlpha * 0.8);
    line(out, 0, -160, -7000, 0, 160, 3, SIGNAL, contextAlpha * 0.8);
    return out;
  }

  function overlayQuads(state) {
    const out = [];
    const ticks = chapterTicks(state);
    const centerX = cssWidth / 2;
    const baseY = cssHeight - 46;
    for (const tick of ticks) {
      const x = centerX + tick.x - tick.width / 2;
      quad(out, x, baseY, 0, tick.width, tick.active ? 18 : 8, tick.active ? SIGNAL : DIM, tick.reached ? 0.95 : 0.4);
    }
    return out;
  }

  // ---- matrices -----------------------------------------------------------
  function perspective(fovDegrees, aspect, near, far) {
    const f = 1 / Math.tan((fovDegrees * Math.PI) / 360);
    const range = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (near + far) * range, -1,
      0, 0, 2 * near * far * range, 0,
    ]);
  }

  function lookAt(eye, target, up) {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    let length = Math.hypot(zx, zy, zz) || 1;
    zx /= length; zy /= length; zz /= length;
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    length = Math.hypot(xx, xy, xz) || 1;
    xx /= length; xy /= length; xz /= length;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ]);
  }

  function multiply(a, b) {
    const out = new Float32Array(16);
    for (let column = 0; column < 4; column += 1) {
      for (let row = 0; row < 4; row += 1) {
        let sum = 0;
        for (let index = 0; index < 4; index += 1) {
          sum += a[index * 4 + row] * b[column * 4 + index];
        }
        out[column * 4 + row] = sum;
      }
    }
    return out;
  }

  function ortho(width, height) {
    return new Float32Array([
      2 / width, 0, 0, 0,
      0, -2 / height, 0, 0,
      0, 0, 1, 0,
      -1, 1, 0, 1,
    ]);
  }

  // ---- draw ---------------------------------------------------------------
  let viewProj = perspective(40, 1, 10, 40000);

  function upload(vertices) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.DYNAMIC_DRAW);
  }

  function draw(vertices, matrix) {
    if (vertices.length === 0) return;
    upload(vertices);
    gl.uniformMatrix4fv(viewProjLocation, false, matrix);
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 7);
  }

  function resize() {
    const rect = stageBox.getBoundingClientRect();
    cssWidth = Math.max(1, Math.round(rect.width));
    cssHeight = Math.max(1, Math.round(rect.height));
    dpr = Math.min(3, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  function renderNow(state) {
    resize();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    gl.enableVertexAttribArray(positionLocation);
    gl.enableVertexAttribArray(colorLocation);

    const camera = cameraAt(state);
    const projection = perspective(camera.fov, cssWidth / cssHeight, 10, 40000);
    const view = lookAt(camera.position, camera.lookAt, [0, 1, 0]);
    viewProj = multiply(projection, view);
    draw(sceneQuads(state), viewProj);

    const overlayMatrix = ortho(cssWidth, cssHeight);
    gl.disable(gl.DEPTH_TEST);
    draw(overlayQuads(state), overlayMatrix);
    gl.enable(gl.DEPTH_TEST);
    gl.vertexAttribPointer(positionLocation, 3, gl.FLOAT, false, 7 * 4, 0);
    gl.vertexAttribPointer(colorLocation, 4, gl.FLOAT, false, 7 * 4, 3 * 4);
    hooks.frames += 1;
  }

  // Attribute pointers are set once the program is active.
  gl.useProgram(program);
  gl.vertexAttribPointer(positionLocation, 3, gl.FLOAT, false, 7 * 4, 0);
  gl.vertexAttribPointer(colorLocation, 4, gl.FLOAT, false, 7 * 4, 3 * 4);

  // ---- input --------------------------------------------------------------
  const canDraw = () => mayDrawFirstFrame({ readiness, reducedMotion });

  skip.addEventListener('click', () => {
    setChapter(journey, CHAPTERS.length - 1);
    introMs = 900;
    skip.hidden = true;
  });

  window.addEventListener('wheel', (event) => {
    if (!canDraw()) return;
    if (wheel(journey, event.deltaY) !== 0) event.preventDefault();
  }, { passive: false });

  let dragX = null;
  window.addEventListener('pointerdown', (event) => {
    if (!canDraw() || event.target === skip) return;
    dragX = event.clientX;
  });
  window.addEventListener('pointerup', (event) => {
    if (dragX === null) return;
    drag(journey, event.clientX - dragX);
    dragX = null;
  });
  window.addEventListener('pointercancel', () => { dragX = null; });

  window.addEventListener('keydown', (event) => {
    if (!canDraw() || event.target === skip) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const handled = journeyKey(journey, event.key);
    if (handled !== 0) event.preventDefault();
  });

  window.addEventListener('hashchange', () => setChapter(journey, hashChapter()));
  window.addEventListener('resize', resize);

  // ---- loop ---------------------------------------------------------------
  resize();
  const loop = (now) => {
    const delta = Math.min(100, Math.max(0, now - lastFrame));
    lastFrame = now;
    advance(journey, delta);
    if (canDraw()) {
      introMs = Math.min(900, introMs + delta);
      renderNow(journey);
      if (!firstDrawn) {
        firstDrawn = true;
        hooks.firstFrameMs = performance.now();
      }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  hooks.ready = () => readiness.ready;
  hooks.state = () => ({
    progress: journey.progress,
    chapter: journey.chapter,
    target: journey.target,
    steps: journey.steps,
    driftMs: journey.driftMs,
    canvas: [canvas.width, canvas.height],
    dpr,
    css: [cssWidth, cssHeight],
  });
  hooks.canvasSize = () => [canvas.width, canvas.height];
  hooks.setChapter = (index) => {
    setChapter(journey, index);
    return journey.chapter;
  };
  hooks.step = (direction) => {
    journeyKey(journey, direction > 0 ? 'ArrowRight' : 'ArrowLeft');
    return journey.chapter;
  };
  hooks.home = () => { home(journey); return journey.chapter; };
  hooks.endChapter = () => { end(journey); return journey.chapter; };
  hooks.settle = () => {
    advance(journey, 1200);
    introMs = 900;
    return journey.progress;
  };
  hooks.sampleIdle = (milliseconds = 5000) => new Promise((resolve) => {
    const deltas = [];
    let last = performance.now();
    const deadline = last + milliseconds;
    const tick = (now) => {
      deltas.push(now - last);
      last = now;
      if (now < deadline) {
        requestAnimationFrame(tick);
      } else {
        const sorted = deltas.slice(1).sort((a, b) => a - b);
        const at = (fraction) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
        resolve({
          seconds: milliseconds / 1000,
          samples: sorted.length,
          over33: sorted.filter((value) => value > 33).length,
          over50: sorted.filter((value) => value > 50).length,
          max: sorted[sorted.length - 1] ?? 0,
          p95: at(0.95) ?? 0,
        });
      }
    };
    requestAnimationFrame(tick);
  });
  hooks.shellTwin = () => {
    const clean = (node) => (node ? node.textContent : '').replace(/\s+/g, ' ').trim();
    const shell = clean(document.querySelector('[data-shell-text]'));
    const twin = clean(document.querySelector('[data-twin-text]'));
    return { equal: shell === twin, shellLength: shell.length, twinLength: twin.length };
  };
  hooks.measureFrames = (count = 240, warmup = 30) => {
    for (let index = 0; index < warmup; index += 1) {
      renderNow(journey);
      advance(journey, 16.6667);
    }
    const times = [];
    for (let index = 0; index < count; index += 1) {
      const start = performance.now();
      renderNow(journey);
      gl.finish();
      times.push(performance.now() - start);
      advance(journey, 16.6667);
    }
    times.sort((a, b) => a - b);
    const at = (fraction) => times[Math.min(times.length - 1, Math.floor(times.length * fraction))];
    return {
      frames: count,
      p50: at(0.5),
      p95: at(0.95),
      max: times[times.length - 1],
      quads: sceneQuads(journey).length / 42 + overlayQuads(journey).length / 42,
      canvas: [canvas.width, canvas.height],
      dpr,
      renderer: hooks.renderer,
    };
  };
}
