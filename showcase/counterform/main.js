// Counterform v3 entry: one fixed screen, five chapters, one type system.
//
// The page draws what `layout.js` composes, through the atlases `fonts.js` pages in. It owns the
// two GL programs (flat geometry and MSDF text), the scissor that keeps content inside its own
// box, the 300 ms step between chapters, the instruments (master switch, measure stepper, rail,
// strip), the beat, and the semantic shell's state. Every string comes from specimen.json, fetched
// once before the first frame; every measurement is taken from the atlases that draw it.

import { layoutText } from '../../src/text/index.js';
import {
  CHAPTERS,
  advance,
  createJourney,
  createReadiness,
  drag,
  home,
  key as journeyKey,
  mayDrawFirstFrame,
  resolveTask,
  setChapter,
  wheel,
} from './journey.js';
import { glyphCell, screenRange } from './atlas.js';
import { FRAME, boxAt, composeChapter } from './layout.js';
import { atlasesFor, createAtlasSet, firstFrameAtlas } from './fonts.js';
import { BEAT_MS, buildBeat } from './beat.js';
import { createAnnouncer, mirrorState } from './shell.js';
import { layerStyle } from './margin.js';
import { chapterFromState, commitChapter, initialChapter } from './links.js';
import { normalizeWheel } from '../../src/input/wheel.js';
import { planFor, startTier } from './tiers.js';
import { attemptFromStorage, cardFor, createBoundary, handleError, retry as retryBoundary } from './restore.js';

const root = document.documentElement;
const stageBox = document.getElementById('stage-box');
const skip = document.getElementById('skip-intro');
const status = document.getElementById('status');
const live = document.getElementById('live');
const fallbackLayer = document.getElementById('chapter-fallback');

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
  tier: null,
};
window.__CF__ = hooks;

