// Dry Lake entry. The document is the site: this module only boots the
// decorative canvas behind it, keeps the sticky track in sync with one rect
// read per chapter, and draws the chapter the reader is on.
//
// The canvas is aria-hidden and pointer-events none from the first frame. It
// never owns text, never handles input and never becomes a hit target. With no
// WebGL2 the page keeps every word and the CSS backdrop carries the surface.

import { readPrefs } from '../../src/prefs/index.js';
import { caveatProbe } from '../../src/degrade/index.js';
import { createCrust, rasterize } from './crust.js';
import { DEG, createHorizon, tiltTarget } from './horizon.js';
import { PAN_HORIZON, shimmerStrength } from './pan.js';
import { MIRAGE_DEPTH, MIRAGE_HORIZON } from './mirage.js';
import { READINGS, markerFor } from './readings.js';
import { createMirrorClock } from './disclosure.js';
import { createRailModel, focusIntent, railState } from './rail.js';
import { motionPolicy, pauseState, posterFor } from './motion.js';
import { backdropFor } from './backdrop.js';
import {
  CHAPTER_IDS,
  chapterAt,
  createTrackSync,
  decayVelocity,
  progressAt,
  velocityBetween,
} from './track.js';

const root = document.documentElement;
const stage = document.getElementById('stage');
const backdrop = document.getElementById('backdrop');
const live = document.getElementById('live');

const hooks = {
  canvasCreated: false,
  renderer: '',
  tier: 'high',
  reducedMotion: false,
  fallback: '',
  firstFrameMs: 0,
  frames: 0,
  draws: 0,
  compileMs: 0,
  chapter: 0,
  progress: 0,
  error: '',
  ready: false,
};
window.__DL__ = hooks;

const reducedMotion = root.getAttribute('data-reduced-motion') === 'true'
  || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
hooks.reducedMotion = reducedMotion;

const prefs = readPrefs({
  reducedMotion,
  contrast: 'no-preference',
  forcedColors: false,
});
hooks.prefs = prefs;

function fallbackMode(reason) {
  hooks.fallback = reason;
  hooks.ready = true;
  root.classList.remove('gl');
  root.classList.add('no-gl');
  if (backdrop) {
    backdrop.hidden = false;
    backdrop.style.backgroundImage = backdropFor(0).backgroundImage;
  }
  const canvas = stage ? stage.querySelector('canvas') : null;
  if (canvas) canvas.remove();
  if (live) live.textContent = '';
  trackWithoutCanvas();
}

/**
 * The no-WebGL2 fallback still knows which chapter is being read: the backdrop
 * changes with the document, and every word stays exactly where it was. Five
 * rects are read once, and again only on a width change.
 */
function trackWithoutCanvas() {
  let tops = [];
  let current = -1;
  const measure = () => {
    tops = CHAPTER_IDS.map((id) => {
      const section = document.getElementById(id);
      return section ? section.getBoundingClientRect().top + window.scrollY : 0;
    });
  };
  const update = () => {
    if (tops.length === 0) measure();
    const height = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    const y = window.scrollY + height * 0.4;
    let index = 0;
    for (let step = 0; step < tops.length; step += 1) if (y >= tops[step]) index = step;
    if (index !== current && backdrop) {
      current = index;
      root.setAttribute('data-chapter', String(index));
      backdrop.style.backgroundImage = backdropFor(index).backgroundImage;
    }
  };
  measure();
  update();
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', () => { measure(); update(); }, { passive: true });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', update, { passive: true });
}

if (!root.classList.contains('gl')) {
  fallbackMode('no-webgl2');
}

