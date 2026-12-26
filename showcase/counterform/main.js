// Counterform entry: one canvas, one camera journey, readiness before the first
// frame. This module owns both GL programs (flat colour and MSDF text), the
// fixed-step loop and the input contract; the journey math lives in journey.js
// and the atlas, field and counter data live in atlas.js, stroke.js and
// counter.js, all of them testable in Node.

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
import { contentBox, layoutFor, readAtlas, screenRange, scissorFor, texelRatio } from './atlas.js';
import { FOCAL_Z, apparentScale, fieldGlyphs } from './stroke.js';
import { counterFan, counterPose, createCounter, occludes } from './counter.js';
import { familyWall, weightShift } from './weight.js';
import { RTL_LINE, joinForms, seamAt, seamLight, transliterationPlate } from './ligature.js';
import { PROSE, caretAt, layerStyle, proseLayout } from './margin.js';
import {
  LABELS,
  PAPER as LABEL_PAPER,
  SIGNAL as RING,
  activation,
  controlsLayout,
  focusRing,
  focusStep,
  pick,
} from './controls.js';
import { createAnnouncer, mirrorState } from './shell.js';
import { chapterFromState, commitChapter, initialChapter } from './links.js';
import { normalizeWheel } from '../../src/input/wheel.js';
import { planFor, startTier } from './tiers.js';
import { attemptFromStorage, cardFor, createBoundary, handleError, retry as retryBoundary } from './restore.js';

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
  atlas: '',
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

  const card = document.getElementById('context-card');
  const cardTitle = document.getElementById('card-title');
  const cardBody = document.getElementById('card-body');
  const cardRetry = document.getElementById('card-retry');
  const cardRead = document.getElementById('card-read');
  const boundary = createBoundary({
    attempt: attemptFromStorage(window.sessionStorage.getItem('counterform-loss')),
  });
  hooks.lost = false;

  function showCard(state) {
    if (!card) return;
    const view = cardFor(state);
    if (!view) {
      card.hidden = true;
      return;
    }
    cardTitle.textContent = view.title;
    cardBody.textContent = view.body;
    cardRetry.hidden = !view.retry;
    card.hidden = false;
  }

  function fail(kind, message) {
    hooks.lost = true;
    handleError(boundary, { kind, chapter: journey.chapter, message });
    window.sessionStorage.setItem('counterform-loss', String(boundary.attempt + 1));
    showCard(boundary);
  }

  cardRetry.addEventListener('click', () => {
    const action = retryBoundary(boundary);
    if (action) {
      // Rebuild renderer, programs, textures and targets by booting the same
      // chapter URL again, so the restored first frame is the deterministic one.
      commitChapter(window.history, action.chapter, CHAPTERS.length, { replace: true });
      window.location.reload();
    }
  });
  cardRead.addEventListener('click', () => {
    twinMode('read-twin');
    if (card) card.hidden = true;
  });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    fail('context', 'the graphics context was lost');
  });

  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  hooks.renderer = String(debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  hooks.rendererVendor = String(debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR));

  // The ladder starts from what this context can actually do. A software
  // renderer is not a tier: it lands on the twin at this URL.
  const start = startTier({
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    renderer: hooks.renderer,
  });
  if (start.tier === 'twin') {
    twinMode('software-gl');
    return;
  }
  const plan = planFor(start.tier);
  hooks.tier = { name: start.tier, plan, ladder: start.ladder };
  const journey = createJourney({ reducedMotion: false, drift: plan.ambient ? {} : { amplitude: 0 } });
  const announcer = createAnnouncer();
  setChapter(journey, initialChapter(window.location.hash));
  commitChapter(window.history, journey.chapter, CHAPTERS.length, { replace: true });

  const readiness = createReadiness([
    { id: 'context', weight: 1 },
    { id: 'program', weight: 2 },
    { id: 'buffer', weight: 1 },
    { id: 'atlas', weight: 3 },
  ]);
  resolveTask(readiness, 'context');

  const solidVertexSource = `#version 300 es
    in vec3 a_position;
    in vec4 a_color;
    uniform mat4 u_viewProj;
    out vec4 v_color;
    void main() {
      v_color = a_color;
      gl_Position = u_viewProj * vec4(a_position, 1.0);
    }
  `;
  const solidFragmentSource = `#version 300 es
    precision mediump float;
    in vec4 v_color;
    out vec4 outColor;
    void main() {
      outColor = v_color;
    }
  `;
  const textVertexSource = `#version 300 es
    in vec3 a_position;
    in vec2 a_uv;
    in float a_fill;
    in float a_weight;
    in vec4 a_color;
    uniform mat4 u_viewProj;
    out vec2 v_uv;
    out float v_fill;
    out float v_weight;
    out vec4 v_color;
    void main() {
      v_uv = a_uv;
      v_fill = a_fill;
      v_weight = a_weight;
      v_color = a_color;
      gl_Position = u_viewProj * vec4(a_position, 1.0);
    }
  `;
  const textFragmentSource = `#version 300 es
    precision mediump float;
    in vec2 v_uv;
    in float v_fill;
    in float v_weight;
    in vec4 v_color;
    uniform sampler2D u_atlas;
    uniform float u_range;
    out vec4 outColor;
    float median(vec3 v) {
      return max(min(v.r, v.g), min(max(v.r, v.g), v.b));
    }
    void main() {
      // One continuous weight axis: the atlas is sampled once and the distance
      // is shifted, so there is no second baked page to cross-fade.
      float d = median(texture(u_atlas, v_uv).rgb) + v_weight;
      // Screen-pixel-range anti-aliasing: u_range is one device pixel in
      // distance-field units at this size and density.
      float fill = smoothstep(0.5 - u_range, 0.5 + u_range, d);
      float band = 1.0 - smoothstep(0.0, u_range * 1.6, abs(d - 0.5));
      float alpha = mix(band, fill, v_fill);
      if (alpha < 0.02) discard;
      outColor = vec4(v_color.rgb, v_color.a * alpha);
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

  function link(vertexSource, fragmentSource) {
    const program = gl.createProgram();
    const vertex = compile(gl.VERTEX_SHADER, vertexSource);
    const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'program link failed');
    }
    return program;
  }

  let solidProgram;
  let textProgram;
  try {
    solidProgram = link(solidVertexSource, solidFragmentSource);
    textProgram = link(textVertexSource, textFragmentSource);
  } catch (error) {
    hooks.error = String(error.message ?? error);
    twinMode('setup-error');
    fail('setup', hooks.error);
    return;
  }
  resolveTask(readiness, 'program');

  const solidBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, solidBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, 512 * 1024, gl.DYNAMIC_DRAW);
  const textBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, textBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, 1024 * 1024, gl.DYNAMIC_DRAW);
  resolveTask(readiness, 'buffer');

  const solid = {
    program: solidProgram,
    position: gl.getAttribLocation(solidProgram, 'a_position'),
    color: gl.getAttribLocation(solidProgram, 'a_color'),
    viewProj: gl.getUniformLocation(solidProgram, 'u_viewProj'),
  };
  const text = {
    program: textProgram,
    position: gl.getAttribLocation(textProgram, 'a_position'),
    uv: gl.getAttribLocation(textProgram, 'a_uv'),
    fill: gl.getAttribLocation(textProgram, 'a_fill'),
    weight: gl.getAttribLocation(textProgram, 'a_weight'),
    color: gl.getAttribLocation(textProgram, 'a_color'),
    viewProj: gl.getUniformLocation(textProgram, 'u_viewProj'),
    range: gl.getUniformLocation(textProgram, 'u_range'),
    atlas: gl.getUniformLocation(textProgram, 'u_atlas'),
  };

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0.031, 0.035, 0.047, 1);

  let atlas = null;
  let texture = null;
  let field = [];
  let chapterThree = null;
  let chapterFour = null;
  let selectionLayer = null;
  let focusIndex = -1;
  let boxes = controlsLayout();
  let selectionRects = [];
  const counter = createCounter();
  let counterStart = 0;

  fetch(new URL('assets/atlas.json', document.baseURI).href)
    .then((response) => {
      if (!response.ok) throw new Error(`atlas.json ${response.status}`);
      return response.json();
    })
    .then((json) => {
      atlas = readAtlas(json);
      hooks.atlas = `${atlas.face.family} ${atlas.metrics.emSize}px, ${atlas.glyphs.length} glyphs, ${atlas.atlas.width}x${atlas.atlas.height}`;
      const image = new Image();
      image.src = new URL('assets/atlas.png', document.baseURI).href;
      return image.decode().then(() => {
        texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        field = fieldGlyphs(atlas, { columns: plan.fieldColumns });
        chapterThree = buildChapterThree(atlas);
        chapterFour = buildChapterFour(atlas);
        buildSelectionLayer(chapterFour);
        resolveTask(readiness, 'atlas');
      });
    })
    .catch((error) => {
      hooks.error = String(error?.message ?? error);
      twinMode('asset-error');
      fail('asset', hooks.error);
    });

  let introMs = 0;
  let lastFrame = performance.now();
  let firstDrawn = false;
  let cssWidth = 1;
  let cssHeight = 1;
  let dpr = 1;

  // ---- geometry -----------------------------------------------------------
  const PAPER = [0.95, 0.94, 0.9];
  const SIGNAL = [1.0, 0.35, 0.24];
  const DIM = [0.42, 0.42, 0.45];

  function pushQuad(out, x, y, z, w, h, color, alpha = 1) {
    const [r, g, b] = color;
    const x1 = x + w;
    const y1 = y + h;
    const corners = [[x, y], [x1, y], [x1, y1], [x, y], [x1, y1], [x, y1]];
    for (const [px, py] of corners) out.push(px, py, z, r, g, b, alpha);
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

  const STROKES = [
    [0.78, 0.86, 0.18, 0.86], [0.18, 0.86, 0.18, -0.86], [0.18, -0.86, 0.78, -0.86],
    [0.78, 0.86, 0.62, 0.7], [0.18, 0.86, 0.34, 0.7], [0.18, -0.86, 0.34, -0.7],
    [0.78, -0.86, 0.62, -0.7], [0.34, 0.7, 0.34, -0.7], [0.62, 0.7, 0.62, -0.7],
  ];

  function sceneQuads(state) {
    const out = [];
    const intro = Math.min(1, introMs / 900);
    const introAlpha = Math.max(0, Math.min(1, 1 - state.progress / 0.55));
    if (introAlpha > 0.01) {
      const shown = Math.min(STROKES.length, Math.ceil(intro * STROKES.length));
      for (let index = 0; index < shown; index += 1) {
        const [x1, y1, x2, y2] = STROKES[index];
        const local = (index + 1) / STROKES.length <= intro ? 1 : (intro * STROKES.length) - index;
        const endX = x1 + (x2 - x1) * Math.max(0, Math.min(1, local));
        const endY = y1 + (y2 - y1) * Math.max(0, Math.min(1, local));
        line(out, x1 * 1400, y1 * 1400, 0, endX * 1400, endY * 1400, 64, PAPER, introAlpha);
      }
    }

    const near = (index) => Math.max(0, Math.min(1, 1 - Math.abs(state.progress - index) / 0.6));

    const weightAlpha = near(2);
    if (weightAlpha > 0.01 && chapterThree) {
      const { join } = chapterThree;
      const seamT = Math.sin(performance.now() / 1700) * 0.5 + 0.5;
      const light = seamLight(seamT);
      if (light > 0.02) {
        pushQuad(out, join.seam.x + seamAt(seamT) - join.seam.width / 2, join.seam.y - join.seam.height / 2 + 40, join.seam.z, join.seam.width, join.seam.height, SIGNAL, weightAlpha * light);
      }
    }

    const marginAlpha = near(3);
    if (marginAlpha > 0.01 && chapterFour) {
      const t = Math.max(0, Math.min(1, state.progress - 3));
      const caret = caretAt(t, chapterFour.prose, { reducedMotion: state.reducedMotion });
      if (caret.alpha > 0.01) {
        pushQuad(out, PROSE.x + caret.x, caret.y, PROSE.z + 2, caret.width, caret.height, SIGNAL, marginAlpha * caret.alpha);
      }
    }

    const contextAlpha = near(4);
    if (contextAlpha > 0.01) {
      outline(out, -760, -430, -7000, 1520, 860, 4, PAPER, contextAlpha * 0.5);
      line(out, -200, 0, -7000, 200, 0, 3, SIGNAL, contextAlpha * 0.8);
      line(out, 0, -160, -7000, 0, 160, 3, SIGNAL, contextAlpha * 0.8);
    }
    return out;
  }

  function overlayQuads(state) {
    const out = [];
    const ticks = chapterTicks(state);
    const centerX = cssWidth / 2;
    const baseY = cssHeight - 46;
    for (const tick of ticks) {
      const x = centerX + tick.x - tick.width / 2;
      pushQuad(out, x, baseY, 0, tick.width, tick.active ? 18 : 8, tick.active ? SIGNAL : DIM, tick.reached ? 0.95 : 0.4);
    }
    if (focusIndex >= 0 && focusIndex < boxes.length) {
      const ring = focusRing(boxes[focusIndex]);
      outline(out, ring.x, ring.y, 0, ring.w, ring.h, ring.width, ring.color, 0.95);
    }
    for (const rect of selectionRects) {
      pushQuad(out, rect.x, rect.y, 0, rect.w, rect.h, SIGNAL, 0.22);
    }
    return out;
  }

  function textVertex(out, x, y, z, u, v, fill, weight, color, alpha) {
    const [r, g, b] = color;
    out.push(x, y, z, u, v, fill, weight, r, g, b, alpha);
  }

  function pushGlyph(out, glyph, fill, weight, color, alpha) {
    textVertex(out, glyph.x, glyph.y, glyph.z, glyph.u0, glyph.v0, fill, weight, color, alpha);
    textVertex(out, glyph.x + glyph.w, glyph.y, glyph.z, glyph.u1, glyph.v0, fill, weight, color, alpha);
    textVertex(out, glyph.x + glyph.w, glyph.y + glyph.h, glyph.z, glyph.u1, glyph.v1, fill, weight, color, alpha);
    textVertex(out, glyph.x, glyph.y, glyph.z, glyph.u0, glyph.v0, fill, weight, color, alpha);
    textVertex(out, glyph.x + glyph.w, glyph.y + glyph.h, glyph.z, glyph.u1, glyph.v1, fill, weight, color, alpha);
    textVertex(out, glyph.x, glyph.y + glyph.h, glyph.z, glyph.u0, glyph.v1, fill, weight, color, alpha);
  }

  function buildChapterThree(atlasRef) {
    const wall = familyWall(atlasRef, { size: 300, z: -3700 });
    const join = joinForms({ size: 420, z: -3750 });
    const left = layoutFor(atlasRef, join.left.char, { size: join.left.size });
    const right = layoutFor(atlasRef, join.right.char, { size: join.right.size });
    const plate = transliterationPlate({ size: 46, z: -3600 });
    const plateLayout = layoutFor(atlasRef, plate.text, { size: plate.size });
    return { wall, join, left, right, plate, plateLayout };
  }

  function buildChapterFour(atlasRef) {
    const shell = document.querySelector('[data-shell-text]');
    const paragraphs = [...shell.querySelectorAll('#chapter-4 p')].map((node) => node.textContent.trim());
    const prose = proseLayout(atlasRef, paragraphs);
    return { prose, paragraphs };
  }

  /** The transparent selectable copy of the GL column, with the same text. */
  function buildSelectionLayer(chapterFourState) {
    const style = layerStyle(chapterFourState.prose);
    selectionLayer = document.createElement('div');
    selectionLayer.className = 'text-layer';
    selectionLayer.setAttribute('aria-hidden', 'true');
    selectionLayer.textContent = style.text;
    selectionLayer.style.width = `${style.width}px`;
    selectionLayer.style.fontFamily = style.fontFamily;
    selectionLayer.style.fontSize = `${style.fontSize}px`;
    selectionLayer.style.lineHeight = `${style.lineHeight}px`;
    document.body.appendChild(selectionLayer);
  }

  /** The field wall's glyph quads, as the text program's packed vertices. */
  function fieldVerts(state) {
    if (!atlas || field.length === 0) return [];
    const alpha = Math.max(0, Math.min(1, 1 - Math.abs(state.progress - 1) / 0.6));
    if (alpha <= 0.01) return [];
    const out = [];
    for (const quad of field) {
      const fade = alpha * (quad.resolve === 0 ? 0.5 : 0.24 + quad.resolve * 0.5);
      const [r, g, b] = quad.column % 5 === 0 ? SIGNAL : PAPER;
      pushGlyph(out, quad, quad.resolve, 0, [r, g, b], fade);
    }
    return out;
  }

  /** Chapter 3: the five-weight wall, two forms and a seam, the transliteration. */
  function weightVerts(state) {
    const alpha = Math.max(0, Math.min(1, 1 - Math.abs(state.progress - 2) / 0.6));
    if (alpha <= 0.01 || !chapterThree) return [];
    const out = [];
    const { wall, join, left, right, plate, plateLayout } = chapterThree;
    for (const column of wall.columns) {
      const color = column.index === wall.columns.length - 1 ? SIGNAL : PAPER;
      for (const glyph of column.quads) {
        pushGlyph(out, glyph, 1, column.shift, color, alpha * 0.9);
      }
    }
    for (const glyph of left.glyphs) {
      pushGlyph(out, { ...glyph, x: join.left.x + glyph.x, y: join.left.y + glyph.y, z: join.left.z }, 1, 0, PAPER, alpha);
    }
    for (const glyph of right.glyphs) {
      pushGlyph(out, { ...glyph, x: join.right.x + glyph.x, y: join.right.y + glyph.y, z: join.right.z }, 1, 0, PAPER, alpha);
    }
    for (const glyph of plateLayout.glyphs) {
      pushGlyph(out, { ...glyph, x: plate.x + glyph.x, y: plate.y + glyph.y, z: plate.z }, 1, 0, SIGNAL, alpha * 0.85);
    }
    return out;
  }

  function proseVerts(state) {
    const alpha = Math.max(0, Math.min(1, 1 - Math.abs(state.progress - 3) / 0.6));
    if (alpha <= 0.01 || !chapterFour) return [];
    const out = [];
    for (const quad of chapterFour.prose.quads) {
      pushGlyph(out, quad, 1, 0, PAPER, alpha * 0.94);
    }
    return out;
  }

  /** The five labels in the overlay, y down, the active one bright. */
  function labelVerts(state) {
    if (!atlas) return [];
    const out = [];
    const size = 15;
    for (const box of boxes) {
      const layout = layoutFor(atlas, box.title, { size });
      const active = box.index === state.chapter;
      const color = active ? LABEL_PAPER : DIM;
      const alpha = active ? 0.98 : 0.62;
      const baseline = box.y + 28;
      for (const glyph of layout.glyphs) {
        const x = box.x + glyph.x;
        const top = baseline - (glyph.y + glyph.h);
        textVertex(out, x, top, 0, glyph.u0, glyph.v1, 1, 0, color, alpha);
        textVertex(out, x + glyph.w, top, 0, glyph.u1, glyph.v1, 1, 0, color, alpha);
        textVertex(out, x + glyph.w, top + glyph.h, 0, glyph.u1, glyph.v0, 1, 0, color, alpha);
        textVertex(out, x, top, 0, glyph.u0, glyph.v1, 1, 0, color, alpha);
        textVertex(out, x + glyph.w, top + glyph.h, 0, glyph.u1, glyph.v0, 1, 0, color, alpha);
        textVertex(out, x, top + glyph.h, 0, glyph.u0, glyph.v0, 1, 0, color, alpha);
      }
    }
    return out;
  }

  /** The counter volume: a lit fan drawn after the text so it occludes it. */
  function counterVerts(state) {
    const alpha = Math.max(0, Math.min(1, 1 - Math.abs(state.progress - 1) / 0.6));
    if (alpha <= 0.01) return [];
    const pose = counterPose(counter, performance.now() - counterStart);
    const out = [];
    for (const [x, y, z, light] of counterFan(counter, pose, 48)) {
      const shade = 0.18 + light * 0.82;
      out.push(x, y, z, 1.0 * shade, 0.42 * shade, 0.28 * shade, alpha * 0.96);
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
  function upload(buffer, vertices) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.DYNAMIC_DRAW);
  }

  function drawSolid(vertices, matrix) {
    if (vertices.length === 0) return;
    gl.useProgram(solid.program);
    upload(solidBuffer, vertices);
    gl.uniformMatrix4fv(solid.viewProj, false, matrix);
    gl.vertexAttribPointer(solid.position, 3, gl.FLOAT, false, 7 * 4, 0);
    gl.vertexAttribPointer(solid.color, 4, gl.FLOAT, false, 7 * 4, 3 * 4);
    gl.enableVertexAttribArray(solid.position);
    gl.enableVertexAttribArray(solid.color);
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 7);
  }

  function drawText(vertices, matrix, size = 40) {
    if (vertices.length === 0 || !texture) return;
    gl.useProgram(text.program);
    upload(textBuffer, vertices);
    gl.uniformMatrix4fv(text.viewProj, false, matrix);
    gl.uniform1f(text.range, screenRange(atlas, size, dpr));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(text.atlas, 0);
    const stride = 11 * 4;
    gl.vertexAttribPointer(text.position, 3, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(text.uv, 2, gl.FLOAT, false, stride, 3 * 4);
    gl.vertexAttribPointer(text.fill, 1, gl.FLOAT, false, stride, 5 * 4);
    gl.vertexAttribPointer(text.weight, 1, gl.FLOAT, false, stride, 6 * 4);
    gl.vertexAttribPointer(text.color, 4, gl.FLOAT, false, stride, 7 * 4);
    gl.enableVertexAttribArray(text.position);
    gl.enableVertexAttribArray(text.uv);
    gl.enableVertexAttribArray(text.fill);
    gl.enableVertexAttribArray(text.weight);
    gl.enableVertexAttribArray(text.color);
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 11);
  }

  function resize() {
    const rect = stageBox.getBoundingClientRect();
    cssWidth = Math.max(1, Math.round(rect.width));
    cssHeight = Math.max(1, Math.round(rect.height));
    dpr = Math.min(plan.dprCap, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  let lastQuads = 0;

  function renderNow(state) {
    resize();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const camera = cameraAt(state);
    const projection = perspective(camera.fov, cssWidth / cssHeight, 10, 40000);
    const view = lookAt(camera.position, camera.lookAt, [0, 1, 0]);
    const viewProj = multiply(projection, view);

    // The content pass is scissored to the box the layout uses (v3 W1): nothing the chapters draw
    // can appear under the rail or past the right margin, so a type row cannot run out of the
    // picture and the review harness's edge-ink row is zero by construction rather than by care.
    const box = contentBox({ width: cssWidth, height: cssHeight });
    const scissor = scissorFor(box, cssHeight, dpr);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(scissor.x, scissor.y, scissor.w, scissor.h);
    const flat = sceneQuads(state);
    drawSolid(flat, viewProj);
    const glyphs = fieldVerts(state);
    drawText(glyphs, viewProj, 40);
    const weights = weightVerts(state);
    drawText(weights, viewProj, 200);
    const prose = proseVerts(state);
    drawText(prose, viewProj, 15);
    const volume = counterVerts(state);
    drawSolid(volume, viewProj);
    // The chrome pass is not clipped: the strip sits at the frame's edge by design.
    gl.disable(gl.SCISSOR_TEST);

    const overlayMatrix = ortho(cssWidth, cssHeight);
    gl.disable(gl.DEPTH_TEST);
    drawSolid(overlayQuads(state), overlayMatrix);
    const labels = labelVerts(state);
    drawText(labels, overlayMatrix, 15);
    gl.enable(gl.DEPTH_TEST);

    lastQuads = flat.length / 42 + volume.length / 42 + (glyphs.length + weights.length + prose.length + labels.length) / 66;
    hooks.frames += 1;
  }

  // ---- input --------------------------------------------------------------
  const canDraw = () => mayDrawFirstFrame({ readiness, reducedMotion, contextLost: hooks.lost === true });

  skip.addEventListener('click', () => {
    setChapter(journey, CHAPTERS.length - 1);
    introMs = 900;
    skip.hidden = true;
  });

  // The page is one fixed 100dvh screen: html.gl and body both set overflow: hidden, so the
  // document has no scroll range and there is nothing to cancel. Research 16 section 5: a
  // passive listener receives non-cancelable events and is enough here, so never preventDefault.
  window.addEventListener('wheel', (event) => {
    if (!canDraw()) return;
    const delta = normalizeWheel(event, { viewport: window.innerHeight });
    if (!delta) return;
    wheel(journey, delta.y);
  }, { passive: true });

  let dragX = null;
  let press = null;
  window.addEventListener('pointerdown', (event) => {
    if (!canDraw() || event.target === skip) return;
    dragX = event.clientX;
    press = { x: event.clientX, y: event.clientY };
  });
  window.addEventListener('pointerup', (event) => {
    if (dragX === null) return;
    const travel = Math.hypot(event.clientX - (press?.x ?? event.clientX), event.clientY - (press?.y ?? event.clientY));
    drag(journey, event.clientX - dragX);
    dragX = null;
    if (press && travel < 6) {
      const index = pick(boxes, event.clientX, event.clientY);
      if (index >= 0) {
        focusIndex = index;
        if (links[index]) links[index].focus({ preventScroll: true });
        activateLabel(index);
      }
    }
    press = null;
  });
  window.addEventListener('pointercancel', () => { dragX = null; press = null; });

  window.addEventListener('keydown', (event) => {
    if (!canDraw() || event.target === skip) return;
    if (event.target === stageBox || (typeof links !== 'undefined' && links.includes(event.target))) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const handled = journeyKey(journey, event.key);
    if (handled !== 0) event.preventDefault();
  });

  let suppressCommitFor = -1;
  window.addEventListener('hashchange', () => {
    const index = initialChapter(window.location.hash);
    if (index !== journey.chapter) suppressCommitFor = index;
    setChapter(journey, index);
    syncMirror();
    announceChapter();
  });
  window.addEventListener('popstate', (event) => {
    const index = chapterFromState(event.state, window.location.hash, CHAPTERS.length);
    if (index !== journey.chapter) suppressCommitFor = index;
    setChapter(journey, index);
    syncMirror();
    announceChapter();
  });
  window.addEventListener('resize', resize);
  document.addEventListener('selectionchange', () => {
    const selection = window.getSelection();
    selectionRects = [];
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    for (const rect of range.getClientRects()) {
      selectionRects.push({ x: rect.left, y: rect.top, w: rect.width, h: rect.height });
    }
  });

  // ---- focus model and mirror --------------------------------------------
  const shell = document.querySelector('[data-shell-text]');
  const links = [1, 2, 3, 4, 5].map((index) => document.getElementById(`chapter-link-${index}`));

  function syncMirror() {
    const mirror = mirrorState({ chapter: journey.chapter, focus: focusIndex < 0 ? journey.chapter : focusIndex });
    links.forEach((link, index) => {
      if (link) link.setAttribute('aria-current', index === mirror.ariaCurrent ? 'page' : 'false');
    });
    if (shell) shell.setAttribute('data-chapter', String(mirror.chapter + 1));
    stageBox.setAttribute('aria-label', mirror.label);
  }

  function announceChapter() {
    const message = announcer.announce(journey.chapter);
    if (message && live) live.textContent = message;
  }

  function activateLabel(index) {
    const act = activation(index);
    setChapter(journey, act.chapter);
    syncMirror();
    announceChapter();
    suppressCommitFor = act.chapter;
    commitChapter(window.history, act.chapter, CHAPTERS.length);
  }

  links.forEach((link, index) => {
    if (!link) return;
    link.addEventListener('focus', () => {
      focusIndex = index;
      syncMirror();
    });
    link.addEventListener('click', () => {
      setChapter(journey, index);
      syncMirror();
      announceChapter();
      suppressCommitFor = index;
      commitChapter(window.history, index, CHAPTERS.length);
    });
    link.addEventListener('keydown', (event) => {
      if (event.key === ' ') {
        event.preventDefault();
        link.click();
      }
    });
  });

  stageBox.addEventListener('focus', () => {
    if (focusIndex < 0) focusIndex = journey.chapter;
    syncMirror();
  });
  stageBox.addEventListener('keydown', (event) => {
    const base = focusIndex < 0 ? journey.chapter : focusIndex;
    if (event.key === 'Enter' || event.key === ' ') {
      activateLabel(base);
      event.preventDefault();
      return;
    }
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (step !== 0) {
      focusIndex = focusStep(base, step);
      if (links[focusIndex]) links[focusIndex].focus({ preventScroll: true });
      event.preventDefault();
    }
  });
  syncMirror();
  announceChapter();
  let lastChapter = journey.chapter;

  // ---- loop ---------------------------------------------------------------
  resize();
  counterStart = performance.now();
  const loop = (now) => {
    const delta = Math.min(100, Math.max(0, now - lastFrame));
    lastFrame = now;
    advance(journey, delta);
    if (journey.chapter !== lastChapter) {
      lastChapter = journey.chapter;
      syncMirror();
      announceChapter();
      if (suppressCommitFor !== journey.chapter) commitChapter(window.history, journey.chapter, CHAPTERS.length);
      suppressCommitFor = -1;
    }
    if (status && !status.hidden) {
      status.textContent = readiness.ready ? 'Ready' : `Loading ${Math.round(readiness.progress * 100)}%`;
    }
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
    quads: lastQuads,
    atlas: hooks.atlas,
  });
  hooks.setChapter = (index) => { setChapter(journey, index); return journey.chapter; };
  hooks.step = (direction) => { journeyKey(journey, direction > 0 ? 'ArrowRight' : 'ArrowLeft'); return journey.chapter; };
  hooks.home = () => { home(journey); return journey.chapter; };
  hooks.endChapter = () => { end(journey); return journey.chapter; };
  hooks.settle = () => { advance(journey, 1200); introMs = 900; return journey.progress; };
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
      const started = performance.now();
      renderNow(journey);
      gl.finish();
      times.push(performance.now() - started);
      advance(journey, 16.6667);
    }
    times.sort((a, b) => a - b);
    const at = (fraction) => times[Math.min(times.length - 1, Math.floor(times.length * fraction))];
    return {
      frames: count,
      p50: at(0.5),
      p95: at(0.95),
      max: times[times.length - 1],
      quads: lastQuads,
      canvas: [canvas.width, canvas.height],
      dpr,
      renderer: hooks.renderer,
    };
  };
  hooks.measureChapters = (framesPerChapter = 60, warmup = 10) => {
    const original = journey.chapter;
    const rows = [];
    const all = [];
    for (let chapter = 0; chapter < CHAPTERS.length; chapter += 1) {
      setChapter(journey, chapter);
      advance(journey, 1200);
      introMs = 900;
      for (let index = 0; index < warmup; index += 1) {
        renderNow(journey);
        advance(journey, 16.6667);
      }
      const times = [];
      for (let index = 0; index < framesPerChapter; index += 1) {
        const started = performance.now();
        renderNow(journey);
        gl.finish();
        times.push(performance.now() - started);
        advance(journey, 16.6667);
      }
      times.sort((a, b) => a - b);
      const at = (fraction) => times[Math.min(times.length - 1, Math.floor(times.length * fraction))];
      rows.push({
        chapter,
        p50: Number(at(0.5).toFixed(3)),
        p95: Number(at(0.95).toFixed(3)),
        max: Number(times[times.length - 1].toFixed(3)),
        quads: lastQuads,
      });
      all.push(...times);
    }
    setChapter(journey, original);
    advance(journey, 1200);
    all.sort((a, b) => a - b);
    const at = (fraction) => all[Math.min(all.length - 1, Math.floor(all.length * fraction))];
    return {
      frames: all.length,
      p50: Number(at(0.5).toFixed(3)),
      p95: Number(at(0.95).toFixed(3)),
      max: Number(all[all.length - 1].toFixed(3)),
      chapters: rows,
      canvas: [canvas.width, canvas.height],
      dpr,
      renderer: hooks.renderer,
    };
  };
  hooks.counterOcclusion = () => {
    const pose = counterPose(counter, performance.now() - counterStart);
    return { pose, occluded: field.filter((quad) => occludes(counter, pose, quad)).length };
  };
  hooks.crispness = () => (atlas ? [1, 1.75, 2].map((value) => ({
    dpr: value, texels: texelRatio(atlas, 40, value), range: screenRange(atlas, 40, value),
  })) : []);
  hooks.layout = (text, size = 40) => (atlas ? layoutFor(atlas, text, { size }).count : 0);
  hooks.fieldCount = () => field.length;
  hooks.apparent = (z) => apparentScale(z, FOCAL_Z);
  hooks.mirror = () => ({
    chapter: journey.chapter,
    focus: focusIndex,
    shellChapter: shell ? Number(shell.getAttribute('data-chapter')) - 1 : -1,
    shellFocus: document.activeElement && document.activeElement.id ? document.activeElement.id : '',
    ariaCurrent: links.reduce((found, link, index) => (link && link.getAttribute('aria-current') === 'page' ? index : found), -1),
    label: stageBox.getAttribute('aria-label'),
  });
  hooks.labels = () => boxes.map((box) => ({ ...box, focused: box.index === focusIndex }));
  hooks.activateLabel = (index) => { activateLabel(index); return journey.chapter; };
  hooks.focusLabel = (index) => {
    focusIndex = focusStep(index, 0);
    if (links[focusIndex]) links[focusIndex].focus({ preventScroll: true });
    return focusIndex;
  };
  hooks.prose = () => (chapterFour ? {
    lines: chapterFour.prose.lineCount,
    quads: chapterFour.prose.quads.length,
    height: chapterFour.prose.height,
    width: chapterFour.prose.width,
    layerText: selectionLayer ? selectionLayer.textContent.length : 0,
    selectable: selectionLayer ? getComputedStyle(selectionLayer).userSelect : '',
    caret: caretAt(Math.max(0, Math.min(1, journey.progress - 3)), chapterFour.prose, { reducedMotion }),
  } : null);
  hooks.selection = () => ({
    text: window.getSelection() ? window.getSelection().toString() : '',
    rects: selectionRects.length,
  });
  hooks.targets = () => boxes.map((box) => ({ index: box.index, w: box.w, h: box.h, ok: box.w >= 44 && box.h >= 44 }));
  hooks.forceLoss = () => {
    const lose = gl.getExtension('WEBGL_lose_context');
    if (!lose) return false;
    lose.loseContext();
    return true;
  };
  hooks.restoreState = () => ({
    phase: boundary.phase,
    chapter: boundary.chapter,
    attempt: boundary.attempt,
    terminal: boundary.terminal,
    card: cardFor(boundary),
    cardVisible: card ? card.hidden === false : false,
    cardTitle: cardTitle ? cardTitle.textContent : '',
    cardBody: cardBody ? cardBody.textContent : '',
    retryVisible: cardRetry ? cardRetry.hidden === false : false,
  });
  hooks.readTwin = () => {
    cardRead.click();
    return { canvasCreated: hooks.canvasCreated, twin: document.documentElement.classList.contains('twin-mode') };
  };
}