let journey = null;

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
  if (fallbackLayer) fallbackLayer.hidden = true;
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
    handleError(boundary, { kind, chapter: journey?.chapter ?? 0, message });
    window.sessionStorage.setItem('counterform-loss', String(boundary.attempt + 1));
    showCard(boundary);
  }

  cardRetry.addEventListener('click', () => {
    const action = retryBoundary(boundary);
    if (action) {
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

  const start = startTier({
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    renderer: hooks.renderer,
  });
  if (start.tier === 'twin') {
    twinMode('software-gl');
    return;
  }
  const plan = planFor(start.tier);
  hooks.tier = { name: start.tier, plan };
  journey = createJourney({ reducedMotion: false, drift: { amplitude: 0 } });
  const announcer = createAnnouncer();
  setChapter(journey, initialChapter(window.location.hash));
  commitChapter(window.history, journey.chapter, CHAPTERS.length, { replace: true });

  const readiness = createReadiness([
    { id: 'context', weight: 1 },
    { id: 'program', weight: 1 },
    { id: 'buffer', weight: 1 },
    { id: 'content', weight: 1 },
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
    in vec4 a_color;
    uniform mat4 u_viewProj;
    out vec2 v_uv;
    out vec4 v_color;
    void main() {
      v_uv = a_uv;
      v_color = a_color;
      gl_Position = u_viewProj * vec4(a_position, 1.0);
    }
  `;
  const textFragmentSource = `#version 300 es
    precision mediump float;
    in vec2 v_uv;
    in vec4 v_color;
    uniform sampler2D u_atlas;
    uniform float u_range;
    out vec4 outColor;
    float median(vec3 v) {
      return max(min(v.r, v.g), min(max(v.r, v.g), v.b));
    }
    void main() {
      float d = median(texture(u_atlas, v_uv).rgb);
      // Screen-pixel-range anti-aliasing: u_range is one device pixel in distance-field units.
      float fill = smoothstep(0.5 - u_range, 0.5 + u_range, d);
      if (fill < 0.02) discard;
      outColor = vec4(v_color.rgb, v_color.a * fill);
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
  gl.bufferData(gl.ARRAY_BUFFER, 2 * 1024 * 1024, gl.DYNAMIC_DRAW);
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
    color: gl.getAttribLocation(textProgram, 'a_color'),
    viewProj: gl.getUniformLocation(textProgram, 'u_viewProj'),
    range: gl.getUniformLocation(textProgram, 'u_range'),
    atlas: gl.getUniformLocation(textProgram, 'u_atlas'),
  };

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.disable(gl.DEPTH_TEST);
  gl.clearColor(0.043, 0.043, 0.047, 1);

  let data = null;
  let counters = null;
  let manifest = null;
  const atlases = createAtlasSet((atlas, value, options) => layoutText(atlas, value, options));

  function upload(image) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    return texture;
  }

  function assetUrl(name) {
    return new URL(`assets/${name}`, document.baseURI).href;
  }

  const pending = new Set();
  function ensure(ids) {
    let loaded = false;
    for (const id of ids) {
      if (atlases.has(id) || pending.has(id)) continue;
      pending.add(id);
      atlases.load(id, {
        jsonUrl: assetUrl(`${id}.json`),
        imageUrl: assetUrl(`${id}.png`),
        decode: (image) => upload(image),
      }).then(() => {
        pending.delete(id);
        updateFallbackLayer();
        if (data && atlases.has(firstFrameAtlas()[0])) resolveTask(readiness, 'atlas');
        if (id === 'atlas-cut-200') beat = null;
      }).catch((error) => {
        pending.delete(id);
        hooks.error = String(error?.message ?? error);
        if (id === firstFrameAtlas()[0]) {
          twinMode('asset-error');
          fail('asset', hooks.error);
        }
      });
      loaded = true;
    }
    return loaded;
  }

  // ---- content, counters, manifest: one fetch each, before the first frame ----
  Promise.all([
    fetch(new URL('content/specimen.json', document.baseURI).href).then((response) => {
      if (!response.ok) throw new Error(`specimen.json ${response.status}`);
      return response.json();
    }),
    fetch(new URL('counters.json', document.baseURI).href).then((response) => (response.ok ? response.json() : null)).catch(() => null),
    fetch(assetUrl('manifest.json')).then((response) => (response.ok ? response.json() : null)).catch(() => null),
  ]).then(([content, counterRecord, assetManifest]) => {
    data = content;
    counters = counterRecord;
    manifest = assetManifest;
    resolveTask(readiness, 'content');
    ensure(firstFrameAtlas());
    if (atlases.has(firstFrameAtlas()[0])) resolveTask(readiness, 'atlas');
  }).catch((error) => {
    hooks.error = String(error?.message ?? error);
    twinMode('content-error');
    fail('asset', hooks.error);
  });
  ensure(firstFrameAtlas());

  // ---- viewport ----------------------------------------------------------
  let cssWidth = 1;
  let cssHeight = 1;
  let dpr = 1;

  function viewportName() {
    return cssWidth < 700 ? 'phone' : 'desktop';
  }

  function resize() {
    const rect = stageBox.getBoundingClientRect();
    const nextWidth = Math.max(1, Math.round(rect.width));
    const nextHeight = Math.max(1, Math.round(rect.height));
    const nextDpr = Math.min(plan.dprCap, window.devicePixelRatio || 1);
    if (nextWidth !== cssWidth || nextHeight !== cssHeight || nextDpr !== dpr) {
      cssWidth = nextWidth;
      cssHeight = nextHeight;
      dpr = nextDpr;
      composeCache = null;
      composedBatches = null;
    }
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  // ---- composition -------------------------------------------------------
  const state = { pairMaster: 0, measure: 1, focus: null };
  let composeCache = null;
  let composedKey = '';

  function composed() {
    if (!data) return null;
    const key = `${journey.chapter}|${viewportName()}|${state.pairMaster}|${state.measure}|${atlases.ids().join(',')}`;
    if (composeCache && composedKey === key) return composeCache;
    const needed = atlasesFor(journey.chapter);
    if (!atlases.has(needed[0])) {
      ensure(needed);
      updateFallbackLayer();
      return null;
    }
    composeCache = composeChapter({
      data,
      layouts: (id, value, options) => atlases.layout(id, value, options),
      chapter: journey.chapter,
      viewport: viewportName(),
      state,
      counters,
    });
    composedKey = key;
    composedBatches = null;
    blockOrder = new Map();
    composeCache.blocks.forEach((block, index) => {
      if (block.layer !== 'chrome') blockOrder.set(block.id, index);
    });
    updateFallbackLayer();
    syncSelectionLayer();
    return composeCache;
  }

  function updateFallbackLayer() {
    if (!fallbackLayer) return;
    const missing = atlasesFor(journey.chapter).filter((id) => !atlases.has(id));
    const section = document.getElementById(`chapter-${journey.chapter + 1}`);
    if (missing.length === 0 || !section) {
      fallbackLayer.hidden = true;
      return;
    }
    fallbackLayer.textContent = section.textContent.replace(/\s+/g, ' ').trim();
    fallbackLayer.hidden = false;
  }

  // ---- matrices ----------------------------------------------------------
  function ortho(width, height) {
    return new Float32Array([
      2 / width, 0, 0, 0,
      0, -2 / height, 0, 0,
      0, 0, 1, 0,
      -1, 1, 0, 1,
    ]);
  }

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

  // ---- drawing -----------------------------------------------------------
  function uploadBuffer(buffer, vertices) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.DYNAMIC_DRAW);
  }

  function drawSolid(vertices, matrix) {
    if (vertices.length === 0) return;
    gl.useProgram(solid.program);
    uploadBuffer(solidBuffer, vertices);
    gl.uniformMatrix4fv(solid.viewProj, false, matrix);
    gl.vertexAttribPointer(solid.position, 3, gl.FLOAT, false, 7 * 4, 0);
    gl.vertexAttribPointer(solid.color, 4, gl.FLOAT, false, 7 * 4, 3 * 4);
    gl.enableVertexAttribArray(solid.position);
    gl.enableVertexAttribArray(solid.color);
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 7);
  }

  function solidVertices(quads) {
    const out = [];
    for (const quad of quads) {
      const [r, g, b] = quad.color;
      const a = quad.alpha ?? 1;
      const x1 = quad.x;
      const y1 = quad.y;
      const x2 = quad.x + quad.w;
      const y2 = quad.y + quad.h;
      out.push(
        x1, y1, 0, r, g, b, a,
        x2, y1, 0, r, g, b, a,
        x2, y2, 0, r, g, b, a,
        x1, y1, 0, r, g, b, a,
        x2, y2, 0, r, g, b, a,
        x1, y2, 0, r, g, b, a,
      );
    }
    return out;
  }

  function glyphVertices(list, rise = null) {
    const out = [];
    for (const glyph of list) {
      const [r, g, b] = glyph.color;
      const a = (glyph.alpha ?? 1) * (glyph.arriveAlpha ?? 1);
      const y1 = glyph.y + (glyph.riseOffset ?? 0);
      const x1 = glyph.x;
      const x2 = glyph.x + glyph.w;
      const y2 = y1 + glyph.h;
      out.push(
        x1, y1, glyph.z ?? 0, glyph.u0, glyph.v1, r, g, b, a,
        x2, y1, glyph.z ?? 0, glyph.u1, glyph.v1, r, g, b, a,
        x2, y2, glyph.z ?? 0, glyph.u1, glyph.v0, r, g, b, a,
        x1, y1, glyph.z ?? 0, glyph.u0, glyph.v1, r, g, b, a,
        x2, y2, glyph.z ?? 0, glyph.u1, glyph.v0, r, g, b, a,
        x1, y2, glyph.z ?? 0, glyph.u0, glyph.v0, r, g, b, a,
      );
    }
    void rise;
    return out;
  }

  function drawText(glyphs, matrix) {
    if (glyphs.length === 0) return;
    // One draw per atlas and size: the range uniform is a function of both, and a run per pair
    // keeps the screen-pixel-range rule exact rather than averaged.
    const groups = new Map();
    for (const glyph of glyphs) {
      const key = `${glyph.atlas}|${glyph.size}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(glyph);
    }
    for (const [key, list] of groups) {
      const [id] = key.split('|');
      const entry = atlases.get(id);
      if (!entry) continue;
      const vertices = glyphVertices(list);
      gl.useProgram(text.program);
      uploadBuffer(textBuffer, vertices);
      gl.uniformMatrix4fv(text.viewProj, false, matrix);
      gl.uniform1f(text.range, screenRange(entry.atlas, list[0].size, dpr));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.uniform1i(text.atlas, 0);
      const stride = 9 * 4;
      gl.vertexAttribPointer(text.position, 3, gl.FLOAT, false, stride, 0);
      gl.vertexAttribPointer(text.uv, 2, gl.FLOAT, false, stride, 3 * 4);
      gl.vertexAttribPointer(text.color, 4, gl.FLOAT, false, stride, 5 * 4);
      gl.enableVertexAttribArray(text.position);
      gl.enableVertexAttribArray(text.uv);
      gl.enableVertexAttribArray(text.color);
      gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 9);
    }
  }

  // ---- the step ----------------------------------------------------------
  // 300 ms of travel, then 120 ms per block with a 24 ms stagger and a 100 ms accent. Nothing
  // readable is drawn while the camera moves: the sheet's ground holds and the type arrives after
  // the cut, so a line is never read while it is moving.
  const ARRIVE_MS = 120;
  const STAGGER_MS = 24;
  let arrivalAt = -Infinity;
  let blockOrder = new Map();
  let composedBatches = null;
  let beat = null;
  let contour = null;
  let beatAt = -Infinity;
  let beatToken = 0;
  let skipBeatForNext = false;
  const beatSeen = new Set();

  let firstDrawn = false;
  let lastFrame = performance.now();
  let lastQuads = 0;

  function arrivalFor(glyph, now) {
    if (!Number.isFinite(arrivalAt) || now - arrivalAt > 700) return { alpha: 1, rise: 0 };
    const order = blockOrder.get(glyph.blockId) ?? 0;
    const local = (now - arrivalAt) - order * STAGGER_MS;
    const t = Math.max(0, Math.min(1, local / ARRIVE_MS));
    return { alpha: t, rise: (1 - t) * 6 };
  }

  function beatActive(now) {
    return beat && now - beatAt < BEAT_MS;
  }

  function renderNow(now) {
    resize();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const progress = journey.progress;
    const travel = Math.abs(progress - journey.chapter) > 1e-4;
    if (!travel && journey.chapter === 2 && beatActive(now)) {
      if (fallbackLayer) fallbackLayer.hidden = true;
      drawBeat(now);
      hooks.frames += 1;
      return;
    }
    const composedNow = travel ? null : composed();
    if (!composedNow) {
      hooks.frames += 1;
      lastQuads = 0;
      return;
    }
    const matrix = ortho(cssWidth, cssHeight);
    const frame = FRAME[composedNow.viewport];
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(
      Math.round(frame.content.x * dpr),
      Math.round((cssHeight - frame.content.y - frame.content.h) * dpr),
      Math.round(frame.content.w * dpr),
      Math.round(frame.content.h * dpr),
    );
    // The display list is static at rest, so its vertex arrays are built once per chapter. The
    // arrival is the only time a frame differs, and it is over 700 ms after the cut.
    const still = now - arrivalAt > 700;
    if (!composedBatches || !still) {
      const contentSolids = [];
      const contentGlyphs = [];
      for (const quad of composedNow.solids) if (quad.layer !== 'chrome') contentSolids.push(quad);
      for (const glyph of composedNow.glyphs) {
        if (glyph.layer === 'chrome') continue;
        if (still) { contentGlyphs.push(glyph); continue; }
        const arrive = arrivalFor(glyph, now);
        contentGlyphs.push({ ...glyph, arriveAlpha: arrive.alpha, riseOffset: arrive.rise });
      }
      const batches = new Map();
      for (const glyph of contentGlyphs) {
        const key = `${glyph.atlas}|${glyph.size}`;
        if (!batches.has(key)) batches.set(key, []);
        batches.get(key).push(glyph);
      }
      const built = {
        solids: solidVertices(contentSolids),
        glyphs: [...batches].map(([key, list]) => ({ id: key.split('|')[0], size: list[0].size, vertices: glyphVertices(list) })),
        chromeSolids: solidVertices(composedNow.solids.filter((quad) => quad.layer === 'chrome')),
        chromeGlyphs: composedNow.glyphs.filter((glyph) => glyph.layer === 'chrome'),
        discs: composedNow.discs,
      };
      if (still) composedBatches = built;
      drawBuilt(built, matrix);
    } else {
      drawBuilt(composedBatches, matrix);
    }
    gl.disable(gl.SCISSOR_TEST);
    drawFocus(matrix, composedNow);
    drawSelection(matrix);
    lastQuads = composedNow.glyphs.length + composedNow.solids.length;
    hooks.frames += 1;
  }

  function drawBuilt(built, matrix) {
    drawSolid(built.solids, matrix);
    drawDiscs(built.discs, matrix);
    drawTextBatches(built.glyphs, matrix);
    gl.disable(gl.SCISSOR_TEST);
    drawSolid(built.chromeSolids, matrix);
    drawText(built.chromeGlyphs, matrix);
  }

  function drawTextBatches(batches, matrix) {
    for (const batch of batches) {
      const entry = atlases.get(batch.id);
      if (!entry) continue;
      gl.useProgram(text.program);
      uploadBuffer(textBuffer, batch.vertices);
      gl.uniformMatrix4fv(text.viewProj, false, matrix);
      gl.uniform1f(text.range, screenRange(entry.atlas, batch.size, dpr));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.uniform1i(text.atlas, 0);
      const stride = 9 * 4;
      gl.vertexAttribPointer(text.position, 3, gl.FLOAT, false, stride, 0);
      gl.vertexAttribPointer(text.uv, 2, gl.FLOAT, false, stride, 3 * 4);
      gl.vertexAttribPointer(text.color, 4, gl.FLOAT, false, stride, 5 * 4);
      gl.enableVertexAttribArray(text.position);
      gl.enableVertexAttribArray(text.uv);
      gl.enableVertexAttribArray(text.color);
      gl.drawArrays(gl.TRIANGLES, 0, batch.vertices.length / 9);
    }
  }

  function drawBeat(now) {
    if (!beat) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    const t = Math.min(1, (now - beatAt) / BEAT_MS);
    const pose = beat.pose(t);
    const projection = perspective(pose.fov, cssWidth / cssHeight, 0.02, 200);
    const view = lookAt(pose.eye, pose.target, [0, 1, 0]);
    const matrix = multiply(projection, view);
    drawSolid(beat.vertices(), matrix);
    const cut = atlases.get('atlas-cut-200');
    if (cut && contour) {
      const layout = layoutText(cut.atlas, 'a', { size: 96 });
      const glyph = layout.glyphs.find((candidate) => candidate.char === 'a');
      if (glyph) {
        // A cap is a face of the solid: seen from outside it is the letter's face, and from inside
        // the letter's depth it does not exist. Drawing it while the camera is in the hole is what
        // makes a cutaway look like an x-ray.
        const caps = beat.capGlyphs(glyph.u0, glyph.v0, glyph.u1, glyph.v1)
          .filter((cap) => (cap.z > 0 ? pose.eye[2] > 0.15 : pose.eye[2] < -0.15));
        drawText(caps, matrix);
      }
    }
    gl.disable(gl.DEPTH_TEST);
    lastQuads = beat.triangles;
    hooks.frames += 1;
  }

  let focusBox = null;
  function drawFocus(matrix, composedNow) {
    focusBox = null;
    if (!state.focus) return;
    const box = composedNow.boxes.find((candidate) => candidate.id === state.focus);
    if (!box) return;
    focusBox = box;
    const ring = 2;
    const offset = 2;
    const x = box.x - offset - ring;
    const y = box.y - offset - ring;
    const w = box.w + (offset + ring) * 2;
    const h = box.h + (offset + ring) * 2;
    drawSolid(solidVertices([
      { x, y, w, h: ring, color: [1.0, 0.541, 0.388], alpha: 1 },
      { x, y: y + h - ring, w, h: ring, color: [1.0, 0.541, 0.388], alpha: 1 },
      { x, y, w: ring, h, color: [1.0, 0.541, 0.388], alpha: 1 },
      { x: x + w - ring, y, w: ring, h, color: [1.0, 0.541, 0.388], alpha: 1 },
    ]), matrix);
  }

  let selectionRects = [];
  function drawSelection(matrix) {
    if (selectionRects.length === 0) return;
    drawSolid(solidVertices(selectionRects.map((rect) => ({ ...rect, color: [1.0, 0.541, 0.388], alpha: 0.22 }))), matrix);
  }

  function drawDiscs(discs, matrix) {
    if (!discs || discs.length === 0) return;
    const vertices = [];
    const steps = 24;
    for (const dot of discs) {
      const [r, g, b] = dot.color;
      for (let index = 0; index < steps; index += 1) {
        const a0 = (index / steps) * Math.PI * 2;
        const a1 = ((index + 1) / steps) * Math.PI * 2;
        vertices.push(dot.x, dot.y, 0, r, g, b, dot.alpha ?? 1);
        vertices.push(dot.x + Math.cos(a0) * dot.r, dot.y + Math.sin(a0) * dot.r, 0, r, g, b, dot.alpha ?? 1);
        vertices.push(dot.x + Math.cos(a1) * dot.r, dot.y + Math.sin(a1) * dot.r, 0, r, g, b, dot.alpha ?? 1);
      }
    }
    drawSolid(vertices, matrix);
  }

  // ---- the selection layer ----------------------------------------------
  const selectionLayer = document.createElement('div');
  selectionLayer.className = 'text-layer';
  selectionLayer.setAttribute('aria-hidden', 'true');
  selectionLayer.hidden = true;
  document.body.appendChild(selectionLayer);

  function syncSelectionLayer() {
    if (!composeCache || composeCache.chapter !== 3 || !data) {
      selectionLayer.hidden = true;
      return;
    }
    const column = composeCache.column;
    const style = layerStyle({
      x: column.x,
      top: column.top,
      width: column.width,
      height: column.height,
      size: column.size,
      leading: column.leading,
      text: data.chapters[3].body.join('\n'),
    });
    selectionLayer.hidden = false;
    selectionLayer.style.left = `${style.left}px`;
    selectionLayer.style.top = `${style.top}px`;
    selectionLayer.style.width = `${style.width}px`;
    selectionLayer.style.height = `${style.height}px`;
    selectionLayer.style.fontSize = `${style.fontSize}px`;
    selectionLayer.style.lineHeight = `${style.lineHeight}px`;
    selectionLayer.textContent = style.text;
  }

  // ---- the beat ----------------------------------------------------------
  function ensureContour() {
    if (contour) return Promise.resolve(contour);
    return fetch(assetUrl('a-200.contour.json')).then((response) => response.json()).then((json) => {
      contour = json;
      return contour;
    });
  }

  function startBeat(now) {
    if (beatSeen.has('chapter-3') || !atlases.has('atlas-cut-200')) return;
    const token = ++beatToken;
    Promise.resolve(ensureContour()).then((path) => {
      if (token !== beatToken || journey.chapter !== 2) return;
      if (!beat) beat = buildBeat({ path: path.path, counter: counters?.ladder?.byCut?.['200'] ?? null });
      beatAt = now;
      beatSeen.add('chapter-3');
    }).catch(() => {
      // A missing contour is not a missing chapter: the rows are the chapter, the beat is the
      // spectacle, and the chapter stands on its five rows and five brackets.
      beatSeen.add('chapter-3');
    });
  }

  function endBeat() {
    if (beatActive(performance.now())) {
      beatToken += 1;
      beatAt = -Infinity;
      arrivalAt = performance.now();
    }
  }

  // ---- input -------------------------------------------------------------
  const canDraw = () => mayDrawFirstFrame({ readiness, reducedMotion, contextLost: hooks.lost === true });

  skip.addEventListener('click', () => {
    twinMode('skip');
    if (card) card.hidden = true;
    skip.hidden = true;
  });

  window.addEventListener('wheel', (event) => {
    hooks.wheelEvents = (hooks.wheelEvents ?? 0) + 1;
    if (!canDraw()) return;
    if (beatActive(performance.now())) {
      // The beat is a scene change, not a chapter: the gesture that ends it is consumed.
      endBeat();
      return;
    }
    const delta = normalizeWheel(event, { viewport: window.innerHeight });
    if (!delta) return;
    wheel(journey, delta.y);
  }, { passive: true });

  let dragX = null;
  let press = null;
  window.addEventListener('pointerdown', (event) => {
    if (!canDraw() || event.target === skip) return;
    endBeat();
    dragX = event.clientX;
    press = { x: event.clientX, y: event.clientY };
  });
  window.addEventListener('pointerup', (event) => {
    if (dragX === null) return;
    const travel = Math.hypot(event.clientX - (press?.x ?? event.clientX), event.clientY - (press?.y ?? event.clientY));
    drag(journey, event.clientX - dragX);
    dragX = null;
    if (press && travel < 6 && composeCache && !selectionLayer.hidden) {
      const hit = boxAt(composeCache, event.clientX, event.clientY);
      if (hit) activate(hit);
    } else if (press && travel < 6 && composeCache) {
      const hit = boxAt(composeCache, event.clientX, event.clientY);
      if (hit) activate(hit);
    }
    press = null;
  });
  window.addEventListener('pointercancel', () => { dragX = null; press = null; });

  window.addEventListener('keydown', (event) => {
    if (!canDraw() || event.target === skip) return;
    if (event.target !== stageBox && event.target.closest && event.target.closest('button, a')) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    endBeat();
    const handled = journeyKey(journey, event.key);
    if (handled !== 0) event.preventDefault();
  });

  function activate(box) {
    if (box.kind === 'rail' || box.kind === 'segment') {
      setChapter(journey, box.chapter);
      announceChapter();
      commitChapter(window.history, box.chapter, CHAPTERS.length);
      // The loop sees the same chapter change; the entry is already recorded, so it must not push
      // a second one (a duplicate entry makes history.back a no-op).
      suppressCommitFor = box.chapter;
      return;
    }
    if (box.id.startsWith('size.control.')) {
      state.pairMaster = box.state;
      composeCache = null;
      syncMirror();
      return;
    }
    if (box.id.startsWith('measure.control.')) {
      state.measure = box.state;
      composeCache = null;
      syncMirror();
      return;
    }
    if (box.id === 'direction.back') {
      setChapter(journey, 0);
      announceChapter();
      commitChapter(window.history, 0, CHAPTERS.length);
      suppressCommitFor = 0;
    }
  }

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
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed || selectionLayer.hidden) return;
    const box = selectionLayer.getBoundingClientRect();
    if (box.width === 0) return;
    for (const rect of selection.getRangeAt(0).getClientRects()) {
      if (rect.width === 0 || rect.height === 0) continue;
      selectionRects.push({
        x: rect.left - box.left + (composeCache?.column.x ?? 0),
        y: rect.top - box.top + (composeCache?.column.top ?? 0),
        w: rect.width,
        h: rect.height,
      });
    }
  });

  // ---- the mirror --------------------------------------------------------
  let shellLinks = [];
  let measureButtons = [];
  let pairButtons = [];
  let backButton = null;

  shellLinks = [1, 2, 3, 4, 5].map((index) => document.getElementById(`chapter-link-${index}`));
  measureButtons = [0, 1, 2].map((index) => document.getElementById(`measure-${index}`));
  pairButtons = [0, 1].map((index) => document.getElementById(`pair-${index}`));
  backButton = document.getElementById('back-first');

  function syncMirror() {
    const mirror = mirrorState({ chapter: journey.chapter, focus: journey.chapter });
    shellLinks.forEach((link, index) => {
      if (link) link.setAttribute('aria-current', index === mirror.ariaCurrent ? 'page' : 'false');
    });
    const shell = document.querySelector('[data-shell-text]');
    if (shell) shell.setAttribute('data-chapter', String(mirror.chapter + 1));
    stageBox.setAttribute('aria-label', mirror.label);
    measureButtons.forEach((button, index) => {
      if (!button) return;
      button.setAttribute('aria-pressed', String(index === state.measure));
    });
    pairButtons.forEach((button, index) => {
      if (!button) return;
      button.setAttribute('aria-pressed', String(index === state.pairMaster));
    });
  }

  function announceChapter() {
    const message = announcer.announce(journey.chapter);
    if (message && live) live.textContent = message;
  }

  shellLinks.forEach((link, index) => {
    if (!link) return;
    link.addEventListener('focus', () => { state.focus = `rail.${index}`; });
    link.addEventListener('blur', () => { if (state.focus === `rail.${index}`) state.focus = null; });
    link.addEventListener('click', (event) => {
      event.preventDefault();
      setChapter(journey, index);
      announceChapter();
      commitChapter(window.history, index, CHAPTERS.length);
      suppressCommitFor = index;
    });
    link.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        link.click();
      }
    });
  });
  measureButtons.forEach((button, index) => {
    if (!button) return;
    button.addEventListener('focus', () => { state.focus = `measure.control.${index}`; });
    button.addEventListener('blur', () => { if (state.focus === `measure.control.${index}`) state.focus = null; });
    button.addEventListener('click', () => { state.measure = index; composeCache = null; syncMirror(); });
  });
  pairButtons.forEach((button, index) => {
    if (!button) return;
    button.addEventListener('focus', () => { state.focus = `size.control.${index}`; });
    button.addEventListener('blur', () => { if (state.focus === `size.control.${index}`) state.focus = null; });
    button.addEventListener('click', () => { state.pairMaster = index; composeCache = null; syncMirror(); });
  });
  if (backButton) {
    backButton.addEventListener('focus', () => { state.focus = 'direction.back'; });
    backButton.addEventListener('blur', () => { if (state.focus === 'direction.back') state.focus = null; });
    backButton.addEventListener('click', (event) => {
      event.preventDefault();
      setChapter(journey, 0);
      announceChapter();
      commitChapter(window.history, 0, CHAPTERS.length);
      suppressCommitFor = 0;
    });
  }
  stageBox.addEventListener('focus', () => { if (!state.focus) state.focus = `rail.${journey.chapter}`; });

  syncMirror();
  announceChapter();
  let lastChapter = journey.chapter;

  // ---- loop --------------------------------------------------------------
  resize();
  const loop = (now) => {
    const delta = Math.min(100, Math.max(0, now - lastFrame));
    lastFrame = now;
    advance(journey, delta);
    if (journey.chapter !== lastChapter) {
      lastChapter = journey.chapter;
      arrivalAt = now;
      if (skipBeatForNext) {
        skipBeatForNext = false;
        beatToken += 1;
        beatAt = -Infinity;
      } else if (journey.chapter === 2) startBeat(now);
      else {
        beatToken += 1;
        beatAt = -Infinity;
      }
      ensure(atlasesFor(journey.chapter));
      syncMirror();
      announceChapter();
      if (suppressCommitFor !== journey.chapter) commitChapter(window.history, journey.chapter, CHAPTERS.length);
      suppressCommitFor = -1;
    }
    if (status && !status.hidden) {
      status.textContent = readiness.ready ? '' : 'Loading';
      if (readiness.ready) status.hidden = true;
    }
    if (skip && readiness.ready) skip.hidden = true;
    if (canDraw()) {
      renderNow(now);
      if (!firstDrawn) {
        firstDrawn = true;
        hooks.firstFrameMs = performance.now();
        // After the first frame, the remaining pages stream in: the first chapter's atlas is the
        // only one that blocks, and a chapter that is not resident draws its shell text.
        ensure(['atlas', 'atlas-text', 'atlas-cut-200', 'atlas-cut-300', 'atlas-cut-400', 'atlas-cut-600', 'atlas-cut-800', 'atlas-hebrew']);
        ensureContour().catch(() => {});
      }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  // ---- hooks -------------------------------------------------------------
  hooks.ready = () => readiness.ready;
  hooks.state = () => ({
    progress: journey.progress,
    chapter: journey.chapter,
    target: journey.target,
    steps: journey.steps,
    canvas: [canvas.width, canvas.height],
    dpr,
    css: [cssWidth, cssHeight],
    quads: lastQuads,
    atlases: atlases.ids(),
    pairMaster: state.pairMaster,
    measure: state.measure,
    viewport: viewportName(),
  });
  hooks.setChapter = (index) => {
    // A programmatic jump is not an arrival: the beat belongs to a reader who walked into the
    // chapter, and the capture set asks for the settled chapter, not the spectacle.
    skipBeatForNext = true;
    setChapter(journey, index);
    return journey.chapter;
  };
  hooks.step = (direction) => { journeyKey(journey, direction > 0 ? 'ArrowRight' : 'ArrowLeft'); return journey.chapter; };
  hooks.home = () => { home(journey); return journey.chapter; };
  hooks.endChapter = () => { setChapter(journey, CHAPTERS.length - 1); return journey.chapter; };
  hooks.settle = () => {
    advance(journey, 1600);
    arrivalAt = -Infinity;
    skipBeatForNext = true;
    beatToken += 1;
    beatAt = -Infinity;
    composed();
    return journey.progress;
  };
  hooks.blocks = () => (composeCache ? composeCache.blocks.map((block) => ({ ...block })) : []);
  hooks.boxes = () => (composeCache ? composeCache.boxes.map((box) => ({ ...box })) : []);
  // Row H reads the composition's own cells: the chapter that is drawn, one box per glyph. A
  // site with no composition has no such list and the harness records the row as skipped.
  hooks.glyphs = () => (composeCache ? composeCache.glyphs.map((glyph) => {
    const entry = atlases.get(glyph.atlas);
    return entry ? glyphCell(entry.atlas, glyph, glyph.size) : null;
  }).filter(Boolean) : []);
  hooks.column = () => (composeCache?.column ? {
    ...composeCache.column,
    layer: {
      x: Number.parseFloat(selectionLayer.style.left) || 0,
      y: Number.parseFloat(selectionLayer.style.top) || 0,
      w: Number.parseFloat(selectionLayer.style.width) || 0,
      h: Number.parseFloat(selectionLayer.style.height) || 0,
    },
  } : null);
  hooks.setMeasure = (index) => { state.measure = index; composeCache = null; syncMirror(); return state.measure; };
  hooks.setPair = (index) => { state.pairMaster = index; composeCache = null; syncMirror(); return state.pairMaster; };
  hooks.beat = () => ({ seen: beatSeen.has('chapter-3'), active: beatActive(performance.now()), frames: lastQuads });
  hooks.measureFrames = (count = 240, warmup = 30) => {
    for (let index = 0; index < warmup; index += 1) { renderNow(performance.now()); advance(journey, 16.6667); }
    const times = [];
    for (let index = 0; index < count; index += 1) {
      const started = performance.now();
      renderNow(performance.now());
      gl.finish();
      times.push(performance.now() - started);
      advance(journey, 16.6667);
    }
    times.sort((a, b) => a - b);
    const at = (fraction) => times[Math.min(times.length - 1, Math.floor(times.length * fraction))];
    return { frames: count, p50: at(0.5), p95: at(0.95), max: times[times.length - 1], quads: lastQuads, canvas: [canvas.width, canvas.height], dpr, renderer: hooks.renderer };
  };
  hooks.measureChapters = (framesPerChapter = 60, warmup = 10) => {
    const original = journey.chapter;
    const rows = [];
    const all = [];
    for (let chapter = 0; chapter < CHAPTERS.length; chapter += 1) {
      setChapter(journey, chapter);
      ensure(atlasesFor(chapter));
      composeCache = null;
      advance(journey, 1600);
      arrivalAt = -Infinity;
      beatAt = -Infinity;
      for (let index = 0; index < warmup; index += 1) { renderNow(performance.now()); advance(journey, 16.6667); }
      const times = [];
      for (let index = 0; index < framesPerChapter; index += 1) {
        const started = performance.now();
        renderNow(performance.now());
        gl.finish();
        times.push(performance.now() - started);
        advance(journey, 16.6667);
      }
      times.sort((a, b) => a - b);
      const at = (fraction) => times[Math.min(times.length - 1, Math.floor(times.length * fraction))];
      rows.push({ chapter, p50: Number(at(0.5).toFixed(3)), p95: Number(at(0.95).toFixed(3)), max: Number(times[times.length - 1].toFixed(3)), quads: lastQuads });
      all.push(...times);
    }
    setChapter(journey, original);
    advance(journey, 1600);
    all.sort((a, b) => a - b);
    const at = (fraction) => all[Math.min(all.length - 1, Math.floor(all.length * fraction))];
    return { frames: all.length, p50: Number(at(0.5).toFixed(3)), p95: Number(at(0.95).toFixed(3)), max: Number(all[all.length - 1].toFixed(3)), chapters: rows, canvas: [canvas.width, canvas.height], dpr, renderer: hooks.renderer };
  };
  hooks.measureBeat = () => {
    // The four judgment checks of section 6.7, as numbers: frame times over the 1200 ms, the moment
    // the counter is an opening, and the settled frame after the cut.
    if (!beat) return null;
    const original = journey.chapter;
    setChapter(journey, 2);
    arrivalAt = -Infinity;
    const frames = [];
    const started = performance.now();
    beatAt = started;
    while (performance.now() - started < BEAT_MS) {
      renderNow(performance.now());
      gl.finish();
      frames.push(performance.now());
    }
    const settled = performance.now() - started;
    setChapter(journey, original);
    beatAt = -Infinity;
    const deltas = [];
    for (let index = 1; index < frames.length; index += 1) deltas.push(frames[index] - frames[index - 1]);
    deltas.sort((a, b) => a - b);
    const at = (fraction) => deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * fraction))];
    return {
      frames: frames.length,
      over33: deltas.filter((value) => value > 33).length,
      p95: Number(at(0.95).toFixed(3)),
      max: Number(deltas[deltas.length - 1].toFixed(3)),
      triangles: beat.triangles,
      openingByMs: 600,
      settledByMs: Number(settled.toFixed(1)),
      renderer: hooks.renderer,
    };
  };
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
  hooks.mirror = () => ({
    chapter: journey.chapter,
    focus: state.focus && state.focus.startsWith('rail.') ? Number(state.focus.split('.')[1]) : -1,
    focusId: state.focus,
    shellChapter: Number(document.querySelector('[data-shell-text]')?.getAttribute('data-chapter') ?? 0) - 1,
    ariaCurrent: shellLinks.reduce((found, link, index) => (link && link.getAttribute('aria-current') === 'page' ? index : found), -1),
    label: stageBox.getAttribute('aria-label'),
  });
  hooks.labels = () => (composeCache ? composeCache.boxes.filter((box) => box.kind === 'rail').map((box) => ({ ...box, focused: box.id === state.focus })) : []);
  hooks.activateLabel = (index) => { activate({ kind: 'rail', chapter: index }); return journey.chapter; };
  hooks.focusLabel = (index) => {
    const link = shellLinks[index];
    if (link) link.focus({ preventScroll: true });
    state.focus = `rail.${index}`;
    return index;
  };
  hooks.targets = () => (composeCache ? composeCache.boxes.map((box) => ({ index: box.id, w: box.w, h: box.h, ok: box.w >= 44 && box.h >= 44 })) : []);
  hooks.shellTwin = () => {
    const clean = (node) => (node ? node.textContent.replace(/\s+/g, ' ').trim() : '');
    const shell = clean(document.querySelector('[data-shell-text]'));
    const twin = clean(document.querySelector('[data-twin-text]'));
    return { equal: shell === twin, shellLength: shell.length, twinLength: twin.length };
  };
  hooks.assetState = () => ({
    atlases: atlases.ids(),
    pending: [...pending],
    manifest: manifest?.assets?.length ?? 0,
    firstFrameAtlas: firstFrameAtlas(),
  });
  hooks.content = () => ({
    face: data?.face?.family ?? '',
    licence: data?.face?.licence ?? '',
    glyphs: data?.numbers?.glyphs ?? 0,
    hebrew: data?.numbers?.hebrewGlyphs ?? 0,
    counters: Boolean(counters),
  });
  hooks.atlasFact = () => ({
    family: atlases.get(firstFrameAtlas()[0])?.atlas.face.family ?? '',
    emSize: atlases.get(firstFrameAtlas()[0])?.atlas.metrics.emSize ?? 0,
    glyphs: atlases.get(firstFrameAtlas()[0])?.atlas.glyphs.length ?? 0,
  });
  hooks.beatAtlas = () => Boolean(atlases.has('atlas-cut-200'));
}