function boot() {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  stage.appendChild(canvas);

  const contextAttributes = {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  };
  const gl = canvas.getContext('webgl2', contextAttributes);
  if (!gl) {
    fallbackMode('no-webgl2');
    return;
  }
  hooks.canvasCreated = true;

  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  hooks.renderer = String(debugInfo
    ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
    : gl.getParameter(gl.RENDERER));
  const caveat = caveatProbe(contextAttributes, { renderer: hooks.renderer });
  if (caveat.software) {
    fallbackMode('software-gl');
    return;
  }

  const compileStart = performance.now();
  const program = link(gl, VERTEX_SOURCE, FRAGMENT_SOURCE);
  if (!program) {
    fallbackMode('no-program: ' + hooks.error);
    return;
  }
  hooks.compileMs = Number((performance.now() - compileStart).toFixed(3));
  const uniforms = uniformMap(gl, program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  // One texture, built once: the crackle network the crust chapter looks at.
  const crust = createCrust(41);
  const raster = rasterize(crust, 256);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, raster.size, raster.size, 0, gl.RED, gl.UNSIGNED_BYTE, raster.data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);
  hooks.crustCells = crust.cells.length;

  const horizon = createHorizon({ reducedMotion: hooks.reducedMotion });

  const width = { value: 1 };
  const height = { value: 1 };
  const size = { cssW: 1, cssH: 1 };
  const dpr = { value: 1 };
  const state = {
    progress: 0,
    chapter: 0,
    scene: 0,
    tilt: 0,
    shimmer: 0,
    phase: 0,
    dim: 0,
    panel: 0,
    marker: -1,
    lift: 0,
  };
  let railModel = null;
  let paused = false;
  hooks.policy = motionPolicy({ reducedMotion: hooks.reducedMotion, paused });

  const sync = createTrackSync({
    ids: CHAPTER_IDS,
    stageHeight: stage.clientHeight,
    read: (index) => {
      const section = document.getElementById(CHAPTER_IDS[index]);
      const rect = section.getBoundingClientRect();
      // One read per element per sync: the rect is converted to a document
      // offset here and cached until a resize says otherwise.
      return { top: rect.top + window.scrollY, height: rect.height };
    },
  });
  sync.sync(true);
  hooks.ranges = sync.ranges;

  function readProgress() {
    const ranges = sync.ranges;
    const y = window.scrollY + size.cssH * 0.28;
    const progress = progressAt(ranges, y);
    state.progress = progress;
    state.scene = Math.min(CHAPTER_IDS.length - 1, progress);
    const chapter = chapterAt(ranges, window.scrollY + size.cssH * 0.4);
    if (chapter !== state.chapter) {
      state.chapter = chapter;
      root.setAttribute('data-chapter', String(chapter));
      // Ordinary scrolling is silent: only an intentional chapter link
      // announces, because a live region on every scroll is an interruption.
      if (chapter !== 0 && state.marker >= 0) clearMarker();
    }
    if (railModel) railModel.update(progress);
    return progress;
  }

  let velocity = 0;
  let lastY = window.scrollY;
  let lastT = performance.now();
  let lastScroll = lastT;
  let raf = 0;
  let lastFrame = 0;

  function resize() {
    const rect = stage.getBoundingClientRect();
    dpr.value = Math.min(window.devicePixelRatio || 1, 1.75);
    size.cssW = Math.max(1, rect.width);
    size.cssH = Math.max(1, rect.height);
    width.value = Math.max(1, Math.round(size.cssW * dpr.value));
    height.value = Math.max(1, Math.round(size.cssH * dpr.value));
    canvas.width = width.value;
    canvas.height = height.value;
    canvas.dataset.cssWidth = String(Math.round(rect.width));
    canvas.dataset.cssHeight = String(Math.round(rect.height));
    gl.viewport(0, 0, width.value, height.value);
  }

  function uniformsFor() {
    gl.uniform2f(uniforms.res, width.value, height.value);
    gl.uniform1f(uniforms.scene, state.scene);
    gl.uniform1f(uniforms.tilt, state.tilt);
    gl.uniform1f(uniforms.shimmer, state.shimmer);
    gl.uniform1f(uniforms.phase, state.phase);
    gl.uniform1f(uniforms.dim, state.dim);
    gl.uniform1f(uniforms.panel, state.panel);
    gl.uniform1f(uniforms.dpr, dpr.value);
  }

  function draw() {
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(uniforms.crust, 0);
    uniformsFor();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    hooks.draws += 1;
    hooks.frames = hooks.draws;
  }

  function update(dt) {
    // Nothing at rest: the horizon holds, the air holds, the loop stops. The
    // tilt is the spring's 140 ms settle; the shimmer is scroll distance, not a
    // clock, so it freezes the moment the reader stops.
    if (paused) {
      state.shimmer = 0;
      return false;
    }
    state.tilt = horizon.step(dt, tiltTarget(velocity)) * DEG;
    state.shimmer = shimmerStrength(velocity);
    state.phase = window.scrollY * 0.012;
    state.dim = Math.max(0, state.scene - 3.55) / 0.45;
    return Math.abs(velocity) > 1 || state.shimmer > 0 || horizon.moving;
  }

  function frameBody(force) {
    gl.useProgram(program);
    uniformsFor();
    if (force) {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      hooks.draws += 1;
    }
    gl.finish();
  }

  function kick() {
    if (raf === 0 && !hooks.reducedMotion) {
      raf = requestAnimationFrame(frame);
    }
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.05, Math.max(0, (now - (lastFrame || now)) / 1000));
    lastFrame = now;
    if (now - lastScroll > 90) velocity = decayVelocity(velocity, dt);
    readProgress();
    for (const entry of disclosures) {
      entry.clock.frame(dt * 1000);
      writeDisclosure(entry);
    }
    state.panel = panelHeight();
    const moving = update(dt);
    draw();
    if (moving || disclosures.some((entry) => entry.clock.moving)) {
      raf = requestAnimationFrame(frame);
    } else {
      velocity = 0;
      state.shimmer = 0;
    }
  }

  function onScroll() {
    const now = performance.now();
    const y = window.scrollY;
    velocity = velocityBetween({ y: lastY, t: lastT }, { y, t: now });
    lastY = y;
    lastT = now;
    lastScroll = now;
    readProgress();
    if (paused) return;
    if (hooks.reducedMotion) {
      drawPoster();
      return;
    }
    kick();
  }

  /** Under reduced motion: one static frame for the selected chapter, no loop. */
  const posters = new Set();
  function drawPoster() {
    readProgress();
    const index = state.chapter;
    if (posters.has(index)) return;
    const poster = posterFor(index);
    state.scene = poster.scene;
    state.tilt = poster.tilt;
    state.shimmer = poster.shimmer;
    state.phase = poster.phase;
    state.panel = poster.panel;
    state.dim = poster.dim;
    uniformsFor();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    hooks.draws += 1;
    posters.add(index);
    hooks.staticFrames = posters.size;
  }

  // The readings table owns focus; the canvas only follows it. Each marker is a
  // DOM label, positioned once; the canvas draws the tick at the same x.
  const markerNodes = new Map(
    [...document.querySelectorAll('[data-marker]')].map((node) => [node.getAttribute('data-marker'), node]),
  );
  const markers = READINGS.map((row, index) => {
    const marker = markerFor(index, { left: 0.50, right: 0.78 });
    const node = markerNodes.get(row.id) || null;
    if (node) {
      node.style.setProperty('--mx', String(marker.x));
      node.style.setProperty('--my', String(marker.y));
      node.setAttribute('data-side', marker.x > 0.68 ? 'left' : 'right');
    }
    return { ...marker, node };
  });

  function activateMarker(id) {
    let found = -1;
    for (const marker of markers) {
      const active = marker.id === id;
      if (active) found = marker.index;
      if (marker.node) marker.node.setAttribute('data-active', active ? 'true' : 'false');
    }
    state.marker = found >= 0 ? markers[found].x : -1;
    state.lift = found >= 0 ? 1 : 0;
    if (hooks.reducedMotion) {
      uniformsFor();
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      hooks.draws += 1;
    } else {
      kick();
    }
    return found;
  }

  /** The marker belongs to the readings table: away from its chapter, it goes. */
  function clearMarker() {
    for (const marker of markers) {
      if (marker.node) marker.node.setAttribute('data-active', 'false');
    }
    state.marker = -1;
    state.lift = 0;
  }

  document.addEventListener('focusin', (event) => {
    const row = event.target instanceof Element ? event.target.closest('tr[data-reading]') : null;
    if (row) activateMarker(row.getAttribute('data-reading'));
  });
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      const active = document.activeElement;
      const row = active instanceof Element ? active.closest('tr[data-reading]') : null;
      if (!row) activateMarker('');
    }, 0);
  });

  // Intentional navigation, and only intentional navigation, moves focus. A
  // chapter link sets the hash, scrolls, then takes the heading; ordinary
  // scrolling never touches focus.
  function goToChapter(id, behavior) {
    const range = sync.ranges.find((entry) => entry.id === id);
    if (!range) return false;
    window.scrollTo({ top: Math.max(0, range.start - size.cssH * 0.12), behavior });
    const heading = document.getElementById(`${id}-title`);
    if (heading && focusIntent('link') === 'heading') heading.focus({ preventScroll: true });
    if (live) live.textContent = railState(CHAPTER_IDS.indexOf(id)).label;
    return true;
  }

  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
    if (!link) return;
    const id = String(link.getAttribute('href') || '').slice(1);
    if (!CHAPTER_IDS.includes(id)) return;
    event.preventDefault();
    history.pushState(null, '', `#${id}`);
    goToChapter(id, hooks.reducedMotion ? 'auto' : 'smooth');
  });

  // A native details owns its state. The mirror panel is a clock that follows
  // it; the summary mirrors the same boolean, written in the same turn.
  const disclosures = [...document.querySelectorAll('details')].map((details) => {
    const section = details.closest('.chapter');
    const id = section ? section.id : '';
    return {
      details,
      chapter: CHAPTER_IDS.indexOf(id),
      clock: createMirrorClock({ reducedMotion: hooks.reducedMotion }),
    };
  });

  function writeDisclosure(entry) {
    const snap = entry.clock.snapshot();
    entry.details.setAttribute('data-mirror-open', String(snap.open));
    entry.details.setAttribute('data-open-height', String(snap.height));
  }

  function panelHeight() {
    let value = 0;
    for (const entry of disclosures) {
      if (entry.chapter === state.chapter) value = Math.max(value, entry.clock.height);
    }
    return value;
  }

  for (const entry of disclosures) {
    const summary = entry.details.querySelector('summary');
    entry.clock.sync(entry.details.open);
    writeDisclosure(entry);
    if (summary) summary.setAttribute('aria-expanded', String(entry.details.open));
    const begin = (next) => {
      entry.clock.sync(next);
      writeDisclosure(entry);
      if (summary) summary.setAttribute('aria-expanded', String(next));
      if (hooks.reducedMotion) {
        entry.clock.frame(0);
        writeDisclosure(entry);
        state.panel = panelHeight();
        draw();
      } else {
        kick();
      }
    };
    // The click predicts the native flip and starts the mirror on the same turn;
    // the toggle event then confirms it from the element's own state.
    if (summary) {
      summary.addEventListener('click', () => begin(entry.details.open !== true));
    }
    entry.details.addEventListener('toggle', () => begin(entry.details.open));
  }
  state.panel = panelHeight();

  // The rail is DOM: one text write per percent, one aria-current per chapter.
  const railLinks = [...document.querySelectorAll('.rail a')];
  const railPercent = document.getElementById('rail-percent');
  const railChapter = document.getElementById('rail-chapter');
  railModel = createRailModel({
    setValue: (text) => {
      if (railPercent) railPercent.textContent = text;
    },
    setCurrent: (index) => {
      for (let step = 0; step < railLinks.length; step += 1) {
        railLinks[step].setAttribute('aria-current', step === index ? 'true' : 'false');
      }
      if (railChapter) railChapter.textContent = railState(index).label;
    },
  });
  railModel.update(state.progress);
  hooks.rail = () => ({ ...railState(state.progress), writes: railModel.writes });

  const pauseButton = document.getElementById('pause');
  if (pauseButton) {
    pauseButton.addEventListener('click', () => {
      paused = !paused;
      const view = pauseState(paused);
      pauseButton.setAttribute('aria-pressed', view.ariaPressed);
      pauseButton.textContent = view.label;
      hooks.paused = paused;
      hooks.policy = motionPolicy({ reducedMotion: hooks.reducedMotion, paused });
      if (paused) draw();
      else kick();
    });
  }

  const onResize = () => {
    resize();
    sync.invalidate();
    sync.sync(true);
    hooks.ranges = sync.ranges;
    readProgress();
    draw();
  };
  const resizeObserver = new ResizeObserver(onResize);
  resizeObserver.observe(document.getElementById('notebook'));
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      // The address bar: the stage gets a new backing store, no chapter rect
      // is read again, and the document does not move.
      sync.setStageHeight(window.visualViewport.height);
      resize();
      draw();
    }, { passive: true });
  }
  window.addEventListener('scroll', onScroll, { passive: true });

  resize();
  readProgress();
  if (hooks.reducedMotion) {
    drawPoster();
    hooks.firstFrameMs = Number(performance.now().toFixed(3));
    hooks.ready = true;
  } else {
    requestAnimationFrame(() => {
      resize();
      readProgress();
      draw();
      canvas.classList.add('on');
      hooks.firstFrameMs = Number(performance.now().toFixed(3));
      hooks.ready = true;
    });
  }

  // Measurement and interaction hooks. They are part of the page, not the
  // measurement tool: the tool drives real scroll and real keys through them.
  hooks.posters = () => posters.size;
  hooks.state = () => ({
    chapter: state.chapter,
    progress: state.progress,
    scene: state.scene,
    canvas: [width.value, height.value],
    dpr: dpr.value,
    tilt: state.tilt,
    shimmer: state.shimmer,
    panel: state.panel,
    marker: state.marker,
    frames: hooks.frames,
    draws: hooks.draws,
  });

  hooks.setChapter = (index) => {
    const range = sync.ranges[Math.max(0, Math.min(CHAPTER_IDS.length - 1, index))];
    // Scroll so the chapter's top sits just below the reading line: the scene
    // under review is the chapter, not the next one. Instant, so a measurement
    // does not sample a smooth scroll.
    window.scrollTo({ top: Math.max(0, range.start - size.cssH * 0.28 + 8), behavior: 'instant' });
    lastY = window.scrollY;
    lastT = performance.now();
    lastScroll = lastT;
    velocity = 0;
    if (hooks.reducedMotion) {
      state.chapter = index;
      drawPoster();
    } else {
      readProgress();
      update(0);
      draw();
    }
    return hooks.state();
  };

  hooks.settle = () => {
    velocity = 0;
    state.shimmer = 0;
    state.phase = 0;
    horizon.reset();
    state.tilt = 0;
    readProgress();
    draw();
    return hooks.state();
  };

  /**
   * Time a frame body at rest (`force=false`: no draw, the way the page sits
   * when nobody scrolls) and a forced full draw, per chapter. gl.finish is
   * inside the timed region so a queued frame is counted, not hidden. Five
   * bodies per sample, so the 0.1 ms clock resolution is divided down.
   */
  hooks.measureChapters = (frames = 60, warm = 10) => {
    const block = 5;
    const chapters = [];
    const idle = [];
    const draws = [];
    for (let index = 0; index < CHAPTER_IDS.length; index += 1) {
      hooks.setChapter(index);
      for (let count = 0; count < warm; count += 1) frameBody(true);
      const rows = [];
      for (let count = 0; count < frames; count += 1) {
        const at = performance.now();
        for (let inner = 0; inner < block; inner += 1) frameBody(false);
        const ms = (performance.now() - at) / block;
        rows.push(ms);
        idle.push(ms);
      }
      const forced = [];
      for (let count = 0; count < frames; count += 1) {
        const at = performance.now();
        for (let inner = 0; inner < block; inner += 1) frameBody(true);
        const ms = (performance.now() - at) / block;
        forced.push(ms);
        draws.push(ms);
      }
      chapters.push({
        chapter: index,
        p50: quantile(rows, 0.5),
        p95: quantile(rows, 0.95),
        max: Math.max(...rows),
        drawP95: quantile(forced, 0.95),
        drawMax: Math.max(...forced),
      });
    }
    return {
      value: quantile(idle, 0.95),
      p50: quantile(idle, 0.5),
      p95: quantile(idle, 0.95),
      max: Math.max(...idle),
      frames: idle.length,
      drawP95: quantile(draws, 0.95),
      drawMax: Math.max(...draws),
      canvas: [width.value, height.value],
      dpr: dpr.value,
      chapters,
      renderer: hooks.renderer,
    };
  };

  hooks.sampleIdle = (ms = 5000) => {
    return new Promise((resolve) => {
      const intervals = [];
      let last = 0;
      const stop = performance.now() + ms;
      const tick = (now) => {
        if (last > 0) intervals.push(now - last);
        last = now;
        if (now < stop) requestAnimationFrame(tick);
        else {
          resolve({
            samples: intervals.length,
            over33: intervals.filter((value) => value > 33).length,
            over50: intervals.filter((value) => value > 50).length,
            max: intervals.length > 0 ? Math.max(...intervals) : 0,
            p95: quantile(intervals, 0.95),
          });
        }
      };
      requestAnimationFrame(tick);
    });
  };

  hooks.targets = () => {
    // Controls, not prose: inline links inside a sentence are exempt under the
    // target-size inline exception, and the table rows carry their own 44 px.
    const selector = '.skip, .contents a, .rail a, button, summary, tr[data-reading]';
    const nodes = [...document.querySelectorAll(selector)].filter((node) => {
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    return nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        name: node.id || node.textContent.trim().slice(0, 32),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        ok: rect.width >= 44 && rect.height >= 44,
      };
    });
  };

  hooks.focusChapter = (index) => {
    const heading = document.querySelectorAll('.chapter h2')[index];
    if (heading) heading.focus();
    return document.activeElement === heading;
  };
}

function quantile(values, q) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  if (low === high) return Number(sorted[low].toFixed(3));
  const weight = position - low;
  return Number((sorted[low] * (1 - weight) + sorted[high] * weight).toFixed(3));
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    hooks.error = String(gl.getShaderInfoLog(shader) || 'shader compile failed');
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function link(gl, vertexSource, fragmentSource) {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!vertex || !fragment) return null;
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    hooks.error = String(gl.getProgramInfoLog(program) || 'program link failed');
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function uniformMap(gl, program) {
  const names = ['res', 'scene', 'tilt', 'shimmer', 'phase', 'dim', 'panel', 'dpr', 'crust'];
  const map = {};
  for (const name of names) map[name] = gl.getUniformLocation(program, `u_${name}`);
  return map;
}

const VERTEX_SOURCE = `#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAGMENT_SOURCE = `#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 u_res;
uniform float u_scene;
uniform float u_tilt;
uniform float u_shimmer;
uniform float u_phase;
uniform float u_dim;
uniform float u_panel;
uniform sampler2D u_crust;
uniform float u_dpr;

const vec3 CHALK = vec3(0.969, 0.961, 0.937);
const vec3 SALT = vec3(0.557, 0.608, 0.627);
const vec3 INK = vec3(0.106, 0.114, 0.118);
const vec3 RUST = vec3(0.706, 0.376, 0.184);
const vec3 WATER = vec3(0.784, 0.839, 0.847);

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float rule(float y, float at, float width) {
  return 1.0 - smoothstep(0.0, width, abs(y - at));
}

vec3 horizonScene(vec2 p) {
  float horizon = 0.52 + tan(u_tilt) * (p.x - 0.5);
  float ground = smoothstep(horizon - 0.001, horizon + 0.001, p.y);
  vec3 c = mix(CHALK, mix(CHALK, SALT, 0.12), ground * (0.35 + 0.65 * smoothstep(horizon, 1.0, p.y)));
  c = mix(c, mix(c, SALT, 0.22), rule(p.y, horizon + 0.30, 0.0006) * 0.6);
  c = mix(c, INK, 0.9 * rule(p.y, horizon, max(0.0009, 1.4 / u_res.y)));
  c = mix(c, INK, 0.6 * rule(p.y, horizon, 4.0 / u_res.y) * 0.18);
  return c;
}

vec3 crustScene(vec2 p) {
  // Close view: plates under a low sun, sharp in one band, soft above and
  // below. The mip level is the shallow focus; nothing else samples the crust.
  vec2 uv = vec2(p.x * 1.7 + 0.03, p.y);
  float focus = abs(p.y - 0.54);
  float lod = smoothstep(0.06, 0.40, focus) * 3.2;
  float v = textureLod(u_crust, uv, lod).r;
  vec3 plate = mix(vec3(0.62, 0.60, 0.56), CHALK, clamp(v * 1.15, 0.0, 1.0));
  float rake = 0.90 + 0.16 * (1.0 - p.y) - 0.05 * p.x;
  return plate * rake;
}

vec3 panScene(vec2 p) {
  // Wide ground field, horizon low. The air above the ground refracts the field
  // by one bounded offset; the horizon line itself stays straight.
  float horizon = ${PAN_HORIZON};
  float band = smoothstep(horizon - 0.20, horizon + 0.02, p.y);
  float qx = p.x + sin(p.y * 80.0 + u_phase) * u_shimmer * band * (1.0 + 0.5 * sin(p.y * 31.0 - p.x * 17.0 + u_phase));
  float ground = smoothstep(horizon - 0.0015, horizon + 0.0015, p.y);
  float row = floor((p.y - horizon) * 18.0);
  float shade = 0.06 + 0.07 * hash(vec2(row, 3.0));
  vec3 c = mix(CHALK, mix(CHALK, SALT, 0.24), ground * (0.25 + 0.75 * smoothstep(horizon, 1.0, p.y)));
  c = mix(c, mix(c, SALT, shade), ground);
  float sheen = 0.06 * band * (0.5 + 0.5 * sin(qx * 18.0 + p.y * 55.0 + u_phase));
  c = mix(c, CHALK, sheen);
  c = mix(c, INK, 0.85 * rule(p.y, horizon, max(0.0012, 1.3 / u_res.y)));
  return c;
}

vec3 mirageScene(vec2 p) {
  // The band above the horizon is the ground mirrored about it, water grey and
  // analytic: no texture, so no seam at either viewport edge.
  float horizon = ${MIRAGE_HORIZON};
  float top = horizon - ${MIRAGE_DEPTH};
  vec3 c = horizonScene(p);
  float band = step(top, p.y) * step(p.y, horizon) * smoothstep(top, top + 0.03, p.y);
  float my = clamp(2.0 * horizon - p.y, 0.0, 1.0);
  float ground = smoothstep(horizon - 0.0015, horizon + 0.0015, my);
  vec3 copy = mix(CHALK, mix(CHALK, SALT, 0.20), ground * (0.3 + 0.7 * smoothstep(horizon, 1.0, my)));
  copy = mix(copy, WATER, 0.45);
  c = mix(c, copy, band * 0.78);
  c = mix(c, SALT, 0.75 * rule(p.y, top, max(0.0009, 1.2 / u_res.y)));
  return c;
}
vec3 sceneColor(int index, vec2 p) {
  vec3 c;
  if (index == 1) c = crustScene(p);
  else if (index == 2) c = panScene(p);
  else if (index == 3) c = mirageScene(p);
  else c = horizonScene(p);
  // A packed instrument lightens toward the paper instead of darkening the
  // page: the canvas is never darker than the text it sits behind.
  c = mix(c, CHALK, 0.6 * clamp(u_dim, 0.0, 1.0));
  return c;
}

void main() {
  vec2 p = gl_FragCoord.xy / u_res;
  p.y = 1.0 - p.y;
  float scene = clamp(u_scene, 0.0, 4.0);
  int first = int(floor(scene));
  int second = min(first + 1, 4);
  float blend = smoothstep(0.72, 1.0, fract(scene));
  vec3 c0 = sceneColor(first, p);
  vec3 c1 = sceneColor(second, p);
  vec3 c = mix(c0, c1, blend);

  // The mirrored disclosure panel: a paper card under a rust rule, opened on
  // the same clock as the native details element.
  if (u_panel > 0.001) {
    float x0 = 0.56;
    float x1 = 0.92;
    float y0 = 0.16;
    float y1 = y0 + 0.30 * clamp(u_panel, 0.0, 1.0);
    if (p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1) {
      c = mix(c, mix(CHALK, vec3(1.0), 0.5), 0.72);
      float edge = 1.0 - smoothstep(0.0, 0.0022, min(min(p.x - x0, x1 - p.x), min(p.y - y0, y1 - p.y)));
      c = mix(c, RUST, edge * 0.45);
    }
  }

  float grain = (hash(floor(gl_FragCoord.xy)) - 0.5) * 0.006;
  c += grain;
  outColor = vec4(c, 1.0);
}`;

// Boot after the shader sources are initialized: a call above them would read
// the const in its temporal dead zone.
if (root.classList.contains('gl')) boot();





